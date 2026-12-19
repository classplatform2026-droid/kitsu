import path from 'node:path';
import { BrowserWindow, screen } from 'electron';

export const MIN_COMPANION_SIZE = 80;
export const MAX_COMPANION_SIZE = 340;

export function clampCompanionSize(size: number): number {
  if (!Number.isFinite(size)) return 180;
  return Math.max(MIN_COMPANION_SIZE, Math.min(MAX_COMPANION_SIZE, Math.round(size)));
}

export function getCompanionWindowDimensions(
  characterSize: number,
  expanded = false
): {
  size: number;
  width: number;
  height: number;
} {
  const safeSize = clampCompanionSize(characterSize);
  // Extra width & top headroom prevent clipping ears, tail, sparkles, proactive bubbles, cursor bar, and interactive cards
  const width = expanded ? Math.max(352, safeSize + 144) : Math.max(264, safeSize + 92);
  const height = expanded ? Math.max(468, safeSize + 276) : Math.max(264, safeSize + 160);
  return { size: safeSize, width, height };
}

const programmaticMoveUntil = new WeakMap<BrowserWindow, number>();

export function markProgrammaticWindowAdjust(win: BrowserWindow, durationMs = 250): void {
  programmaticMoveUntil.set(win, Date.now() + durationMs);
}

export function isProgrammaticWindowAdjust(win: BrowserWindow): boolean {
  const until = programmaticMoveUntil.get(win) ?? 0;
  return Date.now() < until;
}

export function clampBoundsToWorkArea(
  x: number,
  y: number,
  width: number,
  height: number
): { x: number; y: number; width: number; height: number } {
  const displays = screen.getAllDisplays();
  const matching =
    displays.find((d) => {
      const a = d.workArea;
      return (
        x + width / 2 >= a.x &&
        x + width / 2 <= a.x + a.width &&
        y + height / 2 >= a.y &&
        y + height / 2 <= a.y + a.height
      );
    }) ?? screen.getDisplayMatching({ x: Math.round(x), y: Math.round(y), width, height });

  const area = matching?.workArea ?? screen.getPrimaryDisplay().workArea;
  const maxX = Math.max(area.x, area.x + area.width - width);
  const maxY = Math.max(area.y, area.y + area.height - height);

  return {
    x: Math.round(Math.max(area.x, Math.min(maxX, x))),
    y: Math.round(Math.max(area.y, Math.min(maxY, y))),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function isPointInsideAnyDisplay(x: number, y: number, width: number, height: number): boolean {
  const displays = screen.getAllDisplays();
  return displays.some((d) => {
    const a = d.bounds;
    const overlapX = Math.min(x + width, a.x + a.width) - Math.max(x, a.x);
    const overlapY = Math.min(y + height, a.y + a.height) - Math.max(y, a.y);
    return overlapX >= Math.min(48, width * 0.4) && overlapY >= Math.min(48, height * 0.4);
  });
}

export function moveCompanionWindow(
  win: BrowserWindow,
  x: number,
  y: number
): { x: number; y: number; width: number; height: number } | null {
  if (win.isDestroyed()) return null;
  const current = win.getBounds();
  const clamped = clampBoundsToWorkArea(x, y, current.width, current.height);
  markProgrammaticWindowAdjust(win, 280);
  win.setBounds(clamped);
  return clamped;
}

export function resizeCompanionWindow(
  win: BrowserWindow,
  characterSize: number,
  expanded = false
): { x: number; y: number; width: number; height: number; size: number } | null {
  if (win.isDestroyed()) return null;
  const { size, width: nextW, height: nextH } = getCompanionWindowDimensions(characterSize, expanded);
  const current = win.getBounds();

  const centeredX = current.x + (current.width - nextW) / 2;
  const bottomAnchoredY = current.y + current.height - nextH;
  const clamped = clampBoundsToWorkArea(centeredX, bottomAnchoredY, nextW, nextH);

  programmaticMoveUntil.set(win, Date.now() + 250);
  // On Windows, non-resizable frameless windows ignore setSize/setBounds unless toggled temporarily
  const wasResizable = win.isResizable();
  if (!wasResizable) win.setResizable(true);
  win.setMinimumSize(nextW, nextH);
  win.setMaximumSize(nextW, nextH);
  win.setBounds(clamped);
  win.setResizable(false);

  return { ...clamped, size };
}

export function setCompanionCardExpanded(
  win: BrowserWindow,
  expanded: boolean,
  characterSize: number
): { x: number; y: number; width: number; height: number } | null {
  if (win.isDestroyed()) return null;
  const { width: nextW, height: nextH } = getCompanionWindowDimensions(characterSize, expanded);
  const current = win.getBounds();
  if (current.width === nextW && current.height === nextH) return current;

  const centeredX = current.x + (current.width - nextW) / 2;
  const bottomAnchoredY = current.y + current.height - nextH;
  const clamped = clampBoundsToWorkArea(centeredX, bottomAnchoredY, nextW, nextH);

  programmaticMoveUntil.set(win, Date.now() + 250);
  const wasResizable = win.isResizable();
  if (!wasResizable) win.setResizable(true);
  win.setMinimumSize(nextW, nextH);
  win.setMaximumSize(nextW, nextH);
  win.setBounds(clamped);
  win.setResizable(false);

  return clamped;
}

export function createCompanionWindow(params: {
  appUrl: string;
  preloadPath: string;
  icon?: Electron.NativeImage | string;
  initialX?: number;
  initialY?: number;
  size?: number;
  alwaysOnTop?: boolean;
  onMoveEnd: (x: number, y: number) => void;
}): BrowserWindow {
  const { width, height } = getCompanionWindowDimensions(params.size ?? 180);
  const primary = screen.getPrimaryDisplay();
  const defaultX = primary.workArea.x + primary.workArea.width - width - 32;
  const defaultY = primary.workArea.y + primary.workArea.height - height - 32;

  const hasSavedCoords =
    typeof params.initialX === 'number' &&
    Number.isFinite(params.initialX) &&
    typeof params.initialY === 'number' &&
    Number.isFinite(params.initialY) &&
    isPointInsideAnyDisplay(params.initialX, params.initialY, width, height);

  const initialBounds = clampBoundsToWorkArea(
    hasSavedCoords ? params.initialX! : defaultX,
    hasSavedCoords ? params.initialY! : defaultY,
    width,
    height
  );

  const alwaysOnTop = params.alwaysOnTop !== false;

  const win = new BrowserWindow({
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: initialBounds.width,
    minHeight: initialBounds.height,
    maxWidth: initialBounds.width,
    maxHeight: initialBounds.height,
    x: initialBounds.x,
    y: initialBounds.y,
    icon: params.icon,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    hasShadow: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.resolve(params.preloadPath),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  if (alwaysOnTop) {
    win.setAlwaysOnTop(true, 'screen-saver');
  }

  const companionUrl = params.appUrl.includes('#')
    ? params.appUrl
    : `${params.appUrl.replace(/\/+$/, '')}/#companion`;

  let retriedLoad = false;
  win.webContents.on('did-fail-load', (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame && !retriedLoad && errorCode !== -3 && validatedURL.startsWith('http://127.0.0.1')) {
      retriedLoad = true;
      setTimeout(() => {
        if (!win.isDestroyed()) {
          void win.loadURL(companionUrl);
        }
      }, 450);
    }
  });

  void win.loadURL(companionUrl);

  win.on('moved', () => {
    if (win.isDestroyed() || isProgrammaticWindowAdjust(win)) return;
    const bounds = win.getBounds();
    params.onMoveEnd(bounds.x, bounds.y);
  });

  return win;
}
