import type { KitsuEmotion, KitsuVoicePersona } from '../../types/kitsu.ts';

export interface VoicePersonaProfile {
  id: KitsuVoicePersona;
  name: string;
  tagline: string;
  prebuiltVoice: 'Zephyr' | 'Puck' | 'Kore';
  defaultPitchCents: number;
  stylePrompt: string;
  sampleLine: string;
}

export const KITSU_VOICE_PERSONAS: VoicePersonaProfile[] = [
  {
    id: 'kitsune_sweet',
    name: 'Kitsu Classic',
    tagline: 'Sweet, crystal-clear & affectionate anime fox',
    prebuiltVoice: 'Zephyr',
    defaultPitchCents: 110,
    stylePrompt:
      'Studio-quality anime fox companion named Kitsu. Warm, gentle, bright youthful voice with natural smiling intonation, crisp consonant clarity, smooth melodic cadence, and natural bilingual pronunciation for English and Bangla/Banglish words.',
    sampleLine: 'Konichiwa! Ami Kitsu, tomar cute desktop companion! Ajke amra ki niye kaj korbo?',
  },
  {
    id: 'mochi_bubbly',
    name: 'Mochi Bubbly',
    tagline: 'Extra bouncy, cheerful & sparkly cute',
    prebuiltVoice: 'Puck',
    defaultPitchCents: 160,
    stylePrompt:
      'Studio-quality playful small anime fox mascot. Lighthearted, bubbly, expressive melodic rise and fall, warm smiling delivery, lively rhythmic energy without sounding rushed or artificial.',
    sampleLine: 'Yay! Ready to go! Tell me what we are building today, it is going to be super fun!',
  },
  {
    id: 'velvet_cozy',
    name: 'Velvet Cozy',
    tagline: 'Soft, silky & caring late-night companion',
    prebuiltVoice: 'Kore',
    defaultPitchCents: 70,
    stylePrompt:
      'Studio-quality soft, soothing anime fox companion. Intimate close-mic warmth, tender comforting tone, gentle relaxed pacing, smooth breath control, and affectionate friendliness.',
    sampleLine: 'Take a deep breath. Ami ekhanei achi tomar pashe, kono tension niyo na.',
  },
  {
    id: 'spark_genki',
    name: 'Spark Genki',
    tagline: 'Lively, expressive & encouraging sidekick',
    prebuiltVoice: 'Puck',
    defaultPitchCents: 125,
    stylePrompt:
      'Studio-quality energetic anime sidekick fox. Crisp studio articulation, bright encouraging inflection, natural expressive emphasis on key words, cheerful and inspiring.',
    sampleLine: 'Aha! Darun idea! Cholo eksathe step by step eta solve kore feli!',
  },
];

export const EMOTION_VOICE_DIRECTIONS: Record<KitsuEmotion, string> = {
  neutral: 'warm, friendly, naturally conversational with subtle warmth',
  happy: 'smiling warmly, bright, cheerful, gently upbeat',
  excited: 'sparkling enthusiasm, joyful energy, smiling brightly',
  caring: 'tender, comforting, soft affectionate warmth',
  shy: 'softly bashful, sweet, delicate gentle hesitation',
  sleepy: 'cozy, relaxed, soft drowsy warmth, unhurried',
  thinking: 'curious, thoughtful, gently musing with upward wonder',
  surprised: 'bright wide-eyed wonder, crisp expressive lift',
  sad: 'gentle empathy, soft sympathetic care, tender pacing',
  angry: 'cute playful pout, lightly huffy anime charm, never harsh',
};

export function getPersonaProfile(id?: string): VoicePersonaProfile {
  return (
    KITSU_VOICE_PERSONAS.find((p) => p.id === id) ?? KITSU_VOICE_PERSONAS[0]
  );
}
