import { motion } from 'motion/react';
import type { AutonomousActivityId } from '../../services/activity/autonomousActivityScheduler';
import type { GameReactionState } from '../../services/games/gameTypes';
import type { KitsuEmotion } from '../../types/kitsu';
import type { IdleMicroAction } from './KitsuTail';

interface KitsuPawsProps {
  emotion: KitsuEmotion;
  speed: number;
  furGradId: string;
  microAction?: IdleMicroAction;
  autonomousActivity?: AutonomousActivityId;
  gameReaction?: GameReactionState;
}

const LEFT_SHOULDER = { x: 96, y: 173 };
const RIGHT_SHOULDER = { x: 152, y: 173 };

export function KitsuPaws({
  emotion,
  speed,
  furGradId,
  microAction = 'none',
  autonomousActivity = 'idle',
  gameReaction = 'idle',
}: KitsuPawsProps) {
  const dur = 0.56 / Math.max(0.3, speed);
  const walkDur = 0.54 / Math.max(0.3, speed);

  const isWalking = autonomousActivity === 'walk_room';
  const isReading = autonomousActivity === 'read_book';
  const isOrbPlay = autonomousActivity === 'play_magic_orb';
  const isMusic = autonomousActivity === 'listen_music';
  const isCoding = autonomousActivity === 'coding_buddy';
  const isGaming = autonomousActivity === 'gaming_cheer';
  const isTea = autonomousActivity === 'cozy_tea';
  const isSeeking = autonomousActivity === 'seek_attention' || gameReaction === 'invited';
  const isStretching = microAction === 'stretch' || autonomousActivity === 'stretch_yawn';
  const isNapping = autonomousActivity === 'nap';
  const isCelebrating = gameReaction === 'celebrating' || gameReaction === 'winning';
  const isTeasing = gameReaction === 'teasing';
  const isLosing = gameReaction === 'losing';
  const isGameThinking = gameReaction === 'thinking';

  const leftArmAnim = isCelebrating
    ? { rotate: [32, 54, 32] }
    : isTeasing
      ? { rotate: [-36, -24, -36] }
      : isLosing
        ? { rotate: [-12, -16, -12] }
        : isGameThinking
          ? { rotate: [-36, -40, -36] }
          : isStretching
            ? { rotate: [0, 38, 44, 0] }
            : isCoding
              ? { rotate: [-20, -31, -20] }
              : isGaming
                ? { rotate: [-26, -19, -26] }
                : isTea
                  ? { rotate: [-27, -23, -27] }
                  : isMusic
                    ? { rotate: [10, 26, 10] }
                    : isReading
                      ? { rotate: [-28, -25, -28] }
                      : isOrbPlay
                        ? { rotate: [-36, -18, -36] }
                        : isWalking
                          ? { rotate: [-14, 16, -14] }
                          : isSeeking
                            ? { rotate: [16, 24, 16] }
                            : isNapping
                              ? { rotate: [-12, -10, -12] }
                              : microAction === 'happy_wag'
                                ? { rotate: [12, 28, 12] }
                                : emotion === 'excited'
                                  ? { rotate: [20, 42, 20] }
                                  : emotion === 'happy' || emotion === 'caring'
                                    ? { rotate: [10, 24, 10] }
                                    : emotion === 'shy'
                                      ? { rotate: [-15, -20, -15] }
                                      : emotion === 'thinking'
                                        ? { rotate: [-34, -38, -34] }
                                        : emotion === 'surprised'
                                          ? { rotate: [24, 30, 24] }
                                          : { rotate: [0, 3.5, 0] };

  const rightArmAnim = isCelebrating
    ? { rotate: [-32, -54, -32] }
    : isTeasing
      ? { rotate: [12, 22, 12] }
      : isLosing
        ? { rotate: [12, 16, 12] }
        : isGameThinking
          ? { rotate: [6, 10, 6] }
          : isStretching
            ? { rotate: [0, -38, -44, 0] }
            : isCoding
              ? { rotate: [31, 20, 31] }
              : isGaming
                ? { rotate: [26, 19, 26] }
                : isTea
                  ? { rotate: [27, 23, 27] }
                  : isMusic
                    ? { rotate: [-10, -26, -10] }
                    : isReading
                      ? { rotate: [28, 25, 28] }
                      : isOrbPlay
                        ? { rotate: [36, 18, 36] }
                        : isWalking
                          ? { rotate: [-14, 16, -14] }
                          : isSeeking
                            ? { rotate: [-48, -74, -48] }
                            : isNapping
                              ? { rotate: [12, 10, 12] }
                              : microAction === 'happy_wag'
                                ? { rotate: [-12, -28, -12] }
                                : emotion === 'excited'
                                  ? { rotate: [-20, -42, -20] }
                                  : emotion === 'happy' || emotion === 'caring'
                                    ? { rotate: [-10, -24, -10] }
                                    : emotion === 'shy'
                                      ? { rotate: [15, 20, 15] }
                                      : emotion === 'surprised'
                                        ? { rotate: [-24, -30, -24] }
                                        : { rotate: [0, -3.5, 0] };

  const armDuration = isCelebrating
    ? 0.48 / Math.max(0.3, speed)
    : isCoding
      ? 0.38 / Math.max(0.3, speed)
      : isGaming
        ? 0.52 / Math.max(0.3, speed)
        : isMusic
          ? 0.68 / Math.max(0.3, speed)
          : isTeasing
            ? 0.62 / Math.max(0.3, speed)
            : isLosing
              ? 1.4 / Math.max(0.3, speed)
              : isStretching
                ? 2.1 / Math.max(0.3, speed)
                : isWalking
                  ? walkDur
                  : isSeeking || isOrbPlay
                    ? 0.72 / Math.max(0.3, speed)
                    : emotion === 'excited' || emotion === 'happy' || microAction === 'happy_wag'
                      ? dur
                      : 2.5 / Math.max(0.3, speed);

  return (
    <g>
      {/* Feet / Paws */}
      <g>
        <motion.g
          animate={
            isWalking
              ? { y: [0, -6, 0], x: [-2, 3, -2] }
              : { y: 0, x: 0 }
          }
          transition={
            isWalking
              ? { duration: walkDur, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 0.25 }
          }
        >
          <ellipse cx="101" cy="230" rx="13" ry="8.5" fill="#FFF8EE" stroke="#B5501E" strokeWidth="2.2" />
          <path d="M 96 229 L 96 235 M 101 230 L 101 236 M 106 229 L 106 235" stroke="#B5501E" strokeWidth="1.3" strokeLinecap="round" />
        </motion.g>

        <motion.g
          animate={
            isWalking
              ? { y: [-6, 0, -6], x: [3, -2, 3] }
              : { y: 0, x: 0 }
          }
          transition={
            isWalking
              ? { duration: walkDur, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 0.25 }
          }
        >
          <ellipse cx="147" cy="230" rx="13" ry="8.5" fill="#FFF8EE" stroke="#B5501E" strokeWidth="2.2" />
          <path d="M 142 229 L 142 235 M 147 230 L 147 236 M 152 229 L 152 235" stroke="#B5501E" strokeWidth="1.3" strokeLinecap="round" />
        </motion.g>
      </g>

      {/* Left Arm */}
      <g transform={`translate(${LEFT_SHOULDER.x}, ${LEFT_SHOULDER.y})`}>
        <motion.g
          style={{ transformOrigin: '0px 0px' }}
          animate={leftArmAnim}
          transition={{
            duration: armDuration,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
        >
          <g transform={`translate(${-LEFT_SHOULDER.x}, ${-LEFT_SHOULDER.y})`}>
            <path
              d="M 96 165 C 102 165, 105 171, 103 182 C 100 198, 92 208, 84 204 C 75 198, 79 178, 90 168 C 92 166, 94 165, 96 165 Z"
              fill={`url(#${furGradId})`}
              stroke="#B5501E"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <ellipse cx="87.5" cy="199.5" rx="6.8" ry="6" fill="#FFF8EE" />
            <ellipse cx="87.5" cy="200.5" rx="2.7" ry="2" fill="#F8A5A5" opacity="0.55" />
          </g>
        </motion.g>
      </g>

      {/* Right Arm */}
      <g transform={`translate(${RIGHT_SHOULDER.x}, ${RIGHT_SHOULDER.y})`}>
        <motion.g
          style={{ transformOrigin: '0px 0px' }}
          animate={rightArmAnim}
          transition={{
            duration: armDuration,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
        >
          <g transform={`translate(${-RIGHT_SHOULDER.x}, ${-RIGHT_SHOULDER.y})`}>
            <path
              d="M 152 165 C 146 165, 143 171, 145 182 C 148 198, 156 208, 164 204 C 173 198, 169 178, 158 168 C 156 166, 154 165, 152 165 Z"
              fill={`url(#${furGradId})`}
              stroke="#B5501E"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <ellipse cx="160.5" cy="199.5" rx="6.8" ry="6" fill="#FFF8EE" />
            <ellipse cx="160.5" cy="200.5" rx="2.7" ry="2" fill="#F8A5A5" opacity="0.55" />
          </g>
        </motion.g>
      </g>
    </g>
  );
}
