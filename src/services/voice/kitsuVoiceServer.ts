import { GoogleGenAI } from '@google/genai';
import { getGeminiKeyPool } from '../../../database/db.ts';
import type { KitsuEmotion, KitsuVoicePersona, VoiceEngineMode } from '../../types/kitsu.ts';
import {
  getCustomVoiceEngineStatus,
  getOrLoadCustomTts,
  streamCustomKitsuVoicePcm,
  synthesizeCustomKitsuVoice,
  warmUpCustomVoiceEngine,
} from './customVoiceServer.ts';
import { EMOTION_VOICE_DIRECTIONS, getPersonaProfile } from './voicePersonas.ts';

export { getCustomVoiceEngineStatus, getOrLoadCustomTts, warmUpCustomVoiceEngine };

function createTtsClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const PRIMARY_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const FALLBACK_TTS_MODEL = 'gemini-3.8-flash-tts';
const MAX_TTS_CACHE = 32;

interface CachedVoiceEntry {
  audioBase64: string;
  mimeType: string;
  model: string;
  persona: KitsuVoicePersona;
}

const serverVoiceCache = new Map<string, CachedVoiceEntry>();
const serverPcmCache = new Map<string, { pcm: Buffer; model: string }>();

function getCachedVoice(key: string): CachedVoiceEntry | undefined {
  const hit = serverVoiceCache.get(key);
  if (!hit) return undefined;
  serverVoiceCache.delete(key);
  serverVoiceCache.set(key, hit);
  return hit;
}

function setCachedVoice(key: string, entry: CachedVoiceEntry): void {
  if (serverVoiceCache.size >= MAX_TTS_CACHE) {
    const oldest = serverVoiceCache.keys().next().value;
    if (oldest) serverVoiceCache.delete(oldest);
  }
  serverVoiceCache.set(key, entry);
}

function getCachedPcm(key: string): { pcm: Buffer; model: string } | undefined {
  const hit = serverPcmCache.get(key);
  if (!hit) return undefined;
  serverPcmCache.delete(key);
  serverPcmCache.set(key, hit);
  return hit;
}

function setCachedPcm(key: string, entry: { pcm: Buffer; model: string }): void {
  if (serverPcmCache.size >= MAX_TTS_CACHE) {
    const oldest = serverPcmCache.keys().next().value;
    if (oldest) serverPcmCache.delete(oldest);
  }
  serverPcmCache.set(key, entry);
}

export function prepareSpeechText(rawText: string): string {
  return rawText
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/[*_#>~|]/g, '')
    .replace(/\s*[-•]\s+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
}

export function buildExpressiveVoiceScript(
  cleanText: string,
  _emotion: KitsuEmotion,
  _expressiveDelivery: boolean,
  _model: string
): string {
  // Never force artificial <laugh>, <gasp>, or forced sound effects into speech
  return cleanText;
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /500|502|503|504|timeout|ECONNRESET|ETIMEDOUT/i.test(msg);
}

export class VoiceSynthesisError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function toFriendlyVoiceError(err: unknown): VoiceSynthesisError {
  if (err instanceof VoiceSynthesisError) return err;
  const raw = err instanceof Error ? err.message : String(err);
  if (isQuotaError(err)) {
    return new VoiceSynthesisError(
      'Gemini neural voice free-tier quota exceeded (429). Add a billing-enabled API key in Settings > Secrets, or switch to System Browser Voice.',
      429
    );
  }
  if (/403|PERMISSION_DENIED|API_KEY_INVALID|API key not valid/i.test(raw)) {
    return new VoiceSynthesisError(
      'Gemini API key is invalid or missing permissions. Check Settings > Secrets.',
      403
    );
  }
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; code?: number } };
    if (parsed?.error?.message) {
      return new VoiceSynthesisError(parsed.error.message, parsed.error.code || 500);
    }
  } catch {
    // plain text error
  }
  return new VoiceSynthesisError(raw || 'Voice synthesis failed.', 500);
}

async function callGeminiTts(params: {
  apiKey: string;
  model: string;
  text: string;
  style: string;
  voiceName: 'Zephyr' | 'Puck' | 'Kore';
}): Promise<{ audioBase64: string; mimeType: string }> {
  const ttsAi = createTtsClient(params.apiKey);
  const response = await ttsAi.models.generateContent({
    model: params.model,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: params.text,
            speechMetadata: {
              style: params.style,
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: params.voiceName,
          },
        },
      },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((p) => p.inlineData?.data);
  const audioBase64 = audioPart?.inlineData?.data;
  const mimeType = audioPart?.inlineData?.mimeType || 'audio/wav';

  if (!audioBase64) {
    throw new Error('Voice synthesizer returned an empty audio response.');
  }

  return { audioBase64, mimeType };
}

export async function synthesizeKitsuVoice(params: {
  text: string;
  engine?: VoiceEngineMode;
  persona?: KitsuVoicePersona;
  emotion?: KitsuEmotion;
  expressiveDelivery?: boolean;
}): Promise<{
  audioBase64: string;
  mimeType: string;
  model: string;
  persona: KitsuVoicePersona;
  cached?: boolean;
}> {
  const cleanText = prepareSpeechText(params.text);
  if (!cleanText) {
    throw new VoiceSynthesisError('No speakable text provided.', 400);
  }

  const profile = getPersonaProfile(params.persona);
  const emotionKey: KitsuEmotion =
    params.emotion && params.emotion in EMOTION_VOICE_DIRECTIONS
      ? params.emotion
      : 'neutral';
  const engine: VoiceEngineMode = params.engine || 'kitsu_custom';

  const expressive = params.expressiveDelivery !== false;

  if (engine === 'kitsu_custom') {
    return synthesizeCustomKitsuVoice({
      cleanText,
      persona: profile.id,
      emotion: emotionKey,
      expressiveDelivery: expressive,
    });
  }

  const keyPool = getGeminiKeyPool();
  if (keyPool.length === 0) {
    return synthesizeCustomKitsuVoice({
      cleanText,
      persona: profile.id,
      emotion: emotionKey,
      expressiveDelivery: expressive,
    });
  }

  const cacheKey = `${profile.id}::${emotionKey}::${expressive ? '1' : '0'}::${cleanText}`;

  const cached = getCachedVoice(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  const emotionCue = EMOTION_VOICE_DIRECTIONS[emotionKey];
  const style = `${profile.stylePrompt} Emotional variation: ${emotionCue}. Maintain identical speaker identity, natural Bangladeshi Bengali pronunciation, and smooth conversational phrasing without artificial pauses or forced cuteness.`;

  const modelsToTry = [PRIMARY_TTS_MODEL, FALLBACK_TTS_MODEL];

  for (const apiKey of keyPool) {
    for (const model of modelsToTry) {
      const spokenScript = buildExpressiveVoiceScript(cleanText, emotionKey, expressive, model);
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const { audioBase64, mimeType } = await callGeminiTts({
            apiKey,
            model,
            text: spokenScript,
            style,
            voiceName: profile.prebuiltVoice,
          });

          const result: CachedVoiceEntry = {
            audioBase64,
            mimeType,
            model,
            persona: profile.id,
          };
          setCachedVoice(cacheKey, result);
          return { ...result, cached: false };
        } catch (err) {
          if (isQuotaError(err)) {
            break;
          }
          if (attempt === 0 && isTransientError(err)) {
            await new Promise((r) => setTimeout(r, 350));
            continue;
          }
          break;
        }
      }
    }
  }

  // Seamless fallback to unlimited custom voice engine so quota limits never stop speech
  return synthesizeCustomKitsuVoice({
    cleanText,
    persona: profile.id,
    emotion: emotionKey,
    expressiveDelivery: expressive,
  });
}

/**
 * Streams raw 24kHz mono 16-bit LE PCM chunks as soon as audio emits
 * for ultra-low time-to-first-audio latency.
 */
export async function streamKitsuVoicePcm(params: {
  text: string;
  engine?: VoiceEngineMode;
  persona?: KitsuVoicePersona;
  emotion?: KitsuEmotion;
  expressiveDelivery?: boolean;
  signal?: AbortSignal;
  onStartHeaders: (model: string, cached: boolean) => void;
  onPcmChunk: (chunk: Buffer) => void;
}): Promise<void> {
  const cleanText = prepareSpeechText(params.text);
  if (!cleanText) {
    throw new VoiceSynthesisError('No speakable text provided.', 400);
  }

  const profile = getPersonaProfile(params.persona);
  const emotionKey: KitsuEmotion =
    params.emotion && params.emotion in EMOTION_VOICE_DIRECTIONS
      ? params.emotion
      : 'neutral';
  const engine: VoiceEngineMode = params.engine || 'kitsu_custom';

  const expressive = params.expressiveDelivery !== false;

  if (engine === 'kitsu_custom') {
    await streamCustomKitsuVoicePcm({
      cleanText,
      persona: profile.id,
      emotion: emotionKey,
      expressiveDelivery: expressive,
      signal: params.signal,
      onStartHeaders: params.onStartHeaders,
      onPcmChunk: params.onPcmChunk,
    });
    return;
  }

  const keyPool = getGeminiKeyPool();
  if (keyPool.length === 0) {
    await streamCustomKitsuVoicePcm({
      cleanText,
      persona: profile.id,
      emotion: emotionKey,
      expressiveDelivery: expressive,
      signal: params.signal,
      onStartHeaders: params.onStartHeaders,
      onPcmChunk: params.onPcmChunk,
    });
    return;
  }

  const cacheKey = `${profile.id}::${emotionKey}::${expressive ? '1' : '0'}::${cleanText}`;

  const cachedPcm = getCachedPcm(cacheKey);
  if (cachedPcm) {
    params.onStartHeaders(cachedPcm.model, true);
    params.onPcmChunk(cachedPcm.pcm);
    return;
  }

  const emotionCue = EMOTION_VOICE_DIRECTIONS[emotionKey];
  const style = `${profile.stylePrompt} Emotional variation: ${emotionCue}. Maintain identical speaker identity, natural Bangladeshi Bengali pronunciation, and smooth conversational phrasing without artificial pauses or forced cuteness.`;

  const modelsToTry = [PRIMARY_TTS_MODEL, FALLBACK_TTS_MODEL];

  for (const apiKey of keyPool) {
    const ttsAi = createTtsClient(apiKey);
    for (const model of modelsToTry) {
      const spokenScript = buildExpressiveVoiceScript(cleanText, emotionKey, expressive, model);
      let headersSent = false;
      try {
        const responseStream = await ttsAi.models.generateContentStream({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: spokenScript,
                  speechMetadata: { style },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: profile.prebuiltVoice,
                },
              },
            },
          },
        });

        const collected: Buffer[] = [];

        for await (const chunk of responseStream) {
          if (params.signal?.aborted) return;
          const parts = chunk.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            const b64 = part.inlineData?.data;
            if (b64) {
              const buf = Buffer.from(b64, 'base64');
              if (buf.length > 0) {
                if (!headersSent) {
                  headersSent = true;
                  params.onStartHeaders(model, false);
                }
                collected.push(buf);
                params.onPcmChunk(buf);
              }
            }
          }
        }

        if (collected.length > 0) {
          setCachedPcm(cacheKey, { pcm: Buffer.concat(collected), model });
          return;
        }

        throw new Error('Voice stream produced empty audio.');
      } catch (err) {
        if (params.signal?.aborted) return;
        if (headersSent) {
          throw toFriendlyVoiceError(err);
        }
        // Try next model or key, then fall back to unlimited custom voice engine
      }
    }
  }

  // Seamless fallback to unlimited custom voice engine so quota limits never stop speech
  await streamCustomKitsuVoicePcm({
    cleanText,
    persona: profile.id,
    emotion: emotionKey,
    expressiveDelivery: expressive,
    signal: params.signal,
    onStartHeaders: params.onStartHeaders,
    onPcmChunk: params.onPcmChunk,
  });
}
