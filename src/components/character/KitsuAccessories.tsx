import { motion } from 'motion/react';
import type { KitsuAccessoryId } from '../../types/kitsu';

interface KitsuAccessoriesProps {
  accessory?: KitsuAccessoryId;
  layer: 'head' | 'face';
  reducedMotion?: boolean;
}

export function KitsuAccessories({
  accessory = 'none',
  layer,
  reducedMotion = false,
}: KitsuAccessoriesProps) {
  if (accessory === 'none') return null;

  if (layer === 'face' && accessory === 'round_glasses') {
    return (
      <g pointerEvents="none">
        {/* Temple stems */}
        <path
          d="M 67 110 L 81 112 M 167 112 L 181 110"
          stroke="#92400E"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        {/* Lens tint */}
        <circle cx="96" cy="112" r="15.5" fill="rgba(186, 230, 253, 0.14)" />
        <circle cx="152" cy="112" r="15.5" fill="rgba(186, 230, 253, 0.14)" />
        {/* Frame rims */}
        <circle cx="96" cy="112" r="15.5" fill="none" stroke="#D97706" strokeWidth="2.1" />
        <circle cx="152" cy="112" r="15.5" fill="none" stroke="#D97706" strokeWidth="2.1" />
        {/* Nose bridge */}
        <path
          d="M 111.5 111.5 Q 124 107.5 136.5 111.5"
          fill="none"
          stroke="#D97706"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        {/* Glass glints */}
        <path
          d="M 86 105 L 92 101 M 142 105 L 148 101"
          stroke="#FFFFFF"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.65"
        />
      </g>
    );
  }

  if (layer === 'face' && accessory === 'coding_visor') {
    return (
      <g pointerEvents="none">
        <path
          d="M 73 102 Q 124 94 175 102 L 171 121 Q 124 126 77 121 Z"
          fill="rgba(56, 189, 248, 0.22)"
          stroke="#38BDF8"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <motion.path
          d="M 84 104 L 104 119 M 93 103 L 111 118"
          stroke="#E0F2FE"
          strokeWidth="1.8"
          strokeLinecap="round"
          opacity="0.5"
          animate={reducedMotion ? undefined : { x: [0, 56, 0], opacity: [0.35, 0.7, 0.35] }}
          transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
        />
        <path
          d="M 65 107 Q 71 103 75 105 M 183 107 Q 177 103 173 105"
          stroke="#0284C7"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </g>
    );
  }

  if (layer === 'head' && accessory === 'sakura_clip') {
    return (
      <g transform="translate(161, 79)" pointerEvents="none">
        {[0, 72, 144, 216, 288].map((deg) => (
          <ellipse
            key={deg}
            cx="0"
            cy="-5.2"
            rx="3.4"
            ry="5"
            transform={`rotate(${deg})`}
            fill="#FBCFE8"
            stroke="#DB2777"
            strokeWidth="1.2"
          />
        ))}
        <circle cx="0" cy="0" r="2.7" fill="#FBBF24" stroke="#B45309" strokeWidth="1" />
      </g>
    );
  }

  if (layer === 'head' && accessory === 'cozy_beret') {
    return (
      <g transform="translate(108, 60) rotate(-13)" pointerEvents="none">
        <path
          d="M 0 -20 L 2 -25"
          stroke="#1E293B"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M -30 4 C -32 -14, -12 -22, 12 -20 C 30 -18, 36 -5, 29 5 C 18 11, -18 11, -30 4 Z"
          fill="#334155"
          stroke="#0F172A"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M -20 -8 Q 2 -16 20 -6"
          fill="none"
          stroke="#64748B"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.6"
        />
        <path
          d="M -27 4 Q 0 11 26 4"
          fill="none"
          stroke="#EF4E56"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </g>
    );
  }

  return null;
}
