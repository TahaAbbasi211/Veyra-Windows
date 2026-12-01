import http from 'node:http';
import type { AppPreferences } from '@shared/types';

export function normalizePacDomain(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^\*\./, '')
    .replace(/\.+$/, '');
}

export function buildPacScript(prefs: AppPreferences): string {
  const httpPort = prefs.inbounds.httpPort;
  const socksPort = prefs.inbounds.socksPort;
  const proxyStr = `PROXY 127.0.0.1:${httpPort}; SOCKS5 127.0.0.1:${socksPort}; DIRECT`;

  const directSuffixes = (prefs.bypassDomains ?? []).map(normalizePacDomain).filter(Boolean);
  const blockSuffixes = (prefs.blockDomains ?? []).map(normalizePacDomain).filter(Boolean);

  // Bypass only literal private/loopback IP hosts from the host string. Never call
  // dnsResolve() for domain names: PAC DNS resolution can hang or leak DNS and
  // violates the acceptance criteria.
  const bypassLanCheck = prefs.bypassLan
    ? `
  if (/^(127\\.|10\\.|192\\.168\\.|169\\.254\\.|172\\.(1[6-9]|2[0-9]|3[0-1])\\.|::1$|localhost$|.*\\.local$)/.test(host)) return "DIRECT";`
    : '';

  // PAC has no native "block" return value. Route blocked hosts to a dead local
  // endpoint so connections fail fast instead of leaking DIRECT.
  const blockProxy = 'PROXY 127.0.0.1:0';
  return `function FindProxyForURL(url, host) {
  host = (host || "").toLowerCase();
  var blockSuffixes = ${JSON.stringify(blockSuffixes)};
  for (var i = 0; i < blockSuffixes.length; i++) {
    var s = blockSuffixes[i];
    if (s && (host === s || dnsDomainIs(host, "." + s))) return "${blockProxy}";
  }
  var directSuffixes = ${JSON.stringify(directSuffixes)};
  for (var k = 0; k < directSuffixes.length; k++) {
    var d = directSuffixes[k];
    if (d && (host === d || dnsDomainIs(host, "." + d))) return "DIRECT";
  }${bypassLanCheck}
  return "${proxyStr}";
}
`;
}

export class PacServer {
  private server: http.Server | null = null;
  private prefs: AppPreferences | null = null;

  updatePreferences(prefs: AppPreferences): void {
    this.prefs = prefs;
  }

  async start(port: number, prefs: AppPreferences): Promise<void> {
    this.prefs = prefs;
    await this.stop();
    await new Promise<void>((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        if (req.url?.startsWith('/pac.js')) {
          const body = buildPacScript(this.prefs ?? prefs);
          res.writeHead(200, {
            'Content-Type': 'application/x-ns-proxy-autoconfig; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(body);
        } else {
          res.writeHead(404);
          res.end('Not found');
        }
      });
      srv.on('error', reject);
      srv.listen(port, '127.0.0.1', () => {
        this.server = srv;
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    const srv = this.server;
    this.server = null;
    if (!srv) return;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}
