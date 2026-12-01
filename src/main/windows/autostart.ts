import { app } from 'electron';
import { buildLoginItemSettings } from './elevationCommand';

export { buildLoginItemSettings };

export function applyWindowsAutoStart(enabled: boolean, startMinimized: boolean): void {
  if (!app.isPackaged) return;
  app.setLoginItemSettings(buildLoginItemSettings(enabled, startMinimized, process.execPath, process.env));
}
