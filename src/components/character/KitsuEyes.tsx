import { useId } from 'react';
import { motion } from 'motion/react';
import type { KitsuEmotion } from '../../types/kitsu';

interface KitsuEyesProps {
  emotion: KitsuEmotion;
  isBlinking: boolean;
  gazeOffset?: { x: number; y: number };
  eyeMode?: 'open' | 'happy_arc' | 'sleepy_closed' | 'wink_left';
  pupilScale?: number;
  eyelidDroop?: number;
  baseLookX?: number;
  baseLookY?: number;
  excitedSparkle?: boolean;
  tearShimmer?: boolean;
  caringWarmth?: boolean;
  reducedMotion?: boolean;
}

function ClosedEyeArc({ cx, isLeft, happy }: { cx: number; isLeft: boolean; happy?: boolean }) {
  if (happy) {
    return (
      <g>
        <path
          d={`M ${cx - 13} 116 Q ${cx} 101 ${cx + 13} 116`}
          fill="none"
          stroke="#2A1812"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path
          d={isLeft ? `M ${cx - 13} 115 L ${cx - 17} 111` : `M ${cx + 13} 115 L ${cx + 17} 111`}
          stroke="#2A1812"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </g>
    );
  }
  return (
    <g>
      <path
        d={`M ${cx - 13} 114 Q ${cx} 121 ${cx + 13} 114`}
        fill="none"
        stroke="#2A1812"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d={isLeft ? `M ${cx - 13} 114 L ${cx - 17} 112` : `M ${cx + 13} 114 L ${cx + 17} 112`}
        stroke="#2A1812"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </g>
  );
}

export function KitsuEyes({
  emotion,
  isBlinking,
  gazeOffset,
  eyeMode,
  pupilScale: propPupilScale,
  eyelidDroop = 0.08,
  baseLookX: propBaseLookX,
  baseLookY: propBaseLookY,
  excitedSparkle,
  tearShimmer,
  caringWarmth,
  reducedMotion = false,
}: KitsuEyesProps) {
  const uid = useId();
  const irisGradId = `${uid}-amber-iris`;

  const resolvedMode =
    isBlinking
      ? 'sleepy_closed'
      : eyeMode ??
        (emotion === 'sleepy'
          ? 'sleepy_closed'
          : emotion === 'happy' || emotion === 'caring'
            ? 'happy_arc'
            : 'open');

  if (resolvedMode === 'sleepy_closed') {
    return (
      <g>
        <ClosedEyeArc cx={96} isLeft />
        <ClosedEyeArc cx={152} isLeft={false} />
      </g>
    );
  }

  if (resolvedMode === 'happy_arc') {
    const showCaringShimmer = caringWarmth ?? emotion === 'caring';
    return (
      <motion.g
        animate={reducedMotion ? { y: 0 } : { y: [0, -1, 0] }}
        transition={reducedMotion ? { duration: 0 } : { duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
      >
        <ClosedEyeArc cx={96} isLeft happy />
        <ClosedEyeArc cx={152} isLeft={false} happy />
        {showCaringShimmer && !reducedMotion && (
          <>
            <motion.circle
              cx="84"
              cy="104"
              r="1.6"
              fill="#FBBF24"
              animate={{ opacity: [0.3, 0.95, 0.3], scale: [0.8, 1.2, 0.8] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
              style={{ transformOrigin: '84px 104px' }}
            />
            <motion.circle
              cx="164"
              cy="104"
              r="1.6"
              fill="#FBBF24"
              animate={{ opacity: [0.3, 0.95, 0.3], scale: [0.8, 1.2, 0.8] }}
              transition={{ duration: 1.6, delay: 0.35, repeat: Infinity, ease: 'easeInOut' }}
              style={{ transformOrigin: '164px 104px' }}
            />
          </>
        )}
      </motion.g>
    );
  }

  const pupilScale =
    propPupilScale ?? (emotion === 'surprised' ? 0.72 : emotion === 'excited' ? 1.08 : 1.0);
  const baseLookX = propBaseLookX ?? (emotion === 'thinking' ? 2.8 : emotion === 'shy' ? -2 : 0);
  const baseLookY = propBaseLookY ?? (emotion === 'thinking' ? -2 : emotion === 'sad' ? 1.5 : 0);
  const lookOffsetX = Math.max(-3.6, Math.min(3.6, baseLookX + (gazeOffset?.x ?? 0)));
  const lookOffsetY = Math.max(-3.0, Math.min(3.0, baseLookY + (gazeOffset?.y ?? 0)));

  const showExcitedSparkle = excitedSparkle ?? emotion === 'excited';
  const showTearShimmer = tearShimmer ?? emotion === 'sad';
  const lidDropY = Math.round(eyelidDroop * 6.5);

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

        if (isLeft && resolvedMode === 'wink_left') {
          return <ClosedEyeArc key={cx} cx={cx} isLeft happy />;
        }

        return (
          <g key={cx}>
            <defs>
              <clipPath id={clipId}>
                <ellipse cx={cx} cy={112} rx="12.5" ry="14" />
              </clipPath>
            </defs>

            <ellipse cx={cx} cy={112} rx="12.5" ry="14" fill="#FFFDF9" />

            <g clipPath={`url(#${clipId})`}>
              <motion.g
                animate={
                  reducedMotion
                    ? { x: lookOffsetX, y: lookOffsetY, scale: pupilScale }
                    : { x: lookOffsetX, y: lookOffsetY, scale: pupilScale }
                }
                transition={
                  reducedMotion
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 280, damping: 22 }
                }
                style={{ transformOrigin: `${cx}px 112.5px` }}
              >
                <ellipse
                  cx={cx}
                  cy={112.5}
                  rx="10"
                  ry="11.5"
                  fill={`url(#${irisGradId})`}
                />

                <path
                  d={`M ${cx - 6} 118 Q ${cx} 123 ${cx + 6} 118`}
                  fill="none"
                  stroke="#FEF3C7"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  opacity="0.85"
                />

                <ellipse
                  cx={cx}
                  cy={112.5}
                  rx="4.8"
                  ry="5.8"
                  fill="#24130B"
                />

                <motion.ellipse
                  cx={cx - 3.6}
                  cy={106.5}
                  rx="3.4"
                  ry="2.8"
                  transform={`rotate(-18 ${cx - 3.6} 106.5)`}
                  fill="#FFFFFF"
                  animate={reducedMotion ? { opacity: 0.95 } : { opacity: [0.9, 1, 0.85, 1] }}
                  transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                />
                <circle cx={cx + 3.8} cy={117} r="1.7" fill="#FFFBEB" />
              </motion.g>

              {/* Soft upper eyelid shadow + expression lid droop */}
              <motion.path
                d={`M ${cx - 14} 95 L ${cx + 14} 95 L ${cx + 14} 104 Q ${cx} 101 ${cx - 14} 104 Z`}
                fill="#E5D5C5"
                opacity="0.72"
                animate={{ y: lidDropY }}
                transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
              />

              {showExcitedSparkle && (
                <motion.path
                  d={`M ${cx + 3.2} 104 L ${cx + 4.3} 107.2 L ${cx + 7.5} 108.3 L ${cx + 4.3} 109.4 L ${cx + 3.2} 112.6 L ${cx + 2.1} 109.4 L ${cx - 1.1} 108.3 L ${cx + 2.1} 107.2 Z`}
                  fill="#FFFFFF"
                  animate={reducedMotion ? { opacity: 0.95 } : { opacity: [0.7, 1, 0.7], scale: [0.9, 1.12, 0.9] }}
                  transition={{ duration: 0.7, repeat: Infinity, ease: 'easeInOut' }}
                  style={{ transformOrigin: `${cx + 3.2}px 108.3px` }}
                />
              )}

              {showTearShimmer && (
                <motion.ellipse
                  cx={cx + (isLeft ? -4 : 4)}
                  cy={122.5}
                  rx="3.5"
                  ry="2.2"
                  fill="#BAE6FD"
                  animate={reducedMotion ? { opacity: 0.85 } : { opacity: [0.65, 1, 0.65], y: [0, 1.2, 0] }}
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

            <motion.path
              d={
                isLeft
                  ? `M ${cx - 14.5} 106 C ${cx - 9} 96, ${cx + 7} 96, ${cx + 12.5} 107`
                  : `M ${cx - 12.5} 107 C ${cx - 7} 96, ${cx + 9} 96, ${cx + 14.5} 106`
              }
              fill="none"
              stroke="#24130B"
              strokeWidth="3.2"
              strokeLinecap="round"
              animate={{ y: lidDropY * 0.45 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
            />
            <motion.path
              d={isLeft ? `M ${cx - 13} 105 L ${cx - 16.5} 102` : `M ${cx + 13} 105 L ${cx + 16.5} 102`}
              fill="none"
              stroke="#24130B"
              strokeWidth="2.1"
              strokeLinecap="round"
              animate={{ y: lidDropY * 0.45 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
            />
          </g>
        );
      })}
    </g>
  );
}
