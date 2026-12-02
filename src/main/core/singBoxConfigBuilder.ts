import net from 'node:net';
import type { AppPreferences, RoutingRule } from '@shared/types';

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

  const rules: Record<string, unknown>[] = [];

  if (prefs.sniffingEnabled) {
    rules.push({
      inbound: ['tun-in'],
      action: 'sniff',
    });
  }

  // Prevent routing and DNS hijack loops BEFORE hijack-dns by bypassing proxy cores
  // and the VPN server host itself.
  rules.push({
    process_name: ['xray.exe', 'sing-box.exe', 'Veyra.exe', 'electron.exe'],
    outbound: 'direct',
  });

  if (cleanServerHost) {
    if (serverIpVer === 4) {
      rules.push({ ip_cidr: [`${cleanServerHost}/32`], outbound: 'direct' });
    } else if (serverIpVer === 6) {
      rules.push({ ip_cidr: [`${cleanServerHost}/128`], outbound: 'direct' });
    } else {
      rules.push({ domain: [cleanServerHost], outbound: 'direct' });
    }
  }

  if (prefs.tun.dnsHijack) {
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

  // Custom user rules
  for (const r of prefs.routingRules) {
    if (!r.enabled) continue;
    const mapped = mapUserRuleToSingBox(r);
    if (mapped) rules.push(mapped);
  }

  // Per-app Windows split tunneling
  let finalOutbound = 'proxy';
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
      rules,
      final: finalOutbound,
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
