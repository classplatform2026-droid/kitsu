import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Sparkles, Volume2 } from 'lucide-react';
import { KitsuCharacter } from '../../components/character/KitsuCharacter';
import type { IdleMicroAction } from '../../components/character/KitsuTail';
import type {
  ActiveMiniActivityId,
  AutonomousActivityId,
} from '../../services/activity/autonomousActivityScheduler';
import { useKitsu } from '../../store/KitsuContext';
import type { KitsuEmotion } from '../../types/kitsu';

const EMOTIONS: Array<{ id: KitsuEmotion; label: string; hint: string }> = [
  { id: 'neutral', label: 'Neutral', hint: 'Calm pose' },
  { id: 'happy', label: 'Happy', hint: 'Warm smile' },
  { id: 'excited', label: 'Excited', hint: 'Starry eyes' },
  { id: 'caring', label: 'Caring', hint: 'Gentle heart' },
  { id: 'thinking', label: 'Thinking', hint: 'Deep thought' },
  { id: 'shy', label: 'Shy', hint: 'Rosy blush' },
  { id: 'surprised', label: 'Surprised', hint: 'Wide-eyed' },
  { id: 'sleepy', label: 'Sleepy', hint: 'Cozy nap' },
  { id: 'sad', label: 'Sad', hint: 'Watery eyes' },
  { id: 'angry', label: 'Angry', hint: 'Puffy cheeks' },
];

const SPECIAL_ACTIONS: Array<{ id: Exclude<IdleMicroAction, 'none'>; label: string }> = [
  { id: 'ear_perk', label: 'Ear Twitch' },
  { id: 'head_curious', label: 'Curious Tilt' },
  { id: 'happy_wag', label: 'Happy Hop & Wag' },
  { id: 'stretch', label: 'Cozy Stretch' },
];

const MINI_ACTIVITIES: Array<{
  id: ActiveMiniActivityId;
  label: string;
  emotion: KitsuEmotion;
}> = [
  { id: 'nap', label: 'Little Nap', emotion: 'sleepy' },
  { id: 'walk_room', label: 'Walk Room', emotion: 'happy' },
  { id: 'play_tails', label: 'Fox Tail Play', emotion: 'excited' },
  { id: 'sit_relax', label: 'Sit & Look', emotion: 'neutral' },
  { id: 'read_book', label: 'Read Book', emotion: 'thinking' },
  { id: 'play_magic_orb', label: 'Magic Orb', emotion: 'excited' },
  { id: 'random_expression', label: 'Cute Moods', emotion: 'shy' },
  { id: 'stretch_yawn', label: 'Stretch & Yawn', emotion: 'sleepy' },
  { id: 'seek_attention', label: 'Seek Attention', emotion: 'caring' },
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
      if (actionTimerRef.current) {
        window.clearTimeout(actionTimerRef.current);
      }
      if (activityTimerRef.current) {
        window.clearTimeout(activityTimerRef.current);
      }
    };
  }, []);

  const triggerSpecialAction = (action: Exclude<IdleMicroAction, 'none'>) => {
    if (actionTimerRef.current) {
      window.clearTimeout(actionTimerRef.current);
    }
    setPreviewActivity('idle');
    setStudioAction(action);
    actionTimerRef.current = window.setTimeout(() => {
      setStudioAction('none');
    }, 2400);
  };

  const triggerActivityPreview = (item: {
    id: ActiveMiniActivityId;
    emotion: KitsuEmotion;
  }) => {
    if (activityTimerRef.current) {
      window.clearTimeout(activityTimerRef.current);
    }
    setStudioAction('none');
    setPreviewActivity(item.id);
    setEmotion(item.emotion, { durationMs: 4200 });
    triggerAutonomousActivityPreview(item.id);
    activityTimerRef.current = window.setTimeout(() => {
      setPreviewActivity('idle');
    }, 4500);
  };

  const togglePref = (
    key:
      | 'idle_breathing'
      | 'gentle_floating'
      | 'blinking'
      | 'tail_wagging'
      | 'ear_movement'
      | 'head_tilting'
  ) => {
    void updateCharacterPrefs({ [key]: characterPrefs[key] === 1 ? 0 : 1 });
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
    <div className="mx-auto max-w-6xl grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Live SVG Preview Stage */}
      <div className="lg:col-span-5 flex flex-col items-center justify-between rounded-xl border border-[#2C3340] bg-[#1D222B] p-6">
        <div className="w-full flex flex-wrap items-center justify-between gap-2 border-b border-[#2C3340] pb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
              Live Character Stage
            </h2>
            <p className="text-xs text-[#8F9BAD]">100% programmatic SVG + Framer Motion</p>
          </div>
          <button
            type="button"
            onClick={resetDefaults}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        </div>

        <div className="my-8 flex min-h-[280px] items-center justify-center">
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

        <div className="w-full flex flex-wrap items-center justify-between gap-2 border-t border-[#2C3340] pt-4">
          <div className="text-xs text-[#8F9BAD]">
            Active Emotion: <span className="font-semibold text-[#E8F0FF]">{emotion}</span>
          </div>
          <button
            type="button"
            onClick={() => setIsSpeaking(!isSpeaking)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
              isSpeaking
                ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
            }`}
          >
            <Volume2 className="h-3.5 w-3.5" />
            <span>{isSpeaking ? 'Stop Mouth Sync' : 'Test Speaking Mouth'}</span>
          </button>
        </div>
      </div>

      {/* Controls Column */}
      <div className="lg:col-span-7 space-y-5">
        {/* Emotion Testing */}
        <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Emotion Testing
          </h3>
          <p className="mt-0.5 text-xs text-[#8F9BAD]">
            Select any expression to lock it on stage and verify Kitsu&apos;s facial and ear rigging.
          </p>

          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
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
                  className={`rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                      : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                  }`}
                >
                  <div className="text-xs font-semibold">{item.label}</div>
                  <div className="mt-0.5 text-[10px] opacity-80">{item.hint}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Autonomous Mini Activities Preview */}
        <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                Autonomous Mini Activities
              </h3>
              <p className="mt-0.5 text-xs text-[#8F9BAD]">
                Preview Kitsu&apos;s local idle behaviors and props (uses zero AI requests).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAutonomousEnabled(!autonomousEnabled)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                autonomousEnabled
                  ? 'border-[#42C98A]/60 bg-[#42C98A]/10 text-[#42C98A]'
                  : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD]'
              }`}
            >
              {autonomousEnabled ? 'Autonomous Life: Enabled' : 'Autonomous Life: Paused'}
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {MINI_ACTIVITIES.map((item) => {
              const active = previewActivity === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => triggerActivityPreview(item)}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
        </div>

        {/* Play Special Animations */}
        <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#368BFF]" />
            <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
              Play Special Animations
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-[#8F9BAD]">
            Trigger spontaneous idle choreography on demand (plays automatically when Kitsu is calm).
          </p>

          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {SPECIAL_ACTIONS.map((action) => {
              const active = studioAction === action.id;
              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => triggerSpecialAction(action.id)}
                  className={`rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                      : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                  }`}
                >
                  {action.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Size & Speed Sliders */}
        <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-4">
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Scale &amp; Animation Pacing
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-[#8F9BAD]">Studio Scale</span>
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
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-[#8F9BAD]">Floating Size</span>
                <span className="font-mono text-[#E8F0FF] tabular-nums">
                  {characterPrefs.floating_size}px
                </span>
              </div>
              <input
                type="range"
                min="110"
                max="280"
                step="10"
                value={characterPrefs.floating_size}
                onChange={(e) =>
                  void updateCharacterPrefs({ floating_size: Number(e.target.value) })
                }
                className="w-full accent-[#368BFF]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-[#8F9BAD]">Animation Speed</span>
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
        </div>

        {/* Individual Animation Toggles */}
        <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Animation Channels
          </h3>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              { key: 'idle_breathing', label: 'Idle Breathing' },
              { key: 'gentle_floating', label: 'Gentle Floating' },
              { key: 'blinking', label: 'Natural Blinking' },
              { key: 'tail_wagging', label: 'Tail Wagging' },
              { key: 'ear_movement', label: 'Ear Movement' },
              { key: 'head_tilting', label: 'Head Tilting' },
            ].map((item) => {
              const k = item.key as
                | 'idle_breathing'
                | 'gentle_floating'
                | 'blinking'
                | 'tail_wagging'
                | 'ear_movement'
                | 'head_tilting';
              const enabled = characterPrefs[k] === 1;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => togglePref(k)}
                  className="flex items-center justify-between rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-3 text-xs cursor-pointer hover:bg-[#252B37]/60"
                >
                  <span className="font-medium text-[#E8F0FF]">{item.label}</span>
                  <span className={enabled ? 'text-[#42C98A] font-medium' : 'text-[#8F9BAD]'}>
                    {enabled ? 'Enabled' : 'Disabled'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
