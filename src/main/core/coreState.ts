import type { VpnConnection } from '@shared/types';

/**
 * Derives the reported core stack from the processes that are actually alive.
 * Never report a core that was not started: an unspawned sing-box must not show
 * up as `sing-box+xray` in the UI.
 */
export function deriveActiveCore(state: {
  xrayRunning: boolean;
  singBoxRunning: boolean;
  standaloneSingBox?: boolean;
}): VpnConnection['activeCore'] {
  if (state.singBoxRunning && state.xrayRunning) return 'sing-box+xray';
  if (state.standaloneSingBox && state.singBoxRunning && !state.xrayRunning) return 'sing-box';
  if (state.xrayRunning) return 'xray';
  return null;
}
