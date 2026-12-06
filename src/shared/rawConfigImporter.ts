import { ProxyLinkParser } from './proxyLinkParser';

type Dict = Record<string, unknown>;

const enc = (v: string): string => encodeURIComponent(v.trim());

function asDict(v: unknown): Dict | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Dict) : null;
}

function asStr(v: unknown, fallback = ''): string {
  if (v === null || v === undefined) return fallback;
  return String(v).trim();
}

function asNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^\d+$/.test(v.trim())) return Number(v.trim());
  return null;
}

function asBool(v: unknown): boolean {
  if (v === true) return true;
  if (typeof v === 'string') return ['1', 'true', 'yes'].includes(v.trim().toLowerCase());
  return v === 1;
}

function asStrArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => asStr(x)).filter(Boolean);
  if (typeof v === 'string') {
    return v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Extracts standard share links from Xray JSON, sing-box JSON, or Clash/Mihomo YAML
 * (including arrays of configs or mixed files). Every returned link is validated
 * against `ProxyLinkParser.parse`.
 */
export function extractLinksFromRawConfig(rawText: string, fileName?: string): string[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const candidates: string[] = [];

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) extractFromJsonConfig(item, candidates, fileName);
      } else {
        extractFromJsonConfig(parsed, candidates, fileName);
      }
    } catch {
      // ignore invalid JSON
    }
  } else if (/^\s*proxies\s*:/m.test(trimmed) || /\.ya?ml$/i.test(fileName ?? '')) {
    const clashNodes = parseClashProxiesYaml(trimmed);
    for (const node of clashNodes) {
      const link = clashProxyToLink(node);
      if (link) candidates.push(link);
    }
  }

  const seen = new Set<string>();
  const valid: string[] = [];
  for (const link of candidates) {
    if (seen.has(link)) continue;
    if (ProxyLinkParser.parse(link)) {
      seen.add(link);
      valid.push(link);
    }
  }
  return valid;
}

function extractFromJsonConfig(root: unknown, out: string[], fileName?: string): void {
  const obj = asDict(root);
  if (!obj) return;

  const fallbackRemark =
    asStr(obj.remarks) ||
    (fileName ? fileName.replace(/\.(json|txt|conf|ya?ml)$/i, '') : '') ||
    'Imported';

  const outbounds = Array.isArray(obj.outbounds) ? obj.outbounds : null;
  if (outbounds) {
    for (const item of outbounds) {
      const ob = asDict(item);
      if (!ob) continue;
      if (typeof ob.protocol === 'string') {
        const link = xrayOutboundToLink(ob, fallbackRemark);
        if (link) out.push(link);
      } else if (typeof ob.type === 'string') {
        const link = singBoxOutboundToLink(ob, fallbackRemark);
        if (link) out.push(link);
      }
    }
    return;
  }

  if (typeof obj.protocol === 'string') {
    const link = xrayOutboundToLink(obj, fallbackRemark);
    if (link) out.push(link);
  } else if (typeof obj.type === 'string') {
    const link = singBoxOutboundToLink(obj, fallbackRemark);
    if (link) out.push(link);
  }
}

function xrayOutboundToLink(ob: Dict, fallbackName: string): string | null {
  const proto = asStr(ob.protocol).toLowerCase();
  if (['freedom', 'blackhole', 'dns', 'loopback', 'direct', 'block'].includes(proto)) return null;

  const settings = asDict(ob.settings) ?? {};
  const stream = asDict(ob.streamSettings) ?? {};
  const tag = asStr(ob.tag);
  const label = tag && !/^proxy$/i.test(tag) ? tag : fallbackName;

  if (proto === 'wireguard') {
    const secretKey = asStr(settings.secretKey);
    const peer = Array.isArray(settings.peers) ? asDict(settings.peers[0]) : null;
    const publicKey = asStr(peer?.publicKey);
    const endpoint = asStr(peer?.endpoint);
    if (!secretKey || !publicKey || !endpoint) return null;
    const q: string[] = [`privateKey=${enc(secretKey)}`, `publicKey=${enc(publicKey)}`];
    const addrs = asStrArray(settings.address);
    if (addrs.length > 0) q.push(`address=${enc(addrs.join(','))}`);
    const psk = asStr(peer?.preSharedKey);
    if (psk) q.push(`preSharedKey=${enc(psk)}`);
    const reserved = asStrArray(settings.reserved);
    if (reserved.length > 0) q.push(`reserved=${enc(reserved.join(','))}`);
    return `wireguard://${endpoint}?${q.join('&')}#${enc(label)}`;
  }

  const streamParams = xrayStreamToQuery(stream);

  if (proto === 'vless') {
    const vnext = Array.isArray(settings.vnext) ? asDict(settings.vnext[0]) : null;
    const user = vnext && Array.isArray(vnext.users) ? asDict(vnext.users[0]) : null;
    const host = asStr(vnext?.address);
    const port = asNum(vnext?.port);
    const uuid = asStr(user?.id);
    if (!host || !port || !uuid) return null;
    const q = [...streamParams];
    const flow = asStr(user?.flow);
    if (flow) q.push(`flow=${enc(flow)}`);
    const encryption = asStr(user?.encryption);
    if (encryption && encryption !== 'none') q.push(`encryption=${enc(encryption)}`);
    return `vless://${enc(uuid)}@${host}:${port}?${q.join('&')}#${enc(label)}`;
  }

  if (proto === 'vmess') {
    const vnext = Array.isArray(settings.vnext) ? asDict(settings.vnext[0]) : null;
    const user = vnext && Array.isArray(vnext.users) ? asDict(vnext.users[0]) : null;
    const host = asStr(vnext?.address);
    const port = asNum(vnext?.port);
    const uuid = asStr(user?.id);
    if (!host || !port || !uuid) return null;
    const payload = buildVmessPayload({
      name: label,
      host,
      port,
      uuid,
      aid: asNum(user?.alterId) ?? 0,
      scy: asStr(user?.security, 'auto'),
      stream,
    });
    return 'vmess://' + ProxyLinkParser.encodeBase64(JSON.stringify(payload));
  }

  if (proto === 'trojan') {
    const srv = Array.isArray(settings.servers) ? asDict(settings.servers[0]) : null;
    const host = asStr(srv?.address);
    const port = asNum(srv?.port);
    const password = asStr(srv?.password);
    if (!host || !port || !password) return null;
    return `trojan://${enc(password)}@${host}:${port}?${streamParams.join('&')}#${enc(label)}`;
  }

  if (proto === 'shadowsocks') {
    const srv = Array.isArray(settings.servers) ? asDict(settings.servers[0]) : null;
    const host = asStr(srv?.address);
    const port = asNum(srv?.port);
    const password = asStr(srv?.password);
    const method = asStr(srv?.method, 'aes-256-gcm');
    if (!host || !port || !password) return null;
    const userInfo = ProxyLinkParser.encodeBase64(`${method}:${password}`);
    return `ss://${userInfo}@${host}:${port}#${enc(label)}`;
  }

  if (proto === 'hysteria' || proto === 'hysteria2') {
    const host = asStr(settings.address);
    const port = asNum(settings.port);
    const hySettings = asDict(stream.hysteriaSettings);
    const password = asStr(hySettings?.auth || settings.password);
    if (!host || !port || !password) return null;
    const tls = asDict(stream.tlsSettings) ?? {};
    const q: string[] = [];
    const sni = asStr(tls.serverName);
    if (sni) q.push(`sni=${enc(sni)}`);
    if (asBool(tls.allowInsecure)) q.push('insecure=1');
    const pcs = asStr(tls.pinnedPeerCertSha256);
    if (pcs) q.push(`pcs=${enc(pcs)}`);
    const vcn = asStr(tls.verifyPeerCertByName);
    if (vcn) q.push(`vcn=${enc(vcn)}`);
    const finalmask = asDict(stream.finalmask);
    const udpMask = finalmask && Array.isArray(finalmask.udp) ? asDict(finalmask.udp[0]) : null;
    const obfs = asStr(udpMask?.type);
    const obfsPw = asStr(asDict(udpMask?.settings)?.password);
    if (obfs && obfsPw) {
      q.push(`obfs=${enc(obfs)}`, `obfs-password=${enc(obfsPw)}`);
    }
    const qs = q.length > 0 ? `?${q.join('&')}` : '';
    return `hysteria2://${enc(password)}@${host}:${port}${qs}#${enc(label)}`;
  }

  if (proto === 'socks' || proto === 'http') {
    const srv = Array.isArray(settings.servers) ? asDict(settings.servers[0]) : null;
    const host = asStr(srv?.address);
    const port = asNum(srv?.port);
    if (!host || !port) return null;
    const user = srv && Array.isArray(srv.users) ? asDict(srv.users[0]) : null;
    const auth = user && asStr(user.user) ? `${enc(asStr(user.user))}:${enc(asStr(user.pass))}@` : '';
    const tlsQuery = proto === 'http' && asStr(stream.security).toLowerCase() === 'tls' ? '?tls=1' : '';
    return `${proto}://${auth}${host}:${port}${tlsQuery}#${enc(label)}`;
  }

  return null;
}

function xrayStreamToQuery(stream: Dict): string[] {
  const network = asStr(stream.network, 'tcp').toLowerCase();
  const sec = asStr(stream.security, 'none').toLowerCase();
  const q: string[] = [`type=${enc(network || 'tcp')}`];

  if (network === 'ws') {
    const ws = asDict(stream.wsSettings) ?? {};
    const path = asStr(ws.path);
    const host = asStr(ws.host || asDict(ws.headers)?.Host);
    if (path) q.push(`path=${enc(path)}`);
    if (host) q.push(`host=${enc(host)}`);
  } else if (network === 'xhttp' || network === 'splithttp') {
    const xh = asDict(stream.xhttpSettings) ?? {};
    if (asStr(xh.path)) q.push(`path=${enc(asStr(xh.path))}`);
    if (asStr(xh.host)) q.push(`host=${enc(asStr(xh.host))}`);
    if (asStr(xh.mode)) q.push(`mode=${enc(asStr(xh.mode))}`);
    if (xh.extra && typeof xh.extra === 'object') q.push(`extra=${enc(JSON.stringify(xh.extra))}`);
  } else if (network === 'httpupgrade') {
    const hu = asDict(stream.httpupgradeSettings) ?? {};
    if (asStr(hu.path)) q.push(`path=${enc(asStr(hu.path))}`);
    if (asStr(hu.host)) q.push(`host=${enc(asStr(hu.host))}`);
  } else if (network === 'h2' || network === 'http') {
    const h2 = asDict(stream.httpSettings) ?? {};
    if (asStr(h2.path)) q.push(`path=${enc(asStr(h2.path))}`);
    const hosts = asStrArray(h2.host);
    if (hosts.length > 0) q.push(`host=${enc(hosts[0])}`);
  } else if (network === 'grpc') {
    const grpc = asDict(stream.grpcSettings) ?? {};
    if (asStr(grpc.serviceName)) q.push(`serviceName=${enc(asStr(grpc.serviceName))}`);
    if (asStr(grpc.authority)) q.push(`authority=${enc(asStr(grpc.authority))}`);
    if (asBool(grpc.multiMode)) q.push('mode=multi');
  }

  if (sec === 'tls') {
    const tls = asDict(stream.tlsSettings) ?? {};
    q.push('security=tls');
    if (asStr(tls.serverName)) q.push(`sni=${enc(asStr(tls.serverName))}`);
    if (asStr(tls.fingerprint)) q.push(`fp=${enc(asStr(tls.fingerprint))}`);
    const alpn = asStrArray(tls.alpn);
    if (alpn.length > 0) q.push(`alpn=${enc(alpn.join(','))}`);
    if (asBool(tls.allowInsecure)) q.push('allowInsecure=1');
    if (asStr(tls.pinnedPeerCertSha256)) q.push(`pcs=${enc(asStr(tls.pinnedPeerCertSha256))}`);
    if (asStr(tls.verifyPeerCertByName)) q.push(`vcn=${enc(asStr(tls.verifyPeerCertByName))}`);
  } else if (sec === 'reality') {
    const real = asDict(stream.realitySettings) ?? {};
    q.push('security=reality');
    if (asStr(real.serverName)) q.push(`sni=${enc(asStr(real.serverName))}`);
    if (asStr(real.fingerprint)) q.push(`fp=${enc(asStr(real.fingerprint))}`);
    if (asStr(real.publicKey)) q.push(`pbk=${enc(asStr(real.publicKey))}`);
    if (asStr(real.shortId)) q.push(`sid=${enc(asStr(real.shortId))}`);
    if (asStr(real.spiderX)) q.push(`spx=${enc(asStr(real.spiderX))}`);
    if (asStr(real.mldsa65Verify)) q.push(`pqv=${enc(asStr(real.mldsa65Verify))}`);
  } else {
    q.push('security=none');
  }

  return q;
}

function buildVmessPayload(opts: {
  name: string;
  host: string;
  port: number;
  uuid: string;
  aid: number;
  scy: string;
  stream: Dict;
}): Record<string, string> {
  const network = asStr(opts.stream.network, 'tcp').toLowerCase();
  const sec = asStr(opts.stream.security).toLowerCase();
  const tls = asDict(opts.stream.tlsSettings) ?? {};
  const payload: Record<string, string> = {
    v: '2',
    ps: opts.name,
    add: opts.host,
    port: String(opts.port),
    id: opts.uuid,
    aid: String(opts.aid),
    scy: opts.scy || 'auto',
    net: network || 'tcp',
    type: 'none',
    tls: sec === 'tls' ? 'tls' : '',
  };
  if (network === 'ws') {
    const ws = asDict(opts.stream.wsSettings) ?? {};
    if (asStr(ws.path)) payload.path = asStr(ws.path);
    const h = asStr(ws.host || asDict(ws.headers)?.Host);
    if (h) payload.host = h;
  } else if (network === 'grpc') {
    const grpc = asDict(opts.stream.grpcSettings) ?? {};
    if (asStr(grpc.serviceName)) payload.path = asStr(grpc.serviceName);
    if (asBool(grpc.multiMode)) payload.type = 'multi';
  }
  if (sec === 'tls') {
    if (asStr(tls.serverName)) payload.sni = asStr(tls.serverName);
    if (asStr(tls.fingerprint)) payload.fp = asStr(tls.fingerprint);
    const alpn = asStrArray(tls.alpn);
    if (alpn.length > 0) payload.alpn = alpn.join(',');
    if (asBool(tls.allowInsecure)) payload.allowInsecure = '1';
    if (asStr(tls.pinnedPeerCertSha256)) payload.pcs = asStr(tls.pinnedPeerCertSha256);
    if (asStr(tls.verifyPeerCertByName)) payload.vcn = asStr(tls.verifyPeerCertByName);
  }
  return payload;
}

function singBoxOutboundToLink(ob: Dict, fallbackName: string): string | null {
  const type = asStr(ob.type).toLowerCase();
  if (['direct', 'block', 'dns', 'selector', 'urltest'].includes(type)) return null;

  const host = asStr(ob.server);
  const port = asNum(ob.server_port);
  const tag = asStr(ob.tag);
  const label = tag && !/^proxy$/i.test(tag) ? tag : fallbackName;

  if (type === 'wireguard') {
    const priv = asStr(ob.private_key);
    const peer = Array.isArray(ob.peers) ? asDict(ob.peers[0]) : null;
    const pub = asStr(ob.peer_public_key || peer?.public_key);
    const h = host || asStr(peer?.address);
    const p = port ?? asNum(peer?.port);
    if (!h || !p || !priv || !pub) return null;
    const q: string[] = [`privateKey=${enc(priv)}`, `publicKey=${enc(pub)}`];
    const addrs = asStrArray(ob.local_address || ob.address);
    if (addrs.length > 0) q.push(`address=${enc(addrs.join(','))}`);
    const psk = asStr(ob.pre_shared_key || peer?.pre_shared_key);
    if (psk) q.push(`preSharedKey=${enc(psk)}`);
    const reserved = asStrArray(ob.reserved || peer?.reserved);
    if (reserved.length > 0) q.push(`reserved=${enc(reserved.join(','))}`);
    return `wireguard://${h}:${p}?${q.join('&')}#${enc(label)}`;
  }

  if (!host || !port) return null;

  const tls = asDict(ob.tls);
  const reality = asDict(tls?.reality);
  const utls = asDict(tls?.utls);
  const transport = asDict(ob.transport);
  const netType = asStr(transport?.type, 'tcp').toLowerCase();

  const buildSbQuery = (): string[] => {
    const q: string[] = [`type=${enc(netType || 'tcp')}`];
    if (netType === 'ws' || netType === 'httpupgrade' || netType === 'http') {
      if (asStr(transport?.path)) q.push(`path=${enc(asStr(transport?.path))}`);
      const headers = asDict(transport?.headers);
      const h = asStrArray(transport?.host)[0] || asStr(headers?.Host);
      if (h) q.push(`host=${enc(h)}`);
    } else if (netType === 'grpc') {
      if (asStr(transport?.service_name)) q.push(`serviceName=${enc(asStr(transport?.service_name))}`);
    }
    if (asBool(tls?.enabled)) {
      if (asBool(reality?.enabled)) {
        q.push('security=reality');
        if (asStr(tls?.server_name)) q.push(`sni=${enc(asStr(tls?.server_name))}`);
        if (asStr(utls?.fingerprint)) q.push(`fp=${enc(asStr(utls?.fingerprint))}`);
        if (asStr(reality?.public_key)) q.push(`pbk=${enc(asStr(reality?.public_key))}`);
        if (asStr(reality?.short_id)) q.push(`sid=${enc(asStr(reality?.short_id))}`);
      } else {
        q.push('security=tls');
        if (asStr(tls?.server_name)) q.push(`sni=${enc(asStr(tls?.server_name))}`);
        if (asStr(utls?.fingerprint)) q.push(`fp=${enc(asStr(utls?.fingerprint))}`);
        const alpn = asStrArray(tls?.alpn);
        if (alpn.length > 0) q.push(`alpn=${enc(alpn.join(','))}`);
        if (asBool(tls?.insecure)) q.push('allowInsecure=1');
      }
    } else {
      q.push('security=none');
    }
    return q;
  };

  if (type === 'vless') {
    const uuid = asStr(ob.uuid);
    if (!uuid) return null;
    const q = buildSbQuery();
    if (asStr(ob.flow)) q.push(`flow=${enc(asStr(ob.flow))}`);
    return `vless://${enc(uuid)}@${host}:${port}?${q.join('&')}#${enc(label)}`;
  }

  if (type === 'trojan') {
    const pw = asStr(ob.password);
    if (!pw) return null;
    return `trojan://${enc(pw)}@${host}:${port}?${buildSbQuery().join('&')}#${enc(label)}`;
  }

  if (type === 'vmess') {
    const uuid = asStr(ob.uuid);
    if (!uuid) return null;
    return `vmess://${enc(uuid)}@${host}:${port}?${buildSbQuery().join('&')}#${enc(label)}`;
  }

  if (type === 'shadowsocks') {
    const pw = asStr(ob.password);
    const method = asStr(ob.method, 'aes-256-gcm');
    if (!pw) return null;
    return `ss://${ProxyLinkParser.encodeBase64(`${method}:${pw}`)}@${host}:${port}#${enc(label)}`;
  }

  if (type === 'hysteria2') {
    const pw = asStr(ob.password);
    if (!pw) return null;
    const q: string[] = [];
    if (asStr(tls?.server_name)) q.push(`sni=${enc(asStr(tls?.server_name))}`);
    if (asBool(tls?.insecure)) q.push('insecure=1');
    const obfs = asDict(ob.obfs);
    if (obfs && asStr(obfs.type) && asStr(obfs.password)) {
      q.push(`obfs=${enc(asStr(obfs.type))}`, `obfs-password=${enc(asStr(obfs.password))}`);
    }
    const qs = q.length > 0 ? `?${q.join('&')}` : '';
    return `hysteria2://${enc(pw)}@${host}:${port}${qs}#${enc(label)}`;
  }

  if (type === 'tuic') {
    const uuid = asStr(ob.uuid);
    if (!uuid) return null;
    const pw = asStr(ob.password);
    const q: string[] = [
      `congestion_control=${enc(asStr(ob.congestion_control, 'bbr'))}`,
      `udp_relay_mode=${enc(asStr(ob.udp_relay_mode, 'native'))}`,
    ];
    if (asStr(tls?.server_name)) q.push(`sni=${enc(asStr(tls?.server_name))}`);
    const alpn = asStrArray(tls?.alpn);
    if (alpn.length > 0) q.push(`alpn=${enc(alpn.join(','))}`);
    if (asBool(ob.zero_rtt_handshake)) q.push('zero_rtt_handshake=1');
    if (asBool(tls?.insecure)) q.push('allow_insecure=1');
    return `tuic://${enc(uuid)}:${enc(pw)}@${host}:${port}?${q.join('&')}#${enc(label)}`;
  }

  if (type === 'socks' || type === 'http') {
    const u = asStr(ob.username);
    const p = asStr(ob.password);
    const auth = u ? `${enc(u)}:${enc(p)}@` : '';
    const tq = type === 'http' && asBool(tls?.enabled) ? '?tls=1' : '';
    return `${type}://${auth}${host}:${port}${tq}#${enc(label)}`;
  }

  return null;
}

function unquoteYaml(val: string): string {
  const s = val.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function parseFlowYamlScalar(raw: string): unknown {
  const s = raw.trim();
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^\d+$/.test(s)) return Number(s);
  if (s.startsWith('[') && s.endsWith(']')) {
    return splitTopLevel(s.slice(1, -1)).map((item) => parseFlowYamlScalar(item));
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    return parseFlowYamlObject(s.slice(1, -1));
  }
  return unquoteYaml(s);
}

function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let depthCurly = 0;
  let depthSquare = 0;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      cur += ch;
      if (ch === quote && text[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === '{') {
      depthCurly++;
      cur += ch;
    } else if (ch === '}') {
      depthCurly = Math.max(0, depthCurly - 1);
      cur += ch;
    } else if (ch === '[') {
      depthSquare++;
      cur += ch;
    } else if (ch === ']') {
      depthSquare = Math.max(0, depthSquare - 1);
      cur += ch;
    } else if (ch === ',' && depthCurly === 0 && depthSquare === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseFlowYamlObject(inner: string): Dict {
  const out: Dict = {};
  for (const part of splitTopLevel(inner)) {
    const colon = part.indexOf(':');
    if (colon <= 0) continue;
    const key = unquoteYaml(part.slice(0, colon));
    const val = part.slice(colon + 1);
    out[key] = parseFlowYamlScalar(val);
  }
  return out;
}

function stripYamlComment(line: string): string {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote && line[i - 1] !== '\\') quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function parseClashProxiesYaml(yaml: string): Dict[] {
  const lines = yaml.split(/\r?\n/);
  const result: Dict[] = [];
  let inProxies = false;
  let proxiesIndent = 0;
  let current: Dict | null = null;
  let nestedKey: string | null = null;
  let nestedIndent = 0;

  const flush = () => {
    if (current) {
      result.push(current);
      current = null;
      nestedKey = null;
    }
  };

  for (const rawLine of lines) {
    const cleaned = stripYamlComment(rawLine);
    if (!cleaned.trim()) continue;
    const indent = cleaned.search(/\S/);
    const content = cleaned.trim();

    if (!inProxies) {
      if (/^proxies\s*:\s*$/i.test(content)) {
        inProxies = true;
        proxiesIndent = indent;
      }
      continue;
    }

    if (indent <= proxiesIndent && !content.startsWith('-')) {
      flush();
      break;
    }

    if (content.startsWith('-')) {
      flush();
      const afterDash = content.slice(1).trim();
      if (afterDash.startsWith('{') && afterDash.endsWith('}')) {
        result.push(parseFlowYamlObject(afterDash.slice(1, -1)));
      } else {
        current = {};
        const colon = afterDash.indexOf(':');
        if (colon > 0) {
          const k = unquoteYaml(afterDash.slice(0, colon));
          const v = afterDash.slice(colon + 1).trim();
          current[k] = parseFlowYamlScalar(v);
        }
      }
      continue;
    }

    if (!current) continue;

    if (nestedKey && indent <= nestedIndent) {
      nestedKey = null;
    }

    if (nestedKey && content.startsWith('-')) {
      const targetArr = Array.isArray(current[nestedKey]) ? (current[nestedKey] as unknown[]) : [];
      targetArr.push(parseFlowYamlScalar(content.slice(1)));
      current[nestedKey] = targetArr;
      continue;
    }

    const colon = content.indexOf(':');
    if (colon <= 0) continue;
    const k = unquoteYaml(content.slice(0, colon));
    const v = content.slice(colon + 1).trim();

    if (!v) {
      nestedKey = k;
      nestedIndent = indent;
      if (!current[k]) current[k] = {};
      continue;
    }

    if (nestedKey && indent > nestedIndent) {
      const parent = asDict(current[nestedKey]) ?? {};
      parent[k] = parseFlowYamlScalar(v);
      current[nestedKey] = parent;
    } else {
      nestedKey = null;
      current[k] = parseFlowYamlScalar(v);
    }
  }

  flush();
  return result;
}

function clashProxyToLink(node: Dict): string | null {
  const type = asStr(node.type).toLowerCase();
  const host = asStr(node.server);
  const port = asNum(node.port);
  const name = asStr(node.name, host && port ? `${host}:${port}` : 'Imported');
  if (!host || !port) return null;

  const netType = asStr(node.network, 'tcp').toLowerCase();
  const fp = asStr(node['client-fingerprint']);
  const alpn = asStrArray(node.alpn);
  const skipCert = asBool(node['skip-cert-verify']);
  const sni = asStr(node.servername || node.sni);
  const reality = asDict(node['reality-opts']);
  const wsOpts = asDict(node['ws-opts']);
  const grpcOpts = asDict(node['grpc-opts']);

  if (type === 'ss') {
    const cipher = asStr(node.cipher);
    const pw = asStr(node.password);
    if (!cipher || !pw) return null;
    return `ss://${ProxyLinkParser.encodeBase64(`${cipher}:${pw}`)}@${host}:${port}#${enc(name)}`;
  }

  if (type === 'vmess') {
    const uuid = asStr(node.uuid);
    if (!uuid) return null;
    const wsHeaders = asDict(wsOpts?.headers);
    const payload: Record<string, string> = {
      v: '2',
      ps: name,
      add: host,
      port: String(port),
      id: uuid,
      aid: String(asNum(node.alterId) ?? 0),
      scy: asStr(node.cipher, 'auto'),
      net: netType || 'tcp',
      type: 'none',
      tls: asBool(node.tls) ? 'tls' : '',
    };
    if (wsOpts && asStr(wsOpts.path)) payload.path = asStr(wsOpts.path);
    if (wsHeaders && asStr(wsHeaders.Host)) payload.host = asStr(wsHeaders.Host);
    if (grpcOpts && asStr(grpcOpts['grpc-service-name'])) payload.path = asStr(grpcOpts['grpc-service-name']);
    if (sni) payload.sni = sni;
    if (fp) payload.fp = fp;
    if (alpn.length > 0) payload.alpn = alpn.join(',');
    if (skipCert) payload.allowInsecure = '1';
    return 'vmess://' + ProxyLinkParser.encodeBase64(JSON.stringify(payload));
  }

  if (type === 'vless' || type === 'trojan') {
    const cred = type === 'vless' ? asStr(node.uuid) : asStr(node.password);
    if (!cred) return null;
    const q: string[] = [`type=${enc(netType || 'tcp')}`];
    if (netType === 'ws' && wsOpts) {
      if (asStr(wsOpts.path)) q.push(`path=${enc(asStr(wsOpts.path))}`);
      const h = asStr(asDict(wsOpts.headers)?.Host);
      if (h) q.push(`host=${enc(h)}`);
    } else if (netType === 'grpc' && grpcOpts) {
      if (asStr(grpcOpts['grpc-service-name'])) q.push(`serviceName=${enc(asStr(grpcOpts['grpc-service-name']))}`);
    }
    if (type === 'vless' && asStr(node.flow)) q.push(`flow=${enc(asStr(node.flow))}`);
    if (reality && asStr(reality['public-key'])) {
      q.push('security=reality', `pbk=${enc(asStr(reality['public-key']))}`);
      if (asStr(reality['short-id'])) q.push(`sid=${enc(asStr(reality['short-id']))}`);
      if (sni) q.push(`sni=${enc(sni)}`);
      if (fp) q.push(`fp=${enc(fp)}`);
    } else if (type === 'trojan' || asBool(node.tls)) {
      q.push('security=tls');
      if (sni) q.push(`sni=${enc(sni)}`);
      if (fp) q.push(`fp=${enc(fp)}`);
      if (alpn.length > 0) q.push(`alpn=${enc(alpn.join(','))}`);
      if (skipCert) q.push('allowInsecure=1');
    } else {
      q.push('security=none');
    }
    return `${type}://${enc(cred)}@${host}:${port}?${q.join('&')}#${enc(name)}`;
  }

  if (type === 'hysteria2') {
    const pw = asStr(node.password);
    if (!pw) return null;
    const q: string[] = [];
    if (sni) q.push(`sni=${enc(sni)}`);
    if (skipCert) q.push('insecure=1');
    if (asStr(node.obfs) && asStr(node['obfs-password'])) {
      q.push(`obfs=${enc(asStr(node.obfs))}`, `obfs-password=${enc(asStr(node['obfs-password']))}`);
    }
    const qs = q.length > 0 ? `?${q.join('&')}` : '';
    return `hysteria2://${enc(pw)}@${host}:${port}${qs}#${enc(name)}`;
  }

  if (type === 'tuic') {
    const uuid = asStr(node.uuid);
    if (!uuid) return null;
    const pw = asStr(node.password);
    const q: string[] = [
      `congestion_control=${enc(asStr(node['congestion-controller'], 'bbr'))}`,
      `udp_relay_mode=${enc(asStr(node['udp-relay-mode'], 'native'))}`,
    ];
    if (sni) q.push(`sni=${enc(sni)}`);
    if (alpn.length > 0) q.push(`alpn=${enc(alpn.join(','))}`);
    if (asBool(node['reduce-rtt'])) q.push('zero_rtt_handshake=1');
    if (skipCert) q.push('allow_insecure=1');
    return `tuic://${enc(uuid)}:${enc(pw)}@${host}:${port}?${q.join('&')}#${enc(name)}`;
  }

  if (type === 'wireguard') {
    const priv = asStr(node['private-key']);
    const pub = asStr(node['public-key']);
    if (!priv || !pub) return null;
    const q: string[] = [`privateKey=${enc(priv)}`, `publicKey=${enc(pub)}`];
    const ip = asStr(node.ip);
    if (ip) q.push(`address=${enc(ip.includes('/') ? ip : `${ip}/32`)}`);
    if (asStr(node['preshared-key'])) q.push(`preSharedKey=${enc(asStr(node['preshared-key']))}`);
    const reserved = asStrArray(node.reserved);
    if (reserved.length > 0) q.push(`reserved=${enc(reserved.join(','))}`);
    return `wireguard://${host}:${port}?${q.join('&')}#${enc(name)}`;
  }

  if (type === 'socks5' || type === 'http') {
    const scheme = type === 'socks5' ? 'socks5' : 'http';
    const u = asStr(node.username);
    const p = asStr(node.password);
    const auth = u ? `${enc(u)}:${enc(p)}@` : '';
    const tq = scheme === 'http' && asBool(node.tls) ? '?tls=1' : '';
    return `${scheme}://${auth}${host}:${port}${tq}#${enc(name)}`;
  }

  return null;
}
