import net from 'node:net';
import { SecretRedactor } from '@shared/secretRedactor';
import type { AppPreferences, InboundSettings } from '@shared/types';

export interface LocalPortCheck {
  label: string;
  host: string;
  port: number;
}

export interface PortConflict {
  label: string;
  port: number;
}

export const LEGACY_INBOUND_PORTS = {
  socksPort: 10808,
  httpPort: 10809,
  pacPort: 10810,
  apiPort: 10811,
} as const;

export const MODERN_INBOUND_PORTS = {
  socksPort: 20808,
  httpPort: 20809,
  pacPort: 20810,
  apiPort: 20811,
} as const;

export function isLegacyDefaultInbounds(
  inbounds: Pick<InboundSettings, 'socksPort' | 'httpPort' | 'pacPort' | 'apiPort'>,
): boolean {
  return (
    inbounds.socksPort === LEGACY_INBOUND_PORTS.socksPort &&
    inbounds.httpPort === LEGACY_INBOUND_PORTS.httpPort &&
    inbounds.pacPort === LEGACY_INBOUND_PORTS.pacPort &&
    inbounds.apiPort === LEGACY_INBOUND_PORTS.apiPort
  );
}

export function buildInboundPortChecks(
  prefs: Pick<AppPreferences, 'inbounds' | 'tun' | 'systemProxyMode'>,
  options?: { standaloneSingBox?: boolean },
): LocalPortCheck[] {
  const listenAddr = prefs.inbounds.allowLan ? '0.0.0.0' : '127.0.0.1';
  const standalone = Boolean(options?.standaloneSingBox);
  const checks: LocalPortCheck[] = [
    { label: 'SOCKS', host: listenAddr, port: prefs.inbounds.socksPort },
    { label: 'HTTP', host: listenAddr, port: prefs.inbounds.httpPort },
  ];
  if (!standalone) {
    checks.push({ label: 'Xray API', host: '127.0.0.1', port: prefs.inbounds.apiPort });
  }
  if (!prefs.tun.enabled && prefs.systemProxyMode === 'pac') {
    checks.push({ label: 'PAC', host: '127.0.0.1', port: prefs.inbounds.pacPort });
  }
  if (standalone || (prefs.tun.enabled && prefs.tun.engine === 'sing-box')) {
    checks.push({ label: 'Clash API', host: '127.0.0.1', port: prefs.inbounds.clashApiPort });
  }
  return checks;
}

/**
 * Checks whether `host:port` can be bound exclusively on this machine.
 * Returns `false` only on `EADDRINUSE` or `EACCES`.
 */
export function checkLocalPortAvailable(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (available: boolean) => {
      if (settled) return;
      settled = true;
      resolve(available);
    };

    const server = net.createServer();
    server.once('error', (err: NodeJS.ErrnoException) => {
      const code = err?.code;
      finish(code !== 'EADDRINUSE' && code !== 'EACCES');
    });
    server.once('listening', () => {
      server.close(() => finish(true));
    });

    try {
      server.listen({ port, host, exclusive: true });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      finish(code !== 'EADDRINUSE' && code !== 'EACCES');
    }
  });
}

/**
 * Checks a list of local inbound ports and returns those currently occupied.
 */
export async function findConflictingPorts(checks: LocalPortCheck[]): Promise<PortConflict[]> {
  const conflicts: PortConflict[] = [];
  for (const check of checks) {
    const available = await checkLocalPortAvailable(check.host, check.port);
    if (!available) {
      conflicts.push({ label: check.label, port: check.port });
    }
  }
  return conflicts;
}

/**
 * Appends startup/runtime diagnostic output from core `stdout` or `stderr`.
 * `stderr` is captured verbatim (up to `maxLen`), while `stdout` only keeps
 * error/bind failure lines so normal startup logs don't crowd out real errors.
 */
export function appendCoreErrorSnippet(
  buffer: string,
  chunk: string,
  stream: 'stdout' | 'stderr',
  maxLen = 1200,
): string {
  if (buffer.length >= maxLen || !chunk) return buffer.slice(0, maxLen);

  let addition = chunk;
  if (stream === 'stdout') {
    const matched = chunk
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && (/\b(error|fatal|failed)\b|bind:/i).test(line));
    if (matched.length === 0) return buffer;
    addition = (buffer && !buffer.endsWith('\n') ? '\n' : '') + matched.join('\n') + '\n';
  }

  const combined = buffer + addition;
  return combined.length > maxLen ? combined.slice(0, maxLen) : combined;
}

/**
 * Formats a core exit error message, redacting secrets before surfacing to UI/logs.
 */
export function formatCoreExitError(
  rawOutput: string,
  coreName: string,
  code: number | null,
): string {
  const clean = SecretRedactor.redact(rawOutput.trim());
  return clean || `${coreName} exited with code ${code ?? 'unknown'}.`;
}
