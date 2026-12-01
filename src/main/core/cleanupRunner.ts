import type { WindowsProxySnapshot } from '../windows/systemProxy';

export type ProxyCleanupStep = 'restore-snapshot' | 'clear-proxy-fallback' | 'reset-flags';

/**
 * Ordered cleanup plan for the Windows proxy state.
 *
 * When Veyra applied a proxy, the previous user snapshot is restored first and
 * `clear` is only the fallback. Flags are always reset, whatever the outcome.
 */
export function computeCleanupSteps(state: { proxyAppliedByVeyra: boolean }): ProxyCleanupStep[] {
  return state.proxyAppliedByVeyra
    ? ['restore-snapshot', 'clear-proxy-fallback', 'reset-flags']
    : ['reset-flags'];
}

export interface ProxyCleanupIo {
  restore(snapshot: WindowsProxySnapshot | null): Promise<void>;
  clear(): Promise<void>;
  resetFlags(): void;
}

/**
 * Runs the cleanup plan with injected IO so the ordering and the fallback can
 * be tested without touching the real registry or PowerShell.
 */
export async function runProxyCleanup(
  state: { proxyAppliedByVeyra: boolean; snapshot: WindowsProxySnapshot | null | undefined },
  io: ProxyCleanupIo,
): Promise<void> {
  let restoreSucceeded = false;
  let clearSucceeded = false;

  for (const step of computeCleanupSteps(state)) {
    if (step === 'restore-snapshot') {
      try {
        await io.restore(state.snapshot ?? null);
        restoreSucceeded = true;
      } catch {
        restoreSucceeded = false;
      }
    } else if (step === 'clear-proxy-fallback') {
      if (!restoreSucceeded) {
        try {
          await io.clear();
          clearSucceeded = true;
        } catch {
          clearSucceeded = false;
        }
      }
    } else {
      // Preserve recovery flags if both restore and clear failed when Veyra applied a proxy,
      // so recoverStaleProxyOnStartup() can retry on next launch.
      if (!state.proxyAppliedByVeyra || restoreSucceeded || clearSucceeded) {
        io.resetFlags();
      }
    }
  }
}

/**
 * Collapses concurrent calls onto one in-flight promise. Used by the manager so
 * tray quit, app quit, tray elevate and startup recovery cannot run cleanup in
 * parallel.
 */
export function createIdempotentRunner<A extends unknown[]>(
  fn: (...args: A) => Promise<void>,
): (...args: A) => Promise<void> {
  let inFlight: Promise<void> | null = null;

  return (...args: A) => {
    if (inFlight) return inFlight;
    inFlight = fn(...args).finally(() => {
      inFlight = null;
    });
    return inFlight;
  };
}
