import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-smart-typer-test-'));
process.env.KITSU_DATA_DIR = testDataDir;

import { closeDb, getDb, updateSettings } from '../database/db.ts';
import { performSmartClipboardType } from '../src/services/pcControl/automationController.ts';
import {
  parseLocalBengaliIntent,
  tryProcessChatPcCommand,
} from '../src/services/pcControl/bengaliIntentRouter.ts';
import {
  buildDeterministicFormalDraft,
  composeSmartContextDraft,
  detectSmartTyperContextKind,
  resolveSmartTyperLanguage,
} from '../src/services/pcControl/smartTyperService.ts';
import {
  resolvePendingPcConfirmation,
  runPcToolWithSecurity,
} from '../src/services/pcControl/toolRegistry.ts';

describe('Smart Context Typer & Quick Email/Application Writer', () => {
  before(() => {
    getDb();
    updateSettings({
      pc_control: {
        enabled: true,
        wakeWordEnabled: false,
        wakeWord: 'kitsu',
        allowScreenVisionUpload: false,
        logRetentionDays: 30,
      },
    });
  });

  after(() => {
    closeDb();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  });

  it('routes Bengali, Banglish, and English compose+type prompts to SMART_CONTEXT_TYPE', () => {
    const d1 = parseLocalBengaliIntent(
      'আমার হয়ে বস/স্যারকে একটা ছুটির মেসেজ লিখে টাইপ করে দাও',
      { chatMode: true }
    );
    assert.ok(d1);
    assert.equal(d1.toolName, 'SMART_CONTEXT_TYPE');
    assert.equal(d1.riskLevel, 'medium');

    const d2 = parseLocalBengaliIntent('Word e ekta leave application likhe type kore dao', {
      chatMode: true,
    });
    assert.ok(d2);
    assert.equal(d2.toolName, 'SMART_CONTEXT_TYPE');
    assert.equal(d2.parameters.targetApp, 'word');

    const d3 = parseLocalBengaliIntent(
      'Notepad এ ইংরেজিতে একটা অসুস্থতার ছুটির দরখাস্ত লিখে টাইপ করো',
      { chatMode: true }
    );
    assert.ok(d3);
    assert.equal(d3.toolName, 'SMART_CONTEXT_TYPE');
    assert.equal(d3.parameters.targetApp, 'notepad');
    assert.equal(d3.parameters.language, 'english');

    const d4 = parseLocalBengaliIntent(
      'WhatsApp এ বসকে দেরি হওয়ার জন্য সরি মেসেজ লিখে দাও',
      { chatMode: true }
    );
    assert.ok(d4);
    assert.equal(d4.toolName, 'SMART_CONTEXT_TYPE');
    assert.equal(d4.parameters.targetApp, 'whatsapp');
  });

  it('does not hijack educational how-to or coding questions in chatMode', () => {
    const q1 = parseLocalBengaliIntent('কীভাবে ইংরেজিতে ছুটির আবেদন লিখতে হয়?', {
      chatMode: true,
    });
    assert.equal(q1, null);

    const q2 = parseLocalBengaliIntent('how to write a leave application in javascript', {
      chatMode: true,
    });
    assert.equal(q2, null);
  });

  it('detects context kind and drafts formal Bangladeshi Bengali and English templates', async () => {
    assert.equal(resolveSmartTyperLanguage('auto', 'বসকে ছুটির মেসেজ'), 'bangla');
    assert.equal(resolveSmartTyperLanguage('auto', 'Notepad এ ইংরেজিতে application'), 'english');

    assert.equal(
      detectSmartTyperContextKind({ targetApp: 'word', topic: 'leave application' }),
      'document'
    );
    assert.equal(
      detectSmartTyperContextKind({ targetApp: 'gmail', topic: 'leave notice' }),
      'email'
    );
    assert.equal(
      detectSmartTyperContextKind({ targetApp: 'whatsapp', topic: 'sorry for delay' }),
      'chat'
    );

    const bnDoc = buildDeterministicFormalDraft({
      topic: 'স্যারকে অসুস্থতার ছুটির আবেদন',
      language: 'bangla',
      contextKind: 'document',
      category: 'sick_leave',
    });
    assert.ok(bnDoc.draftText.includes('বরাবর,'));
    assert.ok(bnDoc.draftText.includes('ছুটি'));

    const enEmail = await composeSmartContextDraft({
      topic: 'Write a formal sick leave email to my manager',
      language: 'english',
      targetApp: 'gmail',
      preferAi: false,
    });
    assert.equal(enEmail.ok, true);
    assert.equal(enEmail.contextKind, 'email');
    assert.ok(enEmail.draftText.includes('Subject:'));
  });

  it('blocks sensitive secrets from being drafted or typed', async () => {
    const res = await composeSmartContextDraft({
      topic: 'password: SuperSecretPassword123',
      preferAi: false,
    });
    assert.equal(res.ok, false);

    const typeRes = await performSmartClipboardType({
      text: 'api_key: AIzaSyDummyTestSecretKey1234567890',
    });
    assert.equal(typeRes.ok, false);
  });

  it('prepares draft preview during confirmation and preserves exact draft on approval', async () => {
    const pending = await runPcToolWithSecurity({
      toolName: 'SMART_CONTEXT_TYPE',
      rawParams: {
        topic: 'আমার হয়ে বসকে আজ অসুস্থতার ছুটির মেসেজ লিখে দাও',
        language: 'bangla',
        targetApp: 'notepad',
        preferAi: false,
      },
      source: 'chat',
    });

    assert.equal(pending.ok, true);
    assert.equal(pending.status, 'pending_confirmation');
    assert.equal(pending.requiresConfirmation, true);
    assert.ok(pending.confirmationId);
    const previewDraft = String(pending.data?.draftText || '');
    assert.ok(previewDraft.length > 30);

    const confirmed = await resolvePendingPcConfirmation({
      confirmationId: pending.confirmationId!,
      approved: true,
    });
    assert.equal(confirmed.ok, true);
    assert.equal(confirmed.status, 'confirmed');
    assert.equal(confirmed.data?.draftText, previewDraft);
    assert.equal(confirmed.data?.copyReady, true);
  });

  it('supports chat pipeline command + "হ্যাঁ" confirmation approval end-to-end', async () => {
    const first = await tryProcessChatPcCommand(
      'আমার হয়ে বস/স্যারকে একটা ছুটির মেসেজ লিখে টাইপ করে দাও'
    );
    assert.ok(first);
    assert.equal(first.toolName, 'SMART_CONTEXT_TYPE');
    assert.equal(first.status, 'pending_confirmation');
    const draftText = String(first.data?.draftText || '');
    assert.ok(draftText.length > 20);

    const replyYes = await tryProcessChatPcCommand('হ্যাঁ');
    assert.ok(replyYes);
    assert.equal(replyYes.toolName, 'SMART_CONTEXT_TYPE');
    assert.equal(replyYes.status, 'confirmed');
    assert.equal(replyYes.data?.draftText, draftText);
  });
});
