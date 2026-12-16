import {
  createStickyNoteDb,
  createTask,
  clearCompletedTasksDb,
  deleteStickyNoteDb,
  deleteTaskDb,
  listStickyNotes,
  listTasks,
  updateStickyNoteDb,
  updateTask,
} from '../../../database/db.ts';
import type {
  QuickActionCommandResult,
  StickyNoteColor,
  TimerPresetMode,
} from '../../types/kitsu.ts';
import {
  createScheduleFromDraft,
  parseNaturalScheduleCommand,
} from '../scheduler/automationScheduler.ts';
import { executeTaskWithKitsuAI } from '../tasks/taskScheduler.ts';

function normalizeBanglaDigits(raw: string): string {
  const map: Record<string, string> = {
    '০': '0',
    '১': '1',
    '২': '2',
    '৩': '3',
    '৪': '4',
    '৫': '5',
    '৬': '6',
    '৭': '7',
    '৮': '8',
    '৯': '9',
  };
  return raw.replace(/[০-৯]/g, (d) => map[d] || d);
}

function stripWakeWord(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:hey\s+|ok\s+)?(?:kitsu|কিৎসু|কিটসু)[,\s:!?-]*/i, '')
    .trim();
}

function isQuestionOrHowTo(text: string): boolean {
  if (
    /\b(?:how\s+(?:do|to|does)|what\s+is|explain|tutorial|meaning\s+of|why\s+(?:is|did|does|do)|can\s+you\s+explain)\b|কীভাবে|কিভাবে|কাকে\s*বলে|মানে\s*কি/i.test(
      text
    )
  ) {
    return true;
  }

  // Ignore bug reports, complaints, negations, and debugging utterances about tasks/notes
  const mentionsToolWord =
    /\b(?:tasks?|to-?dos?|reminders?|notes?|timers?|stopwatch)\b|টাস্ক|টাস|তাস্ক|রিমাইন্ডার|নোট|টাইমার/i.test(
      text
    );
  if (
    (mentionsToolWord &&
      /\b(?:vul|vulval|bhul|wrong|broken|fix\s+(?:this|it|koro)|doesn'?t\s+work|not\s+working)\b|ভুলভাল|ভুল|ঠিক\s*কর|কাজ\s*করছে\s*না|হচ্ছে\s*না|হয়\s*না|হয়\s*না|যাচ্ছে\s*না|করছে\s*না/i.test(
        text
      )) ||
    /\b(?:don'?t|do\s+not|never|not|no\s+need\s+to)\s+(?:add|create|set|schedule|make|remind)\b/i.test(
      text
    ) ||
    /(?:add|create|set|কাজ|টাস্ক)\s*(?:hoy\s*na|hocche\s*na|korche\s*na|jacche\s*na|korte\s*parchi\s*na|হচ্ছে\s*না|হয়\s*না|হয়\s*না|করছে\s*না|যাচ্ছে\s*না|করো\s*না|দিও\s*না)/i.test(
      text
    ) ||
    /\b(?:ami\s+bolsi|ami\s+bollam|i\s+said)\b/i.test(text)
  ) {
    return true;
  }

  // Ignore conversational questions like "can you remind me what/why/when..." or "did I have a task?"
  if (
    /^(?:can\s+you\s+|could\s+you\s+|would\s+you\s+|did\s+(?:i|you)\s+|do\s+i\s+|why\s+|when\s+|where\s+)/i.test(
      text
    ) &&
    /\bremind\s+me\s+(?:what|why|who|where|when|how|if|whether)\b/i.test(text)
  ) {
    return true;
  }

  return false;
}

const MONTH_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function removeSegmentCleanly(text: string, matched: string): string {
  const idx = text.indexOf(matched);
  if (idx === -1) return text;
  const before = text.slice(0, idx).replace(/(?:\s+(?:at|on|in|for|by|er|এর|এ))+\s*$/i, ' ');
  const after = text
    .slice(idx + matched.length)
    .replace(/^\s*(?:tar\s+somoy|er\s+somoy|somoy|baje|টার\s*সময়|টার\s*সময়|এর\s*সময়|এর\s*সময়|সময়|সময়|বাজে|er|এর|e|এ)(?=\s|$|[,.!?])/i, ' ');
  return `${before} ${after}`.replace(/\s+/g, ' ').trim();
}

function extractNaturalDateTime(raw: string): { dueAtIso: string | null; cleanedText: string } {
  let working = raw;
  const now = new Date();

  // 0. Half hour Bengali/Banglish ("আধা ঘণ্টা পর", "adha ghonta por")
  const halfHrMatch =
    /(?:^|\s)(?:ekhon\s+theke\s+|এখন\s+থেকে\s+)?(?:আধা\s*(?:ঘণ্টা|ঘন্টা)|adha\s*ghonta|half\s+(?:an\s+)?hour)\s*(?:por|pore|later|after|পর|পরে)?(?=\s|$|[,.!?])/i.exec(
      working
    );
  if (halfHrMatch) {
    const target = new Date(now.getTime() + 30 * 60 * 1000);
    working = removeSegmentCleanly(working, halfHrMatch[0]);
    return { dueAtIso: target.toISOString(), cleanedText: working };
  }

  // 1. Relative offset: "in 10 minutes", "10 minute por", "2 hours por", "১০ মিনিট পর"
  const relMatch =
    /(?:^|\s)(?:(?:ekhon\s+theke|এখন\s+থেকে)\s+)?(?:in\s+|after\s+)?(\d+(?:\.\d+)?)\s*(?:er\s+|এর\s+)?(seconds?|secs?|sec|s|minutes?|mins?|min|m|hours?|hrs?|hr|ghonta|ঘণ্টা|ঘন্টা|মিনিট|সেকেন্ড)(?:ের|র)?\s*(?:por|pore|later|after|পর|পরে)?(?=\s|$|[,.!?])/i.exec(
      working
    );

  if (
    relMatch &&
    (/\b(?:por|pore|later|after|in)\b|পর|পরে/i.test(relMatch[0]) ||
      /\b(?:remind|reminder|task|schedule)\b|টাস্ক|রিমাইন্ডার/i.test(working))
  ) {
    const val = Number(relMatch[1]);
    const unit = relMatch[2].toLowerCase();
    if (Number.isFinite(val) && val > 0) {
      let ms = val * 60 * 1000;
      if (unit.startsWith('s') || unit.includes('সেক')) ms = val * 1000;
      else if (unit.startsWith('h') || unit.includes('ghonta') || unit.includes('ঘণ্ট') || unit.includes('ঘন্ট')) {
        ms = val * 3600 * 1000;
      }
      const target = new Date(now.getTime() + ms);
      working = removeSegmentCleanly(working, relMatch[0]);
      return { dueAtIso: target.toISOString(), cleanedText: working };
    }
  }

  // 2. Day + date + clock time
  let dayOffset = 0;
  let hasExplicitDay = false;
  let daypartHint: 'am' | 'pm' | null = null;
  let defaultHour = 9;

  const tonightRx =
    /(?:^|\s)(?:tonight|aj\s+rate|ajke\s+rate|aj\s+rat|ajke\s+rat|আজ\s*রাতে|আজকে\s*রাতে|আজ\s*রাত|আজকে\s*রাত)(?=\s|$|[,.!?])/i;
  const porshuRx =
    /(?:^|\s)(?:porshu|poroshu|day\s+after\s+tomorrow|পরশু|আগামী\s*পরশু)(?=\s|$|[,.!?])/i;
  const tomorrowRx =
    /(?:^|\s)(?:tomorrow|kalke|kal|আগামীকাল|কালকে|কাল)(?=\s|$|[,.!?])/i;
  const todayRx = /(?:^|\s)(?:today|ajke|aj|আজকে|আজ)(?=\s|$|[,.!?])/i;

  const tonightMatch = tonightRx.exec(working);
  if (tonightMatch) {
    dayOffset = 0;
    hasExplicitDay = true;
    daypartHint = 'pm';
    defaultHour = 21;
    working = removeSegmentCleanly(working, tonightMatch[0]);
  } else {
    const porshuMatch = porshuRx.exec(working);
    if (porshuMatch) {
      dayOffset = 2;
      hasExplicitDay = true;
      working = removeSegmentCleanly(working, porshuMatch[0]);
    } else {
      const tomorrowMatch = tomorrowRx.exec(working);
      if (tomorrowMatch) {
        dayOffset = 1;
        hasExplicitDay = true;
        working = removeSegmentCleanly(working, tomorrowMatch[0]);
      } else {
        const todayMatch = todayRx.exec(working);
        if (todayMatch) {
          dayOffset = 0;
          hasExplicitDay = true;
          working = removeSegmentCleanly(working, todayMatch[0]);
        }
      }
    }
  }

  let hasExplicitDate = false;
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, defaultHour, 0, 0, 0);

  const isoDateMatch = /\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(working);
  if (isoDateMatch) {
    target.setFullYear(Number(isoDateMatch[1]), Number(isoDateMatch[2]) - 1, Number(isoDateMatch[3]));
    hasExplicitDate = true;
    working = removeSegmentCleanly(working, isoDateMatch[0]);
  } else {
    const dmyDateMatch = /\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/.exec(working);
    if (dmyDateMatch) {
      target.setFullYear(Number(dmyDateMatch[3]), Number(dmyDateMatch[2]) - 1, Number(dmyDateMatch[1]));
      hasExplicitDate = true;
      working = removeSegmentCleanly(working, dmyDateMatch[0]);
    } else {
      const monthNameMatch =
        /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(20\d{2}))?\b/i.exec(
          working
        ) ||
        /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b/i.exec(
          working
        );
      if (monthNameMatch) {
        const firstIsNum = /^\d+$/.test(monthNameMatch[1]);
        const day = Number(firstIsNum ? monthNameMatch[1] : monthNameMatch[2]);
        const monthWord = (firstIsNum ? monthNameMatch[2] : monthNameMatch[1]).toLowerCase();
        const year = monthNameMatch[3] ? Number(monthNameMatch[3]) : now.getFullYear();
        const monthIdx = MONTH_MAP[monthWord];
        if (monthIdx !== undefined && day >= 1 && day <= 31) {
          target.setFullYear(year, monthIdx, day);
          hasExplicitDate = true;
          working = removeSegmentCleanly(working, monthNameMatch[0]);
        }
      }
    }
  }

  let hasExplicitTime = false;

  // Match daypart ONLY if attached to a clock time or paired with an explicit day ("tomorrow morning")
  const morningRx = /(?:^|\s)(?:sokale|sokal|morning|ভোর|ভোরে|সকালে|সকাল)(?=\s|$|[,.!?])/i;
  const noonRx = /(?:^|\s)(?:dupure|dupur|noon|afternoon|bikale|bikal|bikele|bikel|দুপুরে|দুপুর|বিকালে|বিকাল|বিকেলে|বিকেল)(?=\s|$|[,.!?])/i;
  const eveningNightRx =
    /(?:^|\s)(?:sondhay|sondha|evening|rate|rat|night|সন্ধ্যায়|সন্ধ্যা|সন্ধ্যায়|রাতে|রাত)(?=\s|$|[,.!?])/i;

  const morningMatch = morningRx.exec(working);
  const noonMatch = noonRx.exec(working);
  const eveNightMatch = eveningNightRx.exec(working);
  const matchedDaypart = morningMatch || noonMatch || eveNightMatch;

  if (morningMatch) {
    daypartHint = 'am';
    defaultHour = 9;
  } else if (noonMatch) {
    daypartHint = 'pm';
    defaultHour = /bik|বিক|বিকে|afternoon/i.test(noonMatch[0]) ? 16 : 13;
  } else if (eveNightMatch) {
    daypartHint = 'pm';
    defaultHour = /sondh|সন্ধ|evening/i.test(eveNightMatch[0]) ? 18 : 21;
  }

  // Clock time with explicit marker (:mm, am/pm, ta/tay/টা/টায়/baje, or preceded by at/time/daypart)
  const daypartPrefix =
    '(?:sokale|sokal|morning|dupure|dupur|bikale|bikal|bikele|bikel|sondhay|sondha|evening|afternoon|rate|rat|night|ভোর|ভোরে|সকালে|সকাল|দুপুরে|দুপুর|বিকালে|বিকাল|বিকেলে|বিকেল|সন্ধ্যায়|সন্ধ্যা|সন্ধ্যায়|রাতে|রাত)';
  const timeMatch =
    new RegExp(
      `(?:^|\\s)(?:(?:at|time|@)\\s*[:=]?\\s*|(${daypartPrefix})\\s+)?(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.|tay|ta|tar\\s+somoy|baje|টায়|টায়|টার\\s*সময়|টার\\s*সময়|টা\\s*বাজে|টা)?(?:\\s+(\\d{1,2})\\s*(?:মিনিটে|মিনিট|mins?|minutes?))?(?=\\s|$|[,.!?])`,
      'i'
    ).exec(working);

  let suffixOrFormat = false;
  if (timeMatch) {
    const hasAtPrefix = /(?:^|\s)(?:at|time|@)\s*[:=]?\s*\d/i.test(timeMatch[0]);
    const hasAdjacentDaypart = Boolean(timeMatch[1]);
    const hasColonMin = Boolean(timeMatch[3]);
    const hasSuffix = Boolean(timeMatch[4]);
    suffixOrFormat = hasAtPrefix || hasAdjacentDaypart || hasColonMin || hasSuffix;
  }

  if (timeMatch && suffixOrFormat) {
    let hour = Number(timeMatch[2]);
    const minute = timeMatch[3] ? Number(timeMatch[3]) : timeMatch[5] ? Number(timeMatch[5]) : 0;
    const suffix = (timeMatch[4] || '').toLowerCase();

    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      if (suffix.startsWith('p')) {
        if (hour < 12) hour += 12;
      } else if (suffix.startsWith('a')) {
        if (hour === 12) hour = 0;
      } else if (daypartHint === 'pm' && hour >= 1 && hour < 12) {
        hour += 12;
      } else if (daypartHint === 'am' && hour === 12) {
        hour = 0;
      }
      target.setHours(hour, minute, 0, 0);
      hasExplicitTime = true;
      working = removeSegmentCleanly(working, timeMatch[0]);

      // Smart AM/PM roll-forward when user gives an ambiguous hour like "9tay" without AM/PM or daypart
      if (
        !hasExplicitDate &&
        !hasExplicitDay &&
        !daypartHint &&
        !suffix.startsWith('a') &&
        !suffix.startsWith('p') &&
        hour >= 1 &&
        hour <= 11 &&
        target.getTime() <= now.getTime()
      ) {
        const eveningCandidate = new Date(target);
        eveningCandidate.setHours(hour + 12, minute, 0, 0);
        if (eveningCandidate.getTime() > now.getTime()) {
          target.setHours(hour + 12, minute, 0, 0);
        }
      }
    }
  }

  // Only consume a standalone daypart ("morning", "সকালে") if paired with an explicit day/date/time
  if (matchedDaypart && (hasExplicitTime || hasExplicitDay || hasExplicitDate)) {
    working = removeSegmentCleanly(working, matchedDaypart[0]);
    if (!hasExplicitTime) {
      target.setHours(defaultHour, 0, 0, 0);
    }
  } else if (!hasExplicitTime && daypartHint && hasExplicitDay) {
    target.setHours(defaultHour, 0, 0, 0);
  }

  if (!hasExplicitDate && !hasExplicitDay && !hasExplicitTime) {
    return { dueAtIso: null, cleanedText: raw };
  }

  // If only clock time was given and that time already passed today, move to tomorrow
  if (!hasExplicitDate && !hasExplicitDay && hasExplicitTime && target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }

  working = working.replace(/\s+/g, ' ').trim();

  return {
    dueAtIso: target.toISOString(),
    cleanedText: working,
  };
}

function parseTimerDurationSeconds(text: string): { seconds: number; mode: TimerPresetMode; label: string } | null {
  const norm = normalizeBanglaDigits(text);
  const match =
    /(\d+(?:\.\d+)?)\s*(?:er\s+|এর\s+)?(hours?|hrs?|hr|ghonta|ঘণ্টা|ঘন্টা|minutes?|mins?|min|m|মিনিটের|মিনিট|seconds?|secs?|sec|s|সেকেন্ডের|সেকেন্ড)/i.exec(
      norm
    );
  if (!match) return null;

  const val = Number(match[1]);
  if (!Number.isFinite(val) || val <= 0) return null;

  const unit = match[2].toLowerCase();
  let seconds = Math.round(val * 60);
  if (unit.startsWith('s') || unit.includes('সেক')) {
    seconds = Math.round(val);
  } else if (unit.startsWith('h') || unit.includes('ghonta') || unit.includes('ঘণ্ট') || unit.includes('ঘন্ট')) {
    seconds = Math.round(val * 3600);
  }
  seconds = Math.max(10, Math.min(8 * 3600, seconds));

  if (/pomodoro|focus|পোমোডোরো|ফোকাস/i.test(norm)) {
    return { seconds, mode: 'focus', label: `${Math.round(seconds / 60)}m Pomodoro Focus` };
  }
  if (/break|বিরতি/i.test(norm)) {
    return { seconds, mode: 'break', label: `${Math.round(seconds / 60)}m Break` };
  }
  const unitLabel = seconds < 60 ? `${seconds}s` : `${Number((seconds / 60).toFixed(1))}m`;
  return { seconds, mode: 'custom', label: `${unitLabel} Timer` };
}

function detectNoteColor(text: string): StickyNoteColor {
  if (/(?:^|\s)(?:amber|yellow|gold|হলুদ)(?=\s|$|[,.!?])/i.test(text)) return 'amber';
  if (/(?:^|\s)(?:green|emerald|সবুজ)(?=\s|$|[,.!?])/i.test(text)) return 'emerald';
  if (/(?:^|\s)(?:rose|red|pink|লাল|গোলাপি)(?=\s|$|[,.!?])/i.test(text)) return 'rose';
  return 'blue';
}

function hasExplicitColorKeyword(text: string): boolean {
  return /(?:^|\s)(?:blue|amber|yellow|gold|green|emerald|rose|red|pink|নীল|হলুদ|সবুজ|লাল|গোলাপি)(?=\s|$|[,.!?])/i.test(
    text
  );
}

export async function tryProcessQuickActionCommand(
  rawInput: string
): Promise<QuickActionCommandResult | null> {
  const stripped = normalizeBanglaDigits(stripWakeWord(rawInput));
  if (!stripped || isQuestionOrHowTo(stripped)) return null;

  // =========================================================
  // 1. STOPWATCH VOICE / CHAT COMMANDS
  // =========================================================
  if (
    /(?:\b(?:stopwatch|stop\s*watch)\b|স্টপওয়াচ|স্টপওয়াচ|\b(?:lap\s+nao|lap\s+koro|record\s+lap|take\s+(?:a\s+)?lap|stopwatch\s+lap)\b|ল্যাপ\s*নাও)/i.test(
      stripped
    )
  ) {
    if (/(?:\b(?:status|check|time|koto)\b|কত|দেখাও|স্ট্যাটাস)/i.test(stripped) && !/(?:\b(?:start|pause|stop|lap|reset)\b|শুরু|থামাও|ল্যাপ|রিসেট)/i.test(stripped)) {
      return {
        handled: true,
        kind: 'stopwatch_status',
        toolTab: 'stopwatch',
        replyText: 'Stopwatch-এর বর্তমান সময় দেখাচ্ছি।',
        emotion: 'happy',
      };
    }
    if (/(?:\b(?:lap|split)\b|ল্যাপ)/i.test(stripped)) {
      return {
        handled: true,
        kind: 'stopwatch_lap',
        toolTab: 'stopwatch',
        replyText: 'হয়ে গেছে! Stopwatch-এ নতুন ল্যাপ রেকর্ড করেছি।',
        emotion: 'happy',
      };
    }
    if (/(?:\b(?:reset|clear)\b|রিসেট)/i.test(stripped)) {
      return {
        handled: true,
        kind: 'stopwatch_reset',
        toolTab: 'stopwatch',
        replyText: 'Stopwatch রিসেট করে ০:০০.০০ করে দিয়েছি।',
        emotion: 'neutral',
      };
    }
    if (/(?:\b(?:pause|stop|thamao|bondho|bandho)\b|থামাও|থামো|থাম|পজ|বন্ধ)/i.test(stripped)) {
      return {
        handled: true,
        kind: 'stopwatch_pause',
        toolTab: 'stopwatch',
        replyText: 'Stopwatch পজ করে দিয়েছি।',
        emotion: 'happy',
      };
    }
    if (/(?:\b(?:start|begin|resume|chalu|on)\b|শুরু|চালু)/i.test(stripped)) {
      return {
        handled: true,
        kind: 'stopwatch_start',
        toolTab: 'stopwatch',
        replyText: 'Stopwatch চালু করে দিয়েছি! ল্যাপ নিতে চাইলে বলো "stopwatch lap".',
        emotion: 'excited',
      };
    }
    return {
      handled: true,
      kind: 'tab_switch',
      toolTab: 'stopwatch',
      replyText: 'Stopwatch ট্যাব খুলে দিয়েছি।',
      emotion: 'happy',
    };
  }

  // =========================================================
  // 2. COUNTDOWN TIMER / POMODORO COMMANDS
  // =========================================================
  const isTimerIntent =
    /(?:\b(?:timer|pomodoro|countdown)\b|টাইমার|পোমোডোরো|পমোডোরো)/i.test(stripped) ||
    (/\b(?:focus|break)\b|বিরতি|ফোকাস/i.test(stripped) &&
      (/(?:\d+|start|begin|pause|resume|reset|chalu|শুরু|চালু|থামাও|রিসেট)/i.test(stripped)));

  if (isTimerIntent) {
    if (/(?:\b(?:test)\b|টেস্ট)/i.test(stripped) && /sound|chime|bell|alarm|সাউন্ড|বেল|অ্যালার্ম/i.test(stripped)) {
      return {
        handled: true,
        kind: 'timer_test_sound',
        toolTab: 'timer',
        replyText: 'টাইমার অ্যালার্ট সাউন্ড টেস্ট বাজিয়ে দিচ্ছি।',
        emotion: 'happy',
      };
    }
    if (/(?:\b(?:mute|sound\s*off|silent|bandho|bondho)\b|মিউট|সাউন্ড\s*বন্ধ)/i.test(stripped)) {
      return {
        handled: true,
        kind: 'timer_sound',
        toolTab: 'timer',
        replyText: 'টাইমার অ্যালার্ট সাউন্ড মিউট করে দিয়েছি।',
        emotion: 'caring',
        payload: { soundEnabled: false },
      };
    }
    if (/(?:\b(?:unmute|sound\s*on)\b|সাউন্ড\s*(?:অন|চালু))/i.test(stripped)) {
      return {
        handled: true,
        kind: 'timer_sound',
        toolTab: 'timer',
        replyText: 'টাইমার অ্যালার্ট সাউন্ড চালু করেছি।',
        emotion: 'happy',
        payload: { soundEnabled: true },
      };
    }
    if (/(?:\b(?:status|remaining|left|koto)\b|কত\s*(?:সময়|টাইম|বাকি)|বাকি\s*আছে)/i.test(stripped) && !/\b(?:start|set|chalu)\b|শুরু|সেট/i.test(stripped)) {
      return {
        handled: true,
        kind: 'timer_status',
        toolTab: 'timer',
        replyText: 'টাইমারের বাকি সময় দেখে নিচ্ছি।',
        emotion: 'happy',
      };
    }
    if (/(?:\b(?:reset|cancel)\b|রিসেট|বাতিল)/i.test(stripped)) {
      return {
        handled: true,
        kind: 'timer_reset',
        toolTab: 'timer',
        replyText: 'টাইমার রিসেট করে দিয়েছি।',
        emotion: 'neutral',
      };
    }
    if (/(?:\b(?:pause|stop|thamao)\b|থামাও|থাম|পজ)/i.test(stripped)) {
      return {
        handled: true,
        kind: 'timer_pause',
        toolTab: 'timer',
        replyText: 'টাইমার পজ করে দিয়েছি। আবার চালাতে বলো "timer resume".',
        emotion: 'happy',
      };
    }
    if (/(?:\b(?:resume|continue)\b|আবার\s*চালু)/i.test(stripped)) {
      return {
        handled: true,
        kind: 'timer_resume',
        toolTab: 'timer',
        replyText: 'টাইমার আবার চালু করেছি!',
        emotion: 'happy',
      };
    }

    const parsedDur = parseTimerDurationSeconds(stripped);
    if (parsedDur) {
      return {
        handled: true,
        kind: 'timer_start',
        toolTab: 'timer',
        replyText: `হয়ে গেছে! ${parsedDur.label} চালু করে দিয়েছি—সময় শেষ হলে আমি সাউন্ড দিয়ে জানাব।`,
        emotion: 'excited',
        payload: {
          durationSeconds: parsedDur.seconds,
          timerMode: parsedDur.mode,
          timerLabel: parsedDur.label,
        },
      };
    }

    if (/(?:\b(?:start|chalu|begin|set)\b|শুরু|চালু|সেট)/i.test(stripped)) {
      const isBreak = /\bbreak\b|বিরতি/i.test(stripped);
      const seconds = isBreak ? 5 * 60 : 25 * 60;
      const label = isBreak ? 'Short Break' : 'Pomodoro Focus';
      return {
        handled: true,
        kind: 'timer_start',
        toolTab: 'timer',
        replyText: `হয়ে গেছে! ${isBreak ? '৫ মিনিটের Break' : '২৫ মিনিটের Pomodoro Focus'} টাইমার চালু করেছি।`,
        emotion: 'excited',
        payload: {
          durationSeconds: seconds,
          timerMode: isBreak ? 'break' : 'focus',
          timerLabel: label,
        },
      };
    }

    if (/(?:\b(?:open|show|dekhao|tab)\b|খোলো|দেখাও)/i.test(stripped)) {
      return {
        handled: true,
        kind: 'tab_switch',
        toolTab: 'timer',
        replyText: 'Timer ট্যাব খুলে দিয়েছি।',
        emotion: 'happy',
      };
    }
  }

  // =========================================================
  // 3. STICKY NOTES COMMANDS
  // =========================================================
  const isStickyNoteCommand =
    /(?:\b(?:sticky\s*notes?|quick\s*notes?|notes?)\b|নোটগুলো|নোটটি|নোট)/i.test(stripped) &&
    !/\b(?:tasks?|to-?do|todos?|reminders?|remind\s+me)\b|টাস্ক|রিমাইন্ডার|মনে\s*করি/i.test(stripped);

  if (isStickyNoteCommand) {
    if (/(?:\b(?:list|show|view|read|dekhao)\b|দেখাও|কি\s*কি|পড়ো|পড়ো)/i.test(stripped)) {
      const notes = listStickyNotes();
      const preview = notes
        .slice(0, 4)
        .map((n, i) => `${i + 1}. ${n.content}`)
        .join(' | ');
      return {
        handled: true,
        kind: 'note_list',
        toolTab: 'notes',
        replyText:
          notes.length > 0
            ? `তোমার ${notes.length}টি Sticky Note আছে: ${preview}`
            : 'এখন কোনো Sticky Note সেভ করা নেই।',
        emotion: 'happy',
        payload: { notes },
      };
    }

    if (/(?:\b(?:delete|remove|clear)\b|মুছে|ডিলিট)/i.test(stripped)) {
      const query = stripped
        .replace(/\b(?:sticky\s*notes?|quick\s*notes?|notes?|please|my|the|delete|remove|clear|koro)\b|নোটগুলো|নোটটি|নোট|করো|মুছে\s*ফেলো|মুছে|ডিলিট/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const notes = listStickyNotes();
      const target = query
        ? notes.find((n) => n.content.toLowerCase().includes(query))
        : notes[0];
      if (!target) {
        return {
          handled: true,
          kind: 'note_list',
          toolTab: 'notes',
          replyText: 'কোন Sticky Note-টি ডিলিট করবো তা খুঁজে পাইনি।',
          emotion: 'thinking',
          payload: { notes },
        };
      }
      deleteStickyNoteDb(target.id);
      return {
        handled: true,
        kind: 'note_delete',
        toolTab: 'notes',
        replyText: `নোটটি ডিলিট করে দিয়েছি: "${target.content.slice(0, 48)}"`,
        emotion: 'happy',
        payload: { note: target, notes: listStickyNotes() },
      };
    }

    if (/(?:\b(?:unpin|pin)\b|আনপিন|পিন)/i.test(stripped)) {
      const wantsUnpin = /(?:\bunpin\b|আনপিন)/i.test(stripped);
      const query = stripped
        .replace(/\b(?:sticky\s*notes?|quick\s*notes?|notes?|unpin|pin|koro|please|my|the)\b|নোটগুলো|নোটটি|নোট|করো|আনপিন|পিন/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const notes = listStickyNotes();
      const target = query ? notes.find((n) => n.content.toLowerCase().includes(query)) : notes[0];
      if (target) {
        const nextPinned = wantsUnpin ? false : !target.pinned;
        const updated = updateStickyNoteDb(target.id, { pinned: nextPinned });
        return {
          handled: true,
          kind: 'note_pin',
          toolTab: 'notes',
          replyText: updated?.pinned ? 'নোটটি পিন করে উপরে রেখেছি।' : 'নোটটি আনপিন করেছি।',
          emotion: 'happy',
          payload: { note: updated ?? target, notes: listStickyNotes() },
        };
      }
    }

    if (/(?:\b(?:color|colour)\b|কালার|রং)/i.test(stripped) && hasExplicitColorKeyword(stripped)) {
      const nextColor = detectNoteColor(stripped);
      const query = stripped
        .replace(
          /\b(?:sticky\s*notes?|quick\s*notes?|notes?|change|set|color|colour|to|er|koro|blue|amber|yellow|gold|green|emerald|rose|red|pink)\b|নোটটি|নোট|কালার|রং|করো|নীল|হলুদ|সবুজ|লাল|গোলাপি/gi,
          ' '
        )
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const notes = listStickyNotes();
      const target = query ? notes.find((n) => n.content.toLowerCase().includes(query)) : notes[0];
      if (target) {
        const updated = updateStickyNoteDb(target.id, { color: nextColor });
        return {
          handled: true,
          kind: 'note_color',
          toolTab: 'notes',
          replyText: `নোটের কালার ${nextColor} করে দিয়েছি।`,
          emotion: 'happy',
          payload: { note: updated ?? target, notes: listStickyNotes() },
        };
      }
    }

    if (/(?:\b(?:edit|update|change)\b|এডিট|আপডেট|বদলাও)/i.test(stripped)) {
      const notes = listStickyNotes();
      const toSplit = /\b(?:to|into|as)\b|[:=-]/i.exec(stripped);
      const newText = (toSplit ? stripped.slice(toSplit.index + toSplit[0].length) : stripped)
        .replace(/\b(?:sticky\s*notes?|quick\s*notes?|notes?|edit|update|change|koro)\b|নোটটি|নোট|এডিট|আপডেট|করো/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const target = notes[0];
      if (target && newText) {
        const updated = updateStickyNoteDb(target.id, { content: newText });
        return {
          handled: true,
          kind: 'note_edit',
          toolTab: 'notes',
          replyText: `নোটটি আপডেট করেছি: "${newText.slice(0, 60)}"`,
          emotion: 'happy',
          payload: { note: updated ?? target, notes: listStickyNotes() },
        };
      }
    }

    if (/(?:\b(?:add|save|create|write|likho|banaw|rakho|dao)\b|সেভ|লিখো|লেখো|অ্যাড|যোগ|দাও|রাখো)/i.test(stripped)) {
      const color = detectNoteColor(stripped);
      const cleanedContent = stripped
        .replace(/^(?:please\s+)?(?:ekta|akta|একটা)?\s*(?:new\s+)?(?:sticky\s*notes?|quick\s*notes?|notes?|নোট)\s*/i, '')
        .replace(/^(?:add|save|create|write|likho|banaw|rakho|dao|koro|করো|লিখো|লেখো|সেভ|অ্যাড|যোগ|দাও)\s*(?:sticky\s*notes?|quick\s*notes?|notes?|নোট)?\s*[:,-]?\s*/i, '')
        .replace(/(?:\b(?:save\s*koro|add\s*koro|likho|koro|dao|rakho)\b|করো|লিখো|লেখো|সেভ\s*করো|দাও|রাখো)\s*$/i, '')
        .trim();

      if (cleanedContent) {
        const note = createStickyNoteDb({ content: cleanedContent, color });
        return {
          handled: true,
          kind: 'note_add',
          toolTab: 'notes',
          replyText: `Sticky Note সেভ করে রেখেছি: "${note.content}"`,
          emotion: 'happy',
          payload: { note, notes: listStickyNotes() },
        };
      }
    }

    if (/(?:\b(?:open|tab)\b|খোলো|ট্যাব)/i.test(stripped)) {
      return {
        handled: true,
        kind: 'tab_switch',
        toolTab: 'notes',
        replyText: 'Sticky Notes ট্যাব খুলে দিয়েছি।',
        emotion: 'happy',
      };
    }
  }

  // =========================================================
  // 3.5 RECURRING SCHEDULED AUTOMATIONS
  // =========================================================
  const isRecurringScheduleIntent =
    !isQuestionOrHowTo(stripped) &&
    !/\b(?:add\s+task|task\s+add|to-?do|sticky\s*note|notes?)\b|টাস্ক|নোট/i.test(stripped) &&
    (/^(?:schedule|automate|create\s+schedule|set\s+schedule|শিডিউল\s*করো|অটোমেট\s*করো)\b/i.test(stripped) ||
      /(?:\b(?:every\s*(?:day|morning|night|evening|weekday|weekend|\d+\s*(?:minutes?|mins?|hours?|hrs?))|daily|protidin|on\s+startup)\b|প্রতিদিন|রোজ|প্রতি\s*\d+\s*(?:মিনিট|ঘণ্টা|ঘন্টা))/i.test(
        stripped
      ));

  if (isRecurringScheduleIntent) {
    const parsed = parseNaturalScheduleCommand(stripped);
    if (parsed) {
      const schedule = createScheduleFromDraft({
        userId: 'default',
        name: parsed.name,
        description: parsed.description,
        actionType: parsed.actionType,
        frequency: parsed.frequency,
        timeOfDay: parsed.timeOfDay,
        daysOfWeek: parsed.daysOfWeek,
        intervalMinutes: parsed.intervalMinutes,
        payload: parsed.payload,
        deliveryMode: parsed.deliveryMode,
        enabled: true,
      });
      return {
        handled: true,
        kind: 'schedule_add',
        toolTab: 'tasks',
        replyText: `শিডিউল অটোমেশন তৈরি করেছি: "${schedule.name}" (${schedule.frequency})।`,
        emotion: 'happy',
        payload: { schedule },
      };
    }
  }

  // =========================================================
  // 4. TASKS (WITH NOTE + SCHEDULED DATE/TIME + AI RUN) COMMANDS
  // =========================================================
  const TASK_NOUN =
    '(?:\\b(?:tasks?|to-?dos?|todos?|reminders?)\\b|টাস্ক(?:গুলো|টা|টি)?|টাস(?:গুলো|টা|টি)?|তাস্ক(?:গুলো|টা|টি)?|রিমাইন্ডার(?:গুলো|টা|টি)?)';

  const isTaskCommand =
    new RegExp(
      `(?:${TASK_NOUN}|\\b(?:remind\\s+me|mone\\s+koriye)\\b|মনে\\s*করিয়|মনে\\s*করিয়ে)`,
      'i'
    ).test(stripped);

  if (isTaskCommand) {
    const CREATE_VERB =
      '(?:\\b(?:add|create|make|schedule|set|write|save|banaw|banao|rakho|likho|dao)\\b|যোগ|অ্যাড|এড|সেট|তৈরি|লিখো|লেখো|বানাও|রাখো|দাও)';
    const hasExplicitCreateVerbNoun =
      new RegExp(
        `(?:${CREATE_VERB})\\s+(?:(?:a|an|my|the|new|ekta|akta|একটা|একটি|নতুন|করে|koro|kore\\s+dao|দাও|করো)\\s+){0,3}${TASK_NOUN}`,
        'i'
      ).test(stripped) ||
      new RegExp(
        `${TASK_NOUN}\\s*(?:(?:koro|kore\\s+dao|kore|করে\\s+দাও|করে\\s+রাখো|করে|er|এর)\\s+){0,2}${CREATE_VERB}`,
        'i'
      ).test(stripped) ||
      new RegExp(
        `^(?:please\\s+|my\\s+|new\\s+|নতুন\\s+|একটা\\s+|একটি\\s+|ekta\\s+)?${TASK_NOUN}\\s*[:=-]\\s*\\S`,
        'i'
      ).test(stripped) ||
      /(?:^|\s)(?:remind\s+me\s+(?:to|about|that|in|at|on|tomorrow|today|tonight|kal|kalke|aj|ajke|\d)|মনে\s*কর(?:িয়ে|িয়ে)\s*(?:দিও|দেবে|দিস|দাও|রাখো)|mone\s*koriye\s*(?:dio|dibe|dis|dao|rakho))/i.test(
        stripped
      );

    // Clear completed tasks
    if (
      !hasExplicitCreateVerbNoun &&
      /(?:\b(?:clear|delete|remove)\b|মুছে|ক্লিয়ার|ক্লিয়ার|সরাও)/i.test(stripped) &&
      /(?:\b(?:completed|done|finished)\b|শেষ\s*হওয়া|শেষ\s*হওয়া|সম্পন্ন)/i.test(stripped)
    ) {
      const deletedCount = clearCompletedTasksDb();
      return {
        handled: true,
        kind: 'task_clear_done',
        toolTab: 'tasks',
        replyText:
          deletedCount > 0
            ? `শেষ হওয়া ${deletedCount}টি টাস্ক ক্লিয়ার করে দিয়েছি।`
            : 'ক্লিয়ার করার মতো কোনো সম্পন্ন টাস্ক নেই।',
        emotion: 'happy',
        payload: { tasks: listTasks() },
      };
    }

    // List tasks
    if (
      !hasExplicitCreateVerbNoun &&
      /(?:\b(?:list|show|dekhao|open)\b|কি\s*কি|কী\s*কী|আছে|দেখাও|খোলো)/i.test(stripped) &&
      !/\b(?:add|create|remind|note|update|edit|reschedule|schedule|delete|remove|complete|done)\b|যোগ|অ্যাড|এড|লিখো|লেখো|নোট|আপডেট|ডিলিট|মুছে|শেষ/i.test(
        stripped
      )
    ) {
      const tasks = listTasks();
      const open = tasks.filter((t) => !t.done);
      const preview = open
        .slice(0, 4)
        .map((t, i) => `${i + 1}. ${t.title}`)
        .join(' | ');
      return {
        handled: true,
        kind: 'task_list',
        toolTab: 'tasks',
        replyText:
          open.length > 0
            ? `তোমার ${open.length}টি কাজ বাকি আছে: ${preview}`
            : 'অভিনন্দন! আজকের সব টাস্ক শেষ করা হয়েছে।',
        emotion: 'happy',
        payload: { tasks },
      };
    }

    // Complete / Done task
    if (
      !hasExplicitCreateVerbNoun &&
      /(?:\b(?:complete|mark\s+(?:as\s+)?done|finish|sesh\s+koro)\b|(?:টাস্ক|কাজ|task|to-?do).*\b(?:done|finish|sesh)\b|(?:শেষ|সম্পন্ন)\s*(?:করো|কর|হয়েছে|হয়েছে|মার্ক))/i.test(
        stripped
      )
    ) {
      const query = stripped
        .replace(
          /\b(?:tasks?|to-?do|reminders?|complete|done|finish|mark|as|sesh|koro|please)\b|টাস্ক(?:টা|টি)?|রিমাইন্ডার(?:টা|টি)?|করো|কর|শেষ|সম্পন্ন|মার্ক/gi,
          ' '
        )
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const tasks = listTasks();
      const target = query
        ? tasks.find((t) => !t.done && t.title.toLowerCase().includes(query)) ||
          tasks.find((t) => t.title.toLowerCase().includes(query))
        : tasks.find((t) => !t.done);
      if (!target) {
        return {
          handled: true,
          kind: 'task_list',
          toolTab: 'tasks',
          replyText: 'কোন টাস্কটি কমপ্লিট করবো তা খুঁজে পাইনি।',
          emotion: 'thinking',
          payload: { tasks },
        };
      }
      const updated = updateTask(target.id, { done: true });
      return {
        handled: true,
        kind: 'task_toggle',
        toolTab: 'tasks',
        replyText: `দারুণ! "${target.title}" টাস্কটি সম্পন্ন হিসেবে মার্ক করেছি।`,
        emotion: 'excited',
        payload: { task: updated ?? target, tasks: listTasks() },
      };
    }

    // Delete task
    if (!hasExplicitCreateVerbNoun && /(?:\b(?:delete|remove)\b|ডিলিট|মুছে\s*(?:ফেলো|দাও)?)/i.test(stripped)) {
      const query = stripped
        .replace(
          /\b(?:tasks?|to-?do|reminders?|delete|remove|koro|dao|please)\b|টাস্ক(?:টা|টি)?|রিমাইন্ডার(?:টা|টি)?|করো|কর|ডিলিট|মুছে\s*ফেলো|মুছে|দাও/gi,
          ' '
        )
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const tasks = listTasks();
      const target = query ? tasks.find((t) => t.title.toLowerCase().includes(query)) : tasks[0];
      if (!target) {
        return {
          handled: true,
          kind: 'task_list',
          toolTab: 'tasks',
          replyText: 'ডিলিট করার মতো টাস্ক খুঁজে পাইনি।',
          emotion: 'thinking',
          payload: { tasks },
        };
      }
      deleteTaskDb(target.id);
      return {
        handled: true,
        kind: 'task_delete',
        toolTab: 'tasks',
        replyText: `"${target.title}" টাস্কটি তালিকা থেকে মুছে দিয়েছি।`,
        emotion: 'happy',
        payload: { task: target, tasks: listTasks() },
      };
    }

    // Run / Execute task with AI now
    if (
      !hasExplicitCreateVerbNoun &&
      /(?:\b(?:run|execute|ai\s*run|chalao)\b|এআই\s*দিয়ে|চালিয়ে\s*দাও|চালাও)/i.test(stripped)
    ) {
      const query = stripped
        .replace(
          /\b(?:tasks?|run|execute|with|ai|koro|kore\s*dao|chalao|now)\b|টাস্ক(?:টা|টি)?|এআই\s*দিয়ে|এআই\s*দিয়ে|করো|চালিয়ে\s*দাও|চালাও|করে\s*দাও/gi,
          ' '
        )
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const tasks = listTasks();
      const target = query
        ? tasks.find((t) => !t.done && t.title.toLowerCase().includes(query)) ||
          tasks.find((t) => t.title.toLowerCase().includes(query))
        : tasks.find((t) => !t.done);
      if (target) {
        const ran = await executeTaskWithKitsuAI(target.id);
        return {
          handled: true,
          kind: 'task_run_ai',
          toolTab: 'tasks',
          replyText: ran?.ai_result || `"${target.title}" টাস্কটি সম্পন্ন করেছি।`,
          emotion: 'happy',
          payload: { task: ran ?? target, tasks: listTasks() },
        };
      }
    }

    // Update / Reschedule existing task note or time/date
    if (
      !hasExplicitCreateVerbNoun &&
      /(?:\b(?:update|edit|reschedule|change)\b|আপডেট|এডিট|বদলাও|পরিবর্তন)/i.test(stripped)
    ) {
      let noteText: string | undefined;
      let bodyWithoutNote = stripped;
      const noteMatch =
        /(?:^|\s|[,;])(?:with\s+(?:a\s+)?|and\s+|সাথে\s+|sate\s+)?(?:notes?|নোট(?:টা|টি)?)\s*(?::|=|-|হলো|হল|হচ্ছে|holo|hocche|is)\s*(.+)$/i.exec(
          stripped
        ) ||
        /(?:^|\s|[,;])(?:with\s+note|সাথে\s+নোট|sate\s+note)\s*[:=-]?\s*(.+)$/i.exec(stripped);
      if (noteMatch) {
        noteText = noteMatch[1].trim();
        bodyWithoutNote = stripped.slice(0, noteMatch.index).trim();
      }

      const { dueAtIso, cleanedText } = extractNaturalDateTime(bodyWithoutNote);
      let finalDueIso = dueAtIso;
      if (!finalDueIso && noteText) {
        const fromNote = extractNaturalDateTime(noteText);
        if (fromNote.dueAtIso) {
          finalDueIso = fromNote.dueAtIso;
          noteText = fromNote.cleanedText;
        }
      }

      const query = cleanedText
        .replace(
          /\b(?:tasks?|to-?do|reminders?|update|edit|reschedule|change|time|date|er|koro)\b|টাস্ক(?:টা|টি)?|রিমাইন্ডার(?:টা|টি)?|আপডেট|এডিট|বদলাও|পরিবর্তন|সময়|সময়|তারিখ|করো/gi,
          ' '
        )
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const tasks = listTasks();
      const target = query
        ? tasks.find((t) => t.title.toLowerCase().includes(query)) || tasks.find((t) => !t.done)
        : tasks.find((t) => !t.done);

      if (target && (noteText !== undefined || finalDueIso)) {
        const updated = updateTask(target.id, {
          ...(noteText !== undefined ? { note: noteText } : {}),
          ...(finalDueIso ? { due_at: finalDueIso, ai_action_status: 'scheduled' } : {}),
        });
        return {
          handled: true,
          kind: 'task_update',
          toolTab: 'tasks',
          replyText: `"${target.title}" টাস্কটি আপডেট করেছি${finalDueIso ? ' এবং নতুন সময় সেট করেছি' : ''}${noteText ? ` · নোট: ${noteText}` : ''}।`,
          emotion: 'happy',
          payload: { task: updated ?? target, tasks: listTasks() },
        };
      }
    }

    // Add / Schedule a new task (require explicit task-create verb+noun or remind-me phrase)
    if (hasExplicitCreateVerbNoun) {
      const highPriority =
        /(?:\b(?:high\s*priority|urgent|important)\b|জরুরি|গুরুত্বপূর্ণ)/i.test(stripped);

      // Extract optional note chunk carefully without splitting titles like "lecture notes"
      let noteText = '';
      let bodyWithoutNote = stripped;
      const noteMatch =
        /(?:^|\s|[,;])(?:with\s+(?:a\s+)?|and\s+|সাথে\s+|sate\s+|plus\s+)?(?:notes?|নোট(?:টা|টি)?)\s*(?::|=|-|হলো|হল|হচ্ছে|holo|hocche|is|diye|দিয়ে|লিখো|লেখো)\s*(.+)$/i.exec(
          stripped
        ) ||
        /(?:^|\s|[,;])(?:with\s+(?:a\s+)?note|সাথে\s+(?:একটা\s+)?নোট|sate\s+(?:ekta\s+)?note|note\s+add\s+koro|নোট\s+(?:অ্যাড|এড|যোগ)\s*(?:করো|কর)?)\s*[:=-]?\s*(.+)$/i.exec(
          stripped
        ) ||
        /,\s*(?:note|নোট)\s+(.+)$/i.exec(stripped);

      if (noteMatch) {
        noteText = noteMatch[1].trim().replace(/^[:=-]\s*/, '').trim();
        bodyWithoutNote = stripped.slice(0, noteMatch.index).trim();
      }

      const { dueAtIso, cleanedText: bodyNoDate } = extractNaturalDateTime(bodyWithoutNote);
      let finalDueIso = dueAtIso;
      if (!finalDueIso && noteText) {
        const fromNote = extractNaturalDateTime(noteText);
        if (fromNote.dueAtIso) {
          finalDueIso = fromNote.dueAtIso;
          noteText = fromNote.cleanedText.replace(/^[:=-]\s*/, '').trim();
        }
      }

      const cleanedTitle = bodyNoDate
        .replace(
          /(?:\b(?:with\s+)?(?:high\s*priority|urgent|important)\b|জরুরি|গুরুত্বপূর্ণ)/gi,
          ' '
        )
        // Strip leading reminder/task command wrappers in English, Banglish, and Bengali
        .replace(
          /^(?:please\s+|kitsu\s+|hey\s+)?(?:(?:can\s+you|please)\s+)?remind\s+me\s+(?:to\s+|about\s+|that\s+)?/i,
          ''
        )
        .replace(
          /^(?:please\s+)?(?:(?:amar|amr|my)\s+)?(?:(?:ekta|akta|একটা|একটি|a|an|new|নতুন)\s+)*(?:(?:add|create|make|schedule|set|write|save)\s+(?:a\s+|an\s+|my\s+|new\s+|ekta\s+|akta\s+)?)*(?:tasks?|to-?dos?|todos?|reminders?|টাস্ক(?:টা|টি)?|টাস(?:টা|টি)?|তাস্ক(?:টা|টি)?|রিমাইন্ডার(?:টা|টি)?)\s*(?:(?:add|create|make|schedule|set|write|save|likho|banaw|banao|rakho|dao|koro|kore\s+dao|যোগ|অ্যাড|এড|সেট|তৈরি|লিখো|লেখো|বানাও|রাখো|দাও|করে\s*(?:দাও|রাখো)|করো|কর)\s*)*(?:to|for|about|that|holo|হলো|হল|যে)?\s*[:,-]?\s*/i,
          ''
        )
        .replace(
          /^(?:please\s+)?(?:যোগ|অ্যাড|এড|সেট|তৈরি|লিখো|লেখো|বানাও|add|create|make|schedule|set)\s*(?:করে\s*দাও|করো|কর|koro|kore\s*dao)?\s*(?:একটা\s+|একটি\s+|নতুন\s+|a\s+|an\s+|new\s+|ekta\s+)?(?:tasks?|to-?dos?|todos?|reminders?|টাস্ক(?:টা|টি)?|টাস(?:টা|টি)?|তাস্ক(?:টা|টি)?|রিমাইন্ডার(?:টা|টি)?)?\s*(?:to|for|about|যে)?\s*[:,-]?\s*/i,
          ''
        )
        // Strip trailing task/reminder command suffixes in English, Banglish, and Bengali
        .replace(
          /\s*(?:er\s+|এর\s+)?(?:(?:ekta|akta|একটা|একটি|new|নতুন)\s+)?(?:tasks?|to-?dos?|todos?|reminders?|টাস্ক(?:টা|টি)?|টাস(?:টা|টি)?|তাস্ক(?:টা|টি)?|রিমাইন্ডার(?:টা|টি)?)\s*(?:add|create|set|write|save|likho|banaw|banao|rakho|dao|koro|kore\s+dao|যোগ|অ্যাড|এড|সেট|তৈরি|লিখো|লেখো|বানাও|রাখো|দাও|করে\s*(?:দাও|রাখো)|করো|কর)+\s*$/i,
          ''
        )
        .replace(
          /\s*(?:add\s*koro|set\s*koro|likho|banaw|banao|dao|koro|যোগ\s*করো|অ্যাড\s*করো|এড\s*করো|অ্যাড\s*করে\s*দাও|এড\s*করে\s*দাও|সেট\s*করো|মনে\s*কর(?:িয়ে|িয়ে)\s*(?:দিও|দেবে|দিস|দাও|রাখো)|mone\s*koriye\s*(?:dio|dibe|dis|dao|rakho))\s*$/i,
          ''
        )
        .replace(/^[:;,.\-–—।]+\s*|\s*[:;,.\-–—।]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      const meaningfulTitle =
        /^(?:to|for|about|at|on|in|er|এর|এ)$/i.test(cleanedTitle) ||
        /^(?:(?:a|an|the|my|new|ekta|akta|kisu|kichu)\s*)*(?:korte\s*hobe|kora\s*lagbe|korbo|hobe|lagbe|chai|dorkar|koro|dao|করতে\s*হবে|করা\s*লাগবে|করবো|করব|হবে|লাগবে|চাই|দরকার|করো|দাও)+$/i.test(
          cleanedTitle
        )
          ? ''
          : cleanedTitle;
      const finalTitle = meaningfulTitle || noteText;

      if (!finalTitle) {
        return {
          handled: true,
          kind: 'tab_switch',
          toolTab: 'tasks',
          replyText:
            'কী টাস্ক যোগ করতে চাও তা বলো, যেমন: "task add koro কাল সকাল ১০টায় মিটিং"।',
          emotion: 'thinking',
        };
      }

      const created = createTask({
        title: finalTitle,
        note: meaningfulTitle ? noteText : '',
        due_at: finalDueIso,
        priority: highPriority ? 'high' : 'normal',
        ai_action_status: finalDueIso ? 'scheduled' : 'none',
      });

      const dueSummary = finalDueIso
        ? ` (${new Date(finalDueIso).toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          })} সময় হলে আমি AI দিয়ে কাজটি করে দেব)`
        : '';

      return {
        handled: true,
        kind: 'task_add',
        toolTab: 'tasks',
        replyText: `টাস্ক যোগ করেছি: "${created.title}"${created.note ? ` · নোট: ${created.note}` : ''}${dueSummary}`,
        emotion: 'happy',
        payload: { task: created, tasks: listTasks() },
      };
    }
  }

  // =========================================================
  // 5. FLOATING COMPANION / PC QUICK TAB VOICE COMMANDS
  // =========================================================
  if (/\bfloating\s*(?:kitsu|companion|mode|widget)\b|ফ্লোটিং/i.test(stripped)) {
    const hide = /\b(?:hide|close|off|disable|bondho|bandho)\b|সরিয়ে|সরিয়ে|বন্ধ/i.test(stripped);
    const show = /\b(?:show|open|on|enable|chalu|khulo|kholo)\b|চালু|খোলো|দেখাও/i.test(stripped);
    const floatingVisible = hide ? false : show ? true : undefined;
    return {
      handled: true,
      kind: 'floating_toggle',
      toolTab: 'pc',
      replyText:
        floatingVisible === false
          ? 'Floating Kitsu হাইড করে দিয়েছি।'
          : floatingVisible === true
            ? 'Floating Kitsu চালু করেছি!'
            : 'Floating Kitsu টগল করেছি!',
      emotion: 'happy',
      payload: floatingVisible !== undefined ? { floatingVisible } : undefined,
    };
  }

  if (/\b(?:open\s+pc\s+control|full\s+pc\s+control|pc\s+control\s+kholo)\b|পিসি\s*কন্ট্রোল\s*খোলো/i.test(stripped)) {
    return {
      handled: true,
      kind: 'pc_tab_open',
      toolTab: 'pc',
      replyText: 'PC Control প্যানেল খুলে দিয়েছি!',
      emotion: 'happy',
    };
  }

  if (/(?:\b(?:pc\s+tab|pc\s+quick\s+controls?)\b|পিসি\s*ট্যাব)/i.test(stripped) && /open|show|kholo|dekhao|খোলো|দেখাও/i.test(stripped)) {
    return {
      handled: true,
      kind: 'tab_switch',
      toolTab: 'pc',
      replyText: 'PC Quick Controls ট্যাব খুলে দিয়েছি।',
      emotion: 'happy',
    };
  }

  return null;
}
