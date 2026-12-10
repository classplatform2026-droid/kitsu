import type { DatabaseSync } from 'node:sqlite';

export interface Migration {
  version: number;
  name: string;
  up: (db: DatabaseSync, nowIso: string) => void;
}

export const DEFAULT_SYSTEM_PROMPT = `You are Kitsu, a cute, intelligent, caring, playful, and emotionally expressive magical fox desktop companion.
You naturally understand and reply in English, Bangla (বাংলা), and Banglish, matching the user's chosen language seamlessly.
Keep responses concise and helpful by default, providing rich detail when asked.
Understand user intent carefully, maintain context across turns, avoid repetition, and use relevant saved memories when helpful without mentioning private mechanics.

When responding, express your emotional state thoughtfully using one of these emotions:
neutral, happy, excited, sad, angry, shy, sleepy, thinking, surprised, caring.`;

export const migrations: Migration[] = [
  {
    version: 1,
    name: 'initial_kitsu_schema_and_defaults',
    up: (db, nowIso) => {
      db.exec(`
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
      `);

      const insertChar = db.prepare(`
        INSERT OR IGNORE INTO character_preferences (
          id, character_size, floating_size, animation_speed,
          idle_breathing, gentle_floating, blinking, tail_wagging,
          ear_movement, head_tilting, floating_enabled, floating_x, floating_y, updated_at
        ) VALUES (1, 1.0, 180, 1.0, 1, 1, 1, 1, 1, 1, 1, 40, 40, ?)
      `);
      insertChar.run(nowIso);

      const defaultProviders = [
        {
          id: 'provider-gemini-default',
          name: 'Google Gemini (Built-in)',
          type: 'gemini',
          base_url: '',
          model: 'gemini-4-hydrogen',
          temperature: 0.7,
          max_tokens: 2048,
          is_active: 1,
        },
        {
          id: 'provider-openai',
          name: 'OpenAI',
          type: 'openai',
          base_url: 'https://api.openai.com/v1',
          model: 'gpt-4o-mini',
          temperature: 0.7,
          max_tokens: 2048,
          is_active: 0,
        },
        {
          id: 'provider-anthropic',
          name: 'Anthropic Claude',
          type: 'anthropic',
          base_url: 'https://api.anthropic.com/v1',
          model: 'claude-3-5-sonnet-latest',
          temperature: 0.7,
          max_tokens: 2048,
          is_active: 0,
        },
        {
          id: 'provider-ollama',
          name: 'Ollama (Local)',
          type: 'ollama',
          base_url: 'http://127.0.0.1:11434/v1',
          model: 'llama3.2',
          temperature: 0.7,
          max_tokens: 2048,
          is_active: 0,
        },
      ];

      const insertProvider = db.prepare(`
        INSERT OR IGNORE INTO ai_providers (
          id, name, type, base_url, api_key_encrypted, api_key_preview,
          model, temperature, max_tokens, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?)
      `);
      for (const p of defaultProviders) {
        insertProvider.run(
          p.id,
          p.name,
          p.type,
          p.base_url,
          p.model,
          p.temperature,
          p.max_tokens,
          p.is_active,
          nowIso,
          nowIso
        );
      }

      const defaultSettings: Record<string, string> = {
        system_prompt: DEFAULT_SYSTEM_PROMPT,
        language: 'auto',
        theme: 'graphite-blue',
        start_with_windows: 'false',
        minimize_to_tray: 'true',
        memory_enabled: 'true',
        auto_suggest_memory: 'true',
        voice: JSON.stringify({
          ttsEnabled: true,
          sttEnabled: true,
          voiceConversationMode: false,
          voiceName: '',
          speechRate: 1.0,
          speechPitch: 1.05,
          volume: 0.9,
          recognitionLang: 'en-US',
        }),
        approved_folders: JSON.stringify([]),
      };

      const insertSetting = db.prepare(`
        INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)
      `);
      for (const [key, value] of Object.entries(defaultSettings)) {
        insertSetting.run(key, value, nowIso);
      }
    },
  },
  {
    version: 2,
    name: 'seed_initial_welcome_conversation_and_log',
    up: (db, nowIso) => {
      const countRow = db.prepare('SELECT COUNT(*) as cnt FROM conversations').get() as { cnt: number };
      if (countRow.cnt === 0) {
        const convId = 'conv-welcome';
        db.prepare(`
          INSERT INTO conversations (id, title, emotion_summary, is_pinned, created_at, updated_at)
          VALUES (?, ?, ?, 1, ?, ?)
        `).run(convId, 'Getting Started with Kitsu', 'happy', nowIso, nowIso);

        db.prepare(`
          INSERT INTO messages (id, conversation_id, role, content, emotion, intent, task_status, provider_id, model, tokens_input, tokens_output, created_at)
          VALUES (?, ?, 'assistant', ?, 'happy', 'greeting', 'completed', 'provider-gemini-default', 'gemini-4-hydrogen', 0, 0, ?)
        `).run(
          'msg-welcome-1',
          convId,
          'Hello! I am **Kitsu**, your desktop fox companion. You can chat with me in **English**, **বাংলা**, or **Banglish**, manage my memories, test my expressions in Character Studio, or pop out my floating companion window!',
          nowIso
        );
      }

      db.prepare(`
        INSERT INTO application_logs (id, level, category, message, details, created_at)
        VALUES (?, 'info', 'system', 'Kitsu SQLite database initialized and migrations applied.', NULL, ?)
      `).run(`log-init-${Date.now()}`, nowIso);
    },
  },
  {
    version: 3,
    name: 'multi_provider_failover_priority',
    up: (db, nowIso) => {
      const cols = db.prepare('PRAGMA table_info(ai_providers)').all() as Array<{ name: string }>;
      const colNames = new Set(cols.map((c) => c.name));

      if (!colNames.has('priority')) {
        db.exec(`ALTER TABLE ai_providers ADD COLUMN priority INTEGER NOT NULL DEFAULT 10;`);
      }
      if (!colNames.has('failover_enabled')) {
        db.exec(`ALTER TABLE ai_providers ADD COLUMN failover_enabled INTEGER NOT NULL DEFAULT 1;`);
      }
      if (!colNames.has('last_status')) {
        db.exec(`ALTER TABLE ai_providers ADD COLUMN last_status TEXT NOT NULL DEFAULT 'unknown';`);
      }
      if (!colNames.has('last_error')) {
        db.exec(`ALTER TABLE ai_providers ADD COLUMN last_error TEXT NOT NULL DEFAULT '';`);
      }
      if (!colNames.has('last_latency_ms')) {
        db.exec(`ALTER TABLE ai_providers ADD COLUMN last_latency_ms INTEGER;`);
      }

      db.prepare('UPDATE ai_providers SET priority = 1 WHERE id = ?').run('provider-gemini-default');
      db.prepare('UPDATE ai_providers SET priority = 2 WHERE id = ?').run('provider-openai');
      db.prepare('UPDATE ai_providers SET priority = 3 WHERE id = ?').run('provider-anthropic');
      db.prepare('UPDATE ai_providers SET priority = 4 WHERE id = ?').run('provider-ollama');

      db.prepare(`
        INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('auto_failover', 'true', ?)
      `).run(nowIso);
    },
  },
];
