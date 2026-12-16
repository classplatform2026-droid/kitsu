import { useEffect, useId, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { resolveKitsuPalette } from '../../services/companion/characterTheme';
import { compute25DHeadParallax } from '../../services/companion/naturalMotionPhysics';
import type { AutonomousActivityId } from '../../services/activity/autonomousActivityScheduler';
import type { AudioBeatTelemetry } from '../../services/companion/audioBeatEngine';
import type { AiActivityVisualState } from '../../services/companion/emotionAnimationEngine';
import type { GameReactionState } from '../../services/games/gameTypes';
import type { CharacterPreferences, KitsuEmotion, KitsuMoodKind } from '../../types/kitsu';
import { useEmotionChoreography } from './useEmotionChoreography';
import { KitsuTail, type IdleMicroAction } from './KitsuTail';
import { KitsuBody } from './KitsuBody';
import { KitsuPaws, type DeskTrashAnimState } from './KitsuPaws';
import { KitsuScarf } from './KitsuScarf';
import { KitsuBell } from './KitsuBell';
import { KitsuEars } from './KitsuEars';
import { KitsuHead } from './KitsuHead';
import { KitsuEyes } from './KitsuEyes';
import { KitsuEyebrows } from './KitsuEyebrows';
import { KitsuMouth } from './KitsuMouth';
import { KitsuAccessories } from './KitsuAccessories';

export type KitsuPetZone = 'head' | 'cheek' | 'paws';
export type KitsuParticleBurst = 'none' | 'hearts' | 'sparkles' | 'notes';
export type { AiActivityVisualState };

interface KitsuCharacterProps {
  emotion: KitsuEmotion;
  preferences: CharacterPreferences;
  isSpeaking?: boolean;
  isListening?: boolean;
  isInterrupted?: boolean;
  mouthLevel?: number;
  sizePx?: number;
  gazeOffset?: { x: number; y: number };
  externalTilt?: number;
  externalAction?: IdleMicroAction;
  autonomousActivity?: AutonomousActivityId;
  activityFacing?: -1 | 1;
  gameReaction?: GameReactionState;
  isDragging?: boolean;
  isPerched?: boolean;
  cursorPlayHeat?: number;
  curiosityTilt?: number;
  dragTrashState?: DeskTrashAnimState;
  audioBeat?: AudioBeatTelemetry | null;
  particleBurst?: KitsuParticleBurst;
  particleBurstKey?: number;
  bondLevel?: number;
  moodKind?: KitsuMoodKind;
  emotionIntensity?: number;
  aiActivityState?: AiActivityVisualState;
  onInteractClick?: () => void;
  onInteractZone?: (zone: KitsuPetZone, e: React.MouseEvent) => void;
  onPetZone?: (zone: KitsuPetZone) => void;
  onInteractDoubleClick?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  className?: string;
}

const NECK_PIVOT = { x: 124, y: 158 };
const HIP_PIVOT = { x: 124, y: 220 };
const IDLE_ACTIONS: IdleMicroAction[] = ['ear_perk', 'head_curious', 'happy_wag', 'stretch'];

export function KitsuCharacter({
  emotion,
  preferences,
  isSpeaking = false,
  isListening = false,
  isInterrupted = false,
  mouthLevel,
  sizePx,
  gazeOffset,
  externalTilt = 0,
  externalAction = 'none',
  autonomousActivity = 'idle',
  activityFacing = 1,
  gameReaction = 'idle',
  isDragging = false,
  isPerched = false,
  cursorPlayHeat = 0,
  curiosityTilt = 0,
  dragTrashState = 'none',
  audioBeat = null,
  particleBurst = 'none',
  particleBurstKey = 0,
  bondLevel,
  moodKind,
  emotionIntensity,
  aiActivityState = 'idle',
  onInteractClick,
  onInteractZone,
  onPetZone,
  onInteractDoubleClick,
  onContextMenu,
  className = '',
}: KitsuCharacterProps) {
  const uid = useId();
  const furGradId = `${uid}-fur-orange`;
  const tailGradId = `${uid}-tail-grad`;
  const scarfGradId = `${uid}-scarf-red`;
  const bellGradId = `${uid}-bell-gold`;
  const orbGradId = `${uid}-magic-orb-grad`;

  const [isHovered, setIsHovered] = useState(false);
  const [idleAction, setIdleAction] = useState<IdleMicroAction>('none');
  const [activityGaze, setActivityGaze] = useState({ x: 0, y: 0 });
  const petTrackRef = useRef<{ lastX: number; lastDir: number; reversals: number; lastTriggerAt: number }>({
    lastX: 0,
    lastDir: 0,
    reversals: 0,
    lastTriggerAt: 0,
  });

  const baseWidth = sizePx ?? Math.round(220 * (preferences.character_size || 1.0));

  const resolveZone = (clientY: number, rect: DOMRect): KitsuPetZone => {
    const relY = (clientY - rect.top) / Math.max(1, rect.height);
    if (relY < 0.44) return 'head';
    if (relY < 0.65) return 'cheek';
    return 'paws';
  };

  // Subtle ambient eye gaze for sit_relax, read_book, play_magic_orb
  useEffect(() => {
    if (
      autonomousActivity !== 'sit_relax' &&
      autonomousActivity !== 'read_book' &&
      autonomousActivity !== 'play_magic_orb'
    ) {
      setActivityGaze({ x: 0, y: 0 });
      return;
    }

    let step = 0;
    const updateGaze = () => {
      step += 1;
      if (autonomousActivity === 'read_book') {
        setActivityGaze({ x: step % 2 === 0 ? -1.4 : 1.4, y: 2.3 });
      } else if (autonomousActivity === 'play_magic_orb') {
        const positions = [
          { x: -2.2, y: 0.9 },
          { x: 0, y: -0.6 },
          { x: 2.2, y: 0.8 },
          { x: 0.4, y: 1.5 },
        ];
        setActivityGaze(positions[step % positions.length]);
      } else {
        const looks = [
          { x: -2.1, y: -0.3 },
          { x: 0, y: 0 },
          { x: 2.1, y: -0.4 },
          { x: 0.8, y: 0.6 },
        ];
        setActivityGaze(looks[step % looks.length]);
      }
    };

    updateGaze();
    const interval = window.setInterval(
      updateGaze,
      autonomousActivity === 'play_magic_orb' ? 950 : 2100
    );
    return () => window.clearInterval(interval);
  }, [autonomousActivity]);

  useEffect(() => {
    if (
      emotion !== 'neutral' ||
      isDragging ||
      isSpeaking ||
      autonomousActivity !== 'idle' ||
      (externalAction && externalAction !== 'none')
    ) {
      setIdleAction('none');
      return;
    }

    let triggerTimer: number;
    let resetTimer: number;

    const scheduleAction = () => {
      const delay = 6200 + Math.random() * 3400;
      triggerTimer = window.setTimeout(() => {
        const next = IDLE_ACTIONS[Math.floor(Math.random() * IDLE_ACTIONS.length)];
        setIdleAction(next);
        resetTimer = window.setTimeout(() => {
          setIdleAction('none');
          scheduleAction();
        }, 2200);
      }, delay);
    };

    scheduleAction();
    return () => {
      window.clearTimeout(triggerTimer);
      window.clearTimeout(resetTimer);
    };
  }, [emotion, isDragging, isSpeaking, externalAction, autonomousActivity]);

  const isCelebrating =
    gameReaction === 'celebrating' || gameReaction === 'winning' || dragTrashState === 'celebrating';
  const isTeasing = gameReaction === 'teasing';
  const isGameLosing = gameReaction === 'losing';
  const isGameThinking = gameReaction === 'thinking';
  const isInvited = gameReaction === 'invited';
  const isCursorCurious = cursorPlayHeat >= 0.42;

  const effectiveMicroAction: IdleMicroAction =
    externalAction && externalAction !== 'none'
      ? externalAction
      : dragTrashState === 'eating'
        ? 'happy_wag'
        : isCelebrating
          ? 'happy_wag'
          : isCursorCurious
            ? 'ear_perk'
            : isInvited
              ? 'ear_perk'
              : autonomousActivity === 'stretch_yawn'
                ? 'stretch'
                : autonomousActivity === 'play_tails'
                  ? 'happy_wag'
                  : autonomousActivity === 'sit_relax'
                    ? 'head_curious'
                    : autonomousActivity === 'seek_attention'
                      ? 'ear_perk'
                      : idleAction;

  const {
    rig,
    isBlinking,
    blinkSquash,
    bellImpulseKey,
    reducedMotion,
    saccadeOffset,
    secondaryPhysics,
  } = useEmotionChoreography({
    emotion,
    preferences,
    intensity: emotionIntensity,
    bondLevel,
    moodKind,
    isSpeaking,
    isListening,
    isInterrupted,
    mouthLevel,
    isDragging,
    isHovered,
    isPerched,
    cursorPlayHeat,
    externalTilt,
    autonomousActivity,
    gameReaction,
    dragTrashState,
    microAction: effectiveMicroAction,
    audioBeat,
    aiActivityState,
    particleBurstKey,
  });

  const palette = resolveKitsuPalette(preferences.fur_variant);
  const accessory = preferences.accessory ?? 'none';

  const speed = rig.speed;
  const effectiveEmotion = rig.effectiveEmotion;
  const isWalking = autonomousActivity === 'walk_room';
  const isNapping = autonomousActivity === 'nap';
  const isReading = autonomousActivity === 'read_book';
  const isOrbPlay = autonomousActivity === 'play_magic_orb';
  const isMusic = autonomousActivity === 'listen_music';
  const isCoding = autonomousActivity === 'coding_buddy';
  const isGaming = autonomousActivity === 'gaming_cheer';
  const isTea = autonomousActivity === 'cozy_tea';
  const isYawning = autonomousActivity === 'stretch_yawn' && !isSpeaking;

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

  const hasPointerGaze =
    gazeOffset && (Math.abs(gazeOffset.x) > 0.05 || Math.abs(gazeOffset.y) > 0.05);
  const resolvedGaze = hasPointerGaze ? gazeOffset : activityGaze;
  const eyeGaze = {
    x: Number((resolvedGaze.x + saccadeOffset.x).toFixed(2)),
    y: Number((resolvedGaze.y + saccadeOffset.y).toFixed(2)),
  };

  const gazeTilt = resolvedGaze ? resolvedGaze.x * 1.15 : 0;
  const cursorExtraTilt = preferences.head_tilting ? curiosityTilt * 0.7 : 0;
  const speakingTilt = isSpeaking ? ((mouthLevel ?? 0.35) - 0.25) * 4.5 : 0;
  const beatHeadTilt = beatActive && preferences.head_tilting && audioBeat ? audioBeat.headBobDeg : 0;
  const headTilt = rig.head.baseTilt + gazeTilt + cursorExtraTilt + speakingTilt + beatHeadTilt;

  const parallax = compute25DHeadParallax({
    gazeX: eyeGaze.x,
    gazeY: eyeGaze.y,
    headTiltDeg: headTilt,
    enabled: Boolean(preferences.head_tilting),
    reducedMotion,
  });

  const facingSign = isWalking && activityFacing === -1 ? -1 : 1;
  const cursorClass = /\bcursor-/.test(className) ? '' : 'cursor-pointer';

  return (
    <motion.div
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      className={`relative inline-flex items-center justify-center select-none ${cursorClass} ${className}`}
      style={{ width: baseWidth, height: baseWidth }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onPointerMove={(e) => {
        if (!onPetZone || isDragging) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const diff = e.clientX - petTrackRef.current.lastX;
        if (Math.abs(diff) > 5) {
          const dir = diff > 0 ? 1 : -1;
          if (petTrackRef.current.lastDir !== 0 && dir !== petTrackRef.current.lastDir) {
            petTrackRef.current.reversals += 1;
          }
          petTrackRef.current.lastDir = dir;
          petTrackRef.current.lastX = e.clientX;
          const now = Date.now();
          if (
            petTrackRef.current.reversals >= 3 &&
            now - petTrackRef.current.lastTriggerAt > 2400
          ) {
            petTrackRef.current.reversals = 0;
            petTrackRef.current.lastTriggerAt = now;
            onPetZone(resolveZone(e.clientY, rect));
          }
        }
      }}
      onClick={(e) => {
        if (onInteractZone) {
          const rect = e.currentTarget.getBoundingClientRect();
          onInteractZone(resolveZone(e.clientY, rect), e);
        }
        onInteractClick?.();
      }}
      onDoubleClick={onInteractDoubleClick}
      onContextMenu={onContextMenu}
      whileHover={reducedMotion ? undefined : { scale: 1.04 }}
      whileTap={reducedMotion ? undefined : { scale: 0.93 }}
      animate={{
        y: rig.body.floatY,
        rotate: externalTilt,
        scale: isDragging ? 1.06 : 1,
        scaleX: facingSign,
      }}
      transition={{
        y: {
          duration: rig.body.floatDuration,
          repeat: rig.body.floatY.length > 1 && !reducedMotion ? Infinity : 0,
          ease: beatActive ? 'easeOut' : 'easeInOut',
        },
        rotate: { type: 'spring', stiffness: 260, damping: 18 },
        scale: { duration: 0.16 },
        scaleX: { duration: 0.28, ease: 'easeInOut' },
      }}
      role="img"
      aria-label={`Kitsu fox companion expressing ${effectiveEmotion}`}
    >
      <svg
        viewBox="0 0 260 260"
        className="w-full h-full overflow-visible drop-shadow-[0_12px_26px_rgba(0,0,0,0.45)]"
      >
        <defs>
          <linearGradient id={furGradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={palette.furStops[0]} />
            <stop offset="65%" stopColor={palette.furStops[1]} />
            <stop offset="100%" stopColor={palette.furStops[2]} />
          </linearGradient>
          <linearGradient id={tailGradId} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={palette.furStops[2]} />
            <stop offset="65%" stopColor={palette.furStops[0]} />
            <stop offset="100%" stopColor={palette.tailTip} />
          </linearGradient>
          <linearGradient id={scarfGradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={palette.scarfStops[0]} />
            <stop offset="100%" stopColor={palette.scarfStops[1]} />
          </linearGradient>
          <radialGradient id={bellGradId} cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="55%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#B45309" />
          </radialGradient>
          <radialGradient id={orbGradId} cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#E0F2FE" />
            <stop offset="45%" stopColor="#60A5FA" />
            <stop offset="100%" stopColor="#2563EB" />
          </radialGradient>
        </defs>

        {/* Beat Sync Reactive Aura Halo Ring */}
        {beatActive && audioBeat && !reducedMotion && (
          <g className="pointer-events-none" transform="translate(124, 152)">
            <motion.circle
              cx="0"
              cy="0"
              r="98"
              fill="none"
              stroke={rig.body.auraColor}
              strokeWidth={audioBeat.dropActive ? 2.4 : 1.5}
              strokeDasharray={audioBeat.dropActive ? undefined : '8 10'}
              style={{ transformOrigin: '0px 0px' }}
              animate={{
                scale: Number(
                  (
                    0.96 +
                    audioBeat.bass * 0.08 +
                    audioBeat.beatPulse * 0.045 +
                    (audioBeat.dropActive ? 0.04 : 0)
                  ).toFixed(4)
                ),
                opacity: Number(
                  Math.min(
                    0.75,
                    0.16 + audioBeat.beatPulse * 0.34 + (audioBeat.dropActive ? 0.16 : 0)
                  ).toFixed(3)
                ),
              }}
              transition={{ duration: 0.08, ease: 'easeOut' }}
            />
            <motion.circle
              cx="0"
              cy="0"
              r="84"
              fill={rig.body.auraColor}
              style={{ transformOrigin: '0px 0px' }}
              animate={{
                scale: Number((0.97 + audioBeat.snarePulse * 0.05).toFixed(4)),
                opacity: Number(
                  Math.min(
                    0.22,
                    0.04 + audioBeat.energy * 0.1 + (audioBeat.dropActive ? 0.06 : 0)
                  ).toFixed(3)
                ),
              }}
              transition={{ duration: 0.09, ease: 'easeOut' }}
            />
            {audioBeat.hiHatPulse > 0.32 && (
              <g opacity={Number(Math.min(0.85, audioBeat.hiHatPulse * 0.85).toFixed(2))}>
                <circle cx="-78" cy="-64" r="2.2" fill={rig.tail.accentStroke} />
                <circle cx="82" cy="-58" r="2.6" fill={rig.tail.accentStroke} />
                <circle cx="74" cy="58" r="1.9" fill={rig.tail.accentStroke} />
              </g>
            )}
          </g>
        )}

        <g transform="translate(124, 242)">
          <motion.ellipse
            cx="0"
            cy={isPerched ? -12 : 0}
            rx={isPerched ? 46 : 56}
            ry={isPerched ? 4.5 : 8}
            fill={
              isDragging
                ? 'rgba(0,0,0,0.16)'
                : isPerched
                  ? 'rgba(0,0,0,0.22)'
                  : 'rgba(0,0,0,0.3)'
            }
            style={{ transformOrigin: '0px 0px' }}
            animate={{ scaleX: rig.body.shadowScaleX }}
            transition={{
              duration: rig.body.floatDuration,
              repeat: rig.body.shadowScaleX.length > 1 && !reducedMotion ? Infinity : 0,
              ease: 'easeInOut',
            }}
          />
        </g>

        <g transform={`translate(${HIP_PIVOT.x}, ${HIP_PIVOT.y})`}>
          <motion.g
            style={{ transformOrigin: '0px 0px' }}
            animate={{
              scaleX: rig.body.squashX,
              scaleY: rig.body.squashY,
              x: reducedMotion ? 0 : rig.body.weightShiftX,
              rotate: reducedMotion ? 0 : rig.body.leanAngles,
            }}
            transition={
              reducedMotion
                ? { duration: 0 }
                : beatActive
                  ? { duration: 0.09, ease: 'easeOut' }
                  : {
                      scaleX: {
                        duration: rig.body.squashDuration,
                        repeat:
                          Array.isArray(rig.body.squashX) && rig.body.squashX.length > 1
                            ? Infinity
                            : 0,
                        ease: 'easeInOut',
                      },
                      scaleY: {
                        duration: rig.body.squashDuration,
                        repeat:
                          Array.isArray(rig.body.squashY) && rig.body.squashY.length > 1
                            ? Infinity
                            : 0,
                        ease: 'easeInOut',
                      },
                      x: {
                        duration: rig.body.weightShiftDuration,
                        repeat: rig.body.weightShiftX.length > 1 ? Infinity : 0,
                        ease: 'easeInOut',
                      },
                      rotate: {
                        duration: rig.body.weightShiftDuration,
                        repeat: rig.body.leanAngles.length > 1 ? Infinity : 0,
                        ease: 'easeInOut',
                      },
                    }
            }
          >
            <g transform={`translate(${-HIP_PIVOT.x}, ${-HIP_PIVOT.y})`}>
              <g transform={`translate(${parallax.tailCounterX}, 0)`}>
                <KitsuTail
                  emotion={effectiveEmotion}
                  enabled={Boolean(preferences.tail_wagging)}
                  speed={speed}
                  tailGradId={tailGradId}
                  palette={palette}
                  tipLagDeg={secondaryPhysics.tailTipLagDeg}
                  microAction={effectiveMicroAction}
                  autonomousActivity={autonomousActivity}
                  audioBeat={beatActive ? audioBeat : null}
                  rigAngles={rig.tail.angles}
                  rigDuration={rig.tail.duration}
                  rigPlushFlex={rig.tail.plushFlex}
                  spiritTailCount={rig.tail.spiritTailCount}
                  spiritTailOpacity={rig.tail.spiritTailOpacity}
                  accentStroke={rig.tail.accentStroke}
                  accentOpacity={rig.tail.accentOpacity}
                  reducedMotion={reducedMotion}
                />
              </g>

              <g transform={`translate(${HIP_PIVOT.x}, ${HIP_PIVOT.y})`}>
                <motion.g
                  style={{ transformOrigin: '0px 0px' }}
                  animate={{ scaleY: rig.head.breathScaleY }}
                  transition={{
                    duration: rig.head.breathDuration,
                    repeat: rig.head.breathScaleY.length > 1 && !reducedMotion ? Infinity : 0,
                    ease: 'easeInOut',
                  }}
                >
                  <g transform={`translate(${-HIP_PIVOT.x}, ${-HIP_PIVOT.y})`}>
                    <KitsuBody
                      emotion={effectiveEmotion}
                      furGradId={furGradId}
                      palette={palette}
                      squishY={rig.body.squishY}
                      squishScaleY={rig.body.squishScaleY}
                      auraColor={rig.body.auraColor}
                      auraOpacity={rig.body.auraOpacity}
                      reducedMotion={reducedMotion}
                    />
                    <KitsuPaws
                      emotion={effectiveEmotion}
                      speed={speed}
                      furGradId={furGradId}
                      palette={palette}
                      microAction={effectiveMicroAction}
                      autonomousActivity={autonomousActivity}
                      gameReaction={gameReaction}
                      audioBeat={beatActive ? audioBeat : null}
                      isPerched={isPerched}
                      dragTrashState={dragTrashState}
                      pawToCheek={rig.paws.pawToCheek}
                      chinRest={rig.paws.chinRest}
                      awaitingWave={rig.paws.awaitingWave}
                      reducedMotion={reducedMotion}
                    />
                    <KitsuScarf
                      emotion={effectiveEmotion}
                      speed={speed}
                      scarfGradId={scarfGradId}
                      palette={palette}
                      swayAngles={rig.scarfAndBell.scarfSwayAngles}
                      duration={rig.scarfAndBell.scarfDuration}
                      springLagDeg={secondaryPhysics.scarfLagDeg}
                      reducedMotion={reducedMotion}
                    />
                    <KitsuBell
                      emotion={effectiveEmotion}
                      speed={speed}
                      bellGradId={bellGradId}
                      jingleAngles={rig.scarfAndBell.bellJingleAngles}
                      duration={rig.scarfAndBell.bellDuration}
                      springLagDeg={secondaryPhysics.bellLagDeg}
                      bellImpulseActive={rig.scarfAndBell.bellImpulseActive}
                      bellImpulseKey={bellImpulseKey}
                      reducedMotion={reducedMotion}
                    />
                  </g>
                </motion.g>
              </g>

              <g transform={`translate(${NECK_PIVOT.x}, ${NECK_PIVOT.y})`}>
                <motion.g
                  style={{ transformOrigin: '0px 0px' }}
                  animate={{
                    rotate:
                      isTeasing && !reducedMotion
                        ? [headTilt - 7, headTilt + 7, headTilt - 7]
                        : headTilt,
                    y: rig.head.breathY,
                  }}
                  transition={{
                    rotate:
                      isTeasing && !reducedMotion
                        ? { duration: 0.95 / speed, repeat: Infinity, ease: 'easeInOut' }
                        : beatActive
                          ? { duration: 0.09, ease: 'easeOut' }
                          : { type: 'spring', stiffness: 210, damping: 16 },
                    y:
                      beatActive && preferences.head_tilting
                        ? { duration: 0.09, ease: 'easeOut' }
                        : {
                            duration: rig.head.breathDuration,
                            repeat:
                              Array.isArray(rig.head.breathY) &&
                              rig.head.breathY.length > 1 &&
                              !reducedMotion
                                ? Infinity
                                : 0,
                            ease: 'easeInOut',
                          },
                  }}
                >
                  <g transform={`translate(${-NECK_PIVOT.x}, ${-NECK_PIVOT.y})`}>
                    {/* Back depth layer: Ears counter-shift slightly with 2.5D head parallax */}
                    <g transform={`translate(${parallax.earsX}, ${parallax.earsY})`}>
                      <KitsuEars
                        emotion={effectiveEmotion}
                        enabled={Boolean(preferences.ear_movement)}
                        speed={speed}
                        furGradId={furGradId}
                        palette={palette}
                        tipLagDeg={secondaryPhysics.earTipLagDeg}
                        microAction={effectiveMicroAction}
                        isListening={isListening || isCursorCurious}
                        isInterrupted={isInterrupted}
                        audioBeat={beatActive ? audioBeat : null}
                        leftAngles={rig.ears.leftAngles}
                        rightAngles={rig.ears.rightAngles}
                        duration={rig.ears.duration}
                        asymmetricalPerk={rig.ears.asymmetricalPerk}
                        reducedMotion={reducedMotion}
                      />
                    </g>

                    {/* Mid depth layer: Head silhouette, crown highlight & head accessories */}
                    <g transform={`translate(${parallax.headX}, ${parallax.headY})`}>
                      <KitsuHead
                        emotion={effectiveEmotion}
                        furGradId={furGradId}
                        palette={palette}
                        accessory={accessory}
                        blushOpacity={rig.head.blushOpacity}
                        blushScale={rig.head.blushScale}
                        shyLinesOpacity={rig.head.shyLinesOpacity}
                        angryTintOpacity={rig.head.angryTintOpacity}
                        rimGlowColor={rig.head.rimGlowColor}
                        rimGlowOpacity={rig.head.rimGlowOpacity}
                        faceParallax={{
                          x: parallax.faceX - parallax.headX,
                          y: parallax.faceY - parallax.headY,
                          scaleX: parallax.faceScaleX,
                        }}
                        reducedMotion={reducedMotion}
                      />
                    </g>

                    {/* Front depth layer: Inner face (eyes, brows, nose/mouth, face eyewear) */}
                    <g
                      transform={`translate(${124 + parallax.faceX}, ${116 + parallax.faceY}) scale(${parallax.faceScaleX}, 1) translate(-124, -116)`}
                    >
                      <KitsuEyes
                        emotion={effectiveEmotion}
                        isBlinking={isBlinking}
                        blinkSquash={blinkSquash}
                        gazeOffset={eyeGaze}
                        eyeMode={rig.eyes.mode}
                        pupilScale={rig.eyes.pupilScale}
                        eyelidDroop={rig.eyes.eyelidDroop}
                        baseLookX={rig.eyes.baseLookX}
                        baseLookY={rig.eyes.baseLookY}
                        excitedSparkle={rig.eyes.excitedSparkle}
                        tearShimmer={rig.eyes.tearShimmer}
                        caringWarmth={rig.eyes.caringWarmth}
                        palette={palette}
                        reducedMotion={reducedMotion}
                      />
                      <KitsuEyebrows
                        emotion={effectiveEmotion}
                        leftPath={rig.eyebrows.leftPath}
                        rightPath={rig.eyebrows.rightPath}
                        liftY={rig.eyebrows.liftY}
                        palette={palette}
                        reducedMotion={reducedMotion}
                      />
                      <KitsuMouth
                        emotion={effectiveEmotion}
                        isSpeaking={isSpeaking}
                        mouthLevel={mouthLevel}
                        isYawning={isYawning}
                        isCatchingFile={dragTrashState === 'hovering'}
                        isEatingSnack={dragTrashState === 'eating'}
                        reducedMotion={reducedMotion}
                      />
                      <KitsuAccessories
                        accessory={accessory}
                        layer="face"
                        reducedMotion={reducedMotion}
                      />
                    </g>
                  </g>
                </motion.g>
              </g>
            </g>
          </motion.g>
        </g>

        {/* Prop: Holographic AI / Tool / Approval Indicator */}
        {rig.aiOverlay.showHoloOrb && (
          <motion.g
            initial={{ opacity: 0, scale: 0.7 }}
            animate={
              reducedMotion
                ? { opacity: 0.95, scale: 1 }
                : { opacity: [0.8, 1, 0.8], y: [0, -3.5, 0], scale: 1 }
            }
            transition={{ duration: 1.4 / speed, repeat: reducedMotion ? 0 : Infinity, ease: 'easeInOut' }}
            style={{ transformOrigin: '198px 142px' }}
          >
            <circle
              cx="198"
              cy="142"
              r="11.5"
              fill="rgba(22, 26, 34, 0.88)"
              stroke={rig.aiOverlay.badgeColor}
              strokeWidth="1.9"
            />
            {aiActivityState === 'awaiting_approval' ? (
              <>
                <rect x="196.4" y="135.5" width="3.2" height="7.5" rx="1.4" fill="#FBBF24" />
                <circle cx="198" cy="146.5" r="1.7" fill="#FBBF24" />
              </>
            ) : (
              <motion.path
                d="M 198 135 L 199.9 140.1 L 205 142 L 199.9 143.9 L 198 149 L 196.1 143.9 L 191 142 L 196.1 140.1 Z"
                fill="#42C98A"
                animate={reducedMotion ? undefined : { rotate: [0, 180, 360] }}
                transition={{ duration: 2.8, repeat: Infinity, ease: 'linear' }}
                style={{ transformOrigin: '198px 142px' }}
              />
            )}
          </motion.g>
        )}

        {/* Prop: Cute Open Storybook during read_book */}
        {isReading && (
          <motion.g
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: [0, -2, 0] }}
            transition={{
              opacity: { duration: 0.3 },
              y: { duration: 2.6 / speed, repeat: Infinity, ease: 'easeInOut' },
            }}
          >
            <path
              d="M 94 190 Q 109 185 124 191 Q 139 185 154 190 L 152 218 Q 138 214 124 219 Q 110 214 96 218 Z"
              fill="#2563EB"
              stroke="#1E3A8A"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d="M 97 192 Q 110 188 124 193 L 124 216 Q 110 212 98 215 Z"
              fill="#FFFDF5"
              stroke="#CBD5E1"
              strokeWidth="1.2"
            />
            <path
              d="M 151 192 Q 138 188 124 193 L 124 216 Q 138 212 150 215 Z"
              fill="#FFF8EE"
              stroke="#CBD5E1"
              strokeWidth="1.2"
            />
            <path
              d="M 103 198 L 118 197 M 103 203 L 118 202 M 103 208 L 115 207"
              stroke="#94A3B8"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            <path
              d="M 130 197 L 145 198 M 130 202 L 145 203 M 133 207 L 145 208"
              stroke="#94A3B8"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            <path d="M 124 216 L 122 224 L 124 222 L 126 224 Z" fill="#FBBF24" />
          </motion.g>
        )}

        {/* Prop: Cute Fox Over-Ear Headphones + Floating Notes during listen_music */}
        {isMusic && (
          <g>
            <motion.g
              animate={{ rotate: [-2.5, 2.5, -2.5], y: [0, -1.5, 0] }}
              transition={{ duration: 0.72 / speed, repeat: Infinity, ease: 'easeInOut' }}
              style={{ transformOrigin: '124px 104px' }}
            >
              <path
                d="M 74 102 C 74 58, 174 58, 174 102"
                fill="none"
                stroke="#2563EB"
                strokeWidth="5.5"
                strokeLinecap="round"
              />
              <rect x="65" y="96" width="13" height="24" rx="6" fill="#1E293B" stroke="#3B82F6" strokeWidth="2" />
              <circle cx="71.5" cy="108" r="3.4" fill="#60A5FA" />
              <rect x="170" y="96" width="13" height="24" rx="6" fill="#1E293B" stroke="#3B82F6" strokeWidth="2" />
              <circle cx="176.5" cy="108" r="3.4" fill="#60A5FA" />
            </motion.g>
            <motion.text
              x="44"
              y="72"
              fill="#60A5FA"
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontSize="16"
              fontWeight="700"
              animate={{ y: [0, -10, 0], opacity: [0.45, 1, 0.45] }}
              transition={{ duration: 1.4 / speed, repeat: Infinity, ease: 'easeInOut' }}
            >
              ♪
            </motion.text>
            <motion.text
              x="194"
              y="62"
              fill="#FBBF24"
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontSize="17"
              fontWeight="700"
              animate={{ y: [0, -12, 0], opacity: [0.35, 1, 0.35] }}
              transition={{ duration: 1.6 / speed, delay: 0.35, repeat: Infinity, ease: 'easeInOut' }}
            >
              ♫
            </motion.text>
          </g>
        )}

        {/* Prop: Mini Glowing Fox Laptop during coding_buddy */}
        {isCoding && (
          <motion.g
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: [0, -1.5, 0] }}
            transition={{
              opacity: { duration: 0.25 },
              y: { duration: 1.8 / speed, repeat: Infinity, ease: 'easeInOut' },
            }}
          >
            <rect x="94" y="182" width="60" height="32" rx="4" fill="#1E293B" stroke="#475569" strokeWidth="2" />
            <rect x="98" y="186" width="52" height="24" rx="2" fill="#0F172A" />
            <path d="M 103 192 L 121 192 M 103 197 L 134 197 M 103 202 L 126 202" stroke="#60A5FA" strokeWidth="2" strokeLinecap="round" />
            <path d="M 126 192 L 143 192 M 131 202 L 145 202" stroke="#42C98A" strokeWidth="2" strokeLinecap="round" />
            <circle cx="124" cy="184" r="1.4" fill="#94A3B8" />
            <path d="M 88 214 L 160 214 L 165 220 L 83 220 Z" fill="#334155" stroke="#475569" strokeWidth="1.5" strokeLinejoin="round" />
          </motion.g>
        )}

        {/* Prop: Cute Mini Gamepad during gaming_cheer */}
        {isGaming && (
          <motion.g
            animate={{ rotate: [-4, 4, -4], y: [0, -2.5, 0] }}
            transition={{ duration: 0.56 / speed, repeat: Infinity, ease: 'easeInOut' }}
            style={{ transformOrigin: '124px 202px' }}
          >
            <path
              d="M 101 194 Q 124 191 147 194 Q 154 202 149 212 Q 142 215 137 207 L 111 207 Q 106 215 99 212 Q 94 202 101 194 Z"
              fill="#1E293B"
              stroke="#60A5FA"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <path d="M 107 198 L 107 204 M 104 201 L 110 201" stroke="#E2E8F0" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="137" cy="199" r="1.8" fill="#42C98A" />
            <circle cx="142" cy="202" r="1.8" fill="#F06D78" />
            <circle cx="137" cy="204" r="1.8" fill="#60A5FA" />
          </motion.g>
        )}

        {/* Prop: Warm Ceramic Teacup during cozy_tea */}
        {isTea && (
          <motion.g
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: [0, -1.5, 0] }}
            transition={{
              opacity: { duration: 0.25 },
              y: { duration: 2.4 / speed, repeat: Infinity, ease: 'easeInOut' },
            }}
          >
            <path d="M 135 196 C 142 196, 142 206, 135 206" fill="none" stroke="#CBD5E1" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M 111 193 L 137 193 L 134 212 C 134 215, 114 215, 114 212 Z" fill="#FFFDF5" stroke="#94A3B8" strokeWidth="1.8" strokeLinejoin="round" />
            <rect x="113" y="199" width="22" height="4" fill="#F06D78" opacity="0.8" />
            <motion.path
              d="M 118 189 Q 116 184 119 179 M 126 189 Q 129 184 126 179"
              fill="none"
              stroke="#E2E8F0"
              strokeWidth="1.6"
              strokeLinecap="round"
              animate={{ y: [0, -4, 0], opacity: [0.35, 0.85, 0.35] }}
              transition={{ duration: 1.9 / speed, repeat: Infinity, ease: 'easeInOut' }}
            />
          </motion.g>
        )}

        {/* Prop: Floating Fox-Fire Magical Orb during play_magic_orb */}
        {isOrbPlay && (
          <motion.g
            animate={{
              x: [-24, 0, 24, 0, -24],
              y: [4, -14, 3, 10, 4],
            }}
            transition={{
              duration: 3.4 / speed,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
          >
            <motion.circle
              cx="124"
              cy="176"
              r="18"
              fill="rgba(96, 165, 250, 0.24)"
              animate={{ scale: [0.9, 1.2, 0.9], opacity: [0.35, 0.75, 0.35] }}
              transition={{ duration: 1.4 / speed, repeat: Infinity, ease: 'easeInOut' }}
              style={{ transformOrigin: '124px 176px' }}
            />
            <circle
              cx="124"
              cy="176"
              r="10.5"
              fill={`url(#${orbGradId})`}
              stroke="#E0F2FE"
              strokeWidth="1.6"
            />
            <circle cx="120.5" cy="172.5" r="3" fill="#FFFFFF" opacity="0.9" />
            <motion.circle
              cx="134"
              cy="166"
              r="2.2"
              fill="#FEF08A"
              animate={{ opacity: [0.2, 1, 0.2], scale: [0.7, 1.3, 0.7] }}
              transition={{ duration: 1.1 / speed, repeat: Infinity, ease: 'easeInOut' }}
              style={{ transformOrigin: '134px 166px' }}
            />
          </motion.g>
        )}

        {(effectiveEmotion === 'excited' || effectiveEmotion === 'happy' || effectiveMicroAction === 'happy_wag' || isCelebrating || isInvited) && (
          <g fill="#FBBF24">
            <motion.path
              d="M 52 70 L 54.5 76.5 L 61 79 L 54.5 81.5 L 52 88 L 49.5 81.5 L 43 79 L 49.5 76.5 Z"
              style={{ transformOrigin: '52px 79px' }}
              animate={reducedMotion ? { opacity: 0.7 } : { opacity: [0.3, 1, 0.3], scale: [0.75, 1.12, 0.75] }}
              transition={{ duration: 1.35 / speed, repeat: reducedMotion ? 0 : Infinity, ease: 'easeInOut' }}
            />
            <motion.path
              d="M 196 60 L 198 65 L 203 67 L 198 69 L 196 74 L 194 69 L 189 67 L 194 65 Z"
              style={{ transformOrigin: '196px 67px' }}
              animate={reducedMotion ? { opacity: 0.7 } : { opacity: [0.25, 0.95, 0.25], scale: [0.7, 1.15, 0.7] }}
              transition={{ duration: 1.35 / speed, delay: 0.45, repeat: reducedMotion ? 0 : Infinity, ease: 'easeInOut' }}
            />
          </g>
        )}

        {isCelebrating && (
          <g>
            <motion.circle
              cx="68"
              cy="46"
              r="3.2"
              fill="#5BA2FF"
              animate={{ y: [4, -10, 4], opacity: [0.3, 1, 0.3] }}
              transition={{ duration: 0.95 / speed, repeat: Infinity, ease: 'easeInOut' }}
            />
            <motion.circle
              cx="188"
              cy="44"
              r="3.2"
              fill="#F06D78"
              animate={{ y: [-6, 6, -6], opacity: [0.35, 1, 0.35] }}
              transition={{ duration: 0.95 / speed, delay: 0.25, repeat: Infinity, ease: 'easeInOut' }}
            />
            <motion.circle
              cx="124"
              cy="30"
              r="3"
              fill="#42C98A"
              animate={{ scale: [0.7, 1.35, 0.7], opacity: [0.35, 1, 0.35] }}
              transition={{ duration: 0.85 / speed, repeat: Infinity, ease: 'easeInOut' }}
              style={{ transformOrigin: '124px 30px' }}
            />
          </g>
        )}

        {isTeasing && (
          <motion.text
            x="182"
            y="62"
            fill="#FBBF24"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize="18"
            fontWeight="700"
            animate={{ y: [0, -7, 0], rotate: [-8, 10, -8], opacity: [0.6, 1, 0.6] }}
            transition={{ duration: 1.1 / speed, repeat: Infinity, ease: 'easeInOut' }}
          >
            ♪
          </motion.text>
        )}

        {isGameLosing && (
          <motion.path
            d="M 176 74 C 176 74, 181 82, 181 86 A 5 5 0 1 1 171 86 C 171 82, 176 74, 176 74 Z"
            fill="#60A5FA"
            stroke="#2563EB"
            strokeWidth="1.2"
            animate={{ y: [0, 6, 0], opacity: [0.55, 1, 0.55] }}
            transition={{ duration: 1.4 / speed, repeat: Infinity, ease: 'easeInOut' }}
          />
        )}

        {(effectiveEmotion === 'thinking' || isGameThinking) && !isReading && (
          <g fill="#5BA2FF">
            <motion.circle
              cx="186"
              cy="64"
              r="3.4"
              animate={reducedMotion ? { opacity: 0.8 } : { opacity: [0.35, 0.95, 0.35], y: [0, -2, 0] }}
              transition={{ duration: 1.4 / speed, repeat: reducedMotion ? 0 : Infinity, ease: 'easeInOut' }}
            />
            <motion.circle
              cx="196"
              cy="54"
              r="4.6"
              animate={reducedMotion ? { opacity: 0.8 } : { opacity: [0.35, 0.95, 0.35], y: [0, -2.5, 0] }}
              transition={{ duration: 1.4 / speed, delay: 0.22, repeat: reducedMotion ? 0 : Infinity, ease: 'easeInOut' }}
            />
            <motion.circle
              cx="208"
              cy="42"
              r="5.8"
              animate={reducedMotion ? { opacity: 0.85 } : { opacity: [0.35, 1, 0.35], y: [0, -3, 0] }}
              transition={{ duration: 1.4 / speed, delay: 0.44, repeat: reducedMotion ? 0 : Infinity, ease: 'easeInOut' }}
            />
          </g>
        )}

        {(effectiveEmotion === 'sleepy' || isNapping) && (
          <g fill="#929DAD" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="700">
            <motion.text
              x="176"
              y="66"
              fontSize="14"
              animate={reducedMotion ? { opacity: 0.7 } : { y: [0, -7], opacity: [0.25, 0.95, 0.15] }}
              transition={{ duration: 2.2 / speed, repeat: reducedMotion ? 0 : Infinity, ease: 'easeOut' }}
            >
              z
            </motion.text>
            <motion.text
              x="188"
              y="54"
              fontSize="18"
              animate={reducedMotion ? { opacity: 0.85 } : { y: [0, -10], opacity: [0.15, 1, 0.1] }}
              transition={{ duration: 2.2 / speed, delay: 0.55, repeat: reducedMotion ? 0 : Infinity, ease: 'easeOut' }}
            >
              Z
            </motion.text>
          </g>
        )}

        {effectiveEmotion === 'angry' && (
          <motion.path
            d="M 172 60 L 177 65 L 182 60 M 172 70 L 177 65 L 182 70"
            fill="none"
            stroke="#F06D78"
            strokeWidth="2.5"
            strokeLinecap="round"
            style={{ transformOrigin: '177px 65px' }}
            animate={reducedMotion ? { scale: 1 } : { scale: [0.92, 1.16, 0.92] }}
            transition={{ duration: 0.55 / speed, repeat: reducedMotion ? 0 : Infinity, ease: 'easeInOut' }}
          />
        )}

        {effectiveEmotion === 'surprised' && (
          <motion.g
            fill="#FBBF24"
            animate={reducedMotion ? { y: 0 } : { y: [0, -5, 0] }}
            transition={{ duration: 0.7 / speed, repeat: reducedMotion ? 0 : Infinity, ease: 'easeInOut' }}
          >
            <rect x="185" y="42" width="4.2" height="16" rx="2" />
            <circle cx="187.1" cy="64" r="2.5" />
          </motion.g>
        )}

        {effectiveEmotion === 'caring' && (
          <motion.path
            d="M 184 58 C 184 54, 190 54, 190 58 C 190 54, 196 54, 196 58 C 196 64, 190 68, 190 68 C 190 68, 184 64, 184 58 Z"
            fill="#F06D78"
            style={{ transformOrigin: '190px 61px' }}
            animate={reducedMotion ? { opacity: 0.9 } : { y: [0, -8, 0], scale: [0.95, 1.12, 0.95], opacity: [0.75, 1, 0.75] }}
            transition={{ duration: 1.6 / speed, repeat: reducedMotion ? 0 : Infinity, ease: 'easeInOut' }}
          />
        )}

        {/* Touch / Petting Particle Burst Overlay */}
        {particleBurst === 'hearts' && (
          <g key={`hearts-${particleBurstKey}`}>
            {[
              { x: 66, y: 82, delay: 0 },
              { x: 124, y: 42, delay: 0.08 },
              { x: 184, y: 80, delay: 0.14 },
            ].map((item, idx) => (
              <motion.path
                key={idx}
                d={`M ${item.x - 5} ${item.y} C ${item.x - 5} ${item.y - 4}, ${item.x} ${item.y - 4}, ${item.x} ${item.y} C ${item.x} ${item.y - 4}, ${item.x + 5} ${item.y - 4}, ${item.x + 5} ${item.y} C ${item.x + 5} ${item.y + 5}, ${item.x} ${item.y + 8}, ${item.x} ${item.y + 8} C ${item.x} ${item.y + 8}, ${item.x - 5} ${item.y + 5}, ${item.x - 5} ${item.y} Z`}
                fill="#F06D78"
                initial={{ opacity: 0, y: 6, scale: 0.6 }}
                animate={{ opacity: [0, 1, 0], y: [6, -18, -32], scale: [0.6, 1.15, 0.85] }}
                transition={{ duration: 1.05, delay: item.delay, ease: 'easeOut' }}
              />
            ))}
          </g>
        )}

        {particleBurst === 'sparkles' && (
          <g key={`sparkles-${particleBurstKey}`} fill="#FBBF24">
            {[
              { x: 64, y: 74, delay: 0 },
              { x: 124, y: 36, delay: 0.06 },
              { x: 188, y: 72, delay: 0.12 },
            ].map((item, idx) => (
              <motion.path
                key={idx}
                d={`M ${item.x} ${item.y - 7} L ${item.x + 2} ${item.y - 2} L ${item.x + 7} ${item.y} L ${item.x + 2} ${item.y + 2} L ${item.x} ${item.y + 7} L ${item.x - 2} ${item.y + 2} L ${item.x - 7} ${item.y} L ${item.x - 2} ${item.y - 2} Z`}
                initial={{ opacity: 0, scale: 0.5, y: 4 }}
                animate={{ opacity: [0, 1, 0], scale: [0.5, 1.25, 0.7], y: [4, -14, -24] }}
                transition={{ duration: 0.95, delay: item.delay, ease: 'easeOut' }}
              />
            ))}
          </g>
        )}

        {particleBurst === 'notes' && (
          <g key={`notes-${particleBurstKey}`} fill="#60A5FA" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="700">
            {[
              { x: 70, y: 78, glyph: '♪', delay: 0 },
              { x: 182, y: 74, glyph: '♫', delay: 0.1 },
            ].map((item, idx) => (
              <motion.text
                key={idx}
                x={item.x}
                y={item.y}
                fontSize="16"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: [0, 1, 0], y: [6, -16, -28] }}
                transition={{ duration: 1.05, delay: item.delay, ease: 'easeOut' }}
              >
                {item.glyph}
              </motion.text>
            ))}
          </g>
        )}

        {beatActive && audioBeat && audioBeat.beatPulse > 0.35 && !isMusic && (
          <g pointerEvents="none">
            <text
              x="44"
              y={70 - Math.round(audioBeat.beatPulse * 6)}
              fill={
                audioBeat.vibe === 'match'
                  ? '#FBBF24'
                  : audioBeat.vibe === 'cinema'
                    ? '#F472B6'
                    : '#60A5FA'
              }
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontSize="14"
              fontWeight="700"
              opacity={Math.min(0.95, 0.4 + audioBeat.beatPulse * 0.55)}
            >
              {audioBeat.vibe === 'match' ? '✦' : audioBeat.vibe === 'cinema' ? '◈' : '♪'}
            </text>
            <text
              x="194"
              y={60 - Math.round(audioBeat.beatPulse * 8)}
              fill={
                audioBeat.vibe === 'match'
                  ? '#FBBF24'
                  : audioBeat.vibe === 'cinema'
                    ? '#F472B6'
                    : '#60A5FA'
              }
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontSize="15"
              fontWeight="700"
              opacity={Math.min(0.95, 0.35 + audioBeat.beatPulse * 0.55)}
            >
              {audioBeat.vibe === 'match' ? '★' : audioBeat.vibe === 'cinema' ? '✦' : '♫'}
            </text>
          </g>
        )}

        {/* Prop: Drag-to-Recycle-Bin Catch Halo & Snack Munch Animation */}
        {dragTrashState === 'hovering' && (
          <motion.circle
            cx="124"
            cy="158"
            r="68"
            fill="rgba(54, 139, 255, 0.1)"
            stroke="#5BA2FF"
            strokeWidth="2.2"
            strokeDasharray="7 5"
            animate={{ rotate: [0, 360], scale: [0.97, 1.04, 0.97] }}
            transition={{
              rotate: { duration: 8, repeat: Infinity, ease: 'linear' },
              scale: { duration: 0.9, repeat: Infinity, ease: 'easeInOut' },
            }}
            style={{ transformOrigin: '124px 158px' }}
          />
        )}

        {dragTrashState === 'eating' && (
          <motion.g
            initial={{ y: -22, scale: 1.05, opacity: 1 }}
            animate={{ y: [0, 10, 18], scale: [1, 0.65, 0.1], opacity: [1, 0.95, 0] }}
            transition={{ duration: 0.72, ease: 'easeInOut' }}
            style={{ transformOrigin: '124px 156px' }}
          >
            <rect
              x="113"
              y="142"
              width="22"
              height="26"
              rx="3"
              fill="#E8F0FF"
              stroke="#368BFF"
              strokeWidth="1.8"
            />
            <path d="M 118 150 L 130 150 M 118 156 L 128 156 M 118 162 L 125 162" stroke="#5BA2FF" strokeWidth="1.6" strokeLinecap="round" />
          </motion.g>
        )}
      </svg>
    </motion.div>
  );
}
