import { useId } from 'react';
import { motion } from 'motion/react';
import type { AutonomousActivityId } from '../../services/activity/autonomousActivityScheduler';
import type { AudioBeatTelemetry } from '../../services/companion/audioBeatEngine';
import { KITSU_PALETTES, type KitsuPalette } from '../../services/companion/characterTheme';
import type { KitsuEmotion } from '../../types/kitsu';

export type IdleMicroAction = 'none' | 'ear_perk' | 'head_curious' | 'happy_wag' | 'stretch';

interface KitsuTailProps {
  emotion: KitsuEmotion;
  enabled: boolean;
  speed: number;
  tailGradId: string;
  palette?: KitsuPalette;
  tipLagDeg?: number;
  microAction?: IdleMicroAction;
  autonomousActivity?: AutonomousActivityId;
  audioBeat?: AudioBeatTelemetry | null;
  rigAngles?: number[];
  rigDuration?: number;
  rigPlushFlex?: number[];
  spiritTailCount?: 0 | 2 | 3;
  spiritTailOpacity?: number;
  accentStroke?: string;
  accentOpacity?: number;
  reducedMotion?: boolean;
}

const PIVOT_X = 142;
const PIVOT_Y = 206;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function KitsuTail({
  emotion,
  enabled,
  speed,
  tailGradId,
  palette = KITSU_PALETTES.classic_fox,
  tipLagDeg = 0,
  microAction = 'none',
  autonomousActivity = 'idle',
  audioBeat = null,
  rigAngles,
  rigDuration,
  rigPlushFlex,
  spiritTailCount = 0,
  spiritTailOpacity = 0,
  accentStroke: propAccentStroke,
  accentOpacity: propAccentOpacity,
  reducedMotion = false,
}: KitsuTailProps) {
  const uid = useId();
  const clipId = `${uid}-tail-clip`;

  const beatActive = Boolean(enabled && !reducedMotion && audioBeat?.active);
  const isTailPlay = autonomousActivity === 'play_tails';
  const isWalking = autonomousActivity === 'walk_room';
  const isNapping = autonomousActivity === 'nap';
  const wagBoost = microAction === 'happy_wag' || isTailPlay;

  const durationBase =
    isTailPlay
      ? 0.42
      : emotion === 'excited' || wagBoost
        ? 0.48
        : isWalking
          ? 0.58
          : emotion === 'happy' || emotion === 'caring'
            ? 0.72
            : isNapping || emotion === 'sad' || emotion === 'sleepy'
              ? 2.9
              : emotion === 'angry'
                ? 0.62
                : 1.75;

  const duration = rigDuration ?? durationBase / Math.max(0.3, speed);
  const rotateKeyframes =
    rigAngles ??
    (!enabled || reducedMotion
      ? [0]
      : isTailPlay
        ? [-16, 20, -16]
        : isWalking
          ? [-9, 12, -9]
          : emotion === 'excited' || wagBoost
            ? [-11, 16, -11]
            : emotion === 'happy' || emotion === 'caring'
              ? [-7, 11, -7]
              : emotion === 'sad'
                ? [-4, -8, -4]
                : emotion === 'angry'
                  ? [-9, 10, -9]
                  : isNapping || emotion === 'sleepy'
                    ? [-2, 3, -2]
                    : [-4, 7, -4]);

  const plushFlex =
    rigPlushFlex ??
    (!enabled || reducedMotion
      ? [1]
      : isTailPlay
        ? [1, 1.06, 0.96, 1.04, 1]
        : [1, 1.035, 0.98, 1]);

  // Continuous seamless cubic Bezier S-curve deformation driven by secondary spring inertia
  const bend = enabled && !reducedMotion ? clamp(tipLagDeg, -14, 14) : 0;
  const tipDx = Number((bend * 0.78).toFixed(2));
  const tipDy = Number((Math.abs(bend) * 0.2).toFixed(2));
  const midDx = Number((-tipDx * 0.26).toFixed(2));

  const tailPath = `M 124 212 C ${(168 + midDx * 0.6).toFixed(2)} 214, ${(224 + midDx * 0.35 + tipDx * 0.35).toFixed(2)} ${(188 + tipDy * 0.35).toFixed(2)}, ${(228 + tipDx).toFixed(2)} ${(134 + tipDy).toFixed(2)} C ${(231 + tipDx * 1.04).toFixed(2)} ${(96 + tipDy * 0.85).toFixed(2)}, ${(198 + tipDx * 0.92).toFixed(2)} ${(86 + tipDy * 0.72).toFixed(2)}, ${(178 + tipDx * 0.76).toFixed(2)} ${(108 + tipDy * 0.5).toFixed(2)} C ${(164 + midDx * 0.4 + tipDx * 0.24).toFixed(2)} ${(125 + tipDy * 0.18).toFixed(2)}, ${(158 + midDx * 0.45).toFixed(2)} 164, 126 194 Z`;

  const tailShadowPath = `M 129 212 C ${(175 + midDx * 0.6).toFixed(2)} 212, ${(224 + midDx * 0.35 + tipDx * 0.35).toFixed(2)} ${(186 + tipDy * 0.35).toFixed(2)}, ${(228 + tipDx).toFixed(2)} ${(136 + tipDy).toFixed(2)} C ${(219 + tipDx * 0.48).toFixed(2)} ${(164 + tipDy * 0.28).toFixed(2)}, ${(181 + midDx * 0.5).toFixed(2)} 192, 128 198 Z`;

  const tailHighlightPath = `M ${(172 + midDx * 0.3 + tipDx * 0.18).toFixed(2)} 168 C ${(186 + tipDx * 0.45).toFixed(2)} ${(154 + tipDy * 0.28).toFixed(2)}, ${(196 + tipDx * 0.68).toFixed(2)} ${(140 + tipDy * 0.45).toFixed(2)}, ${(202 + tipDx * 0.82).toFixed(2)} ${(126 + tipDy * 0.55).toFixed(2)}`;

  const staticTailPath =
    'M 124 212 C 168 214, 224 188, 228 134 C 231 96, 198 86, 178 108 C 164 124, 158 164, 126 194 Z';

  const beatAccentStroke =
    propAccentStroke ??
    (!beatActive || !audioBeat
      ? isTailPlay
        ? '#93C5FD'
        : palette.furHighlight
      : audioBeat.vibe === 'match'
        ? '#FBBF24'
        : audioBeat.vibe === 'cinema'
          ? '#F472B6'
          : '#60A5FA');

  const beatAccentOpacity =
    typeof propAccentOpacity === 'number'
      ? String(propAccentOpacity)
      : beatActive && audioBeat
        ? String(Math.min(0.92, 0.48 + audioBeat.beatPulse * 0.42))
        : isTailPlay
          ? '0.8'
          : '0.55';

  const spiritOffsets =
    spiritTailCount >= 3 ? [-24, 22, -40] : spiritTailCount === 2 ? [-20, 18] : [];

  return (
    <g>
      {spiritOffsets.length > 0 && spiritTailOpacity > 0.02 && (
        <g transform={`translate(${PIVOT_X}, ${PIVOT_Y})`}>
          {spiritOffsets.map((baseAngle, idx) => (
            <motion.g
              key={idx}
              style={{ transformOrigin: '0px 0px' }}
              initial={{ opacity: 0, rotate: baseAngle }}
              animate={
                reducedMotion
                  ? { opacity: spiritTailOpacity * 0.75, rotate: baseAngle }
                  : {
                      opacity: [spiritTailOpacity * 0.65, spiritTailOpacity, spiritTailOpacity * 0.65],
                      rotate: [baseAngle - 4, baseAngle + 7, baseAngle - 4],
                    }
              }
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : {
                      duration: (1.5 + idx * 0.28) / Math.max(0.3, speed),
                      repeat: Infinity,
                      ease: 'easeInOut',
                    }
              }
            >
              <g
                transform={`translate(${-PIVOT_X}, ${-PIVOT_Y}) scale(0.92)`}
                style={{ transformOrigin: `${PIVOT_X}px ${PIVOT_Y}px` }}
              >
                <path
                  d={staticTailPath}
                  fill={`url(#${tailGradId})`}
                  stroke="#FDE68A"
                  strokeWidth="1.5"
                  opacity="0.72"
                />
              </g>
            </motion.g>
          ))}
        </g>
      )}

      <g transform={`translate(${PIVOT_X}, ${PIVOT_Y})`}>
        <motion.g
          style={{ transformOrigin: '0px 0px' }}
          animate={
            beatActive && audioBeat
              ? {
                  rotate: audioBeat.tailGrooveDeg,
                  scaleX: 1 + audioBeat.beatPulse * 0.07,
                }
              : {
                  rotate: rotateKeyframes,
                  scaleX: plushFlex,
                }
          }
          transition={
            reducedMotion
              ? { duration: 0 }
              : beatActive
                ? {
                    rotate: { duration: 0.09, ease: 'easeOut' },
                    scaleX: { duration: 0.09, ease: 'easeOut' },
                  }
                : enabled
                  ? {
                      rotate: {
                        duration,
                        repeat: rotateKeyframes.length > 1 ? Infinity : 0,
                        ease: 'easeInOut',
                      },
                      scaleX: {
                        duration: duration * 1.1,
                        repeat: plushFlex.length > 1 ? Infinity : 0,
                        ease: 'easeInOut',
                      },
                    }
                  : { duration: 0.25 }
          }
        >
          <g transform={`translate(${-PIVOT_X}, ${-PIVOT_Y})`}>
            <defs>
              <clipPath id={clipId}>
                <path d={tailPath} />
              </clipPath>
            </defs>

            <g clipPath={`url(#${clipId})`}>
              <path d={tailPath} fill={`url(#${tailGradId})`} />
              <path d={tailShadowPath} fill={palette.furShadow} opacity="0.28" />
              <g
                transform={`translate(${(tipDx * 0.88).toFixed(2)}, ${(tipDy * 0.72).toFixed(2)}) rotate(${(bend * 0.45).toFixed(2)} 202 114)`}
              >
                <path
                  d="M 174 122 L 188 128 L 194 118 L 204 128 L 214 122 L 222 132 L 236 124 L 234 78 L 170 84 Z"
                  fill={palette.tailTip}
                />
              </g>
              <path
                d={tailHighlightPath}
                fill="none"
                stroke={beatAccentStroke}
                strokeWidth="3"
                strokeLinecap="round"
                opacity={beatAccentOpacity}
              />
            </g>

            <path
              d={tailPath}
              fill="none"
              stroke={palette.outline}
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
          </g>
        </motion.g>
      </g>
    </g>
  );
}
