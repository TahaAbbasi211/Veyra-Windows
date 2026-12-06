import { describe, it, expect } from 'vitest';
import { DEFAULT_PREFERENCES } from '@shared/types';
import { ProxyLinkParser } from '@shared/proxyLinkParser';
import {
  BACKUP_SCHEMA_VERSION,
  exportBackupPayload,
  parseBackupPayload,
} from '@shared/backupCodec';

describe('backupCodec', () => {
  it('exports preferences, servers, and subscriptions while excluding transient host fields', () => {
    const srv = ProxyLinkParser.toServer(ProxyLinkParser.parse('trojan://pw@de.example.net:443#DE')!, 'MANUAL');
    const jsonText = exportBackupPayload({
      preferences: DEFAULT_PREFERENCES,
      servers: [srv],
      subscriptions: [],
      activeServerId: srv.id,
      proxyAppliedByVeyra: true,
      proxySnapshot: { proxyEnable: 1 },
      windowBounds: { width: 1000, height: 700 },
    } as any);

    const raw = JSON.parse(jsonText) as Record<string, unknown>;
    expect(raw.veyraBackupVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(raw.proxyAppliedByVeyra).toBeUndefined();
    expect(raw.proxySnapshot).toBeUndefined();
    expect(raw.windowBounds).toBeUndefined();

    const restored = parseBackupPayload(jsonText);
    expect(restored.servers).toHaveLength(1);
    expect(restored.activeServerId).toBe(srv.id);
    expect(restored.preferences.inbounds.socksPort).toBe(DEFAULT_PREFERENCES.inbounds.socksPort);
  });

  it('rejects malformed or incompatible backup files', () => {
    expect(() => parseBackupPayload('not-json')).toThrow(/not valid JSON/i);
    expect(() => parseBackupPayload('{}')).toThrow(/version/i);
    expect(() =>
      parseBackupPayload(JSON.stringify({ veyraBackupVersion: 1, servers: [], subscriptions: [] })),
    ).toThrow(/preferences/i);
  });
});
