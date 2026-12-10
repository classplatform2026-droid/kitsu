import path from 'node:path';
import { BrowserWindow, screen } from 'electron';

export function createCompanionWindow(params: {
  appUrl: string;
  preloadPath: string;
  initialX?: number;
  initialY?: number;
  size?: number;
  onMoveEnd: (x: number, y: number) => void;
}): BrowserWindow {
  const display = screen.getPrimaryDisplay();
  const winSize = Math.max(160, Math.min(340, (params.size ?? 180) + 60));
  const defaultX = display.workArea.x + display.workArea.width - winSize - 32;
  const defaultY = display.workArea.y + display.workArea.height - winSize - 32;

  const x = typeof params.initialX === 'number' && params.initialX > 0 ? params.initialX : defaultX;
  const y = typeof params.initialY === 'number' && params.initialY > 0 ? params.initialY : defaultY;

  const win = new BrowserWindow({
    width: winSize,
    height: winSize,
    x,
    y,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    webPreferences: {
      preload: path.resolve(params.preloadPath),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const companionUrl = params.appUrl.includes('#')
    ? params.appUrl
    : `${params.appUrl.replace(/\/+$/, '')}/#companion`;

  void win.loadURL(companionUrl);

  win.on('moved', () => {
    const [nx, ny] = win.getPosition();
    params.onMoveEnd(nx, ny);
  });

  return win;
}
