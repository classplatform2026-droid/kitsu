import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-interactive-test-'));
process.env.KITSU_DATA_DIR = testDataDir;

const { closeDb, getDb } = await import('../database/db.ts');
const { classifyDesktopContext, buildProactiveCheckIn } = await import(
  '../src/services/companion/companionContextService.ts'
);
const { assistWithScreenVision, validateScreenImagePayload } = await import(
  '../src/services/pcControl/screenController.ts'
);
const { resetEmergencyStop, triggerEmergencyStop } = await import(
  '../src/services/pcControl/securityEngine.ts'
);
const { parseLocalBengaliIntent } = await import(
  '../src/services/pcControl/bengaliIntentRouter.ts'
);
const { AutonomousActivityController } = await import(
  '../src/services/activity/autonomousActivityScheduler.ts'
);

const prevGeminiKey = process.env.GEMINI_API_KEY;

describe('Kitsu Interactive Companion Features', () => {
  before(() => {
    getDb();
    resetEmergencyStop();
  });

  after(() => {
    if (prevGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = prevGeminiKey;
    }
    resetEmergencyStop();
    closeDb();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  });

  it('classifies desktop apps and music accurately while ignoring Kitsu own window', () => {
    const musicCtx = classifyDesktopContext({
      activeProcessName: 'chrome',
      activeWindowTitle: 'Midnight Lo-Fi Beats - YouTube Music',
      runningApps: [],
    });
    assert.equal(musicCtx.category, 'music');
    assert.equal(musicCtx.suggestedActivity, 'listen_music');
    assert.equal(musicCtx.appName, 'YouTube Music');
    assert.equal(musicCtx.mediaHint, 'Midnight Lo-Fi Beats');

    const codingWithBgMusic = classifyDesktopContext({
      activeProcessName: 'Code',
      activeWindowTitle: 'KitsuContext.tsx - kitsu-app - Visual Studio Code',
      runningApps: [{ name: 'Spotify', windowTitle: 'Spotify Free' }],
    });
    assert.equal(codingWithBgMusic.category, 'coding');
    assert.equal(codingWithBgMusic.suggestedActivity, 'coding_buddy');
    assert.equal(codingWithBgMusic.appName, 'VS Code');

    const browsingWithBgMusic = classifyDesktopContext({
      activeProcessName: 'chrome',
      activeWindowTitle: 'Stack Overflow - TypeScript generics',
      runningApps: [{ name: 'Spotify', windowTitle: 'Lofi Rain - Spotify' }],
    });
    // Coding keywords in Stack Overflow title or background music should resolve cleanly
    assert.ok(
      browsingWithBgMusic.suggestedActivity === 'coding_buddy' ||
        browsingWithBgMusic.suggestedActivity === 'listen_music'
    );

    const gameCtx = classifyDesktopContext({
      activeProcessName: 'VALORANT-Win64-Shipping',
      activeWindowTitle: 'VALORANT',
    });
    assert.equal(gameCtx.category, 'gaming');
    assert.equal(gameCtx.suggestedActivity, 'gaming_cheer');

    const readingCtx = classifyDesktopContext({
      activeProcessName: 'Obsidian',
      activeWindowTitle: 'Algorithms Notes - Obsidian',
    });
    assert.equal(readingCtx.category, 'reading');
    assert.equal(readingCtx.suggestedActivity, 'read_book');

    const kitsuSelf = classifyDesktopContext({
      activeProcessName: 'electron',
      activeWindowTitle: 'Kitsu Desktop',
      runningApps: [],
    });
    assert.equal(kitsuSelf.category, 'idle');
    assert.equal(kitsuSelf.suggestedActivity, null);
  });

  it('builds personalized zero-token proactive check-ins and avoids immediate duplicate reasons', () => {
    const memoryRows = [
      { category: 'identity', title: 'User Name', content: 'Arif' },
      { category: 'preference', title: 'Likes: Food & Drink', content: 'iced coffee, fuchka' },
      { category: 'preference', title: 'Likes: Media & Hobbies', content: 'lo-fi music, anime' },
    ];

    const timerDone = buildProactiveCheckIn({
      sessionMinutes: 25,
      timerJustCompleted: true,
      memoryRows,
      hour: 15,
    });
    assert.ok(timerDone);
    assert.equal(timerDone.reason, 'timer_done');
    assert.match(timerDone.message, /Arif/);
    assert.match(timerDone.message, /iced coffee/);
    assert.equal(timerDone.actions[0]?.kind, 'start_break_timer');

    const lowBattery = buildProactiveCheckIn({
      sessionMinutes: 10,
      memoryRows,
      hour: 15,
      context: {
        ok: true,
        platform: 'win32',
        category: 'coding',
        appName: 'VS Code',
        windowTitle: 'app.tsx',
        mediaHint: null,
        batteryPct: 14,
        batteryCharging: false,
        ramUsagePct: 52,
        suggestedActivity: 'coding_buddy',
        vibeLabel: 'Coding · VS Code',
        detectedAt: new Date().toISOString(),
      },
    });
    assert.ok(lowBattery);
    assert.equal(lowBattery.reason, 'low_battery');
    assert.match(lowBattery.message, /14%/);

    // Dedupe same reason when battery remains low
    const afterBattery = buildProactiveCheckIn({
      sessionMinutes: 50,
      memoryRows,
      hour: 15,
      lastCheckInReason: 'low_battery',
      context: {
        ok: true,
        platform: 'win32',
        category: 'coding',
        appName: 'VS Code',
        windowTitle: 'app.tsx',
        mediaHint: null,
        batteryPct: 14,
        batteryCharging: true,
        ramUsagePct: 52,
        suggestedActivity: 'coding_buddy',
        vibeLabel: 'Coding · VS Code',
        detectedAt: new Date().toISOString(),
      },
    });
    assert.ok(afterBattery);
    assert.equal(afterBattery.reason, 'break_reminder');
    assert.ok(afterBattery.actions.some((a) => a.kind === 'screen_help'));
  });

  it('enforces MIME, 4MB payload limits, emergency stop, and headless fallback in screen vision helper', async () => {
    const svgCheck = validateScreenImagePayload('a'.repeat(120), 'image/svg+xml');
    assert.equal(svgCheck.ok, false);
    assert.match(svgCheck.error || '', /Unsupported image format/i);

    const emptyCheck = validateScreenImagePayload('short', 'image/png');
    assert.equal(emptyCheck.ok, false);

    // > 4MB base64 payload (~5.6M chars base64 -> ~4.2MB)
    const oversizedCheck = validateScreenImagePayload('A'.repeat(5_600_000), 'image/jpeg');
    assert.equal(oversizedCheck.ok, false);
    assert.match(oversizedCheck.error || '', /4 MB/i);

    const validDataUri = validateScreenImagePayload(
      `data:image/jpeg;base64,${'QUFB'.repeat(30)}`
    );
    assert.equal(validDataUri.ok, true);
    assert.equal(validDataUri.mimeType, 'image/jpeg');

    // Emergency stop blocks screen vision immediately
    triggerEmergencyStop();
    const blocked = await assistWithScreenVision({ mode: 'explain' });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.statusCode, 403);
    resetEmergencyStop();

    // Even with a key present, missing browser capture in headless Linux should request browser capture cleanly
    process.env.GEMINI_API_KEY = 'test-key-not-called';
    const headlessBrowserMissing = await assistWithScreenVision({
      mode: 'explain',
      source: 'browser',
    });
    assert.equal(headlessBrowserMissing.ok, false);
    assert.equal(headlessBrowserMissing.needsBrowserCapture, true);
  });

  it('routes Bengali and Banglish screen-help phrases locally without breaking coding chat guards', () => {
    const bnExplain = parseLocalBengaliIntent('স্ক্রিন দেখে বুঝিয়ে দাও', { chatMode: true });
    assert.equal(bnExplain?.toolName, 'ANALYZE_SCREENSHOT');

    const banglishHelp = parseLocalBengaliIntent('screen dekhe help koro', { chatMode: true });
    assert.equal(banglishHelp?.toolName, 'ANALYZE_SCREENSHOT');

    const fixErr = parseLocalBengaliIntent('fix this error');
    assert.equal(fixErr?.toolName, 'ANALYZE_SCREENSHOT');

    const screenshotStillWorks = parseLocalBengaliIntent('একটা Screenshot নাও');
    assert.equal(screenshotStillWorks?.toolName, 'TAKE_SCREENSHOT');
  });

  it('syncs external app/music context into AutonomousActivityController and restores idle cleanly', () => {
    const controller = new AutonomousActivityController();
    controller.start();

    controller.setExternalContextActivity('listen_music', {
      label: 'Listening on Spotify',
      bubbleText: 'Cozy lo-fi beat~',
    });
    let snap = controller.getSnapshot();
    assert.equal(snap.activity, 'listen_music');
    assert.equal(snap.contextDriven, true);
    assert.equal(snap.emotion, 'happy');
    assert.equal(snap.bubbleText, 'Cozy lo-fi beat~');

    controller.setExternalContextActivity('coding_buddy', {
      label: 'Coding · VS Code',
    });
    snap = controller.getSnapshot();
    assert.equal(snap.activity, 'coding_buddy');
    assert.equal(snap.emotion, 'thinking');
    assert.equal(snap.contextDriven, true);

    controller.setExternalContextActivity(null);
    snap = controller.getSnapshot();
    assert.equal(snap.activity, 'idle');
    assert.equal(snap.contextDriven, false);

    controller.destroy();
  });
});
