import path from 'node:path';
import { BrowserWindow } from 'electron';

export function createMainWindow(params: {
  appUrl: string;
  preloadPath: string;
  shouldMinimizeToTray: () => boolean;
  isQuitting: () => boolean;
}): BrowserWindow {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 680,
    backgroundColor: '#111318',
    title: 'Kitsu Desktop Assistant',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.resolve(params.preloadPath),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  void win.loadURL(params.appUrl);

  win.on('close', (event) => {
    if (!params.isQuitting() && params.shouldMinimizeToTray()) {
      event.preventDefault();
      win.hide();
    }
  });

  return win;
}
