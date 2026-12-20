import { api, streamChatEndpoint } from '../apiClient';
import {
  createVocalMasteringGraph,
  decodePcm16LeToFloat32,
  getEmotionPitchOffsetCents,
  getOrCreateAudioContext,
  speakText,
  stopSpeaking,
  unlockAudioContext,
} from './voiceEngine';
import { getClientTimeContext } from '../../utils/clientTime';
import type {
  KitsuEmotion,
  McpChatToolEvent,
  PcControlCommandResponse,
  QuickActionCommandResult,
  VoiceSettingsState,
} from '../../types/kitsu';

export type LiveVoiceState =
  | 'off'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'interrupted'
  | 'error';

export type LiveVoiceTransport = 'gemini_live' | 'pipeline_fallback';

export type MicPermissionStatus = 'prompt' | 'granted' | 'denied' | 'unavailable';

export interface LiveVoiceCallbacks {
  onStateChange: (state: LiveVoiceState) => void;
  onTransportChange: (transport: LiveVoiceTransport) => void;
  onMicPermissionChange: (status: MicPermissionStatus) => void;
  onMicLevel: (level: number) => void;
  onMouthLevel: (level: number) => void;
  onEmotion: (emotion: KitsuEmotion) => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onTurnCommitted?: (info: {
    conversationId: string;
    userText?: string;
    assistantText?: string;
    emotion: KitsuEmotion;
  }) => void;
  onConversationAssigned?: (conversationId: string) => void;
  onNotice?: (message: string | null) => void;
  onError: (message: string | null) => void;
  onQuickAction?: (cmd: QuickActionCommandResult) => void;
  onPcAction?: (pc: PcControlCommandResponse) => void;
  onMcpToolEvent?: (evt: McpChatToolEvent) => void;
  interceptTranscript?: (transcript: string) => Promise<{
    handled: boolean;
    replyText?: string;
    emotion?: KitsuEmotion;
  } | null>;
}

export interface LiveVoiceStartOptions {
  conversationId: string | null;
  voiceSettings: VoiceSettingsState;
  getVoiceSettings: () => VoiceSettingsState;
  ensureConversation: () => Promise<string>;
  localPipelineOnly?: boolean;
  externalInputStream?: MediaStream | null;
  externalInputLabel?: string;
}

const INPUT_TARGET_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;
const PRE_ROLL_MAX_CHUNKS = 4; // ~350-500ms pre-roll before VAD onset
const SILENCE_HANGOVER_MS = 1050; // natural pause window so short pauses don't split speech
const MIN_UTTERANCE_MS = 380;
const MAX_UTTERANCE_MS = 18000;
const BARGE_IN_HOLD_MS = 210; // sustained human speech threshold during TTS to avoid echo false-positives

function downsampleToInt16Pcm(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = INPUT_TARGET_SAMPLE_RATE
): { pcm16: Int16Array; rms: number } {
  let sumSq = 0;
  for (let i = 0; i < input.length; i++) {
    sumSq += input[i] * input[i];
  }
  const rms = input.length > 0 ? Math.sqrt(sumSq / input.length) : 0;

  if (inputSampleRate === targetSampleRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
    }
    return { pcm16: out, rms };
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
  return { pcm16: out, rms };
}

function int16ToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatInt16Arrays(chunks: Int16Array[]): Int16Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Int16Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

interface BrowserSpeechRec {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function createOptionalFallbackSpeechRec(lang: string): BrowserSpeechRec | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRec;
    webkitSpeechRecognition?: new () => BrowserSpeechRec;
  };
  const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = lang || 'bn-BD';
  return rec;
}

export class KitsuLiveVoiceSession {
  private callbacks: LiveVoiceCallbacks;
  private getVoiceSettings: (() => VoiceSettingsState) | null = null;
  private ensureConversationFn: (() => Promise<string>) | null = null;

  private active = false;
  private muted = false;
  private localPipelineOnly = false;
  private state: LiveVoiceState = 'off';
  private transport: LiveVoiceTransport = 'gemini_live';
  private conversationId: string | null = null;

  // Persistent microphone session resources (kept open across turns)
  private mediaStream: MediaStream | null = null;
  private ownsMediaStream = true;
  private inputCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private muteGainNode: GainNode | null = null;

  // Output 24kHz audio playback & lip sync
  private outputCtx: AudioContext | null = null;
  private outputMasterGain: GainNode | null = null;
  private outputMasterInput: AudioNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private activeOutputSources = new Set<AudioBufferSourceNode>();
  private nextPlayTime = 0;
  private lipSyncRaf: number | null = null;
  private outputSpeaking = false;
  private outputStreamCompleted = true;

  // Gemini Live WebSocket
  private ws: WebSocket | null = null;
  private wsReady = false;
  private wsReconnectAttempts = 0;
  private wsConnectTimer: number | null = null;

  // Adaptive Client VAD + Barge-In
  private noiseFloor = 0.009;
  private inSpeech = false;
  private speechStartAt = 0;
  private lastVoiceAt = 0;
  private utterancePeakRms = 0;
  private preRollChunks: Int16Array[] = [];
  private speechChunks: Int16Array[] = [];
  private bargeInOnsetAt = 0;
  private silenceTimer: number | null = null;

  // Pipeline Fallback Turn Execution
  private pipelineTurnAbort: AbortController | null = null;
  private pipelineBusy = false;
  private browserRec: BrowserSpeechRec | null = null;
  private browserRecBuffer = '';

  private interruptedTimer: number | null = null;

  constructor(callbacks: LiveVoiceCallbacks) {
    this.callbacks = callbacks;
  }

  public isActive(): boolean {
    return this.active;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private setState(next: LiveVoiceState): void {
    if (this.state === next) return;
    this.state = next;
    this.callbacks.onStateChange(next);
  }

  private setTransport(next: LiveVoiceTransport): void {
    this.transport = next;
    this.callbacks.onTransportChange(next);
  }

  public isLocalPipelineOnly(): boolean {
    return this.localPipelineOnly;
  }

  public setLocalPipelineOnly(enabled: boolean): void {
    this.localPipelineOnly = enabled;
    if (this.active && enabled && this.transport === 'gemini_live') {
      this.switchToPipelineFallback('Local voice command mode active.');
    }
  }

  public isUsingExternalInput(): boolean {
    return this.active && !this.ownsMediaStream;
  }

  public async setInputStream(
    externalStream: MediaStream | null,
    label = 'Phone Microphone'
  ): Promise<boolean> {
    if (!this.active || !this.inputCtx || !this.processorNode) {
      return false;
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }

    if (this.ownsMediaStream && this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
    }
    this.mediaStream = null;
    this.resetVadCapture();

    if (externalStream && externalStream.getAudioTracks().length > 0) {
      this.mediaStream = externalStream;
      this.ownsMediaStream = false;
      this.stopBrowserRec();
      if (this.inputCtx.state === 'suspended') {
        await this.inputCtx.resume().catch(() => {});
      }
      this.sourceNode = this.inputCtx.createMediaStreamSource(externalStream);
      this.sourceNode.connect(this.processorNode);
      this.callbacks.onMicPermissionChange('granted');
      this.callbacks.onNotice?.(`Live voice is now using ${label}.`);
      return true;
    }

    // Fallback back to local PC microphone if external source disconnected
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      this.callbacks.onError('Phone microphone disconnected and no local PC microphone is available.');
      this.stopInternal('error');
      return false;
    }

    try {
      const localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      if (!this.active || !this.inputCtx || !this.processorNode) {
        localStream.getTracks().forEach((t) => t.stop());
        return false;
      }
      this.mediaStream = localStream;
      this.ownsMediaStream = true;
      this.sourceNode = this.inputCtx.createMediaStreamSource(localStream);
      this.sourceNode.connect(this.processorNode);
      if (this.transport === 'pipeline_fallback' && !this.muted) {
        this.startBrowserRecIfAvailable();
      }
      this.callbacks.onNotice?.('Phone microphone disconnected. Switched back to PC microphone.');
      return true;
    } catch {
      this.callbacks.onError('Phone microphone disconnected and PC microphone permission is unavailable.');
      this.stopInternal('error');
      return false;
    }
  }

  public async start(options: LiveVoiceStartOptions): Promise<boolean> {
    if (this.active) return true;
    this.active = true;
    this.muted = false;
    this.localPipelineOnly = Boolean(options.localPipelineOnly);
    this.getVoiceSettings = options.getVoiceSettings;
    this.ensureConversationFn = options.ensureConversation;
    this.conversationId = options.conversationId;
    this.wsReconnectAttempts = 0;
    this.callbacks.onError(null);
    this.callbacks.onNotice?.(null);
    this.callbacks.onInputTranscript('');
    this.callbacks.onOutputTranscript('');
    this.setState('connecting');

    stopSpeaking();
    unlockAudioContext();

    const externalStream =
      options.externalInputStream && options.externalInputStream.getAudioTracks().length > 0
        ? options.externalInputStream
        : null;

    if (
      !externalStream &&
      (typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function')
    ) {
      this.callbacks.onMicPermissionChange('unavailable');
      this.callbacks.onError(
        'Microphone capture is not available in this context. Ensure audio permissions and secure localhost/HTTPS context.'
      );
      this.setState('error');
      this.active = false;
      return false;
    }

    try {
      let stream: MediaStream;
      if (externalStream) {
        stream = externalStream;
        this.ownsMediaStream = false;
      } else {
        // Request mic permission ONCE and retain stream for the entire live conversation
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
        this.ownsMediaStream = true;
      }

      if (!this.active) {
        if (this.ownsMediaStream) {
          stream.getTracks().forEach((t) => t.stop());
        }
        return false;
      }

      this.mediaStream = stream;
      this.callbacks.onMicPermissionChange('granted');

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Web Audio API is unavailable in this runtime.');
      }

      this.inputCtx = new AudioCtx({ sampleRate: INPUT_TARGET_SAMPLE_RATE });
      if (this.inputCtx.state === 'suspended') {
        await this.inputCtx.resume().catch(() => {});
      }

      this.sourceNode = this.inputCtx.createMediaStreamSource(stream);
      this.processorNode = this.inputCtx.createScriptProcessor(2048, 1, 1);
      this.muteGainNode = this.inputCtx.createGain();
      this.muteGainNode.gain.value = 0;

      this.processorNode.onaudioprocess = (ev) => {
        if (!this.active) return;
        const floatChunk = ev.inputBuffer.getChannelData(0);
        this.handleMicAudioFrame(floatChunk, this.inputCtx?.sampleRate || INPUT_TARGET_SAMPLE_RATE);
      };

      this.sourceNode.connect(this.processorNode);
      this.processorNode.connect(this.muteGainNode);
      this.muteGainNode.connect(this.inputCtx.destination);

      // Prepare shared 24kHz-capable output graph
      this.outputCtx = getOrCreateAudioContext() || new AudioCtx();
      if (this.outputCtx.state === 'suspended') {
        await this.outputCtx.resume().catch(() => {});
      }

      // Connect Gemini Live primary transport unless local-only command mode requested
      if (this.localPipelineOnly) {
        this.switchToPipelineFallback(
          externalStream
            ? `Game voice mode active (${options.externalInputLabel || 'Phone Microphone'}) — speak commands!`
            : 'Game voice mode active — speak commands in বাংলা বা English!'
        );
      } else {
        if (externalStream) {
          this.callbacks.onNotice?.(
            `Streaming live audio from ${options.externalInputLabel || 'Phone Microphone'}.`
          );
        }
        this.connectWebSocket();
      }
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to access microphone.';
      const isDenied = /NotAllowedError|PermissionDenied|denied|dismissed/i.test(msg);
      this.callbacks.onMicPermissionChange(isDenied ? 'denied' : 'unavailable');
      this.callbacks.onError(
        isDenied
          ? 'Microphone permission was denied. Please allow microphone access to talk live with Kitsu.'
          : msg
      );
      this.stopInternal('error');
      return false;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.callbacks.onMicLevel(0);
      this.resetVadCapture();
      this.stopBrowserRec();
    } else if (this.active && this.transport === 'pipeline_fallback' && this.ownsMediaStream) {
      this.startBrowserRecIfAvailable();
    }
  }

  public stop(): void {
    this.stopInternal('off');
  }

  private stopInternal(finalState: LiveVoiceState): void {
    this.active = false;
    this.muted = false;
    this.wsReady = false;

    if (this.wsConnectTimer !== null) {
      window.clearTimeout(this.wsConnectTimer);
      this.wsConnectTimer = null;
    }
    if (this.silenceTimer !== null) {
      window.clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.interruptedTimer !== null) {
      window.clearTimeout(this.interruptedTimer);
      this.interruptedTimer = null;
    }

    this.abortPipelineTurn();
    this.fadeAndStopOutput(false);
    this.stopBrowserRec();

    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'end' }));
        }
        this.ws.close(1000, 'Ended by user');
      } catch {
        // ignore close errors
      }
      this.ws = null;
    }

    if (this.processorNode) {
      try {
        this.processorNode.onaudioprocess = null;
        this.processorNode.disconnect();
      } catch {
        // ignore
      }
      this.processorNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.muteGainNode) {
      try {
        this.muteGainNode.disconnect();
      } catch {
        // ignore
      }
      this.muteGainNode = null;
    }
    if (this.inputCtx) {
      try {
        void this.inputCtx.close();
      } catch {
        // ignore
      }
      this.inputCtx = null;
    }
    if (this.mediaStream) {
      if (this.ownsMediaStream) {
        this.mediaStream.getTracks().forEach((track) => track.stop());
      }
      this.mediaStream = null;
    }
    this.ownsMediaStream = true;

    this.callbacks.onMicLevel(0);
    this.callbacks.onMouthLevel(0);
    this.setState(finalState);
  }

  private connectWebSocket(): void {
    if (!this.active) return;

    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.wsReady = false;
    this.setTransport('gemini_live');

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/live-voice`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    if (this.wsConnectTimer !== null) {
      window.clearTimeout(this.wsConnectTimer);
    }
    this.wsConnectTimer = window.setTimeout(() => {
      if (this.active && !this.wsReady && this.transport === 'gemini_live') {
        this.switchToPipelineFallback('Live voice connection timed out. Switched to streaming pipeline.');
      }
    }, 5500);

    ws.onopen = () => {
      if (!this.active || this.ws !== ws) return;
      const vs = this.getVoiceSettings?.();
      ws.send(
        JSON.stringify({
          type: 'start',
          conversationId: this.conversationId || undefined,
          persona: vs?.kitsuPersona || 'kitsune_sweet',
          language: vs?.recognitionLang || 'bn-BD',
          clientTime: getClientTimeContext(),
        })
      );
    };

    ws.onmessage = (event) => {
      if (!this.active || this.ws !== ws) return;
      let msg: {
        type: string;
        state?: LiveVoiceState;
        data?: string;
        sampleRate?: number;
        text?: string;
        emotion?: KitsuEmotion;
        conversationId?: string;
        userText?: string;
        assistantText?: string;
        reason?: string;
        message?: string;
        quickAction?: QuickActionCommandResult;
        pcAction?: PcControlCommandResponse;
        event?: McpChatToolEvent;
      };
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }

      if (msg.type === 'ready') {
        if (this.wsConnectTimer !== null) {
          window.clearTimeout(this.wsConnectTimer);
          this.wsConnectTimer = null;
        }
        this.wsReady = true;
        this.wsReconnectAttempts = 0;
        if (msg.conversationId) {
          this.conversationId = msg.conversationId;
          this.callbacks.onConversationAssigned?.(msg.conversationId);
        }
        this.callbacks.onNotice?.(null);
        this.setState('listening');
        return;
      }

      if (msg.type === 'fallback_required') {
        if (this.wsConnectTimer !== null) {
          window.clearTimeout(this.wsConnectTimer);
          this.wsConnectTimer = null;
        }
        if (msg.conversationId) {
          this.conversationId = msg.conversationId;
          this.callbacks.onConversationAssigned?.(msg.conversationId);
        }
        this.switchToPipelineFallback(
          msg.reason || 'Using continuous Bengali voice pipeline.'
        );
        return;
      }

      if (msg.type === 'state' && msg.state) {
        if (msg.state === 'speaking') {
          this.setState('speaking');
        } else if (!this.outputSpeaking && this.activeOutputSources.size === 0) {
          this.setState(msg.state);
        }
        return;
      }

      if (msg.type === 'input_transcript' && typeof msg.text === 'string') {
        this.callbacks.onInputTranscript(msg.text);
        return;
      }

      if (msg.type === 'output_transcript' && typeof msg.text === 'string') {
        this.callbacks.onOutputTranscript(msg.text);
        if (msg.emotion) {
          this.callbacks.onEmotion(msg.emotion);
        }
        return;
      }

      if (msg.type === 'audio' && msg.data) {
        this.outputStreamCompleted = false;
        const bytes = base64ToUint8Array(msg.data);
        const samples = decodePcm16LeToFloat32(bytes);
        this.scheduleOutputPcm(samples, msg.sampleRate || OUTPUT_SAMPLE_RATE);
        return;
      }

      if (msg.type === 'quick_action' && msg.quickAction?.handled) {
        this.callbacks.onQuickAction?.(msg.quickAction);
        return;
      }

      if (msg.type === 'pc_action' && msg.pcAction) {
        this.callbacks.onPcAction?.(msg.pcAction);
        return;
      }

      if (msg.type === 'mcp_tool_event' && msg.event) {
        this.callbacks.onMcpToolEvent?.(msg.event);
        return;
      }

      if (msg.type === 'interrupted') {
        this.handleBargeInStop(false);
        return;
      }

      if (msg.type === 'turn_complete') {
        this.outputStreamCompleted = true;
        if (msg.quickAction?.handled) {
          this.callbacks.onQuickAction?.(msg.quickAction);
        }
        if (msg.pcAction) {
          this.callbacks.onPcAction?.(msg.pcAction);
        }
        this.callbacks.onTurnCommitted?.({
          conversationId: msg.conversationId || this.conversationId || '',
          userText: msg.userText,
          assistantText: msg.assistantText,
          emotion: msg.emotion || 'happy',
        });
        if (this.activeOutputSources.size === 0) {
          this.outputSpeaking = false;
          this.callbacks.onMouthLevel(0);
          this.setState('listening');
        }
        return;
      }

      if (msg.type === 'error' && msg.message) {
        this.callbacks.onNotice?.(msg.message);
      }
    };

    ws.onerror = () => {
      if (!this.active || this.ws !== ws) return;
      if (!this.wsReady) {
        this.switchToPipelineFallback('Live socket unreachable; switched to continuous voice pipeline.');
      }
    };

    ws.onclose = (ev) => {
      if (!this.active || this.ws !== ws) return;
      this.wsReady = false;
      if (this.transport !== 'gemini_live') return;
      if (ev.code === 1000) return;

      if (this.wsReconnectAttempts < 2) {
        this.wsReconnectAttempts += 1;
        this.callbacks.onNotice?.(`Reconnecting live voice (${this.wsReconnectAttempts}/2)...`);
        this.setState('connecting');
        window.setTimeout(() => {
          if (this.active && this.transport === 'gemini_live') {
            this.connectWebSocket();
          }
        }, 800);
      } else {
        this.switchToPipelineFallback('Live voice connection interrupted; switched to continuous pipeline.');
      }
    };
  }

  private switchToPipelineFallback(notice?: string): void {
    if (!this.active) return;
    if (this.ws) {
      try {
        this.ws.close(1000, 'Switching to fallback pipeline');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.wsReady = false;
    this.setTransport('pipeline_fallback');
    this.resetVadCapture();
    if (notice) {
      this.callbacks.onNotice?.(notice);
    }
    if (!this.muted) {
      this.startBrowserRecIfAvailable();
    }
    if (!this.outputSpeaking && !this.pipelineBusy) {
      this.setState('listening');
    }
  }

  private startBrowserRecIfAvailable(): void {
    if (this.browserRec || this.muted || !this.active || !this.ownsMediaStream) return;
    const lang = this.getVoiceSettings?.().recognitionLang || 'bn-BD';
    const rec = createOptionalFallbackSpeechRec(lang);
    if (!rec) return;

    rec.onresult = (ev) => {
      let text = '';
      for (let i = 0; i < ev.results.length; i++) {
        text += ev.results[i][0].transcript;
      }
      this.browserRecBuffer = text.trim();
    };
    rec.onerror = () => {
      this.browserRec = null;
    };
    rec.onend = () => {
      this.browserRec = null;
      if (this.active && !this.muted && this.transport === 'pipeline_fallback') {
        window.setTimeout(() => this.startBrowserRecIfAvailable(), 250);
      }
    };
    try {
      rec.start();
      this.browserRec = rec;
    } catch {
      this.browserRec = null;
    }
  }

  private stopBrowserRec(): void {
    if (this.browserRec) {
      try {
        this.browserRec.onend = null;
        this.browserRec.stop();
      } catch {
        // ignore
      }
      this.browserRec = null;
    }
    this.browserRecBuffer = '';
  }

  private handleMicAudioFrame(floatChunk: Float32Array, sampleRate: number): void {
    if (!this.active || this.muted) return;

    const { pcm16, rms } = downsampleToInt16Pcm(floatChunk, sampleRate, INPUT_TARGET_SAMPLE_RATE);
    const normalizedLevel = Math.min(1, rms * 8.5);
    this.callbacks.onMicLevel(normalizedLevel);

    const now = performance.now();
    const isAssistantOutputActive =
      this.outputSpeaking || this.activeOutputSources.size > 0 || this.pipelineBusy;

    // Adaptive ambient noise floor calibration while quiet
    if (!this.inSpeech && !isAssistantOutputActive && rms < 0.03) {
      this.noiseFloor = Math.max(0.004, Math.min(0.03, this.noiseFloor * 0.94 + rms * 0.06));
    }

    // Real-time Barge-In detection while Kitsu is speaking or thinking
    if (isAssistantOutputActive) {
      const bargeInThreshold = Math.max(0.04, this.noiseFloor * 4.0);
      if (rms >= bargeInThreshold) {
        if (this.bargeInOnsetAt === 0) {
          this.bargeInOnsetAt = now;
        } else if (now - this.bargeInOnsetAt >= BARGE_IN_HOLD_MS) {
          this.bargeInOnsetAt = 0;
          this.handleBargeInStop(true);
        }
      } else {
        this.bargeInOnsetAt = 0;
      }
    } else {
      this.bargeInOnsetAt = 0;
    }

    // Stream continuous 16kHz PCM audio to Gemini Live whenever WS is open
    if (this.transport === 'gemini_live' && this.wsReady && this.ws?.readyState === WebSocket.OPEN) {
      const b64 = int16ToBase64(pcm16);
      try {
        this.ws.send(JSON.stringify({ type: 'audio', data: b64 }));
      } catch {
        // ignore transient socket error
      }
      return;
    }

    // Pipeline Fallback VAD (speech start -> natural pause tolerance -> turn commit)
    if (this.transport === 'pipeline_fallback') {
      const speechThreshold = Math.max(0.017, this.noiseFloor * 2.5);

      if (!this.inSpeech) {
        this.preRollChunks.push(pcm16);
        if (this.preRollChunks.length > PRE_ROLL_MAX_CHUNKS) {
          this.preRollChunks.shift();
        }
      }

      if (rms >= speechThreshold) {
        if (!this.inSpeech) {
          this.inSpeech = true;
          this.speechStartAt = now;
          this.utterancePeakRms = rms;
          this.speechChunks = [...this.preRollChunks, pcm16];
          this.preRollChunks = [];
        } else {
          this.utterancePeakRms = Math.max(this.utterancePeakRms, rms);
          this.speechChunks.push(pcm16);
        }
        this.lastVoiceAt = now;

        if (now - this.speechStartAt >= MAX_UTTERANCE_MS) {
          this.commitFallbackUtterance();
        }
      } else if (this.inSpeech) {
        this.speechChunks.push(pcm16);
        if (now - this.lastVoiceAt >= SILENCE_HANGOVER_MS) {
          this.commitFallbackUtterance();
        }
      }
    }
  }

  private resetVadCapture(): void {
    this.inSpeech = false;
    this.speechStartAt = 0;
    this.lastVoiceAt = 0;
    this.utterancePeakRms = 0;
    this.preRollChunks = [];
    this.speechChunks = [];
    this.bargeInOnsetAt = 0;
  }

  private handleBargeInStop(notifyServer: boolean): void {
    if (!this.active) return;
    this.abortPipelineTurn();
    this.fadeAndStopOutput(true);

    if (notifyServer && this.transport === 'gemini_live' && this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'interrupt' }));
      } catch {
        // ignore
      }
    }

    if (this.interruptedTimer !== null) {
      window.clearTimeout(this.interruptedTimer);
    }
    this.setState('interrupted');
    this.interruptedTimer = window.setTimeout(() => {
      if (this.active && !this.outputSpeaking) {
        this.setState('listening');
      }
    }, 220);
  }

  private abortPipelineTurn(): void {
    if (this.pipelineTurnAbort) {
      this.pipelineTurnAbort.abort();
      this.pipelineTurnAbort = null;
    }
    this.pipelineBusy = false;
  }

  private ensureOutputGraph(emotion: KitsuEmotion): {
    ctx: AudioContext;
    inputNode: AudioNode;
    analyser: AnalyserNode;
  } | null {
    if (!this.outputCtx || this.outputCtx.state === 'closed') {
      this.outputCtx = getOrCreateAudioContext();
    }
    const ctx = this.outputCtx;
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    if (!this.outputMasterGain || !this.outputMasterInput || !this.outputAnalyser) {
      const vs = this.getVoiceSettings?.() || {
        ttsEnabled: true,
        sttEnabled: true,
        voiceConversationMode: true,
        voiceName: '',
        speechRate: 1.0,
        speechPitch: 1.05,
        volume: 0.9,
        recognitionLang: 'bn-BD',
        voiceEngine: 'kitsu_custom',
        kitsuPersona: 'kitsune_sweet',
        voiceEqPreset: 'anime_studio',
        studioMastering: true,
        expressiveDelivery: true,
      };
      const graph = createVocalMasteringGraph(ctx, vs, emotion);
      const duckGain = ctx.createGain();
      duckGain.gain.setValueAtTime(1, ctx.currentTime);
      duckGain.connect(graph.inputNode);
      this.outputMasterGain = duckGain;
      this.outputMasterInput = graph.inputNode;
      this.outputAnalyser = graph.analyser;
    }

    return {
      ctx,
      inputNode: this.outputMasterGain,
      analyser: this.outputAnalyser,
    };
  }

  private startLipSyncLoop(analyser: AnalyserNode): void {
    if (this.lipSyncRaf !== null) return;
    const data = new Uint8Array(analyser.fftSize);
    let smoothed = 0;
    const tick = () => {
      if (!this.active || (!this.outputSpeaking && this.activeOutputSources.size === 0)) {
        this.lipSyncRaf = null;
        this.callbacks.onMouthLevel(0);
        return;
      }
      analyser.getByteTimeDomainData(data);
      let sumSq = 0;
      for (let i = 0; i < data.length; i++) {
        const n = (data[i] - 128) / 128;
        sumSq += n * n;
      }
      const rms = Math.sqrt(sumSq / data.length);
      const instant = Math.min(1, rms * 5.2);
      smoothed = smoothed * 0.4 + instant * 0.6;
      this.callbacks.onMouthLevel(smoothed);
      this.lipSyncRaf = window.requestAnimationFrame(tick);
    };
    this.lipSyncRaf = window.requestAnimationFrame(tick);
  }

  private scheduleOutputPcm(
    samples: Float32Array,
    sampleRate = OUTPUT_SAMPLE_RATE,
    applyPersonaTuning = false,
    emotion: KitsuEmotion = 'happy'
  ): void {
    if (!this.active || samples.length === 0) return;
    const graph = this.ensureOutputGraph(emotion);
    if (!graph) return;
    const { ctx, inputNode, analyser } = graph;

    if (this.outputMasterGain) {
      const now = ctx.currentTime;
      this.outputMasterGain.gain.cancelScheduledValues(now);
      this.outputMasterGain.gain.setValueAtTime(1, now);
    }

    const buffer = ctx.createBuffer(1, samples.length, sampleRate);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    let totalRate = 1;
    if (applyPersonaTuning) {
      const vs = this.getVoiceSettings?.();
      const expressive = vs?.expressiveDelivery !== false;
      const baseDetune = Math.min(240, Math.max(-120, vs?.cutePitchBoost ?? 75));
      const detune = Math.min(
        260,
        Math.max(-140, baseDetune + getEmotionPitchOffsetCents(emotion, expressive))
      );
      const userRate = Math.min(1.45, Math.max(0.75, vs?.speechRate || 1.0));
      const tempoComp = Math.pow(2, -(detune * 0.45) / 1200);
      const effectiveRate = Math.min(1.5, Math.max(0.7, userRate * tempoComp));
      source.detune.value = detune;
      source.playbackRate.value = effectiveRate;
      totalRate = effectiveRate * Math.pow(2, detune / 1200);
    }

    source.connect(inputNode);

    const startAt = Math.max(ctx.currentTime + 0.01, this.nextPlayTime);
    const wallDuration = samples.length / sampleRate / totalRate;
    this.nextPlayTime = startAt + wallDuration;

    this.activeOutputSources.add(source);
    if (!this.outputSpeaking) {
      this.outputSpeaking = true;
      this.setState('speaking');
      this.startLipSyncLoop(analyser);
    }

    source.onended = () => {
      this.activeOutputSources.delete(source);
      if (this.activeOutputSources.size === 0 && this.outputStreamCompleted) {
        this.outputSpeaking = false;
        this.callbacks.onMouthLevel(0);
        if (this.active && !this.pipelineBusy && this.state === 'speaking') {
          this.setState('listening');
        }
      }
    };

    source.start(startAt);
  }

  private fadeAndStopOutput(fadeOut: boolean): void {
    const sources = Array.from(this.activeOutputSources);
    this.activeOutputSources.clear();
    this.outputSpeaking = false;
    this.outputStreamCompleted = true;
    this.nextPlayTime = 0;

    if (this.lipSyncRaf !== null) {
      window.cancelAnimationFrame(this.lipSyncRaf);
      this.lipSyncRaf = null;
    }
    this.callbacks.onMouthLevel(0);

    const ctx = this.outputCtx;
    if (fadeOut && ctx && this.outputMasterGain && sources.length > 0) {
      const now = ctx.currentTime;
      try {
        this.outputMasterGain.gain.cancelScheduledValues(now);
        this.outputMasterGain.gain.setValueAtTime(this.outputMasterGain.gain.value || 1, now);
        this.outputMasterGain.gain.linearRampToValueAtTime(0.001, now + 0.03);
      } catch {
        // ignore gain ramp error
      }
      window.setTimeout(() => {
        for (const s of sources) {
          try {
            s.onended = null;
            s.stop();
            s.disconnect();
          } catch {
            // already stopped
          }
        }
        if (this.outputMasterGain && this.outputCtx) {
          this.outputMasterGain.gain.setValueAtTime(1, this.outputCtx.currentTime);
        }
      }, 35);
    } else {
      for (const s of sources) {
        try {
          s.onended = null;
          s.stop();
          s.disconnect();
        } catch {
          // already stopped
        }
      }
    }

    // Reset cached mastering graph cleanly so next turn uses fresh EQ/volume settings
    this.outputMasterGain = null;
    this.outputMasterInput = null;
    this.outputAnalyser = null;
  }

  private commitFallbackUtterance(): void {
    const duration = performance.now() - this.speechStartAt;
    const chunks = this.speechChunks;
    const peak = this.utterancePeakRms;
    const fallbackBrowserTranscript = this.browserRecBuffer;
    this.browserRecBuffer = '';
    this.resetVadCapture();

    if (!this.active || duration < MIN_UTTERANCE_MS || peak < 0.018 || chunks.length === 0) {
      return;
    }

    const merged = concatInt16Arrays(chunks);
    const pcmBase64 = int16ToBase64(merged);
    void this.runPipelineTurn(pcmBase64, fallbackBrowserTranscript);
  }

  private async runPipelineTurn(pcmBase64: string, fallbackText: string): Promise<void> {
    if (!this.active) return;

    this.abortPipelineTurn();
    const controller = new AbortController();
    this.pipelineTurnAbort = controller;
    this.pipelineBusy = true;
    this.setState('thinking');
    this.callbacks.onEmotion('thinking');

    try {
      const vs = this.getVoiceSettings?.();
      const lang = vs?.recognitionLang || 'bn-BD';

      let transcript = '';
      if (this.localPipelineOnly && fallbackText.trim()) {
        transcript = fallbackText.trim();
      } else {
        try {
          const res = await api.transcribeAudio({
            audioBase64: pcmBase64,
            mimeType: 'audio/pcm;rate=16000',
            language: lang,
          });
          transcript = res.transcript.trim();
        } catch {
          transcript = fallbackText.trim();
        }
      }

      if (controller.signal.aborted || !this.active) return;

      if (!transcript) {
        this.pipelineBusy = false;
        this.setState('listening');
        return;
      }

      this.callbacks.onInputTranscript(transcript);

      let replyText = '';
      let replyEmotion: KitsuEmotion = 'happy';

      // Intercept local game / quick voice commands BEFORE calling any AI API
      const intercepted = this.callbacks.interceptTranscript
        ? await this.callbacks.interceptTranscript(transcript)
        : null;

      if (intercepted?.handled) {
        replyText = intercepted.replyText || '';
        replyEmotion = intercepted.emotion || 'happy';
        if (replyText) {
          this.callbacks.onOutputTranscript(replyText);
        }
        this.callbacks.onEmotion(replyEmotion);
        if (!replyText.trim()) {
          this.pipelineBusy = false;
          this.setState('listening');
          return;
        }
      } else if (this.localPipelineOnly) {
        // Never hit AI APIs during local game voice mode
        replyText = 'বুঝতে পারিনি—পাথর, কাগজ, কাঁচি, নম্বর বা হিন্ট দাও বলো!';
        replyEmotion = 'thinking';
        this.callbacks.onOutputTranscript(replyText);
        this.callbacks.onEmotion(replyEmotion);
      } else {
        if (!this.conversationId && this.ensureConversationFn) {
          this.conversationId = await this.ensureConversationFn();
          if (this.conversationId) {
            this.callbacks.onConversationAssigned?.(this.conversationId);
          }
        }
        if (controller.signal.aborted || !this.active || !this.conversationId) return;

        await streamChatEndpoint(
          '/api/chat/stream',
          {
            conversationId: this.conversationId,
            message: transcript,
            voiceMode: true,
            clientTime: getClientTimeContext(),
          },
          controller.signal,
          {
            onEmotion: (em) => {
              replyEmotion = em;
              this.callbacks.onEmotion(em);
            },
            onDelta: (visible) => {
              replyText = visible;
              this.callbacks.onOutputTranscript(visible);
            },
            onDone: (payload) => {
              replyText = payload.message.content;
              replyEmotion = payload.emotion;
              const actionsToApply =
                Array.isArray(payload.quick_actions) && payload.quick_actions.length > 0
                  ? payload.quick_actions
                  : payload.quick_action
                    ? [payload.quick_action]
                    : [];
              for (const qa of actionsToApply) {
                if (qa?.handled) {
                  this.callbacks.onQuickAction?.(qa);
                }
              }
              if (payload.pc_action) {
                this.callbacks.onPcAction?.(payload.pc_action);
              }
              this.callbacks.onOutputTranscript(replyText);
              this.callbacks.onEmotion(replyEmotion);
              this.callbacks.onTurnCommitted?.({
                conversationId: this.conversationId || '',
                userText: transcript,
                assistantText: replyText,
                emotion: replyEmotion,
              });
            },
            onError: (err) => {
              throw new Error(err);
            },
          }
        );
      }

      if (controller.signal.aborted || !this.active || !replyText.trim()) return;

      // Stream spoken Kitsu voice PCM (prefers kitsu_custom unlimited engine in fallback)
      const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
      let streamedOk = false;

      if (!isOfflineNow) {
        try {
          const ttsRes = await fetch('/api/voice/tts-stream', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              text: replyText,
              engine: 'kitsu_custom',
              persona: vs?.kitsuPersona || 'kitsune_sweet',
              emotion: replyEmotion,
              expressiveDelivery: vs?.expressiveDelivery !== false,
            }),
          });

          if (ttsRes.ok && ttsRes.body) {
            streamedOk = true;
            this.outputStreamCompleted = false;
            const reader = ttsRes.body.getReader();
            let leftoverByte: number | null = null;

            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (controller.signal.aborted || !this.active) return;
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
                this.scheduleOutputPcm(floats, OUTPUT_SAMPLE_RATE, true, replyEmotion);
              }
            }
          }
        } catch {
          streamedOk = false;
        }
      }

      if (!streamedOk && !controller.signal.aborted && this.active) {
        await speakText(
          replyText,
          {
            ttsEnabled: true,
            sttEnabled: true,
            voiceConversationMode: true,
            voiceName: vs?.voiceName || '',
            speechRate: vs?.speechRate || 1.0,
            speechPitch: vs?.speechPitch || 1.08,
            volume: vs?.volume ?? 0.9,
            recognitionLang: vs?.recognitionLang || 'bn-BD',
            voiceEngine: 'browser_tts',
          },
          {
            emotion: replyEmotion,
            onStart: () => {
              this.outputSpeaking = true;
              this.setState('speaking');
            },
            onLevel: (lvl: number) => this.callbacks.onMouthLevel(lvl),
            onEnd: () => {
              this.outputSpeaking = false;
              this.callbacks.onMouthLevel(0);
              if (this.active && !this.pipelineBusy) {
                this.setState('listening');
              }
            },
          }
        );
      }

      this.outputStreamCompleted = true;
      this.pipelineBusy = false;
      if (this.activeOutputSources.size === 0 && !this.outputSpeaking) {
        this.callbacks.onMouthLevel(0);
        if (this.active) this.setState('listening');
      }
    } catch (err) {
      this.pipelineBusy = false;
      if (controller.signal.aborted || !this.active) return;
      const message = err instanceof Error ? err.message : 'Voice pipeline error.';
      this.callbacks.onNotice?.(message);
      this.setState('listening');
    }
  }
}
