import { execFile } from 'node:child_process';
import type { WindowsProcessInfo } from '@shared/types';

const SYSTEM_NOISE = new Set([
  'svchost.exe',
  'conhost.exe',
  'csrss.exe',
  'smss.exe',
  'wininit.exe',
  'services.exe',
  'lsass.exe',
  'dwm.exe',
  'fontdrvhost.exe',
  'sihost.exe',
  'taskhostw.exe',
  'ctfmon.exe',
  'runtimebroker.exe',
  'backgroundtaskhost.exe',
  'shellexperiencehost.exe',
  'searchhost.exe',
  'startmenuexperiencehost.exe',
  'dllhost.exe',
  'audiodg.exe',
  'spoolsv.exe',
  'winlogon.exe',
  'xray.exe',
  'sing-box.exe',
  'veyra.exe',
]);

export function listWindowsApps(): Promise<WindowsProcessInfo[]> {
  return new Promise((resolve) => {
    const ps = `
$items = @()
Get-Process | Where-Object { $_.Path } | ForEach-Object {
  $p = $_.Path
  $fn = [System.IO.Path]::GetFileName($p)
  $desc = $_.Description
  if (-not $desc) { $desc = $_.ProcessName }
  $items += [PSCustomObject]@{ name = $fn; displayName = $desc; path = $p; running = $true }
}
$items | Sort-Object name -Unique | ConvertTo-Json -Compress
`;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', ps],
      { windowsHide: true, timeout: 8000, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout.trim()) {
          resolve(getCommonWindowsBrowsers());
          return;
        }
        try {
          const raw = JSON.parse(stdout);
          const list = Array.isArray(raw) ? raw : [raw];
          const map = new Map<string, WindowsProcessInfo>();
          for (const entry of list) {
            const name = String(entry?.name ?? '').trim();
            if (!name || SYSTEM_NOISE.has(name.toLowerCase())) continue;
            const key = name.toLowerCase();
            if (!map.has(key)) {
              map.set(key, {
                name,
                displayName: String(entry?.displayName || name).trim(),
                path: String(entry?.path || '').trim(),
                running: true,
              });
            }
          }
          for (const common of getCommonWindowsBrowsers()) {
            const key = common.name.toLowerCase();
            if (!map.has(key)) map.set(key, common);
          }
          resolve(
            Array.from(map.values()).sort((a, b) => {
              if (a.running !== b.running) return a.running ? -1 : 1;
              return a.displayName.localeCompare(b.displayName);
            }),
          );
        } catch {
          resolve(getCommonWindowsBrowsers());
        }
      },
    );
  });
}

function getCommonWindowsBrowsers(): WindowsProcessInfo[] {
  return [
    { name: 'chrome.exe', displayName: 'Google Chrome', path: '', running: false },
    { name: 'msedge.exe', displayName: 'Microsoft Edge', path: '', running: false },
    { name: 'firefox.exe', displayName: 'Mozilla Firefox', path: '', running: false },
    { name: 'brave.exe', displayName: 'Brave Browser', path: '', running: false },
    { name: 'Telegram.exe', displayName: 'Telegram Desktop', path: '', running: false },
    { name: 'Discord.exe', displayName: 'Discord', path: '', running: false },
    { name: 'Code.exe', displayName: 'Visual Studio Code', path: '', running: false },
    { name: 'steam.exe', displayName: 'Steam', path: '', running: false },
  ];
}
