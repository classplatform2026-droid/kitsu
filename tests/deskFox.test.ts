import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-deskfox-db-'));
process.env.KITSU_DATA_DIR = testDataDir;

const {
  closeDb,
  getCharacterPreferences,
  getDb,
  updateCharacterPreferences,
} = await import('../database/db.ts');
import {
  computeWindowPerchPosition,
  createCursorPlayTrackerState,
  sanitizeWindowAppLabel,
  stepCursorPlayTelemetry,
} from '../src/services/companion/deskFoxEngine.ts';
import {
  inspectDroppedFilesForRecycleBin,
  recycleDroppedFilesSafely,
} from '../src/services/pcControl/fileController.ts';

describe('Desk Fox Window-Sitting, Cursor-Play & Safe Trash Drop', () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-deskfox-files-'));
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-deskfox-outside-'));
  const createdTrashArtifacts: string[] = [];

  before(() => {
    getDb();
  });

  after(() => {
    closeDb();
    for (const p of createdTrashArtifacts) {
      try {
        fs.rmSync(p, { recursive: true, force: true });
      } catch {
        // ignore cleanup error
      }
    }
    fs.rmSync(testDataDir, { recursive: true, force: true });
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  });

  it('positions Kitsu perched onto a normal window titlebar with dangling-feet overhang', () => {
    const res = computeWindowPerchPosition({
      targetWindow: { x: 200, y: 260, width: 1000, height: 680, isMinimized: false },
      companionSize: { width: 220, height: 220, characterSize: 180 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
      displayBounds: { x: 0, y: 0, width: 1920, height: 1080 },
      anchorRatio: 0.8,
    });

    assert.equal(res.canPerch, true);
    assert.equal(res.edgeZone, 'titlebar');
    // desiredX = 200 + 800 - 110 = 890
    assert.equal(res.x, 890);
    // overhang = round(180 * 0.16) = 29; y = 260 + 29 - 220 = 69
    assert.equal(res.y, 69);
  });

  it('perches near top workArea edge for maximized windows and pauses for fullscreen-exclusive windows', () => {
    const maximized = computeWindowPerchPosition({
      targetWindow: { x: 0, y: 0, width: 1920, height: 1040 },
      companionSize: { width: 220, height: 220, characterSize: 180 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
      displayBounds: { x: 0, y: 0, width: 1920, height: 1080 },
    });
    assert.equal(maximized.canPerch, true);
    assert.equal(maximized.edgeZone, 'top-workarea');
    assert.equal(maximized.y, 0);

    const fullscreen = computeWindowPerchPosition({
      targetWindow: { x: 0, y: 0, width: 1920, height: 1080 },
      companionSize: { width: 220, height: 220, characterSize: 180 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
      displayBounds: { x: 0, y: 0, width: 1920, height: 1080 },
    });
    assert.equal(fullscreen.canPerch, false);
    assert.equal(fullscreen.reason, 'fullscreen_paused');
  });

  it('ignores minimized or tiny dialog windows and sanitizes app labels', () => {
    const minimized = computeWindowPerchPosition({
      targetWindow: { x: 100, y: 200, width: 800, height: 600, isMinimized: true },
      companionSize: { width: 220, height: 220, characterSize: 180 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    });
    assert.equal(minimized.canPerch, false);
    assert.equal(minimized.reason, 'no_visible_window');

    const tiny = computeWindowPerchPosition({
      targetWindow: { x: 100, y: 200, width: 180, height: 120 },
      companionSize: { width: 220, height: 220, characterSize: 180 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    });
    assert.equal(tiny.canPerch, false);
    assert.equal(tiny.reason, 'window_too_small');

    assert.equal(sanitizeWindowAppLabel('Kitsu Docs - Google Chrome', 'chrome.exe'), 'Chrome');
    assert.equal(sanitizeWindowAppLabel('app.ts - Visual Studio Code', 'Code.exe'), 'VS Code');
    assert.equal(sanitizeWindowAppLabel('', 'figma.exe'), 'figma');
  });

  it('computes cursor gaze, curiosity tilt, and playful heat locally and resets when disabled', () => {
    const tracker = createCursorPlayTrackerState();
    const step1 = stepCursorPlayTelemetry({
      tracker,
      cursorX: 400,
      cursorY: 300,
      foxCenterX: 340,
      foxCenterY: 320,
      nowMs: 1000,
      enabled: true,
    });
    assert.ok(step1.gazeOffset.x > 0);
    assert.ok(step1.curiosityTilt > 0);

    const step2 = stepCursorPlayTelemetry({
      tracker,
      cursorX: 470,
      cursorY: 285,
      foxCenterX: 340,
      foxCenterY: 320,
      nowMs: 1080,
      enabled: true,
    });
    const step3 = stepCursorPlayTelemetry({
      tracker,
      cursorX: 390,
      cursorY: 310,
      foxCenterX: 340,
      foxCenterY: 320,
      nowMs: 1160,
      enabled: true,
    });
    assert.ok(step3.cursorPlayHeat > step1.cursorPlayHeat);
    assert.ok(step2.pointerSpeedPxPerSec > 0);

    const disabled = stepCursorPlayTelemetry({
      tracker,
      cursorX: 400,
      cursorY: 300,
      foxCenterX: 340,
      foxCenterY: 320,
      nowMs: 1250,
      enabled: false,
    });
    assert.equal(disabled.cursorPlayHeat, 0);
    assert.equal(disabled.curiosityTilt, 0);
    assert.deepEqual(disabled.gazeOffset, { x: 0, y: 0 });
  });

  it('inspects dropped files strictly against approved roots, blocks sensitive/outside/root paths, and recycles safely', async () => {
    const safeFile = path.join(workDir, 'old-notes.txt');
    const envFile = path.join(workDir, '.env');
    const outsideFile = path.join(outsideDir, 'secret.txt');
    const linkFile = path.join(workDir, 'outside-link.txt');

    fs.writeFileSync(safeFile, 'hello kitsu trash test', 'utf8');
    fs.writeFileSync(envFile, 'API_KEY=secret', 'utf8');
    fs.writeFileSync(outsideFile, 'outside', 'utf8');
    let symlinkCreated = false;
    try {
      fs.symlinkSync(outsideFile, linkFile);
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }

    const pathsToInspect = [safeFile, envFile, outsideFile, workDir, '*.txt'];
    if (symlinkCreated) pathsToInspect.push(linkFile);

    const inspected = inspectDroppedFilesForRecycleBin({
      paths: pathsToInspect,
      approvedFolders: [workDir],
    });

    assert.equal(inspected.ok, true);
    assert.equal(inspected.allowedCount, 1);
    assert.equal(inspected.items.find((i) => i.path === path.resolve(safeFile))?.allowed, true);
    assert.equal(inspected.items.find((i) => i.path === path.resolve(envFile))?.allowed, false);
    assert.equal(inspected.items.find((i) => i.path === path.resolve(outsideFile))?.allowed, false);
    assert.equal(inspected.items.find((i) => i.path === path.resolve(workDir))?.allowed, false);
    assert.equal(inspected.items.find((i) => i.path === '*.txt')?.allowed, false);
    if (symlinkCreated) {
      assert.equal(inspected.items.find((i) => i.path === path.resolve(linkFile))?.allowed, false);
    }

    const recycled = await recycleDroppedFilesSafely({
      paths: [safeFile, envFile, outsideFile],
      approvedFolders: [workDir],
    });

    assert.equal(recycled.ok, true);
    assert.equal(recycled.recycledCount, 1);
    assert.equal(recycled.failedCount, 2);
    assert.equal(fs.existsSync(safeFile), false);
    assert.equal(fs.existsSync(envFile), true);
    assert.equal(fs.existsSync(outsideFile), true);
    if (recycled.recycledItems[0]?.recycledPath) {
      createdTrashArtifacts.push(recycled.recycledItems[0].recycledPath);
    }
  });

  it('persists window_sitting_enabled and cursor_play_enabled in SQLite preferences', () => {
    const initial = getCharacterPreferences();
    assert.equal(initial.window_sitting_enabled, 1);
    assert.equal(initial.cursor_play_enabled, 1);

    const updated = updateCharacterPreferences({
      window_sitting_enabled: 0,
      cursor_play_enabled: 0,
    });
    assert.equal(updated.window_sitting_enabled, 0);
    assert.equal(updated.cursor_play_enabled, 0);

    const reloaded = getCharacterPreferences();
    assert.equal(reloaded.window_sitting_enabled, 0);
    assert.equal(reloaded.cursor_play_enabled, 0);
  });
});
