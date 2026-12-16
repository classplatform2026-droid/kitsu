import { motion } from 'motion/react';
import { resolveSpeakViseme } from '../../services/companion/naturalMotionPhysics';
import type { KitsuEmotion } from '../../types/kitsu';

interface KitsuMouthProps {
  emotion: KitsuEmotion;
  isSpeaking?: boolean;
  mouthLevel?: number;
  isYawning?: boolean;
  isCatchingFile?: boolean;
  isEatingSnack?: boolean;
  reducedMotion?: boolean;
}

const MOUTH_CENTER = { x: 124, y: 136.5 };

export function KitsuMouth({
  emotion,
  isSpeaking,
  mouthLevel,
  isYawning = false,
  isCatchingFile = false,
  isEatingSnack = false,
  reducedMotion = false,
}: KitsuMouthProps) {
  const hasLiveAudio = typeof mouthLevel === 'number' && mouthLevel > 0.015;
  const viseme = resolveSpeakViseme(Boolean(isSpeaking), mouthLevel, Date.now());
  const happyMouthTint =
    emotion === 'sad' || emotion === 'angry' ? '#9F1239' : '#7F1D1D';

  return (
    <g>
      {/* Cute nose with soft highlight */}
      <path
        d="M 120.5 123.5 C 122.5 122, 125.5 122, 127.5 123.5 C 127.5 126, 125 128, 124 128 C 123 128, 120.5 126, 120.5 123.5 Z"
        fill="#2E1A12"
      />
      <circle cx="122.8" cy="123.8" r="0.95" fill="#FFF8EE" opacity="0.85" />

      {isEatingSnack ? (
        <g transform={`translate(${MOUTH_CENTER.x}, ${MOUTH_CENTER.y})`}>
          <motion.g
            style={{ transformOrigin: '0px 0px' }}
            animate={
              reducedMotion
                ? { scaleY: 0.7, scaleX: 1 }
                : {
                    scaleY: [0.3, 1.25, 0.25, 1.15, 0.3],
                    scaleX: [1.08, 0.92, 1.1, 0.94, 1.08],
                  }
            }
            transition={{ duration: 0.46, repeat: Infinity, ease: 'easeInOut' }}
          >
            <g transform={`translate(${-MOUTH_CENTER.x}, ${-MOUTH_CENTER.y})`}>
              <ellipse cx="124" cy="136.5" rx="6.2" ry="5.2" fill="#7F1D1D" stroke="#2E1A12" strokeWidth="1.8" />
              <path d="M 120.2 138.8 Q 124 136 127.8 138.8 Q 124 141.5 120.2 138.8 Z" fill="#F06D78" />
            </g>
          </motion.g>
        </g>
      ) : isCatchingFile ? (
        <ellipse cx="124" cy="136.2" rx="6.6" ry="5.8" fill="#7F1D1D" stroke="#2E1A12" strokeWidth="1.9" />
      ) : isSpeaking ? (
        <g transform={`translate(${MOUTH_CENTER.x}, ${MOUTH_CENTER.y})`}>
          <motion.g
            style={{ transformOrigin: '0px 0px' }}
            animate={
              reducedMotion
                ? { scaleY: 0.72, scaleX: 1 }
                : hasLiveAudio
                  ? { scaleY: viseme.scaleY, scaleX: viseme.scaleX }
                  : {
                      scaleY: [0.45, 1.15, 0.76, 0.52, 1.22, 0.48],
                      scaleX: [1.08, 0.92, 0.78, 1.16, 0.94, 1.08],
                    }
            }
            transition={
              reducedMotion
                ? { duration: 0 }
                : hasLiveAudio
                  ? { duration: 0.075, ease: 'easeOut' }
                  : { duration: 0.62, repeat: Infinity, ease: 'easeInOut' }
            }
          >
            <g transform={`translate(${-MOUTH_CENTER.x}, ${-MOUTH_CENTER.y})`}>
              <ellipse cx="124" cy="136.5" rx="5.9" ry="4.9" fill={happyMouthTint} stroke="#2E1A12" strokeWidth="1.8" />
              <path d="M 120.3 138.6 Q 124 135.8 127.7 138.6 Q 124 141.2 120.3 138.6 Z" fill="#F06D78" />
              {/* Subtle upper tooth / lip glint on wide vowels */}
              {viseme.shape === 'ee' && (
                <path d="M 121 133.5 Q 124 134.4 127 133.5" stroke="#FFFDF9" strokeWidth="1.2" strokeLinecap="round" opacity="0.8" />
              )}
            </g>
          </motion.g>
        </g>
      ) : isYawning ? (
        <g transform={`translate(${MOUTH_CENTER.x}, ${MOUTH_CENTER.y})`}>
          <motion.g
            style={{ transformOrigin: '0px 0px' }}
            animate={
              reducedMotion
                ? { scaleY: 1, scaleX: 1 }
                : {
                    scaleY: [0.35, 1.28, 1.38, 0.42],
                    scaleX: [0.85, 1.05, 1.02, 0.85],
                  }
            }
            transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
          >
            <g transform={`translate(${-MOUTH_CENTER.x}, ${-MOUTH_CENTER.y})`}>
              <ellipse cx="124" cy="136.5" rx="5.5" ry="5.8" fill="#7F1D1D" stroke="#2E1A12" strokeWidth="1.8" />
              <path d="M 120.8 139 Q 124 136.5 127.2 139 Q 124 141.5 120.8 139 Z" fill="#F06D78" />
            </g>
          </motion.g>
        </g>
      ) : emotion === 'happy' || emotion === 'excited' ? (
        <g>
          <path
            d="M 115 132.5 Q 119.5 137 124 132.5 Q 128.5 137 133 132.5"
            fill="none"
            stroke="#2E1A12"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M 118 134.5 C 119 143, 129 143, 130 134.5 Z"
            fill="#F06D78"
            stroke="#2E1A12"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M 120.5 138.5 Q 124 136.5 127.5 138.5" fill="none" stroke="#FCA5A5" strokeWidth="1.4" strokeLinecap="round" />
        </g>
      ) : emotion === 'caring' ? (
        <path
          d="M 116 133 Q 120 138.5 124 134 Q 128 138.5 132 133"
          fill="none"
          stroke="#2E1A12"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ) : emotion === 'shy' ? (
        <path
          d="M 117.5 135 Q 120.5 137.2 124 134.5 Q 127.5 137.2 130.5 135"
          fill="none"
          stroke="#2E1A12"
          strokeWidth="2.0"
          strokeLinecap="round"
        />
      ) : emotion === 'sad' ? (
        <path
          d="M 117 137.5 Q 124 131.5 131 137.5"
          fill="none"
          stroke="#2E1A12"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ) : emotion === 'angry' ? (
        <path
          d="M 117 136.5 Q 120.5 132.5 124 135.5 Q 127.5 132.5 131 136.5"
          fill="none"
          stroke="#2E1A12"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ) : emotion === 'surprised' ? (
        <ellipse cx="124" cy="136.5" rx="4.2" ry="5.2" fill="#7F1D1D" stroke="#2E1A12" strokeWidth="1.8" />
      ) : emotion === 'thinking' ? (
        <path d="M 120 135.5 Q 125 135.5 128.5 133.2" fill="none" stroke="#2E1A12" strokeWidth="2.1" strokeLinecap="round" />
      ) : emotion === 'sleepy' ? (
        <motion.circle
          cx="124"
          cy="135.5"
          r="2.7"
          fill="#F06D78"
          stroke="#2E1A12"
          strokeWidth="1.6"
          animate={reducedMotion ? { r: 2.7 } : { r: [2.3, 3.1, 2.3] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
        />
      ) : (
        <path
          d="M 115 132.5 Q 119.5 137.5 124 132.5 Q 128.5 137.5 133 132.5"
          fill="none"
          stroke="#2E1A12"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      )}
    </g>
  );
}
