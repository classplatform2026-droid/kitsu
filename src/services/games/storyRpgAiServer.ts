import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  getActiveProviderRaw,
  getGeminiKeyPool,
  getOrderedFailoverChain,
  getSettings,
} from '../../../database/db.ts';
import type { KitsuEmotion } from '../../types/kitsu.ts';
import { runAIChatStream } from '../ai/providerAdapter.ts';
import { buildPersonalityPromptContext } from '../companion/personalityMemoryService.ts';
import type { StoryGenreId, StoryRpgStats, StoryRpgStepOutcome } from './gameTypes.ts';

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

export interface StoryAiStepRequest {
  genre: StoryGenreId;
  customPremise?: string;
  chapter: number;
  maxChapters: number;
  stats: StoryRpgStats;
  currentSceneTitle: string;
  currentNarrative: string;
  userAction: string;
  historySummary?: string;
}

export interface StoryAiStepResponse {
  ok: boolean;
  fallback?: boolean;
  step?: StoryRpgStepOutcome;
  model?: string;
  tokensInput?: number;
  tokensOutput?: number;
  error?: string;
}

function sanitizeJsonStep(
  rawText: string,
  req: StoryAiStepRequest
): StoryRpgStepOutcome | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const narrative =
      typeof parsed.narrative === 'string' && parsed.narrative.trim()
        ? parsed.narrative.trim().slice(0, 900)
        : '';
    if (!narrative) return null;

    const sceneTitle =
      typeof parsed.sceneTitle === 'string' && parsed.sceneTitle.trim()
        ? parsed.sceneTitle.trim().slice(0, 90)
        : `অধ্যায় ${req.chapter} · চলমান দৃশ্য`;

    const kitsuAside =
      typeof parsed.kitsuAside === 'string' && parsed.kitsuAside.trim()
        ? parsed.kitsuAside.trim().slice(0, 260)
        : 'দারুণ সিদ্ধান্ত! পরের ধাপে কী হয় দেখা যাক~';

    const rawEmotion =
      typeof parsed.emotion === 'string' ? parsed.emotion.toLowerCase() : 'happy';
    const emotion: KitsuEmotion = VALID_EMOTIONS.has(rawEmotion as KitsuEmotion)
      ? (rawEmotion as KitsuEmotion)
      : 'happy';

    const clampDelta = (val: unknown, min: number, max: number) => {
      const n = Number(val);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : 0;
    };

    const hpDelta = clampDelta(parsed.hpDelta, -35, 25);
    const energyDelta = clampDelta(parsed.energyDelta, -25, 25);
    const goldDelta = clampDelta(parsed.goldDelta, 0, 80);

    const gainedItem =
      typeof parsed.gainedItem === 'string' && parsed.gainedItem.trim()
        ? parsed.gainedItem.trim().slice(0, 48)
        : null;
    const usedItem =
      typeof parsed.usedItem === 'string' && parsed.usedItem.trim()
        ? parsed.usedItem.trim().slice(0, 48)
        : null;

    const nextHp = req.stats.hp + hpDelta;
    let status: StoryRpgStepOutcome['status'] =
      parsed.status === 'victory' || parsed.status === 'defeat' ? parsed.status : 'ongoing';
    if (nextHp <= 0) {
      status = 'defeat';
    } else if (req.chapter >= req.maxChapters && status === 'ongoing') {
      status = 'victory';
    }

    const rawChoices = Array.isArray(parsed.choices) ? parsed.choices : [];
    const choices =
      status === 'ongoing'
        ? rawChoices
            .slice(0, 3)
            .map((c, idx) => {
              const obj = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
              const label =
                typeof obj.label === 'string' && obj.label.trim()
                  ? obj.label.trim().slice(0, 110)
                  : `বিকল্প ${idx + 1}`;
              const hint =
                typeof obj.hint === 'string' && obj.hint.trim()
                  ? obj.hint.trim().slice(0, 40)
                  : undefined;
              return { id: `c${idx + 1}`, label, hint };
            })
            .filter((c) => Boolean(c.label))
        : [];

    if (status === 'ongoing' && choices.length === 0) {
      choices.push(
        { id: 'c1', label: 'সাবধানে সামনে এগিয়ে যাও', hint: 'সতর্ক পদক্ষেপ' },
        { id: 'c2', label: 'চারপাশ ভালো করে পরীক্ষা করো', hint: 'সূত্র খোঁজ' }
      );
    }

    return {
      nodeId: `ai-${req.chapter}-${Date.now().toString(36)}`,
      sceneTitle,
      narrative,
      kitsuAside,
      emotion,
      hpDelta,
      energyDelta,
      goldDelta,
      gainedItem,
      usedItem,
      status,
      choices,
      usedAi: true,
    };
  } catch {
    return null;
  }
}

export async function generateNextStoryRpgStep(
  req: StoryAiStepRequest
): Promise<StoryAiStepResponse> {
  const personality = buildPersonalityPromptContext();
  const isStartAction = req.userAction === '__START__';
  const isFinalChapter = req.chapter >= req.maxChapters;

  const genreDesc: Record<StoryGenreId, string> = {
    mystery: 'Atmospheric rainy mystery & supernatural clue hunt',
    fantasy: 'Magical forest & mythical kitsune crystal fantasy',
    scifi: 'Space station anomaly, tech puzzles & cosmic rescue',
    slice_of_life: 'Cozy rainy Dhaka/evening treasure hunt with tea & warm vibes',
  };

  const systemInstruction = `You are Kitsu, co-adventurer and Game Master for a Bangladeshi Bengali Interactive Story & Text RPG game.
${personality}

GAME RULES:
- Language: Vivid, fun, atmospheric Bangladeshi Bengali (বাংলাদেশি বাংলা). Keep "narrative" to 2-4 engaging sentences, and "kitsuAside" to 1 cute reactive sentence from Kitsu as the player's partner.
- Genre: ${genreDesc[req.genre] || req.genre}${req.customPremise ? ` | Custom Premise: ${req.customPremise}` : ''}.
- Chapter ${req.chapter} of ${req.maxChapters}.
- ${
    isFinalChapter
      ? 'This is the FINAL chapter: resolve the climax cleanly! Set "status" to "victory" (or "defeat" if reckless and HP dropped <= 0) and leave "choices" empty [].'
      : 'Keep "status": "ongoing" (unless HP hits <= 0) and give 3 crisp, distinct next choices in Bengali.'
  }
- Respond ONLY with valid JSON matching the exact schema.`;

  const userPrompt = isStartAction
    ? `Start a brand-new Chapter 1 opening scene in Bengali for genre "${req.genre}"${
        req.customPremise ? ` featuring "${req.customPremise}"` : ''
      }. Player starter stats: HP ${req.stats.hp}/${req.stats.maxHp}, Energy ${req.stats.energy}, Gold ${req.stats.gold}, Items: ${req.stats.items.join(', ') || 'none'}.`
    : `Previous Scene: "${req.currentSceneTitle}"
Previous Narrative: ${req.currentNarrative}
Recent Summary: ${req.historySummary || 'None'}
Current Player Stats: HP ${req.stats.hp}/${req.stats.maxHp}, Energy ${req.stats.energy}, Gold ${req.stats.gold}, Items: ${req.stats.items.join(', ') || 'none'}
Player Action Taken: "${req.userAction}"
Continue to Chapter ${req.chapter}.`;

  // 1. Try Gemini pool first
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
          contents: userPrompt,
          config: {
            systemInstruction,
            ...(model === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                sceneTitle: { type: Type.STRING },
                narrative: { type: Type.STRING },
                kitsuAside: { type: Type.STRING },
                emotion: { type: Type.STRING },
                hpDelta: { type: Type.INTEGER },
                energyDelta: { type: Type.INTEGER },
                goldDelta: { type: Type.INTEGER },
                gainedItem: { type: Type.STRING },
                usedItem: { type: Type.STRING },
                status: { type: Type.STRING },
                choices: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      label: { type: Type.STRING },
                      hint: { type: Type.STRING },
                    },
                    required: ['label'],
                  },
                },
              },
              required: ['sceneTitle', 'narrative', 'kitsuAside', 'status'],
            },
          },
        });
        const step = sanitizeJsonStep(response.text || '', req);
        if (step) {
          return {
            ok: true,
            step,
            model,
            tokensInput: response.usageMetadata?.promptTokenCount ?? 0,
            tokensOutput: response.usageMetadata?.candidatesTokenCount ?? 0,
          };
        }
      } catch {
        // try next model or key
      }
    }
  }

  // 2. Fallback to configured non-Gemini provider chain
  const settings = getSettings();
  const activeProv = getActiveProviderRaw();
  const ordered = settings.auto_failover
    ? getOrderedFailoverChain(true)
    : activeProv
      ? [activeProv]
      : [];

  for (const entry of ordered) {
    if (entry.config.type === 'gemini') continue;
    try {
      const res = await runAIChatStream({
        provider: entry.config,
        apiKey: entry.decryptedApiKey,
        systemPrompt: `${systemInstruction}\nOutput strictly valid JSON object with fields: sceneTitle, narrative, kitsuAside, emotion, hpDelta, energyDelta, goldDelta, gainedItem, status, choices.`,
        history: [],
        userMessage: userPrompt,
        allowModelFallback: true,
        callbacks: { onDelta: () => {} },
      });
      const step = sanitizeJsonStep(res.structured.reply, req);
      if (step) {
        return {
          ok: true,
          step,
          model: res.model || entry.config.model,
          tokensInput: res.promptTokens,
          tokensOutput: res.completionTokens,
        };
      }
    } catch {
      // try next provider
    }
  }

  return {
    ok: false,
    fallback: true,
    error: 'AI story narrator unavailable; using built-in adventure branch.',
  };
}
