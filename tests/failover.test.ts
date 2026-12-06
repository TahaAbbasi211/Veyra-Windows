import { describe, it, expect } from 'vitest';
import { ProxyLinkParser } from '@shared/proxyLinkParser';
import type { Server } from '@shared/types';
import { FailoverGuard, pickNextFailoverServer } from '../src/main/core/failover';

function mkServer(id: string, name: string, overrides: Partial<Server> = {}): Server {
  const base = ProxyLinkParser.toServer(
    ProxyLinkParser.parse(`trojan://pw@${name.toLowerCase()}.example.net:443#${name}`)!,
    'MANUAL',
  );
  return { ...base, id, name, ...overrides };
}

describe('failover', () => {
  it('picks fastest healthy alternate server and skips current, recently failed, and unsupported nodes', () => {
    const current = mkServer('s1', 'Current', { realDelayMs: 20, isHealthy: true });
    const failed = mkServer('s2', 'Failed', { realDelayMs: 30, isHealthy: true });
    const unsupported = mkServer('s3', 'Unsupported', { unsupportedReason: 'bad', realDelayMs: 10 });
    const slower = mkServer('s4', 'Slower', { realDelayMs: 180, isHealthy: true });
    const fastest = mkServer('s5', 'Fastest', { realDelayMs: 65, isHealthy: true });

    const picked = pickNextFailoverServer(
      [current, failed, unsupported, slower, fastest],
      's1',
      new Set(['s2']),
    );
    expect(picked?.id).toBe('s5');

    const none = pickNextFailoverServer([current, failed], 's1', new Set(['s2']));
    expect(none).toBeNull();
  });

  it('enforces consecutive failure threshold, success reset, and switch cooldown', () => {
    const guard = new FailoverGuard({ failureThreshold: 2, minSwitchIntervalMs: 10000 });
    expect(guard.recordFailure()).toBe(1);
    expect(guard.canSwitch(1000)).toBe(false);

    guard.recordSuccess();
    expect(guard.recordFailure()).toBe(1);
    expect(guard.canSwitch(1000)).toBe(false);

    expect(guard.recordFailure()).toBe(2);
    expect(guard.canSwitch(1000)).toBe(true);

    guard.markSwitched(1000);
    guard.recordFailure();
    guard.recordFailure();
    expect(guard.canSwitch(5000)).toBe(false);
    expect(guard.canSwitch(12000)).toBe(true);

    guard.reset();
    expect(guard.canSwitch(12000)).toBe(false);
  });
});
