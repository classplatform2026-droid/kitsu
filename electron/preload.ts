import { contextBridge, ipcRenderer, webUtils } from 'electron';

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

const ALLOWED_PAGES = new Set(['dashboard', 'chats', 'tools', 'mcp', 'memory', 'character', 'settings']);

const NUMERIC_PREF_KEYS = new Set([
  'character_size',
  'floating_size',
  'animation_speed',
  'idle_breathing',
  'gentle_floating',
  'blinking',
  'tail_wagging',
  'ear_movement',
  'head_tilting',
  'floating_enabled',
  'floating_x',
  'floating_y',
  'window_sitting_enabled',
  'cursor_play_enabled',
  'audio_vibe_sync_enabled',
  'beat_sensitivity',
]);

const ALLOWED_BEAT_SOURCES = new Set(['off', 'system', 'mic', 'ambient']);
const ALLOWED_BEAT_VIBES = new Set(['music', 'cinema', 'match', 'idle']);
const ALLOWED_BEAT_STYLES = new Set(['auto', 'lofi', 'edm', 'acoustic', 'cinema', 'match']);

function clampFinite(val: unknown, min: number, max: number, fallback = 0): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val * 100) / 100));
}

function sanitizeAudioBeatTelemetry(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const source = typeof obj.source === 'string' && ALLOWED_BEAT_SOURCES.has(obj.source) ? obj.source : 'off';
  const vibe = typeof obj.vibe === 'string' && ALLOWED_BEAT_VIBES.has(obj.vibe) ? obj.vibe : 'idle';
  const style = typeof obj.style === 'string' && ALLOWED_BEAT_STYLES.has(obj.style) ? obj.style : 'auto';
  return {
    active: Boolean(obj.active),
    source: source as 'off' | 'system' | 'mic' | 'ambient',
    vibe: vibe as 'music' | 'cinema' | 'match' | 'idle',
    style: style as 'auto' | 'lofi' | 'edm' | 'acoustic' | 'cinema' | 'match',
    energy: clampFinite(obj.energy, 0, 1, 0),
    bass: clampFinite(obj.bass, 0, 1, 0),
    mid: clampFinite(obj.mid, 0, 1, 0),
    high: clampFinite(obj.high, 0, 1, 0),
    beatPulse: clampFinite(obj.beatPulse, 0, 1, 0),
    snarePulse: clampFinite(obj.snarePulse, 0, 1, 0),
    hiHatPulse: clampFinite(obj.hiHatPulse, 0, 1, 0),
    buildupLevel: clampFinite(obj.buildupLevel, 0, 1, 0),
    dropActive: Boolean(obj.dropActive),
    isSilent: Boolean(obj.isSilent),
    bpm: Math.round(clampFinite(obj.bpm, 0, 220, 0)),
    beatCount: Math.max(0, Math.round(clampFinite(obj.beatCount, 0, 1_000_000_000, 0))),
    earGrooveDeg: clampFinite(obj.earGrooveDeg, -25, 25, 0),
    tailGrooveDeg: clampFinite(obj.tailGrooveDeg, -30, 30, 0),
    headBobDeg: clampFinite(obj.headBobDeg, -20, 20, 0),
    headBounceY: clampFinite(obj.headBounceY, -20, 10, 0),
    pawGrooveDeg: clampFinite(obj.pawGrooveDeg, -30, 30, 0),
    scarfSnapDeg: clampFinite(obj.scarfSnapDeg, -20, 20, 0),
  };
}

function sanitizeCharacterPrefs(raw: unknown): Record<string, number | string> {
  if (!raw || typeof raw !== 'object') return {};
  const clean: Record<string, number | string> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (NUMERIC_PREF_KEYS.has(key) && typeof val === 'number' && Number.isFinite(val)) {
      clean[key] = val;
    } else if (key === 'beat_style' && typeof val === 'string' && ALLOWED_BEAT_STYLES.has(val)) {
      clean[key] = val;
    }
  }
  return clean;
}

contextBridge.exposeInMainWorld('kitsuDesktop', {
  isElectron: true,
  openMainWindow: (page?: string) => {
    const safePage = typeof page === 'string' && ALLOWED_PAGES.has(page) ? page : undefined;
    ipcRenderer.send('kitsu:open-main', safePage);
  },
  openMainChat: () => ipcRenderer.send('kitsu:open-main', 'chats'),
  openMainChatWithPrompt: (prompt: string) => {
    if (typeof prompt === 'string' && prompt.trim().length > 0) {
      ipcRenderer.send('kitsu:open-main-chat-prompt', prompt.trim().slice(0, 1200));
    } else {
      ipcRenderer.send('kitsu:open-main', 'chats');
    }
  },
  onNavigatePage: (callback: (page: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, page: string) => {
      if (typeof page === 'string' && ALLOWED_PAGES.has(page)) {
        callback(page);
      }
    };
    ipcRenderer.on('kitsu:navigate-page', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:navigate-page', listener);
    };
  },
  onChatPrompt: (callback: (prompt: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, prompt: string) => {
      if (typeof prompt === 'string' && prompt.trim().length > 0) {
        callback(prompt);
      }
    };
    ipcRenderer.on('kitsu:chat-prompt', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:chat-prompt', listener);
    };
  },
  onToggleLiveVoice: (callback: () => void) => {
    const listener = () => {
      callback();
    };
    ipcRenderer.on('kitsu:toggle-live-voice', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:toggle-live-voice', listener);
    };
  },
  startBreakTimerInMain: (seconds: number) => {
    const safeSecs =
      typeof seconds === 'number' && Number.isFinite(seconds)
        ? Math.max(60, Math.min(3600, Math.round(seconds)))
        : 300;
    ipcRenderer.send('kitsu:start-break-timer', safeSecs);
  },
  onStartBreakTimer: (callback: (seconds: number) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, seconds: number) => {
      if (typeof seconds === 'number' && Number.isFinite(seconds)) {
        callback(Math.max(60, Math.min(3600, Math.round(seconds))));
      }
    };
    ipcRenderer.on('kitsu:start-break-timer', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:start-break-timer', listener);
    };
  },
  toggleCompanion: (show?: boolean) =>
    ipcRenderer.send('kitsu:toggle-companion', typeof show === 'boolean' ? show : undefined),
  hideCompanion: () => ipcRenderer.send('kitsu:hide-companion'),
  getCompanionVisibility: () =>
    ipcRenderer.invoke('kitsu:get-companion-visibility') as Promise<boolean>,
  onCompanionVisibilityChange: (callback: (visible: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, visible: boolean) => {
      callback(Boolean(visible));
    };
    ipcRenderer.on('kitsu:companion-visibility', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:companion-visibility', listener);
    };
  },
  getCompanionBounds: () =>
    ipcRenderer.sendSync('kitsu:get-companion-bounds') as {
      x: number;
      y: number;
      width: number;
      height: number;
    } | null,
  moveCompanion: (x: number, y: number) => {
    if (Number.isFinite(x) && Number.isFinite(y)) {
      ipcRenderer.send('kitsu:move-companion', { x: Math.round(x), y: Math.round(y) });
    }
  },
  resizeCompanion: (size: number) => {
    if (Number.isFinite(size)) {
      ipcRenderer.send('kitsu:resize-companion', Math.round(size));
    }
  },
  showCompanionMenu: (opts?: { currentSize?: number }) => {
    const currentSize =
      typeof opts?.currentSize === 'number' && Number.isFinite(opts.currentSize)
        ? Math.round(opts.currentSize)
        : undefined;
    ipcRenderer.send('kitsu:show-companion-menu', { currentSize });
  },
  onCompanionAction: (
    callback: (action: { type: 'cheer' | 'size' | 'screen_help'; size?: number }) => void
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      action: { type: 'cheer' | 'size' | 'screen_help'; size?: number }
    ) => {
      if (
        action &&
        (action.type === 'cheer' || action.type === 'size' || action.type === 'screen_help')
      ) {
        callback(action);
      }
    };
    ipcRenderer.on('kitsu:companion-action', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:companion-action', listener);
    };
  },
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
  syncCharacterPrefs: (prefs: Record<string, unknown>) => {
    const clean = sanitizeCharacterPrefs(prefs);
    if (Object.keys(clean).length > 0) {
      ipcRenderer.send('kitsu:sync-character-prefs', clean);
    }
  },
  onCharacterPrefsUpdate: (callback: (prefs: Record<string, number | string>) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      prefs: Record<string, number | string>
    ) => {
      const clean = sanitizeCharacterPrefs(prefs);
      if (Object.keys(clean).length > 0) {
        callback(clean);
      }
    };
    ipcRenderer.on('kitsu:character-prefs-updated', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:character-prefs-updated', listener);
    };
  },
  syncVoiceState: (state: {
    isSpeaking: boolean;
    isLiveVoiceActive: boolean;
    mouthLevel: number;
  }) => {
    if (!state || typeof state !== 'object') return;
    ipcRenderer.send('kitsu:sync-voice-state', {
      isSpeaking: Boolean(state.isSpeaking),
      isLiveVoiceActive: Boolean(state.isLiveVoiceActive),
      mouthLevel:
        typeof state.mouthLevel === 'number' && Number.isFinite(state.mouthLevel)
          ? Math.max(0, Math.min(1, state.mouthLevel))
          : 0,
    });
  },
  onVoiceStateUpdate: (
    callback: (state: {
      isSpeaking: boolean;
      isLiveVoiceActive: boolean;
      mouthLevel: number;
    }) => void
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      state: { isSpeaking: boolean; isLiveVoiceActive: boolean; mouthLevel: number }
    ) => {
      if (state && typeof state === 'object') {
        callback({
          isSpeaking: Boolean(state.isSpeaking),
          isLiveVoiceActive: Boolean(state.isLiveVoiceActive),
          mouthLevel:
            typeof state.mouthLevel === 'number' && Number.isFinite(state.mouthLevel)
              ? state.mouthLevel
              : 0,
        });
      }
    };
    ipcRenderer.on('kitsu:voice-state-updated', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:voice-state-updated', listener);
    };
  },
  syncAudioVibe: (telemetry: unknown) => {
    const clean = sanitizeAudioBeatTelemetry(telemetry);
    if (clean) {
      ipcRenderer.send('kitsu:sync-audio-vibe', clean);
    }
  },
  onAudioVibeUpdate: (
    callback: (telemetry: NonNullable<ReturnType<typeof sanitizeAudioBeatTelemetry>>) => void
  ) => {
    const listener = (_event: Electron.IpcRendererEvent, raw: unknown) => {
      const clean = sanitizeAudioBeatTelemetry(raw);
      if (clean) {
        callback(clean);
      }
    };
    ipcRenderer.on('kitsu:audio-vibe-updated', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:audio-vibe-updated', listener);
    };
  },
  isMainWindowVisible: () => ipcRenderer.invoke('kitsu:is-main-visible') as Promise<boolean>,
  syncConversationBusy: (busy: boolean) => {
    ipcRenderer.send('kitsu:sync-conversation-busy', Boolean(busy));
  },
  onConversationBusyUpdate: (callback: (busy: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, busy: boolean) => {
      callback(Boolean(busy));
    };
    ipcRenderer.on('kitsu:conversation-busy-updated', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:conversation-busy-updated', listener);
    };
  },
  syncAutonomousState: (snapshot: unknown) => {
    if (snapshot && typeof snapshot === 'object') {
      ipcRenderer.send('kitsu:sync-autonomous-state', snapshot);
    }
  },
  onAutonomousStateUpdate: (callback: (snapshot: Record<string, unknown>) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: Record<string, unknown>) => {
      if (snapshot && typeof snapshot === 'object') {
        callback(snapshot);
      }
    };
    ipcRenderer.on('kitsu:autonomous-state-updated', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:autonomous-state-updated', listener);
    };
  },
  syncProactiveCheckIn: (payload: unknown) => {
    ipcRenderer.send('kitsu:sync-proactive-checkin', payload ?? null);
  },
  onProactiveCheckInUpdate: (callback: (payload: Record<string, unknown> | null) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: Record<string, unknown> | null) => {
      callback(payload && typeof payload === 'object' ? payload : null);
    };
    ipcRenderer.on('kitsu:proactive-checkin-updated', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:proactive-checkin-updated', listener);
    };
  },
  syncPcAction: (payload: unknown) => {
    ipcRenderer.send('kitsu:sync-pc-action', payload && typeof payload === 'object' ? payload : null);
  },
  onPcActionUpdate: (callback: (payload: Record<string, unknown> | null) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: Record<string, unknown> | null) => {
      callback(payload && typeof payload === 'object' ? payload : null);
    };
    ipcRenderer.on('kitsu:pc-action-updated', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:pc-action-updated', listener);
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
  setMinimizeToTray: (enabled: boolean) => {
    ipcRenderer.send('kitsu:set-minimize-to-tray', Boolean(enabled));
  },
  setCompanionCardOpen: (open: boolean) => {
    ipcRenderer.send('kitsu:set-companion-card-open', Boolean(open));
  },
  setDeskFoxDragging: (dragging: boolean) => {
    ipcRenderer.send('kitsu:set-companion-dragging', Boolean(dragging));
  },
  snapCompanionToWindow: () =>
    ipcRenderer.invoke('kitsu:snap-companion-window') as Promise<boolean>,
  onDeskFoxTelemetry: (
    callback: (telemetry: {
      isPerched: boolean;
      edgeZone: 'titlebar' | 'top-workarea' | 'none';
      targetWindowLabel: string | null;
      gazeOffset: { x: number; y: number };
      cursorDistancePx: number;
      cursorPlayHeat: number;
      isCursorPlaying: boolean;
      curiosityTilt: number;
      pointerSpeedPxPerSec: number;
    }) => void
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      telemetry: {
        isPerched: boolean;
        edgeZone: 'titlebar' | 'top-workarea' | 'none';
        targetWindowLabel: string | null;
        gazeOffset: { x: number; y: number };
        cursorDistancePx: number;
        cursorPlayHeat: number;
        isCursorPlaying: boolean;
        curiosityTilt: number;
        pointerSpeedPxPerSec: number;
      }
    ) => {
      if (telemetry && typeof telemetry === 'object') {
        callback(telemetry);
      }
    };
    ipcRenderer.on('kitsu:desk-fox-telemetry', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:desk-fox-telemetry', listener);
    };
  },
  extractDroppedFilePaths: (files: File[]) => {
    if (!Array.isArray(files)) return [];
    const resolved: string[] = [];
    for (const file of files.slice(0, 10)) {
      if (!file) continue;
      try {
        const filePath =
          typeof webUtils?.getPathForFile === 'function'
            ? webUtils.getPathForFile(file)
            : (file as File & { path?: string }).path || '';
        if (typeof filePath === 'string' && filePath.trim().length > 0) {
          resolved.push(filePath.trim());
        }
      } catch {
        // ignore non-native file handles
      }
    }
    return resolved;
  },
  inspectDroppedTrash: (paths: string[]) =>
    ipcRenderer.invoke('kitsu:desk-trash-inspect', Array.isArray(paths) ? paths.slice(0, 10) : []),
  confirmDroppedTrash: (paths: string[]) =>
    ipcRenderer.invoke('kitsu:desk-trash-recycle', Array.isArray(paths) ? paths.slice(0, 10) : []),
  copyText: (text: string) => {
    if (typeof text === 'string' && text.length > 0) {
      ipcRenderer.send('kitsu:copy-text', text.slice(0, 20000));
    }
  },
  ignoreNextClipboard: (text: string) => {
    if (typeof text === 'string' && text.length > 0) {
      ipcRenderer.send('kitsu:ignore-next-clipboard', text.slice(0, 20000));
    }
  },
  setSmartClipboardEnabled: (enabled: boolean) => {
    ipcRenderer.send('kitsu:set-smart-clipboard', Boolean(enabled));
  },
  setScreenHotkeyEnabled: (enabled: boolean) => {
    ipcRenderer.send('kitsu:set-screen-hotkey', Boolean(enabled));
  },
  triggerScreenHotkey: () => {
    ipcRenderer.send('kitsu:trigger-screen-hotkey');
  },
  setCursorHotkeyConfig: (config: { enabled?: boolean; accelerator?: string }) => {
    ipcRenderer.send('kitsu:set-cursor-hotkey', {
      enabled: typeof config?.enabled === 'boolean' ? config.enabled : undefined,
      accelerator: typeof config?.accelerator === 'string' ? config.accelerator : undefined,
    });
  },
  triggerCursorHotkey: () => {
    ipcRenderer.send('kitsu:trigger-cursor-hotkey');
  },
  onClipboardCopied: (
    callback: (payload: {
      id: string;
      text: string;
      preview: string;
      kind: 'code' | 'error' | 'bengali' | 'english' | 'text';
      copiedAt: number;
    }) => void
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: {
        id: string;
        text: string;
        preview: string;
        kind: 'code' | 'error' | 'bengali' | 'english' | 'text';
        copiedAt: number;
      }
    ) => {
      if (payload && typeof payload.text === 'string' && payload.text.trim()) {
        callback(payload);
      }
    };
    ipcRenderer.on('kitsu:clipboard-copied', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:clipboard-copied', listener);
    };
  },
  onGlobalScreenHotkey: (
    callback: (payload: {
      imageBase64: string;
      mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
      capturedAt: number;
    }) => void
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { imageBase64: string; mimeType: string; capturedAt: number }
    ) => {
      if (payload && typeof payload.imageBase64 === 'string' && payload.imageBase64.length > 0) {
        const mimeType =
          payload.mimeType === 'image/png' || payload.mimeType === 'image/webp'
            ? payload.mimeType
            : 'image/jpeg';
        callback({
          imageBase64: payload.imageBase64,
          mimeType,
          capturedAt: payload.capturedAt,
        });
      }
    };
    ipcRenderer.on('kitsu:global-screen-hotkey', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:global-screen-hotkey', listener);
    };
  },
  onGlobalCursorHotkey: (
    callback: (payload: { cursorX: number; cursorY: number; capturedAt: number }) => void
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { cursorX: number; cursorY: number; capturedAt: number }
    ) => {
      if (payload && typeof payload.capturedAt === 'number') {
        callback({
          cursorX: Number(payload.cursorX) || 0,
          cursorY: Number(payload.cursorY) || 0,
          capturedAt: payload.capturedAt,
        });
      }
    };
    ipcRenderer.on('kitsu:global-cursor-hotkey', listener);
    return () => {
      ipcRenderer.removeListener('kitsu:global-cursor-hotkey', listener);
    };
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
