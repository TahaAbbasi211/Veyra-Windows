import { describe, it, expect } from 'vitest';
import { deriveActiveCore } from '../src/main/core/coreState';

describe('deriveActiveCore', () => {
  it('reports sing-box+xray only when both processes are alive', () => {
    expect(deriveActiveCore({ xrayRunning: true, singBoxRunning: true })).toBe('sing-box+xray');
  });

  it('reports xray alone when sing-box was never started', () => {
    expect(deriveActiveCore({ xrayRunning: true, singBoxRunning: false })).toBe('xray');
  });

  it('never reports a core when nothing is running', () => {
    expect(deriveActiveCore({ xrayRunning: false, singBoxRunning: false })).toBeNull();
  });

  it('does not report sing-box alone unless standaloneSingBox is true', () => {
    expect(deriveActiveCore({ xrayRunning: false, singBoxRunning: true })).toBeNull();
    expect(deriveActiveCore({ xrayRunning: false, singBoxRunning: true, standaloneSingBox: true })).toBe('sing-box');
  });
});
