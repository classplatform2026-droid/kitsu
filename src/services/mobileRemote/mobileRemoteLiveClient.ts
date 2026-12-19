import type { KitsuEmotion } from '../../types/kitsu';

export type MobileLiveState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error';

export interface MobileRemoteLiveCallbacks {
  onStateChange: (state: MobileLiveState) => void;
  onInputLevel: (level: number) => void;
  onUserTranscript: (text: string) => void;
  onAssistantTranscript: (text: string, emotion?: KitsuEmotion) => void;
  onTurnComplete: (payload: {
    userText: string;
    assistantText: string;
    emotion?: KitsuEmotion;
  }) => void;
  onFallbackRequired: (reason: string) => void;
  onError: (message: string) => void;
}

function downsampleToInt16Pcm(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = 16000
): Int16Array {
  if (inputSampleRate === targetSampleRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / targetSampleRate;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const result = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.min(input.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i += 1) {
      accum += input[i];
      count += 1;
    }
    const sample = count > 0 ? Math.max(-1, Math.min(1, accum / count)) : 0;
    result[offsetResult] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

export class MobileRemoteLiveClient {
  private ws: WebSocket | null = null;
  private micStream: MediaStream | null = null;
  private captureCtx: AudioContext | null = null;
  private captureSource: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private playbackCtx: AudioContext | null = null;
  private nextPlaybackTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();

  private muted = false;
  private speakerMuted = false;
  private stopped = true;
  private callbacks: MobileRemoteLiveCallbacks;

  constructor(callbacks: MobileRemoteLiveCallbacks) {
    this.callbacks = callbacks;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.micStream) {
      for (const track of this.micStream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
    if (muted) {
      this.callbacks.onInputLevel(0);
    }
  }

  public setSpeakerMuted(muted: boolean): void {
    this.speakerMuted = muted;
    if (muted) {
      this.flushPlayback();
    }
  }

  public interrupt(): void {
    this.flushPlayback();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'interrupt' }));
    }
  }

  private flushPlayback(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.playbackCtx) {
      this.nextPlaybackTime = this.playbackCtx.currentTime;
    }
  }

  private enqueuePcmAudio(base64: string, sampleRate = 24000): void {
    if (this.speakerMuted || this.stopped) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        this.playbackCtx = new AudioCtx({ sampleRate });
        this.nextPlaybackTime = this.playbackCtx.currentTime;
      }
      if (this.playbackCtx.state === 'suspended') {
        void this.playbackCtx.resume().catch(() => {});
      }
      const floats = base64Pcm16ToFloat32(base64);
      if (floats.length === 0) return;

      const buffer = this.playbackCtx.createBuffer(1, floats.length, sampleRate);
      buffer.getChannelData(0).set(floats);

      const src = this.playbackCtx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.playbackCtx.destination);

      const now = this.playbackCtx.currentTime;
      const startAt = Math.max(now + 0.015, this.nextPlaybackTime);
      this.nextPlaybackTime = startAt + buffer.duration;

      this.activeSources.add(src);
      src.onended = () => {
        this.activeSources.delete(src);
      };
      src.start(startAt);
    } catch {
      // ignore playback decode error
    }
  }

  public async start(options: { accessToken: string; language?: string }): Promise<void> {
    this.stop();
    this.stopped = false;
    this.callbacks.onStateChange('connecting');

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.stopped = true;
      this.callbacks.onStateChange('error');
      this.callbacks.onError(
        'Phone browser microphone requires HTTPS. Please scan the HTTPS QR code from Tools -> Mobile Remote.'
      );
      return;
    }

    // Unlock audio contexts immediately inside user gesture
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    try {
      this.playbackCtx = new AudioCtx({ sampleRate: 24000 });
      if (this.playbackCtx.state === 'suspended') {
        await this.playbackCtx.resume().catch(() => {});
      }
      this.nextPlaybackTime = this.playbackCtx.currentTime;
    } catch {
      // will retry on first chunk
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });
    } catch (err) {
      this.stop();
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'ফোনের মাইক্রোফোন পারমিশন Allow করো।'
          : 'ফোনের মাইক্রোফোন চালু করা যায়নি।';
      this.callbacks.onStateChange('error');
      this.callbacks.onError(msg);
      return;
    }

    if (this.stopped) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.micStream = stream;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/mobile-remote-live`;

    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    const startMicCapture = () => {
      if (this.stopped || !this.micStream) return;
      try {
        const capCtx = new AudioCtx();
        this.captureCtx = capCtx;
        if (capCtx.state === 'suspended') {
          void capCtx.resume().catch(() => {});
        }
        const source = capCtx.createMediaStreamSource(this.micStream);
        this.captureSource = source;
        const processor = capCtx.createScriptProcessor(4096, 1, 1);
        this.processor = processor;

        processor.onaudioprocess = (ev) => {
          if (this.stopped || this.muted || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
            return;
          }
          const input = ev.inputBuffer.getChannelData(0);
          let sumSq = 0;
          for (let i = 0; i < input.length; i += 1) {
            sumSq += input[i] * input[i];
          }
          const rms = Math.sqrt(sumSq / Math.max(1, input.length));
          const level = Math.min(1, rms * 5.2);
          this.callbacks.onInputLevel(level);

          const pcm16 = downsampleToInt16Pcm(input, capCtx.sampleRate, 16000);
          const data = int16ToBase64(pcm16);
          this.ws.send(JSON.stringify({ type: 'audio', data }));
        };

        // Keep processor alive with silent gain sink
        const silentGain = capCtx.createGain();
        silentGain.gain.value = 0;
        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(capCtx.destination);
      } catch (err) {
        this.callbacks.onError(
          err instanceof Error ? err.message : 'Unable to capture phone microphone audio.'
        );
      }
    };

    ws.onopen = () => {
      if (this.stopped) {
        ws.close();
        return;
      }
      ws.send(JSON.stringify({ type: 'auth', token: options.accessToken }));
    };

    ws.onmessage = (ev) => {
      if (this.stopped) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'auth_ok') {
        const now = new Date();
        ws.send(
          JSON.stringify({
            type: 'start',
            language: options.language || 'bn-BD',
            clientTime: {
              iso: now.toISOString(),
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Dhaka',
              offsetMinutes: -now.getTimezoneOffset(),
              formatted: now.toLocaleString(),
            },
          })
        );
        return;
      }

      if (msg.type === 'auth_error') {
        const errText = typeof msg.error === 'string' ? msg.error : 'Authentication failed.';
        this.stop();
        this.callbacks.onStateChange('error');
        this.callbacks.onError(errText);
        return;
      }

      if (msg.type === 'ready') {
        startMicCapture();
        this.callbacks.onStateChange('listening');
        return;
      }

      if (msg.type === 'state' && typeof msg.state === 'string') {
        const s = msg.state as MobileLiveState;
        if (['connecting', 'listening', 'thinking', 'speaking', 'idle'].includes(s)) {
          this.callbacks.onStateChange(s);
        }
        return;
      }

      if (msg.type === 'audio' && typeof msg.data === 'string') {
        const sr = typeof msg.sampleRate === 'number' ? msg.sampleRate : 24000;
        this.enqueuePcmAudio(msg.data, sr);
        return;
      }

      if (msg.type === 'interrupted') {
        this.flushPlayback();
        this.callbacks.onStateChange('listening');
        return;
      }

      if (msg.type === 'input_transcript' && typeof msg.text === 'string') {
        this.callbacks.onUserTranscript(msg.text);
        return;
      }

      if (msg.type === 'output_transcript' && typeof msg.text === 'string') {
        this.callbacks.onAssistantTranscript(
          msg.text,
          typeof msg.emotion === 'string' ? (msg.emotion as KitsuEmotion) : undefined
        );
        return;
      }

      if (msg.type === 'turn_complete') {
        this.callbacks.onTurnComplete({
          userText: typeof msg.userText === 'string' ? msg.userText : '',
          assistantText: typeof msg.assistantText === 'string' ? msg.assistantText : '',
          emotion: typeof msg.emotion === 'string' ? (msg.emotion as KitsuEmotion) : undefined,
        });
        return;
      }

      if (msg.type === 'fallback_required') {
        const reason =
          typeof msg.reason === 'string'
            ? msg.reason
            : 'Gemini Live unavailable — switching to Voice Push-to-Talk mode.';
        this.stop();
        this.callbacks.onFallbackRequired(reason);
        return;
      }

      if (msg.type === 'error' && typeof msg.message === 'string') {
        this.callbacks.onError(msg.message);
      }
    };

    ws.onerror = () => {
      if (!this.stopped) {
        this.callbacks.onError('Live Voice WebSocket connection error.');
      }
    };

    ws.onclose = () => {
      if (!this.stopped) {
        this.stop();
        this.callbacks.onStateChange('idle');
      }
    };
  }

  public stop(): void {
    this.stopped = true;
    this.flushPlayback();

    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'end' }));
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    if (this.processor) {
      try {
        this.processor.disconnect();
      } catch {
        // ignore
      }
      this.processor = null;
    }

    if (this.captureSource) {
      try {
        this.captureSource.disconnect();
      } catch {
        // ignore
      }
      this.captureSource = null;
    }

    if (this.captureCtx) {
      try {
        void this.captureCtx.close();
      } catch {
        // ignore
      }
      this.captureCtx = null;
    }

    if (this.playbackCtx) {
      try {
        void this.playbackCtx.close();
      } catch {
        // ignore
      }
      this.playbackCtx = null;
    }

    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.micStream = null;
    }

    this.callbacks.onInputLevel(0);
  }
}
