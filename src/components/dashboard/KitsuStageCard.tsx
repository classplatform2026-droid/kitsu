import { useState } from 'react';
import { motion } from 'motion/react';
import {
  Gamepad2,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  Music,
  PhoneCall,
  PhoneOff,
  Radio,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type { AutonomousActivityId } from '../../services/activity/autonomousActivityScheduler';
import type { AudioBeatSource, AudioBeatTelemetry } from '../../services/companion/audioBeatEngine';
import type { GameInvitation, GameReactionState } from '../../services/games/gameTypes';
import type { LiveVoiceState } from '../../services/voice/liveVoiceClient';
import type {
  BeatStylePreset,
  CharacterPreferences,
  KitsuEmotion,
  KitsuMoodKind,
  ProactiveCheckInAction,
  ProactiveCheckInPayload,
  ScreenAssistMode,
  ScreenAssistResponse,
} from '../../types/kitsu';
import {
  KitsuCharacter,
  type AiActivityVisualState,
  type KitsuParticleBurst,
  type KitsuPetZone,
} from '../character/KitsuCharacter';

interface KitsuStageCardProps {
  emotion: KitsuEmotion;
  preferences: CharacterPreferences;
  isSpeaking: boolean;
  isListening?: boolean;
  isInterrupted?: boolean;
  isLiveVoiceActive?: boolean;
  liveVoiceState?: LiveVoiceState;
  isMicMuted?: boolean;
  mouthLevel: number;
  speechText: string;
  autonomousActivity?: AutonomousActivityId;
  activityLabel?: string;
  walkX?: number;
  walkY?: number;
  activityFacing?: -1 | 1;
  approachScale?: number;
  gameReaction?: GameReactionState;
  pendingGameInvite?: GameInvitation | null;
  proactiveCheckIn?: ProactiveCheckInPayload | null;
  isScreenAssisting?: boolean;
  screenAssistResult?: ScreenAssistResponse | null;
  particleBurst?: KitsuParticleBurst;
  particleBurstKey?: number;
  onAcceptGameInvite?: () => void;
  onRejectGameInvite?: () => void;
  onProactiveAction?: (action: ProactiveCheckInAction) => void;
  onDismissProactive?: () => void;
  onRequestScreenAssist?: (mode: ScreenAssistMode, question?: string) => void;
  onDismissScreenAssist?: () => void;
  onContinueScreenInChat?: (summary: string) => void;
  onInteractKitsu: () => void;
  onInteractZone?: (zone: KitsuPetZone) => void;
  onPetZone?: (zone: KitsuPetZone) => void;
  onSpeakBubble: () => void;
  onToggleLiveVoice?: () => void;
  onToggleLiveMute?: () => void;
  audioBeat?: AudioBeatTelemetry | null;
  audioBeatSource?: AudioBeatSource;
  audioBeatError?: string | null;
  onStartAudioBeatSync?: (mode: 'system' | 'mic') => void;
  onStopAudioBeatSync?: () => void;
  onClearAudioBeatError?: () => void;
  onUpdateBeatStyle?: (style: BeatStylePreset) => void;
  bondLevel?: number;
  moodKind?: KitsuMoodKind;
  aiActivityState?: AiActivityVisualState;
}

const ROOM_IMAGE_URL = '/src/assets/images/kitsu_virtual_room_1796867290718.jpg';

const EMOTION_LABELS: Record<KitsuEmotion, string> = {
  neutral: 'Calm',
  happy: 'Happy',
  excited: 'Excited',
  sad: 'Quiet',
  angry: 'Pouty',
  shy: 'Shy',
  sleepy: 'Sleepy',
  thinking: 'Thinking',
  surprised: 'Surprised',
  caring: 'Caring',
};

const LIVE_STAGE_LABELS: Partial<Record<LiveVoiceState, string>> = {
  connecting: 'Connecting Live...',
  listening: 'Listening Live',
  thinking: 'Thinking...',
  speaking: 'Speaking Live',
  interrupted: 'Listening Again',
};

export function KitsuStageCard({
  emotion,
  preferences,
  isSpeaking,
  isListening = false,
  isInterrupted = false,
  isLiveVoiceActive = false,
  liveVoiceState = 'off',
  isMicMuted = false,
  mouthLevel,
  speechText,
  autonomousActivity = 'idle',
  activityLabel,
  walkX = 0,
  walkY = 0,
  activityFacing = 1,
  approachScale = 1,
  gameReaction = 'idle',
  pendingGameInvite = null,
  proactiveCheckIn = null,
  isScreenAssisting = false,
  screenAssistResult = null,
  particleBurst = 'none',
  particleBurstKey = 0,
  onAcceptGameInvite,
  onRejectGameInvite,
  onProactiveAction,
  onDismissProactive,
  onRequestScreenAssist,
  onDismissScreenAssist,
  onContinueScreenInChat,
  onInteractKitsu,
  onInteractZone,
  onPetZone,
  onSpeakBubble,
  onToggleLiveVoice,
  onToggleLiveMute,
  audioBeat = null,
  audioBeatSource = 'off',
  audioBeatError = null,
  onStartAudioBeatSync,
  onStopAudioBeatSync,
  onClearAudioBeatError,
  onUpdateBeatStyle,
  bondLevel,
  moodKind,
  aiActivityState = 'idle',
}: KitsuStageCardProps) {
  const [gazeOffset, setGazeOffset] = useState({ x: 0, y: 0 });
  const [imgFailed, setImgFailed] = useState(false);
  const [screenPanelOpen, setScreenPanelOpen] = useState(false);
  const [beatPanelOpen, setBeatPanelOpen] = useState(false);
  const [screenQuestion, setScreenQuestion] = useState('');

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    setGazeOffset({
      x: Math.max(-1, Math.min(1, nx)),
      y: Math.max(-1, Math.min(1, ny)),
    });
  };

  const isLiveAudioBeat = audioBeatSource === 'system' || audioBeatSource === 'mic';
  const beatActive = Boolean(audioBeat?.active && !audioBeat.isSilent && !isSpeaking && !isLiveVoiceActive);
  const beatVibeText = !beatActive || !audioBeat
    ? null
    : `${
        audioBeat.style === 'lofi'
          ? 'Lo-Fi Vibe'
          : audioBeat.style === 'edm'
            ? 'EDM Vibe'
            : audioBeat.style === 'acoustic'
              ? 'Acoustic Vibe'
              : audioBeat.vibe === 'match'
                ? 'Match Vibe'
                : audioBeat.vibe === 'cinema'
                  ? 'Cinema Vibe'
                  : 'Music Vibe'
      } · ${
        audioBeat.dropActive
          ? 'Drop'
          : audioBeat.bpm > 0
            ? `${audioBeat.bpm} BPM`
            : audioBeat.source === 'ambient'
              ? 'Context'
              : 'Live Beat'
      }`;

  const stageSubtitle = isScreenAssisting
    ? 'Looking at screen...'
    : isLiveVoiceActive
      ? isMicMuted
        ? 'Mic Muted'
        : LIVE_STAGE_LABELS[liveVoiceState] || 'Live Active'
      : beatVibeText
        ? beatVibeText
        : autonomousActivity !== 'idle' && activityLabel
          ? activityLabel
          : 'Kitsu Companion';

  const roomOffsetX = autonomousActivity === 'walk_room' ? Math.round(walkX * 0.72) : 0;
  const roomOffsetY = autonomousActivity === 'walk_room' ? walkY : 0;
  const roomScale = autonomousActivity === 'seek_attention' ? approachScale : 1;

  const activeScreenBubble =
    !pendingGameInvite && screenAssistResult && (screenAssistResult.ok || screenAssistResult.error)
      ? screenAssistResult
      : null;

  const activeProactiveBubble =
    !pendingGameInvite && !activeScreenBubble ? proactiveCheckIn : null;

  const activeBubbleText = pendingGameInvite
    ? pendingGameInvite.message
    : activeScreenBubble
      ? activeScreenBubble.ok
        ? activeScreenBubble.answer
        : activeScreenBubble.error || 'স্ক্রিন দেখা সম্ভব হয়নি।'
      : activeProactiveBubble
        ? activeProactiveBubble.message
        : speechText;

  const triggerScreenMode = (mode: ScreenAssistMode) => {
    setScreenPanelOpen(false);
    const q = screenQuestion.trim();
    setScreenQuestion('');
    onRequestScreenAssist?.(mode, q || undefined);
  };

  return (
    <section
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setGazeOffset({ x: 0, y: 0 })}
      className="relative flex flex-1 min-h-[420px] lg:min-h-[470px] flex-col justify-between overflow-hidden rounded-xl border border-[#343B48] bg-[#222630] p-5 md:p-6"
    >
      {/* Simple Virtual Room Background */}
      {!imgFailed && (
        <img
          src={ROOM_IMAGE_URL}
          alt="Kitsu cozy moonlight study room"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-50"
        />
      )}

      {/* Measured contrast scrim so Kitsu & speech bubble stay legible */}
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#111318]/70 via-[#191D25]/45 to-[#111318]/90"
        aria-hidden="true"
      />

      {/* Top Row: Emotion + Screen Help + Live Voice Controls */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-xs text-[#E8F0FF] min-w-0">
          <Sparkles className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
          <span className="font-medium shrink-0">{EMOTION_LABELS[emotion]}</span>
          <span className="text-[#929DAD] shrink-0" aria-hidden="true">·</span>
          <span
            className={`truncate tabular-nums ${
              isLiveVoiceActive
                ? 'font-medium text-[#42C98A]'
                : beatActive
                  ? 'font-medium text-[#5BA2FF]'
                  : autonomousActivity !== 'idle'
                    ? 'text-[#E8F0FF]/90'
                    : 'text-[#929DAD]'
            }`}
          >
            {stageSubtitle}
          </span>
        </div>

        <div className="relative flex flex-wrap items-center justify-end gap-2">
          {onStartAudioBeatSync && onStopAudioBeatSync && (
            <button
              type="button"
              onClick={() => {
                setScreenPanelOpen(false);
                if (isLiveAudioBeat) {
                  setBeatPanelOpen(false);
                  onStopAudioBeatSync();
                  return;
                }
                if (typeof window !== 'undefined' && window.kitsuDesktop?.isElectron) {
                  setBeatPanelOpen(false);
                  onClearAudioBeatError?.();
                  onStartAudioBeatSync('system');
                } else {
                  setBeatPanelOpen((v) => !v);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isLiveAudioBeat
                  ? 'border-[#42C98A]/60 bg-[#42C98A]/12 text-[#42C98A]'
                  : beatPanelOpen || beatActive
                    ? 'border-[#368BFF] bg-[#263C5B] text-[#E8F0FF]'
                    : 'border-[#343B48] bg-[#222630]/85 text-[#E8F0FF] hover:border-[#368BFF]/60'
              }`}
              title={
                isLiveAudioBeat
                  ? 'Stop local audio beat sync'
                  : 'Sync Kitsu ears, tail, and head to music/movies/match beats (zero AI)'
              }
            >
              {isLiveAudioBeat ? (
                <Radio className="h-3.5 w-3.5 text-[#42C98A] shrink-0" />
              ) : (
                <Music className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              )}
              <span>{isLiveAudioBeat ? 'Stop Beat' : 'Beat Sync'}</span>
            </button>
          )}

          {onRequestScreenAssist && (
            <button
              type="button"
              onClick={() => {
                setBeatPanelOpen(false);
                setScreenPanelOpen((v) => !v);
              }}
              disabled={isScreenAssisting}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                screenPanelOpen || isScreenAssisting
                  ? 'border-[#368BFF] bg-[#263C5B] text-[#E8F0FF]'
                  : 'border-[#343B48] bg-[#222630]/85 text-[#E8F0FF] hover:border-[#368BFF]/60'
              }`}
              title="Let Kitsu see your screen and help (Ctrl+Shift+K)"
            >
              <Monitor className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>{isScreenAssisting ? 'Reading...' : 'Screen Help'}</span>
            </button>
          )}

          {isLiveVoiceActive && onToggleLiveMute && (
            <button
              type="button"
              onClick={onToggleLiveMute}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isMicMuted
                  ? 'border-[#EAB308]/60 bg-[#222630]/90 text-[#EAB308]'
                  : 'border-[#343B48] bg-[#222630]/85 text-[#E8F0FF] hover:border-[#368BFF]/60'
              }`}
              title={isMicMuted ? 'Unmute live microphone' : 'Mute live microphone'}
            >
              {isMicMuted ? <MicOff className="h-3.5 w-3.5 shrink-0" /> : <Mic className="h-3.5 w-3.5 text-[#42C98A] shrink-0" />}
              <span>{isMicMuted ? 'Unmute' : 'Mute'}</span>
            </button>
          )}

          {onToggleLiveVoice && (
            <button
              type="button"
              onClick={onToggleLiveVoice}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isLiveVoiceActive
                  ? 'border-[#F06D78]/60 bg-[#F06D78]/15 text-[#F06D78]'
                  : 'border-[#368BFF]/60 bg-[#223552]/90 text-[#E8F0FF] hover:bg-[#2A4266]'
              }`}
              title={isLiveVoiceActive ? 'End live voice conversation' : 'Start continuous live voice conversation'}
            >
              {isLiveVoiceActive ? (
                <PhoneOff className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <PhoneCall className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              )}
              <span>{isLiveVoiceActive ? 'End Live' : 'Live Voice'}</span>
            </button>
          )}

          {!isLiveVoiceActive && (
            <button
              type="button"
              onClick={onSpeakBubble}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#222630]/85 px-2.5 py-1.5 text-xs text-[#929DAD] hover:text-[#E8F0FF] hover:border-[#368BFF]/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Hear Kitsu speak"
            >
              <Volume2 className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>Listen</span>
            </button>
          )}

          {/* Compact Screen Help Popover */}
          {screenPanelOpen && (
            <div className="absolute right-0 top-full mt-2 w-[min(18rem,calc(100vw-2.5rem))] sm:w-72 rounded-xl border border-[#343B48] bg-[#161A22] p-3 shadow-xl text-left z-30">
              <div className="flex items-center justify-between pb-2 border-b border-[#2C3340]">
                <span className="text-xs font-semibold text-[#E8F0FF]">Screen-Aware Help</span>
                <button
                  type="button"
                  onClick={() => setScreenPanelOpen(false)}
                  className="text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => triggerScreenMode('explain')}
                  className="rounded-lg border border-[#368BFF]/50 bg-[#223552] px-2 py-1.5 text-[11px] font-medium text-[#E8F0FF] hover:bg-[#2A4266] cursor-pointer"
                >
                  Explain
                </button>
                <button
                  type="button"
                  onClick={() => triggerScreenMode('fix_error')}
                  className="rounded-lg border border-[#343B48] bg-[#222630] px-2 py-1.5 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF]/50 cursor-pointer"
                >
                  Fix Error
                </button>
                <button
                  type="button"
                  onClick={() => triggerScreenMode('translate')}
                  className="rounded-lg border border-[#343B48] bg-[#222630] px-2 py-1.5 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF]/50 cursor-pointer"
                >
                  Translate
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  triggerScreenMode(screenQuestion.trim() ? 'custom' : 'explain');
                }}
                className="mt-2 flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={screenQuestion}
                  onChange={(e) => setScreenQuestion(e.target.value)}
                  placeholder="Optional question..."
                  className="min-w-0 flex-1 rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-1.5 text-xs text-[#E8F0FF] placeholder:text-[#929DAD]/60 focus:border-[#368BFF] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#368BFF] px-2.5 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer shrink-0"
                >
                  Ask
                </button>
              </form>
            </div>
          )}

          {/* Compact Beat Sync Audio Source Popover (Browser mode or error recovery) */}
          {(beatPanelOpen || Boolean(audioBeatError)) && !isLiveAudioBeat && onStartAudioBeatSync && (
            <div className="absolute right-0 top-full mt-2 w-[min(18rem,calc(100vw-2.5rem))] sm:w-72 rounded-xl border border-[#343B48] bg-[#161A22] p-3 shadow-xl text-left z-30">
              <div className="flex items-center justify-between pb-2 border-b border-[#2C3340]">
                <span className="text-xs font-semibold text-[#E8F0FF]">Audio-Beat &amp; Vibe Sync</span>
                <button
                  type="button"
                  onClick={() => {
                    setBeatPanelOpen(false);
                    onClearAudioBeatError?.();
                  }}
                  className="text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-[#929DAD]">
                কোনো AI ছাড়াই ৩-ব্যান্ড FFT বিট ডিটেকশন—কোনো অডিও সেভ বা আপলোড হয় না।
              </p>
              {onUpdateBeatStyle && (
                <div className="mt-2 grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'lofi', label: 'Lo-Fi' },
                      { id: 'edm', label: 'EDM' },
                      { id: 'acoustic', label: 'Acoustic' },
                    ] as Array<{ id: BeatStylePreset; label: string }>
                  ).map((item) => {
                    const active = (preferences.beat_style ?? 'auto') === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onUpdateBeatStyle(item.id)}
                        className={`rounded-md border px-1.5 py-1 text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                            : 'border-[#2C3340] bg-[#1D222B] text-[#929DAD] hover:text-[#E8F0FF]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              )}
              {audioBeatError && (
                <p className="mt-2 rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-2.5 py-1.5 text-[11px] leading-snug text-[#F06D78]">
                  {audioBeatError}
                </p>
              )}
              <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setBeatPanelOpen(false);
                    onClearAudioBeatError?.();
                    onStartAudioBeatSync('system');
                  }}
                  className="rounded-lg border border-[#368BFF]/50 bg-[#223552] px-2.5 py-1.5 text-[11px] font-medium text-[#E8F0FF] hover:bg-[#2A4266] cursor-pointer whitespace-nowrap"
                >
                  System / Tab Audio
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBeatPanelOpen(false);
                    onClearAudioBeatError?.();
                    onStartAudioBeatSync('mic');
                  }}
                  className="rounded-lg border border-[#343B48] bg-[#222630] px-2.5 py-1.5 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF]/60 cursor-pointer whitespace-nowrap"
                >
                  Room Mic
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Center Focus: Dynamic Speech Bubble + Animated Kitsu Character */}
      <motion.div
        className="relative z-10 my-auto flex flex-col items-center justify-center py-4 text-center"
        animate={{
          x: roomOffsetX,
          y: roomOffsetY,
          scale: roomScale,
        }}
        transition={{
          x: { duration: 1.9, ease: 'easeInOut' },
          y: { duration: 1.6, ease: 'easeInOut' },
          scale: { duration: 0.65, ease: 'easeOut' },
        }}
      >
        <motion.div
          key={
            pendingGameInvite
              ? pendingGameInvite.id
              : activeProactiveBubble
                ? activeProactiveBubble.id
                : activeScreenBubble
                  ? `screen-${activeScreenBubble.answer.slice(0, 24)}`
                  : speechText
          }
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className={`relative mb-4 max-w-md rounded-xl border bg-[#222630]/95 px-4 py-2.5 shadow-sm ${
            pendingGameInvite || activeProactiveBubble || activeScreenBubble
              ? 'border-[#368BFF]/70'
              : 'border-[#343B48]'
          }`}
        >
          <p className="text-sm leading-relaxed text-[#E8F0FF] max-h-36 overflow-y-auto">
            {activeBubbleText}
          </p>

          {pendingGameInvite && onAcceptGameInvite && onRejectGameInvite && (
            <div className="mt-2.5 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={onAcceptGameInvite}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Gamepad2 className="h-3.5 w-3.5" />
                <span>খেলি! (Play)</span>
              </button>
              <button
                type="button"
                onClick={onRejectGameInvite}
                className="inline-flex items-center rounded-lg border border-[#343B48] bg-[#191D25] px-3 py-1.5 text-xs font-medium text-[#929DAD] hover:text-[#E8F0FF] transition-colors cursor-pointer whitespace-nowrap"
              >
                এখন না
              </button>
            </div>
          )}

          {activeScreenBubble && (
            <div className="mt-2.5 flex items-center justify-center gap-2">
              {activeScreenBubble.ok && onContinueScreenInChat && (
                <button
                  type="button"
                  onClick={() => onContinueScreenInChat(activeScreenBubble.answer)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>Continue in Chat</span>
                </button>
              )}
              {onDismissScreenAssist && (
                <button
                  type="button"
                  onClick={onDismissScreenAssist}
                  className="inline-flex items-center rounded-lg border border-[#343B48] bg-[#191D25] px-3 py-1.5 text-xs font-medium text-[#929DAD] hover:text-[#E8F0FF] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Close
                </button>
              )}
            </div>
          )}

          {activeProactiveBubble && onProactiveAction && (
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
              {activeProactiveBubble.actions.map((act, idx) => (
                <button
                  key={`${activeProactiveBubble.id}-${idx}`}
                  type="button"
                  onClick={() => onProactiveAction(act)}
                  className={`inline-flex items-center rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    act.kind === 'dismiss'
                      ? 'border border-[#343B48] bg-[#191D25] text-[#929DAD] hover:text-[#E8F0FF]'
                      : 'bg-[#368BFF] font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF]'
                  }`}
                >
                  {act.label}
                </button>
              ))}
              {onDismissProactive && !activeProactiveBubble.actions.some((a) => a.kind === 'dismiss') && (
                <button
                  type="button"
                  onClick={onDismissProactive}
                  className="inline-flex items-center rounded-lg border border-[#343B48] bg-[#191D25] px-2.5 py-1.5 text-xs text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                >
                  Close
                </button>
              )}
            </div>
          )}

          <span
            className="absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-b border-r border-[#343B48] bg-[#222630]"
            aria-hidden="true"
          />
        </motion.div>

        <KitsuCharacter
          emotion={emotion}
          preferences={preferences}
          isSpeaking={isSpeaking}
          isListening={isListening}
          isInterrupted={isInterrupted}
          mouthLevel={mouthLevel}
          sizePx={216}
          gazeOffset={gazeOffset}
          autonomousActivity={autonomousActivity}
          activityFacing={activityFacing}
          gameReaction={gameReaction}
          audioBeat={beatActive ? audioBeat : null}
          particleBurst={particleBurst}
          particleBurstKey={particleBurstKey}
          bondLevel={bondLevel}
          moodKind={moodKind}
          aiActivityState={aiActivityState}
          onInteractZone={onInteractZone ? (zone) => onInteractZone(zone) : undefined}
          onPetZone={onPetZone}
          onInteractClick={onInteractZone ? undefined : onInteractKitsu}
        />
      </motion.div>

      {/* Subtle Bottom Hint */}
      <div className="relative z-10 text-center text-xs text-[#929DAD]">
        {isLiveVoiceActive
          ? 'Hands-free voice session active · Speak naturally or interrupt Kitsu anytime'
          : 'Tap or pet Kitsu’s head, cheeks, or paws · Use Screen Help or Live Voice above'}
      </div>
    </section>
  );
}
