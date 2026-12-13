import type { CompanionContextSnapshot } from '../../types/kitsu';

export type AudioVibeKind = 'music' | 'cinema' | 'match' | 'idle';
export type AudioBeatSource = 'off' | 'system' | 'mic' | 'ambient';

export interface AudioBeatTelemetry {
  active: boolean;
  source: AudioBeatSource;
  vibe: AudioVibeKind;
  energy: number;
  bass: number;
  mid: number;
  beatPulse: number;
  bpm: number;
  beatCount: number;
  earGrooveDeg: number;
  tailGrooveDeg: number;
  headBobDeg: number;
  headBounceY: number;
}

export const INACTIVE_AUDIO_BEAT_TELEMETRY: AudioBeatTelemetry = {
  active: false,
  source: 'off',
  vibe: 'idle',
  energy: 0,
  bass: 0,
  mid: 0,
  beatPulse: 0,
  bpm: 0,
  beatCount: 0,
  earGrooveDeg: 0,
  tailGrooveDeg: 0,
  headBobDeg: 0,
  headBounceY: 0,
};

export interface BeatTrackerState {
  prevAtMs: number;
  energyAvg: number;
  bassAvg: number;
  beatPulse: number;
  lastBeatAtMs: number;
  beatIntervalsMs: number[];
  smoothedBpm: number;
  beatCount: number;
  phaseRad: number;
}

export function createBeatTrackerState(): BeatTrackerState {
  return {
    prevAtMs: 0,
    energyAvg: 0,
    bassAvg: 0,
    beatPulse: 0,
    lastBeatAtMs: 0,
    beatIntervalsMs: [],
    smoothedBpm: 0,
    beatCount: 0,
    phaseRad: 0,
  };
}

const MATCH_KEYWORD_RX =
  /\b(?:cricket|football|soccer|ipl|bpl|t20|odi|test\s*match|world\s*cup|champions\s*league|premier\s*league|la\s*liga|fifa|uefa|espn|cricbuzz|t\s*sports|gtv|willow|sony\s*liv|hotstar|jio\s*cinema|match\s*live|highlights|innings|wicket|scorecard|live\s*score|penalty|kickoff)\b|খেলা|ক্রিকেট|ফুটবল|ম্যাচ/i;
const VERSUS_MATCH_RX = /\b[a-z]{2,12}\s+vs\.?\s+[a-z]{2,12}\b/i;
const MUSIC_KEYWORD_RX =
  /\b(?:spotify|youtube\s*music|soundcloud|foobar2000|aimp|winamp|musicbee|itunes|apple\s*music|lo-?fi|chillhop|beats|song|music|album|cover|remix|ost|playlist)\b|গান|♪|♫/i;
const CINEMA_FILE_OR_TITLE_RX =
  /\b(?:netflix|prime\s*video|disney\+?|hulu|potplayer|mpv|mpc-hc|twitch|cinema|movie|film|series|season\s*\d+|episode\s*\d+|ep\s*\d+|trailer|1080p|720p|2160p|x264|x265|bluray|webrip)\b|\.(?:mp4|mkv|avi|mov|webm)\b|সিনেমা|মুভি|নাটক/i;
const VIDEO_PLAYER_RX = /\b(?:youtube|vlc)\b/i;

export function classifyAudioVibeFromContext(
  context?: Partial<CompanionContextSnapshot> | null
): AudioVibeKind {
  if (!context) return 'idle';
  const title = (context.windowTitle || '').trim();
  const hint = (context.mediaHint || '').trim();
  const appName = (context.appName || '').trim();
  const combined = `${appName} ${hint} ${title}`.trim();

  if (!combined && context.category !== 'music' && context.category !== 'video') {
    return 'idle';
  }

  const isCodingTool =
    context.category === 'coding' || /\b(?:vs\s*code|visual\s*studio|cursor|windsurf)\b/i.test(combined);

  if (
    MATCH_KEYWORD_RX.test(combined) ||
    (!isCodingTool && context.category !== 'coding' && VERSUS_MATCH_RX.test(combined))
  ) {
    return 'match';
  }

  if (CINEMA_FILE_OR_TITLE_RX.test(combined)) {
    return 'cinema';
  }

  if (context.category === 'music' || MUSIC_KEYWORD_RX.test(combined)) {
    return 'music';
  }

  if (context.category === 'video' || VIDEO_PLAYER_RX.test(combined)) {
    return 'cinema';
  }

  return 'idle';
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function computeGrooveAngles(params: {
  vibe: AudioVibeKind;
  phaseRad: number;
  energy: number;
  bass: number;
  beatPulse: number;
}): {
  earGrooveDeg: number;
  tailGrooveDeg: number;
  headBobDeg: number;
  headBounceY: number;
} {
  const { vibe, phaseRad, energy, bass, beatPulse } = params;
  const activeVibe: AudioVibeKind = vibe === 'idle' ? 'music' : vibe;

  if (energy < 0.02 && beatPulse < 0.04) {
    return { earGrooveDeg: 0, tailGrooveDeg: 0, headBobDeg: 0, headBounceY: 0 };
  }

  if (activeVibe === 'cinema') {
    const ear = Math.sin(phaseRad * 0.75) * (2.6 + energy * 4.5) + beatPulse * 4.2;
    const tail = Math.sin(phaseRad * 0.45) * (5.5 + energy * 7.5) + beatPulse * 3.0;
    const head = Math.cos(phaseRad * 0.45) * (2.1 + energy * 2.8);
    const bounce = -(beatPulse * 2.5 + bass * 1.4);
    return {
      earGrooveDeg: round2(clamp(ear, -13, 13)),
      tailGrooveDeg: round2(clamp(tail, -18, 18)),
      headBobDeg: round2(clamp(head, -8, 8)),
      headBounceY: round2(clamp(bounce, -7, 0)),
    };
  }

  if (activeVibe === 'match') {
    const ear = Math.sin(phaseRad * 1.15) * (4.2 + energy * 6.8) + beatPulse * 8.5;
    const tail = Math.sin(phaseRad * 0.8) * (10 + energy * 9.5) + beatPulse * 5.2;
    const head = Math.cos(phaseRad * 0.7) * (3.2 + energy * 3.8 + beatPulse * 2.2);
    const bounce = -(beatPulse * 5.4 + bass * 2.2);
    return {
      earGrooveDeg: round2(clamp(ear, -16, 16)),
      tailGrooveDeg: round2(clamp(tail, -24, 24)),
      headBobDeg: round2(clamp(head, -11, 11)),
      headBounceY: round2(clamp(bounce, -10, 0)),
    };
  }

  // 'music' (snappy kick pulse + melodic tail sway + rhythmic head bob)
  const ear = Math.sin(phaseRad) * (4.6 + energy * 6.4) + beatPulse * 7.2;
  const tail = Math.sin(phaseRad * 0.5) * (8.5 + energy * 10.5) + beatPulse * 3.8;
  const head = Math.cos(phaseRad * 0.5) * (3.0 + energy * 3.8);
  const bounce = -(beatPulse * 4.8 + bass * 2.0);
  return {
    earGrooveDeg: round2(clamp(ear, -16, 16)),
    tailGrooveDeg: round2(clamp(tail, -22, 22)),
    headBobDeg: round2(clamp(head, -10, 10)),
    headBounceY: round2(clamp(bounce, -9, 0)),
  };
}

export function stepBeatAnalysis(params: {
  tracker: BeatTrackerState;
  frequencyBins: ArrayLike<number>;
  sampleRate: number;
  fftSize: number;
  nowMs: number;
  source: AudioBeatSource;
  vibe: AudioVibeKind;
}): AudioBeatTelemetry {
  const { tracker, frequencyBins, sampleRate, fftSize, nowMs, source, vibe } = params;
  const binCount = frequencyBins.length;
  if (binCount === 0 || source === 'off') {
    return INACTIVE_AUDIO_BEAT_TELEMETRY;
  }

  const dtSec =
    tracker.prevAtMs > 0 ? clamp((nowMs - tracker.prevAtMs) / 1000, 0.01, 0.25) : 0.055;
  tracker.prevAtMs = nowMs;

  const safeSampleRate = sampleRate > 0 ? sampleRate : 48000;
  const safeFftSize = fftSize > 0 ? fftSize : binCount * 2;
  const binHz = safeSampleRate / safeFftSize;

  const bassStart = Math.max(0, Math.floor(20 / binHz));
  const bassEnd = clamp(Math.ceil(220 / binHz), bassStart + 1, binCount);
  const midStart = clamp(bassEnd, 0, binCount - 1);
  const midEnd = clamp(Math.ceil(2200 / binHz), midStart + 1, binCount);

  let bassSum = 0;
  let bassPeak = 0;
  for (let i = bassStart; i < bassEnd; i++) {
    const norm = clamp((frequencyBins[i] || 0) / 255, 0, 1);
    bassSum += norm;
    if (norm > bassPeak) bassPeak = norm;
  }
  const bassMean = bassSum / Math.max(1, bassEnd - bassStart);
  const bass = clamp(bassMean * 0.6 + bassPeak * 0.4, 0, 1);

  let midSum = 0;
  let midPeak = 0;
  for (let i = midStart; i < midEnd; i++) {
    const norm = clamp((frequencyBins[i] || 0) / 255, 0, 1);
    midSum += norm;
    if (norm > midPeak) midPeak = norm;
  }
  const midMean = midSum / Math.max(1, midEnd - midStart);
  const mid = clamp(midMean * 0.65 + midPeak * 0.35, 0, 1);

  const energy = clamp(bass * 0.58 + mid * 0.42, 0, 1);

  const prevBassAvg = tracker.bassAvg;
  const prevEnergyAvg = tracker.energyAvg;
  tracker.bassAvg = prevBassAvg * 0.86 + bass * 0.14;
  tracker.energyAvg = prevEnergyAvg * 0.88 + energy * 0.12;

  const refractoryOk = tracker.lastBeatAtMs === 0 || nowMs - tracker.lastBeatAtMs >= 240;
  const bassOnset = bass > Math.max(0.15, prevBassAvg * 1.34 + 0.04);
  const midSpike = vibe === 'match' && mid > Math.max(0.22, prevEnergyAvg * 1.42 + 0.05);
  const overallOnset = energy > Math.max(0.18, prevEnergyAvg * 1.38 + 0.045);

  if (refractoryOk && (bassOnset || overallOnset || midSpike)) {
    if (tracker.lastBeatAtMs > 0) {
      const interval = nowMs - tracker.lastBeatAtMs;
      if (interval >= 280 && interval <= 1300) {
        tracker.beatIntervalsMs.push(interval);
        if (tracker.beatIntervalsMs.length > 8) {
          tracker.beatIntervalsMs.shift();
        }
        const sorted = [...tracker.beatIntervalsMs].sort((a, b) => a - b);
        const midIdx = Math.floor(sorted.length / 2);
        const medianInterval =
          sorted.length % 2 === 0
            ? (sorted[midIdx - 1] + sorted[midIdx]) / 2
            : sorted[midIdx];
        const instantBpm = clamp(Math.round(60000 / Math.max(280, medianInterval)), 60, 185);
        tracker.smoothedBpm = tracker.smoothedBpm
          ? Math.round(tracker.smoothedBpm * 0.62 + instantBpm * 0.38)
          : instantBpm;
      }
    }
    tracker.lastBeatAtMs = nowMs;
    tracker.beatCount += 1;
    tracker.beatPulse = 1;
  } else {
    tracker.beatPulse = clamp(tracker.beatPulse * Math.exp(-dtSec * 6.8), 0, 1);
  }

  if (tracker.lastBeatAtMs > 0 && nowMs - tracker.lastBeatAtMs > 4200 && energy < 0.025) {
    tracker.smoothedBpm = 0;
  }

  const hasAudioSignal = energy >= 0.025 || tracker.beatPulse >= 0.05;
  if (hasAudioSignal) {
    const tempoBpm = tracker.smoothedBpm > 0 ? tracker.smoothedBpm : vibe === 'cinema' ? 84 : 108;
    const radPerSec = (tempoBpm / 60) * Math.PI * 2;
    tracker.phaseRad = (tracker.phaseRad + dtSec * radPerSec) % (Math.PI * 200);
  }

  const angles = computeGrooveAngles({
    vibe,
    phaseRad: tracker.phaseRad,
    energy,
    bass,
    beatPulse: tracker.beatPulse,
  });

  return {
    active: true,
    source,
    vibe,
    energy: round2(energy),
    bass: round2(bass),
    mid: round2(mid),
    beatPulse: round2(tracker.beatPulse),
    bpm: tracker.smoothedBpm,
    beatCount: tracker.beatCount,
    ...angles,
  };
}

export function stepAmbientContextVibe(
  vibe: Exclude<AudioVibeKind, 'idle'>,
  nowMs: number
): AudioBeatTelemetry {
  const bpm = vibe === 'match' ? 124 : vibe === 'cinema' ? 76 : 104;
  const beatsPerSec = bpm / 60;
  const phaseRad = (nowMs / 1000) * beatsPerSec * Math.PI * 2;
  const beatFraction = ((nowMs / 1000) * beatsPerSec) % 1;
  const beatPulse = clamp(Math.exp(-beatFraction * 4.2), 0, 1);
  const energy = vibe === 'match' ? 0.56 : vibe === 'cinema' ? 0.34 : 0.48;
  const bass = vibe === 'match' ? 0.52 : vibe === 'cinema' ? 0.3 : 0.55;
  const mid = vibe === 'match' ? 0.58 : vibe === 'cinema' ? 0.38 : 0.42;

  const angles = computeGrooveAngles({
    vibe,
    phaseRad,
    energy,
    bass,
    beatPulse,
  });

  return {
    active: true,
    source: 'ambient',
    vibe,
    energy: round2(energy),
    bass: round2(bass),
    mid: round2(mid),
    beatPulse: round2(beatPulse),
    bpm: 0,
    beatCount: Math.floor((nowMs / 1000) * beatsPerSec),
    ...angles,
  };
}
