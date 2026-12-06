import { CountryDetect } from './countryDetect';
import type { ProxyProtocol, Server, ServerOrigin } from './types';

export interface ParsedProxy {
  protocol: ProxyProtocol;
  name: string;
  host: string;
  port: number;
  rawLink: string;
  credential: string;
  method?: string | null;
  transport: string;
  security: string;
  sni?: string | null;
  hostHeader?: string | null;
  path?: string | null;
  serviceName?: string | null;
  mode?: string | null;
  extra?: string | null;
  authority?: string | null;
  flow?: string | null;
  fingerprint?: string | null;
  publicKey?: string | null;
  shortId?: string | null;
  spiderX?: string | null;
  pqv?: string | null;
  pcs?: string | null;
  vcn?: string | null;
  alpn?: string | null;
  allowInsecure: boolean;
  headerType?: string | null;
  alterId: number;
  vmessSecurity?: string | null;
  obfs?: string | null;
  obfsPassword?: string | null;
  mport?: string | null;
  pinSha256?: string | null;
  tuicPassword?: string | null;
  congestionControl?: string | null;
  udpRelayMode?: string | null;
  zeroRtt?: boolean;
  unsupportedReason?: string | null;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function utf8Encode(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function utf8Decode(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/** Pure SHA-256 (FIPS 180-4) so IDs are 100% portable between Node and browser without node:crypto. */
function sha256Hex(input: string): string {
  const bytes = utf8Encode(input);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) {
      W[t] = view.getUint32(i + t * 4, false);
    }
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H)
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function fixIllegalUrl(link: string): string {
  return link
    .replace(/ /g, '%20')
    .replace(/\|/g, '%7C')
    .replace(/\{/g, '%7B')
    .replace(/\}/g, '%7D');
}

function parseUrlParts(link: string): {
  userInfo: string;
  host: string;
  port: number | null;
  path: string;
  rawQuery: string;
  rawFragment: string;
} | null {
  try {
    const fixed = fixIllegalUrl(link);
    const schemeIdx = fixed.indexOf('://');
    if (schemeIdx < 0) return null;
    const afterScheme = fixed.slice(schemeIdx + 3);
    const hashIdx = afterScheme.indexOf('#');
    const rawFragment = hashIdx >= 0 ? afterScheme.slice(hashIdx + 1) : '';
    const beforeHash = hashIdx >= 0 ? afterScheme.slice(0, hashIdx) : afterScheme;
    const qIdx = beforeHash.indexOf('?');
    const rawQuery = qIdx >= 0 ? beforeHash.slice(qIdx + 1) : '';
    const beforeQuery = qIdx >= 0 ? beforeHash.slice(0, qIdx) : beforeHash;
    const slashIdx = beforeQuery.indexOf('/');
    const path = slashIdx >= 0 ? beforeQuery.slice(slashIdx) : '';
    const authority = slashIdx >= 0 ? beforeQuery.slice(0, slashIdx) : beforeQuery;
    const atIdx = authority.lastIndexOf('@');
    const userInfo = atIdx >= 0 ? authority.slice(0, atIdx) : '';
    const hostPortStr = atIdx >= 0 ? authority.slice(atIdx + 1) : authority;
    const hp = splitHostPortOptional(hostPortStr);
    if (!hp) return null;
    return { userInfo, host: hp.host, port: hp.port, path, rawQuery, rawFragment };
  } catch {
    return null;
  }
}

function splitHostPortOptional(authority: string): { host: string; port: number | null } | null {
  const value = authority.trim();
  if (!value) return null;
  if (value.startsWith('[')) {
    const close = value.indexOf(']');
    if (close < 0) return null;
    const host = value.slice(1, close).trim();
    if (!host) return null;
    const rest = value.slice(close + 1);
    if (!rest) return { host, port: null };
    if (!rest.startsWith(':')) return null;
    const p = Number(rest.slice(1));
    if (!Number.isInteger(p) || p < 1 || p > 65535) return null;
    return { host, port: p };
  }
  const colon = value.lastIndexOf(':');
  if (colon < 0) {
    return { host: value, port: null };
  }
  const host = value.slice(0, colon).trim();
  const portStr = value.slice(colon + 1).trim();
  if (!host) return null;
  if (!portStr) return { host, port: null };
  const port = Number(portStr);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port };
}

function splitHostPort(authority: string): [string, number] | null {
  const hp = splitHostPortOptional(authority);
  if (!hp || hp.port === null) return null;
  return [hp.host, hp.port];
}

function parseQuery(rawQuery: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawQuery) return out;
  for (const part of rawQuery.split('&')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = decodeURIComponentSafe(part.slice(0, eq));
    const val = decodeURIComponentSafe(part.slice(eq + 1));
    out[key] = val;
  }
  return out;
}

function isTruthyFlag(val: string | undefined): boolean {
  const v = (val ?? '').trim().toLowerCase();
  return v === '1' || v === 'true';
}

function insecure(query: Record<string, string>): boolean {
  return (
    isTruthyFlag(query['insecure']) ||
    isTruthyFlag(query['allowInsecure']) ||
    isTruthyFlag(query['allow_insecure'])
  );
}

function nameOf(rawFragment: string, host: string, port: number): string {
  const decoded = decodeURIComponentSafe(rawFragment).trim();
  return decoded || `${host}:${port}`;
}

export const ProxyLinkParser = {
  decodeBase64(value: string): string {
    const cleaned = value.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!cleaned) return '';
    const padding = (4 - (cleaned.length % 4)) % 4;
    if (padding === 3) return '';
    const bytes: number[] = [];
    let buffer = 0;
    let bits = 0;
    for (const ch of cleaned) {
      if (ch === '=') break;
      const index = BASE64_ALPHABET.indexOf(ch);
      if (index < 0) return '';
      buffer = (buffer << 6) | index;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((buffer >>> bits) & 0xff);
      }
    }
    return utf8Decode(new Uint8Array(bytes));
  },

  decodeBase64ToBytes(value: string): Uint8Array | null {
    const cleaned = value.trim().replace(/=+$/, '');
    if (!cleaned) return null;
    const out: number[] = [];
    let buffer = 0;
    let bits = 0;
    for (const ch of cleaned) {
      let index: number;
      if (ch === '-') index = 62;
      else if (ch === '_') index = 63;
      else {
        index = BASE64_ALPHABET.indexOf(ch);
        if (index < 0) return null;
      }
      buffer = (buffer << 6) | index;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out.push((buffer >>> bits) & 0xff);
      }
    }
    return new Uint8Array(out);
  },

  encodeBase64(bytes: Uint8Array | string): string {
    const arr = typeof bytes === 'string' ? utf8Encode(bytes) : bytes;
    let result = '';
    let i = 0;
    while (i + 3 <= arr.length) {
      const n = (arr[i] << 16) | (arr[i + 1] << 8) | arr[i + 2];
      result +=
        BASE64_ALPHABET[(n >>> 18) & 63] +
        BASE64_ALPHABET[(n >>> 12) & 63] +
        BASE64_ALPHABET[(n >>> 6) & 63] +
        BASE64_ALPHABET[n & 63];
      i += 3;
    }
    const rem = arr.length - i;
    if (rem === 1) {
      const n = arr[i] << 16;
      result += BASE64_ALPHABET[(n >>> 18) & 63] + BASE64_ALPHABET[(n >>> 12) & 63] + '==';
    } else if (rem === 2) {
      const n = (arr[i] << 16) | (arr[i + 1] << 8);
      result +=
        BASE64_ALPHABET[(n >>> 18) & 63] +
        BASE64_ALPHABET[(n >>> 12) & 63] +
        BASE64_ALPHABET[(n >>> 6) & 63] +
        '=';
    }
    return result;
  },

  stableId(rawLink: string): string {
    return sha256Hex(rawLink).slice(0, 24);
  },

  parse(rawLink: string): ParsedProxy | null {
    const link = rawLink.trim();
    if (!link) return null;
    const lower = link.toLowerCase();
    try {
      if (lower.startsWith('vless://')) return parseVless(link);
      if (lower.startsWith('vmess://')) return parseVmess(link);
      if (lower.startsWith('trojan://')) return parseTrojan(link);
      if (lower.startsWith('ss://')) return parseShadowsocks(link);
      if (lower.startsWith('hysteria2://') || lower.startsWith('hy2://')) return parseHysteria2(link);
      if (lower.startsWith('socks5://') || lower.startsWith('socks://')) return parseSocks(link);
      if (lower.startsWith('wireguard://')) return parseWireguard(link);
      if (lower.startsWith('http://')) return parseHttpProxy(link);
      if (lower.startsWith('tuic://')) return parseTuic(link);
      return null;
    } catch {
      return null;
    }
  },

  parseWireguardConf(text: string, suggestedName: string): ParsedProxy | null {
    let privateKey: string | null = null;
    let address: string | null = null;
    let dns: string | null = null;
    let publicKey: string | null = null;
    let preShared: string | null = null;
    let endpoint: string | null = null;
    let reserved: string | null = null;
    let section = '';

    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line.startsWith('[')) {
        section = line.toLowerCase();
      } else if (line.includes('=') && section === '[interface]') {
        const eq = line.indexOf('=');
        const key = line.slice(0, eq).trim().toLowerCase();
        const val = line.slice(eq + 1).trim();
        if (key === 'privatekey') privateKey = val;
        else if (key === 'address') address = val;
        else if (key === 'dns') dns = val;
      } else if (line.includes('=') && section === '[peer]') {
        const eq = line.indexOf('=');
        const key = line.slice(0, eq).trim().toLowerCase();
        const val = line.slice(eq + 1).trim();
        if (key === 'publickey') publicKey = val;
        else if (key === 'presharedkey') preShared = val;
        else if (key === 'endpoint') endpoint = val;
        else if (key === 'reserved') reserved = val;
      }
    }
    if (!privateKey || !publicKey || !endpoint) return null;
    const hp = splitHostPort(endpoint);
    if (!hp) return null;
    const enc = (v: string) => encodeURIComponent(v);
    const params: string[] = [
      `privateKey=${enc(privateKey)}`,
      `publicKey=${enc(publicKey)}`,
    ];
    if (address) params.push(`address=${enc(address)}`);
    if (preShared) params.push(`preSharedKey=${enc(preShared)}`);
    if (reserved) params.push(`reserved=${enc(reserved)}`);
    if (dns) params.push(`dns=${enc(dns)}`);
    const label = enc(suggestedName.trim() || 'WireGuard');
    return ProxyLinkParser.parse(`wireguard://${hp[0]}:${hp[1]}?${params.join('&')}#${label}`);
  },

  toServer(proxy: ParsedProxy, origin: ServerOrigin = 'SUBSCRIPTION', subscriptionId: string | null = null): Server {
    const unsupported =
      proxy.unsupportedReason ??
      (proxy.pinSha256 && proxy.pinSha256.trim()
        ? 'Certificate pinning (pinSHA256) is not supported by this client.'
        : null);
    const detected = CountryDetect.fromServerName(proxy.name);
    return {
      id: ProxyLinkParser.stableId(proxy.rawLink),
      name: proxy.name,
      countryCode: detected?.code ?? 'ZZ',
      city: proxy.host,
      protocol: proxy.protocol,
      latencyMs: null,
      realDelayMs: null,
      isHealthy: unsupported == null,
      rawLink: proxy.rawLink,
      host: proxy.host,
      port: proxy.port,
      unsupportedReason: unsupported,
      origin,
      subscriptionId,
    };
  },
};

function parseVless(link: string): ParsedProxy | null {
  const parts = parseUrlParts(link);
  if (!parts) return null;
  const port = parts.port ?? 443;
  const query = parseQuery(parts.rawQuery);
  const security = (query['security'] ?? '').toLowerCase() || 'none';
  return {
    protocol: 'VLESS',
    name: nameOf(parts.rawFragment, parts.host, port),
    host: parts.host,
    port,
    rawLink: link,
    credential: decodeURIComponentSafe(parts.userInfo),
    method: query['encryption'] || 'none',
    transport: (query['type'] ?? '').toLowerCase() || 'tcp',
    security,
    sni: query['sni'] || query['host'] || null,
    hostHeader: query['host'] || null,
    path: query['path'] || null,
    serviceName: query['serviceName'] || null,
    mode: query['mode'] || null,
    extra: query['extra'] || null,
    authority: query['authority'] || null,
    flow: query['flow'] || null,
    fingerprint: query['fp'] || null,
    publicKey: query['pbk'] || null,
    shortId: query['sid'] || null,
    spiderX: query['spx'] || null,
    pqv: query['pqv'] || null,
    pcs: query['pcs'] || null,
    vcn: query['vcn'] || null,
    alpn: query['alpn'] || null,
    allowInsecure: insecure(query),
    headerType: query['headerType'] || null,
    alterId: 0,
  };
}

function parseTrojan(link: string): ParsedProxy | null {
  const parts = parseUrlParts(link);
  if (!parts) return null;
  const port = parts.port ?? 443;
  const query = parseQuery(parts.rawQuery);
  return {
    protocol: 'TROJAN',
    name: nameOf(parts.rawFragment, parts.host, port),
    host: parts.host,
    port,
    rawLink: link,
    credential: decodeURIComponentSafe(parts.userInfo),
    transport: (query['type'] ?? '').toLowerCase() || 'tcp',
    security: (query['security'] ?? '').toLowerCase() || 'tls',
    sni: query['sni'] || query['peer'] || query['host'] || null,
    hostHeader: query['host'] || null,
    path: query['path'] || null,
    serviceName: query['serviceName'] || null,
    mode: query['mode'] || null,
    extra: query['extra'] || null,
    authority: query['authority'] || null,
    flow: query['flow'] || null,
    fingerprint: query['fp'] || null,
    publicKey: query['pbk'] || null,
    shortId: query['sid'] || null,
    spiderX: query['spx'] || null,
    pqv: query['pqv'] || null,
    pcs: query['pcs'] || null,
    vcn: query['vcn'] || null,
    alpn: query['alpn'] || null,
    allowInsecure: insecure(query),
    headerType: query['headerType'] || null,
    alterId: 0,
  };
}

function parseShadowsocks(link: string): ParsedProxy | null {
  const withoutScheme = link.slice(link.indexOf('://') + 3);
  const hashIdx = withoutScheme.lastIndexOf('#');
  const fragment = hashIdx >= 0 ? withoutScheme.slice(hashIdx + 1) : '';
  const withoutFragment = hashIdx >= 0 ? withoutScheme.slice(0, hashIdx) : withoutScheme;
  const qIdx = withoutFragment.indexOf('?');
  const query = qIdx >= 0 ? parseQuery(withoutFragment.slice(qIdx + 1)) : {};
  const body = qIdx >= 0 ? withoutFragment.slice(0, qIdx) : withoutFragment;
  const at = body.lastIndexOf('@');
  if (at < 0) {
    const decoded = ProxyLinkParser.decodeBase64(body);
    const legacyAt = decoded.lastIndexOf('@');
    if (legacyAt < 0) return null;
    return buildSs(link, decoded.slice(0, legacyAt), decoded.slice(legacyAt + 1), fragment, query);
  }
  return buildSs(link, body.slice(0, at), body.slice(at + 1), fragment, query);
}

function buildSs(
  link: string,
  rawUserInfo: string,
  authority: string,
  fragment: string,
  query: Record<string, string>,
): ParsedProxy | null {
  const userInfo = rawUserInfo.includes(':')
    ? decodeURIComponentSafe(rawUserInfo)
    : ProxyLinkParser.decodeBase64(rawUserInfo);
  const sep = userInfo.indexOf(':');
  if (sep <= 0) return null;
  const method = userInfo.slice(0, sep).toLowerCase();
  const password = userInfo.slice(sep + 1);
  const cleanAuthority = authority.replace(/\/+$/, '');
  const endpoint = splitHostPort(cleanAuthority);
  if (!endpoint) return null;
  const plugin = (query['plugin'] ?? '').trim();
  const unsupported = plugin
    ? `Shadowsocks plugin '${plugin}' is not supported by this client.`
    : null;
  const name = decodeURIComponentSafe(fragment).trim() || `${endpoint[0]}:${endpoint[1]}`;
  return {
    protocol: 'SHADOWSOCKS',
    name,
    host: endpoint[0],
    port: endpoint[1],
    rawLink: link,
    credential: password,
    method,
    transport: 'tcp',
    security: 'none',
    allowInsecure: false,
    alterId: 0,
    unsupportedReason: unsupported,
  };
}

function parseHysteria2(link: string): ParsedProxy | null {
  const parts = parseUrlParts(link);
  if (!parts) return null;
  const port = parts.port ?? 443;
  const query = parseQuery(parts.rawQuery);
  const obfsRaw = query['obfs'];
  const obfs = obfsRaw && obfsRaw.toLowerCase() !== 'none' && obfsRaw.trim() ? obfsRaw : null;
  return {
    protocol: 'HYSTERIA2',
    name: nameOf(parts.rawFragment, parts.host, port),
    host: parts.host,
    port,
    rawLink: link,
    credential: decodeURIComponentSafe(parts.userInfo),
    transport: 'hysteria',
    security: (query['security'] ?? '').toLowerCase() || 'tls',
    sni: query['sni'] || query['peer'] || null,
    path: query['path'] || null,
    pcs: query['pcs'] || null,
    vcn: query['vcn'] || null,
    alpn: query['alpn'] || 'h3',
    allowInsecure: insecure(query),
    obfs,
    obfsPassword: query['obfs-password'] || query['obfs_password'] || null,
    mport: query['mport'] || null,
    pinSha256: query['pinSHA256'] || null,
    alterId: 0,
  };
}

function parseSocks(link: string): ParsedProxy | null {
  const parts = parseUrlParts(link);
  if (!parts) return null;
  const port = parts.port ?? 1080;
  return {
    protocol: 'SOCKS',
    name: nameOf(parts.rawFragment, parts.host, port),
    host: parts.host,
    port,
    rawLink: link,
    credential: decodeURIComponentSafe(parts.userInfo),
    method: 'socks5',
    transport: 'tcp',
    security: 'none',
    allowInsecure: false,
    alterId: 0,
  };
}

function parseHttpProxy(link: string): ParsedProxy | null {
  const parts = parseUrlParts(link);
  if (!parts || parts.port == null || parts.port < 1 || parts.port > 65535) return null;
  if (parts.path && parts.path !== '/') return null;
  const tls = parts.rawQuery.toLowerCase() === 'tls=1';
  if (parts.rawQuery && !tls) return null;
  return {
    protocol: 'HTTP',
    name: nameOf(parts.rawFragment, parts.host, parts.port),
    host: parts.host,
    port: parts.port,
    rawLink: link,
    credential: decodeURIComponentSafe(parts.userInfo),
    method: 'http',
    transport: 'tcp',
    security: tls ? 'tls' : 'none',
    allowInsecure: false,
    alterId: 0,
  };
}

function parseWireguard(link: string): ParsedProxy | null {
  const parts = parseUrlParts(link);
  if (!parts) return null;
  const port = parts.port ?? 51820;
  const query = parseQuery(parts.rawQuery);
  const privateKey = query['privateKey'];
  const publicKey = query['publicKey'];
  if (!privateKey || !publicKey || !publicKey.trim()) return null;
  return {
    protocol: 'WIREGUARD',
    name: nameOf(parts.rawFragment, parts.host, port),
    host: parts.host,
    port,
    rawLink: link,
    credential: privateKey,
    method: 'wireguard',
    transport: 'wireguard',
    security: 'none',
    publicKey,
    path: query['address'] || null,
    serviceName: query['dns'] || null,
    obfs: query['preSharedKey'] || null,
    extra: query['reserved'] || null,
    allowInsecure: false,
    alterId: 0,
  };
}

function parseVmess(link: string): ParsedProxy | null {
  const payload = link.slice('vmess://'.length).split('#')[0];
  const jsonText = ProxyLinkParser.decodeBase64(payload);
  if (jsonText.trim()) {
    try {
      const json = JSON.parse(jsonText) as Record<string, unknown>;
      const host = String(json.add ?? '').trim();
      const port = Number(json.port);
      const id = String(json.id ?? '').trim();
      if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !id) return null;
      const network = String(json.net ?? '').toLowerCase() || 'tcp';
      const headerType = json.type ? String(json.type) : null;
      const tls = String(json.tls ?? '').toLowerCase();
      const path = json.path ? String(json.path) : null;
      const hostHeader = json.host ? String(json.host) : null;
      const name = String(json.ps ?? '').trim() || `${host}:${port}`;
      return {
        protocol: 'VMESS',
        name,
        host,
        port,
        rawLink: link,
        credential: id,
        method: String(json.scy ?? '').trim() || 'auto',
        transport: network,
        security: tls === 'tls' ? 'tls' : tls === 'reality' ? 'reality' : 'none',
        sni: (json.sni ? String(json.sni) : null) || hostHeader,
        hostHeader,
        path,
        serviceName: network === 'grpc' ? path : null,
        mode:
          network === 'grpc'
            ? headerType
            : network === 'xhttp' || network === 'splithttp'
              ? json.mode
                ? String(json.mode)
                : headerType
              : json.mode
                ? String(json.mode)
                : null,
        extra: json.extra ? String(json.extra) : null,
        authority: json.authority ? String(json.authority) : null,
        fingerprint: json.fp ? String(json.fp) : null,
        publicKey: json.pbk ? String(json.pbk) : null,
        shortId: json.sid ? String(json.sid) : null,
        spiderX: json.spx ? String(json.spx) : null,
        pqv: json.pqv ? String(json.pqv) : null,
        pcs: json.pcs ? String(json.pcs) : null,
        vcn: json.vcn ? String(json.vcn) : null,
        alpn: json.alpn ? String(json.alpn) : null,
        allowInsecure: isTruthyFlag(String(json.allowInsecure ?? json.insecure ?? '')),
        headerType,
        alterId: Number(json.aid ?? 0) || 0,
        vmessSecurity: String(json.scy ?? '').trim() || 'auto',
      };
    } catch {
      // fall through to URI-style vmess:// parser below
    }
  }

  if (!link.includes('@')) return null;
  const parts = parseUrlParts(link);
  if (!parts || !parts.userInfo) return null;
  const port = parts.port ?? 443;
  const query = parseQuery(parts.rawQuery);
  const security = (query['security'] ?? '').toLowerCase() || 'none';
  return {
    protocol: 'VMESS',
    name: nameOf(parts.rawFragment, parts.host, port),
    host: parts.host,
    port,
    rawLink: link,
    credential: decodeURIComponentSafe(parts.userInfo),
    method: query['encryption'] || query['scy'] || 'auto',
    transport: (query['type'] ?? '').toLowerCase() || 'tcp',
    security,
    sni: query['sni'] || query['host'] || null,
    hostHeader: query['host'] || null,
    path: query['path'] || null,
    serviceName: query['serviceName'] || null,
    mode: query['mode'] || null,
    extra: query['extra'] || null,
    authority: query['authority'] || null,
    fingerprint: query['fp'] || null,
    publicKey: query['pbk'] || null,
    shortId: query['sid'] || null,
    spiderX: query['spx'] || null,
    pqv: query['pqv'] || null,
    pcs: query['pcs'] || null,
    vcn: query['vcn'] || null,
    alpn: query['alpn'] || null,
    allowInsecure: insecure(query),
    headerType: query['headerType'] || null,
    alterId: Number(query['aid'] ?? 0) || 0,
    vmessSecurity: query['encryption'] || query['scy'] || 'auto',
  };
}

function parseTuic(link: string): ParsedProxy | null {
  const parts = parseUrlParts(link);
  if (!parts || !parts.host) return null;
  const rawUser = decodeURIComponentSafe(parts.userInfo);
  const sep = rawUser.indexOf(':');
  const uuid = (sep >= 0 ? rawUser.slice(0, sep) : rawUser).trim();
  const password = sep >= 0 ? rawUser.slice(sep + 1) : '';
  if (!uuid) return null;
  const port = parts.port ?? 443;
  const query = parseQuery(parts.rawQuery);
  return {
    protocol: 'TUIC',
    name: nameOf(parts.rawFragment, parts.host, port),
    host: parts.host,
    port,
    rawLink: link,
    credential: uuid,
    tuicPassword: password,
    method: 'tuic',
    transport: 'quic',
    security: 'tls',
    sni: query['sni'] || null,
    alpn: query['alpn'] || 'h3',
    allowInsecure: insecure(query),
    congestionControl: query['congestion_control'] || query['congestionControl'] || 'bbr',
    udpRelayMode: query['udp_relay_mode'] || query['udpRelayMode'] || 'native',
    zeroRtt: isTruthyFlag(query['zero_rtt_handshake'] ?? query['reduce_rtt']),
    alterId: 0,
    unsupportedReason: null,
  };
}

const SHARE_SCHEMES = [
  'vless://',
  'vmess://',
  'trojan://',
  'ss://',
  'hysteria2://',
  'hy2://',
  'wireguard://',
  'socks://',
  'socks5://',
  'tuic://',
];

export const SubscriptionDecoder = {
  links(body: string): string[] {
    const trimmed = body.trim();
    if (!trimmed) return [];
    const isShareLink = (line: string) =>
      SHARE_SCHEMES.some((s) => line.toLowerCase().startsWith(s));
    const direct = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(isShareLink);
    if (direct.length > 0) return direct;
    const decoded = ProxyLinkParser.decodeBase64(trimmed);
    return decoded.split(/\r?\n/).map((l) => l.trim()).filter(isShareLink);
  },
};
