import { motion } from 'motion/react';
import { KITSU_PALETTES, type KitsuPalette } from '../../services/companion/characterTheme';
import type { KitsuEmotion } from '../../types/kitsu';

interface KitsuBodyProps {
  emotion: KitsuEmotion;
  furGradId: string;
  palette?: KitsuPalette;
  squishY?: number;
  squishScaleY?: number;
  auraColor?: string;
  auraOpacity?: number;
  reducedMotion?: boolean;
}

export function KitsuBody({
  emotion,
  furGradId,
  palette = KITSU_PALETTES.classic_fox,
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
        stroke={palette.outline}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      {/* Soft side torso ambient shading for 2.5D roundness */}
      <path
        d="M 85 215 C 90 229, 104 232, 124 232 C 144 232, 158 229, 163 215 C 154 224, 140 227, 124 227 C 108 227, 94 224, 85 215 Z"
        fill={palette.furShadow}
        opacity="0.26"
      />
      {/* Cream chest & belly patch */}
      <path
        d="M 105 168 C 97 182, 98 212, 108 227 C 114 232, 134 232, 140 227 C 150 212, 151 182, 143 168 C 133 175, 115 175, 105 168 Z"
        fill={palette.muzzleCream}
      />
      {/* Under-belly soft shadow */}
      <path
        d="M 104 218 C 114 225, 134 225, 144 218 C 141 226, 134 230, 124 230 C 114 230, 107 226, 104 218 Z"
        fill={palette.muzzleShadow}
        opacity="0.55"
      />
      {/* Under-scarf ambient collar shadow */}
      <path
        d="M 97 170 C 110 179, 138 179, 151 170 C 146 178, 136 184, 124 184 C 112 184, 102 178, 97 170 Z"
        fill={palette.furShadow}
        opacity="0.34"
      />
    </motion.g>
  );
}
