import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  CalendarClock,
  Camera,
  Check,
  CheckSquare,
  FileText,
  Flag,
  Hourglass,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Pencil,
  PictureInPicture2,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  StickyNote,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../../services/apiClient';
import { startSpeechRecognition, unlockAudioContext } from '../../services/voice/voiceEngine';
import { getClientTimeContext } from '../../utils/clientTime';
import { useKitsu } from '../../store/KitsuContext';
import type {
  PcSystemSnapshot,
  QuickActionToolId,
  StickyNoteColor,
  TimerPresetMode,
  TodoTaskItem,
} from '../../types/kitsu';
import {
  formatCountdownClock,
  formatStopwatchClock,
  playTimerAlertChime,
} from '../../utils/alertSound';

interface SystemSummary {
  platform: string;
  arch: string;
  hostname: string;
  cpuCount: number;
  totalMemoryBytes: number;
  freeMemoryBytes: number;
}

interface QuickActionsWorkbenchProps {
  tasks: TodoTaskItem[];
  onToggleTask: (id: string) => void;
  onAddTask: (
    title: string,
    priority?: 'normal' | 'high',
    options?: { note?: string; due_at?: string | null }
  ) => void;
  onDeleteTask: (id: string) => void;
  onClearCompletedTasks: () => void;
  onOpenPcControl?: () => void;
  onToggleFloating: () => void;
  floatingOverlayOpen: boolean;
  systemInfo: SystemSummary | null;
}

function toLocalDateTimeInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalDateTimeInput(localVal: string): string | null {
  if (!localVal.trim()) return null;
  const d = new Date(localVal);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function formatTaskDueBadge(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

const TIMER_PRESETS: Array<{
  mode: TimerPresetMode;
  seconds: number;
  shortLabel: string;
  fullLabel: string;
}> = [
  { mode: 'focus', seconds: 25 * 60, shortLabel: '25m Focus', fullLabel: 'Pomodoro Focus' },
  { mode: 'break', seconds: 5 * 60, shortLabel: '5m Break', fullLabel: 'Short Break' },
  { mode: 'short', seconds: 15 * 60, shortLabel: '15m', fullLabel: '15 Min Sprint' },
  { mode: 'short', seconds: 10 * 60, shortLabel: '10m', fullLabel: '10 Min Timer' },
];

const NOTE_COLOR_STYLES: Record<StickyNoteColor, { dot: string; border: string; label: string }> = {
  blue: { dot: 'bg-[#368BFF]', border: 'border-[#368BFF]/50', label: 'Blue' },
  amber: { dot: 'bg-[#F5B74F]', border: 'border-[#F5B74F]/50', label: 'Amber' },
  emerald: { dot: 'bg-[#42C98A]', border: 'border-[#42C98A]/50', label: 'Emerald' },
  rose: { dot: 'bg-[#F06D78]', border: 'border-[#F06D78]/50', label: 'Rose' },
};

export function QuickActionsWorkbench({
  tasks,
  onToggleTask,
  onAddTask,
  onDeleteTask,
  onClearCompletedTasks,
  onOpenPcControl,
  onToggleFloating,
  floatingOverlayOpen,
  systemInfo,
}: QuickActionsWorkbenchProps) {
  const {
    activeQuickActionTab: activeTool,
    setActiveQuickActionTab: setActiveTool,
    applyQuickActionCommand,
    lastPcAction,
    lastPcActionAt,
    notifyPcAction,
    updateTaskDetails,
    runTaskWithAi,
    runningTaskAiId,
    dueTaskAlerts,
    dismissDueTaskAlert,
    timerState,
    selectTimerPreset,
    startTimer,
    pauseTimer,
    resetTimer,
    dismissTimerComplete,
    toggleTimerSound,
    stopwatchState,
    startStopwatch,
    pauseStopwatch,
    lapStopwatch,
    resetStopwatch,
    stickyNotes,
    addStickyNote,
    updateStickyNote,
    togglePinStickyNote,
    setStickyNoteColor,
    deleteStickyNote,
    settings,
    setEmotion,
    speakMessage,
    notifyUserInteraction,
    setUserConversationBusy,
  } = useKitsu();

  // Tasks pane state
  const [taskInput, setTaskInput] = useState('');
  const [taskNoteInput, setTaskNoteInput] = useState('');
  const [taskDueInput, setTaskDueInput] = useState('');
  const [showTaskScheduleFields, setShowTaskScheduleFields] = useState(false);
  const [taskPriority, setTaskPriority] = useState<'normal' | 'high'>('normal');
  const [taskFilter, setTaskFilter] = useState<'all' | 'active' | 'done'>('all');
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTaskTitle, setEditTaskTitle] = useState('');
  const [editTaskNote, setEditTaskNote] = useState('');
  const [editTaskDue, setEditTaskDue] = useState('');

  // Timer custom minutes input
  const [customMinutes, setCustomMinutes] = useState('30');

  // Sticky Notes state
  const [noteInput, setNoteInput] = useState('');
  const [noteColor, setNoteColor] = useState<StickyNoteColor>('blue');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');

  // PC Quick Controls state
  const [pcSnapshot, setPcSnapshot] = useState<PcSystemSnapshot | null>(null);
  const [pcVolume, setPcVolume] = useState<{ volumePct?: number; muted?: boolean } | null>(null);
  const [pcBusyAction, setPcBusyAction] = useState<string | null>(null);
  const [pcFeedback, setPcFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingLockConfirmId, setPendingLockConfirmId] = useState<string | null>(null);

  // Direct minimal voice command state
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceProcessing, setVoiceProcessing] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const stopVoiceRef = useRef<(() => void) | null>(null);
  const voiceTimerRef = useRef<number | null>(null);
  const quickVoiceHistoryRef = useRef<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const voiceListeningRef = useRef(false);
  voiceListeningRef.current = voiceListening;

  const pendingTasksCount = tasks.filter((t) => !t.done).length;
  const doneTasksCount = tasks.filter((t) => t.done).length;

  const filteredTasks = useMemo(() => {
    if (taskFilter === 'active') return tasks.filter((t) => !t.done);
    if (taskFilter === 'done') return tasks.filter((t) => t.done);
    return tasks;
  }, [tasks, taskFilter]);

  const sortedNotes = useMemo(() => {
    return [...stickyNotes].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [stickyNotes]);

  const refreshPcStatus = async () => {
    setPcBusyAction('status');
    try {
      const res = await api.getPcStatus();
      setPcSnapshot(res.snapshot);
      if (res.volume?.ok) {
        setPcVolume({ volumePct: res.volume.volumePct, muted: res.volume.muted });
      }
      setPcFeedback(null);
    } catch (err) {
      setPcFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to reach PC Control bridge.',
      });
    } finally {
      setPcBusyAction(null);
    }
  };

  useEffect(() => {
    if (activeTool === 'pc') {
      void refreshPcStatus();
    }
  }, [activeTool]);

  // Sync PC Quick Controls state when commands are triggered via voice or chat
  useEffect(() => {
    if (!lastPcActionAt || !lastPcAction) return;
    const data = lastPcAction.data as { volumePct?: number; muted?: boolean } | undefined;
    if (data && (typeof data.volumePct === 'number' || typeof data.muted === 'boolean')) {
      setPcVolume((prev) => ({
        volumePct: typeof data.volumePct === 'number' ? data.volumePct : prev?.volumePct,
        muted: typeof data.muted === 'boolean' ? data.muted : prev?.muted,
      }));
    }
    if (lastPcAction.requiresConfirmation && lastPcAction.confirmationId) {
      setPendingLockConfirmId(lastPcAction.confirmationId);
      setActiveTool('pc');
    } else {
      setPendingLockConfirmId(null);
      if (lastPcAction.ok && activeTool === 'pc') {
        void refreshPcStatus();
      }
    }
    setPcFeedback({
      ok: lastPcAction.ok,
      text: lastPcAction.bengaliResponse || lastPcAction.error || 'PC action processed.',
    });
  }, [lastPcActionAt, lastPcAction, activeTool, setActiveTool]);

  useEffect(() => {
    return () => {
      stopVoiceRef.current?.();
      if (voiceTimerRef.current) {
        window.clearTimeout(voiceTimerRef.current);
      }
      setUserConversationBusy(false);
    };
  }, [setUserConversationBusy]);

  const showTransientVoiceFeedback = (ok: boolean, text: string) => {
    if (voiceTimerRef.current) {
      window.clearTimeout(voiceTimerRef.current);
    }
    setVoiceFeedback({ ok, text });
    voiceTimerRef.current = window.setTimeout(() => {
      setVoiceFeedback(null);
    }, 5200);
  };

  const executeSpokenQuickCommand = async (rawTranscript: string) => {
    const cleaned = rawTranscript.trim();
    if (!cleaned) return;
    setVoiceProcessing(true);
    notifyUserInteraction();
    const shouldSpeak = settings.voice.ttsEnabled && settings.voice.autoSpeakReplies !== false;
    try {
      // 1. Check explicit PC Quick Controls first if direct (Sync/Refresh/Status)
      if (settings.pc_control?.enabled !== false) {
        if (
          /(?:\b(?:pc\s*(?:sync|refresh|status)|sync\s*pc)\b|পিসি\s*(?:সিঙ্ক|রিফ্রেশ|স্ট্যাটাস))/i.test(
            cleaned
          )
        ) {
          setActiveTool('pc');
          await refreshPcStatus();
          const msg = 'PC status refreshed.';
          showTransientVoiceFeedback(true, msg);
          if (shouldSpeak) void speakMessage(msg, 'happy');
          return;
        }
      }

      // 2. Ask AI FIRST (with current local time/date + recent voice context).
      // AI will reply naturally and ONLY emit Quick Action commands when details are clear.
      const qa = await api.runQuickActionCommand(cleaned, {
        history: quickVoiceHistoryRef.current.slice(-6),
        clientTime: getClientTimeContext(),
      });

      if (qa && qa.handled) {
        const actionsToApply =
          'quickActions' in qa && Array.isArray(qa.quickActions) && qa.quickActions.length > 0
            ? qa.quickActions
            : [qa];
        let resolvedReply = qa.replyText || '';
        for (const act of actionsToApply) {
          const appliedReply = applyQuickActionCommand(act);
          if (
            appliedReply &&
            (!resolvedReply || act.kind === 'stopwatch_status' || act.kind === 'timer_status')
          ) {
            resolvedReply = appliedReply;
          }
        }
        quickVoiceHistoryRef.current = [
          ...quickVoiceHistoryRef.current.slice(-4),
          { role: 'user', content: cleaned },
          { role: 'assistant', content: resolvedReply },
        ];
        showTransientVoiceFeedback(true, resolvedReply);
        setEmotion(qa.emotion || 'happy', { durationMs: 4200 });
        if (shouldSpeak && resolvedReply) {
          void speakMessage(resolvedReply, qa.emotion || 'happy');
        }
        return;
      }

      if (qa && 'aiAnswered' in qa && qa.aiAnswered && qa.replyText) {
        quickVoiceHistoryRef.current = [
          ...quickVoiceHistoryRef.current.slice(-4),
          { role: 'user', content: cleaned },
          { role: 'assistant', content: qa.replyText },
        ];
        showTransientVoiceFeedback(true, qa.replyText);
        setEmotion(qa.emotion || 'happy', { durationMs: 4200 });
        if (shouldSpeak) {
          void speakMessage(qa.replyText, qa.emotion || 'happy');
        }
        return;
      }

      // 3. PC Quick Controls voice commands (when not handled conversationally)
      if (settings.pc_control?.enabled !== false) {
        const pc = await api.tryPcCommand(cleaned, 'voice');
        if (pc && pc.handled) {
          notifyPcAction(pc);
          setActiveTool('pc');
          showTransientVoiceFeedback(pc.ok, pc.bengaliResponse || pc.error || 'PC action ready.');
          setEmotion(pc.emotion || 'happy', { durationMs: 4200 });
          if (shouldSpeak && pc.bengaliResponse) {
            void speakMessage(pc.bengaliResponse, pc.emotion || 'happy');
          }
          return;
        }
      }

      const fallbackReply =
        (qa && 'replyText' in qa && qa.replyText) ||
        `Heard "${cleaned}" — try task, timer, watch, note, or PC.`;
      showTransientVoiceFeedback(false, fallbackReply);
    } catch (err) {
      showTransientVoiceFeedback(
        false,
        err instanceof Error ? err.message : 'Unable to run voice command.'
      );
    } finally {
      setVoiceProcessing(false);
    }
  };

  const startFallbackAudioCapture = async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      showTransientVoiceFeedback(false, 'Microphone is unavailable in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream);
      let stopped = false;

      const finishCapture = () => {
        if (stopped) return;
        stopped = true;
        setVoiceListening(false);
        setUserConversationBusy(false);
        stopVoiceRef.current = null;
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // ignore
          }
        }
      };

      const maxTimer = window.setTimeout(finishCapture, 6500);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        window.clearTimeout(maxTimer);
        stream.getTracks().forEach((t) => t.stop());
        if (chunks.length === 0) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        setVoiceProcessing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const res = typeof reader.result === 'string' ? reader.result : '';
              const comma = res.indexOf(',');
              resolve(comma >= 0 ? res.slice(comma + 1) : res);
            };
            reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
            reader.readAsDataURL(blob);
          });
          const res = await api.transcribeAudio({
            audioBase64: base64,
            mimeType: blob.type || 'audio/webm',
            language: settings.voice.recognitionLang || 'bn-BD',
          });
          if (res.transcript?.trim()) {
            await executeSpokenQuickCommand(res.transcript.trim());
          } else {
            showTransientVoiceFeedback(false, 'No speech detected. Try again.');
          }
        } catch (err) {
          showTransientVoiceFeedback(
            false,
            err instanceof Error ? err.message : 'Voice transcription unavailable.'
          );
        } finally {
          setVoiceProcessing(false);
        }
      };

      stopVoiceRef.current = finishCapture;
      recorder.start();
      setVoiceListening(true);
      setUserConversationBusy(true);
    } catch {
      setVoiceListening(false);
      setUserConversationBusy(false);
      showTransientVoiceFeedback(false, 'Microphone permission denied.');
    }
  };

  const toggleQuickVoiceMic = () => {
    notifyUserInteraction();
    if (voiceListeningRef.current) {
      stopVoiceRef.current?.();
      stopVoiceRef.current = null;
      setVoiceListening(false);
      setUserConversationBusy(false);
      return;
    }

    unlockAudioContext();
    setVoiceFeedback(null);

    const win =
      typeof window !== 'undefined'
        ? (window as unknown as {
            SpeechRecognition?: unknown;
            webkitSpeechRecognition?: unknown;
          })
        : {};
    const hasSpeechRec = Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);

    if (!hasSpeechRec) {
      void startFallbackAudioCapture();
      return;
    }

    let latestTranscript = '';
    let dispatched = false;
    setVoiceListening(true);
    setUserConversationBusy(true);

    const stop = startSpeechRecognition({
      lang: settings.voice.recognitionLang || 'bn-BD',
      onInterimOrFinal: (text, isFinal) => {
        latestTranscript = text;
        if (isFinal && !dispatched && text.trim()) {
          dispatched = true;
          stopVoiceRef.current?.();
          stopVoiceRef.current = null;
          setVoiceListening(false);
          setUserConversationBusy(false);
          void executeSpokenQuickCommand(text.trim());
        }
      },
      onError: (err) => {
        stopVoiceRef.current = null;
        setVoiceListening(false);
        setUserConversationBusy(false);
        showTransientVoiceFeedback(false, err);
      },
      onEnd: () => {
        stopVoiceRef.current = null;
        setVoiceListening(false);
        setUserConversationBusy(false);
        if (!dispatched && latestTranscript.trim()) {
          dispatched = true;
          void executeSpokenQuickCommand(latestTranscript.trim());
        }
      },
    });

    if (!stop) {
      setVoiceListening(false);
      setUserConversationBusy(false);
      void startFallbackAudioCapture();
    } else {
      stopVoiceRef.current = stop;
    }
  };

  const handleTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = taskInput.trim();
    if (!cleaned) return;
    notifyUserInteraction();
    onAddTask(cleaned, taskPriority, {
      note: taskNoteInput.trim(),
      due_at: fromLocalDateTimeInput(taskDueInput),
    });
    setTaskInput('');
    setTaskNoteInput('');
    setTaskDueInput('');
    setShowTaskScheduleFields(false);
    setTaskPriority('normal');
  };

  const applyQuickScheduleOffset = (minutesFromNow: number) => {
    const d = new Date(Date.now() + minutesFromNow * 60 * 1000);
    setTaskDueInput(toLocalDateTimeInput(d.toISOString()));
    setShowTaskScheduleFields(true);
  };

  const applyTomorrowMorningSchedule = () => {
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0, 0);
    setTaskDueInput(toLocalDateTimeInput(d.toISOString()));
    setShowTaskScheduleFields(true);
  };

  const handleSaveTaskEdit = async (id: string) => {
    const cleaned = editTaskTitle.trim();
    if (!cleaned) return;
    await updateTaskDetails(id, {
      title: cleaned,
      note: editTaskNote.trim(),
      due_at: fromLocalDateTimeInput(editTaskDue),
    });
    setEditingTaskId(null);
  };

  const handleCustomTimerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Number(customMinutes);
    if (!Number.isFinite(mins) || mins <= 0) return;
    const clampedMins = Math.min(480, Math.max(0.5, mins));
    notifyUserInteraction();
    selectTimerPreset('custom', Math.round(clampedMins * 60), `${clampedMins} Min Custom`);
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = noteInput.trim();
    if (!cleaned) return;
    notifyUserInteraction();
    addStickyNote(cleaned, noteColor);
    setNoteInput('');
  };

  const handleSaveEditNote = (id: string) => {
    const cleaned = editingNoteText.trim();
    if (!cleaned) return;
    updateStickyNote(id, cleaned);
    setEditingNoteId(null);
    setEditingNoteText('');
  };

  const runVolumeAction = async (action: 'up' | 'down' | 'mute' | 'unmute') => {
    notifyUserInteraction();
    setPcBusyAction(action);
    try {
      const res = await api.runPcToolDirect(
        'VOLUME_CONTROL',
        action === 'up' || action === 'down' ? { action, amount: 10 } : { action },
        'ui'
      );
      const data = res.data as { volumePct?: number; muted?: boolean } | undefined;
      if (data && (typeof data.volumePct === 'number' || typeof data.muted === 'boolean')) {
        setPcVolume((prev) => ({
          volumePct: typeof data.volumePct === 'number' ? data.volumePct : prev?.volumePct,
          muted: typeof data.muted === 'boolean' ? data.muted : prev?.muted,
        }));
      }
      setPcFeedback({
        ok: res.ok,
        text: res.ok
          ? res.bengaliResponse || `Volume ${action} applied.`
          : res.error || res.bengaliResponse || 'Volume command failed.',
      });
    } catch (err) {
      setPcFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Volume action failed.',
      });
    } finally {
      setPcBusyAction(null);
    }
  };

  const runScreenshotAction = async () => {
    notifyUserInteraction();
    setPcBusyAction('screenshot');
    try {
      const res = await api.runPcToolDirect('TAKE_SCREENSHOT', {}, 'ui');
      const data = res.data as { filename?: string } | undefined;
      setPcFeedback({
        ok: res.ok,
        text: res.ok
          ? data?.filename
            ? `Saved screenshot: ${data.filename}`
            : res.bengaliResponse || 'Screenshot saved.'
          : res.error || res.bengaliResponse || 'Screenshot failed.',
      });
    } catch (err) {
      setPcFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Screenshot failed.',
      });
    } finally {
      setPcBusyAction(null);
    }
  };

  const requestLockPc = async () => {
    notifyUserInteraction();
    setPcBusyAction('lock');
    try {
      const res = await api.runPcToolDirect('SYSTEM_POWER', { action: 'lock' }, 'ui');
      if (res.requiresConfirmation && res.confirmationId) {
        setPendingLockConfirmId(res.confirmationId);
        setPcFeedback({
          ok: true,
          text: 'Confirm screen lock below to proceed.',
        });
      } else {
        setPcFeedback({
          ok: res.ok,
          text: res.ok ? res.bengaliResponse || 'Lock initiated.' : res.error || 'Lock failed.',
        });
      }
    } catch (err) {
      setPcFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Lock request failed.',
      });
    } finally {
      setPcBusyAction(null);
    }
  };

  const confirmLockPc = async (approved: boolean) => {
    if (!pendingLockConfirmId) return;
    const confirmationId = pendingLockConfirmId;
    setPendingLockConfirmId(null);
    setPcBusyAction('lock');
    try {
      const res = await api.confirmPcAction(confirmationId, approved);
      notifyPcAction({ ...res, confirmationId, requiresConfirmation: false });
      setPcFeedback({
        ok: res.ok,
        text: approved
          ? res.ok
            ? 'Screen lock executed.'
            : res.error || 'Screen lock failed.'
          : 'Screen lock cancelled.',
      });
    } catch (err) {
      setPcFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Confirmation failed.',
      });
    } finally {
      setPcBusyAction(null);
    }
  };

  const timerProgressPct =
    timerState.durationSeconds > 0
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(
              ((timerState.durationSeconds - timerState.remainingSeconds) /
                timerState.durationSeconds) *
                100
            )
          )
        )
      : 0;

  const formatBytes = (bytes: number) => `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;

  return (
    <section
      aria-label="Quick Actions Workbench"
      className="rounded-xl border border-[#343B48] bg-[#222630] p-3 space-y-2.5"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">Quick Actions</h3>
        <div className="flex items-center gap-1.5">
          {timerState.status === 'running' && activeTool !== 'timer' && (
            <button
              type="button"
              onClick={() => setActiveTool('timer')}
              className="inline-flex items-center gap-1 text-[11px] font-mono text-[#5BA2FF] hover:text-[#E8F0FF] cursor-pointer tabular-nums"
              title="Jump to active timer"
            >
              <Hourglass className="h-3.5 w-3.5" />
              <span>{formatCountdownClock(timerState.remainingSeconds)}</span>
            </button>
          )}
          {stopwatchState.status === 'running' && activeTool !== 'stopwatch' && (
            <button
              type="button"
              onClick={() => setActiveTool('stopwatch')}
              className="inline-flex items-center gap-1 text-[11px] font-mono text-[#42C98A] hover:text-[#E8F0FF] cursor-pointer tabular-nums"
              title="Jump to running stopwatch"
            >
              <Timer className="h-3.5 w-3.5" />
              <span>{formatStopwatchClock(stopwatchState.elapsedMs)}</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleQuickVoiceMic}
            disabled={voiceProcessing}
            title={
              voiceListening
                ? 'Listening for Quick Action command (click to stop)'
                : 'Speak any Quick Action (Tasks, Timer, Watch, Notes, PC)'
            }
            aria-label={voiceListening ? 'Stop voice command' : 'Speak Quick Action command'}
            className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-60 ${
              voiceListening
                ? 'border-[#F06D78] bg-[#F06D78]/15 text-[#F06D78]'
                : voiceProcessing
                  ? 'border-[#368BFF]/60 bg-[#223552] text-[#5BA2FF]'
                  : 'border-[#343B48] bg-[#161A22] text-[#929DAD] hover:border-[#368BFF]/60 hover:text-[#E8F0FF]'
            }`}
          >
            {voiceProcessing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : voiceListening ? (
              <MicOff className="h-3.5 w-3.5 animate-pulse" />
            ) : (
              <Mic className="h-3.5 w-3.5" />
            )}
            <span>{voiceListening ? 'Listening' : voiceProcessing ? 'Working' : 'Speak'}</span>
          </button>
        </div>
      </div>

      {/* Transient Single-Line Voice Feedback */}
      {voiceFeedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
            voiceFeedback.ok
              ? 'border-[#368BFF]/40 bg-[#161A22] text-[#E8F0FF]'
              : 'border-[#F5B74F]/40 bg-[#161A22] text-[#F5B74F]'
          }`}
        >
          <span className="truncate">{voiceFeedback.text}</span>
          <button
            type="button"
            onClick={() => setVoiceFeedback(null)}
            className="text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer shrink-0"
            aria-label="Dismiss voice status"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Scheduled Task AI Result Banners */}
      {dueTaskAlerts.map((alertTask) => (
        <div
          key={alertTask.id}
          role="status"
          className="flex items-start justify-between gap-2 rounded-lg border border-[#368BFF]/55 bg-[#223552]/70 px-3 py-2 text-xs"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 font-semibold text-[#5BA2FF]">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{alertTask.title}</span>
            </div>
            {alertTask.ai_result && (
              <p className="text-[11px] text-[#E8F0FF]/90 leading-snug">
                {alertTask.ai_result}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissDueTaskAlert(alertTask.id)}
            className="rounded p-1 text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer shrink-0"
            aria-label="Dismiss task alert"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}

      {/* Global Timer Complete Alert Banner */}
      {timerState.status === 'completed' && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-[#42C98A]/60 bg-[#42C98A]/10 px-3 py-2 text-xs"
        >
          <div className="min-w-0">
            <span className="font-semibold text-[#42C98A]">Timer Finished!</span>{' '}
            <span className="text-[#E8F0FF]">{timerState.label} completed.</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={startTimer}
              className="rounded-md bg-[#368BFF] px-2 py-1 text-[11px] font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
            >
              Restart
            </button>
            <button
              type="button"
              onClick={dismissTimerComplete}
              className="rounded-md border border-[#343B48] bg-[#191D25] px-2 py-1 text-[11px] text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* 5-Tool Segmented Launcher */}
      <div className="grid grid-cols-5 gap-1 rounded-lg border border-[#343B48] bg-[#161A22] p-1">
        {(
          [
            {
              id: 'tasks',
              label: 'Tasks',
              icon: CheckSquare,
              sub: pendingTasksCount > 0 ? String(pendingTasksCount) : undefined,
            },
            {
              id: 'timer',
              label: 'Timer',
              icon: Hourglass,
              sub:
                timerState.status === 'running'
                  ? formatCountdownClock(timerState.remainingSeconds)
                  : timerState.status === 'completed'
                    ? 'Done'
                    : undefined,
            },
            {
              id: 'stopwatch',
              label: 'Watch',
              icon: Timer,
              sub: stopwatchState.status === 'running' ? 'Live' : undefined,
            },
            {
              id: 'notes',
              label: 'Notes',
              icon: StickyNote,
              sub: stickyNotes.length > 0 ? String(stickyNotes.length) : undefined,
            },
            {
              id: 'pc',
              label: 'PC',
              icon: Monitor,
              sub: undefined,
            },
          ] as Array<{
            id: QuickActionToolId;
            label: string;
            icon: typeof CheckSquare;
            sub?: string;
          }>
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTool === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTool(tab.id)}
              className={`flex min-h-[48px] sm:min-h-0 flex-col items-center justify-center gap-0.5 rounded-md px-1 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#223552] text-[#E8F0FF] border border-[#368BFF]/60'
                  : 'text-[#929DAD] hover:text-[#E8F0FF] border border-transparent'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${isActive ? 'text-[#5BA2FF]' : ''}`} />
              <span className="truncate max-w-full">{tab.label}</span>
              {tab.sub && (
                <span className="font-mono text-[10px] leading-none text-[#5BA2FF] tabular-nums">
                  {tab.sub}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Tool Body */}
      <div className="border-t border-[#343B48] pt-2.5">
        {/* 1. TASK LIST PANE */}
        {activeTool === 'tasks' && (
          <div className="space-y-2.5">
            <form onSubmit={handleTaskSubmit} className="space-y-2">
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={taskInput}
                  onChange={(e) => setTaskInput(e.target.value)}
                  placeholder="Add a task (or schedule AI action)..."
                  className="min-w-0 flex-1 rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-1.5 text-xs text-[#E8F0FF] placeholder:text-[#929DAD]/60 focus:border-[#368BFF] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowTaskScheduleFields((v) => !v)}
                  title="Attach note & schedule time/date for Kitsu AI"
                  className={`rounded-lg border px-2 py-1.5 text-xs transition-colors cursor-pointer shrink-0 ${
                    showTaskScheduleFields || taskNoteInput || taskDueInput
                      ? 'border-[#368BFF]/70 bg-[#223552] text-[#5BA2FF]'
                      : 'border-[#343B48] bg-[#161A22] text-[#929DAD] hover:text-[#E8F0FF]'
                  }`}
                  aria-label="Toggle task note and schedule time"
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTaskPriority((p) => (p === 'normal' ? 'high' : 'normal'))
                  }
                  title={
                    taskPriority === 'high' ? 'High priority (click for normal)' : 'Mark high priority'
                  }
                  className={`rounded-lg border px-2 py-1.5 text-xs transition-colors cursor-pointer shrink-0 ${
                    taskPriority === 'high'
                      ? 'border-[#F5B74F]/70 bg-[#F5B74F]/15 text-[#F5B74F]'
                      : 'border-[#343B48] bg-[#161A22] text-[#929DAD] hover:text-[#E8F0FF]'
                  }`}
                  aria-label="Toggle task priority"
                >
                  <Flag className="h-3.5 w-3.5" />
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-2.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>

              {(showTaskScheduleFields || taskNoteInput || taskDueInput) && (
                <div className="rounded-lg border border-[#343B48] bg-[#161A22] p-2 space-y-1.5">
                  <textarea
                    rows={2}
                    value={taskNoteInput}
                    onChange={(e) => setTaskNoteInput(e.target.value)}
                    placeholder="Note / instruction for Kitsu AI when due (e.g. 'Remind me with checklist' or 'Take screenshot')..."
                    className="w-full resize-none rounded border border-[#343B48] bg-[#111318] px-2 py-1 text-[11px] text-[#E8F0FF] placeholder:text-[#929DAD]/60 focus:border-[#368BFF] focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="datetime-local"
                      value={taskDueInput}
                      onChange={(e) => setTaskDueInput(e.target.value)}
                      aria-label="Schedule task date and time"
                      className="min-w-0 flex-1 rounded border border-[#343B48] bg-[#111318] px-2 py-1 text-[11px] text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none [color-scheme:dark]"
                    />
                    <button
                      type="button"
                      onClick={() => applyQuickScheduleOffset(10)}
                      className="rounded border border-[#343B48] bg-[#222630] px-1.5 py-1 text-[10px] text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                    >
                      +10m
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickScheduleOffset(60)}
                      className="rounded border border-[#343B48] bg-[#222630] px-1.5 py-1 text-[10px] text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                    >
                      +1h
                    </button>
                    <button
                      type="button"
                      onClick={applyTomorrowMorningSchedule}
                      className="rounded border border-[#343B48] bg-[#222630] px-1.5 py-1 text-[10px] text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                    >
                      Tom 9a
                    </button>
                    {taskDueInput && (
                      <button
                        type="button"
                        onClick={() => setTaskDueInput('')}
                        className="rounded px-1.5 py-1 text-[10px] text-[#929DAD] hover:text-[#F06D78] cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}
            </form>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className="inline-flex items-center gap-1 rounded-md border border-[#343B48] bg-[#161A22] p-0.5">
                {(
                  [
                    { id: 'all', label: `All (${tasks.length})` },
                    { id: 'active', label: `Open (${pendingTasksCount})` },
                    { id: 'done', label: `Done (${doneTasksCount})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTaskFilter(f.id)}
                    className={`rounded px-2 py-0.5 font-medium transition-colors cursor-pointer tabular-nums ${
                      taskFilter === f.id
                        ? 'bg-[#223552] text-[#E8F0FF]'
                        : 'text-[#929DAD] hover:text-[#E8F0FF]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {doneTasksCount > 0 && (
                <button
                  type="button"
                  onClick={onClearCompletedTasks}
                  className="text-[#929DAD] hover:text-[#F06D78] cursor-pointer whitespace-nowrap"
                >
                  Clear done
                </button>
              )}
            </div>

            {filteredTasks.length === 0 ? (
              <p className="py-3 text-center text-xs text-[#929DAD]">
                {taskFilter === 'done'
                  ? 'No completed tasks yet.'
                  : taskFilter === 'active'
                    ? 'All tasks completed!'
                    : 'No tasks yet. Add one above.'}
              </p>
            ) : (
              <ul className="max-h-56 overflow-y-auto divide-y divide-[#343B48] pr-0.5">
                {filteredTasks.map((task) => {
                  const isEditing = editingTaskId === task.id;
                  const isRunningAi = runningTaskAiId === task.id || task.ai_action_status === 'running';
                  const dueBadge = formatTaskDueBadge(task.due_at);
                  return (
                    <li
                      key={task.id}
                      className="group py-2 first:pt-0 last:pb-0 space-y-1.5"
                    >
                      {isEditing ? (
                        <div className="rounded-lg border border-[#368BFF]/50 bg-[#161A22] p-2 space-y-1.5">
                          <input
                            type="text"
                            value={editTaskTitle}
                            onChange={(e) => setEditTaskTitle(e.target.value)}
                            className="w-full rounded border border-[#343B48] bg-[#111318] px-2 py-1 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                          />
                          <textarea
                            rows={2}
                            value={editTaskNote}
                            onChange={(e) => setEditTaskNote(e.target.value)}
                            placeholder="Optional note / AI instruction..."
                            className="w-full resize-none rounded border border-[#343B48] bg-[#111318] px-2 py-1 text-[11px] text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                          />
                          <input
                            type="datetime-local"
                            value={editTaskDue}
                            onChange={(e) => setEditTaskDue(e.target.value)}
                            className="w-full rounded border border-[#343B48] bg-[#111318] px-2 py-1 text-[11px] text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none [color-scheme:dark]"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingTaskId(null)}
                              className="rounded px-2 py-0.5 text-[11px] text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSaveTaskEdit(task.id)}
                              className="rounded bg-[#368BFF] px-2.5 py-0.5 text-[11px] font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                notifyUserInteraction();
                                onToggleTask(task.id);
                              }}
                              className="flex flex-1 items-start gap-2.5 text-left min-w-0 cursor-pointer"
                            >
                              <span
                                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                                  task.done
                                    ? 'border-[#368BFF] bg-[#368BFF] text-[#E8F0FF]'
                                    : 'border-[#343B48] bg-[#161A22] group-hover:border-[#5BA2FF]'
                                }`}
                              >
                                {task.done && <Check className="h-3 w-3" />}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`text-xs truncate ${
                                      task.done ? 'text-[#929DAD] line-through' : 'text-[#E8F0FF]'
                                    }`}
                                  >
                                    {task.title}
                                  </span>
                                  {task.priority === 'high' && !task.done && (
                                    <span
                                      className="h-1.5 w-1.5 rounded-full bg-[#F5B74F] shrink-0"
                                      title="High priority"
                                    />
                                  )}
                                </div>
                                {(dueBadge || task.note) && (
                                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[#929DAD]">
                                    {dueBadge && (
                                      <span className="inline-flex items-center gap-1 text-[#5BA2FF] tabular-nums">
                                        <CalendarClock className="h-2.5 w-2.5 shrink-0" />
                                        <span>
                                          {dueBadge}
                                          {!task.done && task.ai_action_status === 'scheduled'
                                            ? ' · AI'
                                            : ''}
                                        </span>
                                      </span>
                                    )}
                                    {task.note && (
                                      <span className="inline-flex items-center gap-1 truncate max-w-full">
                                        <FileText className="h-2.5 w-2.5 shrink-0" />
                                        <span className="truncate">{task.note}</span>
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </button>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                disabled={isRunningAi}
                                onClick={() => void runTaskWithAi(task.id)}
                                title="Run this task/note with Kitsu AI now"
                                className="rounded p-1 text-[#929DAD] hover:text-[#5BA2FF] disabled:opacity-50 cursor-pointer"
                                aria-label={`Run task ${task.title} with AI`}
                              >
                                <Sparkles className={`h-3 w-3 ${isRunningAi ? 'animate-pulse text-[#5BA2FF]' : ''}`} />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTaskId(task.id);
                                  setEditTaskTitle(task.title);
                                  setEditTaskNote(task.note || '');
                                  setEditTaskDue(toLocalDateTimeInput(task.due_at));
                                }}
                                title="Edit task, note & schedule"
                                className="opacity-70 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 rounded p-1 text-[#929DAD] hover:text-[#E8F0FF] transition-opacity cursor-pointer"
                                aria-label={`Edit task ${task.title}`}
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteTask(task.id)}
                                className="opacity-70 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 text-[#929DAD] hover:text-[#F06D78] transition-opacity cursor-pointer p-1"
                                aria-label={`Delete task ${task.title}`}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>

                          {task.ai_result && (
                            <div className="ml-6 rounded border border-[#368BFF]/30 bg-[#161A22] px-2 py-1 text-[10px] text-[#E8F0FF]/90 leading-snug">
                              <span className="font-medium text-[#5BA2FF]">Kitsu: </span>
                              {task.ai_result}
                            </div>
                          )}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* 2. COUNTDOWN TIMER & POMODORO PANE */}
        {activeTool === 'timer' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#E8F0FF] truncate">
                  {timerState.label}
                </div>
                <div className="text-[11px] text-[#929DAD] tabular-nums">
                  Completed focus sessions: {timerState.completedSessions}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={playTimerAlertChime}
                  className="rounded-md border border-[#343B48] bg-[#161A22] px-2 py-1 text-[11px] text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                  title="Preview chime sound"
                >
                  Test
                </button>
                <button
                  type="button"
                  onClick={toggleTimerSound}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] cursor-pointer ${
                    timerState.soundEnabled
                      ? 'border-[#368BFF]/50 bg-[#223552] text-[#E8F0FF]'
                      : 'border-[#343B48] bg-[#161A22] text-[#929DAD]'
                  }`}
                  title={timerState.soundEnabled ? 'Alert chime enabled' : 'Alert chime muted'}
                >
                  {timerState.soundEnabled ? (
                    <Bell className="h-3 w-3 text-[#5BA2FF]" />
                  ) : (
                    <BellOff className="h-3 w-3" />
                  )}
                  <span>{timerState.soundEnabled ? 'Sound' : 'Muted'}</span>
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-[#343B48] bg-[#161A22] px-3 py-3 text-center space-y-2">
              <div
                className={`font-mono text-3xl font-semibold tracking-tight tabular-nums ${
                  timerState.status === 'completed'
                    ? 'text-[#42C98A]'
                    : timerState.status === 'running'
                      ? 'text-[#5BA2FF]'
                      : 'text-[#E8F0FF]'
                }`}
              >
                {formatCountdownClock(timerState.remainingSeconds)}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#252B37]">
                <div
                  className={`h-full transition-all duration-300 ${
                    timerState.status === 'completed' ? 'bg-[#42C98A]' : 'bg-[#368BFF]'
                  }`}
                  style={{ width: `${timerProgressPct}%` }}
                />
              </div>
              <div className="flex items-center justify-center gap-2 pt-1">
                {timerState.status === 'running' ? (
                  <button
                    type="button"
                    onClick={pauseTimer}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2B3240] border border-[#343B48] px-3.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      notifyUserInteraction();
                      startTimer();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>{timerState.status === 'paused' ? 'Resume' : 'Start'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={resetTimer}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#343B48] bg-[#1D222B] px-3 py-1.5 text-xs text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {TIMER_PRESETS.map((preset) => {
                const selected =
                  timerState.durationSeconds === preset.seconds &&
                  timerState.mode === preset.mode;
                return (
                  <button
                    key={preset.shortLabel}
                    type="button"
                    onClick={() =>
                      selectTimerPreset(preset.mode, preset.seconds, preset.fullLabel)
                    }
                    className={`rounded-md border px-1.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      selected
                        ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                        : 'border-[#343B48] bg-[#161A22] text-[#929DAD] hover:text-[#E8F0FF]'
                    }`}
                  >
                    {preset.shortLabel}
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleCustomTimerSubmit} className="flex items-center gap-1.5">
              <input
                type="number"
                min={0.5}
                max={480}
                step="any"
                value={customMinutes}
                onChange={(e) => setCustomMinutes(e.target.value)}
                aria-label="Custom minutes"
                className="w-20 rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-1.5 font-mono text-xs text-[#E8F0FF] tabular-nums focus:border-[#368BFF] focus:outline-none"
              />
              <span className="text-xs text-[#929DAD]">minutes</span>
              <button
                type="submit"
                className="ml-auto rounded-lg border border-[#343B48] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
              >
                Set Custom
              </button>
            </form>
          </div>
        )}

        {/* 3. STOPWATCH WITH LAP TRACKING PANE */}
        {activeTool === 'stopwatch' && (
          <div className="space-y-3">
            <div className="rounded-lg border border-[#343B48] bg-[#161A22] px-3 py-3 text-center space-y-2.5">
              <div
                className={`font-mono text-3xl font-semibold tracking-tight tabular-nums ${
                  stopwatchState.status === 'running' ? 'text-[#42C98A]' : 'text-[#E8F0FF]'
                }`}
              >
                {formatStopwatchClock(stopwatchState.elapsedMs)}
              </div>

              <div className="flex items-center justify-center gap-2">
                {stopwatchState.status === 'running' ? (
                  <button
                    type="button"
                    onClick={pauseStopwatch}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#2B3240] px-3.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      notifyUserInteraction();
                      startStopwatch();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>{stopwatchState.status === 'paused' ? 'Resume' : 'Start'}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={stopwatchState.status === 'idle'}
                  onClick={lapStopwatch}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#343B48] bg-[#1D222B] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-40 cursor-pointer"
                >
                  <Flag className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>Lap</span>
                </button>

                <button
                  type="button"
                  disabled={stopwatchState.elapsedMs === 0 && stopwatchState.laps.length === 0}
                  onClick={resetStopwatch}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#343B48] bg-[#1D222B] px-3 py-1.5 text-xs text-[#929DAD] hover:text-[#E8F0FF] disabled:opacity-40 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            {stopwatchState.laps.length === 0 ? (
              <p className="py-2 text-center text-xs text-[#929DAD]">
                Start the stopwatch and click Lap to record splits.
              </p>
            ) : (
              <div className="max-h-36 overflow-y-auto rounded-lg border border-[#343B48] bg-[#161A22]">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-[#343B48] text-[#929DAD]">
                    <tr>
                      <th className="px-2.5 py-1.5 font-medium">Lap</th>
                      <th className="px-2.5 py-1.5 font-medium text-right">Split</th>
                      <th className="px-2.5 py-1.5 font-medium text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#343B48]/70 font-mono tabular-nums">
                    {stopwatchState.laps.map((lap) => (
                      <tr key={lap.id} className="text-[#E8F0FF]">
                        <td className="px-2.5 py-1.5 text-[#929DAD]">#{lap.lapNumber}</td>
                        <td className="px-2.5 py-1.5 text-right">
                          {formatStopwatchClock(lap.splitMs)}
                        </td>
                        <td className="px-2.5 py-1.5 text-right text-[#5BA2FF]">
                          {formatStopwatchClock(lap.totalMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* 4. QUICK STICKY NOTES PANE */}
        {activeTool === 'notes' && (
          <div className="space-y-3">
            <form onSubmit={handleNoteSubmit} className="space-y-2">
              <textarea
                rows={2}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Jot down a quick reminder, snippet, or thought..."
                className="w-full resize-none rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-2 text-xs text-[#E8F0FF] placeholder:text-[#929DAD]/60 focus:border-[#368BFF] focus:outline-none"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5" role="group" aria-label="Note color">
                  {(Object.keys(NOTE_COLOR_STYLES) as StickyNoteColor[]).map((colorKey) => (
                    <button
                      key={colorKey}
                      type="button"
                      onClick={() => setNoteColor(colorKey)}
                      aria-label={`Color ${NOTE_COLOR_STYLES[colorKey].label}`}
                      className={`h-4 w-4 rounded-full ${NOTE_COLOR_STYLES[colorKey].dot} cursor-pointer transition-transform ${
                        noteColor === colorKey
                          ? 'ring-2 ring-[#E8F0FF] ring-offset-2 ring-offset-[#222630] scale-110'
                          : 'opacity-70 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Save Note</span>
                </button>
              </div>
            </form>

            {sortedNotes.length === 0 ? (
              <p className="py-2 text-center text-xs text-[#929DAD]">
                No sticky notes yet. Add a quick note above.
              </p>
            ) : (
              <ul className="max-h-48 overflow-y-auto space-y-2 pr-0.5">
                {sortedNotes.map((note) => {
                  const colorStyle = NOTE_COLOR_STYLES[note.color] ?? NOTE_COLOR_STYLES.blue;
                  const isEditing = editingNoteId === note.id;
                  return (
                    <li
                      key={note.id}
                      className={`rounded-lg border ${colorStyle.border} bg-[#161A22] px-2.5 py-2 space-y-1.5`}
                    >
                      {isEditing ? (
                        <div className="space-y-1.5">
                          <textarea
                            rows={2}
                            autoFocus
                            value={editingNoteText}
                            onChange={(e) => setEditingNoteText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                setEditingNoteId(null);
                                setEditingNoteText('');
                              } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                                e.preventDefault();
                                handleSaveEditNote(note.id);
                              }
                            }}
                            className="w-full resize-none rounded border border-[#368BFF] bg-[#111318] px-2 py-1 text-xs text-[#E8F0FF] focus:outline-none"
                          />
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1">
                              {(Object.keys(NOTE_COLOR_STYLES) as StickyNoteColor[]).map((cKey) => (
                                <button
                                  key={cKey}
                                  type="button"
                                  onClick={() => setStickyNoteColor(note.id, cKey)}
                                  aria-label={`Set color ${NOTE_COLOR_STYLES[cKey].label}`}
                                  className={`h-3 w-3 rounded-full ${NOTE_COLOR_STYLES[cKey].dot} cursor-pointer ${
                                    note.color === cKey ? 'ring-1 ring-[#E8F0FF]' : 'opacity-65 hover:opacity-100'
                                  }`}
                                />
                              ))}
                            </div>
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNoteId(null);
                                  setEditingNoteText('');
                                }}
                                className="rounded px-2 py-0.5 text-[11px] text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveEditNote(note.id)}
                                className="rounded bg-[#368BFF] px-2 py-0.5 text-[11px] font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => {
                                const keys = Object.keys(NOTE_COLOR_STYLES) as StickyNoteColor[];
                                const next = keys[(keys.indexOf(note.color) + 1) % keys.length];
                                setStickyNoteColor(note.id, next);
                              }}
                              title="Cycle note color"
                              aria-label="Cycle note color"
                              className={`mt-1.5 h-2.5 w-2.5 rounded-full shrink-0 cursor-pointer hover:scale-110 transition-transform ${colorStyle.dot}`}
                            />
                            <p className="text-xs text-[#E8F0FF] whitespace-pre-wrap break-words">
                              {note.content}
                            </p>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => togglePinStickyNote(note.id)}
                              title={note.pinned ? 'Unpin note' : 'Pin note to top'}
                              className={`rounded p-1 cursor-pointer ${
                                note.pinned
                                  ? 'text-[#F5B74F]'
                                  : 'text-[#929DAD] hover:text-[#E8F0FF]'
                              }`}
                            >
                              {note.pinned ? (
                                <Pin className="h-3 w-3" />
                              ) : (
                                <PinOff className="h-3 w-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(note.id);
                                setEditingNoteText(note.content);
                              }}
                              title="Edit note"
                              className="rounded p-1 text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteStickyNote(note.id)}
                              title="Delete note"
                              className="rounded p-1 text-[#929DAD] hover:text-[#F06D78] cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* 5. PC QUICK CONTROLS PANE */}
        {activeTool === 'pc' && (
          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between text-[11px] text-[#929DAD]">
              <span>
                {pcSnapshot
                  ? `${pcSnapshot.hostname} · CPU ${pcSnapshot.cpuUsagePct}% · RAM ${pcSnapshot.ramUsagePct}%`
                  : systemInfo
                    ? `${systemInfo.platform} (${systemInfo.arch}) · ${formatBytes(systemInfo.freeMemoryBytes)} free`
                    : 'Windows PC Bridge'}
              </span>
              <button
                type="button"
                onClick={refreshPcStatus}
                disabled={pcBusyAction !== null}
                className="inline-flex items-center gap-1 text-[#5BA2FF] hover:text-[#E8F0FF] cursor-pointer disabled:opacity-50"
                title="Refresh PC telemetry"
              >
                <RefreshCw
                  className={`h-3 w-3 ${pcBusyAction === 'status' ? 'animate-spin' : ''}`}
                />
                <span>Sync</span>
              </button>
            </div>

            {/* Volume & Audio Controls */}
            <div className="rounded-lg border border-[#343B48] bg-[#161A22] p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[#E8F0FF] font-medium">
                  {pcVolume?.muted ? (
                    <VolumeX className="h-3.5 w-3.5 text-[#F06D78]" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  )}
                  <span>System Volume</span>
                </span>
                <span className="font-mono text-[11px] text-[#929DAD] tabular-nums">
                  {typeof pcVolume?.volumePct === 'number'
                    ? `${pcVolume.volumePct}%${pcVolume.muted ? ' (Muted)' : ''}`
                    : 'Ready'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={pcBusyAction !== null}
                  onClick={() => void runVolumeAction('down')}
                  className="rounded-md border border-[#343B48] bg-[#222630] px-2 py-1.5 font-medium text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-50 cursor-pointer"
                >
                  Vol -10%
                </button>
                <button
                  type="button"
                  disabled={pcBusyAction !== null}
                  onClick={() => void runVolumeAction('up')}
                  className="rounded-md border border-[#343B48] bg-[#222630] px-2 py-1.5 font-medium text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-50 cursor-pointer"
                >
                  Vol +10%
                </button>
                <button
                  type="button"
                  disabled={pcBusyAction !== null}
                  onClick={() => void runVolumeAction(pcVolume?.muted ? 'unmute' : 'mute')}
                  className="rounded-md border border-[#343B48] bg-[#222630] px-2 py-1.5 font-medium text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-50 cursor-pointer"
                >
                  {pcVolume?.muted ? 'Unmute' : 'Mute'}
                </button>
              </div>
            </div>

            {/* Direct Quick Actions (Screenshot + Lock + Floating + Voice PC) */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={pcBusyAction !== null}
                onClick={() => void runScreenshotAction()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#343B48] bg-[#161A22] px-2.5 py-2 font-medium text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-50 cursor-pointer"
              >
                <Camera className="h-3.5 w-3.5 text-[#5BA2FF]" />
                <span>{pcBusyAction === 'screenshot' ? 'Capturing...' : 'Screenshot'}</span>
              </button>

              <button
                type="button"
                disabled={pcBusyAction !== null}
                onClick={() => void requestLockPc()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#343B48] bg-[#161A22] px-2.5 py-2 font-medium text-[#E8F0FF] hover:border-[#F5B74F]/70 disabled:opacity-50 cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5 text-[#F5B74F]" />
                <span>Lock PC</span>
              </button>
            </div>

            {pendingLockConfirmId && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#F5B74F]/60 bg-[#F5B74F]/10 px-2.5 py-2">
                <span className="text-[11px] text-[#E8F0FF]">Lock Windows screen now?</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void confirmLockPc(true)}
                    className="rounded bg-[#F5B74F] px-2 py-1 text-[11px] font-semibold text-[#111318] cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => void confirmLockPc(false)}
                    className="rounded border border-[#343B48] bg-[#161A22] px-2 py-1 text-[11px] text-[#929DAD] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {pcFeedback && (
              <p
                className={`rounded-md border px-2.5 py-1.5 text-[11px] ${
                  pcFeedback.ok
                    ? 'border-[#42C98A]/40 bg-[#42C98A]/10 text-[#E8F0FF]'
                    : 'border-[#F06D78]/40 bg-[#F06D78]/10 text-[#F06D78]'
                }`}
              >
                {pcFeedback.text}
              </p>
            )}

            <div className="flex flex-col gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={onToggleFloating}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#343B48] bg-[#2B3240]/60 px-3 py-1.5 font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
              >
                <PictureInPicture2 className="h-3.5 w-3.5 text-[#5BA2FF]" />
                <span>
                  {floatingOverlayOpen ? 'Hide Floating Companion' : 'Show Floating Companion'}
                </span>
              </button>
              {onOpenPcControl && (
                <button
                  type="button"
                  onClick={onOpenPcControl}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#368BFF] px-3 py-1.5 font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                >
                  <Monitor className="h-3.5 w-3.5" />
                  <span>Open Full PC Control</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
