import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { app, BrowserWindow, dialog, session } from 'electron';
import { registerIpcHandlers } from './ipc/handlers';
import { createSystemTray } from './tray';
import { createCompanionWindow } from './windows/companionWindow';
import { createMainWindow } from './windows/mainWindow';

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
let embeddedServer: EmbeddedServerHandle | null = null;
let isQuitting = false;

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
  if (mainWindow) {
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
    const mediaPerms = new Set(['media', 'audioCapture', 'microphone']);
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
      const url = webContents.getURL();
      const isLocalOrigin = url.startsWith(trustedOrigin);
      callback(isLocalOrigin && mediaPerms.has(permission));
    });
    session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
      return requestingOrigin === trustedOrigin && mediaPerms.has(permission);
    });

    const prefs = await fetchCharacterPrefs(activeServerUrl);
    const preloadPath = path.join(__dirname, 'preload.cjs');
    const minimizeToTray = prefs.minimize_to_tray;

    mainWindow = createMainWindow({
      appUrl: activeServerUrl,
      preloadPath,
      shouldMinimizeToTray: () => minimizeToTray,
      isQuitting: () => isQuitting,
    });

    if (prefs.floating_enabled === 1) {
      companionWindow = createCompanionWindow({
        appUrl: activeServerUrl,
        preloadPath,
        initialX: prefs.floating_x,
        initialY: prefs.floating_y,
        size: prefs.floating_size,
        onMoveEnd: (x, y) => {
          void fetch(`${activeServerUrl}/api/character`, {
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
          appUrl: activeServerUrl,
          preloadPath,
          initialX: prefs.floating_x,
          initialY: prefs.floating_y,
          size: prefs.floating_size,
          onMoveEnd: (x, y) => {
            void fetch(`${activeServerUrl}/api/character`, {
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
      serverUrl: activeServerUrl,
      getMainWindow: () => mainWindow,
      getCompanionWindow: () => companionWindow,
      toggleCompanion,
      saveCompanionPosition: (x, y) => {
        void fetch(`${activeServerUrl}/api/character`, {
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
  } catch (err) {
    const details = writeStartupErrorLog(err);
    dialog.showErrorBox('Kitsu Desktop Assistant — Startup Failed', details);
    isQuitting = true;
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  if (embeddedServer) {
    const serverToClose = embeddedServer;
    embeddedServer = null;
    void serverToClose.close().catch(() => {});
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
