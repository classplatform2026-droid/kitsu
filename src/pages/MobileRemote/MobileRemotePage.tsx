import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  Camera,
  Check,
  CheckSquare,
  Cpu,
  KeyRound,
  Loader2,
  Lock,
  Monitor,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sparkles,
  StickyNote,
  Timer,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { KitsuCharacter } from '../../components/character/KitsuCharacter';
import type {
  CharacterPreferences,
  KitsuEmotion,
  MobileRemoteCommandResult,
  MobileRemoteStatePayload,
} from '../../types/kitsu';

const REMOTE_KITSU_PREFS: CharacterPreferences = {
  id: 1,
  character_size: 1.0,
  floating_size: 140,
  animation_speed: 1.0,
  idle_breathing: 1,
  gentle_floating: 1,
  blinking: 1,
  tail_wagging: 1,
  ear_movement: 1,
  head_tilting: 1,
  floating_enabled: 0,
  floating_x: 0,
  floating_y: 0,
  window_sitting_enabled: 0,
  cursor_play_enabled: 1,
  audio_vibe_sync_enabled: 0,
  updated_at: '',
};

interface FeedItem {
  id: string;
  sender: 'you' | 'kitsu';
  text: string;
  emotion?: KitsuEmotion;
  imageUrl?: string | null;
  ts: string;
}

type PairPhase = 'checking' | 'pin_required' | 'paired' | 'error';

export function MobileRemotePage() {
  const initialParams = new URLSearchParams(
    typeof window !== 'undefined' ? window.location.search : ''
  );
  const [sessionId] = useState(() => (initialParams.get('mobile-remote') || '').trim());
  const [qrToken] = useState(() => (initialParams.get('token') || '').trim());

  const storageKey = sessionId ? `kitsu_remote_bearer_${sessionId}` : '';

  const [accessToken, setAccessToken] = useState<string>(() => {
    if (!storageKey || typeof window === 'undefined') return '';
    try {
      return window.sessionStorage.getItem(storageKey) || '';
    } catch {
      return '';
    }
  });

  const [phase, setPhase] = useState<PairPhase>('checking');
  const [pinInput, setPinInput] = useState('');
  const [pairError, setPairError] = useState<string | null>(null);
  const [pairingBusy, setPairingBusy] = useState(false);

  const [pcState, setPcState] = useState<MobileRemoteStatePayload | null>(null);
  const [emotion, setEmotion] = useState<KitsuEmotion>('happy');
  const [commandInput, setCommandInput] = useState('');
  const [commandBusy, setCommandBusy] = useState(false);
  const [newTaskText, setNewTaskText] = useState('');
  const [newNoteText, setNewNoteText] = useState('');
  const [screenPreview, setScreenPreview] = useState<string | null>(null);
  const [screenBusy, setScreenBusy] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    confirmationId: string;
    prompt: string;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<'remote' | 'tasks' | 'screen'>('remote');

  const [feed, setFeed] = useState<FeedItem[]>([
    {
      id: 'welcome',
      sender: 'kitsu',
      text: 'হাই! আমি পিসির সাথে কানেক্টেড আছি। নিচের বাটন চাপো বা আমাকে যেকোনো কমান্ড লিখে পাঠাও (ফোনের কীবোর্ডের মাইক দিয়েও বলতে পারো)!',
      emotion: 'happy',
      ts: new Date().toLocaleTimeString(),
    },
  ]);

  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [feed]);

  const stripTokenFromUrl = useCallback(() => {
    if (typeof window === 'undefined' || !sessionId) return;
    const cleanUrl = `${window.location.pathname}?mobile-remote=${encodeURIComponent(sessionId)}`;
    window.history.replaceState({}, '', cleanUrl);
  }, [sessionId]);

  const saveBearer = useCallback(
    (token: string) => {
      setAccessToken(token);
      if (storageKey && typeof window !== 'undefined') {
        try {
          window.sessionStorage.setItem(storageKey, token);
        } catch {
          // ignore
        }
      }
      stripTokenFromUrl();
    },
    [storageKey, stripTokenFromUrl]
  );

  const clearBearer = useCallback(() => {
    setAccessToken('');
    if (storageKey && typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
    }
  }, [storageKey]);

  const fetchState = useCallback(
    async (tokenOverride?: string): Promise<boolean> => {
      const tok = tokenOverride || accessToken;
      if (!tok) return false;
      const res = await fetch('/api/mobile-remote/state', {
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (res.status === 401) {
        clearBearer();
        return false;
      }
      if (!res.ok) return false;
      const data = (await res.json()) as MobileRemoteStatePayload;
      if (data.ok) {
        setPcState(data);
        return true;
      }
      return false;
    },
    [accessToken, clearBearer]
  );

  const attemptPair = useCallback(
    async (pinValue = '') => {
      if (!sessionId || !qrToken) {
        setPhase('error');
        setPairError('QR link incomplete. Please re-scan the QR code on your PC.');
        return;
      }
      setPairingBusy(true);
      setPairError(null);
      try {
        const res = await fetch('/api/mobile-remote/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId,
            token: qrToken,
            pin: pinValue.trim() || undefined,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          accessToken?: string;
          requirePin?: boolean;
          error?: string;
        };
        if (res.ok && data.ok && data.accessToken) {
          saveBearer(data.accessToken);
          setPhase('paired');
          void fetchState(data.accessToken);
          return;
        }
        if (res.status === 401 && data.requirePin) {
          setPhase('pin_required');
          setPairError(data.error || 'Enter the 4-digit PIN displayed on your PC.');
          return;
        }
        setPhase('error');
        setPairError(data.error || 'Pairing failed. Generate a fresh QR in Tools -> Mobile Remote.');
      } catch {
        setPhase('error');
        setPairError('Unable to reach Kitsu PC over Wi-Fi.');
      } finally {
        setPairingBusy(false);
      }
    },
    [fetchState, qrToken, saveBearer, sessionId]
  );

  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      if (!sessionId) {
        setPhase('error');
        setPairError('Invalid Mobile Remote link.');
        return;
      }

      if (accessToken) {
        const ok = await fetchState(accessToken);
        if (!active) return;
        if (ok) {
          stripTokenFromUrl();
          setPhase('paired');
          return;
        }
      }

      if (!qrToken) {
        setPhase('error');
        setPairError('Session disconnected or expired. Scan a fresh QR code from Tools -> Mobile Remote.');
        return;
      }

      try {
        const infoRes = await fetch(
          `/api/mobile-remote/session-info?sessionId=${encodeURIComponent(sessionId)}`
        );
        const info = (await infoRes.json().catch(() => ({}))) as {
          valid?: boolean;
          requirePin?: boolean;
          error?: string;
        };
        if (!active) return;
        if (!infoRes.ok || !info.valid) {
          setPhase('error');
          setPairError(info.error || 'Pairing session expired.');
          return;
        }
        if (info.requirePin) {
          setPhase('pin_required');
          return;
        }
        await attemptPair();
      } catch {
        if (!active) return;
        setPhase('error');
        setPairError('Cannot connect to Kitsu PC on Wi-Fi.');
      }
    };

    void bootstrap();
    return () => {
      active = false;
    };
  }, [accessToken, attemptPair, fetchState, qrToken, sessionId, stripTokenFromUrl]);

  // Refresh PC telemetry every 5s when paired
  useEffect(() => {
    if (phase !== 'paired' || !accessToken) return;
    const id = window.setInterval(() => {
      void fetchState();
    }, 5000);
    return () => window.clearInterval(id);
  }, [accessToken, fetchState, phase]);

  const sendRemoteCommand = async (payload: Record<string, unknown>, userBubble?: string) => {
    if (!accessToken || commandBusy) return;
    setCommandBusy(true);
    if (userBubble) {
      setFeed((prev) => [
        ...prev.slice(-24),
        {
          id: `u-${Date.now()}`,
          sender: 'you',
          text: userBubble,
          ts: new Date().toLocaleTimeString(),
        },
      ]);
    }

    try {
      const res = await fetch('/api/mobile-remote/command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        clearBearer();
        setPhase('error');
        setPairError('Session revoked or expired on PC. Scan QR again.');
        return;
      }
      const data = (await res.json()) as MobileRemoteCommandResult;
      if (data.emotion) setEmotion(data.emotion);
      if (data.requiresConfirmation && data.confirmationId) {
        setPendingConfirm({
          confirmationId: data.confirmationId,
          prompt: data.confirmPromptBangla || 'Confirm PC action?',
        });
      }
      if (Array.isArray(data.tasks) || typeof data.volumePct === 'number') {
        setPcState((prev) =>
          prev
            ? {
                ...prev,
                tasks: data.tasks ?? prev.tasks,
                notes: data.notes ?? prev.notes,
                system: {
                  ...prev.system,
                  volumePct: typeof data.volumePct === 'number' ? data.volumePct : prev.system.volumePct,
                  volumeMuted:
                    typeof data.volumeMuted === 'boolean' ? data.volumeMuted : prev.system.volumeMuted,
                },
              }
            : prev
        );
      }
      setFeed((prev) => [
        ...prev.slice(-24),
        {
          id: `k-${Date.now()}`,
          sender: 'kitsu',
          text: data.replyText || data.error || 'Done!',
          emotion: data.emotion,
          ts: new Date().toLocaleTimeString(),
        },
      ]);
    } catch {
      setFeed((prev) => [
        ...prev.slice(-24),
        {
          id: `err-${Date.now()}`,
          sender: 'kitsu',
          text: 'Wi-Fi কানেকশন পাওয়া যায়নি। পিসি ও ফোন একই নেটওয়ার্কে আছে কিনা দেখো।',
          emotion: 'sad',
          ts: new Date().toLocaleTimeString(),
        },
      ]);
    } finally {
      setCommandBusy(false);
    }
  };

  const handleConfirm = async (approved: boolean) => {
    if (!pendingConfirm || !accessToken) return;
    const cid = pendingConfirm.confirmationId;
    setPendingConfirm(null);
    try {
      const res = await fetch('/api/mobile-remote/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ confirmationId: cid, approved }),
      });
      const data = (await res.json()) as MobileRemoteCommandResult;
      setFeed((prev) => [
        ...prev.slice(-24),
        {
          id: `c-${Date.now()}`,
          sender: 'kitsu',
          text: data.replyText || (approved ? 'Confirmed.' : 'Cancelled.'),
          emotion: data.emotion || 'caring',
          ts: new Date().toLocaleTimeString(),
        },
      ]);
    } catch {
      // ignore
    }
  };

  const handleScreenPeek = async (analyze: boolean, mode: 'explain' | 'fix_error' | 'translate' = 'explain') => {
    if (!accessToken || screenBusy) return;
    setScreenBusy(true);
    setActiveTab('screen');
    try {
      const res = await fetch('/api/mobile-remote/screen', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ analyze, mode }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        imageDataUrl?: string | null;
        answer?: string;
        emotion?: KitsuEmotion;
        error?: string;
      };
      if (data.imageDataUrl) {
        setScreenPreview(data.imageDataUrl);
      }
      if (data.emotion) setEmotion(data.emotion);
      setFeed((prev) => [
        ...prev.slice(-24),
        {
          id: `scr-${Date.now()}`,
          sender: 'kitsu',
          text: data.answer || data.error || 'Screen updated.',
          emotion: data.emotion,
          ts: new Date().toLocaleTimeString(),
        },
      ]);
    } catch {
      setFeed((prev) => [
        ...prev.slice(-24),
        {
          id: `scr-err-${Date.now()}`,
          sender: 'kitsu',
          text: 'স্ক্রিন প্রিভিউ নিতে সমস্যা হয়েছে।',
          emotion: 'sad',
          ts: new Date().toLocaleTimeString(),
        },
      ]);
    } finally {
      setScreenBusy(false);
    }
  };

  const handleDisconnect = async () => {
    if (accessToken) {
      await fetch('/api/mobile-remote/disconnect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      }).catch(() => {});
    }
    clearBearer();
    setPhase('error');
    setPairError('Disconnected cleanly from PC.');
  };

  if (phase !== 'paired') {
    return (
      <div className="min-h-[100dvh] w-full bg-[#111318] text-[#E8F0FF] flex flex-col items-center justify-center p-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-sm rounded-2xl border border-[#2C3340] bg-[#161A22] p-6 space-y-5 text-center shadow-xl">
          <div className="mx-auto flex justify-center">
            <KitsuCharacter
              emotion={phase === 'error' ? 'sad' : 'thinking'}
              preferences={REMOTE_KITSU_PREFS}
              sizePx={116}
            />
          </div>

          {phase === 'checking' && (
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#5BA2FF]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Connecting to PC over Wi-Fi...</span>
              </div>
              <p className="text-xs text-[#8F9BAD]">Verifying pairing token safely</p>
            </div>
          )}

          {phase === 'pin_required' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void attemptPair(pinInput);
              }}
              className="space-y-4 text-left"
            >
              <div className="text-center space-y-1">
                <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#E8F0FF]">
                  <KeyRound className="h-4 w-4 text-[#5BA2FF]" />
                  <span>Enter 4-Digit PC PIN</span>
                </div>
                <p className="text-xs text-[#8F9BAD]">
                  Check <span className="text-[#E8F0FF]">Tools &rarr; Mobile Remote</span> on your PC screen.
                </p>
              </div>

              <input
                type="tel"
                inputMode="numeric"
                maxLength={4}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                autoFocus
                className="w-full rounded-xl border border-[#2C3340] bg-[#111318] px-4 py-3 text-center font-mono text-2xl tracking-[0.45em] text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              />

              {pairError && (
                <p className="text-xs text-[#F06D78] text-center">{pairError}</p>
              )}

              <button
                type="submit"
                disabled={pairingBusy || pinInput.length < 4}
                className="w-full min-h-[48px] rounded-xl bg-[#368BFF] px-4 py-3 text-sm font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
              >
                {pairingBusy ? 'Pairing...' : 'Unlock Remote Control'}
              </button>
            </form>
          )}

          {phase === 'error' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#F06D78]/40 bg-[#F06D78]/10 px-4 py-3 text-xs text-[#F06D78] flex items-start gap-2 text-left leading-relaxed">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{pairError || 'Unable to connect.'}</span>
              </div>
              <p className="text-xs text-[#8F9BAD]">
                On your PC, open <span className="text-[#E8F0FF] font-medium">Tools &rarr; Mobile Remote</span> and scan a fresh QR code.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] w-full flex-col bg-[#111318] text-[#E8F0FF] overflow-hidden">
      {/* Compact Safe-Area Mobile Header */}
      <header className="shrink-0 border-b border-[#2C3340] bg-[#161A22] px-4 py-2.5 pt-[max(0.65rem,env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#2C3340] bg-[#1D222B] overflow-hidden">
              <KitsuCharacter emotion={emotion} preferences={REMOTE_KITSU_PREFS} sizePx={34} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-[#E8F0FF] truncate">
                <Wifi className="h-3.5 w-3.5 text-[#42C98A] shrink-0" />
                <span className="truncate">{pcState?.hostname || 'Kitsu PC'}</span>
              </div>
              <div className="text-[11px] text-[#8F9BAD] truncate">
                {pcState?.activeWindow.processName || pcState?.activeWindow.title || 'Connected via Wi-Fi'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void fetchState()}
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[#2C3340] bg-[#1D222B] text-[#8F9BAD] active:bg-[#252B37]"
              aria-label="Refresh PC status"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void handleDisconnect()}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-2.5 text-xs font-medium text-[#F06D78]"
            >
              <WifiOff className="h-3.5 w-3.5" />
              <span>Exit</span>
            </button>
          </div>
        </div>

        {/* Live Telemetry + Sub-Navigation */}
        <div className="mx-auto mt-2.5 flex max-w-lg items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-3 text-[#8F9BAD] font-mono tabular-nums">
            <span className="inline-flex items-center gap-1">
              <Cpu className="h-3 w-3 text-[#5BA2FF]" />
              RAM {pcState?.system.ramUsagePct ?? 0}%
            </span>
            {pcState?.system.batteryPct !== null && pcState?.system.batteryPct !== undefined && (
              <span className="inline-flex items-center gap-1">
                <BatteryCharging className="h-3 w-3 text-[#42C98A]" />
                {pcState.system.batteryPct}%
              </span>
            )}
            {pcState?.system.volumePct !== null && pcState?.system.volumePct !== undefined && (
              <span className="inline-flex items-center gap-1">
                <Volume2 className="h-3 w-3 text-[#E8F0FF]" />
                {pcState.system.volumeMuted ? 'Muted' : `${pcState.system.volumePct}%`}
              </span>
            )}
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#111318] p-0.5">
            {(['remote', 'tasks', 'screen'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setActiveTab(t)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium capitalize ${
                  activeTab === t ? 'bg-[#223552] text-[#E8F0FF]' : 'text-[#8F9BAD]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Scrollable Middle Workspace */}
      <main className="flex-1 overflow-y-auto px-4 py-3">
        <div className="mx-auto max-w-lg space-y-4">
          {/* Pending Confirmation Banner */}
          {pendingConfirm && (
            <div className="rounded-xl border border-[#F5B74F]/50 bg-[#F5B74F]/10 p-3.5 space-y-2.5">
              <div className="flex items-start gap-2 text-xs text-[#F5B74F]">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{pendingConfirm.prompt}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleConfirm(true)}
                  className="min-h-[44px] rounded-lg bg-[#F06D78] text-xs font-semibold text-[#111318]"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirm(false)}
                  className="min-h-[44px] rounded-lg border border-[#2C3340] bg-[#1D222B] text-xs font-medium text-[#E8F0FF]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {activeTab === 'remote' && (
            <>
              {/* Media & Audio Pad */}
              <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-[#8F9BAD]">
                  <span>Audio &amp; Media</span>
                  <span className="inline-flex items-center gap-1 text-[#42C98A]">
                    <ShieldCheck className="h-3 w-3" /> Secure LAN
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => void sendRemoteCommand({ actionType: 'media_prev' }, 'Previous track')}
                    className="min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl border border-[#2C3340] bg-[#1D222B] text-[11px] font-medium active:bg-[#223552]"
                  >
                    <SkipBack className="h-4 w-4 text-[#5BA2FF]" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void sendRemoteCommand({ actionType: 'media_play_pause' }, 'Play / Pause media')
                    }
                    className="min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl border border-[#368BFF]/50 bg-[#223552] text-[11px] font-semibold text-[#E8F0FF] active:opacity-85"
                  >
                    <Play className="h-4 w-4 text-[#5BA2FF]" />
                    <span>Play/Pause</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void sendRemoteCommand({ actionType: 'media_next' }, 'Next track')}
                    className="min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl border border-[#2C3340] bg-[#1D222B] text-[11px] font-medium active:bg-[#223552]"
                  >
                    <SkipForward className="h-4 w-4 text-[#5BA2FF]" />
                    <span>Next</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void sendRemoteCommand({ actionType: 'volume_down' }, 'Volume Down')}
                    className="min-h-[46px] flex items-center justify-center gap-1.5 rounded-xl border border-[#2C3340] bg-[#1D222B] text-xs font-medium active:bg-[#223552]"
                  >
                    <Volume2 className="h-4 w-4 text-[#8F9BAD]" />
                    <span>Vol -</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void sendRemoteCommand(
                        { actionType: pcState?.system.volumeMuted ? 'volume_unmute' : 'volume_mute' },
                        pcState?.system.volumeMuted ? 'Unmute PC' : 'Mute PC'
                      )
                    }
                    className={`min-h-[46px] flex items-center justify-center gap-1.5 rounded-xl border text-xs font-medium ${
                      pcState?.system.volumeMuted
                        ? 'border-[#F5B74F]/50 bg-[#F5B74F]/15 text-[#F5B74F]'
                        : 'border-[#2C3340] bg-[#1D222B] text-[#E8F0FF]'
                    }`}
                  >
                    <VolumeX className="h-4 w-4" />
                    <span>{pcState?.system.volumeMuted ? 'Unmute' : 'Mute'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void sendRemoteCommand({ actionType: 'volume_up' }, 'Volume Up')}
                    className="min-h-[46px] flex items-center justify-center gap-1.5 rounded-xl border border-[#2C3340] bg-[#1D222B] text-xs font-medium active:bg-[#223552]"
                  >
                    <Volume2 className="h-4 w-4 text-[#5BA2FF]" />
                    <span>Vol +</span>
                  </button>
                </div>
              </section>

              {/* PC Quick Actions & Timer */}
              <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-3.5 space-y-2.5">
                <div className="text-[11px] font-medium text-[#8F9BAD]">Quick PC &amp; Focus</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void sendRemoteCommand({ actionType: 'timer_start', minutes: 25 }, 'Start 25m Focus')
                    }
                    className="min-h-[46px] flex items-center justify-center gap-2 rounded-xl border border-[#2C3340] bg-[#1D222B] px-3 text-xs font-medium active:bg-[#223552]"
                  >
                    <Timer className="h-4 w-4 text-[#5BA2FF]" />
                    <span>25m Focus Timer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void sendRemoteCommand({ actionType: 'timer_pause' }, 'Pause Timer')}
                    className="min-h-[46px] flex items-center justify-center gap-2 rounded-xl border border-[#2C3340] bg-[#1D222B] px-3 text-xs font-medium active:bg-[#223552]"
                  >
                    <Pause className="h-4 w-4 text-[#F5B74F]" />
                    <span>Pause Timer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleScreenPeek(false)}
                    className="min-h-[46px] flex items-center justify-center gap-2 rounded-xl border border-[#2C3340] bg-[#1D222B] px-3 text-xs font-medium active:bg-[#223552]"
                  >
                    <Camera className="h-4 w-4 text-[#42C98A]" />
                    <span>Screen Peek</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void sendRemoteCommand({ actionType: 'lock_pc' }, 'Lock PC Screen')}
                    className="min-h-[46px] flex items-center justify-center gap-2 rounded-xl border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 text-xs font-medium text-[#F06D78]"
                  >
                    <Lock className="h-4 w-4" />
                    <span>Lock PC</span>
                  </button>
                </div>

                {/* App Shortcuts */}
                <div className="flex flex-wrap gap-2 pt-1">
                  {['Chrome', 'Explorer', 'VS Code', 'Notepad', 'Calculator'].map((appName) => (
                    <button
                      key={appName}
                      type="button"
                      onClick={() =>
                        void sendRemoteCommand({ actionType: 'open_app', appName }, `Open ${appName}`)
                      }
                      className="min-h-[38px] rounded-lg border border-[#2C3340] bg-[#111318] px-3 text-xs text-[#E8F0FF] active:border-[#368BFF]"
                    >
                      Open {appName}
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}

          {activeTab === 'tasks' && (
            <section className="space-y-3">
              {/* Quick Add Task */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newTaskText.trim()) return;
                  const title = newTaskText.trim();
                  setNewTaskText('');
                  void sendRemoteCommand({ actionType: 'task_add', title }, `Add task: ${title}`);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={newTaskText}
                  onChange={(e) => setNewTaskText(e.target.value)}
                  placeholder="Add task to PC To-Do list..."
                  className="flex-1 min-h-[44px] rounded-xl border border-[#2C3340] bg-[#161A22] px-3.5 text-sm text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-[#368BFF] text-[#E8F0FF]"
                >
                  <Plus className="h-5 w-5" />
                </button>
              </form>

              {/* Task List */}
              <div className="rounded-xl border border-[#2C3340] bg-[#161A22] p-3.5 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#E8F0FF]">
                  <CheckSquare className="h-4 w-4 text-[#5BA2FF]" />
                  <span>PC Tasks ({pcState?.tasks.filter((t) => !t.done).length ?? 0} pending)</span>
                </div>
                {(pcState?.tasks || []).length === 0 ? (
                  <p className="text-xs text-[#8F9BAD] py-2">No tasks yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {(pcState?.tasks || []).slice(0, 12).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => void sendRemoteCommand({ actionType: 'task_toggle', taskId: t.id })}
                        className="flex w-full min-h-[44px] items-center gap-3 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-left text-xs"
                      >
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                            t.done
                              ? 'border-[#42C98A] bg-[#42C98A]/20 text-[#42C98A]'
                              : 'border-[#343B48] bg-[#111318]'
                          }`}
                        >
                          {t.done && <Check className="h-3.5 w-3.5" />}
                        </span>
                        <span className={t.done ? 'line-through text-[#6F7B8F]' : 'text-[#E8F0FF]'}>
                          {t.title}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Quick Sticky Note */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newNoteText.trim()) return;
                  const content = newNoteText.trim();
                  setNewNoteText('');
                  void sendRemoteCommand({ actionType: 'note_add', content }, `Save note: ${content}`);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={newNoteText}
                  onChange={(e) => setNewNoteText(e.target.value)}
                  placeholder="Send quick sticky note to PC..."
                  className="flex-1 min-h-[44px] rounded-xl border border-[#2C3340] bg-[#161A22] px-3.5 text-sm text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[44px] px-3.5 inline-flex items-center gap-1.5 rounded-xl border border-[#2C3340] bg-[#1D222B] text-xs font-medium text-[#E8F0FF]"
                >
                  <StickyNote className="h-4 w-4 text-[#F5B74F]" />
                  <span>Note</span>
                </button>
              </form>
            </section>
          )}

          {activeTab === 'screen' && (
            <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#E8F0FF]">
                  <Monitor className="h-4 w-4 text-[#5BA2FF]" />
                  <span>PC Screen Peek</span>
                </div>
                <button
                  type="button"
                  disabled={screenBusy}
                  onClick={() => void handleScreenPeek(false)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3 text-xs font-semibold text-[#E8F0FF] disabled:opacity-50"
                >
                  {screenBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" />
                  )}
                  <span>Refresh Screen</span>
                </button>
              </div>

              {screenPreview ? (
                <img
                  src={screenPreview}
                  alt="Live PC screen preview"
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] object-contain"
                />
              ) : (
                <div className="rounded-lg border border-dashed border-[#2C3340] bg-[#111318] py-10 text-center text-xs text-[#8F9BAD]">
                  Tap Refresh Screen to grab a live view of your PC screen.
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={screenBusy}
                  onClick={() => void handleScreenPeek(true, 'explain')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#2C3340] bg-[#1D222B] text-xs font-medium text-[#E8F0FF]"
                >
                  <Sparkles className="h-4 w-4 text-[#5BA2FF]" />
                  <span>Explain Screen</span>
                </button>
                <button
                  type="button"
                  disabled={screenBusy}
                  onClick={() => void handleScreenPeek(true, 'fix_error')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#2C3340] bg-[#1D222B] text-xs font-medium text-[#E8F0FF]"
                >
                  <Sparkles className="h-4 w-4 text-[#F5B74F]" />
                  <span>Fix Screen Error</span>
                </button>
              </div>
            </section>
          )}

          {/* Kitsu Live Response Feed */}
          <section className="space-y-2 pb-2">
            <div className="text-[11px] font-medium text-[#8F9BAD]">Kitsu Response Log</div>
            {feed.map((item) => (
              <div
                key={item.id}
                className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  item.sender === 'you'
                    ? 'ml-8 border border-[#368BFF]/40 bg-[#223552] text-[#E8F0FF]'
                    : 'mr-6 border border-[#2C3340] bg-[#161A22] text-[#E8F0FF]'
                }`}
              >
                <div className="mb-0.5 flex items-center justify-between text-[10px] text-[#8F9BAD]">
                  <span className="font-semibold text-[#5BA2FF]">
                    {item.sender === 'you' ? 'You' : 'Kitsu'}
                  </span>
                  <span className="font-mono">{item.ts}</span>
                </div>
                <div className="whitespace-pre-wrap">{item.text}</div>
              </div>
            ))}
            <div ref={feedEndRef} />
          </section>
        </div>
      </main>

      {/* Bottom Thumb-Friendly Command Composer */}
      <footer className="shrink-0 border-t border-[#2C3340] bg-[#161A22] px-3 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const clean = commandInput.trim();
            if (!clean || commandBusy) return;
            setCommandInput('');
            void sendRemoteCommand({ text: clean, mode: 'auto' }, clean);
          }}
          className="mx-auto flex max-w-lg items-center gap-2"
        >
          <input
            type="text"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            placeholder="কমান্ড লিখো বা কীবোর্ড মাইকে বলো..."
            className="flex-1 min-h-[46px] rounded-xl border border-[#2C3340] bg-[#111318] px-3.5 text-sm text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
          />
          <button
            type="submit"
            disabled={commandBusy || !commandInput.trim()}
            className="min-h-[46px] min-w-[46px] inline-flex items-center justify-center rounded-xl bg-[#368BFF] px-3.5 text-[#E8F0FF] disabled:opacity-50"
            aria-label="Send command"
          >
            {commandBusy ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Send className="h-5 w-5" />
            )}
          </button>
        </form>
      </footer>
    </div>
  );
}
