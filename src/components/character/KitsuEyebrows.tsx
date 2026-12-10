import type { KitsuEmotion } from '../../types/kitsu';

interface KitsuEyebrowsProps {
  emotion: KitsuEmotion;
}

export function KitsuEyebrows({ emotion }: KitsuEyebrowsProps) {
  let leftD = 'M 86 93 Q 95 89 104 93';
  let rightD = 'M 144 93 Q 153 89 162 93';

  if (emotion === 'angry') {
    leftD = 'M 85 90 L 106 98';
    rightD = 'M 163 90 L 142 98';
  } else if (emotion === 'sad' || emotion === 'shy' || emotion === 'caring') {
    leftD = 'M 85 97 Q 95 93 105 89';
    rightD = 'M 163 97 Q 153 93 143 89';
  } else if (emotion === 'surprised' || emotion === 'excited') {
    leftD = 'M 85 88 Q 95 82 105 88';
    rightD = 'M 143 88 Q 153 82 163 88';
  } else if (emotion === 'thinking') {
    leftD = 'M 86 94 Q 95 91 104 93';
    rightD = 'M 143 88 Q 153 82 163 88';
  }

  return (
    <g>
      <path d={leftD} fill="none" stroke="#853512" strokeWidth="2.5" strokeLinecap="round" />
      <path d={rightD} fill="none" stroke="#853512" strokeWidth="2.5" strokeLinecap="round" />
    </g>
  );
}
