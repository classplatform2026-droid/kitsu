import { motion } from 'motion/react';
import { KITSU_PALETTES, type KitsuPalette } from '../../services/companion/characterTheme';
import type { KitsuEmotion } from '../../types/kitsu';

interface KitsuEyebrowsProps {
  emotion: KitsuEmotion;
  leftPath?: string;
  rightPath?: string;
  liftY?: number;
  palette?: KitsuPalette;
  reducedMotion?: boolean;
}

const FALLBACK_PATHS: Record<KitsuEmotion, { left: string; right: string }> = {
  neutral: { left: 'M 86 93 Q 95 89 104 93', right: 'M 144 93 Q 153 89 162 93' },
  happy: { left: 'M 85 90 Q 95 85 105 90', right: 'M 143 90 Q 153 85 163 90' },
  excited: { left: 'M 85 88 Q 95 82 105 88', right: 'M 143 88 Q 153 82 163 88' },
  caring: { left: 'M 85 95 Q 95 90 105 88', right: 'M 163 95 Q 153 90 143 88' },
  shy: { left: 'M 85 97 Q 95 93 105 89', right: 'M 163 97 Q 153 93 143 89' },
  sad: { left: 'M 85 97 Q 95 93 105 89', right: 'M 163 97 Q 153 93 143 89' },
  angry: { left: 'M 85 90 L 106 98', right: 'M 163 90 L 142 98' },
  surprised: { left: 'M 85 88 Q 95 82 105 88', right: 'M 143 88 Q 153 82 163 88' },
  thinking: { left: 'M 86 94 Q 95 91 104 93', right: 'M 143 88 Q 153 82 163 88' },
  sleepy: { left: 'M 86 95 Q 95 93 104 95', right: 'M 144 95 Q 153 93 162 95' },
};

export function KitsuEyebrows({
  emotion,
  leftPath,
  rightPath,
  liftY = 0,
  palette = KITSU_PALETTES.classic_fox,
  reducedMotion = false,
}: KitsuEyebrowsProps) {
  const fallback = FALLBACK_PATHS[emotion] ?? FALLBACK_PATHS.neutral;
  const leftD = leftPath ?? fallback.left;
  const rightD = rightPath ?? fallback.right;

  return (
    <motion.g
      animate={{ y: reducedMotion ? 0 : liftY }}
      transition={
        reducedMotion
          ? { duration: 0 }
          : { type: 'spring', stiffness: 320, damping: 22 }
      }
    >
      <motion.path
        d={leftD}
        animate={{ d: leftD }}
        transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
        fill="none"
        stroke={palette.browStroke}
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <motion.path
        d={rightD}
        animate={{ d: rightD }}
        transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
        fill="none"
        stroke={palette.browStroke}
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </motion.g>
  );
}
