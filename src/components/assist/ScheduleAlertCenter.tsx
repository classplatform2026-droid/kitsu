import { CalendarClock, MessageSquare, ShieldAlert, Sparkles, X } from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';

export function ScheduleAlertCenter() {
  const {
    page,
    dueTaskAlerts,
    dismissDueTaskAlert,
    scheduleAlerts,
    dismissScheduleAlert,
    pendingScheduleApprovals,
    resolveScheduleApproval,
    openConversationInChat,
  } = useKitsu();

  const visibleTaskAlerts = page === 'dashboard' ? [] : dueTaskAlerts;
  const approvalIds = new Set(pendingScheduleApprovals.map((p) => p.id));
  const nonApprovalScheduleAlerts = scheduleAlerts.filter((a) => !approvalIds.has(a.runId));

  if (
    pendingScheduleApprovals.length === 0 &&
    nonApprovalScheduleAlerts.length === 0 &&
    visibleTaskAlerts.length === 0
  ) {
    return null;
  }

  return (
    <div
      className="fixed bottom-4 left-4 z-40 flex w-[min(390px,calc(100vw-2rem))] flex-col gap-2"
      aria-live="polite"
    >
      {/* Sensitive Scheduled Action Confirmations */}
      {pendingScheduleApprovals.slice(0, 2).map((run) => (
        <div
          key={`approval-${run.id}`}
          role="status"
          className="rounded-xl border border-[#F59E0B]/60 bg-[#1D222B] p-3 text-xs shadow-lg space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-semibold text-[#F59E0B]">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{run.scheduleName || 'Scheduled Action Approval'}</span>
              </div>
              <p className="mt-1 text-[11px] text-[#E8F0FF]/90 leading-snug">
                {run.confirmationPayload?.reason || run.outputText || run.summary}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void resolveScheduleApproval(run.id, 'reject')}
              className="rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-[11px] text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
            >
              Skip
            </button>
            <button
              type="button"
              onClick={() => void resolveScheduleApproval(run.id, 'approve')}
              className="rounded-lg bg-[#368BFF] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#5BA2FF] cursor-pointer"
            >
              Approve &amp; Run
            </button>
          </div>
        </div>
      ))}

      {/* Recurring Schedule Completion / Reminder Alerts */}
      {nonApprovalScheduleAlerts.slice(0, 3).map((alert) => (
        <div
          key={alert.runId}
          role="status"
          className="rounded-xl border border-[#368BFF]/55 bg-[#1D222B] p-3 text-xs shadow-lg"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-[#5BA2FF]">
                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{alert.scheduleName}</span>
              </div>
              <p className="line-clamp-3 text-[11px] text-[#E8F0FF]/90 leading-snug">
                {alert.outputText || alert.summary}
              </p>
              {alert.conversationId && (
                <button
                  type="button"
                  onClick={() => {
                    dismissScheduleAlert(alert.runId);
                    openConversationInChat(alert.conversationId!);
                  }}
                  className="inline-flex items-center gap-1 pt-0.5 text-[11px] font-medium text-[#5BA2FF] hover:underline cursor-pointer"
                >
                  <MessageSquare className="h-3 w-3" />
                  <span>Open Briefing in Chat</span>
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissScheduleAlert(alert.runId)}
              className="rounded p-1 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer shrink-0"
              aria-label="Dismiss schedule alert"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ))}

      {/* Global Scheduled Task AI Alerts (on non-Dashboard pages) */}
      {visibleTaskAlerts.slice(0, 2).map((task) => (
        <div
          key={`task-${task.id}`}
          role="status"
          className="rounded-xl border border-[#368BFF]/50 bg-[#1D222B] p-3 text-xs shadow-lg"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 font-semibold text-[#5BA2FF]">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{task.title}</span>
              </div>
              {task.ai_result && (
                <p className="line-clamp-3 text-[11px] text-[#E8F0FF]/90 leading-snug">
                  {task.ai_result}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissDueTaskAlert(task.id)}
              className="rounded p-1 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer shrink-0"
              aria-label="Dismiss scheduled task alert"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
