import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Gauge,
  Globe,
  MapPin,
  Shield,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import {
  bestServer,
  subscriptionStats,
  type AppStateSnapshot,
  type ExitIpInfo,
  type SystemProxyMode,
} from '@shared/types';
import { CountryDetect } from '@shared/countryDetect';
import { formatDataSize, formatDuration, formatNumber, formatSpeed, localizeDigits } from '@shared/formatters';
import { useI18n } from '../i18n';
import {
  DisconnectedPlugIcon,
  StatusPill,
  VeyraCard,
} from '../components/Neumorphic';
import { PowerDial } from '../components/PowerDial';
import { GlobeCanvas } from '../components/GlobeCanvas';
import { Sparkline } from '../components/Sparkline';
import type { NavTab } from '../components/Sidebar';

export function HomePage({
  snapshot,
  isDark,
  speedHistory,
  onNavigate,
  onToggleConnect,
  onToggleTun,
  onChangeSystemProxy,
  onElevate,
  onNotify,
}: {
  snapshot: AppStateSnapshot;
  isDark: boolean;
  speedHistory: number[];
  onNavigate: (tab: NavTab) => void;
  onToggleConnect: () => void;
  onToggleTun: (next: boolean) => void;
  onChangeSystemProxy: (mode: SystemProxyMode) => void;
  onElevate: () => void;
  onNotify: (msg: string) => void;
}) {
  const { t, persianDigits, units } = useI18n();
  const { connection, servers, subscriptions, preferences, selectedServerId, isAutoSelect, isAdmin } = snapshot;

  const connected = connection.phase === 'CONNECTED';
  const busy = connection.phase === 'CONNECTING' || connection.phase === 'DISCONNECTING';
  const isError = connection.phase === 'ERROR';

  const activeServer = useMemo(() => {
    if (
      connection.server &&
      (connection.phase === 'CONNECTED' ||
        connection.phase === 'CONNECTING' ||
        connection.phase === 'DISCONNECTING')
    ) {
      return connection.server;
    }
    if (isAutoSelect || !selectedServerId) return bestServer(servers);
    return servers.find((s) => s.id === selectedServerId) ?? bestServer(servers);
  }, [connection.phase, connection.server, isAutoSelect, selectedServerId, servers]);

  const [checkingIp, setCheckingIp] = useState(false);
  const [exitIpInfo, setExitIpInfo] = useState<ExitIpInfo | null>(null);

  const usableCount = useMemo(() => servers.filter((s) => !s.unsupportedReason).length, [servers]);

  const [nowMillis, setNowMillis] = useState(() => Date.now());
  useEffect(() => {
    if (!connected) return;
    setNowMillis(Date.now());
    const id = setInterval(() => setNowMillis(Date.now()), 1000);
    return () => clearInterval(id);
  }, [connected]);

  const durationText =
    connected && connection.connectedAtMillis
      ? formatDuration((nowMillis - connection.connectedAtMillis) / 1000, persianDigits)
      : null;

  const stateTitle =
    connection.phase === 'CONNECTED'
      ? t('homeStateConnected')
      : connection.phase === 'CONNECTING'
        ? t('homeStateConnecting')
        : connection.phase === 'DISCONNECTING'
          ? t('homeStateDisconnecting')
          : isError
            ? t('homeStateError')
            : t('homeStateDisconnected');

  const stateSubtitle =
    connection.phase === 'CONNECTED'
      ? durationText
        ? t('homeProtectedFor', durationText)
        : t('homeSubConnected')
      : connection.phase === 'CONNECTING'
        ? t('homeSubConnecting')
        : connection.phase === 'DISCONNECTING'
          ? t('homeSubDisconnecting')
          : isError
            ? t('homeSubError')
            : t('homeSubDisconnected');

  const countryInfo = activeServer
    ? (CountryDetect.byCode(activeServer.countryCode) ?? CountryDetect.fromServerName(activeServer.name))
    : null;
  const routeFrom = t('homeRouteLocal');
  const targetLabel = countryInfo?.name ?? activeServer?.name ?? '—';
  const routeTo =
    isAutoSelect && !connected ? `${t('homeRouteAutoLabel')} (${targetLabel})` : targetLabel;
  const routeText = t('homeRoutePair', routeFrom, routeTo);

  const primarySub =
    (activeServer?.subscriptionId
      ? subscriptions.find((s) => s.id === activeServer.subscriptionId)
      : null) ??
    subscriptions[0] ??
    null;
  const traffic = primarySub?.info ?? null;
  const trafficStats = subscriptionStats(traffic);

  const latencyValue = activeServer?.realDelayMs ?? activeServer?.latencyMs ?? null;
  const pingDisplay =
    latencyValue != null ? t('homeLatencyMs', formatNumber(latencyValue, persianDigits)) : t('valueNone');
  const dataUsedDisplay = connected
    ? formatDataSize(connection.sessionBytes, persianDigits, units)
    : t('valueNone');
  const timeDisplay = durationText ?? localizeDigits('00:00', persianDigits);

  const accent = connected ? 'var(--success)' : 'var(--accent-idle)';

  const proxyModes: { mode: SystemProxyMode; label: string }[] = [
    { mode: 'clear', label: t('sysProxyClear') },
    { mode: 'set', label: t('sysProxySet') },
    { mode: 'pac', label: t('sysProxyPac') },
    { mode: 'unchanged', label: t('sysProxyUnchanged') },
  ];

  return (
    <div className="home-grid">
      {/* LEFT COLUMN */}
      <div className="col-stack">
        {/* Status & Power Dial Card */}
        <VeyraCard onClick={onToggleConnect} selectedEmerald={connected}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div
              className={connected ? 'neu-raised-circle' : 'neu-inset-circle'}
              style={{
                width: 54,
                height: 54,
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: connected
                  ? 'var(--success-soft)'
                  : isError
                    ? 'var(--danger-soft)'
                    : undefined,
              }}
            >
              {connected ? (
                <Check size={26} color="var(--success)" strokeWidth={2.6} />
              ) : busy ? (
                <div
                  className="spin-anim"
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 9999,
                    border: '2.5px solid var(--surface-inset)',
                    borderTopColor: 'var(--accent-idle)',
                  }}
                />
              ) : isError ? (
                <AlertCircle size={25} color="var(--danger)" />
              ) : (
                <DisconnectedPlugIcon size={26} />
              )}
            </div>

            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontSize: 22,
                  fontWeight: 700,
                  color: connected ? 'var(--success)' : isError ? 'var(--danger)' : 'var(--text-primary)',
                }}
              >
                {stateTitle}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                {stateSubtitle}
              </div>
              {connection.phase === 'DISCONNECTED' && (
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    marginTop: 9,
                    fontSize: 12,
                    fontWeight: 600,
                    color: isDark ? 'var(--accent-idle)' : 'var(--accent-idle-deep)',
                  }}
                >
                  <ArrowDown size={14} />
                  {t('homeConnectHint')}
                </div>
              )}
            </div>

            <PowerDial phase={connection.phase} onClick={onToggleConnect} size={90} />
          </div>
        </VeyraCard>

        {/* Error Details Card */}
        {isError && connection.errorMessage && (
          <VeyraCard>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--danger)', fontWeight: 700, fontSize: 13.5 }}>
                <AlertCircle size={17} />
                <span>{stateTitle}</span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {connection.errorCategory === 'PERMISSION_DENIED' && !isAdmin && (
                  <button
                    type="button"
                    className="neu-primary-btn"
                    style={{ height: 32, padding: '0 12px', fontSize: 12 }}
                    onClick={onElevate}
                  >
                    <ShieldAlert size={14} />
                    {t('elevateNow')}
                  </button>
                )}
                <button
                  type="button"
                  className="neu-soft-btn"
                  style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                  onClick={async () => {
                    await window.veyra.clipboardWrite(connection.errorMessage ?? '');
                    onNotify(t('copiedToClipboard'));
                  }}
                >
                  <Copy size={13} />
                  {t('homeErrorCopy')}
                </button>
              </div>
            </div>
            <div
              className="selectable-text"
              style={{
                fontSize: 12.5,
                color: 'var(--text-secondary)',
                marginTop: 8,
                lineHeight: 1.5,
                overflowWrap: 'anywhere',
                wordBreak: 'break-word',
              }}
            >
              {connection.errorMessage}
            </div>
          </VeyraCard>
        )}

        {/* Windows Tunnel & Proxy Controls Card */}
        <VeyraCard>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
              {t('winQuickControls')}
            </span>
            {connection.tunActive ? (
              <StatusPill
                text={`${t('tunActiveBadge')} (${connection.activeCore === 'sing-box' ? 'sing-box' : preferences.tun.engine})`}
                color="var(--success)"
              />
            ) : connection.systemProxyActive ? (
              <StatusPill
                text={`${connection.activeCore === 'sing-box' ? 'sing-box ' : ''}Proxy :${preferences.inbounds.httpPort}`}
                color="var(--accent-idle)"
              />
            ) : null}
          </div>

          <div
            className="neu-inset-sm"
            style={{
              padding: '12px 14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              marginBottom: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Shield size={18} color={preferences.tun.enabled ? 'var(--success)' : 'var(--accent-idle)'} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {t('tunModeTitle')}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {t('tunModeSub')}
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={preferences.tun.enabled}
              onClick={() => onToggleTun(!preferences.tun.enabled)}
              className={`neu-switch ${preferences.tun.enabled ? 'is-checked is-emerald' : ''}`}
            >
              <span className="neu-switch-thumb" />
            </button>
          </div>

          {!isAdmin && preferences.tun.enabled && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '9px 12px',
                borderRadius: 12,
                background: 'var(--warning-soft)',
                color: 'var(--warning)',
                fontSize: 12,
                marginBottom: 12,
              }}
            >
              <span>{t('elevateHint')}</span>
              <button
                type="button"
                className="neu-soft-btn"
                style={{ minHeight: 30, padding: '4px 10px', fontSize: 11.5 }}
                onClick={onElevate}
              >
                {t('elevateNow')}
              </button>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                {t('sysProxyTitle')}
              </span>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                SOCKS :{formatNumber(preferences.inbounds.socksPort, persianDigits)} · HTTP :{formatNumber(preferences.inbounds.httpPort, persianDigits)}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
              {proxyModes.map((pm) => (
                <button
                  key={pm.mode}
                  type="button"
                  onClick={() => onChangeSystemProxy(pm.mode)}
                  className={`segmented-btn ${preferences.systemProxyMode === pm.mode ? 'is-active' : ''}`}
                  style={{
                    background:
                      preferences.systemProxyMode === pm.mode
                        ? undefined
                        : 'var(--surface-inset)',
                    fontSize: 11.5,
                    padding: '7px 6px',
                  }}
                >
                  {pm.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {t('routingPresetLabel')}: <strong>{preferences.routingPreset}</strong>
            </span>
            <button
              type="button"
              className="neu-soft-btn"
              style={{ minHeight: 32, padding: '4px 10px', fontSize: 11.5 }}
              onClick={async () => {
                const p = preferences.inbounds;
                await window.veyra.clipboardWrite(
                  `$env:HTTP_PROXY="http://127.0.0.1:${p.httpPort}"; $env:HTTPS_PROXY="http://127.0.0.1:${p.httpPort}"; $env:ALL_PROXY="socks5://127.0.0.1:${p.socksPort}"`,
                );
                onNotify(t('proxyEnvCopied'));
              }}
            >
              <Terminal size={13} />
              {t('copyProxyEnv')}
            </button>
          </div>
        </VeyraCard>

        {/* Live Speed Sparkline Card */}
        <VeyraCard>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
              {t('homeLiveSpeed')}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 12 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--success)', fontWeight: 600 }}>
                <ArrowDown size={13} />
                {formatSpeed(connection.downloadBytesPerSecond, persianDigits, units)}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--accent-idle)', fontWeight: 600 }}>
                <ArrowUp size={13} />
                {formatSpeed(connection.uploadBytesPerSecond, persianDigits, units)}
              </span>
            </div>
          </div>
          <Sparkline
            values={speedHistory}
            color={connected ? 'var(--accent-connected)' : 'var(--accent-idle)'}
            height={66}
          />
        </VeyraCard>

        {/* Traffic Left / Subscription Card */}
        {traffic && trafficStats ? (
          <VeyraCard onClick={() => onNavigate('services')}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <QuotaMiniRing fraction={trafficStats.hasQuota ? trafficStats.remainingFraction : 1} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {traffic.title || t('homeTrafficLeft')}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {trafficStats.hasQuota
                    ? t('homeLeftShort', formatDataSize(trafficStats.remainingBytes, persianDigits, units))
                    : t('homeExpiresUnknown')}
                </div>
              </div>
              <ChevronRight size={19} color="var(--text-muted)" />
            </div>
          </VeyraCard>
        ) : servers.length === 0 ? (
          <VeyraCard onClick={() => onNavigate('servers')}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {t('homeNoSubscriptionTitle')}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {t('homeNoSubscriptionSub')}
                </div>
              </div>
              <ChevronRight size={19} color="var(--text-muted)" />
            </div>
          </VeyraCard>
        ) : null}
      </div>

      {/* RIGHT COLUMN: Globe Card + 3 Metric Chips */}
      <div className="col-stack">
        <VeyraCard>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <span style={{ fontSize: 13.5, color: 'var(--text-secondary)', fontWeight: 500 }}>
              {routeText}
            </span>
            {activeServer && (
              <button
                type="button"
                className="neu-soft-btn"
                style={{ minHeight: 30, padding: '3px 10px', fontSize: 11.5 }}
                onClick={() => onNavigate('servers')}
              >
                {activeServer.protocol}
              </button>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'center', padding: '6px 0 14px' }}>
            <GlobeCanvas
              countryCode={countryInfo?.code ?? activeServer?.countryCode}
              connected={connected}
              connecting={connection.phase === 'CONNECTING'}
              isDark={isDark}
              size={308}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
              <MapPin size={15} color={connected ? 'var(--success)' : 'var(--accent-idle)'} />
              {connected && (countryInfo || activeServer) ? (
                <span>
                  <span style={{ color: 'var(--text-secondary)' }}>{t('homeIpNow')}</span>
                  <strong style={{ color: 'var(--success)' }}>{countryInfo?.name ?? activeServer?.name}</strong>
                </span>
              ) : countryInfo ? (
                <span style={{ color: 'var(--text-secondary)' }}>
                  {t('homeCurrentIp', countryInfo.name)}
                </span>
              ) : (
                <span style={{ color: 'var(--text-secondary)' }}>{t('homeIpUnknown')}</span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                className="neu-soft-btn"
                style={{ minHeight: 30, padding: '3px 10px', fontSize: 11.5 }}
                disabled={checkingIp}
                onClick={async () => {
                  setCheckingIp(true);
                  try {
                    const info = await window.veyra.checkExitIp();
                    setExitIpInfo(info);
                  } catch (err) {
                    onNotify(err instanceof Error ? err.message : String(err));
                  } finally {
                    setCheckingIp(false);
                  }
                }}
              >
                <Globe size={13} className={checkingIp ? 'spin-anim' : ''} />
                {checkingIp ? t('homeCheckingIp') : t('homeCheckExitIp')}
              </button>
              <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)' }}>
                {usableCount === 1
                  ? t('homeServersReadyOne', formatNumber(usableCount, persianDigits))
                  : t('homeServersReadyMany', formatNumber(usableCount, persianDigits))}
              </span>
            </div>
          </div>

          {exitIpInfo && (
            <div
              className="neu-inset-sm selectable-text"
              style={{
                marginTop: 10,
                padding: '8px 12px',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 12,
              }}
            >
              <span>
                <strong>{exitIpInfo.ip}</strong> · {exitIpInfo.countryName}
                {exitIpInfo.city ? `, ${exitIpInfo.city}` : ''}
                {exitIpInfo.org ? ` (${exitIpInfo.org})` : ''}
              </span>
              <StatusPill
                text={exitIpInfo.viaProxy ? 'Via Proxy' : 'Direct'}
                color={exitIpInfo.viaProxy ? 'var(--success)' : 'var(--warning)'}
              />
            </div>
          )}
        </VeyraCard>

        <div className="metric-row">
          <MetricChip
            icon={<Activity size={15} color={accent} />}
            label={t('homePing')}
            value={pingDisplay}
          />
          <MetricChip
            icon={<Gauge size={15} color={accent} />}
            label={t('homeDataUsed')}
            value={dataUsedDisplay}
          />
          <MetricChip
            icon={<Clock size={15} color={accent} />}
            label={t('homeSession')}
            value={timeDisplay}
          />
        </div>
      </div>
    </div>
  );
}

function MetricChip({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <VeyraCard style={{ padding: '13px 14px', borderRadius: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {icon}
        <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>{label}</span>
      </div>
      <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginTop: 7 }}>
        {value}
      </div>
    </VeyraCard>
  );
}

function QuotaMiniRing({ fraction }: { fraction: number }) {
  const r = 17;
  const circ = 2 * Math.PI * r;
  const clamped = Math.min(1, Math.max(0, fraction));
  return (
    <svg width={44} height={44} viewBox="0 0 44 44" style={{ flexShrink: 0 }}>
      <circle cx="22" cy="22" r={r} fill="none" stroke="var(--surface-inset)" strokeWidth="4.5" />
      <circle
        cx="22"
        cy="22"
        r={r}
        fill="none"
        stroke="var(--accent-idle)"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={circ * (1 - clamped)}
        transform="rotate(-90 22 22)"
      />
    </svg>
  );
}
