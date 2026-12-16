import { useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import {
  resolveEmotionAnimationRig,
  type AiActivityVisualState,
  type EmotionTransitionPhase,
  type ResolvedEmotionRig,
} from '../../services/companion/emotionAnimationEngine';
import type { AutonomousActivityId } from '../../services/activity/autonomousActivityScheduler';
import type { AudioBeatTelemetry } from '../../services/companion/audioBeatEngine';
import type { GameReactionState } from '../../services/games/gameTypes';
import type { CharacterPreferences, KitsuEmotion, KitsuMoodKind } from '../../types/kitsu';
import type { IdleMicroAction } from './KitsuTail';
import type { DeskTrashAnimState } from './KitsuPaws';

export interface UseEmotionChoreographyParams {
  emotion: KitsuEmotion;
  preferences: CharacterPreferences;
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
  audioBeat?: AudioBeatTelemetry | null;
  aiActivityState?: AiActivityVisualState;
  particleBurstKey?: number;
}

export interface EmotionChoreographyState {
  rig: ResolvedEmotionRig;
  isBlinking: boolean;
  winkLeftActive: boolean;
  bellImpulseKey: number;
  reducedMotion: boolean;
}

export function useEmotionChoreography(
  params: UseEmotionChoreographyParams
): EmotionChoreographyState {
  const reducedMotion = Boolean(useReducedMotion());
  const [phase, setPhase] = useState<EmotionTransitionPhase>('sustain');
  const [isBlinking, setIsBlinking] = useState(false);
  const [winkLeftActive, setWinkLeftActive] = useState(false);
  const [bellImpulseActive, setBellImpulseActive] = useState(false);
  const [bellImpulseKey, setBellImpulseKey] = useState(0);

  const prevEmotionRef = useRef<KitsuEmotion>(params.emotion);
  const prevBurstKeyRef = useRef<number>(params.particleBurstKey ?? 0);

  // Transition choreography phases (enter -> peak -> sustain) & bell chime impulse
  useEffect(() => {
    const emotionChanged = prevEmotionRef.current !== params.emotion;
    const burstChanged = (params.particleBurstKey ?? 0) !== prevBurstKeyRef.current;

    if (!emotionChanged && !burstChanged) return;

    prevEmotionRef.current = params.emotion;
    prevBurstKeyRef.current = params.particleBurstKey ?? 0;

    if (reducedMotion) {
      setPhase('sustain');
      setBellImpulseActive(false);
      return;
    }

    setPhase('enter');
    const shouldRingBell =
      burstChanged ||
      params.emotion === 'excited' ||
      params.emotion === 'surprised' ||
      params.emotion === 'happy' ||
      params.emotion === 'caring';

    let bellTimer: number | undefined;
    if (shouldRingBell) {
      setBellImpulseActive(true);
      setBellImpulseKey((k) => k + 1);
      bellTimer = window.setTimeout(() => setBellImpulseActive(false), 680);
    }

    const peakTimer = window.setTimeout(() => setPhase('peak'), 190);
    const sustainTimer = window.setTimeout(() => setPhase('sustain'), 580);

    return () => {
      window.clearTimeout(peakTimer);
      window.clearTimeout(sustainTimer);
      if (bellTimer) window.clearTimeout(bellTimer);
    };
  }, [params.emotion, params.particleBurstKey, reducedMotion]);

  // Natural blinking with occasional realistic double-blink & playful wink
  useEffect(() => {
    if (!params.preferences.blinking || reducedMotion) {
      setIsBlinking(false);
      setWinkLeftActive(false);
      return;
    }

    let scheduleTimer: number;
    let closeTimer: number;
    let gapTimer: number;
    let secondCloseTimer: number;
    let winkTimer: number;

    const scheduleNext = () => {
      const delay = 2300 + Math.random() * 2300;
      scheduleTimer = window.setTimeout(() => {
        const allowPlayfulWink =
          !params.isSpeaking &&
          (params.emotion === 'happy' ||
            params.emotion === 'caring' ||
            params.gameReaction === 'teasing');

        if (allowPlayfulWink && Math.random() < 0.14) {
          setWinkLeftActive(true);
          winkTimer = window.setTimeout(() => {
            setWinkLeftActive(false);
            scheduleNext();
          }, 420);
          return;
        }

        const doubleBlink = Math.random() < 0.22;
        setIsBlinking(true);
        closeTimer = window.setTimeout(() => {
          setIsBlinking(false);
          if (doubleBlink) {
            gapTimer = window.setTimeout(() => {
              setIsBlinking(true);
              secondCloseTimer = window.setTimeout(() => {
                setIsBlinking(false);
                scheduleNext();
              }, 105);
            }, 125);
          } else {
            scheduleNext();
          }
        }, 125);
      }, delay);
    };

    scheduleNext();
    return () => {
      window.clearTimeout(scheduleTimer);
      window.clearTimeout(closeTimer);
      window.clearTimeout(gapTimer);
      window.clearTimeout(secondCloseTimer);
      window.clearTimeout(winkTimer);
    };
  }, [params.preferences.blinking, params.emotion, params.isSpeaking, params.gameReaction, reducedMotion]);

  const rig = useMemo(
    () =>
      resolveEmotionAnimationRig({
        emotion: params.emotion,
        phase,
        intensity: params.intensity,
        bondLevel: params.bondLevel,
        moodKind: params.moodKind,
        isSpeaking: params.isSpeaking,
        isListening: params.isListening,
        isInterrupted: params.isInterrupted,
        mouthLevel: params.mouthLevel,
        isDragging: params.isDragging,
        isHovered: params.isHovered,
        isPerched: params.isPerched,
        cursorPlayHeat: params.cursorPlayHeat,
        externalTilt: params.externalTilt,
        autonomousActivity: params.autonomousActivity,
        gameReaction: params.gameReaction,
        dragTrashState: params.dragTrashState,
        microAction: params.microAction,
        preferences: params.preferences,
        audioBeat: params.audioBeat,
        aiActivityState: params.aiActivityState,
        reducedMotion,
        winkLeftActive,
        bellImpulseActive,
      }),
    [
      params.emotion,
      phase,
      params.intensity,
      params.bondLevel,
      params.moodKind,
      params.isSpeaking,
      params.isListening,
      params.isInterrupted,
      params.mouthLevel,
      params.isDragging,
      params.isHovered,
      params.isPerched,
      params.cursorPlayHeat,
      params.externalTilt,
      params.autonomousActivity,
      params.gameReaction,
      params.dragTrashState,
      params.microAction,
      params.preferences,
      params.audioBeat,
      params.aiActivityState,
      reducedMotion,
      winkLeftActive,
      bellImpulseActive,
    ]
  );

  return {
    rig,
    isBlinking,
    winkLeftActive,
    bellImpulseKey,
    reducedMotion,
  };
}
