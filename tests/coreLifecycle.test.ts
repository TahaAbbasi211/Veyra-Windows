import { describe, it, expect, vi } from 'vitest';
import {
  computeCleanupSteps,
  createIdempotentRunner,
  runProxyCleanup,
} from '../src/main/core/cleanupRunner';

const fakeSnapshot = {
  proxyEnable: 1,
  proxyServer: '127.0.0.1:10809',
  proxyOverride: null,
  autoConfigUrl: null,
  capturedAt: '2026-01-01T00:00:00Z',
};

describe('computeCleanupSteps', () => {
  it('restores before clearing and always resets flags', () => {
    expect(computeCleanupSteps({ proxyAppliedByVeyra: true })).toEqual([
      'restore-snapshot',
      'clear-proxy-fallback',
      'reset-flags',
    ]);
  });

  it('only resets flags when Veyra did not apply a proxy', () => {
    expect(computeCleanupSteps({ proxyAppliedByVeyra: false })).toEqual(['reset-flags']);
  });
});

describe('runProxyCleanup', () => {
  it('restores the user snapshot and does not clear when restore succeeds', async () => {
    const calls: string[] = [];
    await runProxyCleanup(
      { proxyAppliedByVeyra: true, snapshot: fakeSnapshot },
      {
        restore: async (snap) => {
          calls.push(`restore:${snap?.proxyServer ?? 'null'}`);
        },
        clear: async () => {
          calls.push('clear');
        },
        resetFlags: () => {
          calls.push('reset');
        },
      },
    );
    expect(calls).toEqual(['restore:127.0.0.1:10809', 'reset']);
  });

  it('falls back to clear when restore throws, and still resets flags', async () => {
    const calls: string[] = [];
    await runProxyCleanup(
      { proxyAppliedByVeyra: true, snapshot: fakeSnapshot },
      {
        restore: async () => {
          calls.push('restore');
          throw new Error('registry denied');
        },
        clear: async () => {
          calls.push('clear');
        },
        resetFlags: () => {
          calls.push('reset');
        },
      },
    );
    expect(calls).toEqual(['restore', 'clear', 'reset']);
  });

  it('resets flags even when the clear fallback also fails', async () => {
    const resetFlags = vi.fn();
    await runProxyCleanup(
      { proxyAppliedByVeyra: true, snapshot: null },
      {
        restore: async () => {
          throw new Error('boom');
        },
        clear: async () => {
          throw new Error('also boom');
        },
        resetFlags,
      },
    );
    expect(resetFlags).toHaveBeenCalledTimes(1);
  });

  it('does nothing but reset when no proxy was applied', async () => {
    const restore = vi.fn(async () => undefined);
    const clear = vi.fn(async () => undefined);
    const resetFlags = vi.fn();
    await runProxyCleanup(
      { proxyAppliedByVeyra: false, snapshot: fakeSnapshot },
      { restore, clear, resetFlags },
    );
    expect(restore).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(resetFlags).toHaveBeenCalledTimes(1);
  });
});

describe('createIdempotentRunner', () => {
  it('collapses concurrent calls onto one in-flight promise', async () => {
    const deferred: { resolve?: () => void } = {};
    const fn = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          deferred.resolve = resolve;
        }),
    );
    const run = createIdempotentRunner(fn);

    const a = run();
    const b = run();
    expect(a).toBe(b);
    expect(fn).toHaveBeenCalledTimes(1);

    deferred.resolve?.();
    await Promise.all([a, b]);
  });

  it('runs again on the next call after the previous one settles', async () => {
    const fn = vi.fn(async () => undefined);
    const run = createIdempotentRunner(fn);
    await run();
    await run();
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
