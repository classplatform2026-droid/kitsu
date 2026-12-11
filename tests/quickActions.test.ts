import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-quick-test-'));
process.env.KITSU_DATA_DIR = testDataDir;

import { closeDb, createTask, getDb, listStickyNotes, listTasks } from '../database/db.ts';
import { tryProcessQuickActionCommand } from '../src/services/quickActions/quickActionCommandRouter.ts';
import { processDueScheduledTasks } from '../src/services/tasks/taskScheduler.ts';

describe('Kitsu Quick Actions Voice/Chat Router & Scheduled Task AI', () => {
  before(() => {
    getDb();
  });

  after(() => {
    closeDb();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  });

  it('parses timer & pomodoro commands in English, Bangla, and Banglish', async () => {
    const start10 = await tryProcessQuickActionCommand('10 minute er timer start koro');
    assert.equal(start10?.handled, true);
    assert.equal(start10?.kind, 'timer_start');
    assert.equal(start10?.toolTab, 'timer');
    assert.equal(start10?.payload?.durationSeconds, 600);

    const pomodoro = await tryProcessQuickActionCommand('start 25 min pomodoro focus');
    assert.equal(pomodoro?.kind, 'timer_start');
    assert.equal(pomodoro?.payload?.timerMode, 'focus');
    assert.equal(pomodoro?.payload?.durationSeconds, 1500);

    const pause = await tryProcessQuickActionCommand('টাইমার পজ করো');
    assert.equal(pause?.kind, 'timer_pause');

    const resume = await tryProcessQuickActionCommand('timer resume koro');
    assert.equal(resume?.kind, 'timer_resume');

    const mute = await tryProcessQuickActionCommand('timer sound mute');
    assert.equal(mute?.kind, 'timer_sound');
    assert.equal(mute?.payload?.soundEnabled, false);

    const reset = await tryProcessQuickActionCommand('timer reset');
    assert.equal(reset?.kind, 'timer_reset');
  });

  it('parses stopwatch start, lap, pause, and reset commands', async () => {
    const start = await tryProcessQuickActionCommand('stopwatch start koro');
    assert.equal(start?.kind, 'stopwatch_start');
    assert.equal(start?.toolTab, 'stopwatch');

    const lap = await tryProcessQuickActionCommand('stopwatch lap nao');
    assert.equal(lap?.kind, 'stopwatch_lap');

    const pause = await tryProcessQuickActionCommand('স্টপওয়াচ থামাও');
    assert.equal(pause?.kind, 'stopwatch_pause');

    const reset = await tryProcessQuickActionCommand('stopwatch reset');
    assert.equal(reset?.kind, 'stopwatch_reset');
  });

  it('creates, pins, lists, and deletes sticky notes via commands', async () => {
    const added = await tryProcessQuickActionCommand('add sticky note buy coffee and cream amber');
    assert.equal(added?.handled, true);
    assert.equal(added?.kind, 'note_add');
    assert.equal(added?.toolTab, 'notes');
    assert.equal(added?.payload?.note?.color, 'amber');
    assert.ok(added?.payload?.note?.content.includes('buy coffee'));

    const pinned = await tryProcessQuickActionCommand('pin note coffee');
    assert.equal(pinned?.kind, 'note_pin');
    assert.equal(pinned?.payload?.note?.pinned, true);

    const listed = await tryProcessQuickActionCommand('show my sticky notes');
    assert.equal(listed?.kind, 'note_list');
    assert.ok((listed?.payload?.notes?.length || 0) >= 1);

    const deleted = await tryProcessQuickActionCommand('delete sticky note coffee');
    assert.equal(deleted?.kind, 'note_delete');
    assert.equal(listStickyNotes().length, 0);
  });

  it('creates tasks with attached note & natural date/time and completes/deletes them', async () => {
    const addRel = await tryProcessQuickActionCommand(
      'task add koro send weekly report 15 minute por note: include sales summary'
    );
    assert.equal(addRel?.handled, true);
    assert.equal(addRel?.kind, 'task_add');
    assert.equal(addRel?.toolTab, 'tasks');
    assert.ok(addRel?.payload?.task?.title.toLowerCase().includes('send weekly report'));
    assert.equal(addRel?.payload?.task?.note, 'include sales summary');
    assert.ok(addRel?.payload?.task?.due_at);
    assert.equal(addRel?.payload?.task?.ai_action_status, 'scheduled');

    const addTomorrow = await tryProcessQuickActionCommand(
      'add task team standup tomorrow 9:30 am note: share sprint progress'
    );
    assert.equal(addTomorrow?.kind, 'task_add');
    assert.ok(addTomorrow?.payload?.task?.due_at);
    assert.equal(addTomorrow?.payload?.task?.note, 'share sprint progress');

    const doneRes = await tryProcessQuickActionCommand('complete task weekly report');
    assert.equal(doneRes?.kind, 'task_toggle');
    assert.equal(doneRes?.payload?.task?.done, true);

    const delRes = await tryProcessQuickActionCommand('delete task team standup');
    assert.equal(delRes?.kind, 'task_delete');
    assert.equal(listTasks().some((t) => t.title.includes('standup')), false);
  });

  it('executes due scheduled tasks via taskScheduler when due_at has arrived', async () => {
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const seeded = createTask({
      title: 'Check build checklist',
      note: 'Verify all TypeScript checks passed',
      due_at: pastIso,
      priority: 'high',
      ai_action_status: 'scheduled',
    });

    assert.equal(seeded.ai_action_status, 'scheduled');
    const executed = await processDueScheduledTasks();
    const matched = executed.find((t) => t.id === seeded.id);
    assert.ok(matched, 'Expected due scheduled task to be executed');
    assert.equal(matched?.ai_action_status, 'completed');
    assert.ok(matched?.ai_result && matched.ai_result.length > 0);
    assert.ok(matched?.executed_at);
  });

  it('ignores normal conversation and how-to questions cleanly', async () => {
    assert.equal(await tryProcessQuickActionCommand('oi'), null);
    assert.equal(await tryProcessQuickActionCommand('how to build a pomodoro timer in react'), null);
    assert.equal(await tryProcessQuickActionCommand('what is a sticky note component'), null);
  });
});
