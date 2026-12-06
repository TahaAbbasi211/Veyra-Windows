import type { AppPreferences, SubscriptionGroup } from '@shared/types';

/**
 * Returns true if `sub` is overdue for background refresh based on the smaller
 * of `globalIntervalHours` and any positive provider-specified `updateIntervalHours`.
 * Returns false when `globalIntervalHours <= 0`.
 */
export function isSubscriptionDueForRefresh(
  sub: SubscriptionGroup,
  nowMillis: number,
  globalIntervalHours: number,
): boolean {
  if (globalIntervalHours <= 0) return false;
  const subInterval = sub.info?.updateIntervalHours;
  const effectiveHours =
    typeof subInterval === 'number' && subInterval > 0
      ? Math.min(globalIntervalHours, subInterval)
      : globalIntervalHours;
  const intervalMs = effectiveHours * 60 * 60 * 1000;
  return nowMillis - sub.updatedAtMillis >= intervalMs;
}

export class SubscriptionScheduler {
  private readonly getSubscriptions: () => SubscriptionGroup[];
  private readonly getPreferences: () => AppPreferences;
  private readonly refreshOne: (subId: string) => Promise<boolean>;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(options: {
    getSubscriptions: () => SubscriptionGroup[];
    getPreferences: () => AppPreferences;
    refreshOne: (subId: string) => Promise<boolean>;
  }) {
    this.getSubscriptions = options.getSubscriptions;
    this.getPreferences = options.getPreferences;
    this.refreshOne = options.refreshOne;
  }

  start(): void {
    this.stop();
    const prefs = this.getPreferences();
    if (prefs.autoRefreshOnStartup) {
      const startupTimer = setTimeout(() => {
        void this.runDueNow(true);
      }, 3000);
      startupTimer.unref();
    }
    this.timer = setInterval(() => {
      void this.runDueNow(false);
    }, 15 * 60 * 1000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runDueNow(forceAll = false): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let refreshed = 0;
    try {
      const prefs = this.getPreferences();
      const subs = this.getSubscriptions();
      const now = Date.now();
      for (const sub of subs) {
        if (forceAll || isSubscriptionDueForRefresh(sub, now, prefs.subscriptionAutoRefreshHours)) {
          const ok = await this.refreshOne(sub.id).catch(() => false);
          if (ok) refreshed++;
        }
      }
      return refreshed;
    } finally {
      this.running = false;
    }
  }
}
