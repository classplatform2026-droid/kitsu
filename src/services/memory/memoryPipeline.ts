import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import {
  computeMemoryHash,
  createMemory,
  createMemoryLink,
  getDb,
  getGeminiKeyPool,
  isMemoryScopeAllowed,
  recordMemoryAudit,
  recordMemoryEvent,
  searchMemoriesFts,
  updateMemory,
} from '../../../database/db.ts';
import type {
  KitsuEmotion,
  MemoryCategory,
  MemoryItem,
  MemoryLayerType,
} from '../../types/kitsu.ts';
import { checkMemorySensitivity, redactSecrets } from './sensitiveFilter.ts';

interface ExtractedCandidate {
  title: string;
  content: string;
  category: MemoryCategory;
  memoryType: MemoryLayerType;
  importance: number;
  confidence: number;
  topic: string;
  tags: string;
  emotionalValence: string;
  expiresAt?: string | null;
}

function detectTopic(text: string): string {
  const lower = text.toLowerCase();
  if (/\b(?:react|typescript|code|bug|api|vite|electron|sqlite|app|project|build|feature)\b/.test(lower)) {
    return 'project';
  }
  if (/\b(?:bangla|bengali|banglish|english|language|font|voice|tts)\b/.test(lower)) {
    return 'preferences';
  }
  if (/\b(?:exam|job|interview|birthday|trip|meeting|deadline|family|friend)\b/.test(lower)) {
    return 'life-events';
  }
  if (/\b(?:happy|sad|stress|tired|anxious|excited|proud|lonely|worried|kosto|khushi)\b/.test(lower)) {
    return 'wellbeing';
  }
  return 'general';
}

function isMessageProcessed(messageId: string): boolean {
  const db = getDb();
  const row = db
    .prepare('SELECT id FROM memory_processing_queue WHERE message_id = ?')
    .get(messageId);
  return Boolean(row);
}

function recordQueueEntry(params: {
  conversationId: string;
  messageId: string;
  status: 'pending' | 'processed_local' | 'queued_ai' | 'processed_ai' | 'skipped' | 'failed';
  reason: string;
  payload?: Record<string, unknown>;
}): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO memory_processing_queue (
      id, conversation_id, message_id, status, reason, payload_json, created_at, processed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    params.conversationId,
    params.messageId,
    params.status,
    params.reason,
    JSON.stringify(params.payload || {}),
    now,
    params.status === 'queued_ai' || params.status === 'pending' ? null : now
  );
}

/**
 * Deterministic local rule-based extractor (0 AI tokens).
 */
function extractDeterministicCandidates(
  userText: string,
  detectedEmotion: KitsuEmotion
): {
  candidates: ExtractedCandidate[];
  needsAiBatch: boolean;
  isEpisodicMoment: boolean;
} {
  const text = userText.trim();
  const candidates: ExtractedCandidate[] = [];
  const topic = detectTopic(text);
  let isEpisodicMoment = false;

  // 1. Explicit "remember" / standing instruction
  const rememberMatch =
    /(?:please\s+)?(?:remember\s+(?:that\s+)?|don't\s+forget\s+(?:that\s+)?|mone\s+rakh(?:o|ish|be)\s+)(.{8,220})/i.exec(
      text
    );
  if (rememberMatch) {
    candidates.push({
      title: 'Remembered Note',
      content: rememberMatch[1].trim(),
      category: 'user_approved',
      memoryType: 'long_term',
      importance: 8,
      confidence: 0.95,
      topic,
      tags: `explicit,${topic}`,
      emotionalValence: detectedEmotion,
    });
  }

  // 2. Identity / Name
  const nameMatch = /(?:my\s+name\s+is|call\s+me|i\s+am\s+called|amar\s+nam)\s+([A-Za-z\u0980-\u09FF][A-Za-z\u0980-\u09FF\s.-]{1,35})/i.exec(
    text
  );
  if (nameMatch) {
    candidates.push({
      title: 'User Name',
      content: `User's name is ${nameMatch[1].trim()}.`,
      category: 'user_preferences',
      memoryType: 'personal',
      importance: 9,
      confidence: 0.95,
      topic: 'profile',
      tags: 'name,identity',
      emotionalValence: 'neutral',
    });
  }

  // 3. Language / Style Preferences
  const prefMatch =
    /(?:i\s+(?:prefer|like|love|hate|always\s+want)|please\s+always\s+reply|ami\s+(?:chai|pochondo\s+kori))\s+([^.!?\n]{5,160})/i.exec(
      text
    );
  if (prefMatch) {
    candidates.push({
      title: 'User Preference',
      content: `Preference: ${prefMatch[0].trim()}`,
      category: 'user_preferences',
      memoryType: 'personal',
      importance: 7,
      confidence: 0.88,
      topic: 'preferences',
      tags: `preference,${topic}`,
      emotionalValence: 'neutral',
    });
  }

  // 4. Ongoing Project / Work
  const projMatch =
    /(?:i(?:'m|\s+am)\s+(?:building|working\s+on|developing|studying|preparing\s+for)|my\s+project\s+is)\s+([^.!?\n]{5,180})/i.exec(
      text
    );
  if (projMatch) {
    candidates.push({
      title: 'Active Project',
      content: projMatch[0].trim(),
      category: 'ongoing_projects',
      memoryType: 'long_term',
      importance: 8,
      confidence: 0.9,
      topic: 'project',
      tags: 'project,ongoing',
      emotionalValence: 'neutral',
    });
  }

  // 5. Significant Episodic / Emotional Moment (never permanent personality inference from 1 msg)
  const eventMatch =
    /(?:today\s+i|yesterday\s+i|tomorrow\s+i|my\s+(?:exam|interview|birthday|graduation|trip)|ajke\s+amar)\s+([^.!?\n]{4,180})/i.exec(
      text
    );
  if (eventMatch) {
    isEpisodicMoment = true;
    const isEmotional = ['sad', 'excited', 'caring', 'angry', 'shy'].includes(detectedEmotion);
    candidates.push({
      title: isEmotional ? 'Emotional Moment' : 'Notable Event',
      content: `${new Date().toISOString().slice(0, 10)}: ${eventMatch[0].trim()}`,
      category: 'conversation_facts',
      memoryType: isEmotional ? 'emotional' : 'episodic',
      importance: 6,
      confidence: 0.8,
      topic: 'life-events',
      tags: isEmotional ? `emotional,${detectedEmotion}` : 'episodic,event',
      emotionalValence: detectedEmotion,
    });
  }

  // Only queue ambiguous, information-dense messages for optional batch AI extraction
  const wordCount = text.split(/\s+/).length;
  const needsAiBatch =
    candidates.length === 0 &&
    wordCount >= 18 &&
    !/^(?:how|what|why|when|where|can you|explain|write|fix|debug)\b/i.test(text);

  return { candidates, needsAiBatch, isEpisodicMoment };
}

function saveOrMergeCandidate(
  candidate: ExtractedCandidate,
  conversationId: string
): { action: 'saved' | 'updated' | 'conflict' | 'blocked_secret' | 'blocked_scope'; memory?: MemoryItem } {
  // Privacy & Secret Check
  const sens = checkMemorySensitivity(`${candidate.title} ${candidate.content}`);
  if (sens.hasSecret) {
    recordMemoryAudit({
      operation: 'privacy_block',
      details: { reason: sens.secretReason, scope: candidate.memoryType },
    });
    return { action: 'blocked_secret' };
  }

  const scopePerm = isMemoryScopeAllowed(candidate.memoryType);
  if (!scopePerm.allowed) {
    return { action: 'blocked_scope' };
  }

  let consentStatus: 'approved' | 'pending' = scopePerm.requiresConfirmation ? 'pending' : 'approved';
  let isSensitive = false;
  if (sens.hasSensitivePii) {
    const piiPerm = isMemoryScopeAllowed('sensitive_pii');
    if (!piiPerm.allowed || piiPerm.requiresConfirmation) {
      consentStatus = 'pending';
      isSensitive = true;
    }
  }

  // Duplicate & Conflict Check
  const db = getDb();
  const hash = computeMemoryHash(candidate.title, candidate.content);
  const exactDup = db
    .prepare('SELECT id FROM memories WHERE content_hash = ? AND is_archived = 0 LIMIT 1')
    .get(hash) as { id: string } | undefined;
  if (exactDup) {
    const updated = updateMemory(exactDup.id, {
      confidence: Math.min(1, candidate.confidence + 0.05),
      importance: candidate.importance,
    });
    return { action: 'updated', memory: updated ?? undefined };
  }

  // Check if same title exists (e.g., "User Name" or "User Preference") -> link/update/conflict
  const sameTitle = db
    .prepare(
      "SELECT id, content, memory_type FROM memories WHERE title = ? AND memory_type = ? AND is_archived = 0 LIMIT 1"
    )
    .get(candidate.title, candidate.memoryType) as
    | { id: string; content: string; memory_type: string }
    | undefined;

  if (sameTitle && candidate.title === 'User Name' && sameTitle.content !== candidate.content) {
    const newMem = createMemory({
      category: candidate.category,
      memory_type: candidate.memoryType,
      title: candidate.title,
      content: candidate.content,
      tags: candidate.tags,
      importance: candidate.importance,
      confidence: candidate.confidence,
      topic: candidate.topic,
      emotional_valence: candidate.emotionalValence,
      is_sensitive: isSensitive,
      consent_status: 'pending',
      sourceConversationId: conversationId,
    });
    createMemoryLink({
      sourceMemoryId: newMem.id,
      targetMemoryId: sameTitle.id,
      relationType: 'contradicts',
      strength: 0.9,
    });
    recordMemoryAudit({
      operation: 'conflict',
      details: { existingId: sameTitle.id, candidateId: newMem.id, title: candidate.title },
    });
    return { action: 'conflict', memory: newMem };
  }

  // Create new memory and link to top FTS related memory if relevant
  const created = createMemory({
    category: candidate.category,
    memory_type: candidate.memoryType,
    title: candidate.title,
    content: candidate.content,
    tags: candidate.tags,
    importance: candidate.importance,
    confidence: candidate.confidence,
    topic: candidate.topic,
    emotional_valence: candidate.emotionalValence,
    is_sensitive: isSensitive,
    consent_status: consentStatus,
    expires_at: candidate.expiresAt ?? null,
    sourceConversationId: conversationId,
  });

  const related = searchMemoriesFts(candidate.content, 3).filter((r) => r.id !== created.id);
  for (const rel of related.slice(0, 2)) {
    createMemoryLink({
      sourceMemoryId: created.id,
      targetMemoryId: rel.id,
      relationType: 'related_to',
      strength: 0.72,
    });
  }

  return { action: 'saved', memory: created };
}

/**
 * Updates rolling Working Memory for the current conversation (0 AI tokens).
 */
function upsertWorkingMemory(params: {
  conversationId: string;
  intent: string;
  taskStatus: string;
  userMessage: string;
}): void {
  const scopePerm = isMemoryScopeAllowed('working');
  if (!scopePerm.allowed) return;

  const sens = checkMemorySensitivity(params.userMessage);
  if (sens.hasSecret) return;

  const db = getDb();
  const existing = db
    .prepare(
      "SELECT id FROM memories WHERE memory_type = 'working' AND source_conversation_id = ? AND is_archived = 0 LIMIT 1"
    )
    .get(params.conversationId) as { id: string } | undefined;

  const safeSnippet = redactSecrets(params.userMessage).replace(/\s+/g, ' ').trim().slice(0, 120);
  const hasQuestion = params.userMessage.includes('?');
  const content = `Intent: ${params.intent || 'general_chat'} | Task: ${params.taskStatus || 'completed'}${
    hasQuestion ? ' | Pending Q' : ''
  } | Focus: ${safeSnippet}`;
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  if (existing) {
    updateMemory(existing.id, {
      content,
      importance: 4,
    });
    db.prepare('UPDATE memories SET expires_at = ? WHERE id = ?').run(expiresAt, existing.id);
  } else {
    createMemory({
      category: 'conversation_facts',
      memory_type: 'working',
      title: 'Current Conversation Focus',
      content,
      tags: 'working,context',
      importance: 4,
      confidence: 0.85,
      topic: detectTopic(params.userMessage),
      expires_at: expiresAt,
      sourceConversationId: params.conversationId,
    });
  }
}

/**
 * Exact Section 3 Token-Saving Memory Pipeline (Deterministic Local First).
 */
export function runLocalMemoryPipeline(params: {
  conversationId: string;
  userMessageId: string;
  userMessage: string;
  assistantEmotion: KitsuEmotion;
  assistantIntent: string;
  assistantTaskStatus: string;
  memoryEnabled: boolean;
}): {
  savedCount: number;
  queuedForAi: boolean;
  skippedReason?: string;
} {
  if (!params.memoryEnabled) {
    return { savedCount: 0, queuedForAi: false, skippedReason: 'memory_disabled' };
  }
  if (isMessageProcessed(params.userMessageId)) {
    return { savedCount: 0, queuedForAi: false, skippedReason: 'already_processed' };
  }

  const sens = checkMemorySensitivity(params.userMessage);
  if (sens.hasSecret) {
    recordQueueEntry({
      conversationId: params.conversationId,
      messageId: params.userMessageId,
      status: 'skipped',
      reason: `Blocked secret: ${sens.secretReason}`,
    });
    recordMemoryAudit({
      operation: 'privacy_block',
      details: { reason: sens.secretReason, stage: 'pipeline_ingress' },
    });
    return { savedCount: 0, queuedForAi: false, skippedReason: 'secret_blocked' };
  }

  // Update rolling working memory locally
  upsertWorkingMemory({
    conversationId: params.conversationId,
    intent: params.assistantIntent,
    taskStatus: params.assistantTaskStatus,
    userMessage: params.userMessage,
  });

  const { candidates, needsAiBatch, isEpisodicMoment } = extractDeterministicCandidates(
    params.userMessage,
    params.assistantEmotion
  );

  let savedCount = 0;
  for (const c of candidates) {
    const res = saveOrMergeCandidate(c, params.conversationId);
    if (res.action === 'saved' || res.action === 'updated') {
      savedCount += 1;
    }
  }

  if (isEpisodicMoment) {
    recordMemoryEvent({
      conversationId: params.conversationId,
      eventType: 'conversation_moment',
      summary: redactSecrets(params.userMessage).slice(0, 220),
      emotion: params.assistantEmotion,
      importance: 6,
      sourceMessageId: params.userMessageId,
    });
  }

  if (savedCount > 0) {
    recordQueueEntry({
      conversationId: params.conversationId,
      messageId: params.userMessageId,
      status: 'processed_local',
      reason: `Extracted ${savedCount} memory item(s) locally`,
    });
    recordMemoryAudit({
      operation: 'extract_local',
      details: { savedCount, conversationId: params.conversationId },
    });
    return { savedCount, queuedForAi: false };
  }

  if (needsAiBatch) {
    recordQueueEntry({
      conversationId: params.conversationId,
      messageId: params.userMessageId,
      status: 'queued_ai',
      reason: 'Queued for optional low-cost batch extraction',
      payload: {
        text: redactSecrets(params.userMessage).slice(0, 500),
        emotion: params.assistantEmotion,
      },
    });
    return { savedCount: 0, queuedForAi: true };
  }

  recordQueueEntry({
    conversationId: params.conversationId,
    messageId: params.userMessageId,
    status: 'skipped',
    reason: 'No durable memory detected locally',
  });
  return { savedCount: 0, queuedForAi: false, skippedReason: 'no_durable_fact' };
}

/**
 * Processes queued ambiguous messages in a single compact batch using the smallest Gemini model.
 */
export async function processQueuedAiExtractions(maxBatch = 6): Promise<{
  processed: number;
  saved: number;
  promptTokens: number;
  completionTokens: number;
  skippedReason?: string;
}> {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT id, conversation_id, message_id, payload_json FROM memory_processing_queue WHERE status = 'queued_ai' ORDER BY created_at ASC LIMIT ?"
    )
    .all(maxBatch) as Array<{
    id: string;
    conversation_id: string | null;
    message_id: string;
    payload_json: string;
  }>;

  if (rows.length === 0) {
    return { processed: 0, saved: 0, promptTokens: 0, completionTokens: 0, skippedReason: 'queue_empty' };
  }

  const keyPool = getGeminiKeyPool();
  if (keyPool.length === 0) {
    return { processed: 0, saved: 0, promptTokens: 0, completionTokens: 0, skippedReason: 'offline_no_api_key' };
  }

  const items = rows.map((r, idx) => {
    let text = '';
    try {
      const p = JSON.parse(r.payload_json) as { text?: string };
      text = p.text || '';
    } catch {
      text = '';
    }
    return { index: idx, row: r, text: redactSecrets(text) };
  });

  const prompt = `Extract ONLY durable personal facts, preferences, or ongoing projects from these numbered user messages. Ignore trivial questions, greetings, and never extract passwords/keys.
Return a compact JSON array of objects: [{"i":number,"title":string,"content":string,"type":"personal"|"episodic"|"long_term","importance":1..10,"topic":string}]. Return [] if nothing durable.

Messages:
${items.map((it) => `${it.index}: ${it.text}`).join('\n')}`;

  const ai = new GoogleGenAI({ apiKey: keyPool[0] });
  try {
    const resp = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: prompt,
      config: { temperature: 0.1, maxOutputTokens: 420 },
    });

    const promptTokens = resp.usageMetadata?.promptTokenCount ?? 0;
    const completionTokens = resp.usageMetadata?.candidatesTokenCount ?? 0;

    let raw = (resp.text || '[]').trim();
    if (raw.startsWith('```')) {
      raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    }

    let extracted: Array<{
      i: number;
      title: string;
      content: string;
      type?: string;
      importance?: number;
      topic?: string;
    }> = [];
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) extracted = parsed;
    } catch {
      extracted = [];
    }

    let saved = 0;
    for (const ex of extracted) {
      if (!ex?.title || !ex?.content) continue;
      const sourceItem = items[ex.i];
      const memType: MemoryLayerType =
        ex.type === 'personal' || ex.type === 'episodic' ? ex.type : 'long_term';
      const cat: MemoryCategory =
        memType === 'personal'
          ? 'user_preferences'
          : memType === 'episodic'
            ? 'conversation_facts'
            : 'ongoing_projects';
      const res = saveOrMergeCandidate(
        {
          title: String(ex.title).slice(0, 80),
          content: String(ex.content).slice(0, 300),
          category: cat,
          memoryType: memType,
          importance: Number(ex.importance) || 6,
          confidence: 0.82,
          topic: String(ex.topic || 'general').slice(0, 40),
          tags: 'ai-batch',
          emotionalValence: 'neutral',
        },
        sourceItem?.row.conversation_id || ''
      );
      if (res.action === 'saved' || res.action === 'updated') saved += 1;
    }

    const now = new Date().toISOString();
    const markStmt = db.prepare(
      "UPDATE memory_processing_queue SET status = 'processed_ai', processed_at = ? WHERE id = ?"
    );
    for (const it of items) {
      markStmt.run(now, it.row.id);
    }

    recordMemoryAudit({
      operation: 'extract_ai',
      details: { batchSize: items.length, saved, model: 'gemini-3.5-flash-lite' },
      measuredPromptTokens: promptTokens,
      measuredCompletionTokens: completionTokens,
    });

    return { processed: items.length, saved, promptTokens, completionTokens };
  } catch (err) {
    return {
      processed: 0,
      saved: 0,
      promptTokens: 0,
      completionTokens: 0,
      skippedReason: err instanceof Error ? err.message : 'Batch extraction failed',
    };
  }
}
