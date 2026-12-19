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
  {
    version: 12,
    name: 'universal_mcp_platform',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS mcp_users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL DEFAULT '',
          password_hash TEXT NOT NULL DEFAULT '',
          is_guest INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS mcp_user_sessions (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES mcp_users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_mcp_sessions_user ON mcp_user_sessions(user_id, expires_at);

        CREATE TABLE IF NOT EXISTS mcp_servers (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          slug TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          url TEXT NOT NULL,
          source_type TEXT NOT NULL DEFAULT 'custom' CHECK(source_type IN ('official', 'community', 'custom')),
          transport_type TEXT NOT NULL DEFAULT 'auto' CHECK(transport_type IN ('auto', 'streamable_http', 'sse')),
          auth_type TEXT NOT NULL DEFAULT 'none' CHECK(auth_type IN ('none', 'oauth2_pkce', 'bearer_token', 'custom_headers')),
          status TEXT NOT NULL DEFAULT 'disconnected' CHECK(status IN ('disconnected', 'connecting', 'connected', 'pending_oauth', 'error')),
          enabled INTEGER NOT NULL DEFAULT 1,
          registry_server_name TEXT NOT NULL DEFAULT '',
          registry_version TEXT NOT NULL DEFAULT '',
          website_url TEXT NOT NULL DEFAULT '',
          repository_url TEXT NOT NULL DEFAULT '',
          server_title TEXT NOT NULL DEFAULT '',
          server_version TEXT NOT NULL DEFAULT '',
          capabilities_json TEXT NOT NULL DEFAULT '{}',
          oauth_client_id TEXT NOT NULL DEFAULT '',
          oauth_authorize_url TEXT NOT NULL DEFAULT '',
          oauth_token_url TEXT NOT NULL DEFAULT '',
          oauth_scopes TEXT NOT NULL DEFAULT '',
          last_error TEXT NOT NULL DEFAULT '',
          last_latency_ms INTEGER,
          last_connected_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES mcp_users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_mcp_servers_user ON mcp_servers(user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS mcp_credentials (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          server_id TEXT NOT NULL,
          access_token_encrypted TEXT NOT NULL DEFAULT '',
          refresh_token_encrypted TEXT NOT NULL DEFAULT '',
          bearer_token_encrypted TEXT NOT NULL DEFAULT '',
          custom_headers_encrypted TEXT NOT NULL DEFAULT '',
          client_secret_encrypted TEXT NOT NULL DEFAULT '',
          client_info_encrypted TEXT NOT NULL DEFAULT '',
          discovery_state_encrypted TEXT NOT NULL DEFAULT '',
          code_verifier_encrypted TEXT NOT NULL DEFAULT '',
          token_type TEXT NOT NULL DEFAULT 'Bearer',
          scope TEXT NOT NULL DEFAULT '',
          issuer TEXT NOT NULL DEFAULT '',
          expires_at TEXT,
          updated_at TEXT NOT NULL,
          UNIQUE(user_id, server_id),
          FOREIGN KEY (user_id) REFERENCES mcp_users(id) ON DELETE CASCADE,
          FOREIGN KEY (server_id) REFERENCES mcp_servers(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS mcp_tools (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          server_id TEXT NOT NULL,
          tool_name TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          input_schema_json TEXT NOT NULL DEFAULT '{}',
          annotations_json TEXT NOT NULL DEFAULT '{}',
          permission TEXT NOT NULL DEFAULT 'ask' CHECK(permission IN ('allow', 'ask', 'deny')),
          is_sensitive INTEGER NOT NULL DEFAULT 0,
          enabled INTEGER NOT NULL DEFAULT 1,
          last_called_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(user_id, server_id, tool_name),
          FOREIGN KEY (user_id) REFERENCES mcp_users(id) ON DELETE CASCADE,
          FOREIGN KEY (server_id) REFERENCES mcp_servers(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_mcp_tools_user_server ON mcp_tools(user_id, server_id, enabled);

        CREATE TABLE IF NOT EXISTS mcp_execution_logs (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          server_id TEXT,
          server_name TEXT NOT NULL DEFAULT '',
          tool_name TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('success', 'error', 'denied', 'pending_confirmation', 'approved', 'rejected')),
          confirmation_state TEXT NOT NULL DEFAULT 'none' CHECK(confirmation_state IN ('none', 'pending', 'approved', 'denied')),
          arguments_summary TEXT NOT NULL DEFAULT '{}',
          result_summary TEXT NOT NULL DEFAULT '',
          error_message TEXT NOT NULL DEFAULT '',
          duration_ms INTEGER NOT NULL DEFAULT 0,
          source TEXT NOT NULL DEFAULT 'ai_agent' CHECK(source IN ('ai_agent', 'manual_test', 'ui')),
          conversation_id TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES mcp_users(id) ON DELETE CASCADE,
          FOREIGN KEY (server_id) REFERENCES mcp_servers(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS idx_mcp_logs_user_created ON mcp_execution_logs(user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS mcp_pending_confirmations (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          server_id TEXT NOT NULL,
          tool_id TEXT NOT NULL,
          tool_name TEXT NOT NULL,
          server_name TEXT NOT NULL,
          arguments_json TEXT NOT NULL DEFAULT '{}',
          reason TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'expired')),
          conversation_id TEXT,
          result_json TEXT,
          created_at TEXT NOT NULL,
          resolved_at TEXT,
          FOREIGN KEY (user_id) REFERENCES mcp_users(id) ON DELETE CASCADE,
          FOREIGN KEY (server_id) REFERENCES mcp_servers(id) ON DELETE CASCADE,
          FOREIGN KEY (tool_id) REFERENCES mcp_tools(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_mcp_confirm_user_status ON mcp_pending_confirmations(user_id, status, created_at DESC);
      `);
    },
  },
  {
    version: 13,
    name: 'mcp_oauth_persistent_states',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS mcp_oauth_states (
          state TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          server_id TEXT NOT NULL,
          nonce_hash TEXT NOT NULL,
          redirect_uri TEXT NOT NULL,
          mode TEXT NOT NULL CHECK(mode IN ('sdk', 'manual')),
          expires_at INTEGER NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_mcp_oauth_states_expires ON mcp_oauth_states(expires_at);
      `);
    },
  },
  {
    version: 14,
    name: 'smart_scheduled_automations_and_task_confirmation',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS tasks_v14 (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          due_at TEXT,
          done INTEGER NOT NULL DEFAULT 0,
          priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal', 'high')),
          ai_action_status TEXT NOT NULL DEFAULT 'none' CHECK(ai_action_status IN ('none', 'scheduled', 'running', 'completed', 'failed', 'pending_confirmation')),
          ai_result TEXT NOT NULL DEFAULT '',
          executed_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        INSERT INTO tasks_v14 (
          id, title, note, due_at, done, priority, ai_action_status, ai_result, executed_at, created_at, updated_at
        )
        SELECT
          id, title, note, due_at, done, priority, ai_action_status, ai_result, executed_at, created_at, updated_at
        FROM tasks;

        DROP TABLE tasks;
        ALTER TABLE tasks_v14 RENAME TO tasks;
        CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(done, ai_action_status, due_at);
        CREATE INDEX IF NOT EXISTS idx_tasks_created ON tasks(created_at DESC);

        CREATE TABLE IF NOT EXISTS scheduled_automations (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL DEFAULT 'default',
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          action_type TEXT NOT NULL CHECK(action_type IN ('morning_briefing', 'ai_prompt', 'pc_command', 'mcp_workflow', 'wellbeing_reminder', 'vault_scan')),
          frequency TEXT NOT NULL CHECK(frequency IN ('once', 'daily', 'weekly', 'interval', 'startup')),
          time_of_day TEXT NOT NULL DEFAULT '08:00',
          days_of_week_json TEXT NOT NULL DEFAULT '[]',
          interval_minutes INTEGER NOT NULL DEFAULT 60,
          timezone TEXT NOT NULL DEFAULT 'UTC',
          utc_offset_minutes INTEGER NOT NULL DEFAULT 0,
          payload_json TEXT NOT NULL DEFAULT '{}',
          delivery_mode TEXT NOT NULL DEFAULT 'all' CHECK(delivery_mode IN ('chat', 'notification', 'voice', 'all')),
          quiet_hours_start TEXT NOT NULL DEFAULT '',
          quiet_hours_end TEXT NOT NULL DEFAULT '',
          enabled INTEGER NOT NULL DEFAULT 1,
          next_run_at TEXT,
          last_run_at TEXT,
          last_status TEXT NOT NULL DEFAULT 'idle' CHECK(last_status IN ('idle', 'running', 'success', 'failed', 'skipped', 'pending_approval', 'quiet_deferred')),
          last_result TEXT NOT NULL DEFAULT '',
          last_error TEXT NOT NULL DEFAULT '',
          missed_count INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_schedules_due ON scheduled_automations(enabled, next_run_at);
        CREATE INDEX IF NOT EXISTS idx_schedules_user ON scheduled_automations(user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS schedule_runs (
          id TEXT PRIMARY KEY,
          schedule_id TEXT NOT NULL,
          user_id TEXT NOT NULL DEFAULT 'default',
          status TEXT NOT NULL CHECK(status IN ('success', 'failed', 'skipped', 'pending_approval', 'quiet_deferred')),
          trigger_source TEXT NOT NULL DEFAULT 'auto' CHECK(trigger_source IN ('auto', 'manual', 'catchup', 'startup')),
          summary TEXT NOT NULL DEFAULT '',
          output_text TEXT NOT NULL DEFAULT '',
          error_message TEXT NOT NULL DEFAULT '',
          confirmation_payload_json TEXT NOT NULL DEFAULT '',
          conversation_id TEXT,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          executed_at TEXT NOT NULL,
          resolved_at TEXT,
          FOREIGN KEY (schedule_id) REFERENCES scheduled_automations(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_schedule_runs_sched ON schedule_runs(schedule_id, executed_at DESC);
        CREATE INDEX IF NOT EXISTS idx_schedule_runs_status ON schedule_runs(user_id, status, executed_at DESC);
      `);
    },
  },
  {
    version: 15,
    name: 'character_look_variants_and_accessories',
    up: (db) => {
      const cols = db.prepare('PRAGMA table_info(character_preferences)').all() as Array<{ name: string }>;
      const colNames = new Set(cols.map((c) => c.name));
      if (!colNames.has('fur_variant')) {
        db.exec("ALTER TABLE character_preferences ADD COLUMN fur_variant TEXT NOT NULL DEFAULT 'classic_fox';");
      }
      if (!colNames.has('accessory')) {
        db.exec("ALTER TABLE character_preferences ADD COLUMN accessory TEXT NOT NULL DEFAULT 'none';");
      }
    },
  },
  {
    version: 16,
    name: 'beat_sync_presets_and_sensitivity',
    up: (db) => {
      const cols = db.prepare('PRAGMA table_info(character_preferences)').all() as Array<{ name: string }>;
      const colNames = new Set(cols.map((c) => c.name));
      if (!colNames.has('beat_sensitivity')) {
        db.exec('ALTER TABLE character_preferences ADD COLUMN beat_sensitivity REAL NOT NULL DEFAULT 1.0;');
      }
      if (!colNames.has('beat_style')) {
        db.exec("ALTER TABLE character_preferences ADD COLUMN beat_style TEXT NOT NULL DEFAULT 'auto';");
      }
    },
  },
  {
    version: 17,
    name: 'autonomous_agent_runs_and_steps',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS agent_runs (
          id TEXT PRIMARY KEY,
          goal TEXT NOT NULL,
          title TEXT NOT NULL,
          plan_summary TEXT NOT NULL DEFAULT '',
          approval_mode TEXT NOT NULL DEFAULT 'balanced' CHECK(approval_mode IN ('balanced', 'step_by_step')),
          status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned', 'running', 'awaiting_approval', 'completed', 'failed', 'aborted')),
          planner_source TEXT NOT NULL DEFAULT 'deterministic' CHECK(planner_source IN ('ai', 'deterministic')),
          final_summary TEXT NOT NULL DEFAULT '',
          error_message TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          completed_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_agent_runs_created ON agent_runs(created_at DESC);

        CREATE TABLE IF NOT EXISTS agent_steps (
          id TEXT PRIMARY KEY,
          run_id TEXT NOT NULL,
          step_index INTEGER NOT NULL,
          title TEXT NOT NULL,
          rationale TEXT NOT NULL DEFAULT '',
          action_type TEXT NOT NULL,
          params_json TEXT NOT NULL DEFAULT '{}',
          risk_level TEXT NOT NULL DEFAULT 'low' CHECK(risk_level IN ('low', 'medium', 'high')),
          status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'awaiting_approval', 'running', 'completed', 'skipped', 'failed')),
          preview_text TEXT NOT NULL DEFAULT '',
          output_summary TEXT NOT NULL DEFAULT '',
          output_data_json TEXT NOT NULL DEFAULT '',
          error_message TEXT NOT NULL DEFAULT '',
          started_at TEXT,
          completed_at TEXT,
          FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_agent_steps_run ON agent_steps(run_id, step_index ASC);
      `);
    },
  },
  {
    version: 18,
    name: 'local_document_pdf_brain',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS knowledge_documents (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          file_name TEXT NOT NULL,
          file_type TEXT NOT NULL CHECK(file_type IN ('pdf', 'docx', 'markdown', 'text', 'code', 'csv', 'json')),
          source_type TEXT NOT NULL DEFAULT 'upload' CHECK(source_type IN ('upload', 'paste', 'local_folder')),
          source_path TEXT NOT NULL DEFAULT '',
          file_size_bytes INTEGER NOT NULL DEFAULT 0,
          page_count INTEGER NOT NULL DEFAULT 1,
          chunk_count INTEGER NOT NULL DEFAULT 0,
          word_count INTEGER NOT NULL DEFAULT 0,
          content_hash TEXT NOT NULL,
          preview_excerpt TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_kdocs_created ON knowledge_documents(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_kdocs_hash ON knowledge_documents(content_hash);

        CREATE TABLE IF NOT EXISTS knowledge_chunks (
          id TEXT PRIMARY KEY,
          document_id TEXT NOT NULL,
          chunk_index INTEGER NOT NULL,
          page_number INTEGER NOT NULL DEFAULT 1,
          content TEXT NOT NULL,
          word_count INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY (document_id) REFERENCES knowledge_documents(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_kchunks_doc ON knowledge_chunks(document_id, chunk_index ASC);

        CREATE TABLE IF NOT EXISTS knowledge_qa_history (
          id TEXT PRIMARY KEY,
          question TEXT NOT NULL,
          mode TEXT NOT NULL DEFAULT 'qa' CHECK(mode IN ('qa', 'summary', 'exam_questions', 'action_items')),
          scope_doc_ids_json TEXT NOT NULL DEFAULT '[]',
          answer TEXT NOT NULL,
          answer_source TEXT NOT NULL DEFAULT 'extractive' CHECK(answer_source IN ('ai', 'extractive')),
          citations_json TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_kqa_created ON knowledge_qa_history(created_at DESC);
      `);
    },
  },
];
