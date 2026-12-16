import { useId } from 'react';
import { motion } from 'motion/react';
import type { AudioBeatTelemetry } from '../../services/companion/audioBeatEngine';
import { KITSU_PALETTES, type KitsuPalette } from '../../services/companion/characterTheme';
import type { KitsuEmotion } from '../../types/kitsu';
import type { IdleMicroAction } from './KitsuTail';

interface KitsuEarsProps {
  emotion: KitsuEmotion;
  enabled: boolean;
  speed: number;
  furGradId: string;
  palette?: KitsuPalette;
  tipLagDeg?: number;
  microAction?: IdleMicroAction;
  isListening?: boolean;
  isInterrupted?: boolean;
  audioBeat?: AudioBeatTelemetry | null;
  leftAngles?: number[];
  rightAngles?: number[];
  duration?: number;
  asymmetricalPerk?: boolean;
  reducedMotion?: boolean;
}

const LEFT_PIVOT = { x: 86, y: 86 };
const RIGHT_PIVOT = { x: 162, y: 86 };

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function KitsuEars({
  emotion,
  enabled,
  speed,
  furGradId,
  palette = KITSU_PALETTES.classic_fox,
  tipLagDeg = 0,
  microAction = 'none',
  isListening = false,
  isInterrupted = false,
  audioBeat = null,
  leftAngles,
  rightAngles,
  duration,
  asymmetricalPerk = false,
  reducedMotion = false,
}: KitsuEarsProps) {
  const uid = useId();
  const leftClipId = `${uid}-left-ear`;
  const rightClipId = `${uid}-right-ear`;

  const dur = duration ?? 2.4 / Math.max(0.3, speed);
  const beatActive = Boolean(enabled && !reducedMotion && audioBeat?.active && !isListening && !isInterrupted);
  const droopy = !isListening && !isInterrupted && !beatActive && (emotion === 'sad' || emotion === 'sleepy' || emotion === 'shy');
  const perked =
    isListening ||
    isInterrupted ||
    emotion === 'excited' ||
    emotion === 'surprised' ||
    microAction === 'ear_perk';

  const leftAnim = leftAngles
    ? { rotate: leftAngles }
    : !enabled || reducedMotion
      ? { rotate: droopy ? -10 : isListening ? 4 : 0 }
      : beatActive && audioBeat
        ? { rotate: audioBeat.earGrooveDeg * 0.9 - audioBeat.beatPulse * 4.5 }
        : isInterrupted || microAction === 'ear_perk'
          ? { rotate: [0, 9, -3, 7, 0] }
          : droopy
            ? { rotate: [-10, -14, -10] }
            : isListening
              ? { rotate: [4, -1, 4] }
              : perked
                ? { rotate: [5, -4, 5] }
                : { rotate: [0, -5, 0, -2, 0] };

  const rightAnim = rightAngles
    ? { rotate: rightAngles }
    : !enabled || reducedMotion
      ? { rotate: droopy ? 10 : isListening ? -4 : 0 }
      : beatActive && audioBeat
        ? { rotate: -audioBeat.earGrooveDeg * 0.9 + audioBeat.beatPulse * 4.5 }
        : isInterrupted || microAction === 'ear_perk'
          ? { rotate: [0, -8, 3, -6, 0] }
          : droopy
            ? { rotate: [10, 14, 10] }
            : isListening
              ? { rotate: [-4, 1, -4] }
              : perked
                ? { rotate: [-5, 4, -5] }
                : { rotate: [0, 5, 0, 2, 0] };

  // Continuous flexible Bezier ear contours — zero segmented seams or stepped outlines
  const flex = enabled && !reducedMotion ? clamp(tipLagDeg, -9, 9) : 0;
  const bendL = flex * 0.58;
  const bendR = flex * 0.52;

  const leftEarPath = `M 66 102 C ${(52 + bendL * 0.2).toFixed(2)} 64, ${(56 + bendL * 0.5).toFixed(2)} ${(30 + bendL * 0.08).toFixed(2)}, ${(73 + bendL * 0.78).toFixed(2)} ${(25 + Math.abs(bendL) * 0.16).toFixed(2)} C ${(89 + bendL * 0.62).toFixed(2)} ${(22 + Math.abs(bendL) * 0.12).toFixed(2)}, ${(104 + bendL * 0.22).toFixed(2)} 48, 110 86 Z`;
  const leftTipMask = `M ${(48 + bendL * 0.42).toFixed(2)} 18 L ${(98 + bendL * 0.65).toFixed(2)} 18 L ${(95 + bendL * 0.48).toFixed(2)} 48 Q ${(76 + bendL * 0.45).toFixed(2)} 42 ${(52 + bendL * 0.35).toFixed(2)} 50 Z`;
  const leftInnerPath = `M 73 90 C ${(68 + bendL * 0.22).toFixed(2)} 64, ${(70 + bendL * 0.45).toFixed(2)} 43, ${(77 + bendL * 0.56).toFixed(2)} ${(41 + Math.abs(bendL) * 0.1).toFixed(2)} C ${(85 + bendL * 0.42).toFixed(2)} 39, ${(95 + bendL * 0.2).toFixed(2)} 54, 100 80 Z`;

  const rightEarPath = `M 182 102 C ${(196 + bendR * 0.2).toFixed(2)} 64, ${(192 + bendR * 0.5).toFixed(2)} ${(30 - bendR * 0.08).toFixed(2)}, ${(175 + bendR * 0.78).toFixed(2)} ${(25 + Math.abs(bendR) * 0.16).toFixed(2)} C ${(159 + bendR * 0.62).toFixed(2)} ${(22 + Math.abs(bendR) * 0.12).toFixed(2)}, ${(144 + bendR * 0.22).toFixed(2)} 48, 138 86 Z`;
  const rightTipMask = `M ${(150 + bendR * 0.65).toFixed(2)} 18 L ${(200 + bendR * 0.42).toFixed(2)} 18 L ${(196 + bendR * 0.35).toFixed(2)} 50 Q ${(172 + bendR * 0.45).toFixed(2)} 42 ${(153 + bendR * 0.48).toFixed(2)} 48 Z`;
  const rightInnerPath = `M 175 90 C ${(180 + bendR * 0.22).toFixed(2)} 64, ${(178 + bendR * 0.45).toFixed(2)} 43, ${(171 + bendR * 0.56).toFixed(2)} ${(41 + Math.abs(bendR) * 0.1).toFixed(2)} C ${(163 + bendR * 0.42).toFixed(2)} 39, ${(153 + bendR * 0.2).toFixed(2)} 54, 148 80 Z`;

  return (
    <g>
      <defs>
        <clipPath id={leftClipId}>
          <path d={leftEarPath} />
        </clipPath>
        <clipPath id={rightClipId}>
          <path d={rightEarPath} />
        </clipPath>
      </defs>

      {/* Left Ear */}
      <g transform={`translate(${LEFT_PIVOT.x}, ${LEFT_PIVOT.y})`}>
        <motion.g
          style={{ transformOrigin: '0px 0px' }}
          animate={leftAnim}
          transition={
            reducedMotion
              ? { duration: 0 }
              : beatActive
                ? { duration: 0.09, ease: 'easeOut' }
                : enabled
                  ? {
                      duration: microAction === 'ear_perk' ? 0.55 / Math.max(0.3, speed) : dur,
                      repeat: Array.isArray(leftAnim.rotate) && leftAnim.rotate.length > 1 ? Infinity : 0,
                      ease: 'easeInOut',
                    }
                  : { duration: 0.3 }
          }
        >
          <g transform={`translate(${-LEFT_PIVOT.x}, ${-LEFT_PIVOT.y})`}>
            <g clipPath={`url(#${leftClipId})`}>
              <path d={leftEarPath} fill={`url(#${furGradId})`} />
              <path d={leftTipMask} fill={palette.earDarkTip} />
              <path d={leftInnerPath} fill={palette.earInner} />
              <path
                d={`M ${(76 + bendL * 0.14).toFixed(2)} 76 C ${(79 + bendL * 0.16).toFixed(2)} 70, ${(84 + bendL * 0.16).toFixed(2)} 69, ${(89 + bendL * 0.14).toFixed(2)} 74 C ${(85 + bendL * 0.18).toFixed(2)} 64, ${(91 + bendL * 0.15).toFixed(2)} 63, ${(95 + bendL * 0.12).toFixed(2)} 71`}
                fill={palette.earTuft}
                opacity="0.92"
              />
            </g>
            <path
              d={leftEarPath}
              fill="none"
              stroke={palette.outline}
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
          </g>
        </motion.g>
      </g>

      {/* Right Ear */}
      <g transform={`translate(${RIGHT_PIVOT.x}, ${RIGHT_PIVOT.y})`}>
        <motion.g
          style={{ transformOrigin: '0px 0px' }}
          animate={rightAnim}
          transition={
            reducedMotion
              ? { duration: 0 }
              : beatActive
                ? { duration: 0.09, ease: 'easeOut' }
                : enabled
                  ? {
                      duration: microAction === 'ear_perk' ? 0.55 / Math.max(0.3, speed) : dur,
                      delay: asymmetricalPerk ? 0.22 : microAction === 'ear_perk' ? 0.06 : 0.14,
                      repeat: Array.isArray(rightAnim.rotate) && rightAnim.rotate.length > 1 ? Infinity : 0,
                      ease: 'easeInOut',
                    }
                  : { duration: 0.3 }
          }
        >
          <g transform={`translate(${-RIGHT_PIVOT.x}, ${-RIGHT_PIVOT.y})`}>
            <g clipPath={`url(#${rightClipId})`}>
              <path d={rightEarPath} fill={`url(#${furGradId})`} />
              <path d={rightTipMask} fill={palette.earDarkTip} />
              <path d={rightInnerPath} fill={palette.earInner} />
              <path
                d={`M ${(172 + bendR * 0.14).toFixed(2)} 76 C ${(169 + bendR * 0.16).toFixed(2)} 70, ${(164 + bendR * 0.16).toFixed(2)} 69, ${(159 + bendR * 0.14).toFixed(2)} 74 C ${(163 + bendR * 0.18).toFixed(2)} 64, ${(157 + bendR * 0.15).toFixed(2)} 63, ${(153 + bendR * 0.12).toFixed(2)} 71`}
                fill={palette.earTuft}
                opacity="0.92"
              />
            </g>
            <path
              d={rightEarPath}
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
