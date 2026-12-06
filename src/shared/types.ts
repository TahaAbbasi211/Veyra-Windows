export type ProxyProtocol =
  | 'VLESS'
  | 'VMESS'
  | 'TROJAN'
  | 'SHADOWSOCKS'
  | 'HYSTERIA2'
  | 'TUIC'
  | 'SOCKS'
  | 'HTTP'
  | 'WIREGUARD';

export type ServerOrigin = 'SUBSCRIPTION' | 'MANUAL';

export interface Server {
  id: string;
  name: string;
  countryCode: string;
  city: string;
  protocol: ProxyProtocol;
  latencyMs: number | null;
  realDelayMs?: number | null;
  speedMbps?: number | null;
  pinned?: boolean;
  isHealthy: boolean;
  rawLink: string;
  host: string;
  port: number;
  unsupportedReason?: string | null;
  origin: ServerOrigin;
  subscriptionId?: string | null;
}

export interface SubscriptionGroup {
  id: string;
  title: string;
  url: string;
  updatedAtMillis: number;
  info: SubscriptionInfo | null;
}

export interface SubscriptionInfo {
  title: string | null;
  uploadBytes: number;
  downloadBytes: number;
  totalBytes: number;
  expiresAtMillis: number | null;
  updateIntervalHours: number | null;
}

export type VpnPhase = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'DISCONNECTING' | 'ERROR';

export type VpnErrorCategory =
  | 'PERMISSION_DENIED'
  | 'CONFIG_INVALID'
  | 'TUN_INTERFACE'
  | 'TIMEOUT'
  | 'CORE_STOPPED'
  | 'OTHER';

export interface VpnConnection {
  phase: VpnPhase;
  server: Server | null;
  connectedAtMillis: number | null;
  downloadBytesPerSecond: number;
  uploadBytesPerSecond: number;
  sessionBytes: number;
  tunActive: boolean;
  systemProxyActive: boolean;
  activeCore: 'xray' | 'sing-box' | 'sing-box+xray' | null;
  errorMessage: string | null;
  errorCategory: VpnErrorCategory;
}

export type ThemeMode = 'SYSTEM' | 'LIGHT' | 'DARK';
export type LanguageMode = 'SYSTEM' | 'ENGLISH' | 'PERSIAN';
export type DnsMode = 'AUTOMATIC' | 'CLOUDFLARE' | 'GOOGLE' | 'ADGUARD' | 'CUSTOM';
export type ProxyScope = 'ALL' | 'ONLY_SELECTED' | 'BYPASS_SELECTED';
export type SystemProxyMode = 'clear' | 'off' | 'set' | 'pac' | 'unchanged';
export type TunEngine = 'sing-box' | 'xray';
export type TunStack = 'mixed' | 'system' | 'gvisor';
export type RoutingPreset = 'global' | 'bypass_lan' | 'bypass_ir' | 'bypass_cn' | 'custom';

export type RuleMatchType = 'domain' | 'domain_suffix' | 'domain_keyword' | 'ip_cidr' | 'geosite' | 'geoip' | 'process_name';
export type RuleOutbound = 'proxy' | 'direct' | 'block';

export interface RoutingRule {
  id: string;
  enabled: boolean;
  matchType: RuleMatchType;
  pattern: string;
  outbound: RuleOutbound;
  remark?: string;
}

export interface TunSettings {
  enabled: boolean;
  engine: TunEngine;
  stack: TunStack;
  mtu: number;
  interfaceName: string;
  autoRoute: boolean;
  strictRoute: boolean;
  dnsHijack: boolean;
}

export interface FragmentSettings {
  enabled: boolean;
  packets: string;
  length: string;
  interval: string;
}

export interface NoiseSettings {
  enabled: boolean;
  type: 'rand' | 'str' | 'base64';
  packet: string;
  delay: string;
}

export interface ActiveConnectionInfo {
  id: string;
  host: string;
  destinationIp: string;
  destinationPort: string;
  network: string;
  process: string;
  chains: string[];
  rule: string;
  uploadBytes: number;
  downloadBytes: number;
  start: string;
}

export interface ExitIpInfo {
  ip: string;
  countryCode: string;
  countryName: string;
  city?: string | null;
  org?: string | null;
  viaProxy: boolean;
}

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  assetName: string | null;
  assetUrl: string | null;
  sumsUrl: string | null;
  notes: string;
  prerelease: boolean;
}

export interface AppUpdateProgress {
  stage: string;
  percent: number;
  done: boolean;
  filePath?: string;
  error?: string;
}

export type BackupImportMode = 'merge' | 'replace';

export interface MuxSettings {
  enabled: boolean;
  concurrency: number;
}

export interface InboundSettings {
  socksPort: number;
  httpPort: number;
  pacPort: number;
  apiPort: number;
  clashApiPort: number;
  allowLan: boolean;
}

export interface AppPreferences {
  theme: ThemeMode;
  language: LanguageMode;
  persianDigits: boolean;
  autoConnect: boolean;
  bypassLan: boolean;
  bypassDomains: string[];
  blockDomains: string[];
  ipv6Enabled: boolean;
  dnsMode: DnsMode;
  customDns: string;
  proxyScope: ProxyScope;
  selectedAppIds: string[];
  systemProxyMode: SystemProxyMode;
  systemProxyBypass: string;
  tun: TunSettings;
  routingPreset: RoutingPreset;
  blockAds: boolean;
  routingRules: RoutingRule[];
  fragment: FragmentSettings;
  noise: NoiseSettings;
  mux: MuxSettings;
  sniffingEnabled: boolean;
  allowInsecureGlobal: boolean;
  defaultFingerprint: string;
  delayTestUrl: string;
  speedTestUrl: string;
  autoFailover: boolean;
  subscriptionAutoRefreshHours: number;
  autoRefreshOnStartup: boolean;
  inbounds: InboundSettings;
  startWithWindows: boolean;
  startMinimized: boolean;
  closeToTray: boolean;
  hotkeyToggleConnect: string;
  hotkeyToggleTun: string;
}

export type LogEvent =
  | 'CONNECTING'
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'SERVER_SELECTED'
  | 'AUTO_SELECTED'
  | 'FAILOVER_SWITCHED'
  | 'LATENCY_TESTED'
  | 'TUN_TOGGLED'
  | 'SYSTEM_PROXY_UPDATED';

export interface LogEntry {
  id: number;
  timestampMillis: number;
  event: LogEvent;
  serverName?: string | null;
  detail?: string | null;
}

export interface CoreLogLine {
  id: number;
  timestampMillis: number;
  source: 'xray' | 'sing-box' | 'veyra';
  level: 'info' | 'warning' | 'error';
  message: string;
}

export interface CoreVersions {
  xray: string | null;
  singBox: string | null;
  wintun: string | null;
  geoipPresent: boolean;
  geositePresent: boolean;
  binDir: string;
  latest?: {
    xray: string;
    singBox: string;
  } | null;
}

export interface WindowsProcessInfo {
  name: string;
  displayName: string;
  path: string;
  running: boolean;
}

export interface AppStateSnapshot {
  preferences: AppPreferences;
  servers: Server[];
  subscriptions: SubscriptionGroup[];
  selectedServerId: string | null;
  isAutoSelect: boolean;
  connection: VpnConnection;
  isAdmin: boolean;
  logs: LogEntry[];
  coreLogs: CoreLogLine[];
  coreVersions: CoreVersions;
}

export interface ImportSummary {
  added: number;
  duplicates: number;
  invalid: number;
  message?: string;
}

export interface CoreDownloadProgress {
  stage: string;
  percent: number;
  done: boolean;
  error?: string;
}

export const DEFAULT_BYPASS_DOMAINS =
  'localhost;127.*;10.*;172.16.*;172.17.*;172.18.*;172.19.*;172.20.*;172.21.*;172.22.*;172.23.*;172.24.*;172.25.*;172.26.*;172.27.*;172.28.*;172.29.*;172.30.*;172.31.*;192.168.*;<local>';

export const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'LIGHT',
  language: 'SYSTEM',
  persianDigits: false,
  autoConnect: false,
  bypassLan: true,
  bypassDomains: [],
  blockDomains: [],
  ipv6Enabled: false,
  dnsMode: 'AUTOMATIC',
  customDns: '1.1.1.1',
  proxyScope: 'ALL',
  selectedAppIds: [],
  systemProxyMode: 'set',
  systemProxyBypass: DEFAULT_BYPASS_DOMAINS,
  tun: {
    enabled: false,
    engine: 'sing-box',
    stack: 'mixed',
    mtu: 1500,
    interfaceName: 'VeyraTun',
    autoRoute: true,
    strictRoute: true,
    dnsHijack: true,
  },
  routingPreset: 'bypass_lan',
  blockAds: false,
  routingRules: [],
  fragment: {
    enabled: false,
    packets: 'tlshello',
    length: '10-20',
    interval: '10-20',
  },
  noise: {
    enabled: false,
    type: 'rand',
    packet: '10-20',
    delay: '10-16',
  },
  mux: {
    enabled: false,
    concurrency: 8,
  },
  sniffingEnabled: true,
  allowInsecureGlobal: false,
  defaultFingerprint: 'chrome',
  delayTestUrl: 'https://www.gstatic.com/generate_204',
  speedTestUrl: 'https://speed.cloudflare.com/__down?bytes=5000000',
  autoFailover: true,
  subscriptionAutoRefreshHours: 12,
  autoRefreshOnStartup: false,
  inbounds: {
    socksPort: 20808,
    httpPort: 20809,
    pacPort: 20810,
    apiPort: 20811,
    clashApiPort: 19090,
    allowLan: false,
  },
  startWithWindows: false,
  startMinimized: false,
  closeToTray: true,
  hotkeyToggleConnect: 'CommandOrControl+Alt+V',
  hotkeyToggleTun: 'CommandOrControl+Alt+T',
};

export const bestServer = (servers: Server[]): Server | null => {
  const usable = servers.filter((s) => !s.unsupportedReason);
  const tested = usable
    .filter((s) => s.isHealthy && (s.realDelayMs ?? s.latencyMs) !== null)
    .sort((a, b) => (a.realDelayMs ?? a.latencyMs ?? 999999) - (b.realDelayMs ?? b.latencyMs ?? 999999));
  if (tested.length > 0) return tested[0];
  return usable.find((s) => s.isHealthy) ?? usable[0] ?? null;
};

export const subscriptionStats = (info: SubscriptionInfo | null) => {
  if (!info) return null;
  const usedBytes = Math.max(0, info.uploadBytes + info.downloadBytes);
  const hasQuota = info.totalBytes > 0;
  const remainingBytes = hasQuota ? Math.max(0, info.totalBytes - usedBytes) : 0;
  const usedFraction = !hasQuota ? 0 : Math.min(1, Math.max(0, usedBytes / info.totalBytes));
  const remainingFraction = 1 - usedFraction;
  const now = Date.now();
  const expired = info.expiresAtMillis != null ? info.expiresAtMillis <= now : false;
  const expiresInDays =
    info.expiresAtMillis != null
      ? info.expiresAtMillis <= now
        ? 0
        : Math.ceil((info.expiresAtMillis - now) / (24 * 60 * 60 * 1000))
      : null;
  return { usedBytes, hasQuota, remainingBytes, usedFraction, remainingFraction, expired, expiresInDays };
};
