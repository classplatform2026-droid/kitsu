import {
  addLog,
  addMessage,
  createConversation,
  getConversation,
  getOrderedFailoverChain,
  getSettings,
  listConversations,
  listMemories,
  listStickyNotes,
  listTasks,
  renameConversation,
} from '../../../database/db.ts';
import { getMcpToolById } from '../../../database/mcpDb.ts';
import {
  createScheduledAutomation,
  getScheduleRunById,
  getScheduledAutomationById,
  listDueScheduledAutomations,
  listScheduleRuns,
  listScheduledAutomations,
  listStartupScheduledAutomations,
  normalizeHHMM,
  recordScheduleRun,
  recoverStuckRunningAutomations,
  updateScheduleRun,
  updateScheduledAutomation,
} from '../../../database/scheduleDb.ts';
import type {
  ScheduleActionType,
  ScheduleConfirmationPayload,
  ScheduleDeliveryMode,
  ScheduleFrequency,
  SchedulePayload,
  ScheduleRunRecord,
  ScheduleTickAlert,
  ScheduleTriggerSource,
  ScheduledAutomation,
} from '../../types/kitsu.ts';
import { runAIChatStream } from '../ai/providerAdapter.ts';
import { fetchLiveNews, fetchLiveWeather } from '../info/liveWeatherNewsService.ts';
import { buildActiveMcpToolSetForUser } from '../mcp/mcpAiBridge.ts';
import { executeMcpTool, resolveMcpToolConfirmation } from '../mcp/mcpClientEngine.ts';
import { tryProcessChatPcCommand } from '../pcControl/bengaliIntentRouter.ts';
import { isEmergencyStopped } from '../pcControl/securityEngine.ts';
import { resolvePendingPcConfirmation } from '../pcControl/toolRegistry.ts';
import { buildCurrentDateTimeContext } from '../quickActions/aiQuickActionBridge.ts';
import { scanAndIndexVaultFolders } from '../vault/screenshotVaultService.ts';

const SCHEDULE_REPORT_CONVERSATION_TITLE = 'Kitsu Scheduled Briefings';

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

function toShiftedDate(utcDate: Date, utcOffsetMinutes: number): Date {
  return new Date(utcDate.getTime() + utcOffsetMinutes * 60_000);
}

function fromShiftedParts(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  utcOffsetMinutes: number
): Date {
  const shiftedUtcMs = Date.UTC(year, month, day, hour, minute, 0, 0);
  return new Date(shiftedUtcMs - utcOffsetMinutes * 60_000);
}

export function isWithinQuietHours(
  now: Date,
  quietStart: string,
  quietEnd: string,
  utcOffsetMinutes = 0
): boolean {
  const start = normalizeHHMM(quietStart, '');
  const end = normalizeHHMM(quietEnd, '');
  if (!start || !end || start === end) return false;

  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;

  const local = toShiftedDate(now, utcOffsetMinutes);
  const curMin = local.getUTCHours() * 60 + local.getUTCMinutes();

  if (startMin < endMin) {
    return curMin >= startMin && curMin < endMin;
  }
  return curMin >= startMin || curMin < endMin;
}

export function computeNextRunAt(
  params: {
    frequency: ScheduleFrequency;
    timeOfDay?: string;
    daysOfWeek?: number[];
    intervalMinutes?: number;
    utcOffsetMinutes?: number;
    oneTimeIso?: string | null;
  },
  fromDate = new Date()
): string | null {
  const offset = Number.isFinite(params.utcOffsetMinutes)
    ? Math.max(-720, Math.min(840, Math.round(params.utcOffsetMinutes!)))
    : 0;
  const timeOfDay = normalizeHHMM(params.timeOfDay || '08:00', '08:00') || '08:00';
  const [hour, minute] = timeOfDay.split(':').map(Number);

  if (params.frequency === 'startup') {
    return null;
  }

  if (params.frequency === 'interval') {
    const mins = Math.max(1, Math.min(10080, Math.round(params.intervalMinutes ?? 60)));
    return new Date(fromDate.getTime() + mins * 60_000).toISOString();
  }

  if (params.frequency === 'once') {
    if (params.oneTimeIso) {
      const parsed = new Date(params.oneTimeIso);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.getTime() > fromDate.getTime() ? parsed.toISOString() : null;
      }
    }
    const localNow = toShiftedDate(fromDate, offset);
    let candidate = fromShiftedParts(
      localNow.getUTCFullYear(),
      localNow.getUTCMonth(),
      localNow.getUTCDate(),
      hour,
      minute,
      offset
    );
    if (candidate.getTime() <= fromDate.getTime()) {
      candidate = fromShiftedParts(
        localNow.getUTCFullYear(),
        localNow.getUTCMonth(),
        localNow.getUTCDate() + 1,
        hour,
        minute,
        offset
      );
    }
    return candidate.toISOString();
  }

  const localNow = toShiftedDate(fromDate, offset);
  const allowedDays =
    params.frequency === 'weekly' && Array.isArray(params.daysOfWeek) && params.daysOfWeek.length > 0
      ? new Set(params.daysOfWeek.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
      : null;

  for (let delta = 0; delta <= 8; delta++) {
    const dayProbe = new Date(
      Date.UTC(
        localNow.getUTCFullYear(),
        localNow.getUTCMonth(),
        localNow.getUTCDate() + delta,
        12,
        0,
        0,
        0
      )
    );
    const weekday = dayProbe.getUTCDay();
    if (allowedDays && !allowedDays.has(weekday)) {
      continue;
    }
    const candidate = fromShiftedParts(
      dayProbe.getUTCFullYear(),
      dayProbe.getUTCMonth(),
      dayProbe.getUTCDate(),
      hour,
      minute,
      offset
    );
    if (candidate.getTime() > fromDate.getTime()) {
      return candidate.toISOString();
    }
  }

  return fromShiftedParts(
    localNow.getUTCFullYear(),
    localNow.getUTCMonth(),
    localNow.getUTCDate() + 1,
    hour,
    minute,
    offset
  ).toISOString();
}

export interface ParsedScheduleDraft {
  name: string;
  description: string;
  actionType: ScheduleActionType;
  frequency: ScheduleFrequency;
  timeOfDay: string;
  daysOfWeek: number[];
  intervalMinutes: number;
  deliveryMode: ScheduleDeliveryMode;
  payload: SchedulePayload;
}

const WEEKDAY_PATTERNS: Array<{ rx: RegExp; day: number }> = [
  { rx: /\b(?:sun|sunday)\b|রবিবার|রোববার|robibar/i, day: 0 },
  { rx: /\b(?:mon|monday)\b|সোমবার|sombar/i, day: 1 },
  { rx: /\b(?:tue|tues|tuesday)\b|মঙ্গলবার|mongolbar/i, day: 2 },
  { rx: /\b(?:wed|wednesday)\b|বুধবার|budhbar/i, day: 3 },
  { rx: /\b(?:thu|thur|thurs|thursday)\b|বৃহস্পতিবার|brihospotibar/i, day: 4 },
  { rx: /\b(?:fri|friday)\b|শুক্রবার|shukrobar/i, day: 5 },
  { rx: /\b(?:sat|saturday)\b|শনিবার|shonibar/i, day: 6 },
];

export function parseNaturalScheduleCommand(rawText: string): ParsedScheduleDraft | null {
  const normalized = normalizeBanglaDigits(rawText).trim();
  if (!normalized || normalized.length < 4) return null;

  const lower = normalized.toLowerCase();

  // Detect days of week
  const matchedDays: number[] = [];
  for (const item of WEEKDAY_PATTERNS) {
    if (item.rx.test(normalized)) {
      matchedDays.push(item.day);
    }
  }
  if (/\bweekdays?\b|কর্মদিবস/i.test(normalized)) {
    for (const d of [1, 2, 3, 4, 5]) {
      if (!matchedDays.includes(d)) matchedDays.push(d);
    }
  }
  if (/\bweekends?\b|ছুটির\s*দিন/i.test(normalized)) {
    for (const d of [5, 6]) {
      if (!matchedDays.includes(d)) matchedDays.push(d);
    }
  }

  // Detect interval ("every 50 minutes", "প্রতি ৩০ মিনিট পর", "every 2 hours")
  const intervalMatch =
    /(?:every|prot[iy]|প্রতি)\s*(\d+(?:\.\d+)?)\s*(minutes?|mins?|min|m|hours?|hrs?|hr|ghonta|মিনিট|ঘণ্টা|ঘন্টা)\s*(?:por|pore|later|after|পর|পরে)?/i.exec(
      normalized
    ) ||
    /(\d+(?:\.\d+)?)\s*(minutes?|mins?|min|hours?|hrs?|hr|ghonta|মিনিট|ঘণ্টা|ঘন্টা)\s*(?:por\s*por|পর\s*পর)/i.exec(
      normalized
    );

  // Detect time of day ("8am", "8:30 pm", "সকাল ৮টায়", "রাত ১১টা", "20:30")
  let timeOfDay = '08:00';
  let hasExplicitClockTime = false;
  const banglaTimeRx =
    /(?:(সকাল|ভোর|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত|shokal|sokal|dupur|bikal|shondha|rat|raat)\s*)?(\d{1,2})(?::(\d{2}))?\s*(?:টায়|টায়|টা|টায়|টার|টার\s*সময়|baje|ta|tar)?\s*(am|pm)?/i;
  const enTimeRx = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i;
  const hhmm24Rx = /\b([01]?\d|2[0-3]):([0-5]\d)\b/;

  const enMatch = enTimeRx.exec(normalized);
  const hh24Match = hhmm24Rx.exec(normalized);
  const bnMatch = /(?:সকাল|ভোর|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত|shokal|sokal|dupur|bikal|shondha|rat|raat|টা|baje)/i.test(
    normalized
  )
    ? banglaTimeRx.exec(normalized)
    : null;

  if (enMatch) {
    let hh = Number(enMatch[1]);
    const mm = Number(enMatch[2] || 0);
    const ap = enMatch[3].toLowerCase();
    if (ap === 'pm' && hh < 12) hh += 12;
    if (ap === 'am' && hh === 12) hh = 0;
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      timeOfDay = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      hasExplicitClockTime = true;
    }
  } else if (hh24Match) {
    const hh = Number(hh24Match[1]);
    const mm = Number(hh24Match[2]);
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      timeOfDay = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      hasExplicitClockTime = true;
    }
  } else if (bnMatch) {
    const period = (bnMatch[1] || '').toLowerCase();
    let hh = Number(bnMatch[2]);
    const mm = Number(bnMatch[3] || 0);
    const ap = (bnMatch[4] || '').toLowerCase();
    if (ap === 'pm' && hh < 12) hh += 12;
    else if (ap === 'am' && hh === 12) hh = 0;
    else if (/(?:রাত|rat|raat|বিকাল|বিকেল|bikal|সন্ধ্যা|shondha)/.test(period) && hh < 12) {
      hh += 12;
    } else if (/(?:দুপুর|dupur)/.test(period) && hh >= 1 && hh <= 5) {
      hh += 12;
    }
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      timeOfDay = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      hasExplicitClockTime = true;
    }
  } else if (/(?:সকাল|morning|shokal|sokal)/i.test(normalized)) {
    timeOfDay = '08:00';
  } else if (/(?:দুপুর|afternoon|noon)/i.test(normalized)) {
    timeOfDay = '13:00';
  } else if (/(?:বিকাল|বিকেল|evening)/i.test(normalized)) {
    timeOfDay = '18:00';
  } else if (/(?:রাত|night|rat)/i.test(normalized)) {
    timeOfDay = '22:00';
  }

  let frequency: ScheduleFrequency = 'daily';
  let intervalMinutes = 60;
  if (/\b(on\s+startup|when\s+app\s+opens|startup|অ্যাপ\s*খুললে)\b/i.test(normalized)) {
    frequency = 'startup';
  } else if (intervalMatch) {
    const rawVal = Number(intervalMatch[1]);
    const unit = intervalMatch[2].toLowerCase();
    const isHours = unit.startsWith('h') || unit.includes('ghonta') || unit.includes('ঘণ্ট') || unit.includes('ঘন্ট');
    intervalMinutes = Math.max(
      1,
      Math.min(10080, Math.round(isHours ? rawVal * 60 : rawVal))
    );
    frequency = 'interval';
  } else if (matchedDays.length > 0) {
    frequency = 'weekly';
  } else if (
    /\b(?:every\s*day|daily|protidin|daily|each\s+morning|each\s+night)\b|প্রতিদিন|রোজ|নিত্য/i.test(
      normalized
    )
  ) {
    frequency = 'daily';
  } else if (/\b(?:once|tomorrow|tonight|one\s*time)\b|একবার|কাল|আগামীকাল/i.test(normalized)) {
    frequency = 'once';
  } else if (!hasExplicitClockTime) {
    // Still allow explicit scheduling keywords
    if (!/\b(schedule|automate|briefing|reminder)\b|শিডিউল|অটোমেশন|রিমাইন্ডার/i.test(normalized)) {
      return null;
    }
  }

  // Classify action type
  let actionType: ScheduleActionType = 'ai_prompt';
  let name = '';
  const payload: SchedulePayload = {};
  let deliveryMode: ScheduleDeliveryMode = 'all';

  if (
    /\b(briefing|weather\s+and\s+news|morning\s+summary|daily\s+summary)\b|আবহাওয়া|আবহাওয়া|নিউজ|ব্রিফিং/i.test(
      normalized
    )
  ) {
    actionType = 'morning_briefing';
    name = /morning|সকাল/i.test(normalized) ? 'Morning Weather & News Briefing' : 'Daily Weather & News Summary';
    payload.includeWeather = true;
    payload.includeNews = true;
    payload.includeTasks = true;
    payload.includeNotes = true;
  } else if (
    /\b(vault|receipt|screenshot\s*scan)\b|রিসিট|স্ক্রিনশট|ভল্ট/i.test(normalized)
  ) {
    actionType = 'vault_scan';
    name = 'Scheduled Photo Vault Scan';
    payload.runAiTagging = true;
    deliveryMode = 'notification';
  } else if (
    /\b(water|hydrate|hydration|drink|stretch|eye\s*rest|break|medicine|pill|ওষুধ|পানি|চোখ|বিরতি)\b/i.test(
      normalized
    )
  ) {
    actionType = 'wellbeing_reminder';
    const isWater = /water|hydrate|পানি/i.test(normalized);
    const isEye = /eye|break|stretch|চোখ|বিরতি/i.test(normalized);
    name = isWater
      ? 'Hydration Break Reminder'
      : isEye
        ? 'Eye Rest & Stretch Reminder'
        : 'Wellbeing Reminder';
    payload.reminderMessage = isWater
      ? 'পানি খাওয়ার সময় হয়েছে! এক গ্লাস পানি খেয়ে নাও এবং একটু ফ্রেশ হয়ে বসো।'
      : isEye
        ? 'চোখ ও শরীরের জন্য ২ মিনিটের বিরতি নাও — দূরে তাকাও এবং হালকা স্ট্রেচ করো।'
        : normalized;
    deliveryMode = 'all';
  } else if (
    /\b(mcp|diary|notion|slack|github|calendar)\b|ডায়েরি|ডায়েরি/i.test(normalized)
  ) {
    actionType = 'mcp_workflow';
    name = 'Scheduled MCP AI Workflow';
    payload.prompt = normalized;
  } else if (
    /\b(mute\s*volume|unmute|screenshot|open\s+[a-z]+|organize\s+folder|shut\s*down|restart|lock\s+screen)\b|সাউন্ড|ভলিউম|স্ক্রিনশট\s*নাও|ফোল্ডার\s*গোছাও/i.test(
      lower
    )
  ) {
    actionType = 'pc_command';
    name = 'Scheduled PC Control Action';
    payload.pcCommand = normalized;
  } else {
    actionType = 'ai_prompt';
    const cleanPrompt = normalized
      .replace(/^(?:schedule|automate|create\s+schedule|set\s+schedule|শিডিউল\s*করো|অটোমেট\s*করো)\s*/i, '')
      .trim();
    name = (cleanPrompt || normalized).slice(0, 56);
    payload.prompt = cleanPrompt || normalized;
  }

  return {
    name,
    description: `Created from command: ${normalized.slice(0, 140)}`,
    actionType,
    frequency,
    timeOfDay,
    daysOfWeek: matchedDays.sort((a, b) => a - b),
    intervalMinutes,
    deliveryMode,
    payload,
  };
}

function getOrCreateBriefingConversation(preferredId?: string | null): string {
  if (preferredId) {
    const existing = getConversation(preferredId);
    if (existing) return existing.id;
  }
  const all = listConversations();
  const named = all.find((c) => c.title === SCHEDULE_REPORT_CONVERSATION_TITLE);
  if (named) return named.id;
  const created = createConversation(SCHEDULE_REPORT_CONVERSATION_TITLE);
  renameConversation(created.id, SCHEDULE_REPORT_CONVERSATION_TITLE);
  return created.id;
}

async function runMorningBriefing(schedule: ScheduledAutomation): Promise<{
  summary: string;
  outputText: string;
  errorMessage?: string;
}> {
  const location = schedule.payload.location || '';
  const includeWeather = schedule.payload.includeWeather !== false;
  const includeNews = schedule.payload.includeNews !== false;
  const includeTasks = schedule.payload.includeTasks !== false;
  const includeNotes = schedule.payload.includeNotes !== false;
  const includeMemories = Boolean(schedule.payload.includeMemories);

  const [weather, news] = await Promise.all([
    includeWeather ? fetchLiveWeather({ location }).catch(() => null) : Promise.resolve(null),
    includeNews
      ? fetchLiveNews({ topic: 'general', lang: 'auto', limit: 4 }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const openTasks = includeTasks ? listTasks().filter((t) => !t.done).slice(0, 6) : [];
  const notes = includeNotes ? listStickyNotes().slice(0, 4) : [];
  const memories = includeMemories
    ? listMemories()
        .filter((m) => m.is_enabled === 1 && m.consent_status !== 'denied')
        .slice(0, 4)
    : [];

  const facts: string[] = [];
  if (weather?.ok) {
    facts.push(
      `Weather (${weather.location}): ${weather.temperatureC}°C (feels like ${weather.feelsLikeC}°C), ${weather.conditionEn} / ${weather.conditionBn}, Humidity ${weather.humidityPct}%, Rain: ${weather.isRainy ? 'Yes' : 'No'}`
    );
  }
  if (news?.ok && news.articles.length > 0) {
    facts.push(
      `Top News:\n${news.articles
        .slice(0, 4)
        .map((a, i) => `${i + 1}. ${a.title} (${a.source})`)
        .join('\n')}`
    );
  }
  if (openTasks.length > 0) {
    facts.push(
      `Pending Tasks (${openTasks.length}):\n${openTasks
        .map((t) => `- ${t.title}${t.priority === 'high' ? ' [High]' : ''}`)
        .join('\n')}`
    );
  }
  if (notes.length > 0) {
    facts.push(`Pinned/Recent Notes:\n${notes.map((n) => `- ${n.content.slice(0, 90)}`).join('\n')}`);
  }
  if (memories.length > 0) {
    facts.push(`Key Reminders:\n${memories.map((m) => `- ${m.title}: ${m.content.slice(0, 80)}`).join('\n')}`);
  }

  const settings = getSettings();
  const chain = getOrderedFailoverChain(settings.auto_failover);
  if (chain.length > 0) {
    try {
      const candidate = chain[0];
      const dtCtx = buildCurrentDateTimeContext({
        timeZone: schedule.timezone,
        utcOffsetMinutes: schedule.utcOffsetMinutes,
      });
      const prompt = [
        `Prepare a concise, helpful scheduled briefing for "${schedule.name}".`,
        schedule.payload.prompt ? `Custom focus: ${schedule.payload.prompt}` : '',
        facts.length > 0 ? `Live Workspace & World Data:\n${facts.join('\n\n')}` : 'No pending tasks or live feed returned.',
        'Summarize clearly in 3-6 compact lines (use Bangla or English naturally matching the schedule name). Include weather, top headlines, and today priorities.',
      ]
        .filter(Boolean)
        .join('\n\n');

      const aiRes = await runAIChatStream({
        provider: candidate.config,
        apiKey: candidate.decryptedApiKey,
        systemPrompt: [settings.system_prompt, dtCtx].filter(Boolean).join('\n\n'),
        history: [],
        userMessage: prompt,
        allowModelFallback: true,
        callbacks: { onEmotion: () => {}, onDelta: () => {} },
      });

      const reply = aiRes.structured.reply.trim();
      return {
        summary: `${schedule.name} ready`,
        outputText: reply || facts.join('\n\n') || 'Morning briefing ready.',
      };
    } catch {
      // Fall through cleanly to local briefing text
    }
  }

  const fallbackText =
    facts.length > 0
      ? facts.join('\n\n')
      : 'Good day! All clear — no pending tasks or alerts right now.';
  return {
    summary: `${schedule.name} generated`,
    outputText: fallbackText,
  };
}

async function runScheduledAiPrompt(
  schedule: ScheduledAutomation,
  includeMcp: boolean
): Promise<{
  status: 'success' | 'failed' | 'pending_approval';
  summary: string;
  outputText: string;
  errorMessage?: string;
  confirmationPayload?: ScheduleConfirmationPayload | null;
}> {
  const promptText =
    schedule.payload.prompt?.trim() ||
    schedule.description?.trim() ||
    schedule.name;
  const settings = getSettings();
  const chain = getOrderedFailoverChain(settings.auto_failover);

  if (chain.length === 0) {
    return {
      status: 'failed',
      summary: 'No active AI provider configured',
      outputText: '',
      errorMessage: 'Configure an AI provider key in Settings to run scheduled AI prompts.',
    };
  }

  const candidate = chain[0];
  const dtCtx = buildCurrentDateTimeContext({
    timeZone: schedule.timezone,
    utcOffsetMinutes: schedule.utcOffsetMinutes,
  });
  const mcpSet = includeMcp ? buildActiveMcpToolSetForUser(schedule.userId) : null;

  const aiRes = await runAIChatStream({
    provider: candidate.config,
    apiKey: candidate.decryptedApiKey,
    systemPrompt: [
      settings.system_prompt,
      dtCtx,
      'SCHEDULED AUTOMATION EXECUTION: Execute the user scheduled instruction concisely and accurately.',
    ]
      .filter(Boolean)
      .join('\n\n'),
    history: [],
    userMessage: promptText,
    allowModelFallback: true,
    enableLiveInfoTools: true,
    mcpTools:
      mcpSet && mcpSet.declarations.length > 0
        ? {
            declarations: mcpSet.declarations,
            nonGeminiDirective: mcpSet.nonGeminiDirective,
            executeCall: (callName, args) => mcpSet.executeByCallName(callName, args, null),
          }
        : undefined,
    callbacks: { onEmotion: () => {}, onDelta: () => {} },
  });

  const firstPendingMcp = aiRes.mcpConfirmations?.[0];
  if (firstPendingMcp) {
    return {
      status: 'pending_approval',
      summary: `Waiting approval for MCP tool "${firstPendingMcp.toolName}"`,
      outputText: aiRes.structured.reply.trim() || `Pending approval: ${firstPendingMcp.reason}`,
      confirmationPayload: {
        kind: 'mcp_confirmation',
        confirmationId: firstPendingMcp.id,
        actionLabel: `${firstPendingMcp.serverName}: ${firstPendingMcp.toolName}`,
        reason: firstPendingMcp.reason,
        serverName: firstPendingMcp.serverName,
        toolName: firstPendingMcp.toolName,
      },
    };
  }

  return {
    status: 'success',
    summary: `${schedule.name} completed`,
    outputText: aiRes.structured.reply.trim() || 'Completed.',
  };
}

export async function executeScheduledAutomation(
  scheduleId: string,
  triggerSource: ScheduleTriggerSource = 'auto'
): Promise<{
  schedule: ScheduledAutomation;
  run: ScheduleRunRecord;
  alert: ScheduleTickAlert;
} | null> {
  const schedule = getScheduledAutomationById(scheduleId);
  if (!schedule) return null;

  const startedAtMs = Date.now();
  const now = new Date(startedAtMs);
  const nowIso = now.toISOString();

  updateScheduledAutomation(schedule.id, { lastStatus: 'running', lastError: '' });

  const quietActive =
    triggerSource === 'auto' &&
    isWithinQuietHours(
      now,
      schedule.quietHoursStart,
      schedule.quietHoursEnd,
      schedule.utcOffsetMinutes
    );

  // Quiet Hours deferral for voice-only or wellbeing reminders on automatic runs
  if (
    quietActive &&
    (schedule.actionType === 'wellbeing_reminder' || schedule.deliveryMode === 'voice')
  ) {
    const nextRunAt =
      schedule.frequency === 'once'
        ? null
        : computeNextRunAt(
            {
              frequency: schedule.frequency,
              timeOfDay: schedule.timeOfDay,
              daysOfWeek: schedule.daysOfWeek,
              intervalMinutes: schedule.intervalMinutes,
              utcOffsetMinutes: schedule.utcOffsetMinutes,
              oneTimeIso: schedule.payload.oneTimeIso,
            },
            now
          );
    const run = recordScheduleRun({
      scheduleId: schedule.id,
      userId: schedule.userId,
      status: 'quiet_deferred',
      triggerSource,
      summary: 'Deferred silently due to Quiet Hours',
      outputText: 'Quiet Hours active — voice/notification alert suppressed.',
      durationMs: Date.now() - startedAtMs,
      executedAt: nowIso,
      resolvedAt: nowIso,
    });
    const updated = updateScheduledAutomation(schedule.id, {
      enabled: schedule.frequency === 'once' ? false : schedule.enabled,
      nextRunAt,
      lastRunAt: nowIso,
      lastStatus: 'quiet_deferred',
      lastResult: 'Deferred during Quiet Hours',
      missedCount: 0,
    })!;
    return {
      schedule: updated,
      run,
      alert: {
        runId: run.id,
        scheduleId: updated.id,
        scheduleName: updated.name,
        actionType: updated.actionType,
        status: 'quiet_deferred',
        deliveryMode: updated.deliveryMode,
        suppressVoice: true,
        suppressPopup: true,
        summary: run.summary,
        outputText: run.outputText,
        conversationId: null,
        confirmationPayload: null,
        executedAt: nowIso,
      },
    };
  }

  let runStatus: ScheduleRunRecord['status'] = 'success';
  let summary = '';
  let outputText = '';
  let errorMessage = '';
  let confirmationPayload: ScheduleConfirmationPayload | null = null;
  let conversationId: string | null = null;

  try {
    if (schedule.actionType === 'wellbeing_reminder') {
      outputText =
        schedule.payload.reminderMessage?.trim() ||
        schedule.payload.prompt?.trim() ||
        `${schedule.name} — একটু পানি খেয়ে নাও এবং ২ মিনিট বিশ্রাম নাও!`;
      summary = outputText.slice(0, 120);
      runStatus = 'success';
    } else if (schedule.actionType === 'morning_briefing') {
      const res = await runMorningBriefing(schedule);
      summary = res.summary;
      outputText = res.outputText;
      if (res.errorMessage) errorMessage = res.errorMessage;
      runStatus = 'success';
    } else if (schedule.actionType === 'vault_scan') {
      if (isEmergencyStopped()) {
        runStatus = 'skipped';
        summary = 'Skipped because PC Emergency Stop is active';
        outputText = summary;
      } else {
        const stats = await scanAndIndexVaultFolders({
          maxNewFiles: 100,
          maxAiTags: 2,
          runAiTagging: schedule.payload.runAiTagging !== false,
        });
        runStatus = 'success';
        summary = `Vault scanned: ${stats.newlyIndexed} new, ${stats.updatedItems} updated`;
        outputText = `Photo Vault scan completed (${stats.scannedFiles} files checked, ${stats.newlyIndexed} newly indexed).`;
      }
    } else if (schedule.actionType === 'pc_command') {
      const settings = getSettings();
      const cmdText = schedule.payload.pcCommand?.trim() || schedule.payload.prompt?.trim() || schedule.name;
      if (settings.pc_control?.enabled === false) {
        runStatus = 'failed';
        summary = 'PC Control is disabled in Settings';
        errorMessage = summary;
      } else {
        const pcRes = await tryProcessChatPcCommand(cmdText);
        if (!pcRes) {
          runStatus = 'failed';
          summary = 'No matching PC Control command recognized';
          errorMessage = `Could not parse PC action from "${cmdText}".`;
        } else if (pcRes.requiresConfirmation && pcRes.confirmationId) {
          runStatus = 'pending_approval';
          summary = `Approval required: ${pcRes.toolName || cmdText}`;
          outputText = pcRes.confirmPromptBangla || pcRes.bengaliResponse;
          confirmationPayload = {
            kind: 'pc_confirmation',
            confirmationId: pcRes.confirmationId,
            actionLabel: pcRes.toolName || 'PC Action',
            reason: pcRes.confirmPromptBangla || pcRes.bengaliResponse,
            pcCommand: cmdText,
          };
        } else if (pcRes.ok) {
          runStatus = 'success';
          summary = pcRes.bengaliResponse.slice(0, 140);
          outputText = pcRes.bengaliResponse;
        } else {
          runStatus = 'failed';
          summary = pcRes.error || pcRes.bengaliResponse;
          errorMessage = summary;
        }
      }
    } else if (schedule.actionType === 'mcp_workflow') {
      const resolvedToolName =
        schedule.payload.mcpToolName ||
        (schedule.payload.mcpToolId
          ? getMcpToolById(schedule.userId, schedule.payload.mcpToolId)?.toolName
          : undefined);
      if (schedule.payload.mcpServerId && resolvedToolName) {
        const execRes = await executeMcpTool(schedule.userId, {
          serverId: schedule.payload.mcpServerId,
          toolName: resolvedToolName,
          args: schedule.payload.mcpArgs || {},
          source: 'ai_agent',
          conversationId: null,
        });
        if (execRes.requiresConfirmation && execRes.confirmation) {
          runStatus = 'pending_approval';
          summary = `Approval required for MCP tool "${execRes.confirmation.toolName}"`;
          outputText = execRes.outputText || execRes.confirmation.reason;
          confirmationPayload = {
            kind: 'mcp_confirmation',
            confirmationId: execRes.confirmation.id,
            actionLabel: `${execRes.confirmation.serverName}: ${execRes.confirmation.toolName}`,
            reason: execRes.confirmation.reason,
            serverName: execRes.confirmation.serverName,
            toolName: execRes.confirmation.toolName,
          };
        } else if (execRes.ok) {
          runStatus = 'success';
          summary = execRes.summary || `${schedule.payload.mcpToolName || 'MCP tool'} succeeded`;
          outputText = execRes.outputText || execRes.summary;
        } else {
          runStatus = 'failed';
          summary = execRes.error || execRes.summary || 'MCP execution failed';
          errorMessage = summary;
        }
      } else {
        const aiMcp = await runScheduledAiPrompt(schedule, true);
        runStatus = aiMcp.status;
        summary = aiMcp.summary;
        outputText = aiMcp.outputText;
        errorMessage = aiMcp.errorMessage || '';
        confirmationPayload = aiMcp.confirmationPayload ?? null;
      }
    } else {
      // ai_prompt
      const aiRes = await runScheduledAiPrompt(schedule, true);
      runStatus = aiRes.status;
      summary = aiRes.summary;
      outputText = aiRes.outputText;
      errorMessage = aiRes.errorMessage || '';
      confirmationPayload = aiRes.confirmationPayload ?? null;
    }
  } catch (err) {
    runStatus = 'failed';
    errorMessage = err instanceof Error ? err.message : 'Scheduled execution failed.';
    summary = errorMessage;
  }

  // Deliver to chat if requested and meaningful output exists
  if (
    (schedule.deliveryMode === 'chat' || schedule.deliveryMode === 'all') &&
    (outputText || errorMessage) &&
    runStatus !== 'skipped'
  ) {
    try {
      const convId = getOrCreateBriefingConversation(schedule.payload.conversationId);
      conversationId = convId;
      const chatText =
        runStatus === 'failed'
          ? `[Scheduled: ${schedule.name}] Failed: ${errorMessage}`
          : runStatus === 'pending_approval'
            ? `[Scheduled: ${schedule.name}] Waiting for your approval:\n${outputText}`
            : `[Scheduled: ${schedule.name}]\n${outputText}`;
      addMessage({
        conversationId: convId,
        role: 'assistant',
        content: chatText,
        emotion: runStatus === 'failed' ? 'sad' : runStatus === 'pending_approval' ? 'thinking' : 'happy',
        intent: `schedule:${schedule.actionType}`,
        taskStatus: runStatus,
        model: 'kitsu-scheduler',
      });
    } catch {
      // non-fatal chat delivery error
    }
  }

  const nextRunAt =
    schedule.frequency === 'once'
      ? null
      : schedule.frequency === 'startup'
        ? null
        : computeNextRunAt(
            {
              frequency: schedule.frequency,
              timeOfDay: schedule.timeOfDay,
              daysOfWeek: schedule.daysOfWeek,
              intervalMinutes: schedule.intervalMinutes,
              utcOffsetMinutes: schedule.utcOffsetMinutes,
              oneTimeIso: schedule.payload.oneTimeIso,
            },
            now
          );

  const durationMs = Date.now() - startedAtMs;
  const run = recordScheduleRun({
    scheduleId: schedule.id,
    userId: schedule.userId,
    status: runStatus,
    triggerSource,
    summary: summary || schedule.name,
    outputText,
    errorMessage,
    confirmationPayload,
    conversationId,
    durationMs,
    executedAt: nowIso,
    resolvedAt: runStatus === 'pending_approval' ? null : nowIso,
  });

  const updated = updateScheduledAutomation(schedule.id, {
    enabled: schedule.frequency === 'once' ? false : schedule.enabled,
    nextRunAt,
    lastRunAt: nowIso,
    lastStatus: runStatus,
    lastResult: (outputText || summary).slice(0, 1800),
    lastError: errorMessage,
    missedCount: 0,
  })!;

  addLog(
    runStatus === 'failed' ? 'warn' : 'info',
    'scheduler',
    `[${triggerSource}] ${updated.name} -> ${runStatus}`,
    summary || errorMessage || null
  );

  return {
    schedule: updated,
    run,
    alert: {
      runId: run.id,
      scheduleId: updated.id,
      scheduleName: updated.name,
      actionType: updated.actionType,
      status: runStatus,
      deliveryMode: updated.deliveryMode,
      suppressVoice: quietActive || updated.deliveryMode === 'chat' || updated.deliveryMode === 'notification',
      suppressPopup: quietActive || updated.deliveryMode === 'chat',
      summary: run.summary,
      outputText: run.outputText || run.errorMessage,
      conversationId,
      confirmationPayload,
      executedAt: nowIso,
    },
  };
}

let automationSweepRunning = false;
const bufferedTickAlerts: ScheduleTickAlert[] = [];

export function drainBufferedScheduleAlerts(): ScheduleTickAlert[] {
  if (bufferedTickAlerts.length === 0) return [];
  return bufferedTickAlerts.splice(0, bufferedTickAlerts.length);
}

function getGraceWindowMs(schedule: ScheduledAutomation): number {
  if (schedule.frequency === 'interval') {
    return Math.max(5 * 60_000, schedule.intervalMinutes * 60_000);
  }
  if (schedule.frequency === 'daily' || schedule.frequency === 'weekly') {
    return 30 * 60_000;
  }
  // One-time tasks should always fire even if the app opened a bit late
  return Number.POSITIVE_INFINITY;
}

export async function processDueAutomations(options?: {
  now?: Date;
  maxToRun?: number;
  bufferAlerts?: boolean;
}): Promise<{
  executed: ScheduleRunRecord[];
  missedDetected: ScheduledAutomation[];
  alerts: ScheduleTickAlert[];
}> {
  if (automationSweepRunning) {
    return { executed: [], missedDetected: [], alerts: [] };
  }
  automationSweepRunning = true;
  try {
    recoverStuckRunningAutomations();
    const now = options?.now || new Date();
    const nowMs = now.getTime();
    const dueList = listDueScheduledAutomations(nowMs);
    if (dueList.length === 0) {
      return { executed: [], missedDetected: [], alerts: [] };
    }

    const executed: ScheduleRunRecord[] = [];
    const missedDetected: ScheduledAutomation[] = [];
    const alerts: ScheduleTickAlert[] = [];
    const maxToRun = options?.maxToRun ?? 4;

    for (const sched of dueList) {
      const nextMs = sched.nextRunAt ? new Date(sched.nextRunAt).getTime() : nowMs;
      const overdueMs = Math.max(0, nowMs - nextMs);
      const graceMs = getGraceWindowMs(sched);

      if (overdueMs > graceMs) {
        const nextUpcoming = computeNextRunAt(
          {
            frequency: sched.frequency,
            timeOfDay: sched.timeOfDay,
            daysOfWeek: sched.daysOfWeek,
            intervalMinutes: sched.intervalMinutes,
            utcOffsetMinutes: sched.utcOffsetMinutes,
            oneTimeIso: sched.payload.oneTimeIso,
          },
          now
        );
        const estimatedMissed =
          sched.frequency === 'interval'
            ? Math.max(1, Math.floor(overdueMs / (sched.intervalMinutes * 60_000)))
            : 1;
        const skippedRun = recordScheduleRun({
          scheduleId: sched.id,
          userId: sched.userId,
          status: 'skipped',
          triggerSource: 'auto',
          summary: `Missed ${estimatedMissed} scheduled run(s) while offline`,
          outputText: 'Missed occurrence logged — choose Catch Up or Skip Missed in Automation Hub.',
          executedAt: now.toISOString(),
          resolvedAt: now.toISOString(),
        });
        const updatedSched = updateScheduledAutomation(sched.id, {
          nextRunAt: nextUpcoming,
          lastStatus: 'skipped',
          lastResult: skippedRun.summary,
          missedCount: sched.missedCount + estimatedMissed,
        });
        if (updatedSched) {
          missedDetected.push(updatedSched);
        }
        continue;
      }

      if (executed.length >= maxToRun) {
        continue;
      }

      const result = await executeScheduledAutomation(sched.id, 'auto');
      if (result) {
        executed.push(result.run);
        alerts.push(result.alert);
        if (options?.bufferAlerts) {
          bufferedTickAlerts.push(result.alert);
          if (bufferedTickAlerts.length > 25) {
            bufferedTickAlerts.splice(0, bufferedTickAlerts.length - 25);
          }
        }
      }
    }

    return { executed, missedDetected, alerts };
  } finally {
    automationSweepRunning = false;
  }
}

export async function runStartupAutomations(): Promise<ScheduleRunRecord[]> {
  recoverStuckRunningAutomations();
  const list = listStartupScheduledAutomations();
  const runs: ScheduleRunRecord[] = [];
  for (const sched of list.slice(0, 3)) {
    const res = await executeScheduledAutomation(sched.id, 'startup');
    if (res) {
      runs.push(res.run);
      bufferedTickAlerts.push(res.alert);
    }
  }
  return runs;
}

export async function recoverMissedAutomation(
  scheduleId: string,
  decision: 'catchup' | 'skip'
): Promise<{
  schedule: ScheduledAutomation | null;
  run?: ScheduleRunRecord;
  alert?: ScheduleTickAlert;
}> {
  const sched = getScheduledAutomationById(scheduleId);
  if (!sched) return { schedule: null };

  if (decision === 'skip') {
    const nowIso = new Date().toISOString();
    const run = recordScheduleRun({
      scheduleId: sched.id,
      userId: sched.userId,
      status: 'skipped',
      triggerSource: 'auto',
      summary: `Skipped ${sched.missedCount || 1} missed run(s)`,
      outputText: 'Missed run(s) dismissed by user.',
      durationMs: 0,
      executedAt: nowIso,
      resolvedAt: nowIso,
    });
    const updated = updateScheduledAutomation(scheduleId, {
      missedCount: 0,
    });
    return { schedule: updated, run };
  }

  const res = await executeScheduledAutomation(scheduleId, 'catchup');
  if (!res) return { schedule: sched };
  return {
    schedule: res.schedule,
    run: res.run,
    alert: res.alert,
  };
}

export async function resolveSchedulePendingApproval(
  runId: string,
  decision: 'approve' | 'reject'
): Promise<{
  ok: boolean;
  run: ScheduleRunRecord | null;
  schedule: ScheduledAutomation | null;
  error?: string;
}> {
  const run = getScheduleRunById(runId);
  if (!run) {
    return { ok: false, run: null, schedule: null, error: 'Schedule run not found.' };
  }
  if (run.status !== 'pending_approval' || !run.confirmationPayload) {
    return {
      ok: false,
      run,
      schedule: getScheduledAutomationById(run.scheduleId),
      error: 'This schedule run is not awaiting approval.',
    };
  }

  const nowIso = new Date().toISOString();
  const conf = run.confirmationPayload;

  if (decision === 'reject') {
    if (conf.kind === 'pc_confirmation') {
      await resolvePendingPcConfirmation({
        confirmationId: conf.confirmationId,
        approved: false,
      }).catch(() => {});
    } else {
      await resolveMcpToolConfirmation(run.userId, conf.confirmationId, 'reject').catch(() => {});
    }
    const updatedRun = updateScheduleRun(run.id, {
      status: 'skipped',
      summary: `Rejected by user (${conf.actionLabel})`,
      outputText: 'Action cancelled by user.',
      resolvedAt: nowIso,
    });
    const updatedSched = updateScheduledAutomation(run.scheduleId, {
      lastStatus: 'skipped',
      lastResult: 'Pending action skipped by user',
    });
    return { ok: true, run: updatedRun, schedule: updatedSched };
  }

  try {
    if (conf.kind === 'pc_confirmation') {
      const pcRes = await resolvePendingPcConfirmation({
        confirmationId: conf.confirmationId,
        approved: true,
      });
      const updatedRun = updateScheduleRun(run.id, {
        status: pcRes.ok ? 'success' : 'failed',
        summary: pcRes.ok
          ? `Approved & executed: ${conf.actionLabel}`
          : pcRes.error || pcRes.bengaliResponse,
        outputText: pcRes.bengaliResponse,
        errorMessage: pcRes.ok ? '' : pcRes.error || pcRes.bengaliResponse,
        resolvedAt: nowIso,
      });
      const updatedSched = updateScheduledAutomation(run.scheduleId, {
        lastStatus: pcRes.ok ? 'success' : 'failed',
        lastResult: pcRes.bengaliResponse,
        lastError: pcRes.ok ? '' : pcRes.error || '',
      });
      return {
        ok: pcRes.ok,
        run: updatedRun,
        schedule: updatedSched,
        error: pcRes.ok ? undefined : pcRes.error,
      };
    }

    const mcpRes = await resolveMcpToolConfirmation(
      run.userId,
      conf.confirmationId,
      'approve'
    );
    const updatedRun = updateScheduleRun(run.id, {
      status: mcpRes.ok ? 'success' : 'failed',
      summary: mcpRes.ok
        ? `Approved & executed: ${conf.actionLabel}`
        : mcpRes.error || 'MCP execution failed',
      outputText: mcpRes.execution?.outputText || mcpRes.execution?.summary || '',
      errorMessage: mcpRes.ok ? '' : mcpRes.error || '',
      resolvedAt: nowIso,
    });
    const updatedSched = updateScheduledAutomation(run.scheduleId, {
      lastStatus: mcpRes.ok ? 'success' : 'failed',
      lastResult: mcpRes.execution?.outputText || mcpRes.execution?.summary || '',
      lastError: mcpRes.ok ? '' : mcpRes.error || '',
    });
    return {
      ok: mcpRes.ok,
      run: updatedRun,
      schedule: updatedSched,
      error: mcpRes.ok ? undefined : mcpRes.error,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Approval execution failed.';
    const updatedRun = updateScheduleRun(run.id, {
      status: 'failed',
      summary: errMsg,
      errorMessage: errMsg,
      resolvedAt: nowIso,
    });
    const updatedSched = updateScheduledAutomation(run.scheduleId, {
      lastStatus: 'failed',
      lastError: errMsg,
    });
    return {
      ok: false,
      run: updatedRun,
      schedule: updatedSched,
      error: errMsg,
    };
  }
}

export function createScheduleFromDraft(params: {
  userId?: string;
  name: string;
  description?: string;
  actionType: ScheduleActionType;
  frequency: ScheduleFrequency;
  timeOfDay?: string;
  daysOfWeek?: number[];
  intervalMinutes?: number;
  timezone?: string;
  utcOffsetMinutes?: number;
  payload?: SchedulePayload;
  deliveryMode?: ScheduleDeliveryMode;
  quietHoursStart?: string;
  quietHoursEnd?: string;
  enabled?: boolean;
}): ScheduledAutomation {
  const offset = Number.isFinite(params.utcOffsetMinutes) ? params.utcOffsetMinutes! : 0;
  const enabled = params.enabled !== false;
  const nextRunAt = enabled
    ? computeNextRunAt({
        frequency: params.frequency,
        timeOfDay: params.timeOfDay,
        daysOfWeek: params.daysOfWeek,
        intervalMinutes: params.intervalMinutes,
        utcOffsetMinutes: offset,
        oneTimeIso: params.payload?.oneTimeIso,
      })
    : null;

  return createScheduledAutomation({
    ...params,
    utcOffsetMinutes: offset,
    nextRunAt,
  });
}

export function listSchedulesOverview(userId?: string): {
  schedules: ScheduledAutomation[];
  runs: ScheduleRunRecord[];
  pendingApprovals: ScheduleRunRecord[];
  missedSchedules: ScheduledAutomation[];
} {
  const schedules = listScheduledAutomations(userId);
  const runs = listScheduleRuns({ userId, limit: 40 });
  const pendingApprovals = listScheduleRuns({ userId, status: 'pending_approval', limit: 20 });
  const missedSchedules = schedules.filter((s) => s.missedCount > 0);
  return {
    schedules,
    runs,
    pendingApprovals,
    missedSchedules,
  };
}
