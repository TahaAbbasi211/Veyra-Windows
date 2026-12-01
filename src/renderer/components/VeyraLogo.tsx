import React from 'react';
import { useI18n } from '../i18n';

export function VeyraLogo({
  size = 36,
  showWordmark = false,
  isDark = false,
}: {
  size?: number;
  showWordmark?: boolean;
  isDark?: boolean;
}) {
  const { t } = useI18n();
  const appName = t('appName');
  const splitAt = Math.max(1, appName.length - 2);

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <svg width={size} height={size} viewBox="0 0 100 100" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="veyra-v-grad" x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isDark ? '#569EFF' : '#2474FF'} />
            <stop offset="100%" stopColor={isDark ? '#2474FF' : '#1A5FE0'} />
          </linearGradient>
        </defs>
        <path
          d="M18 22 L48 78 L78 22"
          stroke="url(#veyra-v-grad)"
          strokeWidth="14.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line
          x1="34"
          y1="50"
          x2="64"
          y2="36"
          stroke="#158E72"
          strokeWidth="8.5"
          strokeLinecap="round"
        />
        <circle cx="80" cy="20" r="6.5" fill="#158E72" />
      </svg>
      {showWordmark && (
        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.12 }}>
          <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em' }}>
            <span style={{ color: 'var(--text-primary)' }}>{appName.slice(0, splitAt)}</span>
            <span style={{ color: 'var(--accent-idle)' }}>{appName.slice(splitAt)}</span>
          </div>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 1 }}>
            {t('appTagline')}
          </span>
        </div>
      )}
    </div>
  );
}
