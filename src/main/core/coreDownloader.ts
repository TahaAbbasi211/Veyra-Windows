import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import type { CoreDownloadProgress, CoreVersions } from '@shared/types';

export const WINTUN_0_14_1_AMD64_SHA256 =
  'e5da8447dc2c320edc0fc52fa01885c103de8c118481f683643cacc3220dafce';

interface GitHubAsset {
  name: string;
  browser_download_url: string;
  digest?: string | null;
}

interface GitHubRelease {
  tag_name: string;
  assets: GitHubAsset[];
}

export function sha256Buffer(data: Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex').toLowerCase();
}

/**
 * Extracts a lowercase 64-char SHA-256 digest from a GitHub release asset's
 * `digest` field (`sha256:<hex>`) or an optional `.dgst` sidecar text.
 */
export function extractExpectedSha256(
  asset: { digest?: string | null },
  dgstText?: string | null,
): string | null {
  const rawDigest = asset.digest?.trim();
  if (rawDigest) {
    const match = /^sha256:([a-fA-F0-9]{64})$/.exec(rawDigest);
    if (match) return match[1].toLowerCase();
  }
  if (dgstText) {
    const lineMatch = /^\s*SHA2?-?256\s*=\s*([a-fA-F0-9]{64})\s*$/im.exec(dgstText);
    if (lineMatch) return lineMatch[1].toLowerCase();
  }
  return null;
}

export function assertSha256(data: Buffer, expectedHex: string, label: string): void {
  const expected = expectedHex.trim().toLowerCase();
  const actual = sha256Buffer(data);
  if (actual !== expected) {
    throw new Error(`SHA-256 verification failed for ${label}: expected ${expected}, got ${actual}.`);
  }
}

async function fetchBufferWithCheck(url: string, timeoutMs: number): Promise<Buffer> {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Veyra-Windows/1.0' },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

function expandZip(zipPath: string, extractDir: string): Promise<void> {
  fs.mkdirSync(extractDir, { recursive: true });
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
      ],
      { windowsHide: true, timeout: 60000 },
      (err, _stdout, stderr) => {
        if (err) reject(new Error(stderr || err.message));
        else resolve();
      },
    );
  });
}

function findFileRecursive(dir: string, fileName: string): string | null {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findFileRecursive(full, fileName);
      if (found) return found;
    } else if (entry.name.toLowerCase() === fileName.toLowerCase()) {
      return full;
    }
  }
  return null;
}

export function getInstalledCoreVersions(binDir: string): CoreVersions {
  let manifest: Partial<CoreVersions> = {};
  const manifestPath = path.join(binDir, 'versions.json');
  if (fs.existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    } catch {
      // ignore
    }
  }
  const hasXray = fs.existsSync(path.join(binDir, 'xray.exe'));
  const hasSingBox = fs.existsSync(path.join(binDir, 'sing-box.exe'));
  const hasWintun = fs.existsSync(path.join(binDir, 'wintun.dll'));
  return {
    xray: hasXray ? manifest.xray ?? 'installed' : null,
    singBox: hasSingBox ? manifest.singBox ?? 'installed' : null,
    wintun: hasWintun ? manifest.wintun ?? '0.14.1' : null,
    geoipPresent: fs.existsSync(path.join(binDir, 'geoip.dat')),
    geositePresent: fs.existsSync(path.join(binDir, 'geosite.dat')),
    binDir,
    latest: null,
  };
}

export async function checkLatestCoreReleases(): Promise<{ xray: string; singBox: string }> {
  const [xrRes, sbRes] = await Promise.all([
    fetch('https://api.github.com/repos/XTLS/Xray-core/releases/latest', {
      headers: { 'User-Agent': 'Veyra-Windows/1.0', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(30000),
    }),
    fetch('https://api.github.com/repos/SagerNet/sing-box/releases/latest', {
      headers: { 'User-Agent': 'Veyra-Windows/1.0', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(30000),
    }),
  ]);
  if (!xrRes.ok || !sbRes.ok) throw new Error('Failed to check GitHub releases.');
  const xr = (await xrRes.json()) as { tag_name: string };
  const sb = (await sbRes.json()) as { tag_name: string };
  return { xray: xr.tag_name, singBox: sb.tag_name };
}

export async function downloadAndInstallCores(
  targetBinDir: string,
  onProgress: (p: CoreDownloadProgress) => void,
): Promise<CoreVersions> {
  fs.mkdirSync(targetBinDir, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'veyra-dl-'));
  const stagedDir = path.join(tmpDir, 'staged');
  fs.mkdirSync(stagedDir, { recursive: true });

  try {
    onProgress({ stage: 'Checking latest Xray-core & sing-box releases…', percent: 5, done: false });
    const [xrRes, sbRes] = await Promise.all([
      fetch('https://api.github.com/repos/XTLS/Xray-core/releases/latest', {
        headers: { 'User-Agent': 'Veyra-Windows/1.0', Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(30000),
      }),
      fetch('https://api.github.com/repos/SagerNet/sing-box/releases/latest', {
        headers: { 'User-Agent': 'Veyra-Windows/1.0', Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(30000),
      }),
    ]);
    if (!xrRes.ok || !sbRes.ok) throw new Error('GitHub API request failed.');
    const xrJson = (await xrRes.json()) as GitHubRelease;
    const sbJson = (await sbRes.json()) as GitHubRelease;

    const xrAsset = xrJson.assets.find((a) => a.name === 'Xray-windows-64.zip');
    const xrDgstAsset = xrJson.assets.find((a) => a.name === 'Xray-windows-64.zip.dgst');
    const sbAsset = sbJson.assets.find(
      (a) => a.name.endsWith('-windows-amd64.zip') && !a.name.includes('legacy'),
    );
    if (!xrAsset || !sbAsset) throw new Error('Expected Windows x64 archive missing from release.');

    let xrExpected = extractExpectedSha256(xrAsset);
    if (!xrExpected && xrDgstAsset) {
      const dgstBuf = await fetchBufferWithCheck(xrDgstAsset.browser_download_url, 30000);
      xrExpected = extractExpectedSha256(xrAsset, dgstBuf.toString('utf-8'));
    }
    if (!xrExpected) {
      throw new Error('Missing SHA-256 checksum for Xray-windows-64.zip.');
    }

    const sbExpected = extractExpectedSha256(sbAsset);
    if (!sbExpected) {
      throw new Error(`Missing SHA-256 checksum for ${sbAsset.name}.`);
    }

    onProgress({ stage: `Downloading Xray-core ${xrJson.tag_name}…`, percent: 25, done: false });
    const xrBuf = await fetchBufferWithCheck(xrAsset.browser_download_url, 120000);
    assertSha256(xrBuf, xrExpected, 'Xray-windows-64.zip');
    const xrZip = path.join(tmpDir, 'xray.zip');
    fs.writeFileSync(xrZip, xrBuf);
    await expandZip(xrZip, path.join(tmpDir, 'xray'));
    for (const f of ['xray.exe', 'geoip.dat', 'geosite.dat']) {
      const src = findFileRecursive(path.join(tmpDir, 'xray'), f);
      if (!src) throw new Error(`${f} missing inside Xray-windows-64.zip.`);
      fs.copyFileSync(src, path.join(stagedDir, f));
    }

    onProgress({ stage: `Downloading sing-box ${sbJson.tag_name}…`, percent: 60, done: false });
    const sbBuf = await fetchBufferWithCheck(sbAsset.browser_download_url, 120000);
    assertSha256(sbBuf, sbExpected, sbAsset.name);
    const sbZip = path.join(tmpDir, 'sing-box.zip');
    fs.writeFileSync(sbZip, sbBuf);
    await expandZip(sbZip, path.join(tmpDir, 'sb'));
    const sbExe = findFileRecursive(path.join(tmpDir, 'sb'), 'sing-box.exe');
    if (!sbExe) throw new Error('sing-box.exe missing inside sing-box archive.');
    fs.copyFileSync(sbExe, path.join(stagedDir, 'sing-box.exe'));

    onProgress({ stage: 'Downloading Wintun 0.14.1 driver…', percent: 85, done: false });
    const wtBuf = await fetchBufferWithCheck('https://www.wintun.net/builds/wintun-0.14.1.zip', 60000);
    const wtZip = path.join(tmpDir, 'wintun.zip');
    fs.writeFileSync(wtZip, wtBuf);
    await expandZip(wtZip, path.join(tmpDir, 'wt'));
    const wtDll = path.join(tmpDir, 'wt/wintun/bin/amd64/wintun.dll');
    if (!fs.existsSync(wtDll)) throw new Error('wintun.dll (amd64) missing inside Wintun archive.');
    assertSha256(fs.readFileSync(wtDll), WINTUN_0_14_1_AMD64_SHA256, 'wintun.dll');
    fs.copyFileSync(wtDll, path.join(stagedDir, 'wintun.dll'));

    const requiredFiles = ['xray.exe', 'geoip.dat', 'geosite.dat', 'sing-box.exe', 'wintun.dll'];
    for (const file of requiredFiles) {
      const stagedPath = path.join(stagedDir, file);
      if (!fs.existsSync(stagedPath) || fs.statSync(stagedPath).size === 0) {
        throw new Error(`Staged core file invalid: ${file}`);
      }
    }

    for (const file of requiredFiles) {
      fs.copyFileSync(path.join(stagedDir, file), path.join(targetBinDir, file));
    }

    const versionsTmpPath = path.join(targetBinDir, 'versions.json.tmp');
    fs.writeFileSync(
      versionsTmpPath,
      JSON.stringify(
        {
          xray: xrJson.tag_name,
          singBox: sbJson.tag_name,
          wintun: '0.14.1',
          geoDataUpdatedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
    fs.renameSync(versionsTmpPath, path.join(targetBinDir, 'versions.json'));

    onProgress({ stage: 'Cores & GeoIP updated.', percent: 100, done: true });
    return getInstalledCoreVersions(targetBinDir);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    onProgress({ stage: 'Download failed', percent: 0, done: true, error: msg });
    throw err;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
