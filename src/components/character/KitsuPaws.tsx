import { motion } from 'motion/react';
import type { KitsuEmotion } from '../../types/kitsu';
import type { IdleMicroAction } from './KitsuTail';

interface KitsuPawsProps {
  emotion: KitsuEmotion;
  speed: number;
  furGradId: string;
  microAction?: IdleMicroAction;
}

const LEFT_SHOULDER = { x: 96, y: 173 };
const RIGHT_SHOULDER = { x: 152, y: 173 };

export function KitsuPaws({
  emotion,
  speed,
  furGradId,
  microAction = 'none',
}: KitsuPawsProps) {
  const dur = 0.56 / Math.max(0.3, speed);

  const leftArmAnim =
    microAction === 'stretch'
      ? { rotate: [0, 38, 42, 0] }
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

  const rightArmAnim =
    microAction === 'stretch'
      ? { rotate: [0, -38, -42, 0] }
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

  return (
    <g>
      <g>
        <ellipse cx="101" cy="230" rx="13" ry="8.5" fill="#FFF8EE" stroke="#B5501E" strokeWidth="2.2" />
        <path d="M 96 229 L 96 235 M 101 230 L 101 236 M 106 229 L 106 235" stroke="#B5501E" strokeWidth="1.3" strokeLinecap="round" />

        <ellipse cx="147" cy="230" rx="13" ry="8.5" fill="#FFF8EE" stroke="#B5501E" strokeWidth="2.2" />
        <path d="M 142 229 L 142 235 M 147 230 L 147 236 M 152 229 L 152 235" stroke="#B5501E" strokeWidth="1.3" strokeLinecap="round" />
      </g>

      <g transform={`translate(${LEFT_SHOULDER.x}, ${LEFT_SHOULDER.y})`}>
        <motion.g
          style={{ transformOrigin: '0px 0px' }}
          animate={leftArmAnim}
          transition={{
            duration:
              microAction === 'stretch'
                ? 1.8 / Math.max(0.3, speed)
                : emotion === 'excited' || emotion === 'happy' || microAction === 'happy_wag'
                  ? dur
                  : 2.5 / Math.max(0.3, speed),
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

      <g transform={`translate(${RIGHT_SHOULDER.x}, ${RIGHT_SHOULDER.y})`}>
        <motion.g
          style={{ transformOrigin: '0px 0px' }}
          animate={rightArmAnim}
          transition={{
            duration:
              microAction === 'stretch'
                ? 1.8 / Math.max(0.3, speed)
                : emotion === 'excited' || emotion === 'happy' || microAction === 'happy_wag'
                  ? dur
                  : 2.5 / Math.max(0.3, speed),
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
