import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveEmotionAnimationRig } from '../src/services/companion/emotionAnimationEngine.ts';
import { resolveKitsuPalette } from '../src/services/companion/characterTheme.ts';
import {
  compute25DHeadParallax,
  resolveSpeakViseme,
  sampleOrganicBreathWave,
  stepHarmonicSpring,
} from '../src/services/companion/naturalMotionPhysics.ts';
import type { KitsuEmotion } from '../src/types/kitsu.ts';

const ALL_EMOTIONS: KitsuEmotion[] = [
  'neutral',
  'happy',
  'excited',
  'sad',
  'angry',
  'shy',
  'sleepy',
  'thinking',
  'surprised',
  'caring',
];

test('resolveEmotionAnimationRig returns valid rig targets for all 10 emotions', () => {
  for (const emotion of ALL_EMOTIONS) {
    const rig = resolveEmotionAnimationRig({ emotion });
    assert.equal(rig.effectiveEmotion, emotion);
    assert.ok(rig.body.floatY.length >= 1);
    assert.ok(rig.body.floatDuration > 0);
    assert.ok(rig.body.weightShiftX.length >= 1);
    assert.ok(rig.body.leanAngles.length >= 1);
    assert.ok(rig.eyebrows.leftPath.startsWith('M '));
    assert.ok(rig.eyebrows.rightPath.startsWith('M '));
    assert.ok(rig.tail.angles.length >= 1);
    assert.ok(rig.ears.leftAngles.length >= 1);
    assert.ok(rig.ears.rightAngles.length >= 1);
  }
});

test('transition choreography gives enter phase an anticipation dip before snappy hop', () => {
  const surprisedEnter = resolveEmotionAnimationRig({
    emotion: 'surprised',
    phase: 'enter',
  });
  const surprisedSustain = resolveEmotionAnimationRig({
    emotion: 'surprised',
    phase: 'sustain',
  });
  const excitedEnter = resolveEmotionAnimationRig({
    emotion: 'excited',
    phase: 'enter',
  });

  assert.ok(surprisedEnter.body.floatY.some((y) => y < -8));
  assert.ok(excitedEnter.body.floatY[1] > 0, 'expected anticipation dip before upward hop');
  assert.ok(excitedEnter.body.floatY[2] < -10);
  assert.ok(surprisedEnter.eyes.pupilScale < surprisedSustain.eyes.pupilScale);
  assert.ok(surprisedEnter.ears.duration < 1);
});

test('vocal mouthLevel modulates eyebrows, ears, and blush subtly while speaking', () => {
  const quiet = resolveEmotionAnimationRig({
    emotion: 'happy',
    isSpeaking: true,
    mouthLevel: 0.05,
  });
  const loud = resolveEmotionAnimationRig({
    emotion: 'happy',
    isSpeaking: true,
    mouthLevel: 0.9,
  });

  assert.ok(loud.vocalEnergy > quiet.vocalEnergy);
  assert.ok(loud.eyebrows.liftY < quiet.eyebrows.liftY);
  assert.ok(loud.ears.vocalTwitchDeg > quiet.ears.vocalTwitchDeg);
  assert.ok(loud.head.blushOpacity >= quiet.head.blushOpacity);
});

test('high bondLevel unlocks spirit fox tails during excited/caring states', () => {
  const lowBond = resolveEmotionAnimationRig({
    emotion: 'excited',
    bondLevel: 1,
  });
  const midBond = resolveEmotionAnimationRig({
    emotion: 'excited',
    bondLevel: 5,
  });
  const highBond = resolveEmotionAnimationRig({
    emotion: 'excited',
    bondLevel: 8,
  });

  assert.equal(lowBond.tail.spiritTailCount, 0);
  assert.equal(midBond.tail.spiritTailCount, 2);
  assert.equal(highBond.tail.spiritTailCount, 3);
  assert.ok(highBond.tail.spiritTailOpacity > midBond.tail.spiritTailOpacity);
});

test('AI activity states configure thinking pose, tool holo orb, and awaiting_approval wave', () => {
  const thinking = resolveEmotionAnimationRig({
    emotion: 'neutral',
    aiActivityState: 'thinking',
  });
  assert.equal(thinking.effectiveEmotion, 'thinking');
  assert.equal(thinking.paws.chinRest, true);

  const running = resolveEmotionAnimationRig({
    emotion: 'happy',
    aiActivityState: 'tool_running',
  });
  assert.equal(running.aiOverlay.showHoloOrb, true);
  assert.equal(running.aiOverlay.badgeColor, '#42C98A');

  const approval = resolveEmotionAnimationRig({
    emotion: 'neutral',
    aiActivityState: 'awaiting_approval',
  });
  assert.equal(approval.aiOverlay.showHoloOrb, true);
  assert.equal(approval.paws.awaitingWave, true);
  assert.equal(approval.ears.asymmetricalPerk, true);
});

test('reducedMotion and disabled preferences clamp oscillatory motion safely', () => {
  const reduced = resolveEmotionAnimationRig({
    emotion: 'excited',
    reducedMotion: true,
    bellImpulseActive: true,
  });
  assert.deepEqual(reduced.body.floatY, [0]);
  assert.deepEqual(reduced.body.weightShiftX, [0]);
  assert.deepEqual(reduced.tail.angles, [0]);
  assert.deepEqual(reduced.scarfAndBell.bellJingleAngles, [0]);

  const disabledPrefs = resolveEmotionAnimationRig({
    emotion: 'excited',
    preferences: {
      tail_wagging: 0,
      ear_movement: 0,
      head_tilting: 0,
      gentle_floating: 0,
    },
  });
  assert.deepEqual(disabledPrefs.tail.angles, [0]);
  assert.equal(disabledPrefs.head.baseTilt, 0);
  assert.equal(disabledPrefs.ears.vocalTwitchDeg, 0);
});

test('compute25DHeadParallax applies layered depth offsets and honors reducedMotion', () => {
  const rightLook = compute25DHeadParallax({
    gazeX: 2.2,
    gazeY: -1.1,
    headTiltDeg: 6,
    enabled: true,
  });
  assert.ok(rightLook.faceX > rightLook.headX && rightLook.headX > 0);
  assert.ok(rightLook.earsX < 0);
  assert.ok(rightLook.tailCounterX < 0);
  assert.ok(rightLook.faceScaleX < 1);

  const disabled = compute25DHeadParallax({
    gazeX: 2.2,
    gazeY: -1.1,
    reducedMotion: true,
  });
  assert.equal(disabled.faceX, 0);
  assert.equal(disabled.earsX, 0);
  assert.equal(disabled.faceScaleX, 1);
});

test('harmonic spring, visemes, breath wave, and coat palette resolver behave deterministically', () => {
  let spring = { value: 0, velocity: 0 };
  for (let i = 0; i < 40; i++) {
    spring = stepHarmonicSpring(spring, 10, 120, 12, 0.016);
  }
  assert.ok(Math.abs(spring.value - 10) < 0.75);

  assert.equal(resolveSpeakViseme(false, 0.8, 100).shape, 'rest');
  assert.equal(resolveSpeakViseme(true, 0.85, 100).shape, 'aa');
  assert.equal(resolveSpeakViseme(true, 0.4, 175).shape, 'oh');
  assert.equal(resolveSpeakViseme(true, 0.4, 345).shape, 'ee');

  const wave = sampleOrganicBreathWave(1.25, 1.0);
  assert.ok(Number.isFinite(wave.chestLiftY) && Number.isFinite(wave.weightShiftX));

  assert.equal(resolveKitsuPalette('arctic_fox').id, 'arctic_fox');
  assert.equal(resolveKitsuPalette('sakura_fox').id, 'sakura_fox');
  assert.equal(resolveKitsuPalette('midnight_kitsune').id, 'midnight_kitsune');
  assert.equal(resolveKitsuPalette('unknown_coat').id, 'classic_fox');
});
