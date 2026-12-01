import React, { useMemo, useState } from 'react';
import { Copy, Pause, Play, Shield, Trash2 } from 'lucide-react';
import { formatTimeShort } from '@shared/formatters';
import type { AppStateSnapshot, CoreLogLine } from '@shared/types';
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
  const { t, persianDigits } = useI18n();
  const [tab, setTab] = useState<'events' | 'console'>('events');
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<'all' | 'warning' | 'error'>('all');
  const [paused, setPaused] = useState(false);
  const [frozenLogs, setFrozenLogs] = useState<CoreLogLine[] | null>(null);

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
      ) : (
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
      )}
    </div>
  );
}
