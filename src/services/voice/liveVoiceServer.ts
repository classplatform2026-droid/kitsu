import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from '@google/genai';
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
import type { KitsuEmotion, KitsuVoicePersona } from '../../types/kitsu.ts';
import { MemoryContextBuilder } from '../memory/MemoryContextBuilder.ts';
import { scheduleConversationConsolidation } from '../memory/memoryConsolidator.ts';
import { runLocalMemoryPipeline } from '../memory/memoryPipeline.ts';
import { tryProcessChatPcCommand } from '../pcControl/bengaliIntentRouter.ts';
import { tryProcessQuickActionCommand } from '../quickActions/quickActionCommandRouter.ts';
import { getPersonaProfile } from './voicePersonas.ts';

const LIVE_MODEL = 'gemini-4-live';
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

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
}): string {
  const settings = getSettings();
  const profile = getPersonaProfile(params.persona || settings.voice.kitsuPersona);
  const recentMsgs = listMessages(params.conversationId).slice(-6);
  const lastUserMsg = [...recentMsgs].reverse().find((m) => m.role === 'user')?.content || '';

  const memoryBlock = MemoryContextBuilder.build({
    query: lastUserMsg || 'user preferences and recent conversation context',
    conversationId: params.conversationId,
    memoryEnabled: settings.memory_enabled,
    defaultBudgetTokens: Math.min(180, settings.memory_context_budget || 180),
    skipAudit: true,
  });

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

LIVE VOICE CONVERSATION RULES:
- ${languageRule}
- Voice personality: ${profile.stylePrompt}
- Speak as if chatting live face-to-face: keep responses concise, warm, natural, and easy to listen to (usually 1-3 short conversational sentences unless the user asks for detailed explanation).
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

interface ClientControlMessage {
  type: 'start' | 'audio' | 'text' | 'interrupt' | 'end';
  conversationId?: string;
  persona?: KitsuVoicePersona;
  language?: string;
  data?: string;
  text?: string;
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

  wss.on('connection', (clientWs: WebSocket) => {
    let session: Session | null = null;
    let closed = false;
    let activeConversationId = '';
    let userTranscriptBuffer = '';
    let assistantTranscriptBuffer = '';
    let modelSpeaking = false;
    let firstAudioChunkReceived = false;

    const sendJson = (payload: Record<string, unknown>) => {
      if (closed || clientWs.readyState !== WebSocket.OPEN) return;
      clientWs.send(JSON.stringify(payload));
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
            const settings = getSettings();
            runLocalMemoryPipeline({
              conversationId: convId,
              userMessageId: savedUserId,
              userMessage: userText,
              assistantEmotion: detectedEmotion,
              assistantIntent: 'live_voice',
              assistantTaskStatus: 'completed',
              memoryEnabled: settings.memory_enabled,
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

    const connectGeminiLive = async (startMsg: ClientControlMessage) => {
      closeGeminiSession();
      userTranscriptBuffer = '';
      assistantTranscriptBuffer = '';
      modelSpeaking = false;
      firstAudioChunkReceived = false;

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
      const systemInstruction = buildLiveVoiceSystemInstruction({
        conversationId: activeConversationId,
        persona: profile.id,
        language: startMsg.language || settings.voice.recognitionLang || 'bn-BD',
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
                const sc = message.serverContent;
                if (!sc) return;

                if (sc.interrupted) {
                  modelSpeaking = false;
                  persistTurnIfAny();
                  sendJson({ type: 'interrupted' });
                  sendJson({ type: 'state', state: 'listening' });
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
                    sendJson({ type: 'state', state: 'listening' });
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
                      sendJson({ type: 'state', state: 'speaking' });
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
                  const finalUser = userTranscriptBuffer.trim();
                  const finalAssistant = assistantTranscriptBuffer.trim();
                  const emotion = finalAssistant ? inferEmotionFromText(finalAssistant) : 'happy';
                  persistTurnIfAny();
                  const notifyTurnComplete = async () => {
                    let quickAction: Awaited<ReturnType<typeof tryProcessQuickActionCommand>> = null;
                    if (finalUser) {
                      quickAction = await tryProcessQuickActionCommand(finalUser).catch(() => null);
                      if (!quickAction && settings.pc_control?.enabled !== false) {
                        await tryProcessChatPcCommand(finalUser).catch(() => null);
                      }
                    }
                    sendJson({
                      type: 'turn_complete',
                      userText: finalUser,
                      assistantText: finalAssistant,
                      emotion,
                      conversationId: activeConversationId,
                      quickAction: quickAction || undefined,
                    });
                    sendJson({ type: 'state', state: 'listening' });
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
          sendJson({ type: 'state', state: 'listening' });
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

    clientWs.on('message', (raw) => {
      if (closed) return;
      let msg: ClientControlMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientControlMessage;
      } catch {
        return;
      }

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
          sendJson({ type: 'state', state: 'thinking' });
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
        sendJson({ type: 'state', state: 'listening' });
        return;
      }

      if (msg.type === 'end') {
        persistTurnIfAny();
        closeGeminiSession();
        sendJson({ type: 'state', state: 'idle' });
      }
    });

    clientWs.on('close', () => {
      closed = true;
      persistTurnIfAny();
      closeGeminiSession();
    });
  });
}
