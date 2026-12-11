import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-memory-test-'));
process.env.KITSU_DATA_DIR = testDataDir;

const { closeDb, createConversation, createMemory, getDb, listMemories } = await import(
  '../database/db.ts'
);
const {
  extractDeterministicCandidates,
  runLocalMemoryPipeline,
} = await import('../src/services/memory/memoryPipeline.ts');
const { MemoryContextBuilder } = await import('../src/services/memory/MemoryContextBuilder.ts');
const { runIncrementalConsolidation } = await import('../src/services/memory/memoryConsolidator.ts');
const { parseFastTaggedResponse } = await import('../src/services/ai/providerAdapter.ts');

describe('Kitsu Low-Cost Preference Memory System', () => {
  let convId = '';

  before(() => {
    getDb();
    const conv = createConversation('Memory Test Chat');
    convId = conv.id;
  });

  after(() => {
    closeDb();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  });

  it('extracts English, Banglish, and Bengali likes/dislikes cleanly and skips questions', () => {
    const qRes = extractDeterministicCandidates("Do you like coffee? I'd like you to open notepad.", 'neutral');
    assert.equal(qRes.candidates.length, 0);

    const banglish = extractDeterministicCandidates(
      'Amar kacchi biriyani ar iced coffee khub pochondo. Ami jhal khabar ekdom pochondo kori na.',
      'happy'
    );
    const foodLike = banglish.candidates.find((c) => c.title === 'Likes: Food & Drink');
    const dislike = banglish.candidates.find((c) => c.title === 'Dislikes & Avoid');
    assert.ok(foodLike, 'Expected Banglish food likes slot');
    assert.match(foodLike.content, /kacchi biriyani/i);
    assert.match(foodLike.content, /iced coffee/i);
    assert.ok(dislike, 'Expected Banglish dislike slot');
    assert.match(dislike.content, /jhal khabar/i);

    const bangla = extractDeterministicCandidates(
      'আমার প্রিয় রঙ নীল। আমি গান শুনতে ভালোবাসি।',
      'happy'
    );
    const color = bangla.candidates.find((c) => c.title === 'Likes: Colors & Style');
    const media = bangla.candidates.find((c) => c.title === 'Likes: Media & Hobbies');
    assert.ok(color && color.content.includes('নীল'));
    assert.ok(media && media.content.includes('গান'));
  });

  it('merges likes into canonical slots without duplicate rows and resolves dislikes contradictions', () => {
    runLocalMemoryPipeline({
      conversationId: convId,
      userMessageId: 'msg-pref-1',
      userMessage: 'I really love pizza and iced coffee.',
      assistantEmotion: 'happy',
      assistantIntent: 'general_chat',
      assistantTaskStatus: 'completed',
      memoryEnabled: true,
    });

    runLocalMemoryPipeline({
      conversationId: convId,
      userMessageId: 'msg-pref-2',
      userMessage: 'Amar cha ar biriyani khub bhalo lage.',
      assistantEmotion: 'happy',
      assistantIntent: 'general_chat',
      assistantTaskStatus: 'completed',
      memoryEnabled: true,
    });

    const foodRows = listMemories().filter(
      (m) => m.title === 'Likes: Food & Drink' && m.is_archived === 0
    );
    assert.equal(foodRows.length, 1);
    assert.match(foodRows[0].content, /pizza/i);
    assert.match(foodRows[0].content, /iced coffee/i);
    assert.match(foodRows[0].content, /cha/i);
    assert.match(foodRows[0].content, /biriyani/i);

    // Contradiction: user later dislikes coffee -> removed from Likes: Food & Drink, added to Dislikes & Avoid
    runLocalMemoryPipeline({
      conversationId: convId,
      userMessageId: 'msg-pref-3',
      userMessage: 'Actually I hate coffee now.',
      assistantEmotion: 'neutral',
      assistantIntent: 'general_chat',
      assistantTaskStatus: 'completed',
      memoryEnabled: true,
    });

    const updatedFood = listMemories().find(
      (m) => m.title === 'Likes: Food & Drink' && m.is_archived === 0
    );
    const dislikes = listMemories().find(
      (m) => m.title === 'Dislikes & Avoid' && m.is_archived === 0
    );
    assert.ok(updatedFood);
    assert.doesNotMatch(updatedFood.content, /coffee/i);
    assert.match(updatedFood.content, /pizza/i);
    assert.ok(dislikes);
    assert.match(dislikes.content, /coffee/i);
  });

  it('absorbs inline AI suggested preferences without extra API calls and blocks secrets', () => {
    // Secret should be blocked completely
    const secretOutcome = runLocalMemoryPipeline({
      conversationId: convId,
      userMessageId: 'msg-secret-1',
      userMessage: 'My OpenAI key is sk-proj-abcdef1234567890abcdef and remember my password is secret123',
      assistantEmotion: 'neutral',
      assistantIntent: 'general_chat',
      assistantTaskStatus: 'completed',
      memoryEnabled: true,
    });
    assert.equal(secretOutcome.skippedReason, 'secret_blocked');

    // Parse inline [[memory:...]] tag and verify auto-merge on a subtle nuanced preference
    const parsed = parseFastTaggedResponse(
      '[[happy]] Sure, noted! [[memory:{"title":"Music Vibe","category":"user_preferences","content":"lo-fi beats, acoustic guitar"}]]'
    );
    assert.ok(parsed.suggested_memory);

    const outcome = runLocalMemoryPipeline({
      conversationId: convId,
      userMessageId: 'msg-ai-sug-1',
      userMessage: 'Late night coding sessions feel best with calm background soundtracks.',
      assistantEmotion: 'happy',
      assistantIntent: 'general_chat',
      assistantTaskStatus: 'completed',
      memoryEnabled: true,
      autoSaveSuggested: true,
      assistantSuggestedMemory: parsed.suggested_memory,
    });
    assert.equal(outcome.savedCount, 1);

    const mediaSlot = listMemories().find(
      (m) => m.title === 'Likes: Media & Hobbies' && m.is_archived === 0
    );
    assert.ok(mediaSlot);
    assert.match(mediaSlot.content, /lo-fi beats/i);
  });

  it('builds ultra-compact token-bounded context and retrieves bilingual preference queries', () => {
    // Greeting should cost 0 tokens
    const greet = MemoryContextBuilder.build({
      query: 'hi',
      conversationId: convId,
      memoryEnabled: true,
      defaultBudgetTokens: 200,
    });
    assert.equal(greet.queryType, 'greeting_skip');
    assert.equal(greet.estimatedTokens, 0);
    assert.equal(greet.contextText, '');

    // Add a dozen extra low-importance memories to verify budget ceiling
    for (let i = 0; i < 12; i++) {
      createMemory({
        category: 'conversation_facts',
        memory_type: 'long_term',
        title: `Background Fact ${i}`,
        content: `Some historical detail number ${i} about miscellaneous past chat topic alpha beta gamma delta.`,
        importance: 4,
      });
    }

    // Banglish preference suggestion query must retrieve Food likes + Dislikes without [ref:...] bloat
    const built = MemoryContextBuilder.build({
      query: 'ajke amar jonno ki khabar suggest korba?',
      conversationId: convId,
      memoryEnabled: true,
      defaultBudgetTokens: 180,
    });

    assert.equal(built.queryType, 'memory_deep');
    assert.ok(built.contextText.includes('PREFS:'), 'Expected compact PREFS line');
    assert.ok(built.contextText.includes('AVOID:'), 'Expected compact AVOID line');
    assert.doesNotMatch(built.contextText, /\[ref:/, 'Expected zero ref tag token bloat');
    assert.match(built.contextText, /biriyani/i);
    assert.match(built.contextText, /coffee/i);
    assert.ok(
      built.estimatedTokens <= built.budgetTokens,
      `Expected tokens (${built.estimatedTokens}) <= budget (${built.budgetTokens})`
    );
  });

  it('consolidates fragmented legacy preference entries into canonical slots', async () => {
    createMemory({
      category: 'user_preferences',
      memory_type: 'personal',
      title: 'User Preference',
      content: 'Preference: electric blue color',
      importance: 7,
    });
    createMemory({
      category: 'user_preferences',
      memory_type: 'personal',
      title: 'Color Choice',
      content: 'matte black, pastel teal',
      importance: 7,
    });

    const res = await runIncrementalConsolidation({ runAiBatch: false, conversationId: convId });
    assert.ok(res.merged >= 1, 'Expected fragmented color preference rows to merge');

    const colorRows = listMemories().filter(
      (m) => m.title === 'Likes: Colors & Style' && m.is_archived === 0
    );
    assert.equal(colorRows.length, 1);
    assert.match(colorRows[0].content, /electric blue color/i);
    assert.match(colorRows[0].content, /matte black/i);
  });
});
