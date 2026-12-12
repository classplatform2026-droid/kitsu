import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import {
  bumpMemoryRevision,
  computeMemoryHash,
  createMemory,
  createMemoryLink,
  getDb,
  getGeminiKeyPool,
  isMemoryScopeAllowed,
  recordMemoryAudit,
  recordMemoryEvent,
  searchMemoriesFts,
  updateMemory,
  upsertMemoryTopicCount,
} from '../../../database/db.ts';
import type {
  KitsuEmotion,
  MemoryCategory,
  MemoryItem,
  MemoryLayerType,
} from '../../types/kitsu.ts';
import { checkMemorySensitivity, redactSecrets } from './sensitiveFilter.ts';

export const PREFERENCE_SLOT_TITLES = new Set([
  'Likes: Food & Drink',
  'Likes: Media & Hobbies',
  'Likes: Colors & Style',
  'Likes & Favorites',
  'Dislikes & Avoid',
  'Reply Style',
  'Profile',
  'User Name',
]);

export interface ExtractedCandidate {
  title: string;
  content: string;
  category: MemoryCategory;
  memoryType: MemoryLayerType;
  importance: number;
  confidence: number;
  topic: string;
  tags: string;
  emotionalValence: string;
  expiresAt?: string | null;
  mergeSlot?: boolean;
  isDislike?: boolean;
  itemsToMerge?: string[];
}

function detectTopic(text: string): string {
  const lower = text.toLowerCase();
  if (/\b(?:react|typescript|code|bug|api|vite|electron|sqlite|app|project|build|feature)\b/.test(lower)) {
    return 'project';
  }
  if (
    /\b(?:bangla|bengali|banglish|english|language|font|voice|tts|prefer|like|love|hate|dislike|favorite|favourite|hobby|food|color|colour|music|song|movie|anime|game|pochondo|posondo|bhalo|valo|priyo|opochondo)\b/.test(
      lower
    ) ||
    /পছন্দ|অপছন্দ|ভালো লাগে|ভাল লাগে|প্রিয়|প্রিয়|রঙ|খাবার|গান/.test(text)
  ) {
    return 'preferences';
  }
  if (/\b(?:exam|job|interview|birthday|trip|meeting|deadline|family|friend)\b/.test(lower)) {
    return 'life-events';
  }
  if (/\b(?:happy|sad|stress|tired|anxious|excited|proud|lonely|worried|kosto|khushi)\b/.test(lower)) {
    return 'wellbeing';
  }
  return 'general';
}

function isMessageProcessed(messageId: string): boolean {
  const db = getDb();
  const row = db
    .prepare('SELECT id FROM memory_processing_queue WHERE message_id = ?')
    .get(messageId);
  return Boolean(row);
}

function recordQueueEntry(params: {
  conversationId: string;
  messageId: string;
  status: 'pending' | 'processed_local' | 'queued_ai' | 'processed_ai' | 'skipped' | 'failed';
  reason: string;
  payload?: Record<string, unknown>;
}): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO memory_processing_queue (
      id, conversation_id, message_id, status, reason, payload_json, created_at, processed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    params.conversationId,
    params.messageId,
    params.status,
    params.reason,
    JSON.stringify(params.payload || {}),
    now,
    params.status === 'queued_ai' || params.status === 'pending' ? null : now
  );
}

const FOOD_DRINK_RX =
  /\b(?:food|eat|eating|drink|drinking|biriyani|biryani|kacchi|tehari|khichuri|rice|bhorta|fish|ilish|chicken|beef|mutton|curry|pizza|burger|pasta|noodles|ramen|sushi|momos|fuchka|chotpoti|samosa|singara|tea|cha|coffee|iced coffee|latte|espresso|matcha|juice|lassi|milkshake|chocolate|ice cream|dessert|cake|sweet|mishti|spicy|jhal|sweet|sour|mango|fruit|breakfast|lunch|dinner|snack|khabar|khete|chaa|coffy|vegetarian|vegan|halal)\b/i;
const FOOD_BN_RX =
  /বিরিয়ানি|বিরিয়ানি|কাচ্চি|তেহারি|খিচুড়ি|ভর্তা|ইলিশ|মাছ|মাংস|চিকেন|মুরগি|গরু|পিৎজা|পিজ্জা|বার্গার|নুডলস|চা|কফি|মিষ্টি|দই|আইসক্রিম|চকলেট|ফুচকা|চটপটি|ঝাল|আম|ফল|খাবার|খেতে/;

const MEDIA_HOBBY_RX =
  /\b(?:music|song|songs|singer|band|playlist|lofi|lo-fi|rock|pop|jazz|classical|rap|hiphop|podcast|movie|movies|film|cinema|series|drama|natok|anime|manga|webtoon|k-drama|kdrama|game|games|gaming|valorant|minecraft|chess|football|cricket|badminton|sport|sports|hobby|hobbies|book|books|reading|novel|poem|drawing|sketch|painting|art|photography|photo|travel|traveling|travelling|coding|programming|guitar|piano|bicycle|cycling|gym|workout|gaan|chobi|cinema|boi|khela|ghurte)\b/i;
const MEDIA_BN_RX =
  /গান|সঙ্গীত|সিনেমা|মুভি|অ্যানিমে|নাটক|সিরিজ|গেম|খেলা|ফুটবল|ক্রিকেট|বই|উপন্যাস|কবিতা|আঁকা|ছবি|ফটোগ্রাফি|ঘুরতে|ভ্রমণ|কোডিং|গিটার|শখ/;

const COLOR_STYLE_RX =
  /\b(?:colou?r|colou?rs|rong|ronge|blue|electric blue|red|green|black|white|purple|violet|pink|yellow|orange|cyan|teal|navy|pastel|minimal|minimalist|dark mode|light mode|aesthetic|theme|outfit|hoodie|kurti|panjabi|saree)\b/i;
const COLOR_BN_RX =
  /রঙ|রং|নীল|লাল|সবুজ|কালো|সাদা|বেগুনি|গোলাপি|হলুদ|কমলা|ডার্ক মোড|থিম/;

const REPLY_STYLE_RX =
  /\b(?:reply|respond|answer|talk|speak|explain|call me|bangla|bengali|banglish|english|short|concise|brief|detailed|bullet|tone|casual|formal|friendly|emoji|kotha bolo|reply dio)\b/i;
const REPLY_BN_RX = /বাংলায়|বাংলায়|বাংলিশ|ইংরেজি|ছোট করে|সংক্ষেপে|বিস্তারিত|উত্তর/;

function splitPreferenceItems(raw: string): string[] {
  let cleaned = raw
    .replace(/^(?:that|actually|basically|really|very|much|so|oneek|onek|khub|beshi|ektu|jodi|holo|hocche|hoilo|হলো|হচ্ছে|খুব|অনেক|বেশি)\s+/i, '')
    .replace(/\s+(?:khub|onek|beshi|a lot|so much|very much|too much|now|anymore|any more|at all|ekhon|everyday|every day|always|please|bro|bhai|kitsu|এখন|রে|ভাই|প্লিজ)\s*$/i, '')
    .replace(/[.!?।]+$/g, '')
    .trim();

  // Protect URLs/numbers, split natural lists ("a, b and c", "a ar b", "a এবং b", "a ও b")
  cleaned = cleaned
    .replace(/\s+(?:and|&|ar|aar|ebong|এবং|আর|ও)\s+/gi, ', ')
    .replace(/\s*\/\s*/g, ', ');

  const rawParts = cleaned
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length >= 2 && p.length <= 75);

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const part of rawParts) {
    const cleanPart = part
      .replace(/^(?:also|too|eating|drinking|to eat|to drink|watching|playing|listening to)\s+/i, (m) => {
        // Keep activity Gerunds like "watching anime" only if informative; drop bare "to "
        return m.toLowerCase().startsWith('to ') ? '' : m;
      })
      .trim();
    if (!cleanPart || /^(?:it|this|that|something|anything|everything|you|kitsu|eta|ota|seta|এটা|ওটা|সেটা)$/i.test(cleanPart)) {
      continue;
    }
    const key = cleanPart.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(cleanPart);
    }
  }
  return unique.slice(0, 6);
}

export function classifyPreferenceSlot(text: string, isDislike = false): {
  title: string;
  tags: string;
} {
  if (isDislike) {
    return { title: 'Dislikes & Avoid', tags: 'preference,dislike' };
  }
  if (REPLY_STYLE_RX.test(text) || REPLY_BN_RX.test(text)) {
    return { title: 'Reply Style', tags: 'preference,style,communication' };
  }
  if (COLOR_STYLE_RX.test(text) || COLOR_BN_RX.test(text)) {
    return { title: 'Likes: Colors & Style', tags: 'preference,like,color' };
  }
  if (FOOD_DRINK_RX.test(text) || FOOD_BN_RX.test(text)) {
    return { title: 'Likes: Food & Drink', tags: 'preference,like,food' };
  }
  if (MEDIA_HOBBY_RX.test(text) || MEDIA_BN_RX.test(text)) {
    return { title: 'Likes: Media & Hobbies', tags: 'preference,like,media,hobby' };
  }
  return { title: 'Likes & Favorites', tags: 'preference,like' };
}

export function mergeCommaList(
  existingContent: string,
  incomingItems: string[],
  maxItems = 12,
  maxChars = 240
): string {
  const existingParts = existingContent
    .replace(/^(?:Preference|Likes?|Dislikes?|Avoid|Favorites?|Style):\s*/i, '')
    .split(/[;,]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const byKey = new Map<string, string>();
  for (const item of existingParts) {
    byKey.set(item.toLowerCase(), item);
  }
  for (const item of incomingItems) {
    const clean = item.replace(/\s+/g, ' ').trim().slice(0, 75);
    if (!clean) continue;
    const key = clean.toLowerCase();
    // Replace older matching prefix (e.g. "From: Dhaka" -> "From: Chittagong") or identical entry
    const prefixMatch = /^(from|role|allergic to):\s*/i.exec(clean);
    if (prefixMatch) {
      const prefixKey = `${prefixMatch[1].toLowerCase()}:`;
      for (const existingKey of Array.from(byKey.keys())) {
        if (existingKey.startsWith(prefixKey)) {
          byKey.delete(existingKey);
        }
      }
    }
    byKey.delete(key);
    byKey.set(key, clean);
  }

  let items = Array.from(byKey.values());
  if (items.length > maxItems) {
    items = items.slice(items.length - maxItems);
  }
  let joined = items.join(', ');
  while (joined.length > maxChars && items.length > 1) {
    items.shift();
    joined = items.join(', ');
  }
  return joined.slice(0, maxChars);
}

function removeItemsFromString(existingContent: string, itemsToRemove: string[]): string | null {
  if (itemsToRemove.length === 0) return null;
  const needles = itemsToRemove.map((i) => i.toLowerCase().trim()).filter((i) => i.length >= 2);
  if (needles.length === 0) return null;

  const parts = existingContent
    .replace(/^(?:Preference|Likes?|Dislikes?|Avoid|Favorites?|Style):\s*/i, '')
    .split(/[;,]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const filtered = parts.filter((part) => {
    const lp = part.toLowerCase();
    return !needles.some((n) => lp === n || (n.length >= 4 && (lp.includes(n) || n.includes(lp))));
  });

  if (filtered.length === parts.length) return null;
  return filtered.join(', ');
}

function isLikelyQuestionOrCommand(clause: string): boolean {
  const c = clause.trim();
  if (!c || c.endsWith('?')) return true;
  if (/^(?:what|which|who|where|when|why|how|do\s+you|did\s+you|have\s+you|are\s+you|can\s+you|could\s+you|would\s+you|will\s+you|tell\s+me|suggest|recommend|ki\s+|kemon\s+|keno\s+|tumi\s+ki\b|কি\s+|কী\s+|কেমন\s+|তুমি\s+কি\b)/i.test(c)) {
    return true;
  }
  if (/^please\s+(?!always\s+reply|remember|don't\s+forget)/i.test(c)) {
    return true;
  }
  if (/^(?:i(?:'d|\s+would)\s+like\s+(?:you\s+to|to\s+(?:know|ask|check|fix|create|build|make|see|help|run|open)))/i.test(c)) {
    return true;
  }
  return false;
}

/**
 * Deterministic local rule-based extractor (0 AI tokens).
 * Captures English, Bangla, and Banglish likes, dislikes, favorites, hobbies, reply style, and profile facts.
 */
export function extractDeterministicCandidates(
  userText: string,
  detectedEmotion: KitsuEmotion
): {
  candidates: ExtractedCandidate[];
  needsAiBatch: boolean;
  isEpisodicMoment: boolean;
} {
  const text = userText.trim();
  const candidates: ExtractedCandidate[] = [];
  const topic = detectTopic(text);
  let isEpisodicMoment = false;

  // Split into sentence/clause units (preserving '?' on questions so question-guard detects them!)
  const clauses = text
    .split(/(?<=[?])\s+|(?:[.!\n।]+|;\s*)/)
    .map((s) => s.trim())
    .filter(Boolean);

  // 1. Explicit "remember" / standing instruction (skip questions!)
  for (const clause of clauses) {
    if (isLikelyQuestionOrCommand(clause)) continue;
    if (/^(?:remember\s+(?:when|how|why|what|if|whether))\b/i.test(clause)) continue;
    const rememberMatch =
      /(?:please\s+)?(?:remember\s+(?:that\s+)?|don't\s+forget\s+(?:that\s+)?|mone\s+rakh(?:o|ish|be)\s+(?:je\s+)?|মনে\s+রাখ(?:বে|ো|িস)\s*(?:যে\s+)?)(.{5,200})/i.exec(
        clause
      );
    if (rememberMatch) {
      const noteBody = rememberMatch[1].trim();
      const isNameOnly =
        /^(?:my\s+name\s+is|call\s+me|amar\s+nam|আমার\s+নাম)\s+[A-Za-z\u0980-\u09FF][A-Za-z\u0980-\u09FF\s.-]{1,35}$/i.test(
          noteBody
        );
      if (isNameOnly) continue;
      const isStyle = REPLY_STYLE_RX.test(noteBody) || REPLY_BN_RX.test(noteBody);
      candidates.push({
        title: isStyle ? 'Reply Style' : 'Remembered Note',
        content: noteBody,
        category: isStyle ? 'important_instructions' : 'user_approved',
        memoryType: 'long_term',
        importance: 8,
        confidence: 0.95,
        topic: isStyle ? 'preferences' : topic,
        tags: `explicit,${topic}`,
        emotionalValence: detectedEmotion,
      });
    }
  }

  // 2. Identity / Name / Profile (clause-bounded so questions/adjacent dislikes aren't polluted)
  for (const clause of clauses) {
    if (isLikelyQuestionOrCommand(clause)) continue;
    const nameMatch =
      /(?:my\s+name\s+is|call\s+me|i\s+am\s+called|amar\s+nam|আমার\s+নাম)\s+([A-Za-z\u0980-\u09FF][A-Za-z\u0980-\u09FF\s.-]{1,35})/i.exec(
        clause
      );
    if (nameMatch) {
      const cleanName = nameMatch[1].replace(/[,.!?।].*$/, '').trim();
      if (cleanName.length >= 2 && !candidates.some((c) => c.title === 'User Name')) {
        candidates.push({
          title: 'User Name',
          content: cleanName,
          category: 'user_preferences',
          memoryType: 'personal',
          importance: 9,
          confidence: 0.96,
          topic: 'profile',
          tags: 'name,identity',
          emotionalValence: 'neutral',
        });
      }
    }

    const profilePatterns: Array<{ rx: RegExp; prefix: string }> = [
      { rx: /\bami\s+([A-Za-z][A-Za-z\s-]{2,35}?)(?:-?(?:te|e|y))\s+thaki\b/i, prefix: 'From' },
      { rx: /(?:i\s+live\s+in|i'm\s+from|i\s+am\s+from|ami\s+(?:thaki|stay\s+kori))\s+([A-Za-z\u0980-\u09FF\s-]{2,45})/i, prefix: 'From' },
      { rx: /(?:আমি\s+)([ঀ-৿A-Za-z\s-]{2,35})(?:য়|য়|তে|এ)\s+থাকি/, prefix: 'From' },
      { rx: /(?:i'm|i\s+am)\s+(?:a|an)\s+(vegetarian|vegan|student|developer|engineer|designer|doctor|teacher|freelancer|[a-z]+\s+student|[a-z]+\s+developer)\b/i, prefix: 'Role' },
      { rx: /(?:i(?:'m|\s+am)\s+allergic\s+to|amar\s+allergy\s+ache)\s+([^,.!?।\n]{2,60})/i, prefix: 'Allergic to' },
    ];
    for (const pat of profilePatterns) {
      const m = pat.rx.exec(clause);
      if (m?.[1]) {
        const val = m[1]
          .replace(/\s+(?:and|but|kintu|ar)\b.*$/i, '')
          .trim()
          .replace(/[,.!?।]+$/, '');
        if (val.length >= 2) {
          candidates.push({
            title: 'Profile',
            content: `${pat.prefix}: ${val}`,
            category: 'user_preferences',
            memoryType: 'personal',
            importance: 8,
            confidence: 0.9,
            topic: 'profile',
            tags: 'profile,identity',
            emotionalValence: 'neutral',
            mergeSlot: true,
            itemsToMerge: [`${pat.prefix}: ${val}`],
          });
        }
      }
    }
  }

  // 3. Multilingual Likes, Favorites, Hobbies, Dislikes, and Style (sub-clause by sub-clause)
  const addPreferenceBucket = (rawValue: string, isDislike: boolean, forcedTitle?: string) => {
    const items = splitPreferenceItems(rawValue);
    if (items.length === 0) return;

    // Group items by slot so "coffee and coding" splits cleanly into Food & Drink vs Media & Hobbies
    const slotGroups = new Map<string, { tags: string; items: string[] }>();
    for (const item of items) {
      const slot = forcedTitle
        ? { title: forcedTitle, tags: isDislike ? 'preference,dislike' : 'preference,like' }
        : classifyPreferenceSlot(item, isDislike);
      const group = slotGroups.get(slot.title) ?? { tags: slot.tags, items: [] };
      group.items.push(item);
      slotGroups.set(slot.title, group);
    }

    for (const [slotTitle, group] of slotGroups.entries()) {
      const existing = candidates.find(
        (c) => c.title === slotTitle && Boolean(c.isDislike) === isDislike
      );
      if (existing?.itemsToMerge) {
        existing.itemsToMerge.push(...group.items);
        existing.content = existing.itemsToMerge.join(', ');
      } else {
        candidates.push({
          title: slotTitle,
          content: group.items.join(', '),
          category: 'user_preferences',
          memoryType: 'personal',
          importance: slotTitle === 'Reply Style' ? 8 : 7,
          confidence: 0.9,
          topic: 'preferences',
          tags: group.tags,
          emotionalValence: 'neutral',
          mergeSlot: true,
          isDislike,
          itemsToMerge: [...group.items],
        });
      }
    }
  };

  for (const rawClause of clauses) {
    if (isLikelyQuestionOrCommand(rawClause)) continue;

    // Split contrast & multi-subject boundaries so "I love pizza, but I hate coffee" captures BOTH
    const subClauses = rawClause
      .split(
        /,\s*(?:but|though|however|yet|whereas|while|kintu|কিন্তু)\s+|\s+(?:but|kintu|কিন্তু)\s+|(?:,\s*|\s+)(?:and|ar|ebong|এবং)\s+(?=(?:i\s|i'm\s|ami\s|amar\s|আমি\s|আমার\s))/i
      )
      .map((s) => s.trim())
      .filter(Boolean);

    for (const subClause of subClauses) {
      if (isLikelyQuestionOrCommand(subClause)) continue;

      // --- DISLIKES (check BEFORE likes so "don't like" / "pochondo na" isn't matched as like!) ---
      const dislikePatterns: RegExp[] = [
        // English dislikes
        /\bi\s+(?:really\s+|kind of\s+|totally\s+)?(?:hate|dislike|detest|despise|can't\s+stand|cannot\s+stand|don't\s+like|do\s+not\s+like|never\s+(?:eat|drink|watch|listen\s+to)|am\s+not\s+a\s+fan\s+of|not\s+into)\s+([^.!?\n।]{2,120})/i,
        // Banglish: amar X (ekdom) pochondo na / bhalo lage na / opochondo
        /\bamar\s+(?:kache\s+)?([^.!?\n।]{2,90}?)\s+(?:ekdomi?|ekdom|temon|beshi)?\s*(?:pochondo\s*na|posondo\s*na|posondho\s*na|bhalo\s*lage\s*na|valo\s*lage\s*na|bhalolage\s*na|valolage\s*na|opochondo|oposondo)\b/i,
        /\bamar\s+(?:opochondo|oposondo)\s+(?:holo|hocche|hoilo)?\s*([^.!?\n।]{2,100})/i,
        // Banglish: ami X pochondo kori na / khai na / dekhi na / shuni na
        /\bami\s+([^.!?\n।]{2,90}?)\s+(?:ekdomi?|ekdom)?\s*(?:pochondo\s*kori\s*na|posondo\s*kori\s*na|bhalobashi\s*na|valobasi\s*na|khai\s*na|khete\s*pochondo\s*kori\s*na|opochondo\s*kori)\b/i,
        // Bangla: আমার X পছন্দ না / ভালো লাগে না / অপছন্দ
        /আমার\s+(.{2,80}?)\s+(?:একদমই?|তেমন)?\s*(?:পছন্দ\s*নয়|পছন্দ\s*না|ভালো\s*লাগে\s*না|ভাল\s*লাগে\s*না|ভালোলাগে\s*না|অপছন্দ)/,
        // Bangla: আমি X পছন্দ করি না / খাই না / অপছন্দ করি / ঘৃণা করি
        /আমি\s+(.{2,80}?)\s+(?:একদমই?)?\s*(?:পছন্দ\s*করি\s*না|ভালোবাসি\s*না|ভালবাসি\s*না|খাই\s*না|অপছন্দ\s*করি|ঘৃণা\s*করি)/,
      ];

      let remainingClause = subClause;
      for (const rx of dislikePatterns) {
        const m = rx.exec(remainingClause);
        if (m?.[1]) {
          addPreferenceBucket(m[1], true);
          // Strip only the matched dislike span so remaining likes in the same clause aren't lost
          remainingClause = remainingClause.replace(m[0], ' ').trim();
          break;
        }
      }

      if (!remainingClause) continue;

      // --- COMMUNICATION / REPLY STYLE PREFERENCES ---
      const styleMatch =
        /(?:please\s+always\s+reply|reply\s+in|respond\s+in|talk\s+(?:to\s+me\s+)?in|ami\s+(?:chai|cahi)\s+(?:tumi|reply)|bangla(?:y|te)?\s+(?:reply|kotha)\s+bol(?:o|be)|banglish\s+e\s+(?:reply|kotha)|বাংলা(?:য়|য়|তে)\s*(?:কথা|রিপ্লাই|উত্তর)|সংক্ষেপে\s*উত্তর)\s*([^.!?\n।]{0,100})/i.exec(
          remainingClause
        );
      if (styleMatch) {
        addPreferenceBucket(remainingClause, false, 'Reply Style');
      }

      // --- LIKES / FAVORITES / HOBBIES ---
      const likePatterns: RegExp[] = [
        // "my favorite food is X" / "my fav color is X"
        /\bmy\s+(?:all[- ]time\s+)?favou?rite\s+(?:[a-z]+\s+){0,2}(?:is|are)\s+([^.!?\n।]{2,120})/i,
        /\bmy\s+hobb(?:y|ies)\s+(?:is|are)\s+([^.!?\n।]{2,120})/i,
        // "i really love/like/prefer/enjoy X" (exclude "like a/this/that/to do..." verbs when trivial)
        /\bi\s+(?:really\s+|also\s+|always\s+|usually\s+|kinda\s+)?(?:prefer|love|enjoy|adore|like)\s+(?!this\b|that\b|how\b|what\b|when\b|it\b|you\b|doing\s+this\b)([^.!?\n।]{2,120})/i,
        /\bi(?:'m|\s+am)\s+(?:a\s+big\s+fan\s+of|really\s+into|into|fond\s+of|crazy\s+about)\s+([^.!?\n।]{2,120})/i,
        // Banglish: "amar favorite/priyo [category] holo X" or "amar X khub bhalo lage / pochondo"
        /\bamar\s+(?:priyo|prio|favou?rite|pochonder|posonder)\s+(?:khabar|food|drink|rong|colou?r|gaan|song|music|movie|cinema|anime|game|boi|book|hobby|subject|animal|season|jaga|place)?\s*(?:holo|hocche|hoilo|hochhe|is|are)?\s*[:=-]?\s*([^.!?\n।]{2,110})/i,
        /\bamar\s+(?:kache\s+)?([^.!?\n।]{2,90}?)\s+(?:khub|onek|beshi|ektu|boro|sobcheye\s+beshi)?\s*(?:pochondo|posondo|posondho|bhalo\s*lage|valo\s*lage|bhalolage|valolage|priyo|favorite|favourite)\b/i,
        // Banglish: "ami X khub pochondo kori / bhalobashi / khete/dekhte/shunte bhalobashi"
        /\bami\s+([^.!?\n।]{2,95}?)\s+(?:khub|onek|beshi|always)?\s*(?:pochondo\s*kori|posondo\s*kori|bhalobashi|valobashi|khete\s+(?:bhalobashi|valobashi|pochondo\s*kori|posondo\s*kori)|dekhte\s+(?:bhalobashi|pochondo\s*kori|posondo\s*kori)|shunte\s+(?:bhalobashi|pochondo\s*kori|posondo\s*kori))\b/i,
        // Bangla: "আমার প্রিয় [শ্রেণি] হলো X" / "আমার X খুব পছন্দ / ভালো লাগে"
        /আমার\s+(?:সবচেয়ে\s+)?(?:প্রিয়|প্রিয়|পছন্দের|ফেভারিট)\s*(?:খাবার|পানীয়|রঙ|রং|গান|সিনেমা|মুভি|অ্যানিমে|বই|গেম|খেলা|শখ|জায়গা)?\s*(?:হলো|হল|হচ্ছে)?\s*[:=-]?\s*(.{2,95})/,
        /আমার\s+(.{2,80}?)\s+(?:খুব|অনেক|বেশ|খুবই|সবচেয়ে\s+বেশি)?\s*(?:পছন্দ|পছন্দের|ভালো\s*লাগে|ভাল\s*লাগে|ভালোলাগে|প্রিয়|প্রিয়)/,
        // Bangla: "আমি X পছন্দ করি / ভালোবাসি / খেতে ভালো লাগে"
        /আমি\s+(.{2,80}?)\s+(?:খুব|অনেক)?\s*(?:পছন্দ\s*করি|ভালোবাসি|ভালবাসি|খেতে\s*(?:পছন্দ\s*করি|ভালোবাসি)|দেখতে\s*(?:পছন্দ\s*করি|ভালোবাসি)|শুনতে\s*(?:পছন্দ\s*করি|ভালোবাসি))/,
      ];

      for (const rx of likePatterns) {
        const m = rx.exec(remainingClause);
        if (m?.[1]) {
          const val = m[1].trim();
          if (!/^to\s+(?:ask|check|know|tell|create|delete|run|open|close|help)\b/i.test(val)) {
            addPreferenceBucket(val, false);
            break;
          }
        }
      }
    }
  }

  // 4. Ongoing Project / Work
  const projMatch =
    /(?:i(?:'m|\s+am)\s+(?:building|working\s+on|developing|studying|preparing\s+for)|my\s+project\s+is|ami\s+(?:kaj\s+kortesi|banacchi))\s+([^.!?\n।]{5,180})/i.exec(
      text
    );
  if (projMatch) {
    candidates.push({
      title: 'Active Project',
      content: projMatch[1].trim().slice(0, 160),
      category: 'ongoing_projects',
      memoryType: 'long_term',
      importance: 8,
      confidence: 0.9,
      topic: 'project',
      tags: 'project,ongoing',
      emotionalValence: 'neutral',
    });
  }

  // 5. Significant Episodic / Emotional Moment
  const eventMatch =
    /(?:today\s+i|yesterday\s+i|tomorrow\s+i|my\s+(?:exam|interview|birthday|graduation|trip)|ajke\s+amar|আজকে\s+আমার)\s+([^.!?\n।]{4,180})/i.exec(
      text
    );
  if (eventMatch) {
    isEpisodicMoment = true;
    const isEmotional = ['sad', 'excited', 'caring', 'angry', 'shy'].includes(detectedEmotion);
    candidates.push({
      title: isEmotional ? 'Emotional Moment' : 'Notable Event',
      content: `${new Date().toISOString().slice(0, 10)}: ${eventMatch[0].trim()}`,
      category: 'conversation_facts',
      memoryType: isEmotional ? 'emotional' : 'episodic',
      importance: 6,
      confidence: 0.8,
      topic: 'life-events',
      tags: isEmotional ? `emotional,${detectedEmotion}` : 'episodic,event',
      emotionalValence: detectedEmotion,
    });
  }

  // Only queue ambiguous, information-dense personal statements for optional batch AI extraction
  const wordCount = text.split(/\s+/).length;
  const needsAiBatch =
    candidates.length === 0 &&
    wordCount >= 18 &&
    !/^(?:how|what|why|when|where|can you|explain|write|fix|debug)\b/i.test(text);

  return { candidates, needsAiBatch, isEpisodicMoment };
}

function reconcileOppositeSlots(items: string[], addedToDislikes: boolean): void {
  const db = getDb();
  if (items.length === 0) return;
  const nowIso = new Date().toISOString();

  if (addedToDislikes) {
    const likeRows = db
      .prepare(
        `SELECT id, content, topic FROM memories
         WHERE memory_type = 'personal' AND category = 'user_preferences'
           AND title != 'Dislikes & Avoid' AND is_archived = 0`
      )
      .all() as Array<{ id: string; content: string; topic: string }>;

    for (const row of likeRows) {
      const cleaned = removeItemsFromString(row.content, items);
      if (cleaned !== null) {
        if (cleaned.length === 0) {
          db.prepare('UPDATE memories SET is_archived = 1, updated_at = ? WHERE id = ?').run(
            nowIso,
            row.id
          );
          db.prepare('DELETE FROM memories_fts WHERE memory_id = ?').run(row.id);
          upsertMemoryTopicCount(db, row.topic || 'preferences', nowIso);
          bumpMemoryRevision();
        } else {
          updateMemory(row.id, { content: cleaned });
        }
      }
    }
  } else {
    const dislikeRow = db
      .prepare(
        `SELECT id, content, topic FROM memories
         WHERE title = 'Dislikes & Avoid' AND memory_type = 'personal' AND is_archived = 0 LIMIT 1`
      )
      .get() as { id: string; content: string; topic: string } | undefined;

    if (dislikeRow) {
      const cleaned = removeItemsFromString(dislikeRow.content, items);
      if (cleaned !== null) {
        if (cleaned.length === 0) {
          db.prepare('UPDATE memories SET is_archived = 1, updated_at = ? WHERE id = ?').run(
            nowIso,
            dislikeRow.id
          );
          db.prepare('DELETE FROM memories_fts WHERE memory_id = ?').run(dislikeRow.id);
          upsertMemoryTopicCount(db, dislikeRow.topic || 'preferences', nowIso);
          bumpMemoryRevision();
        } else {
          updateMemory(dislikeRow.id, { content: cleaned });
        }
      }
    }
  }
}

export function saveOrMergeCandidate(
  candidate: ExtractedCandidate,
  conversationId: string
): { action: 'saved' | 'updated' | 'conflict' | 'blocked_secret' | 'blocked_scope'; memory?: MemoryItem } {
  // Privacy & Secret Check
  const sens = checkMemorySensitivity(`${candidate.title} ${candidate.content}`);
  if (sens.hasSecret) {
    recordMemoryAudit({
      operation: 'privacy_block',
      details: { reason: sens.secretReason, scope: candidate.memoryType },
    });
    return { action: 'blocked_secret' };
  }

  const scopePerm = isMemoryScopeAllowed(candidate.memoryType);
  if (!scopePerm.allowed) {
    return { action: 'blocked_scope' };
  }

  let consentStatus: 'approved' | 'pending' = scopePerm.requiresConfirmation ? 'pending' : 'approved';
  let isSensitive = false;
  if (sens.hasSensitivePii) {
    const piiPerm = isMemoryScopeAllowed('sensitive_pii');
    if (!piiPerm.allowed && !piiPerm.requiresConfirmation) {
      recordMemoryAudit({
        operation: 'privacy_block',
        details: { reason: sens.piiReason, scope: 'sensitive_pii' },
      });
      return { action: 'blocked_scope' };
    }
    isSensitive = true;
    if (piiPerm.requiresConfirmation || !piiPerm.allowed) {
      consentStatus = 'pending';
    }
  }

  const db = getDb();

  // Merge in-place into canonical preference/profile slots so prompt token footprint stays tiny
  if (candidate.mergeSlot || PREFERENCE_SLOT_TITLES.has(candidate.title)) {
    const existingSlot = db
      .prepare(
        `SELECT id, content, tags, confidence, importance
         FROM memories
         WHERE title = ? AND memory_type = ? AND is_archived = 0
         ORDER BY updated_at DESC LIMIT 1`
      )
      .get(candidate.title, candidate.memoryType) as
      | { id: string; content: string; tags: string; confidence: number; importance: number }
      | undefined;

    if (candidate.itemsToMerge && candidate.itemsToMerge.length > 0 && consentStatus === 'approved') {
      reconcileOppositeSlots(candidate.itemsToMerge, Boolean(candidate.isDislike));
    }

    if (existingSlot && candidate.title !== 'User Name') {
      const incomingParts = candidate.itemsToMerge?.length
        ? candidate.itemsToMerge
        : splitPreferenceItems(candidate.content);
      const mergedContent =
        incomingParts.length > 0
          ? mergeCommaList(existingSlot.content, incomingParts)
          : candidate.content;
      const mergedTags = Array.from(
        new Set(
          [...(existingSlot.tags || '').split(','), ...(candidate.tags || '').split(',')]
            .map((t) => t.trim())
            .filter(Boolean)
        )
      ).join(',');

      const updated = updateMemory(existingSlot.id, {
        content: mergedContent,
        confidence: Math.min(1, Math.max(existingSlot.confidence || 0.85, candidate.confidence) + 0.03),
        importance: Math.max(existingSlot.importance || 6, candidate.importance),
        tags: mergedTags || candidate.tags,
      });
      return { action: 'updated', memory: updated ?? undefined };
    }
  }

  // Exact Duplicate Check
  const hash = computeMemoryHash(candidate.title, candidate.content);
  const exactDup = db
    .prepare('SELECT id FROM memories WHERE content_hash = ? AND is_archived = 0 LIMIT 1')
    .get(hash) as { id: string } | undefined;
  if (exactDup) {
    const updated = updateMemory(exactDup.id, {
      confidence: Math.min(1, candidate.confidence + 0.05),
      importance: candidate.importance,
    });
    return { action: 'updated', memory: updated ?? undefined };
  }

  // Contradiction check on User Name change
  const sameTitle = db
    .prepare(
      'SELECT id, content, memory_type FROM memories WHERE title = ? AND memory_type = ? AND is_archived = 0 LIMIT 1'
    )
    .get(candidate.title, candidate.memoryType) as
    | { id: string; content: string; memory_type: string }
    | undefined;

  if (sameTitle && candidate.title === 'User Name' && sameTitle.content !== candidate.content) {
    const updated = updateMemory(sameTitle.id, {
      content: candidate.content,
      confidence: candidate.confidence,
      importance: candidate.importance,
    });
    recordMemoryAudit({
      operation: 'conflict',
      details: { existingId: sameTitle.id, updatedTo: candidate.content, title: candidate.title },
    });
    return { action: 'updated', memory: updated ?? undefined };
  }

  // Create new memory and link to top FTS related memory if relevant
  const created = createMemory({
    category: candidate.category,
    memory_type: candidate.memoryType,
    title: candidate.title,
    content: candidate.content,
    tags: candidate.tags,
    importance: candidate.importance,
    confidence: candidate.confidence,
    topic: candidate.topic,
    emotional_valence: candidate.emotionalValence,
    is_sensitive: isSensitive,
    consent_status: consentStatus,
    expires_at: candidate.expiresAt ?? null,
    sourceConversationId: conversationId,
  });

  const related = searchMemoriesFts(candidate.content, 3).filter((r) => r.id !== created.id);
  for (const rel of related.slice(0, 2)) {
    createMemoryLink({
      sourceMemoryId: created.id,
      targetMemoryId: rel.id,
      relationType: 'related_to',
      strength: 0.72,
    });
  }

  return { action: 'saved', memory: created };
}

/**
 * Ingests an AI-suggested memory (piggybacked inline on chat response at zero extra API calls)
 * into compact typed slots when auto-save is enabled.
 */
export function ingestAiSuggestedMemory(params: {
  suggested: { title: string; category: MemoryCategory; content: string };
  conversationId: string;
}): { saved: boolean; item?: MemoryItem } {
  const { suggested, conversationId } = params;
  const cleanTitle = redactSecrets(suggested.title).trim().slice(0, 80);
  const cleanContent = redactSecrets(suggested.content).trim().slice(0, 220);
  if (!cleanTitle || !cleanContent) return { saved: false };

  const sens = checkMemorySensitivity(`${cleanTitle} ${cleanContent}`);
  if (sens.hasSecret || sens.hasSensitivePii) {
    return { saved: false };
  }

  const isPref = suggested.category === 'user_preferences';
  const isDislike = /\b(?:dislike|hate|avoid|don't like|allergic|opochondo|পছন্দ না|অপছন্দ)\b/i.test(
    `${cleanTitle} ${cleanContent}`
  );
  const slotInfo = isPref
    ? classifyPreferenceSlot(`${cleanTitle} ${cleanContent}`, isDislike)
    : null;

  const candidate: ExtractedCandidate = slotInfo
    ? {
        title: slotInfo.title,
        content: cleanContent,
        category: 'user_preferences',
        memoryType: 'personal',
        importance: slotInfo.title === 'Reply Style' ? 8 : 7,
        confidence: 0.88,
        topic: 'preferences',
        tags: `${slotInfo.tags},ai-inline`,
        emotionalValence: 'neutral',
        mergeSlot: true,
        isDislike,
        itemsToMerge: splitPreferenceItems(
          cleanContent.replace(/^(?:User\s+(?:likes?|prefers?|dislikes?|loves?|hates?)|Preference|Likes?|Dislikes?)\s*[:-]?\s*/i, '')
        ),
      }
    : {
        title: cleanTitle,
        content: cleanContent,
        category: suggested.category,
        memoryType:
          suggested.category === 'important_instructions' || suggested.category === 'ongoing_projects'
            ? 'long_term'
            : 'long_term',
        importance: suggested.category === 'important_instructions' ? 8 : 7,
        confidence: 0.85,
        topic: detectTopic(`${cleanTitle} ${cleanContent}`),
        tags: 'ai-inline',
        emotionalValence: 'neutral',
      };

  const res = saveOrMergeCandidate(candidate, conversationId);
  return {
    saved: res.action === 'saved' || res.action === 'updated',
    item: res.memory,
  };
}

/**
 * Updates rolling Working Memory for the current conversation (0 AI tokens).
 */
function upsertWorkingMemory(params: {
  conversationId: string;
  intent: string;
  taskStatus: string;
  userMessage: string;
}): void {
  const scopePerm = isMemoryScopeAllowed('working');
  if (!scopePerm.allowed) return;

  const sens = checkMemorySensitivity(params.userMessage);
  if (sens.hasSecret) return;

  const db = getDb();
  const existing = db
    .prepare(
      "SELECT id FROM memories WHERE memory_type = 'working' AND source_conversation_id = ? AND is_archived = 0 LIMIT 1"
    )
    .get(params.conversationId) as { id: string } | undefined;

  const safeSnippet = redactSecrets(params.userMessage).replace(/\s+/g, ' ').trim().slice(0, 100);
  const content = `${params.intent || 'chat'} | ${safeSnippet}`;
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  if (existing) {
    updateMemory(existing.id, {
      content,
      importance: 4,
    });
    db.prepare('UPDATE memories SET expires_at = ? WHERE id = ?').run(expiresAt, existing.id);
  } else {
    createMemory({
      category: 'conversation_facts',
      memory_type: 'working',
      title: 'Current Focus',
      content,
      tags: 'working,context',
      importance: 4,
      confidence: 0.85,
      topic: detectTopic(params.userMessage),
      expires_at: expiresAt,
      sourceConversationId: params.conversationId,
    });
  }
}

/**
 * Token-Saving Memory Pipeline (Deterministic Local First + Inline AI Preference Merge).
 */
export function runLocalMemoryPipeline(params: {
  conversationId: string;
  userMessageId: string;
  userMessage: string;
  assistantEmotion: KitsuEmotion;
  assistantIntent: string;
  assistantTaskStatus: string;
  memoryEnabled: boolean;
  autoSaveSuggested?: boolean;
  assistantSuggestedMemory?: {
    title: string;
    category: MemoryCategory;
    content: string;
  } | null;
}): {
  savedCount: number;
  queuedForAi: boolean;
  skippedReason?: string;
} {
  if (!params.memoryEnabled) {
    return { savedCount: 0, queuedForAi: false, skippedReason: 'memory_disabled' };
  }
  if (isMessageProcessed(params.userMessageId)) {
    return { savedCount: 0, queuedForAi: false, skippedReason: 'already_processed' };
  }

  const sens = checkMemorySensitivity(params.userMessage);
  if (sens.hasSecret) {
    recordQueueEntry({
      conversationId: params.conversationId,
      messageId: params.userMessageId,
      status: 'skipped',
      reason: `Blocked secret: ${sens.secretReason}`,
    });
    recordMemoryAudit({
      operation: 'privacy_block',
      details: { reason: sens.secretReason, stage: 'pipeline_ingress' },
    });
    return { savedCount: 0, queuedForAi: false, skippedReason: 'secret_blocked' };
  }

  // Update rolling working memory locally
  upsertWorkingMemory({
    conversationId: params.conversationId,
    intent: params.assistantIntent,
    taskStatus: params.assistantTaskStatus,
    userMessage: params.userMessage,
  });

  const { candidates, needsAiBatch, isEpisodicMoment } = extractDeterministicCandidates(
    params.userMessage,
    params.assistantEmotion
  );

  let savedCount = 0;
  for (const c of candidates) {
    const res = saveOrMergeCandidate(c, params.conversationId);
    if (res.action === 'saved' || res.action === 'updated') {
      savedCount += 1;
    }
  }

  // Also absorb AI inline suggested_memory (0 extra API calls) when auto-save is enabled and it adds new info
  if (params.autoSaveSuggested && params.assistantSuggestedMemory) {
    const sug = params.assistantSuggestedMemory;
    const isPref = sug.category === 'user_preferences';
    const sugIsDislike = /\b(?:dislike|hate|avoid|don't like|allergic|opochondo|পছন্দ না|অপছন্দ)\b/i.test(
      `${sug.title} ${sug.content}`
    );
    const sugSlotTitle = isPref
      ? classifyPreferenceSlot(`${sug.title} ${sug.content}`, sugIsDislike).title
      : sug.title;
    const matchingLocal = candidates.filter((c) => c.title === sugSlotTitle);
    const sugItems = isPref
      ? splitPreferenceItems(
          sug.content.replace(/^(?:User\s+(?:likes?|prefers?|dislikes?|loves?|hates?)|Preference|Likes?|Dislikes?)\s*[:-]?\s*/i, '')
        )
      : [];
    const localContentCombined = matchingLocal.map((c) => c.content.toLowerCase()).join(' ');
    const fullyCoveredLocally =
      matchingLocal.length > 0 &&
      (!isPref ||
        sugItems.length === 0 ||
        sugItems.every((it) => localContentCombined.includes(it.toLowerCase())));

    if (!fullyCoveredLocally) {
      const aiRes = ingestAiSuggestedMemory({
        suggested: sug,
        conversationId: params.conversationId,
      });
      if (aiRes.saved) {
        savedCount += 1;
      }
    }
  }

  if (isEpisodicMoment) {
    recordMemoryEvent({
      conversationId: params.conversationId,
      eventType: 'conversation_moment',
      summary: redactSecrets(params.userMessage).slice(0, 220),
      emotion: params.assistantEmotion,
      importance: 6,
      sourceMessageId: params.userMessageId,
    });
  }

  if (savedCount > 0) {
    recordQueueEntry({
      conversationId: params.conversationId,
      messageId: params.userMessageId,
      status: 'processed_local',
      reason: `Extracted ${savedCount} memory item(s) locally`,
    });
    recordMemoryAudit({
      operation: 'extract_local',
      details: { savedCount, conversationId: params.conversationId },
    });
    return { savedCount, queuedForAi: false };
  }

  if (needsAiBatch) {
    recordQueueEntry({
      conversationId: params.conversationId,
      messageId: params.userMessageId,
      status: 'queued_ai',
      reason: 'Queued for optional low-cost batch extraction',
      payload: {
        text: redactSecrets(params.userMessage).slice(0, 500),
        emotion: params.assistantEmotion,
      },
    });
    return { savedCount: 0, queuedForAi: true };
  }

  recordQueueEntry({
    conversationId: params.conversationId,
    messageId: params.userMessageId,
    status: 'skipped',
    reason: 'No durable memory detected locally',
  });
  return { savedCount: 0, queuedForAi: false, skippedReason: 'no_durable_fact' };
}

/**
 * Processes queued ambiguous messages in a single compact batch using the smallest Gemini model.
 */
export async function processQueuedAiExtractions(maxBatch = 6): Promise<{
  processed: number;
  saved: number;
  promptTokens: number;
  completionTokens: number;
  skippedReason?: string;
}> {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT id, conversation_id, message_id, payload_json FROM memory_processing_queue WHERE status = 'queued_ai' ORDER BY created_at ASC LIMIT ?"
    )
    .all(maxBatch) as Array<{
    id: string;
    conversation_id: string | null;
    message_id: string;
    payload_json: string;
  }>;

  if (rows.length === 0) {
    return { processed: 0, saved: 0, promptTokens: 0, completionTokens: 0, skippedReason: 'queue_empty' };
  }

  const keyPool = getGeminiKeyPool();
  if (keyPool.length === 0) {
    return { processed: 0, saved: 0, promptTokens: 0, completionTokens: 0, skippedReason: 'offline_no_api_key' };
  }

  const items = rows.map((r, idx) => {
    let text = '';
    try {
      const p = JSON.parse(r.payload_json) as { text?: string };
      text = p.text || '';
    } catch {
      text = '';
    }
    return { index: idx, row: r, text: redactSecrets(text) };
  });

  const prompt = `Extract ONLY durable user likes, dislikes, preferences, profile facts, or ongoing projects from these numbered messages. Keep values ultra-short comma-separated phrases. Ignore trivial questions/greetings and never extract secrets.
Return JSON array: [{"i":number,"title":string,"content":string,"type":"personal"|"episodic"|"long_term","importance":1..10,"topic":string}]. Return [] if none.

Messages:
${items.map((it) => `${it.index}: ${it.text}`).join('\n')}`;

  const ai = new GoogleGenAI({ apiKey: keyPool[0] });
  try {
    const resp = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: prompt,
      config: { temperature: 0.1, maxOutputTokens: 360 },
    });

    const promptTokens = resp.usageMetadata?.promptTokenCount ?? 0;
    const completionTokens = resp.usageMetadata?.candidatesTokenCount ?? 0;

    let raw = (resp.text || '[]').trim();
    if (raw.startsWith('```')) {
      raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    }

    let extracted: Array<{
      i: number;
      title: string;
      content: string;
      type?: string;
      importance?: number;
      topic?: string;
    }> = [];
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) extracted = parsed;
    } catch {
      extracted = [];
    }

    let saved = 0;
    for (const ex of extracted) {
      if (!ex?.title || !ex?.content) continue;
      if (typeof ex.i !== 'number' || ex.i < 0 || ex.i >= items.length) continue;
      const sourceItem = items[ex.i];
      const memType: MemoryLayerType =
        ex.type === 'personal' || ex.type === 'episodic' ? ex.type : 'long_term';
      const cat: MemoryCategory =
        memType === 'personal'
          ? 'user_preferences'
          : memType === 'episodic'
            ? 'conversation_facts'
            : 'ongoing_projects';
      const isDislike = /\b(?:dislike|hate|avoid|don't like|opochondo|পছন্দ না|অপছন্দ)\b/i.test(
        `${ex.title} ${ex.content}`
      );
      const slotInfo = memType === 'personal'
        ? classifyPreferenceSlot(`${ex.title} ${ex.content}`, isDislike)
        : null;

      const res = saveOrMergeCandidate(
        slotInfo
          ? {
              title: slotInfo.title,
              content: String(ex.content).slice(0, 220),
              category: 'user_preferences',
              memoryType: 'personal',
              importance: Number(ex.importance) || 7,
              confidence: 0.85,
              topic: 'preferences',
              tags: `${slotInfo.tags},ai-batch`,
              emotionalValence: 'neutral',
              mergeSlot: true,
              isDislike,
              itemsToMerge: splitPreferenceItems(String(ex.content)),
            }
          : {
              title: String(ex.title).slice(0, 80),
              content: String(ex.content).slice(0, 240),
              category: cat,
              memoryType: memType,
              importance: Number(ex.importance) || 6,
              confidence: 0.82,
              topic: String(ex.topic || 'general').slice(0, 40),
              tags: 'ai-batch',
              emotionalValence: 'neutral',
            },
        sourceItem?.row.conversation_id || ''
      );
      if (res.action === 'saved' || res.action === 'updated') saved += 1;
    }

    const now = new Date().toISOString();
    const markStmt = db.prepare(
      "UPDATE memory_processing_queue SET status = 'processed_ai', processed_at = ? WHERE id = ?"
    );
    for (const it of items) {
      markStmt.run(now, it.row.id);
    }

    recordMemoryAudit({
      operation: 'extract_ai',
      details: { batchSize: items.length, saved, model: 'gemini-3.5-flash-lite' },
      measuredPromptTokens: promptTokens,
      measuredCompletionTokens: completionTokens,
    });

    return { processed: items.length, saved, promptTokens, completionTokens };
  } catch (err) {
    return {
      processed: 0,
      saved: 0,
      promptTokens: 0,
      completionTokens: 0,
      skippedReason: err instanceof Error ? err.message : 'Batch extraction failed',
    };
  }
}
