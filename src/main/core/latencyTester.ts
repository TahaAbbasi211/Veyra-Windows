import net from 'node:net';
import http from 'node:http';
import tls from 'node:tls';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { Server } from '@shared/types';
import { buildXrayBatchProbeConfig } from './xrayConfigBuilder';

export function tcpPingServer(host: string, port: number, timeoutMs = 4000): Promise<number | null> {
  return new Promise((resolve) => {
    if (!host || port < 1 || port > 65535) {
      resolve(null);
      return;
    }
    const start = performance.now();
    const socket = net.createConnection({ host, port });
    let finished = false;
    const done = (ms: number | null) => {
      if (finished) return;
      finished = true;
      socket.destroy();
      resolve(ms);
    };
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => {
      done(Math.max(1, Math.round(performance.now() - start)));
    });
    socket.on('timeout', () => done(null));
    socket.on('error', () => done(null));
  });
}

export async function testTcpAll(
  servers: Server[],
  onProgress?: (id: string, latencyMs: number | null) => void,
): Promise<Map<string, number | null>> {
  const results = new Map<string, number | null>();
  const batchSize = 10;
  for (let i = 0; i < servers.length; i += batchSize) {
    const slice = servers.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async (srv) => {
        if (srv.unsupportedReason) {
          results.set(srv.id, null);
          onProgress?.(srv.id, null);
          return;
        }
        const ms = await tcpPingServer(srv.host, srv.port);
        results.set(srv.id, ms);
        onProgress?.(srv.id, ms);
      }),
    );
  }
  return results;
}

function probeHttpThroughProxy(proxyPort: number, targetUrl: string, timeoutMs = 6000): Promise<number | null> {
  return new Promise((resolve) => {
    let parsedTarget: URL;
    try {
      parsedTarget = new URL(targetUrl);
    } catch {
      parsedTarget = new URL('https://www.gstatic.com/generate_204');
    }
    const targetHost = parsedTarget.hostname;
    const targetPort = Number(parsedTarget.port) || (parsedTarget.protocol === 'https:' ? 443 : 80);
    const reqPath = `${parsedTarget.pathname || '/'}${parsedTarget.search || ''}`;

    const start = performance.now();
    let settled = false;
    const finish = (ms: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ms);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);

    const connectReq = http.request({
      host: '127.0.0.1',
      port: proxyPort,
      method: 'CONNECT',
      path: `${targetHost}:${targetPort}`,
    });

    connectReq.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        finish(null);
        return;
      }
      if (parsedTarget.protocol === 'https:') {
        const tlsSocket = tls.connect(
          {
            socket,
            servername: targetHost,
            rejectUnauthorized: false,
          },
          () => {
            tlsSocket.write(
              `GET ${reqPath} HTTP/1.1\r\nHost: ${targetHost}\r\nConnection: close\r\n\r\n`,
            );
          },
        );
        tlsSocket.once('data', (chunk) => {
          const text = chunk.toString('ascii');
          if (text.startsWith('HTTP/')) {
            tlsSocket.destroy();
            finish(Math.max(1, Math.round(performance.now() - start)));
          }
        });
        tlsSocket.on('error', () => finish(null));
        tlsSocket.on('close', () => finish(null));
      } else {
        socket.write(`GET ${reqPath} HTTP/1.1\r\nHost: ${targetHost}\r\nConnection: close\r\n\r\n`);
        socket.once('data', (chunk) => {
          const text = chunk.toString('ascii');
          if (text.startsWith('HTTP/')) {
            socket.destroy();
            finish(Math.max(1, Math.round(performance.now() - start)));
          }
        });
        socket.on('error', () => finish(null));
      }
      socket.on('close', () => finish(null));
    });

    connectReq.on('response', (res) => {
      res.resume();
      finish(null);
    });
    connectReq.on('error', () => finish(null));
    connectReq.end();
  });
}

function waitForProbePort(port: number, timeoutMs: number, isExited: () => boolean): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const check = () => {
      if (isExited() || Date.now() >= deadline) {
        resolve();
        return;
      }
      const sock = net.createConnection({ host: '127.0.0.1', port });
      sock.once('connect', () => {
        sock.destroy();
        resolve();
      });
      sock.once('error', () => {
        sock.destroy();
        setTimeout(check, 50);
      });
    };
    check();
  });
}

export async function testRealDelayAll(
  servers: Server[],
  xrayExePath: string,
  binDir: string,
  testUrl: string,
  onProgress?: (id: string, realDelayMs: number | null) => void,
  options?: { allowInsecureGlobal?: boolean; defaultFingerprint?: string },
): Promise<Map<string, number | null>> {
  const results = new Map<string, number | null>();
  if (!fs.existsSync(xrayExePath)) {
    throw new Error('xray.exe is missing. Download cores from Settings.');
  }

  const runnable = servers.filter((s) => !s.unsupportedReason);
  for (const s of servers) {
    if (s.unsupportedReason) {
      results.set(s.id, null);
      onProgress?.(s.id, null);
    }
  }

  const batchSize = 8;
  const basePort = 21200;

  for (let i = 0; i < runnable.length; i += batchSize) {
    const batch = runnable.slice(i, i + batchSize);
    const config = buildXrayBatchProbeConfig(batch, basePort, options);
    const inbounds = (config.inbounds as Array<{ port?: number }> | undefined) ?? [];
    const tmpFile = path.join(os.tmpdir(), `veyra-probe-${Date.now()}-${i}.json`);
    fs.writeFileSync(tmpFile, JSON.stringify(config), 'utf-8');

    const child = spawn(xrayExePath, ['run', '-c', tmpFile], {
      cwd: binDir,
      windowsHide: true,
      env: { ...process.env, XRAY_LOCATION_ASSET: binDir },
      stdio: 'ignore',
    });

    try {
      if (inbounds.length > 0) {
        await waitForProbePort(inbounds[0].port ?? basePort, 3000, () => child.exitCode !== null);
      }
      await Promise.all(
        batch.map(async (srv, idx) => {
          const ms = await probeHttpThroughProxy(basePort + idx, testUrl, 6000);
          results.set(srv.id, ms);
          onProgress?.(srv.id, ms);
        }),
      );
    } finally {
      try {
        child.kill();
      } catch {
        // ignore
      }
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // ignore
      }
    }
  }

  return results;
}
