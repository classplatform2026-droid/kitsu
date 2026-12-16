import type express from 'express';
import {
  deleteScheduledAutomation,
  getScheduleRunById,
  getScheduledAutomationById,
  normalizeHHMM,
  updateAutomationTimezoneForUser,
  updateScheduledAutomation,
  VALID_SCHEDULE_ACTION_TYPES,
  VALID_SCHEDULE_DELIVERY_MODES,
  VALID_SCHEDULE_FREQUENCIES,
} from '../../../database/scheduleDb.ts';
import type {
  ClientTimeContext,
  ScheduleActionType,
  ScheduleDeliveryMode,
  ScheduleFrequency,
  SchedulePayload,
  ScheduledAutomation,
} from '../../types/kitsu.ts';
import { resolveOrCreateMcpUser } from '../mcp/mcpUserSession.ts';
import {
  computeNextRunAt,
  createScheduleFromDraft,
  drainBufferedScheduleAlerts,
  executeScheduledAutomation,
  listSchedulesOverview,
  parseNaturalScheduleCommand,
  processDueAutomations,
  recoverMissedAutomation,
  resolveSchedulePendingApproval,
  runStartupAutomations,
} from './automationScheduler.ts';
import {
  processDueScheduledTasks,
  setSchedulerClientTimeHint,
} from '../tasks/taskScheduler.ts';

function sanitizePayload(raw: unknown): SchedulePayload {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: SchedulePayload = {};
  if (typeof obj.prompt === 'string') out.prompt = obj.prompt.trim().slice(0, 2000);
  if (typeof obj.location === 'string') out.location = obj.location.trim().slice(0, 120);
  if (typeof obj.includeWeather === 'boolean') out.includeWeather = obj.includeWeather;
  if (typeof obj.includeNews === 'boolean') out.includeNews = obj.includeNews;
  if (typeof obj.includeTasks === 'boolean') out.includeTasks = obj.includeTasks;
  if (typeof obj.includeNotes === 'boolean') out.includeNotes = obj.includeNotes;
  if (typeof obj.includeMemories === 'boolean') out.includeMemories = obj.includeMemories;
  if (typeof obj.pcCommand === 'string') out.pcCommand = obj.pcCommand.trim().slice(0, 500);
  if (typeof obj.mcpServerId === 'string') out.mcpServerId = obj.mcpServerId.trim().slice(0, 120);
  if (typeof obj.mcpToolId === 'string') out.mcpToolId = obj.mcpToolId.trim().slice(0, 120);
  if (typeof obj.mcpToolName === 'string') out.mcpToolName = obj.mcpToolName.trim().slice(0, 140);
  if (obj.mcpArgs && typeof obj.mcpArgs === 'object' && !Array.isArray(obj.mcpArgs)) {
    out.mcpArgs = obj.mcpArgs as Record<string, unknown>;
  }
  if (typeof obj.reminderMessage === 'string') {
    out.reminderMessage = obj.reminderMessage.trim().slice(0, 600);
  }
  if (typeof obj.runAiTagging === 'boolean') out.runAiTagging = obj.runAiTagging;
  if (typeof obj.oneTimeIso === 'string' && obj.oneTimeIso.trim()) {
    const d = new Date(obj.oneTimeIso.trim());
    if (!Number.isNaN(d.getTime())) {
      out.oneTimeIso = d.toISOString();
    }
  }
  if (typeof obj.conversationId === 'string' && obj.conversationId.trim()) {
    out.conversationId = obj.conversationId.trim().slice(0, 120);
  }
  return out;
}

function canAccessUserOwnedRecord(recordUserId: string, currentUserId: string): boolean {
  return recordUserId === currentUserId || recordUserId === 'default';
}

export function registerScheduleRoutes(app: express.Express): void {
  app.get('/api/schedules', (req, res) => {
    const user = resolveOrCreateMcpUser(req, res);
    const overview = listSchedulesOverview(user.id);
    const defaultRows = listSchedulesOverview('default');

    // Merge legacy 'default' automations into response if distinct
    const seenIds = new Set(overview.schedules.map((s) => s.id));
    const schedules = [
      ...overview.schedules,
      ...defaultRows.schedules.filter((s) => !seenIds.has(s.id)),
    ];
    const seenRunIds = new Set(overview.runs.map((r) => r.id));
    const runs = [
      ...overview.runs,
      ...defaultRows.runs.filter((r) => !seenRunIds.has(r.id)),
    ].sort((a, b) => new Date(b.executedAt).getTime() - new Date(a.executedAt).getTime());

    const seenPendingIds = new Set(overview.pendingApprovals.map((r) => r.id));
    const pendingApprovals = [
      ...overview.pendingApprovals,
      ...defaultRows.pendingApprovals.filter((r) => !seenPendingIds.has(r.id)),
    ];

    res.json({
      schedules,
      runs: runs.slice(0, 50),
      pendingApprovals,
      missedSchedules: schedules.filter((s) => s.missedCount > 0),
    });
  });

  app.post('/api/schedules/parse', (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) {
      res.status(400).json({ ok: false, error: 'Command text is required.' });
      return;
    }
    const draft = parseNaturalScheduleCommand(text);
    if (!draft) {
      res.json({
        ok: false,
        error: 'Could not detect a schedule pattern. Try e.g. "প্রতিদিন সকাল ৮টায় আবহাওয়া ও নিউজ সামারি দাও" or "every 50 minutes remind me to drink water".',
      });
      return;
    }
    res.json({ ok: true, draft });
  });

  app.post('/api/schedules', (req, res) => {
    const user = resolveOrCreateMcpUser(req, res);
    const body = (req.body || {}) as Record<string, unknown>;

    const clientTime =
      body.clientTime && typeof body.clientTime === 'object'
        ? (body.clientTime as Partial<ClientTimeContext>)
        : null;
    if (clientTime) {
      setSchedulerClientTimeHint(clientTime);
    }

    // Optional natural-language one-step creation
    if (typeof body.naturalCommand === 'string' && body.naturalCommand.trim() && !body.name) {
      const parsed = parseNaturalScheduleCommand(body.naturalCommand.trim());
      if (!parsed) {
        res.status(400).json({
          error: 'Could not understand the schedule command. Please pick a frequency and action.',
        });
        return;
      }
      const timezone =
        typeof body.timezone === 'string' && body.timezone.trim()
          ? body.timezone.trim()
          : clientTime?.timeZone || 'UTC';
      const utcOffsetMinutes =
        typeof body.utcOffsetMinutes === 'number' && Number.isFinite(body.utcOffsetMinutes)
          ? body.utcOffsetMinutes
          : clientTime?.utcOffsetMinutes ?? 0;

      const created = createScheduleFromDraft({
        userId: user.id,
        name: parsed.name,
        description: parsed.description,
        actionType: parsed.actionType,
        frequency: parsed.frequency,
        timeOfDay: parsed.timeOfDay,
        daysOfWeek: parsed.daysOfWeek,
        intervalMinutes: parsed.intervalMinutes,
        timezone,
        utcOffsetMinutes,
        payload: parsed.payload,
        deliveryMode: parsed.deliveryMode,
        quietHoursStart: typeof body.quietHoursStart === 'string' ? body.quietHoursStart : '',
        quietHoursEnd: typeof body.quietHoursEnd === 'string' ? body.quietHoursEnd : '',
        enabled: body.enabled !== false,
      });
      res.status(201).json({ schedule: created });
      return;
    }

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Schedule name is required.' });
      return;
    }

    const actionType = body.actionType as ScheduleActionType;
    if (!VALID_SCHEDULE_ACTION_TYPES.has(actionType)) {
      res.status(400).json({ error: 'Invalid schedule actionType.' });
      return;
    }

    const frequency = body.frequency as ScheduleFrequency;
    if (!VALID_SCHEDULE_FREQUENCIES.has(frequency)) {
      res.status(400).json({ error: 'Invalid schedule frequency.' });
      return;
    }

    const deliveryMode: ScheduleDeliveryMode =
      typeof body.deliveryMode === 'string' &&
      VALID_SCHEDULE_DELIVERY_MODES.has(body.deliveryMode as ScheduleDeliveryMode)
        ? (body.deliveryMode as ScheduleDeliveryMode)
        : 'all';

    const timeOfDay = normalizeHHMM(body.timeOfDay, '08:00') || '08:00';
    const daysOfWeek = Array.isArray(body.daysOfWeek)
      ? body.daysOfWeek.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      : [];
    const intervalMinutes =
      typeof body.intervalMinutes === 'number' && Number.isFinite(body.intervalMinutes)
        ? Math.max(1, Math.min(10080, Math.round(body.intervalMinutes)))
        : 60;
    const timezone =
      typeof body.timezone === 'string' && body.timezone.trim()
        ? body.timezone.trim()
        : clientTime?.timeZone || 'UTC';
    const utcOffsetMinutes =
      typeof body.utcOffsetMinutes === 'number' && Number.isFinite(body.utcOffsetMinutes)
        ? Math.max(-720, Math.min(840, Math.round(body.utcOffsetMinutes)))
        : clientTime?.utcOffsetMinutes ?? 0;

    const created = createScheduleFromDraft({
      userId: user.id,
      name,
      description: typeof body.description === 'string' ? body.description : '',
      actionType,
      frequency,
      timeOfDay,
      daysOfWeek,
      intervalMinutes,
      timezone,
      utcOffsetMinutes,
      payload: sanitizePayload(body.payload),
      deliveryMode,
      quietHoursStart: typeof body.quietHoursStart === 'string' ? body.quietHoursStart : '',
      quietHoursEnd: typeof body.quietHoursEnd === 'string' ? body.quietHoursEnd : '',
      enabled: body.enabled !== false,
    });

    res.status(201).json({ schedule: created });
  });

  app.patch('/api/schedules/:id', (req, res) => {
    const user = resolveOrCreateMcpUser(req, res);
    const existing = getScheduledAutomationById(req.params.id);
    if (!existing || !canAccessUserOwnedRecord(existing.userId, user.id)) {
      res.status(404).json({ error: 'Schedule not found.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const updates: Parameters<typeof updateScheduledAutomation>[1] = {};

    if (typeof body.name === 'string') {
      if (!body.name.trim()) {
        res.status(400).json({ error: 'Schedule name cannot be empty.' });
        return;
      }
      updates.name = body.name.trim();
    }
    if (typeof body.description === 'string') updates.description = body.description;
    if (body.actionType !== undefined) {
      if (!VALID_SCHEDULE_ACTION_TYPES.has(body.actionType as ScheduleActionType)) {
        res.status(400).json({ error: 'Invalid schedule actionType.' });
        return;
      }
      updates.actionType = body.actionType as ScheduleActionType;
    }
    if (body.frequency !== undefined) {
      if (!VALID_SCHEDULE_FREQUENCIES.has(body.frequency as ScheduleFrequency)) {
        res.status(400).json({ error: 'Invalid schedule frequency.' });
        return;
      }
      updates.frequency = body.frequency as ScheduleFrequency;
    }
    if (body.timeOfDay !== undefined) {
      const normalized = normalizeHHMM(body.timeOfDay, '');
      if (!normalized) {
        res.status(400).json({ error: 'timeOfDay must be HH:MM (24-hour).' });
        return;
      }
      updates.timeOfDay = normalized;
    }
    if (Array.isArray(body.daysOfWeek)) {
      updates.daysOfWeek = body.daysOfWeek
        .map(Number)
        .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
    }
    if (typeof body.intervalMinutes === 'number' && Number.isFinite(body.intervalMinutes)) {
      updates.intervalMinutes = Math.max(1, Math.min(10080, Math.round(body.intervalMinutes)));
    }
    if (typeof body.timezone === 'string' && body.timezone.trim()) {
      updates.timezone = body.timezone.trim();
    }
    if (typeof body.utcOffsetMinutes === 'number' && Number.isFinite(body.utcOffsetMinutes)) {
      updates.utcOffsetMinutes = Math.max(-720, Math.min(840, Math.round(body.utcOffsetMinutes)));
    }
    if (body.payload !== undefined) {
      updates.payload = sanitizePayload(body.payload);
    }
    if (body.deliveryMode !== undefined) {
      if (!VALID_SCHEDULE_DELIVERY_MODES.has(body.deliveryMode as ScheduleDeliveryMode)) {
        res.status(400).json({ error: 'Invalid deliveryMode.' });
        return;
      }
      updates.deliveryMode = body.deliveryMode as ScheduleDeliveryMode;
    }
    if (typeof body.quietHoursStart === 'string') {
      updates.quietHoursStart = body.quietHoursStart;
    }
    if (typeof body.quietHoursEnd === 'string') {
      updates.quietHoursEnd = body.quietHoursEnd;
    }
    if (typeof body.enabled === 'boolean') {
      updates.enabled = body.enabled;
    }

    const nextEnabled = updates.enabled ?? existing.enabled;
    const nextFreq = updates.frequency ?? existing.frequency;
    const nextTime = updates.timeOfDay ?? existing.timeOfDay;
    const nextDays = updates.daysOfWeek ?? existing.daysOfWeek;
    const nextInterval = updates.intervalMinutes ?? existing.intervalMinutes;
    const nextOffset = updates.utcOffsetMinutes ?? existing.utcOffsetMinutes;
    const nextPayload = updates.payload ?? existing.payload;

    const timingChanged =
      updates.frequency !== undefined ||
      updates.timeOfDay !== undefined ||
      updates.daysOfWeek !== undefined ||
      updates.intervalMinutes !== undefined ||
      updates.utcOffsetMinutes !== undefined ||
      updates.enabled !== undefined ||
      updates.payload !== undefined;

    if (timingChanged) {
      updates.nextRunAt = nextEnabled
        ? computeNextRunAt({
            frequency: nextFreq,
            timeOfDay: nextTime,
            daysOfWeek: nextDays,
            intervalMinutes: nextInterval,
            utcOffsetMinutes: nextOffset,
            oneTimeIso: nextPayload.oneTimeIso,
          })
        : null;
      if (nextEnabled) {
        updates.missedCount = 0;
      }
    }

    const updated = updateScheduledAutomation(existing.id, updates);
    res.json({ schedule: updated });
  });

  app.delete('/api/schedules/:id', (req, res) => {
    const user = resolveOrCreateMcpUser(req, res);
    const existing = getScheduledAutomationById(req.params.id);
    if (!existing || !canAccessUserOwnedRecord(existing.userId, user.id)) {
      res.status(404).json({ error: 'Schedule not found.' });
      return;
    }
    deleteScheduledAutomation(existing.id);
    res.json({ ok: true });
  });

  app.post('/api/schedules/:id/run', async (req, res) => {
    try {
      const user = resolveOrCreateMcpUser(req, res);
      const existing = getScheduledAutomationById(req.params.id);
      if (!existing || !canAccessUserOwnedRecord(existing.userId, user.id)) {
        res.status(404).json({ error: 'Schedule not found.' });
        return;
      }
      const outcome = await executeScheduledAutomation(existing.id, 'manual');
      if (!outcome) {
        res.status(404).json({ error: 'Schedule not found.' });
        return;
      }
      res.json({
        ok: outcome.run.status !== 'failed',
        schedule: outcome.schedule,
        run: outcome.run,
        alert: outcome.alert,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Run failed.' });
    }
  });

  app.post('/api/schedules/:id/recover', async (req, res) => {
    try {
      const user = resolveOrCreateMcpUser(req, res);
      const existing = getScheduledAutomationById(req.params.id);
      if (!existing || !canAccessUserOwnedRecord(existing.userId, user.id)) {
        res.status(404).json({ error: 'Schedule not found.' });
        return;
      }
      const decision = req.body?.decision === 'catchup' ? 'catchup' : 'skip';
      const outcome = await recoverMissedAutomation(existing.id, decision);
      res.json({ ok: true, ...outcome });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Recovery failed.' });
    }
  });

  app.post('/api/schedules/runs/:runId/resolve', async (req, res) => {
    try {
      const user = resolveOrCreateMcpUser(req, res);
      const run = getScheduleRunById(req.params.runId);
      if (!run || !canAccessUserOwnedRecord(run.userId, user.id)) {
        res.status(404).json({ error: 'Schedule run not found.' });
        return;
      }
      const decision = req.body?.decision === 'approve' ? 'approve' : 'reject';
      const outcome = await resolveSchedulePendingApproval(run.id, decision);
      if (!outcome.ok && outcome.error && !outcome.run) {
        res.status(400).json(outcome);
        return;
      }
      res.json(outcome);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Approval resolution failed.' });
    }
  });

  app.post('/api/schedules/tick', async (req, res) => {
    try {
      const user = resolveOrCreateMcpUser(req, res);
      const clientTime =
        req.body?.clientTime && typeof req.body.clientTime === 'object'
          ? (req.body.clientTime as Partial<ClientTimeContext>)
          : null;

      if (clientTime) {
        setSchedulerClientTimeHint(clientTime);
        if (typeof clientTime.timeZone === 'string' && clientTime.timeZone.trim()) {
          updateAutomationTimezoneForUser(
            user.id,
            clientTime.timeZone.trim(),
            clientTime.utcOffsetMinutes ?? 0
          );
        }
      }

      const includeStartup = Boolean(req.body?.startup);
      const startupRuns = includeStartup ? await runStartupAutomations() : [];
      const [dueAuto, dueTasks] = await Promise.all([
        processDueAutomations({ bufferAlerts: false }),
        processDueScheduledTasks(),
      ]);

      const bufferedAlerts = drainBufferedScheduleAlerts();
      const allAlerts = [...bufferedAlerts, ...dueAuto.alerts];

      res.json({
        ok: true,
        executedRuns: [...startupRuns, ...dueAuto.executed],
        missedDetected: dueAuto.missedDetected,
        alerts: allAlerts,
        executedTasks: dueTasks,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Scheduler tick failed.',
      });
    }
  });
}

let backgroundTimer: ReturnType<typeof setInterval> | null = null;
let backgroundStartupTimer: ReturnType<typeof setTimeout> | null = null;

export function startBackgroundScheduler(intervalMs = 20_000): () => void {
  if (process.env.KITSU_DISABLE_BACKGROUND_SCHEDULER === '1') {
    return () => {};
  }

  if (backgroundTimer) {
    clearInterval(backgroundTimer);
    backgroundTimer = null;
  }
  if (backgroundStartupTimer) {
    clearTimeout(backgroundStartupTimer);
    backgroundStartupTimer = null;
  }

  backgroundStartupTimer = setTimeout(() => {
    void Promise.all([
      runStartupAutomations(),
      processDueAutomations({ bufferAlerts: true }),
      processDueScheduledTasks(),
    ]).catch(() => {});
  }, 4500);

  backgroundTimer = setInterval(() => {
    void Promise.all([
      processDueAutomations({ bufferAlerts: true }),
      processDueScheduledTasks(),
    ]).catch(() => {});
  }, Math.max(5000, intervalMs));

  return () => {
    if (backgroundStartupTimer) {
      clearTimeout(backgroundStartupTimer);
      backgroundStartupTimer = null;
    }
    if (backgroundTimer) {
      clearInterval(backgroundTimer);
      backgroundTimer = null;
    }
  };
}
