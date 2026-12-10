import { GoogleGenAI } from '@google/genai';
import type { KitsuEmotion, KitsuVoicePersona } from '../../types/kitsu.ts';
import { EMOTION_VOICE_DIRECTIONS, getPersonaProfile } from './voicePersonas.ts';

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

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
  emotion: KitsuEmotion,
  expressiveDelivery: boolean,
  model: string
): string {
  if (!expressiveDelivery || model !== FALLBACK_TTS_MODEL) return cleanText;

  let script = cleanText;
  if (emotion === 'excited' && script.length < 220 && !script.includes('<')) {
    script = `<laugh> ${script}`;
  } else if (emotion === 'happy' && /^(hi|hello|hey|konichiwa|yay|aww)/i.test(script)) {
    script = `<breath> ${script}`;
  } else if (emotion === 'surprised' && script.length < 180) {
    script = `<gasp> ${script}`;
  } else if ((emotion === 'caring' || emotion === 'shy' || emotion === 'sleepy') && script.length > 35) {
    script = `<breath> ${script}`;
  }
  return script;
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
  model: string;
  text: string;
  style: string;
  voiceName: 'Zephyr' | 'Puck' | 'Kore';
}): Promise<{ audioBase64: string; mimeType: string }> {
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
  if (!process.env.GEMINI_API_KEY) {
    throw new VoiceSynthesisError('GEMINI_API_KEY is not configured in server secrets.', 400);
  }

  const cleanText = prepareSpeechText(params.text);
  if (!cleanText) {
    throw new VoiceSynthesisError('No speakable text provided.', 400);
  }

  const profile = getPersonaProfile(params.persona);
  const emotionKey: KitsuEmotion =
    params.emotion && params.emotion in EMOTION_VOICE_DIRECTIONS
      ? params.emotion
      : 'neutral';
  const expressive = params.expressiveDelivery !== false;
  const cacheKey = `${profile.id}::${emotionKey}::${expressive ? '1' : '0'}::${cleanText}`;

  const cached = getCachedVoice(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  const emotionCue = EMOTION_VOICE_DIRECTIONS[emotionKey];
  const style = `${profile.stylePrompt} Emotional tone: ${emotionCue}. Keep pacing crisp, smooth, and studio-clear.`;

  const modelsToTry = [PRIMARY_TTS_MODEL, FALLBACK_TTS_MODEL];
  let lastError: unknown = null;

  for (const model of modelsToTry) {
    const spokenScript = buildExpressiveVoiceScript(cleanText, emotionKey, expressive, model);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const { audioBase64, mimeType } = await callGeminiTts({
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
        lastError = err;
        if (isQuotaError(err)) {
          break;
        }
        if (attempt === 0 && isTransientError(err)) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        throw toFriendlyVoiceError(err);
      }
    }
  }

  throw toFriendlyVoiceError(lastError);
}

/**
 * Streams raw 24kHz mono 16-bit LE PCM chunks as soon as Gemini emits them
 * for ultra-low time-to-first-audio latency.
 */
export async function streamKitsuVoicePcm(params: {
  text: string;
  persona?: KitsuVoicePersona;
  emotion?: KitsuEmotion;
  expressiveDelivery?: boolean;
  signal?: AbortSignal;
  onStartHeaders: (model: string, cached: boolean) => void;
  onPcmChunk: (chunk: Buffer) => void;
}): Promise<void> {
  if (!process.env.GEMINI_API_KEY) {
    throw new VoiceSynthesisError('GEMINI_API_KEY is not configured in server secrets.', 400);
  }

  const cleanText = prepareSpeechText(params.text);
  if (!cleanText) {
    throw new VoiceSynthesisError('No speakable text provided.', 400);
  }

  const profile = getPersonaProfile(params.persona);
  const emotionKey: KitsuEmotion =
    params.emotion && params.emotion in EMOTION_VOICE_DIRECTIONS
      ? params.emotion
      : 'neutral';
  const expressive = params.expressiveDelivery !== false;
  const cacheKey = `${profile.id}::${emotionKey}::${expressive ? '1' : '0'}::${cleanText}`;

  const cachedPcm = getCachedPcm(cacheKey);
  if (cachedPcm) {
    params.onStartHeaders(cachedPcm.model, true);
    params.onPcmChunk(cachedPcm.pcm);
    return;
  }

  const emotionCue = EMOTION_VOICE_DIRECTIONS[emotionKey];
  const style = `${profile.stylePrompt} Emotional tone: ${emotionCue}. Keep pacing crisp, smooth, and studio-clear.`;

  const modelsToTry = [PRIMARY_TTS_MODEL, FALLBACK_TTS_MODEL];
  let lastError: unknown = null;

  for (const model of modelsToTry) {
    const spokenScript = buildExpressiveVoiceScript(cleanText, emotionKey, expressive, model);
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
      let headersSent = false;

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
      lastError = err;
      if (isQuotaError(err)) {
        // Quota exhausted on this model before emitting audio; fall back to next model
        continue;
      }
      throw toFriendlyVoiceError(err);
    }
  }

  throw toFriendlyVoiceError(lastError);
}
