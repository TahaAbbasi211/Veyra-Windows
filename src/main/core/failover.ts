import type { Server } from '@shared/types';

/**
 * Selects the best fallback candidate from `servers` excluding `currentServerId`
 * and any IDs in `recentlyFailedIds`. Prefers healthy tested nodes (lowest latency),
 * then healthy untested nodes, then remaining runnable nodes.
 */
export function pickNextFailoverServer(
  servers: Server[],
  currentServerId: string,
  recentlyFailedIds: ReadonlySet<string>,
): Server | null {
  const candidates = servers.filter(
    (s) => !s.unsupportedReason && s.id !== currentServerId && !recentlyFailedIds.has(s.id),
  );
  if (candidates.length === 0) return null;

  const latencyOf = (s: Server): number => s.realDelayMs ?? s.latencyMs ?? Number.MAX_SAFE_INTEGER;

  const healthyTested = candidates
    .filter((s) => s.isHealthy && (s.realDelayMs ?? s.latencyMs) !== null)
    .sort((a, b) => latencyOf(a) - latencyOf(b));
  if (healthyTested.length > 0) return healthyTested[0];

  const healthyUntested = candidates.filter((s) => s.isHealthy);
  if (healthyUntested.length > 0) return healthyUntested[0];

  return [...candidates].sort((a, b) => latencyOf(a) - latencyOf(b))[0] ?? null;
}

/**
 * Hysteresis & cooldown guard for automatic failover so brief packet loss does
 * not cause flapping between servers.
 */
export class FailoverGuard {
  private readonly failureThreshold: number;
  private readonly minSwitchIntervalMs: number;
  private consecutiveFailures = 0;
  private lastSwitchAt = 0;

  constructor(options?: { failureThreshold?: number; minSwitchIntervalMs?: number }) {
    this.failureThreshold = options?.failureThreshold ?? 2;
    this.minSwitchIntervalMs = options?.minSwitchIntervalMs ?? 15000;
  }

  recordFailure(): number {
    this.consecutiveFailures++;
    return this.consecutiveFailures;
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
  }

  canSwitch(now = Date.now()): boolean {
    if (this.consecutiveFailures < this.failureThreshold) return false;
    if (this.lastSwitchAt > 0 && now - this.lastSwitchAt < this.minSwitchIntervalMs) return false;
    return true;
  }

  markSwitched(now = Date.now()): void {
    this.consecutiveFailures = 0;
    this.lastSwitchAt = now;
  }

  reset(): void {
    this.consecutiveFailures = 0;
    this.lastSwitchAt = 0;
  }
}
