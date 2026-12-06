import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Copy, Pause, Play, Shield, Trash2, X } from 'lucide-react';
import { formatDataSize, formatTimeShort } from '@shared/formatters';
import type { ActiveConnectionInfo, AppStateSnapshot, CoreLogLine } from '@shared/types';
import { useI18n } from '../i18n';
import {
  EmptyState,
  InfoBanner,
  SearchField,
  StatusPill,
  VeyraCard,
} from '../components/Neumorphic';

export function LogsPage({
  snapshot,
  coreLogs,
  onNotify,
}: {
  snapshot: AppStateSnapshot;
  coreLogs: CoreLogLine[];
  onNotify: (msg: string) => void;
}) {
  const { t, persianDigits, units } = useI18n();
  const [tab, setTab] = useState<'events' | 'console' | 'connections'>('events');
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<'all' | 'warning' | 'error'>('all');
  const [paused, setPaused] = useState(false);
  const [frozenLogs, setFrozenLogs] = useState<CoreLogLine[] | null>(null);
  const [connAvail, setConnAvail] = useState(false);
  const [activeConns, setActiveConns] = useState<ActiveConnectionInfo[]>([]);

  useEffect(() => {
    if (tab !== 'connections') return;
    let active = true;
    const poll = async () => {
      if (paused) return;
      try {
        const res = await window.veyra.getActiveConnections();
        if (!active) return;
        setConnAvail(res.available);
        setActiveConns(res.connections);
      } catch {
        if (!active) return;
        setConnAvail(false);
        setActiveConns([]);
      }
    };
    void poll();
    const id = setInterval(() => void poll(), 1500);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [tab, paused]);

  const visibleConns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeConns.filter(
      (c) =>
        !q ||
        c.host.toLowerCase().includes(q) ||
        c.process.toLowerCase().includes(q) ||
        c.chains.join(' ').toLowerCase().includes(q) ||
        c.rule.toLowerCase().includes(q),
    );
  }, [activeConns, search]);

  const visibleConsole = useMemo(() => {
    const sourceLogs = paused && frozenLogs ? frozenLogs : coreLogs;
    const q = search.trim().toLowerCase();
    return sourceLogs
      .filter((l) => {
        if (levelFilter !== 'all' && l.level !== levelFilter) return false;
        if (!q) return true;
        return l.message.toLowerCase().includes(q) || l.source.toLowerCase().includes(q);
      })
      .slice()
      .reverse();
  }, [coreLogs, frozenLogs, paused, search, levelFilter]);

  return (
    <div className="page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{t('logsTitle')}</h1>
        <div className="segmented-control">
          <button
            type="button"
            onClick={() => setTab('events')}
            className={`segmented-btn ${tab === 'events' ? 'is-active' : ''}`}
          >
            {t('logsTabEvents')}
          </button>
          <button
            type="button"
            onClick={() => setTab('console')}
            className={`segmented-btn ${tab === 'console' ? 'is-active' : ''}`}
          >
            {t('logsTabConsole')}
          </button>
          <button
            type="button"
            onClick={() => setTab('connections')}
            className={`segmented-btn ${tab === 'connections' ? 'is-active' : ''}`}
          >
            {t('logsTabConnections')}
          </button>
        </div>
      </div>

      <InfoBanner icon={<Shield size={16} />} text={t('logsPrivacy')} tone="var(--success)" />

      {tab === 'events' ? (
        <VeyraCard>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
            <button
              type="button"
              className="neu-soft-btn is-danger"
              onClick={() => void window.veyra.clearLogs()}
            >
              <Trash2 size={14} />
              {t('logsClear')}
            </button>
          </div>
          {snapshot.logs.length === 0 ? (
            <EmptyState
              icon={<Shield size={24} />}
              title={t('logsEmptyEvents')}
              subtitle={t('logsPrivacy')}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {snapshot.logs.map((entry) => (
                <div
                  key={entry.id}
                  className="neu-inset-sm"
                  style={{
                    padding: '10px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <StatusPill
                      text={entry.event}
                      color={
                        entry.event === 'CONNECTED'
                          ? 'var(--success)'
                          : entry.event === 'DISCONNECTED'
                            ? 'var(--danger)'
                            : 'var(--accent-idle)'
                      }
                    />
                    <span style={{ fontSize: 13.5, fontWeight: 600 }}>
                      {entry.serverName || entry.detail || '—'}
                    </span>
                    {entry.serverName && entry.detail && (
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>({entry.detail})</span>
                    )}
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {formatTimeShort(entry.timestampMillis, persianDigits)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </VeyraCard>
      ) : tab === 'console' ? (
        <VeyraCard>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <SearchField value={search} onChange={setSearch} placeholder="Filter core output…" />
            </div>
            <select
              className="neu-select"
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as 'all' | 'warning' | 'error')}
            >
              <option value="all">All levels</option>
              <option value="warning">Warnings</option>
              <option value="error">Errors</option>
            </select>
            <button
              type="button"
              className="neu-soft-btn"
              onClick={() => {
                if (!paused) {
                  setFrozenLogs(coreLogs);
                  setPaused(true);
                } else {
                  setFrozenLogs(null);
                  setPaused(false);
                }
              }}
            >
              {paused ? <Play size={14} /> : <Pause size={14} />}
              {paused ? t('logsResume') : t('logsPause')}
            </button>
            <button
              type="button"
              className="neu-soft-btn"
              onClick={async () => {
                const dump = visibleConsole
                  .map((l) => `[${new Date(l.timestampMillis).toISOString()}] [${l.source}/${l.level}] ${l.message}`)
                  .join('\n');
                await window.veyra.clipboardWrite(dump);
                onNotify(t('copiedToClipboard'));
              }}
            >
              <Copy size={14} />
              {t('logsCopyAll')}
            </button>
            <button
              type="button"
              className="neu-soft-btn is-danger"
              onClick={() => void window.veyra.clearCoreLogs()}
            >
              <Trash2 size={14} />
              {t('logsClear')}
            </button>
          </div>

          {visibleConsole.length === 0 ? (
            <EmptyState
              icon={<Shield size={24} />}
              title={t('logsEmptyConsole')}
              subtitle={t('logsPrivacy')}
            />
          ) : (
            <div
              className="neu-inset selectable-text"
              style={{
                padding: 12,
                maxHeight: 440,
                overflowY: 'auto',
                fontFamily: 'Consolas, "Cascadia Mono", monospace',
                fontSize: 12,
                lineHeight: 1.55,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              {visibleConsole.map((line) => (
                <div key={line.id} style={{ display: 'flex', gap: 8 }}>
                  <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>
                    {formatTimeShort(line.timestampMillis, persianDigits)}
                  </span>
                  <span
                    style={{
                      color:
                        line.level === 'error'
                          ? 'var(--danger)'
                          : line.level === 'warning'
                            ? 'var(--warning)'
                            : 'var(--accent-idle)',
                      fontWeight: 700,
                      flexShrink: 0,
                    }}
                  >
                    [{line.source}]
                  </span>
                  <span style={{ color: 'var(--text-primary)', wordBreak: 'break-word' }}>{line.message}</span>
                </div>
              ))}
            </div>
          )}
        </VeyraCard>
      ) : (
        <VeyraCard>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <SearchField value={search} onChange={setSearch} placeholder="Filter host, process, rule…" />
            </div>
            <button
              type="button"
              className="neu-soft-btn"
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? <Play size={14} /> : <Pause size={14} />}
              {paused ? t('logsResume') : t('logsPause')}
            </button>
            <button
              type="button"
              className="neu-soft-btn is-danger"
              disabled={!connAvail || activeConns.length === 0}
              onClick={async () => {
                await window.veyra.closeAllConnections();
                setActiveConns([]);
              }}
            >
              <Trash2 size={14} />
              {t('logsCloseAllConns')}
            </button>
          </div>

          {!connAvail ? (
            <EmptyState
              icon={<Activity size={24} />}
              title={t('logsTabConnections')}
              subtitle={t('logsConnsUnavailable')}
            />
          ) : visibleConns.length === 0 ? (
            <EmptyState
              icon={<Activity size={24} />}
              title={t('logsConnsEmpty')}
              subtitle={t('logsPrivacy')}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 460, overflowY: 'auto' }}>
              {visibleConns.map((c) => (
                <div
                  key={c.id}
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <StatusPill
                        text={c.chains[c.chains.length - 1] || c.network.toUpperCase()}
                        color="var(--accent-idle)"
                      />
                      <span style={{ fontSize: 13, fontWeight: 600, wordBreak: 'break-all' }}>
                        {c.host}:{c.destinationPort}
                      </span>
                      {c.process && (
                        <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>({c.process})</span>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                      ↓ {formatDataSize(c.downloadBytes, persianDigits, units)} · ↑{' '}
                      {formatDataSize(c.uploadBytes, persianDigits, units)}
                      {c.rule ? ` · Rule: ${c.rule}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="neu-soft-btn is-danger"
                    title={t('logsCloseConn')}
                    style={{ minHeight: 30, padding: '4px 8px' }}
                    onClick={async () => {
                      await window.veyra.closeConnection(c.id);
                      setActiveConns((prev) => prev.filter((item) => item.id !== c.id));
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </VeyraCard>
      )}
    </div>
  );
}
