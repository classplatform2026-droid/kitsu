import crypto from 'node:crypto';
import type {
  AgentActionType,
  AgentApprovalMode,
  AgentRunRecord,
  AgentRunStatus,
  AgentStepRecord,
  AgentStepRisk,
  AgentStepStatus,
} from '../src/types/kitsu.ts';
import { getDb } from './db.ts';

interface RawRunRow {
  id: string;
  goal: string;
  title: string;
  plan_summary: string;
  approval_mode: AgentApprovalMode;
  status: AgentRunStatus;
  planner_source: 'ai' | 'deterministic';
  final_summary: string;
  error_message: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

interface RawStepRow {
  id: string;
  run_id: string;
  step_index: number;
  title: string;
  rationale: string;
  action_type: AgentActionType;
  params_json: string;
  risk_level: AgentStepRisk;
  status: AgentStepStatus;
  preview_text: string;
  output_summary: string;
  output_data_json: string;
  error_message: string;
  started_at: string | null;
  completed_at: string | null;
}

function safeJsonParseObject(raw: string): Record<string, unknown> | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function mapStepRow(row: RawStepRow): AgentStepRecord {
  return {
    id: row.id,
    runId: row.run_id,
    stepIndex: row.step_index,
    title: row.title,
    rationale: row.rationale,
    actionType: row.action_type,
    params: safeJsonParseObject(row.params_json) || {},
    riskLevel: row.risk_level,
    status: row.status,
    previewText: row.preview_text,
    outputSummary: row.output_summary,
    outputData: safeJsonParseObject(row.output_data_json),
    errorMessage: row.error_message,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

function listStepsForRun(runId: string): AgentStepRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, run_id, step_index, title, rationale, action_type, params_json, risk_level,
              status, preview_text, output_summary, output_data_json, error_message,
              started_at, completed_at
       FROM agent_steps
       WHERE run_id = ?
       ORDER BY step_index ASC`
    )
    .all(runId) as unknown as RawStepRow[];
  return rows.map(mapStepRow);
}

function mapRunRow(row: RawRunRow): AgentRunRecord {
  return {
    id: row.id,
    goal: row.goal,
    title: row.title,
    planSummary: row.plan_summary,
    approvalMode: row.approval_mode,
    status: row.status,
    plannerSource: row.planner_source,
    finalSummary: row.final_summary,
    errorMessage: row.error_message,
    steps: listStepsForRun(row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

export function createAgentRunDb(input: {
  goal: string;
  title: string;
  planSummary: string;
  approvalMode: AgentApprovalMode;
  plannerSource: 'ai' | 'deterministic';
  steps: Array<{
    title: string;
    rationale: string;
    actionType: AgentActionType;
    params: Record<string, unknown>;
    riskLevel: AgentStepRisk;
  }>;
}): AgentRunRecord {
  const db = getDb();
  const runId = crypto.randomUUID();
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO agent_runs (
        id, goal, title, plan_summary, approval_mode, status, planner_source,
        final_summary, error_message, created_at, updated_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, 'planned', ?, '', '', ?, ?, NULL)`
    ).run(
      runId,
      input.goal.slice(0, 1200),
      input.title.slice(0, 160),
      input.planSummary.slice(0, 800),
      input.approvalMode,
      input.plannerSource,
      now,
      now
    );

    const stepStmt = db.prepare(
      `INSERT INTO agent_steps (
        id, run_id, step_index, title, rationale, action_type, params_json, risk_level,
        status, preview_text, output_summary, output_data_json, error_message,
        started_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', '', '', NULL, NULL)`
    );

    input.steps.forEach((step, index) => {
      stepStmt.run(
        crypto.randomUUID(),
        runId,
        index,
        step.title.slice(0, 160),
        step.rationale.slice(0, 400),
        step.actionType,
        JSON.stringify(step.params || {}),
        step.riskLevel
      );
    });

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getAgentRunDb(runId)!;
}

export function getAgentRunDb(runId: string): AgentRunRecord | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, goal, title, plan_summary, approval_mode, status, planner_source,
              final_summary, error_message, created_at, updated_at, completed_at
       FROM agent_runs WHERE id = ?`
    )
    .get(runId) as unknown as RawRunRow | undefined;
  return row ? mapRunRow(row) : null;
}

export function listAgentRunsDb(limit = 25): AgentRunRecord[] {
  const db = getDb();
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 80);
  const rows = db
    .prepare(
      `SELECT id, goal, title, plan_summary, approval_mode, status, planner_source,
              final_summary, error_message, created_at, updated_at, completed_at
       FROM agent_runs
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(safeLimit) as unknown as RawRunRow[];
  return rows.map(mapRunRow);
}

export function updateAgentRunDb(
  runId: string,
  updates: Partial<{
    status: AgentRunStatus;
    approvalMode: AgentApprovalMode;
    finalSummary: string;
    errorMessage: string;
    completedAt: string | null;
  }>
): AgentRunRecord | null {
  const db = getDb();
  const existing = getAgentRunDb(runId);
  if (!existing) return null;

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE agent_runs
     SET status = ?, approval_mode = ?, final_summary = ?, error_message = ?,
         updated_at = ?, completed_at = ?
     WHERE id = ?`
  ).run(
    updates.status ?? existing.status,
    updates.approvalMode ?? existing.approvalMode,
    updates.finalSummary !== undefined ? updates.finalSummary : existing.finalSummary,
    updates.errorMessage !== undefined ? updates.errorMessage : existing.errorMessage,
    now,
    updates.completedAt !== undefined ? updates.completedAt : existing.completedAt,
    runId
  );

  return getAgentRunDb(runId);
}

export function updateAgentStepDb(
  stepId: string,
  updates: Partial<{
    status: AgentStepStatus;
    params: Record<string, unknown>;
    previewText: string;
    outputSummary: string;
    outputData: Record<string, unknown> | null;
    errorMessage: string;
    startedAt: string | null;
    completedAt: string | null;
  }>
): AgentStepRecord | null {
  const db = getDb();
  const existing = db
    .prepare(
      `SELECT id, run_id, step_index, title, rationale, action_type, params_json, risk_level,
              status, preview_text, output_summary, output_data_json, error_message,
              started_at, completed_at
       FROM agent_steps WHERE id = ?`
    )
    .get(stepId) as unknown as RawStepRow | undefined;

  if (!existing) return null;

  const now = new Date().toISOString();
  const nextParamsJson =
    updates.params !== undefined ? JSON.stringify(updates.params) : existing.params_json;
  const nextOutputDataJson =
    updates.outputData !== undefined
      ? updates.outputData
        ? JSON.stringify(updates.outputData)
        : ''
      : existing.output_data_json;

  db.prepare(
    `UPDATE agent_steps
     SET status = ?, params_json = ?, preview_text = ?, output_summary = ?,
         output_data_json = ?, error_message = ?, started_at = ?, completed_at = ?
     WHERE id = ?`
  ).run(
    updates.status ?? existing.status,
    nextParamsJson,
    updates.previewText !== undefined ? updates.previewText : existing.preview_text,
    updates.outputSummary !== undefined ? updates.outputSummary : existing.output_summary,
    nextOutputDataJson,
    updates.errorMessage !== undefined ? updates.errorMessage : existing.error_message,
    updates.startedAt !== undefined ? updates.startedAt : existing.started_at,
    updates.completedAt !== undefined ? updates.completedAt : existing.completed_at,
    stepId
  );

  db.prepare('UPDATE agent_runs SET updated_at = ? WHERE id = ?').run(now, existing.run_id);

  const updated = db
    .prepare(
      `SELECT id, run_id, step_index, title, rationale, action_type, params_json, risk_level,
              status, preview_text, output_summary, output_data_json, error_message,
              started_at, completed_at
       FROM agent_steps WHERE id = ?`
    )
    .get(stepId) as unknown as RawStepRow;
  return mapStepRow(updated);
}

export function deleteAgentRunDb(runId: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM agent_runs WHERE id = ?').run(runId);
  return Number(res.changes) > 0;
}
