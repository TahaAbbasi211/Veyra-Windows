import { app } from 'electron';

export function applyWindowsAutoStart(enabled: boolean, startMinimized: boolean): void {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({
    openAtLogin: enabled,
    args: startMinimized ? ['--minimized'] : [],
  });
}
