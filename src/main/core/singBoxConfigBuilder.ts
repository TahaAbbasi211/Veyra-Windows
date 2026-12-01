import type { AppPreferences, RoutingRule } from '@shared/types';

/**
 * Generates a sing-box v1.12–v1.14+ valid Windows TUN configuration that fronts
 * Xray-core's local SOCKS5 inbound, giving Veyra full Wintun Layer-3 capture,
 * DNS hijack, anti-loop protection, Clash API live traffic stats, and Windows
 * per-app process split tunneling.
 */
export function buildSingBoxTunConfig(prefs: AppPreferences): Record<string, unknown> {
  const remoteDns = resolveSingBoxRemoteDns(prefs);
  const address = prefs.ipv6Enabled
    ? ['172.19.0.1/30', 'fdfe:dcba:9876::1/126']
    : ['172.19.0.1/30'];

  const rules: Record<string, unknown>[] = [];

  if (prefs.sniffingEnabled) {
    rules.push({
      inbound: ['tun-in'],
      action: 'sniff',
    });
  }

  if (prefs.tun.dnsHijack) {
    rules.push({
      type: 'logical',
      mode: 'or',
      rules: [{ protocol: 'dns' }, { port: 53 }],
      action: 'hijack-dns',
    });
  }

  // Prevent routing loops by bypassing our own proxy cores and Electron wrapper
  rules.push({
    process_name: ['xray.exe', 'sing-box.exe', 'Veyra.exe', 'electron.exe'],
    outbound: 'direct',
  });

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
      const ip = first && /^\d+\.\d+\.\d+\.\d+$/.test(first) ? first : '1.1.1.1';
      return { tag: 'dns-remote', type: 'udp', server: ip, server_port: 53, detour: 'proxy' };
    }
    case 'AUTOMATIC':
    default:
      return { tag: 'dns-remote', type: 'udp', server: '1.1.1.1', server_port: 53, detour: 'proxy' };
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
