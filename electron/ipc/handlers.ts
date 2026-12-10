import { app, ipcMain, shell } from 'electron';
import type { BrowserWindow } from 'electron';

export function registerIpcHandlers(params: {
  getMainWindow: () => BrowserWindow | null;
  getCompanionWindow: () => BrowserWindow | null;
  toggleCompanion: (forceShow?: boolean) => void;
  saveCompanionPosition: (x: number, y: number) => void;
  quitApp: () => void;
}): void {
  ipcMain.on('kitsu:open-main', () => {
    const win = params.getMainWindow();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });

  ipcMain.on('kitsu:toggle-companion', (_event, show?: boolean) => {
    params.toggleCompanion(typeof show === 'boolean' ? show : undefined);
  });

  ipcMain.on('kitsu:hide-companion', () => {
    params.toggleCompanion(false);
  });

  ipcMain.on('kitsu:sync-emotion', (_event, emotion: string) => {
    const mainWin = params.getMainWindow();
    const compWin = params.getCompanionWindow();
    mainWin?.webContents.send('kitsu:emotion-updated', emotion);
    compWin?.webContents.send('kitsu:emotion-updated', emotion);
  });

  ipcMain.on('kitsu:save-companion-pos', (_event, pos: { x: number; y: number }) => {
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      params.saveCompanionPosition(pos.x, pos.y);
    }
  });

  ipcMain.on('kitsu:open-external', (_event, url: string) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      void shell.openExternal(url);
    }
  });

  ipcMain.on('kitsu:set-startup', (_event, enabled: boolean) => {
    if (process.platform === 'win32' || process.platform === 'darwin') {
      app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    }
  });

  ipcMain.on('kitsu:quit', () => {
    params.quitApp();
  });
}
