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
  /\b(?:remember|memory|memories|forgot|remind|last time|earlier|previous|before|my project|who am i|what do you know|amar|mone ache|kichu mone|somporke)\b|মনে আছে|মনে রাখ|আমার সম্পর্কে|আমি কে/i;

const PREFERENCE_QUERY_RX =
  /\b(?:suggest|recommend|suggestion|favorite|favourite|prefer|like|likes|love|hate|dislike|avoid|allergy|allergic|for me|gift|eat|food|drink|dinner|lunch|breakfast|snack|coffee|tea|color|colour|song|music|playlist|movie|film|anime|series|game|hobby|book|style|amar jonno|ki khabo|khete|posondo|pochondo|opochondo|priyo|bhalo lage|valo lage|rong|khabar|gaan|khela|boi)\b|পছন্দ|অপছন্দ|প্রিয়|প্রিয়|ভালো লাগে|ভাল লাগে|খাবার|খাবো|খেতে|রঙ|রং|গান|সিনেমা|গেম|সাজেস্ট|আমার কী/i;

const BILINGUAL_SYNONYMS: Array<{ rx: RegExp; expansions: string[] }> = [
  {
    rx: /\b(?:khabar|khabo|khete|khai|eat|meal|food|drink|hungry|dinner|lunch|breakfast)\b|খাবার|খাবো|খেতে/,
    expansions: ['food', 'drink', 'likes'],
  },
  { rx: /\b(?:rong|ronge|colou?r)\b|রঙ|রং/, expansions: ['color', 'style', 'likes'] },
  { rx: /\b(?:gaan|shuni|song|music|playlist|singer)\b|গান|শুনতে/, expansions: ['music', 'media', 'hobby'] },
  { rx: /\b(?:cinema|movie|film|anime|natok|series|dekhi)\b|সিনেমা|মুভি|অ্যানিমে/, expansions: ['media', 'hobby', 'likes'] },
  { rx: /\b(?:khela|game|gaming|sport|hobby|shokh)\b|গেম|খেলা|শখ/, expansions: ['hobby', 'media', 'likes'] },
  {
    rx: /\b(?:posondo|pochondo|posondho|priyo|bhalo|valo|favorite|favourite|like|prefer)\b|পছন্দ|প্রিয়|প্রিয়|ভালো/,
    expansions: ['preference', 'likes', 'favorite'],
  },
  {
    rx: /\b(?:opochondo|oposondo|hate|dislike|avoid|allergy|allergic)\b|অপছন্দ/,
    expansions: ['dislike', 'avoid'],
  },
  { rx: /\b(?:nam|name|identity|who)\b|নাম/, expansions: ['name', 'profile'] },
  { rx: /\b(?:reply|talk|speak|bangla|banglish|english|language)\b|বাংলা|বাংলিশ/, expansions: ['reply', 'style'] },
  { rx: /\b(?:suggest|recommend|amar jonno|for me)\b|সাজেস্ট/, expansions: ['preference', 'likes', 'dislike'] },
];

function getCacheKey(query: string, conversationId: string | undefined, budget: number): string {
  const normalized = query.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 180);
  return `${conversationId || 'global'}::${budget}::${normalized}`;
}

function tokenize(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{M}\p{N}_-]/gu, ''))
    .filter((t) => t.length >= 2);
  return new Set(tokens);
}

function expandQueryTokens(rawQuery: string): Set<string> {
  const tokens = tokenize(rawQuery);
  for (const rule of BILINGUAL_SYNONYMS) {
    if (rule.rx.test(rawQuery)) {
      for (const exp of rule.expansions) tokens.add(exp);
    }
  }
  return tokens;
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

function compactSlotTitle(title: string): string {
  return title
    .replace(/^Likes:\s*/i, '')
    .replace(/^User\s+/i, '')
    .replace(/^Preference:\s*/i, '')
    .trim();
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
    const isPreferenceQuery = PREFERENCE_QUERY_RX.test(cleanQuery);

    const queryType: BuiltMemoryContext['queryType'] =
      isDeepMemoryQuery || isPreferenceQuery
        ? 'memory_deep'
        : isGreetingOnly
          ? 'greeting_skip'
          : 'standard';

    // Zero-token fast path for simple acknowledgements / greetings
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

    // Keep standard queries extra lean; expand budget modestly only when recalling/suggesting
    const effectiveBudget =
      isDeepMemoryQuery
        ? Math.min(480, Math.round(baseBudget * 1.45))
        : isPreferenceQuery
          ? Math.min(340, Math.round(baseBudget * 1.15))
          : Math.min(baseBudget, 180);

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
    const piiPerm = permissions.find((p) => p.scope === 'sensitive_pii');
    const piiHardBlocked = piiPerm ? piiPerm.allowed === 0 && piiPerm.requires_confirmation === 0 : true;
    const nowIso = new Date().toISOString();

    // 1. Local FTS5 search + bilingual keyword hints
    const queryTokens = expandQueryTokens(cleanQuery);
    const ftsQueryParts = [cleanQuery];
    for (const rule of BILINGUAL_SYNONYMS) {
      if (rule.rx.test(cleanQuery)) {
        ftsQueryParts.push(rule.expansions.join(' '));
      }
    }
    const ftsCandidates = searchMemoriesFts(
      ftsQueryParts.join(' '),
      isDeepMemoryQuery || isPreferenceQuery ? 24 : 14
    );

    // 2. Always consider standing rules, active working focus, and core personal preferences
    const personalMinImp = isDeepMemoryQuery ? 4 : 6;
    const longTermMinImp = isDeepMemoryQuery ? 5 : 7;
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
             OR (memory_type = 'personal' AND importance >= ?)
             OR (memory_type = 'long_term' AND importance >= ?)
             OR (? = 1 AND memory_type = 'episodic' AND importance >= 5)
           )
         ORDER BY importance DESC, updated_at DESC
         LIMIT 24`
      )
      .all(
        nowIso,
        params.conversationId || '',
        personalMinImp,
        longTermMinImp,
        isDeepMemoryQuery ? 1 : 0
      ) as unknown as MemoryItem[];

    const candidateMap = new Map<string, { item: MemoryItem; ftsBoost: number; linkBoost: number }>();

    ftsCandidates.forEach((m, idx) => {
      const scope = m.memory_type || 'long_term';
      if (!allowedScopes.has(scope)) return;
      if (m.is_sensitive === 1 && piiHardBlocked) return;
      if (m.expires_at && m.expires_at <= nowIso) return;
      const rankBoost = Math.max(2, 12 - idx * 0.7);
      candidateMap.set(m.id, { item: m, ftsBoost: rankBoost, linkBoost: 0 });
    });

    for (const m of coreCandidates) {
      const scope = m.memory_type || 'long_term';
      if (!allowedScopes.has(scope)) continue;
      if (m.is_sensitive === 1 && piiHardBlocked) continue;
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
           LIMIT 8`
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
          if (lm.is_sensitive === 1 && piiHardBlocked) continue;
          if (lm.expires_at && lm.expires_at <= nowIso) continue;
          candidateMap.set(lm.id, { item: lm, ftsBoost: 0, linkBoost: 4.5 });
        }
      }
    }

    // 4. Multi-factor ranking (relevance, preference-intent boost, importance, recency, confidence)
    const ranked = Array.from(candidateMap.values())
      .map(({ item, ftsBoost, linkBoost }) => {
        const hayTokens = tokenize(`${item.title} ${item.content} ${item.tags} ${item.topic || ''}`);
        let overlapHits = 0;
        for (const t of queryTokens) {
          if (hayTokens.has(t)) overlapHits += 1;
        }
        const isPrefOrProfile =
          item.memory_type === 'personal' || item.category === 'user_preferences';
        const importanceScore = (item.importance ?? 5) * 0.9;
        const confidenceScore = (item.confidence ?? 0.85) * 2.0;
        const ageDays = daysSince(item.updated_at || item.created_at);
        const recencyScore = Math.max(0, 3.0 - ageDays * 0.08);
        const workingBonus =
          item.memory_type === 'working' && item.source_conversation_id === params.conversationId
            ? 4.0
            : 0;
        const instructionBonus = item.category === 'important_instructions' ? 4.0 : 0;
        const preferenceIntentBonus =
          isPrefOrProfile && (isPreferenceQuery || isDeepMemoryQuery)
            ? 5.5
            : isPrefOrProfile && (item.importance ?? 5) >= 7
              ? 1.5
              : 0;
        const relevanceScore = ftsBoost + overlapHits * 3.2 + linkBoost;

        const totalScore =
          relevanceScore +
          importanceScore +
          confidenceScore +
          recencyScore +
          workingBonus +
          instructionBonus +
          preferenceIntentBonus;

        return {
          item,
          totalScore,
          relevanceScore,
          isPrefOrProfile,
          hasCoreBonus: instructionBonus > 0 || workingBonus > 0 || isPrefOrProfile,
        };
      })
      .filter(
        (r) =>
          r.relevanceScore > 0 ||
          r.hasCoreBonus ||
          ((isDeepMemoryQuery || isPreferenceQuery) && (r.item.importance ?? 5) >= 6)
      );

    ranked.sort((a, b) => b.totalScore - a.totalScore);

    // 5. Deduplicate & pack strictly inside compact token budget (no verbose [ref:...] noise)
    const selected: MemoryItem[] = [];
    const seenTokens: Array<Set<string>> = [];

    const prefSegments: string[] = [];
    const dislikeSegments: string[] = [];
    const projectSegments: string[] = [];
    const otherSegments: string[] = [];

    const renderContextLines = (): string => {
      const out: string[] = [];
      if (prefSegments.length > 0) out.push(`PREFS: ${prefSegments.join(' | ')}`);
      if (dislikeSegments.length > 0) out.push(`AVOID: ${dislikeSegments.join(', ')}`);
      if (projectSegments.length > 0) out.push(`PROJECTS: ${projectSegments.join(' | ')}`);
      if (otherSegments.length > 0) out.push(`CONTEXT: ${otherSegments.join(' | ')}`);
      return out.join('\n');
    };

    const maxItems = isDeepMemoryQuery || isPreferenceQuery ? 10 : 5;
    const prefTokenCap =
      isDeepMemoryQuery || isPreferenceQuery
        ? Math.round(effectiveBudget * 0.72)
        : Math.round(effectiveBudget * 0.55);
    let prefTokensUsed = 0;

    for (const entry of ranked) {
      const m = entry.item;
      const mTokens = tokenize(`${m.title} ${m.content}`);
      const isNearDup = seenTokens.some((prev) => jaccardSimilarity(prev, mTokens) > 0.8);
      if (isNearDup) continue;

      const isDislike = m.title === 'Dislikes & Avoid' || /\bdislike\b/i.test(m.tags || '');
      const cleanLabel = compactSlotTitle(m.title);
      const compactVal = m.content
        .replace(/^(?:Preference|Likes?|Dislikes?|Avoid):\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, entry.isPrefOrProfile ? 130 : 120);

      let segment =
        m.title === 'User Name'
          ? `Name: ${compactVal}`
          : entry.isPrefOrProfile && !isDislike
            ? `${cleanLabel}: ${compactVal}`
            : isDislike
              ? compactVal
              : `${m.title}: ${compactVal}`;

      const segTokens = estimateTokens(segment) + 2;

      if (entry.isPrefOrProfile && prefTokensUsed + segTokens > prefTokenCap && prefSegments.length > 0) {
        continue;
      }

      const targetBucket = isDislike
        ? dislikeSegments
        : entry.isPrefOrProfile
          ? prefSegments
          : m.category === 'ongoing_projects' || m.topic === 'project'
            ? projectSegments
            : otherSegments;

      // Test exact rendered token footprint before committing
      targetBucket.push(segment);
      let nextEst = estimateTokens(renderContextLines());
      if (nextEst > effectiveBudget) {
        targetBucket.pop();
        if (selected.length === 0) {
          // Fit the single highest-priority memory cleanly within effectiveBudget
          const maxChars = Math.max(40, effectiveBudget * 4 - 20);
          segment = segment.slice(0, maxChars);
          targetBucket.push(segment);
          nextEst = estimateTokens(renderContextLines());
          if (nextEst > effectiveBudget) {
            targetBucket.pop();
            continue;
          }
        } else {
          if (effectiveBudget - estimateTokens(renderContextLines()) < 8) {
            break;
          }
          continue;
        }
      }

      selected.push(m);
      seenTokens.push(mTokens);
      if (entry.isPrefOrProfile) {
        prefTokensUsed += segTokens;
      }

      if (selected.length >= maxItems) break;
    }

    // Only append compact summary when explicitly recalling past context and budget allows
    const currentTokens = estimateTokens(renderContextLines());
    if (isDeepMemoryQuery && currentTokens + 24 <= effectiveBudget) {
      let summaryText: string | undefined;
      if (params.conversationId) {
        const convSummary = db
          .prepare(
            `SELECT summary_text FROM memory_summaries
             WHERE level = 'conversation' AND scope_key = ? AND length(summary_text) > 0
             ORDER BY updated_at DESC LIMIT 1`
          )
          .get(params.conversationId) as Pick<MemorySummary, 'summary_text'> | undefined;
        summaryText = convSummary?.summary_text;
      }
      if (!summaryText) {
        const recentConvSummary = db
          .prepare(
            `SELECT summary_text FROM memory_summaries
             WHERE level IN ('conversation', 'long_term') AND length(summary_text) > 0
             ORDER BY CASE level WHEN 'conversation' THEN 0 ELSE 1 END, updated_at DESC
             LIMIT 1`
          )
          .get() as Pick<MemorySummary, 'summary_text'> | undefined;
        summaryText = recentConvSummary?.summary_text;
      }

      if (summaryText) {
        const sumLine = summaryText.slice(0, 130);
        otherSegments.push(`Recent: ${sumLine}`);
        if (estimateTokens(renderContextLines()) > effectiveBudget) {
          otherSegments.pop();
        }
      }
    }

    const contextText = renderContextLines();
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
        details: { queryType, budgetTokens: effectiveBudget, prefCount: prefSegments.length + dislikeSegments.length },
        retrievedCount: selected.length,
        contextTokensEst: estimatedTokens,
        cacheHit: false,
      });
    }

    return { ...built, cacheHit: false };
  }
}
