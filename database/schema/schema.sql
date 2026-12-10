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
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '',
  is_enabled INTEGER NOT NULL DEFAULT 1,
  source_conversation_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (source_conversation_id) REFERENCES conversations(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_memories_enabled ON memories(is_enabled, category);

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
