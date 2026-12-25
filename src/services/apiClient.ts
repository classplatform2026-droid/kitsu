import type {
  AIProviderConfig,
  AgentApprovalMode,
  AgentMissionPreset,
  AgentRunRecord,
  AppSettings,
  ApplicationLog,
  BackupEntry,
  CharacterPreferences,
  ChatMessage,
  ClientTimeContext,
  Conversation,
  DocBrainAskMode,
  DocBrainChunk,
  DocBrainDocument,
  DocBrainFolderImportResult,
  DocBrainQaRecord,
  DocBrainStats,
  KitsuEmotion,
  LiveInfoPayload,
  LiveNewsResult,
  LiveWeatherResult,
  McpAuthType,
  McpChatToolEvent,
  McpExecutionLogRecord,
  McpPendingConfirmation,
  McpRegistryServerEntry,
  McpServerPublic,
  McpSourceType,
  McpToolPermission,
  McpToolRecord,
  McpTransportType,
  McpUserAccount,
  MemoryCategory,
  MemoryConsentStatus,
  MemoryDiagnostics,
  MemoryEvent,
  MemoryItem,
  MemoryLayerType,
  MemoryLink,
  MemoryPermission,
  MemorySummary,
  MemoryTopic,
  MobileRemoteDesktopEvent,
  MobileRemotePcSessionInfo,
  MongoDatabaseStatus,
  MongoSyncDirection,
  MongoSyncResult,
  PcActionRecord,
  PcAppEntry,
  PcControlCommandResponse,
  PcSystemSnapshot,
  PcToolSummary,
  QuickActionCommandResult,
  ScheduleActionType,
  ScheduleDeliveryMode,
  ScheduleFrequency,
  SchedulePayload,
  ScheduleRunRecord,
  ScheduleTickAlert,
  ScheduledAutomation,
  StickyNoteColor,
  StickyNoteItem,
  TodoTaskItem,
  TokenUsageSummary,
  VaultCategory,
  VaultItem,
  VaultScanStats,
  VaultSearchResponse,
} from '../types/kitsu';

import {
  resolvePcBridgeTarget,
  validateLoopbackBridgeUrl,
} from './pcControl/localBridgeClient';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

async function requestPcJson<T>(apiPath: string, init?: RequestInit): Promise<T> {
  const target = resolvePcBridgeTarget(apiPath);
  return requestJson<T>(target.url, {
    ...init,
    headers: {
      ...target.headers,
      ...(init?.headers || {}),
    },
  });
}

export const api = {
  health: () =>
    requestJson<{
      ok: boolean;
      app: string;
      version: string;
      dataDir: string;
      dbPath: string;
      activeProvider: AIProviderConfig | null;
      databases?: {
        sqlite: boolean;
        mongo: {
          configured: boolean;
          connected: boolean;
        };
      };
    }>('/api/health'),

  listConversations: (search?: string) =>
    requestJson<{ conversations: Conversation[] }>(
      `/api/conversations${search ? `?search=${encodeURIComponent(search)}` : ''}`
    ),

  createConversation: (title?: string) =>
    requestJson<{ conversation: Conversation }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ title }),
    }),

  renameConversation: (id: string, title: string) =>
    requestJson<{ conversation: Conversation }>(`/api/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }),

  deleteConversation: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/conversations/${id}`, {
      method: 'DELETE',
    }),

  clearConversation: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/conversations/${id}/clear`, {
      method: 'POST',
    }),

  listMessages: (conversationId: string) =>
    requestJson<{ conversation: Conversation; messages: ChatMessage[] }>(
      `/api/conversations/${conversationId}/messages`
    ),

  listMemories: (search?: string, category?: string, memoryType?: string) => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (category) params.set('category', category);
    if (memoryType) params.set('memory_type', memoryType);
    const qs = params.toString();
    return requestJson<{ memories: MemoryItem[] }>(`/api/memories${qs ? `?${qs}` : ''}`);
  },

  createMemory: (input: {
    category: MemoryCategory;
    memory_type?: MemoryLayerType;
    title: string;
    content: string;
    tags?: string;
    importance?: number;
    topic?: string;
    emotional_valence?: string;
    is_enabled?: boolean;
    source_conversation_id?: string | null;
    merge_slot?: boolean;
  }) =>
    requestJson<{ memory: MemoryItem }>('/api/memories', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateMemory: (
    id: string,
    updates: Partial<{
      category: MemoryCategory;
      memory_type: MemoryLayerType;
      title: string;
      content: string;
      tags: string;
      importance: number;
      topic: string;
      consent_status: MemoryConsentStatus;
      is_archived: number;
      is_enabled: number;
    }>
  ) =>
    requestJson<{ memory: MemoryItem }>(`/api/memories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  deleteMemory: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/memories/${id}`, {
      method: 'DELETE',
    }),

  clearAllMemories: () =>
    requestJson<{ ok: boolean; deletedCount: number }>('/api/memories', {
      method: 'DELETE',
    }),

  exportMemories: () =>
    requestJson<{
      exportedAt: string;
      memories: MemoryItem[];
      links: MemoryLink[];
      events: MemoryEvent[];
      summaries: MemorySummary[];
      topics: MemoryTopic[];
      permissions: MemoryPermission[];
    }>('/api/memories/export'),

  getMemoryDiagnostics: () =>
    requestJson<{ diagnostics: MemoryDiagnostics }>('/api/memories/diagnostics'),

  getMemoryLayers: () =>
    requestJson<{
      links: MemoryLink[];
      events: MemoryEvent[];
      summaries: MemorySummary[];
      topics: MemoryTopic[];
      permissions: MemoryPermission[];
    }>('/api/memories/layers'),

  updateMemoryPermission: (
    scope: string,
    updates: { allowed?: boolean; requires_confirmation?: boolean }
  ) =>
    requestJson<{ permission: MemoryPermission }>(
      `/api/memories/permissions/${encodeURIComponent(scope)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(updates),
      }
    ),

  consolidateMemories: (options?: { runAiBatch?: boolean; conversationId?: string }) =>
    requestJson<{
      result: {
        expired: number;
        merged: number;
        linked: number;
        summariesUpdated: number;
        aiProcessed: number;
        aiSaved: number;
      };
    }>('/api/memories/consolidate', {
      method: 'POST',
      body: JSON.stringify(options || {}),
    }),

  testMemoryRetrieval: (query: string, budgetTokens?: number, conversationId?: string) =>
    requestJson<{
      built: {
        contextText: string;
        selectedMemories: MemoryItem[];
        estimatedTokens: number;
        budgetTokens: number;
        cacheHit: boolean;
        queryType: 'greeting_skip' | 'standard' | 'memory_deep';
      };
    }>('/api/memories/test-retrieval', {
      method: 'POST',
      body: JSON.stringify({ query, budgetTokens, conversationId }),
    }),

  resolveMemoryConflict: (linkId: string, action: 'keep_new' | 'keep_old' | 'dismiss') =>
    requestJson<{ ok: boolean }>('/api/memories/resolve-conflict', {
      method: 'POST',
      body: JSON.stringify({ linkId, action }),
    }),

  listProviders: () => requestJson<{ providers: AIProviderConfig[] }>('/api/providers'),

  saveProvider: (input: {
    id?: string;
    name?: string;
    type?: AIProviderConfig['type'];
    base_url?: string;
    api_key?: string;
    model?: string;
    temperature?: number;
    max_tokens?: number;
    is_active?: boolean;
    priority?: number;
    failover_enabled?: boolean;
  }) =>
    requestJson<{ provider: AIProviderConfig }>('/api/providers', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  reorderProviders: (orderedIds: string[]) =>
    requestJson<{ providers: AIProviderConfig[] }>('/api/providers/reorder', {
      method: 'POST',
      body: JSON.stringify({ orderedIds }),
    }),

  setProviderFailover: (id: string, failover_enabled: boolean) =>
    requestJson<{ provider: AIProviderConfig }>(`/api/providers/${id}/failover`, {
      method: 'PATCH',
      body: JSON.stringify({ failover_enabled }),
    }),

  activateProvider: (id: string) =>
    requestJson<{ provider: AIProviderConfig }>(`/api/providers/${id}/activate`, {
      method: 'POST',
    }),

  testProvider: (id: string) =>
    requestJson<{ ok: boolean; latencyMs: number; message: string }>(
      `/api/providers/${id}/test`,
      { method: 'POST' }
    ),

  deleteProvider: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/providers/${id}`, {
      method: 'DELETE',
    }),

  getUsage: () => requestJson<{ usage: TokenUsageSummary }>('/api/usage'),

  getCharacterPreferences: () =>
    requestJson<{ preferences: CharacterPreferences }>('/api/character'),

  updateCharacterPreferences: (updates: Partial<CharacterPreferences>) =>
    requestJson<{ preferences: CharacterPreferences }>('/api/character', {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  getSettings: () => requestJson<{ settings: AppSettings }>('/api/settings'),

  updateSettings: (updates: Partial<AppSettings>) =>
    requestJson<{ settings: AppSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  getLogs: (limit = 40) => requestJson<{ logs: ApplicationLog[] }>(`/api/logs?limit=${limit}`),

  getVoiceStatus: () =>
    requestJson<{
      status: 'idle' | 'loading' | 'ready' | 'error';
      error: string;
      cachedCount: number;
      modelName?: string;
      dspPipeline?: string;
    }>('/api/voice/status'),

  warmupVoice: () =>
    requestJson<{
      status: 'idle' | 'loading' | 'ready' | 'error';
      error: string;
      cachedCount: number;
      modelName?: string;
      dspPipeline?: string;
    }>('/api/voice/warmup', { method: 'POST' }),

  transcribeAudio: (input: { audioBase64: string; mimeType?: string; language?: string }) =>
    requestJson<{ transcript: string; model: string }>('/api/voice/transcribe', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  getSystemInfo: () =>
    requestJson<{
      systemInfo: {
        platform: string;
        arch: string;
        hostname: string;
        osRelease: string;
        cpuCount: number;
        cpuModel: string;
        totalMemoryBytes: number;
        freeMemoryBytes: number;
        uptimeSeconds: number;
        nodeVersion: string;
      };
    }>('/api/desktop/system-info'),

  searchApprovedFiles: (query: string) =>
    requestJson<{
      results: Array<{
        name: string;
        fullPath: string;
        sizeBytes: number;
        modifiedAt: string;
      }>;
    }>('/api/desktop/search-files', {
      method: 'POST',
      body: JSON.stringify({ query }),
    }),

  logDesktopAction: (action: string, details?: string) =>
    requestJson<{ ok: boolean }>('/api/desktop/log-action', {
      method: 'POST',
      body: JSON.stringify({ action, details }),
    }),

  listBackups: () => requestJson<{ backups: BackupEntry[]; dataDir: string }>('/api/backups'),

  createBackup: (label?: string) =>
    requestJson<{ backup: BackupEntry }>('/api/backups', {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),

  restoreBackupBuffer: (dataBase64: string) =>
    requestJson<{ ok: boolean; safetyBackup: string }>('/api/backups/restore', {
      method: 'POST',
      body: JSON.stringify({ dataBase64 }),
    }),

  restoreBackupFile: (filename: string) =>
    requestJson<{ ok: boolean; safetyBackup: string }>('/api/backups/restore-file', {
      method: 'POST',
      body: JSON.stringify({ filename }),
    }),

  getPcBridgeInfo: () =>
    requestJson<{
      bridge: {
        enabled: boolean;
        token: string;
        allowedOrigins: string[];
        updatedAt: string;
      };
    }>('/api/pc/bridge/info'),

  updatePcBridgeConfig: (updates: {
    enabled?: boolean;
    rotateToken?: boolean;
    allowedOrigins?: string[];
  }) =>
    requestJson<{
      bridge: {
        enabled: boolean;
        token: string;
        allowedOrigins: string[];
        updatedAt: string;
      };
    }>('/api/pc/bridge/config', {
      method: 'POST',
      body: JSON.stringify(updates),
    }),

  pingPcBridge: (overrideUrl?: string, overrideToken?: string) => {
    if (overrideUrl) {
      const check = validateLoopbackBridgeUrl(overrideUrl);
      if (!check.valid || !check.normalized) {
        return Promise.reject(new Error(check.error || 'Invalid local bridge URL.'));
      }
      return requestJson<{
        ok: boolean;
        platform: string;
        hostname: string;
        pcControlEnabled: boolean;
      }>(`${check.normalized}/api/pc/bridge/ping`, {
        headers: overrideToken ? { 'X-Kitsu-Bridge-Token': overrideToken.trim() } : {},
      });
    }
    return requestPcJson<{
      ok: boolean;
      platform: string;
      hostname: string;
      pcControlEnabled: boolean;
    }>('/api/pc/bridge/ping');
  },

  getPcTools: () => requestPcJson<{ tools: PcToolSummary[] }>('/api/pc/tools'),

  getPcStatus: () =>
    requestPcJson<{
      snapshot: PcSystemSnapshot;
      volume?: { ok: boolean; volumePct?: number; muted?: boolean; error?: string };
      runningApps: Array<{ pid: number; name: string; windowTitle: string }>;
    }>('/api/pc/status'),

  getPcApps: (query?: string) =>
    requestPcJson<{
      installedApps: PcAppEntry[];
      runningApps: Array<{ pid: number; name: string; windowTitle: string }>;
    }>(`/api/pc/apps${query ? `?q=${encodeURIComponent(query)}` : ''}`),

  getPcHistory: (limit = 50) =>
    requestPcJson<{ actions: PcActionRecord[] }>(`/api/pc/history?limit=${limit}`),

  runPcCommand: (text: string, source: 'voice' | 'chat' | 'ui' = 'voice') =>
    requestPcJson<PcControlCommandResponse>('/api/pc/command', {
      method: 'POST',
      body: JSON.stringify({ text, source }),
    }),

  tryPcCommand: (
    text: string,
    source: 'voice' | 'chat' | 'ui' = 'voice',
    recentMessages?: Array<{ role: string; content: string; intent?: string | null }>
  ) =>
    requestPcJson<({ handled: true } & PcControlCommandResponse) | { handled: false }>(
      '/api/pc/command',
      {
        method: 'POST',
        body: JSON.stringify({
          text,
          source,
          chatMode: true,
          recentMessages: recentMessages?.slice(-8),
        }),
      }
    ),

  runPcToolDirect: (
    toolName: string,
    parameters: Record<string, unknown> = {},
    source: 'voice' | 'chat' | 'ui' = 'ui'
  ) =>
    requestPcJson<PcControlCommandResponse>('/api/pc/tool', {
      method: 'POST',
      body: JSON.stringify({ toolName, parameters, source }),
    }),

  confirmPcAction: (confirmationId: string, approved: boolean) =>
    requestPcJson<PcControlCommandResponse>('/api/pc/confirm', {
      method: 'POST',
      body: JSON.stringify({ confirmationId, approved }),
    }),

  setPcEmergencyStop: (active: boolean) =>
    requestPcJson<{ emergencyStopped: boolean; abortedAt?: string }>('/api/pc/emergency-stop', {
      method: 'POST',
      body: JSON.stringify({ active }),
    }),

  getCompanionContext: (force = false) =>
    requestJson<import('../types/kitsu').CompanionContextSnapshot>(
      `/api/companion/context${force ? '?force=1' : ''}`
    ),

  getCompanionPersonality: () =>
    requestJson<{
      moodState: import('../types/kitsu').KitsuMoodState;
      lore: import('../types/kitsu').KitsuSelfLore;
    }>('/api/companion/personality'),

  updateCompanionLore: (
    updates: Partial<{
      bioBangla: string;
      signatureTea: string;
      favoriteWeather: string;
      favoriteMusic: string;
      favoriteActivity: string;
      togglePreferenceId: string;
      addPreference: {
        label: string;
        category?: import('../types/kitsu').KitsuLorePreference['category'];
        note?: string;
      };
      removePreferenceId: string;
    }>
  ) =>
    requestJson<{ lore: import('../types/kitsu').KitsuSelfLore }>('/api/companion/lore', {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  recordCompanionInteraction: (input: {
    type: import('../types/kitsu').CompanionInteractionType;
    text?: string;
    intensity?: number;
  }) =>
    requestJson<{
      moodState: import('../types/kitsu').KitsuMoodState;
      reaction: import('../types/kitsu').CompanionInteractionReaction | null;
    }>('/api/companion/interact', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  getProactiveCheckIn: (params: {
    sessionMinutes: number;
    timerJustCompleted?: boolean;
    lastCheckInReason?: string | null;
    hour?: number;
  }) =>
    requestJson<{ checkIn: import('../types/kitsu').ProactiveCheckInPayload | null }>(
      '/api/companion/proactive-checkin',
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    ),

  assistWithScreen: (payload: import('../types/kitsu').ScreenAssistRequest) =>
    requestJson<import('../types/kitsu').ScreenAssistResponse>('/api/screen/assist', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  assistClipboard: (payload: import('../types/kitsu').ClipboardAssistRequest) =>
    requestJson<import('../types/kitsu').ClipboardAssistResponse>('/api/clipboard/assist', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  stepStoryRpg: (payload: {
    genre: import('./games/gameTypes').StoryGenreId;
    customPremise?: string;
    chapter: number;
    maxChapters: number;
    stats: import('./games/gameTypes').StoryRpgStats;
    currentSceneTitle: string;
    currentNarrative: string;
    userAction: string;
    historySummary?: string;
  }) =>
    requestJson<{
      ok: boolean;
      fallback?: boolean;
      step?: import('./games/gameTypes').StoryRpgStepOutcome;
      model?: string;
      error?: string;
    }>('/api/games/story/step', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listTasks: () => requestJson<{ tasks: TodoTaskItem[] }>('/api/tasks'),

  createTask: (input: {
    id?: string;
    title: string;
    note?: string;
    due_at?: string | null;
    priority?: 'normal' | 'high';
    done?: boolean;
    createdAt?: string;
  }) =>
    requestJson<{ task: TodoTaskItem }>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateTask: (
    id: string,
    updates: Partial<{
      title: string;
      note: string;
      due_at: string | null;
      done: boolean;
      priority: 'normal' | 'high';
    }>
  ) =>
    requestJson<{ task: TodoTaskItem }>(`/api/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  deleteTask: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/tasks/${id}`, {
      method: 'DELETE',
    }),

  clearCompletedTasks: () =>
    requestJson<{ ok: boolean; deletedCount: number; tasks: TodoTaskItem[] }>(
      '/api/tasks/clear-completed',
      { method: 'POST' }
    ),

  listVaultItems: (params?: {
    q?: string;
    category?: VaultCategory | 'all';
    dateFilter?: 'all' | 'today' | '7d' | '30d';
    limit?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.category && params.category !== 'all') sp.set('category', params.category);
    if (params?.dateFilter && params.dateFilter !== 'all') sp.set('dateFilter', params.dateFilter);
    if (params?.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return requestJson<VaultSearchResponse & { stats?: VaultScanStats }>(
      `/api/vault/items${qs ? `?${qs}` : ''}`
    );
  },

  scanVaultFolders: (options?: {
    runAiTagging?: boolean;
    runLocalOcr?: boolean;
    maxAiTags?: number;
  }) =>
    requestJson<{
      ok: boolean;
      stats: VaultScanStats;
      items: VaultItem[];
      totalCount: number;
    }>('/api/vault/scan', {
      method: 'POST',
      body: JSON.stringify(options || {}),
    }),

  uploadVaultImage: (payload: {
    imageBase64: string;
    mimeType?: string;
    originalName?: string;
    title?: string;
    category?: VaultCategory;
    note?: string;
    runAiTagging?: boolean;
  }) =>
    requestJson<{ ok: boolean; item: VaultItem }>('/api/vault/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  tagVaultItemAi: (id: string) =>
    requestJson<{ ok: boolean; item: VaultItem }>(`/api/vault/items/${encodeURIComponent(id)}/tag-ai`, {
      method: 'POST',
    }),

  updateVaultItem: (
    id: string,
    updates: Partial<{
      category: VaultCategory;
      title: string;
      summary: string;
      extracted_text: string;
      tags: string[];
      merchant_or_entity: string;
      amount_text: string;
      document_date: string | null;
      is_pinned: boolean;
    }>
  ) =>
    requestJson<{ ok: boolean; item: VaultItem }>(`/api/vault/items/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  deleteVaultItem: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/vault/items/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  openVaultItemInOs: (id: string) =>
    requestJson<{ ok: boolean; openedPath?: string }>(
      `/api/vault/items/${encodeURIComponent(id)}/open`,
      { method: 'POST' }
    ),

  executeTaskWithAi: (id: string) =>
    requestJson<{ task: TodoTaskItem; tasks: TodoTaskItem[] }>(`/api/tasks/${id}/execute`, {
      method: 'POST',
    }),

  processDueTasks: (clientTime?: ClientTimeContext) =>
    requestJson<{ executed: TodoTaskItem[]; tasks: TodoTaskItem[] }>('/api/tasks/process-due', {
      method: 'POST',
      body: JSON.stringify(clientTime ? { clientTime } : {}),
    }),

  listNotes: () => requestJson<{ notes: StickyNoteItem[] }>('/api/notes'),

  createNote: (input: {
    id?: string;
    content: string;
    pinned?: boolean;
    color?: StickyNoteColor;
    updatedAt?: string;
  }) =>
    requestJson<{ note: StickyNoteItem }>('/api/notes', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateNote: (
    id: string,
    updates: Partial<{ content: string; pinned: boolean; color: StickyNoteColor }>
  ) =>
    requestJson<{ note: StickyNoteItem }>(`/api/notes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  deleteNote: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/notes/${id}`, {
      method: 'DELETE',
    }),

  runQuickActionCommand: (
    text: string,
    options?: {
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      clientTime?: ClientTimeContext;
    }
  ) =>
    requestJson<
      | (QuickActionCommandResult & {
          aiAnswered?: boolean;
          quickActions?: QuickActionCommandResult[];
        })
      | {
          handled: false;
          aiAnswered?: boolean;
          replyText?: string;
          emotion?: KitsuEmotion;
        }
    >('/api/quick-actions/command', {
      method: 'POST',
      body: JSON.stringify({
        text,
        history: options?.history,
        clientTime: options?.clientTime,
      }),
    }),

  getLiveWeather: (location?: string) =>
    requestJson<LiveWeatherResult>(
      `/api/live/weather${location ? `?location=${encodeURIComponent(location)}` : ''}`
    ),

  getLiveNews: (params?: { query?: string; topic?: string; lang?: 'bn' | 'en' | 'auto'; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.query) qs.set('query', params.query);
    if (params?.topic) qs.set('topic', params.topic);
    if (params?.lang) qs.set('lang', params.lang);
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString();
    return requestJson<LiveNewsResult>(`/api/live/news${q ? `?${q}` : ''}`);
  },

  getMcpSession: () =>
    requestJson<{ user: McpUserAccount; redirectUri: string }>('/api/mcp/session'),

  registerMcpAccount: (input: { email: string; password: string; displayName?: string }) =>
    requestJson<{ user: McpUserAccount }>('/api/mcp/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  loginMcpAccount: (input: { email: string; password: string }) =>
    requestJson<{ user: McpUserAccount }>('/api/mcp/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  logoutMcpAccount: () =>
    requestJson<{ user: McpUserAccount }>('/api/mcp/auth/logout', {
      method: 'POST',
    }),

  discoverMcpRegistry: (params?: {
    search?: string;
    cursor?: string;
    limit?: number;
    sourceType?: 'all' | 'official' | 'community';
    remoteOnly?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.cursor) qs.set('cursor', params.cursor);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.sourceType) qs.set('sourceType', params.sourceType);
    if (params?.remoteOnly) qs.set('remoteOnly', 'true');
    const q = qs.toString();
    return requestJson<{
      ok: boolean;
      servers: McpRegistryServerEntry[];
      nextCursor: string | null;
      source: 'official_registry' | 'fallback_catalog';
      error?: string;
    }>(`/api/mcp/registry${q ? `?${q}` : ''}`);
  },

  listMcpServers: () =>
    requestJson<{ servers: McpServerPublic[] }>('/api/mcp/servers'),

  createMcpServer: (input: {
    name: string;
    url: string;
    description?: string;
    sourceType?: McpSourceType;
    transportType?: McpTransportType;
    authType?: McpAuthType;
    enabled?: boolean;
    registryServerName?: string;
    registryVersion?: string;
    websiteUrl?: string;
    repositoryUrl?: string;
    oauthClientId?: string;
    oauthClientSecret?: string;
    oauthAuthorizeUrl?: string;
    oauthTokenUrl?: string;
    oauthScopes?: string;
    bearerToken?: string;
    customHeaders?: Record<string, string>;
  }) =>
    requestJson<{ server: McpServerPublic }>('/api/mcp/servers', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateMcpServer: (
    serverId: string,
    updates: Partial<{
      name: string;
      description: string;
      url: string;
      sourceType: McpSourceType;
      transportType: McpTransportType;
      authType: McpAuthType;
      enabled: boolean;
      oauthClientId: string;
      oauthClientSecret: string;
      oauthAuthorizeUrl: string;
      oauthTokenUrl: string;
      oauthScopes: string;
      bearerToken: string;
      customHeaders: Record<string, string>;
    }>
  ) =>
    requestJson<{ server: McpServerPublic }>(`/api/mcp/servers/${encodeURIComponent(serverId)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  deleteMcpServer: (serverId: string) =>
    requestJson<{ ok: boolean }>(`/api/mcp/servers/${encodeURIComponent(serverId)}`, {
      method: 'DELETE',
    }),

  connectMcpServer: (serverId: string) =>
    requestJson<{
      ok: boolean;
      server: McpServerPublic | null;
      tools?: McpToolRecord[];
      needsOAuth?: boolean;
      authUrl?: string;
      latencyMs?: number;
      error?: string;
    }>(`/api/mcp/servers/${encodeURIComponent(serverId)}/connect`, {
      method: 'POST',
    }),

  disconnectMcpServer: (serverId: string) =>
    requestJson<{ ok: boolean; server: McpServerPublic | null }>(
      `/api/mcp/servers/${encodeURIComponent(serverId)}/disconnect`,
      { method: 'POST' }
    ),

  reconnectMcpServer: (serverId: string) =>
    requestJson<{
      ok: boolean;
      server: McpServerPublic | null;
      tools?: McpToolRecord[];
      needsOAuth?: boolean;
      authUrl?: string;
      latencyMs?: number;
      error?: string;
    }>(`/api/mcp/servers/${encodeURIComponent(serverId)}/reconnect`, {
      method: 'POST',
    }),

  testMcpServer: (serverId: string) =>
    requestJson<{
      ok: boolean;
      latencyMs: number;
      toolCount: number;
      serverInfo?: string;
      needsOAuth?: boolean;
      authUrl?: string;
      server: McpServerPublic | null;
      error?: string;
    }>(`/api/mcp/servers/${encodeURIComponent(serverId)}/test`, {
      method: 'POST',
    }),

  startMcpOAuth: (serverId: string) =>
    requestJson<{
      ok: boolean;
      authorized?: boolean;
      authUrl?: string;
      error?: string;
    }>(`/api/mcp/servers/${encodeURIComponent(serverId)}/oauth/start`, {
      method: 'POST',
    }),

  revokeMcpCredentials: (serverId: string) =>
    requestJson<{ ok: boolean; server: McpServerPublic | null }>(
      `/api/mcp/servers/${encodeURIComponent(serverId)}/credentials/revoke`,
      { method: 'POST' }
    ),

  listMcpTools: (serverId?: string) =>
    requestJson<{ tools: McpToolRecord[] }>(
      `/api/mcp/tools${serverId ? `?serverId=${encodeURIComponent(serverId)}` : ''}`
    ),

  updateMcpTool: (
    toolId: string,
    updates: Partial<{ permission: McpToolPermission; enabled: boolean }>
  ) =>
    requestJson<{ tool: McpToolRecord }>(`/api/mcp/tools/${encodeURIComponent(toolId)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  executeMcpTool: (toolId: string, args: Record<string, unknown> = {}) =>
    requestJson<{
      ok: boolean;
      status: McpExecutionLogRecord['status'];
      outputText: string;
      summary: string;
      durationMs: number;
      requiresConfirmation?: boolean;
      confirmation?: McpPendingConfirmation;
      error?: string;
    }>(`/api/mcp/tools/${encodeURIComponent(toolId)}/execute`, {
      method: 'POST',
      body: JSON.stringify({ arguments: args }),
    }),

  listMcpLogs: (limit = 80, serverId?: string) => {
    const qs = new URLSearchParams();
    qs.set('limit', String(limit));
    if (serverId) qs.set('serverId', serverId);
    return requestJson<{ logs: McpExecutionLogRecord[] }>(`/api/mcp/logs?${qs.toString()}`);
  },

  listMcpConfirmations: (includeAll = false) =>
    requestJson<{ confirmations: McpPendingConfirmation[] }>(
      `/api/mcp/confirmations${includeAll ? '?all=1' : ''}`
    ),

  resolveMcpConfirmation: (confirmationId: string, decision: 'approve' | 'reject') =>
    requestJson<{
      ok: boolean;
      confirmation: McpPendingConfirmation | null;
      execution?: {
        ok: boolean;
        outputText: string;
        summary: string;
        durationMs: number;
        error?: string;
      };
      error?: string;
    }>(`/api/mcp/confirmations/${encodeURIComponent(confirmationId)}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),

  // Third-Party App OAuth Connectors (GitHub, Notion, Slack, Discord)
  getThirdPartyOAuthStatus: () =>
    requestJson<{
      redirectUri: string;
      providers: Record<
        'github' | 'notion' | 'slack' | 'discord',
        { configured: boolean; connected: boolean; accountLabel: string; connectedAt: string | null }
      >;
    }>('/api/connect/oauth/status'),

  getThirdPartyOAuthUrl: (provider: 'github' | 'notion' | 'slack' | 'discord') =>
    requestJson<{ url: string }>(`/api/connect/oauth/${encodeURIComponent(provider)}/url`),

  getThirdPartyOAuthData: (provider: 'github' | 'notion' | 'slack' | 'discord') =>
    requestJson<{
      accountLabel: string;
      items: Array<{ id: string; title: string; subtitle: string; url?: string }>;
    }>(`/api/connect/oauth/${encodeURIComponent(provider)}/data`),

  disconnectThirdPartyOAuth: (provider: 'github' | 'notion' | 'slack' | 'discord') =>
    requestJson<{ ok: boolean }>(`/api/connect/oauth/${encodeURIComponent(provider)}/disconnect`, {
      method: 'POST',
    }),

  // Smart Scheduled Automations
  listSchedules: () =>
    requestJson<{
      schedules: ScheduledAutomation[];
      runs: ScheduleRunRecord[];
      pendingApprovals: ScheduleRunRecord[];
      missedSchedules: ScheduledAutomation[];
    }>('/api/schedules'),

  parseScheduleCommand: (text: string) =>
    requestJson<{
      ok: boolean;
      error?: string;
      draft?: {
        name: string;
        description: string;
        actionType: ScheduleActionType;
        frequency: ScheduleFrequency;
        timeOfDay: string;
        daysOfWeek: number[];
        intervalMinutes: number;
        deliveryMode: ScheduleDeliveryMode;
        payload: SchedulePayload;
      };
    }>('/api/schedules/parse', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  createSchedule: (input: {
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
    clientTime?: ClientTimeContext;
  }) =>
    requestJson<{ schedule: ScheduledAutomation }>('/api/schedules', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateSchedule: (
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
  ) =>
    requestJson<{ schedule: ScheduledAutomation }>(`/api/schedules/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  deleteSchedule: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/schedules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  runScheduleNow: (id: string) =>
    requestJson<{
      ok: boolean;
      schedule: ScheduledAutomation;
      run: ScheduleRunRecord;
      alert: ScheduleTickAlert;
    }>(`/api/schedules/${encodeURIComponent(id)}/run`, {
      method: 'POST',
    }),

  recoverMissedSchedule: (id: string, decision: 'catchup' | 'skip') =>
    requestJson<{
      ok: boolean;
      schedule: ScheduledAutomation | null;
      run?: ScheduleRunRecord;
      alert?: ScheduleTickAlert;
    }>(`/api/schedules/${encodeURIComponent(id)}/recover`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),

  resolveScheduleRun: (runId: string, decision: 'approve' | 'reject') =>
    requestJson<{
      ok: boolean;
      run: ScheduleRunRecord | null;
      schedule: ScheduledAutomation | null;
      error?: string;
    }>(`/api/schedules/runs/${encodeURIComponent(runId)}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),

  tickSchedules: (params?: { clientTime?: ClientTimeContext; startup?: boolean }) =>
    requestJson<{
      ok: boolean;
      executedRuns: ScheduleRunRecord[];
      missedDetected: ScheduledAutomation[];
      alerts: ScheduleTickAlert[];
      executedTasks: TodoTaskItem[];
    }>('/api/schedules/tick', {
      method: 'POST',
      body: JSON.stringify(params || {}),
    }),

  getMobileRemoteSession: () =>
    requestJson<MobileRemotePcSessionInfo>('/api/mobile-remote/pc/session'),

  toggleMobileRemoteLan: (enabled: boolean) =>
    requestJson<MobileRemotePcSessionInfo & { error?: string }>('/api/mobile-remote/pc/toggle', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  updateMobileRemoteConfig: (params: { rotateQr?: boolean; newSessionId?: boolean; requirePin?: boolean }) =>
    requestJson<MobileRemotePcSessionInfo>('/api/mobile-remote/pc/config', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  revokeMobileRemoteDevices: (params: { deviceId?: string; revokeAll?: boolean }) =>
    requestJson<MobileRemotePcSessionInfo>('/api/mobile-remote/pc/revoke', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  pollMobileRemoteEvents: (
    since: number,
    liveVoice?: { active: boolean; state: string; muted: boolean }
  ) => {
    const qs = new URLSearchParams({ since: String(since) });
    if (liveVoice) {
      qs.set('lvActive', liveVoice.active ? '1' : '0');
      qs.set('lvState', liveVoice.state || 'off');
      qs.set('lvMuted', liveVoice.muted ? '1' : '0');
    }
    return requestJson<{
      ok: boolean;
      latestSeq: number;
      events: MobileRemoteDesktopEvent[];
    }>(`/api/mobile-remote/pc/events?${qs.toString()}`);
  },

  // Multi-Step Autonomous Task Planner (AI Agent Mode)
  listAgentRuns: (limit = 25) =>
    requestJson<{
      ok: boolean;
      runs: AgentRunRecord[];
      presets: AgentMissionPreset[];
      emergencyStopped: boolean;
    }>(`/api/agent/runs?limit=${encodeURIComponent(String(limit))}`),

  getAgentRun: (runId: string) =>
    requestJson<{
      ok: boolean;
      run: AgentRunRecord;
      emergencyStopped: boolean;
    }>(`/api/agent/runs/${encodeURIComponent(runId)}`),

  createAgentPlan: (input: {
    goal: string;
    approvalMode?: AgentApprovalMode;
    autoStart?: boolean;
  }) =>
    requestJson<{
      ok: boolean;
      run: AgentRunRecord;
      sideEffects?: {
        tasksChanged: boolean;
        notesChanged: boolean;
        quickActions: QuickActionCommandResult[];
      };
    }>('/api/agent/plans', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  startAgentRun: (runId: string) =>
    requestJson<{
      ok: boolean;
      run: AgentRunRecord;
      sideEffects?: {
        tasksChanged: boolean;
        notesChanged: boolean;
        quickActions: QuickActionCommandResult[];
      };
    }>(`/api/agent/runs/${encodeURIComponent(runId)}/start`, {
      method: 'POST',
    }),

  decideAgentStep: (runId: string, stepId: string, decision: 'approve' | 'skip') =>
    requestJson<{
      ok: boolean;
      run: AgentRunRecord;
      sideEffects?: {
        tasksChanged: boolean;
        notesChanged: boolean;
        quickActions: QuickActionCommandResult[];
      };
    }>(
      `/api/agent/runs/${encodeURIComponent(runId)}/steps/${encodeURIComponent(stepId)}/decide`,
      {
        method: 'POST',
        body: JSON.stringify({ decision }),
      }
    ),

  abortAgentRun: (runId: string) =>
    requestJson<{
      ok: boolean;
      run: AgentRunRecord;
    }>(`/api/agent/runs/${encodeURIComponent(runId)}/abort`, {
      method: 'POST',
    }),

  deleteAgentRun: (runId: string) =>
    requestJson<{ ok: boolean }>(`/api/agent/runs/${encodeURIComponent(runId)}`, {
      method: 'DELETE',
    }),

  // Local Document & PDF Brain (Personal Knowledge Q&A)
  getDocBrainOverview: () =>
    requestJson<{
      ok: boolean;
      documents: DocBrainDocument[];
      stats: DocBrainStats;
      history: DocBrainQaRecord[];
      safeFolders: Array<{ label: string; path: string }>;
    }>('/api/doc-brain/overview'),

  getDocBrainDocument: (docId: string) =>
    requestJson<{
      ok: boolean;
      document: DocBrainDocument;
      chunks: DocBrainChunk[];
    }>(`/api/doc-brain/documents/${encodeURIComponent(docId)}`),

  uploadDocBrainDocument: (input: {
    fileName: string;
    title?: string;
    base64Data?: string;
    textContent?: string;
  }) =>
    requestJson<{
      ok: boolean;
      document: DocBrainDocument;
      duplicate: boolean;
    }>('/api/doc-brain/upload', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  importDocBrainFolder: (folder: string) =>
    requestJson<{
      ok: boolean;
      result: DocBrainFolderImportResult;
    }>('/api/doc-brain/import-folder', {
      method: 'POST',
      body: JSON.stringify({ folder }),
    }),

  askDocBrain: (input: {
    question: string;
    documentIds?: string[];
    mode?: DocBrainAskMode;
  }) =>
    requestJson<{
      ok: boolean;
      record: DocBrainQaRecord;
    }>('/api/doc-brain/ask', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  deleteDocBrainDocument: (docId: string) =>
    requestJson<{ ok: boolean }>(`/api/doc-brain/documents/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
    }),

  deleteDocBrainQa: (qaId: string) =>
    requestJson<{ ok: boolean }>(`/api/doc-brain/history/${encodeURIComponent(qaId)}`, {
      method: 'DELETE',
    }),

  getMongoStatus: () =>
    requestJson<{ status: MongoDatabaseStatus }>('/api/database/mongo/status'),

  testMongoConnection: () =>
    requestJson<{
      ok: boolean;
      latencyMs: number | null;
      message: string;
      status: MongoDatabaseStatus;
    }>('/api/database/mongo/test', {
      method: 'POST',
    }),

  syncMongo: (direction: MongoSyncDirection, tables?: string[]) =>
    requestJson<{
      result: MongoSyncResult;
      status: MongoDatabaseStatus;
    }>('/api/database/mongo/sync', {
      method: 'POST',
      body: JSON.stringify({ direction, ...(tables ? { tables } : {}) }),
    }),

  setMongoAutoSync: (autoSyncEnabled: boolean) =>
    requestJson<{
      autoSyncEnabled: boolean;
      enabled: boolean;
      status: MongoDatabaseStatus;
    }>('/api/database/mongo/settings', {
      method: 'PATCH',
      body: JSON.stringify({ autoSyncEnabled }),
    }),
};

export interface StreamChatCallbacks {
  onUserMessage?: (msg: ChatMessage) => void;
  onMemoriesUsed?: (memories: MemoryItem[]) => void;
  onEmotion?: (emotion: KitsuEmotion) => void;
  onMoodUpdate?: (moodState: import('../types/kitsu').KitsuMoodState) => void;
  onLiveToolStatus?: (statusText: string) => void;
  onLiveInfo?: (info: LiveInfoPayload) => void;
  onMcpToolEvent?: (event: McpChatToolEvent) => void;
  onMcpConfirmation?: (confirmation: McpPendingConfirmation) => void;
  onProviderFailover?: (info: {
    fromProvider: string;
    toProvider: string;
    model: string;
    reason: string;
  }) => void;
  onDelta: (text: string) => void;
  onDone: (payload: {
    message: ChatMessage;
    emotion: KitsuEmotion;
    intent: string;
    task_status: string;
    provider_name?: string;
    failover_used?: boolean;
    pc_action?: PcControlCommandResponse;
    quick_action?: QuickActionCommandResult;
    quick_actions?: QuickActionCommandResult[];
    live_infos?: LiveInfoPayload[];
    mcp_tool_events?: McpChatToolEvent[];
    mcp_confirmations?: McpPendingConfirmation[];
    mood_state?: import('../types/kitsu').KitsuMoodState;
    suggested_memory?: {
      title: string;
      category: MemoryCategory;
      content: string;
    } | null;
    memory_saved?: boolean;
  }) => void;
  onError: (err: string) => void;
}

export async function streamChatEndpoint(
  endpoint: '/api/chat/stream' | '/api/chat/regenerate',
  body: Record<string, unknown>,
  signal: AbortSignal,
  callbacks: StreamChatCallbacks
): Promise<void> {
  const res = await fetch(endpoint, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errJson.error || `Chat request failed (${res.status})`);
  }

  if (!res.body) {
    throw new Error('Streaming response body unavailable.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const processBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = 'message';
    let dataStr = '';
    for (const line of lines) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
    }
    if (!dataStr) return;
    try {
      const parsed = JSON.parse(dataStr);
      if (eventName === 'user_message') callbacks.onUserMessage?.(parsed.message);
      else if (eventName === 'memories_used') callbacks.onMemoriesUsed?.(parsed.memories);
      else if (eventName === 'emotion') callbacks.onEmotion?.(parsed.emotion);
      else if (eventName === 'mood_update' && parsed.moodState)
        callbacks.onMoodUpdate?.(parsed.moodState);
      else if (eventName === 'live_tool_status') callbacks.onLiveToolStatus?.(parsed.statusText || '');
      else if (eventName === 'live_info' && parsed.info) callbacks.onLiveInfo?.(parsed.info);
      else if (eventName === 'mcp_tool_event' && parsed.event) callbacks.onMcpToolEvent?.(parsed.event);
      else if (eventName === 'mcp_confirmation' && parsed.confirmation)
        callbacks.onMcpConfirmation?.(parsed.confirmation);
      else if (eventName === 'provider_failover') callbacks.onProviderFailover?.(parsed);
      else if (eventName === 'delta') callbacks.onDelta(parsed.text || '');
      else if (eventName === 'done') callbacks.onDone(parsed);
      else if (eventName === 'error') callbacks.onError(parsed.error || 'Unknown AI error');
    } catch {
      // ignore malformed event chunk
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      if (buffer.trim()) {
        for (const block of buffer.split(/\r?\n\r?\n/)) {
          if (block.trim()) processBlock(block);
        }
      }
      break;
    }
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      if (block.trim()) processBlock(block);
    }
  }
}
