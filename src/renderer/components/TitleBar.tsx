import React from 'react';
import {
  Globe2,
  Maximize2,
  Minus,
  Moon,
  Shield,
  ShieldAlert,
  Sun,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import type { AppStateSnapshot } from '@shared/types';

export function TitleBar({
  snapshot,
  isDark,
  onToggleTheme,
  onToggleLang,
  onElevate,
}: {
  snapshot: AppStateSnapshot;
  isDark: boolean;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onElevate: () => void;
}) {
  const { t, lang } = useI18n();
  const { connection, isAdmin } = snapshot;
  const connected = connection.phase === 'CONNECTED';

  return (
    <header className="titlebar">
      <div className="titlebar-left">
        <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
          Veyra
        </span>
        <span
          style={{
            fontSize: 11,
            fontWeight: 600,
            padding: '2px 9px',
            borderRadius: 9999,
            background: connected ? 'var(--success-soft)' : 'var(--surface-inset)',
            color: connected ? 'var(--success)' : 'var(--text-secondary)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: 9999,
              background: connected ? 'var(--success)' : 'var(--text-muted)',
            }}
          />
          {connected
            ? connection.tunActive
              ? t('tunActiveBadge')
              : t('homeStateConnected')
            : t('homeStateDisconnected')}
        </span>

        {isAdmin ? (
          <span
            className="titlebar-chip"
            style={{
              background: 'color-mix(in srgb, var(--success) 13%, transparent)',
              color: 'var(--success)',
              cursor: 'default',
            }}
          >
            <Shield size={12} />
            {t('adminBadge')}
          </span>
        ) : (
          <button
            type="button"
            className="titlebar-chip"
            onClick={onElevate}
            title={t('elevateHint')}
            style={{
              background: 'var(--warning-soft)',
              color: 'var(--warning)',
            }}
          >
            <ShieldAlert size={12} />
            {t('elevateNow')}
          </button>
        )}
      </div>

      <div className="titlebar-actions">
        <button
          type="button"
          className="titlebar-win-btn"
          onClick={onToggleLang}
          title={lang === 'fa' ? 'Switch to English' : 'تغییر به فارسی'}
          style={{ width: 'auto', padding: '0 8px', gap: 5, fontSize: 11.5, fontWeight: 600 }}
        >
          <Globe2 size={14} />
          {lang === 'fa' ? 'FA' : 'EN'}
        </button>

        <button
          type="button"
          className="titlebar-win-btn"
          onClick={onToggleTheme}
          title={isDark ? t('settingsThemeLight') : t('settingsThemeDark')}
        >
          {isDark ? <Sun size={14} /> : <Moon size={14} />}
        </button>

        <button
          type="button"
          className="titlebar-win-btn"
          onClick={() => void window.veyra.windowMinimize()}
          aria-label="Minimize"
        >
          <Minus size={15} />
        </button>
        <button
          type="button"
          className="titlebar-win-btn"
          onClick={() => void window.veyra.windowMaximizeToggle()}
          aria-label="Maximize"
        >
          <Maximize2 size={13} />
        </button>
        <button
          type="button"
          className="titlebar-win-btn is-close"
          onClick={() => void window.veyra.windowClose()}
          aria-label="Close"
        >
          <X size={15} />
        </button>
      </div>
    </header>
  );
}
