import {
  getDb,
  getMemoryRevision,
  listMemoryPermissions,
  recordMemoryAudit,
  searchMemoriesFts,
  touchMemoryAccess,
} from '../../../database/db.ts';
import type { MemoryItem, MemoryLink, MemorySummary } from '../../types/kitsu.ts';
import { estimateTokens } from './sensitiveFilter.ts';

export interface BuiltMemoryContext {
  contextText: string;
  selectedMemories: MemoryItem[];
  estimatedTokens: number;
  budgetTokens: number;
  cacheHit: boolean;
  queryType: 'greeting_skip' | 'standard' | 'memory_deep';
}

interface CachedContextEntry {
  revision: number;
  built: Omit<BuiltMemoryContext, 'cacheHit'>;
}

const MAX_CONTEXT_CACHE = 64;
const contextCache = new Map<string, CachedContextEntry>();

const GREETING_ONLY_RX =
  /^(?:hi|hello|hey|yo|ok|okay|k|thanks|thank you|thx|bye|good morning|good night|assalamualaikum|salam|ki khobor|kemon acho|hy|hm|hmm)[!.\s?]*$/i;

const DEEP_MEMORY_QUERY_RX =
  /\b(?:remember|memory|memories|forgot|remind|last time|earlier|previous|before|my project|who am i|what do you know|amar|mone ache|kichu mone)\b/i;

function getCacheKey(query: string, conversationId: string | undefined, budget: number): string {
  const normalized = query.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 180);
  return `${conversationId || 'global'}::${budget}::${normalized}`;
}

function tokenize(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{N}_-]/gu, ''))
    .filter((t) => t.length >= 2);
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const tok of a) {
    if (b.has(tok)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function daysSince(iso: string): number {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 0;
  return ms / (1000 * 60 * 60 * 24);
}

export class MemoryContextBuilder {
  static build(params: {
    query: string;
    conversationId?: string;
    memoryEnabled: boolean;
    defaultBudgetTokens?: number;
    skipAudit?: boolean;
  }): BuiltMemoryContext {
    const cleanQuery = params.query.trim();
    const baseBudget = Math.min(800, Math.max(80, params.defaultBudgetTokens ?? 240));

    if (!params.memoryEnabled || !cleanQuery) {
      return {
        contextText: '',
        selectedMemories: [],
        estimatedTokens: 0,
        budgetTokens: 0,
        cacheHit: false,
        queryType: 'greeting_skip',
      };
    }

    const isGreetingOnly = GREETING_ONLY_RX.test(cleanQuery);
    const isDeepMemoryQuery = DEEP_MEMORY_QUERY_RX.test(cleanQuery);
    const queryType: BuiltMemoryContext['queryType'] = isDeepMemoryQuery
      ? 'memory_deep'
      : isGreetingOnly
        ? 'greeting_skip'
        : 'standard';

    // Zero-token fast path for simple acknowledgements / greetings unless standing instructions exist
    if (isGreetingOnly) {
      if (!params.skipAudit) {
        recordMemoryAudit({
          operation: 'retrieve',
          details: { queryType: 'greeting_skip' },
          retrievedCount: 0,
          contextTokensEst: 0,
          cacheHit: true,
        });
      }
      return {
        contextText: '',
        selectedMemories: [],
        estimatedTokens: 0,
        budgetTokens: 0,
        cacheHit: true,
        queryType: 'greeting_skip',
      };
    }

    const effectiveBudget = isDeepMemoryQuery ? Math.min(600, Math.round(baseBudget * 1.9)) : baseBudget;
    const revision = getMemoryRevision();
    const cacheKey = getCacheKey(cleanQuery, params.conversationId, effectiveBudget);
    const cached = contextCache.get(cacheKey);

    if (cached && cached.revision === revision) {
      contextCache.delete(cacheKey);
      contextCache.set(cacheKey, cached);
      if (!params.skipAudit) {
        recordMemoryAudit({
          operation: 'retrieve',
          details: { queryType, cached: true },
          retrievedCount: cached.built.selectedMemories.length,
          contextTokensEst: cached.built.estimatedTokens,
          cacheHit: true,
        });
      }
      return { ...cached.built, cacheHit: true };
    }

    const db = getDb();
    const permissions = listMemoryPermissions();
    const allowedScopes = new Set(permissions.filter((p) => p.allowed === 1).map((p) => p.scope));
    const nowIso = new Date().toISOString();

    // 1. Local FTS5 search
    const ftsCandidates = searchMemoriesFts(cleanQuery, isDeepMemoryQuery ? 24 : 16);

    // 2. Always pull high-importance standing instructions, active working state for this conversation, and core profile
    const coreCandidates = db
      .prepare(
        `SELECT id, category, memory_type, title, content, tags,
                importance, confidence, topic, emotional_valence,
                is_sensitive, consent_status, expires_at, last_accessed_at,
                access_count, is_archived, is_enabled, source_conversation_id,
                created_at, updated_at
         FROM memories
         WHERE is_enabled = 1
           AND is_archived = 0
           AND consent_status = 'approved'
           AND (expires_at IS NULL OR expires_at > ?)
           AND (
             category = 'important_instructions'
             OR (memory_type = 'working' AND source_conversation_id = ?)
             OR (memory_type IN ('personal', 'long_term') AND importance >= 7)
           )
         ORDER BY importance DESC, updated_at DESC
         LIMIT 16`
      )
      .all(nowIso, params.conversationId || '') as unknown as MemoryItem[];

    const candidateMap = new Map<string, { item: MemoryItem; ftsBoost: number; linkBoost: number }>();

    ftsCandidates.forEach((m, idx) => {
      const scope = m.memory_type || 'long_term';
      if (!allowedScopes.has(scope)) return;
      if (m.is_sensitive === 1 && !allowedScopes.has('sensitive_pii')) return;
      if (m.expires_at && m.expires_at <= nowIso) return;
      const rankBoost = Math.max(2, 12 - idx * 0.7);
      candidateMap.set(m.id, { item: m, ftsBoost: rankBoost, linkBoost: 0 });
    });

    for (const m of coreCandidates) {
      const scope = m.memory_type || 'long_term';
      if (!allowedScopes.has(scope)) continue;
      if (m.is_sensitive === 1 && !allowedScopes.has('sensitive_pii')) continue;
      if (!candidateMap.has(m.id)) {
        candidateMap.set(m.id, { item: m, ftsBoost: 0, linkBoost: 0 });
      }
    }

    // 3. Associative Memory: expand 1 hop via memory_links from top FTS seeds
    if (allowedScopes.has('associative') && ftsCandidates.length > 0) {
      const seedIds = ftsCandidates.slice(0, 4).map((m) => m.id);
      const placeholders = seedIds.map(() => '?').join(',');
      const links = db
        .prepare(
          `SELECT * FROM memory_links
           WHERE relation_type != 'contradicts'
             AND (source_memory_id IN (${placeholders}) OR target_memory_id IN (${placeholders}))
           ORDER BY strength DESC
           LIMIT 10`
        )
        .all(...seedIds, ...seedIds) as unknown as MemoryLink[];

      const linkedIds = new Set<string>();
      for (const l of links) {
        if (!candidateMap.has(l.source_memory_id)) linkedIds.add(l.source_memory_id);
        if (!candidateMap.has(l.target_memory_id)) linkedIds.add(l.target_memory_id);
      }
      if (linkedIds.size > 0) {
        const lIds = Array.from(linkedIds);
        const lPh = lIds.map(() => '?').join(',');
        const linkedRows = db
          .prepare(
            `SELECT id, category, memory_type, title, content, tags,
                    importance, confidence, topic, emotional_valence,
                    is_sensitive, consent_status, expires_at, last_accessed_at,
                    access_count, is_archived, is_enabled, source_conversation_id,
                    created_at, updated_at
             FROM memories
             WHERE id IN (${lPh})
               AND is_enabled = 1 AND is_archived = 0 AND consent_status = 'approved'`
          )
          .all(...lIds) as unknown as MemoryItem[];
        for (const lm of linkedRows) {
          const scope = lm.memory_type || 'long_term';
          if (!allowedScopes.has(scope)) continue;
          if (lm.is_sensitive === 1 && !allowedScopes.has('sensitive_pii')) continue;
          if (lm.expires_at && lm.expires_at <= nowIso) continue;
          candidateMap.set(lm.id, { item: lm, ftsBoost: 0, linkBoost: 4.5 });
        }
      }
    }

    // 4. Multi-factor ranking (relevance, importance, recency, confidence, associative link)
    const queryTokens = tokenize(cleanQuery);
    const ranked = Array.from(candidateMap.values())
      .map(({ item, ftsBoost, linkBoost }) => {
        const hayTokens = tokenize(`${item.title} ${item.content} ${item.tags} ${item.topic || ''}`);
        let overlapHits = 0;
        for (const t of queryTokens) {
          if (hayTokens.has(t)) overlapHits += 1;
        }
        const importanceScore = (item.importance ?? 5) * 0.9;
        const confidenceScore = (item.confidence ?? 0.85) * 2.0;
        const ageDays = daysSince(item.updated_at || item.created_at);
        const recencyScore = Math.max(0, 3.0 - ageDays * 0.08);
        const workingBonus =
          item.memory_type === 'working' && item.source_conversation_id === params.conversationId ? 5.0 : 0;
        const instructionBonus = item.category === 'important_instructions' ? 3.5 : 0;
        const relevanceScore = ftsBoost + overlapHits * 3.2 + linkBoost;

        const totalScore =
          relevanceScore + importanceScore + confidenceScore + recencyScore + workingBonus + instructionBonus;
        return { item, totalScore, relevanceScore, hasCoreBonus: instructionBonus > 0 || workingBonus > 0 };
      })
      .filter((r) => r.relevanceScore > 0 || r.hasCoreBonus || (isDeepMemoryQuery && (r.item.importance ?? 5) >= 6));

    ranked.sort((a, b) => b.totalScore - a.totalScore);

    // 5. Deduplicate & pack strictly inside the token budget
    const selected: MemoryItem[] = [];
    const seenTokens: Array<Set<string>> = [];
    let usedTokens = 0;

    // Include compact long-term or conversation summary if relevant and budget permits
    const summaries = db
      .prepare(
        `SELECT * FROM memory_summaries
         WHERE (level = 'long_term' OR (level = 'conversation' AND scope_key = ?))
           AND length(summary_text) > 0
         ORDER BY level ASC, updated_at DESC
         LIMIT 2`
      )
      .all(params.conversationId || '') as unknown as MemorySummary[];

    const profileLines: string[] = [];
    const projectLines: string[] = [];
    const decisionLines: string[] = [];
    const relevantLines: string[] = [];
    const emotionLines: string[] = [];

    for (const s of summaries) {
      const sumLine = `${s.summary_text.slice(0, 180)} [ref:sum:${s.scope_key.slice(0, 8)}]`;
      const t = estimateTokens(sumLine);
      if (usedTokens + t <= Math.round(effectiveBudget * 0.4)) {
        decisionLines.push(sumLine);
        usedTokens += t;
      }
    }

    for (const entry of ranked) {
      const m = entry.item;
      const mTokens = tokenize(`${m.title} ${m.content}`);
      const isNearDup = seenTokens.some((prev) => jaccardSimilarity(prev, mTokens) > 0.78);
      if (isNearDup) continue;

      const compactContent = m.content.replace(/\s+/g, ' ').trim().slice(0, 150);
      const line = `${m.title}: ${compactContent} [ref:${m.id.slice(0, 8)}]`;
      const lineTokens = estimateTokens(line) + 4;

      if (usedTokens + lineTokens > effectiveBudget && selected.length > 0) {
        continue;
      }
      if (usedTokens + lineTokens > effectiveBudget + 30) {
        break;
      }

      selected.push(m);
      seenTokens.push(mTokens);
      usedTokens += lineTokens;

      if (m.memory_type === 'personal' || m.category === 'user_preferences') {
        profileLines.push(line);
      } else if (m.category === 'ongoing_projects' || m.topic === 'project') {
        projectLines.push(line);
      } else if (m.memory_type === 'emotional') {
        emotionLines.push(line);
      } else {
        relevantLines.push(line);
      }

      if (selected.length >= (isDeepMemoryQuery ? 10 : 6)) break;
    }

    const sections: string[] = [];
    if (profileLines.length > 0) {
      sections.push(`USER PROFILE:\n${profileLines.join('\n')}`);
    }
    if (projectLines.length > 0) {
      sections.push(`ACTIVE PROJECT:\n${projectLines.join('\n')}`);
    }
    if (decisionLines.length > 0) {
      sections.push(`LAST DECISION:\n${decisionLines.join('\n')}`);
    }
    if (emotionLines.length > 0) {
      sections.push(`EMOTIONAL CONTEXT:\n${emotionLines.join('\n')}`);
    }
    if (relevantLines.length > 0) {
      sections.push(`RELEVANT MEMORY:\n${relevantLines.join('\n')}`);
    }

    const contextText = sections.join('\n\n');
    const estimatedTokens = estimateTokens(contextText);

    if (selected.length > 0) {
      touchMemoryAccess(selected.map((m) => m.id));
    }

    const built: Omit<BuiltMemoryContext, 'cacheHit'> = {
      contextText,
      selectedMemories: selected,
      estimatedTokens,
      budgetTokens: effectiveBudget,
      queryType,
    };

    if (contextCache.size >= MAX_CONTEXT_CACHE) {
      const oldest = contextCache.keys().next().value;
      if (oldest) contextCache.delete(oldest);
    }
    contextCache.set(cacheKey, { revision, built });

    if (!params.skipAudit) {
      recordMemoryAudit({
        operation: 'retrieve',
        details: { queryType, budgetTokens: effectiveBudget, summaryCount: decisionLines.length },
        retrievedCount: selected.length,
        contextTokensEst: estimatedTokens,
        cacheHit: false,
      });
    }

    return { ...built, cacheHit: false };
  }
}
