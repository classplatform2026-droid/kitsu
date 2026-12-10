import type { KitsuEmotion } from '../../types/kitsu';

interface KitsuBodyProps {
  emotion: KitsuEmotion;
  furGradId: string;
}

export function KitsuBody({ emotion, furGradId }: KitsuBodyProps) {
  const isSquished = emotion === 'sleepy' || emotion === 'shy';
  return (
    <g transform={isSquished ? 'translate(0, 2) scale(1, 0.985)' : undefined}>
      <path
        d="M 94 162 C 80 172, 76 198, 84 218 C 90 231, 104 234, 124 234 C 144 234, 158 231, 164 218 C 172 198, 168 172, 154 162 Z"
        fill={`url(#${furGradId})`}
        stroke="#B5501E"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M 105 168 C 97 182, 98 212, 108 227 C 114 232, 134 232, 140 227 C 150 212, 151 182, 143 168 C 133 175, 115 175, 105 168 Z"
        fill="#FFF8EE"
      />
      <path
        d="M 98 170 C 110 179, 138 179, 150 170 C 146 177, 136 182, 124 182 C 112 182, 102 177, 98 170 Z"
        fill="#D99B72"
        opacity="0.32"
      />
    </g>
  );
}
