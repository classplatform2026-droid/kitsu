import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-memory-test-'));
process.env.KITSU_DATA_DIR = testDataDir;

const {
  closeDb,
  createConversation,
  createMemory,
  getDb,
  listMemories,
  listMemoryTopics,
  searchMemoriesFts,
  updateMemory,
  updateMemoryPermission,
} = await import('../database/db.ts');
const {
  extractDeterministicCandidates,
  runLocalMemoryPipeline,
  saveOrMergeCandidate,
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

  it('handles mixed like+dislike clauses, question guards, Banglish locations, and non-duplicate names', () => {
    const mixed = extractDeterministicCandidates(
      'I love mango juice, but I hate espresso. Do you remember that I live in Rajshahi?',
      'happy'
    );
    const foodLike = mixed.candidates.find((c) => c.title === 'Likes: Food & Drink');
    const dislike = mixed.candidates.find((c) => c.title === 'Dislikes & Avoid');
    const remembered = mixed.candidates.find((c) => c.title === 'Remembered Note');
    const profile = mixed.candidates.find((c) => c.title === 'Profile');

    assert.ok(foodLike && /mango juice/i.test(foodLike.content));
    assert.ok(dislike && /espresso/i.test(dislike.content));
    assert.equal(remembered, undefined, 'Questions must not trigger Remembered Note');
    assert.equal(profile, undefined, 'Questions must not trigger Profile location');

    const banglish = extractDeterministicCandidates(
      'Remember my name is Tariq. Ami Mirpur e thaki.',
      'neutral'
    );
    assert.equal(banglish.candidates.filter((c) => c.title === 'User Name').length, 1);
    assert.equal(banglish.candidates.filter((c) => c.title === 'Remembered Note').length, 0);
    const mirpur = banglish.candidates.find((c) => c.title === 'Profile');
    assert.ok(mirpur && /From: Mirpur/i.test(mirpur.content));
  });

  it('preserves Bengali combining marks in FTS5 search and respects sensitive_pii approval vs hard-block', () => {
    createMemory({
      category: 'user_preferences',
      memory_type: 'personal',
      title: 'Bangla Meal',
      content: 'বিরিয়ানি এবং চিকেন চাপ খুব পছন্দ',
      tags: 'food,bangla',
    });

    const ftsHits = searchMemoriesFts('বিরিয়ানি সম্পর্কে বলো', 5);
    assert.ok(ftsHits.some((h) => h.content.includes('বিরিয়ানি')), 'Expected FTS5 match on Bengali combining marks');

    const piiSave = saveOrMergeCandidate(
      {
        title: 'Emergency Contact',
        content: 'My phone number is 01712345678',
        category: 'user_approved',
        memoryType: 'long_term',
        importance: 8,
        confidence: 0.9,
        topic: 'profile',
        tags: 'contact',
        emotionalValence: 'neutral',
      },
      convId
    );
    assert.equal(piiSave.action, 'saved');
    assert.ok(piiSave.memory);
    assert.equal(piiSave.memory.is_sensitive, 1);
    assert.equal(piiSave.memory.consent_status, 'pending');

    // Pending PII must not be retrieved
    const beforeApproval = MemoryContextBuilder.build({
      query: 'What is my phone number 01712345678?',
      conversationId: convId,
      memoryEnabled: true,
      defaultBudgetTokens: 240,
    });
    assert.doesNotMatch(beforeApproval.contextText, /01712345678/);

    // Explicit approval makes PII retrievable when requires_confirmation is active
    updateMemory(piiSave.memory.id, { consent_status: 'approved' });
    const afterApproval = MemoryContextBuilder.build({
      query: 'What is my phone number 01712345678?',
      conversationId: convId,
      memoryEnabled: true,
      defaultBudgetTokens: 240,
    });
    assert.match(afterApproval.contextText, /01712345678/);

    // Hard-block (allowed=0, requires_confirmation=0) hides approved PII and blocks new PII
    updateMemoryPermission('sensitive_pii', { allowed: false, requires_confirmation: false });
    const afterHardBlock = MemoryContextBuilder.build({
      query: 'What is my phone number 01712345678?',
      conversationId: convId,
      memoryEnabled: true,
      defaultBudgetTokens: 240,
    });
    assert.doesNotMatch(afterHardBlock.contextText, /01712345678/);

    const blockedSave = saveOrMergeCandidate(
      {
        title: 'Secondary Phone',
        content: 'My phone number is 01812345678',
        category: 'user_approved',
        memoryType: 'long_term',
        importance: 7,
        confidence: 0.9,
        topic: 'profile',
        tags: 'contact',
        emotionalValence: 'neutral',
      },
      convId
    );
    assert.equal(blockedSave.action, 'blocked_scope');
    updateMemoryPermission('sensitive_pii', { allowed: false, requires_confirmation: true });
  });

  it('preserves custom personal notes during consolidation, syncs topic counts, and enforces tight token budgets', async () => {
    const customNote = createMemory({
      category: 'user_preferences',
      memory_type: 'personal',
      title: 'Sleep Schedule',
      content: 'Usually sleeps at 11:30 PM on weekdays',
      topic: 'routine',
    });

    await runIncrementalConsolidation({ runAiBatch: false, conversationId: convId });
    const afterConsolidate = listMemories().find((m) => m.id === customNote.id);
    assert.ok(afterConsolidate);
    assert.equal(afterConsolidate.title, 'Sleep Schedule', 'Custom personal note should not collapse into Likes & Favorites');

    // Archiving must update topic count cleanly
    updateMemory(customNote.id, { is_archived: 1 });
    const routineTopic = listMemoryTopics().find((t) => t.slug === 'routine');
    assert.ok(routineTopic);
    assert.equal(routineTopic.memory_count, 0);

    // Tight budget ceiling must never be exceeded
    const tight = MemoryContextBuilder.build({
      query: 'What do you know about me and my food and music preferences?',
      conversationId: convId,
      memoryEnabled: true,
      defaultBudgetTokens: 80,
    });
    assert.ok(
      tight.estimatedTokens <= tight.budgetTokens,
      `Expected ${tight.estimatedTokens} <= ${tight.budgetTokens}`
    );
  });

  it('preserves Bengali Unicode topic slugs when creating memories manually', () => {
    const banglaMem = createMemory({
      category: 'ongoing_projects',
      memory_type: 'long_term',
      title: 'কিৎসু বাংলা প্রজেক্ট',
      content: 'ডাউনলোড অর্গানাইজার ও মেমরি সিস্টেম নিয়ে কাজ করছি',
      topic: 'প্রজেক্ট আপডেট',
      tags: 'kitsu,bangla',
    });
    assert.equal(banglaMem.topic, 'প্রজেক্ট-আপডেট');
    const topicRow = listMemoryTopics().find((t) => t.slug === 'প্রজেক্ট-আপডেট');
    assert.ok(topicRow);
    assert.equal(topicRow.memory_count, 1);
  });
});
