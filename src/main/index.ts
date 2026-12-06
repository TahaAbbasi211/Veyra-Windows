import path from 'node:path';
import fs from 'node:fs';
import { app, BrowserWindow, globalShortcut } from 'electron';
import { VeyraStore } from './store';
import { CoreManager } from './core/coreManager';
import { VeyraTray } from './tray';
import { registerIpcHandlers } from './ipc';
import { SubscriptionScheduler } from './core/subscriptionScheduler';
import { checkIsAdmin } from './windows/admin';
import type { AppPreferences } from '@shared/types';

// Prevent multiple instances from fighting over local ports / Wintun adapter
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let tray: VeyraTray | null = null;
let coreManager: CoreManager | null = null;
let subScheduler: SubscriptionScheduler | null = null;
let isQuitting = false;
let cleanupDone = false;

async function cleanupAndExit(): Promise<void> {
  if (cleanupDone) return;
  cleanupDone = true;
  subScheduler?.stop();
  globalShortcut.unregisterAll();
  try {
    await coreManager?.dispose();
  } finally {
    tray?.destroy();
  }
}

function resolveIconPath(): string {
  const pkg = path.join(process.resourcesPath, 'icons/tray-idle.png');
  if (fs.existsSync(pkg)) return pkg;
  const buildPng = path.join(app.getAppPath(), 'build/icon.png');
  if (fs.existsSync(buildPng)) return buildPng;
  return path.join(app.getAppPath(), 'resources/icons/tray-idle.png');
}

function registerShortcuts(prefs: AppPreferences, store: VeyraStore): void {
  globalShortcut.unregisterAll();
  if (prefs.hotkeyToggleConnect) {
    try {
      globalShortcut.register(prefs.hotkeyToggleConnect, () => {
        if (!coreManager) return;
        const phase = coreManager.getConnection().phase;
        if (phase === 'CONNECTED' || phase === 'CONNECTING') {
          void coreManager.disconnect();
        } else {
          void coreManager.connect();
        }
      });
    } catch {
      // ignore invalid hotkey format
    }
  }
  if (prefs.hotkeyToggleTun) {
    try {
      globalShortcut.register(prefs.hotkeyToggleTun, () => {
        if (!coreManager) return;
        const current = store.getPreferences();
        store.updatePreferences({
          tun: { ...current.tun, enabled: !current.tun.enabled },
        });
        coreManager.addEventLog('TUN_TOGGLED', null, !current.tun.enabled ? 'Enabled' : 'Disabled');
        void coreManager.reconnectIfConnected();
      });
    } catch {
      // ignore
    }
  }
}

async function createMainWindow(store: VeyraStore): Promise<BrowserWindow> {
  const bounds = store.getData().windowBounds;
  const prefs = store.getPreferences();
  const isDark = prefs.theme === 'DARK';

  const win = new BrowserWindow({
    width: bounds.width || 1160,
    height: bounds.height || 760,
    minWidth: 940,
    minHeight: 640,
    x: bounds.x,
    y: bounds.y,
    frame: false,
    show: false,
    backgroundColor: isDark ? '#141B29' : '#EAF0F8',
    icon: resolveIconPath(),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.on('resize', () => {
    if (!win.isMaximized() && !win.isMinimized()) {
      const b = win.getBounds();
      store.setWindowBounds(b);
    }
  });
  win.on('move', () => {
    if (!win.isMaximized() && !win.isMinimized()) {
      const b = win.getBounds();
      store.setWindowBounds(b);
    }
  });

  win.on('close', (e) => {
    if (!isQuitting && store.getPreferences().closeToTray) {
      e.preventDefault();
      win.hide();
    }
  });

  const devUrl = process.env.VEYRA_DEV_SERVER_URL;
  if (devUrl) {
    await win.loadURL(devUrl);
  } else {
    const rendererHtml = path.join(app.getAppPath(), 'dist/renderer/index.html');
    await win.loadFile(rendererHtml);
  }

  if (!process.argv.includes('--minimized') && !prefs.startMinimized) {
    win.show();
  }
  return win;
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  const store = new VeyraStore(app.getPath('userData'));
  coreManager = new CoreManager({
    store,
    userDataDir: app.getPath('userData'),
    packagedResourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
  });

  const isAdmin = await checkIsAdmin();
  coreManager.setAdminStatus(isAdmin);
  await coreManager.recoverStaleProxyOnStartup();

  const showWindow = () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  };

  tray = new VeyraTray({
    store,
    coreManager,
    getWindow: () => mainWindow,
    onShowWindow: showWindow,
    onQuit: () => {
      isQuitting = true;
      app.quit();
    },
    onBroadcastState: () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('veyra:refreshRequested');
      }
      tray?.refresh();
    },
  });
  tray.init();

  const { refreshSubscriptionById } = registerIpcHandlers({
    store,
    coreManager,
    getWindow: () => mainWindow,
    onPreferencesChanged: (prefs) => registerShortcuts(prefs, store),
    onTrayRefresh: () => tray?.refresh(),
  });

  subScheduler = new SubscriptionScheduler({
    getSubscriptions: () => store.getSubscriptions(),
    getPreferences: () => store.getPreferences(),
    refreshOne: refreshSubscriptionById,
  });
  subScheduler.start();

  registerShortcuts(store.getPreferences(), store);
  mainWindow = await createMainWindow(store);

  if (store.getPreferences().autoConnect && store.getData().servers.length > 0) {
    setTimeout(() => {
      void coreManager?.connect();
    }, 600);
  }
});

app.on('before-quit', (e) => {
  if (isQuitting) {
    if (!cleanupDone) {
      e.preventDefault();
      void cleanupAndExit().finally(() => app.exit(0));
    }
    return;
  }
  isQuitting = true;
  e.preventDefault();
  void cleanupAndExit().finally(() => app.exit(0));
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (!tray) app.quit();
});
