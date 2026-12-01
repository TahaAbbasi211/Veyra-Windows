import { execFile } from 'node:child_process';
import { app } from 'electron';
import { buildElevationCommand } from './elevationCommand';

let cachedAdmin: boolean | null = null;

export function checkIsAdmin(): Promise<boolean> {
  if (cachedAdmin !== null) return Promise.resolve(cachedAdmin);
  return new Promise((resolve) => {
    execFile(
      'net',
      ['session'],
      { windowsHide: true, timeout: 5000 },
      (err) => {
        cachedAdmin = !err;
        resolve(cachedAdmin);
      },
    );
  });
}

export async function relaunchAsAdmin(beforeExit?: () => Promise<void>): Promise<boolean> {
  const exe = process.execPath;
  const args = app.isPackaged ? [] : [app.getAppPath()];
  const command = buildElevationCommand(exe, args);
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command],
      { windowsHide: true, timeout: 15000 },
      async (err) => {
        if (err) {
          resolve(false);
          return;
        }
        try {
          await beforeExit?.();
        } catch {
          // best-effort cleanup before elevation
        }
        app.releaseSingleInstanceLock();
        // Give the elevated process a moment to start, then exit.
        setTimeout(() => app.exit(0), 250);
        resolve(true);
      },
    );
  });
}
