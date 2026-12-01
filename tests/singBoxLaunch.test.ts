import { describe, it, expect } from 'vitest';
import { buildSingBoxLaunch } from '../src/main/core/singBoxLaunch';
import { DEFAULT_PREFERENCES, type AppPreferences } from '@shared/types';
import path from 'node:path';

function prefs(partial: Partial<AppPreferences> = {}): AppPreferences {
  return {
    ...DEFAULT_PREFERENCES,
    ...partial,
    tun: { ...DEFAULT_PREFERENCES.tun, ...(partial.tun ?? {}) },
    inbounds: { ...DEFAULT_PREFERENCES.inbounds, ...(partial.inbounds ?? {}) },
  };
}

describe('buildSingBoxLaunch', () => {
  it('produces expected shape with exe, args, configPath, config, env', () => {
    const p = prefs({ tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, engine: 'sing-box' } });
    const result = buildSingBoxLaunch(p, 'C:\\bin', 'C:\\runtime');
    expect(result.exe).toBe(path.join('C:\\bin', 'sing-box.exe'));
    expect(result.args[0]).toBe('run');
    expect(result.args[1]).toBe('-c');
    expect(result.configPath).toBe(path.join('C:\\runtime', 'sing-box-config.json'));
    expect(result.config).toBeTruthy();
    expect(result.env).toBeTruthy();
  });

  it('sets XRAY_LOCATION_ASSET to binDir', () => {
    const p = prefs({ tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, engine: 'sing-box' } });
    const result = buildSingBoxLaunch(p, 'D:\\veyra\\bin', 'D:\\veyra\\runtime');
    expect(result.env.XRAY_LOCATION_ASSET).toBe('D:\\veyra\\bin');
  });

  it('config contains TUN inbound tag tun-in', () => {
    const p = prefs({ tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, engine: 'sing-box' } });
    const result = buildSingBoxLaunch(p, 'C:\\bin', 'C:\\runtime');
    const cfg = result.config as Record<string, unknown>;
    const inbounds = cfg.inbounds as Array<Record<string, unknown>>;
    expect(Array.isArray(inbounds)).toBe(true);
    expect(inbounds.some((ib) => ib.tag === 'tun-in')).toBe(true);
  });

  it('config has clash_api external_controller with inbounds.clashApiPort', () => {
    const p = prefs({
      tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, engine: 'sing-box' },
      inbounds: { ...DEFAULT_PREFERENCES.inbounds, clashApiPort: 19090 },
    });
    const result = buildSingBoxLaunch(p, 'C:\\bin', 'C:\\runtime');
    const cfg = result.config as Record<string, unknown>;
    const exp = cfg.experimental as Record<string, unknown> | undefined;
    expect(exp).toBeTruthy();
    const clash = exp?.clash_api as Record<string, unknown> | undefined;
    expect(String(clash?.external_controller)).toContain('19090');
  });

  it('configPath is under runtimeDir', () => {
    const p = prefs({ tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, engine: 'sing-box' } });
    const result = buildSingBoxLaunch(p, 'C:\\bin', 'E:\\rt\\abc');
    expect(result.configPath.startsWith('E:\\rt\\abc')).toBe(true);
  });

  it('args includes -c followed by configPath', () => {
    const p = prefs({ tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, engine: 'sing-box' } });
    const result = buildSingBoxLaunch(p, 'C:\\bin', 'C:\\runtime');
    const idx = result.args.indexOf('-c');
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(result.args[idx + 1]).toBe(result.configPath);
  });
});
