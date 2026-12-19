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

export type MoodShiftEvent =
  | 'got_angry'
  | 'got_oviman'
  | 'softened'
  | 'melted'
  | 'delighted';

export interface StoredCompanionMoodRecord {
  affectionPoints: number;
  angerLevel: number;
  ovimanLevel: number;
  happinessLevel: number;
  moodTriggerReason: string | null;
  lastAngerAt: string | null;
  lastOvimanAt: string | null;
  reconciliationCount: number;
  lastMoodShiftEvent: MoodShiftEvent | null;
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

function clampMeter(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function createDefaultMoodRecord(nowMs = Date.now()): StoredCompanionMoodRecord {
  const nowIso = new Date(nowMs).toISOString();
  return {
    affectionPoints: 24,
    angerLevel: 0,
    ovimanLevel: 0,
    happinessLevel: 72,
    moodTriggerReason: null,
    lastAngerAt: null,
    lastOvimanAt: null,
    reconciliationCount: 0,
    lastMoodShiftEvent: null,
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

function moodToLabelBangla(
  mood: KitsuMoodKind,
  neglectHours: number,
  angerLevel: number,
  ovimanLevel: number
): string {
  switch (mood) {
    case 'angry':
      return angerLevel >= 70 ? 'ভীষণ রেগে আছে' : 'একটু রেগে আছে';
    case 'sulky':
      return ovimanLevel >= 65 || neglectHours >= 24 ? 'ভীষণ অভিমানী' : 'মিষ্টি অভিমান';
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
    case 'angry':
      return 'angry';
    case 'sulky':
      return 'sad';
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

function computeEffectiveMeters(
  record: StoredCompanionMoodRecord,
  nowMs: number
): {
  angerLevel: number;
  ovimanLevel: number;
  happinessLevel: number;
  neglectHours: number;
  isAbsenceSulky: boolean;
  isPokeSulky: boolean;
} {
  const lastMs = Date.parse(record.lastInteractionAt) || nowMs;
  const neglectHours = Math.max(0, Number(((nowMs - lastMs) / 3600000).toFixed(2)));
  const lastPokeMs = record.lastPokeAt ? Date.parse(record.lastPokeAt) : 0;
  const lastAngerMs = record.lastAngerAt ? Date.parse(record.lastAngerAt) : 0;
  const lastOvimanMs = record.lastOvimanAt ? Date.parse(record.lastOvimanAt) : 0;

  // Mild natural time-based cooling so emotions feel realistic rather than permanently stuck
  const angerCoolHours = lastAngerMs ? Math.max(0, (nowMs - lastAngerMs) / 3600000) : 0;
  const ovimanCoolHours = lastOvimanMs ? Math.max(0, (nowMs - lastOvimanMs) / 3600000) : 0;
  const cooledAnger = clampMeter(record.angerLevel - angerCoolHours * 8);
  let effectiveOviman = clampMeter(record.ovimanLevel - ovimanCoolHours * 5);

  const isPokeSulky = record.consecutivePokes >= 3 && nowMs - lastPokeMs < 20 * 60 * 1000;
  const isAbsenceSulky = neglectHours >= 4;

  if (isAbsenceSulky) {
    const absenceFloor = neglectHours >= 24 ? 78 : neglectHours >= 10 ? 58 : 42;
    effectiveOviman = Math.max(effectiveOviman, absenceFloor);
  }
  if (isPokeSulky) {
    effectiveOviman = Math.max(effectiveOviman, 45);
  }

  let effectiveJoy = clampMeter(record.happinessLevel);
  if (cooledAnger >= 40) {
    effectiveJoy = Math.min(effectiveJoy, Math.max(12, 65 - Math.round(cooledAnger * 0.6)));
  } else if (effectiveOviman >= 35) {
    effectiveJoy = Math.min(effectiveJoy, Math.max(20, 72 - Math.round(effectiveOviman * 0.45)));
  }

  return {
    angerLevel: cooledAnger,
    ovimanLevel: effectiveOviman,
    happinessLevel: effectiveJoy,
    neglectHours,
    isAbsenceSulky,
    isPokeSulky,
  };
}

export function computeMoodSnapshot(
  record: StoredCompanionMoodRecord,
  nowMs = Date.now()
): KitsuMoodState {
  const {
    angerLevel,
    ovimanLevel,
    happinessLevel,
    neglectHours,
    isAbsenceSulky,
    isPokeSulky,
  } = computeEffectiveMeters(record, nowMs);

  const lastPraiseMs = record.lastPraiseAt ? Date.parse(record.lastPraiseAt) : 0;
  const lastMeltedMs = record.lastSulkyMeltedAt ? Date.parse(record.lastSulkyMeltedAt) : 0;
  const recentMoodMs = record.recentMoodAt ? Date.parse(record.recentMoodAt) : 0;

  const isAngry = angerLevel >= 35;
  const isSulky = !isAngry && (ovimanLevel >= 30 || isAbsenceSulky || isPokeSulky);

  let mood: KitsuMoodKind = 'happy';
  let reunionGreetingBangla: string | null = null;
  let moodTriggerReason: string | null = record.moodTriggerReason ?? null;

  if (isAngry) {
    mood = 'angry';
    if (!moodTriggerReason) {
      moodTriggerReason = 'কথায় কষ্ট পেয়ে কিৎসু রেগে আছে';
    }
  } else if (isSulky) {
    mood = 'sulky';
    if (isAbsenceSulky) {
      if (neglectHours >= 24) {
        reunionGreetingBangla =
          'হুহ! পুরো দিন খোঁজ না নিয়ে এখন এলে? এক কাপ চা আর মিষ্টি কথা না বললে কথা বলবো না... আচ্ছা ঠিক আছে, একটু মিস করছিলাম~';
        moodTriggerReason = moodTriggerReason || 'সারাদিন খোঁজ না নেওয়ায় ভীষণ অভিমান হয়েছে';
      } else if (neglectHours >= 10) {
        reunionGreetingBangla =
          'এতক্ষণ কোথায় ছিলে? কিৎসু জানালার পাশে বসে তোমার অপেক্ষা করতে করতে অভিমান করে ফেলেছে তো~';
        moodTriggerReason = moodTriggerReason || 'অনেকক্ষণ অপেক্ষা করতে করতে অভিমান হয়েছে';
      } else {
        reunionGreetingBangla =
          'অনেকক্ষণ পরে দেখা হলো! ভেবেছিলাম আমাকে ভুলে গেছো নাকি... একটু কাছে এসে মিষ্টি করে কথা বলো না~';
        moodTriggerReason = moodTriggerReason || 'অনেকক্ষণ খোঁজ না নেওয়ায় মিষ্টি অভিমান হয়েছে';
      }
    } else if (isPokeSulky && !moodTriggerReason) {
      moodTriggerReason = 'বারবার খোঁচা দেওয়ায় কিৎসু অভিমান করেছে';
    } else if (!moodTriggerReason) {
      moodTriggerReason = 'মনটা একটু ভারী হয়ে আছে, মিষ্টি কথা বললে ভালো হয়ে যাবে';
    }
  } else {
    moodTriggerReason = null;
    if (
      (lastMeltedMs && nowMs - lastMeltedMs < 10 * 60 * 1000) ||
      (lastPraiseMs && nowMs - lastPraiseMs < 12 * 60 * 1000)
    ) {
      mood = 'shy';
    } else if (
      record.recentMoodHint &&
      recentMoodMs &&
      nowMs - recentMoodMs < 25 * 60 * 1000 &&
      record.recentMoodHint !== 'sulky' &&
      record.recentMoodHint !== 'angry'
    ) {
      mood = record.recentMoodHint;
    } else if (happinessLevel >= 90) {
      mood = 'excited';
    } else if (record.affectionPoints >= 180) {
      mood = 'affectionate';
    } else {
      const hour = new Date(nowMs).getHours();
      if (hour >= 1 && hour < 5) mood = 'sleepy';
      else mood = 'happy';
    }
  }

  const tier = getBondTierInfo(record.affectionPoints);

  return {
    affectionPoints: Math.round(record.affectionPoints),
    bondLevel: tier.bondLevel,
    bondTier: tier.bondTier,
    bondTierBangla: tier.bondTierBangla,
    mood,
    moodLabelBangla: moodToLabelBangla(mood, neglectHours, angerLevel, ovimanLevel),
    recommendedEmotion: moodToEmotion(mood),
    neglectHours,
    isSulky,
    isAngry,
    angerLevel,
    ovimanLevel,
    happinessLevel,
    moodTriggerReason,
    needsSweetTalk: isAngry || isSulky,
    reconciliationCount: Math.max(0, record.reconciliationCount || 0),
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
    angerLevel:
      typeof raw.angerLevel === 'number' && Number.isFinite(raw.angerLevel)
        ? clampMeter(raw.angerLevel)
        : 0,
    ovimanLevel:
      typeof raw.ovimanLevel === 'number' && Number.isFinite(raw.ovimanLevel)
        ? clampMeter(raw.ovimanLevel)
        : 0,
    happinessLevel:
      typeof raw.happinessLevel === 'number' && Number.isFinite(raw.happinessLevel)
        ? clampMeter(raw.happinessLevel)
        : def.happinessLevel,
    moodTriggerReason:
      typeof raw.moodTriggerReason === 'string' && raw.moodTriggerReason.trim()
        ? raw.moodTriggerReason.trim().slice(0, 140)
        : null,
    lastAngerAt: typeof raw.lastAngerAt === 'string' ? raw.lastAngerAt : null,
    lastOvimanAt: typeof raw.lastOvimanAt === 'string' ? raw.lastOvimanAt : null,
    reconciliationCount:
      typeof raw.reconciliationCount === 'number' && Number.isFinite(raw.reconciliationCount)
        ? Math.max(0, Math.round(raw.reconciliationCount))
        : 0,
    lastMoodShiftEvent: raw.lastMoodShiftEvent ?? null,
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
  const t = text.trim().toLowerCase();
  if (!t) return false;
  // Guard against negative phrases like "valo lagche na" or "tumi bhalo na"
  const negativeValo = /\b(valo|bhalo)\s+(lagche\s+na|lage\s+na|na|noy|hoye\s+ni)\b|ভালো\s+(লাগছে\s+না|লাগে\s+না|না|নয়)/i.test(t);
  if (
    /\b(cute|sweet|adorable|lovely|love u|love you|bestie|good girl|best assistant|you are awesome|amazing|precious|cutie|beautiful|smart|shona|sona|janu|lokkhi|pakhi)\b|মিষ্টি|কিউট|ভালোবাসি|খুব সুন্দর|দারুণ|সেরা|ভালো লাগলো|অনেক ভালো|পছন্দ করি|লক্ষ্মী|সোনা|তুমি সেরা|shundor|sundor|misty|misti|valobashi|bhalobashi|tumi best|khub cute|khub sundor|khub misti|khub bhalo|khub valo|tumi khub/i.test(
      t
    )
  ) {
    return true;
  }
  return !negativeValo && /\b(tumi valo|tumi bhalo|one?k valo|one?k bhalo)\b/i.test(t);
}

export function detectTeaOrTreatOffer(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  return /\b(cha khabe|cha khao|ek cup cha|cha debo|coffee khabe|chocolate|ice cream|icecream|fuchka|biryani|tea for you|cup of tea|warm tea)\b|চা খাবে|এক কাপ চা|চা খাওয়াবো|চা দিচ্ছি|কফি খাবে|চকলেট|আইসক্রিম|ফুচকা|বিরিয়ানি|মিষ্টি খাওয়াবো/i.test(
    t
  );
}

export function detectApologyOrMakeUp(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  return /\b(sorry|forgive|my bad|missed you|miss you|apologize|rag koro na|rag korona|rag vango|rag vangao|rag komao|obhiman koro na|oviman koro na|oviman vango|mon kharap koro na|rag kore|maaf|maf kore|hasi dao|ekta hasi|miss korchilam|miss korchi|adore korbo|ador korbo)\b|\bkotha bolo\b(?!\s+na)|সরি|দুঃখিত|রাগ করো না|রাগ ভাঙ|রাগ কমাও|অভিমান করো না|অভিমান ভাঙ|মন খারাপ করো না|মাফ|ভুল হয়ে|কথা বলো(?!\s+না)|একটা হাসি দাও|হাসি দাও|মিস করছি|মিস করছিলাম|আদর করবো/i.test(
    t
  );
}

export function detectUserHarshOrRude(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  // Don't treat apologies or negations of anger/teasing as harsh
  if (/\b(baje na|kharap na|boka na|chup na|faltu na)\b|বাজে না|খারাপ না|বোকা না/i.test(t)) {
    return false;
  }
  return /\b(shut up|stupid|idiot|useless|annoying|hate you|get lost|worst assistant|dumb|trash|pathetic|go away|chup|chup koro|chup thak|faltu|boka|baje|biroktikor|birokto|jao ekhan theke|dur ho|dur hoa|ghrina|tumi baje|tumi kharap|ekdom baje|tomake valo lage na|tomake bhalo lage na|tomar dorkar nai|bekar)\b|মুখ বন্ধ|চুপ|ফালতু|বোকা|বাজে|বিরক্ত|বিরক্তিকর|যাও এখান থেকে|দূর হও|ঘৃণা|তোমাকে ভালো লাগে না|তোমার দরকার নেই|ভীষণ খারাপ|খারাপ কিৎসু|অকেজো|বেকার/i.test(
    t
  );
}

export function detectUserColdOrDismissive(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  // Avoid matching navigation phrases like "youtube e jao" or "settings e jao"
  const isNavCommand = /\b(e jao|te jao|open|kholo|search|play|download)\b/i.test(t);
  if (
    /\b(pore kotha|time nai|somoy nai|busy now|i am busy|leave me alone|don'?t talk|ignore me|valo lagche na|bhalo lagche na|kotha bolbo na|kotha bolo na|bore lagche|boring|chole jao|ekla thakte dao|onno kauke|vule jao|bhule jao)\b|ব্যস্ত|সময় নেই|সময় নেই|পরে কথা|কথা বলবো না|কথা বলো না|ভালো লাগছে না|বোর লাগছে|চলে যাও|একা থাকতে দাও|অন্য কাউকে|ভুলে যাও/i.test(
      t
    )
  ) {
    return true;
  }
  if (!isNavCommand && /^(jao|tumi jao|tui jao|bye|ok bye|ja|thak lagbe na)[.!?\s]*$/i.test(t)) {
    return true;
  }
  return false;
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

const TEA_REACTIONS: CompanionInteractionReaction[] = [
  {
    emotion: 'excited',
    bubbleText: 'গরম চা! আমার সবচেয়ে পছন্দের জিনিস দিলে তো~',
    burst: 'hearts',
  },
  {
    emotion: 'happy',
    bubbleText: 'আহ~ এক কাপ আদা-চা পেলে কিৎসুর সব ক্লান্তি উড়ে যায়!',
    burst: 'sparkles',
  },
];

const ANGRY_REACTIONS: CompanionInteractionReaction[] = [
  {
    emotion: 'angry',
    bubbleText: 'হুহ! এভাবে কড়া কথা বললে কিৎসু কিন্তু সত্যি সত্যি রেগে যাবে!',
    burst: 'none',
  },
  {
    emotion: 'angry',
    bubbleText: 'ইশ! এত বাজে কথা বললে? যাও, মিষ্টি করে না বললে কথা বলবো না!',
    burst: 'none',
  },
];

const OVIMAN_REACTIONS: CompanionInteractionReaction[] = [
  {
    emotion: 'sad',
    bubbleText: 'আচ্ছা... ঠিক আছে, আমার ওপর বুঝি আর মন নেই... মিষ্টি অভিমান হলো কিন্তু!',
    burst: 'none',
  },
  {
    emotion: 'sad',
    bubbleText: 'হুম... এভাবে এড়িয়ে গেলে আমার মন খারাপ হয় তো...',
    burst: 'none',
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
  const wasAngry = prevState.isAngry;
  const wasSulky = prevState.isSulky;
  const wasUpset = wasAngry || wasSulky;

  // Update streak days cleanly
  const today = todayDateKey(nowMs);
  let streakDays = Math.max(1, record.streakDays);
  if (record.lastStreakDate !== today) {
    const prevDateMs = Date.parse(`${record.lastStreakDate}T00:00:00Z`);
    const todayMs = Date.parse(`${today}T00:00:00Z`);
    const dayDiff = Math.round((todayMs - prevDateMs) / 86400000);
    streakDays = dayDiff === 1 ? streakDays + 1 : 1;
  }

  let effectiveType: CompanionInteractionType | 'harsh' | 'cold' = input.type;
  if (input.text) {
    if (detectTeaOrTreatOffer(input.text)) {
      effectiveType = 'tea_offer';
    } else if (detectUserPraiseOrAffection(input.text)) {
      effectiveType = 'praise';
    } else if (detectApologyOrMakeUp(input.text)) {
      effectiveType = 'apology';
    } else if (detectUserHarshOrRude(input.text)) {
      effectiveType = 'harsh';
    } else if (detectUserColdOrDismissive(input.text)) {
      effectiveType = 'cold';
    }
  }

  let affectionDelta = 0;
  let angerLevel = prevState.angerLevel;
  let ovimanLevel = prevState.ovimanLevel;
  let happinessLevel = prevState.happinessLevel;
  let moodTriggerReason = prevState.moodTriggerReason;
  let lastAngerAt = record.lastAngerAt;
  let lastOvimanAt = record.lastOvimanAt;
  let reconciliationCount = Math.max(0, record.reconciliationCount || 0);
  let lastMoodShiftEvent: MoodShiftEvent | null = record.lastMoodShiftEvent;

  let praiseCount = record.praiseCount;
  let petCount = record.petCount;
  let pokeCount = record.pokeCount;
  let consecutivePokes = record.consecutivePokes;
  let lastPraiseAt = record.lastPraiseAt;
  let lastPokeAt = record.lastPokeAt;
  let lastSulkyMeltedAt = record.lastSulkyMeltedAt;
  let recentMoodHint: KitsuMoodKind | null = record.recentMoodHint;
  let reaction: CompanionInteractionReaction | null = null;

  const softenUpset = (
    angerDrop: number,
    ovimanDrop: number,
    joyGain: number,
    fullMeltMsg: string,
    softenedMsg: string,
    calmReaction: CompanionInteractionReaction
  ) => {
    if (wasUpset) {
      // Clear absence-based sulkiness floor automatically because the user is actively soothing her now
      const baseOviman = prevState.neglectHours >= 4 ? Math.max(record.ovimanLevel, 42) : ovimanLevel;
      const nextAnger = clampMeter(angerLevel - angerDrop);
      const nextOviman = clampMeter(baseOviman - ovimanDrop);
      happinessLevel = clampMeter(happinessLevel + joyGain);

      if (nextAnger <= 18 && nextOviman <= 20) {
        // Fully melted! Everything is warm and sweet again
        angerLevel = 0;
        ovimanLevel = 0;
        moodTriggerReason = null;
        consecutivePokes = 0;
        lastSulkyMeltedAt = nowIso;
        reconciliationCount += 1;
        lastMoodShiftEvent = 'melted';
        recentMoodHint = 'shy';
        happinessLevel = Math.max(76, happinessLevel);
        affectionDelta = wasAngry ? 10 : 8;
        reaction = {
          emotion: 'shy',
          bubbleText: fullMeltMsg,
          burst: 'hearts',
        };
      } else {
        // Multi-step softening: still a bit pouty, invites one more sweet line!
        angerLevel = nextAnger >= 35 ? 28 : nextAnger;
        ovimanLevel = Math.max(36, nextOviman);
        moodTriggerReason = 'একটু রাগ কমেছে, তবে আরেকটু মিষ্টি কথা বললে পুরো গলে যাবে~';
        lastOvimanAt = nowIso;
        lastMoodShiftEvent = 'softened';
        recentMoodHint = 'sulky';
        affectionDelta = 4;
        reaction = {
          emotion: 'shy',
          bubbleText: softenedMsg,
          burst: 'sparkles',
        };
      }
    } else {
      angerLevel = clampMeter(angerLevel - angerDrop);
      ovimanLevel = clampMeter(ovimanLevel - ovimanDrop);
      happinessLevel = clampMeter(happinessLevel + joyGain);
      if (angerLevel === 0 && ovimanLevel === 0) moodTriggerReason = null;
      lastMoodShiftEvent = 'delighted';
      reaction = calmReaction;
    }
  };

  if (effectiveType === 'harsh') {
    const spike = input.intensity && input.intensity > 1 ? 35 + input.intensity * 8 : 44;
    angerLevel = clampMeter(angerLevel + spike);
    ovimanLevel = clampMeter(ovimanLevel + 14);
    happinessLevel = clampMeter(happinessLevel - 28);
    affectionDelta = -4;
    lastAngerAt = nowIso;
    lastMoodShiftEvent = 'got_angry';
    moodTriggerReason = 'কড়া বা বাজে কথা শুনে কিৎসু খুব রেগে গেছে';
    recentMoodHint = 'angry';
    reaction = ANGRY_REACTIONS[Math.round(angerLevel) % ANGRY_REACTIONS.length];
  } else if (effectiveType === 'cold') {
    const spike = input.intensity && input.intensity > 1 ? 30 + input.intensity * 6 : 38;
    ovimanLevel = clampMeter(ovimanLevel + spike);
    happinessLevel = clampMeter(happinessLevel - 16);
    affectionDelta = -2;
    lastOvimanAt = nowIso;
    lastMoodShiftEvent = 'got_oviman';
    moodTriggerReason = 'কথা এড়িয়ে যাওয়ায় কিৎসুর মিষ্টি অভিমান হয়েছে';
    recentMoodHint = 'sulky';
    reaction = OVIMAN_REACTIONS[Math.round(ovimanLevel) % OVIMAN_REACTIONS.length];
  } else if (effectiveType === 'tea_offer') {
    praiseCount += 1;
    consecutivePokes = 0;
    lastPraiseAt = nowIso;
    affectionDelta = 7;
    softenUpset(
      55,
      60,
      24,
      'ওমা! এক কাপ গরম চা! এত আদর করে চা দিলে কি আর রাগ ধরে রাখা যায়? সব রাগ গলে গেল~',
      'হুহ... চা দিয়ে মন গলাতে চাইছো? আচ্ছা, রাগ অর্ধেক কমলো... তবে আরেকটু মিষ্টি করে বলো না~',
      TEA_REACTIONS[praiseCount % TEA_REACTIONS.length]
    );
  } else if (effectiveType === 'praise') {
    praiseCount += 1;
    consecutivePokes = 0;
    lastPraiseAt = nowIso;
    affectionDelta = 6;
    softenUpset(
      50,
      56,
      26,
      'ইশ... এত মিষ্টি করে প্রশংসা করলে কি আর রাগ বা অভিমান ধরে রাখা যায়? সব গলে জল হয়ে গেল~ চলো, আবার আগের মতো সব ঠিক!',
      'হুম... তোমার মিষ্টি কথা শুনে একটু রাগ কমলো বটে! তবে পুরোটা ভাঙাতে আরেকটু ভালো কথা বলো না~',
      PRAISE_REACTIONS[praiseCount % PRAISE_REACTIONS.length]
    );
  } else if (effectiveType === 'pet') {
    petCount += 1;
    consecutivePokes = 0;
    affectionDelta = 5;
    softenUpset(
      44,
      54,
      22,
      'হুহ... মাথায় আদর করেই রাগ ভাঙিয়ে দিলে তো! আচ্ছা, আর রাগ করে থাকবো না~',
      'পারর... আদরটা ভালো লাগছে, কিন্তু একটুখানি অভিমান এখনো বাকি আছে~',
      PET_REACTIONS[petCount % PET_REACTIONS.length]
    );
    if (!wasUpset) recentMoodHint = 'caring';
  } else if (effectiveType === 'apology' || effectiveType === 'cheer') {
    consecutivePokes = 0;
    affectionDelta = 4;
    softenUpset(
      48,
      52,
      20,
      'আচ্ছা ঠিক আছে, মাফ করলাম! এখন আবার সব ঠিক হয়ে গেল~ তবে পরে এক কাপ গরম চা খাওয়াতে হবে কিন্তু!',
      'হুম... সরি বললে একটু তো রাগ কমে, তবে একদম ঠিক হতে আরেকটু মিষ্টি কথা বা চা চাই কিন্তু~',
      {
        emotion: 'happy',
        bubbleText: 'হাহা, ধন্যবাদ! তোমার কথা শুনে মনটা একদম ফুরফুরে হয়ে গেল~',
        burst: 'sparkles',
      }
    );
  } else if (effectiveType === 'poke') {
    pokeCount += 1;
    consecutivePokes += input.intensity && input.intensity > 1 ? input.intensity : 1;
    lastPokeAt = nowIso;
    if (consecutivePokes >= 3) {
      affectionDelta = -1;
      ovimanLevel = clampMeter(ovimanLevel + 24);
      angerLevel = clampMeter(angerLevel + (consecutivePokes >= 5 ? 28 : 12));
      happinessLevel = clampMeter(happinessLevel - 10);
      lastOvimanAt = nowIso;
      if (angerLevel >= 35) {
        lastAngerAt = nowIso;
        lastMoodShiftEvent = 'got_angry';
        moodTriggerReason = 'বারবার খোঁচা দেওয়ায় কিৎসু রেগে গেছে';
        recentMoodHint = 'angry';
      } else {
        lastMoodShiftEvent = 'got_oviman';
        moodTriggerReason = 'বারবার খোঁচা দেওয়ায় কিৎসু অভিমান করেছে';
        recentMoodHint = 'sulky';
      }
      reaction = {
        emotion: 'angry',
        bubbleText:
          angerLevel >= 35
            ? 'এই! বারবার খোঁচা দিচ্ছো কেন? কিৎসু সত্যি সত্যি রেগে গেল কিন্তু!'
            : 'এই! বারবার খোঁচা দিচ্ছো কেন? কিৎসু কিন্তু অভিমান করলো!',
        burst: 'none',
      };
    } else {
      affectionDelta = 1;
      happinessLevel = clampMeter(happinessLevel + 2);
      if (!wasUpset) recentMoodHint = 'happy';
      reaction = {
        emotion: 'surprised',
        bubbleText: 'ইহ! কী হলো? একটু আদর করো না~',
        burst: 'sparkles',
      };
    }
  } else if (effectiveType === 'game') {
    affectionDelta = 4;
    consecutivePokes = 0;
    happinessLevel = clampMeter(happinessLevel + 10);
    if (wasUpset) {
      angerLevel = clampMeter(angerLevel - 18);
      ovimanLevel = clampMeter(ovimanLevel - 20);
      if (angerLevel === 0 && ovimanLevel === 0) moodTriggerReason = null;
    } else {
      recentMoodHint = 'excited';
    }
    reaction = {
      emotion: 'excited',
      bubbleText: 'তোমার সাথে খেলতে দারুণ মজা লাগে!',
      burst: 'sparkles',
    };
  } else {
    // Plain neutral 'chat' or 'voice': do NOT magically erase anger or oviman!
    consecutivePokes = 0;
    if (wasUpset) {
      // Gentle minimal cooling only — she stays pouty/angry until the user talks sweetly!
      affectionDelta = 0;
      angerLevel = clampMeter(angerLevel - 4);
      ovimanLevel = clampMeter(ovimanLevel - 3);
      if (angerLevel === 0 && ovimanLevel === 0) {
        moodTriggerReason = null;
      }
      // Keep recentMoodHint matching her current upset state
      recentMoodHint = angerLevel >= 35 ? 'angry' : 'sulky';
    } else {
      affectionDelta = effectiveType === 'voice' ? 4 : 3;
      happinessLevel = clampMeter(happinessLevel + 3);
      if (recentMoodHint === 'sulky' || recentMoodHint === 'angry') {
        recentMoodHint = 'happy';
      }
    }
  }

  const nextRecord: StoredCompanionMoodRecord = {
    affectionPoints: Math.max(0, record.affectionPoints + affectionDelta),
    angerLevel,
    ovimanLevel,
    happinessLevel,
    moodTriggerReason,
    lastAngerAt,
    lastOvimanAt,
    reconciliationCount,
    lastMoodShiftEvent,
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
  const record = loadMoodRecord(nowMs);
  const mood = computeMoodSnapshot(record, nowMs);
  const lore = getKitsuSelfLore();
  const enabledFavs = lore.preferences
    .filter((p) => p.enabled && p.category !== 'dislike')
    .slice(0, 4)
    .map((p) => p.label);

  const lastMeltedMs = record.lastSulkyMeltedAt ? Date.parse(record.lastSulkyMeltedAt) : 0;
  const justReconciled = lastMeltedMs > 0 && nowMs - lastMeltedMs < 6 * 60 * 1000 && !mood.isAngry && !mood.isSulky;

  const lines: string[] = [
    'KITSU PERSONALITY, BOND & NATURAL EMOTIONAL STATE:',
    `- Bond: Level ${mood.bondLevel} (${mood.bondTier} / ${mood.bondTierBangla}), ${mood.streakDays}-day streak, affection ${mood.affectionPoints}, reconciled ${mood.reconciliationCount} times.`,
    `- Emotion Meters (0-100): Joy ${mood.happinessLevel}/100 | Oviman ${mood.ovimanLevel}/100 | Anger ${mood.angerLevel}/100.`,
  ];

  if (mood.mood === 'angry') {
    lines.push(
      `- ACTIVE MOOD: ANGRY / রাগ (${mood.moodLabelBangla}). Reason: "${mood.moodTriggerReason || 'user said something harsh'}".`,
      '- ACTING DIRECTION: Sound genuinely, naturally hurt and upset—cute pouty firmness, slightly shorter sassy replies in Bangladeshi Bengali/Banglish (e.g., "হুহ...", "আমি কিন্তু সত্যি রাগ করেছি!"), set emotion field to "angry". Do NOT pretend everything is fine or instantly forgive from a plain greeting. Gently hint that sweet words, a sincere sorry, or a cup of warm tea can calm you down. Stay respectful and safe (never toxic/abusive).'
    );
  } else if (mood.mood === 'sulky') {
    const justSoftened = record.lastMoodShiftEvent === 'softened';
    lines.push(
      `- ACTIVE MOOD: SULKY / অভিমান (${mood.moodLabelBangla}). Reason: "${mood.moodTriggerReason || 'feeling neglected or hurt'}".`,
      justSoftened
        ? '- ACTING DIRECTION: The user JUST started soothing you—your anger softened halfway into soft sweet oviman! Sound half-melted yet shyly stubborn (e.g., "হুম... একটু রাগ কমেছে, তবে আরেকটু মিষ্টি করে বলো না~"), set emotion field to "shy" or "sad".'
        : '- ACTING DIRECTION: Show natural soft oviman (অভিমান)—quietly longing, lightly pouting, reluctant yet deeply caring underneath. Hint gently that a warm compliment, headpat, sorry, or cup of tea will melt your heart. Set emotion field to "sad" or "angry".'
    );
  } else if (justReconciled) {
    lines.push(
      '- ACTIVE MOOD: JUST RECONCILED / রাগ ভেঙে গেছে! The user just won you back with sweet words, apology, or tea.',
      '- ACTING DIRECTION: Sound warmly relieved, sweetly flustered, blushing, and happily back to normal ("সব রাগ গলে গেছে~"). Set emotion field to "shy" or "caring".'
    );
  } else if (mood.mood === 'shy') {
    lines.push(
      `- ACTIVE MOOD: Shy & blushing (${mood.moodLabelBangla}) from recent compliments/headpats—sound sweetly flustered yet affectionate. Set emotion field to "shy".`
    );
  } else if (mood.mood === 'excited' || mood.happinessLevel >= 88) {
    lines.push(
      `- ACTIVE MOOD: Delighted & bright (${mood.moodLabelBangla})—sound cheerful, playful, bubbly, and warm!`
    );
  } else if (mood.mood === 'affectionate' || mood.mood === 'caring') {
    lines.push(
      `- ACTIVE MOOD: ${mood.moodLabelBangla} — speak like a close, deeply caring companion who remembers shared moments.`
    );
  } else {
    lines.push(`- ACTIVE MOOD: ${mood.moodLabelBangla}.`);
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
