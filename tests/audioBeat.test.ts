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
    assert.equal(afterSilence.isSilent, true);
    assert.equal(afterSilence.bpm, 0);
    assert.equal(afterSilence.earGrooveDeg, 0);
    assert.equal(afterSilence.tailGrooveDeg, 0);
    assert.equal(afterSilence.headBobDeg, 0);
    assert.equal(afterSilence.headBounceY, 0);
    assert.equal(afterSilence.pawGrooveDeg, 0);
    assert.equal(afterSilence.scarfSnapDeg, 0);
  });

  it('tracks 3-band snare/hi-hat pulses, buildup/drop transitions, and style sensitivity scaling', () => {
    const tracker = createBeatTrackerState();
    const fftSize = 512;
    const binCount = fftSize / 2;
    const sampleRate = 48000;

    // 1. Buildup frames: rising mid + high shimmer, low bass
    const buildupBins = new Uint8Array(binCount);
    for (let i = 6; i < 20; i++) buildupBins[i] = 110; // ~560..1875 Hz rising mid
    for (let i = 45; i < 95; i++) buildupBins[i] = 135; // ~4200..8900 Hz hi-hat shimmer

    let sample = stepBeatAnalysis({
      tracker,
      frequencyBins: new Uint8Array(binCount),
      sampleRate,
      fftSize,
      nowMs: 1000,
      source: 'system',
      vibe: 'music',
      stylePreset: 'edm',
      sensitivity: 1.4,
    });

    for (let t = 1100; t <= 2100; t += 100) {
      sample = stepBeatAnalysis({
        tracker,
        frequencyBins: buildupBins,
        sampleRate,
        fftSize,
        nowMs: t,
        source: 'system',
        vibe: 'music',
        stylePreset: 'edm',
        sensitivity: 1.4,
      });
    }

    assert.ok(sample.mid > 0.25, `expected strong mid, got ${sample.mid}`);
    assert.ok(sample.high > 0.25, `expected strong high, got ${sample.high}`);
    assert.ok(sample.buildupLevel > 0.25, `expected rising buildup, got ${sample.buildupLevel}`);

    // 2. Drop impact: heavy sub-bass kick + snare punch + crisp hi-hat burst triggers dropActive
    const dropBins = new Uint8Array(binCount);
    dropBins[0] = 250;
    dropBins[1] = 245;
    dropBins[2] = 210;
    for (let i = 6; i < 22; i++) dropBins[i] = 225;
    for (let i = 45; i < 105; i++) dropBins[i] = 230;

    const dropFrame = stepBeatAnalysis({
      tracker,
      frequencyBins: dropBins,
      sampleRate,
      fftSize,
      nowMs: 2500,
      source: 'system',
      vibe: 'music',
      stylePreset: 'edm',
      sensitivity: 1.4,
    });

    assert.equal(dropFrame.dropActive, true);
    assert.equal(dropFrame.style, 'edm');
    assert.ok(dropFrame.snarePulse > 0.5);
    assert.ok(dropFrame.hiHatPulse > 0.5);

    // 3. Sensitivity & preset amplitude check via ambient vibe
    const softLofi = stepAmbientContextVibe('music', 5000, {
      stylePreset: 'lofi',
      sensitivity: 0.6,
    });
    const punchyEdm = stepAmbientContextVibe('music', 5000, {
      stylePreset: 'edm',
      sensitivity: 1.5,
    });
    assert.equal(softLofi.style, 'lofi');
    assert.equal(punchyEdm.style, 'edm');
    assert.ok(Math.abs(punchyEdm.headBounceY) > Math.abs(softLofi.headBounceY));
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
      assert.ok(Number.isFinite(sample.pawGrooveDeg));
      assert.ok(Number.isFinite(sample.scarfSnapDeg));
    }
  });

  it('persists audio_vibe_sync_enabled, beat_sensitivity, and beat_style in SQLite character preferences', () => {
    const initial = getCharacterPreferences();
    assert.equal(initial.audio_vibe_sync_enabled, 1);
    assert.equal(initial.beat_sensitivity, 1);
    assert.equal(initial.beat_style, 'auto');

    const updated = updateCharacterPreferences({
      audio_vibe_sync_enabled: 0,
      beat_sensitivity: 1.45,
      beat_style: 'edm',
    });
    assert.equal(updated.audio_vibe_sync_enabled, 0);
    assert.equal(updated.beat_sensitivity, 1.45);
    assert.equal(updated.beat_style, 'edm');

    const reloaded = getCharacterPreferences();
    assert.equal(reloaded.audio_vibe_sync_enabled, 0);
    assert.equal(reloaded.beat_sensitivity, 1.45);
    assert.equal(reloaded.beat_style, 'edm');

    const restored = updateCharacterPreferences({
      audio_vibe_sync_enabled: 1,
      beat_sensitivity: 1.0,
      beat_style: 'auto',
    });
    assert.equal(restored.audio_vibe_sync_enabled, 1);
    assert.equal(restored.beat_sensitivity, 1);
    assert.equal(restored.beat_style, 'auto');
  });
});
