import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from '../services/apiClient';
import { speakText, stopSpeaking } from '../services/voice/voiceEngine';
import type {
  AIProviderConfig,
  AppSettings,
  ApplicationLog,
  CharacterPreferences,
  Conversation,
  KitsuEmotion,
  MemoryItem,
  NavPage,
  TokenUsageSummary,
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
}

const KitsuContext = createContext<KitsuContextValue | null>(null);

export function KitsuProvider({ children }: { children: React.ReactNode }) {
  const [page, setPage] = useState<NavPage>('dashboard');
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

  const emotionResetTimer = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  const emotionRef = useRef(emotion);
  settingsRef.current = settings;
  emotionRef.current = emotion;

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

  const refreshConversations = useCallback(async () => {
    const res = await api.listConversations();
    setConversations(res.conversations);
    setActiveConversationId((prev) => {
      if (prev && res.conversations.some((c) => c.id === prev)) return prev;
      return res.conversations[0]?.id ?? null;
    });
  }, []);

  const refreshMemories = useCallback(async () => {
    const res = await api.listMemories();
    setMemories(res.memories);
  }, []);

  const refreshProviders = useCallback(async () => {
    const res = await api.listProviders();
    setProviders(res.providers);
  }, []);

  const refreshUsage = useCallback(async () => {
    const res = await api.getUsage();
    setUsage(res.usage);
  }, []);

  const refreshAll = useCallback(async () => {
    setIsLoading(true);
    try {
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
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    const timer = window.setTimeout(() => {
      setEmotion('neutral', { persistent: true });
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [refreshAll, setEmotion]);

  useEffect(() => {
    if (!window.kitsuDesktop?.onEmotionUpdate) return;
    return window.kitsuDesktop.onEmotionUpdate((em) => {
      setEmotionState(em);
    });
  }, []);

  const updateCharacterPrefs = useCallback(async (updates: Partial<CharacterPreferences>) => {
    const res = await api.updateCharacterPreferences(updates);
    setCharacterPrefs(res.preferences);
  }, []);

  const updateAppSettings = useCallback(async (updates: Partial<AppSettings>) => {
    const res = await api.updateSettings(updates);
    setSettings(res.settings);
    if (typeof updates.start_with_windows === 'boolean') {
      window.kitsuDesktop?.setStartWithWindows?.(updates.start_with_windows);
    }
  }, []);

  const openConversationInChat = useCallback((id: string) => {
    setActiveConversationId(id);
    setPage('chat');
  }, []);

  const createNewChat = useCallback(async () => {
    const res = await api.createConversation('New Conversation');
    await refreshConversations();
    setActiveConversationId(res.conversation.id);
    setPage('chat');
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
    setPage('chat');
  }, []);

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
