import crypto from 'node:crypto';
import { getDb } from './db.ts';
import type {
  ScheduleActionType,
  ScheduleConfirmationPayload,
  ScheduleDeliveryMode,
  ScheduleFrequency,
  ScheduleLastStatus,
  SchedulePayload,
  ScheduleRunRecord,
  ScheduleRunStatus,
  ScheduleTriggerSource,
  ScheduledAutomation,
} from '../src/types/kitsu.ts';

interface RawScheduleRow {
  id: string;
  user_id: string;
  name: string;
  description: string;
  action_type: ScheduleActionType;
  frequency: ScheduleFrequency;
  time_of_day: string;
  days_of_week_json: string;
  interval_minutes: number;
  timezone: string;
  utc_offset_minutes: number;
  payload_json: string;
  delivery_mode: ScheduleDeliveryMode;
  quiet_hours_start: string;
  quiet_hours_end: string;
  enabled: number;
  next_run_at: string | null;
  last_run_at: string | null;
  last_status: ScheduleLastStatus;
  last_result: string;
  last_error: string;
  missed_count: number;
  created_at: string;
  updated_at: string;
}

interface RawScheduleRunRow {
  id: string;
  schedule_id: string;
  user_id: string;
  status: ScheduleRunStatus;
  trigger_source: ScheduleTriggerSource;
  summary: string;
  output_text: string;
  error_message: string;
  confirmation_payload_json: string;
  conversation_id: string | null;
  duration_ms: number;
  executed_at: string;
  resolved_at: string | null;
  schedule_name?: string | null;
  action_type?: ScheduleActionType | null;
}

export const VALID_SCHEDULE_ACTION_TYPES = new Set<ScheduleActionType>([
  'morning_briefing',
  'ai_prompt',
  'pc_command',
  'mcp_workflow',
  'wellbeing_reminder',
  'vault_scan',
]);

export const VALID_SCHEDULE_FREQUENCIES = new Set<ScheduleFrequency>([
  'once',
  'daily',
  'weekly',
  'interval',
  'startup',
]);

export const VALID_SCHEDULE_DELIVERY_MODES = new Set<ScheduleDeliveryMode>([
  'chat',
  'notification',
  'voice',
  'all',
]);

function safeParseJson<T>(raw: string, fallback: T): T {
  if (!raw || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeDaysOfWeek(raw: unknown): number[] {
  const arr = Array.isArray(raw) ? raw : [];
  const unique = new Set<number>();
  for (const item of arr) {
    const n = Number(item);
    if (Number.isInteger(n) && n >= 0 && n <= 6) {
      unique.add(n);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

export function normalizeHHMM(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  if (!match) return fallback;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

function mapScheduleRow(row: RawScheduleRow): ScheduledAutomation {
  const days = normalizeDaysOfWeek(safeParseJson<unknown[]>(row.days_of_week_json, []));
  const payload = safeParseJson<SchedulePayload>(row.payload_json, {});
  return {
    id: row.id,
    userId: row.user_id || 'default',
    name: row.name,
    description: row.description || '',
    actionType: VALID_SCHEDULE_ACTION_TYPES.has(row.action_type) ? row.action_type : 'ai_prompt',
    frequency: VALID_SCHEDULE_FREQUENCIES.has(row.frequency) ? row.frequency : 'daily',
    timeOfDay: normalizeHHMM(row.time_of_day, '08:00') || '08:00',
    daysOfWeek: days,
    intervalMinutes: Math.max(1, Math.min(10080, Number(row.interval_minutes) || 60)),
    timezone: row.timezone || 'UTC',
    utcOffsetMinutes: Number.isFinite(Number(row.utc_offset_minutes))
      ? Math.max(-720, Math.min(840, Math.round(Number(row.utc_offset_minutes))))
      : 0,
    payload: payload && typeof payload === 'object' ? payload : {},
    deliveryMode: VALID_SCHEDULE_DELIVERY_MODES.has(row.delivery_mode) ? row.delivery_mode : 'all',
    quietHoursStart: normalizeHHMM(row.quiet_hours_start, ''),
    quietHoursEnd: normalizeHHMM(row.quiet_hours_end, ''),
    enabled: Boolean(row.enabled),
    nextRunAt: row.next_run_at ?? null,
    lastRunAt: row.last_run_at ?? null,
    lastStatus: row.last_status || 'idle',
    lastResult: row.last_result || '',
    lastError: row.last_error || '',
    missedCount: Math.max(0, Number(row.missed_count || 0)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapScheduleRunRow(row: RawScheduleRunRow): ScheduleRunRecord {
  const conf = safeParseJson<ScheduleConfirmationPayload | null>(
    row.confirmation_payload_json,
    null
  );
  return {
    id: row.id,
    scheduleId: row.schedule_id,
    scheduleName: row.schedule_name || undefined,
    actionType: row.action_type || undefined,
    userId: row.user_id || 'default',
    status: row.status,
    triggerSource: row.trigger_source,
    summary: row.summary || '',
    outputText: row.output_text || '',
    errorMessage: row.error_message || '',
    confirmationPayload: conf && typeof conf === 'object' ? conf : null,
    conversationId: row.conversation_id ?? null,
    durationMs: Math.max(0, Number(row.duration_ms || 0)),
    executedAt: row.executed_at,
    resolvedAt: row.resolved_at ?? null,
  };
}

export function listScheduledAutomations(userId?: string): ScheduledAutomation[] {
  const db = getDb();
  const rows = userId
    ? (db
        .prepare(
          `SELECT * FROM scheduled_automations
           WHERE user_id = ?
           ORDER BY enabled DESC, CASE WHEN next_run_at IS NULL THEN 1 ELSE 0 END ASC, next_run_at ASC, created_at DESC`
        )
        .all(userId) as unknown as RawScheduleRow[])
    : (db
        .prepare(
          `SELECT * FROM scheduled_automations
           ORDER BY enabled DESC, CASE WHEN next_run_at IS NULL THEN 1 ELSE 0 END ASC, next_run_at ASC, created_at DESC`
        )
        .all() as unknown as RawScheduleRow[]);
  return rows.map(mapScheduleRow);
}

export function getScheduledAutomationById(id: string): ScheduledAutomation | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM scheduled_automations WHERE id = ?')
    .get(id) as unknown as RawScheduleRow | undefined;
  return row ? mapScheduleRow(row) : null;
}

export function createScheduledAutomation(input: {
  id?: string;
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
  nextRunAt?: string | null;
}): ScheduledAutomation {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const id = input.id?.trim() || `sched-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  const actionType = VALID_SCHEDULE_ACTION_TYPES.has(input.actionType)
    ? input.actionType
    : 'ai_prompt';
  const frequency = VALID_SCHEDULE_FREQUENCIES.has(input.frequency) ? input.frequency : 'daily';
  const timeOfDay = normalizeHHMM(input.timeOfDay, '08:00') || '08:00';
  const days = normalizeDaysOfWeek(input.daysOfWeek);
  const intervalMinutes = Math.max(1, Math.min(10080, Math.round(input.intervalMinutes ?? 60)));
  const timezone = (input.timezone || 'UTC').trim().slice(0, 80) || 'UTC';
  const utcOffsetMinutes = Number.isFinite(input.utcOffsetMinutes)
    ? Math.max(-720, Math.min(840, Math.round(input.utcOffsetMinutes!)))
    : 0;
  const deliveryMode =
    input.deliveryMode && VALID_SCHEDULE_DELIVERY_MODES.has(input.deliveryMode)
      ? input.deliveryMode
      : 'all';
  const quietStart = normalizeHHMM(input.quietHoursStart, '');
  const quietEnd = normalizeHHMM(input.quietHoursEnd, '');
  const enabled = input.enabled !== false ? 1 : 0;
  const payloadJson = JSON.stringify(input.payload && typeof input.payload === 'object' ? input.payload : {});

  db.prepare(
    `INSERT INTO scheduled_automations (
      id, user_id, name, description, action_type, frequency, time_of_day,
      days_of_week_json, interval_minutes, timezone, utc_offset_minutes,
      payload_json, delivery_mode, quiet_hours_start, quiet_hours_end,
      enabled, next_run_at, last_run_at, last_status, last_result, last_error,
      missed_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'idle', '', '', 0, ?, ?)`
  ).run(
    id,
    (input.userId || 'default').trim() || 'default',
    input.name.trim().slice(0, 140),
    (input.description || '').trim().slice(0, 400),
    actionType,
    frequency,
    timeOfDay,
    JSON.stringify(days),
    intervalMinutes,
    timezone,
    utcOffsetMinutes,
    payloadJson,
    deliveryMode,
    quietStart,
    quietEnd,
    enabled,
    input.nextRunAt ?? null,
    nowIso,
    nowIso
  );

  return getScheduledAutomationById(id)!;
}

export function updateScheduledAutomation(
  id: string,
  updates: Partial<{
    name: string;
    description: string;
    actionType: ScheduleActionType;
    frequency: ScheduleFrequency;
    timeOfDay: string;
    daysOfWeek: number[];
    intervalMinutes: number;
    timezone: string;
    utcOffsetMinutes: number;
    payload: SchedulePayload;
    deliveryMode: ScheduleDeliveryMode;
    quietHoursStart: string;
    quietHoursEnd: string;
    enabled: boolean;
    nextRunAt: string | null;
    lastRunAt: string | null;
    lastStatus: ScheduleLastStatus;
    lastResult: string;
    lastError: string;
    missedCount: number;
  }>
): ScheduledAutomation | null {
  const existing = getScheduledAutomationById(id);
  if (!existing) return null;
  const db = getDb();
  const nowIso = new Date().toISOString();

  const nextName =
    typeof updates.name === 'string' && updates.name.trim()
      ? updates.name.trim().slice(0, 140)
      : existing.name;
  const nextDesc =
    typeof updates.description === 'string'
      ? updates.description.trim().slice(0, 400)
      : existing.description;
  const nextAction =
    updates.actionType && VALID_SCHEDULE_ACTION_TYPES.has(updates.actionType)
      ? updates.actionType
      : existing.actionType;
  const nextFreq =
    updates.frequency && VALID_SCHEDULE_FREQUENCIES.has(updates.frequency)
      ? updates.frequency
      : existing.frequency;
  const nextTime =
    updates.timeOfDay !== undefined
      ? normalizeHHMM(updates.timeOfDay, existing.timeOfDay) || existing.timeOfDay
      : existing.timeOfDay;
  const nextDays =
    updates.daysOfWeek !== undefined ? normalizeDaysOfWeek(updates.daysOfWeek) : existing.daysOfWeek;
  const nextInterval =
    typeof updates.intervalMinutes === 'number' && Number.isFinite(updates.intervalMinutes)
      ? Math.max(1, Math.min(10080, Math.round(updates.intervalMinutes)))
      : existing.intervalMinutes;
  const nextTz =
    typeof updates.timezone === 'string' && updates.timezone.trim()
      ? updates.timezone.trim().slice(0, 80)
      : existing.timezone;
  const nextOffset =
    typeof updates.utcOffsetMinutes === 'number' && Number.isFinite(updates.utcOffsetMinutes)
      ? Math.max(-720, Math.min(840, Math.round(updates.utcOffsetMinutes)))
      : existing.utcOffsetMinutes;
  const nextPayload =
    updates.payload && typeof updates.payload === 'object' ? updates.payload : existing.payload;
  const nextDelivery =
    updates.deliveryMode && VALID_SCHEDULE_DELIVERY_MODES.has(updates.deliveryMode)
      ? updates.deliveryMode
      : existing.deliveryMode;
  const nextQuietStart =
    updates.quietHoursStart !== undefined
      ? normalizeHHMM(updates.quietHoursStart, '')
      : existing.quietHoursStart;
  const nextQuietEnd =
    updates.quietHoursEnd !== undefined
      ? normalizeHHMM(updates.quietHoursEnd, '')
      : existing.quietHoursEnd;
  const nextEnabled =
    typeof updates.enabled === 'boolean' ? updates.enabled : existing.enabled;
  const nextRunAt =
    updates.nextRunAt !== undefined ? updates.nextRunAt : existing.nextRunAt;
  const nextLastRunAt =
    updates.lastRunAt !== undefined ? updates.lastRunAt : existing.lastRunAt;
  const nextLastStatus = updates.lastStatus ?? existing.lastStatus;
  const nextLastResult =
    typeof updates.lastResult === 'string' ? updates.lastResult.slice(0, 2000) : existing.lastResult;
  const nextLastError =
    typeof updates.lastError === 'string' ? updates.lastError.slice(0, 600) : existing.lastError;
  const nextMissedCount =
    typeof updates.missedCount === 'number' && Number.isFinite(updates.missedCount)
      ? Math.max(0, Math.round(updates.missedCount))
      : existing.missedCount;

  db.prepare(
    `UPDATE scheduled_automations
     SET name = ?, description = ?, action_type = ?, frequency = ?, time_of_day = ?,
         days_of_week_json = ?, interval_minutes = ?, timezone = ?, utc_offset_minutes = ?,
         payload_json = ?, delivery_mode = ?, quiet_hours_start = ?, quiet_hours_end = ?,
         enabled = ?, next_run_at = ?, last_run_at = ?, last_status = ?, last_result = ?,
         last_error = ?, missed_count = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextName,
    nextDesc,
    nextAction,
    nextFreq,
    nextTime,
    JSON.stringify(nextDays),
    nextInterval,
    nextTz,
    nextOffset,
    JSON.stringify(nextPayload),
    nextDelivery,
    nextQuietStart,
    nextQuietEnd,
    nextEnabled ? 1 : 0,
    nextRunAt,
    nextLastRunAt,
    nextLastStatus,
    nextLastResult,
    nextLastError,
    nextMissedCount,
    nowIso,
    id
  );

  return getScheduledAutomationById(id);
}

export function deleteScheduledAutomation(id: string): boolean {
  const db = getDb();
  const info = db.prepare('DELETE FROM scheduled_automations WHERE id = ?').run(id);
  return Number(info.changes) > 0;
}

export function listDueScheduledAutomations(nowMs = Date.now()): ScheduledAutomation[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM scheduled_automations
       WHERE enabled = 1
         AND frequency != 'startup'
         AND last_status != 'running'
         AND next_run_at IS NOT NULL`
    )
    .all() as unknown as RawScheduleRow[];

  return rows
    .filter((row) => {
      if (!row.next_run_at) return false;
      const ms = new Date(row.next_run_at).getTime();
      return Number.isFinite(ms) && ms <= nowMs;
    })
    .sort((a, b) => new Date(a.next_run_at!).getTime() - new Date(b.next_run_at!).getTime())
    .map(mapScheduleRow);
}

export function listStartupScheduledAutomations(): ScheduledAutomation[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM scheduled_automations
       WHERE enabled = 1 AND frequency = 'startup' AND last_status != 'running'
       ORDER BY created_at ASC`
    )
    .all() as unknown as RawScheduleRow[];
  return rows.map(mapScheduleRow);
}

export function recoverStuckRunningAutomations(): number {
  const db = getDb();
  const info = db
    .prepare(
      `UPDATE scheduled_automations
       SET last_status = 'idle', updated_at = ?
       WHERE last_status = 'running'`
    )
    .run(new Date().toISOString());
  return Number(info.changes);
}

export function recordScheduleRun(input: {
  id?: string;
  scheduleId: string;
  userId?: string;
  status: ScheduleRunStatus;
  triggerSource: ScheduleTriggerSource;
  summary: string;
  outputText?: string;
  errorMessage?: string;
  confirmationPayload?: ScheduleConfirmationPayload | null;
  conversationId?: string | null;
  durationMs?: number;
  executedAt?: string;
  resolvedAt?: string | null;
}): ScheduleRunRecord {
  const db = getDb();
  const id = input.id?.trim() || `srun-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  const executedAt = input.executedAt || new Date().toISOString();

  db.prepare(
    `INSERT INTO schedule_runs (
      id, schedule_id, user_id, status, trigger_source, summary, output_text,
      error_message, confirmation_payload_json, conversation_id, duration_ms, executed_at, resolved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.scheduleId,
    (input.userId || 'default').trim() || 'default',
    input.status,
    input.triggerSource,
    input.summary.slice(0, 400),
    (input.outputText || '').slice(0, 8000),
    (input.errorMessage || '').slice(0, 600),
    input.confirmationPayload ? JSON.stringify(input.confirmationPayload) : '',
    input.conversationId ?? null,
    Math.max(0, Math.round(input.durationMs ?? 0)),
    executedAt,
    input.resolvedAt ?? null
  );

  return getScheduleRunById(id)!;
}

export function getScheduleRunById(id: string): ScheduleRunRecord | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT r.*, s.name AS schedule_name, s.action_type AS action_type
       FROM schedule_runs r
       LEFT JOIN scheduled_automations s ON s.id = r.schedule_id
       WHERE r.id = ?`
    )
    .get(id) as unknown as RawScheduleRunRow | undefined;
  return row ? mapScheduleRunRow(row) : null;
}

export function updateScheduleRun(
  id: string,
  updates: Partial<{
    status: ScheduleRunStatus;
    summary: string;
    outputText: string;
    errorMessage: string;
    resolvedAt: string | null;
    durationMs: number;
  }>
): ScheduleRunRecord | null {
  const existing = getScheduleRunById(id);
  if (!existing) return null;
  const db = getDb();
  db.prepare(
    `UPDATE schedule_runs
     SET status = ?, summary = ?, output_text = ?, error_message = ?, resolved_at = ?, duration_ms = ?
     WHERE id = ?`
  ).run(
    updates.status ?? existing.status,
    typeof updates.summary === 'string' ? updates.summary.slice(0, 400) : existing.summary,
    typeof updates.outputText === 'string' ? updates.outputText.slice(0, 8000) : existing.outputText,
    typeof updates.errorMessage === 'string' ? updates.errorMessage.slice(0, 600) : existing.errorMessage,
    updates.resolvedAt !== undefined ? updates.resolvedAt : existing.resolvedAt,
    typeof updates.durationMs === 'number' ? Math.max(0, Math.round(updates.durationMs)) : existing.durationMs,
    id
  );
  return getScheduleRunById(id);
}

export function listScheduleRuns(options?: {
  userId?: string;
  scheduleId?: string;
  status?: ScheduleRunStatus;
  limit?: number;
}): ScheduleRunRecord[] {
  const db = getDb();
  const limit = Math.min(200, Math.max(1, Math.round(options?.limit ?? 40)));
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (options?.userId) {
    clauses.push('r.user_id = ?');
    params.push(options.userId);
  }
  if (options?.scheduleId) {
    clauses.push('r.schedule_id = ?');
    params.push(options.scheduleId);
  }
  if (options?.status) {
    clauses.push('r.status = ?');
    params.push(options.status);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  params.push(limit);

  const rows = db
    .prepare(
      `SELECT r.*, s.name AS schedule_name, s.action_type AS action_type
       FROM schedule_runs r
       LEFT JOIN scheduled_automations s ON s.id = r.schedule_id
       ${whereSql}
       ORDER BY r.executed_at DESC
       LIMIT ?`
    )
    .all(...params) as unknown as RawScheduleRunRow[];

  return rows.map(mapScheduleRunRow);
}

export function updateAutomationTimezoneForUser(
  userId: string,
  timezone: string,
  utcOffsetMinutes: number
): void {
  const db = getDb();
  const safeTz = timezone.trim().slice(0, 80);
  const safeOffset = Math.max(-720, Math.min(840, Math.round(utcOffsetMinutes)));
  if (!safeTz) return;
  db.prepare(
    `UPDATE scheduled_automations
     SET timezone = ?, utc_offset_minutes = ?, updated_at = ?
     WHERE user_id = ? AND (timezone = 'UTC' OR timezone = '')`
  ).run(safeTz, safeOffset, new Date().toISOString(), userId);
}
