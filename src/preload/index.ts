import { contextBridge, ipcRenderer } from 'electron';
import type {
  ActiveConnectionInfo,
  AppPreferences,
  AppStateSnapshot,
  AppUpdateInfo,
  AppUpdateProgress,
  BackupImportMode,
  CoreDownloadProgress,
  CoreLogLine,
  CoreVersions,
  ExitIpInfo,
  ImportSummary,
  WindowsProcessInfo,
} from '@shared/types';

export interface ActiveConnectionsResult {
  available: boolean;
  downloadTotal: number;
  uploadTotal: number;
  connections: ActiveConnectionInfo[];
}

export interface VeyraBridge {
  getSnapshot: () => Promise<AppStateSnapshot>;
  connect: (serverId?: string | null) => Promise<void>;
  disconnect: () => Promise<void>;
  selectServer: (serverId: string | null) => Promise<void>;
  updatePreferences: (patch: Partial<AppPreferences>, reconnect?: boolean) => Promise<void>;
  importSubscription: (url: string) => Promise<{ ok: boolean; count: number; error?: string }>;
  refreshSubscription: (subId: string) => Promise<{ ok: boolean }>;
  refreshAllSubscriptions: () => Promise<{ refreshed: number }>;
  removeSubscription: (subId?: string) => Promise<void>;
  addFromText: (rawText: string, fileName?: string) => Promise<ImportSummary>;
  saveManualServer: (rawLink: string, editId?: string | null) => Promise<void>;
  renameServer: (id: string, newName: string) => Promise<void>;
  deleteServer: (id: string) => Promise<void>;
  togglePinServer: (id: string) => Promise<void>;
  sortServersByLatency: () => Promise<void>;
  deduplicateServers: () => Promise<{ removed: number }>;
  pruneUnreachableServers: () => Promise<{ removed: number }>;
  testTcpAll: () => Promise<void>;
  testRealDelayAll: () => Promise<void>;
  testServerSingle: (id: string) => Promise<{ latencyMs: number | null; realDelayMs: number | null }>;
  testServerSpeed: (id: string) => Promise<{ speedMbps: number | null }>;
  checkExitIp: () => Promise<ExitIpInfo>;
  getActiveConnections: () => Promise<ActiveConnectionsResult>;
  closeConnection: (id: string) => Promise<void>;
  closeAllConnections: () => Promise<void>;
  clearLogs: () => Promise<void>;
  clearCoreLogs: () => Promise<void>;
  pickConfigFile: () => Promise<{ fileName: string; content: string } | null>;
  pickWindowsApp: () => Promise<string | null>;
  listWindowsApps: () => Promise<WindowsProcessInfo[]>;
  relaunchAsAdmin: () => Promise<boolean>;
  checkCoreUpdates: () => Promise<{ xray: string; singBox: string }>;
  downloadCores: () => Promise<CoreVersions>;
  checkAppUpdate: () => Promise<AppUpdateInfo>;
  downloadAppUpdate: (update: AppUpdateInfo) => Promise<{ filePath: string; sha256: string }>;
  exportBackup: () => Promise<{ saved: boolean; filePath?: string }>;
  importBackup: (mode: BackupImportMode) => Promise<{ ok: boolean; canceled?: boolean; serversCount?: number; subscriptionsCount?: number }>;
  clipboardRead: () => Promise<string>;
  clipboardWrite: (text: string) => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  openBinFolder: () => Promise<string>;
  windowMinimize: () => Promise<void>;
  windowMaximizeToggle: () => Promise<void>;
  windowHideToTray: () => Promise<void>;
  windowClose: () => Promise<void>;
  onSnapshot: (cb: (snapshot: AppStateSnapshot) => void) => () => void;
  onCoreLogs: (cb: (logs: CoreLogLine[]) => void) => () => void;
  onCoreDownloadProgress: (cb: (p: CoreDownloadProgress) => void) => () => void;
  onAppUpdateProgress: (cb: (p: AppUpdateProgress) => void) => () => void;
  onRefreshRequested: (cb: () => void) => () => void;
}

const api: VeyraBridge = {
  getSnapshot: () => ipcRenderer.invoke('veyra:getSnapshot'),
  connect: (serverId) => ipcRenderer.invoke('veyra:connect', serverId),
  disconnect: () => ipcRenderer.invoke('veyra:disconnect'),
  selectServer: (serverId) => ipcRenderer.invoke('veyra:selectServer', serverId),
  updatePreferences: (patch, reconnect = false) =>
    ipcRenderer.invoke('veyra:updatePreferences', patch, reconnect),
  importSubscription: (url) => ipcRenderer.invoke('veyra:importSubscription', url),
  refreshSubscription: (subId) => ipcRenderer.invoke('veyra:refreshSubscription', subId),
  refreshAllSubscriptions: () => ipcRenderer.invoke('veyra:refreshAllSubscriptions'),
  removeSubscription: (subId) => ipcRenderer.invoke('veyra:removeSubscription', subId),
  addFromText: (rawText, fileName) => ipcRenderer.invoke('veyra:addFromText', rawText, fileName),
  saveManualServer: (rawLink, editId) => ipcRenderer.invoke('veyra:saveManualServer', rawLink, editId),
  renameServer: (id, newName) => ipcRenderer.invoke('veyra:renameServer', id, newName),
  deleteServer: (id) => ipcRenderer.invoke('veyra:deleteServer', id),
  togglePinServer: (id) => ipcRenderer.invoke('veyra:togglePinServer', id),
  sortServersByLatency: () => ipcRenderer.invoke('veyra:sortServersByLatency'),
  deduplicateServers: () => ipcRenderer.invoke('veyra:deduplicateServers'),
  pruneUnreachableServers: () => ipcRenderer.invoke('veyra:pruneUnreachableServers'),
  testTcpAll: () => ipcRenderer.invoke('veyra:testTcpAll'),
  testRealDelayAll: () => ipcRenderer.invoke('veyra:testRealDelayAll'),
  testServerSingle: (id) => ipcRenderer.invoke('veyra:testServerSingle', id),
  testServerSpeed: (id) => ipcRenderer.invoke('veyra:testServerSpeed', id),
  checkExitIp: () => ipcRenderer.invoke('veyra:checkExitIp'),
  getActiveConnections: () => ipcRenderer.invoke('veyra:getActiveConnections'),
  closeConnection: (id) => ipcRenderer.invoke('veyra:closeConnection', id),
  closeAllConnections: () => ipcRenderer.invoke('veyra:closeAllConnections'),
  clearLogs: () => ipcRenderer.invoke('veyra:clearLogs'),
  clearCoreLogs: () => ipcRenderer.invoke('veyra:clearCoreLogs'),
  pickConfigFile: () => ipcRenderer.invoke('veyra:pickConfigFile'),
  pickWindowsApp: () => ipcRenderer.invoke('veyra:pickWindowsApp'),
  listWindowsApps: () => ipcRenderer.invoke('veyra:listWindowsApps'),
  relaunchAsAdmin: () => ipcRenderer.invoke('veyra:relaunchAsAdmin'),
  checkCoreUpdates: () => ipcRenderer.invoke('veyra:checkCoreUpdates'),
  downloadCores: () => ipcRenderer.invoke('veyra:downloadCores'),
  checkAppUpdate: () => ipcRenderer.invoke('veyra:checkAppUpdate'),
  downloadAppUpdate: (update) => ipcRenderer.invoke('veyra:downloadAppUpdate', update),
  exportBackup: () => ipcRenderer.invoke('veyra:exportBackup'),
  importBackup: (mode) => ipcRenderer.invoke('veyra:importBackup', mode),
  clipboardRead: () => ipcRenderer.invoke('veyra:clipboardRead'),
  clipboardWrite: (text) => ipcRenderer.invoke('veyra:clipboardWrite', text),
  openExternal: (url) => ipcRenderer.invoke('veyra:openExternal', url),
  openBinFolder: () => ipcRenderer.invoke('veyra:openBinFolder'),
  windowMinimize: () => ipcRenderer.invoke('veyra:windowMinimize'),
  windowMaximizeToggle: () => ipcRenderer.invoke('veyra:windowMaximizeToggle'),
  windowHideToTray: () => ipcRenderer.invoke('veyra:windowHideToTray'),
  windowClose: () => ipcRenderer.invoke('veyra:windowClose'),
  onSnapshot: (cb) => {
    const fn = (_e: unknown, s: AppStateSnapshot) => cb(s);
    ipcRenderer.on('veyra:snapshot', fn);
    return () => ipcRenderer.removeListener('veyra:snapshot', fn);
  },
  onCoreLogs: (cb) => {
    const fn = (_e: unknown, l: CoreLogLine[]) => cb(l);
    ipcRenderer.on('veyra:coreLogs', fn);
    return () => ipcRenderer.removeListener('veyra:coreLogs', fn);
  },
  onCoreDownloadProgress: (cb) => {
    const fn = (_e: unknown, p: CoreDownloadProgress) => cb(p);
    ipcRenderer.on('veyra:coreDownloadProgress', fn);
    return () => ipcRenderer.removeListener('veyra:coreDownloadProgress', fn);
  },
  onAppUpdateProgress: (cb) => {
    const fn = (_e: unknown, p: AppUpdateProgress) => cb(p);
    ipcRenderer.on('veyra:appUpdateProgress', fn);
    return () => ipcRenderer.removeListener('veyra:appUpdateProgress', fn);
  },
  onRefreshRequested: (cb) => {
    const fn = () => cb();
    ipcRenderer.on('veyra:refreshRequested', fn);
    return () => ipcRenderer.removeListener('veyra:refreshRequested', fn);
  },
};

contextBridge.exposeInMainWorld('veyra', api);
