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
  {
    version: 4,
    name: 'gemini_only_auto_model',
    up: (db, nowIso) => {
      db.prepare("DELETE FROM ai_providers WHERE type != 'gemini'").run();
      db.prepare(
        "UPDATE ai_providers SET name = 'Built-in Server Key', model = 'auto', updated_at = ? WHERE id = 'provider-gemini-default'"
      ).run(nowIso);
      db.prepare(
        "UPDATE ai_providers SET model = 'auto', updated_at = ? WHERE type = 'gemini'"
      ).run(nowIso);
      db.prepare(`
        INSERT INTO settings (key, value, updated_at) VALUES ('auto_failover', 'true', ?)
        ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
      `).run(nowIso);
    },
  },
  {
    version: 5,
    name: 'unlimited_custom_voice_default',
    up: (db, nowIso) => {
      const row = db.prepare("SELECT value FROM settings WHERE key = 'voice'").get() as
        | { value: string }
        | undefined;
      if (row?.value) {
        try {
          const parsed = JSON.parse(row.value) as Record<string, unknown>;
          if (!parsed.voiceEngine || parsed.voiceEngine === 'kitsu_neural') {
            parsed.voiceEngine = 'kitsu_custom';
            db.prepare("UPDATE settings SET value = ?, updated_at = ? WHERE key = 'voice'").run(
              JSON.stringify(parsed),
              nowIso
            );
          }
        } catch {
          // ignore malformed voice JSON
        }
      }
    },
  },
  {
    version: 6,
    name: 'human_like_memory_system',
    up: (db, nowIso) => {
      const memCols = db.prepare('PRAGMA table_info(memories)').all() as Array<{ name: string }>;
      const memColNames = new Set(memCols.map((c) => c.name));

      const addCol = (col: string, defSql: string) => {
        if (!memColNames.has(col)) {
          db.exec(`ALTER TABLE memories ADD COLUMN ${col} ${defSql};`);
        }
      };

      addCol('memory_type', "TEXT NOT NULL DEFAULT 'long_term'");
      addCol('importance', 'INTEGER NOT NULL DEFAULT 5');
      addCol('confidence', 'REAL NOT NULL DEFAULT 0.85');
      addCol('topic', "TEXT NOT NULL DEFAULT 'general'");
      addCol('emotional_valence', "TEXT NOT NULL DEFAULT 'neutral'");
      addCol('is_sensitive', 'INTEGER NOT NULL DEFAULT 0');
      addCol('consent_status', "TEXT NOT NULL DEFAULT 'approved'");
      addCol('expires_at', 'TEXT');
      addCol('last_accessed_at', 'TEXT');
      addCol('access_count', 'INTEGER NOT NULL DEFAULT 0');
      addCol('content_hash', "TEXT NOT NULL DEFAULT ''");
      addCol('is_archived', 'INTEGER NOT NULL DEFAULT 0');

      db.exec(`
        UPDATE memories
        SET memory_type = CASE category
          WHEN 'user_preferences' THEN 'personal'
          WHEN 'important_instructions' THEN 'long_term'
          WHEN 'ongoing_projects' THEN 'long_term'
          WHEN 'conversation_facts' THEN 'episodic'
          ELSE 'long_term'
        END
        WHERE memory_type = 'long_term';

        CREATE INDEX IF NOT EXISTS idx_memories_type ON memories(memory_type, is_enabled, is_archived);
        CREATE INDEX IF NOT EXISTS idx_memories_importance ON memories(importance DESC, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_memories_created ON memories(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_memories_topic ON memories(topic);
        CREATE INDEX IF NOT EXISTS idx_memories_source_conv ON memories(source_conversation_id);
        CREATE INDEX IF NOT EXISTS idx_memories_hash ON memories(content_hash);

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
        CREATE INDEX IF NOT EXISTS idx_memory_links_src ON memory_links(source_memory_id);
        CREATE INDEX IF NOT EXISTS idx_memory_links_tgt ON memory_links(target_memory_id);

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
        CREATE INDEX IF NOT EXISTS idx_memory_events_conv ON memory_events(conversation_id, event_date DESC);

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
        CREATE UNIQUE INDEX IF NOT EXISTS idx_memory_summaries_unique ON memory_summaries(level, scope_key);
        CREATE INDEX IF NOT EXISTS idx_memory_summaries_level ON memory_summaries(level, updated_at DESC);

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
        CREATE INDEX IF NOT EXISTS idx_memory_topics_slug ON memory_topics(slug);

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
        CREATE INDEX IF NOT EXISTS idx_memory_queue_status ON memory_processing_queue(status, created_at);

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
        CREATE INDEX IF NOT EXISTS idx_memory_audit_created ON memory_audit_logs(created_at DESC, operation);
      `);

      const defaultPermissions = [
        { scope: 'working', allowed: 1, requiresConfirmation: 0 },
        { scope: 'episodic', allowed: 1, requiresConfirmation: 0 },
        { scope: 'personal', allowed: 1, requiresConfirmation: 0 },
        { scope: 'emotional', allowed: 1, requiresConfirmation: 0 },
        { scope: 'associative', allowed: 1, requiresConfirmation: 0 },
        { scope: 'long_term', allowed: 1, requiresConfirmation: 0 },
        { scope: 'sensitive_pii', allowed: 0, requiresConfirmation: 1 },
      ];
      const insertPerm = db.prepare(`
        INSERT OR IGNORE INTO memory_permissions (scope, allowed, requires_confirmation, updated_at)
        VALUES (?, ?, ?, ?)
      `);
      for (const p of defaultPermissions) {
        insertPerm.run(p.scope, p.allowed, p.requiresConfirmation, nowIso);
      }

      db.prepare(`
        INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('memory_context_budget', '240', ?)
      `).run(nowIso);

      // Backfill existing memories into FTS5 index
      db.exec('DELETE FROM memories_fts;');
      const existingMemories = db
        .prepare('SELECT id, title, content, tags, topic FROM memories')
        .all() as Array<{ id: string; title: string; content: string; tags: string; topic: string }>;
      const insertFts = db.prepare(
        'INSERT INTO memories_fts (memory_id, title, content, tags, topic) VALUES (?, ?, ?, ?, ?)'
      );
      for (const m of existingMemories) {
        insertFts.run(m.id, m.title, m.content, m.tags, m.topic || 'general');
      }
    },
  },
  {
    version: 7,
    name: 'pc_control_actions_and_settings',
    up: (db, nowIso) => {
      db.exec(`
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
      `);

      db.prepare(`
        INSERT OR IGNORE INTO settings (key, value, updated_at)
        VALUES ('pc_control', ?, ?)
      `).run(
        JSON.stringify({
          enabled: true,
          wakeWordEnabled: false,
          wakeWord: 'kitsu',
          allowScreenVisionUpload: false,
          logRetentionDays: 30,
        }),
        nowIso
      );
    },
  },
  {
    version: 8,
    name: 'quick_actions_tasks_and_notes',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS tasks (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          due_at TEXT,
          done INTEGER NOT NULL DEFAULT 0,
          priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal', 'high')),
          ai_action_status TEXT NOT NULL DEFAULT 'none' CHECK(ai_action_status IN ('none', 'scheduled', 'running', 'completed', 'failed')),
          ai_result TEXT NOT NULL DEFAULT '',
          executed_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(done, ai_action_status, due_at);
        CREATE INDEX IF NOT EXISTS idx_tasks_created ON tasks(created_at DESC);

        CREATE TABLE IF NOT EXISTS sticky_notes (
          id TEXT PRIMARY KEY,
          content TEXT NOT NULL,
          pinned INTEGER NOT NULL DEFAULT 0,
          color TEXT NOT NULL DEFAULT 'blue',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sticky_notes_pinned ON sticky_notes(pinned DESC, updated_at DESC);
      `);
    },
  },
  {
    version: 9,
    name: 'desk_fox_preferences',
    up: (db) => {
      const cols = db.prepare('PRAGMA table_info(character_preferences)').all() as Array<{ name: string }>;
      const colNames = new Set(cols.map((c) => c.name));
      if (!colNames.has('window_sitting_enabled')) {
        db.exec('ALTER TABLE character_preferences ADD COLUMN window_sitting_enabled INTEGER NOT NULL DEFAULT 1;');
      }
      if (!colNames.has('cursor_play_enabled')) {
        db.exec('ALTER TABLE character_preferences ADD COLUMN cursor_play_enabled INTEGER NOT NULL DEFAULT 1;');
      }
    },
  },
  {
    version: 10,
    name: 'audio_vibe_sync_preference',
    up: (db) => {
      const cols = db.prepare('PRAGMA table_info(character_preferences)').all() as Array<{ name: string }>;
      const colNames = new Set(cols.map((c) => c.name));
      if (!colNames.has('audio_vibe_sync_enabled')) {
        db.exec('ALTER TABLE character_preferences ADD COLUMN audio_vibe_sync_enabled INTEGER NOT NULL DEFAULT 1;');
      }
    },
  },
  {
    version: 11,
    name: 'smart_screenshot_receipt_vault',
    up: (db, nowIso) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS vault_items (
          id TEXT PRIMARY KEY,
          file_path TEXT NOT NULL UNIQUE,
          file_name TEXT NOT NULL,
          source_folder TEXT NOT NULL DEFAULT 'Screenshots',
          category TEXT NOT NULL DEFAULT 'screenshot' CHECK(category IN ('screenshot', 'receipt', 'routine', 'document', 'note', 'other')),
          title TEXT NOT NULL,
          summary TEXT NOT NULL DEFAULT '',
          extracted_text TEXT NOT NULL DEFAULT '',
          tags_json TEXT NOT NULL DEFAULT '[]',
          merchant_or_entity TEXT NOT NULL DEFAULT '',
          amount_text TEXT NOT NULL DEFAULT '',
          document_date TEXT,
          file_hash TEXT NOT NULL DEFAULT '',
          mime_type TEXT NOT NULL DEFAULT 'image/png',
          width INTEGER NOT NULL DEFAULT 0,
          height INTEGER NOT NULL DEFAULT 0,
          size_bytes INTEGER NOT NULL DEFAULT 0,
          captured_at TEXT NOT NULL,
          tagged_by TEXT NOT NULL DEFAULT 'local' CHECK(tagged_by IN ('local', 'ocr', 'gemini_vision', 'manual')),
          is_pinned INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_vault_items_category ON vault_items(category, captured_at DESC);
        CREATE INDEX IF NOT EXISTS idx_vault_items_captured ON vault_items(is_pinned DESC, captured_at DESC);
        CREATE INDEX IF NOT EXISTS idx_vault_items_tagged_by ON vault_items(tagged_by, captured_at DESC);

        CREATE VIRTUAL TABLE IF NOT EXISTS vault_items_fts USING fts5(
          vault_id UNINDEXED,
          title,
          summary,
          extracted_text,
          tags_text,
          merchant_or_entity,
          file_name,
          category
        );
      `);

      db.prepare(`
        INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('vault_auto_scan_enabled', 'true', ?)
      `).run(nowIso);
      db.prepare(`
        INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('vault_ai_tagging_enabled', 'true', ?)
      `).run(nowIso);
    },
  },
];

