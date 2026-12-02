import { describe, it, expect } from 'vitest';
import { CountryDetect } from '@shared/countryDetect';

describe('CountryDetect.fromServerName', () => {
  it('detects flag emojis (Regional Indicator Pairs)', () => {
    expect(CountryDetect.fromServerName('🇩🇪 DE Tunnel2')?.code).toBe('DE');
    expect(CountryDetect.fromServerName('🇩🇪 My Custom Node')?.code).toBe('DE');
    expect(CountryDetect.fromServerName('🇸🇪 Stockholm')?.code).toBe('SE');
  });

  it('detects standalone uppercase 2-letter ISO codes', () => {
    expect(CountryDetect.fromServerName('DE Tunnel2')?.code).toBe('DE');
    expect(CountryDetect.fromServerName('DE-01')?.code).toBe('DE');
    expect(CountryDetect.fromServerName('[NL] Fast')?.code).toBe('NL');
    expect(CountryDetect.fromServerName('SE1')?.code).toBe('SE');
    expect(CountryDetect.fromServerName('UK-Node')?.code).toBe('GB');
  });

  it('detects Persian and English keywords', () => {
    expect(CountryDetect.fromServerName('آلمان 1')?.code).toBe('DE');
    expect(CountryDetect.fromServerName('المان سریع')?.code).toBe('DE');
    expect(CountryDetect.fromServerName('هلند')?.code).toBe('NL');
    expect(CountryDetect.fromServerName('سوئد')?.code).toBe('SE');
    expect(CountryDetect.fromServerName('هنگ‌کنگ 2')?.code).toBe('HK');
    expect(CountryDetect.fromServerName('SWEDEN-Demo 4.88TB')?.code).toBe('SE');
  });

  it('does not trigger false positives on lowercase or longer words', () => {
    expect(CountryDetect.fromServerName('Fast server in cloud')).toBeNull();
    expect(CountryDetect.fromServerName('My node at home')).toBeNull();
    expect(CountryDetect.fromServerName('Tunnel2')).toBeNull();
    expect(CountryDetect.fromServerName('NODE')).toBeNull();
  });
});
