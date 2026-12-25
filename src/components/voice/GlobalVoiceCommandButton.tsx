import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Sparkles, X } from 'lucide-react';
import { api } from '../../services/apiClient';
import { useKitsu } from '../../store/KitsuContext';

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<{
    isFinal?: boolean;
    0?: { transcript?: string };
  }>;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

/**
 * Always-on global Voice Command button placed in TopBar.
 * Lets the user automate EVERY Kitsu page, sub-tab, overlay, setting,
 * character control, PC action, or AI chat from anywhere in the app.
 */
export function GlobalVoiceCommandButton() {
  const {
    settings,
    executeAppAutomation,
    notifyPcAction,
    launchChatWithPrompt,
    speakMessage,
    setEmotion,
    isLiveVoiceActive,
    appVoiceNotice,
    clearAppVoiceNotice,
    startLiveConversation,
  } = useKitsu();

  const [listening, setListening] = useState(false);
  const [heardText, setHeardText] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const showTempHeard = useCallback((text: string | null, err: string | null = null) => {
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    setHeardText(text);
    setLocalError(err);
    if (text || err) {
      noticeTimerRef.current = window.setTimeout(() => {
        setHeardText(null);
        setLocalError(null);
      }, 4200);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore stop errors on unmount
      }
    };
  }, []);

  const handleSpokenCommand = useCallback(
    async (transcript: string) => {
      const cleaned = transcript.trim();
      if (!cleaned) return;
      showTempHeard(cleaned);

      const shouldSpeak =
        settings.voice.ttsEnabled !== false && settings.voice.autoSpeakReplies !== false;

      // 1. Instant App Page / Tab / Overlay / Setting / Character Automation
      const appRes = await executeAppAutomation(cleaned, { speak: shouldSpeak });
      if (appRes?.handled) {
        return;
      }

      // 2. Quick Actions / PC Control Engine fallback
      if (settings.pc_control?.enabled !== false) {
        try {
          const pc = await api.tryPcCommand(cleaned, 'voice');
          if (pc && pc.handled) {
            notifyPcAction(pc);
            setEmotion(pc.emotion || 'happy', { durationMs: 4200 });
            if (shouldSpeak && (pc.confirmPromptBangla || pc.bengaliResponse)) {
              void speakMessage(
                pc.confirmPromptBangla || pc.bengaliResponse,
                pc.emotion || 'happy'
              );
            }
            return;
          }
        } catch {
          // fall through to chat
        }
      }

      // 3. Natural conversational fallback → open Chat with the spoken prompt
      launchChatWithPrompt(cleaned);
    },
    [
      executeAppAutomation,
      launchChatWithPrompt,
      notifyPcAction,
      setEmotion,
      settings.pc_control?.enabled,
      settings.voice.autoSpeakReplies,
      settings.voice.ttsEnabled,
      showTempHeard,
      speakMessage,
    ]
  );

  const handleClick = () => {
    if (isLiveVoiceActive) return;

    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    if (settings.voice.sttEnabled === false) {
      showTempHeard(
        null,
        'Voice Input (STT) বন্ধ আছে — Settings → Permissions থেকে চালু করো।'
      );
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      // Graceful fallback: start Kitsu Live Voice session instead
      showTempHeard(null, 'ব্রাউজার ভয়েস কমান্ড পাওয়া যায়নি — Live Voice চালু করছি...');
      void startLiveConversation();
      return;
    }

    try {
      const recognition = new Ctor();
      recognitionRef.current = recognition;
      recognition.lang = settings.voice.recognitionLang || 'bn-BD';
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        const lastIdx = Math.max(0, event.results.length - 1);
        const transcript = event.results[lastIdx]?.[0]?.transcript || '';
        setListening(false);
        if (transcript.trim()) {
          void handleSpokenCommand(transcript);
        }
      };

      recognition.onerror = (event) => {
        setListening(false);
        if (event.error === 'not-allowed') {
          showTempHeard(null, 'মাইক্রোফোন পারমিশন দেওয়া হয়নি।');
        } else if (event.error && event.error !== 'aborted' && event.error !== 'no-speech') {
          showTempHeard(null, 'কথা শোনা যায়নি — আবার চেষ্টা করো।');
        }
      };

      recognition.onend = () => {
        setListening(false);
      };

      setLocalError(null);
      setHeardText('শুনছি... যেকোনো পেজ বা কাজের নাম বলো');
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      showTempHeard(null, 'ভয়েস কমান্ড চালু করা যায়নি।');
    }
  };

  const visibleToast = appVoiceNotice || localError || heardText;

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={isLiveVoiceActive}
        title={
          isLiveVoiceActive
            ? 'Live Voice is already active'
            : listening
              ? 'Stop listening'
              : 'Voice Control — যেকোনো পেজ বা সিস্টেম কথা বলেই চালাও'
        }
        aria-label="Global Voice Control"
        className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-45 ${
          listening
            ? 'border-[#42C98A] bg-[#42C98A]/15 text-[#42C98A]'
            : 'border-[#2C3340] bg-[#1D222B] text-[#E8F0FF] hover:border-[#368BFF] hover:bg-[#252B37]'
        }`}
      >
        {listening ? (
          <MicOff className="h-3.5 w-3.5 shrink-0 animate-pulse" />
        ) : (
          <Mic className="h-3.5 w-3.5 shrink-0 text-[#5BA2FF]" />
        )}
        <span className="hidden sm:inline">{listening ? 'Listening...' : 'Voice'}</span>
      </button>

      {visibleToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-14 left-3 right-3 sm:left-auto sm:right-4 z-[85] flex sm:max-w-[340px] items-center gap-2 rounded-xl border border-[#368BFF]/55 bg-[#161A22]/98 px-3 py-2 text-xs text-[#E8F0FF] shadow-xl"
        >
          <Sparkles
            className={`h-3.5 w-3.5 shrink-0 ${
              localError ? 'text-[#F06D78]' : listening ? 'text-[#42C98A]' : 'text-[#5BA2FF]'
            }`}
          />
          <span className="truncate">{visibleToast}</span>
          <button
            type="button"
            onClick={() => {
              clearAppVoiceNotice();
              setHeardText(null);
              setLocalError(null);
            }}
            className="ml-1 rounded p-0.5 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer shrink-0"
            aria-label="Dismiss voice notice"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
    </>
  );
}
