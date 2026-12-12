import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  STORY_GENRES,
  advanceOfflineStorySession,
  applyStoryStepToStats,
  createNewStorySession,
  formatDeltaSummary,
} from '../src/services/games/storyRpgLogic.ts';
import { parseVoiceGameCommand } from '../src/services/games/voiceGameCommandParser.ts';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-story-rpg-test-'));
process.env.KITSU_DATA_DIR = testDataDir;
const prevGeminiKey = process.env.GEMINI_API_KEY;

const { closeDb, getDb } = await import('../database/db.ts');
const { generateNextStoryRpgStep } = await import('../src/services/games/storyRpgAiServer.ts');

describe('Interactive Story & Text RPG Game', () => {
  before(() => {
    getDb();
  });

  after(() => {
    if (prevGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = prevGeminiKey;
    }
    closeDb();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  });

  it('creates valid starter sessions for all 4 genres and custom premises', () => {
    for (const meta of STORY_GENRES) {
      const session = createNewStorySession({
        genre: meta.id,
        mode: 'offline',
        customPremise: 'পুরনো লাইব্রেরির গোপন রহস্য',
      });
      assert.equal(session.genre, meta.id);
      assert.equal(session.chapter, 1);
      assert.equal(session.currentStep.status, 'ongoing');
      assert.ok(session.currentStep.choices.length >= 2);
      assert.ok(session.title.includes('পুরনো লাইব্রেরির'));
      assert.equal(session.stats.hp, meta.starterStats.hp);
      assert.deepEqual(session.stats.items, meta.starterStats.items);
    }
  });

  it('clamps HP/Energy/Gold and updates inventory items cleanly', () => {
    const baseStats = {
      hp: 90,
      maxHp: 100,
      energy: 90,
      gold: 10,
      items: ['পুরনো ফ্ল্যাশলাইট'],
    };

    const boosted = applyStoryStepToStats(baseStats, {
      hpDelta: 30,
      energyDelta: 25,
      goldDelta: 20,
      gainedItem: 'রুপোর চাবি',
    });
    assert.equal(boosted.hp, 100);
    assert.equal(boosted.energy, 100);
    assert.equal(boosted.gold, 30);
    assert.deepEqual(boosted.items, ['পুরনো ফ্ল্যাশলাইট', 'রুপোর চাবি']);

    const drained = applyStoryStepToStats(boosted, {
      hpDelta: -140,
      energyDelta: -150,
      goldDelta: -999,
      usedItem: 'পুরনো ফ্ল্যাশলাইট',
      gainedItem: 'রুপোর চাবি', // duplicate should not be added twice
    });
    assert.equal(drained.hp, 0);
    assert.equal(drained.energy, 0);
    assert.equal(drained.gold, 0);
    assert.deepEqual(drained.items, ['রুপোর চাবি']);

    const summary = formatDeltaSummary({
      nodeId: 'test',
      sceneTitle: 'Test',
      narrative: 'Test',
      kitsuAside: 'Test',
      emotion: 'happy',
      hpDelta: -10,
      energyDelta: 5,
      goldDelta: 25,
      gainedItem: 'চাবি',
      status: 'ongoing',
      choices: [],
    });
    assert.equal(summary, '-10 HP · +5 Energy · +25 Gold · +চাবি');
  });

  it('traverses offline multi-chapter mystery path to victory and handles custom text & defeat', () => {
    let session = createNewStorySession({ genre: 'mystery', mode: 'offline' });
    let guard = 0;

    while (session.currentStep.status === 'ongoing' && guard < 10) {
      const nextChoice = session.currentStep.choices[0];
      assert.ok(nextChoice, 'ongoing chapter must provide choices');
      const result = advanceOfflineStorySession(session, { choiceId: nextChoice.id });
      session = result.nextSession;
      guard++;
    }

    assert.equal(session.currentStep.status, 'victory');
    assert.ok(session.history.length >= 3);
    assert.ok(session.stats.gold > 10);
    assert.ok(session.stats.items.includes('সোনার পকেট-ঘড়ি'));

    // Keyword custom action matching in slice_of_life
    const cozy = createNewStorySession({ genre: 'slice_of_life', mode: 'offline' });
    const teaRes = advanceOfflineStorySession(cozy, {
      customActionText: 'আমি দোকানে বসে গরম চা খাব',
    });
    assert.equal(teaRes.nextSession.currentStep.nodeId, 'l_tea');
    assert.ok(teaRes.nextSession.stats.items.includes('গরম আদা-চা'));

    // Defeat when HP drops to 0 during a dangerous step
    let lowHpSession = createNewStorySession({ genre: 'mystery', mode: 'offline' });
    lowHpSession = {
      ...lowHpSession,
      stats: { ...lowHpSession.stats, hp: 10 },
    };
    const fatal = advanceOfflineStorySession(lowHpSession, { choiceId: 'c2' }); // m_hallway does -14 HP
    assert.equal(fatal.nextSession.stats.hp, 0);
    assert.equal(fatal.nextSession.currentStep.status, 'defeat');
    assert.equal(fatal.nextSession.currentStep.choices.length, 0);
  });

  it('parses Story RPG voice commands for game switching, numbered choices, and custom actions', () => {
    const switchCmd = parseVoiceGameCommand('চলো গল্প আর RPG খেলি');
    assert.deepEqual(switchCmd, { type: 'select_game', gameId: 'story_rpg' });

    const choice1 = parseVoiceGameCommand('১', { activeGame: 'story_rpg' });
    assert.deepEqual(choice1, { type: 'story_choice', index: 0 });

    const choice2 = parseVoiceGameCommand('দুই নম্বর', { activeGame: 'story_rpg' });
    assert.deepEqual(choice2, { type: 'story_choice', index: 1 });

    const choice3 = parseVoiceGameCommand('3', { activeGame: 'story_rpg' });
    assert.deepEqual(choice3, { type: 'story_choice', index: 2 });

    const freeform = parseVoiceGameCommand('দরজা খুলে ভেতরের টেবিলটা ভালো করে দেখি', {
      activeGame: 'story_rpg',
    });
    assert.deepEqual(freeform, {
      type: 'raw_answer',
      text: 'দরজা খুলে ভেতরের টেবিলটা ভালো করে দেখি',
    });
  });

  it('returns graceful fallback when AI providers are unconfigured in offline environments', async () => {
    delete process.env.GEMINI_API_KEY;
    const res = await generateNextStoryRpgStep({
      genre: 'fantasy',
      chapter: 1,
      maxChapters: 5,
      stats: { hp: 100, maxHp: 100, energy: 90, gold: 15, items: ['নীল স্কার্ফের ঘণ্টা'] },
      currentSceneTitle: 'শুরু',
      currentNarrative: 'আলো-ছায়ার বন',
      userAction: '__START__',
    });
    assert.equal(res.ok, false);
    assert.equal(res.fallback, true);
  });
});
