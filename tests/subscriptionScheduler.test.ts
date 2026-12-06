import { describe, it, expect } from 'vitest';
import type { SubscriptionGroup } from '@shared/types';
import { isSubscriptionDueForRefresh } from '../src/main/core/subscriptionScheduler';

function mkSub(updatedAtMillis: number, updateIntervalHours: number | null = null): SubscriptionGroup {
  return {
    id: 'sub-1',
    title: 'Main Sub',
    url: 'https://example.invalid/sub',
    updatedAtMillis,
    info:
      updateIntervalHours === null
        ? null
        : {
            title: 'Main Sub',
            uploadBytes: 0,
            downloadBytes: 0,
            totalBytes: 0,
            expiresAtMillis: null,
            updateIntervalHours,
          },
  };
}

describe('subscriptionScheduler', () => {
  const hour = 60 * 60 * 1000;
  const now = 1_700_000_000_000;

  it('respects disabled interval (0), global interval, and tighter per-subscription interval', () => {
    expect(isSubscriptionDueForRefresh(mkSub(now - 100 * hour), now, 0)).toBe(false);

    expect(isSubscriptionDueForRefresh(mkSub(now - 5 * hour), now, 12)).toBe(false);
    expect(isSubscriptionDueForRefresh(mkSub(now - 12 * hour), now, 12)).toBe(true);

    // Provider specifies 3h while global is 12h -> due after 3h
    expect(isSubscriptionDueForRefresh(mkSub(now - 4 * hour, 3), now, 12)).toBe(true);
    expect(isSubscriptionDueForRefresh(mkSub(now - 2 * hour, 3), now, 12)).toBe(false);
  });
});
