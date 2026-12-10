import { useState } from 'react';
import { motion } from 'motion/react';
import { Sparkles, Volume2 } from 'lucide-react';
import type { CharacterPreferences, KitsuEmotion } from '../../types/kitsu';
import { KitsuCharacter } from '../character/KitsuCharacter';

interface KitsuStageCardProps {
  emotion: KitsuEmotion;
  preferences: CharacterPreferences;
  isSpeaking: boolean;
  mouthLevel: number;
  speechText: string;
  onInteractKitsu: () => void;
  onSpeakBubble: () => void;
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

export function KitsuStageCard({
  emotion,
  preferences,
  isSpeaking,
  mouthLevel,
  speechText,
  onInteractKitsu,
  onSpeakBubble,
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

  return (
    <section
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setGazeOffset({ x: 0, y: 0 })}
      className="relative flex min-h-[420px] lg:min-h-[470px] flex-col justify-between overflow-hidden rounded-xl border border-[#343B48] bg-[#222630] p-5 md:p-6"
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

      {/* Top Row: Small Emotion Indicator */}
      <div className="relative z-10 flex items-center justify-between gap-4">
        <div className="inline-flex items-center gap-2 text-xs text-[#E8F0FF]">
          <Sparkles className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
          <span className="font-medium">{EMOTION_LABELS[emotion]}</span>
          <span className="text-[#929DAD]" aria-hidden="true">·</span>
          <span className="text-[#929DAD]">Kitsu Companion</span>
        </div>

        <button
          type="button"
          onClick={onSpeakBubble}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#222630]/85 px-2.5 py-1.5 text-xs text-[#929DAD] hover:text-[#E8F0FF] hover:border-[#368BFF]/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          title="Hear Kitsu speak"
        >
          <Volume2 className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
          <span>Listen</span>
        </button>
      </div>

      {/* Center Focus: Dynamic Speech Bubble + Animated Kitsu Character */}
      <div className="relative z-10 my-auto flex flex-col items-center justify-center py-4 text-center">
        <motion.div
          key={speechText}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="relative mb-4 max-w-md rounded-xl border border-[#343B48] bg-[#222630]/95 px-4 py-2.5 shadow-sm"
        >
          <p className="text-sm leading-relaxed text-[#E8F0FF]">{speechText}</p>
          <span
            className="absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-b border-r border-[#343B48] bg-[#222630]"
            aria-hidden="true"
          />
        </motion.div>

        <KitsuCharacter
          emotion={emotion}
          preferences={preferences}
          isSpeaking={isSpeaking}
          mouthLevel={mouthLevel}
          sizePx={216}
          gazeOffset={gazeOffset}
          onInteractClick={onInteractKitsu}
        />
      </div>

      {/* Subtle Bottom Hint */}
      <div className="relative z-10 text-center text-xs text-[#929DAD]">
        Click Kitsu to interact or say hello below
      </div>
    </section>
  );
}
