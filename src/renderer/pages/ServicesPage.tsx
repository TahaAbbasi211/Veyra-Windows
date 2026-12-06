import React, { useState } from 'react';
import { Link2, RefreshCw, Trash2 } from 'lucide-react';
import { formatDataSize, formatDate, formatNumber, localizeDigits } from '@shared/formatters';
import { subscriptionStats, type AppPreferences, type AppStateSnapshot } from '@shared/types';
import { useI18n } from '../i18n';
import {
  EmptyState,
  Modal,
  NeuSwitch,
  SectionHeader,
  StatusPill,
  VeyraCard,
} from '../components/Neumorphic';
import type { NavTab } from '../components/Sidebar';

export function ServicesPage({
  snapshot,
  onNavigate,
  onUpdatePrefs,
  onNotify,
}: {
  snapshot: AppStateSnapshot;
  onNavigate: (tab: NavTab) => void;
  onUpdatePrefs: (patch: Partial<AppPreferences>, reconnect?: boolean) => void;
  onNotify: (msg: string) => void;
}) {
  const { t, lang, persianDigits, units } = useI18n();
  const { subscriptions, servers, preferences } = snapshot;
  const [refreshingId, setRefreshingId] = useState<string | 'ALL' | null>(null);
  const [confirmClearId, setConfirmClearId] = useState<string | 'ALL' | null>(null);

  const handleRefreshAll = async () => {
    setRefreshingId('ALL');
    try {
      const res = await window.veyra.refreshAllSubscriptions();
      onNotify(`Refreshed ${res.refreshed} subscription(s).`);
    } finally {
      setRefreshingId(null);
    }
  };

  const handleRefreshOne = async (subId: string) => {
    setRefreshingId(subId);
    try {
      const res = await window.veyra.refreshSubscription(subId);
      onNotify(res.ok ? 'Subscription updated.' : 'Failed to refresh subscription.');
    } finally {
      setRefreshingId(null);
    }
  };

  const isAnyRefreshing = refreshingId !== null;

  return (
    <div className="page-container" style={{ maxWidth: 760 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{t('servicesTitle')}</h1>
        <button
          type="button"
          className="neu-raised-circle"
          disabled={isAnyRefreshing || subscriptions.length === 0}
          onClick={() => void handleRefreshAll()}
          style={{
            width: 44,
            height: 44,
            border: 'none',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--accent-idle)',
            cursor: subscriptions.length === 0 ? 'not-allowed' : 'pointer',
          }}
        >
          <RefreshCw size={19} className={refreshingId === 'ALL' ? 'spin-anim' : ''} />
        </button>
      </div>

      {/* Background Auto-Refresh Settings */}
      <VeyraCard style={{ padding: 0, overflow: 'hidden' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            padding: '13px 18px',
            borderBottom: '1px solid var(--card-border)',
          }}
        >
          <span style={{ fontSize: 13.5, fontWeight: 600 }}>{t('servicesAutoRefresh')}</span>
          <select
            className="neu-select"
            value={String(preferences.subscriptionAutoRefreshHours)}
            onChange={(e) => onUpdatePrefs({ subscriptionAutoRefreshHours: Number(e.target.value) })}
          >
            <option value="0">{t('servicesRefreshOff')}</option>
            <option value="6">{t('servicesEveryHours', formatNumber(6, persianDigits))}</option>
            <option value="12">{t('servicesEveryHours', formatNumber(12, persianDigits))}</option>
            <option value="24">{t('servicesEveryHours', formatNumber(24, persianDigits))}</option>
          </select>
        </div>
        <div
          onClick={() => onUpdatePrefs({ autoRefreshOnStartup: !preferences.autoRefreshOnStartup })}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            padding: '13px 18px',
            cursor: 'pointer',
          }}
        >
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>{t('servicesRefreshOnStart')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{t('servicesRefreshOnStartSub')}</div>
          </div>
          <NeuSwitch
            checked={preferences.autoRefreshOnStartup}
            onChange={(autoRefreshOnStartup) => onUpdatePrefs({ autoRefreshOnStartup })}
          />
        </div>
      </VeyraCard>

      {subscriptions.length === 0 ? (
        <EmptyState
          icon={<Link2 size={28} />}
          title={t('homeNoSubscriptionTitle')}
          subtitle={t('serversEmptySubtitle')}
          action={
            <button type="button" className="neu-primary-btn" onClick={() => onNavigate('servers')}>
              {t('servicesServersBtn')}
            </button>
          }
        />
      ) : (
        subscriptions.map((sub) => {
          const info = sub.info;
          const stats = subscriptionStats(info);
          const subServerCount = servers.filter((s) => s.subscriptionId === sub.id).length || servers.filter((s) => s.origin === 'SUBSCRIPTION').length;
          const remainingFrac = stats?.hasQuota ? stats.remainingFraction : 1;
          const remainingPct = Math.round(remainingFrac * 100);
          const expired = stats?.expired ?? false;

          return (
            <div key={sub.id} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <VeyraCard selected>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <QuotaRingGauge
                    fraction={remainingFrac}
                    label={localizeDigits(`${remainingPct}%`, persianDigits)}
                    expired={expired}
                  />

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 16.5, fontWeight: 700 }}>
                      {info?.title || sub.title || t('servicesDefaultTitle')}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {formatNumber(subServerCount, persianDigits)} {t('servicesServersBtn').toLowerCase()}
                    </div>
                    <div style={{ marginTop: 6 }}>
                      <StatusPill
                        text={expired ? t('servicesExpired') : t('servicesActive')}
                        color={expired ? 'var(--danger)' : 'var(--success)'}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="neu-raised-sm"
                      style={{ width: 38, height: 38, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                      disabled={isAnyRefreshing}
                      onClick={() => void handleRefreshOne(sub.id)}
                    >
                      <RefreshCw size={16} color="var(--text-primary)" className={refreshingId === sub.id ? 'spin-anim' : ''} />
                    </button>
                    <button
                      type="button"
                      className="neu-raised-sm"
                      style={{ width: 38, height: 38, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                      onClick={() => setConfirmClearId(sub.id)}
                    >
                      <Trash2 size={16} color="var(--danger)" />
                    </button>
                  </div>
                </div>

                {info && stats?.hasQuota && (
                  <div style={{ marginTop: 16 }}>
                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 7 }}>
                      {t(
                        'servicesUsedOf',
                        formatDataSize(stats.usedBytes, persianDigits, units),
                        formatDataSize(info.totalBytes, persianDigits, units),
                      )}
                    </div>
                    <div className="neu-inset-sm" style={{ height: 9, borderRadius: 9999, overflow: 'hidden' }}>
                      <div
                        style={{
                          height: '100%',
                          width: `${Math.max(2, Math.round(stats.usedFraction * 100))}%`,
                          background: 'var(--accent-idle)',
                          borderRadius: 9999,
                        }}
                      />
                    </div>
                  </div>
                )}

                <div className="metric-row" style={{ marginTop: 14 }}>
                  <InsetWell
                    label={t('servicesDataLeft')}
                    value={
                      info && stats?.hasQuota
                        ? formatDataSize(stats.remainingBytes, persianDigits, units)
                        : t('servicesUnlimited')
                    }
                  />
                  <InsetWell
                    label={t('servicesTimeLeft')}
                    value={
                      stats?.expiresInDays != null
                        ? `${formatNumber(stats.expiresInDays, persianDigits)} d`
                        : t('servicesUnlimited')
                    }
                  />
                  <InsetWell
                    label={t('servicesEnds')}
                    value={
                      info?.expiresAtMillis
                        ? formatDate(info.expiresAtMillis, lang, persianDigits)
                        : t('valueNone')
                    }
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 14 }}>
                  <button type="button" className="neu-soft-btn" onClick={() => onNavigate('servers')}>
                    {t('servicesServersBtn')}
                  </button>
                  <button
                    type="button"
                    className="neu-primary-btn"
                    style={{ height: 42 }}
                    disabled={isAnyRefreshing}
                    onClick={() => void handleRefreshOne(sub.id)}
                  >
                    {t('servicesRefreshBtn')}
                  </button>
                </div>
              </VeyraCard>

              <SectionHeader title={t('accountDetails')} />
              {info ? (
                <VeyraCard style={{ padding: 0, overflow: 'hidden' }}>
                  <DetailRow label={t('accountTitleLabel')} value={info.title || t('valueNone')} />
                  {stats?.hasQuota && (
                    <>
                      <DetailRow label={t('accountUploaded')} value={formatDataSize(info.uploadBytes, persianDigits, units)} />
                      <DetailRow label={t('accountDownloaded')} value={formatDataSize(info.downloadBytes, persianDigits, units)} />
                      <DetailRow label={t('accountTotal')} value={formatDataSize(info.totalBytes, persianDigits, units)} />
                      <DetailRow label={t('accountUsed')} value={formatDataSize(stats.usedBytes, persianDigits, units)} />
                    </>
                  )}
                  <DetailRow
                    label={t('accountExpiry')}
                    value={
                      info.expiresAtMillis
                        ? formatDate(info.expiresAtMillis, lang, persianDigits)
                        : t('homeExpiresUnknown')
                    }
                  />
                  {info.updateIntervalHours != null && (
                    <DetailRow
                      label={t('accountInterval')}
                      value={formatNumber(info.updateIntervalHours, persianDigits)}
                    />
                  )}
                  <div
                    onClick={() => setConfirmClearId(sub.id)}
                    style={{
                      padding: '14px 18px',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--danger)' }}>{t('accountClear')}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{t('accountClearSub')}</div>
                    </div>
                  </div>
                </VeyraCard>
              ) : (
                <VeyraCard>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>{t('accountNoInfoTitle')}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>{t('accountNoInfoBody')}</div>
                </VeyraCard>
              )}
            </div>
          );
        })
      )}

      {confirmClearId && (
        <Modal title={t('accountClearConfirmTitle')} onClose={() => setConfirmClearId(null)} maxWidth={420}>
          <p style={{ margin: '0 0 18px', fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {t('accountClearConfirmMsg')}
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="neu-soft-btn" onClick={() => setConfirmClearId(null)}>
              {t('actionCancel')}
            </button>
            <button
              type="button"
              className="neu-primary-btn"
              style={{ background: 'var(--danger)' }}
              onClick={async () => {
                await window.veyra.removeSubscription(confirmClearId === 'ALL' ? undefined : confirmClearId);
                setConfirmClearId(null);
              }}
            >
              {t('serversDelete')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function InsetWell({ label, value }: { label: string; value: string }) {
  return (
    <div className="neu-inset-sm" style={{ padding: '10px 12px' }}>
      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginTop: 4 }}>{value}</div>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '13px 18px',
        borderBottom: '1px solid var(--card-border)',
      }}
    >
      <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-primary)' }}>{label}</span>
      <span style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>{value}</span>
    </div>
  );
}

function QuotaRingGauge({
  fraction,
  label,
  expired,
}: {
  fraction: number;
  label: string;
  expired: boolean;
}) {
  const r = 27;
  const circ = 2 * Math.PI * r;
  const clamped = Math.min(1, Math.max(0, fraction));
  return (
    <div style={{ position: 'relative', width: 68, height: 68, flexShrink: 0 }}>
      <svg width={68} height={68} viewBox="0 0 68 68">
        <circle cx="34" cy="34" r={r} fill="none" stroke="var(--surface-inset)" strokeWidth="6.5" />
        <circle
          cx="34"
          cy="34"
          r={r}
          fill="none"
          stroke={expired ? 'var(--danger)' : 'var(--accent-idle)'}
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={circ * (1 - clamped)}
          transform="rotate(-90 34 34)"
        />
      </svg>
      <span
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 13.5,
          fontWeight: 700,
          color: 'var(--text-primary)',
        }}
      >
        {label}
      </span>
    </div>
  );
}
