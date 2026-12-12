import type {
  CompanionContextSnapshot,
  KitsuEmotion,
  KitsuMoodState,
  KitsuSelfLore,
} from '../types/kitsu';

export interface LiveContextReactionResult {
  contextKey: string;
  emotion: KitsuEmotion;
  bubbleText: string;
  burst: 'hearts' | 'sparkles' | 'notes' | 'none';
}

export function buildLiveContextReaction(params: {
  context: CompanionContextSnapshot;
  moodState?: KitsuMoodState | null;
  lore?: KitsuSelfLore | null;
  hour?: number;
  seed?: number;
}): LiveContextReactionResult | null {
  const { context } = params;
  if (!context.ok) return null;

  const hour = typeof params.hour === 'number' ? params.hour : new Date().getHours();
  const seed = Math.abs(Math.floor(params.seed ?? Date.now()));
  const track = context.mediaHint ? context.mediaHint.trim().slice(0, 38) : '';
  const app = context.appName ? context.appName.trim().slice(0, 26) : '';
  const hasTeaPref =
    !params.lore || params.lore.preferences.some((p) => p.id === 'pref-tea' && p.enabled);
  const hasRainPref =
    !params.lore || params.lore.preferences.some((p) => p.id === 'pref-rain' && p.enabled);

  if (context.category === 'music') {
    const contextKey = `music:${track || app || 'playing'}`;
    const lines = track
      ? [
          `বাহ! "${track}" দারুণ চলছে তো~ আমার লেজও তালে দুলছে ♪`,
          `"${track}" শুনছো? এমন গানের সাথে মনটা একদম ফুরফুরে হয়ে যায়~`,
        ]
      : [
          'মিউজিক চালু! কিৎসুও কানের তালে তালে মাথা দোলাচ্ছে ♪',
          hasTeaPref
            ? 'দারুণ গান চলছে! পাশে এক কাপ গরম চা হলে জমে যেত~ ♪'
            : 'এমন মিষ্টি গানের তালে কাজ করতে দারুণ লাগে ♪',
        ];
    return {
      contextKey,
      emotion: 'excited',
      bubbleText: lines[seed % lines.length],
      burst: 'notes',
    };
  }

  if (context.category === 'coding') {
    const contextKey = `coding:${app || 'editor'}`;
    const lines = [
      `${app || 'কোড এডিটরে'} কাজ শুরু! আমি চুপচাপ পাশে বসে কোড পাহারা দিচ্ছি~`,
      hasTeaPref
        ? 'কোডিং মোড অন! আটকে গেলে বা চা-ব্রেক লাগলে আমাকে বলো কিন্তু~'
        : `${app || 'কোডে'} দারুণ ফোকাস! কোনো এরর এলে Ctrl+Shift+K চাপো~`,
    ];
    return {
      contextKey,
      emotion: hour >= 22 || hour < 5 ? 'caring' : 'thinking',
      bubbleText: lines[seed % lines.length],
      burst: 'sparkles',
    };
  }

  if (context.category === 'gaming') {
    const contextKey = `gaming:${app || 'game'}`;
    return {
      contextKey,
      emotion: 'excited',
      bubbleText: `${app ? `${app} — ` : ''}গেমিং টাইম! সেরাটা দাও, কিৎসু চিয়ার করছে~`,
      burst: 'sparkles',
    };
  }

  if (context.category === 'reading') {
    const contextKey = `reading:${app || 'docs'}`;
    return {
      contextKey,
      emotion: 'caring',
      bubbleText: hasRainPref
        ? 'পড়াশোনার দারুণ শান্ত পরিবেশ—বাইরে মেঘলা হাওয়া থাকলে আরও জমে যেত~'
        : `${app || 'বই/ডক্স'} পড়ছো! আমি নিঃশব্দে পাশে বসে আছি~`,
      burst: 'none',
    };
  }

  if (context.category === 'video') {
    const contextKey = `video:${track || app || 'video'}`;
    return {
      contextKey,
      emotion: 'happy',
      bubbleText: track
        ? `"${track}" দেখছো নাকি? আমাকেও সাথে নাও!`
        : 'ভিডিও দেখছো? বেশ ভালো টাইমপাস চলছে তো~',
      burst: 'sparkles',
    };
  }

  return null;
}
