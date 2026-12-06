import fs from 'node:fs';
import path from 'node:path';
import { app, clipboard, dialog, ipcMain, shell, type BrowserWindow } from 'electron';
import { CountryDetect } from '@shared/countryDetect';
import { ImportAnalyzer } from '@shared/importAnalyzer';
import { ProxyLinkParser, SubscriptionDecoder } from '@shared/proxyLinkParser';
import { extractLinksFromRawConfig } from '@shared/rawConfigImporter';
import { exportBackupPayload, parseBackupPayload } from '@shared/backupCodec';
import {
  bestServer,
  type AppPreferences,
  type AppStateSnapshot,
  type AppUpdateInfo,
  type BackupImportMode,
  type ImportSummary,
  type Server,
  type SubscriptionGroup,
} from '@shared/types';
import type { VeyraStore } from './store';
import type { CoreManager } from './core/coreManager';
import { fetchSubscription } from './core/subscriptionFetcher';
import {
  checkExitIp,
  testRealDelayAll,
  testServerSpeedMbps,
  testSingleServer,
  testTcpAll,
} from './core/latencyTester';
import {
  closeAllClashConnections,
  closeClashConnection,
  fetchClashConnections,
} from './core/clashApiClient';
import { checkAppUpdate, downloadVerifiedAppUpdate } from './core/appUpdater';
import {
  checkLatestCoreReleases,
  downloadAndInstallCores,
  getInstalledCoreVersions,
} from './core/coreDownloader';
import { checkIsAdmin, relaunchAsAdmin } from './windows/admin';
import { listWindowsApps } from './windows/processList';
import { applyWindowsAutoStart } from './windows/autostart';

export function registerIpcHandlers(options: {
  store: VeyraStore;
  coreManager: CoreManager;
  getWindow: () => BrowserWindow | null;
  onPreferencesChanged: (prefs: AppPreferences) => void;
  onTrayRefresh: () => void;
}): { refreshSubscriptionById: (subId: string) => Promise<boolean> } {
  const { store, coreManager, getWindow, onPreferencesChanged, onTrayRefresh } = options;

  const buildSnapshot = async (): Promise<AppStateSnapshot> => {
    const data = store.getData();
    const isAdmin = await checkIsAdmin();
    return {
      preferences: data.preferences,
      servers: data.servers,
      subscriptions: data.subscriptions,
      selectedServerId: data.activeServerId,
      isAutoSelect: !data.activeServerId,
      connection: coreManager.getConnection(),
      isAdmin,
      logs: coreManager.getLogs(),
      coreLogs: coreManager.getCoreLogs(),
      coreVersions: getInstalledCoreVersions(coreManager.resolveBinDir()),
    };
  };

  const broadcastSnapshot = async () => {
    onTrayRefresh();
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('veyra:snapshot', await buildSnapshot());
    }
  };

  ipcMain.handle('veyra:getSnapshot', () => buildSnapshot());

  ipcMain.handle('veyra:connect', async (_e, serverId?: string | null) => {
    if (serverId) {
      const srv = store.getData().servers.find((s) => s.id === serverId);
      if (srv) {
        store.setSelection(srv.id);
        await coreManager.connect(srv);
        await broadcastSnapshot();
        return;
      }
    }
    await coreManager.connect();
    await broadcastSnapshot();
  });

  ipcMain.handle('veyra:disconnect', async () => {
    await coreManager.disconnect();
    await broadcastSnapshot();
  });

  ipcMain.handle('veyra:selectServer', async (_e, serverId: string | null) => {
    store.setSelection(serverId);
    if (serverId === null) {
      const best = bestServer(store.getData().servers);
      coreManager.addEventLog('AUTO_SELECTED', best?.name);
    } else {
      const srv = store.getData().servers.find((s) => s.id === serverId);
      if (srv) coreManager.addEventLog('SERVER_SELECTED', srv.name);
    }
    await broadcastSnapshot();
    await coreManager.reconnectIfConnected();
  });

  ipcMain.handle('veyra:updatePreferences', async (_e, patch: Partial<AppPreferences>, reconnect = false) => {
    const prev = store.getPreferences();
    const next = store.updatePreferences(patch);
    if (
      patch.startWithWindows !== undefined ||
      patch.startMinimized !== undefined
    ) {
      applyWindowsAutoStart(next.startWithWindows, next.startMinimized);
    }
    if (patch.tun?.enabled !== undefined && patch.tun.enabled !== prev.tun.enabled) {
      coreManager.addEventLog('TUN_TOGGLED', null, patch.tun.enabled ? 'Enabled' : 'Disabled');
    }
    if (patch.systemProxyMode !== undefined && patch.systemProxyMode !== prev.systemProxyMode) {
      coreManager.addEventLog('SYSTEM_PROXY_UPDATED', null, patch.systemProxyMode);
    }
    onPreferencesChanged(next);
    await broadcastSnapshot();
    if (reconnect) {
      await coreManager.reconnectIfConnected();
    }
  });

  ipcMain.handle('veyra:importSubscription', async (_e, rawUrl: string): Promise<{ ok: boolean; count: number; error?: string }> => {
    try {
      const url = rawUrl.trim();
      const result = await fetchSubscription(url);
      const links = SubscriptionDecoder.links(result.body);
      const existingSubs = store.getData().subscriptions;
      const existingSub = existingSubs.find((s) => s.url === url);
      const subId = existingSub?.id ?? ProxyLinkParser.stableId(url);

      const parsedServers = links
        .map((l) => ProxyLinkParser.parse(l))
        .filter((p): p is NonNullable<typeof p> => p !== null)
        .map((p) => ProxyLinkParser.toServer(p, 'SUBSCRIPTION', subId));

      if (parsedServers.length === 0) {
        throw new Error('No supported proxy links were found inside this subscription.');
      }

      const subGroup: SubscriptionGroup = {
        id: subId,
        title: result.info?.title || existingSub?.title || new URL(url).hostname,
        url,
        updatedAtMillis: Date.now(),
        info: result.info,
      };

      const nextSubs = existingSub
        ? existingSubs.map((s) => (s.id === subId ? subGroup : s))
        : [...existingSubs, subGroup];

      const manualAndOther = store
        .getData()
        .servers.filter((s) => s.origin === 'MANUAL' || (s.subscriptionId && s.subscriptionId !== subId));
      const merged = ImportAnalyzer.merge(manualAndOther, parsedServers);

      store.setSubscriptions(nextSubs);
      store.setServers(merged.servers);
      await broadcastSnapshot();
      return { ok: true, count: parsedServers.length };
    } catch (err) {
      return { ok: false, count: 0, error: err instanceof Error ? err.message : String(err) };
    }
  });

  const refreshSubscriptionById = async (subId: string): Promise<boolean> => {
    const sub = store.getData().subscriptions.find((s) => s.id === subId);
    if (!sub) return false;
    try {
      const result = await fetchSubscription(sub.url);
      let links = SubscriptionDecoder.links(result.body);
      if (links.length === 0) {
        links = extractLinksFromRawConfig(result.body);
      }
      const prevMap = new Map(store.getServers().map((s) => [s.id, s]));
      const parsedServers = links
        .map((l) => ProxyLinkParser.parse(l))
        .filter((p): p is NonNullable<typeof p> => p !== null)
        .map((p) => {
          const srv = ProxyLinkParser.toServer(p, 'SUBSCRIPTION', sub.id);
          const prev = prevMap.get(srv.id);
          return prev
            ? { ...srv, pinned: prev.pinned, latencyMs: prev.latencyMs, realDelayMs: prev.realDelayMs, speedMbps: prev.speedMbps }
            : srv;
        });

      if (parsedServers.length === 0) return false;

      const updatedSub: SubscriptionGroup = {
        ...sub,
        title: result.info?.title || sub.title,
        updatedAtMillis: Date.now(),
        info: result.info,
      };
      const otherServers = store
        .getData()
        .servers.filter((s) => s.origin === 'MANUAL' || s.subscriptionId !== sub.id);
      const merged = ImportAnalyzer.merge(otherServers, parsedServers);
      store.setServers(merged.servers);
      store.setSubscriptions(
        store.getData().subscriptions.map((s) => (s.id === sub.id ? updatedSub : s)),
      );
      await broadcastSnapshot();
      return true;
    } catch {
      return false;
    }
  };

  ipcMain.handle('veyra:refreshSubscription', async (_e, subId: string) => {
    const ok = await refreshSubscriptionById(subId);
    return { ok };
  });

  ipcMain.handle('veyra:refreshAllSubscriptions', async () => {
    const subs = store.getData().subscriptions;
    let refreshed = 0;
    for (const sub of subs) {
      if (await refreshSubscriptionById(sub.id)) {
        refreshed++;
      }
    }
    return { refreshed };
  });

  ipcMain.handle('veyra:removeSubscription', async (_e, subId?: string) => {
    const data = store.getData();
    if (!subId) {
      store.setSubscriptions([]);
      store.setServers(data.servers.filter((s) => s.origin === 'MANUAL'));
    } else {
      store.setSubscriptions(data.subscriptions.filter((s) => s.id !== subId));
      store.setServers(
        data.servers.filter((s) => s.origin === 'MANUAL' || s.subscriptionId !== subId),
      );
    }
    if (
      data.activeServerId &&
      !store.getData().servers.some((s) => s.id === data.activeServerId)
    ) {
      store.setSelection(null);
    }
    await broadcastSnapshot();
  });

  ipcMain.handle('veyra:addFromText', async (_e, rawText: string, fileName?: string): Promise<ImportSummary> => {
    const trimmed = rawText.trim();
    if (!trimmed) return { added: 0, duplicates: 0, invalid: 0, message: 'Input is empty.' };

    // WireGuard .conf detection
    if (/\[Interface\]/i.test(trimmed) && /\[Peer\]/i.test(trimmed)) {
      const wg = ProxyLinkParser.parseWireguardConf(trimmed, fileName?.replace(/\.conf$/i, '') || 'WireGuard');
      if (wg) {
        const srv = ProxyLinkParser.toServer(wg, 'MANUAL');
        const plan = ImportAnalyzer.merge(store.getData().servers, [srv]);
        store.setServers(plan.servers);
        await broadcastSnapshot();
        return { added: plan.added, duplicates: plan.duplicates, invalid: 0 };
      }
    }

    const analysis = ImportAnalyzer.analyze(trimmed);
    if (analysis.kind === 'Subscription') {
      const res = await (async () => {
        try {
          const fetched = await fetchSubscription(analysis.url);
          const links = SubscriptionDecoder.links(fetched.body);
          const subId = ProxyLinkParser.stableId(analysis.url);
          const servers = links
            .map((l) => ProxyLinkParser.parse(l))
            .filter((p): p is NonNullable<typeof p> => p !== null)
            .map((p) => ProxyLinkParser.toServer(p, 'SUBSCRIPTION', subId));
          if (servers.length === 0) throw new Error('No supported links found in subscription.');
          const group: SubscriptionGroup = {
            id: subId,
            title: fetched.info?.title || new URL(analysis.url).hostname,
            url: analysis.url,
            updatedAtMillis: Date.now(),
            info: fetched.info,
          };
          const existingSubs = store.getData().subscriptions.filter((s) => s.id !== subId);
          store.setSubscriptions([...existingSubs, group]);
          const others = store.getData().servers.filter((s) => s.subscriptionId !== subId);
          const merged = ImportAnalyzer.merge(others, servers);
          store.setServers(merged.servers);
          await broadcastSnapshot();
          return { added: merged.added, duplicates: merged.duplicates, invalid: 0 };
        } catch (e) {
          return {
            added: 0,
            duplicates: 0,
            invalid: 1,
            message: e instanceof Error ? e.message : String(e),
          };
        }
      })();
      return res;
    }

    if (analysis.kind === 'Links') {
      let invalid = analysis.skipped;
      const parsed: Server[] = [];
      for (const link of analysis.values) {
        const p = ProxyLinkParser.parse(link);
        if (p) parsed.push(ProxyLinkParser.toServer(p, 'MANUAL'));
        else invalid++;
      }
      const merged = ImportAnalyzer.merge(store.getData().servers, parsed);
      store.setServers(merged.servers);
      await broadcastSnapshot();
      return { added: merged.added, duplicates: merged.duplicates, invalid };
    }

    // Try base64 subscription decode as fallback
    const decodedLinks = SubscriptionDecoder.links(trimmed);
    if (decodedLinks.length > 0) {
      const parsed = decodedLinks
        .map((l) => ProxyLinkParser.parse(l))
        .filter((p): p is NonNullable<typeof p> => p !== null)
        .map((p) => ProxyLinkParser.toServer(p, 'MANUAL'));
      const merged = ImportAnalyzer.merge(store.getData().servers, parsed);
      store.setServers(merged.servers);
      await broadcastSnapshot();
      return { added: merged.added, duplicates: merged.duplicates, invalid: 0 };
    }

    // Try raw Xray JSON, sing-box JSON, or Clash/Mihomo YAML config import
    const rawLinks = extractLinksFromRawConfig(trimmed, fileName);
    if (rawLinks.length > 0) {
      const parsed = rawLinks
        .map((l) => ProxyLinkParser.parse(l))
        .filter((p): p is NonNullable<typeof p> => p !== null)
        .map((p) => ProxyLinkParser.toServer(p, 'MANUAL'));
      const merged = ImportAnalyzer.merge(store.getData().servers, parsed);
      store.setServers(merged.servers);
      await broadcastSnapshot();
      return { added: merged.added, duplicates: merged.duplicates, invalid: 0 };
    }

    return { added: 0, duplicates: 0, invalid: 1, message: analysis.reason };
  });

  ipcMain.handle('veyra:saveManualServer', async (_e, rawLink: string, editId?: string | null) => {
    const parsed = ProxyLinkParser.parse(rawLink);
    if (!parsed) throw new Error('Invalid proxy link.');
    const server = ProxyLinkParser.toServer(parsed, 'MANUAL');
    const existing = store.getData().servers;
    if (editId) {
      const updated = existing.map((s) => (s.id === editId ? { ...server, id: editId } : s));
      store.setServers(updated);
    } else {
      const merged = ImportAnalyzer.merge(existing, [server]);
      store.setServers(merged.servers);
    }
    await broadcastSnapshot();
  });

  ipcMain.handle('veyra:renameServer', async (_e, id: string, newName: string) => {
    const clean = newName.trim();
    if (!clean) return;
    const detected = CountryDetect.fromServerName(clean);
    const updated = store.getData().servers.map((s) =>
      s.id === id ? { ...s, name: clean, countryCode: detected ? detected.code : s.countryCode } : s,
    );
    store.setServers(updated);
    await broadcastSnapshot();
  });

  ipcMain.handle('veyra:deleteServer', async (_e, id: string) => {
    const data = store.getData();
    const updated = data.servers.filter((s) => s.id !== id);
    store.setServers(updated);
    if (data.activeServerId === id) {
      store.setSelection(null);
    }
    await broadcastSnapshot();
  });

  ipcMain.handle('veyra:sortServersByLatency', async () => {
    const sorted = [...store.getData().servers].sort((a, b) => {
      const la = a.realDelayMs ?? a.latencyMs ?? Number.MAX_SAFE_INTEGER;
      const lb = b.realDelayMs ?? b.latencyMs ?? Number.MAX_SAFE_INTEGER;
      return la - lb;
    });
    store.setServers(sorted);
    await broadcastSnapshot();
  });

  ipcMain.handle('veyra:deduplicateServers', async () => {
    const seen = new Set<string>();
    const unique: Server[] = [];
    for (const s of store.getData().servers) {
      const key = `${s.protocol}:${s.host}:${s.port}:${s.name}`;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(s);
      }
    }
    const removed = store.getData().servers.length - unique.length;
    store.setServers(unique);
    await broadcastSnapshot();
    return { removed };
  });

  ipcMain.handle('veyra:pruneUnreachableServers', async () => {
    const kept = store.getData().servers.filter((s) => s.isHealthy || s.latencyMs !== null);
    const removed = store.getData().servers.length - kept.length;
    store.setServers(kept);
    await broadcastSnapshot();
    return { removed };
  });

  ipcMain.handle('veyra:testTcpAll', async () => {
    const servers = store.getData().servers;
    const results = await testTcpAll(servers);
    const updated = store.getData().servers.map((s) => {
      if (!results.has(s.id)) return s;
      const ms = results.get(s.id) ?? null;
      return { ...s, latencyMs: ms, isHealthy: ms !== null && !s.unsupportedReason };
    });
    store.setServers(updated);
    coreManager.addEventLog('LATENCY_TESTED', null, 'TCP Ping');
    await broadcastSnapshot();
  });

  ipcMain.handle('veyra:testRealDelayAll', async () => {
    const binDir = coreManager.resolveBinDir();
    const xrayExe = path.join(binDir, 'xray.exe');
    const singBoxExe = path.join(binDir, 'sing-box.exe');
    const servers = store.getData().servers;
    const prefs = store.getPreferences();
    const results = await testRealDelayAll(
      servers,
      xrayExe,
      binDir,
      prefs.delayTestUrl,
      undefined,
      {
        allowInsecureGlobal: prefs.allowInsecureGlobal,
        defaultFingerprint: prefs.defaultFingerprint,
      },
      singBoxExe,
    );
    const updated = store.getData().servers.map((s) => {
      if (!results.has(s.id)) return s;
      const ms = results.get(s.id) ?? null;
      return {
        ...s,
        realDelayMs: ms,
        latencyMs: ms ?? s.latencyMs,
        isHealthy: ms !== null && !s.unsupportedReason,
      };
    });
    store.setServers(updated);
    coreManager.addEventLog('LATENCY_TESTED', null, 'Real Delay (204)');
    await broadcastSnapshot();
  });

  ipcMain.handle('veyra:togglePinServer', async (_e, id: string) => {
    const updated = store.getServers().map((s) => (s.id === id ? { ...s, pinned: !s.pinned } : s));
    store.setServers(updated);
    await broadcastSnapshot();
  });

  ipcMain.handle('veyra:testServerSingle', async (_e, id: string) => {
    const srv = store.getServers().find((s) => s.id === id);
    if (!srv) return { latencyMs: null, realDelayMs: null };
    const binDir = coreManager.resolveBinDir();
    const xrayExe = path.join(binDir, 'xray.exe');
    const singBoxExe = path.join(binDir, 'sing-box.exe');
    const prefs = store.getPreferences();
    const res = await testSingleServer(srv, xrayExe, singBoxExe, binDir, prefs.delayTestUrl, {
      allowInsecureGlobal: prefs.allowInsecureGlobal,
      defaultFingerprint: prefs.defaultFingerprint,
    });
    const bestLatency = res.realDelayMs ?? res.latencyMs;
    const updated = store.getServers().map((s) =>
      s.id === id
        ? {
            ...s,
            latencyMs: res.latencyMs ?? s.latencyMs,
            realDelayMs: res.realDelayMs,
            isHealthy: bestLatency !== null && !s.unsupportedReason,
          }
        : s,
    );
    store.setServers(updated);
    coreManager.addEventLog('LATENCY_TESTED', srv.name, res.realDelayMs ? `${res.realDelayMs} ms` : 'Timeout');
    await broadcastSnapshot();
    return res;
  });

  ipcMain.handle('veyra:testServerSpeed', async (_e, id: string) => {
    const srv = store.getServers().find((s) => s.id === id);
    if (!srv) return { speedMbps: null };
    const binDir = coreManager.resolveBinDir();
    const xrayExe = path.join(binDir, 'xray.exe');
    const singBoxExe = path.join(binDir, 'sing-box.exe');
    const prefs = store.getPreferences();
    const speedMbps = await testServerSpeedMbps(srv, xrayExe, singBoxExe, binDir, prefs.speedTestUrl, {
      allowInsecureGlobal: prefs.allowInsecureGlobal,
      defaultFingerprint: prefs.defaultFingerprint,
    });
    const updated = store.getServers().map((s) => (s.id === id ? { ...s, speedMbps } : s));
    store.setServers(updated);
    await broadcastSnapshot();
    return { speedMbps };
  });

  ipcMain.handle('veyra:checkExitIp', async () => {
    const conn = coreManager.getConnection();
    const proxyPort = conn.phase === 'CONNECTED' ? store.getPreferences().inbounds.httpPort : null;
    return checkExitIp(proxyPort);
  });

  ipcMain.handle('veyra:getActiveConnections', async () => {
    const port = coreManager.getActiveClashApiPort();
    if (!port) {
      return { available: false, downloadTotal: 0, uploadTotal: 0, connections: [] };
    }
    try {
      const snap = await fetchClashConnections(port, 2000);
      return { available: true, ...snap };
    } catch {
      return { available: false, downloadTotal: 0, uploadTotal: 0, connections: [] };
    }
  });

  ipcMain.handle('veyra:closeConnection', async (_e, id: string) => {
    const port = coreManager.getActiveClashApiPort();
    if (port) {
      await closeClashConnection(port, id).catch(() => undefined);
    }
  });

  ipcMain.handle('veyra:closeAllConnections', async () => {
    const port = coreManager.getActiveClashApiPort();
    if (port) {
      await closeAllClashConnections(port).catch(() => undefined);
    }
  });

  ipcMain.handle('veyra:checkAppUpdate', () => {
    return checkAppUpdate(app.getVersion(), Boolean(process.env.PORTABLE_EXECUTABLE_FILE));
  });

  ipcMain.handle('veyra:downloadAppUpdate', async (_e, update: AppUpdateInfo) => {
    const destDir = path.join(app.getPath('downloads'), 'Veyra-Updates');
    const result = await downloadVerifiedAppUpdate(update, destDir, (progress) => {
      const win = getWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send('veyra:appUpdateProgress', progress);
      }
    });
    shell.showItemInFolder(result.filePath);
    return result;
  });

  ipcMain.handle('veyra:exportBackup', async () => {
    const win = getWindow();
    const stamp = new Date().toISOString().slice(0, 10);
    const opts: Electron.SaveDialogOptions = {
      title: 'Export Veyra Backup',
      defaultPath: `veyra-backup-${stamp}.json`,
      filters: [{ name: 'Veyra Backup JSON', extensions: ['json'] }],
    };
    const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (res.canceled || !res.filePath) return { saved: false };
    const payload = exportBackupPayload(store.getData());
    fs.writeFileSync(res.filePath, payload, 'utf-8');
    return { saved: true, filePath: res.filePath };
  });

  ipcMain.handle('veyra:importBackup', async (_e, mode: BackupImportMode) => {
    const win = getWindow();
    const opts: Electron.OpenDialogOptions = {
      title: 'Import Veyra Backup',
      filters: [{ name: 'Veyra Backup JSON', extensions: ['json'] }],
      properties: ['openFile'],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }
    const raw = fs.readFileSync(res.filePaths[0], 'utf-8');
    const backup = parseBackupPayload(raw);

    if (coreManager.getConnection().phase !== 'DISCONNECTED') {
      await coreManager.disconnect();
    }

    const repairedServers = backup.servers.map((s) => {
      let next = s;
      if (!next.countryCode || next.countryCode === 'ZZ') {
        const detected = CountryDetect.fromServerName(next.name ?? '');
        if (detected) next = { ...next, countryCode: detected.code };
      }
      if (next.protocol === 'TUIC' && next.unsupportedReason?.includes('Xray-core')) {
        next = { ...next, unsupportedReason: null, isHealthy: true };
      }
      return next;
    });

    if (mode === 'replace') {
      store.setPreferences(backup.preferences);
      store.setSubscriptions(backup.subscriptions);
      store.setServers(repairedServers);
      store.setSelection(backup.activeServerId);
    } else {
      const existingSubs = store.getSubscriptions();
      const seenSubIds = new Set(existingSubs.map((s) => s.id));
      const nextSubs = [...existingSubs];
      for (const sub of backup.subscriptions) {
        if (!seenSubIds.has(sub.id)) {
          seenSubIds.add(sub.id);
          nextSubs.push(sub);
        }
      }
      store.setSubscriptions(nextSubs);
      const merged = ImportAnalyzer.merge(store.getServers(), repairedServers);
      store.setServers(merged.servers);
    }

    const nextPrefs = store.getPreferences();
    applyWindowsAutoStart(nextPrefs.startWithWindows, nextPrefs.startMinimized);
    onPreferencesChanged(nextPrefs);
    await broadcastSnapshot();
    return {
      ok: true,
      serversCount: store.getServers().length,
      subscriptionsCount: store.getSubscriptions().length,
    };
  });

  ipcMain.handle('veyra:clearLogs', async () => {
    coreManager.clearLogs();
    await broadcastSnapshot();
  });

  ipcMain.handle('veyra:clearCoreLogs', async () => {
    coreManager.clearCoreLogs();
    await broadcastSnapshot();
  });

  ipcMain.handle('veyra:pickConfigFile', async () => {
    const win = getWindow();
    const opts: Electron.OpenDialogOptions = {
      title: 'Import V2Ray / Xray / WireGuard Config',
      filters: [
        { name: 'Config & Text Files', extensions: ['txt', 'json', 'conf', 'yaml', 'yml'] },
        { name: 'All Files', extensions: ['*'] },
      ],
      properties: ['openFile'],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    return {
      fileName: filePath.split(/[\\/]/).pop() ?? 'config',
      content: fs.readFileSync(filePath, 'utf-8'),
    };
  });

  ipcMain.handle('veyra:pickWindowsApp', async () => {
    const win = getWindow();
    const opts: Electron.OpenDialogOptions = {
      title: 'Select Windows Application (.exe)',
      filters: [{ name: 'Windows Executable', extensions: ['exe'] }],
      properties: ['openFile'],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    return filePath.split(/[\\/]/).pop() ?? null;
  });

  ipcMain.handle('veyra:listWindowsApps', () => listWindowsApps());

  ipcMain.handle('veyra:relaunchAsAdmin', async () => {
    return relaunchAsAdmin(async () => {
      await coreManager.runCleanup('relaunch-as-admin');
    });
  });

  ipcMain.handle('veyra:checkCoreUpdates', () => checkLatestCoreReleases());

  ipcMain.handle('veyra:downloadCores', async () => {
    if (coreManager.getConnection().phase !== 'DISCONNECTED') {
      await coreManager.disconnect();
    }
    const targetDir = coreManager.resolveWritableBinDir();
    const versions = await downloadAndInstallCores(targetDir, (progress) => {
      const win = getWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send('veyra:coreDownloadProgress', progress);
      }
    });
    await broadcastSnapshot();
    return versions;
  });

  ipcMain.handle('veyra:clipboardRead', () => clipboard.readText());
  ipcMain.handle('veyra:clipboardWrite', (_e, text: string) => clipboard.writeText(text));

  ipcMain.handle('veyra:openExternal', (_e, url: string) => {
    if (url.startsWith('https://')) {
      return shell.openExternal(url);
    }
    return undefined;
  });

  ipcMain.handle('veyra:openBinFolder', () => {
    return shell.openPath(coreManager.resolveBinDir());
  });

  ipcMain.handle('veyra:windowMinimize', () => getWindow()?.minimize());
  ipcMain.handle('veyra:windowMaximizeToggle', () => {
    const win = getWindow();
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  ipcMain.handle('veyra:windowHideToTray', () => getWindow()?.hide());
  ipcMain.handle('veyra:windowClose', () => {
    const win = getWindow();
    if (!win) return;
    if (store.getPreferences().closeToTray) win.hide();
    else app.quit();
  });

  coreManager.on('state', () => {
    void broadcastSnapshot();
  });
  coreManager.on('logs', () => {
    void broadcastSnapshot();
  });
  coreManager.on('coreLogs', () => {
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('veyra:coreLogs', coreManager.getCoreLogs());
    }
  });

  return { refreshSubscriptionById };
}
