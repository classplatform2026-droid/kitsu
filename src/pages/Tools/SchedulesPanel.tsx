import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  MessageSquare,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../services/apiClient';
import { useKitsu } from '../../store/KitsuContext';
import type {
  McpToolRecord,
  ScheduleActionType,
  ScheduleDeliveryMode,
  ScheduleFrequency,
  SchedulePayload,
  ScheduledAutomation,
} from '../../types/kitsu';

const ACTION_LABELS: Record<ScheduleActionType, string> = {
  morning_briefing: 'Morning Briefing',
  ai_prompt: 'AI Prompt + Tools',
  pc_command: 'PC Control Action',
  mcp_workflow: 'MCP Tool Workflow',
  wellbeing_reminder: 'Wellbeing Reminder',
  vault_scan: 'Photo Vault Scan',
};

const FREQUENCY_LABELS: Record<ScheduleFrequency, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  interval: 'Interval',
  once: 'One-Time',
  startup: 'On Startup',
};

const DELIVERY_LABELS: Record<ScheduleDeliveryMode, string> = {
  all: 'Chat + Alert + Voice',
  chat: 'Chat Only',
  notification: 'Notification Only',
  voice: 'Voice + Alert',
};

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatScheduleDateTime(iso?: string | null, timeZone?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return d.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }
}

function formatFrequencySummary(s: ScheduledAutomation): string {
  if (s.frequency === 'startup') return 'On Startup';
  if (s.frequency === 'interval') return `Every ${s.intervalMinutes}m`;
  if (s.frequency === 'weekly') {
    const days = s.daysOfWeek.length > 0 ? s.daysOfWeek.map((d) => DAY_NAMES[d] ?? d).join(', ') : 'Every day';
    return `${days} · ${s.timeOfDay}`;
  }
  if (s.frequency === 'once') {
    return `Once · ${formatScheduleDateTime(s.payload.oneTimeIso || s.nextRunAt, s.timezone)}`;
  }
  return `Daily · ${s.timeOfDay}`;
}

function toLocalDateTimeInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function SchedulesPanel() {
  const {
    schedules,
    scheduleRuns,
    pendingScheduleApprovals,
    missedSchedules,
    mcpServers,
    refreshSchedules,
    createAutomation,
    updateAutomation,
    deleteAutomation,
    runAutomationNow,
    recoverMissedAutomation,
    resolveScheduleApproval,
    openConversationInChat,
  } = useKitsu();

  const localTimeZone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  }, []);

  const [nlInput, setNlInput] = useState('');
  const [nlParsing, setNlParsing] = useState(false);
  const [nlError, setNlError] = useState<string | null>(null);
  const [parsedPreview, setParsedPreview] = useState<{
    name: string;
    description: string;
    actionType: ScheduleActionType;
    frequency: ScheduleFrequency;
    timeOfDay: string;
    daysOfWeek: number[];
    intervalMinutes: number;
    deliveryMode: ScheduleDeliveryMode;
    payload: SchedulePayload;
  } | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Form fields
  const [name, setName] = useState('');
  const [actionType, setActionType] = useState<ScheduleActionType>('morning_briefing');
  const [frequency, setFrequency] = useState<ScheduleFrequency>('daily');
  const [timeOfDay, setTimeOfDay] = useState('08:00');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [oneTimeLocal, setOneTimeLocal] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<ScheduleDeliveryMode>('all');
  const [quietHoursStart, setQuietHoursStart] = useState('23:00');
  const [quietHoursEnd, setQuietHoursEnd] = useState('07:00');
  const [promptText, setPromptText] = useState('');
  const [locationText, setLocationText] = useState('');
  const [includeWeather, setIncludeWeather] = useState(true);
  const [includeNews, setIncludeNews] = useState(true);
  const [includeTasks, setIncludeTasks] = useState(true);
  const [includeNotes, setIncludeNotes] = useState(true);
  const [includeMemories, setIncludeMemories] = useState(false);
  const [pcCommand, setPcCommand] = useState('');
  const [mcpServerId, setMcpServerId] = useState('');
  const [mcpToolId, setMcpToolId] = useState('');
  const [mcpArgsJson, setMcpArgsJson] = useState('{}');
  const [reminderMessage, setReminderMessage] = useState('');
  const [runAiTagging, setRunAiTagging] = useState(true);

  const [mcpTools, setMcpTools] = useState<McpToolRecord[]>([]);

  useEffect(() => {
    let active = true;
    api
      .listMcpTools()
      .then((res) => {
        if (active) setMcpTools(res.tools);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mcpServers]);

  const selectedMcpServer = useMemo(
    () => mcpServers.find((s) => s.id === mcpServerId) || null,
    [mcpServers, mcpServerId]
  );

  const selectedServerTools = useMemo(
    () => mcpTools.filter((t) => t.serverId === mcpServerId),
    [mcpTools, mcpServerId]
  );

  const activeCount = schedules.filter((s) => s.enabled).length;

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setActionType('morning_briefing');
    setFrequency('daily');
    setTimeOfDay('08:00');
    setDaysOfWeek([0, 1, 2, 3, 4, 5, 6]);
    setIntervalMinutes(60);
    setOneTimeLocal('');
    setDeliveryMode('all');
    setQuietHoursStart('23:00');
    setQuietHoursEnd('07:00');
    setPromptText('');
    setLocationText('');
    setIncludeWeather(true);
    setIncludeNews(true);
    setIncludeTasks(true);
    setIncludeNotes(true);
    setIncludeMemories(false);
    setPcCommand('');
    setMcpServerId('');
    setMcpToolId('');
    setMcpArgsJson('{}');
    setReminderMessage('');
    setRunAiTagging(true);
  };

  const openEditForm = (s: ScheduledAutomation) => {
    setEditingId(s.id);
    setName(s.name);
    setActionType(s.actionType);
    setFrequency(s.frequency);
    setTimeOfDay(s.timeOfDay || '08:00');
    setDaysOfWeek(s.daysOfWeek.length > 0 ? s.daysOfWeek : [0, 1, 2, 3, 4, 5, 6]);
    setIntervalMinutes(s.intervalMinutes || 60);
    setOneTimeLocal(toLocalDateTimeInput(s.payload.oneTimeIso || s.nextRunAt));
    setDeliveryMode(s.deliveryMode);
    setQuietHoursStart(s.quietHoursStart || '');
    setQuietHoursEnd(s.quietHoursEnd || '');
    setPromptText(s.payload.prompt || '');
    setLocationText(s.payload.location || '');
    setIncludeWeather(s.payload.includeWeather !== false);
    setIncludeNews(s.payload.includeNews !== false);
    setIncludeTasks(s.payload.includeTasks !== false);
    setIncludeNotes(s.payload.includeNotes !== false);
    setIncludeMemories(Boolean(s.payload.includeMemories));
    setPcCommand(s.payload.pcCommand || '');
    setMcpServerId(s.payload.mcpServerId || '');
    setMcpToolId(s.payload.mcpToolId || '');
    setMcpArgsJson(s.payload.mcpArgs ? JSON.stringify(s.payload.mcpArgs, null, 2) : '{}');
    setReminderMessage(s.payload.reminderMessage || '');
    setRunAiTagging(s.payload.runAiTagging !== false);
    setFormOpen(true);
  };

  const handleParseNatural = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nlInput.trim();
    if (!cleaned) return;
    setNlParsing(true);
    setNlError(null);
    setParsedPreview(null);
    try {
      const res = await api.parseScheduleCommand(cleaned);
      if (!res.ok || !res.draft) {
        setNlError(res.error || 'Could not detect schedule parameters.');
      } else {
        setParsedPreview(res.draft);
      }
    } catch (err) {
      setNlError(err instanceof Error ? err.message : 'Parse failed.');
    } finally {
      setNlParsing(false);
    }
  };

  const handleSaveParsedPreview = async () => {
    if (!parsedPreview) return;
    setSaving(true);
    setFeedback(null);
    try {
      const created = await createAutomation({
        name: parsedPreview.name,
        description: parsedPreview.description,
        actionType: parsedPreview.actionType,
        frequency: parsedPreview.frequency,
        timeOfDay: parsedPreview.timeOfDay,
        daysOfWeek: parsedPreview.daysOfWeek,
        intervalMinutes: parsedPreview.intervalMinutes,
        deliveryMode: parsedPreview.deliveryMode,
        payload: parsedPreview.payload,
        quietHoursStart: '23:00',
        quietHoursEnd: '07:00',
        enabled: true,
      });
      setParsedPreview(null);
      setNlInput('');
      setFeedback(`Scheduled "${created.name}" (${formatFrequencySummary(created)}).`);
    } catch (err) {
      setNlError(err instanceof Error ? err.message : 'Failed to create schedule.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePreset = async (preset: 'briefing' | 'hydration' | 'vault' | 'startup') => {
    setSaving(true);
    setFeedback(null);
    try {
      if (preset === 'briefing') {
        await createAutomation({
          name: 'Morning Weather & News Briefing',
          description: 'Daily weather, headlines, open tasks, and notes summary',
          actionType: 'morning_briefing',
          frequency: 'daily',
          timeOfDay: '08:00',
          deliveryMode: 'all',
          quietHoursStart: '23:00',
          quietHoursEnd: '07:00',
          payload: {
            includeWeather: true,
            includeNews: true,
            includeTasks: true,
            includeNotes: true,
          },
        });
      } else if (preset === 'hydration') {
        await createAutomation({
          name: 'Hydration & Eye Break',
          description: 'Zero-AI local reminder to drink water and rest eyes',
          actionType: 'wellbeing_reminder',
          frequency: 'interval',
          intervalMinutes: 50,
          deliveryMode: 'notification',
          quietHoursStart: '23:00',
          quietHoursEnd: '07:00',
          payload: {
            reminderMessage: 'পানি খাওয়ার সময় হয়েছে! একটু পানি খাও আর ২০ সেকেন্ড দূরে তাকিয়ে চোখ বিশ্রাম দাও।',
          },
        });
      } else if (preset === 'vault') {
        await createAutomation({
          name: 'Nightly Photo Vault Scan',
          description: 'Index new screenshots and receipts automatically',
          actionType: 'vault_scan',
          frequency: 'daily',
          timeOfDay: '23:00',
          deliveryMode: 'notification',
          payload: { runAiTagging: true },
        });
      } else {
        await createAutomation({
          name: 'Startup Workspace Check-In',
          description: 'Summarizes today tasks and weather when Kitsu opens',
          actionType: 'morning_briefing',
          frequency: 'startup',
          deliveryMode: 'chat',
          payload: {
            includeWeather: true,
            includeNews: false,
            includeTasks: true,
            includeNotes: true,
          },
        });
      }
      setFeedback('Preset automation added.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to create preset.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = name.trim();
    if (!cleanedName) return;

    const payload: SchedulePayload = {};
    if (actionType === 'morning_briefing') {
      payload.includeWeather = includeWeather;
      payload.includeNews = includeNews;
      payload.includeTasks = includeTasks;
      payload.includeNotes = includeNotes;
      payload.includeMemories = includeMemories;
      if (locationText.trim()) payload.location = locationText.trim();
      if (promptText.trim()) payload.prompt = promptText.trim();
    } else if (actionType === 'ai_prompt') {
      payload.prompt = promptText.trim() || cleanedName;
    } else if (actionType === 'pc_command') {
      payload.pcCommand = pcCommand.trim() || promptText.trim();
    } else if (actionType === 'mcp_workflow') {
      if (mcpServerId) payload.mcpServerId = mcpServerId;
      if (mcpToolId) {
        payload.mcpToolId = mcpToolId;
        const foundTool = selectedServerTools.find((t) => t.id === mcpToolId);
        if (foundTool) payload.mcpToolName = foundTool.toolName;
      }
      if (mcpArgsJson.trim()) {
        try {
          const parsedArgs = JSON.parse(mcpArgsJson);
          if (parsedArgs && typeof parsedArgs === 'object' && !Array.isArray(parsedArgs)) {
            payload.mcpArgs = parsedArgs as Record<string, unknown>;
          }
        } catch {
          setFeedback('Invalid JSON in MCP arguments field.');
          return;
        }
      }
      if (promptText.trim()) payload.prompt = promptText.trim();
    } else if (actionType === 'wellbeing_reminder') {
      payload.reminderMessage = reminderMessage.trim() || cleanedName;
    } else if (actionType === 'vault_scan') {
      payload.runAiTagging = runAiTagging;
    }

    if (frequency === 'once' && oneTimeLocal.trim()) {
      const parsedDate = new Date(oneTimeLocal);
      if (!Number.isNaN(parsedDate.getTime())) {
        payload.oneTimeIso = parsedDate.toISOString();
      }
    }

    setSaving(true);
    setFeedback(null);
    try {
      if (editingId) {
        await updateAutomation(editingId, {
          name: cleanedName,
          actionType,
          frequency,
          timeOfDay,
          daysOfWeek,
          intervalMinutes,
          deliveryMode,
          quietHoursStart,
          quietHoursEnd,
          payload,
        });
        setFeedback(`Updated "${cleanedName}".`);
      } else {
        await createAutomation({
          name: cleanedName,
          actionType,
          frequency,
          timeOfDay,
          daysOfWeek,
          intervalMinutes,
          deliveryMode,
          quietHoursStart,
          quietHoursEnd,
          payload,
          enabled: true,
        });
        setFeedback(`Created "${cleanedName}".`);
      }
      resetForm();
      setFormOpen(false);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to save schedule.');
    } finally {
      setSaving(false);
    }
  };

  const handleRunNow = async (s: ScheduledAutomation) => {
    setBusyId(s.id);
    setFeedback(null);
    try {
      const res = await runAutomationNow(s.id);
      setFeedback(
        res.run.status === 'pending_approval'
          ? `"${s.name}" queued for confirmation before running.`
          : `Ran "${s.name}": ${res.run.summary}`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Run failed.');
    } finally {
      setBusyId(null);
    }
  };

  const toggleDay = (day: number) => {
    setDaysOfWeek((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Header & Metrics */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
              Smart Scheduled Automations
            </h2>
            <p className="text-xs text-[#8F9BAD]">
              Daily weather &amp; news briefings, recurring AI + MCP workflows, safe PC actions, and quiet-hours reminders.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshSchedules()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (formOpen && !editingId) {
                  setFormOpen(false);
                } else {
                  resetForm();
                  setFormOpen(true);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{formOpen && !editingId ? 'Close Form' : 'New Schedule'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-[#2C3340] pt-3 text-xs text-[#8F9BAD] tabular-nums">
          <span>
            Active: <strong className="font-mono text-[#E8F0FF]">{activeCount}</strong> / {schedules.length}
          </span>
          <span>
            Missed: <strong className="font-mono text-[#F59E0B]">{missedSchedules.length}</strong>
          </span>
          <span>
            Pending Approvals:{' '}
            <strong className="font-mono text-[#5BA2FF]">{pendingScheduleApprovals.length}</strong>
          </span>
          <span>
            Runs Logged: <strong className="font-mono text-[#E8F0FF]">{scheduleRuns.length}</strong>
          </span>
          <span>
            Timezone: <strong className="font-mono text-[#E8F0FF]">{localTimeZone}</strong>
          </span>
        </div>

        {/* Natural Language Command Bar */}
        <form onSubmit={handleParseNatural} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={nlInput}
            onChange={(e) => setNlInput(e.target.value)}
            placeholder='Try: "প্রতিদিন সকাল ৮টায় আবহাওয়া ও নিউজ সামারি দাও" or "every 50 min remind me to drink water"'
            className="w-full sm:w-auto sm:min-w-[260px] sm:flex-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#6E7A8C] focus:border-[#368BFF] focus:outline-none"
          />
          <button
            type="submit"
            disabled={nlParsing || !nlInput.trim()}
            className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-[#368BFF]/50 bg-[#223552] px-3.5 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#2B4368] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#5BA2FF]" />
            <span>{nlParsing ? 'Parsing...' : 'Parse Command'}</span>
          </button>
        </form>

        {nlError && <p className="text-xs text-[#F87171]">{nlError}</p>}

        {parsedPreview && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#368BFF]/50 bg-[#161A22] px-3.5 py-2.5 text-xs">
            <div className="min-w-0 space-y-0.5">
              <div className="font-medium text-[#E8F0FF]">{parsedPreview.name}</div>
              <div className="text-[#8F9BAD]">
                {ACTION_LABELS[parsedPreview.actionType]} · {FREQUENCY_LABELS[parsedPreview.frequency]} ·{' '}
                {parsedPreview.frequency === 'interval'
                  ? `Every ${parsedPreview.intervalMinutes}m`
                  : parsedPreview.frequency === 'startup'
                    ? 'On startup'
                    : parsedPreview.timeOfDay}{' '}
                · {DELIVERY_LABELS[parsedPreview.deliveryMode]}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleSaveParsedPreview()}
                disabled={saving}
                className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Save &amp; Enable</span>
              </button>
              <button
                type="button"
                onClick={() => setParsedPreview(null)}
                className="rounded-lg border border-[#2C3340] px-2.5 py-1.5 text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Quick-Start Presets */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-[#8F9BAD]">Quick presets:</span>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleCreatePreset('briefing')}
            className="rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap"
          >
            + Daily Briefing 08:00
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleCreatePreset('hydration')}
            className="rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap"
          >
            + Hydration Break 50m
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleCreatePreset('vault')}
            className="rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap"
          >
            + Nightly Vault Scan 23:00
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleCreatePreset('startup')}
            className="rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap"
          >
            + Startup Check-In
          </button>
        </div>

        {feedback && <div className="text-xs text-[#5BA2FF]">{feedback}</div>}
      </section>

      {/* Pending Safety Approvals */}
      {pendingScheduleApprovals.length > 0 && (
        <section className="rounded-xl border border-[#F59E0B]/50 bg-[#1D222B] p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#F59E0B]">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>Pending Sensitive Action Approvals ({pendingScheduleApprovals.length})</span>
          </div>
          <div className="divide-y divide-[#2C3340] border-t border-[#2C3340]">
            {pendingScheduleApprovals.map((run) => (
              <div key={run.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium text-[#E8F0FF]">
                    {run.scheduleName || 'Scheduled Action'} ·{' '}
                    <span className="text-[#F59E0B]">
                      {run.confirmationPayload?.actionLabel || run.summary}
                    </span>
                  </div>
                  <div className="text-[#8F9BAD]">
                    {run.confirmationPayload?.reason || run.outputText}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void resolveScheduleApproval(run.id, 'approve')}
                    className="rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap"
                  >
                    Approve &amp; Run
                  </button>
                  <button
                    type="button"
                    onClick={() => void resolveScheduleApproval(run.id, 'reject')}
                    className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
                  >
                    Skip
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Missed Runs Recovery */}
      {missedSchedules.length > 0 && (
        <section className="rounded-xl border border-[#368BFF]/40 bg-[#1D222B] p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#5BA2FF]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Missed Automations While Offline ({missedSchedules.length})</span>
          </div>
          <div className="divide-y divide-[#2C3340] border-t border-[#2C3340]">
            {missedSchedules.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium text-[#E8F0FF]">
                    {s.name} · <span className="font-mono text-[#F59E0B]">{s.missedCount} missed</span>
                  </div>
                  <div className="text-[#8F9BAD]">
                    Schedule: {formatFrequencySummary(s)} · Next run: {formatScheduleDateTime(s.nextRunAt, s.timezone)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void recoverMissedAutomation(s.id, 'catchup')}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Catch Up Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void recoverMissedAutomation(s.id, 'skip')}
                    className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
                  >
                    Skip Missed
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Create / Edit Form */}
      {formOpen && (
        <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
              {editingId ? 'Edit Scheduled Automation' : 'Create Scheduled Automation'}
            </h3>
            <button
              type="button"
              onClick={() => {
                resetForm();
                setFormOpen(false);
              }}
              className="rounded p-1 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
              aria-label="Close schedule form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSaveForm} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="block text-[#8F9BAD]">Automation Name</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Morning Weather & Tasks Briefing"
                  className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[#8F9BAD]">Action Type</span>
                <select
                  value={actionType}
                  onChange={(e) => setActionType(e.target.value as ScheduleActionType)}
                  className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                >
                  {(Object.keys(ACTION_LABELS) as ScheduleActionType[]).map((key) => (
                    <option key={key} value={key}>
                      {ACTION_LABELS[key]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1">
                <span className="block text-[#8F9BAD]">Frequency</span>
                <select
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as ScheduleFrequency)}
                  className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                >
                  {(Object.keys(FREQUENCY_LABELS) as ScheduleFrequency[]).map((key) => (
                    <option key={key} value={key}>
                      {FREQUENCY_LABELS[key]}
                    </option>
                  ))}
                </select>
              </label>

              {(frequency === 'daily' || frequency === 'weekly') && (
                <label className="space-y-1">
                  <span className="block text-[#8F9BAD]">Time ({localTimeZone})</span>
                  <input
                    type="time"
                    value={timeOfDay}
                    onChange={(e) => setTimeOfDay(e.target.value)}
                    className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  />
                </label>
              )}

              {frequency === 'interval' && (
                <label className="space-y-1">
                  <span className="block text-[#8F9BAD]">Repeat Every (minutes)</span>
                  <input
                    type="number"
                    min={1}
                    max={10080}
                    value={intervalMinutes}
                    onChange={(e) => setIntervalMinutes(Math.max(1, Number(e.target.value) || 60))}
                    className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  />
                </label>
              )}

              {frequency === 'once' && (
                <label className="space-y-1">
                  <span className="block text-[#8F9BAD]">Run Date &amp; Time</span>
                  <input
                    type="datetime-local"
                    value={oneTimeLocal}
                    onChange={(e) => setOneTimeLocal(e.target.value)}
                    className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  />
                </label>
              )}

              <label className="space-y-1">
                <span className="block text-[#8F9BAD]">Delivery Mode</span>
                <select
                  value={deliveryMode}
                  onChange={(e) => setDeliveryMode(e.target.value as ScheduleDeliveryMode)}
                  className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                >
                  {(Object.keys(DELIVERY_LABELS) as ScheduleDeliveryMode[]).map((key) => (
                    <option key={key} value={key}>
                      {DELIVERY_LABELS[key]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {frequency === 'weekly' && (
              <div className="space-y-1.5">
                <span className="block text-[#8F9BAD]">Days of Week</span>
                <div className="flex flex-wrap gap-1.5">
                  {DAY_NAMES.map((label, idx) => {
                    const active = daysOfWeek.includes(idx);
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => toggleDay(idx)}
                        className={`rounded-lg border px-2.5 py-1 text-xs cursor-pointer ${
                          active
                            ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                            : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Action-Specific Controls */}
            {actionType === 'morning_briefing' && (
              <div className="space-y-3 border-t border-[#2C3340] pt-3">
                <div className="flex flex-wrap items-center gap-4 text-[#E8F0FF]">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeWeather}
                      onChange={(e) => setIncludeWeather(e.target.checked)}
                    />
                    <span>Weather</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeNews}
                      onChange={(e) => setIncludeNews(e.target.checked)}
                    />
                    <span>Top News</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeTasks}
                      onChange={(e) => setIncludeTasks(e.target.checked)}
                    />
                    <span>Pending Tasks</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeNotes}
                      onChange={(e) => setIncludeNotes(e.target.checked)}
                    />
                    <span>Sticky Notes</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeMemories}
                      onChange={(e) => setIncludeMemories(e.target.checked)}
                    />
                    <span>Key Memories</span>
                  </label>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="block text-[#8F9BAD]">Weather City (optional)</span>
                    <input
                      type="text"
                      value={locationText}
                      onChange={(e) => setLocationText(e.target.value)}
                      placeholder="e.g. Dhaka"
                      className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[#8F9BAD]">Custom Briefing Focus (optional)</span>
                    <input
                      type="text"
                      value={promptText}
                      onChange={(e) => setPromptText(e.target.value)}
                      placeholder="e.g. Highlight coding deadlines first"
                      className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                    />
                  </label>
                </div>
              </div>
            )}

            {actionType === 'ai_prompt' && (
              <label className="block space-y-1">
                <span className="block text-[#8F9BAD]">AI Instruction (can use Live Search &amp; Connected MCP tools)</span>
                <textarea
                  rows={2}
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  placeholder="e.g. Summarize today's tech headlines and remind me of my top 3 open tasks."
                  className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
              </label>
            )}

            {actionType === 'pc_command' && (
              <label className="block space-y-1">
                <span className="block text-[#8F9BAD]">
                  PC Control Command (high-risk commands pause for your confirmation before executing)
                </span>
                <input
                  type="text"
                  value={pcCommand}
                  onChange={(e) => setPcCommand(e.target.value)}
                  placeholder="e.g. take screenshot or organize downloads folder"
                  className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
              </label>
            )}

            {actionType === 'mcp_workflow' && (
              <div className="space-y-3 border-t border-[#2C3340] pt-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="block text-[#8F9BAD]">Connected MCP Server (optional)</span>
                    <select
                      value={mcpServerId}
                      onChange={(e) => {
                        setMcpServerId(e.target.value);
                        setMcpToolId('');
                      }}
                      className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                    >
                      <option value="">AI decides across all active MCP tools</option>
                      {mcpServers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.toolCount} tools)
                        </option>
                      ))}
                    </select>
                  </label>
                  {selectedMcpServer && (
                    <label className="space-y-1">
                      <span className="block text-[#8F9BAD]">Specific MCP Tool (optional)</span>
                      <select
                        value={mcpToolId}
                        onChange={(e) => setMcpToolId(e.target.value)}
                        className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                      >
                        <option value="">Let AI choose tool from {selectedMcpServer.name}</option>
                        {selectedServerTools.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.toolName} ({t.permission})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                {mcpToolId ? (
                  <label className="block space-y-1">
                    <span className="block text-[#8F9BAD]">Tool Arguments JSON</span>
                    <textarea
                      rows={2}
                      value={mcpArgsJson}
                      onChange={(e) => setMcpArgsJson(e.target.value)}
                      className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                    />
                  </label>
                ) : (
                  <label className="block space-y-1">
                    <span className="block text-[#8F9BAD]">MCP Workflow Prompt</span>
                    <input
                      type="text"
                      value={promptText}
                      onChange={(e) => setPromptText(e.target.value)}
                      placeholder="e.g. Read my latest diary entries and write a 3-line reflection"
                      className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                    />
                  </label>
                )}
              </div>
            )}

            {actionType === 'wellbeing_reminder' && (
              <label className="block space-y-1">
                <span className="block text-[#8F9BAD]">Reminder Message (0 AI tokens used)</span>
                <input
                  type="text"
                  value={reminderMessage}
                  onChange={(e) => setReminderMessage(e.target.value)}
                  placeholder="e.g. পানি খেয়ে নাও এবং ২ মিনিট চোখের বিশ্রাম নাও!"
                  className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
              </label>
            )}

            {actionType === 'vault_scan' && (
              <label className="inline-flex items-center gap-2 text-[#E8F0FF] cursor-pointer">
                <input
                  type="checkbox"
                  checked={runAiTagging}
                  onChange={(e) => setRunAiTagging(e.target.checked)}
                />
                <span>Tag newly indexed screenshots &amp; receipts with Gemini Vision</span>
              </label>
            )}

            {/* Quiet Hours */}
            <div className="grid grid-cols-1 gap-3 border-t border-[#2C3340] pt-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="block text-[#8F9BAD]">Quiet Hours Start (suppresses voice/alerts)</span>
                <input
                  type="time"
                  value={quietHoursStart}
                  onChange={(e) => setQuietHoursStart(e.target.value)}
                  className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[#8F9BAD]">Quiet Hours End</span>
                <input
                  type="time"
                  value={quietHoursEnd}
                  onChange={(e) => setQuietHoursEnd(e.target.value)}
                  className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setFormOpen(false);
                }}
                className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3.5 py-2 text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-medium text-white hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Automation'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Automations List */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Configured Automations ({schedules.length})
          </h3>
          <span className="text-[11px] text-[#8F9BAD]">
            Background checks run every 15–20s
          </span>
        </div>

        {schedules.length === 0 ? (
          <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-6 text-center text-xs text-[#8F9BAD]">
            No scheduled automations yet. Use the natural-language command bar or pick a preset above.
          </div>
        ) : (
          <div className="divide-y divide-[#2C3340] border-t border-[#2C3340]">
            {schedules.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <CalendarClock className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
                    <span className={`font-medium ${s.enabled ? 'text-[#E8F0FF]' : 'text-[#8F9BAD]'}`}>
                      {s.name}
                    </span>
                    <span
                      className={`font-mono text-[11px] ${
                        s.enabled ? 'text-[#42C98A]' : 'text-[#8F9BAD]'
                      }`}
                    >
                      {s.enabled ? 'Enabled' : 'Paused'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#8F9BAD] tabular-nums">
                    {ACTION_LABELS[s.actionType]} · {formatFrequencySummary(s)} · Next:{' '}
                    {s.enabled ? formatScheduleDateTime(s.nextRunAt, s.timezone) : 'Paused'} · Last:{' '}
                    {s.lastStatus}
                    {s.quietHoursStart && s.quietHoursEnd
                      ? ` · Quiet ${s.quietHoursStart}–${s.quietHoursEnd}`
                      : ''}
                  </div>
                  {(s.lastError || s.lastResult) && (
                    <div className="truncate text-[11px] text-[#B7C3D4]">
                      {s.lastError ? `Error: ${s.lastError}` : s.lastResult}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => void handleRunNow(s)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#368BFF]/45 bg-[#223552] px-2.5 py-1.5 text-[11px] font-medium text-[#E8F0FF] hover:bg-[#2B4368] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Play className="h-3 w-3" />
                    <span>{busyId === s.id ? 'Running...' : 'Run Now'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void updateAutomation(s.id, { enabled: !s.enabled })}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1.5 text-[11px] text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
                    title={s.enabled ? 'Pause automation' : 'Resume automation'}
                  >
                    {s.enabled ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    <span>{s.enabled ? 'Pause' : 'Resume'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditForm(s)}
                    className="rounded-lg border border-[#2C3340] bg-[#161A22] p-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
                    aria-label={`Edit ${s.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteAutomation(s.id)}
                    className="rounded-lg border border-[#2C3340] bg-[#161A22] p-1.5 text-[#8F9BAD] hover:text-[#F87171] cursor-pointer"
                    aria-label={`Delete ${s.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Execution History Log */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Execution History
          </h3>
          <span className="text-[11px] text-[#8F9BAD] tabular-nums">
            Showing latest {Math.min(20, scheduleRuns.length)} runs
          </span>
        </div>

        {scheduleRuns.length === 0 ? (
          <div className="text-xs text-[#8F9BAD]">No automation runs recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#2C3340] text-[11px] text-[#8F9BAD]">
                  <th className="py-2 pr-3 font-medium">Time</th>
                  <th className="py-2 pr-3 font-medium">Automation</th>
                  <th className="py-2 pr-3 font-medium">Trigger</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Duration</th>
                  <th className="py-2 font-medium">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2C3340]">
                {scheduleRuns.slice(0, 20).map((run) => (
                  <tr key={run.id} className="align-top">
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-[#8F9BAD] whitespace-nowrap tabular-nums">
                      {formatScheduleDateTime(run.executedAt, localTimeZone)}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-[#E8F0FF] whitespace-nowrap">
                      {run.scheduleName || run.scheduleId}
                    </td>
                    <td className="py-2.5 pr-3 text-[#8F9BAD] whitespace-nowrap">{run.triggerSource}</td>
                    <td
                      className={`py-2.5 pr-3 font-mono whitespace-nowrap ${
                        run.status === 'success'
                          ? 'text-[#42C98A]'
                          : run.status === 'failed'
                            ? 'text-[#F87171]'
                            : run.status === 'pending_approval'
                              ? 'text-[#F59E0B]'
                              : 'text-[#8F9BAD]'
                      }`}
                    >
                      {run.status}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-[#8F9BAD] whitespace-nowrap tabular-nums">
                      {run.durationMs}ms
                    </td>
                    <td className="py-2.5 text-[#B7C3D4]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="line-clamp-2">{run.errorMessage || run.outputText || run.summary}</span>
                        {run.conversationId && (
                          <button
                            type="button"
                            onClick={() => openConversationInChat(run.conversationId!)}
                            className="inline-flex items-center gap-1 rounded border border-[#2C3340] bg-[#161A22] px-2 py-0.5 text-[11px] text-[#5BA2FF] hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <MessageSquare className="h-3 w-3" />
                            <span>Chat</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
