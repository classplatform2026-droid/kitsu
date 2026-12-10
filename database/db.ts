import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import { DEFAULT_SYSTEM_PROMPT, migrations } from './migrations/index.ts';
import type {
  AIProviderConfig,
  AppSettings,
  ApplicationLog,
  BackupEntry,
  CharacterPreferences,
  ChatMessage,
  Conversation,
  KitsuEmotion,
  MemoryCategory,
  MemoryItem,
  TokenUsageSummary,
} from '../src/types/kitsu.ts';

function resolveDataDir(): string {
  const configured = process.env.KITSU_DATA_DIR;
  if (configured && configured.trim().length > 0) {
    return path.resolve(process.cwd(), configured.trim());
  }
  return path.resolve(process.cwd(), 'data');
}

export const DATA_DIR = resolveDataDir();
export const DB_PATH = path.join(DATA_DIR, 'kitsu.db');
export const BACKUP_DIR = path.join(DATA_DIR, 'backups');

let dbInstance: DatabaseSync | null = null;

function getEncryptionKey(): Buffer {
  const envKey = process.env.KITSU_MASTER_KEY;
  if (envKey && envKey.trim().length >= 8) {
    return crypto.scryptSync(envKey.trim(), 'kitsu-desktop-salt-v1', 32);
  }
  const machineSeed = `${os.hostname()}::${os.userInfo().username}::${DATA_DIR}`;
  return crypto.scryptSync(machineSeed, 'kitsu-local-machine-salt', 32);
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) return '';
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string): string {
  if (!payload) return '';
  const parts = payload.split(':');
  if (parts.length !== 3) return '';
  try {
    const key = getEncryptionKey();
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const data = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>;
  const appliedSet = new Set(appliedRows.map((r) => r.version));

  for (const migration of migrations) {
    if (appliedSet.has(migration.version)) continue;
    const nowIso = new Date().toISOString();
    db.exec('BEGIN');
    try {
      migration.up(db, nowIso);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        nowIso
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  runMigrations(db);
  dbInstance = db;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore close errors during shutdown
    }
    dbInstance = null;
  }
}

export function addLog(
  level: 'info' | 'warn' | 'error',
  category: string,
  message: string,
  details?: string | null
): void {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO application_logs (id, level, category, message, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), level, category, message, details ?? null, new Date().toISOString());
  } catch {
    // avoid recursive error if logging fails
  }
}

export function getLogs(limit = 50): ApplicationLog[] {
  const db = getDb();
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 200);
  return db
    .prepare('SELECT id, level, category, message, details, created_at FROM application_logs ORDER BY created_at DESC LIMIT ?')
    .all(safeLimit) as unknown as ApplicationLog[];
}

// Conversations & Messages
export function listConversations(search?: string): Conversation[] {
  const db = getDb();
  const q = search?.trim() ? `%${search.trim()}%` : null;
  const rows = db
    .prepare(
      `
      SELECT
        c.id, c.title, c.emotion_summary, c.is_pinned, c.created_at, c.updated_at,
        (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
        (SELECT substr(m.content, 1, 120) FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message_preview
      FROM conversations c
      WHERE (? IS NULL OR c.title LIKE ? OR EXISTS (
        SELECT 1 FROM messages m2 WHERE m2.conversation_id = c.id AND m2.content LIKE ?
      ))
      ORDER BY c.is_pinned DESC, c.updated_at DESC
    `
    )
    .all(q, q, q) as unknown as Conversation[];
  return rows;
}

export function getConversation(id: string): Conversation | null {
  const db = getDb();
  const row = db
    .prepare('SELECT id, title, emotion_summary, is_pinned, created_at, updated_at FROM conversations WHERE id = ?')
    .get(id) as unknown as Conversation | undefined;
  return row ?? null;
}

export function createConversation(title?: string): Conversation {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const safeTitle = (title || 'New Conversation').trim().slice(0, 120);
  db.prepare(`
    INSERT INTO conversations (id, title, emotion_summary, is_pinned, created_at, updated_at)
    VALUES (?, ?, 'neutral', 0, ?, ?)
  `).run(id, safeTitle, now, now);
  return {
    id,
    title: safeTitle,
    emotion_summary: 'neutral',
    is_pinned: 0,
    message_count: 0,
    last_message_preview: '',
    created_at: now,
    updated_at: now,
  };
}

export function renameConversation(id: string, title: string): Conversation | null {
  const db = getDb();
  const now = new Date().toISOString();
  const safeTitle = title.trim().slice(0, 120);
  if (!safeTitle) return null;
  db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?').run(safeTitle, now, id);
  return getConversation(id);
}

export function deleteConversation(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export function clearConversationMessages(id: string): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(id);
  db.prepare('UPDATE conversations SET emotion_summary = ?, updated_at = ? WHERE id = ?').run('neutral', now, id);
}

export function listMessages(conversationId: string): ChatMessage[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT id, conversation_id, role, content, emotion, intent, task_status, provider_id, model, tokens_input, tokens_output, created_at
       FROM messages WHERE conversation_id = ? ORDER BY created_at ASC`
    )
    .all(conversationId) as unknown as ChatMessage[];
}

export function addMessage(params: {
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  emotion?: KitsuEmotion;
  intent?: string | null;
  taskStatus?: string | null;
  providerId?: string | null;
  model?: string | null;
  tokensInput?: number;
  tokensOutput?: number;
}): ChatMessage {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const emotion = params.emotion || 'neutral';
  db.prepare(`
    INSERT INTO messages (
      id, conversation_id, role, content, emotion, intent, task_status,
      provider_id, model, tokens_input, tokens_output, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.conversationId,
    params.role,
    params.content,
    emotion,
    params.intent ?? null,
    params.taskStatus ?? null,
    params.providerId ?? null,
    params.model ?? null,
    params.tokensInput ?? 0,
    params.tokensOutput ?? 0,
    now
  );

  db.prepare('UPDATE conversations SET emotion_summary = ?, updated_at = ? WHERE id = ?').run(
    emotion,
    now,
    params.conversationId
  );

  return {
    id,
    conversation_id: params.conversationId,
    role: params.role,
    content: params.content,
    emotion,
    intent: params.intent ?? null,
    task_status: params.taskStatus ?? null,
    provider_id: params.providerId ?? null,
    model: params.model ?? null,
    tokens_input: params.tokensInput ?? 0,
    tokens_output: params.tokensOutput ?? 0,
    created_at: now,
  };
}

export function deleteLastAssistantMessage(conversationId: string): void {
  const db = getDb();
  const last = db
    .prepare("SELECT id, role FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1")
    .get(conversationId) as { id: string; role: string } | undefined;
  if (last && last.role === 'assistant') {
    db.prepare('DELETE FROM messages WHERE id = ?').run(last.id);
  }
}

// Memories
export function listMemories(search?: string, category?: string): MemoryItem[] {
  const db = getDb();
  const q = search?.trim() ? `%${search.trim()}%` : null;
  const cat = category && category !== 'all' ? category : null;
  return db
    .prepare(
      `
      SELECT id, category, title, content, tags, is_enabled, source_conversation_id, created_at, updated_at
      FROM memories
      WHERE (? IS NULL OR category = ?)
        AND (? IS NULL OR title LIKE ? OR content LIKE ? OR tags LIKE ?)
      ORDER BY updated_at DESC
    `
    )
    .all(cat, cat, q, q, q, q) as unknown as MemoryItem[];
}

export function findRelevantMemories(queryText: string, limit = 5): MemoryItem[] {
  const db = getDb();
  const enabled = db
    .prepare(
      `SELECT id, category, title, content, tags, is_enabled, source_conversation_id, created_at, updated_at
       FROM memories WHERE is_enabled = 1 ORDER BY updated_at DESC`
    )
    .all() as unknown as MemoryItem[];

  if (enabled.length === 0) return [];
  const tokens = queryText
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{N}_-]/gu, ''))
    .filter((t) => t.length >= 2);

  const scored = enabled.map((item) => {
    const haystack = `${item.title} ${item.content} ${item.tags}`.toLowerCase();
    let score = item.category === 'important_instructions' ? 2 : 0;
    for (const tok of tokens) {
      if (haystack.includes(tok)) score += 3;
    }
    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored
    .filter((s) => s.score > 0 || s.item.category === 'important_instructions')
    .slice(0, limit)
    .map((s) => s.item);
}

export function createMemory(input: {
  category: MemoryCategory;
  title: string;
  content: string;
  tags?: string;
  isEnabled?: boolean;
  sourceConversationId?: string | null;
}): MemoryItem {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const isEnabled = input.isEnabled === false ? 0 : 1;
  db.prepare(`
    INSERT INTO memories (id, category, title, content, tags, is_enabled, source_conversation_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.category,
    input.title.trim().slice(0, 120),
    input.content.trim().slice(0, 2000),
    (input.tags || '').trim().slice(0, 200),
    isEnabled,
    input.sourceConversationId ?? null,
    now,
    now
  );
  return db
    .prepare('SELECT id, category, title, content, tags, is_enabled, source_conversation_id, created_at, updated_at FROM memories WHERE id = ?')
    .get(id) as unknown as MemoryItem;
}

export function updateMemory(
  id: string,
  updates: Partial<{ category: MemoryCategory; title: string; content: string; tags: string; is_enabled: number }>
): MemoryItem | null {
  const db = getDb();
  const existing = db
    .prepare('SELECT id, category, title, content, tags, is_enabled, source_conversation_id, created_at, updated_at FROM memories WHERE id = ?')
    .get(id) as unknown as MemoryItem | undefined;
  if (!existing) return null;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE memories SET category = ?, title = ?, content = ?, tags = ?, is_enabled = ?, updated_at = ? WHERE id = ?
  `).run(
    updates.category ?? existing.category,
    (updates.title ?? existing.title).trim().slice(0, 120),
    (updates.content ?? existing.content).trim().slice(0, 2000),
    (updates.tags ?? existing.tags).trim().slice(0, 200),
    updates.is_enabled ?? existing.is_enabled,
    now,
    id
  );
  return db
    .prepare('SELECT id, category, title, content, tags, is_enabled, source_conversation_id, created_at, updated_at FROM memories WHERE id = ?')
    .get(id) as unknown as MemoryItem;
}

export function deleteMemory(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM memories WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

// AI Providers
interface RawProviderRow {
  id: string;
  name: string;
  type: AIProviderConfig['type'];
  base_url: string;
  api_key_encrypted: string;
  api_key_preview: string;
  model: string;
  temperature: number;
  max_tokens: number;
  is_active: number;
  priority?: number;
  failover_enabled?: number;
  last_status?: string;
  last_error?: string;
  last_latency_ms?: number | null;
  created_at: string;
  updated_at: string;
}

function toSafeProvider(row: RawProviderRow): AIProviderConfig {
  const usesServerEnv = row.type === 'gemini';
  const hasServerKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
  const status =
    row.last_status === 'ok' || row.last_status === 'error' ? row.last_status : 'unknown';
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    base_url: row.base_url,
    api_key_preview: usesServerEnv ? (hasServerKey ? 'Server Secret Configured' : 'Server Secret Missing') : row.api_key_preview,
    has_api_key: usesServerEnv ? hasServerKey : Boolean(row.api_key_encrypted),
    uses_server_env: usesServerEnv,
    model: row.model,
    temperature: row.temperature,
    max_tokens: row.max_tokens,
    is_active: row.is_active,
    priority: typeof row.priority === 'number' ? row.priority : 10,
    failover_enabled: typeof row.failover_enabled === 'number' ? row.failover_enabled : 1,
    last_status: status,
    last_error: row.last_error || '',
    last_latency_ms: typeof row.last_latency_ms === 'number' ? row.last_latency_ms : null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function isProviderReadyForChain(row: RawProviderRow, decryptedApiKey: string): boolean {
  if (row.type === 'gemini') {
    return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
  }
  if (row.type === 'ollama') {
    return Boolean(row.base_url && row.base_url.trim().length > 0);
  }
  return Boolean(decryptedApiKey && decryptedApiKey.trim().length > 0);
}

export function listProviders(): AIProviderConfig[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM ai_providers ORDER BY is_active DESC, priority ASC, created_at ASC')
    .all() as unknown as RawProviderRow[];
  return rows.map(toSafeProvider);
}

export function getActiveProviderRaw(): { config: AIProviderConfig; decryptedApiKey: string } | null {
  const db = getDb();
  const row = (db.prepare('SELECT * FROM ai_providers WHERE is_active = 1 LIMIT 1').get() ??
    db.prepare('SELECT * FROM ai_providers ORDER BY priority ASC, created_at ASC LIMIT 1').get()) as unknown as RawProviderRow | undefined;
  if (!row) return null;
  return {
    config: toSafeProvider(row),
    decryptedApiKey: row.type === 'gemini' ? process.env.GEMINI_API_KEY || '' : decryptSecret(row.api_key_encrypted),
  };
}

export function getOrderedFailoverChain(includeBackups = true): Array<{ config: AIProviderConfig; decryptedApiKey: string }> {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM ai_providers ORDER BY is_active DESC, priority ASC, created_at ASC')
    .all() as unknown as RawProviderRow[];
  if (rows.length === 0) return [];

  const primary = rows.find((r) => r.is_active === 1) ?? rows[0];
  const chain: Array<{ config: AIProviderConfig; decryptedApiKey: string }> = [
    {
      config: toSafeProvider(primary),
      decryptedApiKey:
        primary.type === 'gemini' ? process.env.GEMINI_API_KEY || '' : decryptSecret(primary.api_key_encrypted),
    },
  ];

  if (!includeBackups) {
    return chain;
  }

  for (const row of rows) {
    if (row.id === primary.id) continue;
    if ((row.failover_enabled ?? 1) !== 1) continue;
    const key = row.type === 'gemini' ? process.env.GEMINI_API_KEY || '' : decryptSecret(row.api_key_encrypted);
    if (!isProviderReadyForChain(row, key)) continue;
    chain.push({
      config: toSafeProvider(row),
      decryptedApiKey: key,
    });
  }

  return chain;
}

export function getProviderRawById(id: string): { config: AIProviderConfig; decryptedApiKey: string } | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(id) as unknown as RawProviderRow | undefined;
  if (!row) return null;
  return {
    config: toSafeProvider(row),
    decryptedApiKey: row.type === 'gemini' ? process.env.GEMINI_API_KEY || '' : decryptSecret(row.api_key_encrypted),
  };
}

export function upsertProvider(input: {
  id?: string;
  name: string;
  type: AIProviderConfig['type'];
  base_url?: string;
  api_key?: string;
  model: string;
  temperature?: number;
  max_tokens?: number;
  is_active?: boolean;
  priority?: number;
  failover_enabled?: boolean;
}): AIProviderConfig {
  const db = getDb();
  const now = new Date().toISOString();
  const id = input.id || `provider-${crypto.randomUUID().slice(0, 8)}`;
  const existing = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(id) as unknown as RawProviderRow | undefined;

  let encryptedKey = existing?.api_key_encrypted || '';
  let preview = existing?.api_key_preview || '';
  if (input.type !== 'gemini' && typeof input.api_key === 'string' && input.api_key.trim().length > 0) {
    encryptedKey = encryptSecret(input.api_key.trim());
    preview = maskApiKey(input.api_key.trim());
  }

  if (input.is_active) {
    db.prepare('UPDATE ai_providers SET is_active = 0').run();
  }

  if (existing) {
    db.prepare(`
      UPDATE ai_providers
      SET name = ?, type = ?, base_url = ?, api_key_encrypted = ?, api_key_preview = ?,
          model = ?, temperature = ?, max_tokens = ?, is_active = ?,
          priority = ?, failover_enabled = ?, updated_at = ?
      WHERE id = ?
    `).run(
      input.name.trim(),
      input.type,
      (input.base_url ?? existing.base_url).trim(),
      encryptedKey,
      preview,
      input.model.trim(),
      input.temperature ?? existing.temperature,
      input.max_tokens ?? existing.max_tokens,
      input.is_active !== undefined ? (input.is_active ? 1 : 0) : existing.is_active,
      typeof input.priority === 'number' ? input.priority : existing.priority ?? 10,
      typeof input.failover_enabled === 'boolean'
        ? input.failover_enabled
          ? 1
          : 0
        : existing.failover_enabled ?? 1,
      now,
      id
    );
  } else {
    const maxPrioRow = db.prepare('SELECT COALESCE(MAX(priority), 0) AS max_prio FROM ai_providers').get() as {
      max_prio: number;
    };
    const nextPriority = typeof input.priority === 'number' ? input.priority : (maxPrioRow?.max_prio ?? 0) + 1;
    const failoverFlag = typeof input.failover_enabled === 'boolean' ? (input.failover_enabled ? 1 : 0) : 1;
    db.prepare(`
      INSERT INTO ai_providers (
        id, name, type, base_url, api_key_encrypted, api_key_preview,
        model, temperature, max_tokens, is_active, priority, failover_enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.name.trim(),
      input.type,
      (input.base_url ?? '').trim(),
      encryptedKey,
      preview,
      input.model.trim(),
      input.temperature ?? 0.7,
      input.max_tokens ?? 2048,
      input.is_active ? 1 : 0,
      nextPriority,
      failoverFlag,
      now,
      now
    );
  }

  const saved = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(id) as unknown as RawProviderRow;
  return toSafeProvider(saved);
}

export function setActiveProvider(id: string): AIProviderConfig | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(id) as unknown as RawProviderRow | undefined;
  if (!row) return null;
  db.prepare('UPDATE ai_providers SET is_active = 0').run();
  db.prepare('UPDATE ai_providers SET is_active = 1, updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  const updated = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(id) as unknown as RawProviderRow;
  return toSafeProvider(updated);
}

export function setProviderFailoverEnabled(id: string, enabled: boolean): AIProviderConfig | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(id) as unknown as RawProviderRow | undefined;
  if (!row) return null;
  db.prepare('UPDATE ai_providers SET failover_enabled = ?, updated_at = ? WHERE id = ?').run(
    enabled ? 1 : 0,
    new Date().toISOString(),
    id
  );
  const updated = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(id) as unknown as RawProviderRow;
  return toSafeProvider(updated);
}

export function reorderProviders(orderedIds: string[]): AIProviderConfig[] {
  const db = getDb();
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    const stmt = db.prepare('UPDATE ai_providers SET priority = ?, updated_at = ? WHERE id = ?');
    orderedIds.forEach((id, idx) => {
      if (typeof id === 'string' && id.trim()) {
        stmt.run(idx + 1, now, id.trim());
      }
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return listProviders();
}

export function updateProviderHealth(
  id: string,
  status: 'ok' | 'error',
  latencyMs: number | null,
  errorMsg = ''
): AIProviderConfig | null {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE ai_providers
    SET last_status = ?, last_latency_ms = ?, last_error = ?, updated_at = ?
    WHERE id = ?
  `).run(status, latencyMs, errorMsg.slice(0, 300), now, id);
  const updated = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(id) as unknown as RawProviderRow | undefined;
  return updated ? toSafeProvider(updated) : null;
}

export function deleteProvider(id: string): boolean {
  if (id === 'provider-gemini-default') return false;
  const db = getDb();
  const res = db.prepare('DELETE FROM ai_providers WHERE id = ?').run(id);
  const active = db.prepare('SELECT id FROM ai_providers WHERE is_active = 1 LIMIT 1').get();
  if (!active) {
    db.prepare('UPDATE ai_providers SET is_active = 1 WHERE id = ?').run('provider-gemini-default');
  }
  return Number(res.changes) > 0;
}

// Token Usage
export function recordTokenUsage(params: {
  providerId: string;
  model: string;
  conversationId?: string | null;
  promptTokens: number;
  completionTokens: number;
}): void {
  const db = getDb();
  const total = Math.max(0, params.promptTokens) + Math.max(0, params.completionTokens);
  db.prepare(`
    INSERT INTO token_usage (id, provider_id, model, conversation_id, prompt_tokens, completion_tokens, total_tokens, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    params.providerId,
    params.model,
    params.conversationId ?? null,
    Math.max(0, params.promptTokens),
    Math.max(0, params.completionTokens),
    total,
    new Date().toISOString()
  );
}

export function getTokenUsageSummary(): TokenUsageSummary {
  const db = getDb();
  const totals = db
    .prepare(
      `SELECT
        COALESCE(SUM(prompt_tokens), 0) AS total_prompt_tokens,
        COALESCE(SUM(completion_tokens), 0) AS total_completion_tokens,
        COALESCE(SUM(total_tokens), 0) AS total_tokens,
        COUNT(*) AS request_count
       FROM token_usage`
    )
    .get() as {
    total_prompt_tokens: number;
    total_completion_tokens: number;
    total_tokens: number;
    request_count: number;
  };

  const byProvider = db
    .prepare(
      `SELECT
        tu.provider_id,
        COALESCE(ap.name, tu.provider_id) AS provider_name,
        tu.model,
        COALESCE(SUM(tu.total_tokens), 0) AS total_tokens,
        COUNT(*) AS request_count
       FROM token_usage tu
       LEFT JOIN ai_providers ap ON ap.id = tu.provider_id
       GROUP BY tu.provider_id, tu.model
       ORDER BY total_tokens DESC`
    )
    .all() as TokenUsageSummary['by_provider'];

  return {
    ...totals,
    by_provider: byProvider,
  };
}

// Character Preferences
export function getCharacterPreferences(): CharacterPreferences {
  const db = getDb();
  return db.prepare('SELECT * FROM character_preferences WHERE id = 1').get() as unknown as CharacterPreferences;
}

export function updateCharacterPreferences(updates: Partial<CharacterPreferences>): CharacterPreferences {
  const db = getDb();
  const curr = getCharacterPreferences();
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE character_preferences
    SET character_size = ?, floating_size = ?, animation_speed = ?,
        idle_breathing = ?, gentle_floating = ?, blinking = ?,
        tail_wagging = ?, ear_movement = ?, head_tilting = ?,
        floating_enabled = ?, floating_x = ?, floating_y = ?, updated_at = ?
    WHERE id = 1
  `).run(
    updates.character_size ?? curr.character_size,
    updates.floating_size ?? curr.floating_size,
    updates.animation_speed ?? curr.animation_speed,
    updates.idle_breathing ?? curr.idle_breathing,
    updates.gentle_floating ?? curr.gentle_floating,
    updates.blinking ?? curr.blinking,
    updates.tail_wagging ?? curr.tail_wagging,
    updates.ear_movement ?? curr.ear_movement,
    updates.head_tilting ?? curr.head_tilting,
    updates.floating_enabled ?? curr.floating_enabled,
    updates.floating_x ?? curr.floating_x,
    updates.floating_y ?? curr.floating_y,
    now
  );
  return getCharacterPreferences();
}

// Settings
export function getSettings(): AppSettings {
  const db = getDb();
  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));

  const parseJson = <T,>(raw: string | undefined, fallback: T): T => {
    if (!raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };

  return {
    system_prompt: map.get('system_prompt') || DEFAULT_SYSTEM_PROMPT,
    language: map.get('language') || 'auto',
    theme: 'graphite-blue',
    start_with_windows: map.get('start_with_windows') === 'true',
    minimize_to_tray: map.get('minimize_to_tray') !== 'false',
    memory_enabled: map.get('memory_enabled') !== 'false',
    auto_suggest_memory: map.get('auto_suggest_memory') !== 'false',
    auto_failover: map.get('auto_failover') !== 'false',
    voice: {
      voiceEngine: 'kitsu_neural',
      kitsuPersona: 'kitsune_sweet',
      cutePitchBoost: 110,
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
      recognitionLang: 'en-US',
      ...parseJson(map.get('voice'), {}),
    },
    approved_folders: parseJson(map.get('approved_folders'), []),
  };
}

export function updateSettings(updates: Partial<AppSettings>): AppSettings {
  const db = getDb();
  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);

  if (typeof updates.system_prompt === 'string') upsert.run('system_prompt', updates.system_prompt, now);
  if (typeof updates.language === 'string') upsert.run('language', updates.language, now);
  if (typeof updates.start_with_windows === 'boolean') {
    upsert.run('start_with_windows', String(updates.start_with_windows), now);
  }
  if (typeof updates.minimize_to_tray === 'boolean') {
    upsert.run('minimize_to_tray', String(updates.minimize_to_tray), now);
  }
  if (typeof updates.memory_enabled === 'boolean') {
    upsert.run('memory_enabled', String(updates.memory_enabled), now);
  }
  if (typeof updates.auto_suggest_memory === 'boolean') {
    upsert.run('auto_suggest_memory', String(updates.auto_suggest_memory), now);
  }
  if (typeof updates.auto_failover === 'boolean') {
    upsert.run('auto_failover', String(updates.auto_failover), now);
  }
  if (updates.voice) {
    upsert.run('voice', JSON.stringify(updates.voice), now);
  }
  if (Array.isArray(updates.approved_folders)) {
    upsert.run('approved_folders', JSON.stringify(updates.approved_folders), now);
  }

  return getSettings();
}

// Backup and Restore
export async function createBackup(label?: string): Promise<BackupEntry> {
  const db = getDb();
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeLabel = label ? `-${label.replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  const filename = `kitsu-backup-${stamp}${safeLabel}.sqlite`;
  const targetPath = path.join(BACKUP_DIR, filename);
  await sqliteBackup(db, targetPath);
  const stat = fs.statSync(targetPath);
  addLog('info', 'backup', `Created database backup: ${filename}`);
  return {
    filename,
    sizeBytes: stat.size,
    createdAt: stat.birthtime.toISOString(),
  };
}

export function listBackups(): BackupEntry[] {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.sqlite') || f.endsWith('.db'));
  return files
    .map((filename) => {
      const fullPath = path.join(BACKUP_DIR, filename);
      const stat = fs.statSync(fullPath);
      return {
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function resolveSafeBackupPath(filename: string): string {
  const baseName = path.basename(filename);
  const resolved = path.resolve(BACKUP_DIR, baseName);
  if (!resolved.startsWith(BACKUP_DIR + path.sep)) {
    throw new Error('Invalid backup filename');
  }
  return resolved;
}

export function validateBackupFile(filePath: string): { valid: boolean; reason?: string } {
  if (!fs.existsSync(filePath)) return { valid: false, reason: 'Backup file does not exist.' };
  let testDb: DatabaseSync | null = null;
  try {
    testDb = new DatabaseSync(filePath, { readOnly: true });
    const integrity = testDb.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    if (integrity?.integrity_check !== 'ok') {
      return { valid: false, reason: 'SQLite integrity check failed.' };
    }
    const requiredTables = ['conversations', 'messages', 'memories', 'settings', 'ai_providers'];
    const tables = testDb
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as Array<{ name: string }>;
    const tableSet = new Set(tables.map((t) => t.name));
    for (const req of requiredTables) {
      if (!tableSet.has(req)) {
        return { valid: false, reason: `Missing required table: ${req}` };
      }
    }
    return { valid: true };
  } catch (err) {
    return { valid: false, reason: err instanceof Error ? err.message : 'Invalid SQLite database file.' };
  } finally {
    if (testDb) {
      try {
        testDb.close();
      } catch {
        // ignore
      }
    }
  }
}

export async function restoreFromBackupBuffer(buffer: Buffer): Promise<{ safetyBackup: string }> {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const tempPath = path.join(BACKUP_DIR, `pending-restore-${Date.now()}.sqlite`);
  fs.writeFileSync(tempPath, buffer);

  const validation = validateBackupFile(tempPath);
  if (!validation.valid) {
    fs.unlinkSync(tempPath);
    throw new Error(validation.reason || 'Backup validation failed');
  }

  // Always create a recoverable pre-restore snapshot first
  const safety = await createBackup('pre-restore');

  closeDb();
  try {
    fs.copyFileSync(tempPath, DB_PATH);
    fs.unlinkSync(tempPath);
    // Clean stale WAL/SHM if present
    for (const ext of ['-wal', '-shm']) {
      if (fs.existsSync(DB_PATH + ext)) fs.unlinkSync(DB_PATH + ext);
    }
    getDb();
    addLog('info', 'restore', `Restored database successfully. Safety backup: ${safety.filename}`);
    return { safetyBackup: safety.filename };
  } catch (err) {
    // Rollback to safety backup
    const safetyPath = resolveSafeBackupPath(safety.filename);
    if (fs.existsSync(safetyPath)) {
      fs.copyFileSync(safetyPath, DB_PATH);
    }
    getDb();
    throw err;
  }
}

export async function restoreFromExistingBackup(filename: string): Promise<{ safetyBackup: string }> {
  const sourcePath = resolveSafeBackupPath(filename);
  const validation = validateBackupFile(sourcePath);
  if (!validation.valid) {
    throw new Error(validation.reason || 'Backup validation failed');
  }
  const safety = await createBackup('pre-restore');
  closeDb();
  try {
    fs.copyFileSync(sourcePath, DB_PATH);
    for (const ext of ['-wal', '-shm']) {
      if (fs.existsSync(DB_PATH + ext)) fs.unlinkSync(DB_PATH + ext);
    }
    getDb();
    addLog('info', 'restore', `Restored from ${filename}. Safety backup: ${safety.filename}`);
    return { safetyBackup: safety.filename };
  } catch (err) {
    const safetyPath = resolveSafeBackupPath(safety.filename);
    if (fs.existsSync(safetyPath)) {
      fs.copyFileSync(safetyPath, DB_PATH);
    }
    getDb();
    throw err;
  }
}
