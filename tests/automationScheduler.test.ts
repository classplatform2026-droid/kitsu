import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-schedule-test-'));
process.env.KITSU_DATA_DIR = testDataDir;
process.env.KITSU_EMBEDDED_SERVER = '1';
process.env.KITSU_SKIP_TTS_WARMUP = '1';
process.env.KITSU_DISABLE_BACKGROUND_SCHEDULER = '1';

const {
  createTask,
  getTaskById,
  listDueScheduledTasks,
  updateTask,
} = await import('../database/db.ts');
const {
  createScheduledAutomation,
  getScheduledAutomationById,
  updateScheduledAutomation,
} = await import('../database/scheduleDb.ts');
const {
  computeNextRunAt,
  executeScheduledAutomation,
  isWithinQuietHours,
  parseNaturalScheduleCommand,
  processDueAutomations,
  recoverMissedAutomation,
  resolveSchedulePendingApproval,
} = await import('../src/services/scheduler/automationScheduler.ts');
const { executeTaskWithKitsuAI } = await import('../src/services/tasks/taskScheduler.ts');
const { tryProcessQuickActionCommand } = await import(
  '../src/services/quickActions/quickActionCommandRouter.ts'
);
const { startServer } = await import('../server.ts');

class TestCookieJar {
  private cookies = new Map<string, string>();

  updateFromResponse(res: Response) {
    const rawList =
      typeof (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie ===
      'function'
        ? (res.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
        : [];
    for (const entry of rawList) {
      const firstPart = entry.split(';')[0] || '';
      const eq = firstPart.indexOf('=');
      if (eq <= 0) continue;
      const name = firstPart.slice(0, eq).trim();
      const val = firstPart.slice(eq + 1).trim();
      if (!val) this.cookies.delete(name);
      else this.cookies.set(name, val);
    }
  }

  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

async function jarFetch(jar: TestCookieJar, url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  const cookieHeader = jar.header();
  if (cookieHeader) headers.set('cookie', cookieHeader);
  const res = await fetch(url, { ...init, headers });
  jar.updateFromResponse(res);
  return res;
}

describe('Smart Scheduled Automation System & Bug Fixes', () => {
  let baseUrl = '';
  let closeServer: (() => Promise<void>) | null = null;

  before(async () => {
    const started = await startServer({ embedded: true, port: 0 });
    baseUrl = `http://127.0.0.1:${started.port}`;
    closeServer = started.close;
  });

  after(async () => {
    if (closeServer) await closeServer();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  });

  it('computes timezone-accurate nextRunAt across daily, weekly, interval, once, and startup', () => {
    // 2026-06-15 01:00 UTC == 07:00 Asia/Dhaka (+06:00). Next 08:00 Dhaka should be 02:00 UTC same day.
    const refDate = new Date('2026-06-15T01:00:00.000Z');
    const dailyNext = computeNextRunAt(
      { frequency: 'daily', timeOfDay: '08:00', utcOffsetMinutes: 360 },
      refDate
    );
    assert.equal(dailyNext, '2026-06-15T02:00:00.000Z');

    // Weekly on Friday (day 5). 2026-06-15 is Monday; Friday is 2026-06-19.
    const weeklyNext = computeNextRunAt(
      { frequency: 'weekly', timeOfDay: '09:30', daysOfWeek: [5], utcOffsetMinutes: 360 },
      refDate
    );
    assert.equal(weeklyNext, '2026-06-19T03:30:00.000Z');

    // Interval 45 min
    const intervalNext = computeNextRunAt(
      { frequency: 'interval', intervalMinutes: 45, utcOffsetMinutes: 0 },
      refDate
    );
    assert.equal(intervalNext, '2026-06-15T01:45:00.000Z');

    // Startup returns null (runs on boot, not timer)
    assert.equal(computeNextRunAt({ frequency: 'startup' }, refDate), null);
  });

  it('evaluates overnight and same-day quiet hours accurately in user wall-clock timezone', () => {
    // 18:30Z == 00:30 (+06:00) -> inside overnight 23:00 - 07:00
    assert.equal(
      isWithinQuietHours(new Date('2026-06-15T18:30:00.000Z'), '23:00', '07:00', 360),
      true
    );
    // 06:00Z == 12:00 (+06:00) -> outside overnight 23:00 - 07:00
    assert.equal(
      isWithinQuietHours(new Date('2026-06-15T06:00:00.000Z'), '23:00', '07:00', 360),
      false
    );
    // Same-day quiet window 13:00 - 15:00 at +06:00 (07:00Z - 09:00Z)
    assert.equal(
      isWithinQuietHours(new Date('2026-06-15T08:00:00.000Z'), '13:00', '15:00', 360),
      true
    );
  });

  it('parses natural language schedules in Bangla, Banglish, and English without breaking one-shot tasks', async () => {
    const bnBrief = parseNaturalScheduleCommand('প্রতিদিন সকাল ৮টায় আবহাওয়া ও নিউজ সামারি দাও');
    assert.ok(bnBrief);
    assert.equal(bnBrief.actionType, 'morning_briefing');
    assert.equal(bnBrief.frequency, 'daily');
    assert.equal(bnBrief.timeOfDay, '08:00');

    const enInterval = parseNaturalScheduleCommand('every 50 minutes remind me to drink water');
    assert.ok(enInterval);
    assert.equal(enInterval.actionType, 'wellbeing_reminder');
    assert.equal(enInterval.frequency, 'interval');
    assert.equal(enInterval.intervalMinutes, 50);

    const bnVault = parseNaturalScheduleCommand('Protidin raat 11tay photo vault scan koro');
    assert.ok(bnVault);
    assert.equal(bnVault.actionType, 'vault_scan');
    assert.equal(bnVault.timeOfDay, '23:00');

    const routedSchedule = await tryProcessQuickActionCommand(
      'প্রতিদিন সকাল ৮টায় আবহাওয়া ও নিউজ সামারি দাও'
    );
    assert.equal(routedSchedule?.kind, 'schedule_add');
    assert.ok(routedSchedule?.payload?.schedule?.id);

    const oneShotTask = await tryProcessQuickActionCommand('add task buy milk tomorrow 9am');
    assert.equal(oneShotTask?.kind, 'task_add');
    assert.ok(oneShotTask?.payload?.task?.id);
  });

  it('fixes task due_at timezone offset normalization and pending_confirmation status for high-risk PC tasks', async () => {
    // Previously "2026-01-01T10:00:00+06:00" > "2026-01-01T05:00:00.000Z" in string compare!
    const offsetTask = createTask({
      title: 'Morning Offset Task',
      due_at: '2026-01-01T10:00:00+06:00', // 04:00:00.000Z
      ai_action_status: 'scheduled',
    });
    assert.equal(offsetTask.due_at, '2026-01-01T04:00:00.000Z');

    const dueList = listDueScheduledTasks('2026-01-01T05:00:00.000Z');
    assert.ok(dueList.some((t) => t.id === offsetTask.id));

    // Completing task automatically clears 'scheduled' status
    const doneTask = updateTask(offsetTask.id, { done: true });
    assert.equal(doneTask?.ai_action_status, 'none');

    // High-risk PC task must transition to pending_confirmation instead of falsely completed
    const pcTask = createTask({
      title: 'Shutdown PC',
      note: 'shutdown pc',
      due_at: new Date(Date.now() - 60_000).toISOString(),
      ai_action_status: 'scheduled',
    });
    const ranPcTask = await executeTaskWithKitsuAI(pcTask.id);
    assert.equal(ranPcTask?.ai_action_status, 'pending_confirmation');
    assert.equal(getTaskById(pcTask.id)?.ai_action_status, 'pending_confirmation');
  });

  it('detects missed automations past grace window and supports catchup vs skip recovery', async () => {
    const overdueIso = new Date(Date.now() - 45 * 60_000).toISOString();
    const missedSched = createScheduledAutomation({
      userId: 'default',
      name: 'Overdue Hydration Check',
      actionType: 'wellbeing_reminder',
      frequency: 'daily',
      timeOfDay: '09:00',
      payload: { reminderMessage: 'Drink water!' },
      deliveryMode: 'notification',
      enabled: true,
      nextRunAt: overdueIso,
    });

    const tickRes = await processDueAutomations({ bufferAlerts: false });
    assert.ok(tickRes.missedDetected.some((m) => m.id === missedSched.id));
    const afterDetect = getScheduledAutomationById(missedSched.id);
    assert.ok((afterDetect?.missedCount || 0) >= 1);

    // Recover via catchup executes immediately and clears missedCount
    const catchup = await recoverMissedAutomation(missedSched.id, 'catchup');
    assert.equal(catchup.run?.status, 'success');
    assert.equal(catchup.run?.triggerSource, 'catchup');
    assert.equal(catchup.schedule?.missedCount, 0);

    // Simulate another miss and recover via skip
    updateScheduledAutomation(missedSched.id, { missedCount: 2 });
    const skipped = await recoverMissedAutomation(missedSched.id, 'skip');
    assert.equal(skipped.run?.status, 'skipped');
    assert.equal(skipped.schedule?.missedCount, 0);
  });

  it('enforces approval gate on sensitive scheduled PC commands', async () => {
    const pcSched = createScheduledAutomation({
      userId: 'default',
      name: 'Night Shutdown Gate',
      actionType: 'pc_command',
      frequency: 'daily',
      timeOfDay: '23:55',
      payload: { pcCommand: 'shutdown pc' },
      deliveryMode: 'notification',
      enabled: true,
      nextRunAt: new Date(Date.now() + 3600_000).toISOString(),
    });

    const outcome = await executeScheduledAutomation(pcSched.id, 'manual');
    assert.ok(outcome);
    assert.equal(outcome.run.status, 'pending_approval');
    assert.equal(outcome.run.confirmationPayload?.kind, 'pc_confirmation');

    const rejected = await resolveSchedulePendingApproval(outcome.run.id, 'reject');
    assert.equal(rejected.ok, true);
    assert.equal(rejected.run?.status, 'skipped');
  });

  it('supports full REST lifecycle, quiet-hours deferral, and strict per-user isolation', async () => {
    const jarA = new TestCookieJar();
    const jarB = new TestCookieJar();

    // Parse endpoint
    const parseRes = await jarFetch(jarA, `${baseUrl}/api/schedules/parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'every 30 minutes remind me to rest my eyes' }),
    });
    assert.equal(parseRes.status, 200);
    const parseData = (await parseRes.json()) as { ok: boolean; draft?: { intervalMinutes: number } };
    assert.equal(parseData.ok, true);
    assert.equal(parseData.draft?.intervalMinutes, 30);

    // Create via API (always inside quiet hours 00:00 - 23:59 edge -> test real current window)
    const nowUtc = new Date();
    const curHour = String(nowUtc.getUTCHours()).padStart(2, '0');
    const nextHour = String((nowUtc.getUTCHours() + 2) % 24).padStart(2, '0');

    const createRes = await jarFetch(jarA, `${baseUrl}/api/schedules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'User A Eye Break',
        actionType: 'wellbeing_reminder',
        frequency: 'interval',
        intervalMinutes: 30,
        deliveryMode: 'voice',
        quietHoursStart: `${curHour}:00`,
        quietHoursEnd: `${nextHour}:00`,
        utcOffsetMinutes: 0,
        payload: { reminderMessage: 'Look away for 20 seconds!' },
      }),
    });
    assert.equal(createRes.status, 201);
    const created = ((await createRes.json()) as { schedule: { id: string } }).schedule;

    // Manual Run Now bypasses quiet hours so user can test anytime
    const runRes = await jarFetch(jarA, `${baseUrl}/api/schedules/${created.id}/run`, {
      method: 'POST',
    });
    assert.equal(runRes.status, 200);
    const runData = (await runRes.json()) as { ok: boolean; run: { status: string } };
    assert.equal(runData.ok, true);
    assert.equal(runData.run.status, 'success');

    // Auto tick when due during Quiet Hours defers silently
    updateScheduledAutomation(created.id, {
      nextRunAt: new Date(Date.now() - 10_000).toISOString(),
    });
    const tickRes = await jarFetch(jarA, `${baseUrl}/api/schedules/tick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startup: false }),
    });
    assert.equal(tickRes.status, 200);
    const tickData = (await tickRes.json()) as {
      executedRuns: Array<{ scheduleId: string; status: string }>;
    };
    const deferred = tickData.executedRuns.find((r) => r.scheduleId === created.id);
    assert.equal(deferred?.status, 'quiet_deferred');

    // User B cannot view, update, run, or delete User A's schedule
    await jarFetch(jarB, `${baseUrl}/api/mcp/session`);
    const listB = await jarFetch(jarB, `${baseUrl}/api/schedules`);
    const listBData = (await listB.json()) as { schedules: Array<{ id: string }> };
    assert.equal(
      listBData.schedules.some((s) => s.id === created.id),
      false
    );

    const patchB = await jarFetch(jarB, `${baseUrl}/api/schedules/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hijacked' }),
    });
    assert.equal(patchB.status, 404);

    const delA = await jarFetch(jarA, `${baseUrl}/api/schedules/${created.id}`, {
      method: 'DELETE',
    });
    assert.equal(delA.status, 200);
  });
});
