import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { SecretRedactor } from '@shared/secretRedactor';
import { createCoalescedRunner } from '@shared/settingsValidation';
import {
  bestServer,
  type CoreLogLine,
  type LogEntry,
  type LogEvent,
  type Server,
  type VpnConnection,
  type VpnErrorCategory,
} from '@shared/types';
import { buildXrayConfig } from './xrayConfigBuilder';
import { buildSingBoxLaunch, buildSingBoxStandaloneLaunch } from './singBoxLaunch';
import { PacServer } from '../windows/pacServer';
import { applyWindowsProxy, clearWindowsProxy, readWindowsProxySnapshot, restoreWindowsProxySnapshot, type WindowsProxySnapshot } from '../windows/systemProxy';
import { createIdempotentRunner, runProxyCleanup } from './cleanupRunner';
import { deriveActiveCore } from './coreState';
import { fetchClashConnections } from './clashApiClient';
import { FailoverGuard, pickNextFailoverServer } from './failover';
import { probeHttpThroughProxy } from './latencyTester';
import { appendCoreErrorSnippet, buildInboundPortChecks, findConflictingPorts, formatCoreExitError, isLegacyDefaultInbounds, MODERN_INBOUND_PORTS } from './portCheck';
import type { VeyraStore } from '../store';

/**
 * Pure guard verifying whether an in-flight connection attempt is still current
 * and allowed to mutate connection state or advance to `CONNECTED`.
 */
export function isCurrentConnectAttempt(state: {
  attemptId: number;
  currentAttemptId: number;
  intentionalStop: boolean;
  phase?: VpnConnection['phase'];
  requirePhase?: VpnConnection['phase'];
}): boolean {
  if (state.intentionalStop) return false;
  if (state.attemptId !== state.currentAttemptId) return false;
  if (state.requirePhase !== undefined && state.phase !== state.requirePhase) return false;
  return true;
}

export class CoreManager extends EventEmitter {
  private readonly store: VeyraStore;
  private readonly userDataDir: string;
  private readonly packagedResourcesPath: string;
  private readonly appPath: string;
  private readonly pacServer = new PacServer();

  private xrayProc: ChildProcess | null = null;
  private singBoxProc: ChildProcess | null = null;
  private statsInterval: NodeJS.Timeout | null = null;
  private healthInterval: NodeJS.Timeout | null = null;
  private clashStreamReq: http.ClientRequest | null = null;
  private watchdogTimer: NodeJS.Timeout | null = null;
  private readonly failoverGuard = new FailoverGuard({ failureThreshold: 2, minSwitchIntervalMs: 15000 });
  private readonly recentlyFailedIds = new Set<string>();
  private failoverInFlight = false;

  private prevDownBytes = 0;
  private prevUpBytes = 0;
  private lastStatsAt = 0;
  private isAdmin = false;
  private logSeq = 1;
  private coreLogSeq = 1;
  private logs: LogEntry[] = [];
  private coreLogs: CoreLogLine[] = [];
  private readonly cleanupOnce = createIdempotentRunner((reason: string) => this.doCleanup(reason));
  private intentionalStop = false;
  private connectAttemptId = 0;
  private reconnecting = false;
  private reconnectCancelled = false;
  private readonly coalescedReconnect = createCoalescedRunner(() => this.performReconnectStep());

  private connection: VpnConnection = {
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
  };

  constructor(options: {
    store: VeyraStore;
    userDataDir: string;
    packagedResourcesPath: string;
    appPath: string;
  }) {
    super();
    this.store = options.store;
    this.userDataDir = options.userDataDir;
    this.packagedResourcesPath = options.packagedResourcesPath;
    this.appPath = options.appPath;
  }

  setAdminStatus(admin: boolean): void {
    this.isAdmin = admin;
  }

  getConnection(): VpnConnection {
    return this.connection;
  }

  getActiveClashApiPort(): number | null {
    if (this.singBoxProc === null || this.connection.phase !== 'CONNECTED') return null;
    return this.store.getPreferences().inbounds.clashApiPort;
  }

  getLogs(): LogEntry[] {
    return this.logs;
  }

  getCoreLogs(): CoreLogLine[] {
    return this.coreLogs;
  }

  clearLogs(): void {
    this.logs = [];
    this.emit('logs', this.logs);
  }

  clearCoreLogs(): void {
    this.coreLogs = [];
    this.emit('coreLogs', this.coreLogs);
  }

  addEventLog(event: LogEvent, serverName?: string | null, detail?: string | null): void {
    const entry: LogEntry = {
      id: this.logSeq++,
      timestampMillis: Date.now(),
      event,
      serverName: serverName ?? null,
      detail: detail ? SecretRedactor.redact(detail) : null,
    };
    this.logs = [entry, ...this.logs].slice(0, 200);
    this.emit('logs', this.logs);
  }

  appendCoreLog(source: 'xray' | 'sing-box' | 'veyra', level: 'info' | 'warning' | 'error', raw: string): void {
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    for (const line of lines) {
      const clean = SecretRedactor.redact(line);
      const inferredLevel =
        level !== 'info'
          ? level
          : /\b(error|fatal|panic|failed)\b/i.test(clean)
            ? 'error'
            : /\bwarn/i.test(clean)
              ? 'warning'
              : 'info';
      this.coreLogs.push({
        id: this.coreLogSeq++,
        timestampMillis: Date.now(),
        source,
        level: inferredLevel,
        message: clean,
      });
    }
    if (this.coreLogs.length > 500) {
      this.coreLogs = this.coreLogs.slice(-500);
    }
    this.emit('coreLogs', this.coreLogs);
  }

  resolveBinDir(): string {
    const userBin = path.join(this.userDataDir, 'bin');
    if (fs.existsSync(path.join(userBin, 'xray.exe'))) {
      return userBin;
    }
    const pkgBin = path.join(this.packagedResourcesPath, 'bin');
    if (fs.existsSync(path.join(pkgBin, 'xray.exe'))) {
      return pkgBin;
    }
    return path.join(this.appPath, 'resources/bin');
  }

  resolveWritableBinDir(): string {
    const pkgBin = path.join(this.packagedResourcesPath, 'bin');
    if (fs.existsSync(pkgBin)) {
      try {
        const probe = path.join(pkgBin, '.write-check');
        fs.writeFileSync(probe, 'ok');
        fs.unlinkSync(probe);
        return pkgBin;
      } catch {
        return path.join(this.userDataDir, 'bin');
      }
    }
    const devBin = path.join(this.appPath, 'resources/bin');
    if (fs.existsSync(devBin)) return devBin;
    return path.join(this.userDataDir, 'bin');
  }

  private updateConnection(patch: Partial<VpnConnection>): void {
    this.connection = { ...this.connection, ...patch };
    this.emit('state', this.connection);
  }

  private isCurrentAttempt(attempt: number, requirePhase?: VpnConnection['phase']): boolean {
    return isCurrentConnectAttempt({
      attemptId: attempt,
      currentAttemptId: this.connectAttemptId,
      intentionalStop: this.intentionalStop,
      phase: this.connection.phase,
      requirePhase,
    });
  }

  private clearWatchdog(): void {
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private async cleanupAbortedAttempt(
    spawnedXray: ChildProcess | null,
    spawnedSingBox: ChildProcess | null,
  ): Promise<void> {
    await killChildGracefully(spawnedSingBox);
    if (this.singBoxProc === spawnedSingBox) {
      this.singBoxProc = null;
    }
    await killChildGracefully(spawnedXray);
    if (this.xrayProc === spawnedXray) {
      this.xrayProc = null;
    }
    if (this.connection.phase !== 'CONNECTING' && this.connection.phase !== 'CONNECTED') {
      await this.teardownProcessesAndProxy();
    }
  }

  private resolveActiveServer(): Server | null {
    const data = this.store.getData();
    if (data.servers.length === 0) return null;
    if (!data.activeServerId) {
      return bestServer(data.servers);
    }
    return data.servers.find((s) => s.id === data.activeServerId) ?? bestServer(data.servers);
  }

  async connect(explicitServer?: Server, options?: { isFailover?: boolean }): Promise<void> {
    if (!options?.isFailover) {
      if (this.connection.phase === 'CONNECTING' || this.connection.phase === 'DISCONNECTING') {
        return;
      }
      if (this.connection.phase === 'CONNECTED') {
        await this.disconnect();
      }
      this.recentlyFailedIds.clear();
      this.failoverGuard.reset();
    }

    const server = explicitServer ?? this.resolveActiveServer();
    if (!server) {
      this.updateConnection({
        phase: 'ERROR',
        errorCategory: 'CONFIG_INVALID',
        errorMessage: 'No usable server is available. Import a subscription or add a server first.',
      });
      return;
    }

    const standaloneSingBox = server.protocol === 'TUIC';
    let prefs = this.store.getPreferences();
    if (prefs.tun.enabled && !this.isAdmin) {
      this.updateConnection({
        phase: 'ERROR',
        server,
        errorCategory: 'PERMISSION_DENIED',
        errorMessage:
          'TUN Mode creates a Wintun virtual adapter and modifies Windows routes, which requires Administrator privileges. Click "Restart as Admin" to elevate.',
      });
      this.appendCoreLog('veyra', 'error', 'TUN Mode denied: application is not elevated.');
      return;
    }

    const binDir = this.resolveBinDir();
    const xrayExe = path.join(binDir, 'xray.exe');
    const singBoxExe = path.join(binDir, 'sing-box.exe');
    const wintunDll = path.join(binDir, 'wintun.dll');
    const geoAvailable =
      fs.existsSync(path.join(binDir, 'geoip.dat')) &&
      fs.existsSync(path.join(binDir, 'geosite.dat'));

    if (!standaloneSingBox && !fs.existsSync(xrayExe)) {
      this.updateConnection({
        phase: 'ERROR',
        server,
        errorCategory: 'CORE_STOPPED',
        errorMessage: `xray.exe was not found in ${binDir}. Open Settings → Core Manager to download it.`,
      });
      return;
    }
    if (standaloneSingBox && !fs.existsSync(singBoxExe)) {
      this.updateConnection({
        phase: 'ERROR',
        server,
        errorCategory: 'CORE_STOPPED',
        errorMessage: `sing-box.exe was not found in ${binDir}. TUIC requires sing-box. Download cores from Settings → Core Manager.`,
      });
      return;
    }

    if (prefs.tun.enabled) {
      if (!fs.existsSync(wintunDll)) {
        this.updateConnection({
          phase: 'ERROR',
          server,
          errorCategory: 'TUN_INTERFACE',
          errorMessage: `wintun.dll was not found in ${binDir}. Download cores from Settings → Core Manager.`,
        });
        return;
      }
      if (prefs.tun.engine === 'sing-box' && !fs.existsSync(singBoxExe)) {
        this.updateConnection({
          phase: 'ERROR',
          server,
          errorCategory: 'CORE_STOPPED',
          errorMessage: `sing-box.exe was not found in ${binDir}. Switch TUN engine to Xray or download cores.`,
        });
        return;
      }
    }

    const attempt = ++this.connectAttemptId;
    this.intentionalStop = false;
    this.clearWatchdog();
    this.prevDownBytes = 0;
    this.prevUpBytes = 0;
    this.lastStatsAt = Date.now();
    this.addEventLog('CONNECTING', server.name);
    this.updateConnection({
      phase: 'CONNECTING',
      server,
      connectedAtMillis: null,
      downloadBytesPerSecond: 0,
      uploadBytesPerSecond: 0,
      sessionBytes: 0,
      tunActive: false,
      systemProxyActive: false,
      activeCore: null,
      errorMessage: null,
      errorCategory: 'OTHER',
    });

    this.watchdogTimer = setTimeout(() => {
      if (this.isCurrentAttempt(attempt, 'CONNECTING')) {
        void this.handleConnectFailure('TIMEOUT', 'Connection timed out after 30 seconds.');
      }
    }, 30000);

    let spawnedXray: ChildProcess | null = null;
    let spawnedSingBox: ChildProcess | null = null;
    let earlyXrayError = '';
    let earlySingBoxError = '';
    let xrayClosed: Promise<void> = Promise.resolve();
    let singBoxClosed: Promise<void> = Promise.resolve();

    try {
      let conflicts = await findConflictingPorts(buildInboundPortChecks(prefs, { standaloneSingBox }));
      if (!this.isCurrentAttempt(attempt)) {
        await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
        return;
      }
      if (conflicts.length > 0 && isLegacyDefaultInbounds(prefs.inbounds)) {
        const migratedInbounds = { ...prefs.inbounds, ...MODERN_INBOUND_PORTS };
        const migratedPrefs = { ...prefs, inbounds: migratedInbounds };
        const migratedConflicts = await findConflictingPorts(
          buildInboundPortChecks(migratedPrefs, { standaloneSingBox }),
        );
        if (!this.isCurrentAttempt(attempt)) {
          await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
          return;
        }
        if (migratedConflicts.length === 0) {
          prefs = this.store.updatePreferences({ inbounds: migratedInbounds });
          conflicts = [];
          this.appendCoreLog(
            'veyra',
            'warning',
            'Legacy local ports (10808–10811) are in use by another app. Automatically migrated Veyra ports to 20808–20811.',
          );
        }
      }
      if (conflicts.length > 0) {
        const first = conflicts[0];
        await this.handleConnectFailure(
          'CONFIG_INVALID',
          `Local ${first.label} port ${first.port} is already in use by another application (such as v2rayN). Close the other app or change inbound ports in Settings.`,
        );
        return;
      }

      const runtimeDir = path.join(this.userDataDir, 'runtime');
      fs.mkdirSync(runtimeDir, { recursive: true });

      const spawnSingBoxProcess = (launch: ReturnType<typeof buildSingBoxLaunch>, modeLabel: string) => {
        fs.writeFileSync(launch.configPath, JSON.stringify(launch.config, null, 2), 'utf-8');
        this.appendCoreLog('veyra', 'info', `Starting sing-box (${modeLabel}) for ${server.name}`);
        const proc = spawn(launch.exe, launch.args, {
          cwd: binDir,
          windowsHide: true,
          env: launch.env,
        });
        this.singBoxProc = proc;
        let resolveClosed!: () => void;
        singBoxClosed = new Promise<void>((resolve) => {
          resolveClosed = resolve;
        });
        proc.stdout?.on('data', (d: Buffer) => {
          const text = d.toString('utf-8');
          earlySingBoxError = appendCoreErrorSnippet(earlySingBoxError, text, 'stdout');
          this.appendCoreLog('sing-box', 'info', text);
        });
        proc.stderr?.on('data', (d: Buffer) => {
          const text = d.toString('utf-8');
          earlySingBoxError = appendCoreErrorSnippet(earlySingBoxError, text, 'stderr');
          this.appendCoreLog('sing-box', 'error', text);
        });
        proc.on('exit', () => {
          if (this.singBoxProc === proc) this.singBoxProc = null;
        });
        proc.on('close', (code) => {
          resolveClosed();
          if (this.singBoxProc === proc) this.singBoxProc = null;
          if (
            this.isCurrentAttempt(attempt) &&
            (this.connection.phase === 'CONNECTED' || this.connection.phase === 'CONNECTING')
          ) {
            const msg = formatCoreExitError(earlySingBoxError, 'sing-box', code);
            if (this.connection.phase === 'CONNECTED' && prefs.autoFailover && !this.intentionalStop) {
              void this.triggerAutoFailover(server, msg, classifyError(msg, prefs.tun.enabled));
            } else {
              void this.handleConnectFailure(classifyError(msg, prefs.tun.enabled), msg);
            }
          }
        });
        return proc;
      };

      if (standaloneSingBox) {
        const sbMode = prefs.tun.enabled ? 'tun' : 'proxy';
        const launch = buildSingBoxStandaloneLaunch(server, prefs, binDir, runtimeDir, sbMode);
        spawnedSingBox = spawnSingBoxProcess(launch, sbMode);
        const sbAbort = () => this.singBoxProc !== spawnedSingBox || !this.isCurrentAttempt(attempt);
        await Promise.all([
          waitForTcpPort('127.0.0.1', prefs.inbounds.socksPort, 8000, sbAbort),
          waitForTcpPort('127.0.0.1', prefs.inbounds.httpPort, 8000, sbAbort),
          waitForTcpPort('127.0.0.1', prefs.inbounds.clashApiPort, 8000, sbAbort),
        ]);
        if (!this.isCurrentAttempt(attempt)) {
          await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
          return;
        }
      } else {
        const xrayMode = !prefs.tun.enabled
          ? 'proxy'
          : prefs.tun.engine === 'xray'
            ? 'xray-tun'
            : 'tun-upstream';

        const xrayCfg = buildXrayConfig(server, {
          mode: xrayMode,
          preferences: prefs,
          geoDataAvailable: geoAvailable,
        });
        if (prefs.allowInsecureGlobal) {
          this.appendCoreLog(
            'veyra',
            'warning',
            'Xray-core 26+ removed allowInsecure; ignoring global Allow Insecure to prevent core crash (use pcs/vcn in share links for custom certificates).',
          );
        }
        const xrayCfgPath = path.join(runtimeDir, 'xray-config.json');
        fs.writeFileSync(xrayCfgPath, JSON.stringify(xrayCfg, null, 2), 'utf-8');

        this.appendCoreLog('veyra', 'info', `Starting Xray-core (${xrayMode}) for ${server.name}`);
        spawnedXray = spawn(xrayExe, ['run', '-c', xrayCfgPath], {
          cwd: binDir,
          windowsHide: true,
          env: { ...process.env, XRAY_LOCATION_ASSET: binDir },
        });
        this.xrayProc = spawnedXray;

        let resolveXrayClosed!: () => void;
        xrayClosed = new Promise<void>((resolve) => {
          resolveXrayClosed = resolve;
        });
        spawnedXray.stdout?.on('data', (d: Buffer) => {
          const text = d.toString('utf-8');
          earlyXrayError = appendCoreErrorSnippet(earlyXrayError, text, 'stdout');
          this.appendCoreLog('xray', 'info', text);
        });
        spawnedXray.stderr?.on('data', (d: Buffer) => {
          const text = d.toString('utf-8');
          earlyXrayError = appendCoreErrorSnippet(earlyXrayError, text, 'stderr');
          this.appendCoreLog('xray', 'error', text);
        });
        spawnedXray.on('exit', () => {
          if (this.xrayProc === spawnedXray) this.xrayProc = null;
        });
        spawnedXray.on('close', (code) => {
          resolveXrayClosed();
          if (this.xrayProc === spawnedXray) this.xrayProc = null;
          if (
            this.isCurrentAttempt(attempt) &&
            (this.connection.phase === 'CONNECTED' || this.connection.phase === 'CONNECTING')
          ) {
            const msg = formatCoreExitError(earlyXrayError, 'Xray-core', code);
            if (this.connection.phase === 'CONNECTED' && prefs.autoFailover && !this.intentionalStop) {
              void this.triggerAutoFailover(server, msg, classifyError(msg));
            } else {
              void this.handleConnectFailure(classifyError(msg), msg);
            }
          }
        });

        const xrayPortAbort = () => this.xrayProc !== spawnedXray || !this.isCurrentAttempt(attempt);
        await Promise.all([
          waitForTcpPort('127.0.0.1', prefs.inbounds.socksPort, 8000, xrayPortAbort),
          waitForTcpPort('127.0.0.1', prefs.inbounds.httpPort, 8000, xrayPortAbort),
        ]);
        if (!this.isCurrentAttempt(attempt)) {
          await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
          return;
        }

        if (prefs.tun.enabled && prefs.tun.engine === 'sing-box') {
          if (!fs.existsSync(singBoxExe)) {
            throw new Error(
              'sing-box.exe not found in bin directory. Download cores or place sing-box.exe in resources/bin.',
            );
          }
          const launch = buildSingBoxLaunch(prefs, binDir, runtimeDir, server.host);
          spawnedSingBox = spawnSingBoxProcess(launch, `TUN ${prefs.tun.stack}`);
          await waitForTcpPort(
            '127.0.0.1',
            prefs.inbounds.clashApiPort,
            8000,
            () =>
              this.singBoxProc !== spawnedSingBox ||
              this.xrayProc !== spawnedXray ||
              !this.isCurrentAttempt(attempt),
          );
          if (!this.isCurrentAttempt(attempt)) {
            await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
            return;
          }
        }
      }

      let tunActive = false;
      let systemProxyActive = false;

      if (prefs.tun.enabled) {
        // TUN mode: never leave a system proxy in place (prevents double-proxying).
        if (this.store.getData().proxyAppliedByVeyra) {
          const snapshot = this.store.getData().proxySnapshot as WindowsProxySnapshot | null | undefined;
          try {
            await restoreWindowsProxySnapshot(snapshot);
          } catch {
            await clearWindowsProxy().catch(() => undefined);
          } finally {
            this.store.setProxySnapshot(null);
            this.store.setProxyAppliedByVeyra(false);
          }
          if (!this.isCurrentAttempt(attempt)) {
            await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
            return;
          }
        }
        tunActive = true;
      } else {
        const appliesProxy = prefs.systemProxyMode === 'pac' || prefs.systemProxyMode === 'set';

        // Proxy mode (no TUN): capture snapshot only when Veyra is about to modify Windows proxy.
        if (appliesProxy && !this.store.getData().proxyAppliedByVeyra) {
          try {
            const snapshot = await readWindowsProxySnapshot();
            if (!this.isCurrentAttempt(attempt)) {
              await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
              return;
            }
            this.store.setProxySnapshot(snapshot);
          } catch (err) {
            this.appendCoreLog(
              'veyra',
              'warning',
              `Failed to capture Windows proxy snapshot: ${SecretRedactor.redact(err instanceof Error ? err.message : String(err))}`,
            );
            if (!this.isCurrentAttempt(attempt)) {
              await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
              return;
            }
          }
        }

        if (prefs.systemProxyMode === 'pac') {
          await this.pacServer.start(prefs.inbounds.pacPort, prefs);
          if (!this.isCurrentAttempt(attempt)) {
            await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
            return;
          }
          const pacUrl = `http://127.0.0.1:${prefs.inbounds.pacPort}/pac.js`;
          await applyWindowsProxy('pac', prefs.inbounds.httpPort, pacUrl);
          this.store.setProxyAppliedByVeyra(true);
          if (!this.isCurrentAttempt(attempt)) {
            await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
            return;
          }
          systemProxyActive = true;
        } else if (prefs.systemProxyMode === 'set') {
          await applyWindowsProxy('set', prefs.inbounds.httpPort, '', prefs.systemProxyBypass);
          this.store.setProxyAppliedByVeyra(true);
          if (!this.isCurrentAttempt(attempt)) {
            await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
            return;
          }
          systemProxyActive = true;
        } else if (prefs.systemProxyMode === 'clear' || prefs.systemProxyMode === 'off') {
          await clearWindowsProxy();
          this.store.setProxySnapshot(null);
          this.store.setProxyAppliedByVeyra(false);
          if (!this.isCurrentAttempt(attempt)) {
            await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
            return;
          }
        } else {
          // unchanged: restore only if Veyra previously applied a proxy; otherwise leave registry untouched.
          if (this.store.getData().proxyAppliedByVeyra) {
            const snapshot = this.store.getData().proxySnapshot as WindowsProxySnapshot | null | undefined;
            try {
              await restoreWindowsProxySnapshot(snapshot);
            } catch {
              await clearWindowsProxy().catch(() => undefined);
            } finally {
              this.store.setProxySnapshot(null);
              this.store.setProxyAppliedByVeyra(false);
            }
            if (!this.isCurrentAttempt(attempt)) {
              await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
              return;
            }
          }
        }
      }

      if (!this.isCurrentAttempt(attempt)) {
        await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
        return;
      }

      if (standaloneSingBox) {
        this.startClashStatsPolling(prefs.inbounds.clashApiPort);
      } else {
        this.startXrayStatsPolling(xrayExe, binDir, prefs.inbounds.apiPort);
      }
      const activeCore = deriveActiveCore({
        xrayRunning: this.xrayProc !== null,
        singBoxRunning: this.singBoxProc !== null,
        standaloneSingBox,
      });

      this.clearWatchdog();
      this.addEventLog('CONNECTED', server.name, tunActive ? 'TUN Mode' : `Proxy :${prefs.inbounds.httpPort}`);
      this.updateConnection({
        phase: 'CONNECTED',
        server,
        connectedAtMillis: Date.now(),
        tunActive,
        systemProxyActive,
        activeCore,
        errorMessage: null,
      });
      this.startHealthMonitor(server, prefs.inbounds.httpPort, prefs.delayTestUrl);
    } catch (err) {
      if (spawnedSingBox && this.singBoxProc !== spawnedSingBox) {
        await Promise.race([singBoxClosed, new Promise<void>((r) => setTimeout(r, 500))]);
      }
      if (spawnedXray && this.xrayProc !== spawnedXray) {
        await Promise.race([xrayClosed, new Promise<void>((r) => setTimeout(r, 500))]);
      }
      if (!this.isCurrentAttempt(attempt)) {
        await this.cleanupAbortedAttempt(spawnedXray, spawnedSingBox);
        return;
      }
      const capturedCoreError = SecretRedactor.redact((earlySingBoxError || earlyXrayError).trim());
      const rawErrMsg = SecretRedactor.redact(err instanceof Error ? err.message : String(err));
      const msg = capturedCoreError || rawErrMsg;
      await this.handleConnectFailure(classifyError(msg, prefs.tun.enabled), msg);
    }
  }

  private async handleConnectFailure(category: VpnErrorCategory, message: string): Promise<void> {
    this.connectAttemptId++;
    this.clearWatchdog();
    await this.teardownProcessesAndProxy();
    if (this.intentionalStop) return;
    this.updateConnection({
      phase: 'ERROR',
      connectedAtMillis: null,
      downloadBytesPerSecond: 0,
      uploadBytesPerSecond: 0,
      tunActive: false,
      systemProxyActive: false,
      activeCore: null,
      errorCategory: category,
      errorMessage: message,
    });
  }

  async disconnect(): Promise<void> {
    this.reconnectCancelled = true;
    this.failoverInFlight = false;
    this.recentlyFailedIds.clear();
    this.failoverGuard.reset();
    await this.stopConnection();
  }

  private async stopConnection(): Promise<void> {
    if (this.connection.phase === 'DISCONNECTED') return;
    this.connectAttemptId++;
    this.intentionalStop = true;
    this.clearWatchdog();
    this.updateConnection({ phase: 'DISCONNECTING' });
    await this.teardownProcessesAndProxy();
    this.addEventLog('DISCONNECTED', this.connection.server?.name);
    this.updateConnection({
      phase: 'DISCONNECTED',
      server: null,
      connectedAtMillis: null,
      downloadBytesPerSecond: 0,
      uploadBytesPerSecond: 0,
      tunActive: false,
      systemProxyActive: false,
      activeCore: null,
      errorMessage: null,
    });
  }

  private async performReconnectStep(): Promise<void> {
    if (this.reconnectCancelled) return;
    if (this.connection.phase === 'CONNECTED' || this.connection.phase === 'CONNECTING') {
      await this.stopConnection();
    }
    if (this.reconnectCancelled) return;
    await this.connect();
  }

  async reconnectIfConnected(): Promise<void> {
    if (
      this.connection.phase !== 'CONNECTED' &&
      this.connection.phase !== 'CONNECTING' &&
      !this.reconnecting
    ) {
      return;
    }
    this.reconnectCancelled = false;
    this.reconnecting = true;
    try {
      await this.coalescedReconnect();
    } finally {
      this.reconnecting = false;
    }
  }

  async recoverStaleProxyOnStartup(): Promise<void> {
    const data = this.store.getData();
    if (!data.proxyAppliedByVeyra) return;
    await this.runCleanup('startup-recovery');
  }

  async dispose(): Promise<void> {
    this.reconnectCancelled = true;
    this.connectAttemptId++;
    this.intentionalStop = true;
    this.clearWatchdog();
    await this.runCleanup('dispose');
  }

  /**
   * Idempotent cleanup used by tray quit, window close, app quit, elevate relaunch,
   * and startup recovery. Restores the previous Windows proxy snapshot when Veyra
   * applied a proxy, then tears down PAC/processes.
   */
  async runCleanup(reason: string): Promise<void> {
    return this.cleanupOnce(reason);
  }

  private async doCleanup(_reason: string): Promise<void> {
    this.clearWatchdog();
    if (this.statsInterval) {
      clearInterval(this.statsInterval);
      this.statsInterval = null;
    }
    if (this.healthInterval) {
      clearInterval(this.healthInterval);
      this.healthInterval = null;
    }
    if (this.clashStreamReq) {
      try {
        this.clashStreamReq.destroy();
      } catch {
        // ignore
      }
      this.clashStreamReq = null;
    }

    await killChildGracefully(this.singBoxProc);
    this.singBoxProc = null;
    await killChildGracefully(this.xrayProc);
    this.xrayProc = null;
    await this.pacServer.stop().catch(() => undefined);

    const data = this.store.getData();
    await runProxyCleanup(
      { proxyAppliedByVeyra: data.proxyAppliedByVeyra, snapshot: data.proxySnapshot },
      {
        restore: (snapshot) => restoreWindowsProxySnapshot(snapshot),
        clear: () => clearWindowsProxy(),
        resetFlags: () => {
          this.store.setProxySnapshot(null);
          this.store.setProxyAppliedByVeyra(false);
        },
      },
    );
  }

  private async teardownProcessesAndProxy(): Promise<void> {
    await this.runCleanup('teardown');
  }

  private startXrayStatsPolling(xrayExe: string, binDir: string, apiPort: number): void {
    if (this.statsInterval) {
      clearInterval(this.statsInterval);
      this.statsInterval = null;
    }
    this.statsInterval = setInterval(() => {
      if (!this.xrayProc || this.connection.phase !== 'CONNECTED') return;
      execFile(
        xrayExe,
        ['api', 'statsquery', `--server=127.0.0.1:${apiPort}`, '-pattern', 'outbound>>>proxy>>>traffic'],
        { cwd: binDir, windowsHide: true, timeout: 2500 },
        (err, stdout) => {
          if (err || !stdout.trim()) return;
          try {
            const data = JSON.parse(stdout) as { stat?: { name?: string; value?: number | string }[] };
            let upTotal = 0;
            let downTotal = 0;
            for (const item of data.stat ?? []) {
              const val = Number(item.value ?? 0);
              if (item.name?.endsWith('>>>uplink')) upTotal = val;
              else if (item.name?.endsWith('>>>downlink')) downTotal = val;
            }
            const now = Date.now();
            const dtSec = Math.max(0.5, (now - this.lastStatsAt) / 1000);
            this.lastStatsAt = now;
            const dUp = Math.max(0, upTotal - this.prevUpBytes);
            const dDown = Math.max(0, downTotal - this.prevDownBytes);
            this.prevUpBytes = upTotal;
            this.prevDownBytes = downTotal;
            this.updateConnection({
              uploadBytesPerSecond: Math.round(dUp / dtSec),
              downloadBytesPerSecond: Math.round(dDown / dtSec),
              sessionBytes: upTotal + downTotal,
            });
          } catch {
            // ignore non-json
          }
        },
      );
    }, 1200);
  }

  private startClashStatsPolling(clashApiPort: number): void {
    if (this.statsInterval) {
      clearInterval(this.statsInterval);
      this.statsInterval = null;
    }
    this.statsInterval = setInterval(async () => {
      if (!this.singBoxProc || this.connection.phase !== 'CONNECTED') return;
      try {
        const snap = await fetchClashConnections(clashApiPort, 1500);
        const now = Date.now();
        const dtSec = Math.max(0.5, (now - this.lastStatsAt) / 1000);
        this.lastStatsAt = now;
        const dUp = Math.max(0, snap.uploadTotal - this.prevUpBytes);
        const dDown = Math.max(0, snap.downloadTotal - this.prevDownBytes);
        this.prevUpBytes = snap.uploadTotal;
        this.prevDownBytes = snap.downloadTotal;
        this.updateConnection({
          uploadBytesPerSecond: Math.round(dUp / dtSec),
          downloadBytesPerSecond: Math.round(dDown / dtSec),
          sessionBytes: snap.uploadTotal + snap.downloadTotal,
        });
      } catch {
        // ignore transient polling failure
      }
    }, 1200);
  }

  private startHealthMonitor(server: Server, httpPort: number, delayTestUrl: string): void {
    if (this.healthInterval) {
      clearInterval(this.healthInterval);
      this.healthInterval = null;
    }
    this.healthInterval = setInterval(async () => {
      if (this.connection.phase !== 'CONNECTED' || this.intentionalStop || this.failoverInFlight) return;
      const prefs = this.store.getPreferences();
      if (!prefs.autoFailover || this.store.getServers().length <= 1) return;
      const ms = await probeHttpThroughProxy(httpPort, delayTestUrl, 6000);
      if (this.connection.phase !== 'CONNECTED' || this.intentionalStop) return;
      if (ms !== null) {
        this.failoverGuard.recordSuccess();
        return;
      }
      this.failoverGuard.recordFailure();
      if (this.failoverGuard.canSwitch()) {
        void this.triggerAutoFailover(server, 'Health check timed out twice');
      }
    }, 25000);
    this.healthInterval.unref();
  }

  private async triggerAutoFailover(
    failedServer: Server,
    reason: string,
    fallbackCategory?: VpnErrorCategory,
  ): Promise<void> {
    if (this.failoverInFlight || this.intentionalStop) return;
    this.failoverInFlight = true;
    try {
      this.recentlyFailedIds.add(failedServer.id);
      this.store.setServers(
        this.store.getServers().map((s) => (s.id === failedServer.id ? { ...s, isHealthy: false } : s)),
      );
      const next = pickNextFailoverServer(this.store.getServers(), failedServer.id, this.recentlyFailedIds);
      if (!next) {
        if (fallbackCategory) {
          await this.handleConnectFailure(fallbackCategory, reason);
        } else {
          this.appendCoreLog('veyra', 'warning', `Auto-failover skipped: no healthy alternate server available (${reason}).`);
          this.failoverGuard.markSwitched();
        }
        return;
      }
      this.failoverGuard.markSwitched();
      if (this.store.getData().activeServerId === failedServer.id) {
        this.store.setSelection(next.id);
      }
      this.addEventLog('FAILOVER_SWITCHED', next.name, `From ${failedServer.name}`);
      this.appendCoreLog('veyra', 'warning', `Auto-failover switching from ${failedServer.name} to ${next.name} (${reason})`);
      await this.stopConnection();
      this.intentionalStop = false;
      await this.connect(next, { isFailover: true });
    } finally {
      this.failoverInFlight = false;
    }
  }
}

function classifyError(msg: string, tun = false): VpnErrorCategory {
  const lower = msg.toLowerCase();
  if (lower.includes('admin') || lower.includes('elevation') || lower.includes('access is denied')) {
    return 'PERMISSION_DENIED';
  }
  if (
    tun &&
    (lower.includes('wintun') ||
      lower.includes('tun') ||
      lower.includes('interface') ||
      lower.includes('route'))
  ) {
    return 'TUN_INTERFACE';
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return 'TIMEOUT';
  }
  if (lower.includes('invalid') || lower.includes('parse') || lower.includes('unmarshal') || lower.includes('decode')) {
    return 'CONFIG_INVALID';
  }
  return 'CORE_STOPPED';
}

function waitForTcpPort(
  host: string,
  port: number,
  timeoutMs: number,
  aborted: () => boolean,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      if (aborted()) {
        reject(new Error('Core process exited before binding local port.'));
        return;
      }
      if (Date.now() > deadline) {
        reject(new Error(`Timed out waiting for local port ${port} to open.`));
        return;
      }
      const sock = net.createConnection({ host, port });
      sock.once('connect', () => {
        sock.destroy();
        resolve();
      });
      sock.once('error', () => {
        sock.destroy();
        setTimeout(attempt, 120);
      });
    };
    attempt();
  });
}

function killChildGracefully(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.killed || proc.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (proc.pid) {
        execFile('taskkill.exe', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }, () =>
          resolve(),
        );
      } else {
        resolve();
      }
    }, 1500);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      proc.kill('SIGTERM');
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}
