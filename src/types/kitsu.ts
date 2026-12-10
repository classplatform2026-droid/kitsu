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
  | 'chat'
  | 'history'
  | 'memory'
  | 'studio'
  | 'voice'
  | 'providers'
  | 'settings';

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

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  title: string;
  content: string;
  tags: string;
  is_enabled: number;
  source_conversation_id: string | null;
  created_at: string;
  updated_at: string;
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
  updated_at: string;
}

export type VoiceEngineMode = 'kitsu_neural' | 'browser_tts';

export type KitsuVoicePersona =
  | 'kitsune_sweet'
  | 'mochi_bubbly'
  | 'velvet_cozy'
  | 'spark_genki';

export interface VoiceSettingsState {
  voiceEngine?: VoiceEngineMode;
  kitsuPersona?: KitsuVoicePersona;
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

export interface AppSettings {
  system_prompt: string;
  language: string;
  theme: 'graphite-blue';
  start_with_windows: boolean;
  minimize_to_tray: boolean;
  memory_enabled: boolean;
  auto_suggest_memory: boolean;
  auto_failover: boolean;
  voice: VoiceSettingsState;
  approved_folders: string[];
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
}
