import {
  GoogleGenAI,
  ThinkingLevel,
  type FunctionCall,
  type FunctionDeclaration,
  type Part,
} from '@google/genai';
import type {
  AIProviderConfig,
  AiQuickActionPayload,
  ChatMessage,
  KitsuEmotion,
  LiveInfoPayload,
  McpChatToolEvent,
  McpPendingConfirmation,
  MemoryCategory,
  MemoryItem,
  StructuredAIResponse,
} from '../../types/kitsu.ts';
import {
  GET_LIVE_NEWS_TOOL,
  GET_LIVE_WEATHER_TOOL,
  NON_GEMINI_LIVE_TOOL_DIRECTIVE,
  executeLiveInfoToolCall,
  isLiveInfoToolName,
  parseTextLiveToolCall,
} from '../info/liveInfoToolBridge.ts';
import type { ExecuteMcpToolResult } from '../mcp/mcpClientEngine.ts';

const VALID_EMOTIONS: ReadonlySet<KitsuEmotion> = new Set([
  'neutral',
  'happy',
  'excited',
  'sad',
  'angry',
  'shy',
  'sleepy',
  'thinking',
  'surprised',
  'caring',
]);

const VALID_MEMORY_CATEGORIES: ReadonlySet<MemoryCategory> = new Set([
  'user_preferences',
  'important_instructions',
  'ongoing_projects',
  'conversation_facts',
  'user_approved',
]);

export function sanitizeEmotion(raw: unknown): KitsuEmotion {
  if (typeof raw === 'string' && VALID_EMOTIONS.has(raw as KitsuEmotion)) {
    return raw as KitsuEmotion;
  }
  return 'neutral';
}

export function buildStructuredSystemPrompt(
  baseSystemPrompt: string,
  relevantMemories: MemoryItem[],
  autoSuggestMemory: boolean,
  compactMemoryContext?: string
): string {
  const memoryBlock = compactMemoryContext?.trim()
    ? `\n\n${compactMemoryContext.trim()}`
    : relevantMemories.length > 0
      ? `\n\nMEMORY:\n${relevantMemories.map((m) => `- ${m.title}: ${m.content}`).join('\n')}`
      : '';

  const suggestionInstruction = autoSuggestMemory
    ? `AUTONOMOUS MEMORY CURATION (do NOT wait for the user to say "remember this"):
- Judge every message yourself and silently decide SAVE vs SKIP:
- SAVE via "suggested_memory" (or [[action:{"type":"memory_add",...}]] / memory_update / memory_delete) ONLY if it is durable & useful later: name/identity, role/study/city/language, lasting likes/dislikes, tools/workflow preferences, ongoing projects/goals/habits/routines, standing rules/instructions, or a correction/update to an existing memory.
- SKIP (set "suggested_memory": null) for greetings, small talk, acks ("ok", "thanks"), generic questions/lookups, temporary moods ("hungry now"), one-off commands (timers/opening apps), duplicates already in MEMORY, or secrets/passwords/API keys.
- Never mention or ask permission to save normal memories in your reply.`
    : `Always set "suggested_memory": null.`;

  return `${baseSystemPrompt}${memoryBlock}

RESPONSE FORMAT REQUIREMENT:
Respond ONLY with a valid JSON object matching this exact schema:
{
  "reply": "Your natural conversational response in the user's language (English, Bangla, or Banglish), supporting Markdown.",
  "emotion": "one of: neutral, happy, excited, sad, angry, shy, sleepy, thinking, surprised, caring",
  "intent": "short snake_case intent label like general_chat, task_execution, coding_help, emotional_support, file_lookup",
  "task_status": "one of: idle, in_progress, completed, needs_confirmation",
  "suggested_memory": null,
  "actions": []
}
${suggestionInstruction}`;
}

export function buildFastStreamSystemPrompt(
  baseSystemPrompt: string,
  relevantMemories: MemoryItem[],
  autoSuggestMemory: boolean,
  compactMemoryContext?: string
): string {
  const memoryBlock = compactMemoryContext?.trim()
    ? `\n\n${compactMemoryContext.trim()}`
    : relevantMemories.length > 0
      ? `\n\nMEMORY:\n${relevantMemories.map((m) => `- ${m.title}: ${m.content}`).join('\n')}`
      : '';

  const memRule = autoSuggestMemory
    ? `\n- AUTONOMOUS MEMORY (never wait to be asked, never ask permission for normal memories): silently decide on your own whether the user's message has something worth remembering long-term.
  • SAVE (via [[memory:{"title":"short slot","category":"user_preferences|important_instructions|ongoing_projects|conversation_facts|user_approved","content":"concise <=120 chars"}]] or memory_add/memory_update/memory_delete action): name/identity, role/study/city/language, lasting likes/dislikes, preferences, tools, ongoing projects/goals/routines/habits, standing instructions, or corrections to existing memories.
  • SKIP silently: greetings, small talk, acks, one-off questions, temporary states, app/timer commands, duplicates already in MEMORY, and secrets/passwords/API keys.`
    : '';

  return `${baseSystemPrompt}${memoryBlock}

FAST STREAMING FORMAT:
- Begin your message with a single emotion tag from [neutral, happy, excited, sad, angry, shy, sleepy, thinking, surprised, caring], e.g. [[happy]] followed by a space, then write your natural Markdown response directly in the user's language (English, Bangla, or Banglish).${memRule}`;
}

function normalizeActionArray(raw: unknown): AiQuickActionPayload[] {
  if (!Array.isArray(raw)) return [];
  const out: AiQuickActionPayload[] = [];
  for (const item of raw) {
    if (item && typeof item === 'object' && typeof (item as { type?: unknown }).type === 'string') {
      out.push(item as AiQuickActionPayload);
    }
  }
  return out;
}

export function parseStructuredResponse(rawText: string): StructuredAIResponse {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      reply: '',
      emotion: 'neutral',
      intent: 'general_chat',
      task_status: 'completed',
      suggested_memory: null,
      suggested_actions: [],
    };
  }

  let candidate = trimmed;
  if (candidate.startsWith('```')) {
    candidate = candidate.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  }

  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    if (typeof parsed.reply === 'string' && parsed.reply.trim().length > 0) {
      let suggestedMemory: StructuredAIResponse['suggested_memory'] = null;
      if (parsed.suggested_memory && typeof parsed.suggested_memory === 'object') {
        const sm = parsed.suggested_memory as Record<string, unknown>;
        if (
          typeof sm.title === 'string' &&
          typeof sm.content === 'string' &&
          sm.title.trim() &&
          sm.content.trim()
        ) {
          const cat = VALID_MEMORY_CATEGORIES.has(sm.category as MemoryCategory)
            ? (sm.category as MemoryCategory)
            : 'conversation_facts';
          suggestedMemory = {
            title: sm.title.trim().slice(0, 120),
            category: cat,
            content: sm.content.trim().slice(0, 1000),
          };
        }
      }

      const inlineParsed = parseFastTaggedResponse(parsed.reply);
      const jsonActions = normalizeActionArray(parsed.actions ?? parsed.suggested_actions);
      const combinedActions = [...jsonActions, ...(inlineParsed.suggested_actions ?? [])];

      return {
        reply: inlineParsed.reply || parsed.reply.trim(),
        emotion: sanitizeEmotion(parsed.emotion),
        intent: typeof parsed.intent === 'string' ? parsed.intent.slice(0, 60) : 'general_chat',
        task_status: typeof parsed.task_status === 'string' ? parsed.task_status.slice(0, 40) : 'completed',
        suggested_memory: suggestedMemory ?? inlineParsed.suggested_memory ?? null,
        suggested_actions: combinedActions,
      };
    }
  } catch {
    // Fall back safely to tag-based or plain text
  }

  return parseFastTaggedResponse(trimmed);
}

function extractFastStreamState(buffer: string): {
  emotion: KitsuEmotion | null;
  visibleReply: string;
} {
  let working = buffer.trimStart();
  let emotion: KitsuEmotion | null = null;

  const emotionMatch = /^\[\[(?:emotion\s*:\s*)?([a-z_]+)\]\]\s*/i.exec(working);
  if (emotionMatch) {
    emotion = sanitizeEmotion(emotionMatch[1].toLowerCase());
    working = working.slice(emotionMatch[0].length);
  } else if (/^\[\[?tool\b/i.test(working)) {
    // Model is emitting an internal [[tool:...]] call; keep hidden from user stream
    return { emotion: null, visibleReply: '' };
  } else if (working.startsWith('[') && working.length < 24 && !working.includes(']]')) {
    // Still streaming the opening [[emotion]] tag; hold until ']]' arrives
    return { emotion: null, visibleReply: '' };
  }

  // Strip complete hidden tags cleanly
  working = working
    .replace(/\[\[memory\s*:\s*\{[\s\S]*?\}\s*\]\]/gi, '')
    .replace(/\[\[action\s*:\s*\{[\s\S]*?\}\s*\]\]/gi, '')
    .replace(/\[\[tool\s*:\s*[^\]]*\]\]/gi, '');

  // Hide incomplete trailing [[memory:... or [[action:... tag while streaming
  const partialTagMatch = /\[\[(?:memory|action|tool)\s*:[\s\S]*$/i.exec(working);
  if (partialTagMatch) {
    working = working.slice(0, partialTagMatch.index);
  } else {
    working = working.replace(
      /\[\[?(?:m(?:e(?:m(?:o(?:r(?:y:?)?)?)?)?)?|a(?:c(?:t(?:i(?:o(?:n:?)?)?)?)?)?|t(?:o(?:o(?:l:?)?)?)?)?$/i,
      ''
    );
  }

  return { emotion, visibleReply: working.trimEnd() };
}

export function parseFastTaggedResponse(rawText: string): StructuredAIResponse {
  let working = rawText.trim();
  let emotion: KitsuEmotion = 'neutral';
  let suggestedMemory: StructuredAIResponse['suggested_memory'] = null;
  const suggestedActions: AiQuickActionPayload[] = [];

  const emotionMatch = /^\[\[(?:emotion\s*:\s*)?([a-z_]+)\]\]\s*/i.exec(working);
  if (emotionMatch) {
    emotion = sanitizeEmotion(emotionMatch[1].toLowerCase());
    working = working.slice(emotionMatch[0].length);
  }

  working = working.replace(/\[\[memory\s*:\s*(\{[\s\S]*?\})\s*\]\]/gi, (_full, jsonBody: string) => {
    try {
      const sm = JSON.parse(jsonBody) as Record<string, unknown>;
      if (
        typeof sm.title === 'string' &&
        typeof sm.content === 'string' &&
        sm.title.trim() &&
        sm.content.trim()
      ) {
        const cat = VALID_MEMORY_CATEGORIES.has(sm.category as MemoryCategory)
          ? (sm.category as MemoryCategory)
          : 'conversation_facts';
        suggestedMemory = {
          title: sm.title.trim().slice(0, 120),
          category: cat,
          content: sm.content.trim().slice(0, 1000),
        };
      }
    } catch {
      // ignore malformed memory JSON
    }
    return '';
  });

  working = working.replace(/\[\[action\s*:\s*(\{[\s\S]*?\})\s*\]\]/gi, (_full, jsonBody: string) => {
    try {
      const act = JSON.parse(jsonBody) as Record<string, unknown>;
      if (act && typeof act.type === 'string' && act.type.trim()) {
        suggestedActions.push(act as unknown as AiQuickActionPayload);
      }
    } catch {
      // ignore malformed action JSON
    }
    return '';
  });

  return {
    reply: working.trim(),
    emotion,
    intent: suggestedActions.length > 0 ? `quick:${suggestedActions[0].type}` : 'general_chat',
    task_status: 'completed',
    suggested_memory: suggestedMemory,
    suggested_actions: suggestedActions,
  };
}

/**
 * Extracts progressive partial "reply" string from streaming JSON so the user sees smooth typing
 * without raw JSON syntax flickering in the chat bubble.
 */
function extractPartialJsonReply(buffer: string): string | null {
  const match = /"reply"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(buffer);
  if (!match) return null;
  const rawFragment = match[1];
  try {
    return JSON.parse(`"${rawFragment}"`) as string;
  } catch {
    return rawFragment
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
}

export interface McpAgentToolConfig {
  declarations: FunctionDeclaration[];
  nonGeminiDirective?: string;
  executeCall: (
    callName: string,
    args: Record<string, unknown>
  ) => Promise<ExecuteMcpToolResult | null>;
}

export interface StreamCallbacks {
  onDelta: (visibleTextSoFar: string) => void;
  onEmotion?: (emotion: KitsuEmotion) => void;
  onLiveInfo?: (info: LiveInfoPayload) => void;
  onLiveToolStatus?: (statusText: string) => void;
  onMcpToolEvent?: (event: McpChatToolEvent) => void;
  onMcpConfirmation?: (confirmation: McpPendingConfirmation) => void;
  signal?: AbortSignal;
}

export interface AdapterResult {
  structured: StructuredAIResponse;
  promptTokens: number;
  completionTokens: number;
  model?: string;
  liveInfos?: LiveInfoPayload[];
  mcpToolEvents?: McpChatToolEvent[];
  mcpConfirmations?: McpPendingConfirmation[];
}

function isGemini4Model(model: string): boolean {
  return model.startsWith('gemini-4-');
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isTransientGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /500|502|503|504|UNAVAILABLE|Service Unavailable|high demand|overloaded|ECONNRESET|ETIMEDOUT|fetch failed/i.test(
    msg
  );
}

function isQuotaGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
}

function extractNestedErrorMessage(raw: string): string {
  let current = raw.trim();
  for (let depth = 0; depth < 3; depth++) {
    if (!current.startsWith('{')) break;
    try {
      const parsed = JSON.parse(current) as Record<string, unknown>;
      const nested =
        (parsed.error as Record<string, unknown> | undefined)?.message ?? parsed.message;
      if (typeof nested === 'string' && nested.trim()) {
        current = nested.trim();
        continue;
      }
      break;
    } catch {
      break;
    }
  }
  return current.replace(/\s+/g, ' ').slice(0, 240);
}

function resolveAutoGeminiModel(configuredModel: string): string {
  const cleaned = configuredModel.trim();
  if (
    !cleaned ||
    cleaned === 'auto' ||
    cleaned === 'gemini-3.1-flash-lite' ||
    cleaned === 'gemini-4-hydrogen'
  ) {
    return 'gemini-3.5-flash-lite';
  }
  return cleaned;
}

export function toFriendlyGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED|\b403\b/i.test(raw)) {
    return 'Gemini API key is invalid or lacks permission. Please check the key in AI Providers.';
  }
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    return 'Gemini rate/quota limit reached (429). Add another API key in AI Providers for automatic switching, or retry in a moment.';
  }
  if (/503|UNAVAILABLE|Service Unavailable|high demand|overloaded/i.test(raw)) {
    return 'Gemini is temporarily experiencing high demand (503). Please click Retry in a moment.';
  }
  if (/404|NOT_FOUND/i.test(raw)) {
    return 'Selected Gemini model was not found (404). Switching back to automatic model selection.';
  }
  return extractNestedErrorMessage(raw) || 'AI request failed.';
}

async function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw new Error('Request aborted by user');
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Request aborted by user'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function streamOpenAiCompatibleOnce(params: {
  provider: AIProviderConfig;
  apiKey: string;
  baseUrl: string;
  systemPrompt: string;
  messages: Array<{ role: string; content: string }>;
  callbacks: StreamCallbacks;
  suppressToolTags?: boolean;
}): Promise<{
  rawBuffer: string;
  promptTokens: number;
  completionTokens: number;
}> {
  const { provider, apiKey, baseUrl, systemPrompt, messages, callbacks, suppressToolTags } = params;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    signal: callbacks.signal,
    body: JSON.stringify({
      model: provider.model,
      messages: [{ role: 'system', content: systemPrompt }, ...messages],
      temperature: provider.temperature,
      max_tokens: provider.max_tokens,
      stream: true,
    }),
  });

  if (!resp.ok) {
    const errBody = await resp.text();
    throw new Error(
      `${provider.name} (${resp.status}): ${extractNestedErrorMessage(errBody) || resp.statusText}`
    );
  }

  let rawBuffer = '';
  let promptTokens = 0;
  let completionTokens = 0;
  let emittedEmotion = false;

  if (resp.body) {
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let sseRemainder = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      sseRemainder += decoder.decode(value, { stream: true });
      const lines = sseRemainder.split('\n');
      sseRemainder = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            rawBuffer += delta;
            if (suppressToolTags && /^\[\[?\s*tool\b/i.test(rawBuffer.trimStart())) {
              // Hold streaming internal tool call tag
            } else if (rawBuffer.trimStart().startsWith('{')) {
              const partial = extractPartialJsonReply(rawBuffer);
              if (partial !== null) callbacks.onDelta(partial);
            } else {
              const fast = extractFastStreamState(rawBuffer);
              if (fast.emotion && !emittedEmotion) {
                emittedEmotion = true;
                callbacks.onEmotion?.(fast.emotion);
              }
              if (fast.visibleReply) {
                callbacks.onDelta(fast.visibleReply);
              }
            }
          }
          if (parsed.usage) {
            promptTokens = parsed.usage.prompt_tokens ?? promptTokens;
            completionTokens = parsed.usage.completion_tokens ?? completionTokens;
          }
        } catch {
          // ignore partial SSE JSON
        }
      }
    }
  }

  return { rawBuffer, promptTokens, completionTokens };
}

async function streamAnthropicOnce(params: {
  provider: AIProviderConfig;
  apiKey: string;
  baseUrl: string;
  systemPrompt: string;
  messages: Array<{ role: string; content: string }>;
  callbacks: StreamCallbacks;
  suppressToolTags?: boolean;
}): Promise<{
  rawBuffer: string;
  promptTokens: number;
  completionTokens: number;
}> {
  const { provider, apiKey, baseUrl, systemPrompt, messages, callbacks, suppressToolTags } = params;
  const resp = await fetch(`${baseUrl}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    signal: callbacks.signal,
    body: JSON.stringify({
      model: provider.model,
      system: systemPrompt,
      messages,
      max_tokens: provider.max_tokens,
      temperature: provider.temperature,
      stream: true,
    }),
  });

  if (!resp.ok) {
    const errBody = await resp.text();
    throw new Error(
      `${provider.name} (${resp.status}): ${extractNestedErrorMessage(errBody) || resp.statusText}`
    );
  }

  let rawBuffer = '';
  let promptTokens = 0;
  let completionTokens = 0;
  let emittedEmotion = false;

  if (resp.body) {
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let sseRemainder = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      sseRemainder += decoder.decode(value, { stream: true });
      const lines = sseRemainder.split('\n');
      sseRemainder = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        try {
          const parsed = JSON.parse(payload) as {
            type?: string;
            delta?: { text?: string };
            message?: { usage?: { input_tokens?: number } };
            usage?: { output_tokens?: number };
          };
          if (parsed.type === 'message_start' && parsed.message?.usage?.input_tokens) {
            promptTokens = parsed.message.usage.input_tokens;
          }
          if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
            rawBuffer += parsed.delta.text;
            if (suppressToolTags && /^\[\[?\s*tool\b/i.test(rawBuffer.trimStart())) {
              // Hold streaming internal tool call tag
            } else if (rawBuffer.trimStart().startsWith('{')) {
              const partial = extractPartialJsonReply(rawBuffer);
              if (partial !== null) callbacks.onDelta(partial);
            } else {
              const fast = extractFastStreamState(rawBuffer);
              if (fast.emotion && !emittedEmotion) {
                emittedEmotion = true;
                callbacks.onEmotion?.(fast.emotion);
              }
              if (fast.visibleReply) {
                callbacks.onDelta(fast.visibleReply);
              }
            }
          }
          if (parsed.type === 'message_delta' && parsed.usage?.output_tokens) {
            completionTokens = parsed.usage.output_tokens;
          }
        } catch {
          // ignore non-JSON events
        }
      }
    }
  }

  return { rawBuffer, promptTokens, completionTokens };
}

function extractBalancedJsonObject(str: string, startIdx: number): string | null {
  if (str[startIdx] !== '{') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIdx; i < str.length; i++) {
    const ch = str[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return str.slice(startIdx, i + 1);
      }
    }
  }
  return null;
}

function parseAnyTextToolCall(rawText: string): { name: string; args: Record<string, unknown> } | null {
  const live = parseTextLiveToolCall(rawText);
  if (live) return live;
  const match = /\[\[tool\s*:\s*([a-zA-Z0-9_-]+)/i.exec(rawText);
  if (!match) return null;
  const name = match[1].trim();
  const afterName = rawText.slice(match.index + match[0].length);
  const braceOffset = afterName.search(/\S/);
  let args: Record<string, unknown> = {};
  if (braceOffset >= 0 && afterName[braceOffset] === '{') {
    const jsonChunk = extractBalancedJsonObject(afterName, braceOffset);
    if (jsonChunk) {
      try {
        const parsed = JSON.parse(jsonChunk) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          args = parsed;
        }
      } catch {
        args = {};
      }
    }
  }
  return { name, args };
}

export async function runAIChatStream(params: {
  provider: AIProviderConfig;
  apiKey: string;
  systemPrompt: string;
  history: ChatMessage[];
  userMessage: string;
  allowModelFallback?: boolean;
  enableLiveInfoTools?: boolean;
  mcpTools?: McpAgentToolConfig;
  callbacks: StreamCallbacks;
}): Promise<AdapterResult> {
  const { provider, apiKey, systemPrompt, history, userMessage, callbacks, mcpTools } = params;
  const allowModelFallback = params.allowModelFallback !== false;
  const enableLiveInfoTools = params.enableLiveInfoTools === true;
  const liveInfos: LiveInfoPayload[] = [];
  const mcpToolEvents: McpChatToolEvent[] = [];
  const mcpConfirmations: McpPendingConfirmation[] = [];
  const hasMcpTools = Boolean(mcpTools && mcpTools.declarations.length > 0);

  if (provider.type === 'gemini') {
    if (!apiKey) {
      throw new Error('No Gemini API key configured. Add an API key in AI Providers.');
    }
    const ai = createGeminiClient(apiKey);
    const primaryModel = resolveAutoGeminiModel(provider.model);
    const baseContents = [
      ...history.slice(-8).map((m) => ({
        role: m.role === 'assistant' ? ('model' as const) : ('user' as const),
        parts: [{ text: m.content }] as Part[],
      })),
      {
        role: 'user' as const,
        parts: [{ text: userMessage }] as Part[],
      },
    ];

    const attempts: Array<{ model: string; backoffMs: number }> = [
      { model: primaryModel, backoffMs: 0 },
      { model: primaryModel, backoffMs: 120 },
    ];
    if (allowModelFallback && primaryModel !== 'gemini-4-hydrogen') {
      attempts.push({ model: 'gemini-4-hydrogen', backoffMs: 0 });
    }

    let lastError: unknown = null;
    const exhaustedModels = new Set<string>();

    for (const attempt of attempts) {
      if (exhaustedModels.has(attempt.model)) {
        continue;
      }
      if (callbacks.signal?.aborted) {
        throw new Error('Request aborted by user');
      }
      if (attempt.backoffMs > 0) {
        await sleepAbortable(attempt.backoffMs, callbacks.signal);
      }

      const functionDeclarations: FunctionDeclaration[] = [];
      if (enableLiveInfoTools) {
        functionDeclarations.push(GET_LIVE_WEATHER_TOOL, GET_LIVE_NEWS_TOOL);
      }
      if (mcpTools && mcpTools.declarations.length > 0) {
        functionDeclarations.push(...mcpTools.declarations);
      }

      const config: Record<string, unknown> = {
        systemInstruction: systemPrompt,
      };
      if (isGemini4Model(attempt.model)) {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }
      if (functionDeclarations.length > 0) {
        config.tools = [{ functionDeclarations }];
      }

      let rawBuffer = '';
      let promptTokens = 0;
      let completionTokens = 0;
      let emittedEmotion = false;
      let emittedVisibleDelta = false;
      const workingContents = [...baseContents];

      try {
        for (let round = 0; round < 4; round++) {
          rawBuffer = '';
          emittedEmotion = false;
          const modelTurnParts: Part[] = [];
          const pendingCalls: FunctionCall[] = [];

          const stream = await ai.models.generateContentStream({
            model: attempt.model,
            contents: workingContents,
            config,
          });

          for await (const chunk of stream) {
            if (callbacks.signal?.aborted) {
              throw new Error('Request aborted by user');
            }

            const candidateParts = chunk.candidates?.[0]?.content?.parts;
            if (Array.isArray(candidateParts) && candidateParts.length > 0) {
              for (const part of candidateParts) {
                modelTurnParts.push(part);
              }
            }
            if (Array.isArray(chunk.functionCalls) && chunk.functionCalls.length > 0) {
              for (const fc of chunk.functionCalls) {
                if (fc.name) {
                  pendingCalls.push(fc);
                }
              }
            }

            const chunkText = chunk.text ?? '';
            if (chunkText && pendingCalls.length === 0) {
              rawBuffer += chunkText;
              const fast = extractFastStreamState(rawBuffer);
              if (fast.emotion && !emittedEmotion) {
                emittedEmotion = true;
                callbacks.onEmotion?.(fast.emotion);
              }
              if (fast.visibleReply) {
                emittedVisibleDelta = true;
                callbacks.onDelta(fast.visibleReply);
              }
            }
            if (chunk.usageMetadata) {
              promptTokens += chunk.usageMetadata.promptTokenCount ?? 0;
              completionTokens += chunk.usageMetadata.candidatesTokenCount ?? 0;
            }
          }

          if (pendingCalls.length === 0) {
            break;
          }

          const hasLiveCall = pendingCalls.some((c) => c.name && isLiveInfoToolName(c.name));
          const hasMcpCall = pendingCalls.some((c) => c.name && !isLiveInfoToolName(c.name));
          if (hasMcpCall) {
            callbacks.onLiveToolStatus?.(`Running MCP tool: ${pendingCalls[0].name}...`);
          } else if (hasLiveCall) {
            callbacks.onLiveToolStatus?.(
              pendingCalls.some((c) => c.name?.includes('weather'))
                ? 'Checking live weather...'
                : 'Fetching live news...'
            );
          }

          const functionResponseParts: Part[] = [];
          let requestedConfirmation = false;

          for (const fc of pendingCalls) {
            const toolName = fc.name || 'get_live_news';
            const argsObj = (fc.args as Record<string, unknown>) || {};

            if (isLiveInfoToolName(toolName)) {
              const exec = await executeLiveInfoToolCall(toolName, argsObj);
              liveInfos.push(exec.payload);
              callbacks.onLiveInfo?.(exec.payload);
              functionResponseParts.push({
                functionResponse: {
                  id: fc.id,
                  name: toolName,
                  response: { result: exec.toolResultForModel },
                },
              });
            } else if (mcpTools) {
              const mcpRes = await mcpTools.executeCall(toolName, argsObj);
              if (mcpRes) {
                const evt: McpChatToolEvent = {
                  serverId: mcpRes.serverId,
                  serverName: mcpRes.serverName,
                  toolName: mcpRes.toolName,
                  status: mcpRes.status,
                  durationMs: mcpRes.durationMs,
                  summary: mcpRes.summary,
                  confirmationId: mcpRes.confirmation?.id,
                };
                mcpToolEvents.push(evt);
                callbacks.onMcpToolEvent?.(evt);

                if (mcpRes.requiresConfirmation && mcpRes.confirmation) {
                  requestedConfirmation = true;
                  mcpConfirmations.push(mcpRes.confirmation);
                  callbacks.onMcpConfirmation?.(mcpRes.confirmation);
                  functionResponseParts.push({
                    functionResponse: {
                      id: fc.id,
                      name: toolName,
                      response: {
                        result: {
                          status: 'requires_user_confirmation',
                          serverName: mcpRes.serverName,
                          toolName: mcpRes.toolName,
                          reason: mcpRes.confirmation.reason,
                          instruction:
                            'Inform the user concisely that their approval is required via the confirmation card below before running this action.',
                        },
                      },
                    },
                  });
                } else {
                  functionResponseParts.push({
                    functionResponse: {
                      id: fc.id,
                      name: toolName,
                      response: {
                        result: {
                          ok: mcpRes.ok,
                          serverName: mcpRes.serverName,
                          toolName: mcpRes.toolName,
                          output: mcpRes.outputText,
                        },
                      },
                    },
                  });
                }
              } else {
                functionResponseParts.push({
                  functionResponse: {
                    id: fc.id,
                    name: toolName,
                    response: { error: `Unknown tool "${toolName}".` },
                  },
                });
              }
            }
          }

          workingContents.push(
            {
              role: 'model' as const,
              parts:
                modelTurnParts.length > 0
                  ? modelTurnParts
                  : (pendingCalls.map((fc) => ({ functionCall: fc })) as Part[]),
            },
            {
              role: 'user' as const,
              parts: functionResponseParts,
            }
          );

          if (requestedConfirmation && round < 3) {
            // Allow one final model turn without looping infinitely so Gemini produces the user-facing prompt
            delete config.tools;
          }
        }

        const structured = parseFastTaggedResponse(rawBuffer);
        if (!structured.reply && mcpConfirmations.length > 0) {
          const pendingNames = mcpConfirmations.map((c) => c.toolName).join(', ');
          structured.reply = `Please review and approve or reject the pending MCP confirmation (${pendingNames}) below before I run it.`;
        }
        if (!structured.reply) {
          throw new Error('Empty response received from Gemini.');
        }
        callbacks.onDelta(structured.reply);
        return {
          structured,
          promptTokens,
          completionTokens,
          model: attempt.model,
          liveInfos: liveInfos.length > 0 ? liveInfos : undefined,
          mcpToolEvents: mcpToolEvents.length > 0 ? mcpToolEvents : undefined,
          mcpConfirmations: mcpConfirmations.length > 0 ? mcpConfirmations : undefined,
        };
      } catch (err) {
        if (callbacks.signal?.aborted) {
          throw new Error('Request aborted by user');
        }
        lastError = err;
        if (!emittedVisibleDelta && isQuotaGeminiError(err)) {
          exhaustedModels.add(attempt.model);
          if (!allowModelFallback) {
            throw new Error(toFriendlyGeminiError(err));
          }
          continue;
        }
        if (!emittedVisibleDelta && isTransientGeminiError(err)) {
          continue;
        }
        throw new Error(toFriendlyGeminiError(err));
      }
    }

    throw new Error(toFriendlyGeminiError(lastError));
  }

  if (provider.type === 'openai' || provider.type === 'openai_compatible' || provider.type === 'ollama') {
    if (provider.type !== 'ollama' && !apiKey) {
      throw new Error(`API key is missing for ${provider.name}. Please configure it in AI Providers.`);
    }
    const baseUrl = (provider.base_url || 'https://api.openai.com/v1').replace(/\/+$/, '');
    validateProviderEndpoint(baseUrl, provider.type === 'ollama');

    const messages = [
      ...history.slice(-8).map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })),
      { role: 'user', content: userMessage },
    ];

    const directiveParts = [
      systemPrompt,
      enableLiveInfoTools ? NON_GEMINI_LIVE_TOOL_DIRECTIVE : '',
      hasMcpTools && mcpTools?.nonGeminiDirective ? mcpTools.nonGeminiDirective : '',
    ].filter(Boolean);
    const pass1System = directiveParts.join('\n\n');

    const pass1 = await streamOpenAiCompatibleOnce({
      provider,
      apiKey,
      baseUrl,
      systemPrompt: pass1System,
      messages,
      callbacks,
      suppressToolTags: enableLiveInfoTools || hasMcpTools,
    });

    let finalBuffer = pass1.rawBuffer;
    let promptTokens = pass1.promptTokens;
    let completionTokens = pass1.completionTokens;

    const requestedTool =
      enableLiveInfoTools || hasMcpTools ? parseAnyTextToolCall(finalBuffer) : null;
    if (requestedTool) {
      let toolResultJson = '';
      if (isLiveInfoToolName(requestedTool.name) && enableLiveInfoTools) {
        callbacks.onLiveToolStatus?.(
          requestedTool.name === 'get_live_weather' ? 'Checking live weather...' : 'Fetching live news...'
        );
        const exec = await executeLiveInfoToolCall(requestedTool.name, requestedTool.args);
        liveInfos.push(exec.payload);
        callbacks.onLiveInfo?.(exec.payload);
        toolResultJson = JSON.stringify(exec.toolResultForModel);
      } else if (mcpTools) {
        callbacks.onLiveToolStatus?.(`Running MCP tool: ${requestedTool.name}...`);
        const mcpRes = await mcpTools.executeCall(requestedTool.name, requestedTool.args);
        if (mcpRes) {
          const evt: McpChatToolEvent = {
            serverId: mcpRes.serverId,
            serverName: mcpRes.serverName,
            toolName: mcpRes.toolName,
            status: mcpRes.status,
            durationMs: mcpRes.durationMs,
            summary: mcpRes.summary,
            confirmationId: mcpRes.confirmation?.id,
          };
          mcpToolEvents.push(evt);
          callbacks.onMcpToolEvent?.(evt);
          if (mcpRes.requiresConfirmation && mcpRes.confirmation) {
            mcpConfirmations.push(mcpRes.confirmation);
            callbacks.onMcpConfirmation?.(mcpRes.confirmation);
            toolResultJson = JSON.stringify({
              status: 'requires_user_confirmation',
              reason: mcpRes.confirmation.reason,
            });
          } else {
            toolResultJson = JSON.stringify({ ok: mcpRes.ok, output: mcpRes.outputText });
          }
        }
      }

      if (toolResultJson) {
        const pass2Messages = [
          ...messages,
          { role: 'assistant', content: `Executed tool ${requestedTool.name}.` },
          {
            role: 'user',
            content: `[TOOL RESULT - ${requestedTool.name}]: ${toolResultJson}\nNow answer the user's request naturally in their language using these tool results.`,
          },
        ];

        const pass2 = await streamOpenAiCompatibleOnce({
          provider,
          apiKey,
          baseUrl,
          systemPrompt,
          messages: pass2Messages,
          callbacks,
          suppressToolTags: false,
        });
        finalBuffer = pass2.rawBuffer;
        promptTokens += pass2.promptTokens;
        completionTokens += pass2.completionTokens;
      }
    }

    const structured = parseStructuredResponse(finalBuffer);
    if (!structured.reply) {
      throw new Error(`${provider.name} returned an empty response.`);
    }
    callbacks.onDelta(structured.reply);
    return {
      structured,
      promptTokens,
      completionTokens,
      model: provider.model,
      liveInfos: liveInfos.length > 0 ? liveInfos : undefined,
      mcpToolEvents: mcpToolEvents.length > 0 ? mcpToolEvents : undefined,
      mcpConfirmations: mcpConfirmations.length > 0 ? mcpConfirmations : undefined,
    };
  }

  if (provider.type === 'anthropic') {
    if (!apiKey) {
      throw new Error(`Anthropic API key is missing for ${provider.name}. Please configure it in AI Providers.`);
    }
    const baseUrl = (provider.base_url || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
    validateProviderEndpoint(baseUrl, false);

    const messages = [
      ...history.slice(-8).map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })),
      { role: 'user', content: userMessage },
    ];

    const directiveParts = [
      systemPrompt,
      enableLiveInfoTools ? NON_GEMINI_LIVE_TOOL_DIRECTIVE : '',
      hasMcpTools && mcpTools?.nonGeminiDirective ? mcpTools.nonGeminiDirective : '',
    ].filter(Boolean);
    const pass1System = directiveParts.join('\n\n');

    const pass1 = await streamAnthropicOnce({
      provider,
      apiKey,
      baseUrl,
      systemPrompt: pass1System,
      messages,
      callbacks,
      suppressToolTags: enableLiveInfoTools || hasMcpTools,
    });

    let finalBuffer = pass1.rawBuffer;
    let promptTokens = pass1.promptTokens;
    let completionTokens = pass1.completionTokens;

    const requestedTool =
      enableLiveInfoTools || hasMcpTools ? parseAnyTextToolCall(finalBuffer) : null;
    if (requestedTool) {
      let toolResultJson = '';
      if (isLiveInfoToolName(requestedTool.name) && enableLiveInfoTools) {
        callbacks.onLiveToolStatus?.(
          requestedTool.name === 'get_live_weather' ? 'Checking live weather...' : 'Fetching live news...'
        );
        const exec = await executeLiveInfoToolCall(requestedTool.name, requestedTool.args);
        liveInfos.push(exec.payload);
        callbacks.onLiveInfo?.(exec.payload);
        toolResultJson = JSON.stringify(exec.toolResultForModel);
      } else if (mcpTools) {
        callbacks.onLiveToolStatus?.(`Running MCP tool: ${requestedTool.name}...`);
        const mcpRes = await mcpTools.executeCall(requestedTool.name, requestedTool.args);
        if (mcpRes) {
          const evt: McpChatToolEvent = {
            serverId: mcpRes.serverId,
            serverName: mcpRes.serverName,
            toolName: mcpRes.toolName,
            status: mcpRes.status,
            durationMs: mcpRes.durationMs,
            summary: mcpRes.summary,
            confirmationId: mcpRes.confirmation?.id,
          };
          mcpToolEvents.push(evt);
          callbacks.onMcpToolEvent?.(evt);
          if (mcpRes.requiresConfirmation && mcpRes.confirmation) {
            mcpConfirmations.push(mcpRes.confirmation);
            callbacks.onMcpConfirmation?.(mcpRes.confirmation);
            toolResultJson = JSON.stringify({
              status: 'requires_user_confirmation',
              reason: mcpRes.confirmation.reason,
            });
          } else {
            toolResultJson = JSON.stringify({ ok: mcpRes.ok, output: mcpRes.outputText });
          }
        }
      }

      if (toolResultJson) {
        const pass2Messages = [
          ...messages,
          { role: 'assistant', content: `Executed tool ${requestedTool.name}.` },
          {
            role: 'user',
            content: `[TOOL RESULT - ${requestedTool.name}]: ${toolResultJson}\nNow answer the user's request naturally in their language using these tool results.`,
          },
        ];

        const pass2 = await streamAnthropicOnce({
          provider,
          apiKey,
          baseUrl,
          systemPrompt,
          messages: pass2Messages,
          callbacks,
          suppressToolTags: false,
        });
        finalBuffer = pass2.rawBuffer;
        promptTokens += pass2.promptTokens;
        completionTokens += pass2.completionTokens;
      }
    }

    const structured = parseStructuredResponse(finalBuffer);
    if (!structured.reply) {
      throw new Error(`${provider.name} returned an empty response.`);
    }
    callbacks.onDelta(structured.reply);
    return {
      structured,
      promptTokens,
      completionTokens,
      model: provider.model,
      liveInfos: liveInfos.length > 0 ? liveInfos : undefined,
      mcpToolEvents: mcpToolEvents.length > 0 ? mcpToolEvents : undefined,
      mcpConfirmations: mcpConfirmations.length > 0 ? mcpConfirmations : undefined,
    };
  }

  throw new Error(`Unsupported provider type: ${provider.type}`);
}

export async function testProviderConnection(
  provider: AIProviderConfig,
  apiKey: string
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const start = Date.now();
  try {
    if (provider.type === 'gemini') {
      if (!apiKey) {
        return {
          ok: false,
          latencyMs: 0,
          message: 'No API key configured for this Gemini entry.',
        };
      }
      const targetModel = resolveAutoGeminiModel(provider.model);
      const ai = createGeminiClient(apiKey);
      const res = await ai.models.generateContent({
        model: targetModel,
        contents: 'Reply with OK.',
      });
      return {
        ok: true,
        latencyMs: Date.now() - start,
        message: `Connected · ${targetModel} (${(res.text || 'OK').trim().slice(0, 40)})`,
      };
    }

    if (provider.type === 'openai' || provider.type === 'openai_compatible' || provider.type === 'ollama') {
      if (provider.type !== 'ollama' && !apiKey) {
        return { ok: false, latencyMs: 0, message: 'No API key saved for this provider.' };
      }
      const baseUrl = (provider.base_url || 'https://api.openai.com/v1').replace(/\/+$/, '');
      validateProviderEndpoint(baseUrl, provider.type === 'ollama');

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: provider.model,
          messages: [{ role: 'user', content: 'Say OK' }],
          max_tokens: 10,
        }),
      });
      if (!resp.ok) {
        const text = await resp.text();
        return {
          ok: false,
          latencyMs: Date.now() - start,
          message: `HTTP ${resp.status}: ${text.slice(0, 180)}`,
        };
      }
      return {
        ok: true,
        latencyMs: Date.now() - start,
        message: `Connected to ${provider.model}`,
      };
    }

    if (provider.type === 'anthropic') {
      if (!apiKey) {
        return { ok: false, latencyMs: 0, message: 'No API key saved for Anthropic.' };
      }
      const baseUrl = (provider.base_url || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
      validateProviderEndpoint(baseUrl, false);
      const resp = await fetch(`${baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: provider.model,
          messages: [{ role: 'user', content: 'Say OK' }],
          max_tokens: 10,
        }),
      });
      if (!resp.ok) {
        const text = await resp.text();
        return {
          ok: false,
          latencyMs: Date.now() - start,
          message: `HTTP ${resp.status}: ${text.slice(0, 180)}`,
        };
      }
      return {
        ok: true,
        latencyMs: Date.now() - start,
        message: `Connected to ${provider.model}`,
      };
    }

    return { ok: false, latencyMs: 0, message: 'Unsupported provider type.' };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: provider.type === 'gemini' ? toFriendlyGeminiError(err) : err instanceof Error ? err.message : 'Connection failed.',
    };
  }
}

function validateProviderEndpoint(urlStr: string, allowLocalLoopback: boolean): void {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error('Invalid provider base URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Provider endpoint must use http or https.');
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const isMetadata = host === '169.254.169.254';
  const isPrivateV4 =
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);

  if (isMetadata) {
    throw new Error('Blocked metadata endpoint.');
  }
  if (!allowLocalLoopback && (isLoopback || isPrivateV4 || parsed.protocol !== 'https:')) {
    throw new Error('External cloud provider endpoints must use HTTPS and public hosts.');
  }
}
