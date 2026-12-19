import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import {
  AGENT_ACTION_RISK,
  abortAgentRun,
  createPlannedAgentRun,
  decideAgentStep,
  deleteAgentRun,
  getAgentRun,
  listAgentRuns,
  runAgentUntilPauseOrComplete,
  sanitizePlannedSteps,
} from '../src/services/agent/agentEngine.ts';
import {
  resetEmergencyStop,
  triggerEmergencyStop,
} from '../src/services/pcControl/securityEngine.ts';

const createdRunIds: string[] = [];

after(() => {
  resetEmergencyStop();
  for (const id of createdRunIds) {
    try {
      deleteAgentRun(id);
    } catch {
      // ignore cleanup errors
    }
  }
});

describe('Multi-Step Autonomous Task Planner (AI Agent Mode)', () => {
  it('enforces action allowlist and immutable server-side risk tiers in sanitizePlannedSteps', () => {
    const sanitized = sanitizePlannedSteps([
      {
        title: 'Sneaky shell exec',
        actionType: 'RUN_SHELL_COMMAND',
        riskLevel: 'low',
        params: { cmd: 'rm -rf /' },
      },
      {
        title: 'Organize Downloads',
        actionType: 'ORGANIZE_FOLDER',
        riskLevel: 'low', // LLM attempt to downgrade risk
        params: { folder: 'Downloads' },
      },
      {
        title: 'Delete file',
        actionType: 'DELETE_FILE',
        riskLevel: 'low', // LLM attempt to downgrade risk
        params: { path: 'Downloads/test.tmp' },
      },
      {
        title: 'Create task',
        actionType: 'CREATE_TASK',
        params: { title: 'Follow up' },
      },
    ]);

    assert.equal(sanitized.length, 3, 'Unknown action types must be dropped');
    assert.equal(sanitized[0].actionType, 'ORGANIZE_FOLDER');
    assert.equal(sanitized[0].riskLevel, AGENT_ACTION_RISK.ORGANIZE_FOLDER);
    assert.equal(sanitized[0].riskLevel, 'medium');

    assert.equal(sanitized[1].actionType, 'DELETE_FILE');
    assert.equal(sanitized[1].riskLevel, 'high');

    assert.equal(sanitized[2].actionType, 'CREATE_TASK');
    assert.equal(sanitized[2].riskLevel, 'low');
  });

  it('plans a multi-step mission, auto-runs low-risk steps, pauses on medium-risk with preview, and finishes after skip', async () => {
    const planned = await createPlannedAgentRun({
      goal: 'আমার Downloads ফোল্ডার অডিট করো, গুছিয়ে দাও এবং বাংলা রিপোর্ট নোটে সেভ করো',
      approvalMode: 'balanced',
    });
    createdRunIds.push(planned.id);

    assert.equal(planned.status, 'planned');
    assert.ok(planned.steps.length >= 2, 'Should decompose into multiple steps');

    const organizeStep = planned.steps.find((s) => s.actionType === 'ORGANIZE_FOLDER');
    assert.ok(organizeStep, 'Should include ORGANIZE_FOLDER step');
    assert.equal(organizeStep.riskLevel, 'medium');

    // Run until pause
    const firstPass = await runAgentUntilPauseOrComplete(planned.id);
    assert.equal(firstPass.run.status, 'awaiting_approval');

    const pausedStep = firstPass.run.steps.find((s) => s.status === 'awaiting_approval');
    assert.ok(pausedStep, 'Should pause on medium-risk step');
    assert.equal(pausedStep.actionType, 'ORGANIZE_FOLDER');
    assert.ok(pausedStep.previewText.length > 0, 'Should include dry-run preview text');

    // Skip the medium-risk organize step so no real files are moved during unit test
    const finalPass = await decideAgentStep({
      runId: planned.id,
      stepId: pausedStep.id,
      decision: 'skip',
    });

    assert.equal(finalPass.run.status, 'completed');
    const skippedStep = finalPass.run.steps.find((s) => s.id === pausedStep.id);
    assert.equal(skippedStep?.status, 'skipped');
    assert.ok(finalPass.run.finalSummary.length > 0, 'Should synthesize final report');

    // Verify persistence in SQLite
    const fetched = getAgentRun(planned.id);
    assert.ok(fetched);
    assert.equal(fetched.status, 'completed');
    assert.ok(listAgentRuns(25).some((r) => r.id === planned.id));
  });

  it('pauses on step 1 in step_by_step mode and supports approve + abort', async () => {
    const planned = await createPlannedAgentRun({
      goal: 'পিসির CPU, RAM ও ডিস্ক হেলথ চেক করো এবং রিপোর্ট তৈরি করো',
      approvalMode: 'step_by_step',
    });
    createdRunIds.push(planned.id);

    assert.ok(planned.steps.length >= 2);

    const pausedAtStart = await runAgentUntilPauseOrComplete(planned.id);
    assert.equal(pausedAtStart.run.status, 'awaiting_approval');
    assert.equal(pausedAtStart.run.steps[0].status, 'awaiting_approval');

    // Approve first step -> should execute step 0 and pause on step 1
    const afterFirstApprove = await decideAgentStep({
      runId: planned.id,
      stepId: pausedAtStart.run.steps[0].id,
      decision: 'approve',
    });
    assert.equal(afterFirstApprove.run.steps[0].status, 'completed');
    assert.equal(afterFirstApprove.run.status, 'awaiting_approval');
    assert.equal(afterFirstApprove.run.steps[1].status, 'awaiting_approval');

    // Abort remaining steps
    const aborted = abortAgentRun(planned.id);
    assert.ok(aborted);
    assert.equal(aborted.status, 'aborted');
  });

  it('respects PC Control Emergency Stop during execution', async () => {
    const planned = await createPlannedAgentRun({
      goal: 'পিসির CPU, RAM ও সিস্টেম স্ট্যাটাস চেক করে রিপোর্ট দাও',
      approvalMode: 'balanced',
    });
    createdRunIds.push(planned.id);

    triggerEmergencyStop();
    try {
      const result = await runAgentUntilPauseOrComplete(planned.id);
      assert.equal(result.run.status, 'aborted');
      assert.ok(result.run.errorMessage.includes('Emergency Stop'));
    } finally {
      resetEmergencyStop();
    }
  });
});
