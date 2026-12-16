import { motion } from 'motion/react';
import type { KitsuEmotion } from '../../types/kitsu';

interface KitsuBodyProps {
  emotion: KitsuEmotion;
  furGradId: string;
  squishY?: number;
  squishScaleY?: number;
  auraColor?: string;
  auraOpacity?: number;
  reducedMotion?: boolean;
}

export function KitsuBody({
  emotion,
  furGradId,
  squishY,
  squishScaleY,
  auraColor = '#5BA2FF',
  auraOpacity = 0,
  reducedMotion = false,
}: KitsuBodyProps) {
  const isSquished = emotion === 'sleepy' || emotion === 'shy';
  const yTarget = typeof squishY === 'number' ? squishY : isSquished ? 2 : 0;
  const scaleYTarget = typeof squishScaleY === 'number' ? squishScaleY : isSquished ? 0.985 : 1;

  return (
    <motion.g
      animate={{ y: yTarget, scaleY: scaleYTarget }}
      transition={
        reducedMotion
          ? { duration: 0 }
          : { type: 'spring', stiffness: 240, damping: 20 }
      }
      style={{ transformOrigin: '124px 220px' }}
    >
      {auraOpacity > 0.02 && (
        <motion.ellipse
          cx="124"
          cy="198"
          rx="36"
          ry="34"
          fill={auraColor}
          initial={false}
          animate={
            reducedMotion
              ? { opacity: auraOpacity * 0.65 }
              : {
                  opacity: [auraOpacity * 0.45, auraOpacity * 0.85, auraOpacity * 0.45],
                  scale: [0.96, 1.06, 0.96],
                }
          }
          transition={
            reducedMotion
              ? { duration: 0 }
              : { duration: 2.2, repeat: Infinity, ease: 'easeInOut' }
          }
          style={{ transformOrigin: '124px 198px' }}
        />
      )}
      <path
        d="M 94 162 C 80 172, 76 198, 84 218 C 90 231, 104 234, 124 234 C 144 234, 158 231, 164 218 C 172 198, 168 172, 154 162 Z"
        fill={`url(#${furGradId})`}
        stroke="#B5501E"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M 105 168 C 97 182, 98 212, 108 227 C 114 232, 134 232, 140 227 C 150 212, 151 182, 143 168 C 133 175, 115 175, 105 168 Z"
        fill="#FFF8EE"
      />
      <path
        d="M 98 170 C 110 179, 138 179, 150 170 C 146 177, 136 182, 124 182 C 112 182, 102 177, 98 170 Z"
        fill="#D99B72"
        opacity="0.32"
      />
    </motion.g>
  );
}
