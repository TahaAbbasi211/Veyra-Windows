import React from 'react';
import {
  Globe,
  Home,
  Layers,
  ScrollText,
  Shield,
  SlidersHorizontal,
  Split,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { VeyraLogo } from './VeyraLogo';
import { NeuSwitch } from './Neumorphic';
import type { AppStateSnapshot } from '@shared/types';

export type NavTab = 'home' | 'servers' | 'routing' | 'services' | 'logs' | 'settings';

export function Sidebar({
  activeTab,
  onSelectTab,
  snapshot,
  isDark,
  onToggleTun,
}: {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  snapshot: AppStateSnapshot;
  isDark: boolean;
  onToggleTun: (next: boolean) => void;
}) {
  const { t } = useI18n();
  const { preferences, connection } = snapshot;

  const items: { id: NavTab; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: t('navHome'), icon: <Home size={18} /> },
    { id: 'servers', label: t('navServers'), icon: <Globe size={18} /> },
    { id: 'routing', label: t('navRouting'), icon: <Split size={18} /> },
    { id: 'services', label: t('navServices'), icon: <Layers size={18} /> },
    { id: 'logs', label: t('navLogs'), icon: <ScrollText size={18} /> },
    { id: 'settings', label: t('navSettings'), icon: <SlidersHorizontal size={18} /> },
  ];

  return (
    <aside className="sidebar">
      <div style={{ padding: '4px 6px 8px' }}>
        <VeyraLogo size={36} showWordmark isDark={isDark} />
      </div>

      <nav className="sidebar-nav" aria-label="Primary navigation">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            className={`sidebar-item ${activeTab === item.id ? 'is-active' : ''}`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      {/* Bottom quick TUN & Engine card */}
      <div className="neu-inset" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Shield size={16} color={preferences.tun.enabled ? 'var(--accent-connected)' : 'var(--accent-idle)'} />
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
              {t('tunModeTitle')}
            </span>
          </div>
          <NeuSwitch
            checked={preferences.tun.enabled}
            onChange={onToggleTun}
            emerald={preferences.tun.enabled}
            ariaLabel={t('tunModeTitle')}
          />
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
          {preferences.tun.enabled
            ? `${preferences.tun.engine} • ${preferences.tun.stack} • MTU ${preferences.tun.mtu}`
            : `Proxy :${preferences.inbounds.httpPort} • SOCKS :${preferences.inbounds.socksPort}`}
        </div>
      </div>
    </aside>
  );
}
