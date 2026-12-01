import { execFile } from 'node:child_process';
import { app } from 'electron';
import { buildElevationCommand, resolveElevationTarget, runElevatedRelaunch } from './elevationCommand';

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
  const { exe, args } = resolveElevationTarget({
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    appPath: app.getAppPath(),
    env: process.env,
  });
  const command = buildElevationCommand(exe, args);
  return runElevatedRelaunch({
    releaseSingleInstanceLock: () => app.releaseSingleInstanceLock(),
    requestSingleInstanceLock: () => app.requestSingleInstanceLock(),
    launch: () =>
      new Promise((resolve) => {
        execFile(
          'powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command],
          { windowsHide: true, timeout: 60000 },
          (err) => resolve(!err),
        );
      }),
    beforeExit,
    scheduleExit: (code) => {
      // Give the elevated process a moment to start, then exit.
      setTimeout(() => app.exit(code), 250);
    },
  });
}
