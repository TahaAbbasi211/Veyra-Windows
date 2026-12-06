import net from 'node:net';
import http from 'node:http';
import tls from 'node:tls';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { CountryDetect } from '@shared/countryDetect';
import { DEFAULT_PREFERENCES, type AppPreferences, type ExitIpInfo, type Server } from '@shared/types';
import { buildXrayBatchProbeConfig, buildXrayConfig } from './xrayConfigBuilder';
import { buildSingBoxStandaloneConfig } from './singBoxConfigBuilder';

function getFreeTcpPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen({ port: 0, host: '127.0.0.1', exclusive: true }, () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Expected TCP port')));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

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

export function probeHttpThroughProxy(
  proxyPort: number,
  targetUrl: string,
  timeoutMs = 6000,
): Promise<number | null> {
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

async function spawnSingleServerProbe(
  server: Server,
  xrayExePath: string,
  singBoxExePath: string,
  binDir: string,
  options?: { allowInsecureGlobal?: boolean; defaultFingerprint?: string },
): Promise<{ httpPort: number; cleanup: () => void }> {
  const useSingBox = server.protocol === 'TUIC';
  const exePath = useSingBox ? singBoxExePath : xrayExePath;
  if (!fs.existsSync(exePath)) {
    throw new Error(`${path.basename(exePath)} is missing. Download cores from Settings.`);
  }

  const httpPort = await getFreeTcpPort();
  const basePrefs: AppPreferences = {
    ...DEFAULT_PREFERENCES,
    allowInsecureGlobal: options?.allowInsecureGlobal ?? DEFAULT_PREFERENCES.allowInsecureGlobal,
    defaultFingerprint: options?.defaultFingerprint ?? DEFAULT_PREFERENCES.defaultFingerprint,
  };

  let config: Record<string, unknown>;
  if (useSingBox) {
    const [socksPort, clashApiPort] = await Promise.all([getFreeTcpPort(), getFreeTcpPort()]);
    const prefs: AppPreferences = {
      ...basePrefs,
      tun: { ...basePrefs.tun, enabled: false },
      inbounds: {
        ...basePrefs.inbounds,
        socksPort,
        httpPort,
        clashApiPort,
      },
    };
    config = buildSingBoxStandaloneConfig(server, prefs, 'proxy');
  } else {
    config = buildXrayConfig(server, {
      mode: 'probe',
      preferences: basePrefs,
      geoDataAvailable: false,
      probePort: httpPort,
    });
  }

  const tmpFile = path.join(os.tmpdir(), `veyra-single-probe-${Date.now()}-${Math.random()}.json`);
  fs.writeFileSync(tmpFile, JSON.stringify(config), 'utf-8');

  const child: ChildProcess = spawn(exePath, ['run', '-c', tmpFile], {
    cwd: binDir,
    windowsHide: true,
    env: { ...process.env, XRAY_LOCATION_ASSET: binDir },
    stdio: 'ignore',
  });

  await waitForProbePort(httpPort, 3000, () => child.exitCode !== null);

  const cleanup = () => {
    try {
      if (child.exitCode === null) child.kill();
    } catch {
      // ignore
    }
    try {
      fs.unlinkSync(tmpFile);
    } catch {
      // ignore
    }
  };

  return { httpPort, cleanup };
}

export async function testSingleServer(
  server: Server,
  xrayExePath: string,
  singBoxExePath: string,
  binDir: string,
  testUrl: string,
  options?: { allowInsecureGlobal?: boolean; defaultFingerprint?: string },
): Promise<{ latencyMs: number | null; realDelayMs: number | null }> {
  if (server.unsupportedReason) {
    return { latencyMs: null, realDelayMs: null };
  }
  const latencyMs = await tcpPingServer(server.host, server.port);
  let realDelayMs: number | null = null;
  let probe: { httpPort: number; cleanup: () => void } | null = null;
  try {
    probe = await spawnSingleServerProbe(server, xrayExePath, singBoxExePath, binDir, options);
    realDelayMs = await probeHttpThroughProxy(probe.httpPort, testUrl, 6000);
  } finally {
    probe?.cleanup();
  }
  return { latencyMs, realDelayMs };
}

export async function testRealDelayAll(
  servers: Server[],
  xrayExePath: string,
  binDir: string,
  testUrl: string,
  onProgress?: (id: string, realDelayMs: number | null) => void,
  options?: { allowInsecureGlobal?: boolean; defaultFingerprint?: string },
  singBoxExePath?: string,
): Promise<Map<string, number | null>> {
  const results = new Map<string, number | null>();
  const sbPath = singBoxExePath ?? path.join(binDir, 'sing-box.exe');

  for (const s of servers) {
    if (s.unsupportedReason) {
      results.set(s.id, null);
      onProgress?.(s.id, null);
    }
  }

  const runnable = servers.filter((s) => !s.unsupportedReason);
  const xrayServers = runnable.filter((s) => s.protocol !== 'TUIC');
  const tuicServers = runnable.filter((s) => s.protocol === 'TUIC');

  if (xrayServers.length > 0) {
    if (!fs.existsSync(xrayExePath)) {
      throw new Error('xray.exe is missing. Download cores from Settings.');
    }

    const batchSize = 8;
    const basePort = 21200;

    for (let i = 0; i < xrayServers.length; i += batchSize) {
      const batch = xrayServers.slice(i, i + batchSize);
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
  }

  if (tuicServers.length > 0) {
    const batchSize = 4;
    for (let i = 0; i < tuicServers.length; i += batchSize) {
      const slice = tuicServers.slice(i, i + batchSize);
      await Promise.all(
        slice.map(async (srv) => {
          try {
            const { realDelayMs } = await testSingleServer(srv, xrayExePath, sbPath, binDir, testUrl, options);
            results.set(srv.id, realDelayMs);
            onProgress?.(srv.id, realDelayMs);
          } catch {
            results.set(srv.id, null);
            onProgress?.(srv.id, null);
          }
        }),
      );
    }
  }

  return results;
}

function measureDownloadThroughProxy(
  proxyPort: number,
  targetUrl: string,
  durationMs = 5000,
  maxBytes = 5 * 1024 * 1024,
): Promise<number | null> {
  return new Promise((resolve) => {
    let parsed: URL;
    try {
      parsed = new URL(targetUrl);
    } catch {
      resolve(null);
      return;
    }
    const targetHost = parsed.hostname;
    const targetPort = Number(parsed.port) || (parsed.protocol === 'https:' ? 443 : 80);
    const reqPath = `${parsed.pathname || '/'}${parsed.search || ''}`;

    let settled = false;
    let bodyBytes = 0;
    let bodyStartedAt = 0;
    let headerDone = false;
    let headerBuf = Buffer.alloc(0);

    const finalize = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!bodyStartedAt || bodyBytes <= 0) {
        resolve(null);
        return;
      }
      const elapsedSec = Math.max(0.15, (performance.now() - bodyStartedAt) / 1000);
      const mbps = (bodyBytes * 8) / (elapsedSec * 1_000_000);
      resolve(Math.round(mbps * 10) / 10);
    };

    const timer = setTimeout(finalize, durationMs + 3000);

    const connectReq = http.request({
      host: '127.0.0.1',
      port: proxyPort,
      method: 'CONNECT',
      path: `${targetHost}:${targetPort}`,
    });

    const handleStream = (stream: net.Socket, closeStream: () => void) => {
      stream.write(
        `GET ${reqPath} HTTP/1.1\r\nHost: ${targetHost}\r\nUser-Agent: Veyra-SpeedTest/1.0\r\nConnection: close\r\n\r\n`,
      );
      stream.on('data', (chunk: Buffer) => {
        if (settled) return;
        if (!headerDone) {
          headerBuf = Buffer.concat([headerBuf, chunk]);
          const sepIdx = headerBuf.indexOf('\r\n\r\n');
          if (sepIdx < 0) return;
          const headText = headerBuf.subarray(0, sepIdx).toString('ascii');
          const statusMatch = /^HTTP\/\S+\s+(\d+)/.exec(headText);
          const status = statusMatch ? Number(statusMatch[1]) : 0;
          if (status >= 400 || status === 0) {
            closeStream();
            finalize();
            return;
          }
          headerDone = true;
          bodyStartedAt = performance.now();
          bodyBytes += headerBuf.length - (sepIdx + 4);
          headerBuf = Buffer.alloc(0);
        } else {
          bodyBytes += chunk.length;
        }
        if (bodyBytes >= maxBytes || (bodyStartedAt && performance.now() - bodyStartedAt >= durationMs)) {
          closeStream();
          finalize();
        }
      });
      stream.on('end', () => finalize());
      stream.on('close', () => finalize());
      stream.on('error', () => finalize());
    };

    connectReq.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        finalize();
        return;
      }
      if (parsed.protocol === 'https:') {
        const tlsSocket = tls.connect(
          { socket, servername: targetHost, rejectUnauthorized: false },
          () => handleStream(tlsSocket, () => tlsSocket.destroy()),
        );
        tlsSocket.on('error', () => finalize());
      } else {
        handleStream(socket, () => socket.destroy());
      }
      socket.on('error', () => finalize());
    });

    connectReq.on('response', (res) => {
      res.resume();
      finalize();
    });
    connectReq.on('error', () => finalize());
    connectReq.end();
  });
}

export async function testServerSpeedMbps(
  server: Server,
  xrayExePath: string,
  singBoxExePath: string,
  binDir: string,
  speedTestUrl: string,
  options?: { allowInsecureGlobal?: boolean; defaultFingerprint?: string },
): Promise<number | null> {
  if (server.unsupportedReason) return null;
  let probe: { httpPort: number; cleanup: () => void } | null = null;
  try {
    probe = await spawnSingleServerProbe(server, xrayExePath, singBoxExePath, binDir, options);
    return await measureDownloadThroughProxy(probe.httpPort, speedTestUrl, 5000, 5 * 1024 * 1024);
  } finally {
    probe?.cleanup();
  }
}

async function fetchJsonOptionalProxy(
  targetUrl: string,
  proxyHttpPort: number | null,
  timeoutMs = 7000,
): Promise<Record<string, unknown>> {
  if (!proxyHttpPort) {
    const res = await fetch(targetUrl, {
      headers: { 'User-Agent': 'Veyra-Windows/1.0' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  }

  const parsed = new URL(targetUrl);
  const host = parsed.hostname;
  const port = Number(parsed.port) || 443;
  const reqPath = `${parsed.pathname || '/'}${parsed.search || ''}`;

  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: proxyHttpPort,
      method: 'CONNECT',
      path: `${host}:${port}`,
    });
    const timer = setTimeout(() => {
      req.destroy(new Error('Exit IP lookup timed out.'));
    }, timeoutMs);

    req.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        clearTimeout(timer);
        socket.destroy();
        reject(new Error(`Proxy CONNECT returned ${res.statusCode}`));
        return;
      }
      const tlsSock = tls.connect({ socket, servername: host }, () => {
        tlsSock.write(`GET ${reqPath} HTTP/1.1\r\nHost: ${host}\r\nUser-Agent: Veyra-Windows/1.0\r\nConnection: close\r\n\r\n`);
      });
      const chunks: Buffer[] = [];
      tlsSock.on('data', (c) => chunks.push(Buffer.from(c)));
      tlsSock.on('end', () => {
        clearTimeout(timer);
        const raw = Buffer.concat(chunks).toString('utf8');
        const splitIdx = raw.indexOf('\r\n\r\n');
        const body = splitIdx >= 0 ? raw.slice(splitIdx + 4) : raw;
        try {
          resolve(JSON.parse(body) as Record<string, unknown>);
        } catch (err) {
          reject(err);
        }
      });
      tlsSock.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    req.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    req.end();
  });
}

export async function checkExitIp(proxyHttpPort: number | null): Promise<ExitIpInfo> {
  try {
    const data = await fetchJsonOptionalProxy('https://ipwho.is/', proxyHttpPort, 7000);
    const ip = String(data.ip ?? '').trim();
    if (ip) {
      const code = String(data.country_code ?? 'ZZ').trim().toUpperCase() || 'ZZ';
      const conn = (data.connection && typeof data.connection === 'object' ? data.connection : {}) as Record<string, unknown>;
      return {
        ip,
        countryCode: code,
        countryName: String(data.country ?? CountryDetect.countryName(code)),
        city: data.city ? String(data.city) : null,
        org: conn.org ? String(conn.org) : conn.isp ? String(conn.isp) : null,
        viaProxy: proxyHttpPort !== null,
      };
    }
  } catch {
    // fallback below
  }

  const fallback = await fetchJsonOptionalProxy('https://api.ipify.org?format=json', proxyHttpPort, 7000);
  const ip = String(fallback.ip ?? '').trim();
  if (!ip) throw new Error('Unable to determine exit IP address.');
  return {
    ip,
    countryCode: 'ZZ',
    countryName: 'Unknown',
    city: null,
    org: null,
    viaProxy: proxyHttpPort !== null,
  };
}
