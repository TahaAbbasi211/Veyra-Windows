import fs from 'node:fs';
import path from 'node:path';
import type { AppUpdateInfo, AppUpdateProgress } from '@shared/types';
import { assertSha256, sha256Buffer } from './coreDownloader';

const VEYRA_RELEASES_API = 'https://api.github.com/repos/TahaAbbasi211/Veyra-Windows/releases?per_page=10';

export interface GitHubReleaseItem {
  tag_name: string;
  html_url: string;
  body?: string | null;
  draft?: boolean;
  prerelease?: boolean;
  assets?: Array<{
    name: string;
    browser_download_url: string;
  }>;
}

function parseSemverParts(raw: string): { core: [number, number, number]; pre: string } {
  const cleaned = raw.trim().replace(/^v/i, '');
  const dashIdx = cleaned.indexOf('-');
  const coreStr = dashIdx >= 0 ? cleaned.slice(0, dashIdx) : cleaned;
  const pre = dashIdx >= 0 ? cleaned.slice(dashIdx + 1) : '';
  const nums = coreStr.split('.').map((p) => {
    const n = Number(p.replace(/\D/g, ''));
    return Number.isFinite(n) ? n : 0;
  });
  return {
    core: [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0],
    pre,
  };
}

/**
 * Compares two semver strings (e.g. `v0.2.0` vs `0.1.4`).
 * Returns `1` if `a > b`, `-1` if `a < b`, or `0` if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  for (let i = 0; i < 3; i++) {
    if (pa.core[i] > pb.core[i]) return 1;
    if (pa.core[i] < pb.core[i]) return -1;
  }
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  if (pa.pre && pb.pre) return pa.pre.localeCompare(pb.pre);
  return 0;
}

/**
 * Parses a standard `SHA256SUMS.txt` manifest (`<64-hex>  <filename>`) into a
 * `filename -> lowercase sha256` lookup map.
 */
export function parseSha256Sums(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([a-fA-F0-9]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (!match) continue;
    const hash = match[1].toLowerCase();
    const name = path.basename(match[2].trim());
    if (name) map.set(name, hash);
  }
  return map;
}

/**
 * Selects the newest non-draft GitHub release and resolves the matching installer
 * asset (`-portable.exe` vs `-setup.exe`) plus `SHA256SUMS.txt`.
 */
export function selectUpdateFromReleases(
  releases: GitHubReleaseItem[],
  currentVersion: string,
  isPortable: boolean,
): AppUpdateInfo {
  const valid = releases
    .filter((r) => !r.draft && Boolean(r.tag_name))
    .sort((a, b) => compareSemver(b.tag_name, a.tag_name));

  const latest = valid[0];
  if (!latest) {
    return {
      currentVersion,
      latestVersion: currentVersion,
      hasUpdate: false,
      releaseUrl: 'https://github.com/TahaAbbasi211/Veyra-Windows/releases',
      assetName: null,
      assetUrl: null,
      sumsUrl: null,
      notes: '',
      prerelease: false,
    };
  }

  const latestVersion = latest.tag_name.replace(/^v/i, '');
  const assets = latest.assets ?? [];
  const preferredSuffix = isPortable ? '-portable.exe' : '-setup.exe';
  const fallbackSuffix = isPortable ? '-setup.exe' : '-portable.exe';
  const targetAsset =
    assets.find((a) => a.name.toLowerCase().endsWith(preferredSuffix)) ??
    assets.find((a) => a.name.toLowerCase().endsWith(fallbackSuffix)) ??
    null;
  const sumsAsset = assets.find((a) => a.name.toUpperCase() === 'SHA256SUMS.TXT') ?? null;

  return {
    currentVersion,
    latestVersion,
    hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
    releaseUrl: latest.html_url,
    assetName: targetAsset?.name ?? null,
    assetUrl: targetAsset?.browser_download_url ?? null,
    sumsUrl: sumsAsset?.browser_download_url ?? null,
    notes: (latest.body ?? '').trim(),
    prerelease: Boolean(latest.prerelease),
  };
}

export async function checkAppUpdate(currentVersion: string, isPortable: boolean): Promise<AppUpdateInfo> {
  const res = await fetch(VEYRA_RELEASES_API, {
    headers: { 'User-Agent': 'Veyra-Windows/1.0', Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) {
    throw new Error(`Failed to check Veyra updates (HTTP ${res.status}).`);
  }
  const releases = (await res.json()) as GitHubReleaseItem[];
  return selectUpdateFromReleases(releases, currentVersion, isPortable);
}

export async function downloadVerifiedAppUpdate(
  update: AppUpdateInfo,
  destDir: string,
  onProgress: (p: AppUpdateProgress) => void,
): Promise<{ filePath: string; sha256: string }> {
  if (!update.assetUrl || !update.assetName || !update.sumsUrl) {
    throw new Error('This release is missing a verified installer or SHA256SUMS.txt.');
  }

  const safeName = path.basename(update.assetName);
  fs.mkdirSync(destDir, { recursive: true });
  const targetPath = path.join(destDir, safeName);
  const tmpPath = `${targetPath}.tmp`;

  try {
    onProgress({ stage: 'Downloading SHA256SUMS.txt…', percent: 10, done: false });
    const sumsRes = await fetch(update.sumsUrl, {
      headers: { 'User-Agent': 'Veyra-Windows/1.0' },
      redirect: 'follow',
      signal: AbortSignal.timeout(30000),
    });
    if (!sumsRes.ok) {
      throw new Error(`Failed to fetch SHA256SUMS.txt (HTTP ${sumsRes.status}).`);
    }
    const sumsText = await sumsRes.text();
    const expectedHash = parseSha256Sums(sumsText).get(safeName);
    if (!expectedHash) {
      throw new Error(`SHA256SUMS.txt does not contain an entry for ${safeName}.`);
    }

    onProgress({ stage: `Downloading ${safeName}…`, percent: 25, done: false });
    const binRes = await fetch(update.assetUrl, {
      headers: { 'User-Agent': 'Veyra-Windows/1.0' },
      redirect: 'follow',
      signal: AbortSignal.timeout(180000),
    });
    if (!binRes.ok) {
      throw new Error(`Failed to download ${safeName} (HTTP ${binRes.status}).`);
    }

    const totalLen = Number(binRes.headers.get('content-length') ?? 0) || 0;
    const chunks: Buffer[] = [];
    let received = 0;

    if (binRes.body) {
      const reader = binRes.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          const buf = Buffer.from(value);
          chunks.push(buf);
          received += buf.length;
          if (totalLen > 0) {
            const pct = Math.min(92, 25 + Math.round((received / totalLen) * 67));
            onProgress({ stage: `Downloading ${safeName}…`, percent: pct, done: false });
          }
        }
      }
    } else {
      chunks.push(Buffer.from(await binRes.arrayBuffer()));
    }

    const fileBuf = Buffer.concat(chunks);
    onProgress({ stage: 'Verifying SHA-256 signature…', percent: 95, done: false });
    assertSha256(fileBuf, expectedHash, safeName);

    fs.writeFileSync(tmpPath, fileBuf);
    fs.renameSync(tmpPath, targetPath);
    const actualSha = sha256Buffer(fileBuf);
    onProgress({ stage: 'Update verified and ready.', percent: 100, done: true, filePath: targetPath });
    return { filePath: targetPath, sha256: actualSha };
  } catch (err) {
    fs.rmSync(tmpPath, { force: true });
    const msg = err instanceof Error ? err.message : String(err);
    onProgress({ stage: 'Update download failed', percent: 0, done: true, error: msg });
    throw err;
  }
}
