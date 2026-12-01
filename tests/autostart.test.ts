import { describe, it, expect } from 'vitest';
import { buildLoginItemSettings } from '../src/main/windows/elevationCommand';

describe('buildLoginItemSettings', () => {
  const tempExec = 'C:\\Users\\Alice\\AppData\\Local\\Temp\\nsr1234.tmp\\Veyra.exe';
  const portableExec = 'D:\\Tools\\Veyra-0.1.1-win-x64-portable.exe';

  it('uses PORTABLE_EXECUTABLE_FILE for both enabled=true and enabled=false', () => {
    expect(
      buildLoginItemSettings(true, false, tempExec, { PORTABLE_EXECUTABLE_FILE: portableExec }),
    ).toEqual({
      openAtLogin: true,
      path: portableExec,
      args: [],
    });

    expect(
      buildLoginItemSettings(false, false, tempExec, { PORTABLE_EXECUTABLE_FILE: portableExec }),
    ).toEqual({
      openAtLogin: false,
      path: portableExec,
      args: [],
    });
  });

  it('uses execPath for installed builds or when PORTABLE_EXECUTABLE_FILE is blank', () => {
    const installedExec = 'C:\\Program Files\\Veyra\\Veyra.exe';
    expect(buildLoginItemSettings(true, false, installedExec, {})).toEqual({
      openAtLogin: true,
      path: installedExec,
      args: [],
    });

    expect(
      buildLoginItemSettings(false, false, installedExec, { PORTABLE_EXECUTABLE_FILE: '   ' }),
    ).toEqual({
      openAtLogin: false,
      path: installedExec,
      args: [],
    });
  });

  it('passes --minimized only when startMinimized is true', () => {
    expect(
      buildLoginItemSettings(true, true, tempExec, { PORTABLE_EXECUTABLE_FILE: portableExec }),
    ).toEqual({
      openAtLogin: true,
      path: portableExec,
      args: ['--minimized'],
    });

    expect(
      buildLoginItemSettings(true, false, tempExec, { PORTABLE_EXECUTABLE_FILE: portableExec }),
    ).toEqual({
      openAtLogin: true,
      path: portableExec,
      args: [],
    });
  });
});
