import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { KitsuCharacter } from '../../components/character/KitsuCharacter';
import {
  PhoneMicSenderClient,
  type PhoneMicStatus,
} from '../../services/voice/phoneMicBridge';
import type { CharacterPreferences, KitsuEmotion } from '../../types/kitsu';

const MOBILE_KITSU_PREFS: CharacterPreferences = {
  id: 1,
  character_size: 1.0,
  floating_size: 150,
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

type ValidationPhase = 'validating' | 'ready' | 'invalid';

export function PhoneMicPage() {
  const params = new URLSearchParams(
    typeof window !== 'undefined' ? window.location.search : ''
  );
  const sessionId = (params.get('phone-mic') || '').trim();
  const initialToken = (params.get('token') || '').trim();

  const [validationPhase, setValidationPhase] = useState<ValidationPhase>('validating');
  const [status, setStatus] = useState<PhoneMicStatus>('idle');
  const [muted, setMuted] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [started, setStarted] = useState(false);

  const clientRef = useRef<PhoneMicSenderClient | null>(null);

  useEffect(() => {
    let active = true;

    const runValidation = async () => {
      if (!sessionId || !initialToken) {
        if (!active) return;
        setValidationPhase('invalid');
        setErrorMsg('Missing pairing session or token. Please re-scan the QR code from Kitsu on your PC.');
        return;
      }

      try {
        const res = await PhoneMicSenderClient.validate(sessionId, initialToken);
        if (!active) return;
        if (res.valid) {
          setValidationPhase('ready');
          setErrorMsg(null);
        } else {
          setValidationPhase('invalid');
          setErrorMsg(res.error || 'Pairing code invalid or expired.');
        }
      } catch {
        if (!active) return;
        setValidationPhase('invalid');
        setErrorMsg('Unable to reach Kitsu server to verify this pairing link.');
      }
    };

    void runValidation();

    return () => {
      active = false;
      clientRef.current?.disconnect();
      clientRef.current = null;
    };
  }, [sessionId, initialToken]);

  const handleStartMicrophone = async () => {
    if (!sessionId || !initialToken) return;
    clientRef.current?.disconnect();

    const sender = new PhoneMicSenderClient(sessionId, initialToken, {
      onStatusChange: (next) => {
        setStatus(next);
        if (next === 'idle') {
          setStarted(false);
        }
      },
      onMutedChange: (m) => setMuted(m),
      onAudioLevel: (lvl) => setAudioLevel(lvl),
      onError: (err) => setErrorMsg(err),
    });
    clientRef.current = sender;
    setStarted(true);
    setErrorMsg(null);
    const ok = await sender.connectAndStream();
    if (!ok) {
      setStarted(false);
    }
  };

  const handleToggleMute = () => {
    clientRef.current?.setMuted(!muted);
  };

  const handleDisconnect = () => {
    clientRef.current?.disconnect();
    clientRef.current = null;
    setStarted(false);
    setAudioLevel(0);
    setMuted(false);
  };

  const kitsuEmotion: KitsuEmotion =
    status === 'connected'
      ? muted
        ? 'sleepy'
        : audioLevel > 0.14
          ? 'happy'
          : 'neutral'
      : status === 'error' || validationPhase === 'invalid'
        ? 'sad'
        : 'thinking';

  const statusText =
    status === 'connected'
      ? muted
        ? 'Connected · Microphone Muted'
        : 'Connected · Streaming Live to PC'
      : status === 'connecting'
        ? 'Connecting WebRTC Audio...'
        : status === 'reconnecting'
          ? 'Reconnecting Audio Stream...'
          : status === 'error'
            ? 'Connection Error'
            : validationPhase === 'validating'
              ? 'Verifying pairing token...'
              : validationPhase === 'invalid'
                ? 'Pairing Unavailable'
                : 'Ready to Pair Microphone';

  const statusColorClass =
    status === 'connected'
      ? muted
        ? 'text-[#EAB308]'
        : 'text-[#42C98A]'
      : status === 'error' || validationPhase === 'invalid'
        ? 'text-[#F06D78]'
        : 'text-[#5BA2FF]';

  return (
    <div className="min-h-[100dvh] w-full bg-[#111318] text-[#E8F0FF] flex flex-col items-center justify-between px-5 py-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      {/* Header */}
      <header className="w-full max-w-md flex items-center justify-between border-b border-[#2C3340] pb-3.5">
        <div className="flex items-center gap-2">
          <Radio
            className={`h-4 w-4 ${status === 'connected' && !muted ? 'text-[#42C98A]' : 'text-[#368BFF]'}`}
          />
          <span className="font-display text-sm font-semibold text-[#E8F0FF]">
            Kitsu Phone Mic
          </span>
        </div>
        <div className="inline-flex items-center gap-1.5 text-[11px] text-[#8F9BAD]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#42C98A]" />
          <span>WebRTC Direct</span>
        </div>
      </header>

      {/* Main Content */}
      <main className="w-full max-w-md flex-1 flex flex-col items-center justify-center py-6 space-y-5">
        <div className="relative flex flex-col items-center">
          <KitsuCharacter
            emotion={kitsuEmotion}
            preferences={MOBILE_KITSU_PREFS}
            isListening={status === 'connected' && !muted}
            sizePx={164}
          />
          <p className={`mt-2 text-sm font-semibold text-center ${statusColorClass}`}>
            {statusText}
          </p>
        </div>

        {/* Live Level Meter */}
        <div className="w-full rounded-xl border border-[#2C3340] bg-[#161A22] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-[#8F9BAD]">
            <span>Microphone Input Level</span>
            <span className="font-mono tabular-nums text-[#E8F0FF]">
              {status === 'connected' && !muted ? `${Math.round(audioLevel * 100)}%` : '0%'}
            </span>
          </div>
          <div className="h-3 w-full overflow-hidden rounded-full bg-[#111318] border border-[#2C3340]">
            <div
              className={`h-full transition-[width] duration-75 ${
                muted ? 'bg-[#EAB308]' : 'bg-[#42C98A]'
              }`}
              style={{
                width: `${status === 'connected' && !muted ? Math.min(100, Math.round(audioLevel * 100)) : 0}%`,
              }}
            />
          </div>
          <p className="text-[11px] text-[#8F9BAD] leading-relaxed">
            {status === 'connected'
              ? 'Keep this page open while talking with Kitsu on your PC. Audio streams continuously at low latency.'
              : 'Tap Start Microphone below and allow browser permission to begin streaming.'}
          </p>
        </div>

        {/* Error Box */}
        {errorMsg && (
          <div className="w-full rounded-xl border border-[#F06D78]/40 bg-[#F06D78]/10 px-4 py-3 text-xs text-[#F06D78] flex items-start gap-2.5 leading-relaxed">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Controls */}
        <div className="w-full space-y-3">
          {validationPhase === 'validating' ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-[#2C3340] bg-[#1D222B] py-4 text-sm text-[#8F9BAD]">
              <Loader2 className="h-4 w-4 animate-spin text-[#368BFF]" />
              <span>Checking secure pairing session...</span>
            </div>
          ) : validationPhase === 'invalid' ? (
            <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 text-center text-xs text-[#8F9BAD]">
              Generate a fresh QR code from <span className="text-[#E8F0FF] font-medium">Character &rarr; Voice Settings</span> on your PC and scan again.
            </div>
          ) : !started || status === 'idle' || status === 'error' ? (
            <button
              type="button"
              onClick={() => void handleStartMicrophone()}
              className="w-full min-h-[54px] inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#368BFF] px-5 py-3.5 text-sm font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] active:scale-[0.99] transition cursor-pointer"
            >
              {status === 'error' ? (
                <>
                  <RefreshCw className="h-5 w-5" />
                  <span>Retry Microphone Connection</span>
                </>
              ) : (
                <>
                  <Mic className="h-5 w-5" />
                  <span>Allow &amp; Start Phone Microphone</span>
                </>
              )}
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleToggleMute}
                className={`min-h-[54px] inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold cursor-pointer ${
                  muted
                    ? 'border-[#EAB308]/60 bg-[#EAB308]/15 text-[#EAB308]'
                    : 'border-[#2C3340] bg-[#1D222B] text-[#E8F0FF] hover:border-[#368BFF]'
                }`}
              >
                {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                <span>{muted ? 'Unmute Mic' : 'Mute Mic'}</span>
              </button>

              <button
                type="button"
                onClick={handleDisconnect}
                className="min-h-[54px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#F06D78] px-4 py-3 text-sm font-semibold text-[#111318] hover:opacity-90 cursor-pointer"
              >
                <PhoneOff className="h-5 w-5" />
                <span>Disconnect</span>
              </button>
            </div>
          )}
        </div>
      </main>

      <footer className="text-[11px] text-[#6F7B8F] text-center">
        No mobile app installation required · Token-protected session
      </footer>
    </div>
  );
}
