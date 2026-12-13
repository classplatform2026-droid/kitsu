import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-audiobeat-db-'));
process.env.KITSU_DATA_DIR = testDataDir;

const {
  closeDb,
  getCharacterPreferences,
  getDb,
  updateCharacterPreferences,
} = await import('../database/db.ts');
import {
  classifyAudioVibeFromContext,
  createBeatTrackerState,
  stepAmbientContextVibe,
  stepBeatAnalysis,
} from '../src/services/companion/audioBeatEngine.ts';

describe('Audio-Beat & Vibe Sync Engine (Zero-AI Local DSP)', () => {
  before(() => {
    getDb();
  });

  after(() => {
    closeDb();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  });

  it('classifies music, cinema, match, and idle contexts without false positives in coding tools', () => {
    assert.equal(
      classifyAudioVibeFromContext({
        category: 'music',
        appName: 'Spotify',
        windowTitle: 'Lofi Beats Playlist',
      }),
      'music'
    );

    assert.equal(
      classifyAudioVibeFromContext({
        category: 'video',
        appName: 'VLC Media Player',
        windowTitle: 'Inception.2010.1080p.mkv',
      }),
      'cinema'
    );

    assert.equal(
      classifyAudioVibeFromContext({
        category: 'video',
        appName: 'Google Chrome',
        windowTitle: 'Bangladesh vs India Live Cricket Match - T Sports',
      }),
      'match'
    );

    assert.equal(
      classifyAudioVibeFromContext({
        category: 'coding',
        appName: 'VS Code',
        windowTitle: 'audioBeatEngine.ts - VS Code',
      }),
      'idle'
    );

    assert.equal(classifyAudioVibeFromContext(null), 'idle');
  });

  it('extracts FFT bass/mid energy, detects 120 BPM periodic beats, and decays cleanly on silence', () => {
    const tracker = createBeatTrackerState();
    const fftSize = 256;
    const binCount = fftSize / 2;
    const sampleRate = 48000;
    const silentBins = new Uint8Array(binCount);
    const beatBins = new Uint8Array(binCount);
    // Bass bins (~0..1) + mid bins (~2..5)
    beatBins[0] = 235;
    beatBins[1] = 215;
    beatBins[2] = 150;
    beatBins[3] = 120;

    // Step across 6 seconds at ~50ms frames with a beat every 500ms (120 BPM)
    let latest = stepBeatAnalysis({
      tracker,
      frequencyBins: silentBins,
      sampleRate,
      fftSize,
      nowMs: 1000,
      source: 'system',
      vibe: 'music',
    });

    for (let t = 1050; t <= 6500; t += 50) {
      const isBeatFrame = (t - 1000) % 500 === 0;
      latest = stepBeatAnalysis({
        tracker,
        frequencyBins: isBeatFrame ? beatBins : silentBins,
        sampleRate,
        fftSize,
        nowMs: t,
        source: 'system',
        vibe: 'music',
      });
    }

    assert.equal(latest.active, true);
    assert.equal(latest.source, 'system');
    assert.equal(latest.vibe, 'music');
    assert.ok(latest.beatCount >= 8, `expected >= 8 beats, got ${latest.beatCount}`);
    assert.ok(latest.bpm >= 112 && latest.bpm <= 128, `expected ~120 BPM, got ${latest.bpm}`);

    // Bounded groove choreography on an active beat frame
    const activeBeat = stepBeatAnalysis({
      tracker,
      frequencyBins: beatBins,
      sampleRate,
      fftSize,
      nowMs: 7000,
      source: 'system',
      vibe: 'match',
    });
    assert.ok(Math.abs(activeBeat.earGrooveDeg) <= 16);
    assert.ok(Math.abs(activeBeat.tailGrooveDeg) <= 24);
    assert.ok(Math.abs(activeBeat.headBobDeg) <= 11);
    assert.ok(activeBeat.headBounceY <= 0 && activeBeat.headBounceY >= -10);
    assert.ok(activeBeat.beatPulse > 0.5);

    // Silence for >4.2s resets BPM and settles groove angles to zero
    let afterSilence = activeBeat;
    for (let t = 7200; t <= 12200; t += 200) {
      afterSilence = stepBeatAnalysis({
        tracker,
        frequencyBins: silentBins,
        sampleRate,
        fftSize,
        nowMs: t,
        source: 'system',
        vibe: 'match',
      });
    }
    assert.equal(afterSilence.bpm, 0);
    assert.equal(afterSilence.earGrooveDeg, 0);
    assert.equal(afterSilence.tailGrooveDeg, 0);
    assert.equal(afterSilence.headBobDeg, 0);
    assert.equal(afterSilence.headBounceY, 0);
  });

  it('produces zero-AI ambient context vibe motion across music, cinema, and match modes', () => {
    for (const vibe of ['music', 'cinema', 'match'] as const) {
      const sample = stepAmbientContextVibe(vibe, 123456);
      assert.equal(sample.active, true);
      assert.equal(sample.source, 'ambient');
      assert.equal(sample.vibe, vibe);
      assert.ok(Number.isFinite(sample.earGrooveDeg));
      assert.ok(Number.isFinite(sample.tailGrooveDeg));
      assert.ok(Number.isFinite(sample.headBobDeg));
      assert.ok(Number.isFinite(sample.headBounceY));
    }
  });

  it('persists audio_vibe_sync_enabled in SQLite character preferences', () => {
    const initial = getCharacterPreferences();
    assert.equal(initial.audio_vibe_sync_enabled, 1);

    const disabled = updateCharacterPreferences({ audio_vibe_sync_enabled: 0 });
    assert.equal(disabled.audio_vibe_sync_enabled, 0);

    const reloaded = getCharacterPreferences();
    assert.equal(reloaded.audio_vibe_sync_enabled, 0);

    const reenabled = updateCharacterPreferences({ audio_vibe_sync_enabled: 1 });
    assert.equal(reenabled.audio_vibe_sync_enabled, 1);
  });
});
