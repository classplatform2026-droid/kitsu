import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { api } from '../services/apiClient';
import {
  cacheWorkspaceSnapshot,
  clearOfflineMutation,
  enqueueOfflineMutation,
  getCachedWorkspaceSnapshot,
  listOfflineMutations,
} from '../services/offline/indexedDbStore';
import {
  AutonomousActivityController,
  type ActiveMiniActivityId,
  type AutonomousActivitySnapshot,
} from '../services/activity/autonomousActivityScheduler';
import {
  loadGameMemory,
  recordGameOutcome,
  resetGameMemory,
  saveGameMemory,
} from '../services/games/gameMemoryStore';
import { RANDOM_GAME_INVITATIONS } from '../services/games/miniGameLogic';
import { parseVoiceGameCommand } from '../services/games/voiceGameCommandParser';
import {
  createDefaultPcPermissions,
  mergePcControlPermissions,
  normalizePcPermissions,
} from '../services/pcControl/permissionPolicy';
import {
  parseAppAutomationCommand,
  type AppAutomationCommand,
} from '../services/quickActions/appAutomationRouter';
import type {
  GameInvitation,
  GameMemoryStore,
  GameOutcome,
  GameReactionMessage,
  GameReactionState,
  MiniGameId,
} from '../services/games/gameTypes';
import {
  KitsuLiveVoiceSession,
  type LiveVoiceState,
  type LiveVoiceTransport,
  type MicPermissionStatus,
} from '../services/voice/liveVoiceClient';
import {
  PhoneMicPcBridge,
  type PhoneMicPairingSessionInfo,
  type PhoneMicStatus,
} from '../services/voice/phoneMicBridge';
import { speakText, stopSpeaking } from '../services/voice/voiceEngine';
import {
  formatCountdownClock,
  formatStopwatchClock,
  playTimerAlertChime,
  unlockTimerAudio,
} from '../utils/alertSound';
import { getClientTimeContext, setClientWorkbenchSnapshot } from '../utils/clientTime';
import { classifyClipboardText } from '../utils/clipboardClassifier';
import { captureBrowserScreenFrame } from '../utils/screenCaptureClient';
import type {
  AIProviderConfig,
  AppSettings,
  ApplicationLog,
  CharacterHubTab,
  CharacterPreferences,
  ChatsHubTab,
  ClipboardAssistMode,
  ClipboardAssistResponse,
  ClipboardPromptPayload,
  CompanionContextSnapshot,
  CompanionInteractionReaction,
  CompanionInteractionType,
  Conversation,
  CountdownTimerState,
  DroppedTrashInspectResponse,
  DroppedTrashRecycleResponse,
  KitsuEmotion,
  KitsuLorePreference,
  KitsuMoodState,
  KitsuSelfLore,
  McpServerPublic,
  McpUserAccount,
  MemoryItem,
  NavPage,
  PcControlCommandResponse,
  ProactiveCheckInAction,
  ProactiveCheckInPayload,
  QuickActionCommandResult,
  QuickActionToolId,
  ScheduleActionType,
  ScheduleDeliveryMode,
  ScheduleFrequency,
  SchedulePayload,
  ScheduleRunRecord,
  ScheduleTickAlert,
  ScheduledAutomation,
  ScreenAssistRequest,
  ScreenAssistResponse,
  SettingsHubTab,
  StickyNoteColor,
  StickyNoteItem,
  StopwatchState,
  TimerPresetMode,
  TodoTaskItem,
  TokenUsageSummary,
  ToolsHubTab,
} from '../types/kitsu';
import {
  AudioBeatCaptureController,
  type AudioCaptureStartMode,
} from '../services/companion/audioBeatCapture';
import {
  classifyAudioVibeFromContext,
  INACTIVE_AUDIO_BEAT_TELEMETRY,
  stepAmbientContextVibe,
  type AudioBeatSource,
  type AudioBeatTelemetry,
  type AudioVibeKind,
} from '../services/companion/audioBeatEngine';
import type { DeskFoxTelemetry } from '../services/companion/deskFoxEngine';

interface KitsuElectronBridge {
  isElectron: boolean;
  openMainWindow?: (page?: NavPage) => void;
  openMainChat?: () => void;
  openMainChatWithPrompt?: (prompt: string) => void;
  onNavigatePage?: (cb: (page: string) => void) => () => void;
  onChatPrompt?: (cb: (prompt: string) => void) => () => void;
  onToggleLiveVoice?: (cb: () => void) => () => void;
  startBreakTimerInMain?: (seconds: number) => void;
  onStartBreakTimer?: (cb: (seconds: number) => void) => () => void;
  toggleCompanion?: (show?: boolean) => void;
  hideCompanion?: () => void;
  getCompanionVisibility?: () => Promise<boolean>;
  onCompanionVisibilityChange?: (cb: (visible: boolean) => void) => () => void;
  getCompanionBounds?: () => { x: number; y: number; width: number; height: number } | null;
  moveCompanion?: (x: number, y: number) => void;
  resizeCompanion?: (size: number) => void;
  showCompanionMenu?: (opts?: { currentSize?: number }) => void;
  onCompanionAction?: (
    cb: (action: { type: 'cheer' | 'size' | 'screen_help'; size?: number }) => void
  ) => () => void;
  quitApp?: () => void;
  syncEmotion?: (emotion: KitsuEmotion) => void;
  onEmotionUpdate?: (cb: (emotion: KitsuEmotion) => void) => () => void;
  syncCharacterPrefs?: (prefs: Partial<CharacterPreferences>) => void;
  onCharacterPrefsUpdate?: (cb: (prefs: Partial<CharacterPreferences>) => void) => () => void;
  syncVoiceState?: (state: {
    isSpeaking: boolean;
    isLiveVoiceActive: boolean;
    mouthLevel: number;
  }) => void;
  onVoiceStateUpdate?: (
    cb: (state: {
      isSpeaking: boolean;
      isLiveVoiceActive: boolean;
      mouthLevel: number;
    }) => void
  ) => () => void;
  syncAudioVibe?: (telemetry: AudioBeatTelemetry) => void;
  onAudioVibeUpdate?: (cb: (telemetry: AudioBeatTelemetry) => void) => () => void;
  isMainWindowVisible?: () => Promise<boolean>;
  syncConversationBusy?: (busy: boolean) => void;
  onConversationBusyUpdate?: (cb: (busy: boolean) => void) => () => void;
  syncAutonomousState?: (snapshot: AutonomousActivitySnapshot) => void;
  onAutonomousStateUpdate?: (cb: (snapshot: AutonomousActivitySnapshot) => void) => () => void;
  syncProactiveCheckIn?: (payload: ProactiveCheckInPayload | null) => void;
  onProactiveCheckInUpdate?: (cb: (payload: ProactiveCheckInPayload | null) => void) => () => void;
  syncPcAction?: (payload: PcControlCommandResponse | null) => void;
  onPcActionUpdate?: (cb: (payload: PcControlCommandResponse | null) => void) => () => void;
  saveCompanionPosition?: (x: number, y: number) => void;
  openExternalUrl?: (url: string) => void;
  setStartWithWindows?: (enabled: boolean) => void;
  setMinimizeToTray?: (enabled: boolean) => void;
  setCompanionCardOpen?: (open: boolean) => void;
  setDeskFoxDragging?: (dragging: boolean) => void;
  snapCompanionToWindow?: () => Promise<boolean>;
  onDeskFoxTelemetry?: (cb: (telemetry: DeskFoxTelemetry) => void) => () => void;
  extractDroppedFilePaths?: (files: File[]) => string[];
  inspectDroppedTrash?: (paths: string[]) => Promise<DroppedTrashInspectResponse>;
  confirmDroppedTrash?: (paths: string[]) => Promise<DroppedTrashRecycleResponse>;
  copyText?: (text: string) => void;
  ignoreNextClipboard?: (text: string) => void;
  setSmartClipboardEnabled?: (enabled: boolean) => void;
  setScreenHotkeyEnabled?: (enabled: boolean) => void;
  triggerScreenHotkey?: () => void;
  setCursorHotkeyConfig?: (config: { enabled?: boolean; accelerator?: string }) => void;
  triggerCursorHotkey?: () => void;
  onClipboardCopied?: (cb: (payload: ClipboardPromptPayload) => void) => () => void;
  onGlobalScreenHotkey?: (
    cb: (payload: {
      imageBase64: string;
      mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
      capturedAt: number;
    }) => void
  ) => () => void;
  onGlobalCursorHotkey?: (
    cb: (payload: { cursorX: number; cursorY: number; capturedAt: number }) => void
  ) => () => void;
  memory?: {
    getDiagnostics: () => Promise<unknown>;
    search: (query: string) => Promise<unknown>;
    consolidate: (runAiBatch?: boolean) => Promise<unknown>;
    exportAll: () => Promise<unknown>;
  };
  pc?: {
    getStatus: () => Promise<unknown>;
    runCommand: (text: string, source?: 'voice' | 'chat' | 'ui') => Promise<unknown>;
    confirmAction: (confirmationId: string, approved: boolean) => Promise<unknown>;
    emergencyStop: (active: boolean) => Promise<unknown>;
    getHistory: (limit?: number) => Promise<unknown>;
  };
}

declare global {
  interface Window {
    kitsuDesktop?: KitsuElectronBridge;
  }
}

const DEFAULT_CHARACTER_PREFS: CharacterPreferences = {
  id: 1,
  character_size: 1.0,
  floating_size: 180,
  animation_speed: 1.0,
  idle_breathing: 1,
  gentle_floating: 1,
  blinking: 1,
  tail_wagging: 1,
  ear_movement: 1,
  head_tilting: 1,
  floating_enabled: 1,
  floating_x: 40,
  floating_y: 40,
  window_sitting_enabled: 1,
  cursor_play_enabled: 1,
  audio_vibe_sync_enabled: 1,
  beat_sensitivity: 1.0,
  beat_style: 'auto',
  fur_variant: 'classic_fox',
  accessory: 'none',
  updated_at: '',
};

const DEFAULT_SETTINGS: AppSettings = {
  system_prompt: '',
  language: 'auto',
  theme: 'graphite-blue',
  start_with_windows: false,
  minimize_to_tray: true,
  smart_clipboard_enabled: true,
  screen_hotkey_enabled: true,
  vault_auto_scan_enabled: true,
  vault_ai_tagging_enabled: true,
  memory_enabled: true,
  auto_suggest_memory: true,
  memory_context_budget: 240,
  auto_failover: true,
  voice: {
    voiceEngine: 'kitsu_custom',
    kitsuPersona: 'kitsune_sweet',
    voiceEqPreset: 'anime_studio',
    cutePitchBoost: 75,
    studioMastering: true,
    expressiveDelivery: true,
    autoSpeakReplies: true,
    ttsEnabled: true,
    sttEnabled: true,
    voiceConversationMode: false,
    voiceName: '',
    speechRate: 1.0,
    speechPitch: 1.05,
    volume: 0.9,
    recognitionLang: 'bn-BD',
  },
  approved_folders: [],
  pc_control: {
    enabled: true,
    wakeWordEnabled: false,
    wakeWord: 'kitsu',
    allowScreenVisionUpload: false,
    logRetentionDays: 30,
  },
};

const TASKS_STORAGE_KEY = 'kitsu_today_tasks_v1';
const NOTES_STORAGE_KEY = 'kitsu_sticky_notes_v1';
const TIMER_SOUND_STORAGE_KEY = 'kitsu_timer_sound_v1';

const DEFAULT_TODO_TASKS: TodoTaskItem[] = [
  { id: 'task-1', title: 'Check Gemini API key status', done: false, priority: 'high' },
  { id: 'task-2', title: 'Review project memories', done: false, priority: 'normal' },
  { id: 'task-3', title: 'Say hello to Kitsu', done: false, priority: 'normal' },
];

const DEFAULT_STICKY_NOTES: StickyNoteItem[] = [
  {
    id: 'note-welcome',
    content: 'Keep daily focus goals or quick Banglish snippets right here.',
    pinned: true,
    color: 'blue',
    updatedAt: new Date().toISOString(),
  },
];

export interface RelationshipStats {
  level: number;
  title: string;
  progressPct: number;
  points: number;
  nextLevelPoints: number;
}

interface KitsuContextValue {
  page: NavPage;
  setPage: (page: NavPage) => void;
  chatsTab: ChatsHubTab;
  setChatsTab: (tab: ChatsHubTab) => void;
  toolsTab: ToolsHubTab;
  setToolsTab: (tab: ToolsHubTab) => void;
  characterTab: CharacterHubTab;
  setCharacterTab: (tab: CharacterHubTab) => void;
  settingsTab: SettingsHubTab;
  setSettingsTab: (tab: SettingsHubTab) => void;
  tasks: TodoTaskItem[];
  addTask: (
    title: string,
    priority?: 'normal' | 'high',
    options?: { note?: string; due_at?: string | null }
  ) => void;
  updateTaskDetails: (
    id: string,
    updates: Partial<{
      title: string;
      note: string;
      due_at: string | null;
      priority: 'normal' | 'high';
      done: boolean;
    }>
  ) => Promise<void>;
  toggleTask: (id: string) => void;
  deleteTask: (id: string) => void;
  clearCompletedTasks: () => void;
  runTaskWithAi: (id: string) => Promise<TodoTaskItem | null>;
  runningTaskAiId: string | null;
  dueTaskAlerts: TodoTaskItem[];
  dismissDueTaskAlert: (id: string) => void;
  // Persistent Quick Actions Tools (Timer, Stopwatch, Sticky Notes)
  activeQuickActionTab: QuickActionToolId;
  setActiveQuickActionTab: (tab: QuickActionToolId) => void;
  applyQuickActionCommand: (cmd: QuickActionCommandResult) => string;
  executeAppAutomation: (
    text: string,
    options?: { speak?: boolean }
  ) => Promise<{ handled: boolean; replyText: string; emotion: KitsuEmotion } | null>;
  appVoiceNotice: string | null;
  clearAppVoiceNotice: () => void;
  lastPcAction: PcControlCommandResponse | null;
  lastPcActionAt: number;
  pendingPcConfirmation: PcControlCommandResponse | null;
  isConfirmingPcAction: boolean;
  notifyPcAction: (pc?: PcControlCommandResponse) => void;
  resolvePendingPcConfirmation: (approved: boolean) => Promise<PcControlCommandResponse | null>;
  dismissPendingPcConfirmation: () => void;
  timerState: CountdownTimerState;
  selectTimerPreset: (mode: TimerPresetMode, durationSeconds: number, label: string) => void;
  startTimer: () => void;
  pauseTimer: () => void;
  resetTimer: () => void;
  dismissTimerComplete: () => void;
  toggleTimerSound: () => void;
  stopwatchState: StopwatchState;
  startStopwatch: () => void;
  pauseStopwatch: () => void;
  lapStopwatch: () => void;
  resetStopwatch: () => void;
  stickyNotes: StickyNoteItem[];
  addStickyNote: (content: string, color?: StickyNoteColor) => void;
  updateStickyNote: (id: string, content: string) => void;
  togglePinStickyNote: (id: string) => void;
  setStickyNoteColor: (id: string, color: StickyNoteColor) => void;
  deleteStickyNote: (id: string) => void;
  emotion: KitsuEmotion;
  setEmotion: (emotion: KitsuEmotion, options?: { persistent?: boolean; durationMs?: number }) => void;
  isSpeaking: boolean;
  setIsSpeaking: (speaking: boolean) => void;
  isSynthesizingVoice: boolean;
  mouthLevel: number;
  voiceError: string | null;
  clearVoiceError: () => void;
  speakMessage: (
    text: string,
    emotionOverride?: KitsuEmotion,
    voiceOverride?: Partial<AppSettings['voice']>
  ) => Promise<void>;
  stopVoicePlayback: () => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  memories: MemoryItem[];
  providers: AIProviderConfig[];
  activeProvider: AIProviderConfig | null;
  characterPrefs: CharacterPreferences;
  settings: AppSettings;
  usage: TokenUsageSummary | null;
  logs: ApplicationLog[];
  dataDir: string;
  isLoading: boolean;
  floatingOverlayOpen: boolean;
  setFloatingOverlayOpen: (open: boolean) => void;
  relationship: RelationshipStats;
  recordInteraction: () => void;
  pendingChatPrompt: string | null;
  clearPendingChatPrompt: () => void;
  launchChatWithPrompt: (promptText: string) => void;
  refreshAll: () => Promise<void>;
  refreshConversations: () => Promise<void>;
  refreshMemories: () => Promise<void>;
  refreshProviders: () => Promise<void>;
  refreshUsage: () => Promise<void>;
  updateCharacterPrefs: (updates: Partial<CharacterPreferences>) => Promise<void>;
  updateAppSettings: (updates: Partial<AppSettings>) => Promise<void>;
  openConversationInChat: (id: string) => void;
  createNewChat: () => Promise<Conversation>;
  // Real-time Live Voice Conversation System
  liveVoiceState: LiveVoiceState;
  liveVoiceTransport: LiveVoiceTransport;
  isLiveVoiceActive: boolean;
  isMicMuted: boolean;
  micPermission: MicPermissionStatus;
  liveMicLevel: number;
  liveInputTranscript: string;
  liveOutputTranscript: string;
  liveVoiceNotice: string | null;
  liveVoiceError: string | null;
  lastLiveTurnVersion: number;
  startLiveConversation: (options?: { gameVoiceMode?: boolean }) => Promise<void>;
  endLiveConversation: () => void;
  toggleLiveMute: () => void;
  clearLiveVoiceError: () => void;
  // QR Phone Microphone WebRTC Streaming
  phoneMicStatus: PhoneMicStatus;
  phoneMicSession: PhoneMicPairingSessionInfo | null;
  phoneMicMuted: boolean;
  phoneMicLevel: number;
  phoneMicError: string | null;
  isPhoneMicConnected: boolean;
  phoneMicModalOpen: boolean;
  setPhoneMicModalOpen: (open: boolean) => void;
  startPhoneMicPairing: () => Promise<void>;
  disconnectPhoneMic: () => void;
  togglePhoneMicMute: () => void;
  // PWA Offline & Cache state
  isOnline: boolean;
  isUsingOfflineCache: boolean;
  pendingOfflineCount: number;
  lastOfflineSyncedAt: string | null;
  // Autonomous Mini Activity System
  autonomousState: AutonomousActivitySnapshot;
  autonomousEnabled: boolean;
  setAutonomousEnabled: (enabled: boolean) => void;
  notifyUserInteraction: () => void;
  setUserConversationBusy: (busy: boolean) => void;
  triggerAutonomousActivityPreview: (activityId?: ActiveMiniActivityId) => void;
  // Interactive Mini Game System
  gameMemory: GameMemoryStore;
  selectedMiniGame: MiniGameId;
  setSelectedMiniGame: (gameId: MiniGameId) => void;
  openMiniGame: (gameId?: MiniGameId) => void;
  gameReaction: GameReactionState;
  setGameReactionState: (reaction: GameReactionState, durationMs?: number) => void;
  recordMiniGameResult: (
    gameId: MiniGameId,
    outcome: GameOutcome,
    scoreDelta: number,
    detail: string
  ) => GameReactionMessage;
  resetMiniGameStats: () => void;
  pendingGameInvite: GameInvitation | null;
  acceptGameInvite: () => void;
  rejectGameInvite: () => void;
  dismissGameInvite: () => void;
  registerGameVoiceHandler: (
    handler:
      | ((transcript: string) => Promise<{
          handled: boolean;
          replyText?: string;
          emotion?: KitsuEmotion;
        } | null>)
      | null
  ) => void;
  // App/Music Context, Proactive Check-In & Screen-Aware Vision Companion
  companionContext: CompanionContextSnapshot | null;
  companionMood: KitsuMoodState | null;
  applyCompanionMood: (mood: KitsuMoodState) => void;
  kitsuLore: KitsuSelfLore | null;
  recordMoodInteraction: (
    type: CompanionInteractionType,
    options?: { text?: string; intensity?: number; applyEmotion?: boolean }
  ) => Promise<{ moodState: KitsuMoodState; reaction: CompanionInteractionReaction | null } | null>;
  updateKitsuLore: (
    updates: Partial<{
      bioBangla: string;
      signatureTea: string;
      favoriteWeather: string;
      favoriteMusic: string;
      favoriteActivity: string;
      togglePreferenceId: string;
      addPreference: {
        label: string;
        category?: KitsuLorePreference['category'];
        note?: string;
      };
      removePreferenceId: string;
    }>
  ) => Promise<KitsuSelfLore | null>;
  proactiveCheckIn: ProactiveCheckInPayload | null;
  dismissProactiveCheckIn: () => void;
  handleProactiveAction: (action: ProactiveCheckInAction) => void;
  isScreenAssisting: boolean;
  lastScreenAssist: ScreenAssistResponse | null;
  lastHotkeyScreenFrame: {
    imageBase64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    capturedAt: number;
  } | null;
  clearLastScreenAssist: () => void;
  runScreenAssist: (options?: ScreenAssistRequest) => Promise<ScreenAssistResponse>;
  triggerScreenHotkeyAction: () => void;
  // Smart Clipboard Assistant
  clipboardPrompt: ClipboardPromptPayload | null;
  clipboardAssistResult: ClipboardAssistResponse | null;
  isClipboardAssisting: boolean;
  runClipboardAssist: (
    mode: ClipboardAssistMode,
    overrideText?: string
  ) => Promise<ClipboardAssistResponse>;
  dismissClipboardAssist: () => void;
  copyClipboardResult: (text: string) => Promise<void>;
  triggerManualClipboardText: (rawText: string) => boolean;
  // Audio-Beat & Vibe Sync (zero-AI local FFT)
  audioBeatState: AudioBeatTelemetry;
  audioBeatCaptureSource: AudioBeatSource;
  audioBeatError: string | null;
  startAudioBeatSync: (mode?: AudioCaptureStartMode) => Promise<void>;
  stopAudioBeatSync: () => void;
  clearAudioBeatError: () => void;
  // Universal MCP Platform
  mcpUser: McpUserAccount | null;
  mcpServers: McpServerPublic[];
  mcpRedirectUri: string;
  refreshMcpData: () => Promise<void>;
  // Smart Scheduled Automations
  schedules: ScheduledAutomation[];
  scheduleRuns: ScheduleRunRecord[];
  pendingScheduleApprovals: ScheduleRunRecord[];
  missedSchedules: ScheduledAutomation[];
  scheduleAlerts: ScheduleTickAlert[];
  dismissScheduleAlert: (runId: string) => void;
  refreshSchedules: () => Promise<void>;
  createAutomation: (input: {
    name?: string;
    description?: string;
    naturalCommand?: string;
    actionType?: ScheduleActionType;
    frequency?: ScheduleFrequency;
    timeOfDay?: string;
    daysOfWeek?: number[];
    intervalMinutes?: number;
    timezone?: string;
    utcOffsetMinutes?: number;
    payload?: SchedulePayload;
    deliveryMode?: ScheduleDeliveryMode;
    quietHoursStart?: string;
    quietHoursEnd?: string;
    enabled?: boolean;
  }) => Promise<ScheduledAutomation>;
  updateAutomation: (
    id: string,
    updates: Partial<{
      name: string;
      description: string;
      actionType: ScheduleActionType;
      frequency: ScheduleFrequency;
      timeOfDay: string;
      daysOfWeek: number[];
      intervalMinutes: number;
      timezone: string;
      utcOffsetMinutes: number;
      payload: SchedulePayload;
      deliveryMode: ScheduleDeliveryMode;
      quietHoursStart: string;
      quietHoursEnd: string;
      enabled: boolean;
    }>
  ) => Promise<ScheduledAutomation>;
  deleteAutomation: (id: string) => Promise<void>;
  runAutomationNow: (id: string) => Promise<{
    ok: boolean;
    schedule: ScheduledAutomation;
    run: ScheduleRunRecord;
    alert: ScheduleTickAlert;
  }>;
  recoverMissedAutomation: (id: string, decision: 'catchup' | 'skip') => Promise<void>;
  resolveScheduleApproval: (runId: string, decision: 'approve' | 'reject') => Promise<void>;
}

const KitsuContext = createContext<KitsuContextValue | null>(null);

export function KitsuProvider({ children }: { children: React.ReactNode }) {
  const isCompanionWindow =
    typeof window !== 'undefined' && window.location.hash === '#companion';
  const [syncedLiveVoiceActive, setSyncedLiveVoiceActive] = useState(false);
  const [page, setPage] = useState<NavPage>('dashboard');
  const [chatsTab, setChatsTab] = useState<ChatsHubTab>('chat');
  const [toolsTab, setToolsTab] = useState<ToolsHubTab>('games');
  const [characterTab, setCharacterTab] = useState<CharacterHubTab>('look');
  const [settingsTab, setSettingsTab] = useState<SettingsHubTab>('general');
  const [activeQuickActionTab, setActiveQuickActionTab] = useState<QuickActionToolId>('tasks');
  const [runningTaskAiId, setRunningTaskAiId] = useState<string | null>(null);
  const [dueTaskAlerts, setDueTaskAlerts] = useState<TodoTaskItem[]>([]);
  const [tasks, setTasks] = useState<TodoTaskItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(TASKS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as TodoTaskItem[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_TODO_TASKS;
  });
  const [timerState, setTimerState] = useState<CountdownTimerState>(() => {
    let soundEnabled = true;
    try {
      const saved = window.localStorage.getItem(TIMER_SOUND_STORAGE_KEY);
      if (saved === 'false') soundEnabled = false;
    } catch {
      // ignore storage errors
    }
    return {
      mode: 'focus',
      durationSeconds: 25 * 60,
      remainingSeconds: 25 * 60,
      status: 'idle',
      targetEndMs: null,
      soundEnabled,
      completedSessions: 0,
      label: 'Pomodoro Focus',
    };
  });
  const [stopwatchState, setStopwatchState] = useState<StopwatchState>({
    status: 'idle',
    elapsedMs: 0,
    startedAtMs: null,
    laps: [],
  });
  const [stickyNotes, setStickyNotes] = useState<StickyNoteItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(NOTES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StickyNoteItem[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_STICKY_NOTES;
  });
  const [lastPcAction, setLastPcAction] = useState<PcControlCommandResponse | null>(null);
  const [lastPcActionAt, setLastPcActionAt] = useState(0);
  const [pendingPcConfirmation, setPendingPcConfirmation] = useState<PcControlCommandResponse | null>(null);
  const [isConfirmingPcAction, setIsConfirmingPcAction] = useState(false);
  const [appVoiceNotice, setAppVoiceNotice] = useState<string | null>(null);
  const appVoiceNoticeTimerRef = useRef<number | null>(null);
  const startLiveConvRef = useRef<(() => Promise<void>) | null>(null);
  const endLiveConvRef = useRef<(() => void) | null>(null);
  const toggleLiveMuteRef = useRef<(() => void) | null>(null);
  const appScreenAssistRef = useRef<((req: ScreenAssistRequest) => Promise<ScreenAssistResponse>) | null>(null);
  const pendingPcConfirmRef = useRef<PcControlCommandResponse | null>(null);
  pendingPcConfirmRef.current = pendingPcConfirmation;
  const isMicMutedRef = useRef(false);
  const isLiveVoiceActiveRef = useRef(false);
  const executeAppAutomationRef = useRef<
    ((text: string, options?: { speak?: boolean }) => Promise<{ handled: boolean; replyText: string; emotion: KitsuEmotion } | null>) | null
  >(null);
  const [emotion, setEmotionState] = useState<KitsuEmotion>('happy');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isSynthesizingVoice, setIsSynthesizingVoice] = useState(false);
  const [mouthLevel, setMouthLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [providers, setProviders] = useState<AIProviderConfig[]>([]);
  const [characterPrefs, setCharacterPrefs] = useState<CharacterPreferences>(DEFAULT_CHARACTER_PREFS);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [usage, setUsage] = useState<TokenUsageSummary | null>(null);
  const [logs, setLogs] = useState<ApplicationLog[]>([]);
  const [mcpUser, setMcpUser] = useState<McpUserAccount | null>(null);
  const [mcpServers, setMcpServers] = useState<McpServerPublic[]>([]);
  const [mcpRedirectUri, setMcpRedirectUri] = useState<string>('');
  const [schedules, setSchedules] = useState<ScheduledAutomation[]>([]);
  const [scheduleRuns, setScheduleRuns] = useState<ScheduleRunRecord[]>([]);
  const [pendingScheduleApprovals, setPendingScheduleApprovals] = useState<ScheduleRunRecord[]>([]);
  const [missedSchedules, setMissedSchedules] = useState<ScheduledAutomation[]>([]);
  const [scheduleAlerts, setScheduleAlerts] = useState<ScheduleTickAlert[]>([]);
  const [dataDir, setDataDir] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [floatingOverlayOpen, setFloatingOverlayOpenState] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined' && !window.kitsuDesktop?.isElectron) {
        return window.localStorage.getItem('kitsu_web_floating_overlay_v1') === '1';
      }
    } catch {
      // ignore storage errors
    }
    return false;
  });

  const setFloatingOverlayOpen = useCallback((open: boolean) => {
    const next = Boolean(open);
    setFloatingOverlayOpenState(next);
    try {
      if (typeof window !== 'undefined' && !window.kitsuDesktop?.isElectron) {
        window.localStorage.setItem('kitsu_web_floating_overlay_v1', next ? '1' : '0');
      }
    } catch {
      // ignore storage errors
    }
  }, []);
  const [pendingChatPrompt, setPendingChatPrompt] = useState<string | null>(null);
  const [bondInteractions, setBondInteractions] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem('kitsu_bond_interactions_v1');
      return saved ? Math.max(0, Number(saved) || 0) : 0;
    } catch {
      return 0;
    }
  });

  const [liveVoiceState, setLiveVoiceState] = useState<LiveVoiceState>('off');
  const [liveVoiceTransport, setLiveVoiceTransport] = useState<LiveVoiceTransport>('gemini_live');
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [micPermission, setMicPermission] = useState<MicPermissionStatus>('prompt');
  const [liveMicLevel, setLiveMicLevel] = useState(0);
  const [liveInputTranscript, setLiveInputTranscript] = useState('');
  const [liveOutputTranscript, setLiveOutputTranscript] = useState('');
  const [liveVoiceNotice, setLiveVoiceNotice] = useState<string | null>(null);
  const [liveVoiceError, setLiveVoiceError] = useState<string | null>(null);
  const [lastLiveTurnVersion, setLastLiveTurnVersion] = useState(0);

  const [phoneMicStatus, setPhoneMicStatus] = useState<PhoneMicStatus>('idle');
  const [phoneMicSession, setPhoneMicSession] = useState<PhoneMicPairingSessionInfo | null>(null);
  const [phoneMicMuted, setPhoneMicMuted] = useState(false);
  const [phoneMicLevel, setPhoneMicLevel] = useState(0);
  const [phoneMicError, setPhoneMicError] = useState<string | null>(null);
  const [phoneMicModalOpen, setPhoneMicModalOpen] = useState(false);

  const isOnline = useOnlineStatus();
  const [isUsingOfflineCache, setIsUsingOfflineCache] = useState(false);
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const [lastOfflineSyncedAt, setLastOfflineSyncedAt] = useState<string | null>(null);

  const [userConversationBusy, setUserConversationBusy] = useState(false);
  const [syncedMainConversationBusy, setSyncedMainConversationBusy] = useState(false);
  const [syncedAutonomousState, setSyncedAutonomousState] = useState<AutonomousActivitySnapshot | null>(null);
  const effectiveConversationBusy = isCompanionWindow ? syncedMainConversationBusy : userConversationBusy;
  const activityControllerRef = useRef<AutonomousActivityController | null>(null);
  if (!activityControllerRef.current) {
    activityControllerRef.current = new AutonomousActivityController();
  }
  const [autonomousState, setAutonomousState] = useState<AutonomousActivitySnapshot>(() =>
    activityControllerRef.current!.getSnapshot()
  );
  const effectiveAutonomousState =
    isCompanionWindow && syncedAutonomousState && !syncedAutonomousState.pausedByVisibility
      ? syncedAutonomousState
      : autonomousState;

  // Interactive Mini Game State & Memory
  const [gameMemory, setGameMemory] = useState<GameMemoryStore>(() => loadGameMemory());
  const [selectedMiniGame, setSelectedMiniGame] = useState<MiniGameId>('rps');
  const [gameReaction, setGameReaction] = useState<GameReactionState>('idle');
  const [pendingGameInvite, setPendingGameInvite] = useState<GameInvitation | null>(null);

  // Interactive Context, Proactive Check-In & Screen-Aware Vision State
  const [companionContext, setCompanionContext] = useState<CompanionContextSnapshot | null>(null);
  const [companionMood, setCompanionMood] = useState<KitsuMoodState | null>(null);
  const [kitsuLore, setKitsuLore] = useState<KitsuSelfLore | null>(null);
  const [proactiveCheckIn, setProactiveCheckIn] = useState<ProactiveCheckInPayload | null>(null);
  const [isScreenAssisting, setIsScreenAssisting] = useState(false);
  const [lastScreenAssist, setLastScreenAssist] = useState<ScreenAssistResponse | null>(null);
  const [lastHotkeyScreenFrame, setLastHotkeyScreenFrame] = useState<{
    imageBase64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    capturedAt: number;
  } | null>(null);

  // Smart Clipboard Assistant State
  const [clipboardPrompt, setClipboardPrompt] = useState<ClipboardPromptPayload | null>(null);
  const [clipboardAssistResult, setClipboardAssistResult] =
    useState<ClipboardAssistResponse | null>(null);
  const [isClipboardAssisting, setIsClipboardAssisting] = useState(false);

  // Audio-Beat & Vibe Sync State
  const [audioBeatState, setAudioBeatState] = useState<AudioBeatTelemetry>(
    INACTIVE_AUDIO_BEAT_TELEMETRY
  );
  const [audioBeatCaptureSource, setAudioBeatCaptureSource] = useState<AudioBeatSource>('off');
  const [audioBeatError, setAudioBeatError] = useState<string | null>(null);
  const audioBeatCaptureRef = useRef<AudioBeatCaptureController | null>(null);
  const audioVibeKindRef = useRef<AudioVibeKind>('idle');
  audioVibeKindRef.current = classifyAudioVibeFromContext(companionContext);

  const emotionResetTimer = useRef<number | null>(null);
  const hasEmotionActivityRef = useRef(false);
  const gameReactionResetTimer = useRef<number | null>(null);
  const inviteAutoDismissTimer = useRef<number | null>(null);
  const sessionStartAtRef = useRef<number>(Date.now());
  const lastProactiveAtRef = useRef<number>(0);
  const lastProactiveReasonRef = useRef<string | null>(null);
  const prevTimerStatusRef = useRef(timerState.status);
  const proactiveAutoDismissTimer = useRef<number | null>(null);
  const proactiveCheckInRef = useRef(proactiveCheckIn);
  const toggleLiveVoiceHandlerRef = useRef<() => void>(() => {});
  proactiveCheckInRef.current = proactiveCheckIn;
  const ignoreBrowserCopyRef = useRef<string | null>(null);
  const clipboardPromptRef = useRef(clipboardPrompt);
  const clipboardAssistResultRef = useRef(clipboardAssistResult);
  clipboardPromptRef.current = clipboardPrompt;
  clipboardAssistResultRef.current = clipboardAssistResult;
  const gameVoiceHandlerRef = useRef<
    | ((transcript: string) => Promise<{
        handled: boolean;
        replyText?: string;
        emotion?: KitsuEmotion;
      } | null>)
    | null
  >(null);
  const settingsRef = useRef(settings);
  const characterPrefsRef = useRef(characterPrefs);
  const prefsMutationSeqRef = useRef(0);
  const settingsMutationSeqRef = useRef(0);
  const emotionRef = useRef(emotion);
  const pageRef = useRef(page);
  const toolsTabRef = useRef(toolsTab);
  const gameMemoryRef = useRef(gameMemory);
  const startBreakTimerRef = useRef<(seconds: number) => void>(() => {});
  const pendingGameInviteRef = useRef(pendingGameInvite);
  const activeConversationIdRef = useRef(activeConversationId);
  const liveSessionRef = useRef<KitsuLiveVoiceSession | null>(null);
  const phoneBridgeRef = useRef<PhoneMicPcBridge | null>(null);
  const phoneMicStreamRef = useRef<MediaStream | null>(null);
  const phoneMicMutedRef = useRef(phoneMicMuted);
  settingsRef.current = settings;
  characterPrefsRef.current = characterPrefs;
  emotionRef.current = emotion;
  pageRef.current = page;
  toolsTabRef.current = toolsTab;
  gameMemoryRef.current = gameMemory;
  pendingGameInviteRef.current = pendingGameInvite;
  activeConversationIdRef.current = activeConversationId;
  phoneMicMutedRef.current = phoneMicMuted;

  const setEmotion = useCallback(
    (next: KitsuEmotion, options?: { persistent?: boolean; durationMs?: number }) => {
      hasEmotionActivityRef.current = true;
      if (emotionResetTimer.current) {
        window.clearTimeout(emotionResetTimer.current);
        emotionResetTimer.current = null;
      }
      setEmotionState(next);
      window.kitsuDesktop?.syncEmotion?.(next);

      if (!options?.persistent && next !== 'neutral' && next !== 'thinking') {
        const ms = options?.durationMs ?? 5000;
        emotionResetTimer.current = window.setTimeout(() => {
          setEmotionState('neutral');
          window.kitsuDesktop?.syncEmotion?.('neutral');
        }, ms);
      }
    },
    []
  );

  const refreshPendingCount = useCallback(async () => {
    const queue = await listOfflineMutations();
    setPendingOfflineCount(queue.length);
  }, []);

  const syncOfflineQueue = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const queue = await listOfflineMutations();
    if (queue.length === 0) {
      setPendingOfflineCount(0);
      return;
    }
    let touchedMemories = false;
    for (const item of queue) {
      try {
        if (item.type === 'settings') {
          const res = await api.updateSettings(item.payload as Partial<AppSettings>);
          settingsRef.current = res.settings;
          setSettings(res.settings);
          await cacheWorkspaceSnapshot({ settings: res.settings });
        } else if (item.type === 'characterPrefs') {
          const res = await api.updateCharacterPreferences(
            item.payload as Partial<CharacterPreferences>
          );
          characterPrefsRef.current = res.preferences;
          setCharacterPrefs(res.preferences);
          await cacheWorkspaceSnapshot({ characterPrefs: res.preferences });
        } else if (item.type === 'memoryCreate') {
          await api.createMemory(item.payload as Parameters<typeof api.createMemory>[0]);
          touchedMemories = true;
        } else if (item.type === 'memoryUpdate') {
          const { id, updates } = item.payload as {
            id?: string;
            updates?: Parameters<typeof api.updateMemory>[1];
          };
          if (id && updates) {
            await api.updateMemory(id, updates);
            touchedMemories = true;
          }
        } else if (item.type === 'memoryDelete') {
          const { id } = item.payload as { id?: string };
          if (id) {
            await api.deleteMemory(id);
            touchedMemories = true;
          }
        } else if (item.type === 'memoryPermission') {
          const { scope, updates } = item.payload as {
            scope?: string;
            updates?: { allowed?: boolean; requires_confirmation?: boolean };
          };
          if (scope && updates) {
            await api.updateMemoryPermission(scope, updates);
            touchedMemories = true;
          }
        }
        if (typeof item.id === 'number') {
          await clearOfflineMutation(item.id);
        }
      } catch (err) {
        // Drop permanently invalid 4xx mutations (e.g. deleted ID or blocked secret) so queue never deadlocks
        const msg = err instanceof Error ? err.message : '';
        const isPermanentClientError =
          /not found|blocked|invalid|required/i.test(msg);
        if (isPermanentClientError && typeof item.id === 'number') {
          await clearOfflineMutation(item.id);
          continue;
        }
        break;
      }
    }
    if (touchedMemories) {
      try {
        const res = await api.listMemories();
        setMemories(res.memories);
        setLastOfflineSyncedAt(new Date().toISOString());
        setIsUsingOfflineCache(false);
        await cacheWorkspaceSnapshot({ memories: res.memories });
      } catch {
        // leave cached memories until next refresh
      }
    }
    await refreshPendingCount();
  }, [refreshPendingCount]);

  const refreshConversations = useCallback(async () => {
    const res = await api.listConversations();
    setConversations(res.conversations);
    void cacheWorkspaceSnapshot({ conversations: res.conversations });
    setActiveConversationId((prev) => {
      if (prev && res.conversations.some((c) => c.id === prev)) return prev;
      return res.conversations[0]?.id ?? null;
    });
  }, []);

  const refreshMemories = useCallback(async () => {
    await syncOfflineQueue();
    const res = await api.listMemories();
    setMemories(res.memories);
    setIsUsingOfflineCache(false);
    setLastOfflineSyncedAt(new Date().toISOString());
    void cacheWorkspaceSnapshot({ memories: res.memories });
  }, [syncOfflineQueue]);

  const refreshProviders = useCallback(async () => {
    const res = await api.listProviders();
    setProviders(res.providers);
  }, []);

  const refreshUsage = useCallback(async () => {
    const res = await api.getUsage();
    setUsage(res.usage);
  }, []);

  const refreshMcpData = useCallback(async () => {
    try {
      const [sessionRes, serversRes] = await Promise.all([
        api.getMcpSession().catch(() => null),
        api.listMcpServers().catch(() => null),
      ]);
      if (sessionRes) {
        setMcpUser(sessionRes.user);
        setMcpRedirectUri(sessionRes.redirectUri);
      }
      if (serversRes) {
        setMcpServers(serversRes.servers);
      }
    } catch {
      // Keep UI resilient if MCP endpoint is unavailable offline
    }
  }, []);

  const refreshSchedules = useCallback(async () => {
    try {
      const res = await api.listSchedules();
      setSchedules(res.schedules);
      setScheduleRuns(res.runs);
      setPendingScheduleApprovals(res.pendingApprovals);
      setMissedSchedules(res.missedSchedules);
    } catch {
      // Non-fatal schedule list failure
    }
  }, []);

  const hydrateFromOfflineCache = useCallback(async () => {
    const cached = await getCachedWorkspaceSnapshot();
    if (cached.settings) setSettings(cached.settings);
    if (cached.characterPrefs) setCharacterPrefs(cached.characterPrefs);
    if (cached.conversations.length > 0) {
      setConversations(cached.conversations);
      setActiveConversationId((prev) => {
        if (prev && cached.conversations.some((c) => c.id === prev)) return prev;
        return cached.conversations[0]?.id ?? null;
      });
    }
    if (cached.memories.length > 0) setMemories(cached.memories);
    setLastOfflineSyncedAt(cached.lastSyncedAt);
    setIsUsingOfflineCache(true);
    await refreshPendingCount();
  }, [refreshPendingCount]);

  const refreshAll = useCallback(async () => {
    setIsLoading(true);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await hydrateFromOfflineCache();
        return;
      }

      await syncOfflineQueue();

      const [
        healthRes,
        convRes,
        memRes,
        provRes,
        charRes,
        setRes,
        usageRes,
        logRes,
        taskRes,
        noteRes,
        personalityRes,
        mcpSessionRes,
        mcpServersRes,
        schedulesRes,
      ] = await Promise.all([
        api.health(),
        api.listConversations(),
        api.listMemories(),
        api.listProviders(),
        api.getCharacterPreferences(),
        api.getSettings(),
        api.getUsage(),
        api.getLogs(30),
        api.listTasks().catch(() => null),
        api.listNotes().catch(() => null),
        api.getCompanionPersonality().catch(() => null),
        api.getMcpSession().catch(() => null),
        api.listMcpServers().catch(() => null),
        api.listSchedules().catch(() => null),
      ]);
      setDataDir(healthRes.dataDir);
      setConversations(convRes.conversations);
      setActiveConversationId((prev) => {
        if (prev && convRes.conversations.some((c) => c.id === prev)) return prev;
        return convRes.conversations[0]?.id ?? null;
      });
      setMemories(memRes.memories);
      setProviders(provRes.providers);
      characterPrefsRef.current = charRes.preferences;
      setCharacterPrefs(charRes.preferences);
      settingsRef.current = setRes.settings;
      setSettings(setRes.settings);
      setUsage(usageRes.usage);
      setLogs(logRes.logs);
      if (mcpSessionRes) {
        setMcpUser(mcpSessionRes.user);
        setMcpRedirectUri(mcpSessionRes.redirectUri);
      }
      if (mcpServersRes) {
        setMcpServers(mcpServersRes.servers);
      }
      if (schedulesRes) {
        setSchedules(schedulesRes.schedules);
        setScheduleRuns(schedulesRes.runs);
        setPendingScheduleApprovals(schedulesRes.pendingApprovals);
        setMissedSchedules(schedulesRes.missedSchedules);
      }
      if (personalityRes) {
        setCompanionMood(personalityRes.moodState);
        setKitsuLore(personalityRes.lore);
      }

      if (taskRes) {
        let serverTasks = taskRes.tasks;
        const migratedTasksFlag = window.localStorage.getItem('kitsu_tasks_migrated_v2');
        if (serverTasks.length === 0 && migratedTasksFlag !== '1') {
          window.localStorage.setItem('kitsu_tasks_migrated_v2', '1');
          const seedRaw = window.localStorage.getItem(TASKS_STORAGE_KEY);
          const seedList = seedRaw ? (JSON.parse(seedRaw) as TodoTaskItem[]) : DEFAULT_TODO_TASKS;
          if (Array.isArray(seedList) && seedList.length > 0) {
            for (const item of seedList.slice(0, 25)) {
              await api
                .createTask({
                  id: item.id,
                  title: item.title,
                  note: item.note || '',
                  due_at: item.due_at ?? null,
                  priority: item.priority || 'normal',
                  done: Boolean(item.done),
                  createdAt: item.createdAt,
                })
                .catch(() => {});
            }
            const refreshed = await api.listTasks().catch(() => null);
            if (refreshed) serverTasks = refreshed.tasks;
          }
        } else {
          window.localStorage.setItem('kitsu_tasks_migrated_v2', '1');
        }
        setTasks(serverTasks);
      }

      if (noteRes) {
        let serverNotes = noteRes.notes;
        const migratedNotesFlag = window.localStorage.getItem('kitsu_notes_migrated_v2');
        if (serverNotes.length === 0 && migratedNotesFlag !== '1') {
          window.localStorage.setItem('kitsu_notes_migrated_v2', '1');
          const seedRaw = window.localStorage.getItem(NOTES_STORAGE_KEY);
          const seedList = seedRaw ? (JSON.parse(seedRaw) as StickyNoteItem[]) : DEFAULT_STICKY_NOTES;
          if (Array.isArray(seedList) && seedList.length > 0) {
            for (const item of seedList.slice(0, 25)) {
              await api
                .createNote({
                  id: item.id,
                  content: item.content,
                  pinned: Boolean(item.pinned),
                  color: item.color || 'blue',
                  updatedAt: item.updatedAt,
                })
                .catch(() => {});
            }
            const refreshed = await api.listNotes().catch(() => null);
            if (refreshed) serverNotes = refreshed.notes;
          }
        } else {
          window.localStorage.setItem('kitsu_notes_migrated_v2', '1');
        }
        setStickyNotes(serverNotes);
      }

      setIsUsingOfflineCache(false);
      const syncedNow = new Date().toISOString();
      setLastOfflineSyncedAt(syncedNow);

      await cacheWorkspaceSnapshot({
        conversations: convRes.conversations,
        memories: memRes.memories,
        characterPrefs: charRes.preferences,
        settings: setRes.settings,
      });
      await refreshPendingCount();
    } catch {
      await hydrateFromOfflineCache();
    } finally {
      setIsLoading(false);
    }
  }, [hydrateFromOfflineCache, refreshPendingCount, syncOfflineQueue]);

  useEffect(() => {
    void refreshAll();
    const timer = window.setTimeout(() => {
      if (hasEmotionActivityRef.current) return;
      if (isCompanionWindow) {
        setEmotionState('neutral');
      } else {
        setEmotion('neutral', { persistent: true });
      }
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [isCompanionWindow, refreshAll, setEmotion]);

  useEffect(() => {
    if (isOnline && isUsingOfflineCache) {
      void refreshAll();
    } else if (isOnline) {
      void syncOfflineQueue();
    }
  }, [isOnline, isUsingOfflineCache, refreshAll, syncOfflineQueue]);

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    const bridge = window.kitsuDesktop;
    if (!bridge) return;

    if (bridge.onEmotionUpdate) {
      cleanups.push(
        bridge.onEmotionUpdate((em) => {
          hasEmotionActivityRef.current = true;
          setEmotionState(em);
        })
      );
    }

    if (bridge.onCharacterPrefsUpdate) {
      cleanups.push(
        bridge.onCharacterPrefsUpdate((updates) => {
          const next = { ...characterPrefsRef.current, ...updates };
          characterPrefsRef.current = next;
          setCharacterPrefs(next);
          void cacheWorkspaceSnapshot({ characterPrefs: next });
        })
      );
    }

    if (isCompanionWindow && bridge.onVoiceStateUpdate) {
      cleanups.push(
        bridge.onVoiceStateUpdate((voiceState) => {
          setIsSpeaking(voiceState.isSpeaking);
          setSyncedLiveVoiceActive(voiceState.isLiveVoiceActive);
          setMouthLevel(voiceState.mouthLevel);
        })
      );
    }

    if (isCompanionWindow && bridge.onAudioVibeUpdate) {
      cleanups.push(
        bridge.onAudioVibeUpdate((telemetry) => {
          setAudioBeatState(telemetry);
        })
      );
    }

    if (isCompanionWindow && bridge.onConversationBusyUpdate) {
      cleanups.push(
        bridge.onConversationBusyUpdate((busy) => {
          setSyncedMainConversationBusy(Boolean(busy));
        })
      );
    }

    if (isCompanionWindow && bridge.onAutonomousStateUpdate) {
      cleanups.push(
        bridge.onAutonomousStateUpdate((snap) => {
          setSyncedAutonomousState(snap);
        })
      );
    }

    if (bridge.onProactiveCheckInUpdate) {
      cleanups.push(
        bridge.onProactiveCheckInUpdate((payload) => {
          if (proactiveAutoDismissTimer.current) {
            window.clearTimeout(proactiveAutoDismissTimer.current);
            proactiveAutoDismissTimer.current = null;
          }
          setProactiveCheckIn(payload);
          if (payload) {
            proactiveAutoDismissTimer.current = window.setTimeout(() => {
              setProactiveCheckIn(null);
            }, 32000);
          }
        })
      );
    }

    if (bridge.onPcActionUpdate) {
      cleanups.push(
        bridge.onPcActionUpdate((payload) => {
          if (!payload) {
            setPendingPcConfirmation(null);
            return;
          }
          setLastPcAction(payload);
          setLastPcActionAt(Date.now());
          if (payload.requiresConfirmation && payload.confirmationId) {
            setPendingPcConfirmation(payload);
          } else {
            setPendingPcConfirmation((prev) => {
              if (!prev) return null;
              if (!payload.confirmationId || prev.confirmationId === payload.confirmationId) {
                return null;
              }
              return prev;
            });
          }
        })
      );
    }

    if (!isCompanionWindow) {
      if (bridge.onNavigatePage) {
        cleanups.push(
          bridge.onNavigatePage((nextPage) => {
            if (nextPage === 'chats') {
              setChatsTab('chat');
            }
            setPage(nextPage as NavPage);
          })
        );
      }
      if (bridge.onChatPrompt) {
        cleanups.push(
          bridge.onChatPrompt((prompt) => {
            setPendingChatPrompt(prompt);
            setChatsTab('chat');
            setPage('chats');
          })
        );
      }
      if (bridge.onToggleLiveVoice) {
        cleanups.push(
          bridge.onToggleLiveVoice(() => {
            toggleLiveVoiceHandlerRef.current();
          })
        );
      }
      if (bridge.onStartBreakTimer) {
        cleanups.push(
          bridge.onStartBreakTimer((secs) => {
            startBreakTimerRef.current(secs);
          })
        );
      }
      if (bridge.onCompanionVisibilityChange) {
        cleanups.push(
          bridge.onCompanionVisibilityChange((visible) => {
            setFloatingOverlayOpen(visible);
          })
        );
      }
      if (bridge.getCompanionVisibility) {
        void bridge
          .getCompanionVisibility()
          .then((visible) => setFloatingOverlayOpen(Boolean(visible)))
          .catch(() => {});
      }
    }

    return () => {
      for (const fn of cleanups) fn();
    };
  }, [isCompanionWindow]);

  const updateCharacterPrefs = useCallback(
    async (updates: Partial<CharacterPreferences>) => {
      const seq = ++prefsMutationSeqRef.current;
      const optimistic = { ...characterPrefsRef.current, ...updates };
      characterPrefsRef.current = optimistic;
      setCharacterPrefs((prev) => ({ ...prev, ...updates }));
      window.kitsuDesktop?.syncCharacterPrefs?.(updates);
      await cacheWorkspaceSnapshot({ characterPrefs: optimistic });

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueOfflineMutation('characterPrefs', updates as Record<string, unknown>);
        await refreshPendingCount();
        return;
      }

      try {
        const res = await api.updateCharacterPreferences(updates);
        if (seq === prefsMutationSeqRef.current) {
          characterPrefsRef.current = res.preferences;
          setCharacterPrefs(res.preferences);
          await cacheWorkspaceSnapshot({ characterPrefs: res.preferences });
        }
      } catch {
        await enqueueOfflineMutation('characterPrefs', updates as Record<string, unknown>);
        await refreshPendingCount();
      }
    },
    [refreshPendingCount]
  );

  const updateAppSettings = useCallback(
    async (updates: Partial<AppSettings>) => {
      const seq = ++settingsMutationSeqRef.current;
      const base = settingsRef.current;

      const mergedVoice = updates.voice
        ? { ...base.voice, ...updates.voice }
        : base.voice;

      const mergedPcControl = updates.pc_control
        ? {
            ...(base.pc_control || {
              enabled: true,
              wakeWordEnabled: false,
              wakeWord: 'kitsu',
              allowScreenVisionUpload: false,
              logRetentionDays: 30,
            }),
            ...updates.pc_control,
            permissions: updates.pc_control.permissions
              ? mergePcControlPermissions(
                  base.pc_control?.permissions,
                  updates.pc_control.permissions
                )
              : normalizePcPermissions(base.pc_control?.permissions),
          }
        : base.pc_control;

      const payload: Partial<AppSettings> = {
        ...updates,
        ...(updates.voice ? { voice: mergedVoice } : {}),
        ...(updates.pc_control ? { pc_control: mergedPcControl } : {}),
      };

      const optimistic: AppSettings = {
        ...base,
        ...payload,
        voice: mergedVoice,
        pc_control: mergedPcControl,
      };

      settingsRef.current = optimistic;
      setSettings(optimistic);
      await cacheWorkspaceSnapshot({ settings: optimistic });
      if (typeof updates.start_with_windows === 'boolean') {
        window.kitsuDesktop?.setStartWithWindows?.(updates.start_with_windows);
      }
      if (typeof updates.minimize_to_tray === 'boolean') {
        window.kitsuDesktop?.setMinimizeToTray?.(updates.minimize_to_tray);
      }
      if (typeof updates.smart_clipboard_enabled === 'boolean') {
        window.kitsuDesktop?.setSmartClipboardEnabled?.(updates.smart_clipboard_enabled);
        if (!updates.smart_clipboard_enabled) {
          setClipboardPrompt(null);
          setClipboardAssistResult(null);
        }
      }
      if (typeof updates.screen_hotkey_enabled === 'boolean') {
        window.kitsuDesktop?.setScreenHotkeyEnabled?.(updates.screen_hotkey_enabled);
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueOfflineMutation('settings', payload as Record<string, unknown>);
        await refreshPendingCount();
        return;
      }

      try {
        const res = await api.updateSettings(payload);
        if (seq === settingsMutationSeqRef.current) {
          settingsRef.current = res.settings;
          setSettings(res.settings);
          await cacheWorkspaceSnapshot({ settings: res.settings });
        }
      } catch {
        await enqueueOfflineMutation('settings', payload as Record<string, unknown>);
        await refreshPendingCount();
      }
    },
    [refreshPendingCount]
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(tasks));
    } catch {
      // ignore storage errors
    }
  }, [tasks]);

  const addTask = useCallback(
    (
      title: string,
      priority: 'normal' | 'high' = 'normal',
      options?: { note?: string; due_at?: string | null }
    ) => {
      const cleaned = title.trim();
      if (!cleaned) return;
      const nowIso = new Date().toISOString();
      const tempId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const cleanDue = options?.due_at ? String(options.due_at).trim() : null;
      const cleanNote = (options?.note || '').trim();
      const item: TodoTaskItem = {
        id: tempId,
        title: cleaned,
        note: cleanNote,
        due_at: cleanDue,
        done: false,
        priority,
        ai_action_status: cleanDue ? 'scheduled' : 'none',
        ai_result: null,
        executed_at: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setTasks((prev) => [item, ...prev]);

      if (typeof navigator === 'undefined' || navigator.onLine) {
        void api
          .createTask({
            id: tempId,
            title: cleaned,
            note: cleanNote,
            due_at: cleanDue,
            priority,
            done: false,
            createdAt: nowIso,
          })
          .then((res) => {
            setTasks((prev) => prev.map((t) => (t.id === tempId ? res.task : t)));
          })
          .catch(() => {});
      }
    },
    []
  );

  const updateTaskDetails = useCallback(
    async (
      id: string,
      updates: Partial<{
        title: string;
        note: string;
        due_at: string | null;
        priority: 'normal' | 'high';
        done: boolean;
      }>
    ) => {
      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== id) return t;
          const nextDue = updates.due_at !== undefined ? updates.due_at : t.due_at;
          const nextDone = updates.done !== undefined ? updates.done : t.done;
          return {
            ...t,
            ...updates,
            ai_action_status:
              updates.due_at !== undefined
                ? nextDue && !nextDone
                  ? 'scheduled'
                  : 'none'
                : t.ai_action_status,
            updatedAt: new Date().toISOString(),
          };
        })
      );
      if (typeof navigator === 'undefined' || navigator.onLine) {
        try {
          const res = await api.updateTask(id, updates);
          setTasks((prev) => prev.map((t) => (t.id === id ? res.task : t)));
        } catch {
          // keep optimistic local state
        }
      }
    },
    []
  );

  const toggleTask = useCallback((id: string) => {
    let targetDone = false;
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        targetDone = !t.done;
        return { ...t, done: targetDone, updatedAt: new Date().toISOString() };
      })
    );
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void api
        .updateTask(id, { done: targetDone })
        .then((res) => {
          setTasks((prev) => prev.map((t) => (t.id === id ? res.task : t)));
        })
        .catch(() => {});
    }
  }, []);

  const deleteTask = useCallback((id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    setDueTaskAlerts((prev) => prev.filter((t) => t.id !== id));
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void api.deleteTask(id).catch(() => {});
    }
  }, []);

  const clearCompletedTasks = useCallback(() => {
    setTasks((prev) => prev.filter((t) => !t.done));
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void api.clearCompletedTasks().catch(() => {});
    }
  }, []);

  const runTaskWithAi = useCallback(
    async (id: string): Promise<TodoTaskItem | null> => {
      setRunningTaskAiId(id);
      setTasks((prev) =>
        prev.map((t) => (t.id === id ? { ...t, ai_action_status: 'running' } : t))
      );
      try {
        const res = await api.executeTaskWithAi(id);
        setTasks(res.tasks);
        setEmotion(res.task.ai_action_status === 'failed' ? 'thinking' : 'happy', {
          durationMs: 4200,
        });
        return res.task;
      } catch {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === id
              ? { ...t, ai_action_status: 'failed', ai_result: 'Unable to execute AI task right now.' }
              : t
          )
        );
        return null;
      } finally {
        setRunningTaskAiId(null);
      }
    },
    [setEmotion]
  );

  const dismissDueTaskAlert = useCallback((id: string) => {
    setDueTaskAlerts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const dismissScheduleAlert = useCallback((runId: string) => {
    setScheduleAlerts((prev) => prev.filter((a) => a.runId !== runId));
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(stickyNotes));
    } catch {
      // ignore storage errors
    }
  }, [stickyNotes]);

  const addStickyNote = useCallback((content: string, color: StickyNoteColor = 'blue') => {
    const cleaned = content.trim();
    if (!cleaned) return;
    const nowIso = new Date().toISOString();
    const tempId = `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nextNote: StickyNoteItem = {
      id: tempId,
      content: cleaned,
      pinned: false,
      color,
      updatedAt: nowIso,
      createdAt: nowIso,
    };
    setStickyNotes((prev) => [nextNote, ...prev]);

    if (typeof navigator === 'undefined' || navigator.onLine) {
      void api
        .createNote({
          id: tempId,
          content: cleaned,
          pinned: false,
          color,
          updatedAt: nowIso,
        })
        .then((res) => {
          setStickyNotes((prev) => prev.map((n) => (n.id === tempId ? res.note : n)));
        })
        .catch(() => {});
    }
  }, []);

  const updateStickyNote = useCallback((id: string, content: string) => {
    const cleaned = content.trim();
    if (!cleaned) return;
    setStickyNotes((prev) =>
      prev.map((note) =>
        note.id === id ? { ...note, content: cleaned, updatedAt: new Date().toISOString() } : note
      )
    );
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void api
        .updateNote(id, { content: cleaned })
        .then((res) => {
          setStickyNotes((prev) => prev.map((n) => (n.id === id ? res.note : n)));
        })
        .catch(() => {});
    }
  }, []);

  const togglePinStickyNote = useCallback((id: string) => {
    let nextPinned = false;
    setStickyNotes((prev) =>
      prev.map((note) => {
        if (note.id !== id) return note;
        nextPinned = !note.pinned;
        return { ...note, pinned: nextPinned, updatedAt: new Date().toISOString() };
      })
    );
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void api
        .updateNote(id, { pinned: nextPinned })
        .then((res) => {
          setStickyNotes((prev) => prev.map((n) => (n.id === id ? res.note : n)));
        })
        .catch(() => {});
    }
  }, []);

  const setStickyNoteColor = useCallback((id: string, color: StickyNoteColor) => {
    setStickyNotes((prev) =>
      prev.map((note) => (note.id === id ? { ...note, color } : note))
    );
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void api
        .updateNote(id, { color })
        .then((res) => {
          setStickyNotes((prev) => prev.map((n) => (n.id === id ? res.note : n)));
        })
        .catch(() => {});
    }
  }, []);

  const deleteStickyNote = useCallback((id: string) => {
    setStickyNotes((prev) => prev.filter((note) => note.id !== id));
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void api.deleteNote(id).catch(() => {});
    }
  }, []);

  const timerSoundEnabledRef = useRef(timerState.soundEnabled);
  timerSoundEnabledRef.current = timerState.soundEnabled;
  const timerStateRef = useRef(timerState);
  timerStateRef.current = timerState;
  const stopwatchStateRef = useRef(stopwatchState);
  stopwatchStateRef.current = stopwatchState;

  useEffect(() => {
    setClientWorkbenchSnapshot({
      timer: {
        status: timerState.status,
        remainingSeconds: timerState.remainingSeconds,
        durationSeconds: timerState.durationSeconds,
        targetEndMs: timerState.targetEndMs,
        label: timerState.label,
      },
      stopwatch: {
        status: stopwatchState.status,
        elapsedMs: stopwatchState.elapsedMs,
        startedAtMs: stopwatchState.startedAtMs,
        lapCount: stopwatchState.laps.length,
      },
    });
  }, [
    timerState.status,
    timerState.remainingSeconds,
    timerState.durationSeconds,
    timerState.targetEndMs,
    timerState.label,
    stopwatchState.status,
    stopwatchState.elapsedMs,
    stopwatchState.startedAtMs,
    stopwatchState.laps.length,
  ]);

  // Countdown Timer & Pomodoro tick loop (timestamp delta so navigation/throttling never drifts)
  useEffect(() => {
    if (timerState.status !== 'running' || timerState.targetEndMs === null) return;
    const targetEndMs = timerState.targetEndMs;
    let completedHandled = false;

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((targetEndMs - Date.now()) / 1000));
      if (remaining <= 0) {
        if (completedHandled) return;
        completedHandled = true;
        setTimerState((prev) => {
          if (prev.status !== 'running') return prev;
          return {
            ...prev,
            remainingSeconds: 0,
            status: 'completed',
            targetEndMs: null,
            completedSessions:
              prev.mode === 'focus' ? prev.completedSessions + 1 : prev.completedSessions,
          };
        });
        if (timerSoundEnabledRef.current) {
          playTimerAlertChime();
        }
        setEmotion('excited', { durationMs: 5200 });
        return;
      }

      setTimerState((prev) =>
        prev.remainingSeconds === remaining ? prev : { ...prev, remainingSeconds: remaining }
      );
    };

    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [timerState.status, timerState.targetEndMs, setEmotion]);

  const selectTimerPreset = useCallback(
    (mode: TimerPresetMode, durationSeconds: number, label: string) => {
      const safeDuration = Math.max(10, Math.min(8 * 3600, Math.round(durationSeconds)));
      setTimerState((prev) => ({
        ...prev,
        mode,
        durationSeconds: safeDuration,
        remainingSeconds: safeDuration,
        status: 'idle',
        targetEndMs: null,
        label,
      }));
    },
    []
  );

  const startTimer = useCallback(() => {
    unlockTimerAudio();
    setTimerState((prev) => {
      const baseSeconds =
        prev.status === 'completed' || prev.remainingSeconds <= 0
          ? prev.durationSeconds
          : prev.remainingSeconds;
      return {
        ...prev,
        remainingSeconds: baseSeconds,
        status: 'running',
        targetEndMs: Date.now() + baseSeconds * 1000,
      };
    });
  }, []);

  const pauseTimer = useCallback(() => {
    setTimerState((prev) => {
      if (prev.status !== 'running') return prev;
      const remaining =
        prev.targetEndMs !== null
          ? Math.max(0, Math.ceil((prev.targetEndMs - Date.now()) / 1000))
          : prev.remainingSeconds;
      return {
        ...prev,
        remainingSeconds: remaining,
        status: 'paused',
        targetEndMs: null,
      };
    });
  }, []);

  const resetTimer = useCallback(() => {
    setTimerState((prev) => ({
      ...prev,
      remainingSeconds: prev.durationSeconds,
      status: 'idle',
      targetEndMs: null,
    }));
  }, []);

  const dismissTimerComplete = useCallback(() => {
    setTimerState((prev) => ({
      ...prev,
      remainingSeconds: prev.durationSeconds,
      status: 'idle',
      targetEndMs: null,
    }));
  }, []);

  const toggleTimerSound = useCallback(() => {
    setTimerState((prev) => {
      const nextSound = !prev.soundEnabled;
      try {
        window.localStorage.setItem(TIMER_SOUND_STORAGE_KEY, String(nextSound));
      } catch {
        // ignore storage errors
      }
      return { ...prev, soundEnabled: nextSound };
    });
  }, []);

  // Stopwatch high-precision tick loop
  useEffect(() => {
    if (stopwatchState.status !== 'running' || stopwatchState.startedAtMs === null) return;
    const startedAt = stopwatchState.startedAtMs;

    const tick = () => {
      const nextElapsed = Math.max(0, Date.now() - startedAt);
      setStopwatchState((prev) =>
        prev.status === 'running' ? { ...prev, elapsedMs: nextElapsed } : prev
      );
    };

    tick();
    const interval = window.setInterval(tick, 50);
    return () => window.clearInterval(interval);
  }, [stopwatchState.status, stopwatchState.startedAtMs]);

  const startStopwatch = useCallback(() => {
    setStopwatchState((prev) => {
      if (prev.status === 'running') return prev;
      return {
        ...prev,
        status: 'running',
        startedAtMs: Date.now() - prev.elapsedMs,
      };
    });
  }, []);

  const pauseStopwatch = useCallback(() => {
    setStopwatchState((prev) => {
      if (prev.status !== 'running') return prev;
      const currentElapsed =
        prev.startedAtMs !== null ? Math.max(0, Date.now() - prev.startedAtMs) : prev.elapsedMs;
      return {
        ...prev,
        status: 'paused',
        elapsedMs: currentElapsed,
        startedAtMs: null,
      };
    });
  }, []);

  const lapStopwatch = useCallback(() => {
    setStopwatchState((prev) => {
      if (prev.status === 'idle') return prev;
      const currentTotal =
        prev.status === 'running' && prev.startedAtMs !== null
          ? Math.max(0, Date.now() - prev.startedAtMs)
          : prev.elapsedMs;
      const previousTotal = prev.laps.length > 0 ? prev.laps[0].totalMs : 0;
      const nextLap = {
        id: `lap-${Date.now()}-${prev.laps.length + 1}`,
        lapNumber: prev.laps.length + 1,
        splitMs: Math.max(0, currentTotal - previousTotal),
        totalMs: currentTotal,
      };
      return {
        ...prev,
        elapsedMs: currentTotal,
        laps: [nextLap, ...prev.laps],
      };
    });
  }, []);

  const resetStopwatch = useCallback(() => {
    setStopwatchState({
      status: 'idle',
      elapsedMs: 0,
      startedAtMs: null,
      laps: [],
    });
  }, []);

  const openConversationInChat = useCallback((id: string) => {
    setActiveConversationId(id);
    setChatsTab('chat');
    setPage('chats');
  }, []);

  const createNewChat = useCallback(async () => {
    const res = await api.createConversation('New Conversation');
    await refreshConversations();
    setActiveConversationId(res.conversation.id);
    setChatsTab('chat');
    setPage('chats');
    return res.conversation;
  }, [refreshConversations]);

  const clearVoiceError = useCallback(() => setVoiceError(null), []);

  const stopVoicePlayback = useCallback(() => {
    stopSpeaking();
    setIsSynthesizingVoice(false);
    setIsSpeaking(false);
    setMouthLevel(0);
  }, []);

  const speakMessage = useCallback(
    async (
      text: string,
      emotionOverride?: KitsuEmotion,
      voiceOverride?: Partial<AppSettings['voice']>
    ) => {
      setVoiceError(null);
      const effectiveVoice = { ...settingsRef.current.voice, ...(voiceOverride || {}) };
      await speakText(text, effectiveVoice, {
        emotion: emotionOverride ?? emotionRef.current,
        onSynthesizing: (busy) => setIsSynthesizingVoice(busy),
        onStart: () => setIsSpeaking(true),
        onLevel: (lvl) => setMouthLevel(lvl),
        onEnd: () => {
          setIsSpeaking(false);
          setMouthLevel(0);
        },
        onError: (err) => setVoiceError(err),
      });
    },
    []
  );

  const recordInteraction = useCallback(() => {
    setBondInteractions((prev) => {
      const next = prev + 1;
      try {
        window.localStorage.setItem('kitsu_bond_interactions_v1', String(next));
      } catch {
        // ignore storage failures
      }
      return next;
    });
    void api
      .getCompanionPersonality()
      .then((res) => {
        if (res?.moodState) setCompanionMood(res.moodState);
        if (res?.lore) setKitsuLore(res.lore);
      })
      .catch(() => undefined);
  }, []);

  const applyCompanionMood = useCallback((mood: KitsuMoodState) => {
    setCompanionMood(mood);
  }, []);

  const recordMoodInteraction = useCallback(
    async (
      type: CompanionInteractionType,
      options?: { text?: string; intensity?: number; applyEmotion?: boolean }
    ) => {
      try {
        const res = await api.recordCompanionInteraction({
          type,
          text: options?.text,
          intensity: options?.intensity,
        });
        setCompanionMood(res.moodState);
        if (options?.applyEmotion !== false && res.reaction?.emotion) {
          setEmotion(res.reaction.emotion, { durationMs: 3800 });
        }
        return res;
      } catch {
        return null;
      }
    },
    [setEmotion]
  );

  const updateKitsuLore = useCallback(
    async (
      updates: Partial<{
        bioBangla: string;
        signatureTea: string;
        favoriteWeather: string;
        favoriteMusic: string;
        favoriteActivity: string;
        togglePreferenceId: string;
        addPreference: {
          label: string;
          category?: KitsuLorePreference['category'];
          note?: string;
        };
        removePreferenceId: string;
      }>
    ) => {
      try {
        const res = await api.updateCompanionLore(updates);
        setKitsuLore(res.lore);
        return res.lore;
      } catch {
        return null;
      }
    },
    []
  );

  const clearPendingChatPrompt = useCallback(() => setPendingChatPrompt(null), []);

  const launchChatWithPrompt = useCallback((promptText: string) => {
    const cleaned = promptText.trim();
    if (!cleaned) return;
    setPendingChatPrompt(cleaned);
    setChatsTab('chat');
    setPage('chats');
  }, []);

  const notifyPcAction = useCallback((pc?: PcControlCommandResponse) => {
    if (pc) {
      setLastPcAction(pc);
      if (pc.requiresConfirmation && pc.confirmationId) {
        setPendingPcConfirmation(pc);
      } else {
        setPendingPcConfirmation((prev) => {
          if (!prev) return null;
          if (!pc.confirmationId || prev.confirmationId === pc.confirmationId) {
            return null;
          }
          return prev;
        });
      }
      window.kitsuDesktop?.syncPcAction?.(pc);
    }
    setLastPcActionAt(Date.now());
  }, []);

  const dismissPendingPcConfirmation = useCallback(() => {
    setPendingPcConfirmation(null);
    window.kitsuDesktop?.syncPcAction?.(null);
  }, []);

  const resolvePendingPcConfirmation = useCallback(
    async (approved: boolean): Promise<PcControlCommandResponse | null> => {
      const target = pendingPcConfirmation;
      if (!target?.confirmationId || isConfirmingPcAction) return null;
      setIsConfirmingPcAction(true);
      try {
        const res = await api.confirmPcAction(target.confirmationId, approved);
        const resolved: PcControlCommandResponse = {
          ...res,
          confirmationId: target.confirmationId,
          requiresConfirmation: false,
        };
        notifyPcAction(resolved);
        setEmotionState(resolved.emotion || (approved ? 'happy' : 'neutral'));
        return resolved;
      } catch (err) {
        const failed: PcControlCommandResponse = {
          ok: false,
          status: 'failed',
          toolName: target.toolName,
          intent: target.intent,
          riskLevel: target.riskLevel,
          confirmationId: target.confirmationId,
          requiresConfirmation: false,
          bengaliResponse:
            err instanceof Error ? err.message : 'অনুমোদন প্রক্রিয়া সম্পন্ন হয়নি।',
          emotion: 'sad',
          error: err instanceof Error ? err.message : 'Confirmation failed',
        };
        notifyPcAction(failed);
        return failed;
      } finally {
        setIsConfirmingPcAction(false);
      }
    },
    [pendingPcConfirmation, isConfirmingPcAction, notifyPcAction]
  );

  const applyQuickActionCommand = useCallback(
    (cmd: QuickActionCommandResult): string => {
      if (!cmd.handled) return cmd.replyText || '';
      setActiveQuickActionTab(cmd.toolTab);
      setEmotion(cmd.emotion || 'happy', { durationMs: 4200 });

      switch (cmd.kind) {
        case 'tab_switch':
          return cmd.replyText;
        case 'timer_test_sound':
          unlockTimerAudio();
          playTimerAlertChime();
          return cmd.replyText;
        case 'timer_status': {
          const ts = timerStateRef.current;
          const rem =
            ts.status === 'running' && ts.targetEndMs !== null
              ? Math.max(0, Math.ceil((ts.targetEndMs - Date.now()) / 1000))
              : ts.remainingSeconds;
          if (ts.status === 'running') {
            return `টাইমার চলছে (${ts.label}): ${formatCountdownClock(rem)} বাকি আছে।`;
          }
          if (ts.status === 'paused') {
            return `টাইমার পজ করা আছে (${ts.label}): ${formatCountdownClock(rem)} বাকি।`;
          }
          if (ts.status === 'completed') {
            return `${ts.label} টাইমার সম্পন্ন হয়েছে!`;
          }
          return `টাইমার প্রস্তুত (${ts.label}): ${formatCountdownClock(ts.durationSeconds)}।`;
        }
        case 'stopwatch_status': {
          const sw = stopwatchStateRef.current;
          const elapsed =
            sw.status === 'running' && sw.startedAtMs !== null
              ? Math.max(0, Date.now() - sw.startedAtMs)
              : sw.elapsedMs;
          const stateLabel =
            sw.status === 'running' ? 'চলছে' : sw.status === 'paused' ? 'পজ করা' : 'প্রস্তুত';
          return `স্টপওয়াচ ${stateLabel}: ${formatStopwatchClock(elapsed)}${
            sw.laps.length > 0 ? ` · ${sw.laps.length}টি ল্যাপ` : ''
          }।`;
        }
        case 'timer_start': {
          unlockTimerAudio();
          const sec = Math.max(10, Math.min(8 * 3600, Math.round(cmd.payload?.durationSeconds ?? 25 * 60)));
          const mode = cmd.payload?.timerMode ?? 'custom';
          const label = cmd.payload?.timerLabel || `${Math.round(sec / 60)}m Timer`;
          setTimerState((prev) => ({
            ...prev,
            mode,
            durationSeconds: sec,
            remainingSeconds: sec,
            status: 'running',
            targetEndMs: Date.now() + sec * 1000,
            label,
          }));
          break;
        }
        case 'timer_pause':
          pauseTimer();
          break;
        case 'timer_resume':
          startTimer();
          break;
        case 'timer_reset':
          resetTimer();
          break;
        case 'timer_sound': {
          const nextSound = Boolean(cmd.payload?.soundEnabled);
          setTimerState((prev) => {
            try {
              window.localStorage.setItem(TIMER_SOUND_STORAGE_KEY, String(nextSound));
            } catch {
              // ignore storage errors
            }
            return { ...prev, soundEnabled: nextSound };
          });
          break;
        }
        case 'stopwatch_start':
          startStopwatch();
          break;
        case 'stopwatch_pause':
          pauseStopwatch();
          break;
        case 'stopwatch_lap':
          lapStopwatch();
          break;
        case 'stopwatch_reset':
          resetStopwatch();
          break;
        case 'task_add':
        case 'task_update':
        case 'task_toggle':
        case 'task_delete':
        case 'task_clear_done':
        case 'task_list':
        case 'task_run_ai':
          if (Array.isArray(cmd.payload?.tasks)) {
            setTasks(cmd.payload.tasks);
          }
          if (cmd.kind === 'task_run_ai' && cmd.payload?.task) {
            const ranTask = cmd.payload.task;
            setDueTaskAlerts((prev) => [ranTask, ...prev.filter((x) => x.id !== ranTask.id)].slice(0, 5));
          }
          break;
        case 'note_add':
        case 'note_edit':
        case 'note_color':
        case 'note_pin':
        case 'note_delete':
        case 'note_clear':
        case 'note_list':
          if (Array.isArray(cmd.payload?.notes)) {
            setStickyNotes(cmd.payload.notes);
          } else if (cmd.kind === 'note_clear') {
            setStickyNotes([]);
          }
          break;
        case 'memory_add':
        case 'memory_update':
        case 'memory_delete':
        case 'memory_toggle':
        case 'memory_list':
          if (Array.isArray(cmd.payload?.memories)) {
            setMemories(cmd.payload.memories);
          } else {
            void refreshMemories();
          }
          break;
        case 'floating_toggle': {
          const desired = cmd.payload?.floatingVisible;
          if (window.kitsuDesktop?.isElectron) {
            window.kitsuDesktop.toggleCompanion?.(desired);
          } else {
            setFloatingOverlayOpen(typeof desired === 'boolean' ? desired : !floatingOverlayOpen);
          }
          break;
        }
        case 'pc_tab_open':
          setToolsTab('pc_control');
          setPage('tools');
          break;
        case 'schedule_add':
          if (cmd.payload?.schedule) {
            const createdSched = cmd.payload.schedule;
            setSchedules((prev) => [
              createdSched,
              ...prev.filter((item) => item.id !== createdSched.id),
            ]);
          }
          void refreshSchedules();
          break;
        case 'app_navigate':
          if (cmd.payload?.targetPage) {
            applyParsedAppAutomationRef.current?.({
              kind: 'app_navigate',
              targetPage: cmd.payload.targetPage,
              targetSubTab: cmd.payload.targetSubTab as
                | ChatsHubTab
                | ToolsHubTab
                | CharacterHubTab
                | SettingsHubTab
                | QuickActionToolId
                | undefined,
              prefillText: cmd.payload.prefillText,
              replyText: cmd.replyText,
              emotion: cmd.emotion || 'happy',
            });
          }
          break;
        case 'app_system':
          if (cmd.payload?.systemAction) {
            applyParsedAppAutomationRef.current?.({
              kind: 'app_system',
              systemAction: cmd.payload.systemAction as AppAutomationCommand extends {
                kind: 'app_system';
                systemAction: infer S;
              }
                ? S
                : never,
              prefillText: cmd.payload.prefillText,
              replyText: cmd.replyText,
              emotion: cmd.emotion || 'happy',
            });
          }
          break;
        case 'app_setting':
          if (cmd.payload?.settingKey && cmd.payload.settingValue !== undefined) {
            const rawVal = cmd.payload.settingValue;
            const parsedVal =
              rawVal === 'true' ? true : rawVal === 'false' ? false : rawVal;
            applyParsedAppAutomationRef.current?.({
              kind: 'app_setting',
              settingKey: cmd.payload.settingKey as Extract<
                AppAutomationCommand,
                { kind: 'app_setting' }
              >['settingKey'],
              settingValue: parsedVal as boolean | string,
              replyText: cmd.replyText,
              emotion: cmd.emotion || 'happy',
            });
          }
          break;
        case 'character_pref':
          if (cmd.payload?.settingKey && cmd.payload.settingValue !== undefined) {
            const rawVal = cmd.payload.settingValue;
            const numVal =
              typeof rawVal === 'number'
                ? rawVal
                : rawVal === 'true'
                  ? 1
                  : rawVal === 'false'
                    ? 0
                    : Number(rawVal);
            if (Number.isFinite(numVal)) {
              applyParsedAppAutomationRef.current?.({
                kind: 'character_pref',
                settingKey: cmd.payload.settingKey as Extract<
                  AppAutomationCommand,
                  { kind: 'character_pref' }
                >['settingKey'],
                settingValue: numVal,
                replyText: cmd.replyText,
                emotion: cmd.emotion || 'happy',
              });
            }
          }
          break;
      }
      return cmd.replyText;
    },
    [
      lapStopwatch,
      pauseStopwatch,
      pauseTimer,
      refreshMemories,
      refreshSchedules,
      resetStopwatch,
      resetTimer,
      setEmotion,
      startStopwatch,
      startTimer,
      floatingOverlayOpen,
      setFloatingOverlayOpen,
    ]
  );

  const clearAppVoiceNotice = useCallback(() => {
    if (appVoiceNoticeTimerRef.current) {
      window.clearTimeout(appVoiceNoticeTimerRef.current);
      appVoiceNoticeTimerRef.current = null;
    }
    setAppVoiceNotice(null);
  }, []);

  const showAppVoiceNotice = useCallback((msg: string, ms = 4200) => {
    if (appVoiceNoticeTimerRef.current) {
      window.clearTimeout(appVoiceNoticeTimerRef.current);
    }
    setAppVoiceNotice(msg);
    appVoiceNoticeTimerRef.current = window.setTimeout(() => {
      setAppVoiceNotice(null);
      appVoiceNoticeTimerRef.current = null;
    }, ms);
  }, []);

  const applyParsedAppAutomation = useCallback(
    (cmd: AppAutomationCommand): string => {
      setEmotion(cmd.emotion || 'happy', { durationMs: 3600 });
      let finalReply = cmd.replyText;

      if (cmd.kind === 'app_navigate') {
        const sub = cmd.targetSubTab;
        if (cmd.targetPage === 'dashboard') {
          if (sub && ['tasks', 'timer', 'stopwatch', 'notes', 'pc'].includes(sub)) {
            setActiveQuickActionTab(sub as QuickActionToolId);
          }
          setPage('dashboard');
        } else if (cmd.targetPage === 'chats') {
          if (sub === 'history' || sub === 'chat') setChatsTab(sub);
          setPage('chats');
        } else if (cmd.targetPage === 'tools') {
          if (
            sub &&
            [
              'agent',
              'doc_brain',
              'games',
              'pc_control',
              'mobile_remote',
              'todo',
              'vault',
              'schedules',
            ].includes(sub)
          ) {
            setToolsTab(sub as ToolsHubTab);
          }
          setPage('tools');
        } else if (cmd.targetPage === 'character') {
          if (sub === 'look' || sub === 'voice') setCharacterTab(sub);
          setPage('character');
        } else if (cmd.targetPage === 'settings') {
          if (sub === 'general' || sub === 'permissions' || sub === 'api') setSettingsTab(sub);
          setPage('settings');
        } else {
          setPage(cmd.targetPage);
        }
      } else if (cmd.kind === 'app_system') {
        switch (cmd.systemAction) {
          case 'chat_new':
            void createNewChat();
            break;
          case 'cursor_hud_open':
            window.dispatchEvent(
              new CustomEvent('kitsu:open-cursor-hud', {
                detail: cmd.prefillText ? { prompt: cmd.prefillText } : undefined,
              })
            );
            break;
          case 'cursor_hud_close':
            window.dispatchEvent(new Event('kitsu:close-cursor-hud'));
            break;
          case 'phone_mic_open':
            setPhoneMicModalOpen(true);
            break;
          case 'phone_mic_close':
            setPhoneMicModalOpen(false);
            break;
          case 'floating_show':
            if (window.kitsuDesktop?.isElectron) window.kitsuDesktop.toggleCompanion?.(true);
            else setFloatingOverlayOpen(true);
            break;
          case 'floating_hide':
            if (window.kitsuDesktop?.isElectron) window.kitsuDesktop.toggleCompanion?.(false);
            else setFloatingOverlayOpen(false);
            break;
          case 'floating_toggle':
            if (window.kitsuDesktop?.isElectron) window.kitsuDesktop.toggleCompanion?.();
            else setFloatingOverlayOpen(!floatingOverlayOpen);
            break;
          case 'screen_help_run':
            void appScreenAssistRef.current?.({ mode: 'explain' });
            break;
          case 'voice_stop':
            stopVoicePlayback();
            break;
          case 'voice_mute':
            if (isLiveVoiceActiveRef.current && !isMicMutedRef.current) {
              toggleLiveMuteRef.current?.();
            }
            break;
          case 'voice_unmute':
            if (isLiveVoiceActiveRef.current && isMicMutedRef.current) {
              toggleLiveMuteRef.current?.();
            }
            break;
          case 'live_voice_start':
            void startLiveConvRef.current?.();
            break;
          case 'live_voice_end':
            endLiveConvRef.current?.();
            break;
          case 'confirm_approve':
            void resolvePendingPcConfirmation(true);
            break;
          case 'confirm_cancel':
            void resolvePendingPcConfirmation(false);
            break;
          case 'workspace_refresh':
            void refreshAll();
            break;
          case 'app_status':
            finalReply = `আমি এখন "${pageRef.current}" পেজে আছি। লাইভ ভয়েস ${
              isLiveVoiceActiveRef.current ? 'চালু' : 'বন্ধ'
            }, মেমোরি ${settingsRef.current.memory_enabled ? 'চালু' : 'বন্ধ'}।`;
            break;
        }
      } else if (cmd.kind === 'app_setting') {
        const cur = settingsRef.current;
        if (cmd.settingKey === 'pc_control.enabled') {
          void updateAppSettings({
            pc_control: {
              ...(cur.pc_control || {
                enabled: true,
                wakeWordEnabled: false,
                wakeWord: 'kitsu',
                allowScreenVisionUpload: false,
                logRetentionDays: 30,
                permissions: createDefaultPcPermissions(),
              }),
              enabled: Boolean(cmd.settingValue),
            },
          });
        } else if (cmd.settingKey === 'voice.autoSpeakReplies') {
          void updateAppSettings({
            voice: { ...cur.voice, autoSpeakReplies: Boolean(cmd.settingValue) },
          });
        } else if (cmd.settingKey === 'voice.ttsEnabled') {
          void updateAppSettings({
            voice: { ...cur.voice, ttsEnabled: Boolean(cmd.settingValue) },
          });
        } else if (cmd.settingKey === 'language') {
          const langVal =
            cmd.settingValue === 'bn' || cmd.settingValue === 'en' ? cmd.settingValue : 'auto';
          void updateAppSettings({ language: langVal });
        } else {
          void updateAppSettings({
            [cmd.settingKey]: Boolean(cmd.settingValue),
          } as Partial<AppSettings>);
        }
      } else if (cmd.kind === 'character_pref') {
        void updateCharacterPrefs({
          [cmd.settingKey]: cmd.settingValue,
        } as Partial<CharacterPreferences>);
      }

      showAppVoiceNotice(finalReply);
      return finalReply;
    },
    [
      createNewChat,
      floatingOverlayOpen,
      refreshAll,
      resolvePendingPcConfirmation,
      setEmotion,
      setFloatingOverlayOpen,
      showAppVoiceNotice,
      stopVoicePlayback,
      updateAppSettings,
      updateCharacterPrefs,
    ]
  );

  const applyParsedAppAutomationRef = useRef<((cmd: AppAutomationCommand) => string) | null>(null);
  applyParsedAppAutomationRef.current = applyParsedAppAutomation;

  const executeAppAutomation = useCallback(
    async (
      text: string,
      options?: { speak?: boolean }
    ): Promise<{ handled: boolean; replyText: string; emotion: KitsuEmotion } | null> => {
      const hasPendingConfirm = Boolean(
        pendingPcConfirmRef.current?.requiresConfirmation &&
          pendingPcConfirmRef.current?.confirmationId
      );
      const parsed = parseAppAutomationCommand(text, { hasPendingConfirm });
      if (!parsed) return null;
      const replyText = applyParsedAppAutomation(parsed);
      if (options?.speak && settingsRef.current.voice.ttsEnabled && replyText) {
        void speakMessage(replyText, parsed.emotion);
      }
      return { handled: true, replyText, emotion: parsed.emotion };
    },
    [applyParsedAppAutomation, speakMessage]
  );
  executeAppAutomationRef.current = executeAppAutomation;

  // Automatic scheduled due-task & recurring automation executor
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const isSpeakingRef = useRef(isSpeaking);
  isSpeakingRef.current = isSpeaking;
  const dueTickInFlightRef = useRef(false);

  const deliverScheduleAlerts = useCallback(
    (alerts: ScheduleTickAlert[]) => {
      if (!Array.isArray(alerts) || alerts.length === 0) return;

      const visibleAlerts = alerts.filter((a) => !a.suppressPopup);
      if (visibleAlerts.length > 0) {
        setScheduleAlerts((prev) => {
          const seen = new Set(visibleAlerts.map((a) => a.runId));
          return [...visibleAlerts, ...prev.filter((p) => !seen.has(p.runId))].slice(0, 6);
        });
        setEmotion(
          visibleAlerts.some((a) => a.status === 'failed')
            ? 'sad'
            : visibleAlerts.some((a) => a.status === 'pending_approval')
              ? 'thinking'
              : 'excited',
          { durationMs: 5200 }
        );
        if (timerSoundEnabledRef.current) {
          playTimerAlertChime();
        }
        const firstPopup = visibleAlerts[0];
        if (
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted' &&
          document.visibilityState !== 'visible'
        ) {
          try {
            new Notification(firstPopup.scheduleName, {
              body: firstPopup.outputText || firstPopup.summary,
            });
          } catch {
            // ignore notification errors
          }
        }
      }

      if (alerts.some((a) => Boolean(a.conversationId))) {
        void refreshConversationsRef.current();
      }

      const vs = settingsRef.current.voice;
      const voiceCandidate = alerts.find(
        (a) =>
          !a.suppressVoice &&
          (a.deliveryMode === 'voice' || a.deliveryMode === 'all') &&
          Boolean(a.outputText || a.summary)
      );
      if (
        voiceCandidate &&
        vs.autoSpeakReplies !== false &&
        vs.ttsEnabled &&
        !isSpeakingRef.current
      ) {
        const spokenText = (voiceCandidate.outputText || voiceCandidate.summary).slice(0, 320);
        void speakMessage(`${voiceCandidate.scheduleName}: ${spokenText}`, 'happy');
      }
    },
    [setEmotion, speakMessage]
  );

  const createAutomation = useCallback(
    async (input: Parameters<typeof api.createSchedule>[0]) => {
      const res = await api.createSchedule({
        ...input,
        clientTime: getClientTimeContext(),
      });
      await refreshSchedules();
      return res.schedule;
    },
    [refreshSchedules]
  );

  const updateAutomation = useCallback(
    async (id: string, updates: Parameters<typeof api.updateSchedule>[1]) => {
      const res = await api.updateSchedule(id, updates);
      await refreshSchedules();
      return res.schedule;
    },
    [refreshSchedules]
  );

  const deleteAutomation = useCallback(
    async (id: string) => {
      await api.deleteSchedule(id);
      await refreshSchedules();
    },
    [refreshSchedules]
  );

  const runAutomationNow = useCallback(
    async (id: string) => {
      const res = await api.runScheduleNow(id);
      await refreshSchedules();
      if (res.alert) {
        deliverScheduleAlerts([res.alert]);
      }
      return res;
    },
    [deliverScheduleAlerts, refreshSchedules]
  );

  const recoverMissedAutomation = useCallback(
    async (id: string, decision: 'catchup' | 'skip') => {
      const res = await api.recoverMissedSchedule(id, decision);
      await refreshSchedules();
      if (res.alert) {
        deliverScheduleAlerts([res.alert]);
      }
    },
    [deliverScheduleAlerts, refreshSchedules]
  );

  const resolveScheduleApproval = useCallback(
    async (runId: string, decision: 'approve' | 'reject') => {
      const res = await api.resolveScheduleRun(runId, decision);
      setScheduleAlerts((prev) => prev.filter((a) => a.runId !== runId));
      await refreshSchedules();
      if (res.run) {
        setEmotion(res.ok ? 'happy' : 'thinking', { durationMs: 4000 });
      }
    },
    [refreshSchedules, setEmotion]
  );

  const checkDueTasksNow = useCallback(
    async (forceCheck = false, startup = false) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (dueTickInFlightRef.current) return;
      dueTickInFlightRef.current = true;

      try {
        const clientTime = getClientTimeContext();
        const tickRes = await api.tickSchedules({ clientTime, startup });

        if (tickRes.executedTasks && tickRes.executedTasks.length > 0) {
          const latestTasks = await api.listTasks().catch(() => null);
          if (latestTasks) {
            setTasks(latestTasks.tasks);
          } else {
            const byId = new Map(tickRes.executedTasks.map((t) => [t.id, t]));
            setTasks((prev) => prev.map((t) => byId.get(t.id) ?? t));
          }
          setDueTaskAlerts((prev) => {
            const seen = new Set(tickRes.executedTasks.map((e) => e.id));
            return [...tickRes.executedTasks, ...prev.filter((p) => !seen.has(p.id))].slice(0, 5);
          });
          setEmotion('excited', { durationMs: 5500 });
          if (timerSoundEnabledRef.current) {
            playTimerAlertChime();
          }
          const vs = settingsRef.current.voice;
          const first = tickRes.executedTasks[0];
          if (vs.autoSpeakReplies !== false && vs.ttsEnabled && !isSpeakingRef.current && first?.ai_result) {
            void speakMessage(`Scheduled task update for ${first.title}: ${first.ai_result}`, 'happy');
          }
        } else if (forceCheck) {
          const hasLocalDue = tasksRef.current.some(
            (t) =>
              !t.done &&
              t.ai_action_status === 'scheduled' &&
              Boolean(t.due_at) &&
              new Date(t.due_at!).getTime() <= Date.now()
          );
          if (hasLocalDue) {
            const dueRes = await api.processDueTasks(clientTime);
            if (dueRes.executed.length > 0) {
              setTasks(dueRes.tasks);
              setDueTaskAlerts((prev) => {
                const seen = new Set(dueRes.executed.map((e) => e.id));
                return [...dueRes.executed, ...prev.filter((p) => !seen.has(p.id))].slice(0, 5);
              });
            }
          }
        }

        if (
          (tickRes.executedRuns && tickRes.executedRuns.length > 0) ||
          (tickRes.missedDetected && tickRes.missedDetected.length > 0)
        ) {
          await refreshSchedules();
        }
        if (tickRes.alerts && tickRes.alerts.length > 0) {
          deliverScheduleAlerts(tickRes.alerts);
        }
      } catch {
        // non-fatal poll failure
      } finally {
        dueTickInFlightRef.current = false;
      }
    },
    [deliverScheduleAlerts, refreshSchedules, setEmotion, speakMessage]
  );

  useEffect(() => {
    if (isCompanionWindow) return;
    const bootTimer = window.setTimeout(() => {
      void checkDueTasksNow(true, true);
    }, 3500);
    const interval = window.setInterval(() => {
      void checkDueTasksNow(false, false);
    }, 15000);
    const onFocus = () => {
      void checkDueTasksNow(false, false);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearTimeout(bootTimer);
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [checkDueTasksNow, isCompanionWindow]);

  // Live sync from paired Wi-Fi Mobile Remote -> PC timers, tasks, sticky notes, Live Voice, emotion
  const mobileEventSeqRef = useRef(0);
  const startLiveVoiceHandlerRef = useRef<() => void>(() => {});
  const endLiveVoiceHandlerRef = useRef<() => void>(() => {});
  const toggleLiveMuteHandlerRef = useRef<() => void>(() => {});
  const liveVoiceStateSnapshotRef = useRef<{ active: boolean; state: string; muted: boolean }>({
    active: false,
    state: 'off',
    muted: false,
  });

  useEffect(() => {
    if (isCompanionWindow) return;
    let active = true;

    const pollRemoteEvents = async () => {
      try {
        const res = await api.pollMobileRemoteEvents(
          mobileEventSeqRef.current,
          liveVoiceStateSnapshotRef.current
        );
        if (!active || !res?.ok) return;
        if (typeof res.latestSeq === 'number' && res.latestSeq > mobileEventSeqRef.current) {
          mobileEventSeqRef.current = res.latestSeq;
        }
        for (const ev of res.events || []) {
          if (ev.type === 'live_voice_toggle') {
            if (ev.liveVoiceAction === 'start') {
              startLiveVoiceHandlerRef.current();
            } else if (ev.liveVoiceAction === 'stop') {
              endLiveVoiceHandlerRef.current();
            } else {
              toggleLiveVoiceHandlerRef.current();
            }
          } else if (ev.type === 'live_voice_mute') {
            toggleLiveMuteHandlerRef.current();
          }
          if (ev.quickAction) {
            applyQuickActionCommandRef.current(ev.quickAction);
          }
          if (Array.isArray(ev.tasks)) {
            setTasks(ev.tasks);
          }
          if (Array.isArray(ev.notes)) {
            setStickyNotes(ev.notes);
          }
          if (ev.emotion) {
            setEmotion(ev.emotion, { durationMs: 4200 });
          }
        }
      } catch {
        // ignore transient poll failures
      }
    };

    const timer = window.setInterval(() => {
      void pollRemoteEvents();
    }, 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isCompanionWindow, setEmotion]);

  const setEmotionRef = useRef(setEmotion);
  const refreshConversationsRef = useRef(refreshConversations);
  const refreshUsageRef = useRef(refreshUsage);
  const refreshMcpDataRef = useRef(refreshMcpData);
  const recordInteractionRef = useRef(recordInteraction);
  const applyQuickActionCommandRef = useRef(applyQuickActionCommand);
  const notifyPcActionRef = useRef(notifyPcAction);
  setEmotionRef.current = setEmotion;
  refreshConversationsRef.current = refreshConversations;
  refreshUsageRef.current = refreshUsage;
  refreshMcpDataRef.current = refreshMcpData;
  recordInteractionRef.current = recordInteraction;
  applyQuickActionCommandRef.current = applyQuickActionCommand;
  notifyPcActionRef.current = notifyPcAction;

  const ensureLiveSession = useCallback(() => {
    if (!liveSessionRef.current) {
      liveSessionRef.current = new KitsuLiveVoiceSession({
        onStateChange: (next) => {
          setLiveVoiceState(next);
          if (next === 'speaking') {
            setIsSpeaking(true);
          } else {
            setIsSpeaking(false);
            setMouthLevel(0);
            if (next === 'thinking') {
              setEmotionRef.current('thinking', { persistent: true });
            } else if (next === 'listening' || next === 'interrupted') {
              if (emotionRef.current === 'thinking') {
                setEmotionRef.current('neutral', { persistent: true });
              }
            } else if (next === 'off') {
              setEmotionRef.current('neutral', { persistent: true });
            }
          }
        },
        onTransportChange: (t) => setLiveVoiceTransport(t),
        onMicPermissionChange: (p) => setMicPermission(p),
        onMicLevel: (lvl) => setLiveMicLevel(lvl),
        onMouthLevel: (lvl) => setMouthLevel(lvl),
        onEmotion: (em) => {
          setEmotionRef.current(em, { durationMs: 5500 });
        },
        onInputTranscript: (txt) => setLiveInputTranscript(txt),
        onOutputTranscript: (txt) => setLiveOutputTranscript(txt),
        onConversationAssigned: (convId) => {
          setActiveConversationId(convId);
          void refreshConversationsRef.current();
        },
        onTurnCommitted: () => {
          setLastLiveTurnVersion((v) => v + 1);
          recordInteractionRef.current();
          void refreshConversationsRef.current();
          void refreshUsageRef.current();
        },
        onNotice: (msg) => setLiveVoiceNotice(msg),
        onError: (err) => setLiveVoiceError(err),
        onQuickAction: (cmd) => {
          applyQuickActionCommandRef.current(cmd);
        },
        onPcAction: (pc) => {
          notifyPcActionRef.current(pc);
        },
        onMcpToolEvent: (evt) => {
          if (evt.serverId === 'kitsu-mcp-manager') {
            void refreshMcpDataRef.current();
          }
        },
        interceptTranscript: async (transcript) => {
          // 1. Check active Mini Game handler first (zero LLM calls)
          if (gameVoiceHandlerRef.current) {
            const handled = await gameVoiceHandlerRef.current(transcript);
            if (handled?.handled) return handled;
          }
          // 2. Check pending random game invitation response on Dashboard
          if (pendingGameInviteRef.current) {
            const parsed = parseVoiceGameCommand(transcript, {
              hasPendingInvite: true,
              activeGame: null,
            });
            if (parsed?.type === 'accept_invite') {
              const target = pendingGameInviteRef.current.gameId;
              setSelectedMiniGame(target);
              setPendingGameInvite(null);
              setToolsTab('games');
              setPage('tools');
              return {
                handled: true,
                replyText: 'ইয়ে! চলো তাহলে খেলা শুরু করি!',
                emotion: 'excited',
              };
            }
            if (parsed?.type === 'reject_invite') {
              const currentMem = gameMemoryRef.current;
              const rejections = currentMem.rejectionsInRow + 1;
              const cooldownMs = rejections >= 2 ? 15 * 60 * 1000 : 8 * 60 * 1000;
              const updated: GameMemoryStore = {
                ...currentMem,
                rejectionsInRow: rejections,
                invitationCooldownUntil: Date.now() + cooldownMs,
              };
              setGameMemory(updated);
              saveGameMemory(updated);
              setPendingGameInvite(null);
              return {
                handled: true,
                replyText: 'আচ্ছা ঠিক আছে, পরে ফ্রি হলে খেলব!',
                emotion: 'caring',
              };
            }
          }
          // 2.5. Full App Page, Tab, Overlay & Setting Voice Automation (zero LLM calls)
          if (executeAppAutomationRef.current) {
            const appRes = await executeAppAutomationRef.current(transcript);
            if (appRes?.handled) {
              return appRes;
            }
          }
          // 3. PC Control voice commands (chatMode=true so normal conversation passes through cleanly)
          if (settingsRef.current.pc_control?.enabled !== false) {
            try {
              const pcRes = await api.tryPcCommand(transcript, 'voice');
              if (pcRes && pcRes.handled) {
                notifyPcActionRef.current(pcRes);
                return {
                  handled: true,
                  replyText: pcRes.bengaliResponse,
                  emotion: pcRes.emotion,
                };
              }
            } catch {
              // allow normal conversation when PC bridge unreachable
            }
          }
          return null;
        },
      });
    }
    return liveSessionRef.current;
  }, []);

  const ensurePhoneBridge = useCallback(() => {
    if (!phoneBridgeRef.current) {
      phoneBridgeRef.current = new PhoneMicPcBridge({
        onStatusChange: (next) => setPhoneMicStatus(next),
        onSessionChange: (info) => setPhoneMicSession(info),
        onRemoteStreamChange: (stream) => {
          phoneMicStreamRef.current = stream;
          const live = liveSessionRef.current;
          if (live && live.isActive()) {
            void live.setInputStream(stream, 'Phone Microphone');
          }
        },
        onMutedChange: (muted) => {
          setPhoneMicMuted(muted);
          const live = liveSessionRef.current;
          if (live && live.isActive() && live.isUsingExternalInput()) {
            live.setMuted(muted);
            setIsMicMuted(muted);
          }
        },
        onAudioLevel: (lvl) => setPhoneMicLevel(lvl),
        onError: (err) => setPhoneMicError(err),
      });
    }
    return phoneBridgeRef.current;
  }, []);

  const startPhoneMicPairing = useCallback(async () => {
    const bridge = ensurePhoneBridge();
    setPhoneMicError(null);
    await bridge.createPairing();
  }, [ensurePhoneBridge]);

  const disconnectPhoneMic = useCallback(() => {
    phoneMicStreamRef.current = null;
    phoneBridgeRef.current?.disconnect();
    setPhoneMicLevel(0);
    setPhoneMicMuted(false);
    const live = liveSessionRef.current;
    if (live && live.isActive() && live.isUsingExternalInput()) {
      void live.setInputStream(null);
    }
  }, []);

  const togglePhoneMicMute = useCallback(() => {
    const bridge = phoneBridgeRef.current;
    if (!bridge) return;
    const next = !phoneMicMutedRef.current;
    bridge.setMuted(next);
    const live = liveSessionRef.current;
    if (live && live.isActive() && live.isUsingExternalInput()) {
      live.setMuted(next);
      setIsMicMuted(next);
    }
  }, []);

  const startLiveConversation = useCallback(
    async (options?: { gameVoiceMode?: boolean }) => {
      const gameVoiceMode = Boolean(
        options?.gameVoiceMode || (pageRef.current === 'tools' && toolsTabRef.current === 'games')
      );
      if (typeof navigator !== 'undefined' && !navigator.onLine && !gameVoiceMode) {
        setLiveVoiceError(
          'Offline Mode: Live AI voice conversation requires an internet connection.'
        );
        return;
      }
      const session = ensureLiveSession();
      setLiveVoiceError(null);
      setLiveVoiceNotice(null);
      const externalStream = phoneMicStreamRef.current;
      const shouldStartMuted = Boolean(externalStream && phoneMicMutedRef.current);
      setIsMicMuted(shouldStartMuted);

      const started = await session.start({
        conversationId: activeConversationIdRef.current,
        voiceSettings: settingsRef.current.voice,
        getVoiceSettings: () => settingsRef.current.voice,
        localPipelineOnly: gameVoiceMode,
        externalInputStream: externalStream,
        externalInputLabel: externalStream ? 'Phone Microphone' : undefined,
        ensureConversation: async () => {
          if (activeConversationIdRef.current) return activeConversationIdRef.current;
          const created = await api.createConversation('Live Voice Chat');
          await refreshConversationsRef.current();
          setActiveConversationId(created.conversation.id);
          return created.conversation.id;
        },
      });
      if (started && shouldStartMuted) {
        session.setMuted(true);
      }
    },
    [ensureLiveSession]
  );

  const endLiveConversation = useCallback(() => {
    liveSessionRef.current?.stop();
    setIsMicMuted(false);
    setLiveMicLevel(0);
    setIsSpeaking(false);
    setMouthLevel(0);
    setLiveVoiceNotice(null);
    setEmotionRef.current('neutral', { persistent: true });
  }, []);

  const toggleLiveMute = useCallback(() => {
    const session = liveSessionRef.current;
    if (!session || !session.isActive()) return;
    const next = !session.isMuted();
    session.setMuted(next);
    setIsMicMuted(next);
    if (session.isUsingExternalInput() && phoneBridgeRef.current) {
      phoneBridgeRef.current.setMuted(next);
    }
  }, []);

  const clearLiveVoiceError = useCallback(() => setLiveVoiceError(null), []);

  useEffect(() => {
    return () => {
      liveSessionRef.current?.stop();
      phoneBridgeRef.current?.disconnect();
    };
  }, []);

  const localLiveVoiceActive =
    liveVoiceState === 'connecting' ||
    liveVoiceState === 'listening' ||
    liveVoiceState === 'thinking' ||
    liveVoiceState === 'speaking' ||
    liveVoiceState === 'interrupted';

  toggleLiveVoiceHandlerRef.current = () => {
    if (localLiveVoiceActive) {
      endLiveConversation();
    } else {
      void startLiveConversation();
    }
  };
  startLiveVoiceHandlerRef.current = () => {
    if (!localLiveVoiceActive) {
      void startLiveConversation();
    }
  };
  endLiveVoiceHandlerRef.current = () => {
    if (localLiveVoiceActive) {
      endLiveConversation();
    }
  };
  toggleLiveMuteHandlerRef.current = () => {
    toggleLiveMute();
  };
  liveVoiceStateSnapshotRef.current = {
    active: localLiveVoiceActive,
    state: liveVoiceState,
    muted: isMicMuted,
  };

  useEffect(() => {
    if (isCompanionWindow) return;
    void api
      .pollMobileRemoteEvents(mobileEventSeqRef.current, {
        active: localLiveVoiceActive,
        state: liveVoiceState,
        muted: isMicMuted,
      })
      .catch(() => {});
  }, [isCompanionWindow, localLiveVoiceActive, liveVoiceState, isMicMuted]);

  const isLiveVoiceActive = isCompanionWindow ? syncedLiveVoiceActive : localLiveVoiceActive;
  isMicMutedRef.current = isMicMuted;
  isLiveVoiceActiveRef.current = isLiveVoiceActive;
  startLiveConvRef.current = startLiveConversation;
  endLiveConvRef.current = endLiveConversation;
  toggleLiveMuteRef.current = toggleLiveMute;

  const lastVoiceSyncAtRef = useRef(0);
  const prevVoiceFlagRef = useRef<{ speaking: boolean; live: boolean }>({
    speaking: false,
    live: false,
  });

  useEffect(() => {
    if (isCompanionWindow || !window.kitsuDesktop?.syncVoiceState) return;
    const prev = prevVoiceFlagRef.current;
    const flagsChanged =
      prev.speaking !== isSpeaking || prev.live !== localLiveVoiceActive;
    const now = Date.now();
    if (!flagsChanged && now - lastVoiceSyncAtRef.current < 55) return;

    prevVoiceFlagRef.current = { speaking: isSpeaking, live: localLiveVoiceActive };
    lastVoiceSyncAtRef.current = now;
    window.kitsuDesktop.syncVoiceState({
      isSpeaking,
      isLiveVoiceActive: localLiveVoiceActive,
      mouthLevel,
    });
  }, [isCompanionWindow, isSpeaking, localLiveVoiceActive, mouthLevel]);

  const stopAudioBeatSync = useCallback(() => {
    audioBeatCaptureRef.current?.stop(true, setAudioBeatState);
    setAudioBeatCaptureSource('off');
    setAudioBeatState(INACTIVE_AUDIO_BEAT_TELEMETRY);
  }, []);

  const clearAudioBeatError = useCallback(() => {
    setAudioBeatError(null);
  }, []);

  const startAudioBeatSync = useCallback(
    async (mode: AudioCaptureStartMode = 'system') => {
      setAudioBeatError(null);
      if (characterPrefsRef.current.audio_vibe_sync_enabled === 0) {
        await updateCharacterPrefs({ audio_vibe_sync_enabled: 1 });
      }
      if (!audioBeatCaptureRef.current) {
        audioBeatCaptureRef.current = new AudioBeatCaptureController();
      }
      try {
        const startedSource = await audioBeatCaptureRef.current.start({
          mode,
          getVibe: () => audioVibeKindRef.current,
          getSensitivity: () => characterPrefsRef.current.beat_sensitivity ?? 1.0,
          getStylePreset: () => characterPrefsRef.current.beat_style ?? 'auto',
          onTelemetry: (telemetry) => {
            setAudioBeatState(telemetry);
          },
          onEnded: () => {
            setAudioBeatCaptureSource('off');
            setAudioBeatState(INACTIVE_AUDIO_BEAT_TELEMETRY);
          },
        });
        setAudioBeatCaptureSource(startedSource);
      } catch (err) {
        setAudioBeatCaptureSource('off');
        setAudioBeatState(INACTIVE_AUDIO_BEAT_TELEMETRY);
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : 'অডিও বিট সিঙ্ক চালু করা যায়নি।';
        setAudioBeatError(msg);
      }
    },
    [updateCharacterPrefs]
  );

  // Stop live audio beat capture cleanly if user disables Audio Vibe Sync preference or component unmounts
  useEffect(() => {
    if (characterPrefs.audio_vibe_sync_enabled === 0) {
      if (audioBeatCaptureRef.current?.isRunning()) {
        audioBeatCaptureRef.current.stop(true, setAudioBeatState);
      }
      setAudioBeatCaptureSource('off');
      setAudioBeatState(INACTIVE_AUDIO_BEAT_TELEMETRY);
    }
  }, [characterPrefs.audio_vibe_sync_enabled]);

  useEffect(() => {
    return () => {
      audioBeatCaptureRef.current?.stop(false);
    };
  }, []);

  // Zero-AI Ambient Context Fallback when music/cinema/match plays & live FFT capture is off
  useEffect(() => {
    if (isCompanionWindow) return;
    if ((characterPrefs.audio_vibe_sync_enabled ?? 1) === 0) return;
    if (audioBeatCaptureSource !== 'off') return;

    const detectedVibe = classifyAudioVibeFromContext(companionContext);
    if (detectedVibe === 'idle' || isSpeaking || localLiveVoiceActive) {
      setAudioBeatState((prev) =>
        prev.active && prev.source === 'ambient' ? INACTIVE_AUDIO_BEAT_TELEMETRY : prev
      );
      return;
    }

    const tick = () => {
      setAudioBeatState(
        stepAmbientContextVibe(detectedVibe, Date.now(), {
          sensitivity: characterPrefs.beat_sensitivity ?? 1.0,
          stylePreset: characterPrefs.beat_style ?? 'auto',
        })
      );
    };
    tick();
    const timer = window.setInterval(tick, 90);
    return () => {
      window.clearInterval(timer);
    };
  }, [
    audioBeatCaptureSource,
    characterPrefs.audio_vibe_sync_enabled,
    characterPrefs.beat_sensitivity,
    characterPrefs.beat_style,
    companionContext,
    isCompanionWindow,
    isSpeaking,
    localLiveVoiceActive,
  ]);

  // Sync live audio beat telemetry from main window to floating #companion window over Electron IPC
  const lastAudioBeatSyncAtRef = useRef(0);
  const prevAudioBeatActiveRef = useRef(false);
  useEffect(() => {
    if (isCompanionWindow || !window.kitsuDesktop?.syncAudioVibe) return;
    const effective =
      (characterPrefs.audio_vibe_sync_enabled ?? 1) === 0 || isSpeaking || localLiveVoiceActive
        ? INACTIVE_AUDIO_BEAT_TELEMETRY
        : audioBeatState;
    const now = Date.now();
    const activeChanged = prevAudioBeatActiveRef.current !== effective.active;
    if (!activeChanged && !effective.active) return;
    if (!activeChanged && now - lastAudioBeatSyncAtRef.current < 55) return;

    prevAudioBeatActiveRef.current = effective.active;
    lastAudioBeatSyncAtRef.current = now;
    window.kitsuDesktop.syncAudioVibe(effective);
  }, [
    audioBeatState,
    characterPrefs.audio_vibe_sync_enabled,
    isCompanionWindow,
    isSpeaking,
    localLiveVoiceActive,
  ]);

  const setAutonomousEnabled = useCallback((enabled: boolean) => {
    activityControllerRef.current?.setEnabled(enabled);
  }, []);

  const notifyUserInteraction = useCallback(() => {
    activityControllerRef.current?.interruptForUserInteraction();
  }, []);

  const triggerAutonomousActivityPreview = useCallback((activityId?: ActiveMiniActivityId) => {
    activityControllerRef.current?.triggerPreviewActivity(activityId);
  }, []);

  useEffect(() => {
    const controller = activityControllerRef.current;
    if (!controller) return;
    const unsub = controller.subscribe((next) => {
      setAutonomousState(next);
    });
    controller.start();

    const handleVisibility = () => {
      controller.setVisibilityPaused(document.hidden);
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      unsub();
      controller.destroy();
      activityControllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const isGamesActive = page === 'tools' && toolsTab === 'games';
    const busy =
      effectiveConversationBusy ||
      isSpeaking ||
      isSynthesizingVoice ||
      isLiveVoiceActive ||
      isGamesActive ||
      pendingGameInvite !== null;
    activityControllerRef.current?.setConversationPaused(busy);
    if (!isCompanionWindow) {
      window.kitsuDesktop?.syncConversationBusy?.(
        userConversationBusy || isSpeaking || isSynthesizingVoice || isLiveVoiceActive
      );
    }
  }, [
    effectiveConversationBusy,
    userConversationBusy,
    isCompanionWindow,
    isSpeaking,
    isSynthesizingVoice,
    isLiveVoiceActive,
    page,
    toolsTab,
    pendingGameInvite,
  ]);

  useEffect(() => {
    if (isCompanionWindow) return;
    window.kitsuDesktop?.syncAutonomousState?.(autonomousState);
  }, [autonomousState, isCompanionWindow]);

  // Keep live voice session in local command mode while on Mini Games page
  useEffect(() => {
    const isGamesActive = page === 'tools' && toolsTab === 'games';
    if (isLiveVoiceActive && liveSessionRef.current) {
      liveSessionRef.current.setLocalPipelineOnly(isGamesActive);
    }
  }, [page, toolsTab, isLiveVoiceActive]);

  const setGameReactionState = useCallback((reaction: GameReactionState, durationMs = 3400) => {
    if (gameReactionResetTimer.current) {
      window.clearTimeout(gameReactionResetTimer.current);
      gameReactionResetTimer.current = null;
    }
    setGameReaction(reaction);
    if (reaction !== 'idle' && reaction !== 'thinking' && durationMs > 0) {
      gameReactionResetTimer.current = window.setTimeout(() => {
        setGameReaction('idle');
      }, durationMs);
    }
  }, []);

  const openMiniGame = useCallback((gameId?: MiniGameId) => {
    if (gameId) setSelectedMiniGame(gameId);
    setPendingGameInvite(null);
    activityControllerRef.current?.interruptForUserInteraction();
    setToolsTab('games');
    setPage('tools');
  }, []);

  const recordMiniGameResult = useCallback(
    (gameId: MiniGameId, outcome: GameOutcome, scoreDelta: number, detail: string) => {
      const { nextStore, reaction } = recordGameOutcome(
        gameMemoryRef.current,
        gameId,
        outcome,
        scoreDelta,
        detail
      );
      setGameMemory(nextStore);
      setEmotion(reaction.emotion, { durationMs: 4200 });
      setGameReactionState(reaction.reaction, 3600);
      recordInteraction();
      return reaction;
    },
    [recordInteraction, setEmotion, setGameReactionState]
  );

  const resetMiniGameStats = useCallback(() => {
    const fresh = resetGameMemory();
    setGameMemory(fresh);
  }, []);

  const dismissGameInvite = useCallback(() => {
    if (inviteAutoDismissTimer.current) {
      window.clearTimeout(inviteAutoDismissTimer.current);
      inviteAutoDismissTimer.current = null;
    }
    setPendingGameInvite(null);
    const updated: GameMemoryStore = {
      ...gameMemoryRef.current,
      invitationCooldownUntil: Math.max(
        gameMemoryRef.current.invitationCooldownUntil,
        Date.now() + 4 * 60 * 1000
      ),
    };
    setGameMemory(updated);
    saveGameMemory(updated);
  }, []);

  const acceptGameInvite = useCallback(() => {
    const inv = pendingGameInviteRef.current;
    if (!inv) return;
    if (inviteAutoDismissTimer.current) {
      window.clearTimeout(inviteAutoDismissTimer.current);
      inviteAutoDismissTimer.current = null;
    }
    const updated: GameMemoryStore = {
      ...gameMemoryRef.current,
      rejectionsInRow: 0,
      invitationCooldownUntil: Date.now() + 4 * 60 * 1000,
    };
    setGameMemory(updated);
    saveGameMemory(updated);
    setPendingGameInvite(null);
    setSelectedMiniGame(inv.gameId);
    setEmotion('excited', { durationMs: 3200 });
    setToolsTab('games');
    setPage('tools');
  }, [setEmotion]);

  const rejectGameInvite = useCallback(() => {
    if (inviteAutoDismissTimer.current) {
      window.clearTimeout(inviteAutoDismissTimer.current);
      inviteAutoDismissTimer.current = null;
    }
    const rejections = gameMemoryRef.current.rejectionsInRow + 1;
    const cooldownMs = rejections >= 2 ? 15 * 60 * 1000 : 8 * 60 * 1000;
    const updated: GameMemoryStore = {
      ...gameMemoryRef.current,
      rejectionsInRow: rejections,
      invitationCooldownUntil: Date.now() + cooldownMs,
    };
    setGameMemory(updated);
    saveGameMemory(updated);
    setPendingGameInvite(null);
    setEmotion('caring', { durationMs: 2800 });
  }, [setEmotion]);

  const registerGameVoiceHandler = useCallback(
    (
      handler:
        | ((transcript: string) => Promise<{
            handled: boolean;
            replyText?: string;
            emotion?: KitsuEmotion;
          } | null>)
        | null
    ) => {
      gameVoiceHandlerRef.current = handler;
    },
    []
  );

  // Random Autonomous Game Invitations (respects cooldowns, busy states, & active tasks)
  useEffect(() => {
    if (isCompanionWindow) return;
    // Grace delay on initial load so Kitsu never interrupts right at launch
    const bootGraceUntil = Date.now() + 60 * 1000;
    let checkTimer: number | null = null;

    const scheduleCheck = () => {
      const delayMs = 36000 + Math.round(Math.random() * 26000);
      checkTimer = window.setTimeout(() => {
        const now = Date.now();
        const mem = gameMemoryRef.current;
        const hidden = typeof document !== 'undefined' && document.hidden;
        const busy =
          userConversationBusy ||
          isSpeaking ||
          isSynthesizingVoice ||
          isLiveVoiceActive ||
          isLoading;

        const eligible =
          !hidden &&
          !busy &&
          pageRef.current === 'dashboard' &&
          !pendingGameInviteRef.current &&
          emotionRef.current === 'neutral' &&
          autonomousState.activity !== 'nap' &&
          now > bootGraceUntil &&
          now > mem.invitationCooldownUntil;

        if (eligible && Math.random() < 0.36) {
          const pickedPool =
            RANDOM_GAME_INVITATIONS[Math.floor(Math.random() * RANDOM_GAME_INVITATIONS.length)];
          const message =
            pickedPool.messages[Math.floor(Math.random() * pickedPool.messages.length)];
          const inv: GameInvitation = {
            id: `inv-${now}`,
            gameId: pickedPool.gameId,
            message,
            createdAt: now,
          };
          const updatedMem: GameMemoryStore = {
            ...mem,
            lastInvitedAt: now,
            invitationCooldownUntil: now + 4 * 60 * 1000,
          };
          setGameMemory(updatedMem);
          saveGameMemory(updatedMem);
          setPendingGameInvite(inv);
          setEmotion('excited', { durationMs: 7000 });
          setGameReactionState('invited', 6500);

          if (inviteAutoDismissTimer.current) {
            window.clearTimeout(inviteAutoDismissTimer.current);
          }
          inviteAutoDismissTimer.current = window.setTimeout(() => {
            setPendingGameInvite(null);
          }, 24000);
        }

        scheduleCheck();
      }, delayMs);
    };

    scheduleCheck();
    return () => {
      if (checkTimer !== null) window.clearTimeout(checkTimer);
      if (inviteAutoDismissTimer.current) window.clearTimeout(inviteAutoDismissTimer.current);
      if (gameReactionResetTimer.current) window.clearTimeout(gameReactionResetTimer.current);
    };
  }, [
    userConversationBusy,
    isSpeaking,
    isSynthesizingVoice,
    isLiveVoiceActive,
    isLoading,
    autonomousState.activity,
    setEmotion,
    setGameReactionState,
  ]);

  // 1. Desktop App / Music Context Polling + In-App Context Animation Sync
  useEffect(() => {
    let cancelled = false;
    const pollContext = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      try {
        const snap = await api.getCompanionContext(false);
        if (!cancelled && snap?.ok) {
          setCompanionContext(snap);
        }
      } catch {
        // ignore transient network errors
      }
    };

    const initTimer = window.setTimeout(() => {
      void pollContext();
    }, 1500);
    const interval = window.setInterval(() => {
      void pollContext();
    }, 18000);
    const moodInterval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      void api
        .getCompanionPersonality()
        .then((res) => {
          if (res?.moodState) setCompanionMood(res.moodState);
          if (res?.lore) setKitsuLore(res.lore);
        })
        .catch(() => undefined);
    }, 45000);

    return () => {
      cancelled = true;
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
      window.clearInterval(moodInterval);
    };
  }, []);

  useEffect(() => {
    const controller = activityControllerRef.current;
    if (!controller) return;

    if (timerState.status === 'running') {
      const activity: ActiveMiniActivityId =
        timerState.mode === 'break' || timerState.mode === 'short' ? 'cozy_tea' : 'coding_buddy';
      controller.setExternalContextActivity(activity, {
        label: timerState.label || (activity === 'cozy_tea' ? 'Cozy Break Timer' : 'Focus Session'),
      });
      return;
    }

    if (page === 'tools' && toolsTab === 'games') {
      controller.setExternalContextActivity('gaming_cheer', {
        label: 'Playing Mini Games',
      });
      return;
    }

    if (companionContext?.suggestedActivity) {
      controller.setExternalContextActivity(companionContext.suggestedActivity, {
        label: companionContext.vibeLabel,
      });
      return;
    }

    controller.setExternalContextActivity(null);
  }, [
    timerState.status,
    timerState.mode,
    timerState.label,
    page,
    toolsTab,
    companionContext?.suggestedActivity,
    companionContext?.vibeLabel,
  ]);

  const dismissProactiveCheckIn = useCallback(() => {
    if (proactiveAutoDismissTimer.current) {
      window.clearTimeout(proactiveAutoDismissTimer.current);
      proactiveAutoDismissTimer.current = null;
    }
    setProactiveCheckIn(null);
    window.kitsuDesktop?.syncProactiveCheckIn?.(null);
  }, []);

  const clearLastScreenAssist = useCallback(() => {
    setLastScreenAssist(null);
    setLastHotkeyScreenFrame(null);
  }, []);

  const dismissClipboardAssist = useCallback(() => {
    setClipboardPrompt(null);
    setClipboardAssistResult(null);
  }, []);

  const copyClipboardResult = useCallback(async (text: string) => {
    const value = text.trim();
    if (!value) return;
    ignoreBrowserCopyRef.current = value;
    if (window.kitsuDesktop?.copyText) {
      window.kitsuDesktop.copyText(value);
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // ignore browser clipboard permission error
    }
  }, []);

  const triggerManualClipboardText = useCallback(
    (rawText: string): boolean => {
      const check = classifyClipboardText(rawText);
      if (!check.eligible) {
        setClipboardPrompt(null);
        setClipboardAssistResult({
          ok: false,
          mode: 'translate',
          sourceText: rawText,
          resultText: '',
          emotion: 'sad',
          error:
            check.reason === 'sensitive_secret'
              ? 'কপি করা টেক্সটে API key বা গোপন তথ্য থাকায় নিরাপত্তার জন্য এটি প্রসেস করা হয়নি।'
              : 'অনুবাদ বা ঠিক করার মতো পর্যাপ্ত টেক্সট পাওয়া যায়নি (কমপক্ষে ৬ অক্ষর দিন)।',
        });
        return false;
      }
      setClipboardAssistResult(null);
      setClipboardPrompt({
        id: `clip-manual-${Date.now()}`,
        text: check.normalizedText,
        preview: check.preview,
        kind: check.kind,
        copiedAt: Date.now(),
      });
      setEmotion('happy', { durationMs: 2500 });
      return true;
    },
    [setEmotion]
  );

  const runClipboardAssist = useCallback(
    async (mode: ClipboardAssistMode, overrideText?: string): Promise<ClipboardAssistResponse> => {
      const sourceText = (
        overrideText ??
        clipboardPromptRef.current?.text ??
        clipboardAssistResultRef.current?.sourceText ??
        ''
      ).trim();

      if (!sourceText) {
        const emptyRes: ClipboardAssistResponse = {
          ok: false,
          mode,
          sourceText: '',
          resultText: '',
          emotion: 'sad',
          error: 'প্রসেস করার মতো কপি করা টেক্সট পাওয়া যায়নি।',
        };
        setClipboardAssistResult(emptyRes);
        return emptyRes;
      }

      activityControllerRef.current?.interruptForUserInteraction();
      setIsClipboardAssisting(true);
      setEmotion('thinking', { persistent: true });

      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          const offlineRes: ClipboardAssistResponse = {
            ok: false,
            mode,
            sourceText,
            resultText: '',
            emotion: 'sad',
            error: 'স্মার্ট ক্লিপবোর্ড ব্যবহার করতে ইন্টারনেট সংযোগ প্রয়োজন।',
          };
          setClipboardAssistResult(offlineRes);
          setIsClipboardAssisting(false);
          setEmotion('sad', { durationMs: 3200 });
          return offlineRes;
        }

        const res = await api.assistClipboard({ text: sourceText, mode });
        setClipboardAssistResult(res);
        setIsClipboardAssisting(false);
        if (res.ok) {
          setEmotion(res.emotion || 'happy', { durationMs: 6000 });
          recordInteraction();
          void refreshUsage();
        } else {
          setEmotion('sad', { durationMs: 3400 });
        }
        return res;
      } catch (err) {
        const failRes: ClipboardAssistResponse = {
          ok: false,
          mode,
          sourceText,
          resultText: '',
          emotion: 'sad',
          error: err instanceof Error ? err.message : 'ক্লিপবোর্ড টেক্সট প্রসেস করা যায়নি।',
        };
        setClipboardAssistResult(failRes);
        setIsClipboardAssisting(false);
        setEmotion('sad', { durationMs: 3400 });
        return failRes;
      }
    },
    [recordInteraction, refreshUsage, setEmotion]
  );

  const runScreenAssist = useCallback(
    async (options?: ScreenAssistRequest): Promise<ScreenAssistResponse> => {
      activityControllerRef.current?.interruptForUserInteraction();
      setIsScreenAssisting(true);
      setEmotion('thinking', { persistent: true });

      const finishResult = (res: ScreenAssistResponse): ScreenAssistResponse => {
        setLastScreenAssist(res);
        setIsScreenAssisting(false);
        if (res.ok) {
          setEmotion(res.emotion || 'happy', { durationMs: 6500 });
          if (res.savedMessages && res.savedMessages.length > 0 && res.conversationId) {
            setActiveConversationId(res.conversationId);
            void refreshConversationsRef.current();
          }
        } else {
          setEmotion('sad', { durationMs: 3600 });
        }
        return res;
      };

      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          return finishResult({
            ok: false,
            answer: '',
            emotion: 'sad',
            sourceUsed: 'browser',
            error: 'স্ক্রিন দেখে সাহায্য করতে ইন্টারনেট সংযোগ প্রয়োজন।',
          });
        }

        const preferDesktop = window.kitsuDesktop?.isElectron === true;
        const firstPayload: ScreenAssistRequest = {
          mode: options?.mode || 'explain',
          question: options?.question,
          source: options?.imageBase64
            ? 'browser'
            : options?.source || (preferDesktop ? 'desktop' : 'auto'),
          imageBase64: options?.imageBase64,
          mimeType: options?.mimeType,
          windowHint: options?.windowHint,
          conversationId: options?.conversationId,
          saveToConversation: options?.saveToConversation,
        };

        const firstRes = await api.assistWithScreen(firstPayload);
        if (firstRes.ok) {
          return finishResult(firstRes);
        }

        if (firstRes.needsBrowserCapture && !options?.imageBase64) {
          const cap = await captureBrowserScreenFrame();
          if (!cap.ok || !cap.imageBase64) {
            setIsScreenAssisting(false);
            setEmotion('neutral', { persistent: true });
            return {
              ok: false,
              answer: '',
              emotion: 'neutral',
              sourceUsed: 'browser',
              error: cap.error || 'স্ক্রিন শেয়ার বাতিল করা হয়েছে।',
            };
          }

          const secondRes = await api.assistWithScreen({
            mode: options?.mode || 'explain',
            question: options?.question,
            source: 'browser',
            imageBase64: cap.imageBase64,
            mimeType: cap.mimeType,
            windowHint: cap.windowHint,
            conversationId: options?.conversationId,
            saveToConversation: options?.saveToConversation,
          });
          return finishResult(secondRes);
        }

        return finishResult(firstRes);
      } catch (err) {
        return finishResult({
          ok: false,
          answer: '',
          emotion: 'sad',
          sourceUsed: 'desktop',
          error: err instanceof Error ? err.message : 'স্ক্রিন দেখে সাহায্য করা যায়নি।',
        });
      }
    },
    [setEmotion]
  );

  const runScreenAssistRef = useRef(runScreenAssist);
  runScreenAssistRef.current = runScreenAssist;
  appScreenAssistRef.current = runScreenAssist;

  const triggerScreenHotkeyAction = useCallback(() => {
    if (window.kitsuDesktop?.isElectron && window.kitsuDesktop.triggerScreenHotkey) {
      window.kitsuDesktop.triggerScreenHotkey();
      return;
    }
    void runScreenAssistRef.current({ mode: 'explain' });
  }, []);

  // Subscribe to Electron Smart Clipboard, Electron Ctrl+Shift+K Global Hotkey, and Browser Copy / Hotkey Fallbacks
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    const bridge = window.kitsuDesktop;

    if (bridge?.onClipboardCopied) {
      cleanups.push(
        bridge.onClipboardCopied((payload) => {
          if (settingsRef.current.smart_clipboard_enabled === false) return;
          activityControllerRef.current?.interruptForUserInteraction();
          setClipboardAssistResult(null);
          setClipboardPrompt(payload);
          setEmotion('happy', { durationMs: 3600 });
        })
      );
    }

    if (bridge?.onGlobalScreenHotkey) {
      cleanups.push(
        bridge.onGlobalScreenHotkey((payload) => {
          if (settingsRef.current.screen_hotkey_enabled === false) return;
          setLastHotkeyScreenFrame(payload);
          void runScreenAssistRef.current({
            mode: 'explain',
            source: 'browser',
            imageBase64: payload.imageBase64,
            mimeType: payload.mimeType,
          });
        })
      );
    }

    // In Web / PWA mode (outside Electron), listen directly for document copy events and Ctrl+Shift+K
    if (!isCompanionWindow && !bridge?.isElectron) {
      const handleBrowserCopy = (e: ClipboardEvent) => {
        if (settingsRef.current.smart_clipboard_enabled === false) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-kitsu-ignore-copy="true"]')) return;

        window.setTimeout(() => {
          const selected = window.getSelection()?.toString() || '';
          if (!selected.trim()) return;
          if (ignoreBrowserCopyRef.current && selected.trim() === ignoreBrowserCopyRef.current.trim()) {
            ignoreBrowserCopyRef.current = null;
            return;
          }
          ignoreBrowserCopyRef.current = null;

          const check = classifyClipboardText(selected);
          if (!check.eligible) return;

          activityControllerRef.current?.interruptForUserInteraction();
          setClipboardAssistResult(null);
          setClipboardPrompt({
            id: `clip-web-${Date.now()}`,
            text: check.normalizedText,
            preview: check.preview,
            kind: check.kind,
            copiedAt: Date.now(),
          });
          setEmotion('happy', { durationMs: 3600 });
        }, 20);
      };

      const handleBrowserHotkey = (e: KeyboardEvent) => {
        if (settingsRef.current.screen_hotkey_enabled === false) return;
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          void runScreenAssistRef.current({ mode: 'explain' });
        }
      };

      document.addEventListener('copy', handleBrowserCopy);
      window.addEventListener('keydown', handleBrowserHotkey);
      cleanups.push(() => {
        document.removeEventListener('copy', handleBrowserCopy);
        window.removeEventListener('keydown', handleBrowserHotkey);
      });
    }

    return () => {
      for (const fn of cleanups) fn();
    };
  }, [isCompanionWindow, setEmotion]);

  startBreakTimerRef.current = (secs: number) => {
    selectTimerPreset('break', secs, 'Cozy Break');
    startTimer();
    setActiveQuickActionTab('timer');
    setEmotion('happy', { durationMs: 3600 });
  };

  const handleProactiveAction = useCallback(
    (action: ProactiveCheckInAction) => {
      dismissProactiveCheckIn();
      if (action.kind === 'dismiss') {
        setEmotion('caring', { durationMs: 2500 });
        return;
      }
      if (action.kind === 'start_break_timer') {
        const secs = Math.max(60, Number(action.payload) || 300);
        if (isCompanionWindow && window.kitsuDesktop?.startBreakTimerInMain) {
          window.kitsuDesktop.startBreakTimerInMain(secs);
        }
        selectTimerPreset('break', secs, 'Cozy Break');
        startTimer();
        setActiveQuickActionTab('timer');
        setEmotion('happy', { durationMs: 3600 });
        return;
      }
      if (action.kind === 'open_chat_prompt') {
        const prompt = action.payload || 'একটু গল্প করো আমার সাথে!';
        if (isCompanionWindow) {
          if (window.kitsuDesktop?.openMainChatWithPrompt) {
            window.kitsuDesktop.openMainChatWithPrompt(prompt);
          } else {
            window.kitsuDesktop?.openMainChat?.();
          }
          return;
        }
        setPendingChatPrompt(prompt);
        setChatsTab('chat');
        setPage('chats');
        return;
      }
      if (action.kind === 'screen_help') {
        void runScreenAssist({
          mode: 'explain',
          conversationId: activeConversationIdRef.current || undefined,
          saveToConversation: pageRef.current === 'chats',
        });
      }
    },
    [dismissProactiveCheckIn, isCompanionWindow, runScreenAssist, selectTimerPreset, setEmotion, startTimer]
  );

  // 2. Mood & Work-Aware Proactive Check-In Scheduler + Focus Timer Completion Check-In
  useEffect(() => {
    const triggerCheckIn = async (timerJustCompleted = false) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (isCompanionWindow && window.kitsuDesktop?.isMainWindowVisible) {
        const mainVisible = await window.kitsuDesktop.isMainWindowVisible().catch(() => false);
        if (mainVisible) return;
      }
      const now = Date.now();
      const hidden = typeof document !== 'undefined' && document.hidden;
      const busy =
        effectiveConversationBusy ||
        isSpeaking ||
        isSynthesizingVoice ||
        isLiveVoiceActive ||
        isLoading ||
        isScreenAssisting;

      if (!timerJustCompleted) {
        if (hidden || busy || proactiveCheckInRef.current || pendingGameInviteRef.current) return;
        if (now - lastProactiveAtRef.current < 8 * 60 * 1000) return;
      }

      const sessionMinutes = Math.max(1, Math.round((now - sessionStartAtRef.current) / 60000));
      try {
        const res = await api.getProactiveCheckIn({
          sessionMinutes,
          timerJustCompleted,
          lastCheckInReason: lastProactiveReasonRef.current,
          hour: new Date().getHours(),
        });
        if (!res?.checkIn) return;
        lastProactiveAtRef.current = Date.now();
        lastProactiveReasonRef.current = res.checkIn.reason;
        setProactiveCheckIn(res.checkIn);
        window.kitsuDesktop?.syncProactiveCheckIn?.(res.checkIn);
        setEmotion(res.checkIn.emotion || 'caring', { durationMs: 5500 });

        if (proactiveAutoDismissTimer.current) {
          window.clearTimeout(proactiveAutoDismissTimer.current);
        }
        proactiveAutoDismissTimer.current = window.setTimeout(() => {
          setProactiveCheckIn(null);
          window.kitsuDesktop?.syncProactiveCheckIn?.(null);
        }, 32000);
      } catch {
        // ignore transient check-in errors
      }
    };

    if (prevTimerStatusRef.current === 'running' && timerState.status === 'completed') {
      void triggerCheckIn(true);
    }
    prevTimerStatusRef.current = timerState.status;

    const interval = window.setInterval(() => {
      void triggerCheckIn(false);
    }, 120000);

    return () => {
      window.clearInterval(interval);
    };
  }, [
    timerState.status,
    effectiveConversationBusy,
    isCompanionWindow,
    isSpeaking,
    isSynthesizingVoice,
    isLiveVoiceActive,
    isLoading,
    isScreenAssisting,
    setEmotion,
  ]);

  useEffect(() => {
    return () => {
      if (proactiveAutoDismissTimer.current) {
        window.clearTimeout(proactiveAutoDismissTimer.current);
      }
    };
  }, []);

  const activeProvider = providers.find((p) => p.is_active === 1) ?? providers[0] ?? null;

  const totalBondPoints =
    conversations.length * 10 +
    memories.length * 8 +
    (usage?.request_count ?? 0) * 5 +
    bondInteractions * 4 +
    (companionMood?.affectionPoints ?? 0);
  const level = Math.max(1, Math.floor(totalBondPoints / 65) + 1);
  const levelStart = (level - 1) * 65;
  const nextLevelPoints = level * 65;
  const progressPct = Math.min(100, Math.max(6, Math.round(((totalBondPoints - levelStart) / 65) * 100)));
  const bondTitles = [
    'New Friend',
    'Curious Buddy',
    'Trusted Companion',
    'Close Partner',
    'Kindred Spirit',
    'Soulbound Kitsune',
  ];
  const relationship: RelationshipStats = {
    level,
    title: bondTitles[Math.min(bondTitles.length - 1, level - 1)],
    progressPct,
    points: totalBondPoints,
    nextLevelPoints,
  };

  return (
    <KitsuContext.Provider
      value={{
        page,
        setPage,
        chatsTab,
        setChatsTab,
        toolsTab,
        setToolsTab,
        characterTab,
        setCharacterTab,
        settingsTab,
        setSettingsTab,
        tasks,
        addTask,
        updateTaskDetails,
        toggleTask,
        deleteTask,
        clearCompletedTasks,
        runTaskWithAi,
        runningTaskAiId,
        dueTaskAlerts,
        dismissDueTaskAlert,
        activeQuickActionTab,
        setActiveQuickActionTab,
        applyQuickActionCommand,
        executeAppAutomation,
        appVoiceNotice,
        clearAppVoiceNotice,
        lastPcAction,
        lastPcActionAt,
        pendingPcConfirmation,
        isConfirmingPcAction,
        notifyPcAction,
        resolvePendingPcConfirmation,
        dismissPendingPcConfirmation,
        timerState,
        selectTimerPreset,
        startTimer,
        pauseTimer,
        resetTimer,
        dismissTimerComplete,
        toggleTimerSound,
        stopwatchState,
        startStopwatch,
        pauseStopwatch,
        lapStopwatch,
        resetStopwatch,
        stickyNotes,
        addStickyNote,
        updateStickyNote,
        togglePinStickyNote,
        setStickyNoteColor,
        deleteStickyNote,
        emotion,
        setEmotion,
        isSpeaking,
        setIsSpeaking,
        isSynthesizingVoice,
        mouthLevel,
        voiceError,
        clearVoiceError,
        speakMessage,
        stopVoicePlayback,
        conversations,
        activeConversationId,
        setActiveConversationId,
        memories,
        providers,
        activeProvider,
        characterPrefs,
        settings,
        usage,
        logs,
        dataDir,
        isLoading,
        floatingOverlayOpen,
        setFloatingOverlayOpen,
        relationship,
        recordInteraction,
        pendingChatPrompt,
        clearPendingChatPrompt,
        launchChatWithPrompt,
        refreshAll,
        refreshConversations,
        refreshMemories,
        refreshProviders,
        refreshUsage,
        updateCharacterPrefs,
        updateAppSettings,
        openConversationInChat,
        createNewChat,
        liveVoiceState,
        liveVoiceTransport,
        isLiveVoiceActive,
        isMicMuted,
        micPermission,
        liveMicLevel,
        liveInputTranscript,
        liveOutputTranscript,
        liveVoiceNotice,
        liveVoiceError,
        lastLiveTurnVersion,
        startLiveConversation,
        endLiveConversation,
        toggleLiveMute,
        clearLiveVoiceError,
        phoneMicStatus,
        phoneMicSession,
        phoneMicMuted,
        phoneMicLevel,
        phoneMicError,
        isPhoneMicConnected: phoneMicStatus === 'connected',
        phoneMicModalOpen,
        setPhoneMicModalOpen,
        startPhoneMicPairing,
        disconnectPhoneMic,
        togglePhoneMicMute,
        isOnline,
        isUsingOfflineCache,
        pendingOfflineCount,
        lastOfflineSyncedAt,
        autonomousState: effectiveAutonomousState,
        autonomousEnabled: effectiveAutonomousState.enabled,
        setAutonomousEnabled,
        notifyUserInteraction,
        setUserConversationBusy,
        triggerAutonomousActivityPreview,
        gameMemory,
        selectedMiniGame,
        setSelectedMiniGame,
        openMiniGame,
        gameReaction,
        setGameReactionState,
        recordMiniGameResult,
        resetMiniGameStats,
        pendingGameInvite,
        acceptGameInvite,
        rejectGameInvite,
        dismissGameInvite,
        registerGameVoiceHandler,
        companionContext,
        companionMood,
        applyCompanionMood,
        kitsuLore,
        recordMoodInteraction,
        updateKitsuLore,
        proactiveCheckIn,
        dismissProactiveCheckIn,
        handleProactiveAction,
        isScreenAssisting,
        lastScreenAssist,
        lastHotkeyScreenFrame,
        clearLastScreenAssist,
        runScreenAssist,
        triggerScreenHotkeyAction,
        clipboardPrompt,
        clipboardAssistResult,
        isClipboardAssisting,
        runClipboardAssist,
        dismissClipboardAssist,
        copyClipboardResult,
        triggerManualClipboardText,
        audioBeatState,
        audioBeatCaptureSource,
        audioBeatError,
        startAudioBeatSync,
        stopAudioBeatSync,
        clearAudioBeatError,
        mcpUser,
        mcpServers,
        mcpRedirectUri,
        refreshMcpData,
        schedules,
        scheduleRuns,
        pendingScheduleApprovals,
        missedSchedules,
        scheduleAlerts,
        dismissScheduleAlert,
        refreshSchedules,
        createAutomation,
        updateAutomation,
        deleteAutomation,
        runAutomationNow,
        recoverMissedAutomation,
        resolveScheduleApproval,
      }}
    >
      {children}
    </KitsuContext.Provider>
  );
}

export function useKitsu() {
  const ctx = useContext(KitsuContext);
  if (!ctx) throw new Error('useKitsu must be used inside KitsuProvider');
  return ctx;
}
