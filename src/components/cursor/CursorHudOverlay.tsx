import { useCallback, useEffect, useState } from 'react';
import { Keyboard, RotateCcw, Sparkles, X } from 'lucide-react';
import type { CursorCommandAction } from '../../services/pcControl/cursorCommandService';
import type { CursorInspectionResult, CursorUndoRecord } from '../../services/pcControl/cursorHelperBridge';

export function CursorHudOverlay({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [prompt, setPrompt] = useState('');
  const [action, setAction] = useState<CursorCommandAction>('compose');
  const [draft, setDraft] = useState('');
  const [inspection, setInspection] = useState<CursorInspectionResult | null>(null);
  const [lastUndo, setLastUndo] = useState<CursorUndoRecord | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const inspectNow = useCallback(async () => {
    try {
      const res = await fetch('/api/pc/cursor/inspect');
      const data = (await res.json()) as {
        ok: boolean;
        inspection?: CursorInspectionResult;
      };
      if (data.ok && data.inspection) {
        setInspection(data.inspection);
        if (data.inspection.selectedText) {
          setPrompt(data.inspection.selectedText);
          setAction('rewrite');
        }
      }
    } catch {
      // ignore inspection failures on preview
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setNotice(null);
    setDraft('');
    void inspectNow();
  }, [open, inspectNow]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open && !lastUndo) return null;

  const generateDraft = async (nextAction?: CursorCommandAction) => {
    const act = nextAction || action;
    if (!prompt.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/pc/cursor/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: act,
          instruction: prompt.trim(),
          selectedText:
            act === 'compose' || act === 'dictate' ? undefined : prompt.trim(),
          targetProcessName: inspection?.processName || undefined,
          targetWindowTitle: inspection?.windowTitle || undefined,
        }),
      });
      const data = (await res.json()) as { ok: boolean; draftText?: string; errorBangla?: string };
      if (data.ok && data.draftText) {
        setDraft(data.draftText);
      } else {
        setNotice(data.errorBangla || 'ড্রাফট তৈরি হয়নি।');
      }
    } finally {
      setBusy(false);
    }
  };

  const insertDraft = async () => {
    const textToType = (draft || prompt).trim();
    if (!textToType) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/pc/cursor/type', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: textToType,
          targetHwnd: inspection?.hwnd || undefined,
          targetPid: inspection?.pid || undefined,
          targetWindowTitle: inspection?.windowTitle || undefined,
          targetProcessName: inspection?.processName || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        nonDesktop?: boolean;
        blockedPassword?: boolean;
        lastUndo?: CursorUndoRecord | null;
        errorBangla?: string;
      };
      if (data.ok) {
        setLastUndo(data.lastUndo ?? null);
        setNotice('কার্সারে লেখা বসানো হয়েছে!');
        onClose();
        window.setTimeout(() => setLastUndo(null), 6500);
      } else if (data.nonDesktop) {
        void navigator.clipboard.writeText(textToType);
        setNotice('প্রিভিউ মোডে সরাসরি টাইপ হয় না — ড্রাফটটি Clipboard-এ কপি করা হয়েছে!');
      } else {
        setNotice(data.errorBangla || 'টাইপ করা যায়নি।');
      }
    } finally {
      setBusy(false);
    }
  };

  const undoNow = async () => {
    if (!lastUndo) return;
    await fetch('/api/pc/cursor/undo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ undoId: lastUndo.id }),
    });
    setLastUndo(null);
  };

  return (
    <div className="fixed bottom-5 right-5 z-[90] flex flex-col items-end gap-2">
      {!open && lastUndo && !lastUndo.undone && (
        <div className="flex items-center gap-2 rounded-lg border border-[#343B48] bg-[#161A22] px-3 py-2 text-xs text-[#E8F0FF]">
          <span>কার্সারে লেখা বসানো হয়েছে</span>
          <button
            type="button"
            onClick={() => void undoNow()}
            className="inline-flex items-center gap-1 rounded border border-[#F5B14C]/40 bg-[#F5B14C]/10 px-2 py-0.5 text-[11px] text-[#F5B14C] cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Undo</span>
          </button>
        </div>
      )}

      {open && (
        <div className="w-[360px] max-w-[calc(100vw-2rem)] rounded-xl border border-[#368BFF]/50 bg-[#161A22] p-3 space-y-2.5 text-[#E8F0FF]">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold">
              Kitsu Cursor Bar
              {inspection?.windowTitle && (
                <span className="ml-1.5 font-normal text-[#8F9BAD]">
                  · {inspection.windowTitle.slice(0, 22)}
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
              aria-label="Close cursor HUD"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1">
            {(
              [
                ['compose', 'Write'],
                ['formal', 'Formal'],
                ['fix_grammar', 'Fix'],
                ['translate_en', 'EN'],
                ['translate_bn', 'BN'],
                ['shorten', 'Short'],
              ] as Array<[CursorCommandAction, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setAction(id);
                  if (prompt.trim()) void generateDraft(id);
                }}
                className={`rounded border px-2 py-0.5 text-[10px] cursor-pointer ${
                  action === id
                    ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                    : 'border-[#343B48] text-[#929DAD] hover:text-[#E8F0FF]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (draft) void insertDraft();
                else void generateDraft();
              }
            }}
            placeholder="কী লিখবে বা বদলাবে বলো... (Enter = Draft / Insert)"
            className="w-full rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-1.5 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
          />

          {draft && (
            <div className="max-h-28 overflow-y-auto rounded-lg border border-[#2C3340] bg-[#111318] p-2 text-xs leading-relaxed text-[#E8F0FF] whitespace-pre-wrap">
              {draft}
            </div>
          )}

          {notice && <p className="text-[11px] text-[#F5B14C]">{notice}</p>}

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => void generateDraft()}
              disabled={busy || !prompt.trim()}
              className="inline-flex items-center gap-1 rounded-lg border border-[#343B48] bg-[#222630] px-2.5 py-1.5 text-[11px] hover:border-[#368BFF] cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="h-3 w-3 text-[#5BA2FF]" />
              <span>Preview</span>
            </button>
            <button
              type="button"
              onClick={() => void insertDraft()}
              disabled={busy || (!draft.trim() && !prompt.trim())}
              className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-3 py-1.5 text-[11px] font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer disabled:opacity-50"
            >
              <Keyboard className="h-3 w-3" />
              <span>Insert at Cursor</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
