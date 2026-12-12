import {
  bumpMemoryRevision,
  createMemoryLink,
  getDb,
  listMemoryTopics,
  recordMemoryAudit,
  refreshAllMemoryTopicCounts,
  updateMemory,
} from '../../../database/db.ts';
import type { MemoryItem } from '../../types/kitsu.ts';
import {
  PREFERENCE_SLOT_TITLES,
  classifyPreferenceSlot,
  mergeCommaList,
  processQueuedAiExtractions,
} from './memoryPipeline.ts';
import {
  summarizeConversationLocal,
  summarizeLongTermLocal,
  summarizeTopicLocal,
} from './memorySummarizer.ts';

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/\s+/)
      .map((t) => t.replace(/[^\p{L}\p{M}\p{N}_-]/gu, ''))
      .filter((t) => t.length >= 2)
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) {
    if (b.has(t)) inter += 1;
  }
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

export interface ConsolidationResult {
  expired: number;
  merged: number;
  linked: number;
  summariesUpdated: number;
  aiProcessed: number;
  aiSaved: number;
}

/**
 * Incremental background/event-driven memory consolidation.
 * Runs locally with 0 AI calls unless `runAiBatch: true` is explicitly requested.
 */
export async function runIncrementalConsolidation(options?: {
  runAiBatch?: boolean;
  conversationId?: string;
}): Promise<ConsolidationResult> {
  const db = getDb();
  const nowIso = new Date().toISOString();

  // 1. Archive expired Working Memories
  const expireRes = db
    .prepare(
      `UPDATE memories
       SET is_archived = 1, updated_at = ?
       WHERE memory_type = 'working'
         AND expires_at IS NOT NULL
         AND expires_at <= ?
         AND is_archived = 0`
    )
    .run(nowIso, nowIso);
  const expired = Number(expireRes.changes) || 0;
  if (expired > 0) {
    db.prepare(
      'DELETE FROM memories_fts WHERE memory_id IN (SELECT id FROM memories WHERE is_archived = 1)'
    ).run();
  }

  // 2a. Merge fragmented legacy/duplicate personal preference rows into canonical compact slots
  const personalPrefRows = db
    .prepare(
      `SELECT id, category, memory_type, title, content, tags, importance, confidence, updated_at
       FROM memories
       WHERE is_archived = 0
         AND is_enabled = 1
         AND consent_status = 'approved'
         AND (memory_type = 'personal' OR category = 'user_preferences')
       ORDER BY updated_at DESC
       LIMIT 80`
    )
    .all() as unknown as Array<
    Pick<
      MemoryItem,
      'id' | 'category' | 'memory_type' | 'title' | 'content' | 'tags' | 'importance' | 'confidence' | 'updated_at'
    >
  >;

  const slotPrimaryByTitle = new Map<string, (typeof personalPrefRows)[number]>();
  const archivedIds = new Set<string>();
  let merged = 0;

  for (const row of personalPrefRows) {
    if (row.title === 'User Name') {
      if (slotPrimaryByTitle.has('User Name')) {
        archivedIds.add(row.id);
        merged += 1;
        db.prepare('UPDATE memories SET is_archived = 1, updated_at = ? WHERE id = ?').run(
          nowIso,
          row.id
        );
        db.prepare('DELETE FROM memories_fts WHERE memory_id = ?').run(row.id);
      } else {
        slotPrimaryByTitle.set('User Name', row);
      }
      continue;
    }

    const isDislike =
      row.title === 'Dislikes & Avoid' ||
      /\b(?:hate|dislike|opochondo|avoid|pochondo na)\b/i.test(`${row.title} ${row.content}`);
    const classified = classifyPreferenceSlot(`${row.title} ${row.content}`, isDislike);
    const looksLikeGenericPref =
      /(?:preference|like|dislike|favou?rite|avoid|choice|hobby|food|colou?r|music|style)/i.test(
        row.title
      ) || /^(?:Preference|Likes?|Dislikes?|Avoid|Favorites?):/i.test(row.content);

    // Keep custom non-preference personal memories (e.g. "Daily Routine", "Sleep Schedule") intact
    if (
      !PREFERENCE_SLOT_TITLES.has(row.title) &&
      classified.title === 'Likes & Favorites' &&
      !looksLikeGenericPref
    ) {
      continue;
    }

    const canonicalTitle = PREFERENCE_SLOT_TITLES.has(row.title) ? row.title : classified.title;

    const existingPrimary = slotPrimaryByTitle.get(canonicalTitle);
    const cleanItems = row.content
      .replace(/^(?:Preference|Likes?|Dislikes?|Avoid):\s*/i, '')
      .split(/[;,]/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (!existingPrimary) {
      if (row.title !== canonicalTitle && cleanItems.length > 0) {
        const compacted = mergeCommaList('', cleanItems);
        updateMemory(row.id, { title: canonicalTitle, content: compacted });
        slotPrimaryByTitle.set(canonicalTitle, { ...row, title: canonicalTitle, content: compacted });
      } else {
        slotPrimaryByTitle.set(canonicalTitle, row);
      }
      continue;
    }

    if (cleanItems.length > 0) {
      const mergedContent = mergeCommaList(existingPrimary.content, cleanItems);
      updateMemory(existingPrimary.id, {
        content: mergedContent,
        importance: Math.max(existingPrimary.importance || 6, row.importance || 6),
      });
      existingPrimary.content = mergedContent;
    }

    archivedIds.add(row.id);
    merged += 1;
    db.prepare('UPDATE memories SET is_archived = 1, updated_at = ? WHERE id = ?').run(
      nowIso,
      row.id
    );
    db.prepare('DELETE FROM memories_fts WHERE memory_id = ?').run(row.id);
    createMemoryLink({
      sourceMemoryId: existingPrimary.id,
      targetMemoryId: row.id,
      relationType: 'updates',
      strength: 0.95,
    });
  }

  // 2b. Deduplicate near-identical active memories within the same layer (excluding working)
  const active = db
    .prepare(
      `SELECT id, category, memory_type, title, content, tags,
              importance, confidence, topic, emotional_valence,
              is_sensitive, consent_status, expires_at, last_accessed_at,
              access_count, is_archived, is_enabled, source_conversation_id,
              created_at, updated_at
       FROM memories
       WHERE is_archived = 0 AND memory_type != 'working'
       ORDER BY importance DESC, updated_at DESC
       LIMIT 120`
    )
    .all() as unknown as MemoryItem[];

  const tokenized = active.map((m) => ({
    item: m,
    tokens: tokenize(`${m.title} ${m.content}`),
  }));

  for (let i = 0; i < tokenized.length; i++) {
    const a = tokenized[i];
    if (archivedIds.has(a.item.id)) continue;

    for (let j = i + 1; j < tokenized.length; j++) {
      const b = tokenized[j];
      if (archivedIds.has(b.item.id)) continue;
      if (a.item.memory_type !== b.item.memory_type) continue;

      if (jaccard(a.tokens, b.tokens) >= 0.82) {
        archivedIds.add(b.item.id);
        merged += 1;
        db.prepare('UPDATE memories SET is_archived = 1, updated_at = ? WHERE id = ?').run(
          nowIso,
          b.item.id
        );
        db.prepare('DELETE FROM memories_fts WHERE memory_id = ?').run(b.item.id);
        createMemoryLink({
          sourceMemoryId: a.item.id,
          targetMemoryId: b.item.id,
          relationType: 'updates',
          strength: 0.95,
        });
      }
    }
  }

  // 3. Associative linking among recent active memories sharing topic
  let linked = 0;
  const remaining = active.filter((m) => !archivedIds.has(m.id)).slice(0, 30);
  const byTopic = new Map<string, MemoryItem[]>();
  for (const m of remaining) {
    const t = m.topic || 'general';
    if (t === 'general') continue;
    const list = byTopic.get(t) ?? [];
    list.push(m);
    byTopic.set(t, list);
  }
  for (const group of byTopic.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < Math.min(group.length - 1, 3); i++) {
      const res = createMemoryLink({
        sourceMemoryId: group[i].id,
        targetMemoryId: group[i + 1].id,
        relationType: 'related_to',
        strength: 0.7,
      });
      if (res) linked += 1;
    }
  }

  if (expired > 0 || merged > 0) {
    refreshAllMemoryTopicCounts(db, nowIso);
  }

  // 4. Refresh stale deterministic summaries (skipped automatically if source_hash unchanged)
  let summariesUpdated = 0;
  if (options?.conversationId) {
    const res = summarizeConversationLocal(options.conversationId);
    if (res.updated) summariesUpdated += 1;
  } else {
    const recentConvs = db
      .prepare('SELECT id FROM conversations ORDER BY updated_at DESC LIMIT 5')
      .all() as Array<{ id: string }>;
    for (const c of recentConvs) {
      const res = summarizeConversationLocal(c.id);
      if (res.updated) summariesUpdated += 1;
    }
  }

  const topics = listMemoryTopics().slice(0, 12);
  for (const t of topics) {
    const res = summarizeTopicLocal(t.slug);
    if (res.updated) summariesUpdated += 1;
  }

  const ltRes = summarizeLongTermLocal();
  if (ltRes.updated) summariesUpdated += 1;

  // 5. Optional queued AI batch extraction (never runs automatically on startup)
  let aiProcessed = 0;
  let aiSaved = 0;
  if (options?.runAiBatch) {
    const batchRes = await processQueuedAiExtractions(6);
    aiProcessed = batchRes.processed;
    aiSaved = batchRes.saved;
  }

  if (expired > 0 || merged > 0 || summariesUpdated > 0) {
    bumpMemoryRevision();
  }

  const result: ConsolidationResult = {
    expired,
    merged,
    linked,
    summariesUpdated,
    aiProcessed,
    aiSaved,
  };

  recordMemoryAudit({
    operation: 'consolidate',
    details: { ...result, runAiBatch: Boolean(options?.runAiBatch) },
  });

  return result;
}

const lastScheduledByConv = new Map<string, number>();
const CONSOLIDATION_COOLDOWN_MS = 2 * 60 * 1000;

/**
 * Event-driven local-only consolidation triggered cleanly after a conversation exchange.
 * Throttled so it never wastes CPU or blocks streaming.
 */
export function scheduleConversationConsolidation(conversationId: string): void {
  const now = Date.now();
  const lastRun = lastScheduledByConv.get(conversationId) ?? 0;
  if (now - lastRun < CONSOLIDATION_COOLDOWN_MS) {
    return;
  }
  lastScheduledByConv.set(conversationId, now);
  setTimeout(() => {
    void runIncrementalConsolidation({ runAiBatch: false, conversationId }).catch(() => {
      // ignore non-critical background consolidation failures
    });
  }, 1500);
}
