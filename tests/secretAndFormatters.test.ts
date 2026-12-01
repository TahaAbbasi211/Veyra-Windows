import { describe, it, expect } from 'vitest';
import { SecretRedactor } from '@shared/secretRedactor';
import { CountryDetect } from '@shared/countryDetect';
import { formatDataSize, formatDuration, localizeDigits } from '@shared/formatters';

describe('SecretRedactor', () => {
  it('redacts proxy links, UUIDs, passwords, and subscription URLs', () => {
    const raw =
      'connecting vless://11111111-1111-4111-8111-111111111111@host:443?pbk=secret123#tag sub=https://panel.com/sub?token=abc';
    const clean = SecretRedactor.redact(raw);
    expect(clean).not.toContain('11111111-1111-4111-8111-111111111111');
    expect(clean).not.toContain('token=abc');
    expect(clean).toContain('[REDACTED]');
  });
});

describe('CountryDetect & Formatters', () => {
  it('detects countries and formats sizes and Persian digits', () => {
    expect(CountryDetect.fromServerName('SWEDEN-Demo 4.88TB')?.code).toBe('SE');
    expect(CountryDetect.flagEmoji('SE')).toBe('🇸🇪');
    expect(formatDataSize(1536, false)).toBe('1.5 KB');
    expect(formatDuration(65, true)).toBe('۰۱:۰۵');
    expect(localizeDigits('123 ms', true)).toBe('۱۲۳ ms');
  });
});
