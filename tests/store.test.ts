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
});
