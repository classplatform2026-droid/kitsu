import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, Play, Sliders, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { KitsuCharacter } from '../../components/character/KitsuCharacter';
import {
  getSpeechCapabilities,
  listAvailableVoices,
  startSpeechRecognition,
  unlockAudioContext,
} from '../../services/voice/voiceEngine';
import { KITSU_VOICE_PERSONAS } from '../../services/voice/voicePersonas';
import { useKitsu } from '../../store/KitsuContext';
import type { KitsuEmotion, KitsuVoicePersona, VoiceEngineMode } from '../../types/kitsu';

const PREVIEW_EMOTIONS: Array<{ id: KitsuEmotion; label: string }> = [
  { id: 'happy', label: 'Happy' },
  { id: 'excited', label: 'Excited' },
  { id: 'caring', label: 'Caring' },
  { id: 'shy', label: 'Shy' },
  { id: 'sleepy', label: 'Sleepy' },
  { id: 'neutral', label: 'Neutral' },
];

const QUICK_PHRASES: Array<{ label: string; text: string; emotion: KitsuEmotion }> = [
  {
    label: 'Banglish',
    text: 'Konichiwa! Ami Kitsu, tomar cute desktop companion! Ajke amra ki niye kaj korbo?',
    emotion: 'happy',
  },
  {
    label: 'English',
    text: 'Hello there! Everything is ready on your desktop. Just tell me what you need!',
    emotion: 'excited',
  },
  {
    label: 'Cozy',
    text: 'Hey, take a short breather whenever you need. I am always cheering for you!',
    emotion: 'caring',
  },
  {
    label: 'Playful',
    text: 'Hehe, wait a second! Did you just poke my fluffy fox ears again?',
    emotion: 'shy',
  },
];

const METER_WEIGHTS = [0.55, 0.85, 1.0, 0.95, 0.75, 0.5];

export function VoicePage() {
  const {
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
  } = useKitsu();

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [previewEmotion, setPreviewEmotion] = useState<KitsuEmotion>('happy');
  const [sampleText, setSampleText] = useState(QUICK_PHRASES[0].text);
  const [micTranscript, setMicTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);

  const stopMicRef = useRef<(() => void) | null>(null);
  const caps = getSpeechCapabilities();

  const voiceEngine: VoiceEngineMode = settings.voice.voiceEngine || 'kitsu_neural';
  const activePersona: KitsuVoicePersona = settings.voice.kitsuPersona || 'kitsune_sweet';
  const cutePitchBoost = settings.voice.cutePitchBoost ?? 110;
  const studioMastering = settings.voice.studioMastering !== false;
  const expressiveDelivery = settings.voice.expressiveDelivery !== false;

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
    updateVoice({
      voiceEngine: 'kitsu_neural',
      kitsuPersona: personaId,
      cutePitchBoost: profile?.defaultPitchCents ?? 110,
    });
  };

  const handlePreviewPersona = (personaId: KitsuVoicePersona) => {
    unlockAudioContext();
    const profile = KITSU_VOICE_PERSONAS.find((p) => p.id === personaId);
    if (!profile) return;
    updateVoice({
      voiceEngine: 'kitsu_neural',
      kitsuPersona: personaId,
      cutePitchBoost: profile.defaultPitchCents,
    });
    void speakMessage(profile.sampleLine, previewEmotion, {
      voiceEngine: 'kitsu_neural',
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
      lang: settings.voice.recognitionLang || 'en-US',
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
                Kitsu Voice Studio
              </h2>
            </div>
            <p className="text-xs text-[#8F9BAD] max-w-xl leading-relaxed">
              Studio-mastered anime voice synthesis powered by Gemini 3.8 Voice Design, broadcast
              EQ &amp; compression, and real-time audio-reactive lip-sync.
            </p>

            <dl className="pt-2 divide-y divide-[#2C3340] border-t border-[#2C3340] text-xs">
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-[#8F9BAD]">Kitsu Neural Cute Voice</dt>
                <dd className="font-semibold text-[#42C98A] text-right">
                  {studioMastering ? 'Studio Mastering + Lip-Sync' : 'Standard WAV Playback'}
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
              emotion={previewEmotion}
              preferences={characterPrefs}
              isSpeaking={isSpeaking}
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
                {isSynthesizingVoice
                  ? 'Synthesizing...'
                  : isSpeaking
                    ? 'Speaking live'
                    : 'Ready to speak'}
              </span>
            </div>
          </div>
        </div>
      </div>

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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => updateVoice({ voiceEngine: 'kitsu_neural' })}
            className={`rounded-lg border p-3.5 text-left transition-colors cursor-pointer ${
              voiceEngine === 'kitsu_neural'
                ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
            }`}
          >
            <div className="text-xs font-semibold">Kitsu Neural Cute Voice (Recommended)</div>
            <div className="mt-1 text-[11px] opacity-80">
              Custom expressive anime fox voice model with emotion styling &amp; live lip-sync.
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
              Uses local Windows / Chromium speech synthesis voices without network requests.
            </div>
          </button>
        </div>

        {/* Kitsu Persona Cards */}
        {voiceEngine === 'kitsu_neural' ? (
          <div className="space-y-4">
            <div className="space-y-2.5">
              <div className="text-xs font-medium text-[#8F9BAD]">Select Kitsu Voice Persona</div>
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
                        <div className="text-xs font-semibold text-[#E8F0FF]">{persona.name}</div>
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
                      Presence EQ, sparkle air &amp; loudness leveling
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
                    <div className="font-medium text-[#E8F0FF]">Expressive Breath &amp; Emotion</div>
                    <div className="text-[10px] text-[#8F9BAD] truncate">
                      Natural vocal breaths, giggles &amp; inflection
                    </div>
                  </div>
                </div>
                <span className={`shrink-0 ${expressiveDelivery ? 'text-[#42C98A] font-medium' : 'text-[#8F9BAD]'}`}>
                  {expressiveDelivery ? 'On' : 'Off'}
                </span>
              </button>
            </div>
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

          {voiceEngine === 'kitsu_neural' ? (
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-[#8F9BAD]">Cute Timbre Lift</span>
                <span className="font-mono text-[#E8F0FF] tabular-nums">
                  {cutePitchBoost >= 0 ? `+${cutePitchBoost}` : cutePitchBoost} ct
                </span>
              </div>
              <input
                type="range"
                min="-150"
                max="350"
                step="10"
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

        {/* Emotion Tone + Quick Phrases + Preview Input */}
        <div className="space-y-3 border-t border-[#2C3340] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-medium text-[#8F9BAD]">
              Preview Emotion &amp; Sample Phrase
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PREVIEW_EMOTIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPreviewEmotion(item.id)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                    previewEmotion === item.id
                      ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                      : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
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
                {phrase.label} Sample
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
            <option value="en-US">English (US)</option>
            <option value="en-GB">English (UK)</option>
            <option value="bn-BD">Bangla (Bangladesh)</option>
            <option value="bn-IN">Bangla (India)</option>
          </select>
        </div>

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
          {micError && <span className="text-xs text-[#F06D78]">{micError}</span>}
        </div>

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
