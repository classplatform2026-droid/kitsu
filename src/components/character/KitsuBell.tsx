import { motion } from 'motion/react';
import type { KitsuEmotion } from '../../types/kitsu';

interface KitsuBellProps {
  emotion: KitsuEmotion;
  speed: number;
  bellGradId: string;
}

const BELL_PIVOT = { x: 124, y: 173 };

export function KitsuBell({ emotion, speed, bellGradId }: KitsuBellProps) {
  const jingle = emotion === 'excited' || emotion === 'happy' || emotion === 'surprised';
  return (
    <g transform={`translate(${BELL_PIVOT.x}, ${BELL_PIVOT.y})`}>
      <motion.g
        style={{ transformOrigin: '0px 0px' }}
        animate={jingle ? { rotate: [-11, 13, -9, 7, 0] } : { rotate: [-2, 2, -2] }}
        transition={{
          duration: jingle ? 0.52 / Math.max(0.3, speed) : 3.2 / Math.max(0.3, speed),
          repeat: Infinity,
          ease: 'easeInOut',
        }}
      >
        <g transform={`translate(${-BELL_PIVOT.x}, ${-BELL_PIVOT.y})`}>
          <circle cx="124" cy="173" r="2.5" fill="#F59E0B" stroke="#92400E" strokeWidth="1.2" />
          <circle cx="124" cy="182" r="7.4" fill={`url(#${bellGradId})`} stroke="#92400E" strokeWidth="1.8" />
          <path d="M 117.2 181.5 Q 124 184 130.8 181.5" fill="none" stroke="#B45309" strokeWidth="1.3" opacity="0.65" />
          <ellipse cx="121" cy="178.8" rx="2.5" ry="1.6" transform="rotate(-25 121 178.8)" fill="#FEF9C3" opacity="0.95" />
          <path d="M 120 185 Q 124 187.2 128 185" fill="none" stroke="#78350F" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="124" cy="185.8" r="1.5" fill="#78350F" />
        </g>
      </motion.g>
    </g>
  );
}
