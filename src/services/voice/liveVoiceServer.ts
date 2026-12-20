import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import type http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  addLog,
  addMessage,
  createConversation,
  getConversation,
  getGeminiKeyPool,
  getSettings,
  listMessages,
} from '../../../database/db.ts';
import type {
  AiQuickActionPayload,
  ClientTimeContext,
  KitsuEmotion,
  KitsuVoicePersona,
  QuickActionCommandResult,
} from '../../types/kitsu.ts';
import { MemoryContextBuilder } from '../memory/MemoryContextBuilder.ts';
import { scheduleConversationConsolidation } from '../memory/memoryConsolidator.ts';
import { runLocalMemoryPipeline } from '../memory/memoryPipeline.ts';
import {
  processBanglaPcCommand,
  tryProcessChatPcCommand,
} from '../pcControl/bengaliIntentRouter.ts';
import {
  buildCurrentDateTimeContext,
  buildMemoryControlContext,
  buildQuickActionsStateContext,
  executeAiQuickAction,
} from '../quickActions/aiQuickActionBridge.ts';
import {
  buildPersonalityPromptContext,
  recordCompanionInteraction,
} from '../companion/personalityMemoryService.ts';
import {
  GET_LIVE_NEWS_TOOL,
  GET_LIVE_WEATHER_TOOL,
  executeLiveInfoToolCall,
  isLiveInfoToolName,
} from '../info/liveInfoToolBridge.ts';
import { createMcpGuestUser, getMcpUserBySessionToken } from '../../../database/mcpDb.ts';
import { buildActiveMcpToolSetForUser } from '../mcp/mcpAiBridge.ts';
import { buildMcpControlContext } from '../mcp/mcpManagementTool.ts';
import { MCP_SESSION_COOKIE } from '../mcp/mcpUserSession.ts';
import { getPersonaProfile } from './voicePersonas.ts';

const LIVE_MODEL = 'gemini-4-live';
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

const KITSU_LIVE_QUICK_ACTION_TOOL: FunctionDeclaration = {
  name: 'kitsuQuickAction',
  description:
    'Execute a Quick Actions Workbench action ONLY after the user gives concrete details for tasks/notes (never call for vague statements like "task add korte hobe" without a real task title; ask first). For stopwatch controls (start/pause/lap/reset/status), timer controls, or clear note actions, call immediately. Supports tasks with notes & ISO due_at dates, sticky notes, timers, stopwatch, floating companion, or tab switching.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      type: {
        type: Type.STRING,
        description:
          'One of: task_add, task_update, task_toggle, task_delete, task_clear_done, task_list, task_run_ai, note_add, note_edit, note_color, note_pin, note_delete, note_clear, note_list, memory_add, memory_update, memory_delete, memory_toggle, memory_list, timer_start, timer_pause, timer_resume, timer_reset, timer_sound, timer_status, stopwatch_start, stopwatch_pause, stopwatch_lap, stopwatch_reset, stopwatch_status, floating_toggle, tab_switch, pc_tab_open, app_navigate, app_system, app_setting, character_pref',
      },
      title: { type: Type.STRING, description: 'Clean task or memory title (for task_add/task_update/memory_add/memory_update)' },
      note: { type: Type.STRING, description: 'Optional task note or AI instruction' },
      due_at: {
        type: Type.STRING,
        description: 'Optional ISO-8601 timestamp with timezone offset computed from CURRENT TIME & DATE CONTEXT',
      },
      priority: { type: Type.STRING, description: 'normal or high' },
      taskId: { type: Type.STRING, description: 'Optional exact task ID' },
      matchTitle: { type: Type.STRING, description: 'Keyword or ordinal ("first"/"last") to match an existing task' },
      done: { type: Type.BOOLEAN, description: 'Completion state for task_toggle/task_update' },
      noteId: { type: Type.STRING, description: 'Optional exact note ID' },
      content: { type: Type.STRING, description: 'Sticky note or memory content for note_add/note_edit/memory_add/memory_update' },
      matchContent: { type: Type.STRING, description: 'Keyword or ordinal ("first"/"last") to match an existing sticky note' },
      color: { type: Type.STRING, description: 'blue, amber, emerald, or rose (aliases like green/red/yellow accepted)' },
      pinned: { type: Type.BOOLEAN, description: 'Pin state for note_pin/note_add' },
      memoryId: { type: Type.STRING, description: 'Optional exact memory ID from MEMORY CONTROL INDEX' },
      matchMemory: { type: Type.STRING, description: 'Keyword, title, or ordinal ("first"/"last") to match/search memories' },
      memoryCategory: { type: Type.STRING, description: 'user_preferences, important_instructions, ongoing_projects, conversation_facts, or user_approved' },
      memoryType: { type: Type.STRING, description: 'working, episodic, personal, emotional, or long_term' },
      topic: { type: Type.STRING, description: 'Short memory topic slug' },
      tags: { type: Type.STRING, description: 'Comma-separated memory tags' },
      importance: { type: Type.NUMBER, description: 'Memory importance score 1-10' },
      memoryEnabled: { type: Type.BOOLEAN, description: 'Enable/disable flag for memory_toggle/memory_update' },
      durationSeconds: { type: Type.NUMBER, description: 'Timer duration in seconds for timer_start' },
      timerMode: { type: Type.STRING, description: 'focus, break, short, or custom' },
      timerLabel: { type: Type.STRING, description: 'Display label for timer_start' },
      soundEnabled: { type: Type.BOOLEAN, description: 'Timer alert sound enabled flag' },
      floatingVisible: { type: Type.BOOLEAN, description: 'Floating companion visibility' },
      toolTab: { type: Type.STRING, description: 'tasks, timer, stopwatch, notes, or pc' },
      targetPage: {
        type: Type.STRING,
        description: 'For app_navigate: dashboard, chats, tools, mcp, memory, character, or settings',
      },
      targetSubTab: {
        type: Type.STRING,
        description: 'For app_navigate: chat, history, agent, doc_brain, games, pc_control, mobile_remote, vault, todo, schedules, look, voice, general, permissions, api, tasks, timer, stopwatch, or notes',
      },
      systemAction: {
        type: Type.STRING,
        description: 'For app_system: chat_new, cursor_hud_open, cursor_hud_close, phone_mic_open, phone_mic_close, floating_show, floating_hide, floating_toggle, screen_help_run, voice_stop, voice_mute, voice_unmute, live_voice_start, live_voice_end, confirm_approve, confirm_cancel, workspace_refresh, or app_status',
      },
      settingKey: {
        type: Type.STRING,
        description: 'For app_setting or character_pref: memory_enabled, auto_failover, smart_clipboard_enabled, screen_hotkey_enabled, vault_auto_scan_enabled, pc_control.enabled, voice.autoSpeakReplies, voice.ttsEnabled, language, audio_vibe_sync_enabled, window_sitting_enabled, cursor_play_enabled, or floating_size',
      },
      settingValue: {
        type: Type.STRING,
        description: 'Value for app_setting/character_pref as string (e.g. "true", "false", "bn", "en", "auto", "1", "0", "180", "230")',
      },
    },
    required: ['type'],
  },
};

const KITSU_LIVE_PC_COMMAND_TOOL: FunctionDeclaration = {
  name: 'kitsuPcCommand',
  description:
    'Execute safe Windows/desktop PC, browser, window, media, or Screenshot & Receipt Vault actions when the user asks to open an app (Chrome, VS Code, Notepad) or website (YouTube, Google, Facebook, Spotify), play a song/video, close or open tabs, minimize/maximize/fullscreen/small-screen a window, download media, control volume, take a screenshot, find saved screenshots/bills/receipts/class routines ("গত সপ্তাহের বিদ্যুৎ বিলের স্ক্রিনশটটা বের করো"), scan the photo vault, check RAM/CPU/disk/battery, manage folders/files, or confirm ("haan"/"yes"/"na"/"cancel") a pending PC action.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      command: {
        type: Type.STRING,
        description:
          'The user PC, browser, tab, window, or media download command concisely in Bengali, Banglish, or English.',
      },
    },
    required: ['command'],
  },
};

// Module-scope client caches (never instantiated per audio packet)
const liveAiClients = new Map<string, GoogleGenAI>();
const sttAiClients = new Map<string, GoogleGenAI>();

function getLiveAiClient(apiKey: string): GoogleGenAI {
  const existing = liveAiClients.get(apiKey);
  if (existing) return existing;
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  liveAiClients.set(apiKey, client);
  return client;
}

function getSttAiClient(apiKey: string): GoogleGenAI {
  const existing = sttAiClients.get(apiKey);
  if (existing) return existing;
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  sttAiClients.set(apiKey, client);
  return client;
}

function wrapPcm16LeAsWav(pcm: Buffer, sampleRate = 16000): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function inferEmotionFromText(text: string): KitsuEmotion {
  const t = text.toLowerCase();
  if (/দুঃখ|মন খারাপ|কষ্ট|sorry|sad|দুঃখিত/.test(t)) return 'sad';
  if (/চিন্তা|বিশ্রাম|পাশে আছি|care|take care|ভালো থেকো|থাকবো/.test(t)) return 'caring';
  if (/লজ্জা|ইশ|shy|blush|ধন্যবাদ.*তোমাকে/.test(t)) return 'shy';
  if (/অভিমান|হুহ|sulky/.test(t)) return 'angry';
  if (/ঘুম|sleepy|night|শুভ রাত্রি/.test(t)) return 'sleepy';
  if (/বাহ|দারুণ|সত্যি|awesome|yay|হুররে|উচ্ছ্বসিত/.test(t)) return 'excited';
  if (/কীভাবে|আচ্ছা|কেন|বলো তো|জানতে|hmm|curious|\?/.test(t)) return 'thinking';
  if (/হাহা|খুশি|ভালো|মজা|সুন্দর|কেমন আছো|মিষ্টি|haha|glad/.test(t)) return 'happy';
  return 'happy';
}

function buildLiveVoiceSystemInstruction(params: {
  conversationId: string;
  persona?: KitsuVoicePersona;
  language?: string;
  clientTime?: Partial<ClientTimeContext> | null;
  mcpUserId?: string;
}): string {
  const settings = getSettings();
  const profile = getPersonaProfile(params.persona || settings.voice.kitsuPersona);
  const recentMsgs = listMessages(params.conversationId).slice(-6);
  const lastUserMsg = [...recentMsgs].reverse().find((m) => m.role === 'user')?.content || '';

  const memoryBlock = MemoryContextBuilder.build({
    query: lastUserMsg || 'user preferences and recent conversation context',
    conversationId: params.conversationId,
    memoryEnabled: settings.memory_enabled,
    defaultBudgetTokens: Math.min(150, settings.memory_context_budget || 150),
    skipAudit: true,
  });

  const dateTimeContext = buildCurrentDateTimeContext(params.clientTime);
  const quickActionsState = buildQuickActionsStateContext(params.clientTime);
  const memoryControlIndex = buildMemoryControlContext();
  const mcpControlIndex = params.mcpUserId ? buildMcpControlContext(params.mcpUserId) : '';
  const personalityContext = buildPersonalityPromptContext();

  const historySnippet =
    recentMsgs.length > 0
      ? `\n\nRecent conversation context:\n${recentMsgs
          .map((m) => `${m.role === 'user' ? 'User' : 'Kitsu'}: ${m.content.replace(/\s+/g, ' ').slice(0, 180)}`)
          .join('\n')}`
      : '';

  const languageRule =
    params.language && params.language.startsWith('en')
      ? 'Primary language: Natural conversational English, switching smoothly to Bangladeshi Bengali if the user speaks Bengali.'
      : 'Primary language: Natural everyday Bangladeshi Bengali (বাংলাদেশি বাংলা — e.g. কেমন আছো, বলো, করছি, হ্যাঁ, আচ্ছা), using simple clear pronunciation and switching smoothly only if the user speaks English.';

  return `${settings.system_prompt}

${personalityContext}

${dateTimeContext}

${quickActionsState}

${memoryControlIndex}

${mcpControlIndex}

LIVE VOICE CONVERSATION RULES:
- ${languageRule}
- Voice personality: ${profile.stylePrompt}
- Speak as if chatting live face-to-face: keep responses concise, warm, natural, and easy to listen to (usually 1-3 short conversational sentences unless the user asks for detailed explanation).
- Quick Actions & Full App Automation (AI Tool Calling): You have the kitsuQuickAction tool for EVERY page, tab, and system inside Kitsu: Tasks, Sticky Notes, Memory (memory_add, memory_update, memory_delete, memory_toggle, memory_list), Timer, Stopwatch, Floating Companion, AND full navigation (app_navigate to dashboard/chats/tools/mcp/memory/character/settings and all sub-tabs including agent, doc_brain, games, pc_control, mobile_remote, vault, todo, schedules, history, look, voice, general, permissions, api), global system actions (app_system: chat_new, cursor_hud_open, phone_mic_open, screen_help_run, voice_mute/unmute, live_voice_end, confirm_approve/cancel, workspace_refresh), app settings (app_setting), and character controls (character_pref). Call kitsuQuickAction immediately whenever the user asks to open/switch any page or toggle any Kitsu setting!
- MCP Discovery, Management & Connected Tools: You can search MCP servers with kitsuMcpDiscover, add/list/connect/disconnect/test/enable/disable/remove MCP servers with kitsuMcpManage, and directly invoke any connected MCP tool immediately when asked! Summarize tool results warmly in 1-2 short sentences and mention if OAuth/token sign-in is needed in MCP Hub.
- Autonomous Memory Control (never wait to be asked, no permission prompt needed): Silently judge every turn on your own:
  • Call kitsuQuickAction with type "memory_add" ONLY for durable, useful facts (name, city/language, lasting likes/dislikes, preferences, tools, ongoing projects/goals/habits/routines, or standing rules).
  • Call "memory_update" when a saved fact changes, or "memory_delete" when wrong/retracted.
  • SKIP silently for greetings, small talk, acks, generic questions, temporary moods, one-off commands, and duplicates already in MEMORY CONTROL INDEX. Never store passwords, API keys, or secrets.
- PC, Browser & Media Control: When PC control is enabled, you have the kitsuPcCommand tool. Always call kitsuPcCommand immediately whenever the user asks to open any app or open/search any website in a browser (e.g. YouTube, Google, Facebook, Spotify), play a song or music ("Ekta gan play koro", "[song] play koro"), find a saved screenshot, bill, receipt, or class routine ("গত সপ্তাহের বিদ্যুৎ বিলের স্ক্রিনশটটা বের করো", "ক্লাস রুটিনের ছবিটা দেখাও"), scan the photo vault, close or open a tab ("tab close", "new tab"), minimize/maximize/fullscreen/small-screen ("minimal", "full screen", "soto screen"), download a song or video, control volume, take a screenshot, check RAM/CPU/disk/battery, or reply "haan"/"yes"/"na"/"cancel" to a confirmation prompt. Never claim YouTube or a website cannot be opened because it is not installed as a desktop app—kitsuPcCommand opens it in the browser! Summarize the tool result warmly in 1-2 short sentences.
- IMPORTANT: Respond naturally FIRST. NEVER call kitsuQuickAction when the user only says something vague like "task add korte hobe" or "note add korbo" without concrete details! Ask warmly first. However, ALWAYS call kitsuQuickAction immediately for stopwatch controls (start/pause/lap/reset/status), timer controls, clear note commands, and memory add/edit/delete/toggle. Always resolve relative times ("কাল সকাল ১০টায়", "in 10 minutes") using the CURRENT TIME & DATE CONTEXT above.
- NEVER read out Markdown symbols, asterisks, brackets, JSON, or emotion tags aloud.
- Handle natural conversational pauses patiently and welcome follow-up questions naturally.${
    memoryBlock.contextText ? `\n\n${memoryBlock.contextText}` : ''
  }${historySnippet}`;
}

export async function transcribeSpeechAudio(params: {
  audioBase64: string;
  mimeType: string;
  language?: string;
}): Promise<{ transcript: string; model: string }> {
  const keyPool = getGeminiKeyPool();
  if (keyPool.length === 0) {
    throw new Error('No Gemini API key configured for speech transcription.');
  }

  let uploadMime = params.mimeType || 'audio/wav';
  let uploadBase64 = params.audioBase64;

  if (uploadMime.includes('audio/pcm')) {
    const rateMatch = /rate=(\d+)/.exec(uploadMime);
    const rate = rateMatch ? Number(rateMatch[1]) || 16000 : 16000;
    const rawPcm = Buffer.from(params.audioBase64, 'base64');
    const wavBuf = wrapPcm16LeAsWav(rawPcm, rate);
    uploadBase64 = wavBuf.toString('base64');
    uploadMime = 'audio/wav';
  }

  const langHint =
    params.language && params.language.startsWith('en')
      ? 'English or Bangladeshi Bengali'
      : 'Bangladeshi Bengali (বাংলাদেশি বাংলা), English, or Banglish';

  let lastErr: unknown = null;
  for (const apiKey of keyPool) {
    try {
      const ai = getSttAiClient(apiKey);
      const response = await ai.models.generateContent({
        model: TRANSCRIBE_MODEL,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: uploadMime,
                data: uploadBase64,
              },
            },
            {
              text: `Transcribe this spoken user audio cleanly. Primary language: ${langHint}. Return ONLY the exact spoken words in native script without quotes, timestamps, or commentary. If there is only silence or background noise with no clear speech, return an empty string.`,
            },
          ],
        },
      });
      const transcript = (response.text || '').trim();
      return { transcript, model: TRANSCRIBE_MODEL };
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Audio transcription failed.');
}

export interface LiveVoiceClientControlMessage {
  type: 'start' | 'audio' | 'text' | 'interrupt' | 'end';
  conversationId?: string;
  persona?: KitsuVoicePersona;
  language?: string;
  data?: string;
  text?: string;
  clientTime?: ClientTimeContext;
}

export interface LiveVoiceSocketHooks {
  mcpUserId?: string;
  onStateChange?: (state: 'connecting' | 'listening' | 'thinking' | 'speaking' | 'idle') => void;
  onQuickAction?: (action: QuickActionCommandResult) => void;
  onPcAction?: (action: {
    ok: boolean;
    bengaliResponse: string;
    emotion: KitsuEmotion;
    toolName?: string;
    intent?: string;
    riskLevel?: string;
    requiresConfirmation?: boolean;
    confirmationId?: string;
    confirmPromptBangla?: string;
    data?: Record<string, unknown>;
  }) => void;
  onTurnComplete?: (info: {
    userText: string;
    assistantText: string;
    emotion: KitsuEmotion;
    conversationId: string;
  }) => void;
  onClose?: () => void;
}

export interface BoundLiveVoiceSocket {
  handleMessage: (msg: LiveVoiceClientControlMessage) => void;
  close: () => void;
}

export function bindLiveVoiceSocket(
  clientWs: WebSocket,
  hooks?: LiveVoiceSocketHooks
): BoundLiveVoiceSocket {
  let session: Session | null = null;
  let closed = false;
  let activeConversationId = '';
  let userTranscriptBuffer = '';
  let assistantTranscriptBuffer = '';
  let modelSpeaking = false;
  let firstAudioChunkReceived = false;
  let pcCommandHandledInTurn = false;

  const sendJson = (payload: Record<string, unknown>) => {
    if (closed || clientWs.readyState !== WebSocket.OPEN) return;
    clientWs.send(JSON.stringify(payload));
  };

  const emitState = (state: 'connecting' | 'listening' | 'thinking' | 'speaking' | 'idle') => {
    sendJson({ type: 'state', state });
    hooks?.onStateChange?.(state);
  };

    const persistTurnIfAny = () => {
      const userText = userTranscriptBuffer.trim();
      const assistantText = assistantTranscriptBuffer.trim();
      userTranscriptBuffer = '';
      assistantTranscriptBuffer = '';

      if (!activeConversationId || (!userText && !assistantText)) {
        return;
      }

      const convId = activeConversationId;
      const detectedEmotion = assistantText ? inferEmotionFromText(assistantText) : 'happy';

      setImmediate(() => {
        try {
          let savedUserId = '';
          if (userText) {
            const savedUser = addMessage({
              conversationId: convId,
              role: 'user',
              content: userText,
              emotion: 'neutral',
            });
            savedUserId = savedUser.id;
          }
          if (assistantText) {
            addMessage({
              conversationId: convId,
              role: 'assistant',
              content: assistantText,
              emotion: detectedEmotion,
              intent: 'live_voice',
              taskStatus: 'completed',
              model: LIVE_MODEL,
            });
          }
          if (savedUserId && userText) {
            recordCompanionInteraction({ type: 'voice', text: userText });
            const settings = getSettings();
            runLocalMemoryPipeline({
              conversationId: convId,
              userMessageId: savedUserId,
              userMessage: userText,
              assistantEmotion: detectedEmotion,
              assistantIntent: 'live_voice',
              assistantTaskStatus: 'completed',
              memoryEnabled: settings.memory_enabled,
              autoSaveSuggested: settings.memory_enabled && settings.auto_suggest_memory,
            });
            scheduleConversationConsolidation(convId);
          }
        } catch {
          // non-fatal persistence failure
        }
      });
    };

    const closeGeminiSession = () => {
      if (session) {
        try {
          session.close();
        } catch {
          // ignore close errors
        }
        session = null;
      }
    };

    const connectGeminiLive = async (startMsg: LiveVoiceClientControlMessage) => {
      closeGeminiSession();
      emitState('connecting');
      userTranscriptBuffer = '';
      assistantTranscriptBuffer = '';
      modelSpeaking = false;
      firstAudioChunkReceived = false;
      pcCommandHandledInTurn = false;

      const requestedConvId =
        typeof startMsg.conversationId === 'string' && startMsg.conversationId.trim()
          ? startMsg.conversationId.trim()
          : '';

      if (requestedConvId && getConversation(requestedConvId)) {
        activeConversationId = requestedConvId;
      } else {
        const created = createConversation('Live Voice Chat');
        activeConversationId = created.id;
      }

      const keyPool = getGeminiKeyPool();
      if (keyPool.length === 0) {
        sendJson({
          type: 'fallback_required',
          reason: 'No Gemini API key configured. Switching to continuous pipeline mode.',
          conversationId: activeConversationId,
        });
        return;
      }

      const settings = getSettings();
      const profile = getPersonaProfile(startMsg.persona || settings.voice.kitsuPersona);
      const effectiveMcpUserId = hooks?.mcpUserId || createMcpGuestUser('Live Voice Guest').id;
      const activeMcpToolSet = buildActiveMcpToolSetForUser(effectiveMcpUserId, {
        includeManagementTools: true,
      });
      const systemInstruction = buildLiveVoiceSystemInstruction({
        conversationId: activeConversationId,
        persona: profile.id,
        language: startMsg.language || settings.voice.recognitionLang || 'bn-BD',
        clientTime: startMsg.clientTime,
        mcpUserId: effectiveMcpUserId,
      });

      let lastErr: unknown = null;

      for (const apiKey of keyPool) {
        if (closed) return;
        const liveAi = getLiveAiClient(apiKey);
        try {
          let opened = false;
          const connectedSession = await liveAi.live.connect({
            model: LIVE_MODEL,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: profile.prebuiltVoice,
                  },
                },
              },
              tools: [
                {
                  functionDeclarations: [
                    KITSU_LIVE_QUICK_ACTION_TOOL,
                    ...(settings.pc_control?.enabled !== false ? [KITSU_LIVE_PC_COMMAND_TOOL] : []),
                    GET_LIVE_WEATHER_TOOL,
                    GET_LIVE_NEWS_TOOL,
                    ...activeMcpToolSet.declarations,
                  ],
                },
              ],
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction,
            },
            callbacks: {
              onopen: () => {
                opened = true;
              },
              onmessage: (message: LiveServerMessage) => {
                if (closed) return;

                if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
                  const calls = message.toolCall.functionCalls;
                  void (async () => {
                    const functionResponses = [];
                    for (const call of calls) {
                      if (call.name === 'kitsuQuickAction' && call.args && typeof call.args === 'object') {
                        const actionRes = await executeAiQuickAction(
                          call.args as unknown as AiQuickActionPayload,
                          '',
                          'happy',
                          { conversationId: activeConversationId ?? undefined }
                        ).catch(() => null);
                        if (actionRes?.handled) {
                          sendJson({ type: 'quick_action', quickAction: actionRes });
                          hooks?.onQuickAction?.(actionRes);
                        }
                        functionResponses.push({
                          id: call.id,
                          name: call.name,
                          response: actionRes?.handled
                            ? {
                                ok: true,
                                kind: actionRes.kind,
                                summary: actionRes.replyText,
                                task: actionRes.payload?.task
                                  ? {
                                      id: actionRes.payload.task.id,
                                      title: actionRes.payload.task.title,
                                      note: actionRes.payload.task.note,
                                      due_at: actionRes.payload.task.due_at,
                                      done: actionRes.payload.task.done,
                                    }
                                  : undefined,
                                notes: actionRes.payload?.notes
                                  ? actionRes.payload.notes.slice(0, 8).map((n) => ({
                                      id: n.id,
                                      content: n.content,
                                      color: n.color,
                                      pinned: n.pinned,
                                    }))
                                  : undefined,
                                memories: actionRes.payload?.memories
                                  ? actionRes.payload.memories.slice(0, 10).map((m) => ({
                                      id: m.id,
                                      title: m.title,
                                      content: m.content.slice(0, 80),
                                      memory_type: m.memory_type,
                                      is_enabled: m.is_enabled,
                                    }))
                                  : undefined,
                              }
                            : {
                                ok: false,
                                error: 'Action could not be applied (missing details, secret blocked, or matching item not found).',
                              },
                        });
                      } else if (
                        call.name === 'kitsuPcCommand' &&
                        settings.pc_control?.enabled !== false &&
                        call.args &&
                        typeof call.args === 'object'
                      ) {
                        const rawCommand = String(
                          (call.args as { command?: unknown }).command || ''
                        ).trim();
                        const pcRes = await processBanglaPcCommand({
                          text: rawCommand,
                          source: 'voice',
                        }).catch(() => null);
                        if (pcRes) {
                          pcCommandHandledInTurn = true;
                          sendJson({ type: 'pc_action', pcAction: pcRes });
                          hooks?.onPcAction?.({
                            ok: pcRes.ok,
                            bengaliResponse: pcRes.bengaliResponse,
                            emotion: pcRes.emotion,
                            toolName: pcRes.toolName,
                            intent: pcRes.intent,
                            riskLevel: pcRes.riskLevel,
                            requiresConfirmation: pcRes.requiresConfirmation,
                            confirmationId: pcRes.confirmationId,
                            confirmPromptBangla: pcRes.confirmPromptBangla,
                            data: pcRes.data,
                          });
                          functionResponses.push({
                            id: call.id,
                            name: call.name,
                            response: {
                              ok: pcRes.ok,
                              status: pcRes.status,
                              toolName: pcRes.toolName,
                              summary: pcRes.bengaliResponse,
                              requiresConfirmation: Boolean(pcRes.requiresConfirmation),
                              data: pcRes.data,
                            },
                          });
                        } else {
                          functionResponses.push({
                            id: call.id,
                            name: call.name,
                            response: {
                              ok: false,
                              error: 'Could not run that PC command.',
                            },
                          });
                        }
                      } else if (call.name && isLiveInfoToolName(call.name)) {
                        const infoRes = await executeLiveInfoToolCall(
                          call.name,
                          (call.args as Record<string, unknown>) || {}
                        ).catch(() => null);
                        if (infoRes) {
                          sendJson({ type: 'live_info', liveInfo: infoRes.payload });
                          functionResponses.push({
                            id: call.id,
                            name: call.name,
                            response: infoRes.toolResultForModel,
                          });
                        } else {
                          functionResponses.push({
                            id: call.id,
                            name: call.name,
                            response: { ok: false, error: 'Live info lookup failed.' },
                          });
                        }
                      } else if (call.name) {
                        const mcpRes = await activeMcpToolSet
                          .executeByCallName(
                            call.name,
                            (call.args as Record<string, unknown>) || {},
                            activeConversationId
                          )
                          .catch(() => null);
                        if (mcpRes) {
                          sendJson({
                            type: 'mcp_tool_event',
                            event: {
                              serverId: mcpRes.serverId,
                              serverName: mcpRes.serverName,
                              toolName: mcpRes.toolName,
                              status: mcpRes.status,
                              durationMs: mcpRes.durationMs,
                              summary: mcpRes.summary,
                            },
                          });
                          functionResponses.push({
                            id: call.id,
                            name: call.name,
                            response: {
                              ok: mcpRes.ok,
                              status: mcpRes.status,
                              summary: mcpRes.summary,
                              output: mcpRes.outputText.slice(0, 1200),
                              requiresConfirmation: Boolean(mcpRes.requiresConfirmation),
                              error: mcpRes.error,
                            },
                          });
                        } else {
                          functionResponses.push({
                            id: call.id,
                            name: call.name,
                            response: { ok: false, error: 'MCP tool call failed.' },
                          });
                        }
                      } else {
                        functionResponses.push({
                          id: call.id,
                          name: call.name,
                          response: { ok: false, error: 'Unsupported tool call.' },
                        });
                      }
                    }
                    if (!closed && session === connectedSession && functionResponses.length > 0) {
                      try {
                        connectedSession.sendToolResponse({ functionResponses });
                      } catch {
                        // ignore send response after close
                      }
                    }
                  })();
                }

                const sc = message.serverContent;
                if (!sc) return;

                if (sc.interrupted) {
                  modelSpeaking = false;
                  pcCommandHandledInTurn = false;
                  persistTurnIfAny();
                  sendJson({ type: 'interrupted' });
                  emitState('listening');
                  return;
                }

                if (sc.inputTranscription?.text) {
                  const piece = sc.inputTranscription.text;
                  userTranscriptBuffer = userTranscriptBuffer
                    ? `${userTranscriptBuffer} ${piece}`.replace(/\s+/g, ' ').trim()
                    : piece.trim();
                  sendJson({
                    type: 'input_transcript',
                    text: userTranscriptBuffer,
                  });
                  if (!modelSpeaking) {
                    emitState('listening');
                  }
                }

                if (sc.outputTranscription?.text) {
                  const piece = sc.outputTranscription.text;
                  assistantTranscriptBuffer = assistantTranscriptBuffer
                    ? `${assistantTranscriptBuffer}${piece}`
                    : piece;
                  const emotion = inferEmotionFromText(assistantTranscriptBuffer);
                  sendJson({
                    type: 'output_transcript',
                    text: assistantTranscriptBuffer.trim(),
                    emotion,
                  });
                }

                const parts = sc.modelTurn?.parts ?? [];
                for (const part of parts) {
                  if (part.inlineData?.data) {
                    if (!modelSpeaking) {
                      modelSpeaking = true;
                      firstAudioChunkReceived = true;
                      emitState('speaking');
                    }
                    sendJson({
                      type: 'audio',
                      data: part.inlineData.data,
                      sampleRate: 24000,
                    });
                  }
                }

                if (sc.turnComplete) {
                  modelSpeaking = false;
                  const alreadyHandledPc = pcCommandHandledInTurn;
                  pcCommandHandledInTurn = false;
                  const finalUser = userTranscriptBuffer.trim();
                  const finalAssistant = assistantTranscriptBuffer.trim();
                  const emotion = finalAssistant ? inferEmotionFromText(finalAssistant) : 'happy';
                  persistTurnIfAny();
                  const notifyTurnComplete = async () => {
                    let pcAction: Awaited<ReturnType<typeof tryProcessChatPcCommand>> = null;
                    if (!alreadyHandledPc && finalUser && settings.pc_control?.enabled !== false) {
                      pcAction = await tryProcessChatPcCommand(finalUser).catch(() => null);
                    }
                    if (pcAction) {
                      hooks?.onPcAction?.({
                        ok: pcAction.ok,
                        bengaliResponse: pcAction.bengaliResponse,
                        emotion: pcAction.emotion,
                        toolName: pcAction.toolName,
                        intent: pcAction.intent,
                        riskLevel: pcAction.riskLevel,
                        requiresConfirmation: pcAction.requiresConfirmation,
                        confirmationId: pcAction.confirmationId,
                        confirmPromptBangla: pcAction.confirmPromptBangla,
                        data: pcAction.data,
                      });
                    }
                    sendJson({
                      type: 'turn_complete',
                      userText: finalUser,
                      assistantText: finalAssistant,
                      emotion,
                      conversationId: activeConversationId,
                      pcAction: pcAction || undefined,
                    });
                    hooks?.onTurnComplete?.({
                      userText: finalUser,
                      assistantText: finalAssistant,
                      emotion,
                      conversationId: activeConversationId,
                    });
                    emitState('listening');
                  };
                  void notifyTurnComplete();
                }
              },
              onerror: (errEvent) => {
                if (closed) return;
                const msg =
                  (errEvent as { message?: string } | undefined)?.message ||
                  'Gemini Live session error.';
                addLog('warn', 'voice', `Gemini Live WebSocket error: ${msg}`);
                if (!firstAudioChunkReceived) {
                  sendJson({
                    type: 'fallback_required',
                    reason: msg,
                    conversationId: activeConversationId,
                  });
                } else {
                  sendJson({ type: 'error', message: msg });
                }
              },
              onclose: (closeEv) => {
                if (closed) return;
                const reason =
                  (closeEv as { reason?: string; code?: number } | undefined)?.reason || '';
                const code = (closeEv as { code?: number } | undefined)?.code;
                if (code && code !== 1000 && code !== 1001) {
                  addLog(
                    'warn',
                    'voice',
                    `Gemini Live closed unexpectedly (${code}${reason ? `: ${reason}` : ''})`
                  );
                  if (!opened || !firstAudioChunkReceived) {
                    sendJson({
                      type: 'fallback_required',
                      reason: reason || `Live connection closed (${code}).`,
                      conversationId: activeConversationId,
                    });
                    return;
                  }
                  sendJson({
                    type: 'error',
                    message: reason || `Live session disconnected (${code}).`,
                  });
                }
              },
            },
          });

          if (closed) {
            connectedSession.close();
            return;
          }

          session = connectedSession;
          sendJson({
            type: 'ready',
            mode: 'gemini_live',
            model: LIVE_MODEL,
            conversationId: activeConversationId,
            voiceName: profile.prebuiltVoice,
          });
          emitState('listening');
          return;
        } catch (err) {
          lastErr = err;
          addLog(
            'warn',
            'voice',
            `Gemini Live connect attempt failed: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }

      const reason =
        lastErr instanceof Error ? lastErr.message : 'Gemini Live API unavailable right now.';
      sendJson({
        type: 'fallback_required',
        reason,
        conversationId: activeConversationId,
      });
    };

    const handleMessage = (msg: LiveVoiceClientControlMessage) => {
      if (closed) return;

      if (msg.type === 'start') {
        void connectGeminiLive(msg);
        return;
      }

      if (msg.type === 'audio' && msg.data && session) {
        try {
          session.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch {
          // ignore transient send after close
        }
        return;
      }

      if (msg.type === 'text' && msg.text && session) {
        try {
          userTranscriptBuffer = msg.text.trim();
          emitState('thinking');
          session.sendRealtimeInput({
            text: msg.text.trim(),
          });
        } catch {
          // ignore send errors
        }
        return;
      }

      if (msg.type === 'interrupt') {
        modelSpeaking = false;
        emitState('listening');
        return;
      }

      if (msg.type === 'end') {
        persistTurnIfAny();
        closeGeminiSession();
        emitState('idle');
      }
    };

    const close = () => {
      if (closed) return;
      closed = true;
      persistTurnIfAny();
      closeGeminiSession();
      hooks?.onClose?.();
    };

    return { handleMessage, close };
}

export function attachLiveVoiceWebSocket(httpServer: http.Server): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.prependListener('upgrade', (req, socket, head) => {
    const reqUrl = req.url || '/';
    let pathname = reqUrl;
    try {
      pathname = new URL(reqUrl, 'http://127.0.0.1').pathname;
    } catch {
      // keep raw path
    }
    if (pathname !== '/ws/live-voice') {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (clientWs: WebSocket, req: http.IncomingMessage) => {
    const cookieHeader = String(req.headers.cookie || '');
    const match = new RegExp(`(?:^|;\\s*)${MCP_SESSION_COOKIE}=([^;]+)`).exec(cookieHeader);
    const sessionUser = match ? getMcpUserBySessionToken(decodeURIComponent(match[1])) : null;
    const bound = bindLiveVoiceSocket(clientWs, {
      mcpUserId: sessionUser?.id,
    });

    clientWs.on('message', (raw) => {
      let msg: LiveVoiceClientControlMessage;
      try {
        msg = JSON.parse(raw.toString()) as LiveVoiceClientControlMessage;
      } catch {
        return;
      }
      bound.handleMessage(msg);
    });

    clientWs.on('close', () => {
      bound.close();
    });
  });
}
