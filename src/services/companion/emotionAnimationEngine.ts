import type { AutonomousActivityId } from '../activity/autonomousActivityScheduler';
import type { AudioBeatTelemetry } from './audioBeatEngine';
import type { GameReactionState } from '../games/gameTypes';
import type { IdleMicroAction } from '../../components/character/KitsuTail';
import type { DeskTrashAnimState } from '../../components/character/KitsuPaws';
import type { CharacterPreferences, KitsuEmotion, KitsuMoodKind } from '../../types/kitsu';

export type EmotionTransitionPhase = 'enter' | 'peak' | 'sustain';
export type AiActivityVisualState = 'idle' | 'thinking' | 'tool_running' | 'awaiting_approval';

export interface EmotionAnimationInput {
  emotion: KitsuEmotion;
  phase?: EmotionTransitionPhase;
  intensity?: number;
  bondLevel?: number;
  moodKind?: KitsuMoodKind;
  isSpeaking?: boolean;
  isListening?: boolean;
  isInterrupted?: boolean;
  mouthLevel?: number;
  isDragging?: boolean;
  isHovered?: boolean;
  isPerched?: boolean;
  cursorPlayHeat?: number;
  externalTilt?: number;
  autonomousActivity?: AutonomousActivityId;
  gameReaction?: GameReactionState;
  dragTrashState?: DeskTrashAnimState;
  microAction?: IdleMicroAction;
  preferences?: Partial<CharacterPreferences>;
  audioBeat?: AudioBeatTelemetry | null;
  aiActivityState?: AiActivityVisualState;
  reducedMotion?: boolean;
  winkLeftActive?: boolean;
  bellImpulseActive?: boolean;
}

export interface ResolvedEmotionRig {
  effectiveEmotion: KitsuEmotion;
  phase: EmotionTransitionPhase;
  intensity: number;
  vocalEnergy: number;
  speed: number;
  body: {
    floatY: number[];
    floatDuration: number;
    weightShiftX: number[];
    leanAngles: number[];
    weightShiftDuration: number;
    squashX: number | number[];
    squashY: number | number[];
    squashDuration: number;
    shadowScaleX: number[];
    squishY: number;
    squishScaleY: number;
    auraColor: string;
    auraOpacity: number;
  };
  head: {
    baseTilt: number;
    breathScaleY: number[];
    breathDuration: number;
    breathY: number | number[];
    blushOpacity: number;
    blushScale: number;
    shyLinesOpacity: number;
    angryTintOpacity: number;
    rimGlowColor: string;
    rimGlowOpacity: number;
  };
  ears: {
    droopy: boolean;
    perked: boolean;
    asymmetricalPerk: boolean;
    vocalTwitchDeg: number;
    leftAngles: number[];
    rightAngles: number[];
    duration: number;
  };
  eyebrows: {
    mode: KitsuEmotion;
    leftPath: string;
    rightPath: string;
    liftY: number;
  };
  eyes: {
    mode: 'open' | 'happy_arc' | 'sleepy_closed' | 'wink_left';
    pupilScale: number;
    eyelidDroop: number;
    baseLookX: number;
    baseLookY: number;
    excitedSparkle: boolean;
    tearShimmer: boolean;
    caringWarmth: boolean;
  };
  tail: {
    angles: number[];
    duration: number;
    plushFlex: number[];
    spiritTailCount: 0 | 2 | 3;
    spiritTailOpacity: number;
    accentStroke: string;
    accentOpacity: number;
  };
  scarfAndBell: {
    scarfSwayAngles: number[];
    scarfDuration: number;
    bellJingleAngles: number[];
    bellDuration: number;
    bellImpulseActive: boolean;
  };
  paws: {
    pawToCheek: boolean;
    chinRest: boolean;
    excitedCheer: boolean;
    awaitingWave: boolean;
  };
  aiOverlay: {
    state: AiActivityVisualState;
    badgeColor: string;
    showHoloOrb: boolean;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function scaleWave(points: number[], factor: number): number[] {
  return points.map((p) => Number((p * factor).toFixed(2)));
}

const EYEBROW_PATHS: Record<KitsuEmotion, { left: string; right: string }> = {
  neutral: {
    left: 'M 86 93 Q 95 89 104 93',
    right: 'M 144 93 Q 153 89 162 93',
  },
  happy: {
    left: 'M 85 90 Q 95 85 105 90',
    right: 'M 143 90 Q 153 85 163 90',
  },
  excited: {
    left: 'M 85 88 Q 95 81 105 88',
    right: 'M 143 88 Q 153 81 163 88',
  },
  caring: {
    left: 'M 85 95 Q 95 90 105 88',
    right: 'M 163 95 Q 153 90 143 88',
  },
  shy: {
    left: 'M 85 97 Q 95 93 105 89',
    right: 'M 163 97 Q 153 93 143 89',
  },
  sad: {
    left: 'M 85 98 Q 95 94 105 89',
    right: 'M 163 98 Q 153 94 143 89',
  },
  angry: {
    left: 'M 85 90 L 106 98',
    right: 'M 163 90 L 142 98',
  },
  surprised: {
    left: 'M 85 87 Q 95 80 105 87',
    right: 'M 143 87 Q 153 80 163 87',
  },
  thinking: {
    left: 'M 86 94 Q 95 91 104 93',
    right: 'M 143 87 Q 153 81 163 87',
  },
  sleepy: {
    left: 'M 86 95 Q 95 93 104 95',
    right: 'M 144 95 Q 153 93 162 95',
  },
};

export function resolveEmotionAnimationRig(input: EmotionAnimationInput): ResolvedEmotionRig {
  const {
    emotion,
    phase = 'sustain',
    isSpeaking = false,
    isListening = false,
    isInterrupted = false,
    mouthLevel,
    isDragging = false,
    isHovered = false,
    cursorPlayHeat = 0,
    externalTilt = 0,
    autonomousActivity = 'idle',
    gameReaction = 'idle',
    dragTrashState = 'none',
    microAction = 'none',
    preferences = {},
    audioBeat = null,
    aiActivityState = 'idle',
    reducedMotion = false,
    winkLeftActive = false,
    bellImpulseActive = false,
  } = input;

  const speed = clamp(preferences.animation_speed ?? 1.0, 0.3, 2.2);
  const bondLevel = clamp(input.bondLevel ?? 1, 1, 10);
  const moodKind = input.moodKind;

  const isNapping = autonomousActivity === 'nap';
  const effectiveEmotion: KitsuEmotion = isNapping
    ? 'sleepy'
    : aiActivityState === 'thinking' && emotion === 'neutral'
      ? 'thinking'
      : emotion;

  const bondBoost = (bondLevel - 1) * 0.025;
  const moodIntensityFactor =
    moodKind === 'excited' || moodKind === 'affectionate'
      ? 0.08
      : moodKind === 'sulky'
        ? -0.05
        : 0;
  const phaseBoost = phase === 'enter' ? 0.14 : phase === 'peak' ? 0.08 : 0;
  const rawIntensity = input.intensity ?? 0.78 + bondBoost + moodIntensityFactor + phaseBoost;
  const intensity = clamp(rawIntensity, 0.2, 1.0);

  const vocalEnergy = isSpeaking
    ? clamp(typeof mouthLevel === 'number' ? mouthLevel : 0.45, 0, 1)
    : 0;

  const gentleFloating = preferences.gentle_floating !== 0;
  const idleBreathing = preferences.idle_breathing !== 0;
  const tailWagging = preferences.tail_wagging !== 0;
  const earMovement = preferences.ear_movement !== 0;
  const headTilting = preferences.head_tilting !== 0;

  const isWalking = autonomousActivity === 'walk_room';
  const isReading = autonomousActivity === 'read_book';
  const isOrbPlay = autonomousActivity === 'play_magic_orb';
  const isMusic = autonomousActivity === 'listen_music';
  const isGaming = autonomousActivity === 'gaming_cheer';
  const isTailPlay = autonomousActivity === 'play_tails';

  const isCelebrating =
    gameReaction === 'celebrating' || gameReaction === 'winning' || dragTrashState === 'celebrating';
  const isTeasing = gameReaction === 'teasing';
  const isGameLosing = gameReaction === 'losing';
  const isGameThinking = gameReaction === 'thinking';
  const isInvited = gameReaction === 'invited';
  const isCursorCurious = cursorPlayHeat >= 0.42;

  const beatActive = Boolean(
    audioBeat?.active &&
      !audioBeat.isSilent &&
      preferences.audio_vibe_sync_enabled !== 0 &&
      !isSpeaking &&
      !isListening &&
      !isDragging &&
      !isCelebrating &&
      dragTrashState === 'none'
  );
  const beatPulse = beatActive && audioBeat ? audioBeat.beatPulse : 0;

  const isHappyHop =
    effectiveEmotion === 'excited' ||
    microAction === 'happy_wag' ||
    isCelebrating ||
    isMusic ||
    isGaming;

  // --- Body Choreography, Anticipation & Squash/Stretch ---
  let floatY: number[] = [0];
  if (reducedMotion || isDragging) {
    floatY = [0];
  } else if (phase === 'enter' && effectiveEmotion === 'surprised') {
    floatY = [0, 3.2 * intensity, -13 * intensity, 1.5, 0];
  } else if (phase === 'enter' && (effectiveEmotion === 'excited' || effectiveEmotion === 'happy')) {
    floatY = [0, 2.8 * intensity, -12 * intensity, 1, -6 * intensity, 0];
  } else if (isCelebrating) {
    floatY = [0, 2.4, -14, 0, -9, 0];
  } else if (isTeasing) {
    floatY = [0, -6, 0];
  } else if (isGameLosing || effectiveEmotion === 'sad') {
    floatY = [1.5, 4, 1.5];
  } else if (isInvited) {
    floatY = [0, -8, 0];
  } else if (isWalking) {
    floatY = [0, -6, 0, -5, 0];
  } else if (isMusic) {
    floatY = [0, -6, 0, -4, 0];
  } else if (isGaming) {
    floatY = [0, -8, 0, -5, 0];
  } else if (isNapping || effectiveEmotion === 'sleepy') {
    floatY = [2.5, 4.2, 2.5];
  } else if (microAction === 'happy_wag') {
    floatY = [0, -10, 0, -7, 0];
  } else if (beatActive && audioBeat && !isWalking && !isNapping) {
    floatY = [Number((audioBeat.headBounceY * 0.52).toFixed(2))];
  } else if (gentleFloating) {
    if (effectiveEmotion === 'excited') {
      floatY = scaleWave([0, -11, 0, -7, 0], 0.8 + intensity * 0.25);
    } else if (effectiveEmotion === 'happy' || effectiveEmotion === 'caring') {
      floatY = scaleWave([0, -7, 0], 0.8 + intensity * 0.25);
    } else {
      floatY = [0, -5, 0];
    }
  } else if (effectiveEmotion === 'excited') {
    floatY = [0, -7, 0];
  }

  const floatDuration = beatActive && !isWalking && !isNapping
    ? 0.09
    : isWalking
      ? 0.54 / speed
      : isMusic
        ? 0.72 / speed
        : isGaming
          ? 0.66 / speed
          : isCelebrating
            ? 0.68 / speed
            : isTeasing
              ? 0.9 / speed
              : (isHappyHop
                  ? 0.82
                  : effectiveEmotion === 'happy' || effectiveEmotion === 'caring'
                    ? 1.4
                    : isNapping || effectiveEmotion === 'sleepy'
                      ? 3.7
                      : 3.1) / speed;

  let squashX: number | number[] = [1];
  let squashY: number | number[] = [1];
  if (!reducedMotion && !isDragging) {
    if (beatActive && audioBeat) {
      const squashAmp = 0.052 + (audioBeat.dropActive ? 0.025 : 0);
      squashX = Number((1 + beatPulse * squashAmp).toFixed(4));
      squashY = Number((1 - beatPulse * squashAmp).toFixed(4));
    } else if (phase === 'enter' && effectiveEmotion === 'surprised') {
      squashX = [1, 0.93, 1.05, 1];
      squashY = [1, 1.08, 0.95, 1];
    } else if (isCelebrating) {
      squashX = [1, 1.07, 0.95, 1.04, 1];
      squashY = [1, 0.93, 1.07, 0.96, 1];
    } else if (isHappyHop) {
      squashX = [1, 1.055, 0.96, 1.03, 1];
      squashY = [1, 0.94, 1.055, 0.97, 1];
    } else if (microAction === 'stretch') {
      squashX = [1, 0.95, 0.94, 1];
      squashY = [1, 1.065, 1.08, 1];
    } else if (isNapping || effectiveEmotion === 'sleepy') {
      squashX = [1.03, 1.05, 1.03];
      squashY = [0.95, 0.935, 0.95];
    }
  }

  const squashDuration = microAction === 'stretch' ? 2.1 / speed : floatDuration;
  const shadowScaleX = isDragging ? [0.78] : floatY.length > 1 ? [1, 0.89, 1] : [1];
  const isBodySquished = effectiveEmotion === 'sleepy' || effectiveEmotion === 'shy' || effectiveEmotion === 'sad';

  const weightShiftX: number[] =
    reducedMotion || isDragging || !idleBreathing || isNapping
      ? [0]
      : beatActive && audioBeat && !isWalking
        ? [Number(((audioBeat.tailGrooveDeg / 22) * (2.6 + audioBeat.energy * 2.2)).toFixed(2))]
        : isWalking
          ? [-2.5, 2.5, -2.5]
          : isMusic || isCelebrating
            ? [-3, 3, -3]
            : [-1.4, 1.4, -1.4];

  const leanAngles: number[] =
    reducedMotion || isDragging || !headTilting || isNapping
      ? [0]
      : beatActive && audioBeat && !isWalking
        ? [Number((audioBeat.headBobDeg * 0.36).toFixed(2))]
        : isWalking
          ? [-2.2, 2.2, -2.2]
          : isMusic || isCelebrating
            ? [-2.6, 2.6, -2.6]
            : [-0.9, 0.9, -0.9];

  const weightShiftDuration = beatActive && !isWalking
    ? 0.09
    : isWalking
      ? 0.54 / speed
      : isMusic || isCelebrating
        ? 1.15 / speed
        : 5.2 / speed;

  const auraColor =
    aiActivityState === 'awaiting_approval'
      ? '#FBBF24'
      : aiActivityState === 'tool_running'
        ? '#368BFF'
        : beatActive && audioBeat
          ? audioBeat.style === 'match' || audioBeat.vibe === 'match'
            ? '#FBBF24'
            : audioBeat.style === 'cinema' || audioBeat.vibe === 'cinema'
              ? '#F472B6'
              : audioBeat.style === 'lofi'
                ? '#A78BFA'
                : '#38BDF8'
          : effectiveEmotion === 'caring'
            ? '#F06D78'
            : effectiveEmotion === 'angry'
              ? '#EF4444'
              : effectiveEmotion === 'excited'
                ? '#FBBF24'
                : effectiveEmotion === 'thinking'
                  ? '#60A5FA'
                  : '#5BA2FF';

  const auraOpacity =
    beatActive && audioBeat
      ? clamp(0.2 + beatPulse * 0.25 + (audioBeat.dropActive ? 0.12 : 0), 0.14, 0.56)
      : effectiveEmotion === 'excited' || effectiveEmotion === 'caring' || aiActivityState !== 'idle'
        ? clamp(0.18 + intensity * 0.24 + (bondLevel >= 4 ? 0.08 : 0), 0.1, 0.5)
        : bondLevel >= 4
          ? 0.14
          : 0;

  // --- Head, Blush & Rim Lighting ---
  const baseTilt = !headTilting
    ? 0
    : isInterrupted
      ? 6
      : isGameThinking
        ? -8
        : isGameLosing
          ? -5
          : isListening && !isSpeaking && effectiveEmotion === 'neutral'
            ? 4.5
            : isReading
              ? -4
              : isNapping
                ? 8
                : microAction === 'head_curious'
                  ? 8.5
                  : effectiveEmotion === 'thinking'
                    ? -7.5 * (0.8 + intensity * 0.2)
                    : effectiveEmotion === 'caring'
                      ? 6 * (0.8 + intensity * 0.2)
                      : effectiveEmotion === 'shy'
                        ? -5 * (0.8 + intensity * 0.2)
                        : effectiveEmotion === 'sad'
                          ? -3.8
                          : effectiveEmotion === 'surprised'
                            ? phase === 'enter'
                              ? -4.5
                              : -1.5
                            : isHovered
                              ? 4
                              : 0;

  const breathScaleY =
    !reducedMotion && idleBreathing
      ? isNapping
        ? [1, 1.028, 1]
        : [1, 1.018, 1]
      : [1];
  const breathDuration = (isNapping ? 3.4 : 2.6) / speed;
  const breathY: number | number[] = reducedMotion
    ? [0]
    : beatActive && headTilting && audioBeat
      ? audioBeat.headBounceY
      : isSpeaking
        ? [0, -1.6 - vocalEnergy * 1.1, 0.4, -1.2 - vocalEnergy * 0.8, 0]
        : isListening
          ? [0, -1.5, 0]
          : idleBreathing
            ? [0, -1.1, 0]
            : [0];

  const blushBase =
    effectiveEmotion === 'shy'
      ? 0.95
      : effectiveEmotion === 'caring'
        ? 0.72
        : effectiveEmotion === 'excited'
          ? 0.65
          : effectiveEmotion === 'happy'
            ? 0.54
            : 0;
  const blushOpacity = clamp(
    blushBase * (0.65 + intensity * 0.35) + (vocalEnergy > 0.45 && blushBase > 0 ? 0.08 : 0),
    0,
    1
  );
  const blushScale = effectiveEmotion === 'shy' ? 1.08 : blushBase > 0 ? 1.0 : 0.72;
  const shyLinesOpacity = effectiveEmotion === 'shy' ? clamp(0.65 + intensity * 0.35, 0, 1) : 0;
  const angryTintOpacity = effectiveEmotion === 'angry' ? clamp(0.16 + intensity * 0.18, 0, 0.38) : 0;

  // --- Ears ---
  const droopy =
    !isListening &&
    !isInterrupted &&
    !beatActive &&
    (effectiveEmotion === 'sad' || effectiveEmotion === 'sleepy' || effectiveEmotion === 'shy');
  const perked =
    isListening ||
    isInterrupted ||
    effectiveEmotion === 'excited' ||
    effectiveEmotion === 'surprised' ||
    microAction === 'ear_perk' ||
    aiActivityState === 'awaiting_approval';
  const asymmetricalPerk =
    effectiveEmotion === 'thinking' ||
    effectiveEmotion === 'surprised' ||
    isListening ||
    aiActivityState === 'awaiting_approval';

  const vocalTwitchDeg = isSpeaking && earMovement && !reducedMotion ? vocalEnergy * 5.2 : 0;

  let leftEarAngles = [0];
  let rightEarAngles = [0];
  if (!earMovement || reducedMotion) {
    leftEarAngles = [droopy ? -10 : isListening ? 4 : 0];
    rightEarAngles = [droopy ? 10 : isListening ? -4 : 0];
  } else if (beatActive && audioBeat) {
    leftEarAngles = [audioBeat.earGrooveDeg * 0.9 - audioBeat.beatPulse * 4.5];
    rightEarAngles = [-audioBeat.earGrooveDeg * 0.9 + audioBeat.beatPulse * 4.5];
  } else if (isInterrupted || microAction === 'ear_perk') {
    leftEarAngles = [0, 9.5, -3, 7, 0];
    rightEarAngles = [0, -8.5, 3, -6, 0];
  } else if (phase === 'enter' && effectiveEmotion === 'surprised') {
    leftEarAngles = [0, 12, 5, 7];
    rightEarAngles = [0, -11, -4, -6];
  } else if (droopy) {
    leftEarAngles = [-10, -14.5, -10];
    rightEarAngles = [10, 14.5, 10];
  } else if (effectiveEmotion === 'thinking') {
    leftEarAngles = [-2, -5, -2];
    rightEarAngles = [-6, 3, -6];
  } else if (isListening) {
    leftEarAngles = [4.5 + vocalTwitchDeg, -1, 4.5];
    rightEarAngles = [-4.5 - vocalTwitchDeg, 1, -4.5];
  } else if (perked) {
    leftEarAngles = [5.5 + vocalTwitchDeg, -4, 5.5];
    rightEarAngles = [-5.5 - vocalTwitchDeg, 4, -5.5];
  } else {
    leftEarAngles = [0, -5 - vocalTwitchDeg * 0.6, 0, -2, 0];
    rightEarAngles = [0, 5 + vocalTwitchDeg * 0.6, 0, 2, 0];
  }

  const earDuration =
    microAction === 'ear_perk' || phase === 'enter'
      ? 0.55 / speed
      : effectiveEmotion === 'excited'
        ? 1.4 / speed
        : 2.35 / speed;

  // --- Eyebrows ---
  const browPaths = EYEBROW_PATHS[effectiveEmotion] ?? EYEBROW_PATHS.neutral;
  const browLiftBase =
    effectiveEmotion === 'surprised'
      ? -2.2
      : effectiveEmotion === 'excited'
        ? -1.4
        : effectiveEmotion === 'angry'
          ? 1.5
          : effectiveEmotion === 'sleepy'
            ? 1.2
            : 0;
  const browVocalLift = isSpeaking ? -vocalEnergy * 2.4 : 0;
  const browLiftY = Number((browLiftBase + browVocalLift).toFixed(2));

  // --- Eyes ---
  const eyeMode: ResolvedEmotionRig['eyes']['mode'] =
    effectiveEmotion === 'sleepy'
      ? 'sleepy_closed'
      : effectiveEmotion === 'happy' || effectiveEmotion === 'caring'
        ? 'happy_arc'
        : winkLeftActive && effectiveEmotion !== 'angry' && effectiveEmotion !== 'sad'
          ? 'wink_left'
          : 'open';

  const curiosityDilation = isHovered || isCursorCurious || isListening ? 0.06 : 0;
  const pupilScale =
    (effectiveEmotion === 'surprised'
      ? phase === 'enter'
        ? 0.64
        : 0.72
      : effectiveEmotion === 'excited'
        ? 1.1
        : effectiveEmotion === 'caring'
          ? 1.08
          : 1.0) + curiosityDilation;

  const eyelidDroop =
    effectiveEmotion === 'sleepy'
      ? 1
      : effectiveEmotion === 'sad'
        ? 0.36
        : effectiveEmotion === 'shy'
          ? 0.25
          : effectiveEmotion === 'angry'
            ? 0.3
            : effectiveEmotion === 'surprised'
              ? 0
              : 0.08;

  const baseLookX =
    effectiveEmotion === 'thinking'
      ? 2.8
      : effectiveEmotion === 'shy'
        ? -2.1
        : 0;
  const baseLookY =
    effectiveEmotion === 'thinking'
      ? -2.1
      : effectiveEmotion === 'sad'
        ? 1.6
        : 0;

  // --- Tail & Kitsune Spirit Tails ---
  const wagBoost = microAction === 'happy_wag' || isTailPlay;
  const tailDurationBase = isTailPlay
    ? 0.42
    : effectiveEmotion === 'excited' || wagBoost
      ? 0.48
      : isWalking
        ? 0.58
        : effectiveEmotion === 'happy' || effectiveEmotion === 'caring'
          ? 0.72
          : isNapping || effectiveEmotion === 'sad' || effectiveEmotion === 'sleepy'
            ? 2.9
            : effectiveEmotion === 'angry'
              ? 0.62
              : 1.75;
  const tailDuration = tailDurationBase / speed;

  const tailAngles =
    !tailWagging || reducedMotion
      ? [0]
      : isTailPlay
        ? [-16, 20, -16]
        : isWalking
          ? [-9, 12, -9]
          : effectiveEmotion === 'excited' || wagBoost
            ? scaleWave([-11, 16, -11], 0.82 + intensity * 0.22)
            : effectiveEmotion === 'happy' || effectiveEmotion === 'caring'
              ? [-7, 11, -7]
              : effectiveEmotion === 'sad'
                ? [-4, -8, -4]
                : effectiveEmotion === 'angry'
                  ? [-9, 10, -9]
                  : isNapping || effectiveEmotion === 'sleepy'
                    ? [-2, 3, -2]
                    : [-4, 7, -4];

  const plushFlex =
    !tailWagging || reducedMotion
      ? [1]
      : isTailPlay
        ? [1, 1.06, 0.96, 1.04, 1]
        : [1, 1.035, 0.98, 1];

  const isSpiritEmotion =
    effectiveEmotion === 'excited' ||
    effectiveEmotion === 'caring' ||
    isOrbPlay ||
    isTailPlay ||
    isCelebrating ||
    Boolean(beatActive && audioBeat?.dropActive);
  const spiritTailCount: 0 | 2 | 3 =
    (bondLevel >= 7 && (effectiveEmotion === 'excited' || isOrbPlay || isCelebrating)) ||
    (beatActive && audioBeat?.dropActive && bondLevel >= 5)
      ? 3
      : (bondLevel >= 4 && isSpiritEmotion) || (beatActive && audioBeat?.dropActive)
        ? 2
        : isOrbPlay
          ? 2
          : 0;
  const spiritTailOpacity =
    spiritTailCount === 0
      ? 0
      : clamp(
          0.26 +
            (bondLevel >= 7 ? 0.12 : 0) +
            (phase === 'peak' ? 0.08 : 0) +
            (beatActive && audioBeat?.dropActive ? beatPulse * 0.16 : 0),
          0.2,
          0.52
        );

  const tailAccentStroke =
    !beatActive || !audioBeat
      ? isTailPlay || isOrbPlay
        ? '#93C5FD'
        : '#FFE4CC'
      : audioBeat.style === 'match' || audioBeat.vibe === 'match'
        ? '#FBBF24'
        : audioBeat.style === 'cinema' || audioBeat.vibe === 'cinema'
          ? '#F472B6'
          : audioBeat.style === 'lofi'
            ? '#A78BFA'
            : '#60A5FA';

  const tailAccentOpacity =
    beatActive && audioBeat
      ? clamp(
          0.48 + audioBeat.beatPulse * 0.36 + audioBeat.hiHatPulse * 0.14,
          0.48,
          0.96
        )
      : isTailPlay
        ? 0.8
        : 0.55;

  // --- Scarf & Bell ---
  const dragInertia = clamp(-externalTilt * 0.55, -14, 14);
  const scarfBase =
    reducedMotion
      ? [0]
      : beatActive && audioBeat
        ? [Number((dragInertia + audioBeat.scarfSnapDeg).toFixed(2))]
        : effectiveEmotion === 'excited' || effectiveEmotion === 'happy' || isCelebrating
          ? [-5 + dragInertia, 7 + dragInertia, -5 + dragInertia]
          : effectiveEmotion === 'sad' || effectiveEmotion === 'sleepy'
            ? [-0.8 + dragInertia, 1.2 + dragInertia, -0.8 + dragInertia]
            : [-1.5 + dragInertia, 2.5 + dragInertia, -1.5 + dragInertia];
  const scarfDuration = beatActive
    ? 0.09
    : (effectiveEmotion === 'excited' ? 1.35 : effectiveEmotion === 'sleepy' ? 2.8 : 1.9) / speed;

  const beatBellPulse = Boolean(beatActive && audioBeat && (audioBeat.dropActive || audioBeat.snarePulse > 0.72));
  const jingle =
    effectiveEmotion === 'excited' ||
    effectiveEmotion === 'happy' ||
    effectiveEmotion === 'surprised' ||
    bellImpulseActive ||
    beatBellPulse;
  const bellJingleAngles = reducedMotion
    ? [0]
    : beatActive && audioBeat
      ? [Number((audioBeat.scarfSnapDeg * 0.78 + (audioBeat.dropActive ? beatPulse * 7.5 : 0)).toFixed(2))]
      : bellImpulseActive
        ? [-16, 18, -13, 10, -5, 0]
        : jingle
          ? [-11, 13, -9, 7, 0]
          : [-2, 2, -2];
  const bellDuration = beatActive
    ? 0.09
    : (bellImpulseActive ? 0.42 : jingle ? 0.52 : 3.2) / speed;

  // --- Paws & AI State ---
  const pawToCheek = effectiveEmotion === 'shy' && !isWalking && !isReading;
  const chinRest =
    (effectiveEmotion === 'thinking' || isGameThinking || aiActivityState === 'thinking') &&
    !isWalking &&
    !isReading;
  const excitedCheer =
    (effectiveEmotion === 'excited' || isCelebrating) && !isWalking && !isReading;
  const awaitingWave = aiActivityState === 'awaiting_approval' && !isWalking;

  const aiBadgeColor =
    aiActivityState === 'awaiting_approval'
      ? '#FBBF24'
      : aiActivityState === 'tool_running'
        ? '#42C98A'
        : '#5BA2FF';

  return {
    effectiveEmotion,
    phase,
    intensity,
    vocalEnergy,
    speed,
    body: {
      floatY,
      floatDuration,
      weightShiftX,
      leanAngles,
      weightShiftDuration,
      squashX,
      squashY,
      squashDuration,
      shadowScaleX,
      squishY: isBodySquished ? 2 : 0,
      squishScaleY: isBodySquished ? 0.985 : 1,
      auraColor,
      auraOpacity,
    },
    head: {
      baseTilt,
      breathScaleY,
      breathDuration,
      breathY,
      blushOpacity,
      blushScale,
      shyLinesOpacity,
      angryTintOpacity,
      rimGlowColor: auraColor,
      rimGlowOpacity: auraOpacity * 0.75,
    },
    ears: {
      droopy,
      perked,
      asymmetricalPerk: Boolean(asymmetricalPerk),
      vocalTwitchDeg,
      leftAngles: leftEarAngles,
      rightAngles: rightEarAngles,
      duration: earDuration,
    },
    eyebrows: {
      mode: effectiveEmotion,
      leftPath: browPaths.left,
      rightPath: browPaths.right,
      liftY: browLiftY,
    },
    eyes: {
      mode: eyeMode,
      pupilScale,
      eyelidDroop,
      baseLookX,
      baseLookY,
      excitedSparkle: effectiveEmotion === 'excited',
      tearShimmer: effectiveEmotion === 'sad',
      caringWarmth: effectiveEmotion === 'caring',
    },
    tail: {
      angles: tailAngles,
      duration: tailDuration,
      plushFlex,
      spiritTailCount,
      spiritTailOpacity,
      accentStroke: tailAccentStroke,
      accentOpacity: tailAccentOpacity,
    },
    scarfAndBell: {
      scarfSwayAngles: scarfBase,
      scarfDuration,
      bellJingleAngles,
      bellDuration,
      bellImpulseActive,
    },
    paws: {
      pawToCheek,
      chinRest,
      excitedCheer,
      awaitingWave,
    },
    aiOverlay: {
      state: aiActivityState,
      badgeColor: aiBadgeColor,
      showHoloOrb: aiActivityState === 'tool_running' || aiActivityState === 'awaiting_approval',
    },
  };
}
