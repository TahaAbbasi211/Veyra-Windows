import path from 'node:path';
import fs from 'node:fs';
import { app, Menu, nativeImage, Tray, clipboard, type BrowserWindow } from 'electron';
import type { VeyraStore } from './store';
import type { CoreManager } from './core/coreManager';
import type { RoutingPreset, SystemProxyMode } from '@shared/types';

export class VeyraTray {
  private tray: Tray | null = null;
  private readonly store: VeyraStore;
  private readonly coreManager: CoreManager;
  private readonly getWindow: () => BrowserWindow | null;
  private readonly onShowWindow: () => void;
  private readonly onQuit: () => void;
  private readonly onBroadcastState: () => void;

  constructor(options: {
    store: VeyraStore;
    coreManager: CoreManager;
    getWindow: () => BrowserWindow | null;
    onShowWindow: () => void;
    onQuit: () => void;
    onBroadcastState: () => void;
  }) {
    this.store = options.store;
    this.coreManager = options.coreManager;
    this.getWindow = options.getWindow;
    this.onShowWindow = options.onShowWindow;
    this.onQuit = options.onQuit;
    this.onBroadcastState = options.onBroadcastState;
  }

  private resolveIconPath(kind: 'idle' | 'connected' | 'tun'): string {
    const candidates = [
      path.join(process.resourcesPath, 'icons', `tray-${kind}.png`),
      path.join(app.getAppPath(), 'resources/icons', `tray-${kind}.png`),
    ];
    return candidates.find((p) => fs.existsSync(p)) ?? candidates[1];
  }

  init(): void {
    const icon = nativeImage.createFromPath(this.resolveIconPath('idle'));
    this.tray = new Tray(icon);
    this.tray.setToolTip('Veyra VPN');
    this.tray.on('click', () => {
      const win = this.getWindow();
      if (win && win.isVisible() && !win.isMinimized()) {
        win.hide();
      } else {
        this.onShowWindow();
      }
    });
    this.refresh();
  }

  refresh(): void {
    if (!this.tray) return;
    const conn = this.coreManager.getConnection();
    const prefs = this.store.getPreferences();
    const data = this.store.getData();

    const kind =
      conn.phase === 'CONNECTED' ? (conn.tunActive ? 'tun' : 'connected') : 'idle';
    const iconPath = this.resolveIconPath(kind);
    if (fs.existsSync(iconPath)) {
      this.tray.setImage(nativeImage.createFromPath(iconPath));
    }

    const statusLabel =
      conn.phase === 'CONNECTED'
        ? `Connected (${conn.server?.name ?? ''}) • ${conn.tunActive ? 'TUN' : 'Proxy'}`
        : conn.phase === 'CONNECTING'
          ? 'Connecting…'
          : 'Disconnected';
    this.tray.setToolTip(`Veyra — ${statusLabel}`);

    const proxyModes: { label: string; mode: SystemProxyMode }[] = [
      { label: 'Clear System Proxy', mode: 'clear' },
      { label: 'Set System Proxy', mode: 'set' },
      { label: 'PAC Mode', mode: 'pac' },
      { label: 'Keep Unchanged', mode: 'unchanged' },
    ];

    const presets: { label: string; preset: RoutingPreset }[] = [
      { label: 'Global (Proxy All)', preset: 'global' },
      { label: 'Bypass LAN', preset: 'bypass_lan' },
      { label: 'Bypass LAN & Iran', preset: 'bypass_ir' },
      { label: 'Bypass LAN & China', preset: 'bypass_cn' },
      { label: 'Custom Rules', preset: 'custom' },
    ];

    const serverSubmenu = data.servers.slice(0, 20).map((srv) => ({
      label: `${srv.name}${srv.latencyMs != null ? ` (${srv.latencyMs} ms)` : ''}`,
      type: 'radio' as const,
      checked: data.activeServerId === srv.id,
      click: async () => {
        this.store.setSelection(srv.id);
        this.coreManager.addEventLog('SERVER_SELECTED', srv.name);
        this.onBroadcastState();
        await this.coreManager.reconnectIfConnected();
      },
    }));

    const menu = Menu.buildFromTemplate([
      { label: statusLabel, enabled: false },
      {
        label: conn.phase === 'CONNECTED' ? 'Disconnect' : 'Connect',
        click: async () => {
          if (conn.phase === 'CONNECTED') {
            await this.coreManager.disconnect();
          } else {
            await this.coreManager.connect();
          }
          this.refresh();
        },
      },
      {
        label: 'TUN Mode (Wintun)',
        type: 'checkbox',
        checked: prefs.tun.enabled,
        click: async () => {
          this.store.updatePreferences({
            tun: { ...prefs.tun, enabled: !prefs.tun.enabled },
          });
          this.coreManager.addEventLog('TUN_TOGGLED', null, !prefs.tun.enabled ? 'Enabled' : 'Disabled');
          this.onBroadcastState();
          await this.coreManager.reconnectIfConnected();
        },
      },
      { type: 'separator' },
      {
        label: 'System Proxy',
        submenu: proxyModes.map((m) => ({
          label: m.label,
          type: 'radio',
          checked: prefs.systemProxyMode === m.mode,
          click: async () => {
            this.store.updatePreferences({ systemProxyMode: m.mode });
            this.coreManager.addEventLog('SYSTEM_PROXY_UPDATED', null, m.mode);
            this.onBroadcastState();
            await this.coreManager.reconnectIfConnected();
          },
        })),
      },
      {
        label: 'Routing Preset',
        submenu: presets.map((p) => ({
          label: p.label,
          type: 'radio',
          checked: prefs.routingPreset === p.preset,
          click: async () => {
            this.store.updatePreferences({ routingPreset: p.preset });
            this.onBroadcastState();
            await this.coreManager.reconnectIfConnected();
          },
        })),
      },
      {
        label: 'Active Server',
        submenu: [
          {
            label: 'Auto-select (Fastest)',
            type: 'radio',
            checked: !data.activeServerId,
            click: async () => {
              this.store.setSelection(null);
              this.onBroadcastState();
              await this.coreManager.reconnectIfConnected();
            },
          },
          ...(serverSubmenu.length > 0 ? [{ type: 'separator' as const }, ...serverSubmenu] : []),
        ],
      },
      {
        label: 'Copy Terminal Proxy Command (PowerShell)',
        click: () => {
          const p = prefs.inbounds;
          clipboard.writeText(
            `$env:HTTP_PROXY="http://127.0.0.1:${p.httpPort}"; $env:HTTPS_PROXY="http://127.0.0.1:${p.httpPort}"; $env:ALL_PROXY="socks5://127.0.0.1:${p.socksPort}"`,
          );
        },
      },
      { type: 'separator' },
      { label: 'Show Veyra', click: () => this.onShowWindow() },
      { label: 'Quit Veyra', click: () => this.onQuit() },
    ]);

    this.tray.setContextMenu(menu);
  }

  destroy(): void {
    this.tray?.destroy();
    this.tray = null;
  }
}
