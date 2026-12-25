import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  History,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import { api } from '../../services/apiClient';
import { useKitsu } from '../../store/KitsuContext';
import type {
  AgentApprovalMode,
  AgentMissionPreset,
  AgentRunRecord,
  AgentRunStatus,
  AgentStepRecord,
  AgentStepRisk,
  AgentStepStatus,
  QuickActionCommandResult,
} from '../../types/kitsu';

function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatRunStatus(status: AgentRunStatus): { label: string; colorClass: string } {
  switch (status) {
    case 'planned':
      return { label: 'Ready to Run', colorClass: 'text-[#5BA2FF]' };
    case 'running':
      return { label: 'Running', colorClass: 'text-[#5BA2FF]' };
    case 'awaiting_approval':
      return { label: 'Waiting Approval', colorClass: 'text-[#F5B74F]' };
    case 'completed':
      return { label: 'Completed', colorClass: 'text-[#42C98A]' };
    case 'failed':
      return { label: 'Failed', colorClass: 'text-[#F06D78]' };
    case 'aborted':
      return { label: 'Aborted', colorClass: 'text-[#8F9BAD]' };
  }
}

function formatStepStatus(status: AgentStepStatus): { label: string; colorClass: string } {
  switch (status) {
    case 'pending':
      return { label: 'Queued', colorClass: 'text-[#8F9BAD]' };
    case 'running':
      return { label: 'Running', colorClass: 'text-[#5BA2FF]' };
    case 'awaiting_approval':
      return { label: 'Needs Approval', colorClass: 'text-[#F5B74F]' };
    case 'completed':
      return { label: 'Done', colorClass: 'text-[#42C98A]' };
    case 'skipped':
      return { label: 'Skipped', colorClass: 'text-[#8F9BAD]' };
    case 'failed':
      return { label: 'Failed', colorClass: 'text-[#F06D78]' };
  }
}

function formatRisk(risk: AgentStepRisk): { label: string; colorClass: string } {
  switch (risk) {
    case 'low':
      return { label: 'Low risk', colorClass: 'text-[#42C98A]' };
    case 'medium':
      return { label: 'Medium risk · Approval', colorClass: 'text-[#F5B74F]' };
    case 'high':
      return { label: 'High risk · Strict Approval', colorClass: 'text-[#F06D78]' };
  }
}

function StepStatusIcon({ status }: { status: AgentStepStatus }) {
  switch (status) {
    case 'completed':
      return <CheckCircle2 className="h-4 w-4 text-[#42C98A] shrink-0" />;
    case 'running':
      return <Loader2 className="h-4 w-4 text-[#5BA2FF] animate-spin shrink-0" />;
    case 'awaiting_approval':
      return <ShieldAlert className="h-4 w-4 text-[#F5B74F] shrink-0" />;
    case 'failed':
      return <XCircle className="h-4 w-4 text-[#F06D78] shrink-0" />;
    case 'skipped':
      return <SkipForward className="h-4 w-4 text-[#8F9BAD] shrink-0" />;
    case 'pending':
    default:
      return <Clock className="h-4 w-4 text-[#6F7B8F] shrink-0" />;
  }
}

export function AgentModePanel() {
  const {
    refreshAll,
    applyQuickActionCommand,
    addStickyNote,
    setEmotion,
    setToolsTab,
  } = useKitsu();

  const [goalInput, setGoalInput] = useState('');
  const [approvalMode, setApprovalMode] = useState<AgentApprovalMode>('balanced');
  const [runs, setRuns] = useState<AgentRunRecord[]>([]);
  const [presets, setPresets] = useState<AgentMissionPreset[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [emergencyStopped, setEmergencyStopped] = useState(false);

  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isPlanning, setIsPlanning] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [savedSummaryNote, setSavedSummaryNote] = useState(false);

  const activeRun = useMemo(
    () => runs.find((r) => r.id === selectedRunId) || runs[0] || null,
    [runs, selectedRunId]
  );

  const applySideEffects = useCallback(
    async (sideEffects?: {
      tasksChanged: boolean;
      notesChanged: boolean;
      quickActions: QuickActionCommandResult[];
    }) => {
      if (!sideEffects) return;
      if (Array.isArray(sideEffects.quickActions)) {
        for (const cmd of sideEffects.quickActions) {
          applyQuickActionCommand(cmd);
        }
      }
      if (sideEffects.tasksChanged || sideEffects.notesChanged) {
        await refreshAll();
      }
    },
    [applyQuickActionCommand, refreshAll]
  );

  const upsertRun = useCallback((updated: AgentRunRecord) => {
    setRuns((prev) => {
      const exists = prev.some((r) => r.id === updated.id);
      if (exists) {
        return prev.map((r) => (r.id === updated.id ? updated : r));
      }
      return [updated, ...prev];
    });
    setSelectedRunId(updated.id);
  }, []);

  const loadRuns = useCallback(async () => {
    setIsLoadingList(true);
    try {
      const data = await api.listAgentRuns(25);
      setRuns(data.runs || []);
      setPresets(data.presets || []);
      setEmergencyStopped(Boolean(data.emergencyStopped));
      if (data.runs.length > 0) {
        setSelectedRunId((prev) => prev || data.runs[0].id);
      }
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Agent Planner.');
    } finally {
      setIsLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const handlePlanMission = async (overrideGoal?: string, autoStart = false) => {
    const goal = (overrideGoal ?? goalInput).trim();
    if (!goal || isPlanning || isExecuting) return;

    setErrorMsg(null);
    setSavedSummaryNote(false);
    setCopiedSummary(false);
    setIsPlanning(true);
    setEmotion('thinking', { durationMs: 3000 });

    try {
      const res = await api.createAgentPlan({
        goal,
        approvalMode,
        autoStart,
      });
      upsertRun(res.run);
      if (res.sideEffects) {
        await applySideEffects(res.sideEffects);
      }
      if (!overrideGoal) {
        setGoalInput('');
      }
      if (res.run.status === 'completed') {
        setEmotion('happy', { durationMs: 4000 });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create mission plan.');
    } finally {
      setIsPlanning(false);
    }
  };

  const handleStartRun = async () => {
    if (!activeRun || isExecuting) return;
    setErrorMsg(null);
    setIsExecuting(true);
    setEmotion('excited', { durationMs: 3000 });

    try {
      const res = await api.startAgentRun(activeRun.id);
      upsertRun(res.run);
      await applySideEffects(res.sideEffects);
      if (res.run.status === 'completed') {
        setEmotion('happy', { durationMs: 4000 });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to execute plan.');
    } finally {
      setIsExecuting(false);
    }
  };

  const handleStepDecision = async (step: AgentStepRecord, decision: 'approve' | 'skip') => {
    if (!activeRun || busyStepId) return;
    setErrorMsg(null);
    setBusyStepId(step.id);

    try {
      const res = await api.decideAgentStep(activeRun.id, step.id, decision);
      upsertRun(res.run);
      await applySideEffects(res.sideEffects);
      if (res.run.status === 'completed') {
        setEmotion('happy', { durationMs: 4000 });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to apply step decision.');
    } finally {
      setBusyStepId(null);
    }
  };

  const handleAbortRun = async () => {
    if (!activeRun || isExecuting) return;
    setErrorMsg(null);
    try {
      const res = await api.abortAgentRun(activeRun.id);
      upsertRun(res.run);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to abort run.');
    }
  };

  const handleDeleteRun = async (runId: string) => {
    setErrorMsg(null);
    try {
      await api.deleteAgentRun(runId);
      setRuns((prev) => {
        const remaining = prev.filter((r) => r.id !== runId);
        if (selectedRunId === runId) {
          setSelectedRunId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete mission.');
    }
  };

  const handleCopySummary = async () => {
    if (!activeRun?.finalSummary) return;
    try {
      await navigator.clipboard.writeText(activeRun.finalSummary);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSaveSummaryToNote = () => {
    if (!activeRun?.finalSummary) return;
    addStickyNote(`AI Agent · ${activeRun.title}\n${activeRun.finalSummary}`, 'blue');
    setSavedSummaryNote(true);
  };

  const completedStepsCount = activeRun
    ? activeRun.steps.filter((s) => s.status === 'completed').length
    : 0;
  const totalStepsCount = activeRun ? activeRun.steps.length : 0;
  const progressPct =
    totalStepsCount > 0 ? Math.round((completedStepsCount / totalStepsCount) * 100) : 0;

  return (
    <div className="flex flex-col gap-5">
      {/* Emergency Stop Banner if active */}
      {emergencyStopped && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F06D78]/50 bg-[#1D161A] px-4 py-3 text-xs text-[#F5B5BC]">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 text-[#F06D78] shrink-0" />
            <span>
              PC Control Emergency Stop is active. Autonomous PC steps are paused until you reset it
              in PC Control.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setToolsTab('pc_control')}
            className="rounded-lg border border-[#F06D78]/40 px-3 py-1.5 font-medium text-[#E8F0FF] hover:bg-[#2A1D22] transition-colors cursor-pointer"
          >
            Open PC Control
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#F06D78]/40 bg-[#1B171B] px-4 py-2.5 text-xs text-[#F5B5BC]">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        {/* Left Primary Column: Mission Composer + Active Plan Stepper */}
        <div className="flex flex-col gap-5 lg:col-span-8 min-w-0">
          {/* Mission Composer Card */}
          <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Bot className="h-4 w-4 text-[#5BA2FF]" />
                  <h2 className="font-display text-base font-semibold text-[#E8F0FF] tracking-tight">
                    AI Agent Mode
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[#8F9BAD]">
                  যেকোনো বড় কাজ বাংলা, বাংলিশ বা ইংরেজিতে লিখো — Kitsu ধাপে ধাপে প্ল্যান বানিয়ে নিরাপদে সম্পন্ন করবে।
                </p>
              </div>

              {/* Approval Mode Switcher */}
              <div
                className="inline-flex items-center rounded-lg border border-[#2C3340] bg-[#11151C] p-0.5 text-xs"
                role="group"
                aria-label="Approval mode"
              >
                <button
                  type="button"
                  onClick={() => setApprovalMode('balanced')}
                  className={`rounded-md px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                    approvalMode === 'balanced'
                      ? 'bg-[#223552] text-[#E8F0FF]'
                      : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                  }`}
                >
                  Safe Auto
                </button>
                <button
                  type="button"
                  onClick={() => setApprovalMode('step_by_step')}
                  className={`rounded-md px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                    approvalMode === 'step_by_step'
                      ? 'bg-[#223552] text-[#E8F0FF]'
                      : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                  }`}
                >
                  Step-by-Step
                </button>
              </div>
            </div>

            <div className="mt-4">
              <label htmlFor="kitsu-agent-goal" className="sr-only">
                Mission Goal
              </label>
              <textarea
                id="kitsu-agent-goal"
                rows={3}
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void handlePlanMission();
                  }
                }}
                placeholder="যেমন: Downloads ফোল্ডার গুছিয়ে নাও, স্টোরেজ রিপোর্ট তৈরি করে নোট সেভ করো এবং ২৫ মিনিটের স্টাডি টাইমার চালু করো..."
                className="w-full resize-none rounded-xl border border-[#2C3340] bg-[#11151C] px-3.5 py-3 text-sm text-[#E8F0FF] placeholder-[#657286] focus:border-[#368BFF] focus:outline-none"
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-[#8F9BAD]">
                {approvalMode === 'balanced'
                  ? 'Safe Auto: রিড-অনলি ও সেফ ধাপ নিজেই চলবে, ফাইল/অ্যাপ পরিবর্তনের আগে অনুমতি চাইবে।'
                  : 'Step-by-Step: প্রতিটি ধাপ চালানোর আগে তোমার অনুমতি ও প্রিভিউ দেখাবে।'}
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!goalInput.trim() || isPlanning || isExecuting}
                  onClick={() => void handlePlanMission(undefined, false)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-medium text-white hover:bg-[#2B7AE8] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {isPlanning ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Planning...</span>
                    </>
                  ) : (
                    <>
                      <Bot className="h-3.5 w-3.5" />
                      <span>Plan Mission</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* 1-Click Mission Presets */}
            {presets.length > 0 && (
              <div className="mt-4 border-t border-[#252C38] pt-3.5">
                <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#6F7B8F]">
                  Quick Missions
                </div>
                <div className="flex flex-wrap gap-2">
                  {presets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={isPlanning || isExecuting}
                      onClick={() => {
                        setGoalInput(preset.goal);
                        void handlePlanMission(preset.goal, false);
                      }}
                      title={preset.subtitle}
                      className="rounded-lg border border-[#2C3340] bg-[#11151C] px-3 py-1.5 text-left text-xs text-[#C7D3E6] hover:border-[#368BFF]/60 hover:text-[#E8F0FF] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {preset.title}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Active Mission Plan & Execution Stepper */}
          <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-5">
            {isLoadingList && !activeRun ? (
              <div className="flex items-center justify-center py-12 text-xs text-[#8F9BAD] gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-[#5BA2FF]" />
                <span>Loading Agent missions...</span>
              </div>
            ) : !activeRun ? (
              <div className="py-10 text-center">
                <Bot className="mx-auto h-7 w-7 text-[#5BA2FF]/70" />
                <h3 className="mt-3 text-sm font-medium text-[#E8F0FF]">
                  কোনো মিশন এখনো তৈরি করা হয়নি
                </h3>
                <p className="mx-auto mt-1 max-w-md text-xs text-[#8F9BAD]">
                  উপরে নিজের লক্ষ্য লিখো অথবা উপরের Quick Missions থেকে যেকোনো একটি বেছে নাও।
                  Kitsu প্রথমে সম্পূর্ণ স্টেপ-বাই-স্টেপ প্ল্যান দেখাবে, তারপর তোমার নির্দেশে চালাবে।
                </p>
              </div>
            ) : (
              <div>
                {/* Mission Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#252C38] pb-4">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-base font-semibold text-[#E8F0FF] truncate">
                      {activeRun.title}
                    </h3>
                    <p className="mt-1 text-xs text-[#A5B2C6]">{activeRun.goal}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#8F9BAD] font-mono tabular-nums">
                      <span className={formatRunStatus(activeRun.status).colorClass}>
                        {formatRunStatus(activeRun.status).label}
                      </span>
                      <span>·</span>
                      <span>
                        {completedStepsCount}/{totalStepsCount} steps
                      </span>
                      <span>·</span>
                      <span>
                        {activeRun.plannerSource === 'ai'
                          ? 'AI Planner'
                          : 'Offline Smart Planner'}
                      </span>
                      <span>·</span>
                      <span>
                        {activeRun.approvalMode === 'step_by_step' ? 'Step-by-Step' : 'Safe Auto'}
                      </span>
                      <span>·</span>
                      <span>{formatShortTime(activeRun.createdAt)}</span>
                    </div>
                  </div>

                  {/* Primary Execution Controls */}
                  <div className="flex items-center gap-2 shrink-0">
                    {(activeRun.status === 'planned' || activeRun.status === 'failed') && (
                      <button
                        type="button"
                        disabled={isExecuting || emergencyStopped}
                        onClick={() => void handleStartRun()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#2B7AE8] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        {isExecuting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        <span>{activeRun.status === 'failed' ? 'Resume Plan' : 'Run Plan'}</span>
                      </button>
                    )}

                    {(activeRun.status === 'running' ||
                      activeRun.status === 'awaiting_approval' ||
                      activeRun.status === 'planned') && (
                      <button
                        type="button"
                        disabled={isExecuting}
                        onClick={() => void handleAbortRun()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#11151C] px-3 py-2 text-xs font-medium text-[#C7D3E6] hover:border-[#F06D78]/50 hover:text-[#F06D78] disabled:opacity-45 transition-colors cursor-pointer"
                      >
                        <Square className="h-3 w-3" />
                        <span>Abort</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Slim Progress Bar */}
                <div className="mt-3.5 mb-1 flex items-center justify-between text-[11px] text-[#8F9BAD] font-mono tabular-nums">
                  <span>Execution Progress</span>
                  <span>{progressPct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#242B37]">
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ${
                      activeRun.status === 'failed'
                        ? 'bg-[#F06D78]'
                        : activeRun.status === 'awaiting_approval'
                          ? 'bg-[#F5B74F]'
                          : activeRun.status === 'completed'
                            ? 'bg-[#42C98A]'
                            : 'bg-[#368BFF]'
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>

                {/* Hairline Step List */}
                <ol className="mt-4 divide-y divide-[#252C38]">
                  {activeRun.steps.map((step) => {
                    const stepStatusMeta = formatStepStatus(step.status);
                    const riskMeta = formatRisk(step.riskLevel);
                    const isAwaiting = step.status === 'awaiting_approval';
                    const isBusy = busyStepId === step.id;

                    return (
                      <li key={step.id} className="py-3.5 first:pt-2 last:pb-1">
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 flex items-center gap-2 shrink-0">
                            <span className="font-mono text-xs text-[#6F7B8F] tabular-nums w-5">
                              {String(step.stepIndex + 1).padStart(2, '0')}.
                            </span>
                            <StepStatusIcon status={step.status} />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <span className="text-sm font-medium text-[#E8F0FF]">
                                {step.title}
                              </span>
                              <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-mono">
                                <span className={riskMeta.colorClass}>{riskMeta.label}</span>
                                <span className="text-[#4B5567]">·</span>
                                <span className={stepStatusMeta.colorClass}>
                                  {stepStatusMeta.label}
                                </span>
                              </div>
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[#8F9BAD]">
                              <span className="font-mono text-[11px] text-[#6F7B8F]">
                                {step.actionType}
                              </span>
                              {step.rationale && (
                                <>
                                  <span className="text-[#4B5567]">·</span>
                                  <span>{step.rationale}</span>
                                </>
                              )}
                            </div>

                            {/* Approval Gate with Dry-Run Preview */}
                            {isAwaiting && (
                              <div className="mt-3 rounded-lg border border-[#F5B74F]/45 bg-[#1B1813] p-3.5">
                                <div className="flex items-center gap-2 text-xs font-medium text-[#F5B74F]">
                                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                                  <span>অনুমতি প্রয়োজন (Human-in-the-Loop Preview)</span>
                                </div>
                                {step.previewText && (
                                  <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-[#D8E1EE]">
                                    {step.previewText}
                                  </pre>
                                )}
                                <div className="mt-3 flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={Boolean(busyStepId)}
                                    onClick={() => void handleStepDecision(step, 'approve')}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#2B7AE8] disabled:opacity-50 transition-colors cursor-pointer"
                                  >
                                    {isBusy ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Check className="h-3.5 w-3.5" />
                                    )}
                                    <span>Approve & Run</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={Boolean(busyStepId)}
                                    onClick={() => void handleStepDecision(step, 'skip')}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#C7D3E6] hover:text-[#E8F0FF] disabled:opacity-50 transition-colors cursor-pointer"
                                  >
                                    <SkipForward className="h-3.5 w-3.5" />
                                    <span>Skip Step</span>
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Completed / Skipped Output */}
                            {!isAwaiting && step.outputSummary && (
                              <pre className="mt-2.5 whitespace-pre-wrap rounded-lg border border-[#252C38] bg-[#11151C] px-3 py-2 font-mono text-[11px] leading-relaxed text-[#BCC8DC]">
                                {step.outputSummary}
                              </pre>
                            )}

                            {/* Step Error */}
                            {step.errorMessage && (
                              <div className="mt-2 text-xs text-[#F06D78]">{step.errorMessage}</div>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>

                {/* Final Synthesized Report */}
                {activeRun.finalSummary && (
                  <div className="mt-5 border-t border-[#252C38] pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#42C98A]">
                        <FileText className="h-4 w-4 shrink-0" />
                        <span>Mission Summary Report</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopySummary()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#11151C] px-2.5 py-1 text-[11px] font-medium text-[#C7D3E6] hover:text-[#E8F0FF] transition-colors cursor-pointer"
                        >
                          {copiedSummary ? (
                            <Check className="h-3 w-3 text-[#42C98A]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedSummary ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={savedSummaryNote}
                          onClick={handleSaveSummaryToNote}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#11151C] px-2.5 py-1 text-[11px] font-medium text-[#C7D3E6] hover:text-[#E8F0FF] disabled:opacity-60 transition-colors cursor-pointer"
                        >
                          <CheckCircle2 className="h-3 w-3 text-[#5BA2FF]" />
                          <span>{savedSummaryNote ? 'Saved to Note' : 'Save to Note'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="mt-2.5 whitespace-pre-wrap rounded-xl border border-[#2C3340] bg-[#11151C] p-3.5 text-xs leading-relaxed text-[#DDE7F6]">
                      {activeRun.finalSummary}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Right Secondary Column: Mission History + Guardrails */}
        <div className="flex flex-col gap-5 lg:col-span-4 min-w-0">
          {/* Mission History */}
          <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-4">
            <div className="flex items-center justify-between gap-2 border-b border-[#252C38] pb-3">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[#5BA2FF]" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#E8F0FF]">
                  Mission History
                </h3>
              </div>
              <button
                type="button"
                onClick={() => void loadRuns()}
                className="rounded-md p-1 text-[#8F9BAD] hover:bg-[#1D222B] hover:text-[#E8F0FF] transition-colors cursor-pointer"
                title="Refresh history"
                aria-label="Refresh history"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoadingList ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {runs.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#8F9BAD]">
                এখনো কোনো এজেন্ট মিশন সেভ নেই।
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-[#252C38] max-h-[380px] overflow-y-auto">
                {runs.map((run) => {
                  const selected = activeRun?.id === run.id;
                  const statusMeta = formatRunStatus(run.status);
                  const doneCount = run.steps.filter((s) => s.status === 'completed').length;

                  return (
                    <li key={run.id} className="py-2 first:pt-1 last:pb-1">
                      <div
                        className={`group flex items-start justify-between gap-2 rounded-lg px-2.5 py-2 transition-colors ${
                          selected ? 'bg-[#223552]/70' : 'hover:bg-[#1D222B]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRunId(run.id);
                            setSavedSummaryNote(false);
                            setCopiedSummary(false);
                          }}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="truncate text-xs font-medium text-[#E8F0FF]">
                            {run.title}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-[#8F9BAD]">
                            <span className={statusMeta.colorClass}>{statusMeta.label}</span>
                            <span>·</span>
                            <span>
                              {doneCount}/{run.steps.length}
                            </span>
                            <span>·</span>
                            <span>{formatShortTime(run.createdAt)}</span>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleDeleteRun(run.id)}
                          className="mt-0.5 rounded-md p-1 text-[#6F7B8F] opacity-70 hover:bg-[#161A22] hover:text-[#F06D78] hover:opacity-100 transition-colors cursor-pointer shrink-0"
                          title="Delete mission"
                          aria-label={`Delete ${run.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Safety & Autonomous Guardrails */}
          <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-4">
            <div className="flex items-center gap-2 border-b border-[#252C38] pb-3">
              <ShieldCheck className="h-4 w-4 text-[#42C98A]" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#E8F0FF]">
                Safety Guardrails
              </h3>
            </div>
            <ul className="mt-3 space-y-2.5 text-xs text-[#A5B2C6] leading-relaxed">
              <li>
                <span className="font-medium text-[#E8F0FF]">Preview Before Change:</span> ফোল্ডার
                সাজানো, অ্যাপ বন্ধ করা বা ফাইল ডিলিট করার আগে Kitsu থেমে প্রিভিউ দেখাবে।
              </li>
              <li>
                <span className="font-medium text-[#E8F0FF]">Verified Folders Only:</span> শুধুমাত্র
                অনুমোদিত ফোল্ডারে (যেমন Downloads, Desktop, Documents) কাজ সীমাবদ্ধ থাকে।
              </li>
              <li>
                <span className="font-medium text-[#E8F0FF]">Instant Abort & Sync:</span> যেকোনো
                মুহূর্তে Abort করা যাবে, আর তৈরি করা টাস্ক, নোট ও টাইমার সাথে সাথে Kitsu-তে সিঙ্ক হয়।
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
