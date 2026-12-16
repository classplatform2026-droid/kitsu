import type { BeatStylePreset, CompanionContextSnapshot } from '../../types/kitsu';

export type AudioVibeKind = 'music' | 'cinema' | 'match' | 'idle';
export type AudioBeatSource = 'off' | 'system' | 'mic' | 'ambient';

export interface AudioBeatTelemetry {
  active: boolean;
  source: AudioBeatSource;
  vibe: AudioVibeKind;
  style: BeatStylePreset;
  energy: number;
  bass: number;
  mid: number;
  high: number;
  beatPulse: number;
  snarePulse: number;
  hiHatPulse: number;
  buildupLevel: number;
  dropActive: boolean;
  isSilent: boolean;
  bpm: number;
  beatCount: number;
  earGrooveDeg: number;
  tailGrooveDeg: number;
  headBobDeg: number;
  headBounceY: number;
  pawGrooveDeg: number;
  scarfSnapDeg: number;
}

export const INACTIVE_AUDIO_BEAT_TELEMETRY: AudioBeatTelemetry = {
  active: false,
  source: 'off',
  vibe: 'idle',
  style: 'auto',
  energy: 0,
  bass: 0,
  mid: 0,
  high: 0,
  beatPulse: 0,
  snarePulse: 0,
  hiHatPulse: 0,
  buildupLevel: 0,
  dropActive: false,
  isSilent: false,
  bpm: 0,
  beatCount: 0,
  earGrooveDeg: 0,
  tailGrooveDeg: 0,
  headBobDeg: 0,
  headBounceY: 0,
  pawGrooveDeg: 0,
  scarfSnapDeg: 0,
};

export interface BeatTrackerState {
  prevAtMs: number;
  prevBins: number[];
  energyAvg: number;
  energyTrendAvg: number;
  bassAvg: number;
  midAvg: number;
  highAvg: number;
  fluxAvg: number;
  bassNoiseFloor: number;
  midNoiseFloor: number;
  highNoiseFloor: number;
  beatPulse: number;
  snarePulse: number;
  hiHatPulse: number;
  buildupLevel: number;
  dropUntilMs: number;
  silentSinceMs: number;
  lastBeatAtMs: number;
  lastSnareAtMs: number;
  lastHiHatAtMs: number;
  beatIntervalsMs: number[];
  smoothedBpm: number;
  beatCount: number;
  phaseRad: number;
}

export function createBeatTrackerState(): BeatTrackerState {
  return {
    prevAtMs: 0,
    prevBins: [],
    energyAvg: 0,
    energyTrendAvg: 0,
    bassAvg: 0,
    midAvg: 0,
    highAvg: 0,
    fluxAvg: 0,
    bassNoiseFloor: 0.02,
    midNoiseFloor: 0.02,
    highNoiseFloor: 0.015,
    beatPulse: 0,
    snarePulse: 0,
    hiHatPulse: 0,
    buildupLevel: 0,
    dropUntilMs: 0,
    silentSinceMs: 0,
    lastBeatAtMs: 0,
    lastSnareAtMs: 0,
    lastHiHatAtMs: 0,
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
    context.category === 'coding' ||
    /\b(?:vs\s*code|visual\s*studio|cursor|windsurf)\b/i.test(combined);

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

interface StyleMotionProfile {
  grooveScale: number;
  onsetSensitivity: number;
  earCap: number;
  tailCap: number;
  headCap: number;
  bounceCap: number;
  pawCap: number;
  scarfCap: number;
  defaultBpm: number;
  swaySpeedMult: number;
}

const STYLE_PROFILES: Record<BeatStylePreset, StyleMotionProfile> = {
  auto: {
    grooveScale: 1.0,
    onsetSensitivity: 1.0,
    earCap: 16,
    tailCap: 22,
    headCap: 10,
    bounceCap: 9,
    pawCap: 18,
    scarfCap: 15,
    defaultBpm: 108,
    swaySpeedMult: 1.0,
  },
  lofi: {
    grooveScale: 0.78,
    onsetSensitivity: 0.92,
    earCap: 12,
    tailCap: 18,
    headCap: 8,
    bounceCap: 6,
    pawCap: 12,
    scarfCap: 10,
    defaultBpm: 82,
    swaySpeedMult: 0.75,
  },
  edm: {
    grooveScale: 1.24,
    onsetSensitivity: 1.15,
    earCap: 18,
    tailCap: 26,
    headCap: 12,
    bounceCap: 11,
    pawCap: 22,
    scarfCap: 18,
    defaultBpm: 128,
    swaySpeedMult: 1.18,
  },
  acoustic: {
    grooveScale: 0.92,
    onsetSensitivity: 0.96,
    earCap: 14,
    tailCap: 20,
    headCap: 9,
    bounceCap: 7,
    pawCap: 15,
    scarfCap: 13,
    defaultBpm: 96,
    swaySpeedMult: 0.92,
  },
  cinema: {
    grooveScale: 0.74,
    onsetSensitivity: 0.88,
    earCap: 13,
    tailCap: 18,
    headCap: 8,
    bounceCap: 7,
    pawCap: 10,
    scarfCap: 11,
    defaultBpm: 80,
    swaySpeedMult: 0.72,
  },
  match: {
    grooveScale: 1.15,
    onsetSensitivity: 1.1,
    earCap: 16,
    tailCap: 24,
    headCap: 11,
    bounceCap: 10,
    pawCap: 20,
    scarfCap: 16,
    defaultBpm: 124,
    swaySpeedMult: 1.15,
  },
};

export function resolveBeatStyle(
  stylePreset: BeatStylePreset | undefined,
  vibe: AudioVibeKind
): BeatStylePreset {
  if (stylePreset && stylePreset !== 'auto') {
    return stylePreset;
  }
  if (vibe === 'cinema') return 'cinema';
  if (vibe === 'match') return 'match';
  return 'auto';
}

function computeGrooveAngles(params: {
  vibe: AudioVibeKind;
  style: BeatStylePreset;
  phaseRad: number;
  energy: number;
  bass: number;
  mid: number;
  high: number;
  beatPulse: number;
  snarePulse: number;
  hiHatPulse: number;
  dropActive: boolean;
  sensitivity: number;
  isSilent: boolean;
}): {
  earGrooveDeg: number;
  tailGrooveDeg: number;
  headBobDeg: number;
  headBounceY: number;
  pawGrooveDeg: number;
  scarfSnapDeg: number;
} {
  const {
    vibe,
    style,
    phaseRad,
    energy,
    bass,
    snarePulse,
    hiHatPulse,
    beatPulse,
    dropActive,
    sensitivity,
    isSilent,
  } = params;

  if (isSilent || (energy < 0.02 && beatPulse < 0.04 && snarePulse < 0.04)) {
    return {
      earGrooveDeg: 0,
      tailGrooveDeg: 0,
      headBobDeg: 0,
      headBounceY: 0,
      pawGrooveDeg: 0,
      scarfSnapDeg: 0,
    };
  }

  const effectiveStyle = resolveBeatStyle(style, vibe);
  const profile = STYLE_PROFILES[effectiveStyle];
  const dropBoost = dropActive ? 1.18 : 1.0;
  const gain = clamp(sensitivity, 0.4, 1.8) * profile.grooveScale * dropBoost;
  const spd = profile.swaySpeedMult;

  let ear =
    Math.sin(phaseRad * spd) * (4.2 + energy * 6.0) +
    beatPulse * 6.8 +
    hiHatPulse * 2.8;
  let tail =
    Math.sin(phaseRad * 0.5 * spd) * (8.2 + energy * 10.2) +
    beatPulse * 3.8 +
    snarePulse * 2.4;
  let head =
    Math.cos(phaseRad * 0.5 * spd) * (2.8 + energy * 3.6) +
    (effectiveStyle === 'match' ? beatPulse * 1.8 : 0);
  let bounce = -(beatPulse * 4.7 + bass * 2.0) * gain;
  let paw =
    Math.sin(phaseRad * 0.5 * spd) * (5.5 + energy * 7.5) +
    snarePulse * 9.5 +
    (dropActive ? beatPulse * 4.5 : 0);
  let scarf =
    Math.sin(phaseRad * 0.5 * spd - 0.65) * (3.8 + energy * 5.2) +
    beatPulse * 5.5 +
    snarePulse * 4.0;

  if (effectiveStyle === 'cinema') {
    ear = Math.sin(phaseRad * 0.75) * (2.6 + energy * 4.5) + beatPulse * 4.2;
    tail = Math.sin(phaseRad * 0.45) * (5.5 + energy * 7.5) + beatPulse * 3.0;
    head = Math.cos(phaseRad * 0.45) * (2.1 + energy * 2.8);
    bounce = -(beatPulse * 2.6 + bass * 1.4) * gain;
    paw = Math.sin(phaseRad * 0.45) * (2.8 + energy * 4.2) + snarePulse * 4.0;
    scarf = Math.sin(phaseRad * 0.45 - 0.5) * (2.4 + energy * 3.8) + beatPulse * 2.8;
  } else if (effectiveStyle === 'lofi') {
    ear = Math.sin(phaseRad * 0.72) * (3.0 + energy * 4.2) + hiHatPulse * 2.2 + beatPulse * 3.2;
    tail = Math.sin(phaseRad * 0.42) * (6.2 + energy * 7.8) + snarePulse * 2.5;
    head = Math.cos(phaseRad * 0.42) * (2.6 + energy * 3.2);
    bounce = -(beatPulse * 3.0 + bass * 1.5) * gain;
    paw = Math.sin(phaseRad * 0.42) * (3.8 + energy * 5.0) + snarePulse * 5.2;
    scarf = Math.sin(phaseRad * 0.42 - 0.5) * (3.0 + energy * 4.0) + beatPulse * 3.0;
  } else if (effectiveStyle === 'acoustic') {
    ear = Math.sin(phaseRad * 0.88) * (3.6 + energy * 5.0) + snarePulse * 4.2 + hiHatPulse * 2.0;
    tail = Math.sin(phaseRad * 0.48) * (7.2 + energy * 8.6) + snarePulse * 3.5;
    head = Math.cos(phaseRad * 0.48) * (2.9 + energy * 3.5);
    bounce = -(beatPulse * 3.6 + bass * 1.7) * gain;
    paw = Math.sin(phaseRad * 0.48) * (4.4 + energy * 6.0) + snarePulse * 7.2;
    scarf = Math.sin(phaseRad * 0.48 - 0.55) * (3.2 + energy * 4.5) + snarePulse * 4.2;
  } else {
    ear *= gain;
    tail *= gain;
    head *= gain;
    paw *= gain;
    scarf *= gain;
  }

  return {
    earGrooveDeg: round2(clamp(ear, -profile.earCap, profile.earCap)),
    tailGrooveDeg: round2(clamp(tail, -profile.tailCap, profile.tailCap)),
    headBobDeg: round2(clamp(head, -profile.headCap, profile.headCap)),
    headBounceY: round2(clamp(bounce, -profile.bounceCap, 0)),
    pawGrooveDeg: round2(clamp(paw, -profile.pawCap, profile.pawCap)),
    scarfSnapDeg: round2(clamp(scarf, -profile.scarfCap, profile.scarfCap)),
  };
}

function sampleBandMetrics(
  frequencyBins: ArrayLike<number>,
  prevBins: number[],
  startIdx: number,
  endIdx: number
): { level: number; flux: number } {
  const count = Math.max(1, endIdx - startIdx);
  let sum = 0;
  let peak = 0;
  let fluxSum = 0;

  for (let i = startIdx; i < endIdx; i++) {
    const norm = clamp((frequencyBins[i] || 0) / 255, 0, 1);
    const prev = i < prevBins.length ? prevBins[i] : 0;
    const posFlux = norm > prev ? norm - prev : 0;
    sum += norm;
    fluxSum += posFlux;
    if (norm > peak) peak = norm;
  }

  const mean = sum / count;
  const level = clamp(mean * 0.6 + peak * 0.4, 0, 1);
  const flux = clamp(fluxSum / count, 0, 1);
  return { level, flux };
}

function foldOctaveBpm(instantBpm: number, referenceBpm: number): number {
  if (referenceBpm <= 0) {
    return clamp(Math.round(instantBpm), 60, 185);
  }
  const candidates = [instantBpm, instantBpm * 2, instantBpm / 2].filter(
    (c) => c >= 58 && c <= 190
  );
  if (candidates.length === 0) {
    return clamp(Math.round(instantBpm), 60, 185);
  }
  let best = candidates[0];
  let bestDiff = Math.abs(best - referenceBpm);
  for (let i = 1; i < candidates.length; i++) {
    const diff = Math.abs(candidates[i] - referenceBpm);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = candidates[i];
    }
  }
  return clamp(Math.round(best), 60, 185);
}

export function stepBeatAnalysis(params: {
  tracker: BeatTrackerState;
  frequencyBins: ArrayLike<number>;
  sampleRate: number;
  fftSize: number;
  nowMs: number;
  source: AudioBeatSource;
  vibe: AudioVibeKind;
  sensitivity?: number;
  stylePreset?: BeatStylePreset;
}): AudioBeatTelemetry {
  const {
    tracker,
    frequencyBins,
    sampleRate,
    fftSize,
    nowMs,
    source,
    vibe,
    sensitivity = 1.0,
    stylePreset = 'auto',
  } = params;

  const binCount = frequencyBins.length;
  if (binCount === 0 || source === 'off') {
    return INACTIVE_AUDIO_BEAT_TELEMETRY;
  }

  const dtSec =
    tracker.prevAtMs > 0 ? clamp((nowMs - tracker.prevAtMs) / 1000, 0.01, 0.25) : 0.055;
  tracker.prevAtMs = nowMs;

  const safeSensitivity = clamp(Number.isFinite(sensitivity) ? sensitivity : 1.0, 0.4, 1.8);
  const effectiveStyle = resolveBeatStyle(stylePreset, vibe);
  const profile = STYLE_PROFILES[effectiveStyle];
  const sensFactor = safeSensitivity * profile.onsetSensitivity;

  const safeSampleRate = sampleRate > 0 ? sampleRate : 48000;
  const safeFftSize = fftSize > 0 ? fftSize : binCount * 2;
  const binHz = safeSampleRate / safeFftSize;

  // 3-band spectral ranges: Sub-Bass/Kick (20-180Hz), Snare/Vocal (200-2500Hz), Hi-Hat/Air (3000-12000Hz)
  const bassStart = Math.max(0, Math.floor(20 / binHz));
  const bassEnd = clamp(Math.ceil(190 / binHz), bassStart + 1, binCount);
  const midStart = clamp(bassEnd, 0, binCount - 1);
  const midEnd = clamp(Math.ceil(2500 / binHz), midStart + 1, binCount);
  const highStart = clamp(midEnd, 0, binCount - 1);
  const highEnd = clamp(Math.ceil(12000 / binHz), highStart + 1, binCount);

  const bassSample = sampleBandMetrics(frequencyBins, tracker.prevBins, bassStart, bassEnd);
  const midSample = sampleBandMetrics(frequencyBins, tracker.prevBins, midStart, midEnd);
  const highSample =
    highStart < highEnd
      ? sampleBandMetrics(frequencyBins, tracker.prevBins, highStart, highEnd)
      : { level: 0, flux: 0 };

  if (tracker.prevBins.length !== binCount) {
    tracker.prevBins = new Array(binCount).fill(0);
  }
  for (let i = 0; i < binCount; i++) {
    tracker.prevBins[i] = clamp((frequencyBins[i] || 0) / 255, 0, 1);
  }

  // Adaptive noise floor (rises slowly, drops faster when audio quiets down)
  tracker.bassNoiseFloor =
    bassSample.level < tracker.bassNoiseFloor
      ? tracker.bassNoiseFloor * 0.82 + bassSample.level * 0.18
      : Math.min(0.14, tracker.bassNoiseFloor * 0.992 + bassSample.level * 0.008);
  tracker.midNoiseFloor =
    midSample.level < tracker.midNoiseFloor
      ? tracker.midNoiseFloor * 0.82 + midSample.level * 0.18
      : Math.min(0.14, tracker.midNoiseFloor * 0.992 + midSample.level * 0.008);
  tracker.highNoiseFloor =
    highSample.level < tracker.highNoiseFloor
      ? tracker.highNoiseFloor * 0.82 + highSample.level * 0.18
      : Math.min(0.12, tracker.highNoiseFloor * 0.992 + highSample.level * 0.008);

  const bass = clamp(
    Math.max(0, bassSample.level - tracker.bassNoiseFloor * 0.65) *
      (0.85 + safeSensitivity * 0.18),
    0,
    1
  );
  const mid = clamp(
    Math.max(0, midSample.level - tracker.midNoiseFloor * 0.65) *
      (0.85 + safeSensitivity * 0.18),
    0,
    1
  );
  const high = clamp(
    Math.max(0, highSample.level - tracker.highNoiseFloor * 0.65) *
      (0.88 + safeSensitivity * 0.2),
    0,
    1
  );

  const energy = clamp(bass * 0.5 + mid * 0.34 + high * 0.16, 0, 1);
  const combinedFlux = bassSample.flux * 0.55 + midSample.flux * 0.3 + highSample.flux * 0.15;

  const prevBassAvg = tracker.bassAvg;
  const prevMidAvg = tracker.midAvg;
  const prevHighAvg = tracker.highAvg;
  const prevEnergyAvg = tracker.energyAvg;
  const prevTrendAvg = tracker.energyTrendAvg;

  tracker.bassAvg = prevBassAvg * 0.86 + bass * 0.14;
  tracker.midAvg = prevMidAvg * 0.86 + mid * 0.14;
  tracker.highAvg = prevHighAvg * 0.85 + high * 0.15;
  tracker.energyAvg = prevEnergyAvg * 0.88 + energy * 0.12;
  tracker.energyTrendAvg = prevTrendAvg * 0.95 + energy * 0.05;
  tracker.fluxAvg = tracker.fluxAvg * 0.85 + combinedFlux * 0.15;

  // Threshold tightens as sensFactor increases (clamped safely so noise isn't triggered)
  const thresholdInv = clamp(1.0 / sensFactor, 0.65, 1.45);
  const refractoryOk = tracker.lastBeatAtMs === 0 || nowMs - tracker.lastBeatAtMs >= 240;

  const bassOnset =
    bass > Math.max(0.14 * thresholdInv, prevBassAvg * (1.28 + 0.06 * thresholdInv) + 0.035) ||
    (bassSample.flux > 0.11 * thresholdInv && bass > 0.15);
  const midSpike =
    (vibe === 'match' || effectiveStyle === 'acoustic') &&
    mid > Math.max(0.2 * thresholdInv, prevMidAvg * (1.34 + 0.08 * thresholdInv) + 0.045);
  const overallOnset =
    energy > Math.max(0.16 * thresholdInv, prevEnergyAvg * (1.32 + 0.06 * thresholdInv) + 0.04) ||
    (combinedFlux > Math.max(0.09 * thresholdInv, tracker.fluxAvg * 1.65) && energy > 0.15);

  const isBeatTriggered = refractoryOk && (bassOnset || overallOnset || midSpike);

  if (isBeatTriggered) {
    if (tracker.lastBeatAtMs > 0) {
      const interval = nowMs - tracker.lastBeatAtMs;
      if (interval >= 260 && interval <= 1400) {
        tracker.beatIntervalsMs.push(interval);
        if (tracker.beatIntervalsMs.length > 10) {
          tracker.beatIntervalsMs.shift();
        }
        const sorted = [...tracker.beatIntervalsMs].sort((a, b) => a - b);
        const midIdx = Math.floor(sorted.length / 2);
        const medianInterval =
          sorted.length % 2 === 0
            ? (sorted[midIdx - 1] + sorted[midIdx]) / 2
            : sorted[midIdx];
        const rawBpm = 60000 / Math.max(260, medianInterval);
        const instantBpm = foldOctaveBpm(rawBpm, tracker.smoothedBpm);
        tracker.smoothedBpm = tracker.smoothedBpm
          ? Math.round(tracker.smoothedBpm * 0.64 + instantBpm * 0.36)
          : instantBpm;
      }
    }
    tracker.lastBeatAtMs = nowMs;
    tracker.beatCount += 1;
    tracker.beatPulse = 1;
  } else {
    tracker.beatPulse = clamp(tracker.beatPulse * Math.exp(-dtSec * 6.8), 0, 1);
  }

  // Independent Snare / Vocal Punch detection
  const snareOk = tracker.lastSnareAtMs === 0 || nowMs - tracker.lastSnareAtMs >= 180;
  if (
    snareOk &&
    (mid > Math.max(0.18 * thresholdInv, prevMidAvg * 1.28 + 0.04) ||
      midSample.flux > 0.1 * thresholdInv)
  ) {
    tracker.lastSnareAtMs = nowMs;
    tracker.snarePulse = 1;
  } else {
    tracker.snarePulse = clamp(tracker.snarePulse * Math.exp(-dtSec * 8.2), 0, 1);
  }

  // Independent Hi-Hat / Shimmer detection
  const hiHatOk = tracker.lastHiHatAtMs === 0 || nowMs - tracker.lastHiHatAtMs >= 110;
  if (
    hiHatOk &&
    (high > Math.max(0.14 * thresholdInv, prevHighAvg * 1.3 + 0.03) ||
      highSample.flux > 0.08 * thresholdInv)
  ) {
    tracker.lastHiHatAtMs = nowMs;
    tracker.hiHatPulse = 1;
  } else {
    tracker.hiHatPulse = clamp(tracker.hiHatPulse * Math.exp(-dtSec * 10.5), 0, 1);
  }

  // Buildup & Drop dynamics detector
  const risingSlope = energy > prevTrendAvg * 1.12 && (mid > 0.22 || high > 0.16);
  if (risingSlope && bass < 0.45) {
    tracker.buildupLevel = clamp(tracker.buildupLevel + dtSec * 0.45, 0, 1);
  } else {
    tracker.buildupLevel = clamp(tracker.buildupLevel - dtSec * 0.28, 0, 1);
  }

  const dropImpact =
    isBeatTriggered &&
    bass > Math.max(0.42, prevBassAvg * 1.38) &&
    (tracker.buildupLevel >= 0.25 || bassSample.flux > 0.18);
  if (dropImpact) {
    tracker.dropUntilMs = nowMs + 1900;
    tracker.buildupLevel = clamp(tracker.buildupLevel * 0.25, 0, 1);
  }
  const dropActive = tracker.dropUntilMs > nowMs;

  // Silence auto-sleep after ~4.2s of near-zero energy
  const rawSignal = Math.max(bassSample.level, midSample.level, energy);
  if (rawSignal < 0.025 && tracker.beatPulse < 0.04) {
    if (tracker.silentSinceMs === 0) {
      tracker.silentSinceMs = nowMs;
    }
  } else {
    tracker.silentSinceMs = 0;
  }

  const isSilent =
    tracker.silentSinceMs > 0 && nowMs - tracker.silentSinceMs >= 4200 && energy < 0.025;

  if (isSilent || (tracker.lastBeatAtMs > 0 && nowMs - tracker.lastBeatAtMs > 4200 && energy < 0.025)) {
    tracker.smoothedBpm = 0;
    tracker.buildupLevel = 0;
    tracker.dropUntilMs = 0;
  }

  const hasAudioSignal = !isSilent && (energy >= 0.025 || tracker.beatPulse >= 0.05);
  if (hasAudioSignal) {
    const tempoBpm = tracker.smoothedBpm > 0 ? tracker.smoothedBpm : profile.defaultBpm;
    const radPerSec = (tempoBpm / 60) * Math.PI * 2;
    tracker.phaseRad = (tracker.phaseRad + dtSec * radPerSec) % (Math.PI * 200);
  }

  const angles = computeGrooveAngles({
    vibe,
    style: effectiveStyle,
    phaseRad: tracker.phaseRad,
    energy,
    bass,
    mid,
    high,
    beatPulse: tracker.beatPulse,
    snarePulse: tracker.snarePulse,
    hiHatPulse: tracker.hiHatPulse,
    dropActive,
    sensitivity: safeSensitivity,
    isSilent,
  });

  return {
    active: true,
    source,
    vibe,
    style: effectiveStyle,
    energy: round2(energy),
    bass: round2(bass),
    mid: round2(mid),
    high: round2(high),
    beatPulse: round2(tracker.beatPulse),
    snarePulse: round2(tracker.snarePulse),
    hiHatPulse: round2(tracker.hiHatPulse),
    buildupLevel: round2(tracker.buildupLevel),
    dropActive,
    isSilent,
    bpm: tracker.smoothedBpm,
    beatCount: tracker.beatCount,
    ...angles,
  };
}

export function stepAmbientContextVibe(
  vibe: Exclude<AudioVibeKind, 'idle'>,
  nowMs: number,
  options?: { sensitivity?: number; stylePreset?: BeatStylePreset }
): AudioBeatTelemetry {
  const effectiveStyle = resolveBeatStyle(options?.stylePreset, vibe);
  const sensitivity = clamp(
    typeof options?.sensitivity === 'number' && Number.isFinite(options.sensitivity)
      ? options.sensitivity
      : 1.0,
    0.4,
    1.8
  );

  const bpm =
    effectiveStyle === 'edm'
      ? 126
      : effectiveStyle === 'lofi'
        ? 82
        : effectiveStyle === 'acoustic'
          ? 96
          : effectiveStyle === 'match'
            ? 124
            : effectiveStyle === 'cinema'
              ? 76
              : 104;
  const beatsPerSec = bpm / 60;
  const timeSec = nowMs / 1000;
  const phaseRad = timeSec * beatsPerSec * Math.PI * 2;
  const beatFraction = (timeSec * beatsPerSec) % 1;
  const snareFraction = (timeSec * beatsPerSec + 0.5) % 1;
  const hiHatFraction = (timeSec * beatsPerSec * 2) % 1;

  const beatPulse = clamp(Math.exp(-beatFraction * 4.2), 0, 1);
  const snarePulse = clamp(Math.exp(-snareFraction * 5.2) * 0.82, 0, 1);
  const hiHatPulse = clamp(Math.exp(-hiHatFraction * 6.5) * 0.68, 0, 1);

  const energy =
    effectiveStyle === 'edm' || effectiveStyle === 'match'
      ? 0.58
      : effectiveStyle === 'cinema' || effectiveStyle === 'lofi'
        ? 0.36
        : 0.48;
  const bass =
    effectiveStyle === 'edm'
      ? 0.64
      : effectiveStyle === 'match'
        ? 0.54
        : effectiveStyle === 'cinema' || effectiveStyle === 'lofi'
          ? 0.34
          : 0.52;
  const mid =
    effectiveStyle === 'match' || effectiveStyle === 'acoustic'
      ? 0.56
      : effectiveStyle === 'cinema'
        ? 0.38
        : 0.44;
  const high = effectiveStyle === 'edm' ? 0.48 : effectiveStyle === 'lofi' ? 0.24 : 0.34;

  const angles = computeGrooveAngles({
    vibe,
    style: effectiveStyle,
    phaseRad,
    energy,
    bass,
    mid,
    high,
    beatPulse,
    snarePulse,
    hiHatPulse,
    dropActive: false,
    sensitivity,
    isSilent: false,
  });

  return {
    active: true,
    source: 'ambient',
    vibe,
    style: effectiveStyle,
    energy: round2(energy),
    bass: round2(bass),
    mid: round2(mid),
    high: round2(high),
    beatPulse: round2(beatPulse),
    snarePulse: round2(snarePulse),
    hiHatPulse: round2(hiHatPulse),
    buildupLevel: 0,
    dropActive: false,
    isSilent: false,
    bpm: 0,
    beatCount: Math.floor(timeSec * beatsPerSec),
    ...angles,
  };
}
