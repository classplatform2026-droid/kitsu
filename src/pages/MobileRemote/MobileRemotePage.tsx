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
  Mic,
  MicOff,
  Monitor,
  Pause,
  PhoneOff,
  Play,
  Plus,
  Radio,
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
import {
  MobileRemoteLiveClient,
  type MobileLiveState,
} from '../../services/mobileRemote/mobileRemoteLiveClient';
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

  // Phone Microphone Live Voice state
  const [voiceSource, setVoiceSource] = useState<'phone' | 'pc'>('phone');
  const [phoneLiveState, setPhoneLiveState] = useState<MobileLiveState>('idle');
  const [phoneMicMuted, setPhoneMicMuted] = useState(false);
  const [phoneSpeakerMuted, setPhoneSpeakerMuted] = useState(false);
  const [phoneMicLevel, setPhoneMicLevel] = useState(0);
  const [phoneLiveUserText, setPhoneLiveUserText] = useState('');
  const [phoneLiveAiText, setPhoneLiveAiText] = useState('');
  const [phoneLiveError, setPhoneLiveError] = useState<string | null>(null);
  const [pttFallbackMode, setPttFallbackMode] = useState(false);
  const [pttRecording, setPttRecording] = useState(false);
  const [pttProcessing, setPttProcessing] = useState(false);
  const [phoneToCursorMode, setPhoneToCursorMode] = useState(false);

  const liveClientRef = useRef<MobileRemoteLiveClient | null>(null);
  const pttRecorderRef = useRef<MediaRecorder | null>(null);
  const pttChunksRef = useRef<Blob[]>([]);
  const pttStreamRef = useRef<MediaStream | null>(null);

  const canUsePhoneMic =
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const [feed, setFeed] = useState<FeedItem[]>([
    {
      id: 'welcome',
      sender: 'kitsu',
      text: 'হাই! আমি পিসির সাথে কানেক্টেড আছি। উপরের Live Voice বাটন চেপে সরাসরি ফোনের মাইক দিয়েই আমার সাথে কথা বলতে পারো, বা নিচের বাটন দিয়ে পিসি কন্ট্রোল করো!',
      emotion: 'happy',
      ts: new Date().toLocaleTimeString(),
    },
  ]);

  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [feed]);

  useEffect(() => {
    return () => {
      liveClientRef.current?.stop();
      liveClientRef.current = null;
      if (pttRecorderRef.current && pttRecorderRef.current.state !== 'inactive') {
        try {
          pttRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      pttStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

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
      if (Array.isArray(data.tasks) || typeof data.volumePct === 'number' || data.liveVoice) {
        setPcState((prev) =>
          prev
            ? {
                ...prev,
                liveVoice: data.liveVoice ?? prev.liveVoice,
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
      if (data.liveVoice) {
        window.setTimeout(() => {
          void fetchState();
        }, 1200);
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

  const stopPhoneLiveVoice = useCallback(() => {
    liveClientRef.current?.stop();
    liveClientRef.current = null;
    setPhoneLiveState('idle');
    setPhoneMicMuted(false);
    setPhoneMicLevel(0);
    setPhoneLiveUserText('');
    setPhoneLiveAiText('');
  }, []);

  const startPhoneLiveVoice = useCallback(async () => {
    if (!accessToken) return;
    setPhoneLiveError(null);
    setPttFallbackMode(false);
    setPhoneLiveUserText('');
    setPhoneLiveAiText('');
    setPhoneMicMuted(false);

    liveClientRef.current?.stop();
    const client = new MobileRemoteLiveClient({
      onStateChange: (nextState) => {
        setPhoneLiveState(nextState);
        if (nextState === 'speaking') setEmotion('happy');
        else if (nextState === 'thinking') setEmotion('thinking');
        else if (nextState === 'listening') setEmotion('excited');
      },
      onInputLevel: (lvl) => {
        setPhoneMicLevel(lvl);
      },
      onUserTranscript: (text) => {
        setPhoneLiveUserText(text);
      },
      onAssistantTranscript: (text, emo) => {
        setPhoneLiveAiText(text);
        if (emo) setEmotion(emo);
      },
      onTurnComplete: ({ userText, assistantText, emotion: emo }) => {
        if (emo) setEmotion(emo);
        const nowTs = new Date().toLocaleTimeString();
        setFeed((prev) => {
          const next = [...prev];
          if (userText) {
            next.push({
              id: `lv-u-${Date.now()}`,
              sender: 'you',
              text: userText,
              ts: nowTs,
            });
          }
          if (assistantText) {
            next.push({
              id: `lv-k-${Date.now() + 1}`,
              sender: 'kitsu',
              text: assistantText,
              emotion: emo,
              ts: nowTs,
            });
          }
          return next.slice(-26);
        });
        setPhoneLiveUserText('');
        setPhoneLiveAiText('');
        void fetchState();
      },
      onFallbackRequired: (reason) => {
        setPhoneLiveState('idle');
        setPttFallbackMode(true);
        setPhoneLiveError(
          `Gemini Live পাওয়া যায়নি (${reason}) — নিচের Phone Mic Voice Turn মোডে কথা বলতে পারো।`
        );
      },
      onError: (msg) => {
        setPhoneLiveError(msg);
      },
    });
    client.setSpeakerMuted(phoneSpeakerMuted);
    liveClientRef.current = client;
    await client.start({ accessToken, language: 'bn-BD' });
  }, [accessToken, fetchState, phoneSpeakerMuted]);

  const togglePhoneMicMute = useCallback(() => {
    setPhoneMicMuted((prev) => {
      const next = !prev;
      liveClientRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const togglePhoneSpeakerMute = useCallback(() => {
    setPhoneSpeakerMuted((prev) => {
      const next = !prev;
      liveClientRef.current?.setSpeakerMuted(next);
      return next;
    });
  }, []);

  const handlePttVoiceTurn = useCallback(async () => {
    if (!accessToken || pttProcessing) return;

    if (pttRecording && pttRecorderRef.current) {
      pttRecorderRef.current.stop();
      setPttRecording(false);
      return;
    }

    setPhoneLiveError(null);
    if (!canUsePhoneMic) {
      setPhoneLiveError('ফোনের মাইক ব্যবহার করতে PC থেকে HTTPS QR স্ক্যান করো।');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      pttStreamRef.current = stream;
      pttChunksRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      pttRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) pttChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        pttStreamRef.current = null;
        const blob = new Blob(pttChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        pttChunksRef.current = [];
        if (blob.size < 400) return;

        setPttProcessing(true);
        try {
          const buf = await blob.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let bin = '';
          const step = 0x8000;
          for (let i = 0; i < bytes.length; i += step) {
            bin += String.fromCharCode(...bytes.subarray(i, i + step));
          }
          const audioBase64 = btoa(bin);
          const targetEndpoint = phoneToCursorMode
            ? '/api/mobile-remote/cursor-type'
            : '/api/mobile-remote/voice-turn';
          const res = await fetch(targetEndpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify(
              phoneToCursorMode
                ? {
                    audioBase64,
                    mimeType: blob.type || 'audio/webm',
                    language: 'bn-BD',
                    action: 'dictate',
                  }
                : {
                    audioBase64,
                    mimeType: blob.type || 'audio/webm',
                    language: 'bn-BD',
                    speakReply: !phoneSpeakerMuted,
                  }
            ),
          });
          const data = (await res.json()) as MobileRemoteCommandResult & {
            transcript?: string;
            audioBase64?: string | null;
            audioMimeType?: string | null;
          };
          const nowTs = new Date().toLocaleTimeString();
          if (data.emotion) setEmotion(data.emotion);
          if (data.transcript || data.replyText) {
            setFeed((prev) => {
              const next = [...prev];
              if (data.transcript) {
                next.push({ id: `ptt-u-${Date.now()}`, sender: 'you', text: data.transcript, ts: nowTs });
              }
              if (data.replyText) {
                next.push({
                  id: `ptt-k-${Date.now() + 1}`,
                  sender: 'kitsu',
                  text: data.replyText,
                  emotion: data.emotion,
                  ts: nowTs,
                });
              }
              return next.slice(-26);
            });
          }
          if (!phoneSpeakerMuted && data.audioBase64) {
            const audio = new Audio(
              `data:${data.audioMimeType || 'audio/wav'};base64,${data.audioBase64}`
            );
            void audio.play().catch(() => {});
          }
          void fetchState();
        } catch {
          setPhoneLiveError('ভয়েস পাঠাতে সমস্যা হয়েছে।');
        } finally {
          setPttProcessing(false);
        }
      };

      recorder.start();
      setPttRecording(true);
    } catch {
      setPhoneLiveError('ফোনের মাইক্রোফোন পারমিশন Allow করো।');
    }
  }, [accessToken, canUsePhoneMic, fetchState, phoneSpeakerMuted, pttProcessing, pttRecording]);

  const handleDisconnect = async () => {
    stopPhoneLiveVoice();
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
              {/* Live Voice — Direct Phone Microphone + PC Mic option */}
              <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium">
                  <span className="inline-flex items-center gap-1.5 text-[#E8F0FF]">
                    <Radio
                      className={`h-3.5 w-3.5 ${
                        (voiceSource === 'phone' &&
                          phoneLiveState !== 'idle' &&
                          phoneLiveState !== 'error') ||
                        (voiceSource === 'pc' && pcState?.liveVoice?.active)
                          ? 'text-[#42C98A]'
                          : 'text-[#5BA2FF]'
                      }`}
                    />
                    <span>Live Voice</span>
                  </span>

                  <div className="inline-flex items-center rounded-lg border border-[#2C3340] bg-[#111318] p-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setVoiceSource('phone')}
                      className={`rounded-md px-2 py-1 font-medium ${
                        voiceSource === 'phone'
                          ? 'bg-[#223552] text-[#E8F0FF]'
                          : 'text-[#8F9BAD]'
                      }`}
                    >
                      Phone Mic
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        stopPhoneLiveVoice();
                        setVoiceSource('pc');
                      }}
                      className={`rounded-md px-2 py-1 font-medium ${
                        voiceSource === 'pc'
                          ? 'bg-[#223552] text-[#E8F0FF]'
                          : 'text-[#8F9BAD]'
                      }`}
                    >
                      PC Mic
                    </button>
                  </div>
                </div>

                {voiceSource === 'phone' ? (
                  <div className="space-y-2.5">
                    {!canUsePhoneMic ? (
                      <div className="rounded-xl border border-[#F5B74F]/40 bg-[#F5B74F]/10 p-3 space-y-2 text-xs">
                        <p className="text-[#F5B74F] leading-relaxed">
                          ফোনের মাইক্রোফোন ব্যবহার করতে <span className="font-semibold">HTTPS</span> লিংক দরকার। পিসির <span className="text-[#E8F0FF] font-medium">Tools &rarr; Mobile Remote</span> থেকে <span className="text-[#E8F0FF] font-medium">HTTPS · Phone Mic</span> QR স্ক্যান করো (প্রথমবার Advanced &rarr; Proceed চাপো)।
                        </p>
                        {pcState?.lanHttpsPort && (
                          <div className="font-mono text-[11px] text-[#8F9BAD]">
                            HTTPS Port: {pcState.lanHttpsPort}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setVoiceSource('pc')}
                          className="w-full min-h-[40px] rounded-lg border border-[#2C3340] bg-[#1D222B] text-xs font-medium text-[#E8F0FF]"
                        >
                          আপাতত PC Mic দিয়ে Live Voice চালাও
                        </button>
                      </div>
                    ) : phoneLiveState !== 'idle' && phoneLiveState !== 'error' ? (
                      <>
                        {/* Live Phone Mic Status + Real-time Audio Bar */}
                        <div className="rounded-xl border border-[#42C98A]/35 bg-[#111318] p-3 space-y-2">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-[#42C98A]">
                              {phoneMicMuted
                                ? 'Phone Mic Muted'
                                : phoneLiveState === 'connecting'
                                  ? 'Connecting Phone Mic...'
                                  : phoneLiveState === 'speaking'
                                    ? 'Kitsu Speaking...'
                                    : phoneLiveState === 'thinking'
                                      ? 'Kitsu Thinking...'
                                      : 'Listening from Phone Mic...'}
                            </span>
                            <span className="font-mono text-[10px] text-[#8F9BAD]">
                              {phoneSpeakerMuted ? 'Speaker Off' : 'Phone Speaker'}
                            </span>
                          </div>

                          <div className="h-2 w-full overflow-hidden rounded-full bg-[#1D222B]">
                            <div
                              className="h-full rounded-full bg-[#42C98A] transition-all duration-75"
                              style={{
                                width: `${Math.max(
                                  phoneLiveState === 'speaking' ? 55 : 6,
                                  Math.round(phoneMicLevel * 100)
                                )}%`,
                              }}
                            />
                          </div>

                          {(phoneLiveUserText || phoneLiveAiText) && (
                            <div className="space-y-1 pt-1 text-[11px] leading-snug">
                              {phoneLiveUserText && (
                                <p className="text-[#8F9BAD]">
                                  <span className="text-[#5BA2FF] font-semibold">You:</span> {phoneLiveUserText}
                                </p>
                              )}
                              {phoneLiveAiText && (
                                <p className="text-[#E8F0FF]">
                                  <span className="text-[#42C98A] font-semibold">Kitsu:</span> {phoneLiveAiText}
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={togglePhoneMicMute}
                            className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl border text-[11px] font-semibold ${
                              phoneMicMuted
                                ? 'border-[#F5B74F]/60 bg-[#F5B74F]/15 text-[#F5B74F]'
                                : 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                            }`}
                          >
                            {phoneMicMuted ? (
                              <MicOff className="h-4 w-4" />
                            ) : (
                              <Mic className="h-4 w-4" />
                            )}
                            <span>{phoneMicMuted ? 'Unmute' : 'Mute Mic'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={togglePhoneSpeakerMute}
                            className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl border text-[11px] font-semibold ${
                              phoneSpeakerMuted
                                ? 'border-[#F5B74F]/50 bg-[#F5B74F]/10 text-[#F5B74F]'
                                : 'border-[#2C3340] bg-[#1D222B] text-[#E8F0FF]'
                            }`}
                          >
                            {phoneSpeakerMuted ? (
                              <VolumeX className="h-4 w-4" />
                            ) : (
                              <Volume2 className="h-4 w-4 text-[#5BA2FF]" />
                            )}
                            <span>{phoneSpeakerMuted ? 'Audio Off' : 'Audio On'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={stopPhoneLiveVoice}
                            className="min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl border border-[#F06D78]/50 bg-[#F06D78]/15 text-[11px] font-semibold text-[#F06D78]"
                          >
                            <PhoneOff className="h-4 w-4" />
                            <span>End Live</span>
                          </button>
                        </div>
                      </>
                    ) : pttFallbackMode ? (
                      <div className="space-y-2">
                        <button
                          type="button"
                          disabled={pttProcessing}
                          onClick={() => void handlePttVoiceTurn()}
                          className={`w-full min-h-[52px] flex items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold ${
                            pttRecording
                              ? 'border border-[#F06D78]/60 bg-[#F06D78]/20 text-[#F06D78]'
                              : 'bg-[#368BFF] text-[#E8F0FF]'
                          }`}
                        >
                          {pttProcessing ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : pttRecording ? (
                            <PhoneOff className="h-4 w-4" />
                          ) : (
                            <Mic className="h-4 w-4" />
                          )}
                          <span>
                            {pttProcessing
                              ? 'Kitsu শুনছে ও উত্তর দিচ্ছে...'
                              : pttRecording
                                ? 'কথা শেষ হলে ট্যাপ করো (Send)'
                                : 'ফোনের মাইকে কথা বলো (Tap)'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void startPhoneLiveVoice()}
                          className="w-full min-h-[36px] rounded-lg border border-[#2C3340] bg-[#111318] text-[11px] text-[#8F9BAD]"
                        >
                          Retry Full Live Voice
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void startPhoneLiveVoice()}
                        className="w-full min-h-[52px] flex items-center justify-center gap-2 rounded-xl bg-[#368BFF] px-4 text-xs font-semibold text-[#E8F0FF] active:bg-[#5BA2FF]"
                      >
                        <Mic className="h-4 w-4" />
                        <span>Live Voice (ফোনের মাইক) চালু করো</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setPhoneToCursorMode((v) => !v)}
                      className={`w-full min-h-[38px] rounded-lg border px-3 text-[11px] font-medium transition-colors ${
                        phoneToCursorMode
                          ? 'border-[#42C98A]/60 bg-[#42C98A]/15 text-[#42C98A]'
                          : 'border-[#2C3340] bg-[#111318] text-[#929DAD]'
                      }`}
                    >
                      {phoneToCursorMode
                        ? 'Phone Mic → PC Cursor: ON (কথা বললেই পিসিতে টাইপ হবে)'
                        : 'Phone Mic → PC Cursor মোড চালু করো'}
                    </button>

                    {phoneLiveError && (
                      <p className="text-[11px] text-[#F5B74F] leading-snug">{phoneLiveError}</p>
                    )}
                  </div>
                ) : pcState?.liveVoice?.active ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={commandBusy}
                      onClick={() =>
                        void sendRemoteCommand(
                          { actionType: 'live_voice_mute' },
                          pcState.liveVoice.muted ? 'Unmute PC Live Voice' : 'Mute PC Live Voice'
                        )
                      }
                      className={`min-h-[48px] flex items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold ${
                        pcState.liveVoice.muted
                          ? 'border-[#F5B74F]/60 bg-[#F5B74F]/15 text-[#F5B74F]'
                          : 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                      }`}
                    >
                      {pcState.liveVoice.muted ? (
                        <MicOff className="h-4 w-4" />
                      ) : (
                        <Mic className="h-4 w-4" />
                      )}
                      <span>{pcState.liveVoice.muted ? 'Unmute PC' : 'Mute PC'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={commandBusy}
                      onClick={() =>
                        void sendRemoteCommand({ actionType: 'live_voice_stop' }, 'End PC Live Voice')
                      }
                      className="min-h-[48px] flex items-center justify-center gap-2 rounded-xl border border-[#F06D78]/50 bg-[#F06D78]/15 px-3 text-xs font-semibold text-[#F06D78]"
                    >
                      <PhoneOff className="h-4 w-4" />
                      <span>End PC Live</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={commandBusy}
                    onClick={() =>
                      void sendRemoteCommand({ actionType: 'live_voice_start' }, 'Start PC Live Voice')
                    }
                    className="w-full min-h-[50px] flex items-center justify-center gap-2 rounded-xl border border-[#368BFF]/50 bg-[#223552] px-4 text-xs font-semibold text-[#E8F0FF] active:opacity-85 disabled:opacity-50"
                  >
                    <Mic className="h-4 w-4 text-[#5BA2FF]" />
                    <span>PC Mic Live Voice চালু করো</span>
                  </button>
                )}
              </section>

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
