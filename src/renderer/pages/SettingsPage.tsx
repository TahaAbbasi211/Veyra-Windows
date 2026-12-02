import React, { useEffect, useRef, useState } from 'react';
import {
  Cpu,
  Download,
  FolderOpen,
  Globe,
  HardDrive,
  Laptop,
  Palette,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  DEFAULT_PREFERENCES,
  type AppPreferences,
  type AppStateSnapshot,
  type CoreDownloadProgress,
  type DnsMode,
  type LanguageMode,
  type SystemProxyMode,
  type ThemeMode,
  type TunEngine,
  type TunStack,
} from '@shared/types';
import { clampMtu, parseValidPort, validateInboundPorts } from '@shared/settingsValidation';
import { useI18n } from '../i18n';
import { NeuSwitch, SectionHeader, StatusPill, VeyraCard } from '../components/Neumorphic';

function CommitInput({
  value,
  onCommit,
  type = 'text',
  style,
  placeholder,
}: {
  value: string;
  onCommit: (next: string) => boolean | void;
  type?: 'text' | 'number';
  style?: React.CSSProperties;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  const skipBlurRef = useRef(false);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commit = () => {
    if (draft === value) return;
    const accepted = onCommit(draft);
    if (accepted === false) {
      setDraft(value);
    }
  };

  return (
    <input
      className="neu-input"
      type={type}
      style={style}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (skipBlurRef.current) {
          skipBlurRef.current = false;
          return;
        }
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          skipBlurRef.current = true;
          commit();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          skipBlurRef.current = true;
          setDraft(value);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export function SettingsPage({
  snapshot,
  downloadProgress,
  onUpdatePrefs,
  onElevate,
  onNotify,
}: {
  snapshot: AppStateSnapshot;
  downloadProgress: CoreDownloadProgress | null;
  onUpdatePrefs: (patch: Partial<AppPreferences>, reconnect?: boolean) => void;
  onElevate: () => void;
  onNotify: (msg: string) => void;
}) {
  const { t } = useI18n();
  const { preferences, coreVersions, isAdmin } = snapshot;
  const [checking, setChecking] = useState(false);
  const [latestInfo, setLatestInfo] = useState<{ xray: string; singBox: string } | null>(null);
  const [downloading, setDownloading] = useState(false);

  const handleCheckUpdates = async () => {
    setChecking(true);
    try {
      const latest = await window.veyra.checkCoreUpdates();
      setLatestInfo(latest);
      onNotify(`Latest: Xray ${latest.xray} · sing-box ${latest.singBox}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  };

  const handleDownloadCores = async () => {
    setDownloading(true);
    try {
      await window.veyra.downloadCores();
      onNotify('Core binaries and GeoIP databases updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloading(false);
    }
  };

  const commitPort = (field: 'socksPort' | 'httpPort' | 'pacPort', raw: string): boolean => {
    const parsed = parseValidPort(raw);
    if (parsed === null) {
      onNotify('Port must be an integer between 1024 and 65535.');
      return false;
    }
    const nextInbounds = { ...preferences.inbounds, [field]: parsed };
    const portErr = validateInboundPorts(nextInbounds);
    if (portErr) {
      onNotify(portErr);
      return false;
    }
    if (parsed !== preferences.inbounds[field]) {
      onUpdatePrefs({ inbounds: nextInbounds }, true);
    }
    return true;
  };

  return (
    <div className="page-container" style={{ maxWidth: 860 }}>
      <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{t('settingsTitle')}</h1>

      {/* 1. Windows TUN Mode */}
      <SectionHeader title={t('settingsTunSection')} />
      <VeyraCard style={{ padding: 0, overflow: 'hidden' }}>
        <SettingSwitchRow
          icon={<Shield size={18} color="var(--success)" />}
          title={t('tunModeTitle')}
          subtitle={t('tunModeSub')}
          checked={preferences.tun.enabled}
          emerald
          onChange={(enabled) => onUpdatePrefs({ tun: { ...preferences.tun, enabled } }, true)}
        />
        {!isAdmin && (
          <div style={{ padding: '10px 18px', borderBottom: '1px solid var(--card-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--warning-soft)' }}>
            <span style={{ fontSize: 12.5, color: 'var(--warning)', fontWeight: 600 }}>{t('elevateHint')}</span>
            <button type="button" className="neu-primary-btn" style={{ height: 32, padding: '0 12px', fontSize: 12 }} onClick={onElevate}>
              <ShieldAlert size={14} />
              {t('elevateNow')}
            </button>
          </div>
        )}
        <SettingControlRow title={t('settingsTunEngine')}>
          <select
            className="neu-select"
            value={preferences.tun.engine}
            onChange={(e) =>
              onUpdatePrefs({ tun: { ...preferences.tun, engine: e.target.value as TunEngine } }, true)
            }
          >
            <option value="sing-box">sing-box + Wintun (Recommended)</option>
            <option value="xray">Xray Native TUN + Wintun</option>
          </select>
        </SettingControlRow>
        <SettingControlRow title={t('settingsTunStack')}>
          <select
            className="neu-select"
            value={preferences.tun.stack}
            onChange={(e) =>
              onUpdatePrefs({ tun: { ...preferences.tun, stack: e.target.value as TunStack } }, true)
            }
          >
            <option value="mixed">mixed</option>
            <option value="system">system</option>
            <option value="gvisor">gvisor</option>
          </select>
        </SettingControlRow>
        <SettingControlRow title={t('settingsTunMtu')}>
          <CommitInput
            style={{ width: 110, height: 36 }}
            type="number"
            value={String(preferences.tun.mtu)}
            onCommit={(raw) => {
              const mtu = clampMtu(raw, preferences.tun.mtu);
              if (mtu === preferences.tun.mtu) return false;
              onUpdatePrefs({ tun: { ...preferences.tun, mtu } }, true);
              return true;
            }}
          />
        </SettingControlRow>
        <SettingControlRow title={t('settingsTunIfName')}>
          <CommitInput
            style={{ width: 160, height: 36 }}
            value={preferences.tun.interfaceName}
            onCommit={(raw) => {
              const interfaceName = raw.trim() || DEFAULT_PREFERENCES.tun.interfaceName;
              if (interfaceName === preferences.tun.interfaceName) return false;
              onUpdatePrefs({ tun: { ...preferences.tun, interfaceName } }, true);
              return true;
            }}
          />
        </SettingControlRow>
        <SettingSwitchRow
          title={t('settingsTunAutoRoute')}
          subtitle={t('settingsTunAutoRouteSub')}
          checked={preferences.tun.autoRoute}
          onChange={(autoRoute) => onUpdatePrefs({ tun: { ...preferences.tun, autoRoute } }, true)}
        />
        <SettingSwitchRow
          title={t('settingsTunStrictRoute')}
          subtitle={t('settingsTunStrictRouteSub')}
          checked={preferences.tun.strictRoute}
          onChange={(strictRoute) => onUpdatePrefs({ tun: { ...preferences.tun, strictRoute } }, true)}
        />
        <SettingSwitchRow
          title={t('settingsTunDnsHijack')}
          subtitle={t('settingsTunDnsHijackSub')}
          checked={preferences.tun.dnsHijack}
          onChange={(dnsHijack) => onUpdatePrefs({ tun: { ...preferences.tun, dnsHijack } }, true)}
        />
        <SettingSwitchRow
          title={t('settingsIpv6')}
          subtitle={t('settingsIpv6Sub')}
          checked={preferences.ipv6Enabled}
          onChange={(ipv6Enabled) => onUpdatePrefs({ ipv6Enabled }, true)}
          last
        />
      </VeyraCard>

      {/* 2. System Proxy & Local Ports */}
      <SectionHeader title={t('settingsProxySection')} />
      <VeyraCard style={{ padding: 0, overflow: 'hidden' }}>
        <SettingControlRow title={t('settingsSysProxyMode')}>
          <select
            className="neu-select"
            value={preferences.systemProxyMode}
            onChange={(e) => onUpdatePrefs({ systemProxyMode: e.target.value as SystemProxyMode }, true)}
          >
            <option value="set">{t('sysProxySet')}</option>
            <option value="pac">{t('sysProxyPac')}</option>
            <option value="clear">{t('sysProxyClear')}</option>
            <option value="unchanged">{t('sysProxyUnchanged')}</option>
          </select>
        </SettingControlRow>
        <SettingControlRow title={t('settingsSocksPort')}>
          <CommitInput
            style={{ width: 110, height: 36 }}
            type="number"
            value={String(preferences.inbounds.socksPort ?? DEFAULT_PREFERENCES.inbounds.socksPort)}
            onCommit={(raw) => commitPort('socksPort', raw)}
          />
        </SettingControlRow>
        <SettingControlRow title={t('settingsHttpPort')}>
          <CommitInput
            style={{ width: 110, height: 36 }}
            type="number"
            value={String(preferences.inbounds.httpPort ?? DEFAULT_PREFERENCES.inbounds.httpPort)}
            onCommit={(raw) => commitPort('httpPort', raw)}
          />
        </SettingControlRow>
        <SettingControlRow title={t('settingsPacPort')}>
          <CommitInput
            style={{ width: 110, height: 36 }}
            type="number"
            value={String(preferences.inbounds.pacPort ?? DEFAULT_PREFERENCES.inbounds.pacPort)}
            onCommit={(raw) => commitPort('pacPort', raw)}
          />
        </SettingControlRow>
        <SettingControlRow title={t('settingsBypassList')}>
          <CommitInput
            style={{ width: 320, height: 36 }}
            value={preferences.systemProxyBypass}
            onCommit={(systemProxyBypass) => onUpdatePrefs({ systemProxyBypass }, true)}
          />
        </SettingControlRow>
        <SettingSwitchRow
          title={t('settingsAllowLan')}
          subtitle={t('settingsAllowLanSub')}
          checked={preferences.inbounds.allowLan}
          onChange={(allowLan) => onUpdatePrefs({ inbounds: { ...preferences.inbounds, allowLan } }, true)}
          last
        />
      </VeyraCard>

      {/* 3. Core, Anti-Censorship & DNS */}
      <SectionHeader title={t('settingsCoreSection')} />
      <VeyraCard style={{ padding: 0, overflow: 'hidden' }}>
        <SettingControlRow title={t('settingsDns')}>
          <select
            className="neu-select"
            value={preferences.dnsMode}
            onChange={(e) => onUpdatePrefs({ dnsMode: e.target.value as DnsMode }, true)}
          >
            <option value="AUTOMATIC">{t('settingsDnsAuto')}</option>
            <option value="CLOUDFLARE">{t('settingsDnsCloudflare')}</option>
            <option value="GOOGLE">{t('settingsDnsGoogle')}</option>
            <option value="ADGUARD">{t('settingsDnsAdguard')}</option>
            <option value="CUSTOM">{t('settingsDnsCustom')}</option>
          </select>
        </SettingControlRow>
        {preferences.dnsMode === 'CUSTOM' && (
          <SettingControlRow title={t('settingsDnsCustom')}>
            <CommitInput
              style={{ width: 220, height: 36 }}
              value={preferences.customDns}
              onCommit={(customDns) => onUpdatePrefs({ customDns }, true)}
              placeholder="1.1.1.1, 8.8.8.8"
            />
          </SettingControlRow>
        )}
        <SettingSwitchRow
          icon={<Sparkles size={17} color="var(--accent-idle)" />}
          title={t('settingsFragment')}
          subtitle={t('settingsFragmentSub')}
          checked={preferences.fragment.enabled}
          onChange={(enabled) => onUpdatePrefs({ fragment: { ...preferences.fragment, enabled } }, true)}
        />
        {preferences.fragment.enabled && (
          <div style={{ padding: '12px 18px', borderBottom: '1px solid var(--card-border)', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <label style={{ fontSize: 12 }}>
              Packets
              <CommitInput
                style={{ height: 34, marginTop: 4 }}
                value={preferences.fragment.packets}
                onCommit={(packets) => onUpdatePrefs({ fragment: { ...preferences.fragment, packets } }, true)}
              />
            </label>
            <label style={{ fontSize: 12 }}>
              Length
              <CommitInput
                style={{ height: 34, marginTop: 4 }}
                value={preferences.fragment.length}
                onCommit={(length) => onUpdatePrefs({ fragment: { ...preferences.fragment, length } }, true)}
              />
            </label>
            <label style={{ fontSize: 12 }}>
              Interval (ms)
              <CommitInput
                style={{ height: 34, marginTop: 4 }}
                value={preferences.fragment.interval}
                onCommit={(interval) => onUpdatePrefs({ fragment: { ...preferences.fragment, interval } }, true)}
              />
            </label>
          </div>
        )}
        <SettingSwitchRow
          title={t('settingsMux')}
          subtitle={t('settingsMuxSub')}
          checked={preferences.mux.enabled}
          onChange={(enabled) => onUpdatePrefs({ mux: { ...preferences.mux, enabled } }, true)}
        />
        <SettingSwitchRow
          title={t('settingsSniffing')}
          subtitle={t('settingsSniffingSub')}
          checked={preferences.sniffingEnabled}
          onChange={(sniffingEnabled) => onUpdatePrefs({ sniffingEnabled }, true)}
        />
        <SettingSwitchRow
          title={t('settingsAllowInsecure')}
          checked={preferences.allowInsecureGlobal}
          onChange={(allowInsecureGlobal) => onUpdatePrefs({ allowInsecureGlobal }, true)}
        />
        <SettingControlRow title={t('settingsFingerprint')}>
          <select
            className="neu-select"
            value={preferences.defaultFingerprint}
            onChange={(e) => onUpdatePrefs({ defaultFingerprint: e.target.value }, true)}
          >
            {['chrome', 'firefox', 'safari', 'ios', 'edge', 'randomized', ''].map((fp) => (
              <option key={fp || 'none'} value={fp}>
                {fp || 'None'}
              </option>
            ))}
          </select>
        </SettingControlRow>
        <SettingControlRow title={t('settingsDelayUrl')} last>
          <CommitInput
            style={{ width: 290, height: 36 }}
            value={preferences.delayTestUrl}
            onCommit={(delayTestUrl) => onUpdatePrefs({ delayTestUrl })}
          />
        </SettingControlRow>
      </VeyraCard>

      {/* 4. Core & GeoIP Manager */}
      <SectionHeader title={t('settingsCoresManagerSection')} />
      <VeyraCard>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <StatusPill text={`Xray: ${coreVersions.xray ?? 'Missing'}`} color={coreVersions.xray ? 'var(--success)' : 'var(--danger)'} />
          <StatusPill text={`sing-box: ${coreVersions.singBox ?? 'Missing'}`} color={coreVersions.singBox ? 'var(--success)' : 'var(--danger)'} />
          <StatusPill text={`Wintun: ${coreVersions.wintun ?? 'Missing'}`} color={coreVersions.wintun ? 'var(--success)' : 'var(--danger)'} />
          <StatusPill text={`GeoIP/GeoSite: ${coreVersions.geoipPresent && coreVersions.geositePresent ? 'Ready' : 'Missing'}`} color={coreVersions.geoipPresent ? 'var(--accent-idle)' : 'var(--warning)'} />
        </div>
        {latestInfo && (
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 10 }}>
            Latest upstream: Xray {latestInfo.xray} · sing-box {latestInfo.singBox}
          </div>
        )}
        {downloadProgress && !downloadProgress.done && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 5 }}>{downloadProgress.stage}</div>
            <div className="neu-inset-sm" style={{ height: 8, overflow: 'hidden' }}>
              <div style={{ width: `${downloadProgress.percent}%`, height: '100%', background: 'var(--accent-idle)' }} />
            </div>
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button type="button" className="neu-soft-btn" disabled={checking} onClick={() => void handleCheckUpdates()}>
            <RefreshCw size={15} className={checking ? 'spin-anim' : ''} />
            {t('settingsCheckUpdates')}
          </button>
          <button type="button" className="neu-primary-btn" style={{ height: 40 }} disabled={downloading} onClick={() => void handleDownloadCores()}>
            <Download size={15} />
            {t('settingsUpdateCores')}
          </button>
          <button type="button" className="neu-soft-btn" onClick={() => void window.veyra.openBinFolder()}>
            <FolderOpen size={15} />
            {t('settingsOpenBinFolder')}
          </button>
        </div>
      </VeyraCard>

      {/* 5. Windows Integration */}
      <SectionHeader title={t('settingsWindowsSection')} />
      <VeyraCard style={{ padding: 0, overflow: 'hidden' }}>
        <SettingSwitchRow
          icon={<Laptop size={17} color="var(--accent-idle)" />}
          title={t('settingsStartWindows')}
          checked={preferences.startWithWindows}
          onChange={(startWithWindows) => onUpdatePrefs({ startWithWindows })}
        />
        <SettingSwitchRow
          title={t('settingsStartMinimized')}
          checked={preferences.startMinimized}
          onChange={(startMinimized) => onUpdatePrefs({ startMinimized })}
        />
        <SettingSwitchRow
          title={t('settingsCloseToTray')}
          checked={preferences.closeToTray}
          onChange={(closeToTray) => onUpdatePrefs({ closeToTray })}
        />
        <SettingSwitchRow
          title={t('settingsAutoConnect')}
          checked={preferences.autoConnect}
          onChange={(autoConnect) => onUpdatePrefs({ autoConnect })}
        />
        <SettingControlRow title={`${t('settingsHotkeys')} (Connect / TUN)`} last>
          <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
            Ctrl+Alt+V  /  Ctrl+Alt+T
          </span>
        </SettingControlRow>
      </VeyraCard>

      {/* 6. Appearance & Language */}
      <SectionHeader title={t('settingsAppearanceSection')} />
      <VeyraCard style={{ padding: 0, overflow: 'hidden' }}>
        <SettingControlRow icon={<Palette size={17} color="var(--accent-idle)" />} title={t('settingsTheme')}>
          <select
            className="neu-select"
            value={preferences.theme}
            onChange={(e) => onUpdatePrefs({ theme: e.target.value as ThemeMode })}
          >
            <option value="SYSTEM">{t('settingsThemeSystem')}</option>
            <option value="LIGHT">{t('settingsThemeLight')}</option>
            <option value="DARK">{t('settingsThemeDark')}</option>
          </select>
        </SettingControlRow>
        <SettingControlRow icon={<Globe size={17} color="var(--accent-idle)" />} title={t('settingsLanguage')}>
          <select
            className="neu-select"
            value={preferences.language}
            onChange={(e) => onUpdatePrefs({ language: e.target.value as LanguageMode })}
          >
            <option value="SYSTEM">{t('settingsLangSystem')}</option>
            <option value="ENGLISH">{t('settingsLangEnglish')}</option>
            <option value="PERSIAN">{t('settingsLangPersian')}</option>
          </select>
        </SettingControlRow>
        <SettingSwitchRow
          title={t('settingsPersianDigits')}
          subtitle={t('settingsPersianDigitsSub')}
          checked={preferences.persianDigits}
          onChange={(persianDigits) => onUpdatePrefs({ persianDigits })}
          last
        />
      </VeyraCard>

      {/* 7. About & Licenses */}
      <SectionHeader title={t('settingsAboutSection')} />
      <VeyraCard>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <Cpu size={18} color="var(--accent-idle)" />
          <strong style={{ fontSize: 15 }}>Veyra for Windows v0.1.4</strong>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          {t('aboutBody')}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12, fontSize: 12, color: 'var(--text-muted)' }}>
          <span><HardDrive size={12} style={{ verticalAlign: 'middle' }} /> Xray-core (MPL-2.0)</span>
          <span>• sing-box (GPL-3.0)</span>
          <span>• Wintun Driver</span>
          <span>• Inter & Vazirmatn (SIL OFL 1.1)</span>
        </div>
      </VeyraCard>
    </div>
  );
}

function SettingSwitchRow({
  icon,
  title,
  subtitle,
  checked,
  emerald = false,
  onChange,
  last = false,
}: {
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  checked: boolean;
  emerald?: boolean;
  onChange: (next: boolean) => void;
  last?: boolean;
}) {
  return (
    <div
      onClick={() => onChange(!checked)}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 14,
        padding: '14px 18px',
        cursor: 'pointer',
        borderBottom: last ? 'none' : '1px solid var(--card-border)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
        {icon && (
          <div className="neu-raised-sm" style={{ width: 36, height: 36, borderRadius: 11, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {icon}
          </div>
        )}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{title}</div>
          {subtitle && (
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{subtitle}</div>
          )}
        </div>
      </div>
      <NeuSwitch checked={checked} onChange={onChange} emerald={emerald} />
    </div>
  );
}

function SettingControlRow({
  icon,
  title,
  children,
  last = false,
}: {
  icon?: React.ReactNode;
  title: string;
  children: React.ReactNode;
  last?: boolean;
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 14,
        padding: '13px 18px',
        borderBottom: last ? 'none' : '1px solid var(--card-border)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {icon && (
          <div className="neu-raised-sm" style={{ width: 36, height: 36, borderRadius: 11, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {icon}
          </div>
        )}
        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{title}</span>
      </div>
      {children}
    </div>
  );
}
