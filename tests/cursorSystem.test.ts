import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_APP_TONE_RULES,
  generateCursorActionDraft,
  getCursorTypingPrefs,
  matchAppToneRule,
  polishSpokenTranscript,
  updateCursorTypingPrefs,
} from '../src/services/pcControl/cursorCommandService.ts';
import {
  computeAdaptiveClipboardDelayMs,
  formatTextForApp,
  performHybridCursorType,
  resolveAppTypingProfile,
} from '../src/services/pcControl/cursorHelperBridge.ts';

test('resolves app typing profiles safely for chat, terminal, code, email, and docs', () => {
  const wa = resolveAppTypingProfile({ windowTitle: 'WhatsApp - Friend' });
  assert.equal(wa.isChatApp, true);
  assert.equal(wa.newlineMode, 'shift_enter');

  const discord = resolveAppTypingProfile({ processName: 'Discord' });
  assert.equal(discord.newlineMode, 'shift_enter');

  const ps = resolveAppTypingProfile({ processName: 'powershell' });
  assert.equal(ps.isTerminal, true);
  assert.equal(ps.newlineMode, 'strip_trailing_enter');

  const code = resolveAppTypingProfile({ processName: 'Code', windowTitle: 'index.ts - Visual Studio Code' });
  assert.equal(code.isCodeEditor, true);
  assert.equal(code.newlineMode, 'enter');

  const gmail = resolveAppTypingProfile({ windowTitle: 'Inbox - Gmail - Chrome' });
  assert.equal(gmail.isEmailApp, true);
});

test('formats text for chat Shift+Enter, strips terminal trailing newlines, and strips code fences', () => {
  const chat = formatTextForApp({
    text: 'Line 1\nLine 2\nLine 3',
    newlineMode: 'shift_enter',
  });
  assert.equal(chat.usedShiftEnter, true);
  assert.equal(chat.lines.length, 3);

  const term = formatTextForApp({
    text: 'Get-ChildItem\n\n',
    newlineMode: 'strip_trailing_enter',
  });
  assert.equal(term.normalizedText.endsWith('\n'), false);
  assert.equal(term.normalizedText, 'Get-ChildItem');

  const code = formatTextForApp({
    text: '```ts\nconst x = 1;\n```',
    newlineMode: 'enter',
    stripCodeFences: true,
  });
  assert.equal(code.normalizedText, 'const x = 1;');
});

test('scales adaptive clipboard restore delay based on draft size', () => {
  assert.equal(computeAdaptiveClipboardDelayMs(50), 460);
  assert.equal(computeAdaptiveClipboardDelayMs(400), 560);
  assert.equal(computeAdaptiveClipboardDelayMs(1000), 700);
  assert.equal(computeAdaptiveClipboardDelayMs(2500), 880);
});

test('polishes spoken Bangla and English transcripts by stripping fillers and normalizing punctuation', () => {
  const bn = polishSpokenTranscript('উম আমি আমি আজকে অফিসে আসতে পারবো না', { language: 'bangla' });
  assert.equal(bn.includes('উম'), false);
  assert.equal(bn.includes('আমি আমি'), false);
  assert.ok(bn.endsWith('।'));

  const en = polishSpokenTranscript('umm I I think we should meet tomorrow', { language: 'english' });
  assert.equal(en.toLowerCase().includes('umm'), false);
  assert.equal(en.toLowerCase().includes('i i'), false);
  assert.ok(en.startsWith('I'));
  assert.ok(en.endsWith('.'));
});

test('matches per-app tone rules accurately and persists custom prefs', () => {
  const waRule = matchAppToneRule({ windowTitle: 'WhatsApp', rules: DEFAULT_APP_TONE_RULES });
  assert.equal(waRule?.tone, 'casual');
  assert.equal(waRule?.newlineMode, 'shift_enter');

  const gmailRule = matchAppToneRule({ windowTitle: 'Compose Mail - Gmail', rules: DEFAULT_APP_TONE_RULES });
  assert.equal(gmailRule?.tone, 'formal');

  const orig = getCursorTypingPrefs();
  try {
    const updated = updateCursorTypingPrefs({
      globalHotkey: 'CommandOrControl+Alt+Space',
      defaultInjection: 'unicode',
    });
    assert.equal(updated.globalHotkey, 'CommandOrControl+Alt+Space');
    assert.equal(updated.defaultInjection, 'unicode');
  } finally {
    updateCursorTypingPrefs(orig);
  }
});

test('blocks sensitive password text in both draft generation and hybrid typing', async () => {
  const draft = await generateCursorActionDraft({
    action: 'compose',
    instruction: 'password: MySecretPassword123',
    preferAi: false,
  });
  assert.equal(draft.ok, false);

  const typed = await performHybridCursorType({
    text: 'api_key = sk-1234567890abcdefghijklmnop',
  });
  assert.equal(typed.ok, false);
});

test('generates deterministic Bangla dictation & formal drafts and preserves safe app rules on preview hosts', async () => {
  const dictate = await generateCursorActionDraft({
    action: 'dictate',
    instruction: 'উম আমি আজকে একটু দেরি করে আসবো',
    language: 'bangla',
    targetWindowTitle: 'WhatsApp',
    preferAi: false,
  });
  assert.equal(dictate.ok, true);
  assert.equal(dictate.newlineMode, 'shift_enter');
  assert.ok(dictate.draftText.endsWith('।'));

  const formal = await generateCursorActionDraft({
    action: 'formal',
    selectedText: 'ajke office e aste parbo na',
    language: 'bangla',
    targetWindowTitle: 'Gmail',
    preferAi: false,
  });
  assert.equal(formal.ok, true);
  assert.ok(formal.draftText.includes('আসসালামু আলাইকুম'));

  const typeRes = await performHybridCursorType({
    text: 'First line\nSecond line',
    targetWindowTitle: 'WhatsApp',
  });
  assert.equal(typeRes.newlineMode, 'shift_enter');
  assert.equal(typeRes.clipboardPreserved, true);
});
