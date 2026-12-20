import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import { DEFAULT_SYSTEM_PROMPT, migrations } from './migrations/index.ts';
import {
  createDefaultPcPermissions,
  mergePcControlPermissions,
  normalizePcPermissions,
} from '../src/services/pcControl/permissionPolicy.ts';
import type {
  AIProviderConfig,
  AppSettings,
  ApplicationLog,
  BackupEntry,
  CharacterPreferences,
  ChatMessage,
  Conversation,
  KitsuEmotion,
  MemoryAuditLog,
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
  PcActionRecord,
  PcActionStatus,
  PcConfirmationState,
  PcControlSettings,
  PcRiskLevel,
  StickyNoteColor,
  StickyNoteItem,
  TaskAiActionStatus,
  TodoTaskItem,
  TokenUsageSummary,
  VaultCategory,
  VaultItem,
  VaultTaggedBy,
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

// Memories & Human-Like Memory Store
let memoryCacheRevision = 1;

export function getMemoryRevision(): number {
  return memoryCacheRevision;
}

export function bumpMemoryRevision(): void {
  memoryCacheRevision += 1;
}

export function computeMemoryHash(title: string, content: string): string {
  const normalized = `${title} ${content}`
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 24);
}

export function inferMemoryLayerFromCategory(category: MemoryCategory): MemoryLayerType {
  switch (category) {
    case 'user_preferences':
      return 'personal';
    case 'conversation_facts':
      return 'episodic';
    case 'important_instructions':
    case 'ongoing_projects':
    case 'user_approved':
    default:
      return 'long_term';
  }
}

function syncMemoryFtsRow(db: DatabaseSync, mem: MemoryItem): void {
  db.prepare('DELETE FROM memories_fts WHERE memory_id = ?').run(mem.id);
  db.prepare(
    'INSERT INTO memories_fts (memory_id, title, content, tags, topic) VALUES (?, ?, ?, ?, ?)'
  ).run(mem.id, mem.title, mem.content, mem.tags || '', mem.topic || 'general');
}

export function upsertMemoryTopicCount(db: DatabaseSync, topicSlug: string, nowIso = new Date().toISOString()): void {
  const cleanSlug =
    (topicSlug || 'general')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/^-+|-+$/g, '') || 'general';
  const label = cleanSlug
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ') || 'General';
  const countRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM memories WHERE topic = ? AND is_archived = 0')
    .get(cleanSlug) as { cnt: number };

  db.prepare(`
    INSERT INTO memory_topics (id, slug, label, description, memory_count, importance, last_active_at, created_at, updated_at)
    VALUES (?, ?, ?, '', ?, 5, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      memory_count = excluded.memory_count,
      last_active_at = excluded.last_active_at,
      updated_at = excluded.updated_at
  `).run(crypto.randomUUID(), cleanSlug, label, countRow.cnt, nowIso, nowIso, nowIso);
}

export function refreshAllMemoryTopicCounts(db: DatabaseSync, nowIso = new Date().toISOString()): void {
  const rows = db
    .prepare(
      `SELECT slug FROM memory_topics
       UNION
       SELECT DISTINCT topic AS slug FROM memories WHERE topic IS NOT NULL AND topic != ''`
    )
    .all() as Array<{ slug: string }>;
  for (const r of rows) {
    upsertMemoryTopicCount(db, r.slug, nowIso);
  }
}

const MEMORY_SELECT_COLS = `
  id, category, memory_type, title, content, tags,
  importance, confidence, topic, emotional_valence,
  is_sensitive, consent_status, expires_at, last_accessed_at,
  access_count, is_archived, is_enabled, source_conversation_id,
  created_at, updated_at
`;

export function listMemories(search?: string, category?: string, memoryType?: string): MemoryItem[] {
  const db = getDb();
  const q = search?.trim() ? `%${search.trim()}%` : null;
  const cat = category && category !== 'all' ? category : null;
  const layer = memoryType && memoryType !== 'all' ? memoryType : null;
  return db
    .prepare(
      `
      SELECT ${MEMORY_SELECT_COLS}
      FROM memories
      WHERE is_archived = 0
        AND (? IS NULL OR category = ?)
        AND (? IS NULL OR memory_type = ?)
        AND (? IS NULL OR title LIKE ? OR content LIKE ? OR tags LIKE ? OR topic LIKE ?)
      ORDER BY importance DESC, updated_at DESC
    `
    )
    .all(cat, cat, layer, layer, q, q, q, q, q) as unknown as MemoryItem[];
}

const FTS_STOPWORDS = new Set([
  'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
  'a', 'an', 'and', 'or', 'but', 'if', 'then', 'than', 'that', 'this',
  'what', 'which', 'who', 'where', 'when', 'why', 'how', 'do', 'does', 'did',
  'can', 'could', 'would', 'should', 'will', 'have', 'has', 'had', 'for', 'with',
  'about', 'from', 'into', 'your', 'you', 'me', 'my', 'mine', 'we', 'our',
  'korbo', 'korba', 'koro', 'ki', 'ke', 'kobe', 'kothay', 'keno', 'amar', 'ami', 'tumi', 'tomar',
]);

export function searchMemoriesFts(queryText: string, limit = 16): Array<MemoryItem & { fts_rank: number }> {
  const db = getDb();
  const rawTerms = queryText
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{M}\p{N}_]/gu, '').replace(/"/g, ''))
    .filter((t) => t.length >= 2);

  const uniqueAll = Array.from(new Set(rawTerms));
  const meaningful = uniqueAll.filter((t) => !FTS_STOPWORDS.has(t));
  const terms = (meaningful.length > 0 ? meaningful : uniqueAll).slice(0, 24);

  if (terms.length === 0) return [];
  const ftsQuery = terms.map((t) => `"${t}"*`).join(' OR ');

  try {
    return db
      .prepare(
        `
        SELECT m.id, m.category, m.memory_type, m.title, m.content, m.tags,
               m.importance, m.confidence, m.topic, m.emotional_valence,
               m.is_sensitive, m.consent_status, m.expires_at, m.last_accessed_at,
               m.access_count, m.is_archived, m.is_enabled, m.source_conversation_id,
               m.created_at, m.updated_at,
               bm25(memories_fts) AS fts_rank
        FROM memories_fts f
        JOIN memories m ON m.id = f.memory_id
        WHERE memories_fts MATCH ?
          AND m.is_enabled = 1
          AND m.is_archived = 0
          AND m.consent_status = 'approved'
        ORDER BY fts_rank ASC, m.importance DESC
        LIMIT ?
      `
      )
      .all(ftsQuery, limit) as unknown as Array<MemoryItem & { fts_rank: number }>;
  } catch {
    return [];
  }
}

export function findRelevantMemories(queryText: string, limit = 5): MemoryItem[] {
  const db = getDb();
  const ftsHits = searchMemoriesFts(queryText, limit * 2);
  if (ftsHits.length > 0) {
    return ftsHits.slice(0, limit);
  }
  const enabled = db
    .prepare(
      `SELECT ${MEMORY_SELECT_COLS}
       FROM memories
       WHERE is_enabled = 1 AND is_archived = 0 AND consent_status = 'approved'
       ORDER BY importance DESC, updated_at DESC
       LIMIT 60`
    )
    .all() as unknown as MemoryItem[];

  if (enabled.length === 0) return [];
  const tokens = queryText
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{M}\p{N}_-]/gu, ''))
    .filter((t) => t.length >= 2);

  const scored = enabled.map((item) => {
    const haystack = `${item.title} ${item.content} ${item.tags} ${item.topic || ''}`.toLowerCase();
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
  memory_type?: MemoryLayerType;
  title: string;
  content: string;
  tags?: string;
  importance?: number;
  confidence?: number;
  topic?: string;
  emotional_valence?: string;
  is_sensitive?: boolean;
  consent_status?: MemoryConsentStatus;
  expires_at?: string | null;
  isEnabled?: boolean;
  sourceConversationId?: string | null;
}): MemoryItem {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const cleanTitle = input.title.trim().slice(0, 120);
  const cleanContent = input.content.trim().slice(0, 2000);
  const cleanTags = (input.tags || '').trim().slice(0, 200);
  const cleanTopic =
    (input.topic || 'general')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/^-+|-+$/g, '') || 'general';
  const memType = input.memory_type ?? inferMemoryLayerFromCategory(input.category);
  const defaultImportanceByCategory: Record<MemoryCategory, number> = {
    important_instructions: 8,
    ongoing_projects: 7,
    user_preferences: 7,
    user_approved: 6,
    conversation_facts: 5,
  };
  const rawImportance =
    typeof input.importance === 'number' && Number.isFinite(input.importance)
      ? input.importance
      : defaultImportanceByCategory[input.category] ?? 6;
  const importance = Math.min(10, Math.max(1, Math.round(rawImportance)));
  const confidence = Math.min(1, Math.max(0.1, Number(input.confidence ?? 0.85)));
  const isEnabled = input.isEnabled === false ? 0 : 1;
  const isSensitive = input.is_sensitive ? 1 : 0;
  const consentStatus = input.consent_status ?? 'approved';
  const contentHash = computeMemoryHash(cleanTitle, cleanContent);

  db.prepare(`
    INSERT INTO memories (
      id, category, memory_type, title, content, tags,
      importance, confidence, topic, emotional_valence,
      is_sensitive, consent_status, expires_at, content_hash,
      is_enabled, source_conversation_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.category,
    memType,
    cleanTitle,
    cleanContent,
    cleanTags,
    importance,
    confidence,
    cleanTopic,
    input.emotional_valence || 'neutral',
    isSensitive,
    consentStatus,
    input.expires_at ?? null,
    contentHash,
    isEnabled,
    input.sourceConversationId ?? null,
    now,
    now
  );

  const created = db
    .prepare(`SELECT ${MEMORY_SELECT_COLS} FROM memories WHERE id = ?`)
    .get(id) as unknown as MemoryItem;
  syncMemoryFtsRow(db, created);
  upsertMemoryTopicCount(db, cleanTopic, now);
  bumpMemoryRevision();
  return created;
}

export function updateMemory(
  id: string,
  updates: Partial<{
    category: MemoryCategory;
    memory_type: MemoryLayerType;
    title: string;
    content: string;
    tags: string;
    importance: number;
    confidence: number;
    topic: string;
    emotional_valence: string;
    consent_status: MemoryConsentStatus;
    is_archived: number;
    is_enabled: number;
  }>
): MemoryItem | null {
  const db = getDb();
  const existing = db
    .prepare(`SELECT ${MEMORY_SELECT_COLS} FROM memories WHERE id = ?`)
    .get(id) as unknown as MemoryItem | undefined;
  if (!existing) return null;
  const now = new Date().toISOString();
  const nextTitle = (updates.title ?? existing.title).trim().slice(0, 120);
  const nextContent = (updates.content ?? existing.content).trim().slice(0, 2000);
  const nextTags = (updates.tags ?? existing.tags).trim().slice(0, 200);
  const nextTopic =
    (updates.topic ?? existing.topic ?? 'general')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/^-+|-+$/g, '') || 'general';
  const nextHash = computeMemoryHash(nextTitle, nextContent);

  db.prepare(`
    UPDATE memories
    SET category = ?, memory_type = ?, title = ?, content = ?, tags = ?,
        importance = ?, confidence = ?, topic = ?, emotional_valence = ?,
        consent_status = ?, is_archived = ?, is_enabled = ?, content_hash = ?, updated_at = ?
    WHERE id = ?
  `).run(
    updates.category ?? existing.category,
    updates.memory_type ?? existing.memory_type ?? inferMemoryLayerFromCategory(updates.category ?? existing.category),
    nextTitle,
    nextContent,
    nextTags,
    Math.min(10, Math.max(1, Math.round(updates.importance ?? existing.importance ?? 5))),
    Math.min(1, Math.max(0.1, Number(updates.confidence ?? existing.confidence ?? 0.85))),
    nextTopic,
    updates.emotional_valence ?? existing.emotional_valence ?? 'neutral',
    updates.consent_status ?? existing.consent_status ?? 'approved',
    updates.is_archived ?? existing.is_archived ?? 0,
    updates.is_enabled ?? existing.is_enabled,
    nextHash,
    now,
    id
  );

  const updated = db
    .prepare(`SELECT ${MEMORY_SELECT_COLS} FROM memories WHERE id = ?`)
    .get(id) as unknown as MemoryItem;
  if (updated.is_archived === 1) {
    db.prepare('DELETE FROM memories_fts WHERE memory_id = ?').run(updated.id);
  } else {
    syncMemoryFtsRow(db, updated);
  }
  if (existing.topic && existing.topic !== nextTopic) {
    upsertMemoryTopicCount(db, existing.topic, now);
  }
  upsertMemoryTopicCount(db, nextTopic, now);
  bumpMemoryRevision();
  return updated;
}

export function deleteMemory(id: string): boolean {
  const db = getDb();
  const existing = db.prepare('SELECT topic FROM memories WHERE id = ?').get(id) as { topic?: string } | undefined;
  db.prepare('DELETE FROM memories_fts WHERE memory_id = ?').run(id);
  const res = db.prepare('DELETE FROM memories WHERE id = ?').run(id);
  if (Number(res.changes) > 0) {
    if (existing?.topic) {
      upsertMemoryTopicCount(db, existing.topic, new Date().toISOString());
    }
    bumpMemoryRevision();
    return true;
  }
  return false;
}

export function clearAllMemories(): number {
  const db = getDb();
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM memories').get() as { cnt: number };
  db.exec(`
    DELETE FROM memory_links;
    DELETE FROM memories_fts;
    DELETE FROM memories;
    DELETE FROM memory_events;
    DELETE FROM memory_summaries;
    DELETE FROM memory_topics;
    DELETE FROM memory_processing_queue;
  `);
  recordMemoryAudit({
    operation: 'purge',
    details: { clearedMemories: countRow.cnt },
  });
  bumpMemoryRevision();
  return countRow.cnt;
}

export function touchMemoryAccess(memoryIds: string[]): void {
  if (memoryIds.length === 0) return;
  const db = getDb();
  const now = new Date().toISOString();
  const stmt = db.prepare(
    'UPDATE memories SET last_accessed_at = ?, access_count = access_count + 1 WHERE id = ?'
  );
  for (const id of memoryIds) {
    stmt.run(now, id);
  }
}

export function createMemoryLink(params: {
  sourceMemoryId: string;
  targetMemoryId: string;
  relationType: MemoryLink['relation_type'];
  strength?: number;
}): MemoryLink | null {
  if (params.sourceMemoryId === params.targetMemoryId) return null;
  const db = getDb();
  const existing = db
    .prepare(
      `SELECT id, source_memory_id, target_memory_id, relation_type, strength, created_at
       FROM memory_links
       WHERE source_memory_id = ? AND target_memory_id = ? AND relation_type = ?`
    )
    .get(params.sourceMemoryId, params.targetMemoryId, params.relationType) as unknown as MemoryLink | undefined;
  if (existing) return existing;

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const strength = Math.min(1, Math.max(0.1, params.strength ?? 0.75));
  db.prepare(`
    INSERT INTO memory_links (id, source_memory_id, target_memory_id, relation_type, strength, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, params.sourceMemoryId, params.targetMemoryId, params.relationType, strength, now);
  bumpMemoryRevision();
  return {
    id,
    source_memory_id: params.sourceMemoryId,
    target_memory_id: params.targetMemoryId,
    relation_type: params.relationType,
    strength,
    created_at: now,
  };
}

export function listMemoryLinks(limit = 80): MemoryLink[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT l.id, l.source_memory_id, l.target_memory_id, l.relation_type, l.strength, l.created_at,
              ms.title AS source_title, mt.title AS target_title
       FROM memory_links l
       LEFT JOIN memories ms ON ms.id = l.source_memory_id
       LEFT JOIN memories mt ON mt.id = l.target_memory_id
       ORDER BY l.created_at DESC
       LIMIT ?`
    )
    .all(limit) as unknown as MemoryLink[];
}

export function recordMemoryEvent(params: {
  conversationId?: string | null;
  eventType: string;
  summary: string;
  emotion?: KitsuEmotion;
  importance?: number;
  eventDate?: string;
  sourceMessageId?: string | null;
}): MemoryEvent {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const eventDate = params.eventDate || now.slice(0, 10);
  const emotion = params.emotion || 'neutral';
  const importance = Math.min(10, Math.max(1, Math.round(params.importance ?? 5)));
  db.prepare(`
    INSERT INTO memory_events (id, conversation_id, event_type, summary, emotion, importance, event_date, source_message_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.conversationId ?? null,
    params.eventType.slice(0, 60),
    params.summary.trim().slice(0, 500),
    emotion,
    importance,
    eventDate,
    params.sourceMessageId ?? null,
    now
  );
  return {
    id,
    conversation_id: params.conversationId ?? null,
    event_type: params.eventType,
    summary: params.summary.trim().slice(0, 500),
    emotion,
    importance,
    event_date: eventDate,
    source_message_id: params.sourceMessageId ?? null,
    created_at: now,
  };
}

export function listMemoryEvents(limit = 50): MemoryEvent[] {
  const db = getDb();
  return db
    .prepare('SELECT * FROM memory_events ORDER BY event_date DESC, created_at DESC LIMIT ?')
    .all(limit) as unknown as MemoryEvent[];
}

export function listMemorySummaries(level?: MemorySummary['level']): MemorySummary[] {
  const db = getDb();
  if (level) {
    return db
      .prepare('SELECT * FROM memory_summaries WHERE level = ? ORDER BY updated_at DESC')
      .all(level) as unknown as MemorySummary[];
  }
  return db.prepare('SELECT * FROM memory_summaries ORDER BY level ASC, updated_at DESC').all() as unknown as MemorySummary[];
}

export function listMemoryTopics(): MemoryTopic[] {
  const db = getDb();
  return db
    .prepare('SELECT * FROM memory_topics ORDER BY memory_count DESC, last_active_at DESC')
    .all() as unknown as MemoryTopic[];
}

export function listMemoryPermissions(): MemoryPermission[] {
  const db = getDb();
  return db.prepare('SELECT * FROM memory_permissions ORDER BY scope ASC').all() as unknown as MemoryPermission[];
}

export function updateMemoryPermission(
  scope: string,
  updates: { allowed?: boolean; requires_confirmation?: boolean }
): MemoryPermission | null {
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM memory_permissions WHERE scope = ?')
    .get(scope) as unknown as MemoryPermission | undefined;
  if (!existing) return null;
  const now = new Date().toISOString();
  const allowed = typeof updates.allowed === 'boolean' ? (updates.allowed ? 1 : 0) : existing.allowed;
  const requiresConf =
    typeof updates.requires_confirmation === 'boolean'
      ? updates.requires_confirmation
        ? 1
        : 0
      : existing.requires_confirmation;
  db.prepare(
    'UPDATE memory_permissions SET allowed = ?, requires_confirmation = ?, updated_at = ? WHERE scope = ?'
  ).run(allowed, requiresConf, now, scope);
  recordMemoryAudit({
    operation: 'permission_change',
    details: { scope, allowed: Boolean(allowed), requires_confirmation: Boolean(requiresConf) },
  });
  bumpMemoryRevision();
  return db
    .prepare('SELECT * FROM memory_permissions WHERE scope = ?')
    .get(scope) as unknown as MemoryPermission;
}

export function isMemoryScopeAllowed(scope: string): { allowed: boolean; requiresConfirmation: boolean } {
  const db = getDb();
  const row = db
    .prepare('SELECT allowed, requires_confirmation FROM memory_permissions WHERE scope = ?')
    .get(scope) as { allowed: number; requires_confirmation: number } | undefined;
  if (!row) return { allowed: true, requiresConfirmation: false };
  return {
    allowed: row.allowed === 1,
    requiresConfirmation: row.requires_confirmation === 1,
  };
}

export function recordMemoryAudit(params: {
  operation: string;
  details?: Record<string, unknown>;
  retrievedCount?: number;
  contextTokensEst?: number;
  measuredPromptTokens?: number;
  measuredCompletionTokens?: number;
  cacheHit?: boolean;
}): void {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO memory_audit_logs (
        id, operation, details_json, retrieved_count, context_tokens_est,
        measured_prompt_tokens, measured_completion_tokens, cache_hit, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      params.operation,
      JSON.stringify(params.details || {}),
      params.retrievedCount ?? 0,
      params.contextTokensEst ?? 0,
      params.measuredPromptTokens ?? 0,
      params.measuredCompletionTokens ?? 0,
      params.cacheHit ? 1 : 0,
      new Date().toISOString()
    );
  } catch {
    // avoid cascading errors from audit logging
  }
}

export function exportAllMemoryData(): {
  exportedAt: string;
  memories: MemoryItem[];
  links: MemoryLink[];
  events: MemoryEvent[];
  summaries: MemorySummary[];
  topics: MemoryTopic[];
  permissions: MemoryPermission[];
} {
  const db = getDb();
  const memories = db
    .prepare(`SELECT ${MEMORY_SELECT_COLS} FROM memories ORDER BY created_at ASC`)
    .all() as unknown as MemoryItem[];
  const payload = {
    exportedAt: new Date().toISOString(),
    memories,
    links: listMemoryLinks(500),
    events: listMemoryEvents(500),
    summaries: listMemorySummaries(),
    topics: listMemoryTopics(),
    permissions: listMemoryPermissions(),
  };
  recordMemoryAudit({
    operation: 'export',
    details: { memoryCount: memories.length },
  });
  return payload;
}

export function getMemoryDiagnostics(): MemoryDiagnostics {
  const db = getDb();
  const totalRow = db.prepare('SELECT COUNT(*) AS cnt FROM memories').get() as { cnt: number };
  const activeRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM memories WHERE is_enabled = 1 AND is_archived = 0 AND consent_status = 'approved'")
    .get() as { cnt: number };
  const archivedRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM memories WHERE is_archived = 1')
    .get() as { cnt: number };

  const layerRows = db
    .prepare('SELECT memory_type, COUNT(*) AS cnt FROM memories WHERE is_archived = 0 GROUP BY memory_type')
    .all() as Array<{ memory_type: string; cnt: number }>;
  const byLayer: Record<string, number> = {};
  for (const r of layerRows) {
    byLayer[r.memory_type || 'long_term'] = r.cnt;
  }

  const linksRow = db.prepare('SELECT COUNT(*) AS cnt FROM memory_links').get() as { cnt: number };
  const eventsRow = db.prepare('SELECT COUNT(*) AS cnt FROM memory_events').get() as { cnt: number };
  const summariesRow = db.prepare('SELECT COUNT(*) AS cnt FROM memory_summaries').get() as { cnt: number };

  const queueRows = db
    .prepare('SELECT status, COUNT(*) AS cnt FROM memory_processing_queue GROUP BY status')
    .all() as Array<{ status: string; cnt: number }>;
  const queueMap = new Map(queueRows.map((r) => [r.status, r.cnt]));

  const retrievalStats = db
    .prepare(
      `SELECT
        COUNT(*) AS cnt,
        COALESCE(AVG(retrieved_count), 0) AS avg_ret,
        COALESCE(AVG(context_tokens_est), 0) AS avg_tok,
        COALESCE(SUM(cache_hit), 0) AS hits
       FROM memory_audit_logs
       WHERE operation = 'retrieve'`
    )
    .get() as { cnt: number; avg_ret: number; avg_tok: number; hits: number };

  const aiExtractRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              COALESCE(SUM(measured_prompt_tokens), 0) AS pt,
              COALESCE(SUM(measured_completion_tokens), 0) AS ct
       FROM memory_audit_logs WHERE operation = 'extract_ai'`
    )
    .get() as { cnt: number; pt: number; ct: number };

  const aiSumRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              COALESCE(SUM(measured_prompt_tokens), 0) AS pt,
              COALESCE(SUM(measured_completion_tokens), 0) AS ct
       FROM memory_audit_logs WHERE operation = 'summarize'`
    )
    .get() as { cnt: number; pt: number; ct: number };

  const byOperation = db
    .prepare(
      `SELECT operation,
              COUNT(*) AS count,
              COALESCE(SUM(measured_prompt_tokens + measured_completion_tokens), 0) AS measured_tokens,
              COALESCE(SUM(context_tokens_est), 0) AS estimated_context_tokens
       FROM memory_audit_logs
       GROUP BY operation
       ORDER BY count DESC`
    )
    .all() as MemoryDiagnostics['byOperation'];

  const recentAudits = db
    .prepare('SELECT * FROM memory_audit_logs ORDER BY created_at DESC LIMIT 20')
    .all() as unknown as MemoryAuditLog[];

  // Estimate tokens avoided by selective retrieval vs dumping all active memories on every retrieval
  const allMemoriesCharsRow = db
    .prepare("SELECT COALESCE(SUM(length(title) + length(content) + 16), 0) AS total_chars FROM memories WHERE is_enabled = 1 AND is_archived = 0 AND consent_status = 'approved'")
    .get() as { total_chars: number };
  const fullDumpEstPerReq = Math.ceil((allMemoriesCharsRow.total_chars || 0) / 4);
  const actualAvgPerReq = Math.round(retrievalStats.avg_tok || 0);
  const estimatedTokensSaved =
    retrievalStats.cnt > 0 && fullDumpEstPerReq > actualAvgPerReq
      ? (fullDumpEstPerReq - actualAvgPerReq) * retrievalStats.cnt
      : 0;

  return {
    totalMemories: totalRow.cnt,
    activeMemories: activeRow.cnt,
    archivedMemories: archivedRow.cnt,
    byLayer,
    linksCount: linksRow.cnt,
    eventsCount: eventsRow.cnt,
    summariesCount: summariesRow.cnt,
    queuePending: (queueMap.get('pending') ?? 0) + (queueMap.get('queued_ai') ?? 0),
    queueProcessedLocal: queueMap.get('processed_local') ?? 0,
    queueProcessedAi: queueMap.get('processed_ai') ?? 0,
    retrievalRequests: retrievalStats.cnt,
    avgMemoriesRetrieved: Number((retrievalStats.avg_ret || 0).toFixed(2)),
    avgContextTokensEstimated: Math.round(retrievalStats.avg_tok || 0),
    cacheHitRatePct:
      retrievalStats.cnt > 0 ? Math.round(((retrievalStats.hits || 0) / retrievalStats.cnt) * 100) : 0,
    aiExtractionRequests: aiExtractRow.cnt,
    aiSummarizationRequests: aiSumRow.cnt,
    measuredPromptTokens: (aiExtractRow.pt || 0) + (aiSumRow.pt || 0),
    measuredCompletionTokens: (aiExtractRow.ct || 0) + (aiSumRow.ct || 0),
    estimatedTokensSaved,
    byOperation,
    recentAudits,
  };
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
  const usesServerEnv = row.id === 'provider-gemini-default';
  const hasServerKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
  const status =
    row.last_status === 'ok' || row.last_status === 'error' ? row.last_status : 'unknown';
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    base_url: row.base_url,
    api_key_preview: usesServerEnv
      ? hasServerKey
        ? 'Server Secret Configured'
        : 'Not Set'
      : row.api_key_preview,
    has_api_key: usesServerEnv ? hasServerKey : Boolean(row.api_key_encrypted),
    uses_server_env: usesServerEnv,
    model: row.model || 'auto',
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

function getRowApiKey(row: RawProviderRow): string {
  if (row.id === 'provider-gemini-default') {
    return (process.env.GEMINI_API_KEY || '').trim();
  }
  return decryptSecret(row.api_key_encrypted).trim();
}

function isProviderReadyForChain(row: RawProviderRow, decryptedApiKey: string): boolean {
  if (row.id === 'provider-gemini-default') {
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
    .prepare("SELECT * FROM ai_providers WHERE type = 'gemini' ORDER BY is_active DESC, priority ASC, created_at ASC")
    .all() as unknown as RawProviderRow[];
  return rows.map(toSafeProvider);
}

export function getActiveProviderRaw(): { config: AIProviderConfig; decryptedApiKey: string } | null {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM ai_providers WHERE type = 'gemini' ORDER BY is_active DESC, priority ASC, created_at ASC")
    .all() as unknown as RawProviderRow[];
  if (rows.length === 0) return null;

  const activeRow = rows.find((r) => r.is_active === 1);
  if (activeRow && isProviderReadyForChain(activeRow, getRowApiKey(activeRow))) {
    return { config: toSafeProvider(activeRow), decryptedApiKey: getRowApiKey(activeRow) };
  }
  const firstReady = rows.find((r) => isProviderReadyForChain(r, getRowApiKey(r)));
  const chosen = firstReady ?? activeRow ?? rows[0];
  return {
    config: toSafeProvider(chosen),
    decryptedApiKey: getRowApiKey(chosen),
  };
}

export function getOrderedFailoverChain(includeBackups = true): Array<{ config: AIProviderConfig; decryptedApiKey: string }> {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM ai_providers WHERE type = 'gemini' ORDER BY is_active DESC, priority ASC, created_at ASC")
    .all() as unknown as RawProviderRow[];
  if (rows.length === 0) return [];

  const activeRow = rows.find((r) => r.is_active === 1) ?? rows[0];
  const activeKey = getRowApiKey(activeRow);
  const activeReady = isProviderReadyForChain(activeRow, activeKey);

  const chain: Array<{ config: AIProviderConfig; decryptedApiKey: string }> = [];
  if (activeReady) {
    chain.push({ config: toSafeProvider(activeRow), decryptedApiKey: activeKey });
  }

  if (includeBackups || !activeReady) {
    for (const row of rows) {
      if (row.id === activeRow.id) continue;
      if (activeReady && (row.failover_enabled ?? 1) !== 1) continue;
      const key = getRowApiKey(row);
      if (!isProviderReadyForChain(row, key)) continue;
      chain.push({
        config: toSafeProvider(row),
        decryptedApiKey: key,
      });
      if (!includeBackups && !activeReady) {
        break;
      }
    }
  }

  if (chain.length === 0) {
    return [{ config: toSafeProvider(activeRow), decryptedApiKey: activeKey }];
  }

  return chain;
}

export function getGeminiKeyPool(): string[] {
  const chain = getOrderedFailoverChain(true);
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const item of chain) {
    const k = item.decryptedApiKey.trim();
    if (k && !seen.has(k)) {
      seen.add(k);
      keys.push(k);
    }
  }
  const envKey = (process.env.GEMINI_API_KEY || '').trim();
  if (envKey && !seen.has(envKey)) {
    keys.push(envKey);
  }
  return keys;
}

export function getProviderRawById(id: string): { config: AIProviderConfig; decryptedApiKey: string } | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(id) as unknown as RawProviderRow | undefined;
  if (!row) return null;
  return {
    config: toSafeProvider(row),
    decryptedApiKey: getRowApiKey(row),
  };
}

export function upsertProvider(input: {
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
}): AIProviderConfig {
  const db = getDb();
  const now = new Date().toISOString();
  const id = input.id || `provider-gemini-${crypto.randomUUID().slice(0, 8)}`;
  const existing = db.prepare('SELECT * FROM ai_providers WHERE id = ?').get(id) as unknown as RawProviderRow | undefined;
  const isDefaultServerKey = id === 'provider-gemini-default';
  const providerType: AIProviderConfig['type'] = input.type || existing?.type || 'gemini';

  let encryptedKey = existing?.api_key_encrypted || '';
  let preview = existing?.api_key_preview || '';
  if (!isDefaultServerKey && typeof input.api_key === 'string' && input.api_key.trim().length > 0) {
    encryptedKey = encryptSecret(input.api_key.trim());
    preview = maskApiKey(input.api_key.trim());
  }

  let autoName = input.name?.trim() || existing?.name || '';
  if (!autoName) {
    const userCountRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM ai_providers WHERE id != 'provider-gemini-default'")
      .get() as { cnt: number };
    autoName = `Gemini Key ${(userCountRow?.cnt ?? 0) + 1}`;
  }

  let shouldActivate = input.is_active;
  if (shouldActivate === undefined && !existing) {
    const currActive = db.prepare('SELECT * FROM ai_providers WHERE is_active = 1 LIMIT 1').get() as unknown as RawProviderRow | undefined;
    if (!currActive || !isProviderReadyForChain(currActive, getRowApiKey(currActive))) {
      shouldActivate = true;
    }
  }

  if (shouldActivate) {
    db.prepare('UPDATE ai_providers SET is_active = 0').run();
  }

  const resolvedModel = (input.model ?? existing?.model ?? 'auto').trim() || 'auto';

  if (existing) {
    db.prepare(`
      UPDATE ai_providers
      SET name = ?, type = ?, base_url = ?, api_key_encrypted = ?, api_key_preview = ?,
          model = ?, temperature = ?, max_tokens = ?, is_active = ?,
          priority = ?, failover_enabled = ?, updated_at = ?
      WHERE id = ?
    `).run(
      autoName,
      providerType,
      (input.base_url ?? existing.base_url).trim(),
      encryptedKey,
      preview,
      resolvedModel,
      input.temperature ?? existing.temperature,
      input.max_tokens ?? existing.max_tokens,
      shouldActivate !== undefined ? (shouldActivate ? 1 : 0) : existing.is_active,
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
      autoName,
      providerType,
      (input.base_url ?? '').trim(),
      encryptedKey,
      preview,
      resolvedModel,
      input.temperature ?? 0.7,
      input.max_tokens ?? 2048,
      shouldActivate ? 1 : 0,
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
  const active = db.prepare('SELECT * FROM ai_providers WHERE is_active = 1 LIMIT 1').get() as unknown as RawProviderRow | undefined;
  if (!active) {
    const all = db
      .prepare("SELECT * FROM ai_providers WHERE type = 'gemini' ORDER BY priority ASC, created_at ASC")
      .all() as unknown as RawProviderRow[];
    const nextReady = all.find((r) => isProviderReadyForChain(r, getRowApiKey(r))) ?? all[0];
    if (nextReady) {
      db.prepare('UPDATE ai_providers SET is_active = 1 WHERE id = ?').run(nextReady.id);
    }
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
  const row = db
    .prepare('SELECT * FROM character_preferences WHERE id = 1')
    .get() as unknown as Partial<CharacterPreferences>;
  return {
    ...(row as CharacterPreferences),
    window_sitting_enabled: row.window_sitting_enabled ?? 1,
    cursor_play_enabled: row.cursor_play_enabled ?? 1,
    audio_vibe_sync_enabled: row.audio_vibe_sync_enabled ?? 1,
    beat_sensitivity:
      typeof row.beat_sensitivity === 'number' && Number.isFinite(row.beat_sensitivity)
        ? row.beat_sensitivity
        : 1.0,
    beat_style: row.beat_style ?? 'auto',
    fur_variant: row.fur_variant ?? 'classic_fox',
    accessory: row.accessory ?? 'none',
  };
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
        floating_enabled = ?, floating_x = ?, floating_y = ?,
        window_sitting_enabled = ?, cursor_play_enabled = ?, audio_vibe_sync_enabled = ?,
        beat_sensitivity = ?, beat_style = ?,
        fur_variant = ?, accessory = ?, updated_at = ?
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
    updates.window_sitting_enabled ?? curr.window_sitting_enabled ?? 1,
    updates.cursor_play_enabled ?? curr.cursor_play_enabled ?? 1,
    updates.audio_vibe_sync_enabled ?? curr.audio_vibe_sync_enabled ?? 1,
    updates.beat_sensitivity ?? curr.beat_sensitivity ?? 1.0,
    updates.beat_style ?? curr.beat_style ?? 'auto',
    updates.fur_variant ?? curr.fur_variant ?? 'classic_fox',
    updates.accessory ?? curr.accessory ?? 'none',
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
    memory_context_budget: Math.min(800, Math.max(80, Number(map.get('memory_context_budget')) || 240)),
    auto_failover: map.get('auto_failover') !== 'false',
    smart_clipboard_enabled: map.get('smart_clipboard_enabled') !== 'false',
    screen_hotkey_enabled: map.get('screen_hotkey_enabled') !== 'false',
    vault_auto_scan_enabled: map.get('vault_auto_scan_enabled') !== 'false',
    vault_ai_tagging_enabled: map.get('vault_ai_tagging_enabled') !== 'false',
    mobile_remote_auto_start: map.get('mobile_remote_auto_start') === 'true',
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
      ...parseJson(map.get('voice'), {}),
    },
    approved_folders: parseJson(map.get('approved_folders'), []),
    pc_control: (() => {
      const parsed = parseJson<Partial<PcControlSettings>>(map.get('pc_control'), {});
      return {
        enabled: true,
        wakeWordEnabled: false,
        wakeWord: 'kitsu',
        allowScreenVisionUpload: false,
        logRetentionDays: 30,
        ...parsed,
        permissions: normalizePcPermissions(parsed.permissions),
      };
    })(),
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
    bumpMemoryRevision();
  }
  if (typeof updates.auto_suggest_memory === 'boolean') {
    upsert.run('auto_suggest_memory', String(updates.auto_suggest_memory), now);
  }
  if (typeof updates.memory_context_budget === 'number' && Number.isFinite(updates.memory_context_budget)) {
    const clampedBudget = Math.min(800, Math.max(80, Math.round(updates.memory_context_budget)));
    upsert.run('memory_context_budget', String(clampedBudget), now);
    bumpMemoryRevision();
  }
  if (typeof updates.auto_failover === 'boolean') {
    upsert.run('auto_failover', String(updates.auto_failover), now);
  }
  if (typeof updates.smart_clipboard_enabled === 'boolean') {
    upsert.run('smart_clipboard_enabled', String(updates.smart_clipboard_enabled), now);
  }
  if (typeof updates.screen_hotkey_enabled === 'boolean') {
    upsert.run('screen_hotkey_enabled', String(updates.screen_hotkey_enabled), now);
  }
  if (typeof updates.vault_auto_scan_enabled === 'boolean') {
    upsert.run('vault_auto_scan_enabled', String(updates.vault_auto_scan_enabled), now);
  }
  if (typeof updates.vault_ai_tagging_enabled === 'boolean') {
    upsert.run('vault_ai_tagging_enabled', String(updates.vault_ai_tagging_enabled), now);
  }
  if (typeof updates.mobile_remote_auto_start === 'boolean') {
    upsert.run('mobile_remote_auto_start', String(updates.mobile_remote_auto_start), now);
  }
  if (updates.voice) {
    upsert.run('voice', JSON.stringify(updates.voice), now);
  }
  if (Array.isArray(updates.approved_folders)) {
    upsert.run('approved_folders', JSON.stringify(updates.approved_folders), now);
  }
  if (updates.pc_control) {
    const current = getSettings().pc_control ?? {
      enabled: true,
      wakeWordEnabled: false,
      wakeWord: 'kitsu',
      allowScreenVisionUpload: false,
      logRetentionDays: 30,
      permissions: createDefaultPcPermissions(),
    };
    const merged: PcControlSettings = {
      ...current,
      ...updates.pc_control,
      logRetentionDays: Math.min(
        365,
        Math.max(1, Math.round(updates.pc_control.logRetentionDays ?? current.logRetentionDays))
      ),
      permissions: updates.pc_control.permissions
        ? mergePcControlPermissions(current.permissions, updates.pc_control.permissions)
        : normalizePcPermissions(current.permissions),
    };
    upsert.run('pc_control', JSON.stringify(merged), now);
  }

  return getSettings();
}

export function getStoredSettingJson<T>(key: string, fallback: T): T {
  const db = getDb();
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  if (!row || !row.value) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function setStoredSettingJson<T>(key: string, value: T): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, JSON.stringify(value), now);
}

// PC Control Action History & Retention
function sanitizePcParametersForLog(params: Record<string, unknown>): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    if (/pass|secret|token|key|pin|otp|cred/i.test(k)) {
      sanitized[k] = '[REDACTED]';
    } else if (typeof v === 'string') {
      sanitized[k] = v.slice(0, 300);
    } else {
      sanitized[k] = v;
    }
  }
  return sanitized;
}

export function recordPcAction(input: {
  id?: string;
  toolName: string;
  intent: string;
  riskLevel: PcRiskLevel;
  parameters: Record<string, unknown>;
  status: PcActionStatus;
  confirmationState?: PcConfirmationState;
  resultSummary?: string;
  errorMessage?: string;
  bengaliResponse?: string;
  source?: 'voice' | 'chat' | 'ui';
}): PcActionRecord {
  const db = getDb();
  const id = input.id || crypto.randomUUID();
  const now = new Date().toISOString();
  const safeParams = JSON.stringify(sanitizePcParametersForLog(input.parameters || {}));
  const confirmationState: PcConfirmationState = input.confirmationState || 'none';
  const resultSummary = (input.resultSummary || '').slice(0, 600);
  const errorMessage = (input.errorMessage || '').slice(0, 600);
  const bengaliResponse = (input.bengaliResponse || '').slice(0, 600);
  const source = input.source || 'voice';

  db.prepare(`
    INSERT INTO pc_control_actions (
      id, tool_name, intent, risk_level, parameters_json, status,
      confirmation_state, result_summary, error_message, bengali_response, source, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.toolName,
    input.intent,
    input.riskLevel,
    safeParams,
    input.status,
    confirmationState,
    resultSummary,
    errorMessage,
    bengaliResponse,
    source,
    now
  );

  const retentionDays = getSettings().pc_control?.logRetentionDays ?? 30;
  pruneOldPcActions(retentionDays);

  return {
    id,
    tool_name: input.toolName,
    intent: input.intent,
    risk_level: input.riskLevel,
    parameters_json: safeParams,
    status: input.status,
    confirmation_state: confirmationState,
    result_summary: resultSummary,
    error_message: errorMessage,
    bengali_response: bengaliResponse,
    source,
    created_at: now,
  };
}

export function updatePcAction(
  id: string,
  updates: {
    status: PcActionStatus;
    confirmationState?: PcConfirmationState;
    resultSummary?: string;
    errorMessage?: string;
    bengaliResponse?: string;
  }
): PcActionRecord | null {
  const db = getDb();
  const existing = getPcActionById(id);
  if (!existing) return null;
  db.prepare(`
    UPDATE pc_control_actions
    SET status = ?, confirmation_state = ?, result_summary = ?, error_message = ?, bengali_response = ?
    WHERE id = ?
  `).run(
    updates.status,
    updates.confirmationState ?? existing.confirmation_state,
    (updates.resultSummary ?? existing.result_summary).slice(0, 600),
    (updates.errorMessage ?? existing.error_message).slice(0, 600),
    (updates.bengaliResponse ?? existing.bengali_response).slice(0, 600),
    id
  );
  return getPcActionById(id);
}

export function getPcActionById(id: string): PcActionRecord | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM pc_control_actions WHERE id = ?')
    .get(id) as unknown as PcActionRecord | undefined;
  return row ?? null;
}

export function listPcActions(limit = 50): PcActionRecord[] {
  const db = getDb();
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 200);
  return db
    .prepare('SELECT * FROM pc_control_actions ORDER BY created_at DESC LIMIT ?')
    .all(safeLimit) as unknown as PcActionRecord[];
}

export function pruneOldPcActions(retentionDays = 30): number {
  const db = getDb();
  const safeDays = Math.min(365, Math.max(1, Math.floor(retentionDays)));
  const cutoff = new Date(Date.now() - safeDays * 86_400_000).toISOString();
  const res = db.prepare('DELETE FROM pc_control_actions WHERE created_at < ?').run(cutoff);
  return Number(res.changes || 0);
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

interface RawTaskRow {
  id: string;
  title: string;
  note: string;
  due_at: string | null;
  done: number;
  priority: 'normal' | 'high';
  ai_action_status: TaskAiActionStatus;
  ai_result: string;
  executed_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapTaskRow(row: RawTaskRow): TodoTaskItem {
  return {
    id: row.id,
    title: row.title,
    note: row.note || '',
    due_at: row.due_at ?? null,
    done: Boolean(row.done),
    priority: row.priority === 'high' ? 'high' : 'normal',
    ai_action_status: row.ai_action_status || 'none',
    ai_result: row.ai_result || null,
    executed_at: row.executed_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listTasks(): TodoTaskItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, title, note, due_at, done, priority, ai_action_status, ai_result, executed_at, created_at, updated_at
       FROM tasks
       ORDER BY done ASC, CASE WHEN due_at IS NULL THEN 1 ELSE 0 END ASC, due_at ASC, created_at DESC`
    )
    .all() as unknown as RawTaskRow[];
  return rows.map(mapTaskRow);
}

export function getTaskById(id: string): TodoTaskItem | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, title, note, due_at, done, priority, ai_action_status, ai_result, executed_at, created_at, updated_at
       FROM tasks WHERE id = ?`
    )
    .get(id) as unknown as RawTaskRow | undefined;
  return row ? mapTaskRow(row) : null;
}

function normalizeTaskDueAt(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function createTask(input: {
  id?: string;
  title: string;
  note?: string;
  due_at?: string | null;
  priority?: 'normal' | 'high';
  done?: boolean;
  ai_action_status?: TaskAiActionStatus;
  createdAt?: string;
}): TodoTaskItem {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const id = input.id?.trim() || `task-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  const cleanTitle = input.title.trim();
  const cleanNote = (input.note || '').trim();
  const cleanDue = normalizeTaskDueAt(input.due_at);
  const priority = input.priority === 'high' ? 'high' : 'normal';
  const aiStatus: TaskAiActionStatus =
    input.ai_action_status ?? (cleanDue && !input.done ? 'scheduled' : 'none');

  db.prepare(
    `INSERT OR IGNORE INTO tasks (
      id, title, note, due_at, done, priority, ai_action_status, ai_result, executed_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, '', NULL, ?, ?)`
  ).run(
    id,
    cleanTitle,
    cleanNote,
    cleanDue,
    input.done ? 1 : 0,
    priority,
    aiStatus,
    input.createdAt || nowIso,
    nowIso
  );
  return getTaskById(id)!;
}

export function updateTask(
  id: string,
  updates: Partial<{
    title: string;
    note: string;
    due_at: string | null;
    done: boolean;
    priority: 'normal' | 'high';
    ai_action_status: TaskAiActionStatus;
    ai_result: string | null;
    executed_at: string | null;
  }>
): TodoTaskItem | null {
  const existing = getTaskById(id);
  if (!existing) return null;
  const db = getDb();
  const nowIso = new Date().toISOString();

  const nextTitle = typeof updates.title === 'string' ? updates.title.trim() || existing.title : existing.title;
  const nextNote = typeof updates.note === 'string' ? updates.note.trim() : existing.note ?? '';
  const nextDue =
    updates.due_at !== undefined ? normalizeTaskDueAt(updates.due_at) : existing.due_at ?? null;
  const nextDone = typeof updates.done === 'boolean' ? updates.done : existing.done;
  const nextPriority =
    updates.priority === 'high' || updates.priority === 'normal' ? updates.priority : existing.priority ?? 'normal';

  let nextAiStatus: TaskAiActionStatus = updates.ai_action_status ?? existing.ai_action_status ?? 'none';
  if (updates.ai_action_status === undefined && updates.due_at !== undefined) {
    nextAiStatus = nextDue && !nextDone ? 'scheduled' : 'none';
  } else if (updates.ai_action_status === undefined && updates.done === true && nextAiStatus === 'scheduled') {
    nextAiStatus = 'none';
  }
  const nextAiResult =
    updates.ai_result !== undefined ? updates.ai_result ?? '' : existing.ai_result ?? '';
  const nextExecutedAt =
    updates.executed_at !== undefined ? updates.executed_at : existing.executed_at ?? null;

  db.prepare(
    `UPDATE tasks
     SET title = ?, note = ?, due_at = ?, done = ?, priority = ?, ai_action_status = ?, ai_result = ?, executed_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextTitle,
    nextNote,
    nextDue,
    nextDone ? 1 : 0,
    nextPriority,
    nextAiStatus,
    nextAiResult,
    nextExecutedAt,
    nowIso,
    id
  );
  return getTaskById(id);
}

export function deleteTaskDb(id: string): boolean {
  const db = getDb();
  const info = db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  return Number(info.changes) > 0;
}

export function clearCompletedTasksDb(): number {
  const db = getDb();
  const info = db.prepare('DELETE FROM tasks WHERE done = 1').run();
  return Number(info.changes);
}

export function listDueScheduledTasks(nowIso = new Date().toISOString()): TodoTaskItem[] {
  const db = getDb();
  const nowMs = new Date(nowIso).getTime();
  const cutoffMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const rows = db
    .prepare(
      `SELECT id, title, note, due_at, done, priority, ai_action_status, ai_result, executed_at, created_at, updated_at
       FROM tasks
       WHERE done = 0 AND ai_action_status = 'scheduled' AND due_at IS NOT NULL
       ORDER BY due_at ASC`
    )
    .all() as unknown as RawTaskRow[];

  return rows
    .filter((row) => {
      if (!row.due_at) return false;
      const ms = new Date(row.due_at).getTime();
      return Number.isFinite(ms) && ms <= cutoffMs;
    })
    .sort((a, b) => new Date(a.due_at!).getTime() - new Date(b.due_at!).getTime())
    .map(mapTaskRow);
}

export function recoverStuckScheduledTasks(): number {
  const db = getDb();
  const info = db
    .prepare(
      `UPDATE tasks
       SET ai_action_status = 'scheduled', updated_at = ?
       WHERE done = 0 AND ai_action_status = 'running' AND due_at IS NOT NULL`
    )
    .run(new Date().toISOString());
  return Number(info.changes);
}

interface RawStickyNoteRow {
  id: string;
  content: string;
  pinned: number;
  color: StickyNoteColor;
  created_at: string;
  updated_at: string;
}

function mapNoteRow(row: RawStickyNoteRow): StickyNoteItem {
  return {
    id: row.id,
    content: row.content,
    pinned: Boolean(row.pinned),
    color: (['blue', 'amber', 'emerald', 'rose'].includes(row.color) ? row.color : 'blue') as StickyNoteColor,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listStickyNotes(): StickyNoteItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, content, pinned, color, created_at, updated_at
       FROM sticky_notes
       ORDER BY pinned DESC, updated_at DESC`
    )
    .all() as unknown as RawStickyNoteRow[];
  return rows.map(mapNoteRow);
}

export function getStickyNoteById(id: string): StickyNoteItem | null {
  const db = getDb();
  const row = db
    .prepare('SELECT id, content, pinned, color, created_at, updated_at FROM sticky_notes WHERE id = ?')
    .get(id) as unknown as RawStickyNoteRow | undefined;
  return row ? mapNoteRow(row) : null;
}

export function createStickyNoteDb(input: {
  id?: string;
  content: string;
  pinned?: boolean;
  color?: StickyNoteColor;
  updatedAt?: string;
}): StickyNoteItem {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const id = input.id?.trim() || `note-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  const color: StickyNoteColor = ['blue', 'amber', 'emerald', 'rose'].includes(input.color || '')
    ? (input.color as StickyNoteColor)
    : 'blue';

  db.prepare(
    `INSERT OR IGNORE INTO sticky_notes (id, content, pinned, color, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, input.content.trim(), input.pinned ? 1 : 0, color, nowIso, input.updatedAt || nowIso);

  return getStickyNoteById(id)!;
}

export function updateStickyNoteDb(
  id: string,
  updates: Partial<{ content: string; pinned: boolean; color: StickyNoteColor }>
): StickyNoteItem | null {
  const existing = getStickyNoteById(id);
  if (!existing) return null;
  const db = getDb();
  const nowIso = new Date().toISOString();

  const nextContent =
    typeof updates.content === 'string' && updates.content.trim()
      ? updates.content.trim()
      : existing.content;
  const nextPinned = typeof updates.pinned === 'boolean' ? updates.pinned : existing.pinned;
  const nextColor =
    updates.color && ['blue', 'amber', 'emerald', 'rose'].includes(updates.color)
      ? updates.color
      : existing.color;

  db.prepare(
    `UPDATE sticky_notes SET content = ?, pinned = ?, color = ?, updated_at = ? WHERE id = ?`
  ).run(nextContent, nextPinned ? 1 : 0, nextColor, nowIso, id);

  return getStickyNoteById(id);
}

export function deleteStickyNoteDb(id: string): boolean {
  const db = getDb();
  const info = db.prepare('DELETE FROM sticky_notes WHERE id = ?').run(id);
  return Number(info.changes) > 0;
}

// Smart Screenshot & Receipt Vault CRUD + FTS5
export const VAULT_UPLOAD_DIR = path.join(DATA_DIR, 'vault-uploads');

interface RawVaultItemRow {
  id: string;
  file_path: string;
  file_name: string;
  source_folder: string;
  category: VaultCategory;
  title: string;
  summary: string;
  extracted_text: string;
  tags_json: string;
  merchant_or_entity: string;
  amount_text: string;
  document_date: string | null;
  file_hash: string;
  mime_type: string;
  width: number;
  height: number;
  size_bytes: number;
  captured_at: string;
  tagged_by: VaultTaggedBy;
  is_pinned: number;
  created_at: string;
  updated_at: string;
}

const VALID_VAULT_CATEGORIES = new Set<VaultCategory>([
  'screenshot',
  'receipt',
  'routine',
  'document',
  'note',
  'other',
]);

const VALID_VAULT_TAGGED_BY = new Set<VaultTaggedBy>([
  'local',
  'ocr',
  'gemini_vision',
  'manual',
]);

function normalizeTagsArray(raw: unknown): string[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? (() => {
          try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : raw.split(/[,;\n]+/);
          } catch {
            return raw.split(/[,;\n]+/);
          }
        })()
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const clean = String(item || '').trim().slice(0, 60);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 24) break;
  }
  return out;
}

function mapVaultRow(row: RawVaultItemRow): VaultItem {
  const tags = normalizeTagsArray(row.tags_json);
  const category = VALID_VAULT_CATEGORIES.has(row.category) ? row.category : 'screenshot';
  const taggedBy = VALID_VAULT_TAGGED_BY.has(row.tagged_by) ? row.tagged_by : 'local';
  return {
    id: row.id,
    file_path: row.file_path,
    file_name: row.file_name,
    source_folder: row.source_folder,
    category,
    title: row.title,
    summary: row.summary || '',
    extracted_text: row.extracted_text || '',
    tags,
    merchant_or_entity: row.merchant_or_entity || '',
    amount_text: row.amount_text || '',
    document_date: row.document_date ?? null,
    mime_type: row.mime_type || 'image/png',
    width: Number(row.width || 0),
    height: Number(row.height || 0),
    size_bytes: Number(row.size_bytes || 0),
    captured_at: row.captured_at,
    tagged_by: taggedBy,
    is_pinned: Number(row.is_pinned || 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
    image_url: `/api/vault/items/${encodeURIComponent(row.id)}/image`,
    file_exists: fs.existsSync(row.file_path),
  };
}

function syncVaultFtsRow(db: DatabaseSync, row: RawVaultItemRow): void {
  const tagsText = normalizeTagsArray(row.tags_json).join(' ');
  db.prepare('DELETE FROM vault_items_fts WHERE vault_id = ?').run(row.id);
  db.prepare(
    `INSERT INTO vault_items_fts (
      vault_id, title, summary, extracted_text, tags_text, merchant_or_entity, file_name, category
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    row.id,
    row.title || '',
    row.summary || '',
    row.extracted_text || '',
    tagsText,
    row.merchant_or_entity || '',
    row.file_name || '',
    row.category || ''
  );
}

export function getVaultItemById(id: string): VaultItem | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM vault_items WHERE id = ?')
    .get(id) as unknown as RawVaultItemRow | undefined;
  return row ? mapVaultRow(row) : null;
}

export function getVaultItemByFilePath(filePath: string): (VaultItem & { file_hash: string }) | null {
  const db = getDb();
  const normalized = path.resolve(filePath);
  const row = db
    .prepare('SELECT * FROM vault_items WHERE file_path = ?')
    .get(normalized) as unknown as RawVaultItemRow | undefined;
  if (!row) return null;
  return { ...mapVaultRow(row), file_hash: row.file_hash || '' };
}

export function listVaultItems(options?: {
  category?: VaultCategory | 'all';
  limit?: number;
  pinnedOnly?: boolean;
}): VaultItem[] {
  const db = getDb();
  const limit = Math.min(200, Math.max(1, Math.floor(options?.limit ?? 120)));
  const category =
    options?.category && options.category !== 'all' && VALID_VAULT_CATEGORIES.has(options.category)
      ? options.category
      : null;
  const pinnedOnly = options?.pinnedOnly ? 1 : 0;

  const rows = db
    .prepare(
      `SELECT * FROM vault_items
       WHERE (? IS NULL OR category = ?)
         AND (? = 0 OR is_pinned = 1)
       ORDER BY is_pinned DESC, captured_at DESC, created_at DESC
       LIMIT ?`
    )
    .all(category, category, pinnedOnly, limit) as unknown as RawVaultItemRow[];
  return rows.map(mapVaultRow);
}

export function listVaultItemsNeedingAiTag(limit = 4): VaultItem[] {
  const db = getDb();
  const safeLimit = Math.min(20, Math.max(1, Math.floor(limit)));
  const rows = db
    .prepare(
      `SELECT * FROM vault_items
       WHERE tagged_by = 'local'
       ORDER BY captured_at DESC
       LIMIT ?`
    )
    .all(safeLimit) as unknown as RawVaultItemRow[];
  return rows.map(mapVaultRow);
}

export function upsertVaultItem(input: {
  id?: string;
  file_path: string;
  file_name: string;
  source_folder: string;
  category: VaultCategory;
  title: string;
  summary?: string;
  extracted_text?: string;
  tags?: string[];
  merchant_or_entity?: string;
  amount_text?: string;
  document_date?: string | null;
  file_hash?: string;
  mime_type?: string;
  width?: number;
  height?: number;
  size_bytes?: number;
  captured_at: string;
  tagged_by?: VaultTaggedBy;
  is_pinned?: boolean | number;
}): VaultItem {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const normalizedPath = path.resolve(input.file_path);
  const existing = db
    .prepare('SELECT * FROM vault_items WHERE file_path = ?')
    .get(normalizedPath) as unknown as RawVaultItemRow | undefined;

  const id = existing?.id || input.id?.trim() || crypto.randomUUID();
  const category: VaultCategory = VALID_VAULT_CATEGORIES.has(input.category)
    ? input.category
    : 'screenshot';
  const taggedBy: VaultTaggedBy =
    input.tagged_by && VALID_VAULT_TAGGED_BY.has(input.tagged_by) ? input.tagged_by : 'local';
  const tags = normalizeTagsArray(input.tags ?? []);
  const tagsJson = JSON.stringify(tags);
  const title = (input.title || input.file_name).trim().slice(0, 180);
  const summary = (input.summary || '').trim().slice(0, 600);
  const extractedText = (input.extracted_text || '').trim().slice(0, 8000);
  const merchant = (input.merchant_or_entity || '').trim().slice(0, 140);
  const amountText = (input.amount_text || '').trim().slice(0, 60);
  const docDate = input.document_date ? String(input.document_date).trim().slice(0, 32) : null;
  const isPinned =
    input.is_pinned !== undefined ? (input.is_pinned ? 1 : 0) : existing?.is_pinned ?? 0;

  if (existing) {
    db.prepare(
      `UPDATE vault_items
       SET file_name = ?, source_folder = ?, category = ?, title = ?, summary = ?,
           extracted_text = ?, tags_json = ?, merchant_or_entity = ?, amount_text = ?,
           document_date = ?, file_hash = ?, mime_type = ?, width = ?, height = ?,
           size_bytes = ?, captured_at = ?, tagged_by = ?, is_pinned = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      input.file_name.slice(0, 240),
      input.source_folder.slice(0, 120),
      category,
      title,
      summary,
      extractedText,
      tagsJson,
      merchant,
      amountText,
      docDate,
      input.file_hash || existing.file_hash || '',
      input.mime_type || existing.mime_type || 'image/png',
      Math.max(0, Math.round(input.width ?? existing.width ?? 0)),
      Math.max(0, Math.round(input.height ?? existing.height ?? 0)),
      Math.max(0, Math.round(input.size_bytes ?? existing.size_bytes ?? 0)),
      input.captured_at || existing.captured_at,
      taggedBy,
      isPinned,
      nowIso,
      id
    );
  } else {
    db.prepare(
      `INSERT INTO vault_items (
        id, file_path, file_name, source_folder, category, title, summary, extracted_text,
        tags_json, merchant_or_entity, amount_text, document_date, file_hash, mime_type,
        width, height, size_bytes, captured_at, tagged_by, is_pinned, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      normalizedPath,
      input.file_name.slice(0, 240),
      input.source_folder.slice(0, 120),
      category,
      title,
      summary,
      extractedText,
      tagsJson,
      merchant,
      amountText,
      docDate,
      input.file_hash || '',
      input.mime_type || 'image/png',
      Math.max(0, Math.round(input.width ?? 0)),
      Math.max(0, Math.round(input.height ?? 0)),
      Math.max(0, Math.round(input.size_bytes ?? 0)),
      input.captured_at || nowIso,
      taggedBy,
      isPinned,
      nowIso,
      nowIso
    );
  }

  const saved = db
    .prepare('SELECT * FROM vault_items WHERE id = ?')
    .get(id) as unknown as RawVaultItemRow;
  syncVaultFtsRow(db, saved);
  return mapVaultRow(saved);
}

export function updateVaultItemMeta(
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
    is_pinned: boolean | number;
    tagged_by: VaultTaggedBy;
  }>
): VaultItem | null {
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM vault_items WHERE id = ?')
    .get(id) as unknown as RawVaultItemRow | undefined;
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  const nextCategory =
    updates.category && VALID_VAULT_CATEGORIES.has(updates.category)
      ? updates.category
      : existing.category;
  const nextTitle =
    typeof updates.title === 'string' && updates.title.trim()
      ? updates.title.trim().slice(0, 180)
      : existing.title;
  const nextSummary =
    typeof updates.summary === 'string'
      ? updates.summary.trim().slice(0, 600)
      : existing.summary;
  const nextExtracted =
    typeof updates.extracted_text === 'string'
      ? updates.extracted_text.trim().slice(0, 8000)
      : existing.extracted_text;
  const nextTagsJson =
    updates.tags !== undefined
      ? JSON.stringify(normalizeTagsArray(updates.tags))
      : existing.tags_json;
  const nextMerchant =
    typeof updates.merchant_or_entity === 'string'
      ? updates.merchant_or_entity.trim().slice(0, 140)
      : existing.merchant_or_entity;
  const nextAmount =
    typeof updates.amount_text === 'string'
      ? updates.amount_text.trim().slice(0, 60)
      : existing.amount_text;
  const nextDocDate =
    updates.document_date !== undefined
      ? updates.document_date
        ? String(updates.document_date).trim().slice(0, 32)
        : null
      : existing.document_date;
  const nextPinned =
    updates.is_pinned !== undefined ? (updates.is_pinned ? 1 : 0) : existing.is_pinned;
  const nextTaggedBy =
    updates.tagged_by && VALID_VAULT_TAGGED_BY.has(updates.tagged_by)
      ? updates.tagged_by
      : existing.tagged_by;

  db.prepare(
    `UPDATE vault_items
     SET category = ?, title = ?, summary = ?, extracted_text = ?, tags_json = ?,
         merchant_or_entity = ?, amount_text = ?, document_date = ?, is_pinned = ?,
         tagged_by = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextCategory,
    nextTitle,
    nextSummary,
    nextExtracted,
    nextTagsJson,
    nextMerchant,
    nextAmount,
    nextDocDate,
    nextPinned,
    nextTaggedBy,
    nowIso,
    id
  );

  const saved = db
    .prepare('SELECT * FROM vault_items WHERE id = ?')
    .get(id) as unknown as RawVaultItemRow;
  syncVaultFtsRow(db, saved);
  return mapVaultRow(saved);
}

export function deleteVaultItemDb(id: string): boolean {
  const db = getDb();
  db.prepare('DELETE FROM vault_items_fts WHERE vault_id = ?').run(id);
  const res = db.prepare('DELETE FROM vault_items WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export function searchVaultFtsTokens(tokens: string[], limit = 60): Set<string> {
  const db = getDb();
  const safeTokens = tokens
    .map((t) => t.replace(/[^\p{L}\p{N}_-]+/gu, '').trim())
    .filter((t) => t.length >= 2)
    .slice(0, 10);
  if (safeTokens.length === 0) return new Set();

  const ftsQuery = safeTokens.map((t) => `"${t}"*`).join(' OR ');
  try {
    const rows = db
      .prepare(
        `SELECT vault_id FROM vault_items_fts WHERE vault_items_fts MATCH ? LIMIT ?`
      )
      .all(ftsQuery, Math.min(120, Math.max(10, limit))) as Array<{ vault_id: string }>;
    return new Set(rows.map((r) => r.vault_id));
  } catch {
    return new Set();
  }
}

