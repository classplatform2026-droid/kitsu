import { useId } from 'react';
import { motion } from 'motion/react';
import type { AudioBeatTelemetry } from '../../services/companion/audioBeatEngine';
import type { KitsuEmotion } from '../../types/kitsu';
import type { IdleMicroAction } from './KitsuTail';

interface KitsuEarsProps {
  emotion: KitsuEmotion;
  enabled: boolean;
  speed: number;
  furGradId: string;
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

export function KitsuEars({
  emotion,
  enabled,
  speed,
  furGradId,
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

  const leftEarPath = 'M 66 102 C 52 64, 56 30, 73 25 C 89 22, 104 48, 110 86 Z';
  const rightEarPath = 'M 182 102 C 196 64, 192 30, 175 25 C 159 22, 144 48, 138 86 Z';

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
              <path d="M 50 20 L 96 20 L 94 48 Q 76 42 54 50 Z" fill="#B84B1B" />
              <path d="M 73 90 C 68 64, 70 43, 77 41 C 85 39, 95 54, 100 80 Z" fill="#FDE8D4" />
              <path
                d="M 76 76 C 79 70, 84 69, 89 74 C 85 64, 91 63, 95 71"
                fill="#FFF8EE"
                opacity="0.9"
              />
            </g>
            <path
              d={leftEarPath}
              fill="none"
              stroke="#B5501E"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
          </g>
        </motion.g>
      </g>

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
              <path d="M 152 20 L 198 20 L 194 50 Q 172 42 154 48 Z" fill="#B84B1B" />
              <path d="M 175 90 C 180 64, 178 43, 171 41 C 163 39, 153 54, 148 80 Z" fill="#FDE8D4" />
              <path
                d="M 172 76 C 169 70, 164 69, 159 74 C 163 64, 157 63, 153 71"
                fill="#FFF8EE"
                opacity="0.9"
              />
            </g>
            <path
              d={rightEarPath}
              fill="none"
              stroke="#B5501E"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
          </g>
        </motion.g>
      </g>
    </g>
  );
}
