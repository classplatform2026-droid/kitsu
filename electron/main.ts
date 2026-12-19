import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  dialog,
  globalShortcut,
  screen,
  session,
} from 'electron';
import type { Tray } from 'electron';
import { classifyClipboardText } from '../src/utils/clipboardClassifier';
import { createDeskFoxTracker, type DeskFoxTrackerHandle } from './deskFoxTracker';
import { registerIpcHandlers } from './ipc/handlers';
import { createSystemTray, resolveAppIconImage } from './tray';
import {
  clampCompanionSize,
  createCompanionWindow,
  moveCompanionWindow,
  resizeCompanionWindow,
  setCompanionCardExpanded,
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
let serverClosed = false;
let minimizeToTray = true;
let reopenMainWindow: (() => void) | null = null;

function loadPackagedEnvFiles(): void {
  const candidates = [
    path.join(app.getPath('userData'), '.env'),
    process.env.PORTABLE_EXECUTABLE_DIR
      ? path.join(process.env.PORTABLE_EXECUTABLE_DIR, '.env')
      : '',
    path.join(path.dirname(app.getPath('exe')), '.env'),
  ].filter(Boolean);

  for (const envPath of candidates) {
    try {
      if (!fs.existsSync(envPath)) continue;
      const raw = fs.readFileSync(envPath, 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (key && !(key in process.env)) {
          process.env[key] = val;
        }
      }
    } catch {
      // ignore unreadable .env files
    }
  }
}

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
  window_sitting_enabled: number;
  cursor_play_enabled: number;
  audio_vibe_sync_enabled: number;
  minimize_to_tray: boolean;
  smart_clipboard_enabled: boolean;
  screen_hotkey_enabled: boolean;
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
        window_sitting_enabled?: number;
        cursor_play_enabled?: number;
        audio_vibe_sync_enabled?: number;
      };
    };
    const setJson = (await setRes.json()) as {
      settings?: {
        minimize_to_tray: boolean;
        smart_clipboard_enabled?: boolean;
        screen_hotkey_enabled?: boolean;
      };
    };
    return {
      floating_enabled: charJson.preferences?.floating_enabled ?? 1,
      floating_x: charJson.preferences?.floating_x ?? 40,
      floating_y: charJson.preferences?.floating_y ?? 40,
      floating_size: charJson.preferences?.floating_size ?? 180,
      window_sitting_enabled: charJson.preferences?.window_sitting_enabled ?? 1,
      cursor_play_enabled: charJson.preferences?.cursor_play_enabled ?? 1,
      audio_vibe_sync_enabled: charJson.preferences?.audio_vibe_sync_enabled ?? 1,
      minimize_to_tray: setJson.settings?.minimize_to_tray ?? true,
      smart_clipboard_enabled: setJson.settings?.smart_clipboard_enabled ?? true,
      screen_hotkey_enabled: setJson.settings?.screen_hotkey_enabled ?? true,
    };
  } catch {
    return {
      floating_enabled: 1,
      floating_x: 40,
      floating_y: 40,
      floating_size: 180,
      window_sitting_enabled: 1,
      cursor_play_enabled: 1,
      audio_vibe_sync_enabled: 1,
      minimize_to_tray: true,
      smart_clipboard_enabled: true,
      screen_hotkey_enabled: true,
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

  loadPackagedEnvFiles();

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

process.on('uncaughtException', (err) => {
  writeStartupErrorLog(err);
});
process.on('unhandledRejection', (err) => {
  writeStartupErrorLog(err);
});

app.on('second-instance', () => {
  if (reopenMainWindow) {
    reopenMainWindow();
    return;
  }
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
    const mediaPerms = new Set([
      'media',
      'audioCapture',
      'microphone',
      'display-capture',
      'notifications',
      'speaker-selection',
      'clipboard-sanitized-write',
    ]);
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
      const url = webContents.getURL();
      const isLocalOrigin = url.startsWith(trustedOrigin);
      callback(isLocalOrigin && mediaPerms.has(permission));
    });
    session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
      return requestingOrigin.startsWith(trustedOrigin) && mediaPerms.has(permission);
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
          if (request.audioRequested && process.platform === 'win32') {
            callback({ video: sources[0], audio: 'loopback' });
            return;
          }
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
    let smartClipboardEnabled = prefs.smart_clipboard_enabled;
    let screenHotkeyEnabled = prefs.screen_hotkey_enabled;
    let cursorHotkeyEnabled = true;
    let cursorHotkeyAccelerator = 'Alt+Space';
    let registeredCursorAccelerator: string | null = null;
    let floatingEnabledPref = prefs.floating_enabled === 1;
    let windowSittingEnabled = prefs.window_sitting_enabled === 1;
    let cursorPlayEnabled = prefs.cursor_play_enabled === 1;
    let audioVibeSyncEnabled = prefs.audio_vibe_sync_enabled === 1;
    let companionCardExpanded = false;
    let alwaysOnTop = true;
    let latestX = prefs.floating_x;
    let latestY = prefs.floating_y;
    let latestSize = clampCompanionSize(prefs.floating_size);
    let savePosTimer: ReturnType<typeof setTimeout> | null = null;
    let deskFoxTracker: DeskFoxTrackerHandle | null = null;
    const readClipboardTextSafe = async (): Promise<string> => {
      try {
        const val = await Promise.resolve(clipboard.readText());
        return typeof val === 'string' ? val : '';
      } catch {
        return '';
      }
    };

    let ignoredClipboardText: string | null = null;
    let lastClipboardText = await readClipboardTextSafe();
    let clipboardPollTimer: ReturnType<typeof setInterval> | null = null;
    let screenHotkeyBusy = false;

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
      if (companionWindow && !companionWindow.isDestroyed()) {
        return companionWindow;
      }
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

    reopenMainWindow = () => {
      const win = ensureMainWindow();
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
    };

    ensureMainWindow();

    if (prefs.floating_enabled === 1) {
      spawnCompanionWindow();
    }

    const toggleCompanion = (forceShow?: boolean, opts?: { skipPersist?: boolean }) => {
      if (!companionWindow || companionWindow.isDestroyed()) {
        if (forceShow === false) {
          floatingEnabledPref = false;
          broadcastVisibility(false);
          if (!opts?.skipPersist) {
            patchCharacterPrefs({ floating_enabled: 0 });
            broadcastPrefsToWindows({ floating_enabled: 0 });
          }
          return;
        }
        floatingEnabledPref = true;
        spawnCompanionWindow();
        broadcastVisibility(true);
        if (!opts?.skipPersist) {
          patchCharacterPrefs({ floating_enabled: 1 });
          broadcastPrefsToWindows({ floating_enabled: 1 });
        }
        return;
      }

      const show = typeof forceShow === 'boolean' ? forceShow : !companionWindow.isVisible();
      floatingEnabledPref = show;
      if (show) {
        companionWindow.show();
        companionWindow.setAlwaysOnTop(alwaysOnTop, alwaysOnTop ? 'screen-saver' : 'normal');
      } else {
        companionCardExpanded = false;
        setCompanionCardExpanded(companionWindow, false, latestSize);
        companionWindow.hide();
      }
      broadcastVisibility(show);
      if (!opts?.skipPersist) {
        patchCharacterPrefs({ floating_enabled: show ? 1 : 0 });
        broadcastPrefsToWindows({ floating_enabled: show ? 1 : 0 });
      }
    };

    const sendWhenReady = (win: BrowserWindow, channel: string, payload: unknown) => {
      if (win.isDestroyed()) return;
      if (win.webContents.isLoading()) {
        win.webContents.once('did-finish-load', () => {
          if (!win.isDestroyed()) {
            win.webContents.send(channel, payload);
          }
        });
      } else {
        win.webContents.send(channel, payload);
      }
    };

    const dispatchToActiveAssistantTarget = (channel: string, payload: unknown, opts?: { showCompanionIfHidden?: boolean }) => {
      const compVisible = Boolean(companionWindow && !companionWindow.isDestroyed() && companionWindow.isVisible());
      if (compVisible && companionWindow) {
        setCompanionCardExpanded(companionWindow, true, latestSize);
        companionCardExpanded = true;
        deskFoxTracker?.setCardExpanded(true);
        sendWhenReady(companionWindow, channel, payload);
        return;
      }

      if (opts?.showCompanionIfHidden && floatingEnabledPref) {
        const comp = spawnCompanionWindow();
        floatingEnabledPref = true;
        setCompanionCardExpanded(comp, true, latestSize);
        companionCardExpanded = true;
        deskFoxTracker?.setCardExpanded(true);
        comp.showInactive();
        comp.setAlwaysOnTop(alwaysOnTop, alwaysOnTop ? 'screen-saver' : 'normal');
        broadcastVisibility(true);
        sendWhenReady(comp, channel, payload);
        return;
      }

      const mainWin = ensureMainWindow();
      if (mainWin && !mainWin.isDestroyed()) {
        if (opts?.showCompanionIfHidden) {
          if (mainWin.isMinimized()) mainWin.restore();
          mainWin.show();
          mainWin.focus();
        }
        sendWhenReady(mainWin, channel, payload);
      }
    };

    const handleGlobalScreenHotkey = async () => {
      if (screenHotkeyBusy) return;
      screenHotkeyBusy = true;
      try {
        const cursorPoint = screen.getCursorScreenPoint();
        const cursorDisplay = screen.getDisplayNearestPoint(cursorPoint);
        const sources = await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: 1440, height: 900 },
        });
        if (!sources || sources.length === 0) return;

        const targetSource =
          sources.find((s) => String(s.display_id) === String(cursorDisplay.id)) || sources[0];
        const jpegBuffer = targetSource.thumbnail.toJPEG(85);
        if (!jpegBuffer || jpegBuffer.length === 0) return;

        const payload = {
          imageBase64: jpegBuffer.toString('base64'),
          mimeType: 'image/jpeg',
          capturedAt: Date.now(),
        };
        dispatchToActiveAssistantTarget('kitsu:global-screen-hotkey', payload, {
          showCompanionIfHidden: true,
        });
      } catch {
        // ignore transient capture failure
      } finally {
        screenHotkeyBusy = false;
      }
    };

    const syncScreenHotkeyRegistration = () => {
      try {
        globalShortcut.unregister('CommandOrControl+Shift+K');
      } catch {
        // ignore if not registered
      }
      if (!screenHotkeyEnabled) return;
      try {
        globalShortcut.register('CommandOrControl+Shift+K', () => {
          void handleGlobalScreenHotkey();
        });
      } catch {
        // ignore shortcut conflicts with OS/other apps
      }
    };

    syncScreenHotkeyRegistration();

    const handleGlobalCursorHotkey = () => {
      try {
        const pt = screen.getCursorScreenPoint();
        dispatchToActiveAssistantTarget(
          'kitsu:global-cursor-hotkey',
          {
            cursorX: Math.round(pt.x),
            cursorY: Math.round(pt.y),
            capturedAt: Date.now(),
          },
          { showCompanionIfHidden: true }
        );
      } catch {
        // ignore transient cursor lookup failure
      }
    };

    const ALLOWED_CURSOR_HOTKEYS = new Set([
      'Alt+Space',
      'CommandOrControl+Alt+Space',
      'CommandOrControl+Shift+Space',
    ]);

    const syncCursorHotkeyRegistration = () => {
      if (registeredCursorAccelerator) {
        try {
          globalShortcut.unregister(registeredCursorAccelerator);
        } catch {
          // ignore if not registered
        }
        registeredCursorAccelerator = null;
      }
      if (!cursorHotkeyEnabled) return;
      const desired = ALLOWED_CURSOR_HOTKEYS.has(cursorHotkeyAccelerator)
        ? cursorHotkeyAccelerator
        : 'Alt+Space';
      const candidates = [desired, 'CommandOrControl+Alt+Space', 'CommandOrControl+Shift+Space'];
      for (const accel of candidates) {
        try {
          if (globalShortcut.register(accel, () => handleGlobalCursorHotkey())) {
            registeredCursorAccelerator = accel;
            break;
          }
        } catch {
          // try fallback shortcut if OS/app holds this one
        }
      }
    };

    syncCursorHotkeyRegistration();

    clipboardPollTimer = setInterval(() => {
      if (!smartClipboardEnabled) return;
      void (async () => {
        const current = await readClipboardTextSafe();
        if (!current || current === lastClipboardText) return;
        lastClipboardText = current;

        if (ignoredClipboardText && current.trim() === ignoredClipboardText.trim()) {
          ignoredClipboardText = null;
          return;
        }
        ignoredClipboardText = null;

        const check = classifyClipboardText(current);
        if (!check.eligible) return;

        dispatchToActiveAssistantTarget('kitsu:clipboard-copied', {
          id: `clip-${Date.now()}`,
          text: check.normalizedText,
          preview: check.preview,
          kind: check.kind,
          copiedAt: Date.now(),
        });
      })();
    }, 850);

    deskFoxTracker = createDeskFoxTracker({
      getCompanionWindow: () => companionWindow,
      getCharacterSize: () => latestSize,
      initialWindowSittingEnabled: windowSittingEnabled,
      initialCursorPlayEnabled: cursorPlayEnabled,
    });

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
      setCompanionCardOpen: (open: boolean) => {
        companionCardExpanded = Boolean(open);
        deskFoxTracker?.setCardExpanded(companionCardExpanded);
        if (companionWindow && !companionWindow.isDestroyed()) {
          setCompanionCardExpanded(companionWindow, companionCardExpanded, latestSize);
        }
      },
      getWindowSittingEnabled: () => windowSittingEnabled,
      setWindowSittingEnabled: (enabled: boolean) => {
        windowSittingEnabled = Boolean(enabled);
        deskFoxTracker?.setWindowSittingEnabled(windowSittingEnabled);
        const val = windowSittingEnabled ? 1 : 0;
        patchCharacterPrefs({ window_sitting_enabled: val });
        broadcastPrefsToWindows({ window_sitting_enabled: val });
      },
      getCursorPlayEnabled: () => cursorPlayEnabled,
      setCursorPlayEnabled: (enabled: boolean) => {
        cursorPlayEnabled = Boolean(enabled);
        deskFoxTracker?.setCursorPlayEnabled(cursorPlayEnabled);
        const val = cursorPlayEnabled ? 1 : 0;
        patchCharacterPrefs({ cursor_play_enabled: val });
        broadcastPrefsToWindows({ cursor_play_enabled: val });
      },
      getAudioVibeSyncEnabled: () => audioVibeSyncEnabled,
      setAudioVibeSyncEnabled: (enabled: boolean) => {
        audioVibeSyncEnabled = Boolean(enabled);
        const val = audioVibeSyncEnabled ? 1 : 0;
        patchCharacterPrefs({ audio_vibe_sync_enabled: val });
        broadcastPrefsToWindows({ audio_vibe_sync_enabled: val });
      },
      setCompanionUserDragging: (dragging: boolean) => {
        deskFoxTracker?.setUserDragging(Boolean(dragging));
      },
      snapCompanionToActiveWindow: async () => {
        if (!windowSittingEnabled) {
          windowSittingEnabled = true;
          patchCharacterPrefs({ window_sitting_enabled: 1 });
          broadcastPrefsToWindows({ window_sitting_enabled: 1 });
        }
        return (await deskFoxTracker?.snapNow()) ?? false;
      },
      ignoreNextClipboard: (text: string) => {
        ignoredClipboardText = text;
        lastClipboardText = text;
      },
      setSmartClipboardEnabled: (enabled: boolean) => {
        smartClipboardEnabled = Boolean(enabled);
        if (smartClipboardEnabled) {
          void readClipboardTextSafe().then((txt) => {
            lastClipboardText = txt;
          });
        }
      },
      setScreenHotkeyEnabled: (enabled: boolean) => {
        screenHotkeyEnabled = Boolean(enabled);
        syncScreenHotkeyRegistration();
      },
      triggerScreenHotkeyNow: () => {
        void handleGlobalScreenHotkey();
      },
      setCursorHotkeyConfig: (cfg) => {
        if (typeof cfg.enabled === 'boolean') cursorHotkeyEnabled = cfg.enabled;
        if (typeof cfg.accelerator === 'string' && cfg.accelerator.trim()) {
          cursorHotkeyAccelerator = cfg.accelerator.trim();
        }
        syncCursorHotkeyRegistration();
      },
      triggerCursorHotkeyNow: () => {
        handleGlobalCursorHotkey();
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
          const resized = resizeCompanionWindow(companionWindow, safe, companionCardExpanded);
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
        if (companionWindow && !companionWindow.isDestroyed()) {
          deskFoxTracker?.notifyManualMove(companionWindow.getBounds());
        }
        patchCharacterPrefs({ floating_x: latestX, floating_y: latestY });
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('kitsu:character-prefs-updated', {
            floating_x: latestX,
            floating_y: latestY,
          });
        }
      },
      quitApp: () => {
        deskFoxTracker?.destroy();
        deskFoxTracker = null;
        if (clipboardPollTimer) {
          clearInterval(clipboardPollTimer);
          clipboardPollTimer = null;
        }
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
        deskFoxTracker?.destroy();
        deskFoxTracker = null;
        if (clipboardPollTimer) {
          clearInterval(clipboardPollTimer);
          clipboardPollTimer = null;
        }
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

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('before-quit', (event) => {
  isQuitting = true;
  if (appTray && !appTray.isDestroyed()) {
    appTray.destroy();
    appTray = null;
  }
  if (embeddedServer && !serverClosed) {
    event.preventDefault();
    const serverToClose = embeddedServer;
    embeddedServer = null;
    serverClosed = true;
    void serverToClose
      .close()
      .catch(() => {})
      .finally(() => {
        app.quit();
      });
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && (isQuitting || !minimizeToTray)) {
    app.quit();
  }
});
