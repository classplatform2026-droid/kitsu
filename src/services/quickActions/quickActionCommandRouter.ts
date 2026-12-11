import {
  createStickyNoteDb,
  createTask,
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
  return /\b(?:how\s+(?:do|to|does)|what\s+is|explain|tutorial|meaning\s+of|why\s+is)\b|কীভাবে|কিভাবে|কাকে\s*বলে/i.test(
    text
  );
}

function extractNaturalDateTime(raw: string): { dueAtIso: string | null; cleanedText: string } {
  let working = raw;
  const now = new Date();

  // 1. Relative offset: "in 10 minutes", "10 minute por", "2 hours por", "30 min pore"
  const relMatch =
    /\b(?:in\s+)?(\d+(?:\.\d+)?)\s*(sec(?:ond)?s?|s|min(?:ute)?s?|m|hours?|hrs?|ghonta|ঘণ্টা|মিনিট|সেকেন্ড)\s*(?:por|pore|later|after|পর|পরে)?\b/i.exec(
      working
    ) ||
    /\b(?:after\s+)(\d+(?:\.\d+)?)\s*(sec(?:ond)?s?|min(?:ute)?s?|hours?|hrs?)\b/i.exec(working);

  if (
    relMatch &&
    (/\b(?:por|pore|later|after|in)\b|পর|পরে/i.test(working) ||
      /\bremind|reminder|task|schedule\b/i.test(working))
  ) {
    const val = Number(relMatch[1]);
    const unit = relMatch[2].toLowerCase();
    if (Number.isFinite(val) && val > 0) {
      let ms = val * 60 * 1000;
      if (unit.startsWith('s') || unit.includes('সেক')) ms = val * 1000;
      else if (unit.startsWith('h') || unit.includes('ghonta') || unit.includes('ঘণ্ট')) {
        ms = val * 3600 * 1000;
      }
      const target = new Date(now.getTime() + ms);
      working = working.replace(relMatch[0], ' ').replace(/\s+/g, ' ').trim();
      return { dueAtIso: target.toISOString(), cleanedText: working };
    }
  }

  // 2. Day + clock time: today/tomorrow/kal + 5pm / 5:30 pm / sokal 9 tay / rat 10 tay / 14:30
  let dayOffset = 0;
  let hasExplicitDay = false;
  if (/\b(?:tomorrow|kal|kalke|আগামীকাল|কালকে|কাল)\b/i.test(working)) {
    dayOffset = 1;
    hasExplicitDay = true;
    working = working.replace(/\b(?:tomorrow|kal|kalke|আগামীকাল|কালকে|কাল)\b/gi, ' ');
  } else if (/\b(?:today|aj|ajke|আজ|আজকে)\b/i.test(working)) {
    dayOffset = 0;
    hasExplicitDay = true;
    working = working.replace(/\b(?:today|aj|ajke|আজ|আজকে)\b/gi, ' ');
  }

  let hasExplicitDate = false;
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, 9, 0, 0, 0);

  const isoDateMatch = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/.exec(working);
  if (isoDateMatch) {
    target.setFullYear(Number(isoDateMatch[1]), Number(isoDateMatch[2]) - 1, Number(isoDateMatch[3]));
    hasExplicitDate = true;
    working = working.replace(isoDateMatch[0], ' ');
  }

  let hasExplicitTime = false;
  let daypartHint: 'am' | 'pm' | null = null;
  if (/\b(?:sokal|morning|ভোর|সকাল)\b/i.test(working)) {
    daypartHint = 'am';
    working = working.replace(/\b(?:sokal|morning|ভোর|সকাল)\b/gi, ' ');
  } else if (/\b(?:dupur|bikal|bikale|evening|rat|rate|night|দুপুর|বিকাল|সন্ধ্যা|রাত)\b/i.test(working)) {
    daypartHint = 'pm';
    working = working.replace(/\b(?:dupur|bikal|bikale|evening|rat|rate|night|দুপুর|বিকাল|সন্ধ্যা|রাত)\b/gi, ' ');
  }

  const timeMatch =
    /\b(?:at\s+|time\s*[:=]?\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|tay|ta|টায়|টা)?\b/i.exec(
      working
    );

  if (
    timeMatch &&
    (timeMatch[3] ||
      timeMatch[2] ||
      daypartHint ||
      /\b(?:at|time)\b/i.test(timeMatch[0]))
  ) {
    let hour = Number(timeMatch[1]);
    const minute = timeMatch[2] ? Number(timeMatch[2]) : 0;
    const suffix = (timeMatch[3] || '').toLowerCase();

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
      working = working.replace(timeMatch[0], ' ');
    }
  }

  if (!hasExplicitDate && !hasExplicitDay && !hasExplicitTime) {
    return { dueAtIso: null, cleanedText: raw };
  }

  // If only time was specified without "today/tomorrow" and that clock time already passed today, move to tomorrow
  if (!hasExplicitDate && !hasExplicitDay && hasExplicitTime && target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }

  working = working
    .replace(/\b(?:at|time|date|schedule|for|er|e|on)\s*[:=-]?\s*(?=\s|$)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    dueAtIso: target.toISOString(),
    cleanedText: working,
  };
}

function parseTimerDurationSeconds(text: string): { seconds: number; mode: TimerPresetMode; label: string } | null {
  const norm = normalizeBanglaDigits(text);
  const match =
    /(\d+(?:\.\d+)?)\s*(hours?|hrs?|hr|ghonta|ঘণ্টা|minutes?|mins?|min|m|মিনিট|seconds?|secs?|sec|s|সেকেন্ড)/i.exec(
      norm
    );
  if (!match) return null;

  const val = Number(match[1]);
  if (!Number.isFinite(val) || val <= 0) return null;

  const unit = match[2].toLowerCase();
  let seconds = Math.round(val * 60);
  if (unit.startsWith('s') || unit.includes('সেক')) {
    seconds = Math.round(val);
  } else if (unit.startsWith('h') || unit.includes('ghonta') || unit.includes('ঘণ্ট')) {
    seconds = Math.round(val * 3600);
  }
  seconds = Math.max(10, Math.min(8 * 3600, seconds));

  if (/pomodoro|focus|পোমোডোরো/i.test(norm)) {
    return { seconds, mode: 'focus', label: `${Math.round(seconds / 60)}m Pomodoro Focus` };
  }
  if (/break|বিরতি/i.test(norm)) {
    return { seconds, mode: 'break', label: `${Math.round(seconds / 60)}m Break` };
  }
  const unitLabel = seconds < 60 ? `${seconds}s` : `${Number((seconds / 60).toFixed(1))}m`;
  return { seconds, mode: 'custom', label: `${unitLabel} Timer` };
}

function detectNoteColor(text: string): StickyNoteColor {
  if (/\b(?:amber|yellow|gold|হলুদ)\b/i.test(text)) return 'amber';
  if (/\b(?:green|emerald|সবুজ)\b/i.test(text)) return 'emerald';
  if (/\b(?:rose|red|pink|লাল|গোলাপি)\b/i.test(text)) return 'rose';
  return 'blue';
}

export async function tryProcessQuickActionCommand(
  rawInput: string
): Promise<QuickActionCommandResult | null> {
  const stripped = normalizeBanglaDigits(stripWakeWord(rawInput));
  if (!stripped || isQuestionOrHowTo(stripped)) return null;

  // =========================================================
  // 1. STOPWATCH VOICE / CHAT COMMANDS
  // =========================================================
  if (/(?:\bstopwatch\b|স্টপওয়াচ|স্টপওয়াচ|\b(?:lap\s+nao|record\s+lap|stopwatch\s+lap)\b)/i.test(stripped)) {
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
    if (/(?:\b(?:pause|stop)\b|থামাও|থামো|থাম|পজ)/i.test(stripped)) {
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
  }

  // =========================================================
  // 2. COUNTDOWN TIMER / POMODORO COMMANDS
  // =========================================================
  if (/(?:\b(?:timer|pomodoro)\b|টাইমার|পোমোডোরো)/i.test(stripped)) {
    if (/(?:\b(?:mute|sound\s*off|silent)\b|মিউট)/i.test(stripped)) {
      return {
        handled: true,
        kind: 'timer_sound',
        toolTab: 'timer',
        replyText: 'টাইমার অ্যালার্ট সাউন্ড মিউট করে দিয়েছি।',
        emotion: 'caring',
        payload: { soundEnabled: false },
      };
    }
    if (/(?:\b(?:unmute|sound\s*on)\b|সাউন্ড\s*অন)/i.test(stripped)) {
      return {
        handled: true,
        kind: 'timer_sound',
        toolTab: 'timer',
        replyText: 'টাইমার অ্যালার্ট সাউন্ড চালু করেছি।',
        emotion: 'happy',
        payload: { soundEnabled: true },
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
    if (/(?:\b(?:pause|stop)\b|থামাও|থাম|পজ)/i.test(stripped)) {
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
  }

  // =========================================================
  // 3. STICKY NOTES COMMANDS
  // =========================================================
  const isStickyNoteCommand =
    /(?:\b(?:sticky\s*notes?|quick\s*notes?|notes?)\b|নোট)/i.test(stripped) &&
    !/\btasks?\b|টাস্ক|reminder/i.test(stripped);

  if (isStickyNoteCommand) {
    if (/(?:\b(?:list|show|view|read|dekhao)\b|দেখাও|কি\s*কি)/i.test(stripped)) {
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
        .replace(/\b(?:sticky\s*notes?|quick\s*notes?|notes?|please|my|the|delete|remove|clear|koro)\b|নোট|করো|মুছে\s*ফেলো|মুছে|ডিলিট/gi, ' ')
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

    if (/(?:\bpin\b|পিন)/i.test(stripped)) {
      const query = stripped
        .replace(/\b(?:sticky\s*notes?|quick\s*notes?|notes?|pin|koro|please|my|the)\b|নোট|করো|পিন/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const notes = listStickyNotes();
      const target = query ? notes.find((n) => n.content.toLowerCase().includes(query)) : notes[0];
      if (target) {
        const updated = updateStickyNoteDb(target.id, { pinned: !target.pinned });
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

    if (/(?:\b(?:add|save|create|write|likho|banaw|rakho)\b|সেভ|লিখো|লেখো|অ্যাড|যোগ)/i.test(stripped)) {
      const color = detectNoteColor(stripped);
      const cleanedContent = stripped
        .replace(/^(?:please\s+)?(?:ekta|akta|একটা)?\s*(?:new\s+)?(?:sticky\s*notes?|quick\s*notes?|notes?|নোট)\s*/i, '')
        .replace(/^(?:add|save|create|write|likho|banaw|rakho|koro|করো|লিখো|লেখো|সেভ|অ্যাড)\s*(?:sticky\s*notes?|quick\s*notes?|notes?|নোট)?\s*[:,-]?\s*/i, '')
        .replace(/(?:\b(?:save\s*koro|add\s*koro|likho|koro)\b|করো|লিখো|লেখো|সেভ\s*করো)\s*$/i, '')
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
  }

  // =========================================================
  // 4. TASKS (WITH NOTE + SCHEDULED DATE/TIME + AI RUN) COMMANDS
  // =========================================================
  const isTaskCommand =
    /(?:\b(?:tasks?|to-?do|todos?|reminders?|remind\s+me)\b|টাস্ক|রিমাইন্ডার)/i.test(stripped);

  if (isTaskCommand) {
    if (
      /(?:\b(?:list|show|dekhao)\b|কি\s*কি|আছে|দেখাও)/i.test(stripped) &&
      !/\b(?:add|create|remind|note)\b|যোগ|অ্যাড|লিখো/i.test(stripped)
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

    if (/(?:\b(?:complete|done|finish|mark\s+done)\b|শেষ|সম্পন্ন)/i.test(stripped)) {
      const query = stripped
        .replace(/\b(?:tasks?|to-?do|complete|done|finish|mark|koro)\b|টাস্ক|করো|শেষ|সম্পন্ন/gi, ' ')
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

    if (/(?:\b(?:delete|remove)\b|ডিলিট|মুছে)/i.test(stripped)) {
      const query = stripped
        .replace(/\b(?:tasks?|to-?do|delete|remove|koro)\b|টাস্ক|করো|ডিলিট|মুছে/gi, ' ')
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

    if (
      /(?:\b(?:run|execute|ai\s*run|kore\s*dao)\b|চালিয়ে\s*দাও|করে\s*দাও)/i.test(stripped) &&
      !/\b(?:add|create|new|remind)\b|যোগ|অ্যাড/i.test(stripped)
    ) {
      const query = stripped
        .replace(/\b(?:tasks?|run|execute|koro|kore\s*dao)\b|টাস্ক|করো|করে\s*দাও/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const tasks = listTasks();
      const target = query
        ? tasks.find((t) => !t.done && t.title.toLowerCase().includes(query))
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

    // Add / Schedule a new task (with optional note + date/time!)
    if (/\b(?:add|create|new|schedule|set|remind|reminder|write|save|banaw|rakho|likho)\b|যোগ|অ্যাড|সেট|করো|দাও|লিখো|লেখো|রাখো/i.test(stripped)) {
      const highPriority = /\b(?:high\s*priority|urgent|important|জরুরি)\b/i.test(stripped);

      // Extract optional note chunk first: "... note: <text>" or "... note <text>"
      let noteText = '';
      let bodyWithoutNote = stripped;
      const noteMatch = /\b(?:with\s+)?notes?\s*[:=-]?\s*(.+)$/i.exec(stripped);
      if (noteMatch) {
        // Check if due time appears inside the trailing note chunk and parse date/time from whole string
        noteText = noteMatch[1].trim();
        bodyWithoutNote = stripped.slice(0, noteMatch.index).trim();
      }

      const { dueAtIso, cleanedText: bodyNoDate } = extractNaturalDateTime(bodyWithoutNote);
      let finalDueIso = dueAtIso;
      if (!finalDueIso && noteText) {
        const fromNote = extractNaturalDateTime(noteText);
        if (fromNote.dueAtIso) {
          finalDueIso = fromNote.dueAtIso;
          noteText = fromNote.cleanedText;
        }
      }

      const cleanedTitle = bodyNoDate
        .replace(/\b(?:high\s*priority|urgent|important|জরুরি)\b/gi, ' ')
        .replace(/^(?:please\s+)?(?:remind\s+me\s+(?:to\s+)?|add\s+(?:a\s+)?(?:new\s+)?(?:tasks?|to-?do|reminders?)\s*(?:to\s+|for\s+)?)/i, '')
        .replace(/^(?:ekta|akta|একটা)?\s*(?:tasks?|to-?do|reminders?|টাস্ক|রিমাইন্ডার)\s*(?:add|create|set|write|save|likho|banaw|dao|koro|যোগ|অ্যাড|দাও|করো|লিখো|লেখো)?\s*[:,-]?\s*/i, '')
        .replace(/\b(?:tasks?|to-?do|reminders?)\s*(?:add\s*koro|set\s*koro|likho|banaw|dao|koro|যোগ\s*করো|অ্যাড\s*করো|দাও|লিখো)\s*$/i, '')
        .replace(/\s+/g, ' ')
        .trim();

      const finalTitle = cleanedTitle || noteText || 'Scheduled Task';
      const created = createTask({
        title: finalTitle,
        note: noteText,
        due_at: finalDueIso,
        priority: highPriority ? 'high' : 'normal',
        ai_action_status: finalDueIso ? 'scheduled' : 'none',
      });

      const dueSummary = finalDueIso
        ? ` (${new Date(finalDueIso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} সময় হলে আমি AI দিয়ে অ্যাকশন নেব)`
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
  if (/\b(?:floating\s*(?:kitsu|companion|mode|widget)|ফ্লোটিং)\b/i.test(stripped)) {
    const hide = /\b(?:hide|close|off|disable|bondho|bandho|সরিয়ে|বন্ধ)\b/i.test(stripped);
    const show = /\b(?:show|open|on|enable|chalu|khulo|kholo|চালু|খোলো|দেখাও)\b/i.test(stripped);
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

  if (/\b(?:open\s+pc\s+control|pc\s+control\s+kholo|পিসি\s+কন্ট্রোল\s+খোলো)\b/i.test(stripped)) {
    return {
      handled: true,
      kind: 'pc_tab_open',
      toolTab: 'pc',
      replyText: 'PC Control প্যানেল খুলে দিয়েছি!',
      emotion: 'happy',
    };
  }

  return null;
}
