import React from 'react';
import { Search, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { formatNumber } from '@shared/formatters';

export function VeyraCard({
  children,
  onClick,
  selected = false,
  selectedEmerald = false,
  className = '',
  style,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  selected?: boolean;
  selectedEmerald?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const cls = [
    'neu-raised',
    onClick ? 'neu-clickable' : '',
    selected ? 'neu-selected' : '',
    selectedEmerald ? 'neu-selected-emerald' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={cls}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      style={{ padding: 18, ...style }}
    >
      {children}
    </div>
  );
}

export function NeuSwitch({
  checked,
  onChange,
  disabled = false,
  emerald = false,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  emerald?: boolean;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={`neu-switch ${checked ? 'is-checked' : ''} ${emerald ? 'is-emerald' : ''}`}
    >
      <span className="neu-switch-thumb" />
    </button>
  );
}

export function StatusPill({
  text,
  color,
  background,
  dot = true,
}: {
  text: string;
  color: string;
  background?: string;
  dot?: boolean;
}) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 10px',
        borderRadius: 9999,
        fontSize: 11.5,
        fontWeight: 600,
        color,
        background: background ?? `color-mix(in srgb, ${color} 14%, transparent)`,
      }}
    >
      {dot && (
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: 9999,
            background: color,
            flexShrink: 0,
          }}
        />
      )}
      {text}
    </span>
  );
}

export function LatencyChip({ latencyMs }: { latencyMs: number | null | undefined }) {
  const { t, persianDigits } = useI18n();
  const color =
    latencyMs == null
      ? 'var(--danger)'
      : latencyMs <= 90
        ? 'var(--success)'
        : latencyMs <= 180
          ? 'var(--warning)'
          : 'var(--danger)';

  const text =
    latencyMs == null ? t('serversTimeout') : t('homeLatencyMs', formatNumber(latencyMs, persianDigits));

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 12,
        fontWeight: 600,
        color: latencyMs == null ? 'var(--text-muted)' : 'var(--text-secondary)',
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: 9999, background: color }} />
      {text}
    </span>
  );
}

export function DisconnectedPlugIcon({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <line x1="2" y1="14" x2="7" y2="14" stroke="var(--disconnected-red)" strokeWidth="2.3" strokeLinecap="round" />
      <rect x="7" y="9.5" width="4" height="9" rx="1.2" stroke="var(--disconnected-red)" strokeWidth="2.2" />
      <line x1="11.2" y1="12" x2="12.8" y2="12" stroke="var(--disconnected-red)" strokeWidth="2.2" strokeLinecap="round" />
      <line x1="11.2" y1="16" x2="12.8" y2="16" stroke="var(--disconnected-red)" strokeWidth="2.2" strokeLinecap="round" />
      <rect x="17" y="9.5" width="4" height="9" rx="1.2" stroke="var(--disconnected-red)" strokeWidth="2.2" />
      <line x1="21" y1="14" x2="26" y2="14" stroke="var(--disconnected-red)" strokeWidth="2.3" strokeLinecap="round" />
    </svg>
  );
}

export function SectionHeader({
  title,
  trailing,
}: {
  title: string;
  trailing?: React.ReactNode;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
      <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-secondary)' }}>{title}</span>
      {trailing}
    </div>
  );
}

export function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
}) {
  return (
    <div
      className="neu-inset"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        height: 46,
        padding: '0 14px',
        borderRadius: 18,
      }}
    >
      <Search size={17} color="var(--text-muted)" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          flex: 1,
          border: 'none',
          outline: 'none',
          background: 'transparent',
          color: 'var(--text-primary)',
          fontFamily: 'var(--font-sans)',
          fontSize: 13.5,
        }}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          style={{
            border: 'none',
            background: 'transparent',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'inline-flex',
            padding: 4,
          }}
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  subtitle,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '44px 20px',
        textAlign: 'center',
      }}
    >
      <div
        className="neu-inset-circle"
        style={{
          width: 68,
          height: 68,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-muted)',
          marginBottom: 14,
        }}
      >
        {icon}
      </div>
      <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>{title}</div>
      <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 6, maxWidth: 420 }}>
        {subtitle}
      </div>
      {action && <div style={{ marginTop: 16 }}>{action}</div>}
    </div>
  );
}

export function InfoBanner({
  icon,
  text,
  tone = 'var(--text-secondary)',
}: {
  icon?: React.ReactNode;
  text: string;
  tone?: string;
}) {
  return (
    <div
      className="neu-inset-sm"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 10,
        padding: '12px 14px',
        background: `color-mix(in srgb, ${tone} 8%, var(--surface-inset))`,
      }}
    >
      {icon && <span style={{ color: tone, marginTop: 1, flexShrink: 0 }}>{icon}</span>}
      <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{text}</span>
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
  maxWidth = 560,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: number;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="neu-raised modal-card"
        style={{ maxWidth }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 16,
          }}
        >
          <span style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>{title}</span>
          <button
            type="button"
            className="neu-raised-circle"
            onClick={onClose}
            style={{
              width: 34,
              height: 34,
              border: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
          >
            <X size={17} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
