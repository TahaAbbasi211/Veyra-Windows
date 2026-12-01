/** Quote a single PowerShell single-quoted literal. */
function quote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Build the `Start-Process ... -Verb RunAs` command used to relaunch Veyra
 * elevated. Pure so quoting can be unit-tested without spawning PowerShell.
 *
 * Arguments are passed as an array literal via `-ArgumentList @(...)`; raw
 * string concatenation is never used. With no arguments, `-ArgumentList` is
 * omitted entirely.
 */
export function buildElevationCommand(exePath: string, args: string[]): string {
  const argList =
    args.length > 0 ? ` -ArgumentList @(${args.map((arg) => quote(arg)).join(',')})` : '';
  return `Start-Process -FilePath ${quote(exePath)}${argList} -Verb RunAs`;
}

/**
 * Resolve the executable path to persist or relaunch for packaged builds.
 * In NSIS portable builds, `process.execPath` points into a temporary folder
 * deleted on exit, whereas `PORTABLE_EXECUTABLE_FILE` holds the real `.exe`.
 */
export function resolvePackagedExecutablePath(
  execPath: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const portable = env.PORTABLE_EXECUTABLE_FILE?.trim();
  return portable ? portable : execPath;
}

/**
 * Determine the target executable and argument list for elevated relaunch.
 */
export function resolveElevationTarget(options: {
  isPackaged: boolean;
  execPath: string;
  appPath: string;
  env?: Readonly<Record<string, string | undefined>>;
}): { exe: string; args: string[] } {
  if (!options.isPackaged) {
    return { exe: options.execPath, args: [options.appPath] };
  }
  return {
    exe: resolvePackagedExecutablePath(options.execPath, options.env),
    args: [],
  };
}

/**
 * Pure builder for Electron `app.setLoginItemSettings` options so portable
 * builds register their real `.exe` path instead of a transient `%TEMP%` path.
 */
export function buildLoginItemSettings(
  enabled: boolean,
  startMinimized: boolean,
  execPath: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): { openAtLogin: boolean; path: string; args: string[] } {
  return {
    openAtLogin: enabled,
    path: resolvePackagedExecutablePath(execPath, env),
    args: startMinimized ? ['--minimized'] : [],
  };
}

export interface ElevatedRelaunchDeps {
  releaseSingleInstanceLock: () => void;
  requestSingleInstanceLock: () => boolean | void;
  launch: () => Promise<boolean>;
  beforeExit?: () => Promise<void>;
  scheduleExit: (code: number) => void;
}

/**
 * Coordinates single-instance lock handoff during elevated relaunch so the
 * elevated child can acquire the lock without racing the exiting parent.
 */
export async function runElevatedRelaunch(deps: ElevatedRelaunchDeps): Promise<boolean> {
  deps.releaseSingleInstanceLock();
  let launched = false;
  try {
    launched = await deps.launch();
  } catch {
    launched = false;
  }
  if (!launched) {
    deps.requestSingleInstanceLock();
    return false;
  }
  try {
    await deps.beforeExit?.();
  } catch {
    // best-effort cleanup before elevation
  }
  deps.scheduleExit(0);
  return true;
}
