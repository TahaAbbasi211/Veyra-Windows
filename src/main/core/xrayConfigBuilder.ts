import net from 'node:net';
import { ProxyLinkParser, type ParsedProxy } from '@shared/proxyLinkParser';
import type { AppPreferences, DnsMode, RoutingRule, Server } from '@shared/types';

export type XrayBuildMode = 'proxy' | 'tun-upstream' | 'xray-tun' | 'probe';

export interface XrayBuildOptions {
  mode: XrayBuildMode;
  preferences: AppPreferences;
  geoDataAvailable?: boolean;
  probePort?: number;
}

const USER_LEVEL = 8;

const PRIVATE_IP_CIDRS = [
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '::1/128',
  'fc00::/7',
  'fe80::/10',
];

function stripBrackets(host: string): string {
  return host.trim().replace(/^\[|\]$/g, '');
}

function isIpLiteral(host: string): boolean {
  return net.isIP(stripBrackets(host)) !== 0;
}

export function dnsServersForMode(mode: DnsMode, customDns: string): string[] {
  switch (mode) {
    case 'CLOUDFLARE':
      return ['1.1.1.1', '1.0.0.1'];
    case 'GOOGLE':
      return ['8.8.8.8', '8.8.4.4'];
    case 'ADGUARD':
      return ['94.140.14.14', '94.140.15.15'];
    case 'CUSTOM': {
      const list = customDns
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return list.length > 0 ? list : ['1.1.1.1', '8.8.8.8'];
    }
    case 'AUTOMATIC':
    default:
      return ['1.1.1.1', '8.8.8.8'];
  }
}

function tunAdapterDnsIps(mode: DnsMode, customDns: string): string[] {
  const ips = dnsServersForMode(mode, customDns)
    .map(stripBrackets)
    .filter((s) => isIpLiteral(s));
  return ips.length > 0 ? ips : ['1.1.1.1', '8.8.8.8'];
}

function resolveRemoteXrayDns(mode: DnsMode, customDns: string): string[] {
  switch (mode) {
    case 'CLOUDFLARE':
      return ['https://1.1.1.1/dns-query', 'tcp://1.0.0.1'];
    case 'GOOGLE':
      return ['https://8.8.8.8/dns-query', 'tcp://8.8.4.4'];
    case 'ADGUARD':
      return ['https://94.140.14.14/dns-query', 'tcp://94.140.15.15'];
    case 'CUSTOM': {
      const rawItems = customDns
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const mapped: string[] = [];
      for (const item of rawItems) {
        if (item.includes('://') || item.toLowerCase() === 'localhost') {
          mapped.push(item);
        } else if (isIpLiteral(item)) {
          const bare = stripBrackets(item);
          mapped.push(`tcp://${bare.includes(':') ? `[${bare}]` : bare}`);
        }
      }
      return mapped.length > 0 ? mapped : ['https://1.1.1.1/dns-query', 'tcp://8.8.8.8'];
    }
    case 'AUTOMATIC':
    default:
      return ['https://1.1.1.1/dns-query', 'tcp://8.8.8.8'];
  }
}

function buildXrayDnsServers(
  mode: XrayBuildMode,
  proxy: ParsedProxy,
  prefs: AppPreferences,
  geoAvailable: boolean,
): unknown[] {
  const servers: unknown[] = [];

  if (!isIpLiteral(proxy.host)) {
    if (mode === 'xray-tun') {
      servers.push(
        { address: 'tcp+local://1.1.1.1', domains: [`full:${proxy.host}`] },
        { address: 'tcp+local://8.8.8.8', domains: [`full:${proxy.host}`], skipFallback: true },
      );
    } else {
      servers.push({
        address: 'localhost',
        domains: [`full:${proxy.host}`],
        skipFallback: true,
      });
    }
  }

  if (mode !== 'xray-tun') {
    if (prefs.routingPreset === 'bypass_ir') {
      servers.push({
        address: 'localhost',
        domains: geoAvailable ? ['geosite:category-ir', 'regexp:.*\\.ir$'] : ['regexp:.*\\.ir$'],
        skipFallback: true,
      });
    } else if (prefs.routingPreset === 'bypass_cn') {
      servers.push({
        address: 'localhost',
        domains: geoAvailable ? ['geosite:cn', 'regexp:.*\\.cn$'] : ['regexp:.*\\.cn$'],
        skipFallback: true,
      });
    }
  }

  servers.push(...resolveRemoteXrayDns(prefs.dnsMode, prefs.customDns));
  return servers;
}

export function buildXrayConfig(server: Server, options: XrayBuildOptions): Record<string, unknown> {
  const proxy = ProxyLinkParser.parse(server.rawLink);
  if (!proxy) {
    throw new Error('This server has no valid share link. Remove it and import the subscription again.');
  }
  if (proxy.unsupportedReason) {
    throw new Error(proxy.unsupportedReason);
  }
  if (!proxy.host.trim()) {
    throw new Error('The server address is empty.');
  }
  if (proxy.port < 1 || proxy.port > 65535) {
    throw new Error('The server port is invalid.');
  }
  if (!proxy.credential && proxy.protocol !== 'SOCKS' && proxy.protocol !== 'HTTP') {
    throw new Error('The server credential is missing from its share link.');
  }
  if (proxy.pinSha256 && proxy.pinSha256.trim()) {
    throw new Error('Certificate pinning (pinSHA256) is not supported by this client.');
  }

  const prefs = options.preferences;
  const geoAvailable = options.geoDataAvailable ?? true;
  const isProbe = options.mode === 'probe';
  const listenAddr = prefs.inbounds.allowLan ? '0.0.0.0' : '127.0.0.1';

  const inbounds: Record<string, unknown>[] = [];
  if (isProbe) {
    inbounds.push({
      tag: 'http-probe',
      listen: '127.0.0.1',
      port: options.probePort ?? 21100,
      protocol: 'http',
      settings: { allowTransparent: false },
    });
  } else {
    if (options.mode === 'xray-tun') {
      const dnsServers = tunAdapterDnsIps(prefs.dnsMode, prefs.customDns);
      inbounds.push({
        tag: 'tun-in',
        protocol: 'tun',
        settings: {
          name: prefs.tun.interfaceName || 'xray0',
          desc: 'Wintun',
          mtu: prefs.tun.mtu || 1500,
          gateway: prefs.ipv6Enabled ? ['10.0.0.1/16', 'fc00::1/64'] : ['10.0.0.1/16'],
          dns: dnsServers,
          autoSystemRoutingTable: prefs.ipv6Enabled ? ['0.0.0.0/0', '::/0'] : ['0.0.0.0/0'],
          autoOutboundsInterface: 'auto',
          userLevel: USER_LEVEL,
        },
        sniffing: prefs.sniffingEnabled
          ? { enabled: true, destOverride: ['http', 'tls', 'quic'], routeOnly: false }
          : { enabled: false },
      });
    }

    inbounds.push({
      tag: 'socks-in',
      listen: listenAddr,
      port: prefs.inbounds.socksPort,
      protocol: 'socks',
      settings: {
        auth: 'noauth',
        udp: true,
        userLevel: USER_LEVEL,
      },
      sniffing: prefs.sniffingEnabled
        ? { enabled: true, destOverride: ['http', 'tls', 'quic'], routeOnly: false }
        : { enabled: false },
    });

    inbounds.push({
      tag: 'http-in',
      listen: listenAddr,
      port: prefs.inbounds.httpPort,
      protocol: 'http',
      settings: {
        allowTransparent: false,
        userLevel: USER_LEVEL,
      },
      sniffing: prefs.sniffingEnabled
        ? { enabled: true, destOverride: ['http', 'tls', 'quic'], routeOnly: false }
        : { enabled: false },
    });

    inbounds.push({
      tag: 'api',
      listen: '127.0.0.1',
      port: prefs.inbounds.apiPort,
      protocol: 'dokodemo-door',
      settings: { address: '127.0.0.1' },
    });
  }

  const useFragment =
    !isProbe &&
    prefs.fragment.enabled &&
    proxy.protocol !== 'WIREGUARD' &&
    proxy.protocol !== 'HYSTERIA2';

  const useNoise = !isProbe && proxy.protocol === 'WIREGUARD' && Boolean(prefs.noise?.enabled);

  const outbounds: Record<string, unknown>[] = [
    buildProxyOutbound(proxy, prefs, useFragment, useNoise),
    {
      tag: 'direct',
      protocol: 'freedom',
      settings: {},
      streamSettings: {
        sockopt: {
          domainStrategy: prefs.ipv6Enabled ? 'UseIP' : 'UseIPv4',
        },
      },
    },
    { tag: 'block', protocol: 'blackhole', settings: {} },
  ];

  if (useNoise) {
    outbounds.push({
      tag: 'noise',
      protocol: 'freedom',
      settings: {
        noises: [
          {
            type: prefs.noise.type || 'rand',
            packet: prefs.noise.packet || '10-20',
            delay: prefs.noise.delay || '10-16',
          },
        ],
      },
    });
  }

  if (!isProbe && options.mode === 'xray-tun' && prefs.tun.dnsHijack) {
    outbounds.push({ tag: 'dns-out', protocol: 'dns' });
  }

  if (useFragment) {
    outbounds.push({
      tag: 'fragment',
      protocol: 'freedom',
      settings: {
        domainStrategy: 'AsIs',
        fragment: {
          packets: prefs.fragment.packets || 'tlshello',
          length: prefs.fragment.length || '10-20',
          interval: prefs.fragment.interval || '10-20',
        },
      },
      streamSettings: {
        sockopt: {
          tcpNoDelay: true,
          tcpKeepAliveIdle: 100,
        },
      },
    });
  }

  const rules: Record<string, unknown>[] = [];
  if (!isProbe) {
    rules.push({
      type: 'field',
      inboundTag: ['api'],
      outboundTag: 'api',
    });
    if (isIpLiteral(proxy.host)) {
      rules.push({
        type: 'field',
        ip: [stripBrackets(proxy.host)],
        outboundTag: 'direct',
      });
    } else {
      rules.push({
        type: 'field',
        domain: [`full:${proxy.host}`],
        outboundTag: 'direct',
      });
    }
    if (options.mode === 'xray-tun' && prefs.tun.dnsHijack) {
      rules.push({
        type: 'field',
        inboundTag: ['tun-in'],
        port: 53,
        outboundTag: 'dns-out',
      });
    }
  }

  if (prefs.blockAds && geoAvailable) {
    rules.push({
      type: 'field',
      domain: ['geosite:category-ads-all'],
      outboundTag: 'block',
    });
  }

  // User custom rules
  for (const r of prefs.routingRules) {
    if (!r.enabled) continue;
    const ruleObj = mapUserRuleToXray(r, geoAvailable);
    if (ruleObj) rules.push(ruleObj);
  }

  // Preset routing
  if (prefs.bypassLan || prefs.routingPreset !== 'global') {
    const directIps: string[] = [];
    if (prefs.bypassLan || prefs.routingPreset === 'bypass_lan' || prefs.routingPreset === 'bypass_ir' || prefs.routingPreset === 'bypass_cn') {
      directIps.push(...PRIVATE_IP_CIDRS);
    }
    if (prefs.routingPreset === 'bypass_ir') {
      if (geoAvailable) directIps.push('geoip:ir');
      rules.push({
        type: 'field',
        domain: geoAvailable ? ['geosite:category-ir', 'regexp:.*\\.ir$'] : ['regexp:.*\\.ir$'],
        outboundTag: 'direct',
      });
    } else if (prefs.routingPreset === 'bypass_cn') {
      if (geoAvailable) directIps.push('geoip:cn');
      rules.push({
        type: 'field',
        domain: geoAvailable ? ['geosite:cn', 'regexp:.*\\.cn$'] : ['regexp:.*\\.cn$'],
        outboundTag: 'direct',
      });
    }
    if (directIps.length > 0) {
      rules.push({
        type: 'field',
        ip: directIps,
        outboundTag: 'direct',
      });
    }
  }

  const hasCustomIpOrGeoIpRule = prefs.routingRules.some(
    (r) => r.enabled && (r.matchType === 'ip_cidr' || (r.matchType === 'geoip' && geoAvailable)),
  );
  const needsIpResolution =
    !isProbe &&
    (prefs.routingPreset === 'bypass_ir' || prefs.routingPreset === 'bypass_cn' || hasCustomIpOrGeoIpRule);

  const root: Record<string, unknown> = {
    log: { loglevel: 'warning' },
    inbounds,
    outbounds,
    routing: {
      domainStrategy: needsIpResolution ? 'IPIfNonMatch' : 'AsIs',
      rules,
    },
  };

  if (!isProbe) {
    root.stats = {};
    root.api = {
      tag: 'api',
      services: ['StatsService'],
    };
    root.policy = {
      levels: {
        [String(USER_LEVEL)]: {
          statsUserUplink: true,
          statsUserDownlink: true,
        },
      },
      system: {
        statsInboundUplink: true,
        statsInboundDownlink: true,
        statsOutboundUplink: true,
        statsOutboundDownlink: true,
      },
    };
    root.dns = {
      servers: buildXrayDnsServers(options.mode, proxy, prefs, geoAvailable),
    };
  }

  return root;
}

/** Build a multi-server Xray batch-probe config mapping probePort+i -> tag proxy-i */
export function buildXrayBatchProbeConfig(
  servers: Server[],
  basePort = 21100,
  options?: { allowInsecureGlobal?: boolean; defaultFingerprint?: string },
): Record<string, unknown> {
  const inbounds: Record<string, unknown>[] = [];
  const outbounds: Record<string, unknown>[] = [];
  const rules: Record<string, unknown>[] = [];

  servers.forEach((srv, idx) => {
    const parsed = ProxyLinkParser.parse(srv.rawLink);
    if (!parsed || parsed.unsupportedReason || parsed.pinSha256) return;
    const inTag = `probe-in-${idx}`;
    const outTag = `probe-out-${idx}`;
    inbounds.push({
      tag: inTag,
      listen: '127.0.0.1',
      port: basePort + idx,
      protocol: 'http',
      settings: { allowTransparent: false },
    });
    const out = buildProxyOutbound(
      parsed,
      {
        allowInsecureGlobal: options?.allowInsecureGlobal ?? false,
        defaultFingerprint: options?.defaultFingerprint ?? 'chrome',
        mux: { enabled: false, concurrency: 8 },
      } as AppPreferences,
      false,
    );
    out.tag = outTag;
    outbounds.push(out);
    rules.push({
      type: 'field',
      inboundTag: [inTag],
      outboundTag: outTag,
    });
  });

  outbounds.push({ tag: 'direct', protocol: 'freedom', settings: {} });
  return {
    log: { loglevel: 'error' },
    inbounds,
    outbounds,
    routing: { domainStrategy: 'AsIs', rules },
  };
}

function mapUserRuleToXray(rule: RoutingRule, geoAvailable: boolean): Record<string, unknown> | null {
  const patterns = rule.pattern
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (patterns.length === 0) return null;

  const out: Record<string, unknown> = {
    type: 'field',
    outboundTag: rule.outbound,
  };

  switch (rule.matchType) {
    case 'domain':
      out.domain = patterns.map((p) => (p.includes(':') ? p : `full:${p}`));
      return out;
    case 'domain_suffix':
      out.domain = patterns.map((p) => (p.includes(':') ? p : `domain:${p.replace(/^\./, '')}`));
      return out;
    case 'domain_keyword':
      out.domain = patterns.map((p) => (p.includes(':') ? p : `keyword:${p}`));
      return out;
    case 'ip_cidr':
      out.ip = patterns;
      return out;
    case 'geosite':
      if (!geoAvailable) return null;
      out.domain = patterns.map((p) => (p.startsWith('geosite:') ? p : `geosite:${p}`));
      return out;
    case 'geoip':
      if (!geoAvailable) return null;
      out.ip = patterns.map((p) => (p.startsWith('geoip:') ? p : `geoip:${p}`));
      return out;
    case 'process_name':
      // Xray routing on Windows does not filter by process_name (sing-box handles this in TUN mode)
      return null;
    default:
      return null;
  }
}

function resolveXrayNetwork(proxy: ParsedProxy): { network: string; isH2: boolean } {
  if (proxy.protocol === 'HYSTERIA2') {
    return { network: 'hysteria', isH2: false };
  }
  const t = proxy.transport.toLowerCase();
  if (t === 'http' || t === 'h2') return { network: 'xhttp', isH2: true };
  if (t === 'httpupgrade') return { network: 'httpupgrade', isH2: false };
  if (t === 'xhttp' || t === 'splithttp') return { network: 'xhttp', isH2: false };
  if (t === 'grpc' || t === 'gun') return { network: 'grpc', isH2: false };
  if (t === 'ws' || t === 'websocket') return { network: 'ws', isH2: false };
  if (t === 'kcp' || t === 'mkcp') return { network: 'kcp', isH2: false };
  if (t === 'tcp' || t === 'raw' || t === '') return { network: 'tcp', isH2: false };
  throw new Error(`The transport '${proxy.transport}' is not supported by this client.`);
}

function buildProxyOutbound(
  proxy: ParsedProxy,
  prefs: Pick<AppPreferences, 'allowInsecureGlobal' | 'defaultFingerprint' | 'mux'>,
  useFragment: boolean,
  useNoise = false,
): Record<string, unknown> {
  const outbound: Record<string, unknown> = { tag: 'proxy' };
  const resolved = proxy.protocol !== 'WIREGUARD' ? resolveXrayNetwork(proxy) : null;
  const sec = proxy.security.toLowerCase();
  const effectiveFlow =
    proxy.protocol === 'VLESS' &&
    resolved?.network === 'tcp' &&
    (sec === 'tls' || sec === 'reality') &&
    proxy.flow?.trim()
      ? proxy.flow.trim()
      : '';

  switch (proxy.protocol) {
    case 'VLESS': {
      outbound.protocol = 'vless';
      const user: Record<string, unknown> = {
        id: proxy.credential,
        encryption: proxy.method || 'none',
        level: USER_LEVEL,
      };
      if (effectiveFlow) user.flow = effectiveFlow;
      outbound.settings = {
        vnext: [{ address: proxy.host, port: proxy.port, users: [user] }],
      };
      break;
    }
    case 'VMESS':
      outbound.protocol = 'vmess';
      outbound.settings = {
        vnext: [
          {
            address: proxy.host,
            port: proxy.port,
            users: [
              {
                id: proxy.credential,
                alterId: proxy.alterId,
                security: proxy.vmessSecurity || 'auto',
                level: USER_LEVEL,
              },
            ],
          },
        ],
      };
      break;
    case 'TROJAN':
      outbound.protocol = 'trojan';
      outbound.settings = {
        servers: [
          {
            address: proxy.host,
            port: proxy.port,
            password: proxy.credential,
            level: USER_LEVEL,
          },
        ],
      };
      break;
    case 'SHADOWSOCKS':
      outbound.protocol = 'shadowsocks';
      outbound.settings = {
        servers: [
          {
            address: proxy.host,
            port: proxy.port,
            password: proxy.credential,
            method: proxy.method || 'aes-256-gcm',
            level: USER_LEVEL,
          },
        ],
      };
      break;
    case 'HYSTERIA2':
      outbound.protocol = 'hysteria';
      outbound.settings = {
        version: 2,
        address: proxy.host,
        port: proxy.port,
      };
      break;
    case 'SOCKS': {
      outbound.protocol = 'socks';
      const srv: Record<string, unknown> = { address: proxy.host, port: proxy.port };
      if (proxy.credential.includes(':')) {
        const idx = proxy.credential.indexOf(':');
        srv.users = [
          { user: proxy.credential.slice(0, idx), pass: proxy.credential.slice(idx + 1) },
        ];
      }
      outbound.settings = { servers: [srv] };
      break;
    }
    case 'HTTP': {
      outbound.protocol = 'http';
      const srv: Record<string, unknown> = { address: proxy.host, port: proxy.port };
      if (proxy.credential.includes(':')) {
        const idx = proxy.credential.indexOf(':');
        srv.users = [
          { user: proxy.credential.slice(0, idx), pass: proxy.credential.slice(idx + 1) },
        ];
      }
      outbound.settings = { servers: [srv] };
      break;
    }
    case 'WIREGUARD': {
      outbound.protocol = 'wireguard';
      const settings: Record<string, unknown> = {
        secretKey: proxy.credential,
        peers: [
          {
            publicKey: proxy.publicKey,
            allowedIPs: ['0.0.0.0/0', '::/0'],
            endpoint: `${proxy.host}:${proxy.port}`,
          },
        ],
      };
      if (proxy.path && proxy.path.trim()) {
        settings.address = proxy.path
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      }
      if (proxy.obfs && proxy.obfs.trim()) {
        (settings.peers as Record<string, unknown>[])[0].preSharedKey = proxy.obfs;
      }
      if (proxy.extra && proxy.extra.trim()) {
        const nums = proxy.extra
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isInteger(n));
        if (nums.length > 0) settings.reserved = nums;
      }
      outbound.settings = settings;
      break;
    }
    case 'TUIC':
      throw new Error('TUIC is not supported by Xray-core.');
  }

  if (proxy.protocol !== 'WIREGUARD') {
    const stream = buildStreamSettings(proxy, prefs);
    if (useFragment) {
      stream.sockopt = { dialerProxy: 'fragment' };
    }
    outbound.streamSettings = stream;
  } else if (useNoise) {
    outbound.streamSettings = {
      sockopt: { dialerProxy: 'noise' },
    };
  }

  const canMux =
    prefs.mux?.enabled &&
    proxy.protocol !== 'WIREGUARD' &&
    proxy.protocol !== 'HYSTERIA2' &&
    !(proxy.protocol === 'VLESS' && effectiveFlow.includes('vision'));

  if (canMux) {
    outbound.mux = {
      enabled: true,
      concurrency: Math.max(1, Math.min(128, prefs.mux.concurrency || 8)),
    };
  }

  return outbound;
}

function buildStreamSettings(
  proxy: ParsedProxy,
  prefs: Pick<AppPreferences, 'allowInsecureGlobal' | 'defaultFingerprint'>,
): Record<string, unknown> {
  const stream: Record<string, unknown> = {};
  const { network, isH2 } = resolveXrayNetwork(proxy);

  stream.network = network;

  switch (network) {
    case 'tcp':
      if (proxy.headerType?.toLowerCase() === 'http') {
        const paths = (proxy.path || '/')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const hosts = (proxy.hostHeader || proxy.host)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        stream.tcpSettings = {
          header: {
            type: 'http',
            request: {
              path: paths.length > 0 ? paths : ['/'],
              headers: { Host: hosts.length > 0 ? hosts : [proxy.host] },
            },
          },
        };
      }
      break;
    case 'ws': {
      const wsHost = proxy.hostHeader || proxy.sni || (!isIpLiteral(proxy.host) ? proxy.host : '');
      const ws: Record<string, unknown> = {
        path: proxy.path || '/',
      };
      if (wsHost) ws.host = wsHost;
      stream.wsSettings = ws;
      break;
    }
    case 'grpc': {
      const grpc: Record<string, unknown> = {
        serviceName: proxy.serviceName || proxy.path || '',
        multiMode: proxy.mode?.toLowerCase() === 'multi',
      };
      const auth = proxy.authority || proxy.hostHeader;
      if (auth) grpc.authority = auth;
      stream.grpcSettings = grpc;
      break;
    }
    case 'httpupgrade':
      stream.httpupgradeSettings = {
        path: proxy.path || '/',
        host: proxy.hostHeader || proxy.sni || proxy.host,
      };
      break;
    case 'xhttp': {
      const xhttp: Record<string, unknown> = {
        path: proxy.path || '/',
        host: proxy.hostHeader || proxy.sni || proxy.host,
      };
      if (isH2) {
        xhttp.mode = 'stream-one';
      } else if (proxy.mode) {
        xhttp.mode = proxy.mode;
      }
      if (proxy.extra) {
        try {
          xhttp.extra = JSON.parse(proxy.extra);
        } catch {
          // ignore malformed extra
        }
      }
      stream.xhttpSettings = xhttp;
      break;
    }
    case 'kcp': {
      const kcp: Record<string, unknown> = {
        mtu: 1350,
        tti: 50,
        uplinkCapacity: 5,
        downlinkCapacity: 20,
        congestion: true,
        readBufferSize: 1,
        writeBufferSize: 1,
        header: { type: proxy.headerType || 'none' },
      };
      if (proxy.path) kcp.seed = proxy.path;
      stream.kcpSettings = kcp;
      break;
    }
    case 'hysteria': {
      stream.security = 'tls';
      stream.tlsSettings = buildTlsSettings(proxy, prefs, 'h3', false);
      stream.hysteriaSettings = {
        version: 2,
        auth: proxy.credential,
      };
      if (proxy.obfs && proxy.obfsPassword) {
        stream.finalmask = {
          udp: [
            {
              type: proxy.obfs,
              settings: { password: proxy.obfsPassword },
            },
          ],
        };
      }
      break;
    }
  }

  if (network !== 'hysteria') {
    const sec = proxy.security.toLowerCase();
    if (sec === 'tls') {
      stream.security = 'tls';
      stream.tlsSettings = buildTlsSettings(proxy, prefs, isH2 ? 'h2' : undefined);
    } else if (sec === 'reality') {
      if (!proxy.publicKey) {
        throw new Error('This Reality server is missing its public key (pbk).');
      }
      stream.security = 'reality';
      const rawFp = proxy.fingerprint?.trim();
      const defaultFp = prefs.defaultFingerprint?.trim();
      const fp =
        rawFp && rawFp.toLowerCase() !== 'none'
          ? rawFp
          : defaultFp && defaultFp.toLowerCase() !== 'none'
            ? defaultFp
            : 'chrome';
      const reality: Record<string, unknown> = {
        serverName: proxy.sni || proxy.host,
        fingerprint: fp,
        publicKey: proxy.publicKey,
        shortId: proxy.shortId || '',
        spiderX: proxy.spiderX || '/',
      };
      if (proxy.pqv && proxy.pqv.trim()) {
        reality.mldsa65Verify = proxy.pqv.trim();
      }
      stream.realitySettings = reality;
    }
  }

  return stream;
}

function buildTlsSettings(
  proxy: ParsedProxy,
  prefs: Pick<AppPreferences, 'allowInsecureGlobal' | 'defaultFingerprint'>,
  defaultAlpn?: string,
  includeFingerprint = true,
): Record<string, unknown> {
  const serverName = proxy.sni || (!isIpLiteral(proxy.host) ? proxy.host : '');
  const tls: Record<string, unknown> = {};
  if (serverName) tls.serverName = serverName;
  if (includeFingerprint) {
    const rawFp = proxy.fingerprint?.trim();
    if (rawFp?.toLowerCase() !== 'none') {
      const defaultFp = prefs.defaultFingerprint?.trim();
      const fp = rawFp || (defaultFp && defaultFp.toLowerCase() !== 'none' ? defaultFp : '');
      if (fp) tls.fingerprint = fp;
    }
  }
  const pcs = proxy.pcs?.trim();
  if (pcs) tls.pinnedPeerCertSha256 = pcs;
  const vcn = proxy.vcn?.trim();
  if (vcn) tls.verifyPeerCertByName = vcn;
  const alpnSrc = proxy.alpn ?? defaultAlpn;
  if (alpnSrc) {
    const arr = alpnSrc
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (arr.length > 0) tls.alpn = arr;
  }
  return tls;
}
