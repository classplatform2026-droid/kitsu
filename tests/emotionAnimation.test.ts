import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveEmotionAnimationRig } from '../src/services/companion/emotionAnimationEngine';
import type { KitsuEmotion } from '../src/types/kitsu';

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
    assert.ok(rig.eyebrows.leftPath.startsWith('M '));
    assert.ok(rig.eyebrows.rightPath.startsWith('M '));
    assert.ok(rig.tail.angles.length >= 1);
    assert.ok(rig.ears.leftAngles.length >= 1);
    assert.ok(rig.ears.rightAngles.length >= 1);
  }
});

test('transition choreography gives enter phase a snappy pop on surprised and excited', () => {
  const surprisedEnter = resolveEmotionAnimationRig({
    emotion: 'surprised',
    phase: 'enter',
  });
  const surprisedSustain = resolveEmotionAnimationRig({
    emotion: 'surprised',
    phase: 'sustain',
  });

  assert.ok(surprisedEnter.body.floatY.some((y) => y < -8));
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
