import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import {
  bumpMemoryRevision,
  getDb,
  getGeminiKeyPool,
  recordMemoryAudit,
} from '../../../database/db.ts';
import type { MemoryItem, MemorySummary } from '../../types/kitsu.ts';
import { estimateTokens, redactSecrets } from './sensitiveFilter.ts';

function computeSourceHash(parts: string[]): string {
  return crypto.createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 24);
}

function upsertSummaryRow(params: {
  level: MemorySummary['level'];
  scopeKey: string;
  title: string;
  summaryText: string;
  sourceHash: string;
  generatedBy?: 'local' | 'ai';
  sourceRefs?: string[];
}): MemorySummary {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT id, source_hash FROM memory_summaries WHERE level = ? AND scope_key = ?')
    .get(params.level, params.scopeKey) as { id: string; source_hash: string } | undefined;

  const cleanText = redactSecrets(params.summaryText).replace(/\s+/g, ' ').trim().slice(0, 420);
  const tokensEst = estimateTokens(cleanText);
  const refsJson = JSON.stringify(params.sourceRefs ?? []);
  const generatedBy = params.generatedBy ?? 'local';

  if (existing) {
    db.prepare(`
      UPDATE memory_summaries
      SET title = ?, summary_text = ?, token_estimate = ?, source_hash = ?, source_refs_json = ?, generated_by = ?, is_dirty = 0, updated_at = ?
      WHERE id = ?
    `).run(params.title.slice(0, 100), cleanText, tokensEst, params.sourceHash, refsJson, generatedBy, now, existing.id);
    bumpMemoryRevision();
    return db.prepare('SELECT * FROM memory_summaries WHERE id = ?').get(existing.id) as unknown as MemorySummary;
  }

  const id = crypto.randomUUID();
  db.prepare(`
    INSERT INTO memory_summaries (
      id, level, scope_key, title, summary_text, source_hash, source_refs_json, token_estimate, is_dirty, generated_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
  `).run(
    id,
    params.level,
    params.scopeKey,
    params.title.slice(0, 100),
    cleanText,
    params.sourceHash,
    refsJson,
    tokensEst,
    generatedBy,
    now,
    now
  );
  bumpMemoryRevision();
  return db.prepare('SELECT * FROM memory_summaries WHERE id = ?').get(id) as unknown as MemorySummary;
}

/**
 * Deterministic Conversation Summary (0 AI tokens).
 * Skips regeneration automatically when source_hash is unchanged.
 */
export function summarizeConversationLocal(
  conversationId: string
): { summary: MemorySummary | null; updated: boolean } {
  const db = getDb();
  const conv = db
    .prepare('SELECT id, title FROM conversations WHERE id = ?')
    .get(conversationId) as { id: string; title: string } | undefined;
  if (!conv) return { summary: null, updated: false };

  const messages = db
    .prepare(
      `SELECT id, role, content, intent, emotion, created_at
       FROM messages
       WHERE conversation_id = ?
       ORDER BY created_at ASC`
    )
    .all(conversationId) as Array<{
    id: string;
    role: string;
    content: string;
    intent: string;
    emotion: string;
    created_at: string;
  }>;

  if (messages.length < 3) return { summary: null, updated: false };

  const sourceHash = computeSourceHash(
    messages.map((m) => `${m.id}:${m.role}:${m.content.length}:${m.intent}`)
  );
  const existing = db
    .prepare('SELECT * FROM memory_summaries WHERE level = ? AND scope_key = ?')
    .get('conversation', conversationId) as unknown as MemorySummary | undefined;

  if (existing && existing.source_hash === sourceHash) {
    return { summary: existing, updated: false };
  }

  const userMsgs = messages.filter((m) => m.role === 'user');
  const firstTopic = redactSecrets(userMsgs[0]?.content || conv.title)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 95);
  const latestFocus = redactSecrets(userMsgs[userMsgs.length - 1]?.content || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 110);
  const intents = Array.from(
    new Set(
      messages
        .filter((m) => m.role === 'assistant' && m.intent && m.intent !== 'general_chat')
        .map((m) => m.intent)
    )
  ).slice(0, 3);
  const dateTag = (messages[messages.length - 1]?.created_at || '').slice(0, 10);

  const summaryParts = [
    `${dateTag} (${messages.length} msgs):`,
    firstTopic ? `Started on "${firstTopic}".` : '',
    latestFocus && latestFocus !== firstTopic ? `Latest focus: "${latestFocus}".` : '',
    intents.length > 0 ? `Intents: ${intents.join(', ')}.` : '',
  ].filter(Boolean);

  const saved = upsertSummaryRow({
    level: 'conversation',
    scopeKey: conversationId,
    title: `Chat: ${conv.title.slice(0, 60)}`,
    summaryText: summaryParts.join(' '),
    sourceHash,
  });

  return { summary: saved, updated: true };
}

/**
 * Deterministic Topic Summary (0 AI tokens).
 */
export function summarizeTopicLocal(topicSlug: string): { summary: MemorySummary | null; updated: boolean } {
  const db = getDb();
  const memories = db
    .prepare(
      `SELECT id, title, content, importance, updated_at
       FROM memories
       WHERE topic = ?
         AND is_enabled = 1
         AND is_archived = 0
         AND consent_status = 'approved'
       ORDER BY importance DESC, updated_at DESC
       LIMIT 8`
    )
    .all(topicSlug) as Array<Pick<MemoryItem, 'id' | 'title' | 'content' | 'importance' | 'updated_at'>>;

  if (memories.length === 0) {
    const delRes = db
      .prepare("DELETE FROM memory_summaries WHERE level = 'topic' AND scope_key = ?")
      .run(topicSlug);
    if (Number(delRes.changes) > 0) {
      bumpMemoryRevision();
      return { summary: null, updated: true };
    }
    return { summary: null, updated: false };
  }

  const sourceHash = computeSourceHash(memories.map((m) => `${m.id}:${m.updated_at}:${m.content.length}`));
  const existing = db
    .prepare('SELECT * FROM memory_summaries WHERE level = ? AND scope_key = ?')
    .get('topic', topicSlug) as unknown as MemorySummary | undefined;
  if (existing && existing.source_hash === sourceHash) {
    return { summary: existing, updated: false };
  }

  const bullets = memories.slice(0, 4).map((m) => `${m.title}: ${m.content.slice(0, 70)}`);
  const saved = upsertSummaryRow({
    level: 'topic',
    scopeKey: topicSlug,
    title: `Topic: ${topicSlug}`,
    summaryText: bullets.join(' | '),
    sourceHash,
  });

  return { summary: saved, updated: true };
}

/**
 * Deterministic Long-Term Consolidated Summary (0 AI tokens).
 */
export function summarizeLongTermLocal(): { summary: MemorySummary | null; updated: boolean } {
  const db = getDb();
  const coreMemories = db
    .prepare(
      `SELECT id, memory_type, title, content, updated_at
       FROM memories
       WHERE is_enabled = 1
         AND is_archived = 0
         AND consent_status = 'approved'
         AND memory_type IN ('personal', 'long_term')
         AND importance >= 6
       ORDER BY importance DESC, updated_at DESC
       LIMIT 8`
    )
    .all() as Array<Pick<MemoryItem, 'id' | 'memory_type' | 'title' | 'content' | 'updated_at'>>;

  if (coreMemories.length === 0) {
    const delRes = db
      .prepare("DELETE FROM memory_summaries WHERE level = 'long_term' AND scope_key = 'global'")
      .run();
    if (Number(delRes.changes) > 0) {
      bumpMemoryRevision();
      return { summary: null, updated: true };
    }
    return { summary: null, updated: false };
  }

  const sourceHash = computeSourceHash(coreMemories.map((m) => `${m.id}:${m.updated_at}`));
  const existing = db
    .prepare('SELECT * FROM memory_summaries WHERE level = ? AND scope_key = ?')
    .get('long_term', 'global') as unknown as MemorySummary | undefined;
  if (existing && existing.source_hash === sourceHash) {
    return { summary: existing, updated: false };
  }

  const compact = coreMemories
    .slice(0, 5)
    .map((m) => `${m.title}: ${m.content.slice(0, 65)}`)
    .join(' | ');

  const saved = upsertSummaryRow({
    level: 'long_term',
    scopeKey: 'global',
    title: 'Long-Term User Profile & Goals',
    summaryText: compact,
    sourceHash,
  });

  return { summary: saved, updated: true };
}

/**
 * Optional ultra-compact AI semantic compression using smallest Gemini model.
 * Only runs when explicitly triggered and only if source_hash changed.
 */
export async function summarizeWithAiIfNeeded(
  level: MemorySummary['level'],
  scopeKey: string
): Promise<{ summary: MemorySummary | null; skippedReason?: string }> {
  const keyPool = getGeminiKeyPool();
  if (keyPool.length === 0) {
    return { summary: null, skippedReason: 'offline_no_api_key' };
  }

  const db = getDb();
  let sourceLines: string[] = [];
  let title = `Summary (${scopeKey})`;

  if (level === 'conversation') {
    const msgs = db
      .prepare('SELECT id, role, content FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 10')
      .all(scopeKey) as Array<{ id: string; role: string; content: string }>;
    sourceLines = msgs.reverse().map((m) => `${m.role}: ${redactSecrets(m.content).slice(0, 160)}`);
    title = `Chat Summary`;
  } else if (level === 'topic') {
    const mems = db
      .prepare(
        "SELECT id, title, content FROM memories WHERE topic = ? AND is_enabled = 1 AND is_archived = 0 AND consent_status = 'approved' ORDER BY importance DESC LIMIT 8"
      )
      .all(scopeKey) as Array<{ id: string; title: string; content: string }>;
    sourceLines = mems.map((m) => `${m.title}: ${m.content.slice(0, 140)}`);
    title = `Topic: ${scopeKey}`;
  } else {
    const mems = db
      .prepare(
        "SELECT id, title, content FROM memories WHERE memory_type IN ('personal', 'long_term') AND is_enabled = 1 AND is_archived = 0 AND consent_status = 'approved' ORDER BY importance DESC LIMIT 10"
      )
      .all() as Array<{ id: string; title: string; content: string }>;
    sourceLines = mems.map((m) => `${m.title}: ${m.content.slice(0, 140)}`);
    title = 'Long-Term User Profile & Goals';
  }

  if (sourceLines.length === 0) {
    return { summary: null, skippedReason: 'no_source_data' };
  }

  const sourceHash = computeSourceHash(['ai', ...sourceLines]);
  const existing = db
    .prepare('SELECT * FROM memory_summaries WHERE level = ? AND scope_key = ?')
    .get(level, scopeKey) as unknown as MemorySummary | undefined;

  if (existing && existing.source_hash === sourceHash) {
    return { summary: existing, skippedReason: 'unchanged_source_hash' };
  }

  const ai = new GoogleGenAI({ apiKey: keyPool[0] });
  const resp = await ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents: `Compress these notes into 1-2 short factual sentences (<= 260 chars total). Preserve dates, names, and key decisions. Omit greetings/filler.\n\n${sourceLines.join('\n')}`,
    config: { temperature: 0.1, maxOutputTokens: 120 },
  });

  const promptTokens = resp.usageMetadata?.promptTokenCount ?? 0;
  const completionTokens = resp.usageMetadata?.candidatesTokenCount ?? 0;
  const text = (resp.text || '').trim();
  if (!text) {
    return { summary: null, skippedReason: 'empty_ai_summary' };
  }

  const saved = upsertSummaryRow({
    level,
    scopeKey,
    title,
    summaryText: text,
    sourceHash,
    generatedBy: 'ai',
  });

  recordMemoryAudit({
    operation: 'summarize',
    details: { level, scopeKey, model: 'gemini-3.5-flash-lite' },
    measuredPromptTokens: promptTokens,
    measuredCompletionTokens: completionTokens,
  });

  return { summary: saved };
}
