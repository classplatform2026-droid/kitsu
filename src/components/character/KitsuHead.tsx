import { useId } from 'react';
import { motion } from 'motion/react';
import { KITSU_PALETTES, type KitsuPalette } from '../../services/companion/characterTheme';
import type { KitsuAccessoryId, KitsuEmotion } from '../../types/kitsu';
import { KitsuAccessories } from './KitsuAccessories';

interface KitsuHeadProps {
  emotion: KitsuEmotion;
  furGradId: string;
  palette?: KitsuPalette;
  accessory?: KitsuAccessoryId;
  blushOpacity?: number;
  blushScale?: number;
  shyLinesOpacity?: number;
  angryTintOpacity?: number;
  rimGlowColor?: string;
  rimGlowOpacity?: number;
  faceParallax?: { x: number; y: number; scaleX: number };
  reducedMotion?: boolean;
}

export function KitsuHead({
  emotion,
  furGradId,
  palette = KITSU_PALETTES.classic_fox,
  accessory = 'none',
  blushOpacity,
  blushScale,
  shyLinesOpacity,
  angryTintOpacity,
  rimGlowColor = '#5BA2FF',
  rimGlowOpacity = 0,
  faceParallax = { x: 0, y: 0, scaleX: 1 },
  reducedMotion = false,
}: KitsuHeadProps) {
  const uid = useId();
  const headClipId = `${uid}-head-clip`;
  const blushGradId = `${uid}-blush-grad`;
  const aoGradId = `${uid}-head-ao`;

  const fallbackBlush =
    emotion === 'shy' ? 0.95 : emotion === 'happy' || emotion === 'excited' || emotion === 'caring' ? 0.6 : 0;
  const resolvedBlushOpacity = typeof blushOpacity === 'number' ? blushOpacity : fallbackBlush;
  const resolvedBlushScale = typeof blushScale === 'number' ? blushScale : emotion === 'shy' ? 1.08 : 1;
  const resolvedShyLinesOpacity =
    typeof shyLinesOpacity === 'number' ? shyLinesOpacity : emotion === 'shy' ? 1 : 0;
  const resolvedAngryTintOpacity =
    typeof angryTintOpacity === 'number' ? angryTintOpacity : emotion === 'angry' ? 0.24 : 0;

  return (
    <g>
      <defs>
        <clipPath id={headClipId}>
          <path d="M 60 112 C 58 76, 87 60, 124 60 C 161 60, 190 76, 188 112 C 188 143, 160 162, 124 162 C 88 162, 60 143, 60 112 Z" />
        </clipPath>
        <radialGradient id={blushGradId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#F47278" stopOpacity="0.88" />
          <stop offset="100%" stopColor="#F47278" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={aoGradId} cx="50%" cy="38%" r="62%">
          <stop offset="55%" stopColor={palette.furShadow} stopOpacity="0" />
          <stop offset="100%" stopColor={palette.furShadow} stopOpacity="0.28" />
        </radialGradient>
      </defs>

      {rimGlowOpacity > 0.01 && (
        <motion.path
          d="M 60 112 C 58 76, 87 60, 124 60 C 161 60, 190 76, 188 112 C 188 143, 160 162, 124 162 C 88 162, 60 143, 60 112 Z"
          fill="none"
          stroke={rimGlowColor}
          strokeWidth="5.2"
          strokeLinejoin="round"
          animate={{ opacity: rimGlowOpacity }}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.35, ease: 'easeOut' }}
        />
      )}

      {/* Multi-layered side cheek fur tufts */}
      <path
        d="M 61 112 C 50 113, 49 120, 58 123 C 50 126, 52 134, 63 134"
        fill={palette.furCheekTuft}
        stroke={palette.outline}
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 187 112 C 198 113, 199 120, 190 123 C 198 126, 196 134, 185 134"
        fill={palette.furCheekTuft}
        stroke={palette.outline}
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <g clipPath={`url(#${headClipId})`}>
        <path
          d="M 60 112 C 58 76, 87 60, 124 60 C 161 60, 190 76, 188 112 C 188 143, 160 162, 124 162 C 88 162, 60 143, 60 112 Z"
          fill={`url(#${furGradId})`}
        />
        {/* 2.5D perimeter ambient occlusion & plush top rim highlight */}
        <rect x="56" y="56" width="136" height="112" fill={`url(#${aoGradId})`} />
        <ellipse cx="124" cy="70" rx="40" ry="11.5" fill={palette.furHighlight} opacity="0.42" />
        <path
          d="M 78 68 Q 124 58 170 68"
          fill="none"
          stroke={palette.furHighlight}
          strokeWidth="2.2"
          strokeLinecap="round"
          opacity="0.48"
        />

        {/* Subtle ear-base ambient shadow */}
        <ellipse cx="86" cy="72" rx="14" ry="5.5" fill={palette.furShadow} opacity="0.24" />
        <ellipse cx="162" cy="72" rx="14" ry="5.5" fill={palette.furShadow} opacity="0.24" />

        <motion.path
          d="M 58 60 L 190 60 L 190 118 L 58 118 Z"
          fill="#EF4444"
          initial={false}
          animate={{ opacity: resolvedAngryTintOpacity }}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.28 }}
        />

        {/* Cream fox muzzle with subtle 2.5D parallax follow */}
        <g transform={`translate(${(faceParallax.x * 0.55).toFixed(2)}, ${(faceParallax.y * 0.5).toFixed(2)})`}>
          <path
            d="M 54 116 C 72 113, 88 118, 100 128 C 109 121, 117 117, 124 117 C 131 117, 139 121, 148 128 C 160 118, 176 113, 194 116 L 194 168 L 54 168 Z"
            fill={palette.muzzleCream}
          />
          {/* Subtle muzzle volume contour & under-chin shadow */}
          <path
            d="M 84 152 C 105 162, 143 162, 164 152 L 164 166 L 84 166 Z"
            fill={palette.muzzleShadow}
            opacity="0.62"
          />
          <ellipse cx="124" cy="121" rx="7.5" ry="2.8" fill={palette.furHighlight} opacity="0.32" />
        </g>

        {/* Forehead cream diamond blaze */}
        <path
          d="M 116 61 C 118 72, 122 76, 124 77 C 126 76, 130 72, 132 61 Z"
          fill={palette.muzzleCream}
        />
      </g>

      <path
        d="M 60 112 C 58 76, 87 60, 124 60 C 161 60, 190 76, 188 112 C 188 143, 160 162, 124 162 C 88 162, 60 143, 60 112 Z"
        fill="none"
        stroke={palette.outline}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />

      {/* Blush follows inner face parallax subtly */}
      <g
        transform={`translate(${faceParallax.x}, ${faceParallax.y})`}
      >
        <motion.g
          initial={false}
          animate={{
            opacity: resolvedBlushOpacity,
            scale: resolvedBlushScale,
          }}
          transition={
            reducedMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 220, damping: 20 }
          }
          style={{ transformOrigin: '124px 129px' }}
        >
          <ellipse cx="83" cy="129" rx="12.5" ry="6.8" fill={`url(#${blushGradId})`} />
          <ellipse cx="165" cy="129" rx="12.5" ry="6.8" fill={`url(#${blushGradId})`} />
          <motion.g
            initial={false}
            animate={{ opacity: resolvedShyLinesOpacity }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.25 }}
          >
            <line x1="78" y1="127" x2="81" y2="131" stroke="#E05259" strokeWidth="1.3" strokeLinecap="round" />
            <line x1="83" y1="127" x2="86" y2="131" stroke="#E05259" strokeWidth="1.3" strokeLinecap="round" />
            <line x1="160" y1="127" x2="163" y2="131" stroke="#E05259" strokeWidth="1.3" strokeLinecap="round" />
            <line x1="165" y1="127" x2="168" y2="131" stroke="#E05259" strokeWidth="1.3" strokeLinecap="round" />
          </motion.g>
        </motion.g>
      </g>

      <KitsuAccessories accessory={accessory} layer="head" reducedMotion={reducedMotion} />
    </g>
  );
}
