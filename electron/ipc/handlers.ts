import { app, ipcMain, shell } from 'electron';
import type { BrowserWindow } from 'electron';

export function registerIpcHandlers(params: {
  serverUrl?: string;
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
}
