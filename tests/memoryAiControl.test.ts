import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-mem-ai-ctrl-'));
process.env.KITSU_DATA_DIR = tmpDir;

const { closeDb, getDb, listMemories, updateMemoryPermission, updateSettings } = await import(
  '../database/db.ts'
);
const {
  buildMemoryControlContext,
  buildQuickActionsPromptInstructions,
  executeAiQuickAction,
} = await import('../src/services/quickActions/aiQuickActionBridge.ts');

describe('AI Memory Page Control (no permission prompt for normal memories)', () => {
  before(() => {
    getDb();
    updateSettings({ memory_enabled: true });
  });

  after(() => {
    closeDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('adds, updates, toggles, lists, and deletes memories without confirmation prompts', async () => {
    const added = await executeAiQuickAction({
      type: 'memory_add',
      title: 'Favorite Language',
      content: 'Prefers TypeScript and Bangla explanations',
      memoryCategory: 'user_preferences',
      memoryType: 'personal',
      topic: 'coding',
      tags: 'typescript,bangla',
      importance: 8,
    });

    assert.ok(added?.handled);
    assert.equal(added.kind, 'memory_add');
    assert.equal(added.payload?.memory?.consent_status, 'approved');
    const createdId = added.payload?.memory?.id;
    assert.ok(createdId);

    const dupAdd = await executeAiQuickAction({
      type: 'memory_add',
      title: 'Favorite Language',
      content: 'Prefers TypeScript and Bangla explanations',
      memoryCategory: 'user_preferences',
      memoryType: 'personal',
    });
    assert.equal(dupAdd, null);

    const ctx = buildMemoryControlContext();
    assert.match(ctx, new RegExp(createdId));
    assert.match(ctx, /Favorite Language/);

    const listed = await executeAiQuickAction({
      type: 'memory_list',
      matchMemory: 'TypeScript',
    });
    assert.ok(listed?.handled);
    assert.equal(listed.payload?.memories?.length, 1);

    const updated = await executeAiQuickAction({
      type: 'memory_update',
      matchMemory: 'favorite language',
      content: 'Prefers TypeScript, Rust, and concise Bangla',
      importance: 9,
    });
    assert.ok(updated?.handled);
    assert.equal(updated.payload?.memory?.id, createdId);
    assert.equal(updated.payload?.memory?.importance, 9);
    assert.match(updated.payload?.memory?.content || '', /Rust/);

    const toggledOff = await executeAiQuickAction({
      type: 'memory_toggle',
      memoryId: createdId,
      memoryEnabled: false,
    });
    assert.ok(toggledOff?.handled);
    assert.equal(toggledOff.payload?.memory?.is_enabled, 0);

    const deleted = await executeAiQuickAction({
      type: 'memory_delete',
      matchMemory: 'Favorite Language',
    });
    assert.ok(deleted?.handled);
    assert.equal(listMemories().some((m) => m.id === createdId), false);
  });

  it('still blocks secrets even when AI tries memory_add or memory_update', async () => {
    const blocked = await executeAiQuickAction({
      type: 'memory_add',
      title: 'OpenAI Key',
      content: 'sk-proj-1234567890abcdefghijklmnop',
      memoryCategory: 'conversation_facts',
      memoryType: 'long_term',
    });
    assert.equal(blocked, null);

    const safe = await executeAiQuickAction({
      type: 'memory_add',
      title: 'Safe Note',
      content: 'Likes drinking black coffee in the morning',
      memoryCategory: 'user_preferences',
      memoryType: 'personal',
    });
    assert.ok(safe?.handled);

    const blockedUpdate = await executeAiQuickAction({
      type: 'memory_update',
      memoryId: safe.payload?.memory?.id,
      content: 'my password is superSecretValue99',
    });
    assert.equal(blockedUpdate, null);
  });

  it('respects explicit user block on a memory scope', async () => {
    updateMemoryPermission('emotional', { allowed: false });
    const blocked = await executeAiQuickAction({
      type: 'memory_add',
      title: 'Mood Today',
      content: 'Feels tired after coding',
      memoryType: 'emotional',
    });
    assert.equal(blocked, null);
    updateMemoryPermission('emotional', { allowed: true });
  });

  it('documents memory control actions in AI prompt instructions', () => {
    const prompt = buildQuickActionsPromptInstructions();
    assert.match(prompt, /memory_add/);
    assert.match(prompt, /memory_update/);
    assert.match(prompt, /memory_delete/);
    assert.match(prompt, /memory_toggle/);
    assert.match(prompt, /memory_list/);
  });
});
