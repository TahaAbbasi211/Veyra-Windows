import { ProxyLinkParser } from './proxyLinkParser';
import type { ProxyProtocol, Server } from './types';

export type ImportInput =
  | { kind: 'Subscription'; url: string }
  | { kind: 'Links'; values: string[]; skipped: number }
  | { kind: 'Rejected'; reason: string };

const LINK_SCHEMES = [
  'vless://',
  'vmess://',
  'trojan://',
  'ss://',
  'hysteria2://',
  'hy2://',
  'socks5://',
  'socks://',
  'wireguard://',
];

export interface MergePlan {
  servers: Server[];
  added: number;
  duplicates: number;
}

export const ImportAnalyzer = {
  analyze(raw: string): ImportInput {
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) return { kind: 'Rejected', reason: 'The input is empty.' };

    const startsWithLinkScheme = (line: string) =>
      LINK_SCHEMES.some((s) => line.toLowerCase().startsWith(s));

    const links = lines.filter(startsWithLinkScheme);
    const plainUrls = lines.filter(
      (line) =>
        (line.toLowerCase().startsWith('http://') || line.toLowerCase().startsWith('https://')) &&
        !startsWithLinkScheme(line),
    );
    const proxyLinks = plainUrls.filter((u) => ProxyLinkParser.parse(u) !== null);

    if (links.length > 0) {
      const values = lines.filter(
        (line) =>
          startsWithLinkScheme(line) ||
          (line.toLowerCase().startsWith('http://') && ProxyLinkParser.parse(line) !== null),
      );
      return { kind: 'Links', values, skipped: lines.length - values.length };
    }
    if (proxyLinks.length > 0) {
      return { kind: 'Links', values: proxyLinks, skipped: lines.length - proxyLinks.length };
    }
    if (plainUrls.length === 1 && lines.length === 1) {
      return { kind: 'Subscription', url: plainUrls[0] };
    }
    return { kind: 'Rejected', reason: 'No supported link or subscription URL found in the input.' };
  },

  merge(existing: Server[], parsed: Server[]): MergePlan {
    const ids = new Set(existing.map((s) => s.id));
    let duplicates = 0;
    const fresh: Server[] = [];
    for (const candidate of parsed) {
      if (ids.has(candidate.id)) {
        duplicates++;
      } else {
        ids.add(candidate.id);
        fresh.push(candidate);
      }
    }
    return { servers: [...existing, ...fresh], added: fresh.length, duplicates };
  },

  isCoreRunnable(protocol: ProxyProtocol): boolean {
    return protocol !== 'TUIC';
  },
};
