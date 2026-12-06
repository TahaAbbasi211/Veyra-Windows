import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  Edit3,
  FolderOpen,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type {
  AppPreferences,
  AppStateSnapshot,
  ProxyScope,
  RoutingPreset,
  RoutingRule,
  RuleMatchType,
  RuleOutbound,
  WindowsProcessInfo,
} from '@shared/types';
import { useI18n } from '../i18n';
import {
  InfoBanner,
  Modal,
  NeuSwitch,
  SearchField,
  SectionHeader,
  StatusPill,
  VeyraCard,
} from '../components/Neumorphic';

export function RoutingPage({
  snapshot,
  onUpdatePrefs,
}: {
  snapshot: AppStateSnapshot;
  onUpdatePrefs: (patch: Partial<AppPreferences>, reconnect?: boolean) => void;
}) {
  const { t } = useI18n();
  const { preferences } = snapshot;

  const [showAddRule, setShowAddRule] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [matchType, setMatchType] = useState<RuleMatchType>('domain_suffix');
  const [pattern, setPattern] = useState('');
  const [outbound, setOutbound] = useState<RuleOutbound>('direct');
  const [remark, setRemark] = useState('');

  const hasProcessRules = useMemo(
    () => preferences.routingRules.some((r) => r.enabled && r.matchType === 'process_name'),
    [preferences.routingRules],
  );
  const needsSingBoxTunWarning =
    (preferences.proxyScope !== 'ALL' || hasProcessRules) &&
    (!preferences.tun.enabled || preferences.tun.engine !== 'sing-box');

  const [apps, setApps] = useState<WindowsProcessInfo[]>([]);
  const [appSearch, setAppSearch] = useState('');
  const [loadingApps, setLoadingApps] = useState(false);

  const loadApps = async () => {
    setLoadingApps(true);
    try {
      const list = await window.veyra.listWindowsApps();
      setApps(list);
    } finally {
      setLoadingApps(false);
    }
  };

  useEffect(() => {
    void loadApps();
  }, []);

  const presets: { id: RoutingPreset; title: string; sub: string }[] = [
    { id: 'global', title: t('presetGlobal'), sub: t('presetGlobalSub') },
    { id: 'bypass_lan', title: t('presetBypassLan'), sub: t('presetBypassLanSub') },
    { id: 'bypass_ir', title: t('presetBypassIr'), sub: t('presetBypassIrSub') },
    { id: 'bypass_cn', title: t('presetBypassCn'), sub: t('presetBypassCnSub') },
    { id: 'custom', title: t('presetCustom'), sub: t('presetCustomSub') },
  ];

  const selectedSet = useMemo(
    () => new Set(preferences.selectedAppIds.map((s) => s.toLowerCase())),
    [preferences.selectedAppIds],
  );

  const mergedApps = useMemo(() => {
    const map = new Map<string, WindowsProcessInfo>();
    for (const app of apps) map.set(app.name.toLowerCase(), app);
    for (const sel of preferences.selectedAppIds) {
      if (!map.has(sel.toLowerCase())) {
        map.set(sel.toLowerCase(), { name: sel, displayName: sel, path: '', running: false });
      }
    }
    const q = appSearch.trim().toLowerCase();
    return Array.from(map.values()).filter(
      (a) => !q || a.name.toLowerCase().includes(q) || a.displayName.toLowerCase().includes(q),
    );
  }, [apps, preferences.selectedAppIds, appSearch]);

  const toggleApp = (exeName: string) => {
    const lower = exeName.toLowerCase();
    const next = selectedSet.has(lower)
      ? preferences.selectedAppIds.filter((a) => a.toLowerCase() !== lower)
      : [...preferences.selectedAppIds, exeName];
    const nextScope: ProxyScope =
      preferences.proxyScope === 'ALL' && !selectedSet.has(lower)
        ? 'ONLY_SELECTED'
        : preferences.proxyScope;
    onUpdatePrefs({ selectedAppIds: next, proxyScope: nextScope }, true);
  };

  const openNewRuleModal = () => {
    setEditingRuleId(null);
    setMatchType('domain_suffix');
    setPattern('');
    setOutbound('direct');
    setRemark('');
    setShowAddRule(true);
  };

  const openEditRuleModal = (rule: RoutingRule) => {
    setEditingRuleId(rule.id);
    setMatchType(rule.matchType);
    setPattern(rule.pattern);
    setOutbound(rule.outbound);
    setRemark(rule.remark ?? '');
    setShowAddRule(true);
  };

  const moveRule = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= preferences.routingRules.length) return;
    const next = [...preferences.routingRules];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onUpdatePrefs({ routingRules: next }, true);
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pattern.trim()) return;
    if (editingRuleId) {
      const next = preferences.routingRules.map((r) =>
        r.id === editingRuleId
          ? { ...r, matchType, pattern: pattern.trim(), outbound, remark: remark.trim() || undefined }
          : r,
      );
      onUpdatePrefs({ routingRules: next }, true);
    } else {
      const rule: RoutingRule = {
        id: `${Date.now()}`,
        enabled: true,
        matchType,
        pattern: pattern.trim(),
        outbound,
        remark: remark.trim() || undefined,
      };
      onUpdatePrefs({ routingRules: [...preferences.routingRules, rule] }, true);
    }
    setEditingRuleId(null);
    setPattern('');
    setRemark('');
    setShowAddRule(false);
  };

  return (
    <div className="page-container">
      <div>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{t('routingTitle')}</h1>
        <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
          {t('routingSubtitle')}
        </p>
      </div>

      {/* Routing Presets */}
      <div>
        <SectionHeader title={t('routingPresetLabel')} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginTop: 8 }}>
          {presets.map((p) => (
            <VeyraCard
              key={p.id}
              selected={preferences.routingPreset === p.id}
              onClick={() => onUpdatePrefs({ routingPreset: p.id }, true)}
              style={{ padding: 14, borderRadius: 18 }}
            >
              <div style={{ fontSize: 13.5, fontWeight: 700, color: preferences.routingPreset === p.id ? 'var(--accent-idle)' : 'var(--text-primary)' }}>
                {p.title}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 4, lineHeight: 1.4 }}>
                {p.sub}
              </div>
            </VeyraCard>
          ))}
        </div>
      </div>

      {/* Ad Block */}
      <VeyraCard style={{ padding: '14px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="neu-raised-sm" style={{ width: 38, height: 38, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Ban size={18} color="var(--danger)" />
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{t('blockAdsTitle')}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t('blockAdsSub')}</div>
            </div>
          </div>
          <NeuSwitch
            checked={preferences.blockAds}
            onChange={(v) => onUpdatePrefs({ blockAds: v }, true)}
          />
        </div>
      </VeyraCard>

      {/* Custom Rules */}
      <VeyraCard>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <span style={{ fontSize: 15, fontWeight: 700 }}>{t('customRulesTitle')}</span>
          <button
            type="button"
            className="neu-primary-btn"
            style={{ height: 36, padding: '0 14px', fontSize: 12.5 }}
            onClick={openNewRuleModal}
          >
            <Plus size={15} />
            {t('addRuleBtn')}
          </button>
        </div>

        {preferences.routingRules.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '10px 0' }}>{t('noRulesYet')}</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {preferences.routingRules.map((rule, idx) => (
              <div
                key={rule.id}
                className="neu-inset-sm"
                style={{
                  padding: '10px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <StatusPill
                      text={rule.outbound.toUpperCase()}
                      color={
                        rule.outbound === 'proxy'
                          ? 'var(--accent-idle)'
                          : rule.outbound === 'direct'
                            ? 'var(--success)'
                            : 'var(--danger)'
                      }
                    />
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                      {rule.matchType}
                    </span>
                    {rule.remark && (
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>({rule.remark})</span>
                    )}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-primary)', marginTop: 4, wordBreak: 'break-all' }}>
                    {rule.pattern}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="neu-soft-btn"
                    title={t('moveRuleUp')}
                    disabled={idx === 0}
                    style={{ minHeight: 32, padding: '4px 8px' }}
                    onClick={() => moveRule(idx, -1)}
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    className="neu-soft-btn"
                    title={t('moveRuleDown')}
                    disabled={idx === preferences.routingRules.length - 1}
                    style={{ minHeight: 32, padding: '4px 8px' }}
                    onClick={() => moveRule(idx, 1)}
                  >
                    <ArrowDown size={13} />
                  </button>
                  <button
                    type="button"
                    className="neu-soft-btn"
                    title={t('editRuleBtn')}
                    style={{ minHeight: 32, padding: '4px 8px' }}
                    onClick={() => openEditRuleModal(rule)}
                  >
                    <Edit3 size={13} />
                  </button>
                  <NeuSwitch
                    checked={rule.enabled}
                    onChange={(enabled) =>
                      onUpdatePrefs(
                        {
                          routingRules: preferences.routingRules.map((r) =>
                            r.id === rule.id ? { ...r, enabled } : r,
                          ),
                        },
                        true,
                      )
                    }
                  />
                  <button
                    type="button"
                    className="neu-soft-btn is-danger"
                    style={{ minHeight: 32, padding: '4px 8px' }}
                    onClick={() =>
                      onUpdatePrefs(
                        { routingRules: preferences.routingRules.filter((r) => r.id !== rule.id) },
                        true,
                      )
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </VeyraCard>

      {needsSingBoxTunWarning && (
        <InfoBanner icon={<AlertTriangle size={16} />} text={t('splitTunWarning')} tone="var(--warning)" />
      )}

      {/* Windows Per-App Split Tunneling (TUN Mode) */}
      <VeyraCard>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>{t('splitTitle')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{t('splitSubtitle')}</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="neu-soft-btn"
              onClick={async () => {
                const exe = await window.veyra.pickWindowsApp();
                if (exe && !selectedSet.has(exe.toLowerCase())) {
                  toggleApp(exe);
                }
              }}
            >
              <FolderOpen size={15} />
              {t('splitPickExe')}
            </button>
            <button type="button" className="neu-soft-btn" onClick={() => void loadApps()}>
              <RefreshCw size={14} className={loadingApps ? 'spin-anim' : ''} />
              {t('splitRefreshApps')}
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, marginBottom: 14 }}>
          {(
            [
              { id: 'ALL', title: t('splitModeAll'), desc: t('splitModeAllDesc') },
              { id: 'ONLY_SELECTED', title: t('splitModeOnly'), desc: t('splitModeOnlyDesc') },
              { id: 'BYPASS_SELECTED', title: t('splitModeBypass'), desc: t('splitModeBypassDesc') },
            ] as { id: ProxyScope; title: string; desc: string }[]
          ).map((m) => (
            <div
              key={m.id}
              onClick={() => onUpdatePrefs({ proxyScope: m.id }, true)}
              className={`neu-inset-sm neu-clickable ${preferences.proxyScope === m.id ? 'neu-selected' : ''}`}
              style={{ padding: 12 }}
            >
              <div style={{ fontSize: 13, fontWeight: 700, color: preferences.proxyScope === m.id ? 'var(--accent-idle)' : 'var(--text-primary)' }}>
                {m.title}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 3 }}>{m.desc}</div>
            </div>
          ))}
        </div>

        <SearchField value={appSearch} onChange={setAppSearch} placeholder={t('splitSearchApps')} />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10, marginTop: 12, maxHeight: 300, overflowY: 'auto', padding: 4 }}>
          {mergedApps.map((app) => {
            const checked = selectedSet.has(app.name.toLowerCase());
            return (
              <div
                key={app.name}
                className="neu-raised-sm"
                style={{
                  padding: '10px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {app.displayName}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>{app.name}</span>
                    {app.running && <span style={{ color: 'var(--success)', fontWeight: 600 }}>• {t('splitRunning')}</span>}
                  </div>
                </div>
                <NeuSwitch checked={checked} onChange={() => toggleApp(app.name)} />
              </div>
            );
          })}
        </div>
      </VeyraCard>

      {showAddRule && (
        <Modal
          title={editingRuleId ? t('editRuleBtn') : t('addRuleBtn')}
          onClose={() => {
            setShowAddRule(false);
            setEditingRuleId(null);
          }}
          maxWidth={460}
        >
          <form onSubmit={handleSaveRule} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{t('ruleMatchType')}</span>
              <select
                className="neu-select"
                value={matchType}
                onChange={(e) => setMatchType(e.target.value as RuleMatchType)}
              >
                <option value="domain_suffix">Domain Suffix (e.g. google.com)</option>
                <option value="domain">Exact Domain</option>
                <option value="domain_keyword">Domain Keyword</option>
                <option value="ip_cidr">IP / CIDR (e.g. 1.1.1.0/24)</option>
                <option value="process_name">Windows Process (.exe, TUN mode)</option>
                <option value="geosite">GeoSite Category (e.g. openai)</option>
                <option value="geoip">GeoIP Country (e.g. ir)</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{t('rulePattern')}</span>
              <input
                className="neu-input"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                placeholder={matchType === 'process_name' ? 'steam.exe, discord.exe' : 'example.com, example.org'}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{t('ruleOutbound')}</span>
              <select
                className="neu-select"
                value={outbound}
                onChange={(e) => setOutbound(e.target.value as RuleOutbound)}
              >
                <option value="proxy">Proxy (VPN)</option>
                <option value="direct">Direct (Bypass)</option>
                <option value="block">Block (Reject)</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{t('ruleRemark')}</span>
              <input
                className="neu-input"
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                placeholder="Work / Gaming / Local"
              />
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
              <button type="button" className="neu-soft-btn" onClick={() => setShowAddRule(false)}>
                {t('actionCancel')}
              </button>
              <button type="submit" className="neu-primary-btn">
                {t('actionSave')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
