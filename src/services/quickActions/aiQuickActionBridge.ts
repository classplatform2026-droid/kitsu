import {
  clearCompletedTasksDb,
  createMemory,
  createStickyNoteDb,
  createTask,
  deleteMemory,
  deleteStickyNoteDb,
  deleteTaskDb,
  getOrderedFailoverChain,
  getSettings,
  inferMemoryLayerFromCategory,
  isMemoryScopeAllowed,
  listMemories,
  listStickyNotes,
  listTasks,
  recordMemoryAudit,
  updateMemory,
  updateStickyNoteDb,
  updateTask,
} from '../../../database/db.ts';
import {
  VALID_SCHEDULE_ACTION_TYPES,
  VALID_SCHEDULE_FREQUENCIES,
} from '../../../database/scheduleDb.ts';
import type {
  AiQuickActionPayload,
  ChatMessage,
  ClientTimeContext,
  KitsuEmotion,
  MemoryCategory,
  MemoryItem,
  MemoryLayerType,
  QuickActionCommandResult,
  QuickActionToolId,
  ScheduleActionType,
  ScheduleFrequency,
  StickyNoteColor,
  TimerPresetMode,
} from '../../types/kitsu.ts';
import { runAIChatStream } from '../ai/providerAdapter.ts';
import { checkMemorySensitivity, redactSecrets } from '../memory/sensitiveFilter.ts';
import {
  createScheduleFromDraft,
  parseNaturalScheduleCommand,
} from '../scheduler/automationScheduler.ts';
import { executeTaskWithKitsuAI } from '../tasks/taskScheduler.ts';

const VALID_MEMORY_CATEGORIES = new Set<MemoryCategory>([
  'user_preferences',
  'important_instructions',
  'ongoing_projects',
  'conversation_facts',
  'user_approved',
]);
const VALID_MEMORY_LAYERS = new Set<MemoryLayerType>([
  'working',
  'episodic',
  'personal',
  'emotional',
  'long_term',
]);

const VALID_TIMER_MODES = new Set<TimerPresetMode>(['focus', 'break', 'short', 'custom']);
const VALID_TOOL_TABS = new Set<QuickActionToolId>(['tasks', 'timer', 'stopwatch', 'notes', 'pc']);

const FILLER_ONLY_TITLE_RX =
  /^(?:(?:a|an|the|my|new|ekta|akta|kisu|kichu|one|task|to-?do|reminder|note)\s*)*(?:korte\s*hobe|kora\s*lagbe|korbo|hobe|lagbe|chai|dorkar|korbe|koro|dao|de|debo|dibo|add\s*koro|add\s*korte\s*hobe|create|করতে\s*হবে|করা\s*লাগবে|করব|করবো|হবে|লাগবে|চাই|দরকার|করো|দাও)+[.!?\s]*$/i;

function isFillerOnlyText(text: string): boolean {
  const cleaned = text.trim();
  if (!cleaned) return true;
  return FILLER_ONLY_TITLE_RX.test(cleaned);
}

export function normalizeNoteColor(rawColor?: string | null): StickyNoteColor | null {
  if (!rawColor || typeof rawColor !== 'string') return null;
  const c = rawColor.trim().toLowerCase();
  if (!c) return null;
  if (c === 'blue' || c === 'sky' || c === 'cyan' || c === 'নীল' || c === 'nil') return 'blue';
  if (
    c === 'amber' ||
    c === 'yellow' ||
    c === 'orange' ||
    c === 'gold' ||
    c === 'হলুদ' ||
    c === 'কমলা' ||
    c === 'holud'
  ) {
    return 'amber';
  }
  if (
    c === 'emerald' ||
    c === 'green' ||
    c === 'mint' ||
    c === 'teal' ||
    c === 'সবুজ' ||
    c === 'sobuj'
  ) {
    return 'emerald';
  }
  if (
    c === 'rose' ||
    c === 'red' ||
    c === 'pink' ||
    c === 'coral' ||
    c === 'লাল' ||
    c === 'গোলাপি' ||
    c === 'lal'
  ) {
    return 'rose';
  }
  return null;
}

function formatOffsetLabel(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

function formatClockSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatStopwatchMs(totalMs: number): string {
  const safe = Math.max(0, Math.floor(totalMs));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export function normalizeDueIso(rawDue?: string | null): string | null {
  if (!rawDue || typeof rawDue !== 'string') return null;
  const trimmed = rawDue.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function buildCurrentDateTimeContext(clientTime?: Partial<ClientTimeContext> | null): string {
  const now = new Date();
  let timeZone = 'UTC';

  if (clientTime?.timeZone && typeof clientTime.timeZone === 'string') {
    try {
      Intl.DateTimeFormat('en-US', { timeZone: clientTime.timeZone }).format(now);
      timeZone = clientTime.timeZone;
    } catch {
      timeZone = 'UTC';
    }
  } else {
    try {
      timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      timeZone = 'UTC';
    }
  }

  let formattedLocal = '';
  let isoDateLocal = '';
  let time24Local = '';
  try {
    formattedLocal = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      timeZone,
    }).format(now);

    const parts = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone,
    }).formatToParts(now);
    const getPart = (t: string) => parts.find((p) => p.type === t)?.value || '00';
    isoDateLocal = `${getPart('year')}-${getPart('month')}-${getPart('day')}`;
    const hourVal = getPart('hour') === '24' ? '00' : getPart('hour');
    time24Local = `${hourVal}:${getPart('minute')}:${getPart('second')}`;
  } catch {
    formattedLocal = clientTime?.localDateTime || now.toISOString();
    isoDateLocal = now.toISOString().slice(0, 10);
    time24Local = now.toISOString().slice(11, 19);
  }

  const utcOffsetMinutes =
    typeof clientTime?.utcOffsetMinutes === 'number' && Number.isFinite(clientTime.utcOffsetMinutes)
      ? clientTime.utcOffsetMinutes
      : -now.getTimezoneOffset();
  const offsetStr = formatOffsetLabel(utcOffsetMinutes);
  const localIsoWithOffset = `${isoDateLocal}T${time24Local}${offsetStr}`;

  return [
    'CURRENT TIME & DATE CONTEXT (ALWAYS REFERENCE FOR EVERY RESPONSE AND SCHEDULE):',
    `- Local Date & Time: ${formattedLocal}`,
    `- Local ISO Timestamp: ${localIsoWithOffset}`,
    `- Time Zone: ${timeZone} (UTC${offsetStr})`,
    `- UTC Timestamp: ${now.toISOString()}`,
  ].join('\n');
}

export function buildQuickActionsStateContext(clientTime?: Partial<ClientTimeContext> | null): string {
  const tasks = listTasks();
  const notes = listStickyNotes();
  const openTasks = tasks.filter((t) => !t.done).slice(0, 12);
  const doneCount = tasks.filter((t) => t.done).length;
  const topNotes = notes.slice(0, 10);

  const taskLines =
    openTasks.length > 0
      ? openTasks
          .map((t, i) => {
            const parts = [`${i + 1}. [id:${t.id}] "${t.title}"`];
            if (t.priority === 'high') parts.push('[high]');
            if (t.due_at) parts.push(`due:${t.due_at}`);
            if (t.note) parts.push(`note:"${t.note.slice(0, 70)}"`);
            return parts.join(' ');
          })
          .join('\n')
      : '(none)';

  const noteLines =
    topNotes.length > 0
      ? topNotes
          .map(
            (n, i) =>
              `${i + 1}. [id:${n.id},${n.color}${n.pinned ? ',pinned' : ''}] "${n.content.slice(0, 100)}"`
          )
          .join('\n')
      : '(none)';

  const wb = clientTime?.workbench;
  const timerLine = wb?.timer
    ? `Timer: ${wb.timer.status} (${wb.timer.label}, remaining ${formatClockSeconds(wb.timer.remainingSeconds)})`
    : 'Timer: idle';
  const stopwatchLine = wb?.stopwatch
    ? `Stopwatch: ${wb.stopwatch.status} (elapsed ${formatStopwatchMs(wb.stopwatch.elapsedMs)}, laps: ${wb.stopwatch.lapCount})`
    : 'Stopwatch: idle';

  return [
    `QUICK ACTIONS WORKBENCH STATE (Open Tasks: ${openTasks.length}, Completed: ${doneCount}, Sticky Notes: ${notes.length}):`,
    `${timerLine} | ${stopwatchLine}`,
    `Open Tasks:\n${taskLines}`,
    `Sticky Notes:\n${noteLines}`,
  ].join('\n');
}

export function buildMemoryControlContext(limit = 12): string {
  const all = listMemories().filter((m) => (m.memory_type || 'long_term') !== 'working');
  if (all.length === 0) {
    return 'MEMORY CONTROL INDEX (0 saved memories): (none)';
  }
  const top = all.slice(0, limit);
  const lines = top.map((m, i) => {
    const flags: string[] = [m.memory_type || 'long_term'];
    if (m.is_enabled === 0) flags.push('disabled');
    if (m.consent_status === 'pending') flags.push('pending');
    const snippet = m.content.replace(/\s+/g, ' ').slice(0, 60);
    return `${i + 1}. [id:${m.id},${flags.join(',')}] ${m.title}: "${snippet}"`;
  });
  return `MEMORY CONTROL INDEX (Total: ${all.length}, showing top ${top.length}):\n${lines.join('\n')}`;
}

export function buildQuickActionsPromptInstructions(): string {
  return `QUICK ACTIONS & SCHEDULING COMMANDS (AI-FIRST WORKFLOW):
- You control the user's Quick Actions Workbench: Tasks (with optional note & scheduled due_at ISO date/time), Sticky Notes, Pomodoro/Countdown Timer, Stopwatch, Floating Companion, and Tool Tabs.
- IMPORTANT: Respond naturally as Kitsu FIRST. NEVER create a task or note unless the user clearly states concrete details (such as an actual task title or note text).
- If the user only mentions intent without details (for example: "task add korte hobe", "amar ekta task add kora lagbe", "I need to add a task", "note add korbo"), DO NOT emit any [[action:...]] tag yet! Instead, reply warmly asking what task title or note text they want to save.
- For clear control commands like Stopwatch ("stopwatch start/chalao/pause/thamao/resume/lap nao/reset/koto holo"), Timer ("5 min timer start/pause/reset"), or Note actions with a clear target/content ("note add/likho ...", "prothom note delete/pin/color green koro", "amar note gulo dekhao"), emit the [[action:...]] tag right away!
- Append one or more action tags at the very end of your reply on a new line using this exact syntax:
  [[action:{"type":"...","...":"..."}]]
- Supported action JSON schemas:
  1) Tasks:
     - {"type":"task_add","title":"Clean task title","note":"Optional note or AI instruction","due_at":"YYYY-MM-DDTHH:mm:ss+HH:MM or null","priority":"normal|high"}
       (Convert relative dates/times using CURRENT TIME & DATE CONTEXT above. Never put helper words like "korte hobe", "add koro", "task" inside "title".)
     - {"type":"task_update","matchTitle":"existing title keyword","title":"optional new title","note":"optional new note","due_at":"optional ISO","priority":"normal|high"}
     - {"type":"task_toggle","matchTitle":"keyword","done":true}
     - {"type":"task_delete","matchTitle":"keyword"}
     - {"type":"task_clear_done"}
     - {"type":"task_run_ai","matchTitle":"keyword"}
  2) Sticky Notes (matchContent can be a keyword, "first", "last", or leave empty for top note; use noteId if known):
     - {"type":"note_add","content":"Note text","color":"blue|amber|emerald|rose"}
     - {"type":"note_edit","noteId":"optional id","matchContent":"keyword or first/last","content":"New note text"}
     - {"type":"note_pin","noteId":"optional id","matchContent":"keyword or first/last","pinned":true}
     - {"type":"note_color","noteId":"optional id","matchContent":"keyword or first/last","color":"blue|amber|emerald|rose"}
     - {"type":"note_delete","noteId":"optional id","matchContent":"keyword or first/last"}
     - {"type":"note_clear"}
     - {"type":"note_list"}
  3) Timer:
     - {"type":"timer_start","durationSeconds":600,"timerMode":"focus|break|short|custom","timerLabel":"10 Min Timer"}
     - {"type":"timer_pause"} / {"type":"timer_resume"} / {"type":"timer_reset"} / {"type":"timer_status"} / {"type":"timer_sound","soundEnabled":true}
  4) Stopwatch:
     - {"type":"stopwatch_start"} (starts or resumes stopwatch)
     - {"type":"stopwatch_pause"} (pauses/stops stopwatch)
     - {"type":"stopwatch_lap"} (records a lap split)
     - {"type":"stopwatch_reset"} (resets stopwatch & laps to 00:00.00)
     - {"type":"stopwatch_status"} (shows/checks current stopwatch elapsed time & laps)
  5) Floating Kitsu / Tabs:
     - {"type":"floating_toggle","floatingVisible":true}
     - {"type":"tab_switch","toolTab":"tasks|timer|stopwatch|notes|pc"}
     - {"type":"pc_tab_open"}
  6) Full App Page & System Automation:
     - {"type":"app_navigate","targetPage":"dashboard|chats|tools|mcp|memory|character|settings","targetSubTab":"optional: chat|history|agent|doc_brain|games|pc_control|mobile_remote|vault|todo|schedules|look|voice|general|permissions|api|tasks|timer|stopwatch|notes"}
     - {"type":"app_system","systemAction":"chat_new|cursor_hud_open|cursor_hud_close|phone_mic_open|phone_mic_close|floating_show|floating_hide|floating_toggle|screen_help_run|voice_stop|voice_mute|voice_unmute|live_voice_start|live_voice_end|confirm_approve|confirm_cancel|workspace_refresh|app_status"}
     - {"type":"app_setting","settingKey":"memory_enabled|auto_failover|smart_clipboard_enabled|screen_hotkey_enabled|vault_auto_scan_enabled|pc_control.enabled|voice.autoSpeakReplies|voice.ttsEnabled|language","settingValue":true}
     - {"type":"character_pref","settingKey":"audio_vibe_sync_enabled|window_sitting_enabled|cursor_play_enabled|floating_size","settingValue":1}
  7) Recurring Scheduled Automations (use ONLY when the user wants a repeating daily/weekly/interval/startup automation or daily briefing):
     - {"type":"schedule_add","title":"Automation name","scheduleActionType":"morning_briefing|ai_prompt|pc_command|mcp_workflow|wellbeing_reminder|vault_scan","scheduleFrequency":"daily|weekly|interval|startup|once","scheduleTimeOfDay":"08:00","scheduleIntervalMinutes":60,"scheduleDaysOfWeek":[0,1,2,3,4,5,6],"schedulePrompt":"Instruction or reminder text"}
  8) Autonomous Memory Control (add, edit, delete, toggle, list — NO permission prompt needed):
     - Do NOT wait for the user to say "remember this". On your own, judge what deserves saving vs skipping:
       • SAVE (memory_add) silently only if durable & useful later: identity/name/city/language, lasting likes/dislikes, preferences, tools, ongoing projects/goals/routines/habits, or standing rules.
       • SKIP silently: greetings, small talk, acks, generic questions, temporary moods/states, one-off commands, and duplicates already in MEMORY CONTROL INDEX.
       • UPDATE (memory_update) when an existing memory changes; DELETE (memory_delete) when outdated/wrong or user retracts it; TOGGLE/LIST when asked.
     - Never store passwords, API keys, or secrets (they are blocked automatically).
     - {"type":"memory_add","title":"Short title","content":"Memory detail","memoryCategory":"user_preferences|important_instructions|ongoing_projects|conversation_facts|user_approved","memoryType":"working|episodic|personal|emotional|long_term","topic":"general","tags":"tag1,tag2","importance":7}
     - {"type":"memory_update","memoryId":"optional id from MEMORY CONTROL INDEX","matchMemory":"keyword or title or first/last","title":"optional new title","content":"optional new content","memoryCategory":"optional","memoryType":"optional","topic":"optional","tags":"optional","importance":8}
     - {"type":"memory_delete","memoryId":"optional id","matchMemory":"keyword or title or first/last"}
     - {"type":"memory_toggle","memoryId":"optional id","matchMemory":"keyword or title","memoryEnabled":true}
     - {"type":"memory_list","matchMemory":"optional search keyword"}
- Keep action tags hidden at the very end; never explain or mention [[action:...]] syntax in your visible reply.`;
}

function tokenizeWords(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function findMatchingTask(matchTitle?: string, taskId?: string) {
  const tasks = listTasks();
  if (tasks.length === 0) return undefined;
  if (taskId) {
    const byId = tasks.find((t) => t.id === taskId);
    if (byId) return byId;
  }
  const q = (matchTitle || '').trim().toLowerCase();
  if (q) {
    const idxMatch = /^#?(\d+)$/.exec(q);
    if (idxMatch) {
      const idx = Number(idxMatch[1]) - 1;
      if (idx >= 0 && idx < tasks.length) return tasks[idx];
    }
    if (/^(?:first|top|latest|newest|prothom|প্রথম|1st)$/.test(q)) {
      return tasks.find((t) => !t.done) || tasks[0];
    }
    if (/^(?:last|oldest|shesh|শেষ)$/.test(q)) {
      return tasks[tasks.length - 1];
    }
    if (/^(?:task|this\s*task|amar\s*task|my\s*task|টাস্ক)$/.test(q)) {
      return tasks.find((t) => !t.done) || tasks[0];
    }

    const exactSub =
      tasks.find((t) => !t.done && t.title.toLowerCase().includes(q)) ||
      tasks.find((t) => t.title.toLowerCase().includes(q));
    if (exactSub) return exactSub;

    const qWords = tokenizeWords(q);
    if (qWords.length > 0) {
      let bestScore = 0;
      let bestTask: (typeof tasks)[number] | undefined;
      for (const t of tasks) {
        const titleLower = t.title.toLowerCase();
        let score = 0;
        for (const w of qWords) {
          if (titleLower.includes(w)) score += 1;
        }
        if (score > bestScore) {
          bestScore = score;
          bestTask = t;
        }
      }
      if (bestTask && bestScore > 0) return bestTask;
    }

    if (tasks.length === 1) return tasks[0];
    return undefined;
  }
  return tasks.find((t) => !t.done) || tasks[0];
}

function findMatchingNote(matchContent?: string, noteId?: string) {
  const notes = listStickyNotes();
  if (notes.length === 0) return undefined;
  if (noteId) {
    const byId = notes.find((n) => n.id === noteId);
    if (byId) return byId;
  }
  const q = (matchContent || '').trim().toLowerCase();
  if (q) {
    const idxMatch = /^#?(\d+)$/.exec(q);
    if (idxMatch) {
      const idx = Number(idxMatch[1]) - 1;
      if (idx >= 0 && idx < notes.length) return notes[idx];
    }
    if (/^(?:first|top|latest|newest|prothom|প্রথম|1st|latest\s*note|first\s*note)$/.test(q)) {
      return notes[0];
    }
    if (/^(?:last|oldest|shesh|শেষ|last\s*note)$/.test(q)) {
      return notes[notes.length - 1];
    }
    if (/^(?:note|this\s*note|amar\s*note|my\s*note|sticky\s*note|নোট|এই\s*নোট)$/.test(q)) {
      return notes[0];
    }

    const exactSub = notes.find((n) => n.content.toLowerCase().includes(q));
    if (exactSub) return exactSub;

    const qWords = tokenizeWords(q);
    if (qWords.length > 0) {
      let bestScore = 0;
      let bestNote: (typeof notes)[number] | undefined;
      for (const n of notes) {
        const contentLower = n.content.toLowerCase();
        let score = 0;
        for (const w of qWords) {
          if (contentLower.includes(w)) score += 1;
        }
        if (score > bestScore) {
          bestScore = score;
          bestNote = n;
        }
      }
      if (bestNote && bestScore > 0) return bestNote;
    }

    if (notes.length === 1) return notes[0];
    return undefined;
  }
  return notes[0];
}

function findMatchingMemory(matchMemory?: string, memoryId?: string): MemoryItem | undefined {
  const memories = listMemories();
  if (memories.length === 0) return undefined;
  if (memoryId) {
    const byId = memories.find((m) => m.id === memoryId.trim());
    if (byId) return byId;
  }
  const q = (matchMemory || '').trim().toLowerCase();
  if (q) {
    const idxMatch = /^#?(\d+)$/.exec(q);
    if (idxMatch) {
      const idx = Number(idxMatch[1]) - 1;
      if (idx >= 0 && idx < memories.length) return memories[idx];
    }
    if (/^(?:first|top|latest|newest|prothom|প্রথম|1st)$/.test(q)) {
      return memories[0];
    }
    if (/^(?:last|oldest|shesh|শেষ)$/.test(q)) {
      return memories[memories.length - 1];
    }

    const exactTitle = memories.find((m) => m.title.toLowerCase() === q);
    if (exactTitle) return exactTitle;

    const exactSub = memories.find(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        (m.topic || '').toLowerCase().includes(q) ||
        (m.tags || '').toLowerCase().includes(q)
    );
    if (exactSub) return exactSub;

    const qWords = tokenizeWords(q);
    if (qWords.length > 0) {
      let bestScore = 0;
      let bestMem: MemoryItem | undefined;
      for (const m of memories) {
        const titleLower = m.title.toLowerCase();
        const hay = `${titleLower} ${m.content} ${m.topic || ''} ${m.tags || ''}`.toLowerCase();
        let score = 0;
        for (const w of qWords) {
          if (titleLower.includes(w)) score += 3;
          else if (hay.includes(w)) score += 1;
        }
        if (score > bestScore) {
          bestScore = score;
          bestMem = m;
        }
      }
      if (bestMem && bestScore > 0) return bestMem;
    }

    if (memories.length === 1) return memories[0];
    return undefined;
  }
  return undefined;
}

export interface AiQuickActionExecContext {
  userId?: string;
  conversationId?: string;
  clientTime?: Partial<ClientTimeContext> | null;
}

export async function executeAiQuickAction(
  action: AiQuickActionPayload,
  defaultReplyText = '',
  emotion: KitsuEmotion = 'happy',
  context?: AiQuickActionExecContext
): Promise<QuickActionCommandResult | null> {
  if (!action || typeof action.type !== 'string') return null;

  switch (action.type) {
    case 'task_add': {
      const rawTitle = typeof action.title === 'string' ? action.title.trim() : '';
      const rawNote = typeof action.note === 'string' ? action.note.trim() : '';
      if (!rawTitle || isFillerOnlyText(rawTitle)) {
        return null;
      }
      const dueIso = normalizeDueIso(action.due_at);
      const created = createTask({
        title: rawTitle.slice(0, 220),
        note: rawNote.slice(0, 1000),
        due_at: dueIso,
        priority: action.priority === 'high' ? 'high' : 'normal',
        ai_action_status: dueIso ? 'scheduled' : 'none',
      });
      return {
        handled: true,
        kind: 'task_add',
        toolTab: 'tasks',
        replyText:
          defaultReplyText ||
          `টাস্ক যোগ করেছি: "${created.title}"${created.note ? ` · নোট: ${created.note}` : ''}`,
        emotion,
        payload: { task: created, tasks: listTasks() },
      };
    }

    case 'task_update': {
      const target = findMatchingTask(action.matchTitle, action.taskId);
      if (!target) return null;
      const patch: Parameters<typeof updateTask>[1] = {};
      if (typeof action.title === 'string' && action.title.trim() && !isFillerOnlyText(action.title)) {
        patch.title = action.title.trim().slice(0, 220);
      }
      if (typeof action.note === 'string') {
        patch.note = action.note.trim().slice(0, 1000);
      }
      if (action.due_at !== undefined) {
        const dueIso = action.due_at === null ? null : normalizeDueIso(action.due_at);
        patch.due_at = dueIso;
        patch.ai_action_status = dueIso && !target.done ? 'scheduled' : 'none';
      }
      if (action.priority === 'high' || action.priority === 'normal') {
        patch.priority = action.priority;
      }
      if (typeof action.done === 'boolean') {
        patch.done = action.done;
      }
      if (Object.keys(patch).length === 0) return null;
      const updated = updateTask(target.id, patch);
      return {
        handled: true,
        kind: 'task_update',
        toolTab: 'tasks',
        replyText: defaultReplyText || `"${target.title}" টাস্কটি আপডেট করেছি।`,
        emotion,
        payload: { task: updated ?? target, tasks: listTasks() },
      };
    }

    case 'task_toggle': {
      const target = findMatchingTask(action.matchTitle, action.taskId);
      if (!target) return null;
      const nextDone = typeof action.done === 'boolean' ? action.done : !target.done;
      const updated = updateTask(target.id, { done: nextDone });
      return {
        handled: true,
        kind: 'task_toggle',
        toolTab: 'tasks',
        replyText:
          defaultReplyText ||
          (nextDone ? `"${target.title}" টাস্কটি সম্পন্ন করেছি।` : `"${target.title}" টাস্কটি আবার ওপেন করেছি।`),
        emotion: nextDone ? 'excited' : emotion,
        payload: { task: updated ?? target, tasks: listTasks() },
      };
    }

    case 'task_delete': {
      const target = findMatchingTask(action.matchTitle, action.taskId);
      if (!target) return null;
      deleteTaskDb(target.id);
      return {
        handled: true,
        kind: 'task_delete',
        toolTab: 'tasks',
        replyText: defaultReplyText || `"${target.title}" টাস্কটি মুছে দিয়েছি।`,
        emotion,
        payload: { task: target, tasks: listTasks() },
      };
    }

    case 'task_clear_done': {
      const deletedCount = clearCompletedTasksDb();
      return {
        handled: true,
        kind: 'task_clear_done',
        toolTab: 'tasks',
        replyText:
          defaultReplyText ||
          (deletedCount > 0 ? `শেষ হওয়া ${deletedCount}টি টাস্ক ক্লিয়ার করেছি।` : 'কোনো সম্পন্ন টাস্ক নেই।'),
        emotion,
        payload: { tasks: listTasks() },
      };
    }

    case 'task_list': {
      return {
        handled: true,
        kind: 'task_list',
        toolTab: 'tasks',
        replyText: defaultReplyText || 'টাস্ক লিস্ট দেখানো হলো।',
        emotion,
        payload: { tasks: listTasks() },
      };
    }

    case 'task_run_ai': {
      const target = findMatchingTask(action.matchTitle, action.taskId);
      if (!target) return null;
      const ran = await executeTaskWithKitsuAI(target.id);
      return {
        handled: true,
        kind: 'task_run_ai',
        toolTab: 'tasks',
        replyText: defaultReplyText || ran?.ai_result || `"${target.title}" টাস্কটি সম্পন্ন করেছি।`,
        emotion,
        payload: { task: ran ?? target, tasks: listTasks() },
      };
    }

    case 'note_add': {
      const content = typeof action.content === 'string' ? action.content.trim() : '';
      if (!content || isFillerOnlyText(content)) return null;
      const color = normalizeNoteColor(action.color) ?? 'blue';
      const note = createStickyNoteDb({
        content: content.slice(0, 1000),
        color,
        pinned: Boolean(action.pinned),
      });
      return {
        handled: true,
        kind: 'note_add',
        toolTab: 'notes',
        replyText: defaultReplyText || `Sticky Note সেভ করেছি: "${note.content}"`,
        emotion,
        payload: { note, notes: listStickyNotes() },
      };
    }

    case 'note_edit': {
      const target = findMatchingNote(action.matchContent, action.noteId);
      const nextContent = typeof action.content === 'string' ? action.content.trim() : '';
      if (!target || !nextContent || isFillerOnlyText(nextContent)) return null;
      const nextColor = normalizeNoteColor(action.color);
      const updated = updateStickyNoteDb(target.id, {
        content: nextContent.slice(0, 1000),
        ...(nextColor ? { color: nextColor } : {}),
      });
      return {
        handled: true,
        kind: 'note_edit',
        toolTab: 'notes',
        replyText: defaultReplyText || `নোট আপডেট করেছি: "${nextContent.slice(0, 60)}"`,
        emotion,
        payload: { note: updated ?? target, notes: listStickyNotes() },
      };
    }

    case 'note_pin': {
      const target = findMatchingNote(action.matchContent, action.noteId);
      if (!target) return null;
      const pinned = typeof action.pinned === 'boolean' ? action.pinned : !target.pinned;
      const updated = updateStickyNoteDb(target.id, { pinned });
      return {
        handled: true,
        kind: 'note_pin',
        toolTab: 'notes',
        replyText: defaultReplyText || (pinned ? 'নোটটি পিন করেছি।' : 'নোটটি আনপিন করেছি।'),
        emotion,
        payload: { note: updated ?? target, notes: listStickyNotes() },
      };
    }

    case 'note_color': {
      const target = findMatchingNote(action.matchContent, action.noteId);
      const normalizedColor = normalizeNoteColor(action.color);
      if (!target || !normalizedColor) return null;
      const updated = updateStickyNoteDb(target.id, { color: normalizedColor });
      return {
        handled: true,
        kind: 'note_color',
        toolTab: 'notes',
        replyText: defaultReplyText || `নোটের কালার ${normalizedColor} করেছি।`,
        emotion,
        payload: { note: updated ?? target, notes: listStickyNotes() },
      };
    }

    case 'note_delete': {
      const target = findMatchingNote(action.matchContent, action.noteId);
      if (!target) return null;
      deleteStickyNoteDb(target.id);
      return {
        handled: true,
        kind: 'note_delete',
        toolTab: 'notes',
        replyText: defaultReplyText || 'নোটটি মুছে দিয়েছি।',
        emotion,
        payload: { note: target, notes: listStickyNotes() },
      };
    }

    case 'note_clear': {
      const existing = listStickyNotes();
      for (const n of existing) {
        deleteStickyNoteDb(n.id);
      }
      return {
        handled: true,
        kind: 'note_clear',
        toolTab: 'notes',
        replyText: defaultReplyText || 'সব Sticky Notes মুছে দিয়েছি।',
        emotion,
        payload: { notes: [] },
      };
    }

    case 'note_list': {
      const allNotes = listStickyNotes();
      const summary =
        allNotes.length > 0
          ? allNotes
              .slice(0, 4)
              .map((n, i) => `${i + 1}) ${n.content}`)
              .join(' · ')
          : 'কোনো Sticky Note নেই।';
      return {
        handled: true,
        kind: 'note_list',
        toolTab: 'notes',
        replyText: defaultReplyText || summary,
        emotion,
        payload: { notes: allNotes },
      };
    }

    case 'memory_add': {
      const settings = getSettings();
      if (!settings.memory_enabled) return null;

      const rawContent = typeof action.content === 'string' ? action.content.trim() : '';
      const rawTitle = typeof action.title === 'string' ? action.title.trim() : '';
      if (!rawContent && !rawTitle) return null;
      const finalContent = rawContent || rawTitle;
      const finalTitle = rawTitle || finalContent.slice(0, 48);
      if (isFillerOnlyText(finalContent)) return null;

      const sens = checkMemorySensitivity(`${finalTitle} ${finalContent}`);
      if (sens.hasSecret) {
        recordMemoryAudit({
          operation: 'privacy_block',
          details: { reason: sens.secretReason, source: 'ai_memory_add' },
        });
        return null;
      }

      const category: MemoryCategory =
        action.memoryCategory && VALID_MEMORY_CATEGORIES.has(action.memoryCategory)
          ? action.memoryCategory
          : 'conversation_facts';
      const memoryType: MemoryLayerType =
        action.memoryType && VALID_MEMORY_LAYERS.has(action.memoryType)
          ? action.memoryType
          : inferMemoryLayerFromCategory(category);

      const scopePerm = isMemoryScopeAllowed(memoryType);
      if (!scopePerm.allowed) {
        recordMemoryAudit({
          operation: 'privacy_block',
          details: { reason: 'scope_disabled', scope: memoryType, source: 'ai_memory_add' },
        });
        return null;
      }

      let consentStatus: 'approved' | 'pending' = 'approved';
      let isSensitive = false;
      if (sens.hasSensitivePii) {
        const piiPerm = isMemoryScopeAllowed('sensitive_pii');
        if (!piiPerm.allowed && !piiPerm.requiresConfirmation) {
          recordMemoryAudit({
            operation: 'privacy_block',
            details: { reason: sens.piiReason, scope: 'sensitive_pii', source: 'ai_memory_add' },
          });
          return null;
        }
        isSensitive = true;
        if (piiPerm.requiresConfirmation || !piiPerm.allowed) {
          consentStatus = 'pending';
        }
      }

      const safeTitle = redactSecrets(finalTitle).trim().slice(0, 120);
      const safeContent = redactSecrets(finalContent).trim().slice(0, 2000);
      const existingSame = listMemories().find(
        (m) =>
          m.title.toLowerCase() === safeTitle.toLowerCase() &&
          (m.memory_type || 'long_term') === memoryType
      );

      // Avoid clutter/redundant writes if the exact same memory is already active
      if (
        existingSame &&
        existingSame.is_enabled === 1 &&
        existingSame.content.trim().toLowerCase() === safeContent.toLowerCase() &&
        existingSame.category === category
      ) {
        return null;
      }

      let saved: MemoryItem;
      if (existingSame) {
        const updated = updateMemory(existingSame.id, {
          content: safeContent,
          category,
          memory_type: memoryType,
          ...(typeof action.topic === 'string' && action.topic.trim() ? { topic: action.topic.trim() } : {}),
          ...(typeof action.tags === 'string' && action.tags.trim() ? { tags: action.tags.trim() } : {}),
          ...(typeof action.importance === 'number' && Number.isFinite(action.importance)
            ? { importance: action.importance }
            : {}),
          consent_status: consentStatus,
          is_enabled: 1,
        });
        saved = updated ?? existingSame;
      } else {
        saved = createMemory({
          title: safeTitle,
          content: safeContent,
          category,
          memory_type: memoryType,
          topic: typeof action.topic === 'string' && action.topic.trim() ? action.topic.trim() : 'general',
          tags: typeof action.tags === 'string' && action.tags.trim() ? action.tags.trim() : 'ai',
          importance:
            typeof action.importance === 'number' && Number.isFinite(action.importance)
              ? action.importance
              : category === 'important_instructions'
                ? 8
                : 7,
          confidence: 0.9,
          is_sensitive: isSensitive,
          consent_status: consentStatus,
          sourceConversationId: context?.conversationId ?? null,
        });
      }

      recordMemoryAudit({
        operation: existingSame ? 'ai_update' : 'ai_create',
        details: { id: saved.id, title: saved.title, scope: memoryType },
      });

      return {
        handled: true,
        kind: 'memory_add',
        toolTab: 'notes',
        replyText:
          defaultReplyText ||
          (existingSame
            ? `মেমোরি আপডেট করেছি: "${saved.title}".`
            : `মেমোরিতে সেভ করেছি: "${saved.title}".`),
        emotion,
        payload: { memory: saved, memories: listMemories() },
      };
    }

    case 'memory_update': {
      const target = findMatchingMemory(action.matchMemory || action.matchTitle, action.memoryId);
      if (!target) return null;

      const nextTitle =
        typeof action.title === 'string' && action.title.trim()
          ? action.title.trim()
          : target.title;
      const nextContent =
        typeof action.content === 'string' && action.content.trim()
          ? action.content.trim()
          : target.content;

      const sens = checkMemorySensitivity(`${nextTitle} ${nextContent}`);
      if (sens.hasSecret) {
        recordMemoryAudit({
          operation: 'privacy_block',
          details: { reason: sens.secretReason, source: 'ai_memory_update' },
        });
        return null;
      }

      const nextCategory =
        action.memoryCategory && VALID_MEMORY_CATEGORIES.has(action.memoryCategory)
          ? action.memoryCategory
          : target.category;
      const nextLayer =
        action.memoryType && VALID_MEMORY_LAYERS.has(action.memoryType)
          ? action.memoryType
          : target.memory_type || inferMemoryLayerFromCategory(nextCategory);

      const scopePerm = isMemoryScopeAllowed(nextLayer);
      if (!scopePerm.allowed) return null;

      const updated = updateMemory(target.id, {
        title: redactSecrets(nextTitle),
        content: redactSecrets(nextContent),
        category: nextCategory,
        memory_type: nextLayer,
        ...(typeof action.topic === 'string' && action.topic.trim()
          ? { topic: action.topic.trim() }
          : {}),
        ...(typeof action.tags === 'string' ? { tags: action.tags.trim() } : {}),
        ...(typeof action.importance === 'number' && Number.isFinite(action.importance)
          ? { importance: action.importance }
          : {}),
        ...(typeof action.memoryEnabled === 'boolean'
          ? { is_enabled: action.memoryEnabled ? 1 : 0 }
          : {}),
      });
      if (!updated) return null;

      recordMemoryAudit({
        operation: 'ai_update',
        details: { id: updated.id, title: updated.title },
      });

      return {
        handled: true,
        kind: 'memory_update',
        toolTab: 'notes',
        replyText: defaultReplyText || `মেমোরি আপডেট করেছি: "${updated.title}".`,
        emotion,
        payload: { memory: updated, memories: listMemories() },
      };
    }

    case 'memory_toggle': {
      const target = findMatchingMemory(action.matchMemory || action.matchTitle, action.memoryId);
      if (!target) return null;
      const nextEnabled =
        typeof action.memoryEnabled === 'boolean'
          ? action.memoryEnabled
            ? 1
            : 0
          : target.is_enabled === 1
            ? 0
            : 1;
      const updated = updateMemory(target.id, { is_enabled: nextEnabled });
      if (!updated) return null;
      return {
        handled: true,
        kind: 'memory_toggle',
        toolTab: 'notes',
        replyText:
          defaultReplyText ||
          (nextEnabled === 1
            ? `"${target.title}" মেমোরি চালু করেছি।`
            : `"${target.title}" মেমোরি বন্ধ করেছি।`),
        emotion,
        payload: { memory: updated, memories: listMemories() },
      };
    }

    case 'memory_delete': {
      const target = findMatchingMemory(action.matchMemory || action.matchTitle, action.memoryId);
      if (!target) return null;
      const deleted = deleteMemory(target.id);
      if (!deleted) return null;
      recordMemoryAudit({
        operation: 'ai_delete',
        details: { id: target.id, title: target.title },
      });
      return {
        handled: true,
        kind: 'memory_delete',
        toolTab: 'notes',
        replyText: defaultReplyText || `"${target.title}" মেমোরি মুছে দিয়েছি।`,
        emotion,
        payload: { memory: target, memories: listMemories() },
      };
    }

    case 'memory_list': {
      const query = typeof action.matchMemory === 'string' ? action.matchMemory.trim() : undefined;
      const items = listMemories(query || undefined);
      const summary =
        items.length > 0
          ? items
              .slice(0, 5)
              .map((m, i) => `${i + 1}) ${m.title}: ${m.content.slice(0, 60)}`)
              .join(' · ')
          : 'কোনো মেমোরি সেভ করা নেই।';
      return {
        handled: true,
        kind: 'memory_list',
        toolTab: 'notes',
        replyText: defaultReplyText || summary,
        emotion,
        payload: { memories: items },
      };
    }

    case 'timer_start': {
      const secs =
        typeof action.durationSeconds === 'number' && Number.isFinite(action.durationSeconds)
          ? Math.max(5, Math.min(24 * 3600, Math.round(action.durationSeconds)))
          : 25 * 60;
      const mode = VALID_TIMER_MODES.has(action.timerMode as TimerPresetMode)
        ? (action.timerMode as TimerPresetMode)
        : secs === 1500
          ? 'focus'
          : secs === 300
            ? 'break'
            : 'custom';
      const label =
        typeof action.timerLabel === 'string' && action.timerLabel.trim()
          ? action.timerLabel.trim().slice(0, 60)
          : `${Math.max(1, Math.round(secs / 60))} Min Timer`;
      return {
        handled: true,
        kind: 'timer_start',
        toolTab: 'timer',
        replyText: defaultReplyText || `${label} শুরু করেছি!`,
        emotion,
        payload: { durationSeconds: secs, timerMode: mode, timerLabel: label },
      };
    }

    case 'timer_pause':
    case 'timer_resume':
    case 'timer_reset':
    case 'timer_status':
      return {
        handled: true,
        kind: action.type,
        toolTab: 'timer',
        replyText: defaultReplyText || 'টাইমার আপডেট করেছি।',
        emotion,
      };

    case 'timer_sound':
      return {
        handled: true,
        kind: 'timer_sound',
        toolTab: 'timer',
        replyText: defaultReplyText || 'টাইমার সাউন্ড আপডেট করেছি।',
        emotion,
        payload: {
          soundEnabled: typeof action.soundEnabled === 'boolean' ? action.soundEnabled : undefined,
        },
      };

    case 'stopwatch_start':
    case 'stopwatch_pause':
    case 'stopwatch_lap':
    case 'stopwatch_reset':
    case 'stopwatch_status':
      return {
        handled: true,
        kind: action.type,
        toolTab: 'stopwatch',
        replyText:
          defaultReplyText ||
          (action.type === 'stopwatch_start'
            ? 'স্টপওয়াচ চালু করেছি!'
            : action.type === 'stopwatch_pause'
              ? 'স্টপওয়াচ পজ করেছি।'
              : action.type === 'stopwatch_lap'
                ? 'ল্যাপ রেকর্ড করেছি!'
                : action.type === 'stopwatch_reset'
                  ? 'স্টপওয়াচ রিসেট করেছি।'
                  : 'স্টপওয়াচ দেখানো হলো।'),
        emotion,
      };

    case 'floating_toggle':
      return {
        handled: true,
        kind: 'floating_toggle',
        toolTab: 'pc',
        replyText: defaultReplyText || 'Floating Kitsu টগল করেছি!',
        emotion,
        payload:
          typeof action.floatingVisible === 'boolean'
            ? { floatingVisible: action.floatingVisible }
            : undefined,
      };

    case 'tab_switch': {
      const toolTab = VALID_TOOL_TABS.has(action.toolTab as QuickActionToolId)
        ? (action.toolTab as QuickActionToolId)
        : 'tasks';
      return {
        handled: true,
        kind: 'tab_switch',
        toolTab,
        replyText: defaultReplyText || `${toolTab} ট্যাব খুলে দিয়েছি।`,
        emotion,
      };
    }

    case 'pc_tab_open':
      return {
        handled: true,
        kind: 'pc_tab_open',
        toolTab: 'pc',
        replyText: defaultReplyText || 'PC Control প্যানেল খুলে দিয়েছি!',
        emotion,
      };

    case 'schedule_add': {
      const rawTitle = typeof action.title === 'string' ? action.title.trim() : '';
      const rawPrompt = typeof action.schedulePrompt === 'string' ? action.schedulePrompt.trim() : '';
      if ((rawTitle && isFillerOnlyText(rawTitle)) || (!rawTitle && !rawPrompt)) {
        return null;
      }

      const parsedFallback = parseNaturalScheduleCommand(rawPrompt || rawTitle);
      const actionType: ScheduleActionType =
        action.scheduleActionType && VALID_SCHEDULE_ACTION_TYPES.has(action.scheduleActionType)
          ? action.scheduleActionType
          : parsedFallback?.actionType || 'ai_prompt';
      const frequency: ScheduleFrequency =
        action.scheduleFrequency && VALID_SCHEDULE_FREQUENCIES.has(action.scheduleFrequency)
          ? action.scheduleFrequency
          : parsedFallback?.frequency || 'daily';

      const timeOfDay =
        typeof action.scheduleTimeOfDay === 'string' && /^\d{1,2}:\d{2}$/.test(action.scheduleTimeOfDay.trim())
          ? action.scheduleTimeOfDay.trim().padStart(5, '0')
          : parsedFallback?.timeOfDay || '08:00';

      const intervalMinutes =
        typeof action.scheduleIntervalMinutes === 'number' && Number.isFinite(action.scheduleIntervalMinutes)
          ? Math.max(1, Math.min(10080, Math.round(action.scheduleIntervalMinutes)))
          : parsedFallback?.intervalMinutes || 60;

      const daysOfWeek = Array.isArray(action.scheduleDaysOfWeek)
        ? action.scheduleDaysOfWeek.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        : parsedFallback?.daysOfWeek || [];

      const name = (rawTitle || parsedFallback?.name || rawPrompt.slice(0, 56)).slice(0, 120);
      const payload = {
        ...(parsedFallback?.payload || {}),
        ...(rawPrompt
          ? actionType === 'pc_command'
            ? { pcCommand: rawPrompt }
            : actionType === 'wellbeing_reminder'
              ? { reminderMessage: rawPrompt }
              : { prompt: rawPrompt }
          : {}),
      };

      const schedule = createScheduleFromDraft({
        userId: context?.userId || 'default',
        name,
        description: rawPrompt || parsedFallback?.description || '',
        actionType,
        frequency,
        timeOfDay,
        daysOfWeek,
        intervalMinutes,
        timezone: context?.clientTime?.timeZone || 'UTC',
        utcOffsetMinutes: context?.clientTime?.utcOffsetMinutes ?? 0,
        payload,
        deliveryMode: parsedFallback?.deliveryMode || 'all',
        enabled: true,
      });

      return {
        handled: true,
        kind: 'schedule_add',
        toolTab: 'tasks',
        replyText:
          defaultReplyText ||
          `শিডিউল অটোমেশন তৈরি করেছি: "${schedule.name}" (${schedule.frequency})।`,
        emotion,
        payload: { schedule },
      };
    }

    case 'app_navigate': {
      const validPages = new Set([
        'dashboard',
        'chats',
        'tools',
        'mcp',
        'memory',
        'character',
        'settings',
      ]);
      const rawTarget =
        typeof action.targetPage === 'string' ? action.targetPage.trim().toLowerCase() : '';
      const normalizedTarget = rawTarget === 'connect' ? 'mcp' : rawTarget;
      const targetPage = validPages.has(normalizedTarget)
        ? (normalizedTarget as AiQuickActionPayload['targetPage'])
        : null;
      if (!targetPage) return null;
      const targetSubTab =
        typeof action.targetSubTab === 'string' && action.targetSubTab.trim()
          ? action.targetSubTab.trim()
          : undefined;
      return {
        handled: true,
        kind: 'app_navigate',
        toolTab: 'tasks',
        replyText:
          defaultReplyText ||
          `${targetPage}${targetSubTab ? ` → ${targetSubTab}` : ''} খুলে দিয়েছি!`,
        emotion,
        payload: {
          targetPage,
          targetSubTab,
          prefillText:
            typeof action.prefillText === 'string' ? action.prefillText : undefined,
        },
      };
    }

    case 'app_system': {
      const systemAction =
        typeof action.systemAction === 'string' ? action.systemAction.trim() : '';
      if (!systemAction) return null;
      return {
        handled: true,
        kind: 'app_system',
        toolTab: 'tasks',
        replyText: defaultReplyText || 'কাজটা করে দিয়েছি!',
        emotion,
        payload: {
          systemAction,
          prefillText:
            typeof action.prefillText === 'string' ? action.prefillText : undefined,
        },
      };
    }

    case 'app_setting': {
      const settingKey =
        typeof action.settingKey === 'string' ? action.settingKey.trim() : '';
      if (!settingKey || action.settingValue === undefined) return null;
      return {
        handled: true,
        kind: 'app_setting',
        toolTab: 'tasks',
        replyText: defaultReplyText || 'সেটিংস আপডেট করে দিয়েছি!',
        emotion,
        payload: {
          settingKey,
          settingValue: action.settingValue,
        },
      };
    }

    case 'character_pref': {
      const settingKey =
        typeof action.settingKey === 'string' ? action.settingKey.trim() : '';
      if (!settingKey || action.settingValue === undefined) return null;
      return {
        handled: true,
        kind: 'character_pref',
        toolTab: 'tasks',
        replyText: defaultReplyText || 'ক্যারেক্টার সেটিংস আপডেট করে দিয়েছি!',
        emotion,
        payload: {
          settingKey,
          settingValue: action.settingValue,
        },
      };
    }

    default:
      return null;
  }
}

export async function executeAiQuickActionsBatch(
  actions: AiQuickActionPayload[] | undefined,
  defaultReplyText = '',
  emotion: KitsuEmotion = 'happy',
  context?: AiQuickActionExecContext
): Promise<QuickActionCommandResult[]> {
  if (!Array.isArray(actions) || actions.length === 0) return [];
  const results: QuickActionCommandResult[] = [];
  for (const act of actions) {
    const res = await executeAiQuickAction(act, defaultReplyText, emotion, context);
    if (res) results.push(res);
  }
  return results;
}

export interface AiGuidedQuickCommandResponse {
  handled: boolean;
  aiAnswered: boolean;
  replyText: string;
  emotion: KitsuEmotion;
  quickAction?: QuickActionCommandResult;
  quickActions?: QuickActionCommandResult[];
}

export async function runAiGuidedQuickAction(params: {
  text: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  clientTime?: Partial<ClientTimeContext> | null;
  userId?: string;
}): Promise<AiGuidedQuickCommandResponse> {
  const cleaned = params.text.trim();
  const chain = getOrderedFailoverChain();
  if (chain.length === 0) {
    return {
      handled: false,
      aiAnswered: false,
      replyText: 'AI provider configured নেই — আগে Settings থেকে Gemini বা AI key সেট করো।',
      emotion: 'thinking',
    };
  }

  const settings = getSettings();
  const systemPrompt = [
    settings.system_prompt,
    buildCurrentDateTimeContext(params.clientTime),
    buildQuickActionsStateContext(params.clientTime),
    buildMemoryControlContext(),
    buildQuickActionsPromptInstructions(),
    `VOICE QUICK ASSISTANT MODE: Answer concisely in 1-3 warm natural spoken sentences in the user's language (Bangladeshi Bengali, Banglish, or English) without Markdown formatting. Remember: never emit [[action:...]] for vague task/note intents without concrete text, but do emit [[action:...]] immediately for explicit stopwatch/timer controls, clear tasks/notes, and Memory add/edit/delete/toggle actions (no permission prompt needed for normal memories).`,
  ].join('\n\n');

  const nowIso = new Date().toISOString();
  const historyMsgs: ChatMessage[] = (params.history || []).slice(-6).map((h, i) => ({
    id: `qv-${i}`,
    conversation_id: 'quick-voice',
    role: h.role,
    content: h.content,
    emotion: 'neutral',
    intent: null,
    task_status: null,
    provider_id: null,
    model: null,
    tokens_input: 0,
    tokens_output: 0,
    created_at: nowIso,
  }));

  let lastErr: unknown = null;
  for (let i = 0; i < chain.length; i++) {
    const candidate = chain[i];
    try {
      const aiRes = await runAIChatStream({
        provider: candidate.config,
        apiKey: candidate.decryptedApiKey,
        systemPrompt,
        history: historyMsgs,
        userMessage: cleaned,
        allowModelFallback: i === chain.length - 1,
        callbacks: {
          onDelta: () => {},
          onEmotion: () => {},
        },
      });

      const executed = await executeAiQuickActionsBatch(
        aiRes.structured.suggested_actions,
        aiRes.structured.reply,
        aiRes.structured.emotion,
        {
          userId: params.userId,
          clientTime: params.clientTime,
        }
      );

      return {
        handled: executed.length > 0,
        aiAnswered: true,
        replyText: aiRes.structured.reply,
        emotion: aiRes.structured.emotion,
        quickAction: executed[0],
        quickActions: executed,
      };
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('AI quick assistant request failed.');
}
