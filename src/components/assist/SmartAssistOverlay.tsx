import { useEffect, useState } from 'react';
import { Check, ClipboardCopy, ClipboardList, MessageSquare, Monitor, Sparkles, X } from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';
import type { ClipboardAssistMode, ClipboardTextKind, ScreenAssistMode } from '../../types/kitsu';

const KIND_LABELS: Record<ClipboardTextKind, string> = {
  code: 'Code',
  error: 'Error Log',
  bengali: 'Bangla',
  english: 'English',
  text: 'Text',
};

const CLIPBOARD_ACTIONS: Array<{ mode: ClipboardAssistMode; label: string }> = [
  { mode: 'translate', label: 'অনুবাদ' },
  { mode: 'summarize', label: 'সারাংশ' },
  { mode: 'grammar', label: 'বানান/গ্রামার' },
  { mode: 'explain', label: 'ব্যাখ্যা' },
];

export function SmartAssistOverlay() {
  const {
    isScreenAssisting,
    lastScreenAssist,
    lastHotkeyScreenFrame,
    clearLastScreenAssist,
    runScreenAssist,
    clipboardPrompt,
    clipboardAssistResult,
    isClipboardAssisting,
    runClipboardAssist,
    dismissClipboardAssist,
    copyClipboardResult,
    launchChatWithPrompt,
  } = useKitsu();

  const [copiedKey, setCopiedKey] = useState<'clip' | 'screen' | null>(null);
  const [activeTab, setActiveTab] = useState<'clipboard' | 'screen'>('clipboard');

  const hasClipboard = Boolean(clipboardPrompt || clipboardAssistResult || isClipboardAssisting);
  const hasScreen = Boolean(isScreenAssisting || lastScreenAssist);

  useEffect(() => {
    if (isClipboardAssisting || clipboardPrompt || clipboardAssistResult) {
      setActiveTab('clipboard');
    }
  }, [clipboardPrompt?.id, clipboardAssistResult, isClipboardAssisting]);

  useEffect(() => {
    if (isScreenAssisting || lastScreenAssist) {
      setActiveTab('screen');
    }
  }, [isScreenAssisting, lastScreenAssist]);

  useEffect(() => {
    if (!copiedKey) return;
    const t = window.setTimeout(() => setCopiedKey(null), 1800);
    return () => window.clearTimeout(t);
  }, [copiedKey]);

  if (!hasClipboard && !hasScreen) {
    return null;
  }

  const showScreenPanel = (activeTab === 'screen' && hasScreen) || !hasClipboard;

  const handleCopy = async (text: string, target: 'clip' | 'screen') => {
    await copyClipboardResult(text);
    setCopiedKey(target);
  };

  const triggerScreenMode = (mode: ScreenAssistMode) => {
    if (lastHotkeyScreenFrame?.imageBase64) {
      void runScreenAssist({
        mode,
        source: 'browser',
        imageBase64: lastHotkeyScreenFrame.imageBase64,
        mimeType: lastHotkeyScreenFrame.mimeType,
      });
    } else {
      void runScreenAssist({ mode });
    }
  };

  if (showScreenPanel && hasScreen) {
    return (
      <aside
        data-kitsu-ignore-copy="true"
        className="fixed bottom-4 right-4 z-40 w-[356px] max-w-[calc(100vw-1.5rem)] rounded-xl border border-[#368BFF]/55 bg-[#191D25] p-3.5 text-xs text-[#E8F0FF] shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#343B48] pb-2">
          <div className="flex items-center gap-2 min-w-0">
            <Monitor className="h-4 w-4 text-[#5BA2FF] shrink-0" />
            <span className="font-display font-semibold text-[#E8F0FF] truncate">
              Screen Help · Ctrl+Shift+K
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {hasClipboard && (
              <button
                type="button"
                onClick={() => setActiveTab('clipboard')}
                className="rounded border border-[#343B48] bg-[#222630] px-2 py-0.5 text-[10px] text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
              >
                Clipboard
              </button>
            )}
            <button
              type="button"
              onClick={clearLastScreenAssist}
              className="rounded p-0.5 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
              aria-label="Close screen help"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex items-center gap-1.5">
          {(
            [
              { mode: 'explain', label: 'ব্যাখ্যা/সমাধান' },
              { mode: 'fix_error', label: 'Fix Error' },
              { mode: 'translate', label: 'Translate' },
            ] as const
          ).map((item) => (
            <button
              key={item.mode}
              type="button"
              disabled={isScreenAssisting}
              onClick={() => triggerScreenMode(item.mode)}
              className="flex-1 rounded-lg border border-[#343B48] bg-[#222630] px-2 py-1 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="mt-2.5 rounded-lg border border-[#2C3340] bg-[#111318] p-2.5 max-h-56 overflow-y-auto text-xs leading-relaxed text-[#E8F0FF] select-text">
          {isScreenAssisting ? (
            <div className="flex items-center gap-2 text-[#8F9BAD]">
              <Sparkles className="h-3.5 w-3.5 text-[#5BA2FF] animate-pulse shrink-0" />
              <span>স্ক্রিনে কী আছে তা দেখে ব্যাখ্যা তৈরি করছি...</span>
            </div>
          ) : lastScreenAssist?.ok ? (
            <p className="whitespace-pre-wrap">{lastScreenAssist.answer}</p>
          ) : (
            <p className="text-[#F06D78]">{lastScreenAssist?.error || 'স্ক্রিন দেখা সম্ভব হয়নি।'}</p>
          )}
        </div>

        {!isScreenAssisting && lastScreenAssist?.ok && (
          <div className="mt-2.5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void handleCopy(lastScreenAssist.answer, 'screen')}
              className="inline-flex items-center gap-1 rounded-lg border border-[#343B48] bg-[#222630] px-2.5 py-1.5 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap shrink-0"
            >
              {copiedKey === 'screen' ? (
                <>
                  <Check className="h-3 w-3 text-[#42C98A]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <ClipboardCopy className="h-3 w-3 text-[#5BA2FF]" />
                  <span>Copy</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                const summary = lastScreenAssist.answer.slice(0, 420);
                clearLastScreenAssist();
                launchChatWithPrompt(
                  `এই স্ক্রিন ব্যাখ্যার ওপর ভিত্তি করে আমার সাথে চালিয়ে কথা বলো:\n${summary}`
                );
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-3 py-1.5 text-[11px] font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
            >
              <MessageSquare className="h-3 w-3" />
              <span>Chat</span>
            </button>
          </div>
        )}
      </aside>
    );
  }

  const previewText =
    clipboardPrompt?.preview ||
    (clipboardAssistResult?.sourceText
      ? clipboardAssistResult.sourceText.replace(/\s+/g, ' ').slice(0, 118)
      : '');
  const activeMode = clipboardAssistResult?.mode;

  return (
    <aside
      data-kitsu-ignore-copy="true"
      className="fixed bottom-4 right-4 z-40 w-[356px] max-w-[calc(100vw-1.5rem)] rounded-xl border border-[#368BFF]/55 bg-[#191D25] p-3.5 text-xs text-[#E8F0FF] shadow-2xl"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#343B48] pb-2">
        <div className="flex items-center gap-2 min-w-0">
          <ClipboardList className="h-4 w-4 text-[#5BA2FF] shrink-0" />
          <span className="font-display font-semibold text-[#E8F0FF] truncate">
            Smart Clipboard
          </span>
          {clipboardPrompt?.kind && (
            <span className="text-[11px] text-[#8F9BAD] shrink-0">
              · {KIND_LABELS[clipboardPrompt.kind]}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {hasScreen && (
            <button
              type="button"
              onClick={() => setActiveTab('screen')}
              className="rounded border border-[#343B48] bg-[#222630] px-2 py-0.5 text-[10px] text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
            >
              Screen Help
            </button>
          )}
          <button
            type="button"
            onClick={dismissClipboardAssist}
            className="rounded p-0.5 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
            aria-label="Dismiss clipboard assistant"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {previewText && (
        <div className="mt-2 rounded-lg border border-[#2C3340] bg-[#111318] px-2.5 py-2 text-[11px] text-[#8F9BAD] line-clamp-2">
          {previewText}
        </div>
      )}

      <p className="mt-2 text-[11px] text-[#E8F0FF]/90">
        কপি করা টেক্সট নিয়ে Kitsu কী করবে?
      </p>

      <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {CLIPBOARD_ACTIONS.map((item) => {
          const isSelected = activeMode === item.mode && !isClipboardAssisting;
          return (
            <button
              key={item.mode}
              type="button"
              disabled={isClipboardAssisting}
              onClick={() => void runClipboardAssist(item.mode)}
              className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                isSelected
                  ? 'border-[#368BFF] bg-[#263C5B] text-[#E8F0FF]'
                  : 'border-[#343B48] bg-[#222630] text-[#E8F0FF] hover:border-[#368BFF]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {(isClipboardAssisting || clipboardAssistResult) && (
        <div className="mt-2.5 rounded-lg border border-[#2C3340] bg-[#111318] p-2.5 max-h-48 overflow-y-auto text-xs leading-relaxed select-text">
          {isClipboardAssisting ? (
            <div className="flex items-center gap-2 text-[#8F9BAD]">
              <Sparkles className="h-3.5 w-3.5 text-[#5BA2FF] animate-pulse shrink-0" />
              <span>Kitsu টেক্সট প্রসেস করছে...</span>
            </div>
          ) : clipboardAssistResult?.ok ? (
            <div className="space-y-1.5">
              <p className="whitespace-pre-wrap text-[#E8F0FF]">
                {clipboardAssistResult.resultText}
              </p>
              {clipboardAssistResult.note && (
                <p className="border-t border-[#2C3340] pt-1.5 text-[11px] text-[#8F9BAD]">
                  {clipboardAssistResult.note}
                </p>
              )}
            </div>
          ) : (
            <p className="text-[#F06D78]">{clipboardAssistResult?.error}</p>
          )}
        </div>
      )}

      {!isClipboardAssisting && clipboardAssistResult?.ok && (
        <div className="mt-2.5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => void handleCopy(clipboardAssistResult.resultText, 'clip')}
            className="inline-flex items-center gap-1 rounded-lg border border-[#343B48] bg-[#222630] px-2.5 py-1.5 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap shrink-0"
          >
            {copiedKey === 'clip' ? (
              <>
                <Check className="h-3 w-3 text-[#42C98A]" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <ClipboardCopy className="h-3 w-3 text-[#5BA2FF]" />
                <span>Copy</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              const snippet = clipboardAssistResult.resultText.slice(0, 380);
              dismissClipboardAssist();
              launchChatWithPrompt(
                `ক্লিপবোর্ডের এই ফলাফল নিয়ে আরও একটু সাহায্য করো:\n${snippet}`
              );
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-3 py-1.5 text-[11px] font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageSquare className="h-3 w-3" />
            <span>Chat</span>
          </button>
        </div>
      )}
    </aside>
  );
}
