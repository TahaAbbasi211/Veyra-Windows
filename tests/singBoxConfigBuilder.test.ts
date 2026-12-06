import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ProxyLinkParser } from '@shared/proxyLinkParser';
import { DEFAULT_PREFERENCES, type AppPreferences } from '@shared/types';
import { buildSingBoxStandaloneConfig, buildSingBoxTunConfig } from '../src/main/core/singBoxConfigBuilder';

const binDir = path.resolve(__dirname, '../resources/bin');
const singBoxExe = path.join(binDir, 'sing-box.exe');

function validateWithRealSingBox(config: Record<string, unknown>) {
  const tmpFile = path.join(os.tmpdir(), `veyra-sb-test-${Date.now()}-${Math.random()}.json`);
  fs.writeFileSync(tmpFile, JSON.stringify(config, null, 2), 'utf-8');
  try {
    execFileSync(singBoxExe, ['check', '-c', tmpFile], {
      cwd: binDir,
      windowsHide: true,
      stdio: 'pipe',
    });
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

describe('SingBoxConfigBuilder (real sing-box.exe check validation)', () => {
  it('validates default Windows Wintun TUN config', () => {
    const cfg = buildSingBoxTunConfig({
      ...DEFAULT_PREFERENCES,
      tun: { ...DEFAULT_PREFERENCES.tun, enabled: true },
    });
    validateWithRealSingBox(cfg);
  });

  it('validates IPv6 + Cloudflare DoH + Bypass IR + Per-App ONLY_SELECTED + custom rules', () => {
    const prefs: AppPreferences = {
      ...DEFAULT_PREFERENCES,
      ipv6Enabled: true,
      dnsMode: 'CLOUDFLARE',
      routingPreset: 'bypass_ir',
      proxyScope: 'ONLY_SELECTED',
      selectedAppIds: ['chrome.exe', 'Telegram.exe'],
      tun: {
        enabled: true,
        engine: 'sing-box',
        stack: 'gvisor',
        mtu: 1420,
        interfaceName: 'VeyraTun',
        autoRoute: true,
        strictRoute: true,
        dnsHijack: true,
      },
      routingRules: [
        { id: '1', enabled: true, matchType: 'domain_suffix', pattern: 'ads.example.com', outbound: 'block' },
        { id: '2', enabled: true, matchType: 'process_name', pattern: 'steam.exe', outbound: 'direct' },
      ],
    };
    const cfg = buildSingBoxTunConfig(prefs);
    validateWithRealSingBox(cfg);
  });

  it('validates BYPASS_SELECTED + Custom DNS', () => {
    const prefs: AppPreferences = {
      ...DEFAULT_PREFERENCES,
      dnsMode: 'CUSTOM',
      customDns: '9.9.9.9',
      proxyScope: 'BYPASS_SELECTED',
      selectedAppIds: ['Discord.exe'],
      tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, stack: 'system' },
    };
    validateWithRealSingBox(buildSingBoxTunConfig(prefs));
  });

  it('includes logical OR dnsHijack rule (protocol dns OR port 53) when dnsHijack is true', () => {
    const cfg = buildSingBoxTunConfig({
      ...DEFAULT_PREFERENCES,
      tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, dnsHijack: true },
    });
    const rules = (cfg.route as { rules: Record<string, unknown>[] }).rules;
    expect(rules).toContainEqual({
      type: 'logical',
      mode: 'or',
      rules: [{ protocol: 'dns' }, { port: 53 }],
      action: 'hijack-dns',
    });
    validateWithRealSingBox(cfg);
  });

  it('omits hijack-dns rules when dnsHijack is false', () => {
    const cfg = buildSingBoxTunConfig({
      ...DEFAULT_PREFERENCES,
      tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, dnsHijack: false },
    });
    const rules = (cfg.route as { rules: Record<string, unknown>[] }).rules;
    expect(rules.some((rule) => rule.action === 'hijack-dns')).toBe(false);
    validateWithRealSingBox(cfg);
  });

  it('places core process_name and serverHost bypass BEFORE hijack-dns and uses TCP DNS for AUTOMATIC/CUSTOM IP', () => {
    const cfg = buildSingBoxTunConfig(
      {
        ...DEFAULT_PREFERENCES,
        dnsMode: 'AUTOMATIC',
        routingPreset: 'bypass_ir',
        tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, dnsHijack: true },
      },
      'vpn.example.net',
    );
    const rules = (cfg.route as { rules: Record<string, unknown>[] }).rules;
    const procIdx = rules.findIndex((r) => Array.isArray(r.process_name));
    const hostIdx = rules.findIndex((r) => Array.isArray(r.domain) && (r.domain as string[]).includes('vpn.example.net'));
    const hijackIdx = rules.findIndex((r) => r.action === 'hijack-dns');
    expect(procIdx).toBeGreaterThanOrEqual(0);
    expect(hostIdx).toBeGreaterThan(procIdx);
    expect(hijackIdx).toBeGreaterThan(hostIdx);

    const dns = cfg.dns as { servers: Record<string, unknown>[]; rules?: Record<string, unknown>[] };
    expect(dns.servers[0]).toMatchObject({ tag: 'dns-remote', type: 'tcp', server: '1.1.1.1', detour: 'proxy' });
    expect(dns.rules).toContainEqual({ domain: ['vpn.example.net'], action: 'route', server: 'dns-local' });
    expect(dns.rules).toContainEqual({ domain_suffix: ['.ir'], action: 'route', server: 'dns-local' });
    validateWithRealSingBox(cfg);
  });

  it('handles IPv4/IPv6 serverHost bypass CIDRs and CUSTOM DoH URL in sing-box', () => {
    const cfgV4 = buildSingBoxTunConfig(
      {
        ...DEFAULT_PREFERENCES,
        dnsMode: 'CUSTOM',
        customDns: 'https://dns.quad9.net/dns-query',
        tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, dnsHijack: true },
      },
      '203.0.113.10',
    );
    const rulesV4 = (cfgV4.route as { rules: Record<string, unknown>[] }).rules;
    expect(rulesV4).toContainEqual({ ip_cidr: ['203.0.113.10/32'], outbound: 'direct' });
    const dnsV4 = cfgV4.dns as { servers: Record<string, unknown>[] };
    expect(dnsV4.servers[0]).toMatchObject({
      tag: 'dns-remote',
      type: 'https',
      server: 'dns.quad9.net',
      path: '/dns-query',
      domain_resolver: 'dns-local',
      detour: 'proxy',
    });
    validateWithRealSingBox(cfgV4);

    const cfgV6 = buildSingBoxTunConfig(
      {
        ...DEFAULT_PREFERENCES,
        ipv6Enabled: true,
        tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, dnsHijack: true },
      },
      '[2001:db8::1]',
    );
    const rulesV6 = (cfgV6.route as { rules: Record<string, unknown>[] }).rules;
    expect(rulesV6).toContainEqual({ ip_cidr: ['2001:db8::1/128'], outbound: 'direct' });
    validateWithRealSingBox(cfgV6);
  });

  it('builds valid standalone sing-box config for TUIC in proxy and tun modes', () => {
    const tuicServer = ProxyLinkParser.toServer(
      ProxyLinkParser.parse(
        'tuic://11111111-1111-4111-8111-111111111111:pw123@tuic.example.net:443?congestion_control=bbr&udp_relay_mode=native&sni=tuic.example.net&alpn=h3&allow_insecure=1#TUIC-Test',
      )!,
      'MANUAL',
    );
    const proxyCfg = buildSingBoxStandaloneConfig(tuicServer, DEFAULT_PREFERENCES, 'proxy');
    expect((proxyCfg.outbounds as any[])[0]).toMatchObject({
      type: 'tuic',
      tag: 'proxy',
      server: 'tuic.example.net',
      uuid: '11111111-1111-4111-8111-111111111111',
      password: 'pw123',
      congestion_control: 'bbr',
      udp_relay_mode: 'native',
    });
    validateWithRealSingBox(proxyCfg);

    const tunCfg = buildSingBoxStandaloneConfig(
      tuicServer,
      { ...DEFAULT_PREFERENCES, tun: { ...DEFAULT_PREFERENCES.tun, enabled: true } },
      'tun',
    );
    expect((tunCfg.inbounds as any[]).some((i) => i.type === 'tun' && i.tag === 'tun-in')).toBe(true);
    validateWithRealSingBox(tunCfg);
  });
});
