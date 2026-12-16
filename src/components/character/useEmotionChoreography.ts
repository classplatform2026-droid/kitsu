import { useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import {
  resolveEmotionAnimationRig,
  type AiActivityVisualState,
  type EmotionTransitionPhase,
  type ResolvedEmotionRig,
} from '../../services/companion/emotionAnimationEngine';
import {
  stepHarmonicSpring,
  type SecondarySpringTelemetry,
  type SpringNodeState,
} from '../../services/companion/naturalMotionPhysics';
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
  blinkSquash: number;
  winkLeftActive: boolean;
  bellImpulseKey: number;
  reducedMotion: boolean;
  saccadeOffset: { x: number; y: number };
  secondaryPhysics: SecondarySpringTelemetry;
}

const ZERO_SPRINGS: SecondarySpringTelemetry = {
  earTipLagDeg: 0,
  tailTipLagDeg: 0,
  scarfLagDeg: 0,
  bellLagDeg: 0,
};

export function useEmotionChoreography(
  params: UseEmotionChoreographyParams
): EmotionChoreographyState {
  const reducedMotion = Boolean(useReducedMotion());
  const [phase, setPhase] = useState<EmotionTransitionPhase>('sustain');
  const [isBlinking, setIsBlinking] = useState(false);
  const [blinkSquash, setBlinkSquash] = useState(0);
  const [winkLeftActive, setWinkLeftActive] = useState(false);
  const [bellImpulseActive, setBellImpulseActive] = useState(false);
  const [bellImpulseKey, setBellImpulseKey] = useState(0);
  const [saccadeOffset, setSaccadeOffset] = useState({ x: 0, y: 0 });
  const [secondaryPhysics, setSecondaryPhysics] = useState<SecondarySpringTelemetry>(ZERO_SPRINGS);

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

  // Smooth multi-stage natural blinking + occasional playful wink
  useEffect(() => {
    if (!params.preferences.blinking || reducedMotion) {
      setIsBlinking(false);
      setBlinkSquash(0);
      setWinkLeftActive(false);
      return;
    }

    let scheduleTimer: number;
    let closeStageTimer: number;
    let openStageTimer: number;
    let endTimer: number;
    let gapTimer: number;
    let secondCloseTimer: number;
    let winkTimer: number;

    const runSingleBlink = (onDone: () => void) => {
      setBlinkSquash(0.55);
      closeStageTimer = window.setTimeout(() => {
        setIsBlinking(true);
        setBlinkSquash(1);
        openStageTimer = window.setTimeout(() => {
          setIsBlinking(false);
          setBlinkSquash(0.35);
          endTimer = window.setTimeout(() => {
            setBlinkSquash(0);
            onDone();
          }, 55);
        }, 105);
      }, 42);
    };

    const scheduleNext = () => {
      const delay = 2200 + Math.random() * 2400;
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
        runSingleBlink(() => {
          if (doubleBlink) {
            gapTimer = window.setTimeout(() => {
              secondCloseTimer = window.setTimeout(() => {
                runSingleBlink(scheduleNext);
              }, 35);
            }, 95);
          } else {
            scheduleNext();
          }
        });
      }, delay);
    };

    scheduleNext();
    return () => {
      window.clearTimeout(scheduleTimer);
      window.clearTimeout(closeStageTimer);
      window.clearTimeout(openStageTimer);
      window.clearTimeout(endTimer);
      window.clearTimeout(gapTimer);
      window.clearTimeout(secondCloseTimer);
      window.clearTimeout(winkTimer);
    };
  }, [params.preferences.blinking, params.emotion, params.isSpeaking, params.gameReaction, reducedMotion]);

  // Subtle idle micro-saccades so eyes stay naturally attentive
  useEffect(() => {
    if (reducedMotion || params.autonomousActivity === 'nap' || params.emotion === 'sleepy') {
      setSaccadeOffset({ x: 0, y: 0 });
      return;
    }

    let timer: number;
    const scheduleSaccade = () => {
      const wait = 2100 + Math.random() * 2400;
      timer = window.setTimeout(() => {
        const dart = Math.random();
        if (dart < 0.35) {
          setSaccadeOffset({ x: 0, y: 0 });
        } else {
          setSaccadeOffset({
            x: Number(((Math.random() - 0.5) * 1.45).toFixed(2)),
            y: Number(((Math.random() - 0.5) * 0.95).toFixed(2)),
          });
        }
        scheduleSaccade();
      }, wait);
    };

    scheduleSaccade();
    return () => window.clearTimeout(timer);
  }, [params.autonomousActivity, params.emotion, reducedMotion]);

  // Real-time spring follow-through physics for scarf, bell, ear tips & tail tip
  const physicsTargetRef = useRef({
    tilt: params.externalTilt ?? 0,
    isDragging: Boolean(params.isDragging),
    isSpeaking: Boolean(params.isSpeaking),
    mouthLevel: params.mouthLevel ?? 0,
    emotion: params.emotion,
    speed: params.preferences.animation_speed ?? 1.0,
  });
  physicsTargetRef.current = {
    tilt: params.externalTilt ?? 0,
    isDragging: Boolean(params.isDragging),
    isSpeaking: Boolean(params.isSpeaking),
    mouthLevel: params.mouthLevel ?? 0,
    emotion: params.emotion,
    speed: params.preferences.animation_speed ?? 1.0,
  };

  useEffect(() => {
    if (reducedMotion) {
      setSecondaryPhysics(ZERO_SPRINGS);
      return;
    }

    let earSpring: SpringNodeState = { value: 0, velocity: 0 };
    let tailSpring: SpringNodeState = { value: 0, velocity: 0 };
    let scarfSpring: SpringNodeState = { value: 0, velocity: 0 };
    let bellSpring: SpringNodeState = { value: 0, velocity: 0 };

    let rafId = 0;
    let lastTs = performance.now();
    let frameCounter = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;

      const cur = physicsTargetRef.current;
      const tSec = (now / 1000) * Math.max(0.4, cur.speed);
      const dragForce = cur.isDragging ? -cur.tilt * 0.85 : -cur.tilt * 0.35;
      const speakEnergy = cur.isSpeaking ? 0.5 + cur.mouthLevel * 3.5 : 0;
      const excitedEnergy = cur.emotion === 'excited' || cur.emotion === 'happy' ? 2.1 : 0.65;

      const earTarget = Math.sin(tSec * 2.0) * (1.2 + excitedEnergy * 0.85) + dragForce * 0.55 + speakEnergy * 0.5;
      const tailTarget = Math.sin(tSec * 3.1 - 0.8) * (3.6 + excitedEnergy * 1.1) + dragForce * 0.72;
      const scarfTarget = Math.sin(tSec * 1.8 - 0.55) * (1.8 + excitedEnergy * 0.5) + dragForce * 0.95;
      const bellTarget = Math.sin(tSec * 2.5 - 0.7) * (1.6 + excitedEnergy * 0.7) + dragForce * 1.15;

      earSpring = stepHarmonicSpring(earSpring, earTarget, 110, 12.5, dt);
      tailSpring = stepHarmonicSpring(tailSpring, tailTarget, 90, 9.8, dt);
      scarfSpring = stepHarmonicSpring(scarfSpring, scarfTarget, 78, 8.2, dt);
      bellSpring = stepHarmonicSpring(bellSpring, bellTarget, 135, 7.5, dt);

      frameCounter += 1;
      // Update React at ~30fps for smooth SVG follow-through without main-thread overhead
      if (frameCounter % 2 === 0) {
        setSecondaryPhysics({
          earTipLagDeg: Number(earSpring.value.toFixed(2)),
          tailTipLagDeg: Number(tailSpring.value.toFixed(2)),
          scarfLagDeg: Number(scarfSpring.value.toFixed(2)),
          bellLagDeg: Number(bellSpring.value.toFixed(2)),
        });
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [reducedMotion]);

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
    blinkSquash,
    winkLeftActive,
    bellImpulseKey,
    reducedMotion,
    saccadeOffset,
    secondaryPhysics,
  };
}
