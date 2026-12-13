import { useEffect, useId, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { AutonomousActivityId } from '../../services/activity/autonomousActivityScheduler';
import type { AudioBeatTelemetry } from '../../services/companion/audioBeatEngine';
import type { GameReactionState } from '../../services/games/gameTypes';
import type { CharacterPreferences, KitsuEmotion } from '../../types/kitsu';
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

export type KitsuPetZone = 'head' | 'cheek' | 'paws';
export type KitsuParticleBurst = 'none' | 'hearts' | 'sparkles' | 'notes';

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

  const [isBlinking, setIsBlinking] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [idleAction, setIdleAction] = useState<IdleMicroAction>('none');
  const [activityGaze, setActivityGaze] = useState({ x: 0, y: 0 });
  const petTrackRef = useRef<{ lastX: number; lastDir: number; reversals: number; lastTriggerAt: number }>({
    lastX: 0,
    lastDir: 0,
    reversals: 0,
    lastTriggerAt: 0,
  });

  const speed = Math.max(0.3, preferences.animation_speed || 1.0);
  const baseWidth = sizePx ?? Math.round(220 * (preferences.character_size || 1.0));

  const resolveZone = (clientY: number, rect: DOMRect): KitsuPetZone => {
    const relY = (clientY - rect.top) / Math.max(1, rect.height);
    if (relY < 0.44) return 'head';
    if (relY < 0.65) return 'cheek';
    return 'paws';
  };

  useEffect(() => {
    if (!preferences.blinking) {
      setIsBlinking(false);
      return;
    }
    let timer: number;
    let unblinkTimer: number;
    const scheduleBlink = () => {
      const delay = 2400 + Math.random() * 2300;
      timer = window.setTimeout(() => {
        setIsBlinking(true);
        unblinkTimer = window.setTimeout(() => {
          setIsBlinking(false);
          scheduleBlink();
        }, 135);
      }, delay);
    };
    scheduleBlink();
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(unblinkTimer);
    };
  }, [preferences.blinking]);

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

  const isWalking = autonomousActivity === 'walk_room';
  const isNapping = autonomousActivity === 'nap';
  const isReading = autonomousActivity === 'read_book';
  const isOrbPlay = autonomousActivity === 'play_magic_orb';
  const isMusic = autonomousActivity === 'listen_music';
  const isCoding = autonomousActivity === 'coding_buddy';
  const isGaming = autonomousActivity === 'gaming_cheer';
  const isTea = autonomousActivity === 'cozy_tea';
  const isYawning = autonomousActivity === 'stretch_yawn' && !isSpeaking;

  const isHappyHop =
    emotion === 'excited' ||
    effectiveMicroAction === 'happy_wag' ||
    isCelebrating ||
    isMusic ||
    isGaming;

  const floatY = isDragging
    ? [0]
    : isCelebrating
      ? [0, -14, 0, -9, 0]
      : isTeasing
        ? [0, -6, 0]
        : isGameLosing
          ? [2, 4.5, 2]
          : isInvited
            ? [0, -8, 0]
            : isWalking
              ? [0, -6, 0, -5, 0]
              : isMusic
                ? [0, -6, 0, -4, 0]
                : isGaming
                  ? [0, -8, 0, -5, 0]
                  : isNapping
                    ? [3, 4.5, 3]
                    : effectiveMicroAction === 'happy_wag'
                      ? [0, -10, 0, -7, 0]
                      : preferences.gentle_floating
                        ? emotion === 'excited'
                          ? [0, -11, 0, -7, 0]
                          : emotion === 'happy'
                            ? [0, -7, 0]
                            : [0, -5, 0]
                        : emotion === 'excited'
                          ? [0, -8, 0]
                          : [0];

  const floatDuration = isWalking
    ? 0.54 / speed
    : isMusic
      ? 0.72 / speed
      : isGaming
        ? 0.66 / speed
        : isCelebrating
          ? 0.68 / speed
          : isTeasing
            ? 0.9 / speed
            : (isHappyHop ? 0.86 : emotion === 'happy' ? 1.45 : isNapping ? 3.8 : 3.2) / speed;

  const beatActive = Boolean(
    audioBeat?.active &&
      preferences.audio_vibe_sync_enabled !== 0 &&
      !isSpeaking &&
      !isListening &&
      !isDragging &&
      !isCelebrating &&
      dragTrashState === 'none'
  );
  const beatPulse = beatActive && audioBeat ? audioBeat.beatPulse : 0;

  const squashX: number | number[] = isDragging
    ? [1]
    : beatActive
      ? 1 + beatPulse * 0.045
      : isCelebrating
        ? [1, 1.07, 0.95, 1.04, 1]
        : isHappyHop
          ? [1, 1.055, 0.96, 1.03, 1]
          : effectiveMicroAction === 'stretch'
            ? [1, 0.95, 0.94, 1]
            : isNapping
              ? [1.03, 1.05, 1.03]
              : [1];

  const squashY: number | number[] = isDragging
    ? [1]
    : beatActive
      ? 1 - beatPulse * 0.045
      : isCelebrating
        ? [1, 0.93, 1.07, 0.96, 1]
        : isHappyHop
          ? [1, 0.94, 1.055, 0.97, 1]
          : effectiveMicroAction === 'stretch'
            ? [1, 1.065, 1.08, 1]
            : isNapping
              ? [0.95, 0.935, 0.95]
              : [1];

  const squashDuration =
    effectiveMicroAction === 'stretch' ? 2.1 / speed : floatDuration;

  const baseHeadTilt = !preferences.head_tilting
    ? 0
    : isInterrupted
      ? 6
      : isGameThinking
        ? -8
        : isGameLosing
          ? -5
          : isListening && !isSpeaking && emotion === 'neutral'
            ? 4
            : isReading
              ? -4
              : isNapping
                ? 8
                : effectiveMicroAction === 'head_curious'
                  ? 8
                  : emotion === 'thinking'
                    ? -7
                    : emotion === 'caring'
                      ? 5
                      : emotion === 'shy'
                        ? -4
                        : emotion === 'sad'
                          ? -3
                          : isHovered
                            ? 4
                            : 0;

  const hasPointerGaze =
    gazeOffset && (Math.abs(gazeOffset.x) > 0.05 || Math.abs(gazeOffset.y) > 0.05);
  const resolvedGaze = hasPointerGaze ? gazeOffset : activityGaze;

  const gazeTilt = resolvedGaze ? resolvedGaze.x * 1.15 : 0;
  const cursorExtraTilt = preferences.head_tilting ? curiosityTilt * 0.7 : 0;
  const speakingTilt = isSpeaking ? ((mouthLevel ?? 0.35) - 0.25) * 4.5 : 0;
  const beatHeadTilt = beatActive && preferences.head_tilting && audioBeat ? audioBeat.headBobDeg : 0;
  const headTilt = baseHeadTilt + gazeTilt + cursorExtraTilt + speakingTilt + beatHeadTilt;

  const breathScale = preferences.idle_breathing
    ? isNapping
      ? [1, 1.028, 1]
      : [1, 1.018, 1]
    : [1];
  const headBreathY: number | number[] = beatActive && preferences.head_tilting && audioBeat
    ? audioBeat.headBounceY
    : isSpeaking
      ? [0, -1.6, 0.4, -1.2, 0]
      : isListening
        ? [0, -1.5, 0]
        : preferences.idle_breathing
          ? [0, -1.1, 0]
          : [0];
  const shadowScaleX = isDragging ? [0.78] : floatY.length > 1 ? [1, 0.89, 1] : [1];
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
      whileHover={{ scale: 1.04 }}
      whileTap={{ scale: 0.93 }}
      animate={{
        y: floatY,
        rotate: externalTilt,
        scale: isDragging ? 1.06 : 1,
        scaleX: facingSign,
      }}
      transition={{
        y: {
          duration: floatDuration,
          repeat: floatY.length > 1 ? Infinity : 0,
          ease: 'easeInOut',
        },
        rotate: { type: 'spring', stiffness: 260, damping: 18 },
        scale: { duration: 0.16 },
        scaleX: { duration: 0.28, ease: 'easeInOut' },
      }}
      role="img"
      aria-label={`Kitsu fox companion expressing ${emotion}`}
    >
      <svg
        viewBox="0 0 260 260"
        className="w-full h-full overflow-visible drop-shadow-[0_12px_26px_rgba(0,0,0,0.45)]"
      >
        <defs>
          <linearGradient id={furGradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFA564" />
            <stop offset="65%" stopColor="#F58642" />
            <stop offset="100%" stopColor="#DE6A2A" />
          </linearGradient>
          <linearGradient id={tailGradId} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#DE6A2A" />
            <stop offset="65%" stopColor="#FFA564" />
            <stop offset="100%" stopColor="#FFF8EE" />
          </linearGradient>
          <linearGradient id={scarfGradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#EF4E56" />
            <stop offset="100%" stopColor="#B92B33" />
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
            animate={{ scaleX: shadowScaleX }}
            transition={{
              duration: floatDuration,
              repeat: shadowScaleX.length > 1 ? Infinity : 0,
              ease: 'easeInOut',
            }}
          />
        </g>

        <g transform={`translate(${HIP_PIVOT.x}, ${HIP_PIVOT.y})`}>
          <motion.g
            style={{ transformOrigin: '0px 0px' }}
            animate={{ scaleX: squashX, scaleY: squashY }}
            transition={
              beatActive
                ? { duration: 0.09, ease: 'easeOut' }
                : {
                    duration: squashDuration,
                    repeat: Array.isArray(squashX) && squashX.length > 1 ? Infinity : 0,
                    ease: 'easeInOut',
                  }
            }
          >
            <g transform={`translate(${-HIP_PIVOT.x}, ${-HIP_PIVOT.y})`}>
              <KitsuTail
                emotion={emotion}
                enabled={Boolean(preferences.tail_wagging)}
                speed={speed}
                tailGradId={tailGradId}
                microAction={effectiveMicroAction}
                autonomousActivity={autonomousActivity}
                audioBeat={beatActive ? audioBeat : null}
              />

              <g transform={`translate(${HIP_PIVOT.x}, ${HIP_PIVOT.y})`}>
                <motion.g
                  style={{ transformOrigin: '0px 0px' }}
                  animate={{ scaleY: breathScale }}
                  transition={{
                    duration: (isNapping ? 3.4 : 2.6) / speed,
                    repeat: breathScale.length > 1 ? Infinity : 0,
                    ease: 'easeInOut',
                  }}
                >
                  <g transform={`translate(${-HIP_PIVOT.x}, ${-HIP_PIVOT.y})`}>
                    <KitsuBody emotion={emotion} furGradId={furGradId} />
                    <KitsuPaws
                      emotion={emotion}
                      speed={speed}
                      furGradId={furGradId}
                      microAction={effectiveMicroAction}
                      autonomousActivity={autonomousActivity}
                      gameReaction={gameReaction}
                      isPerched={isPerched}
                      dragTrashState={dragTrashState}
                    />
                    <KitsuScarf emotion={emotion} speed={speed} scarfGradId={scarfGradId} />
                    <KitsuBell emotion={emotion} speed={speed} bellGradId={bellGradId} />
                  </g>
                </motion.g>
              </g>

              <g transform={`translate(${NECK_PIVOT.x}, ${NECK_PIVOT.y})`}>
                <motion.g
                  style={{ transformOrigin: '0px 0px' }}
                  animate={{
                    rotate: isTeasing ? [headTilt - 7, headTilt + 7, headTilt - 7] : headTilt,
                    y: headBreathY,
                  }}
                  transition={{
                    rotate: isTeasing
                      ? { duration: 0.95 / speed, repeat: Infinity, ease: 'easeInOut' }
                      : beatActive
                        ? { duration: 0.09, ease: 'easeOut' }
                        : { type: 'spring', stiffness: 210, damping: 16 },
                    y: beatActive && preferences.head_tilting
                      ? { duration: 0.09, ease: 'easeOut' }
                      : {
                          duration: (isNapping ? 3.4 : 2.6) / speed,
                          repeat: Array.isArray(headBreathY) && headBreathY.length > 1 ? Infinity : 0,
                          ease: 'easeInOut',
                        },
                  }}
                >
                  <g transform={`translate(${-NECK_PIVOT.x}, ${-NECK_PIVOT.y})`}>
                    <KitsuEars
                      emotion={emotion}
                      enabled={Boolean(preferences.ear_movement)}
                      speed={speed}
                      furGradId={furGradId}
                      microAction={effectiveMicroAction}
                      isListening={isListening || isCursorCurious}
                      isInterrupted={isInterrupted}
                      audioBeat={beatActive ? audioBeat : null}
                    />
                    <KitsuHead emotion={emotion} furGradId={furGradId} />
                    <KitsuEyes
                      emotion={isNapping ? 'sleepy' : emotion}
                      isBlinking={isBlinking}
                      gazeOffset={resolvedGaze}
                    />
                    <KitsuEyebrows emotion={isNapping ? 'sleepy' : emotion} />
                    <KitsuMouth
                      emotion={isNapping ? 'sleepy' : emotion}
                      isSpeaking={isSpeaking}
                      mouthLevel={mouthLevel}
                      isYawning={isYawning}
                      isCatchingFile={dragTrashState === 'hovering'}
                      isEatingSnack={dragTrashState === 'eating'}
                    />
                  </g>
                </motion.g>
              </g>
            </g>
          </motion.g>
        </g>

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
            {/* Outer Blue Book Cover */}
            <path
              d="M 94 190 Q 109 185 124 191 Q 139 185 154 190 L 152 218 Q 138 214 124 219 Q 110 214 96 218 Z"
              fill="#2563EB"
              stroke="#1E3A8A"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            {/* Cream Open Pages */}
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
            {/* Subtle Page Text Lines */}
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
            {/* Tiny Golden Bookmark Ribbon */}
            <path d="M 124 216 L 122 224 L 124 222 L 126 224 Z" fill="#FBBF24" />
          </motion.g>
        )}

        {/* Prop: Cute Fox Over-Ear Headphones + Floating Notes during listen_music */}
        {isMusic && (
          <g>
            {/* Headband & Earcups */}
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
            {/* Laptop Lid */}
            <rect x="94" y="182" width="60" height="32" rx="4" fill="#1E293B" stroke="#475569" strokeWidth="2" />
            <rect x="98" y="186" width="52" height="24" rx="2" fill="#0F172A" />
            {/* Tiny Glowing Code Lines */}
            <path d="M 103 192 L 121 192 M 103 197 L 134 197 M 103 202 L 126 202" stroke="#60A5FA" strokeWidth="2" strokeLinecap="round" />
            <path d="M 126 192 L 143 192 M 131 202 L 145 202" stroke="#42C98A" strokeWidth="2" strokeLinecap="round" />
            {/* Mini Fox Mark */}
            <circle cx="124" cy="184" r="1.4" fill="#94A3B8" />
            {/* Keyboard Base */}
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

        {(emotion === 'excited' || emotion === 'happy' || effectiveMicroAction === 'happy_wag' || isCelebrating || isInvited) && (
          <g fill="#FBBF24">
            <motion.path
              d="M 52 70 L 54.5 76.5 L 61 79 L 54.5 81.5 L 52 88 L 49.5 81.5 L 43 79 L 49.5 76.5 Z"
              style={{ transformOrigin: '52px 79px' }}
              animate={{ opacity: [0.3, 1, 0.3], scale: [0.75, 1.12, 0.75] }}
              transition={{ duration: 1.35 / speed, repeat: Infinity, ease: 'easeInOut' }}
            />
            <motion.path
              d="M 196 60 L 198 65 L 203 67 L 198 69 L 196 74 L 194 69 L 189 67 L 194 65 Z"
              style={{ transformOrigin: '196px 67px' }}
              animate={{ opacity: [0.25, 0.95, 0.25], scale: [0.7, 1.15, 0.7] }}
              transition={{ duration: 1.35 / speed, delay: 0.45, repeat: Infinity, ease: 'easeInOut' }}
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

        {(emotion === 'thinking' || isGameThinking) && !isReading && (
          <g fill="#5BA2FF">
            <motion.circle
              cx="186"
              cy="64"
              r="3.4"
              animate={{ opacity: [0.35, 0.95, 0.35], y: [0, -2, 0] }}
              transition={{ duration: 1.4 / speed, repeat: Infinity, ease: 'easeInOut' }}
            />
            <motion.circle
              cx="196"
              cy="54"
              r="4.6"
              animate={{ opacity: [0.35, 0.95, 0.35], y: [0, -2.5, 0] }}
              transition={{ duration: 1.4 / speed, delay: 0.22, repeat: Infinity, ease: 'easeInOut' }}
            />
            <motion.circle
              cx="208"
              cy="42"
              r="5.8"
              animate={{ opacity: [0.35, 1, 0.35], y: [0, -3, 0] }}
              transition={{ duration: 1.4 / speed, delay: 0.44, repeat: Infinity, ease: 'easeInOut' }}
            />
          </g>
        )}

        {(emotion === 'sleepy' || isNapping) && (
          <g fill="#929DAD" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="700">
            <motion.text
              x="176"
              y="66"
              fontSize="14"
              animate={{ y: [0, -7], opacity: [0.25, 0.95, 0.15] }}
              transition={{ duration: 2.2 / speed, repeat: Infinity, ease: 'easeOut' }}
            >
              z
            </motion.text>
            <motion.text
              x="188"
              y="54"
              fontSize="18"
              animate={{ y: [0, -10], opacity: [0.15, 1, 0.1] }}
              transition={{ duration: 2.2 / speed, delay: 0.55, repeat: Infinity, ease: 'easeOut' }}
            >
              Z
            </motion.text>
          </g>
        )}

        {emotion === 'angry' && (
          <motion.path
            d="M 172 60 L 177 65 L 182 60 M 172 70 L 177 65 L 182 70"
            fill="none"
            stroke="#F06D78"
            strokeWidth="2.5"
            strokeLinecap="round"
            style={{ transformOrigin: '177px 65px' }}
            animate={{ scale: [0.92, 1.16, 0.92] }}
            transition={{ duration: 0.55 / speed, repeat: Infinity, ease: 'easeInOut' }}
          />
        )}

        {emotion === 'surprised' && (
          <motion.g
            fill="#FBBF24"
            animate={{ y: [0, -5, 0] }}
            transition={{ duration: 0.7 / speed, repeat: Infinity, ease: 'easeInOut' }}
          >
            <rect x="185" y="42" width="4.2" height="16" rx="2" />
            <circle cx="187.1" cy="64" r="2.5" />
          </motion.g>
        )}

        {emotion === 'caring' && (
          <motion.path
            d="M 184 58 C 184 54, 190 54, 190 58 C 190 54, 196 54, 196 58 C 196 64, 190 68, 190 68 C 190 68, 184 64, 184 58 Z"
            fill="#F06D78"
            style={{ transformOrigin: '190px 61px' }}
            animate={{ y: [0, -8, 0], scale: [0.95, 1.12, 0.95], opacity: [0.75, 1, 0.75] }}
            transition={{ duration: 1.6 / speed, repeat: Infinity, ease: 'easeInOut' }}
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
