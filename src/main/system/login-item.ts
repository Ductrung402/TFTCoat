import { app } from 'electron';

export function setLoginItemEnabled(enabled: boolean): boolean {
  if (process.platform === 'win32' || process.platform === 'darwin') {
    try {
      app.setLoginItemSettings({ openAtLogin: enabled });
      return app.getLoginItemSettings().openAtLogin;
    } catch {
      return enabled;
    }
  }
  return enabled;
}
