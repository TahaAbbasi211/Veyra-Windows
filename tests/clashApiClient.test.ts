import http from 'node:http';
import net from 'node:net';
import { describe, it, expect } from 'vitest';
import {
  closeAllClashConnections,
  closeClashConnection,
  fetchClashConnections,
  normalizeClashConnectionsPayload,
} from '../src/main/core/clashApiClient';

describe('clashApiClient', () => {
  it('normalizes Clash connections payload, extracts Windows process basename, and redacts secrets', () => {
    const normalized = normalizeClashConnectionsPayload({
      downloadTotal: 1048576,
      uploadTotal: 262144,
      connections: [
        {
          id: 'conn-1',
          upload: 1024,
          download: 8192,
          start: '2026-12-07T00:00:00Z',
          chains: ['proxy'],
          rule: 'Final',
          metadata: {
            network: 'TCP',
            host: 'api.example.com',
            destinationIP: '93.184.216.34',
            destinationPort: '443',
            processPath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          },
        },
        {
          id: 'conn-2',
          upload: 50,
          download: 100,
          chains: ['direct'],
          rule: 'vless://11111111-1111-4111-8111-111111111111@secret.example.com:443#Node',
          metadata: {
            network: 'udp',
            host: '',
            destinationIP: '1.1.1.1',
            destinationPort: '53',
            processPath: '',
          },
        },
      ],
    });

    expect(normalized.downloadTotal).toBe(1048576);
    expect(normalized.connections).toHaveLength(2);
    expect(normalized.connections[0].process).toBe('chrome.exe');
    expect(normalized.connections[0].host).toBe('api.example.com');
    expect(normalized.connections[1].host).toBe('1.1.1.1');
    expect(normalized.connections[1].rule).not.toContain('11111111-1111-4111-8111-111111111111');
  });

  it('fetches and closes connections against a local loopback Clash API mock', async () => {
    const deleted: string[] = [];
    const srv = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/connections') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            downloadTotal: 2048,
            uploadTotal: 512,
            connections: [
              {
                id: 'c-42',
                upload: 100,
                download: 200,
                chains: ['proxy'],
                rule: 'Default',
                metadata: { network: 'tcp', host: 'example.com', destinationPort: '443' },
              },
            ],
          }),
        );
        return;
      }
      if (req.method === 'DELETE' && req.url?.startsWith('/connections')) {
        deleted.push(req.url);
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const port = (srv.address() as net.AddressInfo).port;
    try {
      const snap = await fetchClashConnections(port);
      expect(snap.downloadTotal).toBe(2048);
      expect(snap.connections[0].id).toBe('c-42');

      await closeClashConnection(port, 'c-42');
      await closeAllClashConnections(port);
      expect(deleted).toEqual(['/connections/c-42', '/connections']);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });
});
