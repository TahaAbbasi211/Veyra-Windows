import { describe, it, expect, vi } from 'vitest';
import {
  buildElevationCommand,
  resolveElevationTarget,
  runElevatedRelaunch,
} from '../src/main/windows/elevationCommand';

describe('buildElevationCommand', () => {
  it('quotes a path that contains spaces', () => {
    const cmd = buildElevationCommand('C:\\Program Files\\Veyra\\Veyra.exe', []);
    expect(cmd).toBe("Start-Process -FilePath 'C:\\Program Files\\Veyra\\Veyra.exe' -Verb RunAs");
  });

  it('passes arguments as an array literal, never as raw concatenation', () => {
    const cmd = buildElevationCommand('C:\\Veyra\\Veyra.exe', ['C:\\My App\\app.asar', '--flag']);
    expect(cmd).toContain('-ArgumentList @(');
    expect(cmd).toContain("'C:\\My App\\app.asar'");
    expect(cmd).toContain("'--flag'");
    expect(cmd).not.toContain('-ArgumentList @C:');
  });

  it('doubles single quotes in the executable path and arguments', () => {
    const cmd = buildElevationCommand("C:\\O'Brien\\Veyra.exe", ["C:\\it's here\\app"]);
    expect(cmd).toContain("'C:\\O''Brien\\Veyra.exe'");
    expect(cmd).toContain("'C:\\it''s here\\app'");
    // No unescaped single quote may remain inside the quoted literals.
    const literals = cmd.match(/'[^']*(?:''[^']*)*'/g) ?? [];
    expect(literals.length).toBeGreaterThan(0);
    for (const literal of literals) {
      const inner = literal.slice(1, -1);
      expect(inner.replace(/''/g, '')).not.toContain("'");
    }
  });

  it('omits -ArgumentList when there are no arguments', () => {
    const cmd = buildElevationCommand('C:\\Veyra\\Veyra.exe', []);
    expect(cmd).not.toContain('-ArgumentList');
    expect(cmd).toContain('-Verb RunAs');
  });
});

describe('resolveElevationTarget', () => {
  it('uses PORTABLE_EXECUTABLE_FILE with spaces and quotes when packaged', () => {
    const portablePath = "C:\\Users\\O'Brien\\My Apps\\Veyra-0.1.1-win-x64-portable.exe";
    const target = resolveElevationTarget({
      isPackaged: true,
      execPath: 'C:\\Users\\Temp\\nsx123.tmp\\Veyra.exe',
      appPath: 'C:\\Users\\Temp\\nsx123.tmp\\resources\\app.asar',
      env: { PORTABLE_EXECUTABLE_FILE: portablePath },
    });
    expect(target).toEqual({ exe: portablePath, args: [] });

    const cmd = buildElevationCommand(target.exe, target.args);
    expect(cmd).toBe(
      "Start-Process -FilePath 'C:\\Users\\O''Brien\\My Apps\\Veyra-0.1.1-win-x64-portable.exe' -Verb RunAs",
    );
    expect(cmd).not.toContain('-ArgumentList');
  });

  it('falls back to execPath when packaged and PORTABLE_EXECUTABLE_FILE is empty or whitespace', () => {
    const execPath = 'C:\\Program Files\\Veyra\\Veyra.exe';
    expect(
      resolveElevationTarget({
        isPackaged: true,
        execPath,
        appPath: 'C:\\Program Files\\Veyra\\resources\\app.asar',
        env: { PORTABLE_EXECUTABLE_FILE: '' },
      }),
    ).toEqual({ exe: execPath, args: [] });

    expect(
      resolveElevationTarget({
        isPackaged: true,
        execPath,
        appPath: 'C:\\Program Files\\Veyra\\resources\\app.asar',
        env: { PORTABLE_EXECUTABLE_FILE: '   ' },
      }),
    ).toEqual({ exe: execPath, args: [] });
  });

  it('uses execPath when packaged and PORTABLE_EXECUTABLE_FILE is unset', () => {
    const execPath = 'C:\\Program Files\\Veyra\\Veyra.exe';
    expect(
      resolveElevationTarget({
        isPackaged: true,
        execPath,
        appPath: 'C:\\Program Files\\Veyra\\resources\\app.asar',
        env: {},
      }),
    ).toEqual({ exe: execPath, args: [] });
  });

  it('ignores PORTABLE_EXECUTABLE_FILE and includes appPath in development mode', () => {
    expect(
      resolveElevationTarget({
        isPackaged: false,
        execPath: 'E:\\Projects\\Veyra-Windows\\node_modules\\electron\\dist\\electron.exe',
        appPath: 'E:\\Projects\\Veyra-Windows',
        env: { PORTABLE_EXECUTABLE_FILE: 'C:\\Portable\\Veyra.exe' },
      }),
    ).toEqual({
      exe: 'E:\\Projects\\Veyra-Windows\\node_modules\\electron\\dist\\electron.exe',
      args: ['E:\\Projects\\Veyra-Windows'],
    });
  });
});

describe('runElevatedRelaunch', () => {
  it('releases lock before launch and re-acquires lock on UAC cancel/error without exiting', async () => {
    const calls: string[] = [];
    const beforeExit = vi.fn(async () => {
      calls.push('beforeExit');
    });
    const scheduleExit = vi.fn((code: number) => {
      calls.push(`exit:${code}`);
    });
    const requestSingleInstanceLock = vi.fn(() => {
      calls.push('request');
      return true;
    });

    const ok = await runElevatedRelaunch({
      releaseSingleInstanceLock: () => calls.push('release'),
      requestSingleInstanceLock,
      launch: async () => {
        calls.push('launch');
        return false;
      },
      beforeExit,
      scheduleExit,
    });

    expect(ok).toBe(false);
    expect(calls).toEqual(['release', 'launch', 'request']);
    expect(beforeExit).not.toHaveBeenCalled();
    expect(scheduleExit).not.toHaveBeenCalled();
    expect(requestSingleInstanceLock).toHaveBeenCalledTimes(1);
  });

  it('releases lock before launch, runs beforeExit once, and exits on UAC success', async () => {
    const calls: string[] = [];
    const beforeExit = vi.fn(async () => {
      calls.push('beforeExit');
    });
    const scheduleExit = vi.fn((code: number) => {
      calls.push(`exit:${code}`);
    });
    const requestSingleInstanceLock = vi.fn(() => {
      calls.push('request');
      return true;
    });

    const ok = await runElevatedRelaunch({
      releaseSingleInstanceLock: () => calls.push('release'),
      requestSingleInstanceLock,
      launch: async () => {
        calls.push('launch');
        return true;
      },
      beforeExit,
      scheduleExit,
    });

    expect(ok).toBe(true);
    expect(calls).toEqual(['release', 'launch', 'beforeExit', 'exit:0']);
    expect(beforeExit).toHaveBeenCalledTimes(1);
    expect(scheduleExit).toHaveBeenCalledWith(0);
    expect(requestSingleInstanceLock).not.toHaveBeenCalled();
  });
});
