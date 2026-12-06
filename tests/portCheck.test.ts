import net from 'node:net';
import { describe, it, expect } from 'vitest';
import { DEFAULT_PREFERENCES } from '@shared/types';
import {
  appendCoreErrorSnippet,
  buildInboundPortChecks,
  checkLocalPortAvailable,
  findConflictingPorts,
  formatCoreExitError,
  isLegacyDefaultInbounds,
  LEGACY_INBOUND_PORTS,
  MODERN_INBOUND_PORTS,
} from '../src/main/core/portCheck';

function listenEphemeral(host = '127.0.0.1'): Promise<{ server: net.Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen({ port: 0, host, exclusive: true }, () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('Expected TCP port address')));
        return;
      }
      resolve({ server, port: addr.port });
    });
  });
}

function closeServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe('portCheck', () => {
  it('returns true for a free local port', async () => {
    const { server, port } = await listenEphemeral('127.0.0.1');
    await closeServer(server);
    expect(await checkLocalPortAvailable('127.0.0.1', port)).toBe(true);
  });

  it('detects an occupied port in checkLocalPortAvailable and findConflictingPorts', async () => {
    const occupied = await listenEphemeral('127.0.0.1');
    const tempFree = await listenEphemeral('127.0.0.1');
    const freePort = tempFree.port;
    await closeServer(tempFree.server);

    try {
      expect(await checkLocalPortAvailable('127.0.0.1', occupied.port)).toBe(false);
      const conflicts = await findConflictingPorts([
        { label: 'HTTP', host: '127.0.0.1', port: freePort },
        { label: 'SOCKS', host: '127.0.0.1', port: occupied.port },
      ]);
      expect(conflicts).toEqual([{ label: 'SOCKS', port: occupied.port }]);
    } finally {
      await closeServer(occupied.server);
    }
  });

  it('captures error/bind lines from stdout, keeps stderr, caps length, and redacts secrets', () => {
    let buf = '';
    buf = appendCoreErrorSnippet(buf, 'Xray 26.11.9 started\nreading config\n', 'stdout');
    expect(buf).toBe('');

    buf = appendCoreErrorSnippet(
      buf,
      '2026/12/02 info ok\nFailed to start: listen tcp 127.0.0.1:10808: bind: address already in use\n',
      'stdout',
    );
    expect(buf).toContain('Failed to start');
    expect(buf).toContain('bind: address already in use');
    expect(buf).not.toContain('info ok');

    const withSecret = appendCoreErrorSnippet(
      buf,
      'fatal config vless://11111111-1111-4111-8111-111111111111@secret.example:443#myserver',
      'stderr',
      1200,
    );
    const formatted = formatCoreExitError(withSecret, 'Xray-core', 1);
    expect(formatted).toContain('bind: address already in use');
    expect(formatted).not.toContain('11111111-1111-4111-8111-111111111111');
    expect(formatted).not.toContain('secret.example');

    const capped = appendCoreErrorSnippet('', 'a'.repeat(2000), 'stderr', 100);
    expect(capped.length).toBe(100);

    expect(formatCoreExitError('   ', 'Xray-core', 42)).toBe('Xray-core exited with code 42.');
  });

  it('identifies legacy default 10808-10811 inbounds and builds mode-specific port checks', () => {
    expect(isLegacyDefaultInbounds(LEGACY_INBOUND_PORTS)).toBe(true);
    expect(isLegacyDefaultInbounds(MODERN_INBOUND_PORTS)).toBe(false);
    expect(isLegacyDefaultInbounds({ ...LEGACY_INBOUND_PORTS, socksPort: 10818 })).toBe(false);

    const setChecks = buildInboundPortChecks({
      ...DEFAULT_PREFERENCES,
      systemProxyMode: 'set',
      tun: { ...DEFAULT_PREFERENCES.tun, enabled: false },
    });
    expect(setChecks.map((c) => c.label)).toEqual(['SOCKS', 'HTTP', 'Xray API']);

    const pacChecks = buildInboundPortChecks({
      ...DEFAULT_PREFERENCES,
      systemProxyMode: 'pac',
      tun: { ...DEFAULT_PREFERENCES.tun, enabled: false },
    });
    expect(pacChecks.map((c) => c.label)).toEqual(['SOCKS', 'HTTP', 'Xray API', 'PAC']);

    const sbTunChecks = buildInboundPortChecks({
      ...DEFAULT_PREFERENCES,
      tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, engine: 'sing-box' },
    });
    expect(sbTunChecks.map((c) => c.label)).toEqual(['SOCKS', 'HTTP', 'Xray API', 'Clash API']);

    const xrayTunChecks = buildInboundPortChecks({
      ...DEFAULT_PREFERENCES,
      tun: { ...DEFAULT_PREFERENCES.tun, enabled: true, engine: 'xray' },
    });
    expect(xrayTunChecks.map((c) => c.label)).toEqual(['SOCKS', 'HTTP', 'Xray API']);

    const standaloneChecks = buildInboundPortChecks(
      { ...DEFAULT_PREFERENCES, tun: { ...DEFAULT_PREFERENCES.tun, enabled: false } },
      { standaloneSingBox: true },
    );
    expect(standaloneChecks.map((c) => c.label)).toEqual(['SOCKS', 'HTTP', 'Clash API']);
  });
});
