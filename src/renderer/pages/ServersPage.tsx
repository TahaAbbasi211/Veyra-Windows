import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownUp,
  Check,
  Copy,
  Edit3,
  Gauge,
  Link2,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Scissors,
  Server as ServerIcon,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Zap,
} from 'lucide-react';
import { CountryDetect } from '@shared/countryDetect';
import { formatNumber } from '@shared/formatters';
import type { AppStateSnapshot, Server } from '@shared/types';
import { useI18n } from '../i18n';
import {
  EmptyState,
  LatencyChip,
  Modal,
  SearchField,
  SectionHeader,
  StatusPill,
  VeyraCard,
} from '../components/Neumorphic';
import { AddConfigModal } from '../components/AddConfigModal';
import { ManualServerModal } from '../components/ManualServerModal';
import { QrModal } from '../components/QrModal';
import { CountryFlag, hasFlagRenderer } from '../components/CountryFlag';

type FilterTab = string; // 'all' | 'fav' | 'manual' | `sub:${string}`

export function ServersPage({
  snapshot,
  onNotify,
}: {
  snapshot: AppStateSnapshot;
  onNotify: (msg: string) => void;
}) {
  const { t, persianDigits } = useI18n();
  const { servers, selectedServerId, isAutoSelect, subscriptions } = snapshot;

  const [query, setQuery] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [testingTcp, setTestingTcp] = useState(false);
  const [testingReal, setTestingReal] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [editingServer, setEditingServer] = useState<Server | null>(null);
  const [qrServer, setQrServer] = useState<Server | null>(null);
  const [renaming, setRenaming] = useState<Server | null>(null);
  const [renameText, setRenameText] = useState('');
  const [busyServerAction, setBusyServerAction] = useState<string | null>(null);

  // Ctrl+V quick import on Servers page (v2rayN hallmark)
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
        const clip = await window.veyra.clipboardRead();
        if (!clip || !clip.trim()) return;
        const summary = await window.veyra.addFromText(clip);
        if (summary.added > 0 || summary.duplicates > 0) {
          onNotify(`Imported ${summary.added} (${summary.duplicates} duplicates)`);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onNotify]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = servers.filter((s) => {
      if (filterTab === 'fav' && !s.pinned) return false;
      if (filterTab === 'manual' && s.origin !== 'MANUAL') return false;
      if (filterTab.startsWith('sub:')) {
        const subId = filterTab.slice(4);
        if (s.origin !== 'SUBSCRIPTION' || s.subscriptionId !== subId) return false;
      }
      if (!q) return true;
      const country = CountryDetect.countryName(s.countryCode).toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        country.includes(q) ||
        s.countryCode.toLowerCase().includes(q) ||
        s.protocol.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  }, [servers, filterTab, query]);

  const manualList = useMemo(
    () => filtered.filter((s) => s.origin === 'MANUAL'),
    [filtered],
  );

  const groupedCountries = useMemo(() => {
    const map = new Map<string, Server[]>();
    for (const s of filtered) {
      if (s.origin === 'MANUAL') continue;
      const list = map.get(s.countryCode) ?? [];
      list.push(s);
      map.set(s.countryCode, list);
    }
    return Array.from(map.entries()).map(([code, items]) => ({
      code,
      name: CountryDetect.countryName(code),
      items,
    }));
  }, [filtered]);

  const handleTcpTest = async () => {
    setTestingTcp(true);
    try {
      await window.veyra.testTcpAll();
      onNotify('TCP ping test completed.');
    } finally {
      setTestingTcp(false);
    }
  };

  const handleRealDelayTest = async () => {
    setTestingReal(true);
    try {
      await window.veyra.testRealDelayAll();
      onNotify('Real delay (204) test completed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setTestingReal(false);
    }
  };

  return (
    <div className="page-container">
      {/* Header & v2rayN toolbar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{t('serversTitle')}</h1>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="neu-primary-btn" style={{ height: 40, padding: '0 14px' }} onClick={() => setShowAdd(true)}>
            <Plus size={16} />
            {t('serversAdd')}
          </button>
          <button
            type="button"
            className="neu-soft-btn"
            disabled={testingTcp || servers.length === 0}
            onClick={() => void handleTcpTest()}
          >
            <RefreshCw size={15} className={testingTcp ? 'spin-anim' : ''} />
            {t('serversTestTcp')}
          </button>
          <button
            type="button"
            className="neu-soft-btn"
            disabled={testingReal || servers.length === 0}
            onClick={() => void handleRealDelayTest()}
          >
            <Gauge size={15} className={testingReal ? 'spin-anim' : ''} />
            {t('serversTestRealDelay')}
          </button>
          <button
            type="button"
            className="neu-soft-btn"
            disabled={servers.length === 0}
            onClick={() => void window.veyra.sortServersByLatency()}
          >
            <ArrowDownUp size={15} />
            {t('serversSortPing')}
          </button>
          <button
            type="button"
            className="neu-soft-btn"
            disabled={servers.length === 0}
            onClick={async () => {
              const r = await window.veyra.deduplicateServers();
              onNotify(`Removed ${r.removed} duplicate servers.`);
            }}
          >
            <Scissors size={15} />
            {t('serversDedupe')}
          </button>
          <button
            type="button"
            className="neu-soft-btn is-danger"
            disabled={servers.length === 0}
            onClick={async () => {
              const r = await window.veyra.pruneUnreachableServers();
              onNotify(`Pruned ${r.removed} unreachable servers.`);
            }}
          >
            <Trash2 size={15} />
            {t('serversPrune')}
          </button>
        </div>
      </div>

      {/* Search & Filter */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <SearchField value={query} onChange={setQuery} placeholder={t('serversSearchHint')} />
        </div>
        <div className="segmented-control" style={{ flexWrap: 'wrap' }}>
          {[
            { id: 'all', label: t('serversFilterAll') },
            { id: 'fav', label: t('serversFilterFav') },
            { id: 'manual', label: t('serversFilterManual') },
            ...subscriptions.map((sub) => ({ id: `sub:${sub.id}`, label: sub.title })),
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`segmented-btn ${filterTab === tab.id ? 'is-active' : ''}`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Auto-select Card */}
      {servers.length > 0 && (
        <div>
          <SectionHeader title={t('serversRecommended')} />
          <VeyraCard
            onClick={() => void window.veyra.selectServer(null)}
            selected={isAutoSelect}
            style={{ padding: '14px 16px' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 14,
                  background: 'linear-gradient(135deg, var(--accent-idle), var(--accent-idle-deep))',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#FFFFFF',
                  flexShrink: 0,
                }}
              >
                <Sparkles size={20} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: isAutoSelect ? 'var(--accent-idle)' : 'var(--text-primary)' }}>
                  {t('serversAutoTitle')}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {t('serversAutoSubtitle')}
                </div>
              </div>
              <RadioDot selected={isAutoSelect} />
            </div>
          </VeyraCard>
        </div>
      )}

      {/* Manual Servers */}
      {manualList.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <SectionHeader title={t('serversManualGroup')} />
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('serversManualHint')}</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(400px, 1fr))', gap: 12 }}>
            {manualList.map((srv) => (
              <ServerRowCard
                key={srv.id}
                server={srv}
                selected={!isAutoSelect && selectedServerId === srv.id}
                busyAction={busyServerAction}
                onSelect={() => void window.veyra.selectServer(srv.id)}
                onConnect={() => void window.veyra.connect(srv.id)}
                onTogglePin={() => void window.veyra.togglePinServer(srv.id)}
                onTestSingle={async () => {
                  setBusyServerAction(`delay:${srv.id}`);
                  try {
                    const r = await window.veyra.testServerSingle(srv.id);
                    onNotify(r.realDelayMs ? `${srv.name}: ${r.realDelayMs} ms` : `${srv.name}: Timeout`);
                  } finally {
                    setBusyServerAction(null);
                  }
                }}
                onTestSpeed={async () => {
                  setBusyServerAction(`speed:${srv.id}`);
                  try {
                    const r = await window.veyra.testServerSpeed(srv.id);
                    onNotify(r.speedMbps != null ? `${srv.name}: ${r.speedMbps} Mbps` : `${srv.name}: Speed test failed`);
                  } finally {
                    setBusyServerAction(null);
                  }
                }}
                onQr={() => setQrServer(srv)}
                onCopy={async () => {
                  await window.veyra.clipboardWrite(srv.rawLink);
                  onNotify(t('copiedToClipboard'));
                }}
                onEdit={() => {
                  setEditingServer(srv);
                  setShowManual(true);
                }}
                onRename={() => {
                  setRenaming(srv);
                  setRenameText(srv.name);
                }}
                onDelete={() => void window.veyra.deleteServer(srv.id)}
              />
            ))}
          </div>
        </div>
      )}

      {/* Country-grouped Subscription Servers */}
      {groupedCountries.length > 0 ? (
        groupedCountries.map((group) => (
          <div key={group.code} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 2px 0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-secondary)' }}>{group.name}</span>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{group.code}</span>
              </div>
              <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
                {formatNumber(group.items.length, persianDigits)}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(400px, 1fr))', gap: 12 }}>
              {group.items.map((srv) => (
                <ServerRowCard
                  key={srv.id}
                  server={srv}
                  selected={!isAutoSelect && selectedServerId === srv.id}
                  busyAction={busyServerAction}
                  onSelect={() => void window.veyra.selectServer(srv.id)}
                  onConnect={() => void window.veyra.connect(srv.id)}
                  onTogglePin={() => void window.veyra.togglePinServer(srv.id)}
                  onTestSingle={async () => {
                    setBusyServerAction(`delay:${srv.id}`);
                    try {
                      const r = await window.veyra.testServerSingle(srv.id);
                      onNotify(r.realDelayMs ? `${srv.name}: ${r.realDelayMs} ms` : `${srv.name}: Timeout`);
                    } finally {
                      setBusyServerAction(null);
                    }
                  }}
                  onTestSpeed={async () => {
                    setBusyServerAction(`speed:${srv.id}`);
                    try {
                      const r = await window.veyra.testServerSpeed(srv.id);
                      onNotify(r.speedMbps != null ? `${srv.name}: ${r.speedMbps} Mbps` : `${srv.name}: Speed test failed`);
                    } finally {
                      setBusyServerAction(null);
                    }
                  }}
                  onQr={() => setQrServer(srv)}
                  onCopy={async () => {
                    await window.veyra.clipboardWrite(srv.rawLink);
                    onNotify(t('copiedToClipboard'));
                  }}
                />
              ))}
            </div>
          </div>
        ))
      ) : manualList.length === 0 ? (
        <EmptyState
          icon={<Link2 size={28} />}
          title={servers.length === 0 ? t('serversEmptyTitle') : t('serversNoMatchTitle')}
          subtitle={servers.length === 0 ? t('serversEmptySubtitle') : t('serversNoMatchSub')}
          action={
            servers.length === 0 ? (
              <button type="button" className="neu-primary-btn" onClick={() => setShowAdd(true)}>
                <Plus size={16} />
                {t('serversAdd')}
              </button>
            ) : undefined
          }
        />
      ) : null}

      <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--text-muted)', paddingTop: 6 }}>
        {t('serversFailoverHint')}
      </div>

      {showAdd && (
        <AddConfigModal
          initialSubUrl={subscriptions[0]?.url ?? ''}
          onClose={() => setShowAdd(false)}
          onOpenManual={() => {
            setEditingServer(null);
            setShowManual(true);
          }}
          onNotify={onNotify}
        />
      )}

      {showManual && (
        <ManualServerModal
          editingServer={editingServer}
          onClose={() => {
            setShowManual(false);
            setEditingServer(null);
          }}
          onSaved={() => onNotify('Manual server saved.')}
        />
      )}

      {qrServer && <QrModal server={qrServer} onClose={() => setQrServer(null)} />}

      {renaming && (
        <Modal title={t('serversRenameTitle')} onClose={() => setRenaming(null)} maxWidth={400}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await window.veyra.renameServer(renaming.id, renameText);
              setRenaming(null);
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <input
              className="neu-input"
              value={renameText}
              onChange={(e) => setRenameText(e.target.value)}
              autoFocus
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="neu-soft-btn" onClick={() => setRenaming(null)}>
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

function ServerRowCard({
  server,
  selected,
  busyAction,
  onSelect,
  onConnect,
  onTogglePin,
  onTestSingle,
  onTestSpeed,
  onQr,
  onCopy,
  onEdit,
  onRename,
  onDelete,
}: {
  server: Server;
  selected: boolean;
  busyAction: string | null;
  onSelect: () => void;
  onConnect: () => void;
  onTogglePin: () => void;
  onTestSingle: () => void;
  onTestSpeed: () => void;
  onQr: () => void;
  onCopy: () => void;
  onEdit?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
}) {
  const { t } = useI18n();
  const hasVectorFlag = hasFlagRenderer(server.countryCode);
  const flag = CountryDetect.flagEmoji(server.countryCode);
  const invalid = Boolean(server.unsupportedReason);
  const delaySpin = busyAction === `delay:${server.id}`;
  const speedSpin = busyAction === `speed:${server.id}`;

  return (
    <VeyraCard
      selected={selected}
      onClick={invalid ? undefined : onSelect}
      style={{ padding: '12px 14px', borderRadius: 20, opacity: invalid ? 0.68 : 1 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div
          className="neu-raised-sm"
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 18,
            flexShrink: 0,
          }}
        >
          {hasVectorFlag ? (
            <CountryFlag code={server.countryCode} width={22} height={15} />
          ) : (
            flag || <ServerIcon size={17} color="var(--text-secondary)" />
          )}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: 'var(--text-primary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {server.name}
          </div>
          <div style={{ fontSize: 12, color: invalid ? 'var(--danger)' : 'var(--text-muted)', marginTop: 2 }}>
            {invalid
              ? t('serversUnsupported')
              : `${CountryDetect.countryName(server.countryCode)} · ${server.protocol}`}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            {server.speedMbps != null && (
              <StatusPill text={`${server.speedMbps} Mbps`} color="var(--accent-idle)" />
            )}
            <LatencyChip latencyMs={server.realDelayMs ?? server.latencyMs} />
          </div>
          {selected && (
            <span style={{ fontSize: 11, color: 'var(--accent-idle)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <Check size={12} />
              {t('serversSelected')}
            </span>
          )}
        </div>
      </div>

      {/* Desktop quick action strip */}
      <div
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, marginTop: 10 }}
        onClick={(e) => e.stopPropagation()}
      >
        {!invalid && (
          <>
            <ActionIconBtn title={t('serversConnectNow')} onClick={onConnect} color="var(--accent-idle)">
              <Play size={13} />
            </ActionIconBtn>
            <ActionIconBtn title={t('serversTestSingle')} onClick={onTestSingle}>
              <Activity size={13} className={delaySpin ? 'spin-anim' : ''} />
            </ActionIconBtn>
            <ActionIconBtn title={t('serversTestSpeed')} onClick={onTestSpeed}>
              <Zap size={13} className={speedSpin ? 'spin-anim' : ''} />
            </ActionIconBtn>
          </>
        )}
        <ActionIconBtn
          title={t('serversPin')}
          onClick={onTogglePin}
          color={server.pinned ? 'var(--warning)' : 'var(--text-secondary)'}
        >
          <Star size={13} fill={server.pinned ? 'currentColor' : 'none'} />
        </ActionIconBtn>
        <ActionIconBtn title={t('serversQrTitle')} onClick={onQr}>
          <QrCode size={13} />
        </ActionIconBtn>
        <ActionIconBtn title={t('serversCopyLink')} onClick={onCopy}>
          <Copy size={13} />
        </ActionIconBtn>
        {onEdit && (
          <ActionIconBtn title={t('serversEdit')} onClick={onEdit}>
            <Edit3 size={13} />
          </ActionIconBtn>
        )}
        {onRename && (
          <ActionIconBtn title={t('serversRename')} onClick={onRename}>
            <Tag size={13} />
          </ActionIconBtn>
        )}
        {onDelete && (
          <ActionIconBtn title={t('serversDelete')} onClick={onDelete} color="var(--danger)">
            <Trash2 size={13} />
          </ActionIconBtn>
        )}
      </div>
    </VeyraCard>
  );
}

function ActionIconBtn({
  title,
  onClick,
  color = 'var(--text-secondary)',
  children,
}: {
  title: string;
  onClick: () => void;
  color?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="neu-inset-sm"
      style={{
        width: 28,
        height: 28,
        border: 'none',
        borderRadius: 9,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        color,
        cursor: 'pointer',
      }}
    >
      {children}
    </button>
  );
}

function RadioDot({ selected }: { selected: boolean }) {
  return selected ? (
    <div
      style={{
        width: 24,
        height: 24,
        borderRadius: 9999,
        background: 'var(--accent-idle)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#FFFFFF',
      }}
    >
      <Check size={14} strokeWidth={2.6} />
    </div>
  ) : (
    <div className="neu-inset-circle" style={{ width: 24, height: 24 }} />
  );
}
