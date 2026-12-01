import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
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

describe('XrayConfigBuilder (real xray.exe -test validation)', () => {
  const sampleLinks = [
    'vless://11111111-1111-4111-8111-111111111111@de.example.net:443?type=tcp&security=reality&pbk=Fza9rNaB_7v4dQxO-1JzLQGvSbdO4ZL7uHfJPw8F-0o&sid=a1b2&sni=dl.google.com&fp=chrome&flow=xtls-rprx-vision#DE',
    'vless://11111111-1111-4111-8111-111111111111@nl.example.net:443?type=xhttp&security=tls&sni=nl.example.net&path=/xhttp#NL',
    'trojan://secretpass@fr.example.net:443?type=grpc&security=tls&serviceName=grpcSvc&sni=fr.example.net#FR',
    'ss://' + ProxyLinkParser.encodeBase64('aes-256-gcm:pass123') + '@1.2.3.4:8388#SS',
    'hy2://mypw@fi.example.net:443?obfs=salamander&obfs-password=obfspw&sni=fi.example.net#FI',
    'wireguard://198.51.100.1:51820?privateKey=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA%3D&publicKey=BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB%3D&address=10.0.0.2%2F32#WG',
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

  it('validates TLS Fragment + Mux + Bypass Iran + AdBlock + Custom Rules', () => {
    const srv = ProxyLinkParser.toServer(ProxyLinkParser.parse(sampleLinks[0])!, 'MANUAL');
    const prefs: AppPreferences = {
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
    const cfg = buildXrayConfig(srv, { mode: 'proxy', preferences: prefs, geoDataAvailable: true });
    validateWithRealXray(cfg);
  });

  it('validates Xray Native TUN inbound config syntax', () => {
    const srv = ProxyLinkParser.toServer(ProxyLinkParser.parse(sampleLinks[0])!, 'MANUAL');
    const cfg = buildXrayConfig(srv, {
      mode: 'xray-tun',
      preferences: { ...DEFAULT_PREFERENCES, ipv6Enabled: true },
      geoDataAvailable: true,
    });
    validateWithRealXray(cfg);
  });
});
