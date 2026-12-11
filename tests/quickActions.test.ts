import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-quick-test-'));
process.env.KITSU_DATA_DIR = testDataDir;

const { closeDb, createTask, getDb, listStickyNotes, listTasks } = await import('../database/db.ts');
const { tryProcessQuickActionCommand } = await import(
  '../src/services/quickActions/quickActionCommandRouter.ts'
);
const {
  buildCurrentDateTimeContext,
  buildQuickActionsStateContext,
  executeAiQuickAction,
  executeAiQuickActionsBatch,
} = await import('../src/services/quickActions/aiQuickActionBridge.ts');
const { parseFastTaggedResponse, parseStructuredResponse } = await import(
  '../src/services/ai/providerAdapter.ts'
);
const { processDueScheduledTasks } = await import('../src/services/tasks/taskScheduler.ts');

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

    const status = await tryProcessQuickActionCommand('timer koto baki ache?');
    assert.equal(status?.kind, 'timer_status');

    const testSound = await tryProcessQuickActionCommand('timer sound test koro');
    assert.equal(testSound?.kind, 'timer_test_sound');

    const mute = await tryProcessQuickActionCommand('timer sound mute');
    assert.equal(mute?.kind, 'timer_sound');
    assert.equal(mute?.payload?.soundEnabled, false);

    const reset = await tryProcessQuickActionCommand('timer reset');
    assert.equal(reset?.kind, 'timer_reset');
  });

  it('parses stopwatch start, lap, status, pause, and reset commands', async () => {
    const start = await tryProcessQuickActionCommand('stopwatch start koro');
    assert.equal(start?.kind, 'stopwatch_start');
    assert.equal(start?.toolTab, 'stopwatch');

    const status = await tryProcessQuickActionCommand('stopwatch status dekhao');
    assert.equal(status?.kind, 'stopwatch_status');

    const lap = await tryProcessQuickActionCommand('stopwatch lap nao');
    assert.equal(lap?.kind, 'stopwatch_lap');

    const pause = await tryProcessQuickActionCommand('স্টপওয়াচ থামাও');
    assert.equal(pause?.kind, 'stopwatch_pause');

    const reset = await tryProcessQuickActionCommand('stopwatch reset');
    assert.equal(reset?.kind, 'stopwatch_reset');
  });

  it('creates, pins, unpins, recolors, edits, lists, and deletes sticky notes via commands', async () => {
    const added = await tryProcessQuickActionCommand('add sticky note buy coffee and cream amber');
    assert.equal(added?.handled, true);
    assert.equal(added?.kind, 'note_add');
    assert.equal(added?.toolTab, 'notes');
    assert.equal(added?.payload?.note?.color, 'amber');
    assert.ok(added?.payload?.note?.content.includes('buy coffee'));

    const pinned = await tryProcessQuickActionCommand('pin note coffee');
    assert.equal(pinned?.kind, 'note_pin');
    assert.equal(pinned?.payload?.note?.pinned, true);

    const unpinned = await tryProcessQuickActionCommand('unpin note coffee');
    assert.equal(unpinned?.kind, 'note_pin');
    assert.equal(unpinned?.payload?.note?.pinned, false);

    const recolored = await tryProcessQuickActionCommand('change sticky note color to emerald');
    assert.equal(recolored?.kind, 'note_color');
    assert.equal(recolored?.payload?.note?.color, 'emerald');

    const edited = await tryProcessQuickActionCommand('edit sticky note to buy espresso beans and milk');
    assert.equal(edited?.kind, 'note_edit');
    assert.ok(edited?.payload?.note?.content.includes('espresso beans'));

    const listed = await tryProcessQuickActionCommand('show my sticky notes');
    assert.equal(listed?.kind, 'note_list');
    assert.ok((listed?.payload?.notes?.length || 0) >= 1);

    const deleted = await tryProcessQuickActionCommand('delete sticky note espresso');
    assert.equal(deleted?.kind, 'note_delete');
    assert.equal(listStickyNotes().length, 0);
  });

  it('creates, updates, completes, clears, and deletes tasks with Bengali/Banglish notes and dates', async () => {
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

    const addBangla = await tryProcessQuickActionCommand(
      'টাস্ক যোগ করো প্রজেক্ট রিপোর্ট পাঠানো আগামীকাল সকাল ১০টায় নোট: টিম মিটিংয়ের আগে রেডি করো'
    );
    assert.equal(addBangla?.handled, true);
    assert.equal(addBangla?.kind, 'task_add');
    assert.ok(addBangla?.payload?.task?.due_at);
    const parsedDue = new Date(addBangla!.payload!.task!.due_at!);
    assert.equal(parsedDue.getHours(), 10);
    assert.equal(addBangla?.payload?.task?.note, 'টিম মিটিংয়ের আগে রেডি করো');
    assert.equal(addBangla?.payload?.task?.ai_action_status, 'scheduled');

    const updatedTask = await tryProcessQuickActionCommand(
      'reschedule task weekly report tomorrow 4:30 pm note: attach Q4 chart'
    );
    assert.equal(updatedTask?.kind, 'task_update');
    assert.equal(updatedTask?.payload?.task?.note, 'attach Q4 chart');
    assert.equal(new Date(updatedTask!.payload!.task!.due_at!).getHours(), 16);

    const doneRes = await tryProcessQuickActionCommand('complete task weekly report');
    assert.equal(doneRes?.kind, 'task_toggle');
    assert.equal(doneRes?.payload?.task?.done, true);

    const clearDoneRes = await tryProcessQuickActionCommand('clear completed tasks');
    assert.equal(clearDoneRes?.kind, 'task_clear_done');
    assert.equal(listTasks().some((t) => t.title.toLowerCase().includes('weekly report')), false);

    const delRes = await tryProcessQuickActionCommand('টাস্ক ডিলিট করো প্রজেক্ট রিপোর্ট');
    assert.equal(delRes?.kind, 'task_delete');
  });

  it('switches Quick Actions tabs via voice commands', async () => {
    const notesTab = await tryProcessQuickActionCommand('open notes tab');
    assert.equal(notesTab?.kind, 'tab_switch');
    assert.equal(notesTab?.toolTab, 'notes');

    const pcTab = await tryProcessQuickActionCommand('show pc tab');
    assert.equal(pcTab?.kind, 'tab_switch');
    assert.equal(pcTab?.toolTab, 'pc');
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

  it('ignores normal conversation, complaints, and how-to questions cleanly', async () => {
    assert.equal(await tryProcessQuickActionCommand('oi'), null);
    assert.equal(await tryProcessQuickActionCommand('how to build a pomodoro timer in react'), null);
    assert.equal(await tryProcessQuickActionCommand('what is a sticky note component'), null);
    assert.equal(await tryProcessQuickActionCommand('Task vulval add Korte. Fix koro'), null);
    assert.equal(await tryProcessQuickActionCommand('টাস্ক ভুলভাল অ্যাড করছে ঠিক করো'), null);
    assert.equal(await tryProcessQuickActionCommand('Can you remind me what we discussed yesterday?'), null);
    assert.equal(await tryProcessQuickActionCommand("don't add a task right now"), null);
    assert.equal(await tryProcessQuickActionCommand('amar aj onek task ache'), null);
  });

  it('cleanly extracts task titles, notes, and dates without mangling numbers or prepositions', async () => {
    const apples = await tryProcessQuickActionCommand('add task buy 2 apples tomorrow morning');
    assert.equal(apples?.kind, 'task_add');
    assert.equal(apples?.payload?.task?.title, 'buy 2 apples');
    assert.equal(new Date(apples!.payload!.task!.due_at!).getHours(), 9);

    const lecture = await tryProcessQuickActionCommand(
      'remind me to review lecture notes tomorrow at 5pm'
    );
    assert.equal(lecture?.kind, 'task_add');
    assert.equal(lecture?.payload?.task?.title, 'review lecture notes');
    assert.equal(lecture?.payload?.task?.note, '');
    assert.equal(new Date(lecture!.payload!.task!.due_at!).getHours(), 17);

    const lights = await tryProcessQuickActionCommand(
      'amar ekta task add koro check server for errors and turn lights on'
    );
    assert.equal(lights?.kind, 'task_add');
    assert.equal(lights?.payload?.task?.title, 'check server for errors and turn lights on');

    const banglaStt = await tryProcessQuickActionCommand(
      'টাস্ক এড করে দাও কালকে সকাল ১০টা ৩০ মিনিটে ডাক্তার দেখানো'
    );
    assert.equal(banglaStt?.kind, 'task_add');
    assert.equal(banglaStt?.payload?.task?.title, 'ডাক্তার দেখানো');
    const sttDue = new Date(banglaStt!.payload!.task!.due_at!);
    assert.equal(sttDue.getHours(), 10);
    assert.equal(sttDue.getMinutes(), 30);

    const updateTitle = await tryProcessQuickActionCommand(
      'add task update API docs tomorrow 3pm'
    );
    assert.equal(updateTitle?.kind, 'task_add');
    assert.equal(updateTitle?.payload?.task?.title, 'update API docs');

    const bugTask = await tryProcessQuickActionCommand(
      'task add koro fix login bug tomorrow 10am'
    );
    assert.equal(bugTask?.kind, 'task_add');
    assert.equal(bugTask?.payload?.task?.title, 'fix login bug');

    const emptyCreate = await tryProcessQuickActionCommand('add task');
    assert.equal(emptyCreate?.kind, 'tab_switch');
    assert.equal(emptyCreate?.toolTab, 'tasks');

    const modalPhrase = await tryProcessQuickActionCommand('task add Korte Hobe');
    assert.notEqual(modalPhrase?.kind, 'task_add');
    assert.equal(await tryProcessQuickActionCommand('Ami bolsi task add Korte Hobe'), null);
  });

  it('builds always-on time & date context and executes actions only from valid AI commands', async () => {
    const dtCtx = buildCurrentDateTimeContext({
      iso: '2026-12-10T16:47:00.000Z',
      localDateTime: 'Thursday, December 10, 2026 at 10:47:00 PM',
      timeZone: 'Asia/Dhaka',
      utcOffsetMinutes: 360,
    });
    assert.ok(dtCtx.includes('CURRENT TIME & DATE CONTEXT'));
    assert.ok(dtCtx.includes('Asia/Dhaka'));
    assert.ok(dtCtx.includes('+06:00'));

    // When AI only replies (no [[action:...]]), zero tasks are created
    const replyOnly = parseFastTaggedResponse(
      '[[thinking]] আচ্ছা, কী টাস্ক আর কোন সময় যোগ করতে চাও বলো?'
    );
    assert.equal(replyOnly.emotion, 'thinking');
    assert.equal(replyOnly.suggested_actions?.length, 0);
    const noActionsExecuted = await executeAiQuickActionsBatch(
      replyOnly.suggested_actions,
      replyOnly.reply,
      replyOnly.emotion
    );
    assert.equal(noActionsExecuted.length, 0);

    // Rejects filler titles even inside an explicit AI tool payload
    const rejectedFiller = await executeAiQuickAction({
      type: 'task_add',
      title: 'Korte Hobe',
    });
    assert.equal(rejectedFiller, null);

    // Executes clean task when AI emits [[action:...]] with details, note, and scheduled due_at
    const withAction = parseFastTaggedResponse(
      '[[happy]] ঠিক আছে! কাল সকাল ১০টায় ডাক্তার দেখানোর টাস্ক যোগ করেছি।\n[[action:{"type":"task_add","title":"ডাক্তার দেখানো","note":"রিপোর্ট সাথে নিও","due_at":"2026-12-11T10:00:00+06:00","priority":"high"}]]'
    );
    assert.equal(withAction.reply, 'ঠিক আছে! কাল সকাল ১০টায় ডাক্তার দেখানোর টাস্ক যোগ করেছি।');
    assert.equal(withAction.suggested_actions?.length, 1);

    const executed = await executeAiQuickActionsBatch(
      withAction.suggested_actions,
      withAction.reply,
      withAction.emotion
    );
    assert.equal(executed.length, 1);
    assert.equal(executed[0].kind, 'task_add');
    assert.equal(executed[0].payload?.task?.title, 'ডাক্তার দেখানো');
    assert.equal(executed[0].payload?.task?.note, 'রিপোর্ট সাথে নিও');
    assert.equal(executed[0].payload?.task?.priority, 'high');
    assert.equal(executed[0].payload?.task?.ai_action_status, 'scheduled');
    assert.ok(executed[0].payload?.task?.due_at);

    // Also works when non-Gemini JSON provider emits actions array
    const jsonStructured = parseStructuredResponse(
      JSON.stringify({
        reply: 'Done! Timer started.',
        emotion: 'excited',
        intent: 'quick_action',
        task_status: 'completed',
        suggested_memory: null,
        actions: [{ type: 'timer_start', durationSeconds: 600, timerLabel: '10 Min Timer' }],
      })
    );
    assert.equal(jsonStructured.suggested_actions?.length, 1);
    assert.equal(jsonStructured.suggested_actions?.[0].type, 'timer_start');
  });

  it('controls stopwatch and sticky notes cleanly through AI commands and live state context', async () => {
    const stateCtx = buildQuickActionsStateContext({
      workbench: {
        timer: {
          status: 'running',
          remainingSeconds: 125,
          durationSeconds: 600,
          targetEndMs: null,
          label: 'Focus',
        },
        stopwatch: {
          status: 'running',
          elapsedMs: 14520,
          startedAtMs: null,
          lapCount: 2,
        },
      },
    });
    assert.ok(stateCtx.includes('Timer: running (Focus, remaining 02:05)'));
    assert.ok(stateCtx.includes('Stopwatch: running (elapsed 00:14.52, laps: 2)'));

    for (const swType of [
      'stopwatch_start',
      'stopwatch_lap',
      'stopwatch_pause',
      'stopwatch_status',
      'stopwatch_reset',
    ] as const) {
      const res = await executeAiQuickAction({ type: swType });
      assert.equal(res?.handled, true);
      assert.equal(res?.kind, swType);
      assert.equal(res?.toolTab, 'stopwatch');
    }

    const clearOld = await executeAiQuickAction({ type: 'note_clear' });
    assert.equal(clearOld?.handled, true);
    assert.equal(listStickyNotes().length, 0);

    const noteA = await executeAiQuickAction({
      type: 'note_add',
      content: 'Buy milk and eggs',
      color: 'green',
    });
    assert.equal(noteA?.handled, true);
    assert.equal(noteA?.payload?.note?.color, 'emerald');

    const noteEditFirst = await executeAiQuickAction({
      type: 'note_edit',
      matchContent: 'first',
      content: 'Buy oat milk and eggs',
    });
    assert.equal(noteEditFirst?.handled, true);
    assert.equal(noteEditFirst?.payload?.note?.content, 'Buy oat milk and eggs');

    const noteRecolor = await executeAiQuickAction({
      type: 'note_color',
      matchContent: 'note',
      color: 'red',
    });
    assert.equal(noteRecolor?.handled, true);
    assert.equal(noteRecolor?.payload?.note?.color, 'rose');

    const notePin = await executeAiQuickAction({
      type: 'note_pin',
      matchContent: 'last',
      pinned: true,
    });
    assert.equal(notePin?.handled, true);
    assert.equal(notePin?.payload?.note?.pinned, true);

    const noteList = await executeAiQuickAction({ type: 'note_list' });
    assert.equal(noteList?.handled, true);
    assert.ok(noteList?.replyText.includes('Buy oat milk and eggs'));

    const noteClearAll = await executeAiQuickAction({ type: 'note_clear' });
    assert.equal(noteClearAll?.handled, true);
    assert.equal(listStickyNotes().length, 0);
  });
});

