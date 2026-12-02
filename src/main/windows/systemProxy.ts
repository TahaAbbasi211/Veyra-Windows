import { execFile } from 'node:child_process';
import type { SystemProxyMode } from '@shared/types';

const REG_PATH = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';

export interface WindowsProxySnapshot {
  proxyEnable: number;
  proxyServer: string | null;
  /** Optional for snapshots written before this field existed. */
  proxyOverride?: string | null;
  autoConfigUrl: string | null;
  capturedAt: string;
}

const WININET_REFRESH = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class WinInet {
  [DllImport("wininet.dll", SetLastError=true)]
  public static extern bool InternetSetOption(IntPtr hInternet, int dwOption, IntPtr lpBuffer, int dwBufferLength);
}
"@ -ErrorAction SilentlyContinue
[WinInet]::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0) | Out-Null
[WinInet]::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0) | Out-Null
`;

function runPowerShell(script: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 25000, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) reject(new Error(stderr?.trim() || err.message));
        else resolve(stdout ?? '');
      },
    );
  });
}

export async function readWindowsProxySnapshot(): Promise<WindowsProxySnapshot> {
  const raw = await runPowerShell(
    `Get-ItemProperty -Path '${REG_PATH}' | Format-List ProxyEnable,ProxyServer,ProxyOverride,AutoConfigURL`,
  );
  // Format-List outputs "Name : Value" lines
  const proxyEnableMatch = raw.match(/^\s*ProxyEnable\s*:\s*(\d+)/m);
  const proxyServerMatch = raw.match(/^\s*ProxyServer\s*:\s*(.*?)\s*$/m);
  const proxyOverrideMatch = raw.match(/^\s*ProxyOverride\s*:\s*(.*?)\s*$/m);
  const autoConfigMatch = raw.match(/^\s*AutoConfigURL\s*:\s*(.*?)\s*$/m);
  const proxyEnable = proxyEnableMatch ? Number(proxyEnableMatch[1]) : 0;
  const proxyServer = proxyServerMatch?.[1]?.trim() ? proxyServerMatch[1].trim() : null;
  const proxyOverride = proxyOverrideMatch?.[1]?.trim() ? proxyOverrideMatch[1].trim() : null;
  const autoConfigUrl = autoConfigMatch?.[1]?.trim() ? autoConfigMatch[1].trim() : null;
  return {
    proxyEnable: Number.isFinite(proxyEnable) ? proxyEnable : 0,
    proxyServer,
    proxyOverride,
    autoConfigUrl,
    capturedAt: new Date().toISOString(),
  };
}

/**
 * Pure builder for the PowerShell script that enables the WinINet proxy.
 * `bypass` is written to `ProxyOverride` only when non-empty, so the user's
 * local-address bypass list reaches the registry instead of staying UI-only.
 */
export function buildSetProxyScript(httpPort: number, bypass?: string | null): string {
  const proxyServer = `127.0.0.1:${httpPort}`;
  const cleanBypass = (bypass ?? '').trim();
  const override = cleanBypass
    ? `Set-ItemProperty -Path $p -Name ProxyOverride -Value '${cleanBypass.replace(/'/g, "''")}' -Type String`
    : `Remove-ItemProperty -Path $p -Name ProxyOverride -ErrorAction SilentlyContinue`;
  return `
$p = '${REG_PATH}'
Set-ItemProperty -Path $p -Name ProxyEnable -Value 1 -Type DWord
Set-ItemProperty -Path $p -Name ProxyServer -Value '${proxyServer}' -Type String
${override}
Remove-ItemProperty -Path $p -Name AutoConfigURL -ErrorAction SilentlyContinue
${WININET_REFRESH}
`;
}

export async function applyWindowsProxy(
  mode: SystemProxyMode,
  httpPort: number,
  pacUrl: string,
  bypass?: string | null,
): Promise<void> {
  if (mode === 'off' || mode === 'clear') {
    await clearWindowsProxy();
    return;
  }

  if (mode === 'pac') {
    const script = `
$p = '${REG_PATH}'
Set-ItemProperty -Path $p -Name ProxyEnable -Value 0 -Type DWord
Set-ItemProperty -Path $p -Name AutoConfigURL -Value '${pacUrl}' -Type String
${WININET_REFRESH}
`;
    await runPowerShell(script);
    return;
  }

  // set (system proxy)
  if (mode === 'set') {
    await runPowerShell(buildSetProxyScript(httpPort, bypass));
    return;
  }

  // unchanged or unknown: do nothing
  return;
}

export async function clearWindowsProxy(): Promise<void> {
  const script = `
$p = '${REG_PATH}'
Set-ItemProperty -Path $p -Name ProxyEnable -Value 0 -Type DWord
Remove-ItemProperty -Path $p -Name AutoConfigURL -ErrorAction SilentlyContinue
${WININET_REFRESH}
`;
  await runPowerShell(script);
}

/**
 * Pure builder for the PowerShell script that restores a captured WinINet
 * snapshot. Exported so the quoting/removal behavior is unit-testable without
 * touching the real registry.
 *
 * A snapshot without `proxyOverride` predates that field; its current registry
 * value is left untouched instead of being deleted blindly.
 */
export function buildRestoreScript(snapshot: WindowsProxySnapshot): string {
  const proxyEnable = snapshot.proxyEnable ? 1 : 0;
  const proxyServer = snapshot.proxyServer ?? '';
  const autoConfigUrl = snapshot.autoConfigUrl ?? '';

  const lines: string[] = [
    `$p = '${REG_PATH}'`,
    `Set-ItemProperty -Path $p -Name ProxyEnable -Value ${proxyEnable} -Type DWord`,
  ];

  lines.push(
    proxyServer
      ? `Set-ItemProperty -Path $p -Name ProxyServer -Value '${proxyServer.replace(/'/g, "''")}' -Type String`
      : `Remove-ItemProperty -Path $p -Name ProxyServer -ErrorAction SilentlyContinue`,
  );

  if (snapshot.proxyOverride !== undefined) {
    const proxyOverride = snapshot.proxyOverride ?? '';
    lines.push(
      proxyOverride
        ? `Set-ItemProperty -Path $p -Name ProxyOverride -Value '${proxyOverride.replace(/'/g, "''")}' -Type String`
        : `Remove-ItemProperty -Path $p -Name ProxyOverride -ErrorAction SilentlyContinue`,
    );
  }

  lines.push(
    autoConfigUrl
      ? `Set-ItemProperty -Path $p -Name AutoConfigURL -Value '${autoConfigUrl.replace(/'/g, "''")}' -Type String`
      : `Remove-ItemProperty -Path $p -Name AutoConfigURL -ErrorAction SilentlyContinue`,
    WININET_REFRESH,
  );

  return lines.join('\n');
}

export async function restoreWindowsProxySnapshot(snapshot: WindowsProxySnapshot | null | undefined): Promise<void> {
  if (!snapshot) {
    await clearWindowsProxy();
    return;
  }

  await runPowerShell(buildRestoreScript(snapshot));
}
