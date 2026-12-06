import net from 'node:net';
import { ProxyLinkParser } from '@shared/proxyLinkParser';
import type { AppPreferences, RoutingRule, Server } from '@shared/types';

function buildDnsRules(
  prefs: AppPreferences,
  cleanServerHost: string,
  serverIpVer: number,
): Record<string, unknown>[] {
  const dnsRules: Record<string, unknown>[] = [];
  if (cleanServerHost && serverIpVer === 0) {
    dnsRules.push({
      domain: [cleanServerHost],
      action: 'route',
      server: 'dns-local',
    });
  }
  if (prefs.routingPreset === 'bypass_ir') {
    dnsRules.push({
      domain_suffix: ['.ir'],
      action: 'route',
      server: 'dns-local',
    });
  } else if (prefs.routingPreset === 'bypass_cn') {
    dnsRules.push({
      domain_suffix: ['.cn'],
      action: 'route',
      server: 'dns-local',
    });
  }
  return dnsRules;
}

function buildRouteSection(
  prefs: AppPreferences,
  opts: {
    hasTun: boolean;
    sniffInbounds: string[];
    cleanServerHost: string;
    serverIpVer: number;
  },
): { rules: Record<string, unknown>[]; final: string } {
  const rules: Record<string, unknown>[] = [];

  if (prefs.sniffingEnabled && opts.sniffInbounds.length > 0) {
    rules.push({
      inbound: opts.sniffInbounds,
      action: 'sniff',
    });
  }

  // Prevent routing and DNS hijack loops BEFORE hijack-dns by bypassing proxy cores
  // and the VPN server host itself.
  if (opts.hasTun) {
    rules.push({
      process_name: ['xray.exe', 'sing-box.exe', 'Veyra.exe', 'electron.exe'],
      outbound: 'direct',
    });
  }

  if (opts.cleanServerHost) {
    if (opts.serverIpVer === 4) {
      rules.push({ ip_cidr: [`${opts.cleanServerHost}/32`], outbound: 'direct' });
    } else if (opts.serverIpVer === 6) {
      rules.push({ ip_cidr: [`${opts.cleanServerHost}/128`], outbound: 'direct' });
    } else {
      rules.push({ domain: [opts.cleanServerHost], outbound: 'direct' });
    }
  }

  if (opts.hasTun && prefs.tun.dnsHijack) {
    rules.push({
      type: 'logical',
      mode: 'or',
      rules: [{ protocol: 'dns' }, { port: 53 }],
      action: 'hijack-dns',
    });
  }

  if (prefs.bypassLan) {
    rules.push({
      ip_is_private: true,
      outbound: 'direct',
    });
  }

  if (prefs.routingPreset === 'bypass_ir') {
    rules.push({
      domain_suffix: ['.ir'],
      outbound: 'direct',
    });
  } else if (prefs.routingPreset === 'bypass_cn') {
    rules.push({
      domain_suffix: ['.cn'],
      outbound: 'direct',
    });
  }

  for (const r of prefs.routingRules) {
    if (!r.enabled) continue;
    const mapped = mapUserRuleToSingBox(r);
    if (mapped) rules.push(mapped);
  }

  let finalOutbound = 'proxy';
  if (opts.hasTun) {
    const apps = prefs.selectedAppIds.map((a) => a.trim()).filter(Boolean);
    if (prefs.proxyScope === 'BYPASS_SELECTED' && apps.length > 0) {
      rules.push({
        process_name: apps,
        outbound: 'direct',
      });
    } else if (prefs.proxyScope === 'ONLY_SELECTED' && apps.length > 0) {
      rules.push({
        process_name: apps,
        outbound: 'proxy',
      });
      finalOutbound = 'direct';
    }
  }

  return { rules, final: finalOutbound };
}

/**
 * Generates a sing-box v1.12–v1.14+ valid Windows TUN configuration that fronts
 * Xray-core's local SOCKS5 inbound, giving Veyra full Wintun Layer-3 capture,
 * DNS hijack, anti-loop protection, Clash API live traffic stats, and Windows
 * per-app process split tunneling.
 */
export function buildSingBoxTunConfig(prefs: AppPreferences, serverHost?: string): Record<string, unknown> {
  const remoteDns = resolveSingBoxRemoteDns(prefs);
  const address = prefs.ipv6Enabled
    ? ['172.19.0.1/30', 'fdfe:dcba:9876::1/126']
    : ['172.19.0.1/30'];

  const cleanServerHost = serverHost?.trim().replace(/^\[|\]$/g, '') ?? '';
  const serverIpVer = cleanServerHost ? net.isIP(cleanServerHost) : 0;

  const dnsRules = buildDnsRules(prefs, cleanServerHost, serverIpVer);
  const route = buildRouteSection(prefs, {
    hasTun: true,
    sniffInbounds: ['tun-in'],
    cleanServerHost,
    serverIpVer,
  });

  return {
    log: {
      level: 'warn',
      timestamp: true,
    },
    dns: {
      servers: [
        remoteDns,
        {
          tag: 'dns-local',
          type: 'local',
        },
      ],
      ...(dnsRules.length > 0 ? { rules: dnsRules } : {}),
      final: 'dns-remote',
      strategy: prefs.ipv6Enabled ? 'prefer_ipv4' : 'ipv4_only',
    },
    inbounds: [
      {
        type: 'tun',
        tag: 'tun-in',
        interface_name: prefs.tun.interfaceName || 'VeyraTun',
        address,
        mtu: prefs.tun.mtu || 1500,
        auto_route: prefs.tun.autoRoute,
        strict_route: prefs.tun.strictRoute,
        stack: prefs.tun.stack || 'mixed',
      },
    ],
    outbounds: [
      {
        type: 'socks',
        tag: 'proxy',
        server: '127.0.0.1',
        server_port: prefs.inbounds.socksPort,
        version: '5',
      },
      {
        type: 'direct',
        tag: 'direct',
      },
    ],
    route: {
      auto_detect_interface: true,
      default_domain_resolver: 'dns-local',
      rules: route.rules,
      final: route.final,
    },
    experimental: {
      clash_api: {
        external_controller: `127.0.0.1:${prefs.inbounds.clashApiPort}`,
      },
    },
  };
}

/**
 * Generates a standalone sing-box configuration for protocols handled directly by
 * sing-box (such as TUIC) in either local SOCKS/HTTP proxy mode or Wintun TUN mode.
 */
export function buildSingBoxStandaloneConfig(
  server: Server,
  prefs: AppPreferences,
  mode: 'proxy' | 'tun',
): Record<string, unknown> {
  const parsed = ProxyLinkParser.parse(server.rawLink);
  if (!parsed) {
    throw new Error('This server has no valid share link.');
  }
  if (parsed.protocol !== 'TUIC') {
    throw new Error(`Standalone sing-box currently targets TUIC servers (got ${parsed.protocol}).`);
  }

  const cleanServerHost = parsed.host.trim().replace(/^\[|\]$/g, '');
  const serverIpVer = cleanServerHost ? net.isIP(cleanServerHost) : 0;
  const remoteDns = resolveSingBoxRemoteDns(prefs);
  const dnsRules = buildDnsRules(prefs, cleanServerHost, serverIpVer);

  const hasTun = mode === 'tun';
  const listenAddr = prefs.inbounds.allowLan ? '0.0.0.0' : '127.0.0.1';
  const inbounds: Record<string, unknown>[] = [];
  const sniffInbounds: string[] = [];

  if (hasTun) {
    const address = prefs.ipv6Enabled
      ? ['172.19.0.1/30', 'fdfe:dcba:9876::1/126']
      : ['172.19.0.1/30'];
    inbounds.push({
      type: 'tun',
      tag: 'tun-in',
      interface_name: prefs.tun.interfaceName || 'VeyraTun',
      address,
      mtu: prefs.tun.mtu || 1500,
      auto_route: prefs.tun.autoRoute,
      strict_route: prefs.tun.strictRoute,
      stack: prefs.tun.stack || 'mixed',
    });
    sniffInbounds.push('tun-in');
  }

  inbounds.push(
    {
      type: 'socks',
      tag: 'socks-in',
      listen: listenAddr,
      listen_port: prefs.inbounds.socksPort,
    },
    {
      type: 'http',
      tag: 'http-in',
      listen: listenAddr,
      listen_port: prefs.inbounds.httpPort,
    },
  );
  sniffInbounds.push('socks-in', 'http-in');

  const route = buildRouteSection(prefs, {
    hasTun,
    sniffInbounds,
    cleanServerHost,
    serverIpVer,
  });

  const alpnList = (parsed.alpn || 'h3')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const tls: Record<string, unknown> = {
    enabled: true,
    alpn: alpnList.length > 0 ? alpnList : ['h3'],
    insecure: parsed.allowInsecure || prefs.allowInsecureGlobal,
  };
  const sni = parsed.sni || (serverIpVer === 0 ? cleanServerHost : '');
  if (sni) tls.server_name = sni;

  const tuicOutbound: Record<string, unknown> = {
    type: 'tuic',
    tag: 'proxy',
    server: cleanServerHost,
    server_port: parsed.port,
    uuid: parsed.credential,
    password: parsed.tuicPassword ?? '',
    congestion_control: parsed.congestionControl || 'bbr',
    udp_relay_mode: parsed.udpRelayMode || 'native',
    zero_rtt_handshake: Boolean(parsed.zeroRtt),
    tls,
  };

  return {
    log: {
      level: 'warn',
      timestamp: true,
    },
    dns: {
      servers: [
        remoteDns,
        {
          tag: 'dns-local',
          type: 'local',
        },
      ],
      ...(dnsRules.length > 0 ? { rules: dnsRules } : {}),
      final: 'dns-remote',
      strategy: prefs.ipv6Enabled ? 'prefer_ipv4' : 'ipv4_only',
    },
    inbounds,
    outbounds: [
      tuicOutbound,
      {
        type: 'direct',
        tag: 'direct',
      },
    ],
    route: {
      ...(hasTun ? { auto_detect_interface: true } : {}),
      default_domain_resolver: 'dns-local',
      rules: route.rules,
      final: route.final,
    },
    experimental: {
      clash_api: {
        external_controller: `127.0.0.1:${prefs.inbounds.clashApiPort}`,
      },
    },
  };
}

function resolveSingBoxRemoteDns(prefs: AppPreferences): Record<string, unknown> {
  switch (prefs.dnsMode) {
    case 'CLOUDFLARE':
      return { tag: 'dns-remote', type: 'https', server: '1.1.1.1', server_port: 443, detour: 'proxy' };
    case 'GOOGLE':
      return { tag: 'dns-remote', type: 'https', server: '8.8.8.8', server_port: 443, detour: 'proxy' };
    case 'ADGUARD':
      return { tag: 'dns-remote', type: 'https', server: '94.140.14.14', server_port: 443, detour: 'proxy' };
    case 'CUSTOM': {
      const first = prefs.customDns
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .find(Boolean);
      if (first && /^https:\/\//i.test(first)) {
        try {
          const url = new URL(first);
          const bareHost = url.hostname.replace(/^\[|\]$/g, '');
          return {
            tag: 'dns-remote',
            type: 'https',
            server: bareHost,
            server_port: Number(url.port) || 443,
            ...(url.pathname && url.pathname !== '/' ? { path: url.pathname } : {}),
            ...(net.isIP(bareHost) === 0 ? { domain_resolver: 'dns-local' } : {}),
            detour: 'proxy',
          };
        } catch {
          // fall back to TCP IP below
        }
      }
      const candidate = first ? first.replace(/^(?:tcp|udp):\/\//i, '').replace(/^\[|\]$/g, '') : '';
      const ip = candidate && net.isIP(candidate) !== 0 ? candidate : '1.1.1.1';
      return { tag: 'dns-remote', type: 'tcp', server: ip, server_port: 53, detour: 'proxy' };
    }
    case 'AUTOMATIC':
    default:
      return { tag: 'dns-remote', type: 'tcp', server: '1.1.1.1', server_port: 53, detour: 'proxy' };
  }
}

function mapUserRuleToSingBox(rule: RoutingRule): Record<string, unknown> | null {
  const patterns = rule.pattern
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (patterns.length === 0) return null;

  const entry: Record<string, unknown> = {};
  switch (rule.matchType) {
    case 'domain':
      entry.domain = patterns;
      break;
    case 'domain_suffix':
      entry.domain_suffix = patterns;
      break;
    case 'domain_keyword':
      entry.domain_keyword = patterns;
      break;
    case 'ip_cidr':
      entry.ip_cidr = patterns;
      break;
    case 'process_name':
      entry.process_name = patterns;
      break;
    default:
      // geosite / geoip are evaluated downstream by Xray-core
      return null;
  }

  if (rule.outbound === 'block') {
    entry.action = 'reject';
  } else {
    entry.outbound = rule.outbound;
  }
  return entry;
}
