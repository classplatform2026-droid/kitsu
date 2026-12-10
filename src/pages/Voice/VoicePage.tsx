import { useEffect, useRef, useState } from 'react';
import {
  Loader2,
  Mic,
  MicOff,
  Play,
  QrCode,
  Sliders,
  Smartphone,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { KitsuCharacter } from '../../components/character/KitsuCharacter';
import { LiveVoicePanel } from '../../components/voice/LiveVoicePanel';
import { api } from '../../services/apiClient';
import {
  getSpeechCapabilities,
  listAvailableVoices,
  startSpeechRecognition,
  unlockAudioContext,
} from '../../services/voice/voiceEngine';
import {
  KITSU_EIGHT_EMOTIONS,
  KITSU_VOICE_PERSONAS,
  VOICE_EQ_PRESETS,
} from '../../services/voice/voicePersonas';
import { useKitsu } from '../../store/KitsuContext';
import type {
  KitsuEmotion,
  KitsuVoicePersona,
  VoiceEngineMode,
  VoiceEqPreset,
} from '../../types/kitsu';

const QUICK_PHRASES: Array<{ label: string; text: string; emotion: KitsuEmotion }> = [
  {
    label: 'পরিচয় (Bangla)',
    text: 'কেমন আছো? আমি কিৎসু, তোমার সাথেই আছি। আজকে আমরা কী নিয়ে কথা বলবো?',
    emotion: 'happy',
  },
  {
    label: 'যত্ন ও সান্ত্বনা',
    text: 'তুমি একটু বিশ্রাম নাও, কোনো চিন্তা করো না। আমি সবসময় তোমার পাশে আছি।',
    emotion: 'caring',
  },
  {
    label: 'অভিমানী',
    text: 'হুহ, এতক্ষণ আমাকে ভুলে ছিলে? আমি কিন্তু একটু অভিমান করেছি।',
    emotion: 'angry',
  },
  {
    label: 'কৌতূহলী',
    text: 'আচ্ছা, বলো তো এটা কীভাবে হলো? আমার কিন্তু খুব জানতে ইচ্ছে করছে!',
    emotion: 'thinking',
  },
  {
    label: 'টেক ও বাংলা',
    text: 'সব কোড আর মেমোরি ঠিকমতো তৈরি আছে, এখন আমরা কাজ শুরু করতে পারি।',
    emotion: 'excited',
  },
];

const METER_WEIGHTS = [0.55, 0.85, 1.0, 0.95, 0.75, 0.5];

export function VoicePage() {
  const {
    emotion,
    settings,
    updateAppSettings,
    characterPrefs,
    isSpeaking,
    isSynthesizingVoice,
    mouthLevel,
    voiceError,
    clearVoiceError,
    speakMessage,
    stopVoicePlayback,
    liveVoiceState,
    isLiveVoiceActive,
    isMicMuted,
    phoneMicStatus,
    phoneMicMuted,
    phoneMicLevel,
    isPhoneMicConnected,
    setPhoneMicModalOpen,
    startPhoneMicPairing,
    disconnectPhoneMic,
    togglePhoneMicMute,
  } = useKitsu();

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [previewEmotion, setPreviewEmotion] = useState<KitsuEmotion>('happy');
  const [sampleText, setSampleText] = useState(KITSU_EIGHT_EMOTIONS[0].sampleBangla);
  const [micTranscript, setMicTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [customStatus, setCustomStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [cachedCount, setCachedCount] = useState(0);
  const [warmingUp, setWarmingUp] = useState(false);

  const stopMicRef = useRef<(() => void) | null>(null);
  const caps = getSpeechCapabilities();

  const voiceEngine: VoiceEngineMode = settings.voice.voiceEngine || 'kitsu_custom';
  const isStudioNeuralMode = voiceEngine === 'kitsu_custom' || voiceEngine === 'kitsu_neural';
  const activePersona: KitsuVoicePersona = settings.voice.kitsuPersona || 'kitsune_sweet';
  const activeEqPreset: VoiceEqPreset = settings.voice.voiceEqPreset || 'anime_studio';
  const cutePitchBoost = settings.voice.cutePitchBoost ?? 75;
  const studioMastering = settings.voice.studioMastering !== false;
  const expressiveDelivery = settings.voice.expressiveDelivery !== false;
  const activeEmotionMeta =
    KITSU_EIGHT_EMOTIONS.find((item) => item.id === previewEmotion) ?? KITSU_EIGHT_EMOTIONS[0];

  useEffect(() => {
    let active = true;
    let timer: number | null = null;
    const pollStatus = async () => {
      try {
        const res = await api.getVoiceStatus();
        if (!active) return;
        setCustomStatus(res.status);
        setCachedCount(res.cachedCount ?? 0);
        if (res.status === 'idle' || res.status === 'loading') {
          timer = window.setTimeout(() => void pollStatus(), 2000);
        }
      } catch {
        // ignore transient status poll error
      }
    };
    void pollStatus();
    return () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  const handleWarmUp = async () => {
    setWarmingUp(true);
    try {
      const res = await api.warmupVoice();
      setCustomStatus(res.status);
      setCachedCount(res.cachedCount ?? 0);
    } catch {
      setCustomStatus('error');
    } finally {
      setWarmingUp(false);
    }
  };

  useEffect(() => {
    const load = () => setVoices(listAvailableVoices());
    load();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = load;
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.onvoiceschanged = null;
      }
    };
  }, []);

  const updateVoice = (patch: Partial<typeof settings.voice>) => {
    clearVoiceError();
    void updateAppSettings({
      voice: {
        ...settings.voice,
        ...patch,
      },
    });
  };

  const handleSelectPersona = (personaId: KitsuVoicePersona) => {
    const profile = KITSU_VOICE_PERSONAS.find((p) => p.id === personaId);
    const targetEngine: VoiceEngineMode =
      voiceEngine === 'kitsu_neural' ? 'kitsu_neural' : 'kitsu_custom';
    updateVoice({
      voiceEngine: targetEngine,
      kitsuPersona: personaId,
      cutePitchBoost: profile?.defaultPitchCents ?? 75,
    });
  };

  const handlePreviewPersona = (personaId: KitsuVoicePersona) => {
    unlockAudioContext();
    const profile = KITSU_VOICE_PERSONAS.find((p) => p.id === personaId);
    if (!profile) return;
    const targetEngine: VoiceEngineMode =
      voiceEngine === 'kitsu_neural' ? 'kitsu_neural' : 'kitsu_custom';
    updateVoice({
      voiceEngine: targetEngine,
      kitsuPersona: personaId,
      cutePitchBoost: profile.defaultPitchCents,
    });
    void speakMessage(profile.sampleLine, previewEmotion, {
      voiceEngine: targetEngine,
      kitsuPersona: personaId,
      cutePitchBoost: profile.defaultPitchCents,
      ttsEnabled: true,
    });
  };

  const handleTestTTS = () => {
    unlockAudioContext();
    void speakMessage(sampleText, previewEmotion);
  };

  const handleTestMic = () => {
    if (isRecording) {
      stopMicRef.current?.();
      stopMicRef.current = null;
      setIsRecording(false);
      return;
    }
    setMicError(null);
    setIsRecording(true);
    const stop = startSpeechRecognition({
      lang: settings.voice.recognitionLang || 'bn-BD',
      onInterimOrFinal: (text) => {
        setMicTranscript(text);
      },
      onError: (err) => {
        setMicError(err);
        setIsRecording(false);
      },
      onEnd: () => {
        setIsRecording(false);
      },
    });
    if (!stop) {
      setIsRecording(false);
    } else {
      stopMicRef.current = stop;
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Kitsu Voice Studio Header + Live Lip-Sync Stage */}
      <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
        <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#368BFF] shrink-0" />
              <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
                Kitsu Signature Voice Studio · বাংলাদেশি বাংলা
              </h2>
            </div>
            <p className="text-xs text-[#8F9BAD] max-w-xl leading-relaxed">
              Consistent sweet, feminine Bangladeshi Bengali companion voice across 8 emotional
              variations — smooth conversational delivery with unlimited local synthesis and zero quota limits.
            </p>

            <dl className="pt-2 divide-y divide-[#2C3340] border-t border-[#2C3340] text-xs">
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-[#8F9BAD]">Custom Unlimited Engine</dt>
                <dd className="flex items-center gap-2.5 text-right">
                  <span
                    className={`font-semibold ${
                      customStatus === 'error'
                        ? 'text-[#F06D78]'
                        : customStatus === 'ready'
                          ? 'text-[#42C98A]'
                          : 'text-[#5BA2FF]'
                    }`}
                  >
                    {customStatus === 'ready'
                      ? `Bangladeshi Bengali DSP Ready · ${cachedCount} cached`
                      : customStatus === 'loading'
                        ? 'Warming up local voice...'
                        : customStatus === 'error'
                          ? 'Fallback Active'
                          : 'On-Demand Ready'}
                  </span>
                  {customStatus !== 'ready' && (
                    <button
                      type="button"
                      disabled={warmingUp || customStatus === 'loading'}
                      onClick={() => void handleWarmUp()}
                      className="rounded-md border border-[#2C3340] bg-[#161A22] px-2 py-0.5 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-50 cursor-pointer"
                    >
                      {warmingUp || customStatus === 'loading' ? 'Loading...' : 'Pre-Warm'}
                    </button>
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-[#8F9BAD]">Audio Mastering</dt>
                <dd className="font-semibold text-[#42C98A] text-right">
                  {studioMastering
                    ? `${VOICE_EQ_PRESETS.find((p) => p.id === activeEqPreset)?.label || 'Anime Studio'} + DSP`
                    : 'Direct Playback'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 pt-2">
                <dt className="text-[#8F9BAD]">Speech Recognition</dt>
                <dd
                  className={`font-semibold text-right ${
                    caps.sttSupported ? 'text-[#42C98A]' : 'text-[#F06D78]'
                  }`}
                >
                  {caps.sttSupported ? 'Browser / Chromium API Ready' : 'Not supported in runtime'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex flex-col items-center md:border-l md:border-[#2C3340] md:pl-6 py-1 shrink-0">
            <KitsuCharacter
              emotion={isLiveVoiceActive ? emotion : previewEmotion}
              preferences={characterPrefs}
              isSpeaking={isSpeaking}
              isListening={isLiveVoiceActive && liveVoiceState === 'listening' && !isMicMuted}
              isInterrupted={liveVoiceState === 'interrupted'}
              mouthLevel={mouthLevel}
              sizePx={136}
            />
            <div className="mt-1 flex items-center gap-2">
              <div className="flex h-4 items-end gap-1" aria-hidden="true">
                {METER_WEIGHTS.map((weight, idx) => {
                  const pct = isSpeaking
                    ? Math.max(18, Math.min(100, Math.round(mouthLevel * weight * 115)))
                    : 18;
                  return (
                    <span
                      key={idx}
                      className={`w-1 rounded-full transition-[height] duration-75 ${
                        isSpeaking ? 'bg-[#368BFF]' : 'bg-[#2C3340]'
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  );
                })}
              </div>
              <span className="text-[11px] text-[#8F9BAD]">
                {isLiveVoiceActive
                  ? liveVoiceState === 'speaking'
                    ? 'Speaking live'
                    : liveVoiceState === 'thinking'
                      ? 'Thinking...'
                      : liveVoiceState === 'interrupted'
                        ? 'Interrupted'
                        : isMicMuted
                          ? 'Mic muted'
                          : 'Listening...'
                  : isSynthesizingVoice
                    ? 'Synthesizing...'
                    : isSpeaking
                      ? 'Speaking live'
                      : 'Ready to speak'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Real-Time Continuous Live Voice Conversation */}
      <LiveVoicePanel />

      {/* Engine Mode & Kitsu Personas */}
      <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2C3340] pb-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
              Voice Model &amp; Personas
            </h3>
            <p className="text-xs text-[#8F9BAD]">
              Choose Kitsu&apos;s custom neural voice persona or switch to offline system speech.
            </p>
          </div>
          <button
            type="button"
            onClick={() => updateVoice({ ttsEnabled: !settings.voice.ttsEnabled })}
            className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              settings.voice.ttsEnabled
                ? 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
            }`}
          >
            {settings.voice.ttsEnabled ? 'Voice Enabled' : 'Voice Muted'}
          </button>
        </div>

        {/* Engine Switcher */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <button
            type="button"
            onClick={() => updateVoice({ voiceEngine: 'kitsu_custom' })}
            className={`rounded-lg border p-3.5 text-left transition-colors cursor-pointer ${
              voiceEngine === 'kitsu_custom'
                ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
            }`}
          >
            <div className="text-xs font-semibold">Kitsu Custom Engine (Unlimited)</div>
            <div className="mt-1 text-[11px] opacity-80">
              Local neural voice with zero API limits, zero quota errors &amp; live lip-sync.
            </div>
          </button>

          <button
            type="button"
            onClick={() => updateVoice({ voiceEngine: 'kitsu_neural' })}
            className={`rounded-lg border p-3.5 text-left transition-colors cursor-pointer ${
              voiceEngine === 'kitsu_neural'
                ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
            }`}
          >
            <div className="text-xs font-semibold">Gemini Cloud (Auto-Fallback)</div>
            <div className="mt-1 text-[11px] opacity-80">
              Uses Gemini TTS when available and auto-switches to Custom Engine on quota limit.
            </div>
          </button>

          <button
            type="button"
            onClick={() => updateVoice({ voiceEngine: 'browser_tts' })}
            className={`rounded-lg border p-3.5 text-left transition-colors cursor-pointer ${
              voiceEngine === 'browser_tts'
                ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
            }`}
          >
            <div className="text-xs font-semibold">System Browser Voice (Offline)</div>
            <div className="mt-1 text-[11px] opacity-80">
              Uses local Windows / Chromium speech synthesis voices without server processing.
            </div>
          </button>
        </div>

        {/* Kitsu Persona Cards */}
        {isStudioNeuralMode ? (
          <div className="space-y-4">
            <div className="space-y-2.5">
              <div className="text-xs font-medium text-[#8F9BAD]">
                Signature Voice Identity &amp; Subtle Mood Tones
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {KITSU_VOICE_PERSONAS.map((persona) => {
                  const selected = activePersona === persona.id;
                  return (
                    <div
                      key={persona.id}
                      className={`flex items-center justify-between gap-3 rounded-lg border p-3.5 transition-colors ${
                        selected
                          ? 'border-[#368BFF] bg-[#223552]/80'
                          : 'border-[#2C3340] bg-[#161A22]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectPersona(persona.id)}
                        className="flex-1 text-left cursor-pointer min-w-0"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-[#E8F0FF]">{persona.name}</span>
                          <span className="text-[10px] text-[#5BA2FF]">{persona.gradeLabel}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#8F9BAD] truncate">
                          {persona.tagline}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePreviewPersona(persona.id)}
                        disabled={isSynthesizingVoice || !settings.voice.ttsEnabled}
                        className="inline-flex items-center gap-1 rounded-md border border-[#2C3340] bg-[#1D222B] px-2.5 py-1.5 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Play className="h-3 w-3 text-[#5BA2FF]" />
                        <span>Hear</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Quality Enhancement Toggles */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => updateVoice({ studioMastering: !studioMastering })}
                className="flex items-center justify-between gap-3 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-3 text-xs cursor-pointer hover:bg-[#252B37]/60"
              >
                <div className="flex items-center gap-2 text-left min-w-0">
                  <Sliders className="h-3.5 w-3.5 text-[#368BFF] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-[#E8F0FF]">Studio Vocal Mastering</div>
                    <div className="text-[10px] text-[#8F9BAD] truncate">
                      Soft vocal warmth, de-harsh notch &amp; gentle studio ambience
                    </div>
                  </div>
                </div>
                <span className={`shrink-0 ${studioMastering ? 'text-[#42C98A] font-medium' : 'text-[#8F9BAD]'}`}>
                  {studioMastering ? 'On' : 'Off'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => updateVoice({ expressiveDelivery: !expressiveDelivery })}
                className="flex items-center justify-between gap-3 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-3 text-xs cursor-pointer hover:bg-[#252B37]/60"
              >
                <div className="flex items-center gap-2 text-left min-w-0">
                  <Sparkles className="h-3.5 w-3.5 text-[#368BFF] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-[#E8F0FF]">8-Emotion Bengali Prosody</div>
                    <div className="text-[10px] text-[#8F9BAD] truncate">
                      Smooth emotional tone shifts &amp; Bangladeshi Bengali phonetics
                    </div>
                  </div>
                </div>
                <span className={`shrink-0 ${expressiveDelivery ? 'text-[#42C98A] font-medium' : 'text-[#8F9BAD]'}`}>
                  {expressiveDelivery ? 'On' : 'Off'}
                </span>
              </button>
            </div>

            {/* Studio Sound Profile (EQ Preset) */}
            {studioMastering && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-[#8F9BAD]">Studio Sound Profile</div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {VOICE_EQ_PRESETS.map((preset) => {
                    const active = activeEqPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => updateVoice({ voiceEqPreset: preset.id })}
                        className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-[#368BFF] bg-[#223552]/80 text-[#E8F0FF]'
                            : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                        }`}
                      >
                        <div className="text-xs font-semibold">{preset.label}</div>
                        <div className="mt-0.5 text-[10px] opacity-80 leading-snug">{preset.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div>
            <label className="block text-xs font-medium text-[#8F9BAD] mb-1.5">System Voice</label>
            <select
              value={settings.voice.voiceName}
              onChange={(e) => updateVoice({ voiceName: e.target.value })}
              className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
            >
              <option value="">System Default Voice</option>
              {voices.map((v) => (
                <option key={`${v.name}-${v.lang}`} value={v.name}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Voice Conversation Loop & Tuning Sliders */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 pt-1">
          <div>
            <label className="block text-xs font-medium text-[#8F9BAD] mb-1.5">
              Auto-Speak AI Replies
            </label>
            <button
              type="button"
              onClick={() => {
                const next = !(settings.voice.autoSpeakReplies !== false);
                updateVoice({
                  autoSpeakReplies: next,
                  voiceConversationMode: next,
                });
              }}
              className={`w-full rounded-lg border px-3 py-2 text-left text-xs cursor-pointer truncate ${
                settings.voice.autoSpeakReplies !== false
                  ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                  : 'border-[#2C3340] bg-[#111318] text-[#8F9BAD]'
              }`}
            >
              {settings.voice.autoSpeakReplies !== false
                ? 'Auto-speak replies (On)'
                : 'Manual speak (Off)'}
            </button>
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-[#8F9BAD]">Speech Speed</span>
              <span className="font-mono text-[#E8F0FF] tabular-nums">
                {settings.voice.speechRate.toFixed(2)}x
              </span>
            </div>
            <input
              type="range"
              min="0.75"
              max="1.45"
              step="0.05"
              value={settings.voice.speechRate}
              onChange={(e) => updateVoice({ speechRate: Number(e.target.value) })}
              className="w-full accent-[#368BFF]"
            />
          </div>

          {isStudioNeuralMode ? (
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-[#8F9BAD]">Gentle Timbre Lift</span>
                <span className="font-mono text-[#E8F0FF] tabular-nums">
                  {cutePitchBoost >= 0 ? `+${cutePitchBoost}` : cutePitchBoost} ct
                </span>
              </div>
              <input
                type="range"
                min="-120"
                max="240"
                step="5"
                value={cutePitchBoost}
                onChange={(e) => updateVoice({ cutePitchBoost: Number(e.target.value) })}
                className="w-full accent-[#368BFF]"
              />
            </div>
          ) : (
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-[#8F9BAD]">System Pitch</span>
                <span className="font-mono text-[#E8F0FF] tabular-nums">
                  {settings.voice.speechPitch.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min="0.6"
                max="1.6"
                step="0.05"
                value={settings.voice.speechPitch}
                onChange={(e) => updateVoice({ speechPitch: Number(e.target.value) })}
                className="w-full accent-[#368BFF]"
              />
            </div>
          )}

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-[#8F9BAD]">Volume</span>
              <span className="font-mono text-[#E8F0FF] tabular-nums">
                {Math.round(settings.voice.volume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={settings.voice.volume}
              onChange={(e) => updateVoice({ volume: Number(e.target.value) })}
              className="w-full accent-[#368BFF]"
            />
          </div>
        </div>

        {/* 8 Emotional Voice Variations + Quick Phrases + Preview Input */}
        <div className="space-y-3 border-t border-[#2C3340] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <label className="text-xs font-medium text-[#8F9BAD]">
                8 Emotional Voice Variations (বাংলাদেশি বাংলা)
              </label>
              <div className="mt-0.5 text-[11px] text-[#6F7B8F]">
                {activeEmotionMeta.label} ({activeEmotionMeta.bengaliLabel}): {activeEmotionMeta.description}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {KITSU_EIGHT_EMOTIONS.map((item) => {
              const selected = previewEmotion === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setPreviewEmotion(item.id);
                    setSampleText(item.sampleBangla);
                  }}
                  className={`rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                      : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-xs font-semibold">
                    <span>{item.label}</span>
                    <span className="text-[11px] font-normal text-[#5BA2FF]">{item.bengaliLabel}</span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_PHRASES.map((phrase) => (
              <button
                key={phrase.label}
                type="button"
                onClick={() => {
                  setSampleText(phrase.text);
                  setPreviewEmotion(phrase.emotion);
                }}
                className="rounded-md border border-[#2C3340] bg-[#111318] px-2.5 py-1 text-[11px] text-[#8F9BAD] hover:border-[#368BFF] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap shrink-0"
              >
                {phrase.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              className="flex-1 min-w-[220px] rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleTestTTS}
              disabled={!settings.voice.ttsEnabled || isSynthesizingVoice}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isSynthesizingVoice ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
              <span>{isSynthesizingVoice ? 'Synthesizing...' : 'Speak as Kitsu'}</span>
            </button>
            <button
              type="button"
              onClick={stopVoicePlayback}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap shrink-0"
            >
              <VolumeX className="h-4 w-4" />
              <span>Stop</span>
            </button>
          </div>

          {voiceError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 py-2 text-xs text-[#F06D78]">
              <span>{voiceError}</span>
              <button
                type="button"
                onClick={() => updateVoice({ voiceEngine: 'browser_tts', ttsEnabled: true })}
                className="rounded-md border border-[#F06D78]/40 bg-[#161A22] px-2.5 py-1 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap shrink-0"
              >
                Switch to Offline Voice
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Speech Recognition & Microphone Testing */}
      <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2C3340] pb-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
              Speech Recognition &amp; Microphone Test
            </h3>
            <p className="text-xs text-[#8F9BAD]">
              Select recognition language and test live microphone transcription.
            </p>
          </div>

          <select
            value={settings.voice.recognitionLang}
            onChange={(e) => updateVoice({ recognitionLang: e.target.value })}
            className="rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-1.5 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
          >
            <option value="bn-BD">Bangla (Bangladesh)</option>
            <option value="en-US">English (US)</option>
            <option value="en-GB">English (UK)</option>
            <option value="bn-IN">Bangla (India)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleTestMic}
              disabled={!caps.sttSupported}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 ${
                isRecording
                  ? 'bg-[#F06D78] text-[#111318]'
                  : 'bg-[#368BFF] text-[#E8F0FF] hover:bg-[#5BA2FF]'
              }`}
            >
              {isRecording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              <span>{isRecording ? 'Stop Microphone' : 'Test Microphone'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPhoneMicModalOpen(true);
                if (phoneMicStatus === 'idle') {
                  void startPhoneMicPairing();
                }
              }}
              className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                isPhoneMicConnected
                  ? 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                  : 'border-[#2C3340] bg-[#161A22] text-[#E8F0FF] hover:border-[#368BFF]'
              }`}
            >
              {isPhoneMicConnected ? (
                <Smartphone className="h-4 w-4" />
              ) : (
                <QrCode className="h-4 w-4 text-[#5BA2FF]" />
              )}
              <span>
                {isPhoneMicConnected ? 'Phone Microphone Connected' : 'Connect Phone Microphone'}
              </span>
            </button>
          </div>
          {micError && <span className="text-xs text-[#F06D78]">{micError}</span>}
        </div>

        {/* Phone Microphone Live Status Bar */}
        {phoneMicStatus !== 'idle' && (
          <div className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <Smartphone
                className={`h-4 w-4 shrink-0 ${
                  isPhoneMicConnected ? 'text-[#42C98A]' : 'text-[#5BA2FF]'
                }`}
              />
              <span className="font-medium text-[#E8F0FF] truncate">
                {isPhoneMicConnected
                  ? phoneMicMuted
                    ? 'Phone Mic Connected (Muted)'
                    : 'Phone Mic Streaming Live via WebRTC'
                  : phoneMicStatus === 'waiting_scan'
                    ? 'QR Pairing Active · Waiting for Phone'
                    : phoneMicStatus === 'connecting'
                      ? 'Connecting Phone Mic...'
                      : 'Phone Mic Reconnecting...'}
              </span>
              {isPhoneMicConnected && (
                <div className="hidden sm:flex h-2 w-20 overflow-hidden rounded-full bg-[#111318] border border-[#2C3340]">
                  <div
                    className="h-full bg-[#42C98A] transition-[width] duration-75"
                    style={{
                      width: `${phoneMicMuted ? 0 : Math.min(100, Math.round(phoneMicLevel * 100))}%`,
                    }}
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPhoneMicModalOpen(true)}
                className="rounded-md border border-[#2C3340] bg-[#1D222B] px-2.5 py-1 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
              >
                {isPhoneMicConnected ? 'Details' : 'Show QR'}
              </button>
              {isPhoneMicConnected && (
                <button
                  type="button"
                  onClick={togglePhoneMicMute}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                    phoneMicMuted
                      ? 'border-[#EAB308]/60 bg-[#EAB308]/10 text-[#EAB308]'
                      : 'border-[#2C3340] bg-[#1D222B] text-[#E8F0FF] hover:border-[#368BFF]'
                  }`}
                >
                  {phoneMicMuted ? 'Unmute' : 'Mute'}
                </button>
              )}
              <button
                type="button"
                onClick={disconnectPhoneMic}
                className="rounded-md border border-[#F06D78]/40 bg-[#F06D78]/10 px-2.5 py-1 text-[11px] font-medium text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
              >
                Disconnect
              </button>
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-[#8F9BAD] mb-1.5">
            Recognized Text (Editable)
          </label>
          <textarea
            rows={3}
            value={micTranscript}
            onChange={(e) => setMicTranscript(e.target.value)}
            placeholder="Spoken words will appear here for testing and editing..."
            className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3.5 py-2.5 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
          />
        </div>
      </div>
    </div>
  );
}
