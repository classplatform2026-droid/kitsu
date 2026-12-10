import { useId } from 'react';
import { motion } from 'motion/react';
import type { KitsuEmotion } from '../../types/kitsu';

interface KitsuEyesProps {
  emotion: KitsuEmotion;
  isBlinking: boolean;
  gazeOffset?: { x: number; y: number };
}

export function KitsuEyes({ emotion, isBlinking, gazeOffset }: KitsuEyesProps) {
  const uid = useId();
  const irisGradId = `${uid}-amber-iris`;

  if (isBlinking || emotion === 'sleepy') {
    return (
      <g>
        <path
          d="M 83 114 Q 96 121 109 114"
          fill="none"
          stroke="#2A1812"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path d="M 83 114 L 79 112" stroke="#2A1812" strokeWidth="2" strokeLinecap="round" />

        <path
          d="M 139 114 Q 152 121 165 114"
          fill="none"
          stroke="#2A1812"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path d="M 165 114 L 169 112" stroke="#2A1812" strokeWidth="2" strokeLinecap="round" />
      </g>
    );
  }

  if (emotion === 'happy' || emotion === 'caring') {
    return (
      <motion.g
        animate={{ y: [0, -1, 0] }}
        transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
      >
        <path
          d="M 83 116 Q 96 101 109 116"
          fill="none"
          stroke="#2A1812"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path d="M 83 115 L 79 111" stroke="#2A1812" strokeWidth="2.2" strokeLinecap="round" />

        <path
          d="M 139 116 Q 152 101 165 116"
          fill="none"
          stroke="#2A1812"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path d="M 165 115 L 169 111" stroke="#2A1812" strokeWidth="2.2" strokeLinecap="round" />
      </motion.g>
    );
  }

  const pupilScale = emotion === 'surprised' ? 0.72 : emotion === 'excited' ? 1.08 : 1.0;
  const baseLookX = emotion === 'thinking' ? 2.8 : emotion === 'shy' ? -2 : 0;
  const baseLookY = emotion === 'thinking' ? -2 : emotion === 'sad' ? 1.5 : 0;
  const lookOffsetX = Math.max(-3.6, Math.min(3.6, baseLookX + (gazeOffset?.x ?? 0)));
  const lookOffsetY = Math.max(-3.0, Math.min(3.0, baseLookY + (gazeOffset?.y ?? 0)));

  return (
    <g>
      <defs>
        <linearGradient id={irisGradId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#7C2D12" />
          <stop offset="35%" stopColor="#D97706" />
          <stop offset="75%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#FDE68A" />
        </linearGradient>
      </defs>

      {[96, 152].map((cx, idx) => {
        const clipId = `${uid}-eye-clip-${idx}`;
        const isLeft = idx === 0;
        return (
          <g key={cx}>
            <defs>
              <clipPath id={clipId}>
                <ellipse cx={cx} cy={112} rx="12.5" ry="14" />
              </clipPath>
            </defs>

            <ellipse cx={cx} cy={112} rx="12.5" ry="14" fill="#FFFDF9" />

            <g clipPath={`url(#${clipId})`}>
              <path
                d={`M ${cx - 14} 97 L ${cx + 14} 97 L ${cx + 14} 105 Q ${cx} 102 ${cx - 14} 105 Z`}
                fill="#E5D5C5"
                opacity="0.65"
              />

              <ellipse
                cx={cx + lookOffsetX}
                cy={112.5 + lookOffsetY}
                rx={10 * pupilScale}
                ry={11.5 * pupilScale}
                fill={`url(#${irisGradId})`}
              />

              <path
                d={`M ${cx + lookOffsetX - 6 * pupilScale} ${118 + lookOffsetY} Q ${cx + lookOffsetX} ${123 + lookOffsetY} ${cx + lookOffsetX + 6 * pupilScale} ${118 + lookOffsetY}`}
                fill="none"
                stroke="#FEF3C7"
                strokeWidth="2.2"
                strokeLinecap="round"
                opacity="0.85"
              />

              <ellipse
                cx={cx + lookOffsetX}
                cy={112.5 + lookOffsetY}
                rx={4.8 * pupilScale}
                ry={5.8 * pupilScale}
                fill="#24130B"
              />

              <motion.ellipse
                cx={cx + lookOffsetX - 3.6}
                cy={106.5 + lookOffsetY}
                rx="3.4"
                ry="2.8"
                transform={`rotate(-18 ${cx + lookOffsetX - 3.6} ${106.5 + lookOffsetY})`}
                fill="#FFFFFF"
                animate={{ opacity: [0.9, 1, 0.85, 1] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
              />
              <circle cx={cx + lookOffsetX + 3.8} cy={117 + lookOffsetY} r="1.7" fill="#FFFBEB" />

              {emotion === 'excited' && (
                <motion.path
                  d={`M ${cx + 3.2} 104 L ${cx + 4.3} 107.2 L ${cx + 7.5} 108.3 L ${cx + 4.3} 109.4 L ${cx + 3.2} 112.6 L ${cx + 2.1} 109.4 L ${cx - 1.1} 108.3 L ${cx + 2.1} 107.2 Z`}
                  fill="#FFFFFF"
                  animate={{ opacity: [0.7, 1, 0.7] }}
                  transition={{ duration: 0.7, repeat: Infinity, ease: 'easeInOut' }}
                />
              )}

              {emotion === 'sad' && (
                <motion.ellipse
                  cx={cx + (isLeft ? -4 : 4)}
                  cy={122.5}
                  rx="3.4"
                  ry="2.1"
                  fill="#BAE6FD"
                  animate={{ opacity: [0.65, 1, 0.65] }}
                  transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                />
              )}
            </g>

            <path
              d={`M ${cx - 8} 124.5 Q ${cx} 127.5 ${cx + 8} 124.5`}
              fill="none"
              stroke="#5A392B"
              strokeWidth="1.4"
              strokeLinecap="round"
              opacity="0.55"
            />

            <path
              d={
                isLeft
                  ? `M ${cx - 14.5} 106 C ${cx - 9} 96, ${cx + 7} 96, ${cx + 12.5} 107`
                  : `M ${cx - 12.5} 107 C ${cx - 7} 96, ${cx + 9} 96, ${cx + 14.5} 106`
              }
              fill="none"
              stroke="#24130B"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <path
              d={isLeft ? `M ${cx - 13} 105 L ${cx - 16.5} 102` : `M ${cx + 13} 105 L ${cx + 16.5} 102`}
              fill="none"
              stroke="#24130B"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
          </g>
        );
      })}
    </g>
  );
}
