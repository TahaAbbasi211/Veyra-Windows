import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_PREFERENCES,
  type AppPreferences,
  type Server,
  type SubscriptionGroup,
} from '@shared/types';
import type { WindowsProxySnapshot } from './windows/systemProxy';

export interface WindowBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
}

export interface PersistedData {
  version: number;
  preferences: AppPreferences;
  servers: Server[];
  subscriptions: SubscriptionGroup[];
  activeServerId: string | null;
  lastSelectedServerId: string | null;
  windowBounds: WindowBounds;
  proxyAppliedByVeyra: boolean;
  proxySnapshot: WindowsProxySnapshot | null;
}

function deepMergePreferences(saved?: Partial<AppPreferences>): AppPreferences {
  if (!saved) return structuredClone(DEFAULT_PREFERENCES);
  return {
    ...DEFAULT_PREFERENCES,
    ...saved,
    tun: {
      ...DEFAULT_PREFERENCES.tun,
      ...(saved.tun ?? {}),
    },
    fragment: {
      ...DEFAULT_PREFERENCES.fragment,
      ...(saved.fragment ?? {}),
    },
    mux: {
      ...DEFAULT_PREFERENCES.mux,
      ...(saved.mux ?? {}),
    },
    inbounds: {
      ...DEFAULT_PREFERENCES.inbounds,
      ...(saved.inbounds ?? {}),
    },
    selectedAppIds: Array.isArray(saved.selectedAppIds) ? saved.selectedAppIds : [],
    routingRules: Array.isArray(saved.routingRules) ? saved.routingRules : [],
    bypassDomains: Array.isArray(saved.bypassDomains) ? saved.bypassDomains : [],
    blockDomains: Array.isArray(saved.blockDomains) ? saved.blockDomains : [],
  };
}

export class VeyraStore {
  private readonly filePath: string;
  private readonly backupDir: string;
  private data: PersistedData;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'veyra-store.json');
    this.backupDir = path.join(userDataDir, 'backups');
    this.data = this.load();
  }

  private load(): PersistedData {
    if (!fs.existsSync(this.filePath)) {
      return this.createDefault();
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedData>;
      return {
        version: 1,
        preferences: deepMergePreferences(parsed.preferences),
        servers: Array.isArray(parsed.servers) ? parsed.servers : [],
        subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
        activeServerId: typeof parsed.activeServerId === 'string' ? parsed.activeServerId : null,
        lastSelectedServerId: typeof parsed.lastSelectedServerId === 'string' ? parsed.lastSelectedServerId : null,
        windowBounds: parsed.windowBounds ?? { width: 1280, height: 800 },
        proxyAppliedByVeyra: Boolean(parsed.proxyAppliedByVeyra),
        proxySnapshot: (parsed.proxySnapshot as WindowsProxySnapshot | null) ?? null,
      };
    } catch (err) {
      this.quarantineCorruptStore(err);
      return this.createDefault();
    }
  }

  private quarantineCorruptStore(err: unknown): void {
    try {
      fs.mkdirSync(this.backupDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupPath = path.join(this.backupDir, `veyra-store.corrupt-${stamp}.json`);
      fs.renameSync(this.filePath, backupPath);
      const notePath = backupPath + '.txt';
      const reason = err instanceof Error ? err.message : String(err);
      fs.writeFileSync(
        notePath,
        `Veyra store was corrupt and moved aside before rewrite.\nReason: ${reason}\n`,
        'utf-8',
      );
    } catch {
      // Leave original in place; a subsequent explicit save will write the fresh store.
    }
  }

  private createDefault(): PersistedData {
    return {
      version: 1,
      preferences: structuredClone(DEFAULT_PREFERENCES),
      servers: [],
      subscriptions: [],
      activeServerId: null,
      lastSelectedServerId: null,
      windowBounds: { width: 1280, height: 800 },
      proxyAppliedByVeyra: false,
      proxySnapshot: null,
    };
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmpPath = this.filePath + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.filePath);
  }

  getData(): PersistedData {
    return this.data;
  }

  getPreferences(): AppPreferences {
    return this.data.preferences;
  }

  setPreferences(next: AppPreferences): void {
    this.data.preferences = deepMergePreferences(next);
    this.save();
  }

  getServers(): Server[] {
    return this.data.servers;
  }

  setServers(servers: Server[]): void {
    this.data.servers = servers;
    this.save();
  }

  getSubscriptions(): SubscriptionGroup[] {
    return this.data.subscriptions;
  }

  setSubscriptions(subscriptions: SubscriptionGroup[]): void {
    this.data.subscriptions = subscriptions;
    this.save();
  }

  setActiveServerId(id: string | null): void {
    this.data.activeServerId = id;
    if (id) this.data.lastSelectedServerId = id;
    this.save();
  }

  setWindowBounds(bounds: WindowBounds): void {
    this.data.windowBounds = bounds;
    this.save();
  }

  setProxyAppliedByVeyra(applied: boolean): void {
    this.data.proxyAppliedByVeyra = applied;
    this.save();
  }

  getProxySnapshot(): WindowsProxySnapshot | null {
    return this.data.proxySnapshot ?? null;
  }

  setProxySnapshot(snapshot: WindowsProxySnapshot | null): void {
    this.data.proxySnapshot = snapshot;
    this.save();
  }

  // Compatibility aliases used by existing main-process code
  updatePreferences(patch: Partial<AppPreferences>): AppPreferences {
    this.data.preferences = deepMergePreferences({ ...this.data.preferences, ...patch });
    this.save();
    return this.data.preferences;
  }

  /** Selecting a server directly; `null` means auto-select (fastest). */
  setSelection(selectedServerId: string | null): void {
    this.data.activeServerId = selectedServerId;
    if (selectedServerId) this.data.lastSelectedServerId = selectedServerId;
    this.save();
  }
}
