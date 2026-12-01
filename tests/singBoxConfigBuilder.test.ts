import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DEFAULT_PREFERENCES, type AppPreferences } from '@shared/types';
import { buildSingBoxTunConfig } from '../src/main/core/singBoxConfigBuilder';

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
});
