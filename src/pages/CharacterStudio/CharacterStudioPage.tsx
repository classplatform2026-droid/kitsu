import { useEffect, useRef, useState } from 'react';
import {
  CloudRain,
  Coffee,
  Heart,
  Music,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  KitsuCharacter,
  type AiActivityVisualState,
  type KitsuParticleBurst,
} from '../../components/character/KitsuCharacter';
import type { IdleMicroAction } from '../../components/character/KitsuTail';
import type {
  ActiveMiniActivityId,
  AutonomousActivityId,
} from '../../services/activity/autonomousActivityScheduler';
import {
  stepAmbientContextVibe,
  type AudioBeatTelemetry,
} from '../../services/companion/audioBeatEngine';
import {
  KITSU_ACCESSORIES,
  KITSU_PALETTES,
} from '../../services/companion/characterTheme';
import { useKitsu } from '../../store/KitsuContext';
import type { BeatStylePreset, KitsuEmotion, KitsuFurVariant } from '../../types/kitsu';

const BEAT_STYLES: Array<{ id: BeatStylePreset; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'edm', label: 'EDM' },
  { id: 'acoustic', label: 'Acoustic' },
  { id: 'cinema', label: 'Cinema' },
  { id: 'match', label: 'Match' },
];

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
    | 'head_tilting'
    | 'window_sitting_enabled'
    | 'cursor_play_enabled'
    | 'audio_vibe_sync_enabled';
  label: string;
}> = [
  { key: 'idle_breathing', label: 'Breathing' },
  { key: 'gentle_floating', label: 'Floating' },
  { key: 'blinking', label: 'Blinking' },
  { key: 'tail_wagging', label: 'Tail Wag' },
  { key: 'ear_movement', label: 'Ears' },
  { key: 'head_tilting', label: 'Head Tilt' },
  { key: 'window_sitting_enabled', label: 'Window Sit' },
  { key: 'cursor_play_enabled', label: 'Cursor Play' },
  { key: 'audio_vibe_sync_enabled', label: 'Beat Vibe' },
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
    companionMood,
    kitsuLore,
    companionContext,
    recordMoodInteraction,
    updateKitsuLore,
    audioBeatState,
  } = useKitsu();

  const [studioAction, setStudioAction] = useState<IdleMicroAction>('none');
  const [previewActivity, setPreviewActivity] = useState<AutonomousActivityId>('idle');
  const [previewPerched, setPreviewPerched] = useState(false);
  const [previewBeatActive, setPreviewBeatActive] = useState(false);
  const [previewBeat, setPreviewBeat] = useState<AudioBeatTelemetry | null>(null);
  const [stageBubble, setStageBubble] = useState<string | null>(null);
  const [stageBurst, setStageBurst] = useState<KitsuParticleBurst>('none');
  const [stageBurstKey, setStageBurstKey] = useState(0);
  const [previewIntensity, setPreviewIntensity] = useState(0.82);
  const [previewAiState, setPreviewAiState] = useState<AiActivityVisualState>('idle');
  const [customPrefInput, setCustomPrefInput] = useState('');
  const actionTimerRef = useRef<number | null>(null);
  const activityTimerRef = useRef<number | null>(null);
  const bubbleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!previewBeatActive) {
      setPreviewBeat(null);
      return;
    }
    const stylePreset = characterPrefs.beat_style ?? 'auto';
    const sensitivity = characterPrefs.beat_sensitivity ?? 1.0;
    const previewBpm =
      stylePreset === 'edm'
        ? 126
        : stylePreset === 'lofi'
          ? 82
          : stylePreset === 'acoustic'
            ? 96
            : stylePreset === 'cinema'
              ? 76
              : stylePreset === 'match'
                ? 124
                : 108;
    const tick = () => {
      const sample = stepAmbientContextVibe('music', Date.now(), {
        sensitivity,
        stylePreset,
      });
      setPreviewBeat({ ...sample, bpm: previewBpm });
    };
    tick();
    const timer = window.setInterval(tick, 65);
    return () => {
      window.clearInterval(timer);
    };
  }, [previewBeatActive, characterPrefs.beat_sensitivity, characterPrefs.beat_style]);

  useEffect(() => {
    return () => {
      if (actionTimerRef.current) window.clearTimeout(actionTimerRef.current);
      if (activityTimerRef.current) window.clearTimeout(activityTimerRef.current);
      if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    };
  }, []);

  const showStageFeedback = (text: string, burst: KitsuParticleBurst = 'hearts') => {
    if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    setStageBubble(text);
    setStageBurst(burst);
    setStageBurstKey((k) => k + 1);
    bubbleTimerRef.current = window.setTimeout(() => {
      setStageBubble(null);
      setStageBurst('none');
    }, 3600);
  };

  const triggerMoodAction = async (
    type: 'praise' | 'pet' | 'cheer' | 'tea_offer' | 'poke',
    intensity?: number
  ) => {
    const res = await recordMoodInteraction(type, intensity ? { intensity } : undefined);
    if (res?.reaction) {
      showStageFeedback(res.reaction.bubbleText, res.reaction.burst);
    }
  };

  const handleAddCustomLore = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = customPrefInput.trim();
    if (!clean) return;
    setCustomPrefInput('');
    await updateKitsuLore({
      addPreference: {
        label: clean,
        category: 'favorite',
        note: clean,
      },
    });
    showStageFeedback(`নতুন পছন্দ মনে রাখলাম: "${clean}"~`, 'sparkles');
  };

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
    setPreviewPerched(false);
    setPreviewBeatActive(false);
    setPreviewIntensity(0.82);
    setPreviewAiState('idle');
    setEmotion('neutral', { persistent: true });
    setAutonomousEnabled(true);
    void updateCharacterPrefs({
      character_size: 1.0,
      floating_size: 180,
      animation_speed: 1.0,
      fur_variant: 'classic_fox',
      accessory: 'none',
      idle_breathing: 1,
      gentle_floating: 1,
      blinking: 1,
      tail_wagging: 1,
      ear_movement: 1,
      head_tilting: 1,
      window_sitting_enabled: 1,
      cursor_play_enabled: 1,
      audio_vibe_sync_enabled: 1,
      beat_sensitivity: 1.0,
      beat_style: 'auto',
    });
  };

  const activeStudioBeat = previewBeat ?? (isSpeaking ? null : audioBeatState.active ? audioBeatState : null);
  const beatBtnBpm = activeStudioBeat?.bpm || 0;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      {/* Stage */}
      <div className="lg:col-span-5 lg:sticky lg:top-4 flex flex-col justify-between rounded-xl border border-[#2C3340] bg-[#161A22] p-5">
        <div className="relative flex min-h-[280px] items-center justify-center py-4">
          {stageBubble && (
            <div className="pointer-events-none absolute top-1 left-1/2 z-10 -translate-x-1/2 max-w-[260px] rounded-xl border border-[#368BFF]/55 bg-[#1D222B]/95 px-3 py-1.5 text-center text-xs font-medium text-[#E8F0FF] shadow-lg">
              {stageBubble}
            </div>
          )}
          <KitsuCharacter
            emotion={emotion}
            preferences={characterPrefs}
            isSpeaking={isSpeaking}
            mouthLevel={mouthLevel}
            externalAction={studioAction}
            autonomousActivity={previewActivity}
            isPerched={previewPerched}
            audioBeat={previewBeat ?? (isSpeaking ? null : audioBeatState)}
            particleBurst={stageBurst}
            particleBurstKey={stageBurstKey}
            bondLevel={companionMood?.bondLevel}
            moodKind={companionMood?.mood}
            emotionIntensity={previewIntensity}
            aiActivityState={previewAiState}
            onInteractClick={() => setEmotion('excited', { persistent: true })}
            onPetZone={() => void triggerMoodAction('pet')}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2C3340] pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsSpeaking(!isSpeaking)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isSpeaking
                  ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                  : 'border-[#2C3340] bg-[#1D222B] text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <Volume2 className="h-3.5 w-3.5 shrink-0" />
              <span>{isSpeaking ? 'Stop Mouth' : 'Test Mouth'}</span>
            </button>

            <button
              type="button"
              onClick={() => setPreviewPerched((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                previewPerched
                  ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                  : 'border-[#2C3340] bg-[#1D222B] text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <span>{previewPerched ? 'Stop Sit' : 'Window Sit'}</span>
            </button>

            <button
              type="button"
              onClick={() => setPreviewBeatActive((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                previewBeatActive
                  ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                  : 'border-[#2C3340] bg-[#1D222B] text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <Music className="h-3.5 w-3.5 shrink-0" />
              <span>
                {previewBeatActive
                  ? `Stop Beat · ${beatBtnBpm || 108} BPM`
                  : 'Test Beat'}
              </span>
            </button>
          </div>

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
        <section className="p-4 sm:p-5 space-y-3">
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

          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2 border-t border-[#2C3340]/70">
            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-[#8F9BAD]">Expression Intensity</span>
                <span className="font-mono text-[#E8F0FF] tabular-nums">
                  {Math.round(previewIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0.35"
                max="1.0"
                step="0.05"
                value={previewIntensity}
                onChange={(e) => setPreviewIntensity(Number(e.target.value))}
                className="w-full accent-[#368BFF]"
              />
            </div>

            <div>
              <div className="mb-1.5 text-xs text-[#8F9BAD]">AI State Choreography</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'idle', label: 'Idle' },
                    { id: 'thinking', label: 'Think' },
                    { id: 'tool_running', label: 'Tool' },
                    { id: 'awaiting_approval', label: 'Approve' },
                  ] as Array<{ id: AiActivityVisualState; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPreviewAiState(item.id)}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                      previewAiState === item.id
                        ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                        : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Coat & Accessories */}
        <section className="p-5 space-y-4">
          <div className="space-y-2.5">
            <h2 className="text-xs font-semibold text-[#E8F0FF]">Fur Coat &amp; Scarf Style</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(Object.keys(KITSU_PALETTES) as KitsuFurVariant[]).map((variantKey) => {
                const palette = KITSU_PALETTES[variantKey];
                const active = (characterPrefs.fur_variant ?? 'classic_fox') === variantKey;
                return (
                  <button
                    key={variantKey}
                    type="button"
                    onClick={() => void updateCharacterPrefs({ fur_variant: variantKey })}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                        : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                    }`}
                    title={palette.subtitle}
                  >
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-white/25 shrink-0"
                      style={{
                        background: `linear-gradient(135deg, ${palette.swatchHex} 55%, ${palette.scarfStops[0]} 55%)`,
                      }}
                    />
                    <span className="truncate">{palette.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5 border-t border-[#2C3340]/70 pt-3">
            <h2 className="text-xs font-semibold text-[#E8F0FF]">Accessories</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {KITSU_ACCESSORIES.map((item) => {
                const active = (characterPrefs.accessory ?? 'none') === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void updateCharacterPrefs({ accessory: item.id })}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                      active
                        ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                        : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                    }`}
                    title={item.hint}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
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
              const enabled = (characterPrefs[item.key] ?? 1) === 1;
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

        {/* Beat Sync & Reactivity */}
        <section className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-[#E8F0FF]">Beat Sync &amp; Reactivity</h2>
              <p className="mt-0.5 text-[11px] text-[#8F9BAD]">
                মিউজিক, মুভি বা ম্যাচের Kick, Snare ও Hi-Hat অনুযায়ী Kitsu-র ডান্স স্টাইল ও সেন্সিটিভিটি সেট করো।
              </p>
            </div>
            <span className="font-mono text-[11px] text-[#8F9BAD] tabular-nums">
              {activeStudioBeat
                ? activeStudioBeat.isSilent
                  ? 'Idle · Quiet'
                  : `${activeStudioBeat.dropActive ? 'DROP · ' : ''}${
                      activeStudioBeat.bpm > 0 ? `${activeStudioBeat.bpm} BPM` : 'Live'
                    }`
                : 'Inactive'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
            {BEAT_STYLES.map((styleItem) => {
              const active = (characterPrefs.beat_style ?? 'auto') === styleItem.id;
              return (
                <button
                  key={styleItem.id}
                  type="button"
                  onClick={() => void updateCharacterPrefs({ beat_style: styleItem.id })}
                  className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                      : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                  }`}
                >
                  {styleItem.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 items-center border-t border-[#2C3340]/70 pt-3">
            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-[#8F9BAD]">Beat Sensitivity</span>
                <span className="font-mono text-[#E8F0FF] tabular-nums">
                  {(characterPrefs.beat_sensitivity ?? 1.0).toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min="0.4"
                max="1.8"
                step="0.05"
                value={characterPrefs.beat_sensitivity ?? 1.0}
                onChange={(e) =>
                  void updateCharacterPrefs({ beat_sensitivity: Number(e.target.value) })
                }
                className="w-full accent-[#368BFF]"
              />
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] p-2.5">
              {(
                [
                  { label: 'Kick', value: activeStudioBeat?.bass ?? 0, color: '#368BFF' },
                  { label: 'Snare', value: activeStudioBeat?.mid ?? 0, color: '#42C98A' },
                  { label: 'Hi-Hat', value: activeStudioBeat?.high ?? 0, color: '#FBBF24' },
                ] as const
              ).map((band) => {
                const pct = Math.round(Math.max(0, Math.min(1, band.value)) * 100);
                return (
                  <div key={band.label} className="space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-[#8F9BAD]">{band.label}</span>
                      <span className="font-mono text-[#E8F0FF] tabular-nums">{pct}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#242B38]">
                      <div
                        className="h-full rounded-full transition-[width] duration-75"
                        style={{ width: `${pct}%`, backgroundColor: band.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Bond, Mood Memory & Personal Lore */}
        <section className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-[#E8F0FF]">
                Bond, Mood Memory &amp; Personality
              </h2>
              <p className="mt-0.5 text-[11px] text-[#8F9BAD]">
                কথা বলা, প্রশংসা বা আদরে বন্ড বাড়ে; অনেকক্ষণ দূরে থাকলে মিষ্টি অভিমান করে।
              </p>
            </div>
            {companionMood && (
              <span
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                  companionMood.isAngry
                    ? 'border-[#F06D78]/50 bg-[#F06D78]/10 text-[#F06D78]'
                    : companionMood.isSulky
                      ? 'border-[#F5B14C]/50 bg-[#F5B14C]/10 text-[#F5B14C]'
                      : 'border-[#368BFF]/50 bg-[#223552] text-[#E8F0FF]'
                }`}
              >
                {companionMood.moodLabelBangla}
              </span>
            )}
          </div>

          {companionMood && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2">
                  <div className="text-[10px] text-[#8F9BAD]">Bond Tier</div>
                  <div className="mt-0.5 text-xs font-semibold text-[#E8F0FF] truncate">
                    Lv.{companionMood.bondLevel} · {companionMood.bondTierBangla}
                  </div>
                </div>
                <div className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2">
                  <div className="text-[10px] text-[#8F9BAD]">Affection</div>
                  <div className="mt-0.5 font-mono text-xs font-semibold text-[#5BA2FF] tabular-nums">
                    {companionMood.affectionPoints} pts
                  </div>
                </div>
                <div className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2">
                  <div className="text-[10px] text-[#8F9BAD]">Streak &amp; Reconciled</div>
                  <div className="mt-0.5 font-mono text-xs font-semibold text-[#E8F0FF] tabular-nums">
                    {companionMood.streakDays}d · {companionMood.reconciliationCount} রাগ ভাঙা
                  </div>
                </div>
                <div className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2">
                  <div className="text-[10px] text-[#8F9BAD]">Live Context</div>
                  <div className="mt-0.5 text-xs font-medium text-[#42C98A] truncate">
                    {companionContext?.mediaHint ||
                      companionContext?.appName ||
                      companionContext?.vibeLabel ||
                      'Cozy Idle'}
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3 space-y-2.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#929DAD]">খুশি (Joy)</span>
                      <span className="font-mono text-[#42C98A] tabular-nums">
                        {companionMood.happinessLevel}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#2B3240]">
                      <div
                        className="h-full rounded-full bg-[#42C98A] transition-[width] duration-300"
                        style={{ width: `${Math.max(0, Math.min(100, companionMood.happinessLevel))}%` }}
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#929DAD]">অভিমান (Oviman)</span>
                      <span className="font-mono text-[#F5B14C] tabular-nums">
                        {companionMood.ovimanLevel}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#2B3240]">
                      <div
                        className="h-full rounded-full bg-[#F5B14C] transition-[width] duration-300"
                        style={{ width: `${Math.max(0, Math.min(100, companionMood.ovimanLevel))}%` }}
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#929DAD]">রাগ (Anger)</span>
                      <span className="font-mono text-[#F06D78] tabular-nums">
                        {companionMood.angerLevel}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#2B3240]">
                      <div
                        className="h-full rounded-full bg-[#F06D78] transition-[width] duration-300"
                        style={{ width: `${Math.max(0, Math.min(100, companionMood.angerLevel))}%` }}
                      />
                    </div>
                  </div>
                </div>
                {companionMood.moodTriggerReason && (
                  <p
                    className={`text-[11px] ${
                      companionMood.isAngry ? 'text-[#F06D78]' : 'text-[#F5B14C]'
                    }`}
                  >
                    কারণ: {companionMood.moodTriggerReason}
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void triggerMoodAction('praise')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#368BFF]/50 bg-[#223552] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#2B4368] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#5BA2FF]" />
              <span>মিষ্টি প্রশংসা</span>
            </button>
            <button
              type="button"
              onClick={() => void triggerMoodAction('pet')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
            >
              <Heart className="h-3.5 w-3.5 text-[#F06D78]" />
              <span>মাথায় আদর</span>
            </button>
            <button
              type="button"
              onClick={() => void triggerMoodAction('tea_offer')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:border-[#42C98A] cursor-pointer"
            >
              <Coffee className="h-3.5 w-3.5 text-[#42C98A]" />
              <span>
                {companionMood?.isAngry || companionMood?.isSulky
                  ? 'চা দিয়ে রাগ ভাঙাও'
                  : 'এক কাপ চা দাও'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void triggerMoodAction('cheer')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
            >
              <Heart className="h-3.5 w-3.5 text-[#5BA2FF]" />
              <span>
                {companionMood?.isAngry
                  ? 'রাগ ভাঙাও'
                  : companionMood?.isSulky
                    ? 'অভিমান ভাঙাও'
                    : 'মন ভালো করো'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void triggerMoodAction('poke', 3)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#8F9BAD] hover:border-[#F06D78]/50 hover:text-[#F06D78] cursor-pointer"
            >
              <span>একটু খুনসুটি</span>
            </button>
          </div>

          {kitsuLore && (
            <div className="space-y-3 rounded-lg border border-[#2C3340] bg-[#161A22] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#E8F0FF]">
                  Kitsu&apos;s Personal Likes &amp; Quirks
                </span>
                <div className="flex items-center gap-3 text-[11px] text-[#8F9BAD]">
                  <span className="inline-flex items-center gap-1">
                    <CloudRain className="h-3 w-3 text-[#5BA2FF]" />
                    বৃষ্টি
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Coffee className="h-3 w-3 text-[#42C98A]" />
                    চা
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Music className="h-3 w-3 text-[#5BA2FF]" />
                    গান
                  </span>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-[#929DAD]">{kitsuLore.bioBangla}</p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {kitsuLore.preferences.map((pref) => (
                  <div
                    key={pref.id}
                    className={`flex items-start justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                      pref.enabled
                        ? 'border-[#368BFF]/40 bg-[#1D222B] text-[#E8F0FF]'
                        : 'border-[#2C3340] bg-[#14171F] text-[#8F9BAD] opacity-75'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void updateKitsuLore({ togglePreferenceId: pref.id })}
                      className="text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="font-medium truncate">{pref.label}</div>
                      <div className="mt-0.5 text-[11px] text-[#8F9BAD] line-clamp-2">
                        {pref.note}
                      </div>
                    </button>
                    {pref.id.startsWith('pref-custom-') && (
                      <button
                        type="button"
                        onClick={() => void updateKitsuLore({ removePreferenceId: pref.id })}
                        className="text-[#8F9BAD] hover:text-[#F06D78] cursor-pointer shrink-0 p-0.5"
                        title="Remove"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <form onSubmit={(e) => void handleAddCustomLore(e)} className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={customPrefInput}
                  onChange={(e) => setCustomPrefInput(e.target.value)}
                  placeholder="কিৎসুর নতুন কোনো পছন্দ যোগ করো (যেমন: কফি, রাতের তারা)..."
                  className="flex-1 rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-1.5 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!customPrefInput.trim()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-45 cursor-pointer shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </form>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
