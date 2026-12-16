import { motion } from 'motion/react';
import type { KitsuEmotion } from '../../types/kitsu';

interface KitsuBellProps {
  emotion: KitsuEmotion;
  speed: number;
  bellGradId: string;
  jingleAngles?: number[];
  duration?: number;
  springLagDeg?: number;
  bellImpulseActive?: boolean;
  bellImpulseKey?: number;
  reducedMotion?: boolean;
}

const BELL_PIVOT = { x: 124, y: 173 };

export function KitsuBell({
  emotion,
  speed,
  bellGradId,
  jingleAngles,
  duration,
  springLagDeg = 0,
  bellImpulseActive = false,
  bellImpulseKey = 0,
  reducedMotion = false,
}: KitsuBellProps) {
  const jingle = emotion === 'excited' || emotion === 'happy' || emotion === 'surprised' || bellImpulseActive;
  const angles =
    jingleAngles ??
    (reducedMotion
      ? [0]
      : jingle
        ? [-11, 13, -9, 7, 0]
        : [-2, 2, -2]);
  const dur = duration ?? (jingle ? 0.52 / Math.max(0.3, speed) : 3.2 / Math.max(0.3, speed));
  const lagRot = reducedMotion ? 0 : springLagDeg;

  return (
    <g transform={`translate(${BELL_PIVOT.x}, ${BELL_PIVOT.y}) rotate(${lagRot})`}>
      {bellImpulseActive && !reducedMotion && (
        <g key={bellImpulseKey} pointerEvents="none">
          <motion.path
            d="M -12 8 Q -15 12 -11 16"
            fill="none"
            stroke="#FDE047"
            strokeWidth="1.7"
            strokeLinecap="round"
            initial={{ opacity: 0.9, scale: 0.8 }}
            animate={{ opacity: [0.95, 0], x: [-1, -5], scale: [0.85, 1.2] }}
            transition={{ duration: 0.55, ease: 'easeOut' }}
          />
          <motion.path
            d="M 12 8 Q 15 12 11 16"
            fill="none"
            stroke="#FDE047"
            strokeWidth="1.7"
            strokeLinecap="round"
            initial={{ opacity: 0.9, scale: 0.8 }}
            animate={{ opacity: [0.95, 0], x: [1, 5], scale: [0.85, 1.2] }}
            transition={{ duration: 0.55, ease: 'easeOut' }}
          />
        </g>
      )}

      <motion.g
        style={{ transformOrigin: '0px 0px' }}
        animate={{ rotate: angles }}
        transition={
          reducedMotion
            ? { duration: 0 }
            : {
                duration: dur,
                repeat: angles.length > 1 ? Infinity : 0,
                ease: 'easeInOut',
              }
        }
      >
        <g transform={`translate(${-BELL_PIVOT.x}, ${-BELL_PIVOT.y})`}>
          <circle cx="124" cy="173" r="2.5" fill="#F59E0B" stroke="#92400E" strokeWidth="1.2" />
          <circle cx="124" cy="182" r="7.4" fill={`url(#${bellGradId})`} stroke="#92400E" strokeWidth="1.8" />
          <path d="M 117.2 181.5 Q 124 184 130.8 181.5" fill="none" stroke="#B45309" strokeWidth="1.3" opacity="0.65" />
          <ellipse cx="121" cy="178.8" rx="2.5" ry="1.6" transform="rotate(-25 121 178.8)" fill="#FEF9C3" opacity="0.95" />
          <path d="M 120 185 Q 124 187.2 128 185" fill="none" stroke="#78350F" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="124" cy="185.8" r="1.5" fill="#78350F" />
        </g>
      </motion.g>
    </g>
  );
}
