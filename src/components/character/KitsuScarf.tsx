import { motion } from 'motion/react';
import { KITSU_PALETTES, type KitsuPalette } from '../../services/companion/characterTheme';
import type { KitsuEmotion } from '../../types/kitsu';

interface KitsuScarfProps {
  emotion: KitsuEmotion;
  speed: number;
  scarfGradId: string;
  palette?: KitsuPalette;
  swayAngles?: number[];
  duration?: number;
  springLagDeg?: number;
  reducedMotion?: boolean;
}

const KNOT_PIVOT = { x: 128, y: 168 };

export function KitsuScarf({
  emotion,
  speed,
  scarfGradId,
  palette = KITSU_PALETTES.classic_fox,
  swayAngles,
  duration,
  springLagDeg = 0,
  reducedMotion = false,
}: KitsuScarfProps) {
  const sway =
    swayAngles ??
    (reducedMotion
      ? [0]
      : emotion === 'excited' || emotion === 'happy'
        ? [-5, 7, -5]
        : [-1.5, 2.5, -1.5]);
  const dur = duration ?? 1.9 / Math.max(0.3, speed);
  const lagRot = reducedMotion ? 0 : springLagDeg;

  return (
    <g>
      <g transform={`translate(${KNOT_PIVOT.x}, ${KNOT_PIVOT.y}) rotate(${lagRot})`}>
        <motion.g
          style={{ transformOrigin: '0px 0px' }}
          animate={{ rotate: sway }}
          transition={
            reducedMotion
              ? { duration: 0 }
              : {
                  duration: dur,
                  repeat: sway.length > 1 ? Infinity : 0,
                  ease: 'easeInOut',
                }
          }
        >
          <g transform={`translate(${-KNOT_PIVOT.x}, ${-KNOT_PIVOT.y})`}>
            <path
              d="M 134 165 C 146 174, 152 190, 148 203 L 135 199 C 136 189, 134 178, 125 167 Z"
              fill={palette.scarfDarkFold}
              stroke={palette.scarfStroke}
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d="M 128 165 C 133 180, 132 195, 126 207 L 114 202 C 118 191, 120 179, 118 166 Z"
              fill={`url(#${scarfGradId})`}
              stroke={palette.scarfStroke}
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d="M 122 174 C 125 184, 124 193, 120 200"
              fill="none"
              stroke={palette.scarfHighlight}
              strokeWidth="1.3"
              strokeLinecap="round"
              opacity="0.58"
            />
          </g>
        </motion.g>
      </g>

      <path
        d="M 88 153 C 98 165, 150 165, 160 153 C 165 159, 162 170, 152 173 C 134 179, 114 179, 96 173 C 86 170, 83 159, 88 153 Z"
        fill={`url(#${scarfGradId})`}
        stroke={palette.scarfStroke}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <ellipse
        cx="128"
        cy="168"
        rx="9"
        ry="5.5"
        fill={palette.scarfKnot}
        stroke={palette.scarfStroke}
        strokeWidth="1.8"
      />
      <path
        d="M 96 161 C 112 167, 136 167, 152 161"
        fill="none"
        stroke={palette.scarfHighlight}
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.62"
      />
    </g>
  );
}
