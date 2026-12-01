import { describe, it, expect, vi } from 'vitest';
import { DEFAULT_PREFERENCES } from '@shared/types';
import {
  clampMtu,
  createCoalescedRunner,
  parseValidPort,
  validateInboundPorts,
} from '../src/shared/settingsValidation';

describe('settingsValidation', () => {
  it('clamps MTU to 576..9000 and falls back on invalid inputs', () => {
    expect(clampMtu(200)).toBe(576);
    expect(clampMtu('12000')).toBe(9000);
    expect(clampMtu(1420.4)).toBe(1420);
    expect(clampMtu('', 1500)).toBe(1500);
    expect(clampMtu('abc', 1480)).toBe(1480);
    expect(clampMtu(Number.NaN, 1500)).toBe(1500);
  });

  it('validates individual ports and inbound port uniqueness', () => {
    expect(parseValidPort(20808)).toBe(20808);
    expect(parseValidPort('1024')).toBe(1024);
    expect(parseValidPort('65535')).toBe(65535);
    expect(parseValidPort(1023)).toBeNull();
    expect(parseValidPort(65536)).toBeNull();
    expect(parseValidPort('20808.5')).toBeNull();
    expect(parseValidPort('')).toBeNull();

    expect(validateInboundPorts(DEFAULT_PREFERENCES.inbounds)).toBeNull();
    expect(
      validateInboundPorts({
        ...DEFAULT_PREFERENCES.inbounds,
        httpPort: DEFAULT_PREFERENCES.inbounds.socksPort,
      }),
    ).toBeTruthy();
    expect(
      validateInboundPorts({
        ...DEFAULT_PREFERENCES.inbounds,
        pacPort: 80,
      }),
    ).toBeTruthy();
  });

  it('coalesces concurrent triggers into at most two sequential non-overlapping runs', async () => {
    let active = 0;
    let maxActive = 0;
    const deferrals: Array<() => void> = [];
    const fn = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          active++;
          maxActive = Math.max(maxActive, active);
          deferrals.push(() => {
            active--;
            resolve();
          });
        }),
    );

    const run = createCoalescedRunner(fn);
    const p1 = run();
    const p2 = run();
    const p3 = run();
    expect(fn).toHaveBeenCalledTimes(1);

    deferrals.shift()?.();
    await new Promise((r) => setTimeout(r, 0));
    expect(fn).toHaveBeenCalledTimes(2);

    deferrals.shift()?.();
    await Promise.all([p1, p2, p3]);
    expect(maxActive).toBe(1);
    expect(fn).toHaveBeenCalledTimes(2);

    const p4 = run();
    expect(fn).toHaveBeenCalledTimes(3);
    deferrals.shift()?.();
    await p4;
  });
});
