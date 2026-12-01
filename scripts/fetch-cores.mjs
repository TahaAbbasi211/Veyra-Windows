import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const binDir = path.join(root, 'resources/bin');

const WINTUN_0_14_1_AMD64_SHA256 =
  'e5da8447dc2c320edc0fc52fa01885c103de8c118481f683643cacc3220dafce';

function sha256Buffer(data) {
  return crypto.createHash('sha256').update(data).digest('hex').toLowerCase();
}

function extractExpectedSha256(asset, dgstText) {
  const rawDigest = asset?.digest?.trim();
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

function assertSha256(data, expectedHex, label) {
  const expected = expectedHex.trim().toLowerCase();
  const actual = sha256Buffer(data);
  if (actual !== expected) {
    throw new Error(`SHA-256 verification failed for ${label}: expected ${expected}, got ${actual}`);
  }
}

async function fetchBuffer(url, timeoutMs = 120000) {
  console.log(`Downloading ${url} ...`);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Veyra-Windows-Builder/1.0' },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  return Buffer.from(await res.arrayBuffer());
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
  const headers = {
    'User-Agent': 'Veyra-Windows-Builder/1.0',
    Accept: 'application/vnd.github+json',
  };
  const ghToken = process.env.GITHUB_TOKEN?.trim();
  if (ghToken) {
    headers.Authorization = `Bearer ${ghToken}`;
  }
  const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers,
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${repo}`);
  return res.json();
}

async function main() {
  fs.mkdirSync(binDir, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'veyra-cores-'));
  const stagedDir = path.join(tmpDir, 'staged');
  fs.mkdirSync(stagedDir, { recursive: true });

  try {
    // 1. Xray-core + geoip.dat + geosite.dat
    const xrayRelease = await fetchGitHubRelease('XTLS/Xray-core');
    const xrayAsset = xrayRelease.assets.find((a) => a.name === 'Xray-windows-64.zip');
    const xrayDgstAsset = xrayRelease.assets.find((a) => a.name === 'Xray-windows-64.zip.dgst');
    if (!xrayAsset) throw new Error('Xray-windows-64.zip not found in latest release');

    let xrayExpected = extractExpectedSha256(xrayAsset);
    if (!xrayExpected && xrayDgstAsset) {
      const dgstBuf = await fetchBuffer(xrayDgstAsset.browser_download_url, 30000);
      xrayExpected = extractExpectedSha256(xrayAsset, dgstBuf.toString('utf-8'));
    }
    if (!xrayExpected) throw new Error('Missing SHA-256 checksum for Xray-windows-64.zip');

    const xrayBuf = await fetchBuffer(xrayAsset.browser_download_url, 120000);
    assertSha256(xrayBuf, xrayExpected, 'Xray-windows-64.zip');
    const xrayZip = path.join(tmpDir, 'xray.zip');
    fs.writeFileSync(xrayZip, xrayBuf);
    console.log(`Verified ${(xrayBuf.length / (1024 * 1024)).toFixed(2)} MB -> xray.zip`);

    const xrayExtract = path.join(tmpDir, 'xray');
    expandZip(xrayZip, xrayExtract);
    for (const file of ['xray.exe', 'geoip.dat', 'geosite.dat']) {
      const src = findFileRecursive(xrayExtract, file);
      if (!src) throw new Error(`${file} not found inside Xray-windows-64.zip`);
      fs.copyFileSync(src, path.join(stagedDir, file));
    }

    // 2. sing-box
    const sbRelease = await fetchGitHubRelease('SagerNet/sing-box');
    const sbAsset = sbRelease.assets.find(
      (a) => a.name.endsWith('-windows-amd64.zip') && !a.name.includes('legacy'),
    );
    if (!sbAsset) throw new Error('sing-box windows-amd64.zip not found in latest release');
    const sbExpected = extractExpectedSha256(sbAsset);
    if (!sbExpected) throw new Error(`Missing SHA-256 checksum for ${sbAsset.name}`);

    const sbBuf = await fetchBuffer(sbAsset.browser_download_url, 120000);
    assertSha256(sbBuf, sbExpected, sbAsset.name);
    const sbZip = path.join(tmpDir, 'sing-box.zip');
    fs.writeFileSync(sbZip, sbBuf);
    console.log(`Verified ${(sbBuf.length / (1024 * 1024)).toFixed(2)} MB -> sing-box.zip`);

    const sbExtract = path.join(tmpDir, 'sing-box');
    expandZip(sbZip, sbExtract);
    const sbExe = findFileRecursive(sbExtract, 'sing-box.exe');
    if (!sbExe) throw new Error('sing-box.exe not found inside archive');
    fs.copyFileSync(sbExe, path.join(stagedDir, 'sing-box.exe'));

    // 3. Wintun
    const wintunBuf = await fetchBuffer('https://www.wintun.net/builds/wintun-0.14.1.zip', 60000);
    const wintunZip = path.join(tmpDir, 'wintun.zip');
    fs.writeFileSync(wintunZip, wintunBuf);
    const wintunExtract = path.join(tmpDir, 'wintun');
    expandZip(wintunZip, wintunExtract);
    const wintunDll = path.join(wintunExtract, 'wintun/bin/amd64/wintun.dll');
    if (!fs.existsSync(wintunDll)) throw new Error('wintun/bin/amd64/wintun.dll missing');
    assertSha256(fs.readFileSync(wintunDll), WINTUN_0_14_1_AMD64_SHA256, 'wintun.dll');
    fs.copyFileSync(wintunDll, path.join(stagedDir, 'wintun.dll'));

    const requiredFiles = ['xray.exe', 'geoip.dat', 'geosite.dat', 'sing-box.exe', 'wintun.dll'];
    for (const file of requiredFiles) {
      const stagedPath = path.join(stagedDir, file);
      if (!fs.existsSync(stagedPath) || fs.statSync(stagedPath).size === 0) {
        throw new Error(`Staged binary missing or empty: ${file}`);
      }
    }
    for (const file of requiredFiles) {
      fs.copyFileSync(path.join(stagedDir, file), path.join(binDir, file));
    }

    const versions = {
      xray: xrayRelease.tag_name,
      singBox: sbRelease.tag_name,
      wintun: '0.14.1',
      geoDataUpdatedAt: new Date().toISOString(),
    };
    const versionsTmp = path.join(binDir, 'versions.json.tmp');
    fs.writeFileSync(versionsTmp, JSON.stringify(versions, null, 2));
    fs.renameSync(versionsTmp, path.join(binDir, 'versions.json'));
    console.log('Core binaries verified and fetched successfully:', versions);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
