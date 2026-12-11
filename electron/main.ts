import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { app, BrowserWindow, desktopCapturer, dialog, session } from 'electron';
import type { Tray } from 'electron';
import { registerIpcHandlers } from './ipc/handlers';
import { createSystemTray, resolveAppIconImage } from './tray';
import {
  clampCompanionSize,
  createCompanionWindow,
  moveCompanionWindow,
  resizeCompanionWindow,
} from './windows/companionWindow';
import { createMainWindow } from './windows/mainWindow';

if (process.platform === 'win32') {
  app.setAppUserModelId('com.kitsu.desktop.assistant');
}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

interface EmbeddedServerHandle {
  port: number;
  close: () => Promise<void>;
}

let mainWindow: BrowserWindow | null = null;
let companionWindow: BrowserWindow | null = null;
let appTray: Tray | null = null;
let embeddedServer: EmbeddedServerHandle | null = null;
let isQuitting = false;
let minimizeToTray = true;

function resolveDistDir(): string {
  const candidates = [
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'dist'),
    path.join(app.getAppPath(), 'dist'),
    path.resolve(__dirname, '..', 'dist'),
    path.resolve(process.cwd(), 'dist'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return candidates[0];
}

function writeStartupErrorLog(err: unknown): string {
  const message = err instanceof Error ? err.stack || err.message : String(err);
  try {
    const userDataDir = app.getPath('userData');
    fs.mkdirSync(userDataDir, { recursive: true });
    const logPath = path.join(userDataDir, 'kitsu-startup.log');
    fs.appendFileSync(logPath, `[${new Date().toISOString()}]\n${message}\n\n`, 'utf8');
    return `${message}\n\nLog saved to: ${logPath}`;
  } catch {
    return message;
  }
}

async function fetchCharacterPrefs(serverUrl: string): Promise<{
  floating_enabled: number;
  floating_x: number;
  floating_y: number;
  floating_size: number;
  minimize_to_tray: boolean;
}> {
  try {
    const [charRes, setRes] = await Promise.all([
      fetch(`${serverUrl}/api/character`),
      fetch(`${serverUrl}/api/settings`),
    ]);
    const charJson = (await charRes.json()) as {
      preferences?: {
        floating_enabled: number;
        floating_x: number;
        floating_y: number;
        floating_size: number;
      };
    };
    const setJson = (await setRes.json()) as {
      settings?: { minimize_to_tray: boolean };
    };
    return {
      floating_enabled: charJson.preferences?.floating_enabled ?? 1,
      floating_x: charJson.preferences?.floating_x ?? 40,
      floating_y: charJson.preferences?.floating_y ?? 40,
      floating_size: charJson.preferences?.floating_size ?? 180,
      minimize_to_tray: setJson.settings?.minimize_to_tray ?? true,
    };
  } catch {
    return {
      floating_enabled: 1,
      floating_x: 40,
      floating_y: 40,
      floating_size: 180,
      minimize_to_tray: true,
    };
  }
}

async function waitForServerReady(serverUrl: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${serverUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Kitsu backend server did not become ready in time.');
}

async function startEmbeddedBackend(): Promise<string> {
  if (process.env.KITSU_EXTERNAL_SERVER === '1') {
    const externalUrl = process.env.KITSU_APP_URL || 'http://127.0.0.1:3000';
    await waitForServerReady(externalUrl);
    return externalUrl;
  }

  const dataDir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  process.env.NODE_ENV = 'production';
  process.env.KITSU_EMBEDDED_SERVER = '1';
  process.env.KITSU_DATA_DIR = dataDir;
  process.env.KITSU_DIST_DIR = resolveDistDir();

  const serverBundlePath = path.join(__dirname, 'server.cjs');
  const runtimeRequire = createRequire(serverBundlePath);
  const serverModule = runtimeRequire(serverBundlePath) as {
    startServer: (opts?: { embedded?: boolean; port?: number }) => Promise<EmbeddedServerHandle>;
  };

  embeddedServer = await serverModule.startServer({ embedded: true, port: 3000 });
  const localUrl = `http://127.0.0.1:${embeddedServer.port}`;
  await waitForServerReady(localUrl);
  return localUrl;
}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

void app.whenReady().then(async () => {
  try {
    const activeServerUrl = await startEmbeddedBackend();
    process.env.KITSU_SERVER_URL = activeServerUrl;

    const trustedOrigin = new URL(activeServerUrl).origin;
    const mediaPerms = new Set(['media', 'audioCapture', 'microphone', 'display-capture']);
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
      const url = webContents.getURL();
      const isLocalOrigin = url.startsWith(trustedOrigin);
      callback(isLocalOrigin && mediaPerms.has(permission));
    });
    session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
      return requestingOrigin === trustedOrigin && mediaPerms.has(permission);
    });
    session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
      const url = request.frame?.url || '';
      if (!url.startsWith(trustedOrigin)) {
        callback({});
        return;
      }
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen'] });
        if (sources.length > 0) {
          callback({ video: sources[0] });
          return;
        }
      } catch {
        // fall through
      }
      callback({});
    });

    const prefs = await fetchCharacterPrefs(activeServerUrl);
    const preloadPath = path.join(__dirname, 'preload.cjs');
    const appIcon = resolveAppIconImage();
    minimizeToTray = prefs.minimize_to_tray;
    let alwaysOnTop = true;
    let latestX = prefs.floating_x;
    let latestY = prefs.floating_y;
    let latestSize = clampCompanionSize(prefs.floating_size);
    let savePosTimer: ReturnType<typeof setTimeout> | null = null;

    const patchCharacterPrefs = (body: Record<string, number>) => {
      void fetch(`${activeServerUrl}/api/character`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => {});
    };

    const broadcastVisibility = (visible: boolean) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('kitsu:companion-visibility', visible);
      }
    };

    const broadcastPrefsToWindows = (updates: Record<string, number>) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('kitsu:character-prefs-updated', updates);
      }
      if (companionWindow && !companionWindow.isDestroyed()) {
        companionWindow.webContents.send('kitsu:character-prefs-updated', updates);
      }
    };

    const scheduleSavePosition = (x: number, y: number) => {
      latestX = Math.round(x);
      latestY = Math.round(y);
      if (savePosTimer) clearTimeout(savePosTimer);
      savePosTimer = setTimeout(() => {
        savePosTimer = null;
        patchCharacterPrefs({ floating_x: latestX, floating_y: latestY });
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('kitsu:character-prefs-updated', {
            floating_x: latestX,
            floating_y: latestY,
          });
        }
      }, 220);
    };

    const spawnCompanionWindow = () => {
      const win = createCompanionWindow({
        appUrl: activeServerUrl,
        preloadPath,
        icon: appIcon,
        initialX: latestX,
        initialY: latestY,
        size: latestSize,
        alwaysOnTop,
        onMoveEnd: (x, y) => {
          scheduleSavePosition(x, y);
        },
      });
      win.on('show', () => {
        if (!win.isDestroyed()) {
          win.setAlwaysOnTop(alwaysOnTop, alwaysOnTop ? 'screen-saver' : 'normal');
        }
        broadcastVisibility(true);
      });
      win.on('hide', () => {
        broadcastVisibility(false);
      });
      win.on('closed', () => {
        if (companionWindow === win) {
          companionWindow = null;
        }
        broadcastVisibility(false);
      });
      companionWindow = win;
      return win;
    };

    const ensureMainWindow = (): BrowserWindow | null => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        return mainWindow;
      }
      const win = createMainWindow({
        appUrl: activeServerUrl,
        preloadPath,
        icon: appIcon,
        shouldMinimizeToTray: () => minimizeToTray,
        isQuitting: () => isQuitting,
      });
      win.on('closed', () => {
        if (mainWindow === win) {
          mainWindow = null;
        }
      });
      mainWindow = win;
      return win;
    };

    ensureMainWindow();

    if (prefs.floating_enabled === 1) {
      spawnCompanionWindow();
    }

    const toggleCompanion = (forceShow?: boolean, opts?: { skipPersist?: boolean }) => {
      if (!companionWindow || companionWindow.isDestroyed()) {
        if (forceShow === false) {
          broadcastVisibility(false);
          if (!opts?.skipPersist) {
            patchCharacterPrefs({ floating_enabled: 0 });
            broadcastPrefsToWindows({ floating_enabled: 0 });
          }
          return;
        }
        spawnCompanionWindow();
        broadcastVisibility(true);
        if (!opts?.skipPersist) {
          patchCharacterPrefs({ floating_enabled: 1 });
          broadcastPrefsToWindows({ floating_enabled: 1 });
        }
        return;
      }

      const show = typeof forceShow === 'boolean' ? forceShow : !companionWindow.isVisible();
      if (show) {
        companionWindow.show();
        companionWindow.setAlwaysOnTop(alwaysOnTop, alwaysOnTop ? 'screen-saver' : 'normal');
      } else {
        companionWindow.hide();
      }
      broadcastVisibility(show);
      if (!opts?.skipPersist) {
        patchCharacterPrefs({ floating_enabled: show ? 1 : 0 });
        broadcastPrefsToWindows({ floating_enabled: show ? 1 : 0 });
      }
    };

    registerIpcHandlers({
      serverUrl: activeServerUrl,
      getMainWindow: () => mainWindow,
      ensureMainWindow: () => ensureMainWindow(),
      getCompanionWindow: () => companionWindow,
      getCompanionSize: () => latestSize,
      getAlwaysOnTop: () => alwaysOnTop,
      setAlwaysOnTop: (enabled: boolean) => {
        alwaysOnTop = Boolean(enabled);
        if (companionWindow && !companionWindow.isDestroyed()) {
          companionWindow.setAlwaysOnTop(
            alwaysOnTop,
            alwaysOnTop ? 'screen-saver' : 'normal'
          );
        }
      },
      setMinimizeToTray: (enabled: boolean) => {
        minimizeToTray = Boolean(enabled);
      },
      toggleCompanion,
      moveCompanion: (x: number, y: number) => {
        if (!companionWindow || companionWindow.isDestroyed()) return;
        const moved = moveCompanionWindow(companionWindow, x, y);
        if (moved) {
          latestX = moved.x;
          latestY = moved.y;
        }
      },
      resizeCompanion: (size: number, opts?: { persist?: boolean; notifySender?: boolean }) => {
        const safe = clampCompanionSize(size);
        latestSize = safe;
        if (companionWindow && !companionWindow.isDestroyed()) {
          const resized = resizeCompanionWindow(companionWindow, safe);
          if (resized) {
            latestX = resized.x;
            latestY = resized.y;
          }
        }
        if (opts?.persist) {
          patchCharacterPrefs({ floating_size: safe, floating_x: latestX, floating_y: latestY });
        }
        if (opts?.notifySender) {
          broadcastPrefsToWindows({ floating_size: safe, floating_x: latestX, floating_y: latestY });
        }
      },
      saveCompanionPosition: (x: number, y: number) => {
        if (savePosTimer) {
          clearTimeout(savePosTimer);
          savePosTimer = null;
        }
        latestX = Math.round(x);
        latestY = Math.round(y);
        patchCharacterPrefs({ floating_x: latestX, floating_y: latestY });
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('kitsu:character-prefs-updated', {
            floating_x: latestX,
            floating_y: latestY,
          });
        }
      },
      quitApp: () => {
        isQuitting = true;
        app.quit();
      },
    });

    appTray = createSystemTray({
      onOpenMain: () => {
        const win = ensureMainWindow();
        if (win && !win.isDestroyed()) {
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
        }
      },
      onToggleCompanion: () => toggleCompanion(),
      onQuit: () => {
        isQuitting = true;
        app.quit();
      },
    });
  } catch (err) {
    const details = writeStartupErrorLog(err);
    dialog.showErrorBox('Kitsu Desktop Assistant — Startup Failed', details);
    isQuitting = true;
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  if (appTray && !appTray.isDestroyed()) {
    appTray.destroy();
    appTray = null;
  }
  if (embeddedServer) {
    const serverToClose = embeddedServer;
    embeddedServer = null;
    void serverToClose.close().catch(() => {});
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && (isQuitting || !minimizeToTray)) {
    app.quit();
  }
});
