import { useRef, useState } from 'react';
import { Mic, MicOff, Paperclip, Send, X } from 'lucide-react';
import { startSpeechRecognition } from '../../services/voice/voiceEngine';
import type { RelationshipStats } from '../../store/KitsuContext';

interface DashboardBottomBarProps {
  conversationsCount: number;
  memoriesCount: number;
  enabledMemoriesCount: number;
  relationship: RelationshipStats;
  recognitionLang: string;
  onSendMessage: (message: string) => void;
  onUserInteraction?: () => void;
  onRecordingChange?: (recording: boolean) => void;
}

export function DashboardBottomBar({
  conversationsCount,
  memoriesCount,
  enabledMemoriesCount,
  relationship,
  recognitionLang,
  onSendMessage,
  onUserInteraction,
  onRecordingChange,
}: DashboardBottomBarProps) {
  const [input, setInput] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<{ name: string; content: string } | null>(null);

  const stopRecRef = useRef<(() => void) | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const convProgress = Math.min(100, Math.max(8, conversationsCount * 12));
  const memProgress =
    memoriesCount > 0 ? Math.min(100, Math.round((enabledMemoriesCount / memoriesCount) * 100)) : 8;

  const setRecordingState = (next: boolean) => {
    setIsRecording(next);
    onRecordingChange?.(next);
  };

  const toggleMic = () => {
    onUserInteraction?.();
    if (isRecording) {
      stopRecRef.current?.();
      stopRecRef.current = null;
      setRecordingState(false);
      return;
    }
    setMicError(null);
    setRecordingState(true);
    const stop = startSpeechRecognition({
      lang: recognitionLang || 'en-US',
      onInterimOrFinal: (text) => {
        setInput(text);
      },
      onError: (err) => {
        setMicError(err);
        setRecordingState(false);
      },
      onEnd: () => {
        setRecordingState(false);
      },
    });
    if (!stop) {
      setRecordingState(false);
    } else {
      stopRecRef.current = stop;
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    onUserInteraction?.();
    try {
      const text = await file.text();
      setAttachment({
        name: file.name,
        content: text.slice(0, 4000),
      });
    } catch {
      setAttachment({
        name: file.name,
        content: `[Attached file: ${file.name} (${Math.round(file.size / 1024)} KB)]`,
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text && !attachment) return;
    onUserInteraction?.();

    const fullPrompt = attachment
      ? `${text ? `${text}\n\n` : ''}Attached file (${attachment.name}):\n\`\`\`\n${attachment.content}\n\`\`\``
      : text;

    setInput('');
    setAttachment(null);
    onSendMessage(fullPrompt);
  };

  return (
    <section className="space-y-4">
      {/* Compact Statistics Area */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#343B48] rounded-xl border border-[#343B48] bg-[#222630]">
        <div className="px-4 py-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#929DAD]">Conversations</span>
            <span className="font-mono font-medium text-[#E8F0FF] tabular-nums">
              {conversationsCount}
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-[#2B3240]">
            <div
              className="h-full rounded-full bg-[#368BFF] transition-[width] duration-300"
              style={{ width: `${convProgress}%` }}
            />
          </div>
        </div>

        <div className="px-4 py-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#929DAD]">Memories</span>
            <span className="font-mono font-medium text-[#E8F0FF] tabular-nums">
              {enabledMemoriesCount} / {memoriesCount}
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-[#2B3240]">
            <div
              className="h-full rounded-full bg-[#368BFF] transition-[width] duration-300"
              style={{ width: `${memProgress}%` }}
            />
          </div>
        </div>

        <div className="px-4 py-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#929DAD]">Relationship Level</span>
            <span className="font-mono font-medium text-[#E8F0FF] tabular-nums">
              Lv. {relationship.level} · {relationship.progressPct}%
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-[#2B3240]">
            <div
              className="h-full rounded-full bg-[#368BFF] transition-[width] duration-300"
              style={{ width: `${relationship.progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Clean Bottom Chat Input */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-[#343B48] bg-[#222630] p-2.5 space-y-2"
      >
        {attachment && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#2B3240] px-3 py-1.5 text-xs text-[#E8F0FF]">
            <span className="truncate font-mono">{attachment.name}</span>
            <button
              type="button"
              onClick={() => setAttachment(null)}
              className="text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer shrink-0"
              aria-label="Remove attachment"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {micError && (
          <div className="px-2 text-xs text-[#F06D78]">{micError}</div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleMic}
            className={`flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              isRecording
                ? 'border-[#F06D78] bg-[#F06D78]/20 text-[#F06D78]'
                : 'border-[#343B48] bg-[#191D25] text-[#929DAD] hover:text-[#E8F0FF] hover:bg-[#2B3240]'
            }`}
            title={isRecording ? 'Stop voice input' : 'Voice input'}
            aria-label={isRecording ? 'Stop voice input' : 'Voice input'}
          >
            {isRecording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg border border-[#343B48] bg-[#191D25] text-[#929DAD] hover:text-[#E8F0FF] hover:bg-[#2B3240] transition-colors cursor-pointer"
            title="Attach text or code file"
            aria-label="Attach file"
          >
            <Paperclip className="h-4 w-4" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md,.json,.ts,.tsx,.js,.jsx,.py,.csv,.log,.html,.css"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />

          <input
            type="text"
            value={input}
            onFocus={() => onUserInteraction?.()}
            onChange={(e) => {
              onUserInteraction?.();
              setInput(e.target.value);
            }}
            placeholder="Message Kitsu in English, বাংলা, or Banglish..."
            className="min-w-0 flex-1 h-11 sm:h-9 rounded-lg border border-[#343B48] bg-[#111318] px-3.5 py-2 text-sm text-[#E8F0FF] placeholder:text-[#929DAD]/65 focus:border-[#368BFF] focus:outline-none"
          />

          <button
            type="submit"
            disabled={!input.trim() && !attachment}
            className="inline-flex h-11 sm:h-9 items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5 shrink-0" />
            <span>Send</span>
          </button>
        </div>
      </form>
    </section>
  );
}
