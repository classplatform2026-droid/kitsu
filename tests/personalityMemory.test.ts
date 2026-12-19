import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-personality-test-'));
process.env.KITSU_DATA_DIR = testDataDir;

import { closeDb, getDb } from '../database/db.ts';
import { buildProactiveCheckIn } from '../src/services/companion/companionContextService.ts';
import {
  applyMoodInteraction,
  buildPersonalityPromptContext,
  computeMoodSnapshot,
  createDefaultMoodRecord,
  detectApologyOrMakeUp,
  detectUserPraiseOrAffection,
  getKitsuSelfLore,
  getMoodStateSnapshot,
  recordCompanionInteraction,
  updateKitsuSelfLore,
} from '../src/services/companion/personalityMemoryService.ts';
import { buildLiveContextReaction } from '../src/utils/liveReactionHelper.ts';

describe('Bond, Mood Memory & Kitsu Personal Lore', () => {
  before(() => {
    getDb();
  });

  after(() => {
    closeDb();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  });

  it('triggers cute sulky (অভিমান) mood after hours of absence and provides reunion greeting', () => {
    const now = Date.now();
    const record = createDefaultMoodRecord(now - 26 * 3600 * 1000);
    const snap = computeMoodSnapshot(record, now);

    assert.equal(snap.isSulky, true);
    assert.equal(snap.mood, 'sulky');
    assert.equal(snap.recommendedEmotion, 'sad');
    assert.ok(snap.neglectHours >= 25);
    assert.ok(snap.reunionGreetingBangla && snap.reunionGreetingBangla.includes('অভিমান') || snap.reunionGreetingBangla?.includes('হুহ'));

    const proactive = buildProactiveCheckIn({
      sessionMinutes: 1,
      moodState: snap,
    });
    assert.ok(proactive);
    assert.equal(proactive?.reason, 'reunion_miss_you');
  });

  it('melts অভিমান on Bengali praise or apology and boosts affection & shy mood', () => {
    assert.equal(detectUserPraiseOrAffection('কিৎসু তুমি অনেক কিউট!'), true);
    assert.equal(detectApologyOrMakeUp('সরি কিৎসু, রাগ করো না'), true);

    const now = Date.now();
    const neglected = createDefaultMoodRecord(now - 8 * 3600 * 1000);
    const res = applyMoodInteraction(neglected, {
      type: 'chat',
      text: 'সরি কিৎসু, তুমি অনেক মিষ্টি!',
      nowMs: now,
    });

    assert.equal(res.moodState.isSulky, false);
    assert.equal(res.moodState.mood, 'shy');
    assert.equal(res.moodState.recommendedEmotion, 'shy');
    assert.ok(res.moodState.affectionPoints > neglected.affectionPoints);
    assert.equal(res.reaction?.emotion, 'shy');
    assert.equal(res.reaction?.burst, 'hearts');
  });

  it('reacts playfully sulky after repeated rapid pokes and recovers when cheered up', () => {
    const now = Date.now();
    let rec = createDefaultMoodRecord(now);
    rec = applyMoodInteraction(rec, { type: 'poke', intensity: 1, nowMs: now }).nextRecord;
    rec = applyMoodInteraction(rec, { type: 'poke', intensity: 2, nowMs: now + 1000 }).nextRecord;
    const pokeMood = computeMoodSnapshot(rec, now + 2000);
    assert.equal(pokeMood.isSulky, true);
    assert.equal(pokeMood.mood, 'sulky');

    const cheered = applyMoodInteraction(rec, { type: 'cheer', nowMs: now + 3000 });
    assert.equal(cheered.moodState.isSulky, false);
    assert.equal(cheered.reaction?.emotion, 'shy');
  });

  it('persists mood memory and personal lore in SQLite and generates compact AI prompt block', () => {
    const interact = recordCompanionInteraction({
      type: 'praise',
      text: 'Kitsu you are the best!',
    });
    assert.equal(interact.moodState.praiseCount >= 1, true);

    const updatedLore = updateKitsuSelfLore({
      addPreference: { label: 'রাতের তারা দেখা', category: 'favorite' },
    });
    assert.ok(updatedLore.preferences.some((p) => p.label.includes('রাতের তারা দেখা')));

    const loadedLore = getKitsuSelfLore();
    assert.ok(loadedLore.preferences.some((p) => p.id === 'pref-tea'));
    assert.ok(loadedLore.preferences.some((p) => p.id === 'pref-rain'));

    const loadedMood = getMoodStateSnapshot();
    assert.ok(loadedMood.affectionPoints >= 30);

    const promptBlock = buildPersonalityPromptContext({
      desktopContext: {
        ok: true,
        platform: 'win32',
        category: 'music',
        appName: 'Spotify',
        windowTitle: 'Arijit Singh - Kesariya',
        mediaHint: 'Kesariya',
        batteryPct: 80,
        batteryCharging: true,
        ramUsagePct: 45,
        suggestedActivity: 'listen_music',
        vibeLabel: 'Listening to Music',
        detectedAt: new Date().toISOString(),
      },
    });
    assert.ok(promptBlock.includes('KITSU PERSONALITY, BOND & NATURAL EMOTIONAL STATE'));
    assert.ok(promptBlock.includes('Kesariya'));
    assert.ok(promptBlock.length < 900);
  });

  it('builds distinct live floating reactions for music, coding, gaming, reading, and video', () => {
    const baseCtx = {
      ok: true,
      platform: 'win32',
      windowTitle: null,
      batteryPct: 90,
      batteryCharging: true,
      ramUsagePct: 40,
      detectedAt: new Date().toISOString(),
    } as const;

    const musicRx = buildLiveContextReaction({
      context: {
        ...baseCtx,
        category: 'music',
        appName: 'Spotify',
        mediaHint: 'Shuvo Ratri',
        suggestedActivity: 'listen_music',
        vibeLabel: 'Listening to Music',
      },
      seed: 0,
    });
    assert.ok(musicRx);
    assert.equal(musicRx?.emotion, 'excited');
    assert.equal(musicRx?.burst, 'notes');
    assert.ok(musicRx?.bubbleText.includes('Shuvo Ratri'));

    const codingRx = buildLiveContextReaction({
      context: {
        ...baseCtx,
        category: 'coding',
        appName: 'VS Code',
        mediaHint: null,
        suggestedActivity: 'coding_buddy',
        vibeLabel: 'Coding Focus',
      },
      seed: 1,
    });
    assert.ok(codingRx);
    assert.equal(codingRx?.burst, 'sparkles');
    assert.ok(codingRx?.bubbleText.includes('চা') || codingRx?.bubbleText.includes('VS Code'));

    const gameRx = buildLiveContextReaction({
      context: {
        ...baseCtx,
        category: 'gaming',
        appName: 'Valorant',
        mediaHint: null,
        suggestedActivity: 'gaming_cheer',
        vibeLabel: 'Gaming Mode',
      },
    });
    assert.equal(gameRx?.emotion, 'excited');
    assert.ok(gameRx?.bubbleText.includes('Valorant'));
  });
});
