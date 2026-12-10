import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { app, BrowserWindow, session } from 'electron';
import { registerIpcHandlers } from './ipc/handlers';
import { createSystemTray } from './tray';
import { createCompanionWindow } from './windows/companionWindow';
import { createMainWindow } from './windows/mainWindow';

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let companionWindow: BrowserWindow | null = null;
let serverProc: ChildProcess | null = null;
let isQuitting = false;

const SERVER_URL = process.env.KITSU_APP_URL || 'http://127.0.0.1:3000';

async function fetchCharacterPrefs(): Promise<{
  floating_enabled: number;
  floating_x: number;
  floating_y: number;
  floating_size: number;
  minimize_to_tray: boolean;
}> {
  try {
    const [charRes, setRes] = await Promise.all([
      fetch(`${SERVER_URL}/api/character`),
      fetch(`${SERVER_URL}/api/settings`),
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

async function waitForServerReady(timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${SERVER_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Kitsu backend server did not become ready in time.');
}

function startEmbeddedBackend(): void {
  if (process.env.KITSU_EXTERNAL_SERVER === '1') return;
  const appRoot = app.getAppPath();
  const dataDir = path.join(app.getPath('userData'), 'data');
  serverProc = spawn(process.execPath, [path.join(appRoot, 'server.ts')], {
    cwd: appRoot,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: '3000',
      KITSU_DATA_DIR: dataDir,
      ELECTRON_RUN_AS_NODE: '1',
    },
    stdio: 'ignore',
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

void app.whenReady().then(async () => {
  const trustedOrigin = new URL(SERVER_URL).origin;
  const mediaPerms = new Set(['media', 'audioCapture', 'microphone']);
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents.getURL();
    const isLocalOrigin = url.startsWith(trustedOrigin);
    callback(isLocalOrigin && mediaPerms.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    return requestingOrigin === trustedOrigin && mediaPerms.has(permission);
  });

  startEmbeddedBackend();
  await waitForServerReady();
  const prefs = await fetchCharacterPrefs();

  const preloadPath = path.join(__dirname, 'preload.cjs');
  let minimizeToTray = prefs.minimize_to_tray;

  mainWindow = createMainWindow({
    appUrl: SERVER_URL,
    preloadPath,
    shouldMinimizeToTray: () => minimizeToTray,
    isQuitting: () => isQuitting,
  });

  if (prefs.floating_enabled === 1) {
    companionWindow = createCompanionWindow({
      appUrl: SERVER_URL,
      preloadPath,
      initialX: prefs.floating_x,
      initialY: prefs.floating_y,
      size: prefs.floating_size,
      onMoveEnd: (x, y) => {
        void fetch(`${SERVER_URL}/api/character`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ floating_x: x, floating_y: y }),
        });
      },
    });
  }

  const toggleCompanion = (forceShow?: boolean) => {
    if (!companionWindow) {
      if (forceShow === false) return;
      companionWindow = createCompanionWindow({
        appUrl: SERVER_URL,
        preloadPath,
        initialX: prefs.floating_x,
        initialY: prefs.floating_y,
        size: prefs.floating_size,
        onMoveEnd: (x, y) => {
          void fetch(`${SERVER_URL}/api/character`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ floating_x: x, floating_y: y }),
          });
        },
      });
      return;
    }
    const show = typeof forceShow === 'boolean' ? forceShow : !companionWindow.isVisible();
    if (show) companionWindow.show();
    else companionWindow.hide();
  };

  registerIpcHandlers({
    getMainWindow: () => mainWindow,
    getCompanionWindow: () => companionWindow,
    toggleCompanion,
    saveCompanionPosition: (x, y) => {
      void fetch(`${SERVER_URL}/api/character`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ floating_x: x, floating_y: y }),
      });
    },
    quitApp: () => {
      isQuitting = true;
      app.quit();
    },
  });

  createSystemTray({
    onOpenMain: () => {
      if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
      }
    },
    onToggleCompanion: () => toggleCompanion(),
    onQuit: () => {
      isQuitting = true;
      app.quit();
    },
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  if (serverProc && !serverProc.killed) {
    serverProc.kill();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
