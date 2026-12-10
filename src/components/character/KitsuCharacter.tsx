import { useEffect, useId, useState } from 'react';
import { motion } from 'motion/react';
import type { CharacterPreferences, KitsuEmotion } from '../../types/kitsu';
import { KitsuTail, type IdleMicroAction } from './KitsuTail';
import { KitsuBody } from './KitsuBody';
import { KitsuPaws } from './KitsuPaws';
import { KitsuScarf } from './KitsuScarf';
import { KitsuBell } from './KitsuBell';
import { KitsuEars } from './KitsuEars';
import { KitsuHead } from './KitsuHead';
import { KitsuEyes } from './KitsuEyes';
import { KitsuEyebrows } from './KitsuEyebrows';
import { KitsuMouth } from './KitsuMouth';

interface KitsuCharacterProps {
  emotion: KitsuEmotion;
  preferences: CharacterPreferences;
  isSpeaking?: boolean;
  mouthLevel?: number;
  sizePx?: number;
  gazeOffset?: { x: number; y: number };
  externalTilt?: number;
  externalAction?: IdleMicroAction;
  isDragging?: boolean;
  onInteractClick?: () => void;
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
  mouthLevel,
  sizePx,
  gazeOffset,
  externalTilt = 0,
  externalAction = 'none',
  isDragging = false,
  onInteractClick,
  onInteractDoubleClick,
  onContextMenu,
  className = '',
}: KitsuCharacterProps) {
  const uid = useId();
  const furGradId = `${uid}-fur-orange`;
  const tailGradId = `${uid}-tail-grad`;
  const scarfGradId = `${uid}-scarf-red`;
  const bellGradId = `${uid}-bell-gold`;

  const [isBlinking, setIsBlinking] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [idleAction, setIdleAction] = useState<IdleMicroAction>('none');

  const speed = Math.max(0.3, preferences.animation_speed || 1.0);
  const baseWidth = sizePx ?? Math.round(220 * (preferences.character_size || 1.0));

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

  useEffect(() => {
    if (
      emotion !== 'neutral' ||
      isDragging ||
      isSpeaking ||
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
  }, [emotion, isDragging, isSpeaking, externalAction]);

  const activeMicroAction: IdleMicroAction =
    externalAction && externalAction !== 'none' ? externalAction : idleAction;

  const isHappyHop = emotion === 'excited' || activeMicroAction === 'happy_wag';

  const floatY = isDragging
    ? [0]
    : activeMicroAction === 'happy_wag'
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

  const floatDuration =
    (isHappyHop ? 0.86 : emotion === 'happy' ? 1.45 : 3.2) / speed;

  const squashX = isDragging
    ? [1]
    : isHappyHop
      ? [1, 1.055, 0.96, 1.03, 1]
      : activeMicroAction === 'stretch'
        ? [1, 0.96, 0.95, 1]
        : [1];

  const squashY = isDragging
    ? [1]
    : isHappyHop
      ? [1, 0.94, 1.055, 0.97, 1]
      : activeMicroAction === 'stretch'
        ? [1, 1.055, 1.06, 1]
        : [1];

  const squashDuration =
    activeMicroAction === 'stretch' ? 1.8 / speed : floatDuration;

  const baseHeadTilt = !preferences.head_tilting
    ? 0
    : activeMicroAction === 'head_curious'
      ? 9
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

  const gazeTilt = gazeOffset ? gazeOffset.x * 1.1 : 0;
  const speakingTilt = isSpeaking ? ((mouthLevel ?? 0.35) - 0.25) * 4.5 : 0;
  const headTilt = baseHeadTilt + gazeTilt + speakingTilt;

  const breathScale = preferences.idle_breathing ? [1, 1.018, 1] : [1];
  const headBreathY = isSpeaking
    ? [0, -1.6, 0.4, -1.2, 0]
    : preferences.idle_breathing
      ? [0, -1.1, 0]
      : [0];
  const shadowScaleX = isDragging ? [0.78] : floatY.length > 1 ? [1, 0.89, 1] : [1];

  return (
    <motion.div
      className={`relative inline-flex items-center justify-center select-none cursor-pointer ${className}`}
      style={{ width: baseWidth, height: baseWidth }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={onInteractClick}
      onDoubleClick={onInteractDoubleClick}
      onContextMenu={onContextMenu}
      whileHover={{ scale: 1.04 }}
      whileTap={{ scale: 0.93 }}
      animate={{
        y: floatY,
        rotate: externalTilt,
        scale: isDragging ? 1.06 : 1,
      }}
      transition={{
        y: {
          duration: floatDuration,
          repeat: floatY.length > 1 ? Infinity : 0,
          ease: 'easeInOut',
        },
        rotate: { type: 'spring', stiffness: 260, damping: 18 },
        scale: { duration: 0.16 },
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
        </defs>

        <g transform="translate(124, 242)">
          <motion.ellipse
            cx="0"
            cy="0"
            rx="56"
            ry="8"
            fill={isDragging ? 'rgba(0,0,0,0.16)' : 'rgba(0,0,0,0.3)'}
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
            transition={{
              duration: squashDuration,
              repeat: squashX.length > 1 ? Infinity : 0,
              ease: 'easeInOut',
            }}
          >
            <g transform={`translate(${-HIP_PIVOT.x}, ${-HIP_PIVOT.y})`}>
              <KitsuTail
                emotion={emotion}
                enabled={Boolean(preferences.tail_wagging)}
                speed={speed}
                tailGradId={tailGradId}
                microAction={activeMicroAction}
              />

              <g transform={`translate(${HIP_PIVOT.x}, ${HIP_PIVOT.y})`}>
                <motion.g
                  style={{ transformOrigin: '0px 0px' }}
                  animate={{ scaleY: breathScale }}
                  transition={{
                    duration: 2.6 / speed,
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
                      microAction={activeMicroAction}
                    />
                    <KitsuScarf emotion={emotion} speed={speed} scarfGradId={scarfGradId} />
                    <KitsuBell emotion={emotion} speed={speed} bellGradId={bellGradId} />
                  </g>
                </motion.g>
              </g>

              <g transform={`translate(${NECK_PIVOT.x}, ${NECK_PIVOT.y})`}>
                <motion.g
                  style={{ transformOrigin: '0px 0px' }}
                  animate={{ rotate: headTilt, y: headBreathY }}
                  transition={{
                    rotate: { type: 'spring', stiffness: 210, damping: 16 },
                    y: {
                      duration: 2.6 / speed,
                      repeat: headBreathY.length > 1 ? Infinity : 0,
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
                      microAction={activeMicroAction}
                    />
                    <KitsuHead emotion={emotion} furGradId={furGradId} />
                    <KitsuEyes emotion={emotion} isBlinking={isBlinking} gazeOffset={gazeOffset} />
                    <KitsuEyebrows emotion={emotion} />
                    <KitsuMouth emotion={emotion} isSpeaking={isSpeaking} mouthLevel={mouthLevel} />
                  </g>
                </motion.g>
              </g>
            </g>
          </motion.g>
        </g>

        {(emotion === 'excited' || emotion === 'happy' || activeMicroAction === 'happy_wag') && (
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

        {emotion === 'thinking' && (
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

        {emotion === 'sleepy' && (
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
      </svg>
    </motion.div>
  );
}
