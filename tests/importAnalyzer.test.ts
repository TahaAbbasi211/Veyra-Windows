import { describe, it, expect } from 'vitest';
import { ImportAnalyzer } from '@shared/importAnalyzer';
import { ProxyLinkParser } from '@shared/proxyLinkParser';

describe('ImportAnalyzer', () => {
  it('classifies subscription URL vs links vs rejected', () => {
    expect(ImportAnalyzer.analyze('https://sub.example.com/api/v1')).toEqual({
      kind: 'Subscription',
      url: 'https://sub.example.com/api/v1',
    });

    const links = ImportAnalyzer.analyze(
      'vless://11111111-1111-4111-8111-111111111111@a.com:443#A\ngarbage-line\ntrojan://pw@b.com:443#B',
    );
    expect(links).toEqual({
      kind: 'Links',
      values: [
        'vless://11111111-1111-4111-8111-111111111111@a.com:443#A',
        'trojan://pw@b.com:443#B',
      ],
      skipped: 1,
    });

    expect(ImportAnalyzer.analyze('   ').kind).toBe('Rejected');
  });

  it('merges servers without overwriting existing entries', () => {
    const p1 = ProxyLinkParser.toServer(
      ProxyLinkParser.parse('trojan://pw@a.com:443#A')!,
      'MANUAL',
    );
    const p2 = ProxyLinkParser.toServer(
      ProxyLinkParser.parse('trojan://pw2@b.com:443#B')!,
      'SUBSCRIPTION',
    );
    const plan = ImportAnalyzer.merge([p1], [p1, p2]);
    expect(plan.added).toBe(1);
    expect(plan.duplicates).toBe(1);
    expect(plan.servers).toHaveLength(2);
  });
});
