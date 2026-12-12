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
  const hasMicCapture =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
  return {
    ttsSupported: typeof window !== 'undefined' && 'speechSynthesis' in window,
    sttSupported:
      typeof window !== 'undefined' && (getSpeechRecognitionCtor() !== null || (hasAudioCtx && hasMicCapture)),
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

export function getOrCreateAudioContext(): AudioContext | null {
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

let activeBrowserLipSyncTimer: number | null = null;

function stopBrowserLipSync(): void {
  if (activeBrowserLipSyncTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(activeBrowserLipSyncTimer);
    activeBrowserLipSyncTimer = null;
  }
}

export function stopSpeaking(): void {
  stopBrowserLipSync();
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

function getEmotionGainScale(emotion: KitsuEmotion, expressive: boolean): number {
  if (!expressive) return 1.0;
  switch (emotion) {
    case 'shy':
      return 0.88;
    case 'sad':
      return 0.86;
    case 'sleepy':
      return 0.8;
    case 'excited':
      return 1.04;
    case 'caring':
      return 0.94;
    default:
      return 1.0;
  }
}

export function createVocalMasteringGraph(
  ctx: AudioContext,
  settings: VoiceSettingsState,
  emotion: KitsuEmotion = 'neutral'
): { inputNode: AudioNode; analyser: AnalyserNode } {
  const expressive = settings.expressiveDelivery !== false;
  const masterVolume = Math.min(
    1,
    Math.max(0, (settings.volume ?? 0.9) * getEmotionGainScale(emotion, expressive))
  );
  const gainNode = ctx.createGain();
  const now = ctx.currentTime;
  gainNode.gain.setValueAtTime(0.001, now);
  gainNode.gain.linearRampToValueAtTime(masterVolume, now + 0.01);

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;

  gainNode.connect(analyser);
  analyser.connect(ctx.destination);

  const preset = settings.voiceEqPreset || 'anime_studio';
  if (settings.studioMastering === false || preset === 'raw') {
    return { inputNode: gainNode, analyser };
  }

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = preset === 'crisp_broadcast' ? 105 : 85;
  highpass.Q.value = 0.7;

  const bodyWarmth = ctx.createBiquadFilter();
  bodyWarmth.type = 'peaking';
  bodyWarmth.frequency.value = preset === 'warm_cozy' ? 190 : 215;
  bodyWarmth.Q.value = 0.9;
  bodyWarmth.gain.value = preset === 'warm_cozy' ? 2.8 : preset === 'crisp_broadcast' ? 0.6 : 1.7;

  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = preset === 'crisp_broadcast' ? 3100 : 2700;
  presence.Q.value = 1.05;
  presence.gain.value = preset === 'warm_cozy' ? 1.2 : preset === 'crisp_broadcast' ? 3.0 : 2.3;

  const deHarsh = ctx.createBiquadFilter();
  deHarsh.type = 'peaking';
  deHarsh.frequency.value = 4400;
  deHarsh.Q.value = 1.8;
  deHarsh.gain.value = preset === 'crisp_broadcast' ? -0.8 : -2.0;

  const sparkle = ctx.createBiquadFilter();
  sparkle.type = 'highshelf';
  sparkle.frequency.value = preset === 'warm_cozy' ? 6800 : 7500;
  sparkle.gain.value = preset === 'warm_cozy' ? -0.6 : preset === 'crisp_broadcast' ? 2.4 : 1.9;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = preset === 'crisp_broadcast' ? -18 : -16;
  compressor.knee.value = 12;
  compressor.ratio.value = preset === 'crisp_broadcast' ? 3.4 : 2.8;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.15;

  highpass.connect(bodyWarmth);
  bodyWarmth.connect(presence);
  presence.connect(deHarsh);
  deHarsh.connect(sparkle);
  sparkle.connect(compressor);
  compressor.connect(gainNode);

  // Subtle cozy studio micro-ambience (parallel damped delay) for natural depth
  if (preset === 'anime_studio' || preset === 'warm_cozy') {
    const delay = ctx.createDelay(0.05);
    delay.delayTime.value = preset === 'warm_cozy' ? 0.019 : 0.015;
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 2300;
    const wetGain = ctx.createGain();
    wetGain.gain.value = preset === 'warm_cozy' ? 0.08 : 0.055;

    compressor.connect(delay);
    delay.connect(damp);
    damp.connect(wetGain);
    wetGain.connect(gainNode);
  }

  return { inputNode: highpass, analyser };
}

export function getEmotionPitchOffsetCents(emotion: KitsuEmotion, expressive: boolean): number {
  if (!expressive) return 0;
  switch (emotion) {
    case 'happy':
      return 10;
    case 'shy':
      return 6;
    case 'excited':
      return 18;
    case 'sad':
      return -14;
    case 'sleepy':
      return -20;
    case 'caring':
      return -6;
    case 'thinking':
    case 'surprised': // Curious
      return 14;
    case 'angry': // Slightly Sulky / অভিমানী
      return 8;
    default:
      return 0;
  }
}

export function decodePcm16LeToFloat32(bytes: Uint8Array): Float32Array {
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

function speakWithBrowserSpeech(
  cleanText: string,
  settings: VoiceSettingsState,
  callbacks?: SpeakCallbacks
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    callbacks?.onError?.('Browser speech synthesis is not supported in this runtime.');
    callbacks?.onLevel?.(0);
    callbacks?.onEnd?.();
    return false;
  }

  stopBrowserLipSync();
  const utterance = new SpeechSynthesisUtterance(cleanText);
  const hasBangla = /[\u0980-\u09FF]/.test(cleanText);
  utterance.lang = hasBangla ? 'bn-BD' : settings.recognitionLang || 'bn-BD';
  utterance.rate = Math.min(2, Math.max(0.5, settings.speechRate || 1));
  utterance.pitch = Math.min(2, Math.max(0.5, settings.speechPitch || 1.08));
  utterance.volume = Math.min(1, Math.max(0, settings.volume ?? 0.9));

  const voices = window.speechSynthesis.getVoices();
  if (settings.voiceName) {
    const chosen = voices.find((v) => v.name === settings.voiceName);
    if (chosen) utterance.voice = chosen;
  } else if (voices.length > 0) {
    const preferredPatterns = hasBangla
      ? [/nabanita/i, /bn-bd/i, /bangladesh/i, /bangla/i, /bengali/i, /bn[-_]/i, /female/i]
      : [
          /nabanita/i,
          /aria/i,
          /jenny/i,
          /sonia/i,
          /samantha/i,
          /google us english/i,
          /female/i,
        ];
    const autoVoice =
      preferredPatterns.map((rx) => voices.find((v) => rx.test(v.name) || rx.test(v.lang))).find(Boolean) ??
      voices[0];
    if (autoVoice) utterance.voice = autoVoice;
  }

  let pulseTarget = 0.45;
  utterance.onboundary = () => {
    pulseTarget = 0.65 + Math.random() * 0.35;
  };
  utterance.onstart = () => {
    callbacks?.onStart?.();
    let current = 0.25;
    activeBrowserLipSyncTimer = window.setInterval(() => {
      pulseTarget = Math.max(0.18, pulseTarget * 0.86 + (Math.random() > 0.68 ? 0.32 : 0));
      current = current * 0.4 + pulseTarget * 0.6;
      callbacks?.onLevel?.(Math.min(1, current));
    }, 65);
  };
  utterance.onend = () => {
    stopBrowserLipSync();
    callbacks?.onLevel?.(0);
    callbacks?.onEnd?.();
  };
  utterance.onerror = () => {
    stopBrowserLipSync();
    callbacks?.onLevel?.(0);
    callbacks?.onEnd?.();
  };

  window.speechSynthesis.speak(utterance);
  return true;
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

  const engine = settings.voiceEngine || 'kitsu_custom';

  if (engine === 'kitsu_custom' || engine === 'kitsu_neural') {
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
    const cacheKey = `v3::${engine}::${persona}::${emotion}::${expressiveDelivery ? '1' : '0'}::${cleanText}`;

    const baseDetuneCents = Math.min(240, Math.max(-120, settings.cutePitchBoost ?? 75));
    const detuneCents = Math.min(
      260,
      Math.max(-140, baseDetuneCents + getEmotionPitchOffsetCents(emotion, expressiveDelivery))
    );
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
          body: JSON.stringify({ text: cleanText, engine, persona, emotion, expressiveDelivery }),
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

      const { inputNode, analyser } = createVocalMasteringGraph(ctx, settings, emotion);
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

        const startAt = Math.max(ctx.currentTime + 0.008, nextPlayTime - 0.004);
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

      // 2. Progressive streaming 24kHz PCM from Kitsu Custom Engine (unlimited) or Gemini TTS
      callbacks?.onSynthesizing?.(true);
      const res = await fetch('/api/voice/tts-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ text: cleanText, engine, persona, emotion, expressiveDelivery }),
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
      if (isAborted) {
        callbacks?.onLevel?.(0);
        callbacks?.onEnd?.();
        return false;
      }
      // Graceful fallback to System Browser Speech so Kitsu never goes silent
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        return speakWithBrowserSpeech(cleanText, settings, callbacks);
      }
      const message = err instanceof Error ? err.message : 'Unable to play Kitsu voice.';
      callbacks?.onError?.(message);
      callbacks?.onLevel?.(0);
      callbacks?.onEnd?.();
      return false;
    }
  }

  return speakWithBrowserSpeech(cleanText, settings, callbacks);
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

function downsampleToInt16Pcm(input: Float32Array, inputSampleRate: number, targetSampleRate = 16000): Int16Array {
  if (inputSampleRate === targetSampleRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
    }
    return out;
  }

  const ratio = inputSampleRate / targetSampleRate;
  const newLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    const interpolated = s0 + (s1 - s0) * frac;
    const clamped = Math.max(-1, Math.min(1, interpolated));
    out[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
  }
  return out;
}

function int16SamplesToBase64(chunks: Int16Array[]): string {
  const totalSamples = chunks.reduce((sum, c) => sum + c.length, 0);
  const merged = new Int16Array(totalSamples);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  const bytes = new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Starts browser Web Speech recognition and transparently falls back to 16kHz PCM
 * recording + backend transcription when Web Speech is unsupported or hits network errors
 * (e.g. inside Electron .exe builds).
 */
export function startSmartVoiceCapture(params: {
  lang: string;
  transcribeAudio?: (input: { audioBase64: string; mimeType?: string; language?: string }) => Promise<{ transcript: string }>;
  onInterimOrFinal: (text: string, isFinal: boolean) => void;
  onTranscribing?: (busy: boolean) => void;
  onError: (err: string) => void;
  onEnd: () => void;
}): (() => void) | null {
  let activeStop: (() => void) | null = null;
  let stopped = false;
  let fallbackActive = false;

  const startPcmFallback = () => {
    if (stopped || fallbackActive) return;
    if (!params.transcribeAudio || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      params.onError('Speech recognition is unavailable in this environment.');
      params.onEnd();
      return;
    }

    fallbackActive = true;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      params.onError('AudioContext unavailable for microphone capture.');
      params.onEnd();
      return;
    }

    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let processor: ScriptProcessorNode | null = null;
    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let maxDurationTimer: number | null = null;
    let finalized = false;
    const pcmChunks: Int16Array[] = [];
    let speechDetected = false;
    let lastVoiceAt = Date.now();

    const finishRecording = async (shouldTranscribe: boolean) => {
      if (finalized) return;
      finalized = true;
      if (maxDurationTimer !== null) {
        window.clearTimeout(maxDurationTimer);
        maxDurationTimer = null;
      }
      try {
        processor?.disconnect();
        sourceNode?.disconnect();
      } catch {
        // ignore audio node cleanup
      }
      if (stream) {
        for (const track of stream.getTracks()) track.stop();
      }
      if (ctx) {
        void ctx.close().catch(() => undefined);
      }

      if (!shouldTranscribe || pcmChunks.length === 0) {
        params.onEnd();
        return;
      }

      params.onTranscribing?.(true);
      try {
        const audioBase64 = int16SamplesToBase64(pcmChunks);
        const res = await params.transcribeAudio!({
          audioBase64,
          mimeType: 'audio/pcm;rate=16000',
          language: params.lang || 'bn-BD',
        });
        const text = (res.transcript || '').trim();
        if (text) {
          params.onInterimOrFinal(text, true);
        } else {
          params.onError('কোনো কথা শোনা যায়নি, আবার বলো।');
        }
      } catch (err) {
        params.onError(err instanceof Error ? err.message : 'Microphone transcription failed.');
      } finally {
        params.onTranscribing?.(false);
        params.onEnd();
      }
    };

    activeStop = () => {
      stopped = true;
      void finishRecording(true);
    };

    void navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((mediaStream) => {
        if (stopped || finalized) {
          for (const track of mediaStream.getTracks()) track.stop();
          return;
        }
        stream = mediaStream;
        ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => undefined);
        }
        sourceNode = ctx.createMediaStreamSource(mediaStream);
        processor = ctx.createScriptProcessor(4096, 1, 1);
        const sampleRate = ctx.sampleRate || 48000;

        processor.onaudioprocess = (ev) => {
          if (finalized) return;
          const input = ev.inputBuffer.getChannelData(0);
          let sumSq = 0;
          for (let i = 0; i < input.length; i++) {
            sumSq += input[i] * input[i];
          }
          const rms = input.length > 0 ? Math.sqrt(sumSq / input.length) : 0;
          pcmChunks.push(downsampleToInt16Pcm(input, sampleRate, 16000));

          const now = Date.now();
          if (rms > 0.018) {
            speechDetected = true;
            lastVoiceAt = now;
          } else if (speechDetected && now - lastVoiceAt > 1400) {
            void finishRecording(true);
          }
        };

        sourceNode.connect(processor);
        processor.connect(ctx.destination);
        maxDurationTimer = window.setTimeout(() => {
          void finishRecording(true);
        }, 12000);
      })
      .catch((err) => {
        if (!finalized) {
          params.onError(err instanceof Error ? err.message : 'Microphone permission denied.');
          void finishRecording(false);
        }
      });
  };

  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    startPcmFallback();
    return () => {
      stopped = true;
      activeStop?.();
    };
  }

  let receivedSpeech = false;
  let switchedToFallback = false;
  const recognition = new Ctor();
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.lang = params.lang || 'bn-BD';

  recognition.onresult = (event) => {
    let transcript = '';
    let hasFinal = false;
    for (let i = 0; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
      if (event.results[i].isFinal) hasFinal = true;
    }
    const clean = transcript.trim();
    if (clean) receivedSpeech = true;
    params.onInterimOrFinal(clean, hasFinal);
  };

  recognition.onerror = (ev) => {
    const code = ev.error || '';
    if (
      !receivedSpeech &&
      params.transcribeAudio &&
      (code === 'network' || code === 'service-not-allowed' || code === 'language-not-supported')
    ) {
      switchedToFallback = true;
      try {
        recognition.stop();
      } catch {
        // ignore stop errors
      }
      startPcmFallback();
      return;
    }
    params.onError(code ? `Speech recognition error: ${code}` : 'Microphone error.');
  };

  recognition.onend = () => {
    if (switchedToFallback || fallbackActive) return;
    params.onEnd();
  };

  try {
    recognition.start();
    activeStop = () => {
      try {
        recognition.stop();
      } catch {
        // ignore stop errors
      }
    };
    return () => {
      stopped = true;
      activeStop?.();
    };
  } catch {
    startPcmFallback();
    return () => {
      stopped = true;
      activeStop?.();
    };
  }
}
