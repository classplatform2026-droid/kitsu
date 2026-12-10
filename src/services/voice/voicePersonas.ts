import type { KitsuEmotion, KitsuVoicePersona, VoiceEqPreset } from '../../types/kitsu.ts';

export type KokoroVoiceId = 'af_heart' | 'af_bella' | 'af_nicole' | 'bf_emma';

export interface VoicePersonaProfile {
  id: KitsuVoicePersona;
  name: string;
  tagline: string;
  gradeLabel: string;
  prebuiltVoice: 'Zephyr' | 'Puck' | 'Kore';
  kokoroVoice: KokoroVoiceId;
  kokoroSpeed: number;
  defaultPitchCents: number;
  stylePrompt: string;
  sampleLine: string;
}

/**
 * Kitsu maintains ONE consistent, recognizable feminine signature voice identity
 * ("Kitsu Signature" on Kokoro Grade-A `af_heart` / Gemini `Zephyr`).
 * Subtle tone profiles adjust warmth/liveliness without changing who Kitsu sounds like.
 */
export const KITSU_VOICE_PERSONAS: VoicePersonaProfile[] = [
  {
    id: 'kitsune_sweet',
    name: 'Kitsu Signature (বাংলাদেশি বাংলা)',
    tagline: 'Soft, warm, youthful Bangladeshi Bengali anime companion',
    gradeLabel: 'Signature Voice',
    prebuiltVoice: 'Zephyr',
    kokoroVoice: 'af_heart',
    kokoroSpeed: 1.0,
    defaultPitchCents: 75,
    stylePrompt:
      'Consistent signature voice for Kitsu, a sweet, gentle, youthful magical fox desktop companion speaking fluent natural Bangladeshi Bengali (বাংলাদেশি বাংলা). Soft, warm, feminine, slightly high-pitched without ever sounding shrill or childish. Natural Bangladeshi pronunciation, smooth conversational rhythm, realistic gentle breathing, intimate friendly tone. Never force Japanese expressions, forced laughter, or exaggerated anime acting.',
    sampleLine: 'কেমন আছো? আমি কিৎসু, তোমার সাথেই আছি। আজকে আমরা কী নিয়ে কথা বলবো?',
  },
  {
    id: 'velvet_cozy',
    name: 'Kitsu Cozy Mood',
    tagline: 'Same Kitsu voice, extra soft & soothing for late-night chats',
    gradeLabel: 'Cozy Tone',
    prebuiltVoice: 'Zephyr',
    kokoroVoice: 'af_heart',
    kokoroSpeed: 0.95,
    defaultPitchCents: 55,
    stylePrompt:
      'Same recognizable Kitsu signature voice speaking soft, soothing Bangladeshi Bengali (বাংলাদেশি বাংলা). Close, comforting, unhurried conversational cadence with gentle warmth and natural breath.',
    sampleLine: 'এত চিন্তা করো না তো, আমি তো তোমার পাশেই আছি। একটু ধীরে সুস্থে বলো।',
  },
  {
    id: 'mochi_bubbly',
    name: 'Kitsu Bright Mood',
    tagline: 'Same Kitsu voice, slightly brighter & playfully animated',
    gradeLabel: 'Bright Tone',
    prebuiltVoice: 'Zephyr',
    kokoroVoice: 'af_heart',
    kokoroSpeed: 1.04,
    defaultPitchCents: 90,
    stylePrompt:
      'Same recognizable Kitsu signature voice speaking cheerful, lively Bangladeshi Bengali (বাংলাদেশি বাংলা). Smiling intonation, subtle playful sparkle, crisp natural Bengali rhythm without sounding rushed or exaggerated.',
    sampleLine: 'বাহ! এটা তো দারুণ একটা আইডিয়া! চলো এখনই এটা শুরু করে দেই।',
  },
  {
    id: 'spark_genki',
    name: 'Kitsu Clear Studio',
    tagline: 'Same Kitsu voice, crisp everyday conversational clarity',
    gradeLabel: 'Everyday Clear',
    prebuiltVoice: 'Zephyr',
    kokoroVoice: 'af_heart',
    kokoroSpeed: 1.01,
    defaultPitchCents: 70,
    stylePrompt:
      'Same recognizable Kitsu signature voice speaking clear, natural Bangladeshi Bengali (বাংলাদেশি বাংলা). Everyday conversational tone, balanced warmth and clarity for long helpful conversations.',
    sampleLine: 'তোমার সব নোট আর কাজ গুছিয়ে রেখেছি, যখন খুশি দেখে নিতে পারো।',
  },
];

export interface KitsuEmotionPreset {
  id: KitsuEmotion;
  label: string;
  bengaliLabel: string;
  description: string;
  sampleBangla: string;
}

/**
 * The 8 canonical emotional voice variations for Kitsu in natural Bangladeshi Bengali.
 */
export const KITSU_EIGHT_EMOTIONS: KitsuEmotionPreset[] = [
  {
    id: 'happy',
    label: 'Happy',
    bengaliLabel: 'খুশি',
    description: 'Cheerful, sweet, smiling voice with gentle excitement.',
    sampleBangla: 'তোমার সাথে কথা বলে মনটা একদম ভালো হয়ে গেল! আজকে অনেক মজা হবে।',
  },
  {
    id: 'shy',
    label: 'Shy',
    bengaliLabel: 'লাজুক',
    description: 'Softer, slightly hesitant, delicate delivery with gentle embarrassment.',
    sampleBangla: 'ইশ, এভাবে হঠাৎ প্রশংসা করলে আমার একটু লজ্জা লাগে তো...',
  },
  {
    id: 'excited',
    label: 'Excited',
    bengaliLabel: 'উচ্ছ্বসিত',
    description: 'Energetic, lively, enthusiastic delivery without shouting.',
    sampleBangla: 'সত্যি বলছো?! দারুণ ব্যাপার তো! আমি তো শোনার জন্য একদম রেডি!',
  },
  {
    id: 'sad',
    label: 'Sad',
    bengaliLabel: 'মন খারাপ',
    description: 'Gentle, quiet, emotionally sensitive delivery.',
    sampleBangla: 'মন খারাপ করে থেকো না... সবসময় সব কিছু ঠিকঠাক নাও হতে পারে।',
  },
  {
    id: 'sleepy',
    label: 'Sleepy',
    bengaliLabel: 'ঘুমঘুম',
    description: 'Relaxed, slower, soft, slightly drowsy delivery.',
    sampleBangla: 'উমম... আজকে একটু ঘুম পাচ্ছে, তবে তুমি ডাকলে আমি জেগে আছি।',
  },
  {
    id: 'caring',
    label: 'Caring',
    bengaliLabel: 'যত্নশীল',
    description: 'Warm, comforting, affectionate, and reassuring delivery.',
    sampleBangla: 'তুমি একটু বিশ্রাম নাও, কোনো চিন্তা করো না। আমি সবসময় তোমার পাশে আছি।',
  },
  {
    id: 'thinking',
    label: 'Curious',
    bengaliLabel: 'কৌতূহলী',
    description: 'Interested, expressive, playful questioning tone.',
    sampleBangla: 'আচ্ছা, বলো তো এটা কীভাবে হলো? আমার কিন্তু খুব জানতে ইচ্ছে করছে!',
  },
  {
    id: 'angry',
    label: 'Slightly Sulky',
    bengaliLabel: 'অভিমানী',
    description: 'Mildly pouty, cute, slightly annoyed or অভিমানী without genuine anger.',
    sampleBangla: 'হুহ, এতক্ষণ আমাকে ভুলে ছিলে? আমি কিন্তু একটু অভিমান করেছি।',
  },
];

export const VOICE_EQ_PRESETS: Array<{
  id: VoiceEqPreset;
  label: string;
  desc: string;
}> = [
  {
    id: 'anime_studio',
    label: 'Kitsu Natural',
    desc: 'Warm Bangladeshi vocal body, gentle softness & studio clarity',
  },
  {
    id: 'warm_cozy',
    label: 'Warm Cozy',
    desc: 'Soft close-mic warmth & delicate low-fatigue highs',
  },
  {
    id: 'crisp_broadcast',
    label: 'Clear Focus',
    desc: 'Balanced everyday clarity for long conversations',
  },
  {
    id: 'raw',
    label: 'Pure Direct',
    desc: 'Direct voice engine output with light leveling',
  },
];

export const EMOTION_VOICE_DIRECTIONS: Record<KitsuEmotion, string> = {
  neutral: 'warm, natural Bangladeshi Bengali conversational tone with soft friendliness',
  happy: 'cheerful, sweet, smiling Bangladeshi Bengali voice with gentle excitement',
  shy: 'softer, slightly hesitant, delicate Bangladeshi Bengali delivery with gentle embarrassment',
  excited: 'energetic, lively, enthusiastic Bangladeshi Bengali delivery without shouting',
  sad: 'gentle, quiet, emotionally sensitive Bangladeshi Bengali delivery',
  sleepy: 'relaxed, slower, soft, slightly drowsy Bangladeshi Bengali delivery',
  caring: 'warm, comforting, affectionate, reassuring Bangladeshi Bengali delivery',
  thinking: 'interested, expressive, playful questioning Bangladeshi Bengali curious tone',
  surprised: 'interested, expressive, bright questioning Bangladeshi Bengali curious tone',
  angry: 'mildly pouty, cute, slightly অভিমানী or sulky Bangladeshi Bengali tone without sounding genuinely angry',
};

export function getPersonaProfile(id?: string): VoicePersonaProfile {
  return (
    KITSU_VOICE_PERSONAS.find((p) => p.id === id) ?? KITSU_VOICE_PERSONAS[0]
  );
}
