import { useId } from 'react';
import type { KitsuEmotion } from '../../types/kitsu';

interface KitsuHeadProps {
  emotion: KitsuEmotion;
  furGradId: string;
}

export function KitsuHead({ emotion, furGradId }: KitsuHeadProps) {
  const uid = useId();
  const headClipId = `${uid}-head-clip`;
  const blushGradId = `${uid}-blush-grad`;

  const showBlush =
    emotion === 'shy' || emotion === 'happy' || emotion === 'excited' || emotion === 'caring';

  return (
    <g>
      <defs>
        <clipPath id={headClipId}>
          <path d="M 60 112 C 58 76, 87 60, 124 60 C 161 60, 190 76, 188 112 C 188 143, 160 162, 124 162 C 88 162, 60 143, 60 112 Z" />
        </clipPath>
        <radialGradient id={blushGradId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#F47278" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#F47278" stopOpacity="0" />
        </radialGradient>
      </defs>

      <path
        d="M 61 112 C 51 113, 50 120, 58 123 C 51 126, 53 133, 63 133"
        fill="#FA9C5C"
        stroke="#B5501E"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 187 112 C 197 113, 198 120, 190 123 C 197 126, 195 133, 185 133"
        fill="#FA9C5C"
        stroke="#B5501E"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <g clipPath={`url(#${headClipId})`}>
        <path
          d="M 60 112 C 58 76, 87 60, 124 60 C 161 60, 190 76, 188 112 C 188 143, 160 162, 124 162 C 88 162, 60 143, 60 112 Z"
          fill={`url(#${furGradId})`}
        />
        <ellipse cx="124" cy="72" rx="38" ry="12" fill="#FFBC88" opacity="0.35" />
        <path
          d="M 58 116 C 72 113, 88 118, 100 128 C 109 121, 117 117, 124 117 C 131 117, 139 121, 148 128 C 160 118, 176 113, 190 116 L 190 166 L 58 166 Z"
          fill="#FFF8EE"
        />
        <path
          d="M 88 153 C 106 161, 142 161, 160 153 L 160 164 L 88 164 Z"
          fill="#EED9C4"
          opacity="0.55"
        />
        <path
          d="M 116 61 C 118 72, 122 76, 124 77 C 126 76, 130 72, 132 61 Z"
          fill="#FFF8EE"
        />
      </g>

      <path
        d="M 60 112 C 58 76, 87 60, 124 60 C 161 60, 190 76, 188 112 C 188 143, 160 162, 124 162 C 88 162, 60 143, 60 112 Z"
        fill="none"
        stroke="#B5501E"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />

      {showBlush && (
        <g opacity={emotion === 'shy' ? 0.95 : 0.6}>
          <ellipse cx="83" cy="129" rx="12" ry="6.5" fill={`url(#${blushGradId})`} />
          <ellipse cx="165" cy="129" rx="12" ry="6.5" fill={`url(#${blushGradId})`} />
          {emotion === 'shy' && (
            <>
              <line x1="78" y1="127" x2="81" y2="131" stroke="#E05259" strokeWidth="1.3" strokeLinecap="round" />
              <line x1="83" y1="127" x2="86" y2="131" stroke="#E05259" strokeWidth="1.3" strokeLinecap="round" />
              <line x1="160" y1="127" x2="163" y2="131" stroke="#E05259" strokeWidth="1.3" strokeLinecap="round" />
              <line x1="165" y1="127" x2="168" y2="131" stroke="#E05259" strokeWidth="1.3" strokeLinecap="round" />
            </>
          )}
        </g>
      )}
    </g>
  );
}
