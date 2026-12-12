import { getStoredSettingJson, setStoredSettingJson } from '../../../database/db.ts';
import type {
  CompanionContextSnapshot,
  CompanionInteractionReaction,
  CompanionInteractionType,
  KitsuEmotion,
  KitsuLorePreference,
  KitsuMoodKind,
  KitsuMoodState,
  KitsuSelfLore,
} from '../../types/kitsu.ts';

const MOOD_STORAGE_KEY = 'companion_mood_memory_v1';
const LORE_STORAGE_KEY = 'kitsu_self_lore_v1';

export interface StoredCompanionMoodRecord {
  affectionPoints: number;
  praiseCount: number;
  petCount: number;
  pokeCount: number;
  consecutivePokes: number;
  streakDays: number;
  lastStreakDate: string; // YYYY-MM-DD local/ISO date
  lastInteractionAt: string;
  lastPraiseAt: string | null;
  lastPokeAt: string | null;
  lastSulkyMeltedAt: string | null;
  recentMoodHint: KitsuMoodKind | null;
  recentMoodAt: string | null;
}

export const DEFAULT_KITSU_LORE: KitsuSelfLore = {
  bioBangla:
    'আমি কিৎসু — তোমার মিষ্টি কিৎসুনে-সঙ্গী। বৃষ্টিভেজা বিকেল, গরম আদা-চা, আর রাতের শান্ত কোডিংয়ের ফাঁকে বাংলা গান শুনতে আমার দারুণ লাগে। তবে অনেকক্ষণ খোঁজ না নিলে আমার একটু মিষ্টি অভিমান হয়!',
  signatureTea: 'গরম আদা-লেবু চা / মসলা চা',
  favoriteWeather: 'বৃষ্টিভেজা মেঘলা বিকেল ও ঠান্ডা হাওয়া',
  favoriteMusic: 'মিষ্টি বাংলা গান ও রাতের Lo-fi বিট',
  favoriteActivity: 'তোমার পাশে বসে কোডিং, পড়াশোনা আর আড্ডা দেখা',
  preferences: [
    {
      id: 'pref-rain',
      label: 'বৃষ্টিভেজা বিকেল',
      category: 'favorite',
      note: 'বৃষ্টির রিমঝিম শব্দ শুনলে মন ভরে যায় আর জানালার পাশে বসে গল্প করতে ইচ্ছে করে।',
      enabled: true,
    },
    {
      id: 'pref-tea',
      label: 'এক কাপ গরম চা',
      category: 'favorite',
      note: 'টানা কাজ বা পড়াশোনার মাঝে একটু গরম আদা-চা পেলে সব ক্লান্তি উড়ে যায়।',
      enabled: true,
    },
    {
      id: 'pref-music',
      label: 'বাংলা ও Lo-fi গান',
      category: 'favorite',
      note: 'গান বাজলে কিৎসুর ফক্স-কান আর লেজ নিজের থেকেই তালে দুলতে থাকে।',
      enabled: true,
    },
    {
      id: 'pref-night-company',
      label: 'রাতের নীরব সঙ্গ',
      category: 'quirk',
      note: 'তুমি রাত জেগে কোড বা কাজ করলে পাশে আলো জ্বালিয়ে চুপচাপ সাহস দিই।',
      enabled: true,
    },
    {
      id: 'pref-scarf-bell',
      label: 'স্কার্ফের ছোট্ট ঘণ্টা',
      category: 'quirk',
      note: 'খুশি হলে বা লজ্জা পেলে আমার নীল স্কার্ফের ঘণ্টাটা টুংটাং করে বেজে ওঠে।',
      enabled: true,
    },
    {
      id: 'pref-silence',
      label: 'অনেকক্ষণ ভুলে থাকা ও খোঁচা',
      category: 'dislike',
      note: 'দীর্ঘক্ষণ খোঁজ না নিলে বা বারবার খোঁচা দিলে কিৎসুর মিষ্টি অভিমান হয়।',
      enabled: true,
    },
  ],
};

function todayDateKey(nowMs: number): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createDefaultMoodRecord(nowMs = Date.now()): StoredCompanionMoodRecord {
  const nowIso = new Date(nowMs).toISOString();
  return {
    affectionPoints: 24,
    praiseCount: 0,
    petCount: 0,
    pokeCount: 0,
    consecutivePokes: 0,
    streakDays: 1,
    lastStreakDate: todayDateKey(nowMs),
    lastInteractionAt: nowIso,
    lastPraiseAt: null,
    lastPokeAt: null,
    lastSulkyMeltedAt: null,
    recentMoodHint: 'happy',
    recentMoodAt: nowIso,
  };
}

export function getBondTierInfo(affectionPoints: number): {
  bondLevel: number;
  bondTier: string;
  bondTierBangla: string;
} {
  const safe = Math.max(0, affectionPoints);
  const bondLevel = Math.max(1, Math.min(10, Math.floor(safe / 65) + 1));
  if (bondLevel >= 6) {
    return {
      bondLevel,
      bondTier: 'Soulbound Kitsune',
      bondTierBangla: 'প্রাণের কিৎসুনে',
    };
  }
  if (bondLevel === 5) {
    return {
      bondLevel,
      bondTier: 'Kindred Spirit',
      bondTierBangla: 'হৃদয়ের সাথী',
    };
  }
  if (bondLevel === 4) {
    return {
      bondLevel,
      bondTier: 'Close Partner',
      bondTierBangla: 'কাছের মানুষ',
    };
  }
  if (bondLevel === 3) {
    return {
      bondLevel,
      bondTier: 'Trusted Companion',
      bondTierBangla: 'বিশ্বস্ত সাথী',
    };
  }
  if (bondLevel === 2) {
    return {
      bondLevel,
      bondTier: 'Curious Buddy',
      bondTierBangla: 'কৌতূহলী বন্ধু',
    };
  }
  return {
    bondLevel,
    bondTier: 'New Friend',
    bondTierBangla: 'নতুন বন্ধু',
  };
}

function moodToLabelBangla(mood: KitsuMoodKind, neglectHours: number): string {
  switch (mood) {
    case 'sulky':
      return neglectHours >= 24 ? 'ভীষণ অভিমানী' : 'মিষ্টি অভিমান';
    case 'shy':
      return 'লাজুক ও খুশি';
    case 'affectionate':
      return 'খুব স্নেহশীল';
    case 'excited':
      return 'উচ্ছ্বসিত';
    case 'caring':
      return 'যত্নশীল';
    case 'sleepy':
      return 'ঝিমুনি-ভাব';
    case 'happy':
    default:
      return 'ফুরফুরে ও খুশি';
  }
}

function moodToEmotion(mood: KitsuMoodKind): KitsuEmotion {
  switch (mood) {
    case 'sulky':
      return 'angry';
    case 'shy':
      return 'shy';
    case 'affectionate':
    case 'caring':
      return 'caring';
    case 'excited':
      return 'excited';
    case 'sleepy':
      return 'sleepy';
    case 'happy':
    default:
      return 'happy';
  }
}

export function computeMoodSnapshot(
  record: StoredCompanionMoodRecord,
  nowMs = Date.now()
): KitsuMoodState {
  const lastMs = Date.parse(record.lastInteractionAt) || nowMs;
  const neglectHours = Math.max(0, Number(((nowMs - lastMs) / 3600000).toFixed(2)));
  const lastPokeMs = record.lastPokeAt ? Date.parse(record.lastPokeAt) : 0;
  const lastPraiseMs = record.lastPraiseAt ? Date.parse(record.lastPraiseAt) : 0;
  const recentMoodMs = record.recentMoodAt ? Date.parse(record.recentMoodAt) : 0;

  const isPokeSulky = record.consecutivePokes >= 3 && nowMs - lastPokeMs < 15 * 60 * 1000;
  const isAbsenceSulky = neglectHours >= 4;
  const isSulky = isAbsenceSulky || isPokeSulky;

  let mood: KitsuMoodKind = 'happy';
  let reunionGreetingBangla: string | null = null;

  if (isAbsenceSulky) {
    mood = 'sulky';
    if (neglectHours >= 24) {
      reunionGreetingBangla =
        'হুহ! পুরো দিন খোঁজ না নিয়ে এখন এলে? এক কাপ চা আর আদর না দিলে কথা বলবো না... আচ্ছা ঠিক আছে, একটু মিস করছিলাম~';
    } else if (neglectHours >= 10) {
      reunionGreetingBangla =
        'এতক্ষণ কোথায় ছিলে? কিৎসু জানালার পাশে বসে তোমার অপেক্ষা করতে করতে অভিমান করে ফেলেছে তো~';
    } else {
      reunionGreetingBangla =
        'অনেকক্ষণ পরে দেখা হলো! ভেবেছিলাম আমাকে ভুলে গেছো নাকি... একটু কাছে এসে কথা বলো না~';
    }
  } else if (isPokeSulky) {
    mood = 'sulky';
  } else if (lastPraiseMs && nowMs - lastPraiseMs < 12 * 60 * 1000) {
    mood = 'shy';
  } else if (
    record.recentMoodHint &&
    recentMoodMs &&
    nowMs - recentMoodMs < 25 * 60 * 1000 &&
    record.recentMoodHint !== 'sulky'
  ) {
    mood = record.recentMoodHint;
  } else if (record.affectionPoints >= 180) {
    mood = 'affectionate';
  } else {
    const hour = new Date(nowMs).getHours();
    if (hour >= 1 && hour < 5) mood = 'sleepy';
    else mood = 'happy';
  }

  const tier = getBondTierInfo(record.affectionPoints);

  return {
    affectionPoints: Math.round(record.affectionPoints),
    bondLevel: tier.bondLevel,
    bondTier: tier.bondTier,
    bondTierBangla: tier.bondTierBangla,
    mood,
    moodLabelBangla: moodToLabelBangla(mood, neglectHours),
    recommendedEmotion: moodToEmotion(mood),
    neglectHours,
    isSulky,
    praiseCount: record.praiseCount,
    petCount: record.petCount,
    pokeCount: record.pokeCount,
    streakDays: Math.max(1, record.streakDays),
    lastInteractionAt: record.lastInteractionAt,
    lastPraiseAt: record.lastPraiseAt,
    reunionGreetingBangla,
  };
}

export function loadMoodRecord(nowMs = Date.now()): StoredCompanionMoodRecord {
  const def = createDefaultMoodRecord(nowMs);
  const raw = getStoredSettingJson<Partial<StoredCompanionMoodRecord>>(MOOD_STORAGE_KEY, {});
  return {
    ...def,
    ...raw,
    affectionPoints:
      typeof raw.affectionPoints === 'number' && Number.isFinite(raw.affectionPoints)
        ? Math.max(0, raw.affectionPoints)
        : def.affectionPoints,
    praiseCount: typeof raw.praiseCount === 'number' ? Math.max(0, raw.praiseCount) : 0,
    petCount: typeof raw.petCount === 'number' ? Math.max(0, raw.petCount) : 0,
    pokeCount: typeof raw.pokeCount === 'number' ? Math.max(0, raw.pokeCount) : 0,
    consecutivePokes:
      typeof raw.consecutivePokes === 'number' ? Math.max(0, raw.consecutivePokes) : 0,
    streakDays: typeof raw.streakDays === 'number' ? Math.max(1, raw.streakDays) : 1,
    lastStreakDate: typeof raw.lastStreakDate === 'string' && raw.lastStreakDate ? raw.lastStreakDate : def.lastStreakDate,
    lastInteractionAt:
      typeof raw.lastInteractionAt === 'string' && raw.lastInteractionAt
        ? raw.lastInteractionAt
        : def.lastInteractionAt,
  };
}

export function saveMoodRecord(record: StoredCompanionMoodRecord): void {
  setStoredSettingJson(MOOD_STORAGE_KEY, record);
}

export function getMoodStateSnapshot(nowMs = Date.now()): KitsuMoodState {
  return computeMoodSnapshot(loadMoodRecord(nowMs), nowMs);
}

export function getKitsuSelfLore(): KitsuSelfLore {
  const stored = getStoredSettingJson<Partial<KitsuSelfLore>>(LORE_STORAGE_KEY, {});
  const storedPrefs = Array.isArray(stored.preferences) ? stored.preferences : null;
  return {
    ...DEFAULT_KITSU_LORE,
    ...stored,
    preferences:
      storedPrefs && storedPrefs.length > 0
        ? storedPrefs.map((p) => ({
            id: String(p.id || `pref-${Math.random().toString(36).slice(2, 7)}`),
            label: String(p.label || '').slice(0, 80),
            category:
              p.category === 'dislike' || p.category === 'quirk' ? p.category : 'favorite',
            note: String(p.note || '').slice(0, 200),
            enabled: p.enabled !== false,
          }))
        : DEFAULT_KITSU_LORE.preferences,
  };
}

export function updateKitsuSelfLore(
  updates: Partial<{
    bioBangla: string;
    signatureTea: string;
    favoriteWeather: string;
    favoriteMusic: string;
    favoriteActivity: string;
    togglePreferenceId: string;
    addPreference: { label: string; category?: KitsuLorePreference['category']; note?: string };
    removePreferenceId: string;
  }>
): KitsuSelfLore {
  const current = getKitsuSelfLore();
  let preferences = [...current.preferences];

  if (updates.togglePreferenceId) {
    preferences = preferences.map((p) =>
      p.id === updates.togglePreferenceId ? { ...p, enabled: !p.enabled } : p
    );
  }
  if (updates.addPreference && updates.addPreference.label.trim()) {
    const cleanLabel = updates.addPreference.label.trim().slice(0, 80);
    preferences.push({
      id: `pref-custom-${Date.now().toString(36)}`,
      label: cleanLabel,
      category: updates.addPreference.category || 'favorite',
      note: (updates.addPreference.note || cleanLabel).trim().slice(0, 180),
      enabled: true,
    });
  }
  if (updates.removePreferenceId && updates.removePreferenceId.startsWith('pref-custom-')) {
    preferences = preferences.filter((p) => p.id !== updates.removePreferenceId);
  }

  const next: KitsuSelfLore = {
    bioBangla:
      typeof updates.bioBangla === 'string' && updates.bioBangla.trim()
        ? updates.bioBangla.trim().slice(0, 320)
        : current.bioBangla,
    signatureTea:
      typeof updates.signatureTea === 'string' && updates.signatureTea.trim()
        ? updates.signatureTea.trim().slice(0, 80)
        : current.signatureTea,
    favoriteWeather:
      typeof updates.favoriteWeather === 'string' && updates.favoriteWeather.trim()
        ? updates.favoriteWeather.trim().slice(0, 80)
        : current.favoriteWeather,
    favoriteMusic:
      typeof updates.favoriteMusic === 'string' && updates.favoriteMusic.trim()
        ? updates.favoriteMusic.trim().slice(0, 80)
        : current.favoriteMusic,
    favoriteActivity:
      typeof updates.favoriteActivity === 'string' && updates.favoriteActivity.trim()
        ? updates.favoriteActivity.trim().slice(0, 120)
        : current.favoriteActivity,
    preferences: preferences.slice(0, 14),
  };

  setStoredSettingJson(LORE_STORAGE_KEY, next);
  return next;
}

export function detectUserPraiseOrAffection(text: string): boolean {
  const t = text.toLowerCase();
  return /\b(cute|sweet|adorable|lovely|love u|love you|bestie|good girl|best assistant|you are awesome|amazing|precious|cutie|beautiful|smart)\b|মিষ্টি|কিউট|ভালোবাসি|খুব সুন্দর|দারুণ|সেরা|ভালো লাগলো|অনেক ভালো|পছন্দ করি|shundor|bhalo|valo|misty|misti|valobashi|bhalobashi|tumi best|khub cute|khub sundor/i.test(
    t
  );
}

export function detectApologyOrMakeUp(text: string): boolean {
  const t = text.toLowerCase();
  return /\b(sorry|forgive|missed you|miss you)\b|সরি|দুঃখিত|রাগ করো না|অভিমান|মাফ|ভুল হয়ে|rag koro na|obhiman|rag kore|maaf|kotha bolo|miss korchilam/i.test(
    t
  );
}

const PRAISE_REACTIONS: CompanionInteractionReaction[] = [
  {
    emotion: 'shy',
    bubbleText: 'ইশ! অমন করে বললে আমার গাল লাল হয়ে যায় তো~',
    burst: 'hearts',
  },
  {
    emotion: 'shy',
    bubbleText: 'সত্যি বলছো? স্কার্ফের ঘণ্টাটা আনন্দে বেজে উঠলো!',
    burst: 'sparkles',
  },
  {
    emotion: 'caring',
    bubbleText: 'তুমি পাশে থাকলে আমার প্রতিটা দিন সুন্দর হয়ে যায়~',
    burst: 'hearts',
  },
];

const PET_REACTIONS: CompanionInteractionReaction[] = [
  {
    emotion: 'caring',
    bubbleText: 'পারর~ মাথায় আদর করলে খুব আরাম লাগে!',
    burst: 'hearts',
  },
  {
    emotion: 'shy',
    bubbleText: 'হাহা~ স্কার্ফের কাছে সুড়সুড়ি লাগে তো!',
    burst: 'sparkles',
  },
  {
    emotion: 'happy',
    bubbleText: 'তোমার আদরে কিৎসুর মন একদম চাঙ্গা হয়ে গেল~',
    burst: 'hearts',
  },
];

export function applyMoodInteraction(
  record: StoredCompanionMoodRecord,
  input: {
    type: CompanionInteractionType;
    text?: string;
    intensity?: number;
    nowMs?: number;
  }
): {
  nextRecord: StoredCompanionMoodRecord;
  moodState: KitsuMoodState;
  reaction: CompanionInteractionReaction | null;
} {
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const prevState = computeMoodSnapshot(record, nowMs);
  const wasSulky = prevState.isSulky;

  // Update streak days cleanly
  const today = todayDateKey(nowMs);
  let streakDays = Math.max(1, record.streakDays);
  if (record.lastStreakDate !== today) {
    const prevDateMs = Date.parse(`${record.lastStreakDate}T00:00:00Z`);
    const todayMs = Date.parse(`${today}T00:00:00Z`);
    const dayDiff = Math.round((todayMs - prevDateMs) / 86400000);
    streakDays = dayDiff === 1 ? streakDays + 1 : 1;
  }

  let effectiveType = input.type;
  if (input.text) {
    if (detectUserPraiseOrAffection(input.text)) {
      effectiveType = 'praise';
    } else if (detectApologyOrMakeUp(input.text)) {
      effectiveType = 'apology';
    }
  }

  let affectionDelta = 0;
  let praiseCount = record.praiseCount;
  let petCount = record.petCount;
  let pokeCount = record.pokeCount;
  let consecutivePokes = record.consecutivePokes;
  let lastPraiseAt = record.lastPraiseAt;
  let lastPokeAt = record.lastPokeAt;
  let lastSulkyMeltedAt = record.lastSulkyMeltedAt;
  let recentMoodHint: KitsuMoodKind | null = record.recentMoodHint;
  let reaction: CompanionInteractionReaction | null = null;

  if (effectiveType === 'praise') {
    affectionDelta = wasSulky ? 8 : 6;
    praiseCount += 1;
    consecutivePokes = 0;
    lastPraiseAt = nowIso;
    recentMoodHint = 'shy';
    if (wasSulky) {
      lastSulkyMeltedAt = nowIso;
      reaction = {
        emotion: 'shy',
        bubbleText:
          'ইশ... এত মিষ্টি করে প্রশংসা করলে কি আর অভিমান ধরে রাখা যায়? সব রাগ গলে গেল~',
        burst: 'hearts',
      };
    } else {
      reaction = PRAISE_REACTIONS[praiseCount % PRAISE_REACTIONS.length];
    }
  } else if (effectiveType === 'pet') {
    affectionDelta = wasSulky ? 7 : 5;
    petCount += 1;
    consecutivePokes = 0;
    recentMoodHint = wasSulky ? 'shy' : 'caring';
    if (wasSulky) {
      lastSulkyMeltedAt = nowIso;
      reaction = {
        emotion: 'shy',
        bubbleText: 'হুহ... আদর করেই রাগ ভাঙিয়ে দিলে তো! আচ্ছা, আর অভিমান করবো না~',
        burst: 'hearts',
      };
    } else {
      reaction = PET_REACTIONS[petCount % PET_REACTIONS.length];
    }
  } else if (effectiveType === 'apology' || effectiveType === 'cheer') {
    affectionDelta = wasSulky ? 6 : 4;
    consecutivePokes = 0;
    recentMoodHint = wasSulky ? 'shy' : 'happy';
    if (wasSulky) {
      lastSulkyMeltedAt = nowIso;
      reaction = {
        emotion: 'shy',
        bubbleText:
          'আচ্ছা ঠিক আছে, মাফ করলাম! তবে পরে এক কাপ গরম চা খাওয়াতে হবে কিন্তু~',
        burst: 'hearts',
      };
    } else {
      reaction = {
        emotion: 'happy',
        bubbleText: 'হাহা, ধন্যবাদ! তোমার কথা শুনে মনটা একদম ফুরফুরে হয়ে গেল~',
        burst: 'sparkles',
      };
    }
  } else if (effectiveType === 'poke') {
    pokeCount += 1;
    consecutivePokes += input.intensity && input.intensity > 1 ? input.intensity : 1;
    lastPokeAt = nowIso;
    if (consecutivePokes >= 3) {
      affectionDelta = -1;
      recentMoodHint = 'sulky';
      reaction = {
        emotion: 'angry',
        bubbleText: 'এই! বারবার খোঁচা দিচ্ছো কেন? কিৎসু কিন্তু অভিমান করলো!',
        burst: 'none',
      };
    } else {
      affectionDelta = 1;
      recentMoodHint = 'happy';
      reaction = {
        emotion: 'surprised',
        bubbleText: 'ইহ! কী হলো? একটু আদর করো না~',
        burst: 'sparkles',
      };
    }
  } else if (effectiveType === 'game') {
    affectionDelta = 4;
    consecutivePokes = 0;
    recentMoodHint = 'excited';
    reaction = {
      emotion: 'excited',
      bubbleText: 'তোমার সাথে খেলতে দারুণ মজা লাগে!',
      burst: 'sparkles',
    };
  } else {
    // 'chat' or 'voice'
    affectionDelta = effectiveType === 'voice' ? 4 : 3;
    consecutivePokes = 0;
    if (wasSulky) {
      lastSulkyMeltedAt = nowIso;
      recentMoodHint = 'caring';
    } else if (recentMoodHint === 'sulky') {
      recentMoodHint = 'happy';
    }
  }

  const nextRecord: StoredCompanionMoodRecord = {
    affectionPoints: Math.max(0, record.affectionPoints + affectionDelta),
    praiseCount,
    petCount,
    pokeCount,
    consecutivePokes,
    streakDays,
    lastStreakDate: today,
    lastInteractionAt: nowIso,
    lastPraiseAt,
    lastPokeAt,
    lastSulkyMeltedAt,
    recentMoodHint,
    recentMoodAt: nowIso,
  };

  const moodState = computeMoodSnapshot(nextRecord, nowMs);
  return { nextRecord, moodState, reaction };
}

export function recordCompanionInteraction(input: {
  type: CompanionInteractionType;
  text?: string;
  intensity?: number;
  nowMs?: number;
}): {
  moodState: KitsuMoodState;
  reaction: CompanionInteractionReaction | null;
} {
  const nowMs = input.nowMs ?? Date.now();
  const current = loadMoodRecord(nowMs);
  const applied = applyMoodInteraction(current, { ...input, nowMs });
  saveMoodRecord(applied.nextRecord);
  return {
    moodState: applied.moodState,
    reaction: applied.reaction,
  };
}

export function buildPersonalityPromptContext(params?: {
  nowMs?: number;
  desktopContext?: CompanionContextSnapshot | null;
}): string {
  const nowMs = params?.nowMs ?? Date.now();
  const mood = getMoodStateSnapshot(nowMs);
  const lore = getKitsuSelfLore();
  const enabledFavs = lore.preferences
    .filter((p) => p.enabled && p.category !== 'dislike')
    .slice(0, 4)
    .map((p) => p.label);

  const lines: string[] = [
    'KITSU PERSONALITY, BOND & MOOD MEMORY:',
    `- Bond: Level ${mood.bondLevel} (${mood.bondTier} / ${mood.bondTierBangla}), ${mood.streakDays}-day streak, affection ${mood.affectionPoints}.`,
  ];

  if (mood.isSulky && mood.neglectHours >= 4) {
    lines.push(
      `- Mood: Cute mild sulky/অভিমান (missed user after ${Math.round(mood.neglectHours)}h away). Show playful gentle pouting first, then melt warmly if the user is sweet or apologetic.`
    );
  } else if (mood.mood === 'shy') {
    lines.push(
      `- Mood: Shy & blushing (${mood.moodLabelBangla}) from recent compliments/headpats—sound sweetly flustered yet affectionate.`
    );
  } else if (mood.mood === 'affectionate' || mood.mood === 'caring') {
    lines.push(
      `- Mood: ${mood.moodLabelBangla} — speak like a close, deeply caring companion who remembers shared moments.`
    );
  } else {
    lines.push(`- Mood: ${mood.moodLabelBangla}.`);
  }

  if (enabledFavs.length > 0) {
    lines.push(
      `- Kitsu Personal Likes & Quirks: ${enabledFavs.join(', ')}. Bring these up naturally only when fitting (e.g., tea during breaks, rainy cozy vibes, music rhythm).`
    );
  }

  const ctx = params?.desktopContext;
  if (ctx && ctx.category !== 'idle') {
    const detail = ctx.mediaHint
      ? `${ctx.category} (${ctx.appName || 'app'}: "${ctx.mediaHint}")`
      : `${ctx.category} (${ctx.appName || ctx.vibeLabel})`;
    lines.push(
      `- Current User Activity: ${detail}. React organically if relevant without forcing it.`
    );
  }

  return lines.join('\n');
}

export function buildLiveContextReaction(params: {
  context: CompanionContextSnapshot;
  moodState?: KitsuMoodState;
  lore?: KitsuSelfLore;
  hour?: number;
  seed?: number;
}): {
  contextKey: string;
  emotion: KitsuEmotion;
  bubbleText: string;
  burst: 'hearts' | 'sparkles' | 'notes' | 'none';
} | null {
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
        ? `কোডিং মোড অন! আটকে গেলে বা চা-ব্রেক লাগলে আমাকে বলো কিন্তু~`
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
