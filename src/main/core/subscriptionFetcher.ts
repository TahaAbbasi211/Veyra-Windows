import https from 'node:https';
import type { SubscriptionInfo } from '@shared/types';

export interface FetchResult {
  body: string;
  info: SubscriptionInfo | null;
}

const MAX_BYTES = 8 * 1024 * 1024;

export function parseSubscriptionUserInfo(
  userinfoHeader: string | null | undefined,
  profileTitle: string | null | undefined,
  updateIntervalHeader: string | null | undefined,
): SubscriptionInfo | null {
  const title = profileTitle?.trim().replace(/^"|"$/g, '') || null;
  const intervalNum = updateIntervalHeader ? Number(updateIntervalHeader.trim()) : NaN;
  const updateIntervalHours =
    Number.isFinite(intervalNum) && intervalNum > 0 ? Math.floor(intervalNum) : null;

  if (!userinfoHeader || !userinfoHeader.trim()) {
    return title || updateIntervalHours ? { title, uploadBytes: 0, downloadBytes: 0, totalBytes: 0, expiresAtMillis: null, updateIntervalHours } : null;
  }

  let uploadBytes = 0;
  let downloadBytes = 0;
  let totalBytes = 0;
  let expiresAtMillis: number | null = null;

  for (const part of userinfoHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim().toLowerCase();
    const val = Number(part.slice(eq + 1).trim());
    if (!Number.isFinite(val)) continue;
    if (key === 'upload') uploadBytes = val;
    else if (key === 'download') downloadBytes = val;
    else if (key === 'total') totalBytes = val;
    else if (key === 'expire' && val > 0) expiresAtMillis = val * 1000;
  }

  if (totalBytes > 0 || uploadBytes > 0 || downloadBytes > 0 || expiresAtMillis !== null || title || updateIntervalHours) {
    return {
      title,
      uploadBytes,
      downloadBytes,
      totalBytes,
      expiresAtMillis,
      updateIntervalHours,
    };
  }
  return null;
}

function validateHttpsUrl(rawUrl: string): URL {
  const value = rawUrl.trim();
  if (!value) throw new Error('Enter a subscription URL first.');
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('That is not a valid URL.');
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname) {
    throw new Error('The subscription URL must start with https://.');
  }
  return parsed;
}

function singleHttpsGet(url: URL): Promise<{
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: 'GET',
        timeout: 22000,
        headers: {
          'User-Agent': 'Veyra/1.0 (Windows)',
          Accept: 'text/plain, */*',
          'Accept-Encoding': 'identity',
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_BYTES) {
            req.destroy(new Error('The subscription is larger than 8 MB.'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf-8'),
          });
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error('The subscription server timed out. Try again.'));
    });
    req.on('error', (err) => {
      reject(err);
    });
    req.end();
  });
}

function headerStr(headers: Record<string, string | string[] | undefined>, key: string): string | null {
  const target = key.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      if (Array.isArray(v)) return v[0] ?? null;
      return v ?? null;
    }
  }
  return null;
}

export async function fetchSubscription(rawUrl: string): Promise<FetchResult> {
  let current = validateHttpsUrl(rawUrl);
  for (let i = 0; i < 5; i++) {
    const res = await singleHttpsGet(current);
    if (res.statusCode >= 300 && res.statusCode < 400) {
      const loc = headerStr(res.headers, 'location');
      if (!loc) throw new Error('The subscription server sent an incomplete redirect.');
      current = validateHttpsUrl(new URL(loc, current).toString());
      continue;
    }
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error(`The subscription server returned HTTP ${res.statusCode}.`);
    }
    if (!res.body.trim()) {
      throw new Error('The subscription response was empty.');
    }
    const info = parseSubscriptionUserInfo(
      headerStr(res.headers, 'subscription-userinfo'),
      headerStr(res.headers, 'profile-title'),
      headerStr(res.headers, 'profile-update-interval'),
    );
    return { body: res.body, info };
  }
  throw new Error('The subscription redirected too many times.');
}
