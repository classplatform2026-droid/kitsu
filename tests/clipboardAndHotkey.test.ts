import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-clipboard-test-'));
process.env.KITSU_DATA_DIR = testDataDir;

const { closeDb, getDb, getSettings, updateSettings } = await import('../database/db.ts');
const { classifyClipboardText } = await import('../src/utils/clipboardClassifier.ts');
const { assistWithClipboardText, parseJsonClipboardPayload } = await import(
  '../src/services/ai/clipboardAssistant.ts'
);

describe('Smart Clipboard Helper & Screen Hotkey Settings', () => {
  before(() => {
    getDb();
  });

  after(() => {
    closeDb();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  });

  it('filters empty, short, numeric, bare URL/paths, and sensitive secrets cleanly', () => {
    assert.equal(classifyClipboardText('').eligible, false);
    assert.equal(classifyClipboardText('hello').eligible, false);
    assert.equal(classifyClipboardText('1234567890').eligible, false);
    assert.equal(classifyClipboardText('https://example.com/docs/intro').eligible, false);
    assert.equal(classifyClipboardText('C:\\Users\\Arif\\Documents\\report.pdf').eligible, false);

    // Secrets must never trigger Smart Clipboard AI requests
    assert.equal(
      classifyClipboardText('OPENAI_API_KEY sk-abc123456789012345678901234').eligible,
      false
    );
    assert.equal(
      classifyClipboardText('password: SuperSecretValue123').eligible,
      false
    );
    assert.equal(
      classifyClipboardText('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.signature123456789')
        .eligible,
      false
    );
  });

  it('classifies English, Bengali, code, and error snippets accurately', () => {
    const en = classifyClipboardText('Please review the architecture notes before the standup meeting.');
    assert.equal(en.eligible, true);
    assert.equal(en.kind, 'english');

    const bn = classifyClipboardText('আজ বিকেলে আমাদের প্রজেক্টের ফাইনাল ডেলিভারি রিভিউ করতে হবে।');
    assert.equal(bn.eligible, true);
    assert.equal(bn.kind, 'bengali');

    const code = classifyClipboardText('export async function fetchData(id: string) => { return id; }');
    assert.equal(code.eligible, true);
    assert.equal(code.kind, 'code');

    const err = classifyClipboardText(
      "TypeError: Cannot read properties of undefined (reading 'send')\n    at Object.send (client.ts:12:4)"
    );
    assert.equal(err.eligible, true);
    assert.equal(err.kind, 'error');
  });

  it('parses fenced or plain JSON clipboard payloads safely without throwing on malformed responses', () => {
    const fenced = parseJsonClipboardPayload(
      '```json\n{"resultText":"স্বাগতম","note":"সহজ অনুবাদ","emotion":"happy"}\n```',
      'translate',
      'Welcome'
    );
    assert.equal(fenced.resultText, 'স্বাগতম');
    assert.equal(fenced.note, 'সহজ অনুবাদ');
    assert.equal(fenced.emotion, 'happy');

    const fallback = parseJsonClipboardPayload('Just corrected text here.', 'grammar', 'Just text');
    assert.equal(fallback.resultText, 'Just corrected text here.');
    assert.equal(fallback.emotion, 'happy');
  });

  it('blocks secret payloads in assistWithClipboardText before making any external LLM call', async () => {
    const res = await assistWithClipboardText({
      text: 'api_key = AIzaSyDummySecretKeyValue12345678901234',
      mode: 'translate',
    });
    assert.equal(res.ok, false);
    assert.match(res.error || '', /API key|গোপন/);
  });

  it('persists smart_clipboard_enabled and screen_hotkey_enabled in SQLite settings', () => {
    const initial = getSettings();
    assert.equal(initial.smart_clipboard_enabled, true);
    assert.equal(initial.screen_hotkey_enabled, true);

    const updated = updateSettings({
      smart_clipboard_enabled: false,
      screen_hotkey_enabled: false,
    });
    assert.equal(updated.smart_clipboard_enabled, false);
    assert.equal(updated.screen_hotkey_enabled, false);

    const reloaded = getSettings();
    assert.equal(reloaded.smart_clipboard_enabled, false);
    assert.equal(reloaded.screen_hotkey_enabled, false);
  });
});
