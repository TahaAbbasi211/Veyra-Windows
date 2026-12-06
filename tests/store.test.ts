import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VeyraStore } from '../src/main/store';

function mkTmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'veyra-store-'));
}

describe('VeyraStore', () => {
  let dir: string;
  beforeEach(() => { dir = mkTmp(); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('creates default store when missing', () => {
    const store = new VeyraStore(dir);
    const data = store.getData();
    expect(data.preferences).toBeTruthy();
    expect(data.servers).toEqual([]);
  });

  it('backs up corrupt store before rewriting', () => {
    const storePath = path.join(dir, 'veyra-store.json');
    fs.writeFileSync(storePath, '{not-json', 'utf-8');

    const store = new VeyraStore(dir);
    const data = store.getData();
    // should fall back to defaults
    expect(data.servers).toEqual([]);
    expect(data.preferences).toBeTruthy();

    // corrupt file should be moved into backups/
    const backups = path.join(dir, 'backups');
    expect(fs.existsSync(backups)).toBe(true);
    const files = fs.readdirSync(backups);
    expect(files.some((f) => f.startsWith('veyra-store.corrupt-') && f.endsWith('.json'))).toBe(true);
    // the original corrupt path should no longer be the corrupt file (it may be absent or rewritten later only on save)
    // Since we only quarantined on load, original path should not exist unless save() called
    expect(fs.existsSync(storePath)).toBe(false);

    // save should create a fresh valid store
    store.setPreferences(store.getPreferences());
    expect(fs.existsSync(storePath)).toBe(true);
    const rewritten = JSON.parse(fs.readFileSync(storePath, 'utf-8'));
    expect(rewritten.version).toBe(1);
  });

  it('persists proxy snapshot fields', () => {
    const store = new VeyraStore(dir);
    store.setProxySnapshot({ proxyEnable: 1, proxyServer: '127.0.0.1:10809', autoConfigUrl: null, capturedAt: '2026-01-01T00:00:00Z' } as any);
    store.setProxyAppliedByVeyra(true);
    const store2 = new VeyraStore(dir);
    const data = store2.getData();
    expect(data.proxyAppliedByVeyra).toBe(true);
    expect(data.proxySnapshot?.proxyServer).toBe('127.0.0.1:10809');
  });

  it('auto-repairs ZZ or missing countryCode from server name on load without modifying healthy entries', () => {
    const storePath = path.join(dir, 'veyra-store.json');
    const rawPayload = JSON.stringify(
      {
        version: 1,
        servers: [
          {
            id: 'srv-de',
            name: '🇩🇪 DE Tunnel2',
            countryCode: 'ZZ',
            city: '',
            protocol: 'VLESS',
            latencyMs: 42,
            isHealthy: true,
            rawLink: 'vless://11111111-1111-4111-8111-111111111111@de.example.net:443#DE',
            host: 'de.example.net',
            port: 443,
            origin: 'MANUAL',
          },
          {
            id: 'srv-se',
            name: 'Custom Node',
            countryCode: 'SE',
            city: '',
            protocol: 'VLESS',
            latencyMs: 55,
            isHealthy: true,
            rawLink: 'vless://22222222-2222-4222-8222-222222222222@se.example.net:443#SE',
            host: 'se.example.net',
            port: 443,
            origin: 'MANUAL',
          },
        ],
        subscriptions: [],
        activeServerId: 'srv-de',
      },
      null,
      2,
    );
    fs.writeFileSync(storePath, rawPayload, 'utf-8');

    const store = new VeyraStore(dir);
    const servers = store.getServers();
    expect(servers[0].countryCode).toBe('DE');
    expect(servers[0].name).toBe('🇩🇪 DE Tunnel2');
    expect(servers[0].latencyMs).toBe(42);
    expect(servers[1].countryCode).toBe('SE');
    expect(fs.readFileSync(storePath, 'utf-8')).toBe(rawPayload);
  });

  it('repairs stale TUIC Xray-core unsupportedReason on load without altering healthy fields', () => {
    const storePath = path.join(dir, 'veyra-store.json');
    fs.writeFileSync(
      storePath,
      JSON.stringify({
        version: 1,
        servers: [
          {
            id: 'srv-tuic',
            name: 'TUIC-FI',
            countryCode: 'FI',
            city: '',
            protocol: 'TUIC',
            latencyMs: null,
            isHealthy: false,
            rawLink: 'tuic://11111111-1111-4111-8111-111111111111:pw@fi.example.net:443#TUIC-FI',
            host: 'fi.example.net',
            port: 443,
            unsupportedReason: 'TUIC is not supported by Xray-core.',
            origin: 'MANUAL',
          },
        ],
        subscriptions: [],
      }),
      'utf-8',
    );

    const store = new VeyraStore(dir);
    const tuic = store.getServers()[0];
    expect(tuic.unsupportedReason).toBeNull();
    expect(tuic.isHealthy).toBe(true);
  });
});
