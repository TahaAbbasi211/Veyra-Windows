import type { AppPreferences, Server, SubscriptionGroup } from './types';

export const BACKUP_SCHEMA_VERSION = 1;

export interface VeyraBackupFile {
  veyraBackupVersion: number;
  exportedAt: string;
  preferences: AppPreferences;
  servers: Server[];
  subscriptions: SubscriptionGroup[];
  activeServerId: string | null;
}

/**
 * Serializes user configuration (preferences, servers, subscriptions, active selection)
 * into a portable backup document, intentionally excluding transient host-local state
 * (`proxySnapshot`, `proxyAppliedByVeyra`, and `windowBounds`).
 */
export function exportBackupPayload(data: {
  preferences: AppPreferences;
  servers: Server[];
  subscriptions: SubscriptionGroup[];
  activeServerId: string | null;
}): string {
  const payload: VeyraBackupFile = {
    veyraBackupVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    preferences: data.preferences,
    servers: data.servers,
    subscriptions: data.subscriptions,
    activeServerId: data.activeServerId,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Validates and parses a Veyra backup JSON payload before applying it to `VeyraStore`.
 */
export function parseBackupPayload(rawText: string): VeyraBackupFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Backup root must be a JSON object.');
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.veyraBackupVersion !== BACKUP_SCHEMA_VERSION) {
    throw new Error('Unsupported or missing Veyra backup version.');
  }
  if (!obj.preferences || typeof obj.preferences !== 'object' || Array.isArray(obj.preferences)) {
    throw new Error('Backup file is missing a valid preferences object.');
  }
  if (!Array.isArray(obj.servers)) {
    throw new Error('Backup file is missing the servers list.');
  }
  if (!Array.isArray(obj.subscriptions)) {
    throw new Error('Backup file is missing the subscriptions list.');
  }

  return {
    veyraBackupVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    preferences: obj.preferences as AppPreferences,
    servers: obj.servers as Server[],
    subscriptions: obj.subscriptions as SubscriptionGroup[],
    activeServerId: typeof obj.activeServerId === 'string' ? obj.activeServerId : null,
  };
}
