import path from 'node:path';
import type { AppPreferences, Server } from '@shared/types';
import { buildSingBoxStandaloneConfig, buildSingBoxTunConfig } from './singBoxConfigBuilder';

export interface SingBoxLaunchResult {
  exe: string;
  args: string[];
  configPath: string;
  config: Record<string, unknown>;
  env: NodeJS.ProcessEnv;
}

/**
 * Builds the sing-box launch description. Pure function: no filesystem writes,
 * no process spawning. The caller is responsible for writing `config` to
 * `configPath` and spawning `exe` with `args` and `env`.
 */
export function buildSingBoxLaunch(
  prefs: AppPreferences,
  binDir: string,
  runtimeDir: string,
  serverHost?: string,
): SingBoxLaunchResult {
  const config = buildSingBoxTunConfig(prefs, serverHost);
  const configPath = path.join(runtimeDir, 'sing-box-config.json');
  const exe = path.join(binDir, 'sing-box.exe');
  const args = ['run', '-c', configPath];
  const env: NodeJS.ProcessEnv = { ...process.env, XRAY_LOCATION_ASSET: binDir };
  return { exe, args, configPath, config, env };
}

/**
 * Builds the launch description when sing-box runs standalone for TUIC nodes.
 */
export function buildSingBoxStandaloneLaunch(
  server: Server,
  prefs: AppPreferences,
  binDir: string,
  runtimeDir: string,
  mode: 'proxy' | 'tun',
): SingBoxLaunchResult {
  const config = buildSingBoxStandaloneConfig(server, prefs, mode);
  const configPath = path.join(runtimeDir, 'sing-box-config.json');
  const exe = path.join(binDir, 'sing-box.exe');
  const args = ['run', '-c', configPath];
  const env: NodeJS.ProcessEnv = { ...process.env, XRAY_LOCATION_ASSET: binDir };
  return { exe, args, configPath, config, env };
}