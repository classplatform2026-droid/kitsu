import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  getActiveProviderRaw,
  getGeminiKeyPool,
  getOrderedFailoverChain,
  getSettings,
} from '../../../database/db.ts';
import type {
  ClipboardAssistMode,
  ClipboardAssistResponse,
  KitsuEmotion,
} from '../../types/kitsu.ts';
import { classifyClipboardText } from '../../utils/clipboardClassifier.ts';
import { runAIChatStream } from './providerAdapter.ts';

export { classifyClipboardText };

const VALID_EMOTIONS = new Set<KitsuEmotion>([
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

function buildClipboardPrompt(params: {
  text: string;
  mode: ClipboardAssistMode;
  targetLang?: string;
}): { systemInstruction: string; userContent: string } {
  const hasBengali = /[\u0980-\u09FF]/.test(params.text);
  const preferredLang = (params.targetLang || '').trim();

  let taskInstruction = '';
  switch (params.mode) {
    case 'translate': {
      const autoTarget =
        preferredLang ||
        (hasBengali ? 'clear, natural English' : 'natural Bangladeshi Bengali (বাংলাদেশি বাংলা)');
      taskInstruction = `Translate the copied text faithfully into ${autoTarget}. Keep technical identifiers/names accurate. Put ONLY the clean translated text in "resultText", and optionally a brief 1-line nuance or usage note in Bangladeshi Bengali inside "note".`;
      break;
    }
    case 'summarize':
      taskInstruction =
        'Summarize the copied text concisely in natural Bangladeshi Bengali (2-4 crisp bullet points or 2-3 clear sentences). Preserve key numbers, names, and takeaways. Put the summary in "resultText" and a short 1-line key takeaway or context label in "note" (or empty string).';
      break;
    case 'grammar':
      taskInstruction =
        'Fix spelling, grammar, punctuation, and sentence clarity of the copied text while keeping its ORIGINAL language (English stays English, Bengali stays Bengali, Banglish stays clean Banglish/proper phrasing) and original tone. Put ONLY the ready-to-paste corrected text inside "resultText" (no quotes or extra labels), and put a concise 1-line summary of corrections made in Bangladeshi Bengali inside "note".';
      break;
    case 'explain':
      taskInstruction =
        'Explain what this copied text, code snippet, or error message means in simple, practical Bangladeshi Bengali, and suggest the exact fix or next step if it is an error/question. Put the explanation in "resultText" and a tiny 1-line hint in "note".';
      break;
  }

  const systemInstruction = [
    'You are Kitsu, a fast and accurate Smart Clipboard assistant.',
    taskInstruction,
    'Respond ONLY with a valid JSON object matching the schema: {"resultText": string, "note": string, "emotion": "happy"|"thinking"|"caring"|"excited"|"neutral"}.',
  ].join('\n');

  return {
    systemInstruction,
    userContent: `COPIED TEXT:\n"""\n${params.text}\n"""`,
  };
}

export function parseJsonClipboardPayload(
  raw: string,
  mode: ClipboardAssistMode,
  sourceText: string
): { resultText: string; note?: string; emotion: KitsuEmotion } {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned) as {
      resultText?: unknown;
      note?: unknown;
      emotion?: unknown;
    };
    const resultText =
      typeof parsed.resultText === 'string' && parsed.resultText.trim()
        ? parsed.resultText.trim()
        : cleaned;
    const note = typeof parsed.note === 'string' && parsed.note.trim() ? parsed.note.trim() : undefined;
    const rawEmotion = typeof parsed.emotion === 'string' ? parsed.emotion.toLowerCase() : 'happy';
    const emotion: KitsuEmotion = VALID_EMOTIONS.has(rawEmotion as KitsuEmotion)
      ? (rawEmotion as KitsuEmotion)
      : 'happy';
    return { resultText, note, emotion };
  } catch {
    return {
      resultText: cleaned || sourceText,
      emotion: mode === 'explain' ? 'thinking' : 'happy',
    };
  }
}

export async function assistWithClipboardText(params: {
  text: string;
  mode: ClipboardAssistMode;
  targetLang?: string;
}): Promise<ClipboardAssistResponse> {
  const check = classifyClipboardText(params.text);
  if (!check.normalizedText) {
    return {
      ok: false,
      mode: params.mode,
      sourceText: '',
      resultText: '',
      emotion: 'sad',
      error:
        check.reason === 'sensitive_secret'
          ? 'কপি করা টেক্সটে API key বা গোপন তথ্য থাকায় নিরাপত্তার জন্য এটি AI-তে পাঠানো হয়নি।'
          : 'প্রসেস করার মতো টেক্সট পাওয়া যায়নি।',
    };
  }

  const trimmed = check.normalizedText;
  const { systemInstruction, userContent } = buildClipboardPrompt({
    text: trimmed,
    mode: params.mode,
    targetLang: params.targetLang,
  });

  // 1. Try Gemini key pool first (fast & schema-native)
  const keys = getGeminiKeyPool();
  for (const apiKey of keys) {
    for (const model of ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const) {
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const response = await ai.models.generateContent({
          model,
          contents: userContent,
          config: {
            systemInstruction,
            ...(model === 'gemini-4-hydrogen' ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                resultText: { type: Type.STRING },
                note: { type: Type.STRING },
                emotion: { type: Type.STRING },
              },
              required: ['resultText'],
            },
          },
        });
        const raw = (response.text ?? '').trim();
        if (raw) {
          const parsed = parseJsonClipboardPayload(raw, params.mode, trimmed);
          return {
            ok: true,
            mode: params.mode,
            sourceText: trimmed,
            resultText: parsed.resultText,
            note: parsed.note,
            emotion: parsed.emotion,
            model,
            tokensInput: response.usageMetadata?.promptTokenCount ?? 0,
            tokensOutput: response.usageMetadata?.candidatesTokenCount ?? 0,
          };
        }
      } catch {
        // try fallback model or next key
      }
    }
  }

  // 2. Fall back to configured non-Gemini active/failover providers (OpenAI / Anthropic / Ollama / Compatible)
  const settings = getSettings();
  const activeProv = getActiveProviderRaw();
  const orderedProviders = settings.auto_failover
    ? getOrderedFailoverChain(true)
    : activeProv
      ? [activeProv]
      : [];

  for (const entry of orderedProviders) {
    if (entry.config.type === 'gemini') continue;
    try {
      const result = await runAIChatStream({
        provider: entry.config,
        apiKey: entry.decryptedApiKey,
        systemPrompt: `${systemInstruction}\nReturn JSON inside your reply or direct text.`,
        history: [],
        userMessage: userContent,
        allowModelFallback: false,
        callbacks: { onDelta: () => {} },
      });
      const parsed = parseJsonClipboardPayload(result.structured.reply, params.mode, trimmed);
      return {
        ok: true,
        mode: params.mode,
        sourceText: trimmed,
        resultText: parsed.resultText,
        note: parsed.note,
        emotion: parsed.emotion || result.structured.emotion,
        model: result.model,
        tokensInput: result.promptTokens,
        tokensOutput: result.completionTokens,
      };
    } catch {
      // try next failover provider
    }
  }

  return {
    ok: false,
    mode: params.mode,
    sourceText: trimmed,
    resultText: '',
    emotion: 'sad',
    error: 'স্মার্ট ক্লিপবোর্ড ব্যবহার করতে Settings -> AI Providers-এ একটি সক্রিয় API key যোগ করো।',
  };
}
