import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, Play, Volume2, VolumeX } from 'lucide-react';
import { LiveVoicePanel } from '../../components/voice/LiveVoicePanel';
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
import type { KitsuVoicePersona, VoiceEngineMode, VoiceEqPreset } from '../../types/kitsu';

export function VoicePage() {
  const {
    emotion,
    settings,
    updateAppSettings,
    isSynthesizingVoice,
    voiceError,
    clearVoiceError,
    speakMessage,
    stopVoicePlayback,
  } = useKitsu();

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [sampleText, setSampleText] = useState(KITSU_EIGHT_EMOTIONS[0].sampleBangla);
  const [micTranscript, setMicTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);

  const stopMicRef = useRef<(() => void) | null>(null);
  const caps = getSpeechCapabilities();

  const voiceEngine: VoiceEngineMode = settings.voice.voiceEngine || 'kitsu_custom';
  const isStudioNeuralMode = voiceEngine === 'kitsu_custom' || voiceEngine === 'kitsu_neural';
  const activePersona: KitsuVoicePersona = settings.voice.kitsuPersona || 'kitsune_sweet';
  const activeEqPreset: VoiceEqPreset = settings.voice.voiceEqPreset || 'anime_studio';
  const cutePitchBoost = settings.voice.cutePitchBoost ?? 75;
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
    void speakMessage(profile.sampleLine, emotion, {
      voiceEngine: targetEngine,
      kitsuPersona: personaId,
      cutePitchBoost: profile.defaultPitchCents,
      ttsEnabled: true,
    });
  };

  const handleTestTTS = () => {
    unlockAudioContext();
    void speakMessage(sampleText, emotion);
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
      onInterimOrFinal: (text) => setMicTranscript(text),
      onError: (err) => {
        setMicError(err);
        setIsRecording(false);
      },
      onEnd: () => setIsRecording(false),
    });
    if (!stop) {
      setIsRecording(false);
    } else {
      stopMicRef.current = stop;
    }
  };

  return (
    <div className="space-y-5">
      <LiveVoicePanel />

      <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] divide-y divide-[#2C3340]">
        {/* Engine & Modes */}
        <section className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xs font-semibold text-[#E8F0FF]">Voice &amp; Engine</h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => updateVoice({ ttsEnabled: !settings.voice.ttsEnabled })}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  settings.voice.ttsEnabled
                    ? 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                    : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD]'
                }`}
              >
                {settings.voice.ttsEnabled ? 'Voice: On' : 'Voice: Muted'}
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !(settings.voice.autoSpeakReplies !== false);
                  updateVoice({ autoSpeakReplies: next, voiceConversationMode: next });
                }}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  settings.voice.autoSpeakReplies !== false
                    ? 'border-[#368BFF]/60 bg-[#223552] text-[#E8F0FF]'
                    : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD]'
                }`}
              >
                {settings.voice.autoSpeakReplies !== false ? 'Auto-Speak: On' : 'Auto-Speak: Off'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[
              { id: 'kitsu_custom' as const, label: 'Kitsu Custom' },
              { id: 'kitsu_neural' as const, label: 'Gemini Cloud' },
              { id: 'browser_tts' as const, label: 'System Offline' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => updateVoice({ voiceEngine: item.id })}
                className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  voiceEngine === item.id
                    ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                    : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>

        {/* Persona / System Voice */}
        <section className="p-5 space-y-4">
          {isStudioNeuralMode ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-[#E8F0FF]">Voice Persona</h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => updateVoice({ studioMastering: !studioMastering })}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                      studioMastering
                        ? 'border-[#368BFF]/50 bg-[#223552]/60 text-[#E8F0FF]'
                        : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD]'
                    }`}
                  >
                    Mastering: {studioMastering ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateVoice({ expressiveDelivery: !expressiveDelivery })}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                      expressiveDelivery
                        ? 'border-[#368BFF]/50 bg-[#223552]/60 text-[#E8F0FF]'
                        : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD]'
                    }`}
                  >
                    Bangla Prosody: {expressiveDelivery ? 'On' : 'Off'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {KITSU_VOICE_PERSONAS.map((persona) => {
                  const selected = activePersona === persona.id;
                  return (
                    <div
                      key={persona.id}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors ${
                        selected
                          ? 'border-[#368BFF] bg-[#223552]/80'
                          : 'border-[#2C3340] bg-[#161A22]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectPersona(persona.id)}
                        className="flex-1 text-left text-xs font-medium text-[#E8F0FF] truncate cursor-pointer"
                      >
                        {persona.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePreviewPersona(persona.id)}
                        disabled={isSynthesizingVoice || !settings.voice.ttsEnabled}
                        className="inline-flex items-center gap-1 rounded-md border border-[#2C3340] bg-[#1D222B] px-2.5 py-1 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Play className="h-3 w-3 text-[#5BA2FF]" />
                        <span>Hear</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              {studioMastering && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {VOICE_EQ_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => updateVoice({ voiceEqPreset: preset.id })}
                      className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        activeEqPreset === preset.id
                          ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                          : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#E8F0FF]">System Voice</label>
              <select
                value={settings.voice.voiceName}
                onChange={(e) => updateVoice({ voiceName: e.target.value })}
                className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              >
                <option value="">Default System Voice</option>
                {voices.map((v) => (
                  <option key={`${v.name}-${v.lang}`} value={v.name}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>

        {/* Sliders */}
        <section className="p-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <div className="mb-1.5 flex justify-between text-xs">
              <span className="text-[#8F9BAD]">Speed</span>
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
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-[#8F9BAD]">Timbre Lift</span>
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
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-[#8F9BAD]">Pitch</span>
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
            <div className="mb-1.5 flex justify-between text-xs">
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
        </section>

        {/* Quick Voice & Language */}
        <section className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-[#E8F0FF]">Voice Test</h2>
            <select
              value={settings.voice.recognitionLang}
              onChange={(e) => updateVoice({ recognitionLang: e.target.value })}
              className="rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              aria-label="Speech recognition language"
            >
              <option value="bn-BD">Bangla (Bangladesh)</option>
              <option value="en-US">English (US)</option>
              <option value="en-GB">English (UK)</option>
              <option value="bn-IN">Bangla (India)</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              className="w-full sm:w-auto sm:min-w-[200px] sm:flex-1 rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleTestTTS}
              disabled={!settings.voice.ttsEnabled || isSynthesizingVoice}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isSynthesizingVoice ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
              <span>{isSynthesizingVoice ? 'Speaking...' : 'Speak'}</span>
            </button>
            <button
              type="button"
              onClick={stopVoicePlayback}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap shrink-0"
            >
              <VolumeX className="h-3.5 w-3.5" />
              <span>Stop</span>
            </button>
            <button
              type="button"
              onClick={handleTestMic}
              disabled={!caps.sttSupported}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 ${
                isRecording
                  ? 'border-[#F06D78] bg-[#F06D78] text-[#111318]'
                  : 'border-[#2C3340] bg-[#161A22] text-[#E8F0FF] hover:border-[#368BFF]'
              }`}
            >
              {isRecording ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              <span>{isRecording ? 'Stop Mic' : 'Test Mic'}</span>
            </button>
          </div>

          {micTranscript && (
            <div className="text-xs text-[#8F9BAD]">
              <span className="font-medium text-[#E8F0FF]">Mic: </span>
              {micTranscript}
            </div>
          )}

          {micError && <div className="text-xs text-[#F06D78]">{micError}</div>}

          {voiceError && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#F06D78]">
              <span>{voiceError}</span>
              <button
                type="button"
                onClick={() => updateVoice({ voiceEngine: 'browser_tts', ttsEnabled: true })}
                className="rounded-md border border-[#F06D78]/40 bg-[#161A22] px-2.5 py-1 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap shrink-0"
              >
                Use Offline Voice
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
