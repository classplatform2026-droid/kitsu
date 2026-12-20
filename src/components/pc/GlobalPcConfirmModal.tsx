import { useEffect, useState } from 'react';
import { Check, ClipboardCopy, Keyboard, Loader2, ShieldAlert, X } from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';

interface GlobalPcConfirmModalProps {
  variant?: 'modal' | 'companion';
  onOpenCursorBar?: (detail: {
    draftText?: string;
    prompt?: string;
    targetWindowTitle?: string;
  }) => void;
}

export function GlobalPcConfirmModal({
  variant = 'modal',
  onOpenCursorBar,
}: GlobalPcConfirmModalProps) {
  const {
    pendingPcConfirmation,
    isConfirmingPcAction,
    resolvePendingPcConfirmation,
    dismissPendingPcConfirmation,
    setPage,
    setSettingsTab,
  } = useKitsu();

  const [copied, setCopied] = useState(false);

  const active =
    pendingPcConfirmation &&
    pendingPcConfirmation.requiresConfirmation &&
    pendingPcConfirmation.confirmationId
      ? pendingPcConfirmation
      : null;

  useEffect(() => {
    setCopied(false);
  }, [active?.confirmationId]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isConfirmingPcAction) {
        dismissPendingPcConfirmation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, isConfirmingPcAction, dismissPendingPcConfirmation]);

  if (!active) return null;

  const isTypingTool =
    active.toolName === 'SMART_CONTEXT_TYPE' || active.toolName === 'KEYBOARD_ACTION';
  const draftText =
    typeof active.data?.draftText === 'string' && active.data.draftText.trim()
      ? active.data.draftText
      : '';
  const targetWindow =
    typeof active.data?.targetWindow === 'string' && active.data.targetWindow.trim()
      ? active.data.targetWindow
      : typeof active.data?.targetApp === 'string' && active.data.targetApp.trim()
        ? active.data.targetApp
        : '';
  const riskLevel = active.riskLevel === 'high' ? 'high' : 'medium';

  const handleCopyDraft = () => {
    if (!draftText) return;
    void navigator.clipboard?.writeText(draftText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleOpenInCursorBar = () => {
    const detail = {
      draftText: draftText || undefined,
      prompt: draftText ? undefined : active.confirmPromptBangla || active.bengaliResponse,
      targetWindowTitle: targetWindow || undefined,
    };
    dismissPendingPcConfirmation();
    if (onOpenCursorBar) {
      onOpenCursorBar(detail);
    } else {
      window.dispatchEvent(new CustomEvent('kitsu:open-cursor-hud', { detail }));
    }
  };

  const cardBody = (
    <div
      role="dialog"
      aria-modal={variant === 'modal' ? 'true' : undefined}
      aria-label="Kitsu Permission Approval"
      data-kitsu-interactive-bubble="true"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={
        variant === 'companion'
          ? 'w-[308px] max-w-[calc(100vw-1rem)] rounded-xl border border-[#F5B14C]/65 bg-[#161A22]/98 p-3 text-xs text-[#E8F0FF] shadow-2xl space-y-2'
          : 'w-[420px] max-w-[calc(100vw-2rem)] rounded-xl border border-[#F5B14C]/65 bg-[#161A22] p-4 text-xs text-[#E8F0FF] shadow-2xl space-y-3'
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${
              riskLevel === 'high'
                ? 'border-[#F06D78]/50 bg-[#F06D78]/15 text-[#F06D78]'
                : 'border-[#F5B14C]/50 bg-[#F5B14C]/15 text-[#F5B14C]'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-[#E8F0FF]">অনুমতি প্রয়োজন</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-mono uppercase ${
                  riskLevel === 'high'
                    ? 'bg-[#F06D78]/15 text-[#F06D78]'
                    : 'bg-[#F5B14C]/15 text-[#F5B14C]'
                }`}
              >
                {riskLevel}
              </span>
            </div>
            {(active.toolName || targetWindow) && (
              <p className="truncate text-[10px] text-[#8F9BAD]">
                {active.toolName || 'PC_ACTION'}
                {targetWindow ? ` · ${targetWindow}` : ''}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          disabled={isConfirmingPcAction}
          onClick={dismissPendingPcConfirmation}
          className="rounded p-1 text-[#8F9BAD] hover:text-[#E8F0FF] disabled:opacity-50 cursor-pointer"
          aria-label="Close approval popup"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <p className="leading-relaxed text-[#E8F0FF]">
        {active.confirmPromptBangla || active.bengaliResponse}
      </p>

      {draftText && (
        <div className="rounded-lg border border-[#2C3340] bg-[#111318] p-2">
          <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-[#8F9BAD]">
            <span>ড্রাফট প্রিভিউ</span>
            <button
              type="button"
              onClick={handleCopyDraft}
              className="inline-flex items-center gap-1 rounded border border-[#343B48] bg-[#222630] px-1.5 py-0.5 text-[10px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-2.5 w-2.5 text-[#42C98A]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <ClipboardCopy className="h-2.5 w-2.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <div className="max-h-28 overflow-y-auto whitespace-pre-wrap text-[11px] leading-relaxed text-[#E8F0FF]">
            {draftText}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        {isTypingTool ? (
          <button
            type="button"
            disabled={isConfirmingPcAction}
            onClick={handleOpenInCursorBar}
            className="inline-flex items-center gap-1 rounded-lg border border-[#368BFF]/50 bg-[#223552] px-2.5 py-1.5 text-[11px] font-medium text-[#E8F0FF] hover:bg-[#2A4266] disabled:opacity-50 cursor-pointer"
          >
            <Keyboard className="h-3 w-3 text-[#5BA2FF]" />
            <span>Open Cursor Bar</span>
          </button>
        ) : variant === 'modal' ? (
          <button
            type="button"
            disabled={isConfirmingPcAction}
            onClick={() => {
              dismissPendingPcConfirmation();
              setSettingsTab('permissions');
              setPage('settings');
            }}
            className="text-[10px] text-[#5BA2FF] hover:underline cursor-pointer"
          >
            Settings → Permissions
          </button>
        ) : (
          <span className="text-[10px] text-[#8F9BAD]">নিরাপত্তার জন্য যাচাই করা হচ্ছে</span>
        )}

        <div className="flex items-center gap-1.5 ml-auto">
          <button
            type="button"
            disabled={isConfirmingPcAction}
            onClick={() => void resolvePendingPcConfirmation(false)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#F06D78]/50 bg-[#F06D78]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#F06D78] hover:bg-[#F06D78]/20 disabled:opacity-50 cursor-pointer"
          >
            <X className="h-3 w-3" />
            <span>বাতিল</span>
          </button>
          <button
            type="button"
            disabled={isConfirmingPcAction}
            onClick={() => void resolvePendingPcConfirmation(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-[#42C98A] px-3 py-1.5 text-[11px] font-semibold text-[#111318] hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {isConfirmingPcAction ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Check className="h-3 w-3" />
            )}
            <span>{isConfirmingPcAction ? 'চলছে...' : 'অনুমতি দাও'}</span>
          </button>
        </div>
      </div>
    </div>
  );

  if (variant === 'companion') {
    return (
      <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-[95]">
        {cardBody}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[95] flex items-start justify-center bg-[#090B0F]/55 px-4 pt-20 backdrop-blur-[2px]"
      onClick={() => {
        if (!isConfirmingPcAction) dismissPendingPcConfirmation();
      }}
    >
      {cardBody}
    </div>
  );
}
