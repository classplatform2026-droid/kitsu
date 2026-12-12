import path from 'node:path';
import { BrowserWindow, shell } from 'electron';
import type { NativeImage } from 'electron';

export function createMainWindow(params: {
  appUrl: string;
  preloadPath: string;
  icon?: NativeImage | string;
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
    icon: params.icon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.resolve(params.preloadPath),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  let retriedLoad = false;
  win.webContents.on('did-fail-load', (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame && !retriedLoad && errorCode !== -3 && validatedURL.startsWith('http://127.0.0.1')) {
      retriedLoad = true;
      setTimeout(() => {
        if (!win.isDestroyed()) {
          void win.loadURL(params.appUrl);
        }
      }, 450);
    }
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
