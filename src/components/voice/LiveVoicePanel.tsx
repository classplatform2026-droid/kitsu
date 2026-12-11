import { Loader2, Mic, MicOff, PhoneCall, PhoneOff, QrCode, Radio, Smartphone } from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';

interface LiveVoicePanelProps {
  compact?: boolean;
}

const STATE_LABELS: Record<string, { label: string; colorClass: string }> = {
  off: { label: 'Idle', colorClass: 'text-[#8F9BAD]' },
  connecting: { label: 'Connecting...', colorClass: 'text-[#5BA2FF]' },
  listening: { label: 'Listening', colorClass: 'text-[#42C98A]' },
  thinking: { label: 'Thinking', colorClass: 'text-[#5BA2FF]' },
  speaking: { label: 'Speaking', colorClass: 'text-[#368BFF]' },
  interrupted: { label: 'Listening', colorClass: 'text-[#EAB308]' },
  error: { label: 'Mic Unavailable', colorClass: 'text-[#F06D78]' },
};

export function LiveVoicePanel({ compact = false }: LiveVoicePanelProps) {
  const {
    liveVoiceState,
    isLiveVoiceActive,
    isMicMuted,
    micPermission,
    liveMicLevel,
    liveInputTranscript,
    liveOutputTranscript,
    liveVoiceNotice,
    liveVoiceError,
    startLiveConversation,
    endLiveConversation,
    toggleLiveMute,
    clearLiveVoiceError,
    phoneMicStatus,
    phoneMicMuted,
    isPhoneMicConnected,
    setPhoneMicModalOpen,
    startPhoneMicPairing,
    disconnectPhoneMic,
  } = useKitsu();

  const statusMeta = STATE_LABELS[liveVoiceState] || STATE_LABELS.off;
  const micStatusText = isPhoneMicConnected
    ? phoneMicMuted || isMicMuted
      ? 'Phone Mic · Muted'
      : 'Phone Mic · Live'
    : isLiveVoiceActive
      ? isMicMuted
        ? 'Muted'
        : 'Live'
      : micPermission === 'denied'
        ? 'Blocked'
        : 'Ready';

  if (compact) {
    return (
      <div className="border-b border-[#2C3340] bg-[#161A22] px-4 py-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-xs min-w-0">
            <Radio
              className={`h-3.5 w-3.5 shrink-0 ${
                isLiveVoiceActive ? 'text-[#42C98A]' : 'text-[#8F9BAD]'
              }`}
            />
            <span className={`font-semibold whitespace-nowrap ${statusMeta.colorClass}`}>
              {statusMeta.label}
            </span>
            <span className="text-[#8F9BAD]" aria-hidden="true">·</span>
            <span className="text-[#8F9BAD] truncate">{micStatusText}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className="hidden sm:flex h-2 w-16 overflow-hidden rounded-full bg-[#111318] border border-[#2C3340]"
              title="Microphone level"
            >
              <div
                className="h-full bg-[#42C98A] transition-[width] duration-75"
                style={{
                  width: `${isLiveVoiceActive && !isMicMuted ? Math.min(100, Math.round(liveMicLevel * 100)) : 0}%`,
                }}
              />
            </div>

            <button
              type="button"
              onClick={toggleLiveMute}
              disabled={!isLiveVoiceActive}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                isMicMuted
                  ? 'border-[#EAB308]/60 bg-[#EAB308]/10 text-[#EAB308]'
                  : 'border-[#2C3340] bg-[#1D222B] text-[#E8F0FF] hover:border-[#368BFF]'
              }`}
            >
              {isMicMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              <span>{isMicMuted ? 'Unmute' : 'Mute'}</span>
            </button>

            <button
              type="button"
              onClick={endLiveConversation}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F06D78] px-3 py-1 text-xs font-semibold text-[#111318] hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PhoneOff className="h-3.5 w-3.5" />
              <span>End Live</span>
            </button>
          </div>
        </div>

        {(liveInputTranscript || liveOutputTranscript) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div className="truncate text-[#8F9BAD]">
              <span className="font-medium text-[#E8F0FF]">You: </span>
              {liveInputTranscript || '...'}
            </div>
            <div className="truncate text-[#8F9BAD]">
              <span className="font-medium text-[#5BA2FF]">Kitsu: </span>
              {liveOutputTranscript || '...'}
            </div>
          </div>
        )}

        {(liveVoiceError || liveVoiceNotice) && (
          <div className={`text-xs ${liveVoiceError ? 'text-[#F06D78]' : 'text-[#8F9BAD]'}`}>
            {liveVoiceError || liveVoiceNotice}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs min-w-0">
          <Radio
            className={`h-4 w-4 shrink-0 ${
              isLiveVoiceActive ? 'text-[#42C98A]' : 'text-[#368BFF]'
            }`}
          />
          <span className="font-display text-sm font-semibold text-[#E8F0FF]">Live Voice</span>
          <span className="text-[#8F9BAD]" aria-hidden="true">·</span>
          <span className={`font-medium flex items-center gap-1.5 ${statusMeta.colorClass}`}>
            {liveVoiceState === 'connecting' && <Loader2 className="h-3 w-3 animate-spin" />}
            <span>{statusMeta.label}</span>
          </span>
          <span className="text-[#8F9BAD]" aria-hidden="true">·</span>
          <span className="text-[#8F9BAD] truncate">{micStatusText}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setPhoneMicModalOpen(true);
              if (phoneMicStatus === 'idle') {
                void startPhoneMicPairing();
              }
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              isPhoneMicConnected
                ? 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                : 'border-[#2C3340] bg-[#161A22] text-[#E8F0FF] hover:border-[#368BFF]'
            }`}
          >
            {isPhoneMicConnected ? (
              <Smartphone className="h-3.5 w-3.5" />
            ) : (
              <QrCode className="h-3.5 w-3.5 text-[#5BA2FF]" />
            )}
            <span>{isPhoneMicConnected ? 'Phone Mic Active' : 'Phone Mic'}</span>
          </button>

          {isPhoneMicConnected && !isLiveVoiceActive && (
            <button
              type="button"
              onClick={disconnectPhoneMic}
              className="rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 py-1.5 text-xs font-medium text-[#F06D78] hover:bg-[#F06D78]/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Disconnect Phone
            </button>
          )}

          {isLiveVoiceActive && (
            <button
              type="button"
              onClick={toggleLiveMute}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                isMicMuted
                  ? 'border-[#EAB308]/60 bg-[#EAB308]/10 text-[#EAB308]'
                  : 'border-[#2C3340] bg-[#161A22] text-[#E8F0FF] hover:border-[#368BFF]'
              }`}
            >
              {isMicMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              <span>{isMicMuted ? 'Unmute' : 'Mute'}</span>
            </button>
          )}

          {isLiveVoiceActive ? (
            <button
              type="button"
              onClick={endLiveConversation}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F06D78] px-3.5 py-1.5 text-xs font-semibold text-[#111318] hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PhoneOff className="h-3.5 w-3.5" />
              <span>End Live</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                clearLiveVoiceError();
                void startLiveConversation();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              <span>Start Live</span>
            </button>
          )}
        </div>
      </div>

      {(isLiveVoiceActive || liveInputTranscript || liveOutputTranscript) && (
        <div className="space-y-1.5 border-t border-[#2C3340] pt-3 text-xs">
          {liveInputTranscript && (
            <div className="text-[#8F9BAD]">
              <span className="font-medium text-[#E8F0FF]">You: </span>
              {liveInputTranscript}
            </div>
          )}
          {liveOutputTranscript && (
            <div className="text-[#8F9BAD]">
              <span className="font-medium text-[#5BA2FF]">Kitsu: </span>
              {liveOutputTranscript}
            </div>
          )}
          {!liveInputTranscript && !liveOutputTranscript && isLiveVoiceActive && (
            <div className="text-[#8F9BAD]">Speak naturally in Bangla or English...</div>
          )}
        </div>
      )}

      {liveVoiceNotice && !liveVoiceError && (
        <div className="text-xs text-[#8F9BAD]">{liveVoiceNotice}</div>
      )}

      {liveVoiceError && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2C3340] pt-2.5 text-xs text-[#F06D78]">
          <span>{liveVoiceError}</span>
          <button
            type="button"
            onClick={() => {
              clearLiveVoiceError();
              void startLiveConversation();
            }}
            className="rounded-md border border-[#F06D78]/40 bg-[#161A22] px-2.5 py-1 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );
}
