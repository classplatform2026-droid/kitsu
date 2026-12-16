-- Kitsu Desktop Assistant Canonical SQLite Schema

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  emotion_summary TEXT NOT NULL DEFAULT 'neutral',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  emotion TEXT NOT NULL DEFAULT 'neutral',
  intent TEXT,
  task_status TEXT,
  provider_id TEXT,
  model TEXT,
  tokens_input INTEGER NOT NULL DEFAULT 0,
  tokens_output INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK(category IN ('user_preferences', 'important_instructions', 'ongoing_projects', 'conversation_facts', 'user_approved')),
  memory_type TEXT NOT NULL DEFAULT 'long_term',
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '',
  importance INTEGER NOT NULL DEFAULT 5,
  confidence REAL NOT NULL DEFAULT 0.85,
  topic TEXT NOT NULL DEFAULT 'general',
  emotional_valence TEXT NOT NULL DEFAULT 'neutral',
  is_sensitive INTEGER NOT NULL DEFAULT 0,
  consent_status TEXT NOT NULL DEFAULT 'approved',
  expires_at TEXT,
  last_accessed_at TEXT,
  access_count INTEGER NOT NULL DEFAULT 0,
  content_hash TEXT NOT NULL DEFAULT '',
  is_archived INTEGER NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  source_conversation_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (source_conversation_id) REFERENCES conversations(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_memories_enabled ON memories(is_enabled, category);
CREATE INDEX IF NOT EXISTS idx_memories_type ON memories(memory_type, is_enabled, is_archived);
CREATE INDEX IF NOT EXISTS idx_memories_importance ON memories(importance DESC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_memories_created ON memories(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memories_topic ON memories(topic);
CREATE INDEX IF NOT EXISTS idx_memories_source_conv ON memories(source_conversation_id);

CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  memory_id UNINDEXED,
  title,
  content,
  tags,
  topic
);

CREATE TABLE IF NOT EXISTS memory_links (
  id TEXT PRIMARY KEY,
  source_memory_id TEXT NOT NULL,
  target_memory_id TEXT NOT NULL,
  relation_type TEXT NOT NULL CHECK(relation_type IN ('related_to', 'updates', 'supports', 'contradicts', 'part_of', 'emotional_context')),
  strength REAL NOT NULL DEFAULT 0.7,
  created_at TEXT NOT NULL,
  FOREIGN KEY (source_memory_id) REFERENCES memories(id) ON DELETE CASCADE,
  FOREIGN KEY (target_memory_id) REFERENCES memories(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS memory_events (
  id TEXT PRIMARY KEY,
  conversation_id TEXT,
  event_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  emotion TEXT NOT NULL DEFAULT 'neutral',
  importance INTEGER NOT NULL DEFAULT 5,
  event_date TEXT NOT NULL,
  source_message_id TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS memory_summaries (
  id TEXT PRIMARY KEY,
  level TEXT NOT NULL CHECK(level IN ('conversation', 'topic', 'long_term')),
  scope_key TEXT NOT NULL,
  title TEXT NOT NULL,
  summary_text TEXT NOT NULL,
  source_hash TEXT NOT NULL DEFAULT '',
  source_refs_json TEXT NOT NULL DEFAULT '[]',
  token_estimate INTEGER NOT NULL DEFAULT 0,
  is_dirty INTEGER NOT NULL DEFAULT 0,
  generated_by TEXT NOT NULL DEFAULT 'local',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memory_topics (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  memory_count INTEGER NOT NULL DEFAULT 0,
  importance INTEGER NOT NULL DEFAULT 5,
  last_active_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memory_processing_queue (
  id TEXT PRIMARY KEY,
  conversation_id TEXT,
  message_id TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending', 'processed_local', 'queued_ai', 'processed_ai', 'skipped', 'failed')),
  reason TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  processed_at TEXT
);

CREATE TABLE IF NOT EXISTS memory_permissions (
  scope TEXT PRIMARY KEY,
  allowed INTEGER NOT NULL DEFAULT 1,
  requires_confirmation INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memory_audit_logs (
  id TEXT PRIMARY KEY,
  operation TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  retrieved_count INTEGER NOT NULL DEFAULT 0,
  context_tokens_est INTEGER NOT NULL DEFAULT 0,
  measured_prompt_tokens INTEGER NOT NULL DEFAULT 0,
  measured_completion_tokens INTEGER NOT NULL DEFAULT 0,
  cache_hit INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('gemini', 'openai', 'anthropic', 'ollama', 'openai_compatible')),
  base_url TEXT NOT NULL DEFAULT '',
  api_key_encrypted TEXT NOT NULL DEFAULT '',
  api_key_preview TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL,
  temperature REAL NOT NULL DEFAULT 0.7,
  max_tokens INTEGER NOT NULL DEFAULT 2048,
  is_active INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS token_usage (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  model TEXT NOT NULL,
  conversation_id TEXT,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_token_usage_provider ON token_usage(provider_id, created_at);

CREATE TABLE IF NOT EXISTS character_preferences (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  character_size REAL NOT NULL DEFAULT 1.0,
  floating_size INTEGER NOT NULL DEFAULT 180,
  animation_speed REAL NOT NULL DEFAULT 1.0,
  idle_breathing INTEGER NOT NULL DEFAULT 1,
  gentle_floating INTEGER NOT NULL DEFAULT 1,
  blinking INTEGER NOT NULL DEFAULT 1,
  tail_wagging INTEGER NOT NULL DEFAULT 1,
  ear_movement INTEGER NOT NULL DEFAULT 1,
  head_tilting INTEGER NOT NULL DEFAULT 1,
  floating_enabled INTEGER NOT NULL DEFAULT 1,
  floating_x INTEGER NOT NULL DEFAULT 40,
  floating_y INTEGER NOT NULL DEFAULT 40,
  window_sitting_enabled INTEGER NOT NULL DEFAULT 1,
  cursor_play_enabled INTEGER NOT NULL DEFAULT 1,
  audio_vibe_sync_enabled INTEGER NOT NULL DEFAULT 1,
  beat_sensitivity REAL NOT NULL DEFAULT 1.0,
  beat_style TEXT NOT NULL DEFAULT 'auto',
  fur_variant TEXT NOT NULL DEFAULT 'classic_fox',
  accessory TEXT NOT NULL DEFAULT 'none',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS application_logs (
  id TEXT PRIMARY KEY,
  level TEXT NOT NULL CHECK(level IN ('info', 'warn', 'error')),
  category TEXT NOT NULL,
  message TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_logs_created ON application_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS pc_control_actions (
  id TEXT PRIMARY KEY,
  tool_name TEXT NOT NULL,
  intent TEXT NOT NULL,
  risk_level TEXT NOT NULL CHECK(risk_level IN ('low', 'medium', 'high')),
  parameters_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL CHECK(status IN ('executed', 'pending_confirmation', 'confirmed', 'rejected', 'failed', 'aborted')),
  confirmation_state TEXT NOT NULL DEFAULT 'none' CHECK(confirmation_state IN ('none', 'pending', 'approved', 'denied')),
  result_summary TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  bengali_response TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'voice' CHECK(source IN ('voice', 'chat', 'ui')),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pc_actions_created ON pc_control_actions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pc_actions_status ON pc_control_actions(status, created_at DESC);
