import type { BeatStylePreset } from '../../types/kitsu';
import {
  createBeatTrackerState,
  INACTIVE_AUDIO_BEAT_TELEMETRY,
  stepBeatAnalysis,
  type AudioBeatSource,
  type AudioBeatTelemetry,
  type AudioVibeKind,
} from './audioBeatEngine';

export type AudioCaptureStartMode = 'system' | 'mic';

export interface AudioBeatCaptureStartOptions {
  mode: AudioCaptureStartMode;
  getVibe: () => AudioVibeKind;
  getSensitivity?: () => number;
  getStylePreset?: () => BeatStylePreset;
  onTelemetry: (telemetry: AudioBeatTelemetry) => void;
  onEnded: () => void;
}

export class AudioBeatCaptureController {
  private audioCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private timerId: number | null = null;
  private activeSource: AudioBeatSource = 'off';
  private tracker = createBeatTrackerState();
  private bins: Uint8Array<ArrayBuffer> | null = null;

  public isRunning(): boolean {
    return this.activeSource !== 'off' && this.analyser !== null;
  }

  public getSource(): AudioBeatSource {
    return this.activeSource;
  }

  public async start(options: AudioBeatCaptureStartOptions): Promise<AudioBeatSource> {
    this.stop(false);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices) {
      throw new Error('এই ব্রাউজার বা পরিবেশে Audio Capture API পাওয়া যায়নি।');
    }

    let stream: MediaStream;
    if (options.mode === 'system') {
      if (typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
        throw new Error('এই ডিভাইসে System/Tab Audio শেয়ারিং সাপোর্ট করে না—Room Mic ব্যবহার করো।');
      }
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } else {
      if (typeof navigator.mediaDevices.getUserMedia !== 'function') {
        throw new Error('মাইক্রোফোন অ্যাক্সেস সাপোর্টেড নয়।');
      }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: true,
        },
      });
    }

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      throw new Error(
        'অডিও ট্র্যাক পাওয়া যায়নি। শেয়ার করার সময় "Share audio / Share system audio" অন করো অথবা Room Mic বেছে নাও।'
      );
    }

    // Never emit video frames; in Electron loopback we can stop the video track immediately,
    // while in browsers we disable it so the shared tab audio stream stays alive.
    const isElectron = typeof window !== 'undefined' && Boolean(window.kitsuDesktop?.isElectron);
    for (const vTrack of stream.getVideoTracks()) {
      try {
        if (isElectron) {
          vTrack.stop();
        } else {
          vTrack.enabled = false;
        }
      } catch {
        // ignore track toggle errors
      }
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      throw new Error('Web Audio API অনুপলব্ধ।');
    }

    const audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume().catch(() => {});
    }

    const sourceNode = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.58;
    // Note: intentionally NOT connected to audioCtx.destination to prevent echo/feedback loop.
    sourceNode.connect(analyser);

    this.mediaStream = stream;
    this.audioCtx = audioCtx;
    this.sourceNode = sourceNode;
    this.analyser = analyser;
    this.tracker = createBeatTrackerState();
    this.bins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.activeSource = options.mode === 'system' ? 'system' : 'mic';

    const handleTrackEnded = () => {
      this.stop(true, options.onTelemetry);
      options.onEnded();
    };
    for (const track of audioTracks) {
      track.addEventListener('ended', handleTrackEnded, { once: true });
    }

    this.timerId = window.setInterval(() => {
      if (!this.analyser || !this.bins || !this.audioCtx) return;
      this.analyser.getByteFrequencyData(this.bins);
      const telemetry = stepBeatAnalysis({
        tracker: this.tracker,
        frequencyBins: this.bins,
        sampleRate: this.audioCtx.sampleRate,
        fftSize: this.analyser.fftSize,
        nowMs: Date.now(),
        source: this.activeSource,
        vibe: options.getVibe(),
        sensitivity: options.getSensitivity?.() ?? 1.0,
        stylePreset: options.getStylePreset?.() ?? 'auto',
      });
      options.onTelemetry(telemetry);
    }, 55);

    return this.activeSource;
  }

  public stop(
    emitInactive = true,
    onTelemetry?: (telemetry: AudioBeatTelemetry) => void
  ): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }

    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // ignore
      }
      this.analyser = null;
    }

    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.mediaStream = null;
    }

    if (this.audioCtx) {
      try {
        void this.audioCtx.close();
      } catch {
        // ignore
      }
      this.audioCtx = null;
    }

    this.bins = null;
    this.activeSource = 'off';
    this.tracker = createBeatTrackerState();

    if (emitInactive && onTelemetry) {
      onTelemetry(INACTIVE_AUDIO_BEAT_TELEMETRY);
    }
  }
}
