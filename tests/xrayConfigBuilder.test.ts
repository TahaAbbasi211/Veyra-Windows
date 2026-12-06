import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { ProxyLinkParser } from '@shared/proxyLinkParser';
import { DEFAULT_PREFERENCES, type AppPreferences } from '@shared/types';
import { buildXrayConfig } from '../src/main/core/xrayConfigBuilder';

const binDir = path.resolve(__dirname, '../resources/bin');
const xrayExe = path.join(binDir, 'xray.exe');

function validateWithRealXray(config: Record<string, unknown>) {
  const tmpFile = path.join(os.tmpdir(), `veyra-xray-test-${Date.now()}-${Math.random()}.json`);
  fs.writeFileSync(tmpFile, JSON.stringify(config, null, 2), 'utf-8');
  try {
    execFileSync(xrayExe, ['run', '-test', '-c', tmpFile], {
      cwd: binDir,
      env: { ...process.env, XRAY_LOCATION_ASSET: binDir },
      windowsHide: true,
      encoding: 'utf-8',
    });
  } catch (err: any) {
    const out = `${err?.stdout ?? ''}\n${err?.stderr ?? ''}`.trim();
    throw new Error(`xray.exe -test failed:\n${out || err?.message}`);
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

function getFreePort(): Promise<number> {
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

function waitForTcp(host: string, port: number, timeoutMs: number, exited: () => boolean): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      if (exited()) return reject(new Error('Process exited early'));
      if (Date.now() > deadline) return reject(new Error(`Timed out waiting for ${host}:${port}`));
      const sock = net.createConnection({ host, port });
      sock.once('connect', () => {
        sock.destroy();
        resolve();
      });
      sock.once('error', () => {
        sock.destroy();
        setTimeout(attempt, 50);
      });
    };
    attempt();
  });
}

describe('XrayConfigBuilder (real xray.exe -test validation)', () => {
  const vmessWsLink =
    'vmess://' +
    ProxyLinkParser.encodeBase64(
      JSON.stringify({
        v: '2',
        ps: 'VMess-WS',
        add: 'ws.example.net',
        port: '443',
        id: '22222222-2222-4222-8222-222222222222',
        aid: '0',
        net: 'ws',
        path: '/ws',
        host: 'cdn.example.net',
        tls: 'tls',
      }),
    );

  const vmessKcpLink =
    'vmess://' +
    ProxyLinkParser.encodeBase64(
      JSON.stringify({
        v: '2',
        ps: 'VMess-KCP',
        add: '198.51.100.5',
        port: '40000',
        id: '22222222-2222-4222-8222-222222222222',
        aid: '0',
        net: 'kcp',
        type: 'srtp',
        path: 'kcp-seed',
        tls: '',
      }),
    );

  const sampleLinks = [
    'vless://11111111-1111-4111-8111-111111111111@de.example.net:443?type=tcp&security=reality&pbk=Fza9rNaB_7v4dQxO-1JzLQGvSbdO4ZL7uHfJPw8F-0o&sid=a1b2&sni=dl.google.com&fp=chrome&flow=xtls-rprx-vision#DE',
    'vless://11111111-1111-4111-8111-111111111111@nl.example.net:443?type=xhttp&security=tls&sni=nl.example.net&path=/xhttp#NL',
    'vless://11111111-1111-4111-8111-111111111111@h2.example.net:443?type=h2&security=tls&sni=h2.example.net&path=/h2path#H2',
    'trojan://secretpass@fr.example.net:443?type=grpc&security=tls&serviceName=grpcSvc&sni=fr.example.net#FR',
    vmessWsLink,
    vmessKcpLink,
    'vmess://22222222-2222-4222-8222-222222222222@tcp.example.net:80?type=tcp&headerType=http&host=a.example.net,b.example.net&path=/p1,/p2#VM-HTTP',
    'ss://' + ProxyLinkParser.encodeBase64('aes-256-gcm:pass123') + '@1.2.3.4:8388#SS',
    'ss://' + ProxyLinkParser.encodeBase64('2022-blake3-aes-128-gcm:c2VjcmV0K2tleSsxMjM0NQ==') + '@198.51.100.3:8388/#SS2022',
    'hy2://mypw@fi.example.net:443?obfs=salamander&obfs-password=obfspw&sni=fi.example.net#FI',
    'hy2://mypw@198.51.100.4:443?insecure=true#HY2-IP',
    'wireguard://198.51.100.1:51820?privateKey=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA%3D&publicKey=BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB%3D&address=10.0.0.2%2F32#WG',
    'socks5://user:pass@198.51.100.6:1080#SOCKS5',
    'http://user:pass@198.51.100.7:8080?tls=1#HTTPS',
  ];

  it.each(sampleLinks)('validates real Xray config for %s', (link) => {
    const srv = ProxyLinkParser.toServer(ProxyLinkParser.parse(link)!, 'MANUAL');
    const cfg = buildXrayConfig(srv, {
      mode: 'proxy',
      preferences: DEFAULT_PREFERENCES,
      geoDataAvailable: true,
    });
    validateWithRealXray(cfg);
  });

  it('migrates h2/http transport to xhttp stream-one, uses modern ws/grpc fields, and guards flow/SNI/fp', () => {
    const h2Srv = ProxyLinkParser.toServer(
      ProxyLinkParser.parse(
        'vless://11111111-1111-4111-8111-111111111111@h2.example.net:443?type=h2&security=tls&sni=h2.example.net&path=/h2#H2',
      )!,
      'MANUAL',
    );
    const h2Cfg = buildXrayConfig(h2Srv, { mode: 'proxy', preferences: DEFAULT_PREFERENCES });
    const h2Stream = (h2Cfg.outbounds as any[])[0].streamSettings;
    expect(h2Stream.network).toBe('xhttp');
    expect(h2Stream.xhttpSettings).toMatchObject({ path: '/h2', host: 'h2.example.net', mode: 'stream-one' });
    expect(h2Stream.tlsSettings.alpn).toEqual(['h2']);
    validateWithRealXray(h2Cfg);

    const wsFlowSrv = ProxyLinkParser.toServer(
      ProxyLinkParser.parse(
        'vless://11111111-1111-4111-8111-111111111111@198.51.100.9:443?type=ws&security=tls&host=cdn.example.net&path=/ws&flow=xtls-rprx-vision&fp=none#WS-Flow',
      )!,
      'MANUAL',
    );
    const wsCfg = buildXrayConfig(wsFlowSrv, { mode: 'proxy', preferences: DEFAULT_PREFERENCES });
    const wsOut = (wsCfg.outbounds as any[])[0];
    expect(wsOut.settings.vnext[0].users[0].flow).toBeUndefined();
    expect(wsOut.streamSettings.wsSettings).toEqual({ path: '/ws', host: 'cdn.example.net' });
    expect(wsOut.streamSettings.tlsSettings.fingerprint).toBeUndefined();
    validateWithRealXray(wsCfg);

    const ipTlsSrv = ProxyLinkParser.toServer(
      ProxyLinkParser.parse(
        'trojan://pw@203.0.113.20:443?type=grpc&serviceName=svc&allowInsecure=true#IP-GRPC',
      )!,
      'MANUAL',
    );
    const grpcCfg = buildXrayConfig(ipTlsSrv, { mode: 'proxy', preferences: DEFAULT_PREFERENCES });
    const grpcStream = (grpcCfg.outbounds as any[])[0].streamSettings;
    expect(grpcStream.grpcSettings).toEqual({ serviceName: 'svc', multiMode: false });
    expect(grpcStream.tlsSettings.serverName).toBeUndefined();
    expect(grpcStream.tlsSettings.allowInsecure).toBeUndefined();
    validateWithRealXray(grpcCfg);
  });

  it('omits allowInsecure when allowInsecureGlobal is true and supports pcs/vcn TLS options', () => {
    const tlsSrv = ProxyLinkParser.toServer(
      ProxyLinkParser.parse(
        `vless://11111111-1111-4111-8111-111111111111@tls.example.net:443?security=tls&sni=tls.example.net&pcs=${'a'.repeat(64)}&vcn=cert.example.net#TLS-PCS`,
      )!,
      'MANUAL',
    );
    const cfg = buildXrayConfig(tlsSrv, {
      mode: 'proxy',
      preferences: { ...DEFAULT_PREFERENCES, allowInsecureGlobal: true },
    });
    const tlsSettings = (cfg.outbounds as any[])[0].streamSettings.tlsSettings;
    expect(tlsSettings.allowInsecure).toBeUndefined();
    expect(tlsSettings.pinnedPeerCertSha256).toBe('a'.repeat(64));
    expect(tlsSettings.verifyPeerCertByName).toBe('cert.example.net');
    validateWithRealXray(cfg);
  });

  it('uses AsIs + anti-loop server bypass + DoH/TCP DNS by default, and IPIfNonMatch for bypass_ir', () => {
    const srv = ProxyLinkParser.toServer(ProxyLinkParser.parse(sampleLinks[0])!, 'MANUAL');
    const proxyCfg = buildXrayConfig(srv, {
      mode: 'proxy',
      preferences: DEFAULT_PREFERENCES,
      geoDataAvailable: true,
    });
    expect((proxyCfg.routing as any).domainStrategy).toBe('AsIs');
    const rules = (proxyCfg.routing as any).rules as any[];
    expect(rules[1]).toEqual({ type: 'field', domain: ['full:de.example.net'], outboundTag: 'direct' });
    const dnsServers = (proxyCfg.dns as any).servers as any[];
    expect(dnsServers[0]).toEqual({
      address: 'localhost',
      domains: ['full:de.example.net'],
      skipFallback: true,
    });
    expect(dnsServers.slice(1)).toEqual(['https://1.1.1.1/dns-query', 'tcp://8.8.8.8']);
    validateWithRealXray(proxyCfg);

    const irPrefs: AppPreferences = {
      ...DEFAULT_PREFERENCES,
      routingPreset: 'bypass_ir',
      blockAds: true,
      fragment: { enabled: true, packets: 'tlshello', length: '10-20', interval: '10-20' },
      mux: { enabled: true, concurrency: 8 },
      routingRules: [
        { id: '1', enabled: true, matchType: 'domain_suffix', pattern: 'openai.com', outbound: 'proxy' },
        { id: '2', enabled: true, matchType: 'ip_cidr', pattern: '9.9.9.9/32', outbound: 'direct' },
      ],
    };
    const irCfg = buildXrayConfig(srv, { mode: 'proxy', preferences: irPrefs, geoDataAvailable: true });
    expect((irCfg.routing as any).domainStrategy).toBe('IPIfNonMatch');
    const irDns = (irCfg.dns as any).servers as any[];
    expect(irDns[0]).toMatchObject({ address: 'localhost', domains: ['full:de.example.net'], skipFallback: true });
    expect(irDns[1]).toMatchObject({ address: 'localhost', skipFallback: true });
    validateWithRealXray(irCfg);
  });

  it('validates Xray Native TUN with dns-out, IP-only tun DNS, and tcp+local server bootstrap', () => {
    const srv = ProxyLinkParser.toServer(ProxyLinkParser.parse(sampleLinks[0])!, 'MANUAL');
    const cfg = buildXrayConfig(srv, {
      mode: 'xray-tun',
      preferences: {
        ...DEFAULT_PREFERENCES,
        ipv6Enabled: true,
        dnsMode: 'CUSTOM',
        customDns: 'https://dns.quad9.net/dns-query',
      },
      geoDataAvailable: true,
    });
    const tunInbound = (cfg.inbounds as any[]).find((i) => i.tag === 'tun-in');
    expect(tunInbound.settings.dns).toEqual(['1.1.1.1', '8.8.8.8']);
    expect((cfg.outbounds as any[]).some((o) => o.tag === 'dns-out' && o.protocol === 'dns')).toBe(true);
    expect((cfg.routing as any).rules).toContainEqual({
      type: 'field',
      inboundTag: ['tun-in'],
      port: 53,
      outboundTag: 'dns-out',
    });
    const dnsServers = (cfg.dns as any).servers as any[];
    expect(dnsServers[0]).toEqual({ address: 'tcp+local://1.1.1.1', domains: ['full:de.example.net'] });
    validateWithRealXray(cfg);
  });

  it('validates WireGuard with UDP noise outbound against real xray.exe', () => {
    const wgSrv = ProxyLinkParser.toServer(
      ProxyLinkParser.parse(
        'wireguard://198.51.100.1:51820?privateKey=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA%3D&publicKey=BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB%3D&address=10.0.0.2%2F32#WG-Noise',
      )!,
      'MANUAL',
    );
    const cfg = buildXrayConfig(wgSrv, {
      mode: 'proxy',
      preferences: {
        ...DEFAULT_PREFERENCES,
        noise: { enabled: true, type: 'rand', packet: '10-20', delay: '10-16' },
      },
      geoDataAvailable: false,
    });
    const outbounds = cfg.outbounds as any[];
    expect(outbounds[0].streamSettings.sockopt.dialerProxy).toBe('noise');
    expect(outbounds.some((o) => o.tag === 'noise' && o.protocol === 'freedom' && Array.isArray(o.settings.noises))).toBe(true);
    validateWithRealXray(cfg);
  });

  it('offline E2E: proxies live HTTP traffic through real xray.exe without DNS deadlock and reports stats', async () => {
    const echoServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/plain', Connection: 'close' });
      res.end('veyra-e2e-ok');
    });
    await new Promise<void>((resolve) => echoServer.listen(0, '127.0.0.1', resolve));
    const echoPort = (echoServer.address() as net.AddressInfo).port;

    const openSockets = new Set<net.Socket>();
    const socksUpstream = net.createServer((clientSock) => {
      openSockets.add(clientSock);
      clientSock.on('error', () => {});
      clientSock.on('close', () => openSockets.delete(clientSock));

      let buf = Buffer.alloc(0);
      let stage: 'greeting' | 'request' | 'relay' = 'greeting';
      let remoteSock: net.Socket | null = null;

      clientSock.on('data', (chunk) => {
        if (stage === 'relay') {
          remoteSock?.write(chunk);
          return;
        }
        buf = Buffer.concat([buf, chunk]);
        while (stage !== 'relay') {
          if (stage === 'greeting') {
            if (buf.length < 2) return;
            const nMethods = buf[1];
            if (buf.length < 2 + nMethods) return;
            buf = buf.subarray(2 + nMethods);
            clientSock.write(Buffer.from([0x05, 0x00]));
            stage = 'request';
          } else if (stage === 'request') {
            if (buf.length < 4) return;
            const atyp = buf[3];
            let reqLen = 0;
            if (atyp === 1) reqLen = 10;
            else if (atyp === 3) {
              if (buf.length < 5) return;
              reqLen = 5 + buf[4] + 2;
            } else if (atyp === 4) reqLen = 22;
            else {
              clientSock.destroy();
              return;
            }
            if (buf.length < reqLen) return;
            const leftover = buf.subarray(reqLen);
            buf = Buffer.alloc(0);
            stage = 'relay';

            remoteSock = net.createConnection({ host: '127.0.0.1', port: echoPort }, () => {
              clientSock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
              if (leftover.length > 0) remoteSock?.write(leftover);
            });
            openSockets.add(remoteSock);
            remoteSock.on('error', () => clientSock.destroy());
            remoteSock.on('data', (d) => clientSock.write(d));
            remoteSock.on('close', () => {
              if (remoteSock) openSockets.delete(remoteSock);
              clientSock.destroy();
            });
            clientSock.on('close', () => remoteSock?.destroy());
          }
        }
      });
    });
    await new Promise<void>((resolve) => socksUpstream.listen(0, '127.0.0.1', resolve));
    const upstreamPort = (socksUpstream.address() as net.AddressInfo).port;

    const [socksPort, httpPort, apiPort] = await Promise.all([getFreePort(), getFreePort(), getFreePort()]);
    const srv = ProxyLinkParser.toServer(
      ProxyLinkParser.parse(`socks5://127.0.0.1:${upstreamPort}#E2E-Local`)!,
      'MANUAL',
    );
    const prefs: AppPreferences = {
      ...DEFAULT_PREFERENCES,
      routingPreset: 'bypass_lan',
      bypassLan: true,
      inbounds: {
        ...DEFAULT_PREFERENCES.inbounds,
        socksPort,
        httpPort,
        apiPort,
      },
    };
    const cfg = buildXrayConfig(srv, { mode: 'proxy', preferences: prefs, geoDataAvailable: true });
    const tmpFile = path.join(os.tmpdir(), `veyra-e2e-${Date.now()}-${Math.random()}.json`);
    fs.writeFileSync(tmpFile, JSON.stringify(cfg), 'utf-8');

    let xrayChild: ChildProcess | null = null;
    try {
      xrayChild = spawn(xrayExe, ['run', '-c', tmpFile], {
        cwd: binDir,
        windowsHide: true,
        env: { ...process.env, XRAY_LOCATION_ASSET: binDir },
        stdio: 'ignore',
      });
      await Promise.all([
        waitForTcp('127.0.0.1', socksPort, 5000, () => xrayChild?.exitCode !== null),
        waitForTcp('127.0.0.1', httpPort, 5000, () => xrayChild?.exitCode !== null),
      ]);

      const response = await new Promise<{ statusCode?: number; body: string }>((resolve, reject) => {
        const req = http.request(
          {
            host: '127.0.0.1',
            port: httpPort,
            method: 'GET',
            path: `http://e2e.blocked.invalid:${echoPort}/ping`,
            headers: {
              Host: `e2e.blocked.invalid:${echoPort}`,
              Connection: 'close',
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c) => chunks.push(Buffer.from(c)));
            res.on('end', () => {
              resolve({ statusCode: res.statusCode, body: Buffer.concat(chunks).toString('utf8') });
            });
          },
        );
        req.on('error', reject);
        req.end();
      });

      expect(response.statusCode).toBe(200);
      expect(response.body).toBe('veyra-e2e-ok');

      const statsOut = execFileSync(
        xrayExe,
        ['api', 'statsquery', `--server=127.0.0.1:${apiPort}`, '-pattern', 'outbound>>>proxy>>>traffic'],
        { cwd: binDir, windowsHide: true, encoding: 'utf-8' },
      );
      const statsJson = JSON.parse(statsOut) as { stat?: Array<{ name?: string; value?: number | string }> };
      const up = Number(statsJson.stat?.find((s) => s.name?.endsWith('>>>uplink'))?.value ?? 0);
      const down = Number(statsJson.stat?.find((s) => s.name?.endsWith('>>>downlink'))?.value ?? 0);
      expect(up).toBeGreaterThan(0);
      expect(down).toBeGreaterThan(0);
    } finally {
      if (xrayChild && xrayChild.exitCode === null) {
        try {
          xrayChild.kill();
        } catch {
          // ignore
        }
      }
      for (const s of openSockets) s.destroy();
      await new Promise<void>((resolve) => socksUpstream.close(() => resolve()));
      await new Promise<void>((resolve) => echoServer.close(() => resolve()));
      fs.rmSync(tmpFile, { force: true });
    }
  });
});
