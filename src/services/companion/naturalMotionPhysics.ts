export interface ParallaxRigOffsets {
  faceX: number;
  faceY: number;
  faceScaleX: number;
  headX: number;
  headY: number;
  earsX: number;
  earsY: number;
  earsTiltDeg: number;
  bodyX: number;
  tailCounterX: number;
}

export interface SpringNodeState {
  value: number;
  velocity: number;
}

export interface SecondarySpringTelemetry {
  earTipLagDeg: number;
  tailTipLagDeg: number;
  scarfLagDeg: number;
  bellLagDeg: number;
}

export type VisemeShape = 'rest' | 'aa' | 'oh' | 'ee';

export interface ResolvedMouthViseme {
  shape: VisemeShape;
  scaleX: number;
  scaleY: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Live2D-style 2.5D head parallax:
 * Inner face moves furthest, head contour follows mid-way, back ears & tail counter-shift slightly.
 */
export function compute25DHeadParallax(params: {
  gazeX: number;
  gazeY: number;
  headTiltDeg?: number;
  enabled?: boolean;
  reducedMotion?: boolean;
}): ParallaxRigOffsets {
  if (params.reducedMotion || params.enabled === false) {
    return {
      faceX: 0,
      faceY: 0,
      faceScaleX: 1,
      headX: 0,
      headY: 0,
      earsX: 0,
      earsY: 0,
      earsTiltDeg: 0,
      bodyX: 0,
      tailCounterX: 0,
    };
  }

  const nx = clamp(params.gazeX / 2.6, -1.2, 1.2);
  const ny = clamp(params.gazeY / 2.6, -1.2, 1.2);
  const tiltFactor = clamp((params.headTiltDeg ?? 0) / 14, -1, 1);

  const yaw = clamp(nx * 0.8 + tiltFactor * 0.28, -1.25, 1.25);
  const pitch = clamp(ny, -1.1, 1.1);

  return {
    faceX: Number((yaw * 4.4).toFixed(2)),
    faceY: Number((pitch * 2.8).toFixed(2)),
    faceScaleX: Number((1 - Math.abs(yaw) * 0.032).toFixed(3)),
    headX: Number((yaw * 1.75).toFixed(2)),
    headY: Number((pitch * 1.15).toFixed(2)),
    earsX: Number((-yaw * 2.1).toFixed(2)),
    earsY: Number((-pitch * 0.85).toFixed(2)),
    earsTiltDeg: Number((yaw * 2.2).toFixed(2)),
    bodyX: Number((yaw * 0.75).toFixed(2)),
    tailCounterX: Number((-yaw * 1.4).toFixed(2)),
  };
}

/**
 * Semi-implicit Euler damped harmonic spring step for natural overshoot & follow-through.
 */
export function stepHarmonicSpring(
  current: SpringNodeState,
  target: number,
  stiffness: number,
  damping: number,
  dtSec: number
): SpringNodeState {
  const dt = clamp(dtSec, 0.001, 0.05);
  const force = (target - current.value) * stiffness;
  const accel = force - current.velocity * damping;
  const nextVelocity = current.velocity + accel * dt;
  const nextValue = current.value + nextVelocity * dt;
  return {
    value: clamp(nextValue, -32, 32),
    velocity: clamp(nextVelocity, -420, 420),
  };
}

/**
 * Maps speaking mouthLevel + cadence phase into organic vowel visemes (aa / oh / ee / rest).
 */
export function resolveSpeakViseme(
  isSpeaking: boolean,
  mouthLevel: number | undefined,
  timeMs: number
): ResolvedMouthViseme {
  if (!isSpeaking) {
    return { shape: 'rest', scaleX: 1, scaleY: 1 };
  }

  const hasLive = typeof mouthLevel === 'number' && mouthLevel > 0.015;
  const energy = hasLive
    ? clamp(mouthLevel, 0, 1)
    : 0.32 + 0.34 * Math.abs(Math.sin(timeMs * 0.011)) + 0.14 * Math.sin(timeMs * 0.023);

  if (energy < 0.14) {
    return { shape: 'rest', scaleX: 0.92, scaleY: 0.38 };
  }

  const cycle = Math.floor(timeMs / 170) % 4;
  if (energy > 0.62) {
    return {
      shape: 'aa',
      scaleX: Number((0.96 - energy * 0.06).toFixed(3)),
      scaleY: Number((0.72 + energy * 0.65).toFixed(3)),
    };
  }
  if (cycle === 1) {
    return {
      shape: 'oh',
      scaleX: Number((0.72 + energy * 0.12).toFixed(3)),
      scaleY: Number((0.68 + energy * 0.45).toFixed(3)),
    };
  }
  if (cycle === 2) {
    return {
      shape: 'ee',
      scaleX: Number((1.16 + energy * 0.12).toFixed(3)),
      scaleY: Number((0.46 + energy * 0.32).toFixed(3)),
    };
  }
  return {
    shape: 'aa',
    scaleX: Number((1.02 - energy * 0.08).toFixed(3)),
    scaleY: Number((0.55 + energy * 0.55).toFixed(3)),
  };
}

/**
 * Dual-harmonic non-repetitive chest breath & subtle posture weight shift.
 */
export function sampleOrganicBreathWave(
  timeSec: number,
  speed = 1.0
): { chestLiftY: number; weightShiftX: number } {
  const s = clamp(speed, 0.3, 2.2);
  const primary = Math.sin(timeSec * 1.95 * s);
  const secondary = Math.sin(timeSec * 0.77 * s + 1.1);
  return {
    chestLiftY: Number((-primary * 0.9 - secondary * 0.35).toFixed(2)),
    weightShiftX: Number((Math.sin(timeSec * 0.62 * s) * 1.35).toFixed(2)),
  };
}
