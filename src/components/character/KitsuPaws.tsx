import { motion } from 'motion/react';
import type { AutonomousActivityId } from '../../services/activity/autonomousActivityScheduler';
import type { AudioBeatTelemetry } from '../../services/companion/audioBeatEngine';
import { KITSU_PALETTES, type KitsuPalette } from '../../services/companion/characterTheme';
import type { GameReactionState } from '../../services/games/gameTypes';
import type { KitsuEmotion } from '../../types/kitsu';
import type { IdleMicroAction } from './KitsuTail';

export type DeskTrashAnimState = 'none' | 'hovering' | 'confirming' | 'eating' | 'celebrating';

interface KitsuPawsProps {
  emotion: KitsuEmotion;
  speed: number;
  furGradId: string;
  palette?: KitsuPalette;
  microAction?: IdleMicroAction;
  autonomousActivity?: AutonomousActivityId;
  gameReaction?: GameReactionState;
  audioBeat?: AudioBeatTelemetry | null;
  isPerched?: boolean;
  dragTrashState?: DeskTrashAnimState;
  pawToCheek?: boolean;
  chinRest?: boolean;
  awaitingWave?: boolean;
  reducedMotion?: boolean;
}

const LEFT_SHOULDER = { x: 96, y: 173 };
const RIGHT_SHOULDER = { x: 152, y: 173 };
const LEFT_HIP_LEG = { x: 103, y: 224 };
const RIGHT_HIP_LEG = { x: 145, y: 224 };

export function KitsuPaws({
  emotion,
  speed,
  furGradId,
  palette = KITSU_PALETTES.classic_fox,
  microAction = 'none',
  autonomousActivity = 'idle',
  gameReaction = 'idle',
  audioBeat = null,
  isPerched = false,
  dragTrashState = 'none',
  pawToCheek = false,
  chinRest = false,
  awaitingWave = false,
  reducedMotion = false,
}: KitsuPawsProps) {
  const dur = 0.56 / Math.max(0.3, speed);
  const walkDur = 0.54 / Math.max(0.3, speed);
  const dangleDur = 0.96 / Math.max(0.3, speed);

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
  const isCelebrating =
    gameReaction === 'celebrating' || gameReaction === 'winning' || dragTrashState === 'celebrating';
  const isTeasing = gameReaction === 'teasing';
  const isLosing = gameReaction === 'losing';
  const isGameThinking = gameReaction === 'thinking';
  const isTrashHovering = dragTrashState === 'hovering';
  const isTrashEating = dragTrashState === 'eating';
  const showDanglingLegs = isPerched && !isWalking && !isNapping;
  const beatGrooveActive = Boolean(
    audioBeat?.active &&
      !audioBeat.isSilent &&
      !reducedMotion &&
      !isTrashHovering &&
      !isTrashEating &&
      !isCelebrating &&
      !isReading &&
      !isCoding &&
      !isTea &&
      !isWalking &&
      !isNapping &&
      !isStretching &&
      !chinRest
  );

  const leftArmAnim = reducedMotion
    ? { rotate: 0 }
    : isTrashHovering
      ? { rotate: [42, 54, 42] }
      : isTrashEating
        ? { rotate: [-26, -10, -26] }
        : isCelebrating
          ? { rotate: [32, 54, 32] }
          : isTeasing
            ? { rotate: [-36, -24, -36] }
            : isLosing
              ? { rotate: [-12, -16, -12] }
              : isGameThinking || chinRest
                ? { rotate: [-36, -40, -36] }
                : isStretching
                  ? { rotate: [0, 38, 44, 0] }
                  : isCoding
                    ? { rotate: [-20, -31, -20] }
                    : isGaming
                      ? { rotate: [-26, -19, -26] }
                      : isTea
                        ? { rotate: [-27, -23, -27] }
                        : beatGrooveActive && audioBeat
                          ? {
                              rotate: Number(
                                (12 + audioBeat.pawGrooveDeg + audioBeat.snarePulse * 9.5).toFixed(2)
                              ),
                            }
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
                                    : awaitingWave
                                      ? { rotate: [12, 20, 12] }
                                      : isNapping
                                        ? { rotate: [-12, -10, -12] }
                                        : microAction === 'happy_wag'
                                          ? { rotate: [12, 28, 12] }
                                          : pawToCheek
                                            ? { rotate: [-24, -30, -24] }
                                            : showDanglingLegs
                                              ? { rotate: [6, 14, 6] }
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

  const rightArmAnim = reducedMotion
    ? { rotate: 0 }
    : isTrashHovering
      ? { rotate: [-42, -54, -42] }
      : isTrashEating
        ? { rotate: [26, 10, 26] }
        : isCelebrating
          ? { rotate: [-32, -54, -32] }
          : isTeasing
            ? { rotate: [12, 22, 12] }
            : isLosing
              ? { rotate: [12, 16, 12] }
              : isGameThinking || chinRest
                ? { rotate: [6, 10, 6] }
                : isStretching
                  ? { rotate: [0, -38, -44, 0] }
                  : isCoding
                    ? { rotate: [31, 20, 31] }
                    : isGaming
                      ? { rotate: [26, 19, 26] }
                      : isTea
                        ? { rotate: [27, 23, 27] }
                        : beatGrooveActive && audioBeat
                          ? {
                              rotate: Number(
                                (-12 + audioBeat.pawGrooveDeg - audioBeat.snarePulse * 9.5).toFixed(
                                  2
                                )
                              ),
                            }
                          : isMusic
                            ? { rotate: [-10, -26, -10] }
                            : isReading
                              ? { rotate: [28, 25, 28] }
                              : isOrbPlay
                                ? { rotate: [36, 18, 36] }
                                : isWalking
                                  ? { rotate: [-14, 16, -14] }
                                  : isSeeking || awaitingWave
                                    ? { rotate: [-48, -72, -48] }
                                    : isNapping
                                      ? { rotate: [12, 10, 12] }
                                      : microAction === 'happy_wag'
                                        ? { rotate: [-12, -28, -12] }
                                        : pawToCheek
                                          ? { rotate: [24, 30, 24] }
                                          : showDanglingLegs
                                            ? { rotate: [-6, -14, -6] }
                                            : emotion === 'excited'
                                              ? { rotate: [-20, -42, -20] }
                                              : emotion === 'happy' || emotion === 'caring'
                                                ? { rotate: [-10, -24, -10] }
                                                : emotion === 'shy'
                                                  ? { rotate: [15, 20, 15] }
                                                  : emotion === 'surprised'
                                                    ? { rotate: [-24, -30, -24] }
                                                    : { rotate: [0, -3.5, 0] };

  const armDuration = beatGrooveActive
    ? 0.08
    : isTrashEating
      ? 0.32 / Math.max(0.3, speed)
      : isTrashHovering
        ? 0.5 / Math.max(0.3, speed)
        : isCelebrating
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
                        : isSeeking || isOrbPlay || awaitingWave
                          ? 0.72 / Math.max(0.3, speed)
                          : emotion === 'excited' || emotion === 'happy' || microAction === 'happy_wag'
                            ? dur
                            : showDanglingLegs
                              ? dangleDur * 1.4
                              : 2.5 / Math.max(0.3, speed);

  return (
    <g>
      {showDanglingLegs ? (
        <g>
          <g transform={`translate(${LEFT_HIP_LEG.x}, ${LEFT_HIP_LEG.y})`}>
            <motion.g
              style={{ transformOrigin: '0px 0px' }}
              animate={
                reducedMotion
                  ? { rotate: 0 }
                  : { rotate: isTrashHovering || isCelebrating ? [-22, 22, -22] : [-15, 14, -15] }
              }
              transition={{
                duration: isTrashHovering || isCelebrating ? dangleDur * 0.65 : dangleDur,
                repeat: reducedMotion ? 0 : Infinity,
                ease: 'easeInOut',
              }}
            >
              <g transform={`translate(${-LEFT_HIP_LEG.x}, ${-LEFT_HIP_LEG.y})`}>
                <path
                  d="M 97 221 C 94 233, 94 244, 100 248 C 107 250, 112 241, 111 224 Z"
                  fill={`url(#${furGradId})`}
                  stroke={palette.outline}
                  strokeWidth="2.1"
                  strokeLinejoin="round"
                />
                <ellipse cx="101.5" cy="247" rx="7.5" ry="6" fill={palette.muzzleCream} stroke={palette.outline} strokeWidth="1.9" />
                <ellipse cx="101.5" cy="247.5" rx="3" ry="2.2" fill={palette.pawPad} opacity="0.72" />
              </g>
            </motion.g>
          </g>

          <g transform={`translate(${RIGHT_HIP_LEG.x}, ${RIGHT_HIP_LEG.y})`}>
            <motion.g
              style={{ transformOrigin: '0px 0px' }}
              animate={
                reducedMotion
                  ? { rotate: 0 }
                  : { rotate: isTrashHovering || isCelebrating ? [22, -22, 22] : [14, -15, 14] }
              }
              transition={{
                duration: isTrashHovering || isCelebrating ? dangleDur * 0.65 : dangleDur,
                repeat: reducedMotion ? 0 : Infinity,
                ease: 'easeInOut',
              }}
            >
              <g transform={`translate(${-RIGHT_HIP_LEG.x}, ${-RIGHT_HIP_LEG.y})`}>
                <path
                  d="M 137 224 C 136 241, 141 250, 148 248 C 154 244, 154 233, 151 221 Z"
                  fill={`url(#${furGradId})`}
                  stroke={palette.outline}
                  strokeWidth="2.1"
                  strokeLinejoin="round"
                />
                <ellipse cx="146.5" cy="247" rx="7.5" ry="6" fill={palette.muzzleCream} stroke={palette.outline} strokeWidth="1.9" />
                <ellipse cx="146.5" cy="247.5" rx="3" ry="2.2" fill={palette.pawPad} opacity="0.72" />
              </g>
            </motion.g>
          </g>
        </g>
      ) : (
        <g>
          <motion.g
            animate={
              isWalking && !reducedMotion
                ? { y: [0, -6, 0], x: [-2, 3, -2] }
                : { y: 0, x: 0 }
            }
            transition={
              isWalking && !reducedMotion
                ? { duration: walkDur, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 0.25 }
            }
          >
            <ellipse cx="101" cy="230" rx="13" ry="8.5" fill={palette.muzzleCream} stroke={palette.outline} strokeWidth="2.2" />
            <ellipse cx="101" cy="227" rx="8" ry="2.5" fill={palette.furHighlight} opacity="0.3" />
            <path d="M 96 229 L 96 235 M 101 230 L 101 236 M 106 229 L 106 235" stroke={palette.outline} strokeWidth="1.3" strokeLinecap="round" />
          </motion.g>

          <motion.g
            animate={
              isWalking && !reducedMotion
                ? { y: [-6, 0, -6], x: [3, -2, 3] }
                : { y: 0, x: 0 }
            }
            transition={
              isWalking && !reducedMotion
                ? { duration: walkDur, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 0.25 }
            }
          >
            <ellipse cx="147" cy="230" rx="13" ry="8.5" fill={palette.muzzleCream} stroke={palette.outline} strokeWidth="2.2" />
            <ellipse cx="147" cy="227" rx="8" ry="2.5" fill={palette.furHighlight} opacity="0.3" />
            <path d="M 142 229 L 142 235 M 147 230 L 147 236 M 152 229 L 152 235" stroke={palette.outline} strokeWidth="1.3" strokeLinecap="round" />
          </motion.g>
        </g>
      )}

      {/* Left Arm */}
      <g transform={`translate(${LEFT_SHOULDER.x}, ${LEFT_SHOULDER.y})`}>
        <motion.g
          style={{ transformOrigin: '0px 0px' }}
          animate={leftArmAnim}
          transition={{
            duration: reducedMotion ? 0 : armDuration,
            repeat: reducedMotion || beatGrooveActive ? 0 : Infinity,
            ease: beatGrooveActive ? 'easeOut' : 'easeInOut',
          }}
        >
          <g transform={`translate(${-LEFT_SHOULDER.x}, ${-LEFT_SHOULDER.y})`}>
            <path
              d="M 96 165 C 102 165, 105 171, 103 182 C 100 198, 92 208, 84 204 C 75 198, 79 178, 90 168 C 92 166, 94 165, 96 165 Z"
              fill={`url(#${furGradId})`}
              stroke={palette.outline}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <ellipse cx="87.5" cy="199.5" rx="6.8" ry="6" fill={palette.muzzleCream} />
            <ellipse cx="87.5" cy="200.5" rx="2.7" ry="2" fill={palette.pawPad} opacity="0.62" />
          </g>
        </motion.g>
      </g>

      {/* Right Arm */}
      <g transform={`translate(${RIGHT_SHOULDER.x}, ${RIGHT_SHOULDER.y})`}>
        <motion.g
          style={{ transformOrigin: '0px 0px' }}
          animate={rightArmAnim}
          transition={{
            duration: reducedMotion ? 0 : armDuration,
            repeat: reducedMotion || beatGrooveActive ? 0 : Infinity,
            ease: beatGrooveActive ? 'easeOut' : 'easeInOut',
          }}
        >
          <g transform={`translate(${-RIGHT_SHOULDER.x}, ${-RIGHT_SHOULDER.y})`}>
            <path
              d="M 152 165 C 146 165, 143 171, 145 182 C 148 198, 156 208, 164 204 C 173 198, 169 178, 158 168 C 156 166, 154 165, 152 165 Z"
              fill={`url(#${furGradId})`}
              stroke={palette.outline}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <ellipse cx="160.5" cy="199.5" rx="6.8" ry="6" fill={palette.muzzleCream} />
            <ellipse cx="160.5" cy="200.5" rx="2.7" ry="2" fill={palette.pawPad} opacity="0.62" />
          </g>
        </motion.g>
      </g>
    </g>
  );
}
