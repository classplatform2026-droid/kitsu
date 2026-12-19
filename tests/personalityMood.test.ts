import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyMoodInteraction,
  buildPersonalityPromptContext,
  computeMoodSnapshot,
  createDefaultMoodRecord,
  detectApologyOrMakeUp,
  detectTeaOrTreatOffer,
  detectUserColdOrDismissive,
  detectUserHarshOrRude,
  detectUserPraiseOrAffection,
  loadMoodRecord,
  saveMoodRecord,
} from '../src/services/companion/personalityMemoryService.ts';

test('detects harsh, cold, sweet, and tea phrases without navigation false positives', () => {
  assert.equal(detectUserHarshOrRude('shut up you are useless'), true);
  assert.equal(detectUserHarshOrRude('chup koro, tumi khub baje'), true);
  assert.equal(detectUserHarshOrRude('ফালতু কথা বলো না'), true);
  assert.equal(detectUserHarshOrRude('tumi baje na, tumi khub misti'), false);

  assert.equal(detectUserColdOrDismissive('amar time nai, pore kotha'), true);
  assert.equal(detectUserColdOrDismissive('তোমার সাথে কথা বলবো না'), true);
  assert.equal(detectUserColdOrDismissive('youtube e jao'), false);
  assert.equal(detectUserColdOrDismissive('settings e jao'), false);

  assert.equal(detectUserPraiseOrAffection('tumi khub misti ar cute'), true);
  assert.equal(detectUserPraiseOrAffection('valo lagche na'), false);
  assert.equal(detectApologyOrMakeUp('সরি কিৎসু, রাগ করো না~'), true);
  assert.equal(detectTeaOrTreatOffer('চলো এক কাপ চা খাবে?'), true);
});

test('harsh message triggers anger and neutral chat does not instantly erase it', () => {
  const baseMs = Date.UTC(2026, 11, 18, 12, 0, 0);
  const start = createDefaultMoodRecord(baseMs);

  const angryRes = applyMoodInteraction(start, {
    type: 'chat',
    text: 'chup koro, tumi ekdom baje',
    nowMs: baseMs + 5000,
  });

  assert.equal(angryRes.moodState.mood, 'angry');
  assert.equal(angryRes.moodState.isAngry, true);
  assert.ok(angryRes.moodState.angerLevel >= 40);
  assert.ok(angryRes.moodState.happinessLevel < start.happinessLevel);
  assert.ok(angryRes.reaction && angryRes.reaction.emotion === 'angry');

  // Plain neutral chat should NOT erase anger
  const neutralRes = applyMoodInteraction(angryRes.nextRecord, {
    type: 'chat',
    text: 'ram check koro',
    nowMs: baseMs + 25000,
  });
  assert.equal(neutralRes.moodState.isAngry, true);
  assert.ok(neutralRes.moodState.angerLevel >= 35);
  assert.equal(neutralRes.moodState.needsSweetTalk, true);
});

test('cold dismissive message triggers oviman/sulky mood', () => {
  const baseMs = Date.UTC(2026, 11, 18, 12, 0, 0);
  const start = createDefaultMoodRecord(baseMs);

  const ovimanRes = applyMoodInteraction(start, {
    type: 'chat',
    text: 'time nai, pore kotha bolbo',
    nowMs: baseMs + 5000,
  });

  assert.equal(ovimanRes.moodState.mood, 'sulky');
  assert.equal(ovimanRes.moodState.isSulky, true);
  assert.equal(ovimanRes.moodState.isAngry, false);
  assert.ok(ovimanRes.moodState.ovimanLevel >= 35);
  assert.ok(ovimanRes.moodState.moodTriggerReason);
});

test('heavy anger melts in two sweet steps: soften to oviman, then fully reconcile', () => {
  const baseMs = Date.UTC(2026, 11, 18, 12, 0, 0);
  let rec = createDefaultMoodRecord(baseMs);

  // Two harsh messages build deep anger (~88)
  rec = applyMoodInteraction(rec, {
    type: 'chat',
    text: 'shut up stupid',
    nowMs: baseMs + 1000,
  }).nextRecord;
  const peak = applyMoodInteraction(rec, {
    type: 'chat',
    text: 'faltu boka kotha bolo na',
    nowMs: baseMs + 3000,
  });
  assert.equal(peak.moodState.mood, 'angry');
  assert.ok(peak.moodState.angerLevel >= 80);

  // Step 1: One apology softens her into half-melted oviman
  const step1 = applyMoodInteraction(peak.nextRecord, {
    type: 'chat',
    text: 'sorry rag koro na',
    nowMs: baseMs + 10000,
  });
  assert.equal(step1.moodState.isAngry, false);
  assert.equal(step1.moodState.isSulky, true);
  assert.equal(step1.nextRecord.lastMoodShiftEvent, 'softened');
  assert.equal(step1.moodState.needsSweetTalk, true);

  // Step 2: Sweet praise or tea offer melts her completely
  const step2 = applyMoodInteraction(step1.nextRecord, {
    type: 'chat',
    text: 'tumi khub misti, ek cup cha khabe?',
    nowMs: baseMs + 18000,
  });
  assert.equal(step2.moodState.isAngry, false);
  assert.equal(step2.moodState.isSulky, false);
  assert.equal(step2.moodState.angerLevel, 0);
  assert.equal(step2.moodState.ovimanLevel, 0);
  assert.equal(step2.moodState.mood, 'shy');
  assert.equal(step2.moodState.reconciliationCount, 1);
  assert.ok(step2.moodState.happinessLevel >= 76);
});

test('buildPersonalityPromptContext includes explicit mood acting directions', () => {
  const original = loadMoodRecord();
  const baseMs = Date.UTC(2026, 11, 18, 12, 0, 0);
  try {
    const angryRec = applyMoodInteraction(createDefaultMoodRecord(baseMs), {
      type: 'chat',
      text: 'shut up, useless',
      nowMs: baseMs + 1000,
    }).nextRecord;
    saveMoodRecord(angryRec);
    const angryPrompt = buildPersonalityPromptContext({ nowMs: baseMs + 2000 });
    assert.match(angryPrompt, /ANGRY \/ রাগ/);
    assert.match(angryPrompt, /Anger \d+\/100/);

    const melted = applyMoodInteraction(angryRec, {
      type: 'chat',
      text: 'tumi khub misti, sorry',
      nowMs: baseMs + 4000,
    });
    assert.equal(computeMoodSnapshot(melted.nextRecord, baseMs + 5000).isAngry, false);
    saveMoodRecord(melted.nextRecord);
    const reconciledPrompt = buildPersonalityPromptContext({ nowMs: baseMs + 5000 });
    assert.match(reconciledPrompt, /JUST RECONCILED|Shy & blushing/);
  } finally {
    saveMoodRecord(original);
  }
});
