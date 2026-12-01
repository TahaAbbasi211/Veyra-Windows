import type { InboundSettings } from './types';

export function clampMtu(raw: string | number, fallback = 1500): number {
  if (typeof raw === 'string' && !raw.trim()) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  const rounded = Math.round(parsed);
  return Math.min(9000, Math.max(576, rounded));
}

export function parseValidPort(raw: string | number): number | null {
  if (typeof raw === 'string' && !raw.trim()) return null;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1024 || parsed > 65535) return null;
  return parsed;
}

export function validateInboundPorts(inbounds: InboundSettings): string | null {
  const ports = [
    inbounds.socksPort,
    inbounds.httpPort,
    inbounds.pacPort,
    inbounds.apiPort,
    inbounds.clashApiPort,
  ];
  for (const port of ports) {
    if (parseValidPort(port) === null) {
      return 'Ports must be integers between 1024 and 65535.';
    }
  }
  if (new Set(ports).size !== ports.length) {
    return 'Inbound ports must all be unique.';
  }
  return null;
}

/**
 * Coalesces concurrent triggers onto one sequential execution loop: if triggered
 * again while active, schedules exactly one trailing run after the current run settles.
 */
export function createCoalescedRunner(fn: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let pending = false;

  return () => {
    if (running) {
      pending = true;
      return running;
    }
    running = (async () => {
      do {
        pending = false;
        await fn();
      } while (pending);
    })().finally(() => {
      running = null;
    });
    return running;
  };
}
