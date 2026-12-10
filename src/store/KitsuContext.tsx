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
import type {
  AIProviderConfig,
  AppSettings,
  ApplicationLog,
  CharacterHubTab,
  CharacterPreferences,
  ChatsHubTab,
  Conversation,
  KitsuEmotion,
  MemoryItem,
  NavPage,
  SettingsHubTab,
  TodoTaskItem,
  TokenUsageSummary,
  ToolsHubTab,
} from '../types/kitsu';

interface KitsuElectronBridge {
  isElectron: boolean;
  openMainWindow?: () => void;
  toggleCompanion?: (show?: boolean) => void;
  hideCompanion?: () => void;
  quitApp?: () => void;
  syncEmotion?: (emotion: KitsuEmotion) => void;
  onEmotionUpdate?: (cb: (emotion: KitsuEmotion) => void) => () => void;
  saveCompanionPosition?: (x: number, y: number) => void;
  openExternalUrl?: (url: string) => void;
  setStartWithWindows?: (enabled: boolean) => void;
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
  updated_at: '',
};

const DEFAULT_SETTINGS: AppSettings = {
  system_prompt: '',
  language: 'auto',
  theme: 'graphite-blue',
  start_with_windows: false,
  minimize_to_tray: true,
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

const DEFAULT_TODO_TASKS: TodoTaskItem[] = [
  { id: 'task-1', title: 'Check Gemini API key status', done: false, priority: 'high' },
  { id: 'task-2', title: 'Review project memories', done: false, priority: 'normal' },
  { id: 'task-3', title: 'Say hello to Kitsu', done: false, priority: 'normal' },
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
  addTask: (title: string, priority?: 'normal' | 'high') => void;
  toggleTask: (id: string) => void;
  deleteTask: (id: string) => void;
  clearCompletedTasks: () => void;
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
}

const KitsuContext = createContext<KitsuContextValue | null>(null);

export function KitsuProvider({ children }: { children: React.ReactNode }) {
  const [page, setPage] = useState<NavPage>('dashboard');
  const [chatsTab, setChatsTab] = useState<ChatsHubTab>('chat');
  const [toolsTab, setToolsTab] = useState<ToolsHubTab>('games');
  const [characterTab, setCharacterTab] = useState<CharacterHubTab>('look');
  const [settingsTab, setSettingsTab] = useState<SettingsHubTab>('general');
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
  const [dataDir, setDataDir] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [floatingOverlayOpen, setFloatingOverlayOpen] = useState(false);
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
  const activityControllerRef = useRef<AutonomousActivityController | null>(null);
  if (!activityControllerRef.current) {
    activityControllerRef.current = new AutonomousActivityController();
  }
  const [autonomousState, setAutonomousState] = useState<AutonomousActivitySnapshot>(() =>
    activityControllerRef.current!.getSnapshot()
  );

  // Interactive Mini Game State & Memory
  const [gameMemory, setGameMemory] = useState<GameMemoryStore>(() => loadGameMemory());
  const [selectedMiniGame, setSelectedMiniGame] = useState<MiniGameId>('rps');
  const [gameReaction, setGameReaction] = useState<GameReactionState>('idle');
  const [pendingGameInvite, setPendingGameInvite] = useState<GameInvitation | null>(null);

  const emotionResetTimer = useRef<number | null>(null);
  const gameReactionResetTimer = useRef<number | null>(null);
  const inviteAutoDismissTimer = useRef<number | null>(null);
  const gameVoiceHandlerRef = useRef<
    | ((transcript: string) => Promise<{
        handled: boolean;
        replyText?: string;
        emotion?: KitsuEmotion;
      } | null>)
    | null
  >(null);
  const settingsRef = useRef(settings);
  const emotionRef = useRef(emotion);
  const pageRef = useRef(page);
  const toolsTabRef = useRef(toolsTab);
  const gameMemoryRef = useRef(gameMemory);
  const pendingGameInviteRef = useRef(pendingGameInvite);
  const activeConversationIdRef = useRef(activeConversationId);
  const liveSessionRef = useRef<KitsuLiveVoiceSession | null>(null);
  const phoneBridgeRef = useRef<PhoneMicPcBridge | null>(null);
  const phoneMicStreamRef = useRef<MediaStream | null>(null);
  const phoneMicMutedRef = useRef(phoneMicMuted);
  settingsRef.current = settings;
  emotionRef.current = emotion;
  pageRef.current = page;
  toolsTabRef.current = toolsTab;
  gameMemoryRef.current = gameMemory;
  pendingGameInviteRef.current = pendingGameInvite;
  activeConversationIdRef.current = activeConversationId;
  phoneMicMutedRef.current = phoneMicMuted;

  const setEmotion = useCallback(
    (next: KitsuEmotion, options?: { persistent?: boolean; durationMs?: number }) => {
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
    for (const item of queue) {
      try {
        if (item.type === 'settings') {
          const res = await api.updateSettings(item.payload as Partial<AppSettings>);
          setSettings(res.settings);
          await cacheWorkspaceSnapshot({ settings: res.settings });
        } else if (item.type === 'characterPrefs') {
          const res = await api.updateCharacterPreferences(
            item.payload as Partial<CharacterPreferences>
          );
          setCharacterPrefs(res.preferences);
          await cacheWorkspaceSnapshot({ characterPrefs: res.preferences });
        }
        if (typeof item.id === 'number') {
          await clearOfflineMutation(item.id);
        }
      } catch {
        break;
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
    const res = await api.listMemories();
    setMemories(res.memories);
    void cacheWorkspaceSnapshot({ memories: res.memories });
  }, []);

  const refreshProviders = useCallback(async () => {
    const res = await api.listProviders();
    setProviders(res.providers);
  }, []);

  const refreshUsage = useCallback(async () => {
    const res = await api.getUsage();
    setUsage(res.usage);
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

      const [healthRes, convRes, memRes, provRes, charRes, setRes, usageRes, logRes] =
        await Promise.all([
          api.health(),
          api.listConversations(),
          api.listMemories(),
          api.listProviders(),
          api.getCharacterPreferences(),
          api.getSettings(),
          api.getUsage(),
          api.getLogs(30),
        ]);
      setDataDir(healthRes.dataDir);
      setConversations(convRes.conversations);
      setActiveConversationId((prev) => {
        if (prev && convRes.conversations.some((c) => c.id === prev)) return prev;
        return convRes.conversations[0]?.id ?? null;
      });
      setMemories(memRes.memories);
      setProviders(provRes.providers);
      setCharacterPrefs(charRes.preferences);
      setSettings(setRes.settings);
      setUsage(usageRes.usage);
      setLogs(logRes.logs);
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
      setEmotion('neutral', { persistent: true });
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [refreshAll, setEmotion]);

  useEffect(() => {
    if (isOnline && isUsingOfflineCache) {
      void refreshAll();
    } else if (isOnline) {
      void syncOfflineQueue();
    }
  }, [isOnline, isUsingOfflineCache, refreshAll, syncOfflineQueue]);

  useEffect(() => {
    if (!window.kitsuDesktop?.onEmotionUpdate) return;
    return window.kitsuDesktop.onEmotionUpdate((em) => {
      setEmotionState(em);
    });
  }, []);

  const updateCharacterPrefs = useCallback(
    async (updates: Partial<CharacterPreferences>) => {
      const optimistic = { ...characterPrefs, ...updates };
      setCharacterPrefs(optimistic);
      await cacheWorkspaceSnapshot({ characterPrefs: optimistic });

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueOfflineMutation('characterPrefs', updates as Record<string, unknown>);
        await refreshPendingCount();
        return;
      }

      try {
        const res = await api.updateCharacterPreferences(updates);
        setCharacterPrefs(res.preferences);
        await cacheWorkspaceSnapshot({ characterPrefs: res.preferences });
      } catch {
        await enqueueOfflineMutation('characterPrefs', updates as Record<string, unknown>);
        await refreshPendingCount();
      }
    },
    [characterPrefs, refreshPendingCount]
  );

  const updateAppSettings = useCallback(
    async (updates: Partial<AppSettings>) => {
      const optimistic = { ...settings, ...updates };
      setSettings(optimistic);
      await cacheWorkspaceSnapshot({ settings: optimistic });
      if (typeof updates.start_with_windows === 'boolean') {
        window.kitsuDesktop?.setStartWithWindows?.(updates.start_with_windows);
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueOfflineMutation('settings', updates as Record<string, unknown>);
        await refreshPendingCount();
        return;
      }

      try {
        const res = await api.updateSettings(updates);
        setSettings(res.settings);
        await cacheWorkspaceSnapshot({ settings: res.settings });
      } catch {
        await enqueueOfflineMutation('settings', updates as Record<string, unknown>);
        await refreshPendingCount();
      }
    },
    [settings, refreshPendingCount]
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(tasks));
    } catch {
      // ignore storage errors
    }
  }, [tasks]);

  const addTask = useCallback((title: string, priority: 'normal' | 'high' = 'normal') => {
    const cleaned = title.trim();
    if (!cleaned) return;
    const item: TodoTaskItem = {
      id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: cleaned,
      done: false,
      priority,
      createdAt: new Date().toISOString(),
    };
    setTasks((prev) => [item, ...prev]);
  }, []);

  const toggleTask = useCallback((id: string) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  }, []);

  const deleteTask = useCallback((id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearCompletedTasks = useCallback(() => {
    setTasks((prev) => prev.filter((t) => !t.done));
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
  }, []);

  const clearPendingChatPrompt = useCallback(() => setPendingChatPrompt(null), []);

  const launchChatWithPrompt = useCallback((promptText: string) => {
    const cleaned = promptText.trim();
    if (!cleaned) return;
    setPendingChatPrompt(cleaned);
    setChatsTab('chat');
    setPage('chats');
  }, []);

  const setEmotionRef = useRef(setEmotion);
  const refreshConversationsRef = useRef(refreshConversations);
  const refreshUsageRef = useRef(refreshUsage);
  const recordInteractionRef = useRef(recordInteraction);
  setEmotionRef.current = setEmotion;
  refreshConversationsRef.current = refreshConversations;
  refreshUsageRef.current = refreshUsage;
  recordInteractionRef.current = recordInteraction;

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

  const isLiveVoiceActive =
    liveVoiceState === 'connecting' ||
    liveVoiceState === 'listening' ||
    liveVoiceState === 'thinking' ||
    liveVoiceState === 'speaking' ||
    liveVoiceState === 'interrupted';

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
      userConversationBusy ||
      isSpeaking ||
      isSynthesizingVoice ||
      isLiveVoiceActive ||
      isGamesActive ||
      pendingGameInvite !== null;
    activityControllerRef.current?.setConversationPaused(busy);
  }, [userConversationBusy, isSpeaking, isSynthesizingVoice, isLiveVoiceActive, page, toolsTab, pendingGameInvite]);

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

  const activeProvider = providers.find((p) => p.is_active === 1) ?? providers[0] ?? null;

  const totalBondPoints =
    conversations.length * 10 +
    memories.length * 8 +
    (usage?.request_count ?? 0) * 5 +
    bondInteractions * 4;
  const level = Math.max(1, Math.floor(totalBondPoints / 60) + 1);
  const levelStart = (level - 1) * 60;
  const nextLevelPoints = level * 60;
  const progressPct = Math.min(100, Math.max(6, Math.round(((totalBondPoints - levelStart) / 60) * 100)));
  const bondTitles = ['New Friend', 'Curious Buddy', 'Trusted Companion', 'Close Partner', 'Kindred Spirit'];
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
        toggleTask,
        deleteTask,
        clearCompletedTasks,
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
        autonomousState,
        autonomousEnabled: autonomousState.enabled,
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
