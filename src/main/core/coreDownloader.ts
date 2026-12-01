import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import type { CoreDownloadProgress, CoreVersions } from '@shared/types';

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
    }),
    fetch('https://api.github.com/repos/SagerNet/sing-box/releases/latest', {
      headers: { 'User-Agent': 'Veyra-Windows/1.0', Accept: 'application/vnd.github+json' },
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

  try {
    onProgress({ stage: 'Checking latest Xray-core & sing-box releases…', percent: 5, done: false });
    const [xrRes, sbRes] = await Promise.all([
      fetch('https://api.github.com/repos/XTLS/Xray-core/releases/latest', {
        headers: { 'User-Agent': 'Veyra-Windows/1.0', Accept: 'application/vnd.github+json' },
      }),
      fetch('https://api.github.com/repos/SagerNet/sing-box/releases/latest', {
        headers: { 'User-Agent': 'Veyra-Windows/1.0', Accept: 'application/vnd.github+json' },
      }),
    ]);
    if (!xrRes.ok || !sbRes.ok) throw new Error('GitHub API request failed.');
    const xrJson = (await xrRes.json()) as { tag_name: string; assets: { name: string; browser_download_url: string }[] };
    const sbJson = (await sbRes.json()) as { tag_name: string; assets: { name: string; browser_download_url: string }[] };

    const xrAsset = xrJson.assets.find((a) => a.name === 'Xray-windows-64.zip');
    const sbAsset = sbJson.assets.find(
      (a) => a.name.endsWith('-windows-amd64.zip') && !a.name.includes('legacy'),
    );
    if (!xrAsset || !sbAsset) throw new Error('Expected Windows x64 archive missing from release.');

    onProgress({ stage: `Downloading Xray-core ${xrJson.tag_name}…`, percent: 25, done: false });
    const xrZip = path.join(tmpDir, 'xray.zip');
    fs.writeFileSync(xrZip, Buffer.from(await (await fetch(xrAsset.browser_download_url)).arrayBuffer()));
    await expandZip(xrZip, path.join(tmpDir, 'xray'));
    for (const f of ['xray.exe', 'geoip.dat', 'geosite.dat']) {
      const src = findFileRecursive(path.join(tmpDir, 'xray'), f);
      if (src) fs.copyFileSync(src, path.join(targetBinDir, f));
    }

    onProgress({ stage: `Downloading sing-box ${sbJson.tag_name}…`, percent: 60, done: false });
    const sbZip = path.join(tmpDir, 'sing-box.zip');
    fs.writeFileSync(sbZip, Buffer.from(await (await fetch(sbAsset.browser_download_url)).arrayBuffer()));
    await expandZip(sbZip, path.join(tmpDir, 'sb'));
    const sbExe = findFileRecursive(path.join(tmpDir, 'sb'), 'sing-box.exe');
    if (sbExe) fs.copyFileSync(sbExe, path.join(targetBinDir, 'sing-box.exe'));

    onProgress({ stage: 'Downloading Wintun 0.14.1 driver…', percent: 85, done: false });
    const wtZip = path.join(tmpDir, 'wintun.zip');
    fs.writeFileSync(
      wtZip,
      Buffer.from(await (await fetch('https://www.wintun.net/builds/wintun-0.14.1.zip')).arrayBuffer()),
    );
    await expandZip(wtZip, path.join(tmpDir, 'wt'));
    const wtDll = path.join(tmpDir, 'wt/wintun/bin/amd64/wintun.dll');
    if (fs.existsSync(wtDll)) fs.copyFileSync(wtDll, path.join(targetBinDir, 'wintun.dll'));

    fs.writeFileSync(
      path.join(targetBinDir, 'versions.json'),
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
