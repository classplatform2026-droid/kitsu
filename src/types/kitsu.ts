export type KitsuEmotion =
  | 'neutral'
  | 'happy'
  | 'excited'
  | 'sad'
  | 'angry'
  | 'shy'
  | 'sleepy'
  | 'thinking'
  | 'surprised'
  | 'caring';

export type NavPage =
  | 'dashboard'
  | 'chats'
  | 'tools'
  | 'mcp'
  | 'memory'
  | 'character'
  | 'settings';

export type ChatsHubTab = 'chat' | 'history';
export type ToolsHubTab =
  | 'agent'
  | 'doc_brain'
  | 'games'
  | 'pc_control'
  | 'mobile_remote'
  | 'todo'
  | 'vault'
  | 'schedules';
export type CharacterHubTab = 'look' | 'voice';
export type SettingsHubTab = 'general' | 'permissions' | 'api';

export type TaskAiActionStatus = 'none' | 'scheduled' | 'running' | 'completed' | 'failed' | 'pending_confirmation';

export interface TodoTaskItem {
  id: string;
  title: string;
  note?: string;
  due_at?: string | null;
  done: boolean;
  priority?: 'normal' | 'high';
  ai_action_status?: TaskAiActionStatus;
  ai_result?: string | null;
  executed_at?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type QuickActionToolId = 'tasks' | 'timer' | 'stopwatch' | 'notes' | 'pc';

export type TimerPresetMode = 'focus' | 'break' | 'short' | 'custom';

export type TimerStatus = 'idle' | 'running' | 'paused' | 'completed';

export interface CountdownTimerState {
  mode: TimerPresetMode;
  durationSeconds: number;
  remainingSeconds: number;
  status: TimerStatus;
  targetEndMs: number | null;
  soundEnabled: boolean;
  completedSessions: number;
  label: string;
}

export interface StopwatchLap {
  id: string;
  lapNumber: number;
  splitMs: number;
  totalMs: number;
}

export interface StopwatchState {
  status: 'idle' | 'running' | 'paused';
  elapsedMs: number;
  startedAtMs: number | null;
  laps: StopwatchLap[];
}

export type StickyNoteColor = 'blue' | 'amber' | 'emerald' | 'rose';

export interface StickyNoteItem {
  id: string;
  content: string;
  pinned: boolean;
  color: StickyNoteColor;
  updatedAt: string;
  createdAt?: string;
}

export type QuickActionCommandKind =
  | 'tab_switch'
  | 'timer_start'
  | 'timer_pause'
  | 'timer_resume'
  | 'timer_reset'
  | 'timer_sound'
  | 'timer_test_sound'
  | 'timer_status'
  | 'stopwatch_start'
  | 'stopwatch_pause'
  | 'stopwatch_lap'
  | 'stopwatch_reset'
  | 'stopwatch_status'
  | 'task_add'
  | 'task_update'
  | 'task_toggle'
  | 'task_delete'
  | 'task_clear_done'
  | 'task_list'
  | 'task_run_ai'
  | 'note_add'
  | 'note_edit'
  | 'note_color'
  | 'note_pin'
  | 'note_delete'
  | 'note_clear'
  | 'note_list'
  | 'floating_toggle'
  | 'pc_tab_open'
  | 'schedule_add'
  | 'memory_add'
  | 'memory_update'
  | 'memory_delete'
  | 'memory_toggle'
  | 'memory_list'
  | 'app_navigate'
  | 'app_system'
  | 'app_setting'
  | 'character_pref';

export interface ClientWorkbenchSnapshot {
  timer?: {
    status: TimerStatus;
    remainingSeconds: number;
    durationSeconds: number;
    targetEndMs: number | null;
    label: string;
  };
  stopwatch?: {
    status: 'idle' | 'running' | 'paused';
    elapsedMs: number;
    startedAtMs: number | null;
    lapCount: number;
  };
}

export interface ClientTimeContext {
  iso: string;
  localDateTime: string;
  timeZone: string;
  utcOffsetMinutes: number;
  workbench?: ClientWorkbenchSnapshot;
}

export interface AiQuickActionPayload {
  type:
    | 'task_add'
    | 'task_update'
    | 'task_toggle'
    | 'task_delete'
    | 'task_clear_done'
    | 'task_list'
    | 'task_run_ai'
    | 'note_add'
    | 'note_edit'
    | 'note_color'
    | 'note_pin'
    | 'note_delete'
    | 'note_clear'
    | 'note_list'
    | 'memory_add'
    | 'memory_update'
    | 'memory_delete'
    | 'memory_toggle'
    | 'memory_list'
    | 'timer_start'
    | 'timer_pause'
    | 'timer_resume'
    | 'timer_reset'
    | 'timer_sound'
    | 'timer_status'
    | 'stopwatch_start'
    | 'stopwatch_pause'
    | 'stopwatch_lap'
    | 'stopwatch_reset'
    | 'stopwatch_status'
    | 'floating_toggle'
    | 'tab_switch'
    | 'pc_tab_open'
    | 'schedule_add'
    | 'app_navigate'
    | 'app_system'
    | 'app_setting'
    | 'character_pref';
  title?: string;
  note?: string;
  due_at?: string | null;
  priority?: 'normal' | 'high';
  taskId?: string;
  matchTitle?: string;
  done?: boolean;
  noteId?: string;
  matchContent?: string;
  content?: string;
  color?: StickyNoteColor | string;
  pinned?: boolean;
  memoryId?: string;
  matchMemory?: string;
  memoryCategory?: MemoryCategory;
  memoryType?: MemoryLayerType;
  topic?: string;
  tags?: string;
  importance?: number;
  memoryEnabled?: boolean;
  durationSeconds?: number;
  timerMode?: TimerPresetMode;
  timerLabel?: string;
  soundEnabled?: boolean;
  floatingVisible?: boolean;
  toolTab?: QuickActionToolId;
  scheduleFrequency?: ScheduleFrequency;
  scheduleTimeOfDay?: string;
  scheduleIntervalMinutes?: number;
  scheduleDaysOfWeek?: number[];
  scheduleActionType?: ScheduleActionType;
  schedulePrompt?: string;
  targetPage?: NavPage;
  targetSubTab?: string;
  systemAction?: string;
  settingKey?: string;
  settingValue?: boolean | string | number;
  prefillText?: string;
}

export interface QuickActionCommandResult {
  handled: boolean;
  kind: QuickActionCommandKind;
  toolTab: QuickActionToolId;
  replyText: string;
  emotion: KitsuEmotion;
  payload?: {
    durationSeconds?: number;
    timerMode?: TimerPresetMode;
    timerLabel?: string;
    soundEnabled?: boolean;
    floatingVisible?: boolean;
    task?: TodoTaskItem;
    tasks?: TodoTaskItem[];
    note?: StickyNoteItem;
    notes?: StickyNoteItem[];
    memory?: MemoryItem;
    memories?: MemoryItem[];
    schedule?: ScheduledAutomation;
    targetPage?: NavPage;
    targetSubTab?: string;
    systemAction?: string;
    settingKey?: string;
    settingValue?: boolean | string | number;
    prefillText?: string;
  };
}

export type MemoryCategory =
  | 'user_preferences'
  | 'important_instructions'
  | 'ongoing_projects'
  | 'conversation_facts'
  | 'user_approved';

export type AIProviderType =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'ollama'
  | 'openai_compatible';

export interface Conversation {
  id: string;
  title: string;
  emotion_summary: KitsuEmotion;
  is_pinned: number;
  message_count?: number;
  last_message_preview?: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  emotion: KitsuEmotion;
  intent: string | null;
  task_status: string | null;
  provider_id: string | null;
  model: string | null;
  tokens_input: number;
  tokens_output: number;
  created_at: string;
}

export type MemoryLayerType =
  | 'working'
  | 'episodic'
  | 'personal'
  | 'emotional'
  | 'associative'
  | 'long_term';

export type MemoryConsentStatus = 'approved' | 'pending' | 'denied';

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  memory_type?: MemoryLayerType;
  title: string;
  content: string;
  tags: string;
  importance?: number;
  confidence?: number;
  topic?: string;
  emotional_valence?: string;
  is_sensitive?: number;
  consent_status?: MemoryConsentStatus;
  expires_at?: string | null;
  last_accessed_at?: string | null;
  access_count?: number;
  is_archived?: number;
  is_enabled: number;
  source_conversation_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface MemoryLink {
  id: string;
  source_memory_id: string;
  target_memory_id: string;
  relation_type: 'related_to' | 'updates' | 'supports' | 'contradicts' | 'part_of' | 'emotional_context';
  strength: number;
  created_at: string;
  target_title?: string;
  source_title?: string;
}

export interface MemoryEvent {
  id: string;
  conversation_id: string | null;
  event_type: string;
  summary: string;
  emotion: KitsuEmotion;
  importance: number;
  event_date: string;
  source_message_id: string | null;
  created_at: string;
}

export interface MemorySummary {
  id: string;
  level: 'conversation' | 'topic' | 'long_term';
  scope_key: string;
  title: string;
  summary_text: string;
  source_hash: string;
  source_refs_json: string;
  token_estimate: number;
  is_dirty: number;
  generated_by: 'local' | 'ai';
  created_at: string;
  updated_at: string;
}

export interface MemoryTopic {
  id: string;
  slug: string;
  label: string;
  description: string;
  memory_count: number;
  importance: number;
  last_active_at: string;
}

export interface MemoryPermission {
  scope: string;
  allowed: number;
  requires_confirmation: number;
  updated_at: string;
}

export interface MemoryAuditLog {
  id: string;
  operation: string;
  details_json: string;
  retrieved_count: number;
  context_tokens_est: number;
  measured_prompt_tokens: number;
  measured_completion_tokens: number;
  cache_hit: number;
  created_at: string;
}

export interface MemoryDiagnostics {
  totalMemories: number;
  activeMemories: number;
  archivedMemories: number;
  byLayer: Record<string, number>;
  linksCount: number;
  eventsCount: number;
  summariesCount: number;
  queuePending: number;
  queueProcessedLocal: number;
  queueProcessedAi: number;
  retrievalRequests: number;
  avgMemoriesRetrieved: number;
  avgContextTokensEstimated: number;
  cacheHitRatePct: number;
  aiExtractionRequests: number;
  aiSummarizationRequests: number;
  measuredPromptTokens: number;
  measuredCompletionTokens: number;
  estimatedTokensSaved: number;
  byOperation: Array<{
    operation: string;
    count: number;
    measured_tokens: number;
    estimated_context_tokens: number;
  }>;
  recentAudits: MemoryAuditLog[];
}

export interface AIProviderConfig {
  id: string;
  name: string;
  type: AIProviderType;
  base_url: string;
  api_key_preview: string;
  has_api_key: boolean;
  uses_server_env: boolean;
  model: string;
  temperature: number;
  max_tokens: number;
  is_active: number;
  priority: number;
  failover_enabled: number;
  last_status: 'unknown' | 'ok' | 'error';
  last_error: string;
  last_latency_ms: number | null;
  created_at: string;
  updated_at: string;
}

export interface TokenUsageSummary {
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  request_count: number;
  by_provider: Array<{
    provider_id: string;
    provider_name: string;
    model: string;
    total_tokens: number;
    request_count: number;
  }>;
}

export type KitsuFurVariant = 'classic_fox' | 'arctic_fox' | 'sakura_fox' | 'midnight_kitsune';

export type KitsuAccessoryId =
  | 'none'
  | 'round_glasses'
  | 'coding_visor'
  | 'sakura_clip'
  | 'cozy_beret';

export type BeatStylePreset = 'auto' | 'lofi' | 'edm' | 'acoustic' | 'cinema' | 'match';

export interface CharacterPreferences {
  id: number;
  character_size: number;
  floating_size: number;
  animation_speed: number;
  idle_breathing: number;
  gentle_floating: number;
  blinking: number;
  tail_wagging: number;
  ear_movement: number;
  head_tilting: number;
  floating_enabled: number;
  floating_x: number;
  floating_y: number;
  window_sitting_enabled: number;
  cursor_play_enabled: number;
  audio_vibe_sync_enabled: number;
  beat_sensitivity?: number;
  beat_style?: BeatStylePreset;
  fur_variant?: KitsuFurVariant;
  accessory?: KitsuAccessoryId;
  updated_at: string;
}

export type VoiceEngineMode = 'kitsu_custom' | 'kitsu_neural' | 'browser_tts';

export type KitsuVoicePersona =
  | 'kitsune_sweet'
  | 'mochi_bubbly'
  | 'velvet_cozy'
  | 'spark_genki';

export type VoiceEqPreset = 'anime_studio' | 'warm_cozy' | 'crisp_broadcast' | 'raw';

export interface VoiceSettingsState {
  voiceEngine?: VoiceEngineMode;
  kitsuPersona?: KitsuVoicePersona;
  voiceEqPreset?: VoiceEqPreset;
  cutePitchBoost?: number;
  studioMastering?: boolean;
  expressiveDelivery?: boolean;
  autoSpeakReplies?: boolean;
  ttsEnabled: boolean;
  sttEnabled: boolean;
  voiceConversationMode: boolean;
  voiceName: string;
  speechRate: number;
  speechPitch: number;
  volume: number;
  recognitionLang: string;
}

export type PcPermissionMode = 'allow' | 'ask' | 'deny';

export type PcPermissionCategoryId =
  | 'apps_windows'
  | 'file_read'
  | 'file_modify'
  | 'file_delete'
  | 'mouse_keyboard'
  | 'screen_capture'
  | 'screen_vision_ai'
  | 'media_download'
  | 'system_info'
  | 'system_power';

export interface PcPermissionsConfig {
  riskDefaults: {
    low: PcPermissionMode;
    medium: PcPermissionMode;
    high: PcPermissionMode;
  };
  categories: Record<PcPermissionCategoryId, PcPermissionMode>;
  toolOverrides: Record<string, PcPermissionMode>;
  cursorTyping: PcPermissionMode;
}

export interface PcControlSettings {
  enabled: boolean;
  wakeWordEnabled: boolean;
  wakeWord: string;
  allowScreenVisionUpload: boolean;
  logRetentionDays: number;
  permissions?: PcPermissionsConfig;
}

export interface AppSettings {
  system_prompt: string;
  language: string;
  theme: 'graphite-blue';
  start_with_windows: boolean;
  minimize_to_tray: boolean;
  memory_enabled: boolean;
  auto_suggest_memory: boolean;
  memory_context_budget?: number;
  auto_failover: boolean;
  smart_clipboard_enabled?: boolean;
  screen_hotkey_enabled?: boolean;
  vault_auto_scan_enabled?: boolean;
  vault_ai_tagging_enabled?: boolean;
  mobile_remote_auto_start?: boolean;
  voice: VoiceSettingsState;
  approved_folders: string[];
  pc_control?: PcControlSettings;
}

export interface ApplicationLog {
  id: string;
  level: 'info' | 'warn' | 'error';
  category: string;
  message: string;
  details: string | null;
  created_at: string;
}

export interface BackupEntry {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export interface StructuredAIResponse {
  reply: string;
  emotion: KitsuEmotion;
  intent: string;
  task_status: string;
  suggested_memory?: {
    title: string;
    category: MemoryCategory;
    content: string;
  } | null;
  suggested_actions?: AiQuickActionPayload[];
}

export type PcRiskLevel = 'low' | 'medium' | 'high';

export type PcActionStatus =
  | 'executed'
  | 'pending_confirmation'
  | 'confirmed'
  | 'rejected'
  | 'failed'
  | 'aborted';

export type PcConfirmationState = 'none' | 'pending' | 'approved' | 'denied';

export interface PcActionRecord {
  id: string;
  tool_name: string;
  intent: string;
  risk_level: PcRiskLevel;
  parameters_json: string;
  status: PcActionStatus;
  confirmation_state: PcConfirmationState;
  result_summary: string;
  error_message: string;
  bengali_response: string;
  source: 'voice' | 'chat' | 'ui';
  created_at: string;
}

export interface PcToolSummary {
  name: string;
  intent: string;
  description: string;
  riskLevel: PcRiskLevel;
}

export interface PcSystemSnapshot {
  platform: string;
  arch: string;
  hostname: string;
  osRelease: string;
  cpuUsagePct: number;
  cpuCores: number;
  cpuModel: string;
  ramUsedGb: number;
  ramTotalGb: number;
  ramFreeGb: number;
  ramUsagePct: number;
  diskUsedGb: number;
  diskTotalGb: number;
  diskFreeGb: number;
  diskUsagePct: number;
  batteryPct: number | null;
  batteryCharging: boolean | null;
  networkOnline: boolean;
  networkInterfaces: Array<{ name: string; ip: string }>;
  localTimeText: string;
  uptimeSeconds: number;
  emergencyStopped: boolean;
}

export interface PcAppEntry {
  name: string;
  executablePath: string;
  source: string;
  launchType?: 'exe' | 'uwp' | 'uri';
}

export type PcErrorCode =
  | 'EMERGENCY_STOPPED'
  | 'PC_CONTROL_DISABLED'
  | 'PATH_OUTSIDE_ALLOWED_ROOTS'
  | 'SENSITIVE_PATH_BLOCKED'
  | 'FILE_LOCKED'
  | 'FILE_NOT_FOUND'
  | 'PERMISSION_DENIED'
  | 'ALREADY_EXISTS'
  | 'APP_NOT_FOUND'
  | 'WINDOW_NOT_FOUND'
  | 'VOLUME_UNAVAILABLE'
  | 'MEDIA_PLAYBACK_FAILED'
  | 'TIMEOUT'
  | 'NETWORK_OFFLINE'
  | 'PLATFORM_UNSUPPORTED'
  | 'CONFIRMATION_EXPIRED'
  | 'TOOL_UNKNOWN'
  | 'VALIDATION_ERROR'
  | 'UNKNOWN_ERROR';

export interface PcRecoveryOption {
  id: string;
  label: string;
  description: string;
  kind: 'retry_tool' | 'run_tool' | 'navigate';
  toolName?: string;
  parameters?: Record<string, unknown>;
  navigatePage?: NavPage;
  navigateTab?: string;
}

export interface PcErrorRecoveryInfo {
  code: PcErrorCode;
  labelBangla: string;
  diagnosisBangla: string;
  suggestedHintBangla: string;
  retryable: boolean;
  options: PcRecoveryOption[];
}

export interface PcControlCommandResponse {
  ok: boolean;
  status: PcActionStatus | 'clarification';
  actionId?: string;
  toolName?: string;
  intent: string;
  riskLevel: PcRiskLevel;
  emotion: KitsuEmotion;
  bengaliResponse: string;
  requiresConfirmation?: boolean;
  confirmationId?: string;
  confirmPromptBangla?: string;
  needsClarification?: boolean;
  usedAiRouter?: boolean;
  attempts?: number;
  durationMs?: number;
  fallbackUsed?: boolean;
  fallbackFromTool?: string;
  recovery?: PcErrorRecoveryInfo;
  data?: Record<string, unknown>;
  error?: string;
}

export type CompanionAppCategory =
  | 'idle'
  | 'music'
  | 'coding'
  | 'gaming'
  | 'reading'
  | 'video'
  | 'browsing';

export type ContextActivitySuggestion =
  | 'listen_music'
  | 'coding_buddy'
  | 'gaming_cheer'
  | 'read_book'
  | 'cozy_tea';

export interface CompanionContextSnapshot {
  ok: boolean;
  platform: string;
  category: CompanionAppCategory;
  appName: string | null;
  windowTitle: string | null;
  mediaHint: string | null;
  batteryPct: number | null;
  batteryCharging: boolean | null;
  ramUsagePct: number;
  suggestedActivity: ContextActivitySuggestion | null;
  vibeLabel: string;
  detectedAt: string;
}

export type KitsuMoodKind =
  | 'affectionate'
  | 'happy'
  | 'shy'
  | 'sulky'
  | 'angry'
  | 'caring'
  | 'sleepy'
  | 'excited';

export interface KitsuMoodState {
  affectionPoints: number;
  bondLevel: number;
  bondTier: string;
  bondTierBangla: string;
  mood: KitsuMoodKind;
  moodLabelBangla: string;
  recommendedEmotion: KitsuEmotion;
  neglectHours: number;
  isSulky: boolean;
  isAngry: boolean;
  angerLevel: number;
  ovimanLevel: number;
  happinessLevel: number;
  moodTriggerReason: string | null;
  needsSweetTalk: boolean;
  reconciliationCount: number;
  praiseCount: number;
  petCount: number;
  pokeCount: number;
  streakDays: number;
  lastInteractionAt: string;
  lastPraiseAt: string | null;
  reunionGreetingBangla: string | null;
}

export interface KitsuLorePreference {
  id: string;
  label: string;
  category: 'favorite' | 'dislike' | 'quirk';
  note: string;
  enabled: boolean;
}

export interface KitsuSelfLore {
  bioBangla: string;
  signatureTea: string;
  favoriteWeather: string;
  favoriteMusic: string;
  favoriteActivity: string;
  preferences: KitsuLorePreference[];
}

export type CompanionInteractionType =
  | 'chat'
  | 'voice'
  | 'pet'
  | 'poke'
  | 'praise'
  | 'apology'
  | 'cheer'
  | 'tea_offer'
  | 'game';

export interface CompanionInteractionReaction {
  emotion: KitsuEmotion;
  bubbleText: string;
  burst: 'hearts' | 'sparkles' | 'notes' | 'none';
}

export type ProactiveCheckInActionKind =
  | 'start_break_timer'
  | 'open_chat_prompt'
  | 'screen_help'
  | 'dismiss';

export interface ProactiveCheckInAction {
  label: string;
  kind: ProactiveCheckInActionKind;
  payload?: string;
}

export interface ProactiveCheckInPayload {
  id: string;
  reason:
    | 'break_reminder'
    | 'timer_done'
    | 'preference_care'
    | 'low_battery'
    | 'high_ram'
    | 'music_vibe'
    | 'coding_buddy'
    | 'night_care'
    | 'reunion_miss_you';
  emotion: KitsuEmotion;
  message: string;
  actions: ProactiveCheckInAction[];
  createdAt: string;
}

export type ScreenAssistMode = 'explain' | 'fix_error' | 'translate' | 'custom';

export interface ScreenAssistRequest {
  mode?: ScreenAssistMode;
  question?: string;
  source?: 'auto' | 'desktop' | 'browser';
  imageBase64?: string;
  mimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
  windowHint?: string;
  conversationId?: string;
  saveToConversation?: boolean;
}

export interface ScreenAssistResponse {
  ok: boolean;
  answer: string;
  emotion: KitsuEmotion;
  sourceUsed: 'desktop' | 'browser';
  activeWindowTitle?: string | null;
  appCategory?: CompanionAppCategory;
  model?: string;
  tokensInput?: number;
  tokensOutput?: number;
  conversationId?: string;
  savedMessages?: ChatMessage[];
  needsBrowserCapture?: boolean;
  error?: string;
}

export type ClipboardAssistMode = 'translate' | 'summarize' | 'grammar' | 'explain';

export type ClipboardTextKind = 'code' | 'error' | 'bengali' | 'english' | 'text';

export interface ClipboardPromptPayload {
  id: string;
  text: string;
  preview: string;
  kind: ClipboardTextKind;
  copiedAt: number;
  source?: 'desktop' | 'browser';
}

export interface ClipboardAssistRequest {
  text: string;
  mode: ClipboardAssistMode;
  targetLang?: string;
}

export interface ClipboardAssistResponse {
  ok: boolean;
  mode: ClipboardAssistMode;
  sourceText: string;
  resultText: string;
  note?: string;
  emotion: KitsuEmotion;
  model?: string;
  tokensInput?: number;
  tokensOutput?: number;
  error?: string;
}

export interface LiveWeatherDayForecast {
  date: string;
  conditionEn: string;
  conditionBn: string;
  tempMinC: number;
  tempMaxC: number;
  rainChancePct: number;
}

export interface LiveWeatherResult {
  ok: boolean;
  location: string;
  country: string;
  resolvedTimezone?: string;
  usedDefaultLocation?: boolean;
  conditionEn: string;
  conditionBn: string;
  temperatureC: number;
  feelsLikeC: number;
  humidityPct: number;
  windKmh: number;
  precipitationMm: number;
  isDay: boolean;
  isRainy: boolean;
  forecastDaily: LiveWeatherDayForecast[];
  fetchedAt: string;
  source: 'Open-Meteo' | 'wttr.in' | 'OpenWeather';
  error?: string;
}

export interface LiveNewsArticle {
  title: string;
  source: string;
  url: string;
  publishedAt: string;
  summary?: string;
}

export interface LiveNewsResult {
  ok: boolean;
  query?: string;
  topic: string;
  language: 'bn' | 'en';
  articles: LiveNewsArticle[];
  fetchedAt: string;
  providerLabel: string;
  error?: string;
}

export type LiveInfoPayload =
  | { kind: 'weather'; weather: LiveWeatherResult }
  | { kind: 'news'; news: LiveNewsResult };

export interface DroppedTrashCandidate {
  path: string;
  name: string;
  isDirectory: boolean;
  sizeBytes: number;
  sizeFormatted: string;
  allowed: boolean;
  reasonBangla?: string;
}

export interface DroppedTrashInspectResponse {
  ok: boolean;
  items: DroppedTrashCandidate[];
  allowedCount: number;
  blockedCount: number;
  error?: string;
}

export interface DroppedTrashRecycleResponse {
  ok: boolean;
  recycledCount: number;
  failedCount: number;
  recycledItems: Array<{ name: string; recycledPath: string }>;
  errors: Array<{ path: string; reason: string }>;
  bengaliResponse: string;
  error?: string;
}

export type VaultCategory =
  | 'screenshot'
  | 'receipt'
  | 'routine'
  | 'document'
  | 'note'
  | 'other';

export type VaultTaggedBy = 'local' | 'ocr' | 'gemini_vision' | 'manual';

export interface VaultItem {
  id: string;
  file_path: string;
  file_name: string;
  source_folder: string;
  category: VaultCategory;
  title: string;
  summary: string;
  extracted_text: string;
  tags: string[];
  merchant_or_entity: string;
  amount_text: string;
  document_date: string | null;
  mime_type: string;
  width: number;
  height: number;
  size_bytes: number;
  captured_at: string;
  tagged_by: VaultTaggedBy;
  is_pinned: number;
  created_at: string;
  updated_at: string;
  image_url: string;
  file_exists?: boolean;
  match_reason?: string;
}

export interface VaultScanStats {
  scannedFiles: number;
  newlyIndexed: number;
  updatedItems: number;
  aiTagged: number;
  watchedFolders: string[];
  lastScannedAt: string;
}

export interface VaultSearchResponse {
  ok: boolean;
  query: string;
  dateRangeLabel?: string | null;
  items: VaultItem[];
  totalCount: number;
}

export type McpSourceType = 'official' | 'community' | 'custom';
export type McpTransportType = 'auto' | 'streamable_http' | 'sse';
export type McpAuthType = 'none' | 'oauth2_pkce' | 'bearer_token' | 'custom_headers';
export type McpConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'pending_oauth'
  | 'error';
export type McpToolPermission = 'allow' | 'ask' | 'deny';
export type McpExecutionLogStatus =
  | 'success'
  | 'error'
  | 'denied'
  | 'pending_confirmation'
  | 'approved'
  | 'rejected';

export interface McpUserAccount {
  id: string;
  email: string;
  displayName: string;
  isGuest: boolean;
  createdAt: string;
}

export interface McpServerPublic {
  id: string;
  userId: string;
  name: string;
  slug: string;
  description: string;
  url: string;
  sourceType: McpSourceType;
  transportType: McpTransportType;
  authType: McpAuthType;
  status: McpConnectionStatus;
  enabled: boolean;
  registryServerName: string;
  registryVersion: string;
  websiteUrl: string;
  repositoryUrl: string;
  serverTitle: string;
  serverVersion: string;
  oauthClientId: string;
  oauthAuthorizeUrl: string;
  oauthTokenUrl: string;
  oauthScopes: string;
  hasCredentials: boolean;
  credentialPreview: string;
  tokenExpiresAt: string | null;
  grantedScope: string;
  toolCount: number;
  lastError: string;
  lastLatencyMs: number | null;
  lastConnectedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface McpToolRecord {
  id: string;
  userId: string;
  serverId: string;
  serverName?: string;
  toolName: string;
  title: string;
  description: string;
  inputSchemaJson: string;
  annotationsJson: string;
  permission: McpToolPermission;
  isSensitive: boolean;
  enabled: boolean;
  lastCalledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface McpExecutionLogRecord {
  id: string;
  userId: string;
  serverId: string | null;
  serverName: string;
  toolName: string;
  status: McpExecutionLogStatus;
  confirmationState: 'none' | 'pending' | 'approved' | 'denied';
  argumentsSummary: string;
  resultSummary: string;
  errorMessage: string;
  durationMs: number;
  source: 'ai_agent' | 'manual_test' | 'ui';
  conversationId: string | null;
  createdAt: string;
}

export interface McpPendingConfirmation {
  id: string;
  userId: string;
  serverId: string;
  toolId: string;
  toolName: string;
  serverName: string;
  argumentsJson: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  conversationId: string | null;
  resultJson: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface McpRegistryServerEntry {
  name: string;
  title: string;
  description: string;
  version: string;
  sourceType: 'official' | 'community';
  websiteUrl: string;
  repositoryUrl: string;
  remotes: Array<{
    type: 'streamable-http' | 'sse' | string;
    url: string;
    headers?: Array<{ name: string; description?: string; isSecret?: boolean; isRequired?: boolean }>;
  }>;
  packages: Array<{
    registryType: string;
    identifier: string;
    version: string;
    transport?: string;
  }>;
  publishedAt?: string;
  isLatest?: boolean;
}

export interface McpChatToolEvent {
  serverId: string;
  serverName: string;
  toolName: string;
  status: McpExecutionLogStatus;
  durationMs?: number;
  summary?: string;
  confirmationId?: string;
}

export type ScheduleActionType =
  | 'morning_briefing'
  | 'ai_prompt'
  | 'pc_command'
  | 'mcp_workflow'
  | 'wellbeing_reminder'
  | 'vault_scan';

export type ScheduleFrequency = 'once' | 'daily' | 'weekly' | 'interval' | 'startup';

export type ScheduleDeliveryMode = 'chat' | 'notification' | 'voice' | 'all';

export type ScheduleLastStatus =
  | 'idle'
  | 'running'
  | 'success'
  | 'failed'
  | 'skipped'
  | 'pending_approval'
  | 'quiet_deferred';

export type ScheduleRunStatus =
  | 'success'
  | 'failed'
  | 'skipped'
  | 'pending_approval'
  | 'quiet_deferred';

export type ScheduleTriggerSource = 'auto' | 'manual' | 'catchup' | 'startup';

export interface SchedulePayload {
  prompt?: string;
  location?: string;
  includeWeather?: boolean;
  includeNews?: boolean;
  includeTasks?: boolean;
  includeNotes?: boolean;
  includeMemories?: boolean;
  pcCommand?: string;
  mcpServerId?: string;
  mcpToolId?: string;
  mcpToolName?: string;
  mcpArgs?: Record<string, unknown>;
  reminderMessage?: string;
  runAiTagging?: boolean;
  oneTimeIso?: string;
  conversationId?: string;
}

export interface ScheduledAutomation {
  id: string;
  userId: string;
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
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: ScheduleLastStatus;
  lastResult: string;
  lastError: string;
  missedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleConfirmationPayload {
  kind: 'pc_confirmation' | 'mcp_confirmation';
  confirmationId: string;
  actionLabel: string;
  reason: string;
  serverName?: string;
  toolName?: string;
  pcCommand?: string;
}

export interface ScheduleRunRecord {
  id: string;
  scheduleId: string;
  scheduleName?: string;
  actionType?: ScheduleActionType;
  userId: string;
  status: ScheduleRunStatus;
  triggerSource: ScheduleTriggerSource;
  summary: string;
  outputText: string;
  errorMessage: string;
  confirmationPayload: ScheduleConfirmationPayload | null;
  conversationId: string | null;
  durationMs: number;
  executedAt: string;
  resolvedAt: string | null;
}

export interface ScheduleTickAlert {
  runId: string;
  scheduleId: string;
  scheduleName: string;
  actionType: ScheduleActionType;
  status: ScheduleRunStatus;
  deliveryMode: ScheduleDeliveryMode;
  suppressVoice: boolean;
  suppressPopup: boolean;
  summary: string;
  outputText: string;
  conversationId: string | null;
  confirmationPayload: ScheduleConfirmationPayload | null;
  executedAt: string;
}

export interface MobileRemoteDeviceInfo {
  deviceId: string;
  deviceLabel: string;
  remoteIp: string;
  connectedAt: string;
  lastSeenAt: string;
}

export interface MobileRemoteCommandLogItem {
  id: string;
  deviceLabel: string;
  commandText: string;
  kind: 'pc' | 'quick' | 'ai' | 'screen';
  replyText: string;
  ok: boolean;
  createdAt: string;
}

export interface MobileRemotePcSessionInfo {
  ok: boolean;
  embeddedMode: boolean;
  lanEnabled: boolean;
  lanRunning: boolean;
  lanPort: number | null;
  lanHttpsPort: number | null;
  lanError: string | null;
  sessionId: string;
  pin: string;
  requirePin: boolean;
  pairExpiresAt: number;
  lanHosts: string[];
  pairingUrls: string[];
  httpsPairingUrls: string[];
  primaryPairingUrl: string;
  primaryHttpsPairingUrl: string | null;
  connectedDevices: MobileRemoteDeviceInfo[];
  recentCommands: MobileRemoteCommandLogItem[];
  emergencyStopped: boolean;
}

export interface MobileRemoteStatePayload {
  ok: boolean;
  hostname: string;
  platform: string;
  deviceLabel: string;
  emotion: KitsuEmotion;
  lanHttpsPort?: number | null;
  liveVoice: {
    active: boolean;
    state: string;
    muted: boolean;
  };
  activeWindow: {
    title: string | null;
    processName: string | null;
  };
  system: {
    ramUsagePct: number;
    ramUsedGb: number;
    ramTotalGb: number;
    batteryPct: number | null;
    batteryCharging: boolean | null;
    volumePct: number | null;
    volumeMuted: boolean;
    emergencyStopped: boolean;
  };
  tasks: TodoTaskItem[];
  notes: StickyNoteItem[];
  recentCommands: MobileRemoteCommandLogItem[];
}

export interface MobileRemoteCommandResult {
  ok: boolean;
  kind: 'pc' | 'quick' | 'ai' | 'screen';
  replyText: string;
  emotion: KitsuEmotion;
  requiresConfirmation?: boolean;
  confirmationId?: string;
  confirmPromptBangla?: string;
  quickAction?: QuickActionCommandResult;
  tasks?: TodoTaskItem[];
  notes?: StickyNoteItem[];
  volumePct?: number | null;
  volumeMuted?: boolean;
  liveVoice?: {
    active: boolean;
    state: string;
    muted: boolean;
  };
  error?: string;
}

export interface MobileRemoteDesktopEvent {
  seq: number;
  type:
    | 'quick_action'
    | 'tasks_changed'
    | 'notes_changed'
    | 'emotion_ping'
    | 'pc_action'
    | 'live_voice_toggle'
    | 'live_voice_mute';
  createdAt: string;
  emotion?: KitsuEmotion;
  replyText?: string;
  liveVoiceAction?: 'toggle' | 'start' | 'stop' | 'mute_toggle';
  quickAction?: QuickActionCommandResult;
  tasks?: TodoTaskItem[];
  notes?: StickyNoteItem[];
}

export type AgentApprovalMode = 'balanced' | 'step_by_step';
export type AgentStepRisk = 'low' | 'medium' | 'high';
export type AgentRunStatus =
  | 'planned'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'aborted';
export type AgentStepStatus =
  | 'pending'
  | 'awaiting_approval'
  | 'running'
  | 'completed'
  | 'skipped'
  | 'failed';

export type AgentActionType =
  | 'AUDIT_FOLDER_STORAGE'
  | 'ORGANIZE_FOLDER'
  | 'SEARCH_FILES'
  | 'LIST_MEDIA_FILES'
  | 'CREATE_FOLDER'
  | 'OPEN_FOLDER'
  | 'OPEN_APPLICATION'
  | 'OPEN_WEBSITE'
  | 'CLOSE_APPLICATION'
  | 'VOLUME_CONTROL'
  | 'MEDIA_KEY'
  | 'GET_SYSTEM_OVERVIEW'
  | 'LIST_RUNNING_APPS'
  | 'LIST_PROCESSES'
  | 'DELETE_FILE'
  | 'CREATE_TASK'
  | 'CREATE_NOTE'
  | 'START_TIMER'
  | 'FETCH_WEATHER'
  | 'FETCH_NEWS'
  | 'SCAN_VAULT'
  | 'AI_SYNTHESIZE_REPORT';

export interface AgentStepRecord {
  id: string;
  runId: string;
  stepIndex: number;
  title: string;
  rationale: string;
  actionType: AgentActionType;
  params: Record<string, unknown>;
  riskLevel: AgentStepRisk;
  status: AgentStepStatus;
  previewText: string;
  outputSummary: string;
  outputData: Record<string, unknown> | null;
  errorMessage: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface AgentRunRecord {
  id: string;
  goal: string;
  title: string;
  planSummary: string;
  approvalMode: AgentApprovalMode;
  status: AgentRunStatus;
  plannerSource: 'ai' | 'deterministic';
  finalSummary: string;
  errorMessage: string;
  steps: AgentStepRecord[];
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface AgentMissionPreset {
  id: string;
  title: string;
  subtitle: string;
  goal: string;
  approvalMode: AgentApprovalMode;
}

export type DocBrainFileType =
  | 'pdf'
  | 'docx'
  | 'markdown'
  | 'text'
  | 'code'
  | 'csv'
  | 'json';

export type DocBrainSourceType = 'upload' | 'paste' | 'local_folder';

export type DocBrainAskMode = 'qa' | 'summary' | 'exam_questions' | 'action_items';

export interface DocBrainDocument {
  id: string;
  title: string;
  fileName: string;
  fileType: DocBrainFileType;
  sourceType: DocBrainSourceType;
  sourcePath: string;
  fileSizeBytes: number;
  pageCount: number;
  chunkCount: number;
  wordCount: number;
  contentHash: string;
  previewExcerpt: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocBrainChunk {
  id: string;
  documentId: string;
  documentTitle: string;
  fileName: string;
  chunkIndex: number;
  pageNumber: number;
  content: string;
  wordCount: number;
}

export interface DocBrainCitation {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  fileName: string;
  pageNumber: number;
  excerpt: string;
  score: number;
}

export interface DocBrainQaRecord {
  id: string;
  question: string;
  mode: DocBrainAskMode;
  scopeDocumentIds: string[];
  answer: string;
  answerSource: 'ai' | 'extractive';
  citations: DocBrainCitation[];
  createdAt: string;
}

export interface DocBrainStats {
  totalDocuments: number;
  totalPages: number;
  totalChunks: number;
  totalWords: number;
  totalSizeBytes: number;
}

export interface DocBrainFolderImportResult {
  folder: string;
  scannedFiles: number;
  indexedCount: number;
  skippedDuplicates: number;
  failedFiles: Array<{ fileName: string; reason: string }>;
  documents: DocBrainDocument[];
}

export type MongoSyncDirection = 'push' | 'pull' | 'both';

export interface MongoCollectionStatus {
  table: string;
  collection: string;
  label: string;
  pk: string;
  localCount: number;
  mongoCount: number | null;
}

export interface MongoDatabaseStatus {
  configured: boolean;
  connected: boolean;
  hostLabel: string | null;
  dbName: string;
  autoSyncEnabled: boolean;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  lastDirection: MongoSyncDirection | null;
  lastError: string | null;
  latencyMs: number | null;
  excludedLocalOnlyTables: string[];
  totalLocalDocs: number;
  totalMongoDocs: number | null;
  collections: MongoCollectionStatus[];
}

export interface MongoSyncTableResult {
  table: string;
  pushed: number;
  pulled: number;
  skipped: number;
  error?: string;
}

export interface MongoSyncResult {
  ok: boolean;
  direction: MongoSyncDirection;
  pushedTotal: number;
  pulledTotal: number;
  durationMs: number;
  syncedAt: string;
  tables: MongoSyncTableResult[];
  error?: string;
}

