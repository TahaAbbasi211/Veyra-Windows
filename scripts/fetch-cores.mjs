import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const binDir = path.join(root, 'resources/bin');

async function downloadFile(url, destPath) {
  console.log(`Downloading ${url} ...`);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Veyra-Windows-Builder/1.0' },
    redirect: 'follow',
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buf);
  console.log(`Saved ${(buf.length / (1024 * 1024)).toFixed(2)} MB -> ${path.basename(destPath)}`);
}

function expandZip(zipPath, extractDir) {
  fs.mkdirSync(extractDir, { recursive: true });
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
    ],
    { stdio: 'inherit', windowsHide: true },
  );
}

function findFileRecursive(dir, fileName) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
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

async function fetchGitHubRelease(repo) {
  const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: {
      'User-Agent': 'Veyra-Windows-Builder/1.0',
      Accept: 'application/vnd.github+json',
    },
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${repo}`);
  return res.json();
}

async function main() {
  fs.mkdirSync(binDir, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'veyra-cores-'));

  try {
    // 1. Xray-core + geoip.dat + geosite.dat
    const xrayRelease = await fetchGitHubRelease('XTLS/Xray-core');
    const xrayAsset = xrayRelease.assets.find((a) => a.name === 'Xray-windows-64.zip');
    if (!xrayAsset) throw new Error('Xray-windows-64.zip not found in latest release');
    const xrayZip = path.join(tmpDir, 'xray.zip');
    const xrayExtract = path.join(tmpDir, 'xray');
    await downloadFile(xrayAsset.browser_download_url, xrayZip);
    expandZip(xrayZip, xrayExtract);

    for (const file of ['xray.exe', 'geoip.dat', 'geosite.dat']) {
      const src = findFileRecursive(xrayExtract, file);
      if (!src) throw new Error(`${file} not found inside Xray-windows-64.zip`);
      fs.copyFileSync(src, path.join(binDir, file));
    }

    // 2. sing-box
    const sbRelease = await fetchGitHubRelease('SagerNet/sing-box');
    const sbAsset = sbRelease.assets.find(
      (a) => a.name.endsWith('-windows-amd64.zip') && !a.name.includes('legacy'),
    );
    if (!sbAsset) throw new Error('sing-box windows-amd64.zip not found in latest release');
    const sbZip = path.join(tmpDir, 'sing-box.zip');
    const sbExtract = path.join(tmpDir, 'sing-box');
    await downloadFile(sbAsset.browser_download_url, sbZip);
    expandZip(sbZip, sbExtract);

    const sbExe = findFileRecursive(sbExtract, 'sing-box.exe');
    if (!sbExe) throw new Error('sing-box.exe not found inside archive');
    fs.copyFileSync(sbExe, path.join(binDir, 'sing-box.exe'));

    // 3. Wintun
    const wintunZip = path.join(tmpDir, 'wintun.zip');
    const wintunExtract = path.join(tmpDir, 'wintun');
    await downloadFile('https://www.wintun.net/builds/wintun-0.14.1.zip', wintunZip);
    expandZip(wintunZip, wintunExtract);
    const wintunDll = path.join(wintunExtract, 'wintun/bin/amd64/wintun.dll');
    if (!fs.existsSync(wintunDll)) throw new Error('wintun/bin/amd64/wintun.dll missing');
    fs.copyFileSync(wintunDll, path.join(binDir, 'wintun.dll'));

    const versions = {
      xray: xrayRelease.tag_name,
      singBox: sbRelease.tag_name,
      wintun: '0.14.1',
      geoDataUpdatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(binDir, 'versions.json'), JSON.stringify(versions, null, 2));
    console.log('Core binaries fetched successfully:', versions);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
