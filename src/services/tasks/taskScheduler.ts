import {
  addLog,
  getOrderedFailoverChain,
  getSettings,
  getTaskById,
  listDueScheduledTasks,
  listStickyNotes,
  listTasks,
  recoverStuckScheduledTasks,
  updateTask,
} from '../../../database/db.ts';
import type { ClientTimeContext, TodoTaskItem } from '../../types/kitsu.ts';
import { runAIChatStream } from '../ai/providerAdapter.ts';
import { MemoryContextBuilder } from '../memory/MemoryContextBuilder.ts';
import { tryProcessChatPcCommand } from '../pcControl/bengaliIntentRouter.ts';
import { buildCurrentDateTimeContext } from '../quickActions/aiQuickActionBridge.ts';

let lastKnownClientTime: Partial<ClientTimeContext> | null = null;

export function setSchedulerClientTimeHint(clientTime?: Partial<ClientTimeContext> | null): void {
  if (!clientTime || typeof clientTime !== 'object') return;
  if (typeof clientTime.timeZone === 'string' && clientTime.timeZone.trim()) {
    lastKnownClientTime = {
      timeZone: clientTime.timeZone.trim(),
      utcOffsetMinutes:
        typeof clientTime.utcOffsetMinutes === 'number' && Number.isFinite(clientTime.utcOffsetMinutes)
          ? clientTime.utcOffsetMinutes
          : 0,
    };
  }
}

export function getSchedulerClientTimeHint(): Partial<ClientTimeContext> | null {
  return lastKnownClientTime;
}

function formatDueText(dueIso?: string | null): string {
  if (!dueIso) return '';
  const d = new Date(dueIso);
  if (Number.isNaN(d.getTime())) return '';
  const tz = lastKnownClientTime?.timeZone;
  try {
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      ...(tz ? { timeZone: tz } : {}),
    });
  } catch {
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }
}

export async function executeTaskWithKitsuAI(taskId: string): Promise<TodoTaskItem | null> {
  const task = getTaskById(taskId);
  if (!task) return null;

  const running = updateTask(taskId, { ai_action_status: 'running' });
  if (!running) return null;

  const nowIso = new Date().toISOString();
  const instructionText = [task.title, task.note].filter(Boolean).join(' — ').trim();

  try {
    // 1. Check if the task note or title is an actionable Windows PC control command
    const pcCandidate = task.note?.trim() || task.title.trim();
    const settings = getSettings();
    if (settings.pc_control?.enabled !== false) {
      const pcResult = await tryProcessChatPcCommand(pcCandidate);
      if (pcResult) {
        if (pcResult.requiresConfirmation) {
          const confirmNote = pcResult.confirmPromptBangla || pcResult.bengaliResponse;
          const updated = updateTask(taskId, {
            ai_action_status: 'pending_confirmation',
            ai_result: `Confirmation needed before running PC action: ${confirmNote}`,
            executed_at: nowIso,
          });
          addLog('info', 'tasks', `Scheduled PC task "${task.title}" awaiting confirmation`, confirmNote);
          return updated;
        }

        const resultText = pcResult.ok
          ? `PC Action executed: ${pcResult.bengaliResponse}`
          : `PC Action note: ${pcResult.error || pcResult.bengaliResponse}`;
        const updated = updateTask(taskId, {
          ai_action_status: pcResult.ok ? 'completed' : 'failed',
          ai_result: resultText,
          executed_at: nowIso,
        });
        addLog('info', 'tasks', `Kitsu ran PC task "${task.title}"`, resultText);
        return updated;
      }
    }

    // 2. Otherwise use active AI provider to prepare/execute the requested note/task action
    const chain = getOrderedFailoverChain();
    if (chain.length > 0) {
      const candidate = chain[0];
      const builtMem = MemoryContextBuilder.build({
        query: instructionText,
        memoryEnabled: settings.memory_enabled,
        defaultBudgetTokens: Math.min(180, settings.memory_context_budget || 180),
        skipAudit: true,
      });

      const openTasksSnippet = listTasks()
        .filter((t) => !t.done && t.id !== task.id)
        .slice(0, 5)
        .map((t) => `- ${t.title}${t.note ? ` (${t.note.slice(0, 60)})` : ''}`)
        .join('\n');

      const notesSnippet = listStickyNotes()
        .slice(0, 4)
        .map((n) => `- ${n.content.slice(0, 80)}`)
        .join('\n');

      const dateTimeContext = buildCurrentDateTimeContext(lastKnownClientTime);

      const prompt = [
        `A scheduled task has triggered for the user right now.`,
        `Task Title: ${task.title}`,
        task.note ? `Task Note / Instruction for Kitsu: ${task.note}` : '',
        task.due_at ? `Scheduled Time: ${formatDueText(task.due_at)}` : '',
        openTasksSnippet ? `Other Open Tasks:\n${openTasksSnippet}` : '',
        notesSnippet ? `Saved Sticky Notes:\n${notesSnippet}` : '',
        `Carry out the note/instruction helpfully in 2-4 concise sentences in the user's language (English, Bangla, or Banglish matching the task). Be practical and actionable.`,
      ]
        .filter(Boolean)
        .join('\n');

      const aiResult = await runAIChatStream({
        provider: candidate.config,
        apiKey: candidate.decryptedApiKey,
        systemPrompt: [
          settings.system_prompt,
          dateTimeContext,
          builtMem.contextText ? `Relevant user context:\n${builtMem.contextText}` : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
        history: [],
        userMessage: prompt,
        allowModelFallback: true,
        callbacks: {
          onEmotion: () => {},
          onDelta: () => {},
        },
      });

      const reply = aiResult.structured.reply.trim();
      const updated = updateTask(taskId, {
        ai_action_status: 'completed',
        ai_result: reply,
        executed_at: nowIso,
      });
      addLog('info', 'tasks', `Kitsu AI completed scheduled task "${task.title}"`, reply);
      return updated;
    }

    // 3. Offline / no-key friendly local fallback
    const localSummary = task.note
      ? `Reminder: "${task.title}" — Note: ${task.note}`
      : `Reminder triggered: "${task.title}"`;
    const updated = updateTask(taskId, {
      ai_action_status: 'completed',
      ai_result: localSummary,
      executed_at: nowIso,
    });
    addLog('info', 'tasks', `Scheduled task reminder triggered: "${task.title}"`);
    return updated;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Scheduled execution failed.';
    const updated = updateTask(taskId, {
      ai_action_status: 'completed',
      ai_result: `Reminder triggered: ${instructionText} (AI note unavailable offline: ${errMsg})`,
      executed_at: nowIso,
    });
    addLog('warn', 'tasks', `Task execution fallback for "${task.title}"`, errMsg);
    return updated;
  }
}

let dueSweepRunning = false;

export async function processDueScheduledTasks(): Promise<TodoTaskItem[]> {
  if (dueSweepRunning) return [];
  dueSweepRunning = true;
  try {
    recoverStuckScheduledTasks();
    const due = listDueScheduledTasks(new Date().toISOString());
    if (due.length === 0) return [];
    const results: TodoTaskItem[] = [];
    for (const task of due.slice(0, 3)) {
      const done = await executeTaskWithKitsuAI(task.id);
      if (done) results.push(done);
    }
    return results;
  } finally {
    dueSweepRunning = false;
  }
}
