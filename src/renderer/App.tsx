import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_PREFERENCES,
  type AppPreferences,
  type AppStateSnapshot,
  type AppUpdateProgress,
  type CoreDownloadProgress,
  type CoreLogLine,
  type SystemProxyMode,
  type ThemeMode,
} from '@shared/types';
import { I18nProvider, resolveLanguage } from './i18n';
import { TitleBar } from './components/TitleBar';
import { Sidebar, type NavTab } from './components/Sidebar';
import { HomePage } from './pages/HomePage';
import { ServersPage } from './pages/ServersPage';
import { RoutingPage } from './pages/RoutingPage';
import { ServicesPage } from './pages/ServicesPage';
import { LogsPage } from './pages/LogsPage';
import { SettingsPage } from './pages/SettingsPage';

function useSystemDark(): boolean {
  const [dark, setDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return dark;
}

function resolveDark(theme: ThemeMode, sysDark: boolean): boolean {
  if (theme === 'DARK') return true;
  if (theme === 'LIGHT') return false;
  return sysDark;
}

const INITIAL_SNAPSHOT: AppStateSnapshot = {
  preferences: DEFAULT_PREFERENCES,
  servers: [],
  subscriptions: [],
  selectedServerId: null,
  isAutoSelect: true,
  connection: {
    phase: 'DISCONNECTED',
    server: null,
    connectedAtMillis: null,
    downloadBytesPerSecond: 0,
    uploadBytesPerSecond: 0,
    sessionBytes: 0,
    tunActive: false,
    systemProxyActive: false,
    activeCore: null,
    errorMessage: null,
    errorCategory: 'OTHER',
  },
  isAdmin: false,
  logs: [],
  coreLogs: [],
  coreVersions: {
    xray: null,
    singBox: null,
    wintun: null,
    geoipPresent: false,
    geositePresent: false,
    binDir: '',
  },
};

export function App() {
  const [snapshot, setSnapshot] = useState<AppStateSnapshot>(INITIAL_SNAPSHOT);
  const [coreLogs, setCoreLogs] = useState<CoreLogLine[]>([]);
  const [downloadProgress, setDownloadProgress] = useState<CoreDownloadProgress | null>(null);
  const [appUpdateProgress, setAppUpdateProgress] = useState<AppUpdateProgress | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    const hash = window.location.hash.replace('#', '') as NavTab;
    return ['home', 'servers', 'routing', 'services', 'logs', 'settings'].includes(hash) ? hash : 'home';
  });
  const [speedHistory, setSpeedHistory] = useState<number[]>(() => Array(24).fill(0));
  const [toast, setToast] = useState<string | null>(null);
  const systemDark = useSystemDark();

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  useEffect(() => {
    let active = true;
    void window.veyra.getSnapshot().then((snap) => {
      if (!active) return;
      setSnapshot(snap);
      setCoreLogs(snap.coreLogs);
    });

    const unsubSnap = window.veyra.onSnapshot((snap) => {
      setSnapshot(snap);
      if (snap.connection.phase === 'CONNECTED') {
        const kbps = Math.round((snap.connection.downloadBytesPerSecond + snap.connection.uploadBytesPerSecond) / 1024);
        setSpeedHistory((prev) => [...prev.slice(1), kbps]);
      } else if (snap.connection.phase === 'DISCONNECTED') {
        setSpeedHistory(Array(24).fill(0));
      }
    });
    const unsubLogs = window.veyra.onCoreLogs(setCoreLogs);
    const unsubDl = window.veyra.onCoreDownloadProgress(setDownloadProgress);
    const unsubAppUpd = window.veyra.onAppUpdateProgress(setAppUpdateProgress);
    const unsubRefresh = window.veyra.onRefreshRequested(() => {
      void window.veyra.getSnapshot().then(setSnapshot);
    });

    return () => {
      active = false;
      unsubSnap();
      unsubLogs();
      unsubDl();
      unsubAppUpd();
      unsubRefresh();
    };
  }, []);

  const isDark = useMemo(
    () => resolveDark(snapshot.preferences.theme, systemDark),
    [snapshot.preferences.theme, systemDark],
  );
  const lang = resolveLanguage(snapshot.preferences.language);
  const isRtl = lang === 'fa';

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    document.documentElement.setAttribute('dir', isRtl ? 'rtl' : 'ltr');
    document.documentElement.setAttribute('lang', lang);
  }, [isDark, isRtl, lang]);

  const handleUpdatePrefs = useCallback(
    async (patch: Partial<AppPreferences>, reconnect = false) => {
      await window.veyra.updatePreferences(patch, reconnect);
    },
    [],
  );

  const handleToggleConnect = useCallback(async () => {
    if (snapshot.connection.phase === 'CONNECTED' || snapshot.connection.phase === 'CONNECTING') {
      await window.veyra.disconnect();
    } else {
      await window.veyra.connect();
    }
  }, [snapshot.connection.phase]);

  const handleToggleTun = useCallback(
    async (enabled: boolean) => {
      await window.veyra.updatePreferences({ tun: { ...snapshot.preferences.tun, enabled } }, true);
    },
    [snapshot.preferences.tun],
  );

  const handleChangeSystemProxy = useCallback(async (mode: SystemProxyMode) => {
    await window.veyra.updatePreferences({ systemProxyMode: mode }, true);
  }, []);

  const handleElevate = useCallback(async () => {
    const ok = await window.veyra.relaunchAsAdmin();
    if (!ok) notify('UAC elevation cancelled.');
  }, [notify]);

  return (
    <I18nProvider
      languageMode={snapshot.preferences.language}
      persianDigits={snapshot.preferences.persianDigits}
    >
      <div className="veyra-app-shell">
        <TitleBar
          snapshot={snapshot}
          isDark={isDark}
          onToggleTheme={() =>
            void handleUpdatePrefs({ theme: isDark ? 'LIGHT' : 'DARK' })
          }
          onToggleLang={() =>
            void handleUpdatePrefs({
              language: lang === 'fa' ? 'ENGLISH' : 'PERSIAN',
              persianDigits: lang !== 'fa',
            })
          }
          onElevate={() => void handleElevate()}
        />

        <div className="workspace-body">
          <Sidebar
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            snapshot={snapshot}
            isDark={isDark}
            onToggleTun={(next) => void handleToggleTun(next)}
          />

          <main className="main-scroll">
            {activeTab === 'home' && (
              <HomePage
                snapshot={snapshot}
                isDark={isDark}
                speedHistory={speedHistory}
                onNavigate={setActiveTab}
                onToggleConnect={() => void handleToggleConnect()}
                onToggleTun={(next) => void handleToggleTun(next)}
                onChangeSystemProxy={(m) => void handleChangeSystemProxy(m)}
                onElevate={() => void handleElevate()}
                onNotify={notify}
              />
            )}
            {activeTab === 'servers' && (
              <ServersPage snapshot={snapshot} onNotify={notify} />
            )}
            {activeTab === 'routing' && (
              <RoutingPage
                snapshot={snapshot}
                onUpdatePrefs={(p, r) => void handleUpdatePrefs(p, r)}
              />
            )}
            {activeTab === 'services' && (
              <ServicesPage
                snapshot={snapshot}
                onNavigate={setActiveTab}
                onUpdatePrefs={(p, r) => void handleUpdatePrefs(p, r)}
                onNotify={notify}
              />
            )}
            {activeTab === 'logs' && (
              <LogsPage snapshot={snapshot} coreLogs={coreLogs} onNotify={notify} />
            )}
            {activeTab === 'settings' && (
              <SettingsPage
                snapshot={snapshot}
                downloadProgress={downloadProgress}
                appUpdateProgress={appUpdateProgress}
                onUpdatePrefs={(p, r) => void handleUpdatePrefs(p, r)}
                onElevate={() => void handleElevate()}
                onNotify={notify}
              />
            )}
          </main>
        </div>

        {toast && <div className="toast-pill">{toast}</div>}
      </div>
    </I18nProvider>
  );
}
