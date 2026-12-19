import { Menu, app, clipboard, ipcMain, shell } from 'electron';
import type { BrowserWindow } from 'electron';

export function registerIpcHandlers(params: {
  serverUrl?: string;
  getMainWindow: () => BrowserWindow | null;
  ensureMainWindow?: (page?: string) => BrowserWindow | null;
  getCompanionWindow: () => BrowserWindow | null;
  getCompanionSize: () => number;
  getAlwaysOnTop: () => boolean;
  setAlwaysOnTop: (enabled: boolean) => void;
  setMinimizeToTray: (enabled: boolean) => void;
  setCompanionCardOpen: (open: boolean) => void;
  getWindowSittingEnabled: () => boolean;
  setWindowSittingEnabled: (enabled: boolean) => void;
  getCursorPlayEnabled: () => boolean;
  setCursorPlayEnabled: (enabled: boolean) => void;
  getAudioVibeSyncEnabled?: () => boolean;
  setAudioVibeSyncEnabled?: (enabled: boolean) => void;
  setCompanionUserDragging: (dragging: boolean) => void;
  snapCompanionToActiveWindow: () => Promise<boolean>;
  ignoreNextClipboard: (text: string) => void;
  setSmartClipboardEnabled: (enabled: boolean) => void;
  setScreenHotkeyEnabled: (enabled: boolean) => void;
  triggerScreenHotkeyNow?: () => void;
  setCursorHotkeyConfig?: (config: { enabled?: boolean; accelerator?: string }) => void;
  triggerCursorHotkeyNow?: () => void;
  toggleCompanion: (forceShow?: boolean, opts?: { skipPersist?: boolean }) => void;
  moveCompanion: (x: number, y: number) => void;
  resizeCompanion: (size: number, opts?: { persist?: boolean; notifySender?: boolean }) => void;
  saveCompanionPosition: (x: number, y: number) => void;
  quitApp: () => void;
}): void {
  let companionLiveVoiceActive = false;

  const openMainWindow = (page?: string): BrowserWindow | null => {
    const win = params.ensureMainWindow ? params.ensureMainWindow(page) : params.getMainWindow();
    if (!win || win.isDestroyed()) return null;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (typeof page === 'string' && page) {
      if (win.webContents.isLoading()) {
        win.webContents.once('did-finish-load', () => {
          if (!win.isDestroyed()) win.webContents.send('kitsu:navigate-page', page);
        });
      } else {
        win.webContents.send('kitsu:navigate-page', page);
      }
    }
    return win;
  };

  ipcMain.on('kitsu:open-main', (_event, page?: string) => {
    openMainWindow(page);
  });

  ipcMain.on('kitsu:open-main-chat-prompt', (_event, prompt: string) => {
    const safePrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 1200) : '';
    const win = openMainWindow('chats');
    if (win && !win.isDestroyed() && safePrompt) {
      if (win.webContents.isLoading()) {
        win.webContents.once('did-finish-load', () => {
          if (!win.isDestroyed()) win.webContents.send('kitsu:chat-prompt', safePrompt);
        });
      } else {
        win.webContents.send('kitsu:chat-prompt', safePrompt);
      }
    }
  });

  ipcMain.on('kitsu:start-break-timer', (_event, seconds: number) => {
    const safeSecs =
      typeof seconds === 'number' && Number.isFinite(seconds)
        ? Math.max(60, Math.min(3600, Math.round(seconds)))
        : 300;
    const win = params.getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('kitsu:start-break-timer', safeSecs);
    }
  });

  ipcMain.on('kitsu:toggle-companion', (_event, show?: boolean) => {
    params.toggleCompanion(typeof show === 'boolean' ? show : undefined);
  });

  ipcMain.on('kitsu:hide-companion', () => {
    params.toggleCompanion(false);
  });

  ipcMain.handle('kitsu:get-companion-visibility', () => {
    const compWin = params.getCompanionWindow();
    return Boolean(compWin && !compWin.isDestroyed() && compWin.isVisible());
  });

  ipcMain.on('kitsu:get-companion-bounds', (event) => {
    const compWin = params.getCompanionWindow();
    if (!compWin || compWin.isDestroyed()) {
      event.returnValue = null;
      return;
    }
    event.returnValue = compWin.getBounds();
  });

  ipcMain.on('kitsu:move-companion', (_event, pos: { x: number; y: number }) => {
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      params.moveCompanion(pos.x, pos.y);
    }
  });

  ipcMain.on('kitsu:resize-companion', (_event, size: number) => {
    if (typeof size === 'number' && Number.isFinite(size)) {
      params.resizeCompanion(size, { persist: false, notifySender: false });
    }
  });

  ipcMain.on('kitsu:show-companion-menu', (_event, opts?: { currentSize?: number }) => {
    const compWin = params.getCompanionWindow();
    if (!compWin || compWin.isDestroyed()) return;

    const currentSize =
      typeof opts?.currentSize === 'number' && Number.isFinite(opts.currentSize)
        ? opts.currentSize
        : params.getCompanionSize();

    const applyMenuSize = (val: number) => {
      params.resizeCompanion(val, { persist: true, notifySender: true });
      if (!compWin.isDestroyed()) {
        compWin.webContents.send('kitsu:companion-action', { type: 'size', size: val });
      }
    };

    const template: Electron.MenuItemConstructorOptions[] = [
      {
        label: 'Open Kitsu',
        click: () => openMainWindow(),
      },
      {
        label: 'Chat with Kitsu',
        click: () => openMainWindow('chats'),
      },
      {
        label: 'Live Voice',
        type: 'checkbox',
        checked: companionLiveVoiceActive,
        click: () => {
          const win = params.ensureMainWindow ? params.ensureMainWindow() : params.getMainWindow();
          if (win && !win.isDestroyed()) {
            if (win.webContents.isLoading()) {
              win.webContents.once('did-finish-load', () => {
                if (!win.isDestroyed()) win.webContents.send('kitsu:toggle-live-voice');
              });
            } else {
              win.webContents.send('kitsu:toggle-live-voice');
            }
          }
        },
      },
      {
        label: 'Help with Current Screen (Ctrl+Shift+K)',
        click: () => {
          if (params.triggerScreenHotkeyNow) {
            params.triggerScreenHotkeyNow();
          } else if (!compWin.isDestroyed()) {
            compWin.webContents.send('kitsu:companion-action', { type: 'screen_help' });
          }
        },
      },
      {
        label: 'Cheer Up Kitsu',
        click: () => {
          if (!compWin.isDestroyed()) {
            compWin.webContents.send('kitsu:companion-action', { type: 'cheer' });
          }
        },
      },
      { type: 'separator' },
      {
        label: 'Floating Size',
        submenu: [
          {
            label: 'Small (130px)',
            type: 'radio',
            checked: currentSize <= 155,
            click: () => applyMenuSize(130),
          },
          {
            label: 'Medium (180px)',
            type: 'radio',
            checked: currentSize > 155 && currentSize <= 205,
            click: () => applyMenuSize(180),
          },
          {
            label: 'Large (230px)',
            type: 'radio',
            checked: currentSize > 205 && currentSize <= 255,
            click: () => applyMenuSize(230),
          },
          {
            label: 'Extra Large (280px)',
            type: 'radio',
            checked: currentSize > 255,
            click: () => applyMenuSize(280),
          },
        ],
      },
      {
        label: 'Always on Top',
        type: 'checkbox',
        checked: params.getAlwaysOnTop(),
        click: (menuItem) => {
          params.setAlwaysOnTop(menuItem.checked);
        },
      },
      {
        label: 'Sit on Active Window',
        type: 'checkbox',
        checked: params.getWindowSittingEnabled(),
        click: (menuItem) => {
          params.setWindowSittingEnabled(menuItem.checked);
        },
      },
      {
        label: 'Follow Mouse Cursor',
        type: 'checkbox',
        checked: params.getCursorPlayEnabled(),
        click: (menuItem) => {
          params.setCursorPlayEnabled(menuItem.checked);
        },
      },
      {
        label: 'Audio Beat Vibe',
        type: 'checkbox',
        checked: params.getAudioVibeSyncEnabled ? params.getAudioVibeSyncEnabled() : true,
        click: (menuItem) => {
          params.setAudioVibeSyncEnabled?.(menuItem.checked);
        },
      },
      {
        label: 'Snap to Window Now',
        click: () => {
          void params.snapCompanionToActiveWindow();
        },
      },
      { type: 'separator' },
      {
        label: 'Hide Floating Kitsu',
        click: () => params.toggleCompanion(false),
      },
      {
        label: 'Exit Kitsu',
        click: () => params.quitApp(),
      },
    ];

    const menu = Menu.buildFromTemplate(template);
    menu.popup({ window: compWin });
  });

  ipcMain.on('kitsu:sync-emotion', (event, emotion: string) => {
    const mainWin = params.getMainWindow();
    const compWin = params.getCompanionWindow();
    if (mainWin && !mainWin.isDestroyed() && mainWin.webContents.id !== event.sender.id) {
      mainWin.webContents.send('kitsu:emotion-updated', emotion);
    }
    if (compWin && !compWin.isDestroyed() && compWin.webContents.id !== event.sender.id) {
      compWin.webContents.send('kitsu:emotion-updated', emotion);
    }
  });

  ipcMain.on('kitsu:sync-character-prefs', (event, prefs: Record<string, number | string>) => {
    if (!prefs || typeof prefs !== 'object') return;
    const mainWin = params.getMainWindow();
    const compWin = params.getCompanionWindow();

    if (
      typeof prefs.floating_size === 'number' &&
      Number.isFinite(prefs.floating_size) &&
      Math.round(prefs.floating_size) !== params.getCompanionSize()
    ) {
      params.resizeCompanion(prefs.floating_size, { persist: false, notifySender: false });
    }
    if (typeof prefs.floating_enabled === 'number') {
      params.toggleCompanion(prefs.floating_enabled === 1, { skipPersist: true });
    }
    if (typeof prefs.window_sitting_enabled === 'number') {
      params.setWindowSittingEnabled(prefs.window_sitting_enabled === 1);
    }
    if (typeof prefs.cursor_play_enabled === 'number') {
      params.setCursorPlayEnabled(prefs.cursor_play_enabled === 1);
    }
    if (typeof prefs.audio_vibe_sync_enabled === 'number') {
      params.setAudioVibeSyncEnabled?.(prefs.audio_vibe_sync_enabled === 1);
    }

    if (mainWin && !mainWin.isDestroyed() && mainWin.webContents.id !== event.sender.id) {
      mainWin.webContents.send('kitsu:character-prefs-updated', prefs);
    }
    if (compWin && !compWin.isDestroyed() && compWin.webContents.id !== event.sender.id) {
      compWin.webContents.send('kitsu:character-prefs-updated', prefs);
    }
  });

  ipcMain.on(
    'kitsu:sync-voice-state',
    (
      event,
      state: { isSpeaking: boolean; isLiveVoiceActive: boolean; mouthLevel: number }
    ) => {
      companionLiveVoiceActive = Boolean(state?.isLiveVoiceActive);
      const mainWin = params.getMainWindow();
      const compWin = params.getCompanionWindow();
      if (mainWin && !mainWin.isDestroyed() && mainWin.webContents.id !== event.sender.id) {
        mainWin.webContents.send('kitsu:voice-state-updated', state);
      }
      if (compWin && !compWin.isDestroyed() && compWin.webContents.id !== event.sender.id) {
        compWin.webContents.send('kitsu:voice-state-updated', state);
      }
    }
  );

  ipcMain.on('kitsu:sync-audio-vibe', (event, telemetry: Record<string, unknown>) => {
    if (!telemetry || typeof telemetry !== 'object') return;
    const mainWin = params.getMainWindow();
    const compWin = params.getCompanionWindow();
    if (mainWin && !mainWin.isDestroyed() && mainWin.webContents.id !== event.sender.id) {
      mainWin.webContents.send('kitsu:audio-vibe-updated', telemetry);
    }
    if (compWin && !compWin.isDestroyed() && compWin.webContents.id !== event.sender.id) {
      compWin.webContents.send('kitsu:audio-vibe-updated', telemetry);
    }
  });

  ipcMain.handle('kitsu:is-main-visible', () => {
    const mainWin = params.getMainWindow();
    return Boolean(mainWin && !mainWin.isDestroyed() && mainWin.isVisible() && !mainWin.isMinimized());
  });

  ipcMain.on('kitsu:sync-conversation-busy', (event, busy: boolean) => {
    const mainWin = params.getMainWindow();
    const compWin = params.getCompanionWindow();
    const next = Boolean(busy);
    if (mainWin && !mainWin.isDestroyed() && mainWin.webContents.id !== event.sender.id) {
      mainWin.webContents.send('kitsu:conversation-busy-updated', next);
    }
    if (compWin && !compWin.isDestroyed() && compWin.webContents.id !== event.sender.id) {
      compWin.webContents.send('kitsu:conversation-busy-updated', next);
    }
  });

  ipcMain.on('kitsu:sync-autonomous-state', (event, snapshot: Record<string, unknown>) => {
    if (!snapshot || typeof snapshot !== 'object') return;
    const mainWin = params.getMainWindow();
    const compWin = params.getCompanionWindow();
    if (mainWin && !mainWin.isDestroyed() && mainWin.webContents.id !== event.sender.id) {
      mainWin.webContents.send('kitsu:autonomous-state-updated', snapshot);
    }
    if (compWin && !compWin.isDestroyed() && compWin.webContents.id !== event.sender.id) {
      compWin.webContents.send('kitsu:autonomous-state-updated', snapshot);
    }
  });

  ipcMain.on('kitsu:sync-proactive-checkin', (event, payload: Record<string, unknown> | null) => {
    const mainWin = params.getMainWindow();
    const compWin = params.getCompanionWindow();
    const safePayload = payload && typeof payload === 'object' ? payload : null;
    if (mainWin && !mainWin.isDestroyed() && mainWin.webContents.id !== event.sender.id) {
      mainWin.webContents.send('kitsu:proactive-checkin-updated', safePayload);
    }
    if (compWin && !compWin.isDestroyed() && compWin.webContents.id !== event.sender.id) {
      compWin.webContents.send('kitsu:proactive-checkin-updated', safePayload);
    }
  });

  ipcMain.on('kitsu:sync-pc-action', (event, payload: Record<string, unknown> | null) => {
    const mainWin = params.getMainWindow();
    const compWin = params.getCompanionWindow();
    const safePayload = payload && typeof payload === 'object' ? payload : null;
    if (mainWin && !mainWin.isDestroyed() && mainWin.webContents.id !== event.sender.id) {
      mainWin.webContents.send('kitsu:pc-action-updated', safePayload);
    }
    if (compWin && !compWin.isDestroyed() && compWin.webContents.id !== event.sender.id) {
      compWin.webContents.send('kitsu:pc-action-updated', safePayload);
    }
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
      if (app.isPackaged) {
        const exePath = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
        app.setLoginItemSettings({
          openAtLogin: Boolean(enabled),
          path: exePath,
        });
      } else {
        app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
      }
    }
  });

  ipcMain.on('kitsu:set-minimize-to-tray', (_event, enabled: boolean) => {
    params.setMinimizeToTray(Boolean(enabled));
  });

  ipcMain.on('kitsu:set-companion-card-open', (_event, open: boolean) => {
    params.setCompanionCardOpen(Boolean(open));
  });

  ipcMain.on('kitsu:set-companion-dragging', (_event, dragging: boolean) => {
    params.setCompanionUserDragging(Boolean(dragging));
  });

  ipcMain.handle('kitsu:snap-companion-window', async () => {
    return params.snapCompanionToActiveWindow();
  });

  ipcMain.on('kitsu:copy-text', (_event, text: string) => {
    if (typeof text === 'string' && text.length > 0) {
      params.ignoreNextClipboard(text);
      void clipboard.writeText(text);
    }
  });

  ipcMain.on('kitsu:ignore-next-clipboard', (_event, text: string) => {
    if (typeof text === 'string' && text.length > 0) {
      params.ignoreNextClipboard(text);
    }
  });

  ipcMain.on('kitsu:set-smart-clipboard', (_event, enabled: boolean) => {
    params.setSmartClipboardEnabled(Boolean(enabled));
  });

  ipcMain.on('kitsu:set-screen-hotkey', (_event, enabled: boolean) => {
    params.setScreenHotkeyEnabled(Boolean(enabled));
  });

  ipcMain.on('kitsu:trigger-screen-hotkey', () => {
    params.triggerScreenHotkeyNow?.();
  });

  ipcMain.on('kitsu:set-cursor-hotkey', (_event, cfg: { enabled?: boolean; accelerator?: string }) => {
    if (cfg && typeof cfg === 'object') {
      params.setCursorHotkeyConfig?.({
        enabled: typeof cfg.enabled === 'boolean' ? cfg.enabled : undefined,
        accelerator: typeof cfg.accelerator === 'string' ? cfg.accelerator : undefined,
      });
    }
  });

  ipcMain.on('kitsu:trigger-cursor-hotkey', () => {
    params.triggerCursorHotkeyNow?.();
  });

  ipcMain.on('kitsu:quit', () => {
    params.quitApp();
  });

  const serverBaseUrl = params.serverUrl || process.env.KITSU_SERVER_URL || 'http://127.0.0.1:3000';

  ipcMain.handle('kitsu:memory-diagnostics', async () => {
    const resp = await fetch(`${serverBaseUrl}/api/memories/diagnostics`);
    if (!resp.ok) throw new Error(`Diagnostics request failed (${resp.status})`);
    return resp.json();
  });

  ipcMain.handle('kitsu:memory-search', async (_event, query: string) => {
    const q = typeof query === 'string' ? query.slice(0, 200) : '';
    const resp = await fetch(`${serverBaseUrl}/api/memories?search=${encodeURIComponent(q)}`);
    if (!resp.ok) throw new Error(`Memory search failed (${resp.status})`);
    return resp.json();
  });

  ipcMain.handle('kitsu:memory-consolidate', async (_event, runAiBatch?: boolean) => {
    const resp = await fetch(`${serverBaseUrl}/api/memories/consolidate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runAiBatch: Boolean(runAiBatch) }),
    });
    if (!resp.ok) throw new Error(`Memory consolidation failed (${resp.status})`);
    return resp.json();
  });

  ipcMain.handle('kitsu:memory-export', async () => {
    const resp = await fetch(`${serverBaseUrl}/api/memories/export`);
    if (!resp.ok) throw new Error(`Memory export failed (${resp.status})`);
    return resp.json();
  });

  ipcMain.handle('kitsu:pc-status', async () => {
    const resp = await fetch(`${serverBaseUrl}/api/pc/status`);
    if (!resp.ok) throw new Error(`PC status failed (${resp.status})`);
    return resp.json();
  });

  ipcMain.handle('kitsu:pc-command', async (_event, payload: { text: string; source?: string }) => {
    const text = typeof payload?.text === 'string' ? payload.text.slice(0, 600) : '';
    const source = payload?.source === 'chat' || payload?.source === 'ui' ? payload.source : 'voice';
    const resp = await fetch(`${serverBaseUrl}/api/pc/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, source }),
    });
    if (!resp.ok) throw new Error(`PC command failed (${resp.status})`);
    return resp.json();
  });

  ipcMain.handle('kitsu:pc-confirm', async (_event, payload: { confirmationId: string; approved: boolean }) => {
    const confirmationId = typeof payload?.confirmationId === 'string' ? payload.confirmationId : '';
    const resp = await fetch(`${serverBaseUrl}/api/pc/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmationId, approved: Boolean(payload?.approved) }),
    });
    if (!resp.ok) throw new Error(`PC confirmation failed (${resp.status})`);
    return resp.json();
  });

  ipcMain.handle('kitsu:pc-emergency-stop', async (_event, active: boolean) => {
    const resp = await fetch(`${serverBaseUrl}/api/pc/emergency-stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: Boolean(active) }),
    });
    if (!resp.ok) throw new Error(`Emergency stop toggle failed (${resp.status})`);
    return resp.json();
  });

  ipcMain.handle('kitsu:pc-history', async (_event, limit?: number) => {
    const safeLimit = typeof limit === 'number' && Number.isFinite(limit) ? Math.min(200, Math.max(1, limit)) : 50;
    const resp = await fetch(`${serverBaseUrl}/api/pc/history?limit=${safeLimit}`);
    if (!resp.ok) throw new Error(`PC history failed (${resp.status})`);
    return resp.json();
  });

  ipcMain.handle('kitsu:desk-trash-inspect', async (_event, paths: unknown) => {
    const safePaths = Array.isArray(paths)
      ? paths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, 10)
      : [];
    const resp = await fetch(`${serverBaseUrl}/api/pc/desk-trash/inspect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths: safePaths }),
    });
    return resp.json();
  });

  ipcMain.handle('kitsu:desk-trash-recycle', async (_event, paths: unknown) => {
    const safePaths = Array.isArray(paths)
      ? paths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, 10)
      : [];
    const resp = await fetch(`${serverBaseUrl}/api/pc/desk-trash/recycle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths: safePaths }),
    });
    return resp.json();
  });
}
