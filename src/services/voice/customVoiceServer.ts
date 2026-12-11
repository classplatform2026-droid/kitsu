import fs from 'node:fs';
import path from 'node:path';
import type { KokoroTTS as KokoroTtsType } from 'kokoro-js';
import { DATA_DIR } from '../../../database/db.ts';
import type { KitsuEmotion, KitsuVoicePersona } from '../../types/kitsu.ts';
import { getPersonaProfile } from './voicePersonas.ts';

const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const SAMPLE_RATE = 24000;
const MAX_CUSTOM_PCM_CACHE = 64;

export type CustomEngineState = 'idle' | 'loading' | 'ready' | 'error';

let engineStatus: CustomEngineState = 'idle';
let engineError = '';
let ttsInstance: KokoroTtsType | null = null;
let ttsLoadPromise: Promise<KokoroTtsType> | null = null;
let kokoroModulePromise: Promise<typeof import('kokoro-js')> | null = null;

async function getKokoroModule(): Promise<typeof import('kokoro-js')> {
  if (!kokoroModulePromise) {
    kokoroModulePromise = (async () => {
      try {
        const transformers = await import('@huggingface/transformers');
        const cacheDir = path.join(DATA_DIR, 'voice-models');
        fs.mkdirSync(cacheDir, { recursive: true });
        if (transformers?.env) {
          transformers.env.cacheDir = cacheDir;
        }
      } catch {
        // Non-fatal: continue with default transformers cache configuration
      }
      return import('kokoro-js');
    })();
  }
  return kokoroModulePromise;
}

const customPcmCache = new Map<string, Buffer>();

function getCachedCustomPcm(key: string): Buffer | undefined {
  const hit = customPcmCache.get(key);
  if (!hit) return undefined;
  customPcmCache.delete(key);
  customPcmCache.set(key, hit);
  return hit;
}

function setCachedCustomPcm(key: string, pcm: Buffer): void {
  if (customPcmCache.size >= MAX_CUSTOM_PCM_CACHE) {
    const oldest = customPcmCache.keys().next().value;
    if (oldest) customPcmCache.delete(oldest);
  }
  customPcmCache.set(key, pcm);
}

export function getCustomVoiceEngineStatus(): {
  status: CustomEngineState;
  error: string;
  cachedCount: number;
  modelName: string;
  dspPipeline: string;
} {
  return {
    status: engineStatus,
    error: engineError,
    cachedCount: customPcmCache.size,
    modelName: 'Kitsu Custom Bengali DSP',
    dspPipeline: 'Bangladeshi Bengali Phonetics + Emotion Dynamics + Soft Limiter',
  };
}

export async function getOrLoadCustomTts(): Promise<KokoroTtsType> {
  if (ttsInstance) return ttsInstance;
  if (ttsLoadPromise) return ttsLoadPromise;

  engineStatus = 'loading';
  engineError = '';

  ttsLoadPromise = getKokoroModule()
    .then(({ KokoroTTS }) =>
      KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
        dtype: 'q8',
        device: 'cpu',
      })
    )
    .then((loaded) => {
      ttsInstance = loaded;
      engineStatus = 'ready';
      engineError = '';
      return loaded;
    })
    .catch((err) => {
      engineStatus = 'error';
      engineError = err instanceof Error ? err.message : 'Failed to initialize custom voice model.';
      ttsLoadPromise = null;
      throw err;
    });

  return ttsLoadPromise;
}

export function warmUpCustomVoiceEngine(): void {
  if (ttsInstance || ttsLoadPromise) return;
  void getOrLoadCustomTts().catch(() => {
    // non-fatal background warmup; status reflects any error
  });
}

// High-frequency Bangladeshi Bengali word dictionary tuned specifically for clean IPA output
const BENGALI_WORD_PHONETICS: Record<string, string> = {
  আমি: 'aa-mee',
  তুমি: 'too-mee',
  তোমার: 'toh-maar',
  তোমাকে: 'toh-maa-kay',
  আমার: 'aa-maar',
  আমাকে: 'aa-maa-kay',
  আমরা: 'aam-raa',
  তোমরা: 'tohm-raa',
  কেমন: 'kem-ohn',
  আছো: 'aa-choh',
  আছি: 'aa-chee',
  আছে: 'aa-chay',
  আছেন: 'aa-chen',
  আজকে: 'aaj-kay',
  আজ: 'aaj',
  এখন: 'eh-khon',
  এখনি: 'ekh-oh-nee',
  এখনই: 'ekh-oh-nee',
  কী: 'kee',
  কি: 'kee',
  কেন: 'keh-noh',
  কোথায়: 'koh-thaay',
  কোথায়: 'koh-thaay',
  ভালো: 'bhaa-loh',
  ভাল: 'bhaa-loh',
  সাথে: 'shaa-tay',
  সাথেই: 'shaa-tay-ee',
  পাশে: 'paa-shay',
  পাশেই: 'paa-shay-ee',
  থাকবো: 'thaak-boh',
  করবো: 'kor-boh',
  করছি: 'kor-chee',
  করছো: 'kor-choh',
  করো: 'koh-roh',
  করি: 'koh-ree',
  করে: 'koh-ray',
  হয়েছে: 'hoh-yeh-chay',
  হয়েছে: 'hoh-yeh-chay',
  হলো: 'hoh-loh',
  হবে: 'hoh-bay',
  চিন্তা: 'cheen-taa',
  খুব: 'khoob',
  অনেক: 'oh-nek',
  একটু: 'ek-too',
  একদম: 'ek-dom',
  ঘুম: 'ghoom',
  পাচ্ছে: 'paach-chay',
  অভিমান: 'oh-bhee-maan',
  সত্যি: 'shot-tee',
  বলছো: 'bol-choh',
  বলো: 'boh-loh',
  শোনো: 'shoh-noh',
  মন: 'mon',
  মনটা: 'mon-taa',
  খারাপ: 'kha-raap',
  কিৎসু: 'keet-soo',
  সুন্দর: 'shoon-dor',
  দারুণ: 'daa-roon',
  কথা: 'koh-thaa',
  বলে: 'boh-lay',
  গেল: 'geh-loh',
  মজা: 'moh-jaa',
  এভাবে: 'eh-bhaa-bay',
  হঠাৎ: 'hoh-thaat',
  প্রশংসা: 'proh-shong-shaa',
  করলে: 'kor-lay',
  লজ্জা: 'loj-jaa',
  লাগে: 'laa-gay',
  তো: 'toh',
  ইশ: 'eesh',
  বাহ: 'baah',
  এটা: 'eh-taa',
  ওটা: 'oh-taa',
  একটা: 'ek-taa',
  চলো: 'choh-loh',
  শুরু: 'shoo-roo',
  দেই: 'day-ee',
  ব্যাপার: 'bae-paar',
  শোনার: 'shoh-naar',
  জন্য: 'jon-noh',
  সবসময়: 'shob-shoh-moy',
  সবসময়: 'shob-shoh-moy',
  সব: 'shob',
  কিছু: 'kee-choo',
  ঠিকঠাক: 'theek-thaak',
  নাও: 'naao',
  হতে: 'hoh-tay',
  পারে: 'paa-ray',
  বিশ্রাম: 'bees-raam',
  কোনো: 'koh-noh',
  ডাকলে: 'daak-lay',
  জেগে: 'jeh-gay',
  আচ্ছা: 'aach-chaa',
  কীভাবে: 'kee-bhaa-bay',
  জানতে: 'jaan-tay',
  ইচ্ছে: 'eech-chay',
  করছে: 'kor-chay',
  এতক্ষণ: 'eh-tok-khon',
  ভুলে: 'bhoo-lay',
  ছিলে: 'chee-lay',
  করেছি: 'koh-reh-chee',
  কিন্তু: 'keen-too',
  হুহ: 'huh',
  উমম: 'um',
  হ্যাঁ: 'haa',
  না: 'naa',
  আর: 'aar',
  এবং: 'eh-bong',
  নিয়ে: 'nee-yay',
  নিয়ে: 'nee-yay',
  কাজ: 'kaaj',
  ধীরে: 'dhee-ray',
  সুস্থে: 'shoos-tay',
  নোট: 'noht',
  গুছিয়ে: 'goo-chee-yay',
  গুছিয়ে: 'goo-chee-yay',
  রেখেছি: 'reh-kheh-chee',
  যখন: 'joh-khon',
  খুশি: 'khu-shee',
  দেখে: 'deh-kheh',
  নিতে: 'nee-tay',
  পারো: 'paa-roh',
  বন্ধু: 'bon-dhoo',
};

const BN_INDEPENDENT_VOWELS: Record<string, string> = {
  '\u0985': 'oh',
  '\u0986': 'aa',
  '\u0987': 'ee',
  '\u0988': 'ee',
  '\u0989': 'oo',
  '\u098A': 'oo',
  '\u098B': 'ree',
  '\u098F': 'eh',
  '\u0990': 'oy',
  '\u0993': 'oh',
  '\u0994': 'ow',
};

// Note: 'ch' (never 'chh') and 'f' (never 'ph') avoid espeak-ng spelling out letters
const BN_CONSONANTS: Record<string, string> = {
  '\u0995': 'k',
  '\u0996': 'kh',
  '\u0997': 'g',
  '\u0998': 'gh',
  '\u0999': 'ng',
  '\u099A': 'ch',
  '\u099B': 'ch',
  '\u099C': 'j',
  '\u099D': 'jh',
  '\u099E': 'n',
  '\u099F': 't',
  '\u09A0': 'th',
  '\u09A1': 'd',
  '\u09A2': 'dh',
  '\u09A3': 'n',
  '\u09A4': 't',
  '\u09A5': 'th',
  '\u09A6': 'd',
  '\u09A7': 'dh',
  '\u09A8': 'n',
  '\u09AA': 'p',
  '\u09AB': 'f',
  '\u09AC': 'b',
  '\u09AD': 'bh',
  '\u09AE': 'm',
  '\u09AF': 'j',
  '\u09B0': 'r',
  '\u09B2': 'l',
  '\u09B6': 'sh',
  '\u09B7': 'sh',
  '\u09B8': 'sh',
  '\u09B9': 'h',
  '\u09DC': 'r',
  '\u09DD': 'r',
  '\u09DF': 'y',
  '\u09CE': 't',
};

const BN_VOWEL_SIGNS: Record<string, string> = {
  '\u09BE': 'aa',
  '\u09BF': 'ee',
  '\u09C0': 'ee',
  '\u09C1': 'oo',
  '\u09C2': 'oo',
  '\u09C3': 'ree',
  '\u09C7': 'eh',
  '\u09C8': 'oy',
  '\u09CB': 'oh',
  '\u09CC': 'ow',
};

const BN_MODIFIERS: Record<string, string> = {
  '\u0981': 'n',
  '\u0982': 'ng',
  '\u0983': 'h',
  '\u09CD': '',
  '\u09BC': '',
  '\u09E4': '. ',
  '\u09E5': '. ',
};

const BN_DIGITS: Record<string, string> = {
  '\u09E6': '0',
  '\u09E7': '1',
  '\u09E8': '2',
  '\u09E9': '3',
  '\u09EA': '4',
  '\u09EB': '5',
  '\u09EC': '6',
  '\u09ED': '7',
  '\u09EE': '8',
  '\u09EF': '9',
};

function transliterateBengaliWord(word: string): string {
  const direct = BENGALI_WORD_PHONETICS[word];
  if (direct) return direct;

  const preprocessed = word
    .replace(/\u0995\u09CD\u09B7/g, 'kkh') // ক্ষ
    .replace(/\u099C\u09CD\u099E/g, 'gg') // জ্ঞ
    .replace(/\u099E\u09CD\u099A/g, 'nch') // ঞ্চ
    .replace(/\u099E\u09CD\u099C/g, 'nj') // ঞ্জ
    .replace(/\u09B8\u09CD\u09A4/g, 'st') // স্ত
    .replace(/\u09B8\u09CD\u09AA/g, 'sp') // স্প
    .replace(/\u09B8\u09CD\u0995/g, 'sk') // স্ক
    .replace(/\u09CD\u09AF\u09BE/g, 'ae') // ্যা
    .replace(/\u09CD\u09AF/g, 'y'); // ্য

  let out = '';
  const chars = Array.from(preprocessed);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (BN_INDEPENDENT_VOWELS[ch]) {
      out += BN_INDEPENDENT_VOWELS[ch];
      continue;
    }
    if (BN_CONSONANTS[ch]) {
      out += BN_CONSONANTS[ch];
      const next = chars[i + 1];
      if (next && BN_VOWEL_SIGNS[next]) {
        out += BN_VOWEL_SIGNS[next];
        i++;
      } else if (next === '\u09CD') {
        i++;
      } else if (next && (BN_CONSONANTS[next] || BN_INDEPENDENT_VOWELS[next])) {
        out += 'oh';
      }
      continue;
    }
    if (BN_VOWEL_SIGNS[ch]) {
      out += BN_VOWEL_SIGNS[ch];
      continue;
    }
    if (BN_MODIFIERS[ch] !== undefined) {
      out += BN_MODIFIERS[ch];
      continue;
    }
    if (BN_DIGITS[ch] !== undefined) {
      out += BN_DIGITS[ch];
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Converts Bangladeshi Bengali Unicode words & sentences to fluent, natural phonetic syllables
 * prioritizing native Bangladeshi pronunciation and conversational rhythm.
 */
export function transliterateBanglaForSpeech(input: string): string {
  if (!/[\u0980-\u09FF]/.test(input)) return input;
  return input
    .replace(/[\u0980-\u09FF]+/g, (segment) => transliterateBengaliWord(segment))
    .replace(/\u09E4|\u09E5/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BANGLISH_AND_TECH_LEXICON: ReadonlyArray<[RegExp, string]> = [
  [/\bkitsu\b/gi, 'keet-soo'],
  [/\bami\b/gi, 'aa-mee'],
  [/\btumi\b/gi, 'too-mee'],
  [/\btomar\b/gi, 'toh-maar'],
  [/\bamar\b/gi, 'aa-maar'],
  [/\bamra\b/gi, 'aam-raa'],
  [/\bajke\b/gi, 'aaj-kay'],
  [/\bekhon\b/gi, 'eh-khon'],
  [/\bki\b/gi, 'kee'],
  [/\bkeno\b/gi, 'keh-noh'],
  [/\bkothay\b/gi, 'koh-thaay'],
  [/\bniye\b/gi, 'nee-yay'],
  [/\bkaj\b/gi, 'kaaj'],
  [/\bkorbo\b/gi, 'kor-boh'],
  [/\bkorchi\b/gi, 'kor-chee'],
  [/\bkorcho\b/gi, 'kor-choh'],
  [/\bkoro\b/gi, 'koh-roh'],
  [/\bbhalo\b/gi, 'bhaa-loh'],
  [/\bvalo\b/gi, 'bhaa-loh'],
  [/\bacho\b/gi, 'aa-choh'],
  [/\bachi\b/gi, 'aa-chee'],
  [/\bache\b/gi, 'aa-chay'],
  [/\bshathe\b/gi, 'shaa-tay'],
  [/\bsathe\b/gi, 'shaa-tay'],
  [/\bekshathe\b/gi, 'ek-shaa-tay'],
  [/\beksathe\b/gi, 'ek-shaa-tay'],
  [/\bkhub\b/gi, 'khoob'],
  [/\bkono\b/gi, 'koh-noh'],
  [/\bshob\b/gi, 'shob'],
  [/\bsob\b/gi, 'shob'],
  [/\bdarun\b/gi, 'daa-roon'],
  [/\bcholo\b/gi, 'choh-loh'],
  [/\bfeli\b/gi, 'feh-lee'],
  [/\beta\b/gi, 'eh-taa'],
  [/\bota\b/gi, 'oh-taa'],
  [/\bpashe\b/gi, 'paa-shay'],
  [/\bekhanei\b/gi, 'eh-khaa-nay'],
  [/\bmone\b/gi, 'moh-nay'],
  [/\bhobe\b/gi, 'hoh-bay'],
  [/\bhoyeche\b/gi, 'hoh-yeh-chay'],
  [/\bbolo\b/gi, 'boh-loh'],
  [/\bshono\b/gi, 'shoh-noh'],
  [/\bbondhu\b/gi, 'bon-dhoo'],
  [/\bkemon\b/gi, 'kem-ohn'],
  [/\bna\b/gi, 'naa'],
  [/\bSQLite\b/gi, 'S Q Lite'],
  [/\bTypeScript\b/gi, 'Type Script'],
  [/\bAPI\b/g, 'A P I'],
  [/\bUI\b/g, 'U I'],
];

/**
 * Prepares natural Bangladeshi Bengali / conversational speech text without forced
 * Japanese expressions, forced laughter, or unnatural robotic pauses.
 */
export function prepareCustomSpeakableText(rawText: string): string {
  let text = transliterateBanglaForSpeech(rawText);

  for (const [pattern, replacement] of BANGLISH_AND_TECH_LEXICON) {
    text = text.replace(pattern, replacement);
  }

  return text
    .replace(/\.\.\.|…/g, ', ')
    .replace(/\s*[-—–]+\s*/g, ', ')
    .replace(/\s*([,!?;:])\s*/g, '$1 ')
    .replace(/([!?.,]){2,}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function getEmotionAudioProfile(
  emotion: KitsuEmotion,
  expressive: boolean
): { speedFactor: number; targetRms: number } {
  if (!expressive) {
    return { speedFactor: 1.0, targetRms: 0.145 };
  }
  switch (emotion) {
    case 'happy':
      return { speedFactor: 1.03, targetRms: 0.15 };
    case 'shy':
      return { speedFactor: 0.94, targetRms: 0.12 };
    case 'excited':
      return { speedFactor: 1.07, targetRms: 0.16 };
    case 'sad':
      return { speedFactor: 0.91, targetRms: 0.115 };
    case 'sleepy':
      return { speedFactor: 0.87, targetRms: 0.105 };
    case 'caring':
      return { speedFactor: 0.95, targetRms: 0.135 };
    case 'thinking':
    case 'surprised': // Curious
      return { speedFactor: 1.01, targetRms: 0.148 };
    case 'angry': // Slightly Sulky / অভিমানী
      return { speedFactor: 0.97, targetRms: 0.142 };
    default:
      return { speedFactor: 1.0, targetRms: 0.145 };
  }
}

/**
 * Studio DSP mastering pass on raw 24kHz Float32 output:
 * smooth silence trim, emotion-calibrated RMS loudness, soft-knee anti-clipping limiter,
 * and raised-cosine chunk fades for seamless, natural human-like flow.
 */
function masterCustomAudioChunk(raw: Float32Array, targetRms: number): Float32Array {
  if (raw.length === 0) return raw;

  let mean = 0;
  for (let i = 0; i < raw.length; i++) mean += raw[i];
  mean /= raw.length;

  const centered = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    centered[i] = raw[i] - mean;
  }

  const silenceThreshold = 0.0032;
  let firstActive = 0;
  while (firstActive < centered.length && Math.abs(centered[firstActive]) < silenceThreshold) {
    firstActive++;
  }
  let lastActive = centered.length - 1;
  while (lastActive > firstActive && Math.abs(centered[lastActive]) < silenceThreshold) {
    lastActive--;
  }

  const headPad = Math.round(SAMPLE_RATE * 0.012);
  const tailPad = Math.round(SAMPLE_RATE * 0.028);
  const startIdx = Math.max(0, firstActive - headPad);
  const endIdx = Math.min(centered.length, lastActive + tailPad);

  if (endIdx <= startIdx) return centered;

  const trimmed = centered.subarray(startIdx, endIdx);
  const out = new Float32Array(trimmed.length);

  let sumSq = 0;
  let activeCount = 0;
  for (let i = 0; i < trimmed.length; i++) {
    if (Math.abs(trimmed[i]) > silenceThreshold) {
      sumSq += trimmed[i] * trimmed[i];
      activeCount++;
    }
  }
  const rms = activeCount > 0 ? Math.sqrt(sumSq / activeCount) : 0.12;
  const gain = Math.min(2.0, Math.max(0.6, targetRms / Math.max(rms, 0.025)));

  for (let i = 0; i < trimmed.length; i++) {
    let s = trimmed[i] * gain;
    const abs = Math.abs(s);
    if (abs > 0.84) {
      const sign = s >= 0 ? 1 : -1;
      const excess = (abs - 0.84) / 0.16;
      s = sign * (0.84 + 0.11 * Math.tanh(excess));
    }
    out[i] = Math.max(-0.96, Math.min(0.96, s));
  }

  const fadeInSamples = Math.min(Math.floor(out.length / 4), Math.round(SAMPLE_RATE * 0.01));
  const fadeOutSamples = Math.min(Math.floor(out.length / 4), Math.round(SAMPLE_RATE * 0.014));
  for (let i = 0; i < fadeInSamples; i++) {
    const w = 0.5 * (1 - Math.cos((Math.PI * i) / fadeInSamples));
    out[i] *= w;
  }
  for (let i = 0; i < fadeOutSamples; i++) {
    const idx = out.length - 1 - i;
    const w = 0.5 * (1 - Math.cos((Math.PI * i) / fadeOutSamples));
    out[idx] *= w;
  }

  return out;
}

function float32ToPcm16LeBuffer(samples: Float32Array): Buffer {
  const buf = Buffer.allocUnsafe(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    buf.writeInt16LE(int16, i * 2);
  }
  return buf;
}

function wrapPcm16LeAsWav(pcm: Buffer, sampleRate = SAMPLE_RATE): Buffer {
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

function splitFastVoiceSegments(text: string): string[] {
  const rawParts = text
    .split(/(?<=[.!?])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (rawParts.length === 0) return [text];

  const segments: string[] = [];
  for (let i = 0; i < rawParts.length; i++) {
    const part = rawParts[i];
    // Split the opening sentence on comma/pause if long so first audio starts quickly
    if (i === 0 && part.length > 72 && part.includes(',')) {
      const subParts = part
        .split(/(?<=,)\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      segments.push(...subParts);
    } else {
      segments.push(part);
    }
  }
  return segments;
}

export async function streamCustomKitsuVoicePcm(params: {
  cleanText: string;
  persona?: KitsuVoicePersona;
  emotion?: KitsuEmotion;
  expressiveDelivery?: boolean;
  signal?: AbortSignal;
  onStartHeaders: (model: string, cached: boolean) => void;
  onPcmChunk: (chunk: Buffer) => void;
}): Promise<void> {
  const profile = getPersonaProfile(params.persona);
  const emotionKey: KitsuEmotion = params.emotion || 'neutral';
  const expressive = params.expressiveDelivery !== false;
  const speakableText = prepareCustomSpeakableText(params.cleanText);
  if (!speakableText) {
    throw new Error('No speakable text provided.');
  }

  const { speedFactor, targetRms } = getEmotionAudioProfile(emotionKey, expressive);
  const speed = Math.min(1.2, Math.max(0.82, profile.kokoroSpeed * speedFactor));
  const modelLabel = `kitsu-signature:${profile.kokoroVoice}`;
  const cacheKey = `custom-v3::${profile.id}::${emotionKey}::${expressive ? '1' : '0'}::${speakableText}`;

  const cached = getCachedCustomPcm(cacheKey);
  if (cached) {
    params.onStartHeaders(modelLabel, true);
    params.onPcmChunk(cached);
    return;
  }

  const [{ TextSplitterStream }, tts] = await Promise.all([
    getKokoroModule(),
    getOrLoadCustomTts(),
  ]);
  if (params.signal?.aborted) return;

  const splitter = new TextSplitterStream();
  const stream = tts.stream(splitter, {
    voice: profile.kokoroVoice,
    speed,
  });

  const segments = splitFastVoiceSegments(speakableText);
  for (const seg of segments) {
    splitter.push(`${seg} `);
  }
  splitter.close();

  const collected: Buffer[] = [];
  let headersSent = false;

  for await (const { audio } of stream) {
    if (params.signal?.aborted) return;
    if (!audio?.audio || audio.audio.length === 0) continue;
    const mastered = masterCustomAudioChunk(audio.audio, targetRms);
    const pcmChunk = float32ToPcm16LeBuffer(mastered);
    if (!headersSent) {
      headersSent = true;
      params.onStartHeaders(modelLabel, false);
    }
    collected.push(pcmChunk);
    params.onPcmChunk(pcmChunk);
  }

  if (collected.length > 0) {
    setCachedCustomPcm(cacheKey, Buffer.concat(collected));
    return;
  }

  throw new Error('Custom voice synthesizer returned empty audio.');
}

export async function synthesizeCustomKitsuVoice(params: {
  cleanText: string;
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
  const profile = getPersonaProfile(params.persona);
  const emotionKey: KitsuEmotion = params.emotion || 'neutral';
  const expressive = params.expressiveDelivery !== false;
  const speakableText = prepareCustomSpeakableText(params.cleanText);
  if (!speakableText) {
    throw new Error('No speakable text provided.');
  }

  const { speedFactor, targetRms } = getEmotionAudioProfile(emotionKey, expressive);
  const speed = Math.min(1.2, Math.max(0.82, profile.kokoroSpeed * speedFactor));
  const modelLabel = `kitsu-signature:${profile.kokoroVoice}`;
  const cacheKey = `custom-v3::${profile.id}::${emotionKey}::${expressive ? '1' : '0'}::${speakableText}`;

  const cached = getCachedCustomPcm(cacheKey);
  if (cached) {
    const wav = wrapPcm16LeAsWav(cached);
    return {
      audioBase64: wav.toString('base64'),
      mimeType: 'audio/wav',
      model: modelLabel,
      persona: profile.id,
      cached: true,
    };
  }

  const tts = await getOrLoadCustomTts();
  const rawAudio = await tts.generate(speakableText, {
    voice: profile.kokoroVoice,
    speed,
  });
  const mastered = masterCustomAudioChunk(rawAudio.audio, targetRms);
  const pcm = float32ToPcm16LeBuffer(mastered);
  setCachedCustomPcm(cacheKey, pcm);
  const wav = wrapPcm16LeAsWav(pcm);

  return {
    audioBase64: wav.toString('base64'),
    mimeType: 'audio/wav',
    model: modelLabel,
    persona: profile.id,
    cached: false,
  };
}
