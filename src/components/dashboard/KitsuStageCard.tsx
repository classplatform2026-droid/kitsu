import { useState } from 'react';
import { motion } from 'motion/react';
import { Gamepad2, Mic, MicOff, PhoneCall, PhoneOff, Sparkles, Volume2 } from 'lucide-react';
import type { AutonomousActivityId } from '../../services/activity/autonomousActivityScheduler';
import type { GameInvitation, GameReactionState } from '../../services/games/gameTypes';
import type { LiveVoiceState } from '../../services/voice/liveVoiceClient';
import type { CharacterPreferences, KitsuEmotion } from '../../types/kitsu';
import { KitsuCharacter } from '../character/KitsuCharacter';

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
  onAcceptGameInvite?: () => void;
  onRejectGameInvite?: () => void;
  onInteractKitsu: () => void;
  onSpeakBubble: () => void;
  onToggleLiveVoice?: () => void;
  onToggleLiveMute?: () => void;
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
  onAcceptGameInvite,
  onRejectGameInvite,
  onInteractKitsu,
  onSpeakBubble,
  onToggleLiveVoice,
  onToggleLiveMute,
}: KitsuStageCardProps) {
  const [gazeOffset, setGazeOffset] = useState({ x: 0, y: 0 });
  const [imgFailed, setImgFailed] = useState(false);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    setGazeOffset({
      x: Math.max(-1, Math.min(1, nx)),
      y: Math.max(-1, Math.min(1, ny)),
    });
  };

  const stageSubtitle = isLiveVoiceActive
    ? isMicMuted
      ? 'Mic Muted'
      : LIVE_STAGE_LABELS[liveVoiceState] || 'Live Active'
    : autonomousActivity !== 'idle' && activityLabel
      ? activityLabel
      : 'Kitsu Companion';

  // Clamp room wandering to stay safely inside small mobile viewports too
  const roomOffsetX = autonomousActivity === 'walk_room' ? Math.round(walkX * 0.72) : 0;
  const roomOffsetY = autonomousActivity === 'walk_room' ? walkY : 0;
  const roomScale = autonomousActivity === 'seek_attention' ? approachScale : 1;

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

      {/* Top Row: Emotion + Live Voice Controls */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-xs text-[#E8F0FF] min-w-0">
          <Sparkles className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
          <span className="font-medium shrink-0">{EMOTION_LABELS[emotion]}</span>
          <span className="text-[#929DAD] shrink-0" aria-hidden="true">·</span>
          <span
            className={`truncate ${
              isLiveVoiceActive
                ? 'font-medium text-[#42C98A]'
                : autonomousActivity !== 'idle'
                  ? 'text-[#E8F0FF]/90'
                  : 'text-[#929DAD]'
            }`}
          >
            {stageSubtitle}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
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
          key={pendingGameInvite ? pendingGameInvite.id : speechText}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className={`relative mb-4 max-w-md rounded-xl border bg-[#222630]/95 px-4 py-2.5 shadow-sm ${
            pendingGameInvite ? 'border-[#368BFF]/70' : 'border-[#343B48]'
          }`}
        >
          <p className="text-sm leading-relaxed text-[#E8F0FF]">
            {pendingGameInvite ? pendingGameInvite.message : speechText}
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
          onInteractClick={onInteractKitsu}
        />
      </motion.div>

      {/* Subtle Bottom Hint */}
      <div className="relative z-10 text-center text-xs text-[#929DAD]">
        {isLiveVoiceActive
          ? 'Hands-free voice session active · Speak naturally or interrupt Kitsu anytime'
          : 'Click Kitsu to interact or start Live Voice above'}
      </div>
    </section>
  );
}
