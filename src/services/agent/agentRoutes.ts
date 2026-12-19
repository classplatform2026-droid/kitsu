import type { Express, Request, Response } from 'express';
import {
  AGENT_MISSION_PRESETS,
  abortAgentRun,
  createPlannedAgentRun,
  decideAgentStep,
  deleteAgentRun,
  getAgentRun,
  listAgentRuns,
  runAgentUntilPauseOrComplete,
} from './agentEngine.ts';
import { isEmergencyStopped } from '../pcControl/securityEngine.ts';

export function registerAgentRoutes(app: Express): void {
  // List saved agent runs + built-in mission presets
  app.get('/api/agent/runs', (req: Request, res: Response) => {
    const limitRaw = Number(req.query.limit);
    const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, Math.floor(limitRaw))) : 25;
    res.json({
      ok: true,
      runs: listAgentRuns(limit),
      presets: AGENT_MISSION_PRESETS,
      emergencyStopped: isEmergencyStopped(),
    });
  });

  // Get single run details
  app.get('/api/agent/runs/:id', (req: Request, res: Response) => {
    const run = getAgentRun(String(req.params.id || ''));
    if (!run) {
      res.status(404).json({ ok: false, error: 'Agent run not found.' });
      return;
    }
    res.json({ ok: true, run, emergencyStopped: isEmergencyStopped() });
  });

  // Generate a structured multi-step plan (without executing yet)
  app.post('/api/agent/plans', async (req: Request, res: Response) => {
    const goal = typeof req.body?.goal === 'string' ? req.body.goal.trim() : '';
    const approvalMode = req.body?.approvalMode === 'step_by_step' ? 'step_by_step' : 'balanced';
    const autoStart = Boolean(req.body?.autoStart);

    if (!goal || goal.length < 2) {
      res.status(400).json({ ok: false, error: 'অনুগ্রহ করে এজেন্টের জন্য একটি কাজের লক্ষ্য লিখো।' });
      return;
    }

    try {
      const planned = await createPlannedAgentRun({ goal, approvalMode });
      if (autoStart) {
        const result = await runAgentUntilPauseOrComplete(planned.id);
        res.status(201).json({
          ok: true,
          run: result.run,
          sideEffects: result.sideEffects,
        });
        return;
      }
      res.status(201).json({ ok: true, run: planned });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to generate agent plan.',
      });
    }
  });

  // Start or resume an existing planned run until completion or next approval gate
  app.post('/api/agent/runs/:id/start', async (req: Request, res: Response) => {
    const runId = String(req.params.id || '').trim();
    if (!runId) {
      res.status(400).json({ ok: false, error: 'Run ID is required.' });
      return;
    }
    try {
      const result = await runAgentUntilPauseOrComplete(runId);
      res.json({
        ok: true,
        run: result.run,
        sideEffects: result.sideEffects,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to execute agent run.',
      });
    }
  });

  // Approve or skip a step awaiting human confirmation, then continue remaining steps
  app.post('/api/agent/runs/:id/steps/:stepId/decide', async (req: Request, res: Response) => {
    const runId = String(req.params.id || '').trim();
    const stepId = String(req.params.stepId || '').trim();
    const decision = req.body?.decision === 'skip' ? 'skip' : 'approve';

    try {
      const result = await decideAgentStep({ runId, stepId, decision });
      res.json({
        ok: true,
        run: result.run,
        sideEffects: result.sideEffects,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to resolve agent step.',
      });
    }
  });

  // Immediately abort an active or paused run
  app.post('/api/agent/runs/:id/abort', (req: Request, res: Response) => {
    const runId = String(req.params.id || '').trim();
    const run = abortAgentRun(runId);
    if (!run) {
      res.status(404).json({ ok: false, error: 'Agent run not found.' });
      return;
    }
    res.json({ ok: true, run });
  });

  // Delete a run from history
  app.delete('/api/agent/runs/:id', (req: Request, res: Response) => {
    const runId = String(req.params.id || '').trim();
    const deleted = deleteAgentRun(runId);
    if (!deleted) {
      res.status(404).json({ ok: false, error: 'Agent run not found.' });
      return;
    }
    res.json({ ok: true });
  });
}
