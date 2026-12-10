import type { KitsuEmotion, VoiceSettingsState } from '../../types/kitsu';

export interface SpeechCapability {
  ttsSupported: boolean;
  sttSupported: boolean;
  neuralTtsSupported: boolean;
}

interface BrowserSpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

type RecognitionConstructor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): RecognitionConstructor | null {
  const win = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function getSpeechCapabilities(): SpeechCapability {
  const hasAudioCtx =
    typeof window !== 'undefined' &&
    ('AudioContext' in window || 'webkitAudioContext' in window);
  return {
    ttsSupported: typeof window !== 'undefined' && 'speechSynthesis' in window,
    sttSupported: typeof window !== 'undefined' && getSpeechRecognitionCtor() !== null,
    neuralTtsSupported: hasAudioCtx || typeof Audio !== 'undefined',
  };
}

export function listAvailableVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  return window.speechSynthesis.getVoices();
}

function sanitizeTextForClientCache(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/[*_#>~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const PCM_SAMPLE_RATE = 24000;
const MAX_CLIENT_PCM_CACHE = 20;
const clientPcmCache = new Map<string, Float32Array>();

function getClientCachedPcm(key: string): Float32Array | undefined {
  const hit = clientPcmCache.get(key);
  if (!hit) return undefined;
  clientPcmCache.delete(key);
  clientPcmCache.set(key, hit);
  return hit;
}

function setClientCachedPcm(key: string, pcm: Float32Array): void {
  if (clientPcmCache.size >= MAX_CLIENT_PCM_CACHE) {
    const oldest = clientPcmCache.keys().next().value;
    if (oldest) clientPcmCache.delete(oldest);
  }
  clientPcmCache.set(key, pcm);
}

// Active neural playback handles
let activeAudioCtx: AudioContext | null = null;
const activeSourceNodes = new Set<AudioBufferSourceNode>();
let activeHtmlAudio: HTMLAudioElement | null = null;
let activeAbortController: AbortController | null = null;
let activeRafId: number | null = null;
let activeOnEndCallback: (() => void) | null = null;
let activePlaybackToken = 0;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!activeAudioCtx || activeAudioCtx.state === 'closed') {
    activeAudioCtx = new AudioCtx();
  }
  return activeAudioCtx;
}

/**
 * Call synchronously inside a user gesture (click / Enter keydown) before starting an
 * async AI stream so the browser permits automatic voice playback when the reply arrives.
 */
export function unlockAudioContext(): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  try {
    const buffer = ctx.createBuffer(1, 1, 22050);
    const silent = ctx.createBufferSource();
    silent.buffer = buffer;
    silent.connect(ctx.destination);
    silent.start(0);
  } catch {
    // ignore silent unlock errors
  }
}

function cleanupActiveAudio(triggerEnd = true): void {
  activePlaybackToken += 1;
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  if (activeRafId !== null) {
    window.cancelAnimationFrame(activeRafId);
    activeRafId = null;
  }
  for (const node of activeSourceNodes) {
    try {
      node.onended = null;
      node.stop();
      node.disconnect();
    } catch {
      // already stopped
    }
  }
  activeSourceNodes.clear();

  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.onended = null;
      activeHtmlAudio.onerror = null;
      activeHtmlAudio.pause();
      activeHtmlAudio.src = '';
    } catch {
      // ignore
    }
    activeHtmlAudio = null;
  }
  const cb = activeOnEndCallback;
  activeOnEndCallback = null;
  if (triggerEnd) {
    cb?.();
  }
}

export function stopSpeaking(): void {
  cleanupActiveAudio(true);
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export interface SpeakCallbacks {
  emotion?: KitsuEmotion;
  onSynthesizing?: (busy: boolean) => void;
  onStart?: () => void;
  onLevel?: (level: number) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

function createVocalMasteringGraph(
  ctx: AudioContext,
  settings: VoiceSettingsState
): { inputNode: AudioNode; analyser: AnalyserNode } {
  const masterVolume = Math.min(1, Math.max(0, settings.volume ?? 0.9));
  const gainNode = ctx.createGain();
  const now = ctx.currentTime;
  gainNode.gain.setValueAtTime(0.001, now);
  gainNode.gain.linearRampToValueAtTime(masterVolume, now + 0.02);

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;

  gainNode.connect(analyser);
  analyser.connect(ctx.destination);

  if (settings.studioMastering === false) {
    return { inputNode: gainNode, analyser };
  }

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 95;
  highpass.Q.value = 0.7;

  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 2800;
  presence.Q.value = 1.1;
  presence.gain.value = 2.4;

  const sparkle = ctx.createBiquadFilter();
  sparkle.type = 'highshelf';
  sparkle.frequency.value = 6500;
  sparkle.gain.value = 2.2;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.knee.value = 12;
  compressor.ratio.value = 3;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.16;

  highpass.connect(presence);
  presence.connect(sparkle);
  sparkle.connect(compressor);
  compressor.connect(gainNode);

  return { inputNode: highpass, analyser };
}

function decodePcm16LeToFloat32(bytes: Uint8Array): Float32Array {
  const sampleCount = Math.floor(bytes.length / 2);
  const floats = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  for (let i = 0; i < sampleCount; i++) {
    floats[i] = view.getInt16(i * 2, true) / 32768;
  }
  return floats;
}

function concatFloat32Arrays(chunks: Float32Array[]): Float32Array {
  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  const out = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export async function speakText(
  text: string,
  settings: VoiceSettingsState,
  callbacks?: SpeakCallbacks
): Promise<boolean> {
  if (!settings.ttsEnabled) return false;

  const cleanText = sanitizeTextForClientCache(text);
  if (!cleanText) return false;

  stopSpeaking();

  const engine = settings.voiceEngine || 'kitsu_neural';

  if (engine === 'kitsu_neural') {
    const controller = new AbortController();
    activeAbortController = controller;
    const token = activePlaybackToken;
    activeOnEndCallback = () => {
      callbacks?.onLevel?.(0);
      callbacks?.onEnd?.();
    };

    const persona = settings.kitsuPersona || 'kitsune_sweet';
    const emotion = callbacks?.emotion || 'neutral';
    const expressiveDelivery = settings.expressiveDelivery !== false;
    const cacheKey = `${persona}::${emotion}::${expressiveDelivery ? '1' : '0'}::${cleanText}`;

    const detuneCents = Math.min(350, Math.max(-150, settings.cutePitchBoost ?? 110));
    const userRate = Math.min(1.45, Math.max(0.75, settings.speechRate || 1.0));
    const tempoCompensation = Math.pow(2, -(detuneCents * 0.45) / 1200);
    const effectiveRate = Math.min(1.5, Math.max(0.7, userRate * tempoCompensation));
    const totalRateMultiplier = effectiveRate * Math.pow(2, detuneCents / 1200);

    try {
      const ctx = getOrCreateAudioContext();
      if (ctx && ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      // If Web AudioContext remains blocked by browser, fall back cleanly to unary WAV <audio>
      if (!ctx || ctx.state === 'suspended') {
        callbacks?.onSynthesizing?.(true);
        const res = await fetch('/api/voice/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ text: cleanText, persona, emotion, expressiveDelivery }),
        });
        const payload = (await res.json().catch(() => ({}))) as {
          audioBase64?: string;
          mimeType?: string;
          error?: string;
        };
        if (!res.ok || !payload.audioBase64) {
          throw new Error(payload.error || `Voice synthesis failed (${res.status})`);
        }
        if (controller.signal.aborted || token !== activePlaybackToken) return false;
        const audio = new Audio(`data:${payload.mimeType || 'audio/wav'};base64,${payload.audioBase64}`);
        audio.volume = Math.min(1, Math.max(0, settings.volume ?? 0.9));
        audio.playbackRate = userRate;
        activeHtmlAudio = audio;
        callbacks?.onSynthesizing?.(false);
        callbacks?.onStart?.();
        audio.onended = () => {
          if (activeHtmlAudio === audio) cleanupActiveAudio(true);
        };
        audio.onerror = () => {
          if (activeHtmlAudio === audio) cleanupActiveAudio(true);
        };
        await audio.play();
        return true;
      }

      const { inputNode, analyser } = createVocalMasteringGraph(ctx, settings);
      const timeDomain = new Uint8Array(analyser.fftSize);
      let started = false;
      let streamCompleted = false;
      let nextPlayTime = ctx.currentTime + 0.015;
      let smoothedLevel = 0;

      const startLipSyncMeter = () => {
        if (activeRafId !== null) return;
        const tick = () => {
          if (token !== activePlaybackToken) return;
          analyser.getByteTimeDomainData(timeDomain);
          let sumSquares = 0;
          for (let i = 0; i < timeDomain.length; i++) {
            const normalized = (timeDomain[i] - 128) / 128;
            sumSquares += normalized * normalized;
          }
          const rms = Math.sqrt(sumSquares / timeDomain.length);
          const instant = Math.min(1, rms * 5.2);
          smoothedLevel = smoothedLevel * 0.42 + instant * 0.58;
          callbacks?.onLevel?.(smoothedLevel);
          activeRafId = window.requestAnimationFrame(tick);
        };
        activeRafId = window.requestAnimationFrame(tick);
      };

      const schedulePcmSamples = (samples: Float32Array) => {
        if (samples.length === 0 || token !== activePlaybackToken) return;
        const buffer = ctx.createBuffer(1, samples.length, PCM_SAMPLE_RATE);
        buffer.getChannelData(0).set(samples);

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.detune.value = detuneCents;
        source.playbackRate.value = effectiveRate;
        source.connect(inputNode);

        const startAt = Math.max(ctx.currentTime + 0.015, nextPlayTime);
        const wallDuration = samples.length / PCM_SAMPLE_RATE / totalRateMultiplier;
        nextPlayTime = startAt + wallDuration;

        activeSourceNodes.add(source);
        source.onended = () => {
          activeSourceNodes.delete(source);
          if (token === activePlaybackToken && streamCompleted && activeSourceNodes.size === 0) {
            cleanupActiveAudio(true);
          }
        };

        if (!started) {
          started = true;
          callbacks?.onSynthesizing?.(false);
          callbacks?.onStart?.();
          startLipSyncMeter();
        }
        source.start(startAt);
      };

      // 1. Check instant client PCM cache first
      const cachedSamples = getClientCachedPcm(cacheKey);
      if (cachedSamples) {
        streamCompleted = true;
        schedulePcmSamples(cachedSamples);
        return true;
      }

      // 2. Progressive streaming PCM from Gemini 3.8 TTS
      callbacks?.onSynthesizing?.(true);
      const res = await fetch('/api/voice/tts-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ text: cleanText, persona, emotion, expressiveDelivery }),
      });

      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `Voice stream failed (${res.status})`);
      }
      if (!res.body) {
        throw new Error('Streaming audio body unavailable.');
      }

      const reader = res.body.getReader();
      const collectedFloats: Float32Array[] = [];
      let leftoverByte: number | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (controller.signal.aborted || token !== activePlaybackToken) return false;
        if (!value || value.length === 0) continue;

        let aligned: Uint8Array;
        if (leftoverByte !== null) {
          aligned = new Uint8Array(value.length + 1);
          aligned[0] = leftoverByte;
          aligned.set(value, 1);
          leftoverByte = null;
        } else {
          aligned = value;
        }

        if (aligned.length % 2 === 1) {
          leftoverByte = aligned[aligned.length - 1];
          aligned = aligned.subarray(0, aligned.length - 1);
        }

        if (aligned.length >= 2) {
          const floats = decodePcm16LeToFloat32(aligned);
          collectedFloats.push(floats);
          schedulePcmSamples(floats);
        }
      }

      streamCompleted = true;
      if (collectedFloats.length > 0) {
        setClientCachedPcm(cacheKey, concatFloat32Arrays(collectedFloats));
      }

      if (token === activePlaybackToken && activeSourceNodes.size === 0) {
        cleanupActiveAudio(true);
      }
      return started;
    } catch (err) {
      callbacks?.onSynthesizing?.(false);
      const isAborted = err instanceof DOMException && err.name === 'AbortError';
      cleanupActiveAudio(false);
      if (!isAborted) {
        const message = err instanceof Error ? err.message : 'Unable to play Kitsu voice.';
        callbacks?.onError?.(message);
      }
      callbacks?.onLevel?.(0);
      callbacks?.onEnd?.();
      return false;
    }
  }

  // Fallback System Web Speech API mode
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    callbacks?.onError?.('Browser speech synthesis is not supported in this runtime.');
    return false;
  }

  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.rate = Math.min(2, Math.max(0.5, settings.speechRate || 1));
  utterance.pitch = Math.min(2, Math.max(0.5, settings.speechPitch || 1.25));
  utterance.volume = Math.min(1, Math.max(0, settings.volume ?? 0.9));

  const voices = window.speechSynthesis.getVoices();
  if (settings.voiceName) {
    const chosen = voices.find((v) => v.name === settings.voiceName);
    if (chosen) utterance.voice = chosen;
  } else if (voices.length > 0) {
    const preferredPatterns = [
      /aria/i,
      /jenny/i,
      /nanami/i,
      /sonia/i,
      /samantha/i,
      /zira/i,
      /google uk english female/i,
      /google us english/i,
      /female/i,
    ];
    const autoVoice =
      preferredPatterns.map((rx) => voices.find((v) => rx.test(v.name))).find(Boolean) ??
      voices[0];
    if (autoVoice) utterance.voice = autoVoice;
  }

  utterance.onstart = () => callbacks?.onStart?.();
  utterance.onend = () => {
    callbacks?.onLevel?.(0);
    callbacks?.onEnd?.();
  };
  utterance.onerror = () => {
    callbacks?.onLevel?.(0);
    callbacks?.onEnd?.();
  };

  window.speechSynthesis.speak(utterance);
  return true;
}

export function startSpeechRecognition(params: {
  lang: string;
  onInterimOrFinal: (text: string, isFinal: boolean) => void;
  onError: (err: string) => void;
  onEnd: () => void;
}): (() => void) | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    params.onError(
      'Speech recognition is not supported in this browser/runtime environment.'
    );
    return null;
  }

  const recognition = new Ctor();
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.lang = params.lang || 'en-US';

  recognition.onresult = (event) => {
    let transcript = '';
    let hasFinal = false;
    for (let i = 0; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
      if (event.results[i].isFinal) hasFinal = true;
    }
    params.onInterimOrFinal(transcript.trim(), hasFinal);
  };

  recognition.onerror = (ev) => {
    params.onError(ev.error ? `Speech recognition error: ${ev.error}` : 'Microphone error.');
  };

  recognition.onend = () => {
    params.onEnd();
  };

  try {
    recognition.start();
    return () => {
      try {
        recognition.stop();
      } catch {
        // ignore stop errors
      }
    };
  } catch (err) {
    params.onError(err instanceof Error ? err.message : 'Unable to start microphone.');
    return null;
  }
}
