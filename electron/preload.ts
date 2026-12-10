import { contextBridge, ipcRenderer } from 'electron';

const ALLOWED_EMOTIONS = new Set([
  'neutral',
  'happy',
  'excited',
  'sad',
  'angry',
  'shy',
  'sleepy',
  'thinking',
  'surprised',
  'caring',
]);

contextBridge.exposeInMainWorld('kitsuDesktop', {
  isElectron: true,
  openMainWindow: () => ipcRenderer.send('kitsu:open-main'),
  toggleCompanion: (show?: boolean) => ipcRenderer.send('kitsu:toggle-companion', show),
  hideCompanion: () => ipcRenderer.send('kitsu:hide-companion'),
  quitApp: () => ipcRenderer.send('kitsu:quit'),
  syncEmotion: (emotion: string) => {
    if (ALLOWED_EMOTIONS.has(emotion)) {
      ipcRenderer.send('kitsu:sync-emotion', emotion);
    }
  },
  onEmotionUpdate: (callback: (emotion: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, emotion: string) => {
      if (ALLOWED_EMOTIONS.has(emotion)) {
        callback(emotion);
      }
    };
    ipcRenderer.on('kitsu:emotion-updated', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:emotion-updated', listener);
    };
  },
  saveCompanionPosition: (x: number, y: number) => {
    if (Number.isFinite(x) && Number.isFinite(y)) {
      ipcRenderer.send('kitsu:save-companion-pos', { x: Math.round(x), y: Math.round(y) });
    }
  },
  openExternalUrl: (url: string) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      ipcRenderer.send('kitsu:open-external', url);
    }
  },
  setStartWithWindows: (enabled: boolean) => {
    ipcRenderer.send('kitsu:set-startup', Boolean(enabled));
  },
  memory: {
    getDiagnostics: () => ipcRenderer.invoke('kitsu:memory-diagnostics'),
    search: (query: string) => ipcRenderer.invoke('kitsu:memory-search', query),
    consolidate: (runAiBatch?: boolean) => ipcRenderer.invoke('kitsu:memory-consolidate', Boolean(runAiBatch)),
    exportAll: () => ipcRenderer.invoke('kitsu:memory-export'),
  },
  pc: {
    getStatus: () => ipcRenderer.invoke('kitsu:pc-status'),
    runCommand: (text: string, source: 'voice' | 'chat' | 'ui' = 'voice') =>
      ipcRenderer.invoke('kitsu:pc-command', { text, source }),
    confirmAction: (confirmationId: string, approved: boolean) =>
      ipcRenderer.invoke('kitsu:pc-confirm', { confirmationId, approved }),
    emergencyStop: (active: boolean) => ipcRenderer.invoke('kitsu:pc-emergency-stop', Boolean(active)),
    getHistory: (limit?: number) => ipcRenderer.invoke('kitsu:pc-history', limit),
  },
});
