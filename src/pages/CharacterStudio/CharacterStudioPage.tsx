import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Volume2 } from 'lucide-react';
import { KitsuCharacter } from '../../components/character/KitsuCharacter';
import type { IdleMicroAction } from '../../components/character/KitsuTail';
import type {
  ActiveMiniActivityId,
  AutonomousActivityId,
} from '../../services/activity/autonomousActivityScheduler';
import { useKitsu } from '../../store/KitsuContext';
import type { KitsuEmotion } from '../../types/kitsu';

const EMOTIONS: Array<{ id: KitsuEmotion; label: string }> = [
  { id: 'neutral', label: 'Neutral' },
  { id: 'happy', label: 'Happy' },
  { id: 'excited', label: 'Excited' },
  { id: 'caring', label: 'Caring' },
  { id: 'thinking', label: 'Thinking' },
  { id: 'shy', label: 'Shy' },
  { id: 'surprised', label: 'Surprised' },
  { id: 'sleepy', label: 'Sleepy' },
  { id: 'sad', label: 'Sad' },
  { id: 'angry', label: 'Angry' },
];

const GESTURES: Array<{ id: Exclude<IdleMicroAction, 'none'>; label: string }> = [
  { id: 'ear_perk', label: 'Ear Twitch' },
  { id: 'head_curious', label: 'Head Tilt' },
  { id: 'happy_wag', label: 'Happy Wag' },
  { id: 'stretch', label: 'Stretch' },
];

const ACTIVITIES: Array<{
  id: ActiveMiniActivityId;
  label: string;
  emotion: KitsuEmotion;
}> = [
  { id: 'nap', label: 'Nap', emotion: 'sleepy' },
  { id: 'walk_room', label: 'Walk', emotion: 'happy' },
  { id: 'play_tails', label: 'Tail Play', emotion: 'excited' },
  { id: 'sit_relax', label: 'Relax', emotion: 'neutral' },
  { id: 'read_book', label: 'Read', emotion: 'thinking' },
  { id: 'play_magic_orb', label: 'Magic Orb', emotion: 'excited' },
  { id: 'stretch_yawn', label: 'Yawn', emotion: 'sleepy' },
  { id: 'seek_attention', label: 'Attention', emotion: 'caring' },
];

const MOTION_CHANNELS: Array<{
  key:
    | 'idle_breathing'
    | 'gentle_floating'
    | 'blinking'
    | 'tail_wagging'
    | 'ear_movement'
    | 'head_tilting';
  label: string;
}> = [
  { key: 'idle_breathing', label: 'Breathing' },
  { key: 'gentle_floating', label: 'Floating' },
  { key: 'blinking', label: 'Blinking' },
  { key: 'tail_wagging', label: 'Tail Wag' },
  { key: 'ear_movement', label: 'Ears' },
  { key: 'head_tilting', label: 'Head Tilt' },
];

export function CharacterStudioPage() {
  const {
    emotion,
    setEmotion,
    isSpeaking,
    setIsSpeaking,
    mouthLevel,
    characterPrefs,
    updateCharacterPrefs,
    autonomousEnabled,
    setAutonomousEnabled,
    triggerAutonomousActivityPreview,
  } = useKitsu();

  const [studioAction, setStudioAction] = useState<IdleMicroAction>('none');
  const [previewActivity, setPreviewActivity] = useState<AutonomousActivityId>('idle');
  const actionTimerRef = useRef<number | null>(null);
  const activityTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (actionTimerRef.current) window.clearTimeout(actionTimerRef.current);
      if (activityTimerRef.current) window.clearTimeout(activityTimerRef.current);
    };
  }, []);

  const triggerSpecialAction = (action: Exclude<IdleMicroAction, 'none'>) => {
    if (actionTimerRef.current) window.clearTimeout(actionTimerRef.current);
    setPreviewActivity('idle');
    setStudioAction(action);
    actionTimerRef.current = window.setTimeout(() => setStudioAction('none'), 2400);
  };

  const triggerActivityPreview = (item: { id: ActiveMiniActivityId; emotion: KitsuEmotion }) => {
    if (activityTimerRef.current) window.clearTimeout(activityTimerRef.current);
    setStudioAction('none');
    setPreviewActivity(item.id);
    setEmotion(item.emotion, { durationMs: 4200 });
    triggerAutonomousActivityPreview(item.id);
    activityTimerRef.current = window.setTimeout(() => setPreviewActivity('idle'), 4500);
  };

  const resetDefaults = () => {
    setStudioAction('none');
    setPreviewActivity('idle');
    setEmotion('neutral', { persistent: true });
    setAutonomousEnabled(true);
    void updateCharacterPrefs({
      character_size: 1.0,
      floating_size: 180,
      animation_speed: 1.0,
      idle_breathing: 1,
      gentle_floating: 1,
      blinking: 1,
      tail_wagging: 1,
      ear_movement: 1,
      head_tilting: 1,
    });
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      {/* Stage */}
      <div className="lg:col-span-5 lg:sticky lg:top-4 flex flex-col justify-between rounded-xl border border-[#2C3340] bg-[#161A22] p-5">
        <div className="flex min-h-[280px] items-center justify-center py-4">
          <KitsuCharacter
            emotion={emotion}
            preferences={characterPrefs}
            isSpeaking={isSpeaking}
            mouthLevel={mouthLevel}
            externalAction={studioAction}
            autonomousActivity={previewActivity}
            onInteractClick={() => setEmotion('excited', { persistent: true })}
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[#2C3340] pt-4">
          <button
            type="button"
            onClick={() => setIsSpeaking(!isSpeaking)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isSpeaking
                ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                : 'border-[#2C3340] bg-[#1D222B] text-[#8F9BAD] hover:text-[#E8F0FF]'
            }`}
          >
            <Volume2 className="h-3.5 w-3.5" />
            <span>{isSpeaking ? 'Stop Mouth' : 'Test Mouth'}</span>
          </button>

          <button
            type="button"
            onClick={resetDefaults}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-1.5 text-xs font-medium text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="lg:col-span-7 rounded-xl border border-[#2C3340] bg-[#1D222B] divide-y divide-[#2C3340]">
        {/* Expression */}
        <section className="p-5 space-y-3">
          <h2 className="text-xs font-semibold text-[#E8F0FF]">Expression</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {EMOTIONS.map((item) => {
              const active = emotion === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setPreviewActivity('idle');
                    setEmotion(item.id, { persistent: true });
                  }}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                      : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Actions & Idle */}
        <section className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xs font-semibold text-[#E8F0FF]">Pose &amp; Idle</h2>
            <button
              type="button"
              onClick={() => setAutonomousEnabled(!autonomousEnabled)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                autonomousEnabled
                  ? 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                  : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              {autonomousEnabled ? 'Auto Idle: On' : 'Auto Idle: Off'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {GESTURES.map((action) => {
              const active = studioAction === action.id;
              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => triggerSpecialAction(action.id)}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                      : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                  }`}
                >
                  {action.label}
                </button>
              );
            })}
            {ACTIVITIES.map((item) => {
              const active = previewActivity === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => triggerActivityPreview(item)}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                      : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Scale & Motion */}
        <section className="p-5 space-y-4">
          <h2 className="text-xs font-semibold text-[#E8F0FF]">Size &amp; Motion</h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-[#8F9BAD]">Stage Scale</span>
                <span className="font-mono text-[#E8F0FF] tabular-nums">
                  {characterPrefs.character_size.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min="0.7"
                max="1.4"
                step="0.05"
                value={characterPrefs.character_size}
                onChange={(e) =>
                  void updateCharacterPrefs({ character_size: Number(e.target.value) })
                }
                className="w-full accent-[#368BFF]"
              />
            </div>

            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-[#8F9BAD]">Floating Size</span>
                <span className="font-mono text-[#E8F0FF] tabular-nums">
                  {characterPrefs.floating_size}px
                </span>
              </div>
              <input
                type="range"
                min="80"
                max="340"
                step="5"
                value={characterPrefs.floating_size}
                onChange={(e) =>
                  void updateCharacterPrefs({ floating_size: Number(e.target.value) })
                }
                className="w-full accent-[#368BFF]"
              />
            </div>

            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-[#8F9BAD]">Speed</span>
                <span className="font-mono text-[#E8F0FF] tabular-nums">
                  {characterPrefs.animation_speed.toFixed(1)}x
                </span>
              </div>
              <input
                type="range"
                min="0.5"
                max="2.0"
                step="0.1"
                value={characterPrefs.animation_speed}
                onChange={(e) =>
                  void updateCharacterPrefs({ animation_speed: Number(e.target.value) })
                }
                className="w-full accent-[#368BFF]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 pt-1">
            {MOTION_CHANNELS.map((item) => {
              const enabled = characterPrefs[item.key] === 1;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() =>
                    void updateCharacterPrefs({ [item.key]: enabled ? 0 : 1 })
                  }
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs transition-colors cursor-pointer ${
                    enabled
                      ? 'border-[#368BFF]/50 bg-[#223552]/50 text-[#E8F0FF]'
                      : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                  }`}
                >
                  <span className="font-medium truncate">{item.label}</span>
                  <span className={enabled ? 'text-[#42C98A]' : 'text-[#8F9BAD]'}>
                    {enabled ? 'On' : 'Off'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
