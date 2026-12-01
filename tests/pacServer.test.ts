import { describe, it, expect } from 'vitest';
import { buildPacScript, normalizePacDomain } from '../src/main/windows/pacServer';
import { DEFAULT_PREFERENCES } from '@shared/types';

function runPac(prefs = DEFAULT_PREFERENCES, url = 'http://example.com/', host = 'example.com'): string {
  const script = buildPacScript({ ...DEFAULT_PREFERENCES, ...prefs } as any);
  // eslint-disable-next-line no-new-func
  const fn = new Function('isPlainHostName', 'dnsDomainIs', 'isInNet', 'dnsResolve', 'shExpMatch', script + '; return FindProxyForURL;');
  const dnsResolve = (h: string) => {
    throw new Error(`dnsResolve must not be called for domain checks: ${h}`);
  };
  const isInNet = () => false;
  const isPlainHostName = (h: string) => !h.includes('.');
  const dnsDomainIs = (h: string, d: string) => h.endsWith(d);
  const shExpMatch = () => false;
  const FindProxyForURL = fn(isPlainHostName, dnsDomainIs, isInNet, dnsResolve, shExpMatch);
  return FindProxyForURL(url, host);
}

describe('pacServer', () => {
  it('normalizes domains', () => {
    expect(normalizePacDomain(' *.Example.com. ')).toBe('example.com');
    expect(normalizePacDomain('foo.bar')).toBe('foo.bar');
  });

  it('block rules take priority over direct and proxy', () => {
    const prefs = {
      ...DEFAULT_PREFERENCES,
      blockDomains: ['blocked.example', 'both.example'],
      bypassDomains: ['both.example', 'direct.example'],
    };
    expect(runPac(prefs, 'http://blocked.example/', 'blocked.example')).toBe('PROXY 127.0.0.1:0');
    expect(runPac(prefs, 'http://sub.blocked.example/', 'sub.blocked.example')).toBe('PROXY 127.0.0.1:0');
    // block must win over bypass when same domain is listed in both
    expect(runPac(prefs, 'http://both.example/', 'both.example')).toBe('PROXY 127.0.0.1:0');
  });

  it('blocked domains never return DIRECT', () => {
    const prefs = { ...DEFAULT_PREFERENCES, blockDomains: ['ads.example'] };
    const result = runPac(prefs, 'http://ads.example/', 'ads.example');
    expect(result).not.toContain('DIRECT');
    expect(result).toBe('PROXY 127.0.0.1:0');
  });

  it('direct domains return DIRECT', () => {
    const prefs = { ...DEFAULT_PREFERENCES, bypassDomains: ['direct.example'] };
    expect(runPac(prefs, 'http://direct.example/', 'direct.example')).toBe('DIRECT');
  });

  it('respects domain boundaries for blockDomains under real dnsDomainIs semantics', () => {
    const prefs = { ...DEFAULT_PREFERENCES, blockDomains: ['blocked.example'] };
    expect(runPac(prefs, 'http://notblocked.example/', 'notblocked.example')).toBe(
      'PROXY 127.0.0.1:20809; SOCKS5 127.0.0.1:20808; DIRECT',
    );
    expect(runPac(prefs, 'http://blocked.example/', 'blocked.example')).toBe('PROXY 127.0.0.1:0');
    expect(runPac(prefs, 'http://sub.blocked.example/', 'sub.blocked.example')).toBe('PROXY 127.0.0.1:0');
  });

  it('respects domain boundaries for bypassDomains under real dnsDomainIs semantics', () => {
    const prefs = { ...DEFAULT_PREFERENCES, bypassDomains: ['direct.example'] };
    expect(runPac(prefs, 'http://notdirect.example/', 'notdirect.example')).toBe(
      'PROXY 127.0.0.1:20809; SOCKS5 127.0.0.1:20808; DIRECT',
    );
    expect(runPac(prefs, 'http://direct.example/', 'direct.example')).toBe('DIRECT');
    expect(runPac(prefs, 'http://sub.direct.example/', 'sub.direct.example')).toBe('DIRECT');
  });

  it('default route uses configured proxy ports', () => {
    const prefs = { ...DEFAULT_PREFERENCES, inbounds: { ...DEFAULT_PREFERENCES.inbounds, httpPort: 18080, socksPort: 18081 } };
    expect(runPac(prefs, 'http://other.test/', 'other.test')).toBe('PROXY 127.0.0.1:18080; SOCKS5 127.0.0.1:18081; DIRECT');
  });

  it('does not call dnsResolve for domain names', () => {
    const prefs = { ...DEFAULT_PREFERENCES, bypassLan: true, bypassDomains: ['ok.test'], blockDomains: ['bad.test'] };
    expect(runPac(prefs, 'http://some.domain/', 'some.domain')).toBe('PROXY 127.0.0.1:20809; SOCKS5 127.0.0.1:20808; DIRECT');
    expect(runPac(prefs, 'http://ok.test/', 'ok.test')).toBe('DIRECT');
    expect(runPac(prefs, 'http://bad.test/', 'bad.test')).toBe('PROXY 127.0.0.1:0');
  });

  it('script source contains no dnsResolve calls', () => {
    const script = buildPacScript({ ...DEFAULT_PREFERENCES, bypassLan: true });
    expect(script).not.toMatch(/dnsResolve\s*\(/);
  });

  it('bypassLan handles literal private IP hosts without dnsResolve', () => {
    const prefs = { ...DEFAULT_PREFERENCES, bypassLan: true };
    expect(runPac(prefs, 'http://192.168.1.5/', '192.168.1.5')).toBe('DIRECT');
    expect(runPac(prefs, 'http://10.0.0.1/', '10.0.0.1')).toBe('DIRECT');
    expect(runPac(prefs, 'http://127.0.0.1/', '127.0.0.1')).toBe('DIRECT');
    expect(runPac(prefs, 'http://localhost/', 'localhost')).toBe('DIRECT');
  });
});
