import http from 'node:http';
import path from 'node:path';
import { SecretRedactor } from '@shared/secretRedactor';
import type { ActiveConnectionInfo } from '@shared/types';

export interface ClashConnectionsSnapshot {
  downloadTotal: number;
  uploadTotal: number;
  connections: ActiveConnectionInfo[];
}

function clashRequest(
  port: number,
  method: 'GET' | 'DELETE',
  urlPath: string,
  timeoutMs = 2500,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: urlPath,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          if ((res.statusCode ?? 500) >= 400) {
            reject(new Error(`Clash API ${method} ${urlPath} failed with HTTP ${res.statusCode}`));
            return;
          }
          resolve(body);
        });
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Clash API ${method} ${urlPath} timed out`));
    });
    req.on('error', reject);
    req.end();
  });
}

function basenameSafe(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return '';
  return path.win32.basename(trimmed) || path.posix.basename(trimmed) || trimmed;
}

/**
 * Normalizes the JSON response from `GET /connections` on sing-box's Clash API.
 */
export function normalizeClashConnectionsPayload(raw: unknown): ClashConnectionsSnapshot {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { downloadTotal: 0, uploadTotal: 0, connections: [] };
  }
  const obj = raw as Record<string, unknown>;
  const downloadTotal = Math.max(0, Number(obj.downloadTotal ?? 0) || 0);
  const uploadTotal = Math.max(0, Number(obj.uploadTotal ?? 0) || 0);
  const list = Array.isArray(obj.connections) ? obj.connections : [];

  const connections: ActiveConnectionInfo[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const meta = (rec.metadata && typeof rec.metadata === 'object' ? rec.metadata : {}) as Record<string, unknown>;
    const host = SecretRedactor.redact(String(meta.host ?? '').trim());
    const destinationIp = String(meta.destinationIP ?? '').trim();
    const destinationPort = String(meta.destinationPort ?? '').trim();
    const processRaw = String(meta.processPath ?? meta.process ?? '').trim();
    const chains = Array.isArray(rec.chains) ? rec.chains.map((c) => String(c)) : [];

    connections.push({
      id: String(rec.id ?? ''),
      host: host || destinationIp || 'unknown',
      destinationIp,
      destinationPort,
      network: String(meta.network ?? 'tcp').toLowerCase(),
      process: basenameSafe(processRaw),
      chains,
      rule: SecretRedactor.redact(String(rec.rule ?? '')),
      uploadBytes: Math.max(0, Number(rec.upload ?? 0) || 0),
      downloadBytes: Math.max(0, Number(rec.download ?? 0) || 0),
      start: String(rec.start ?? ''),
    });
  }

  return { downloadTotal, uploadTotal, connections };
}

export async function fetchClashConnections(port: number, timeoutMs = 2500): Promise<ClashConnectionsSnapshot> {
  const raw = await clashRequest(port, 'GET', '/connections', timeoutMs);
  if (!raw.trim()) return { downloadTotal: 0, uploadTotal: 0, connections: [] };
  return normalizeClashConnectionsPayload(JSON.parse(raw));
}

export async function closeClashConnection(port: number, id: string): Promise<void> {
  if (!id.trim()) return;
  await clashRequest(port, 'DELETE', `/connections/${encodeURIComponent(id)}`);
}

export async function closeAllClashConnections(port: number): Promise<void> {
  await clashRequest(port, 'DELETE', '/connections');
}
