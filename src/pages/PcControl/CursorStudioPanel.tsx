import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  Keyboard,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  AppToneRule,
  CursorCommandAction,
  CursorHotkeyPreset,
  CursorTonePreset,
  CursorTypingPrefs,
} from '../../services/pcControl/cursorCommandService';
import type {
  CursorInjectionMode,
  CursorInspectionResult,
  CursorNewlineMode,
  CursorUndoRecord,
} from '../../services/pcControl/cursorHelperBridge';

interface CursorConfigPayload {
  ok: boolean;
  prefs: CursorTypingPrefs;
  helper: {
    platform: string;
    nativeSupported: boolean;
    workerRunning: boolean;
    helperMode: 'persistent_win32' | 'preview';
  };
  lastUndo: CursorUndoRecord | null;
}

const ACTION_OPTIONS: Array<{ id: CursorCommandAction; label: string }> = [
  { id: 'compose', label: 'Compose' },
  { id: 'dictate', label: 'Voice Polish' },
  { id: 'rewrite', label: 'Rewrite' },
  { id: 'formal', label: 'Formal' },
  { id: 'casual', label: 'Casual' },
  { id: 'fix_grammar', label: 'Fix Grammar' },
  { id: 'translate_en', label: 'BN → EN' },
  { id: 'translate_bn', label: 'EN → BN' },
  { id: 'shorten', label: 'Shorten' },
  { id: 'reply', label: 'Quick Reply' },
];

const HOTKEY_LABELS: Array<{ id: CursorHotkeyPreset; label: string }> = [
  { id: 'Alt+Space', label: 'Alt + Space' },
  { id: 'CommandOrControl+Alt+Space', label: 'Ctrl + Alt + Space' },
  { id: 'CommandOrControl+Shift+Space', label: 'Ctrl + Shift + Space' },
];

const NEWLINE_LABELS: Record<CursorNewlineMode, string> = {
  shift_enter: 'Shift+Enter (Chat Safe)',
  enter: 'Normal Enter',
  strip_trailing_enter: 'No Auto-Enter (Terminal)',
};

export function CursorStudioPanel({
  emergencyActive,
  onOpenHud,
}: {
  emergencyActive: boolean;
  onOpenHud?: () => void;
}) {
  const [config, setConfig] = useState<CursorConfigPayload | null>(null);
  const [inspection, setInspection] = useState<CursorInspectionResult | null>(null);
  const [matchedRule, setMatchedRule] = useState<AppToneRule | null>(null);
  const [action, setAction] = useState<CursorCommandAction>('compose');
  const [language, setLanguage] = useState<'auto' | 'bangla' | 'english'>('auto');
  const [inputText, setInputText] = useState('');
  const [draftText, setDraftText] = useState('');
  const [draftMeta, setDraftMeta] = useState<{
    usedAi: boolean;
    toneApplied: string;
    newlineMode: CursorNewlineMode;
    matchedRuleLabel: string | null;
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [newRulePattern, setNewRulePattern] = useState('');
  const [newRuleLabel, setNewRuleLabel] = useState('');
  const [newRuleTone, setNewRuleTone] = useState<CursorTonePreset>('formal');
  const [newRuleNewline, setNewRuleNewline] = useState<CursorNewlineMode>('shift_enter');

  const loadConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/pc/cursor/config');
      const data = (await res.json()) as CursorConfigPayload;
      if (data?.ok) {
        setConfig(data);
        window.kitsuDesktop?.setCursorHotkeyConfig?.({
          enabled: data.prefs.hotkeyEnabled,
          accelerator: data.prefs.globalHotkey,
        });
      }
    } catch {
      // ignore transient load error
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const patchConfig = async (patch: Record<string, unknown>) => {
    setErrorMsg(null);
    try {
      const res = await fetch('/api/pc/cursor/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as CursorConfigPayload;
      if (data?.ok) {
        setConfig((prev) => ({ ...data, lastUndo: prev?.lastUndo ?? data.lastUndo ?? null }));
        window.kitsuDesktop?.setCursorHotkeyConfig?.({
          enabled: data.prefs.hotkeyEnabled,
          accelerator: data.prefs.globalHotkey,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save cursor settings.');
    }
  };

  const handleInspect = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/pc/cursor/inspect');
      const data = (await res.json()) as {
        ok: boolean;
        inspection?: CursorInspectionResult;
        matchedRule?: AppToneRule | null;
        error?: string;
      };
      if (!data.ok || !data.inspection) {
        setErrorMsg(data.error || 'কার্সার তথ্য পাওয়া যায়নি।');
        return;
      }
      setInspection(data.inspection);
      setMatchedRule(data.matchedRule ?? null);
      if (data.inspection.selectedText) {
        setInputText(data.inspection.selectedText);
        setAction('rewrite');
        setStatusMsg('সিলেক্ট করা টেক্সট ধরা হয়েছে — এখন Rewrite/Formal/Translate করো!');
      } else if (data.inspection.isPassword) {
        setErrorMsg('সতর্কতা: পাসওয়ার্ড বক্স শনাক্ত হয়েছে — নিরাপত্তার জন্য টাইপিং ব্লক থাকবে।');
      } else {
        setStatusMsg(
          `টার্গেট: ${data.inspection.windowTitle || data.inspection.processName || 'Active App'} (${NEWLINE_LABELS[data.inspection.profile.newlineMode]})`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Inspect failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePolishOnly = async () => {
    if (!inputText.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/pc/cursor/polish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: inputText, language }),
      });
      const data = (await res.json()) as { ok: boolean; polished?: string };
      if (data.ok && data.polished) {
        setDraftText(data.polished);
        setDraftMeta({
          usedAi: false,
          toneApplied: 'polished',
          newlineMode: matchedRule?.newlineMode || inspection?.profile.newlineMode || 'enter',
          matchedRuleLabel: matchedRule?.label || null,
        });
        setStatusMsg('মুখের বাড়তি শব্দ বাদ দিয়ে পরিষ্কার লেখা তৈরি হয়েছে।');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateDraft = async () => {
    if (!inputText.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const isEditAction =
        action === 'rewrite' ||
        action === 'formal' ||
        action === 'casual' ||
        action === 'fix_grammar' ||
        action === 'translate_en' ||
        action === 'translate_bn' ||
        action === 'shorten' ||
        action === 'reply';
      const res = await fetch('/api/pc/cursor/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          language,
          instruction: inputText.trim(),
          selectedText: isEditAction ? inputText.trim() : inspection?.selectedText || undefined,
          targetProcessName: inspection?.processName || undefined,
          targetWindowTitle: inspection?.windowTitle || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        draftText?: string;
        usedAi?: boolean;
        toneApplied?: string;
        newlineMode?: CursorNewlineMode;
        matchedRuleLabel?: string | null;
        errorBangla?: string;
      };
      if (!data.ok || !data.draftText) {
        setErrorMsg(data.errorBangla || 'ড্রাফট তৈরি করা যায়নি।');
        return;
      }
      setDraftText(data.draftText);
      setDraftMeta({
        usedAi: Boolean(data.usedAi),
        toneApplied: data.toneApplied || 'professional',
        newlineMode: data.newlineMode || 'enter',
        matchedRuleLabel: data.matchedRuleLabel || null,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Draft request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleTypeAtCursor = async () => {
    const textToType = (draftText || inputText).trim();
    if (!textToType) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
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
          injectionMode: config?.prefs.defaultInjection || 'hybrid',
          newlineMode: draftMeta?.newlineMode || matchedRule?.newlineMode || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        typedLocally?: boolean;
        nonDesktop?: boolean;
        blockedPassword?: boolean;
        methodUsed?: string;
        newlineMode?: CursorNewlineMode;
        clipboardPreserved?: boolean;
        latencyMs?: number;
        lastUndo?: CursorUndoRecord | null;
        errorBangla?: string;
      };
      if (data.blockedPassword) {
        setErrorMsg(data.errorBangla || 'পাসওয়ার্ড বক্সে টাইপিং ব্লক করা হয়েছে।');
        return;
      }
      if (data.nonDesktop) {
        setStatusMsg(
          'প্রিভিউ মোডে সরাসরি বাইরের Windows অ্যাপে টাইপ হয় না — ড্রাফটটি Copy করে পেস্ট করো বা Windows .exe / Local Bridge-এ চালাও।'
        );
        return;
      }
      if (!data.ok) {
        setErrorMsg(data.errorBangla || 'টাইপ করা যায়নি।');
        return;
      }
      setConfig((prev) => (prev ? { ...prev, lastUndo: data.lastUndo ?? null } : prev));
      setStatusMsg(
        `কার্সারে বসানো হয়েছে (${data.methodUsed === 'unicode' ? 'Unicode' : 'Clipboard'} · ${NEWLINE_LABELS[data.newlineMode || 'enter']}${data.clipboardPreserved ? ' · আগের ক্লিপবোর্ড নিরাপদ' : ''}${typeof data.latencyMs === 'number' ? ` · ${data.latencyMs}ms` : ''})`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Type failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/pc/cursor/undo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ undoId: config?.lastUndo?.id }),
      });
      const data = (await res.json()) as { ok: boolean; errorBangla?: string; lastUndo?: CursorUndoRecord | null };
      if (data.ok) {
        setConfig((prev) => (prev ? { ...prev, lastUndo: data.lastUndo ?? null } : prev));
        setStatusMsg('সর্বশেষ লেখাটি Undo (Ctrl+Z) করা হয়েছে।');
      } else {
        setErrorMsg(data.errorBangla || 'Undo করা যায়নি।');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRulePattern.trim() || !newRuleLabel.trim()) return;
    await patchConfig({
      addRule: {
        appPattern: newRulePattern.trim(),
        label: newRuleLabel.trim(),
        tone: newRuleTone,
        newlineMode: newRuleNewline,
        language: 'auto',
      },
    });
    setNewRulePattern('');
    setNewRuleLabel('');
  };

  const prefs = config?.prefs;

  return (
    <section className="rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Cursor Command &amp; Live Dictation Engine
          </h3>
          <p className="text-xs text-[#929DAD]">
            যেকোনো অ্যাপে কার্সার রেখে Global Hotkey (<span className="font-mono text-[#E8F0FF]">{prefs?.globalHotkey || 'Alt+Space'}</span>), selected-text rewrite, WhatsApp-safe Shift+Enter, full clipboard backup ও Phone Mic → PC Cursor চালাও।
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] text-[#8F9BAD] tabular-nums">
            {config?.helper.nativeSupported ? 'Win32 Persistent Helper' : 'Preview Copy-Ready'}
          </span>
          {onOpenHud && (
            <button
              type="button"
              onClick={onOpenHud}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#368BFF]/50 bg-[#223552] px-2.5 py-1.5 text-[11px] font-medium text-[#E8F0FF] hover:bg-[#2B4368] cursor-pointer"
            >
              <Wand2 className="h-3.5 w-3.5 text-[#5BA2FF]" />
              <span>Open Cursor HUD</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleInspect()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#161A22] px-2.5 py-1.5 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer disabled:opacity-50"
          >
            <Crosshair className="h-3.5 w-3.5 text-[#42C98A]" />
            <span>Inspect Cursor</span>
          </button>
        </div>
      </div>

      {/* Config Bar */}
      {prefs && (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <label className="flex flex-col gap-1 rounded-lg border border-[#343B48] bg-[#161A22] px-3 py-2 text-[11px] text-[#8F9BAD]">
            <span>Global Hotkey</span>
            <select
              value={prefs.globalHotkey}
              onChange={(e) =>
                void patchConfig({ globalHotkey: e.target.value as CursorHotkeyPreset })
              }
              className="bg-transparent text-xs font-medium text-[#E8F0FF] focus:outline-none"
            >
              {HOTKEY_LABELS.map((h) => (
                <option key={h.id} value={h.id} className="bg-[#161A22]">
                  {h.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 rounded-lg border border-[#343B48] bg-[#161A22] px-3 py-2 text-[11px] text-[#8F9BAD]">
            <span>Injection Mode</span>
            <select
              value={prefs.defaultInjection}
              onChange={(e) =>
                void patchConfig({ defaultInjection: e.target.value as CursorInjectionMode })
              }
              className="bg-transparent text-xs font-medium text-[#E8F0FF] focus:outline-none"
            >
              <option value="hybrid" className="bg-[#161A22]">Hybrid (Clipboard + Unicode)</option>
              <option value="clipboard" className="bg-[#161A22]">Clipboard Snapshot</option>
              <option value="unicode" className="bg-[#161A22]">Direct Unicode SendInput</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => void patchConfig({ polishVoiceFillers: !prefs.polishVoiceFillers })}
            className="flex flex-col items-start justify-between rounded-lg border border-[#343B48] bg-[#161A22] px-3 py-2 text-left text-[11px] text-[#8F9BAD] hover:border-[#368BFF] cursor-pointer"
          >
            <span>Voice Filler Cleanup</span>
            <span className={`text-xs font-medium ${prefs.polishVoiceFillers ? 'text-[#42C98A]' : 'text-[#8F9BAD]'}`}>
              {prefs.polishVoiceFillers ? 'Enabled (উম/umm auto-clean)' : 'Off'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void patchConfig({ hotkeyEnabled: !prefs.hotkeyEnabled })}
            className="flex flex-col items-start justify-between rounded-lg border border-[#343B48] bg-[#161A22] px-3 py-2 text-left text-[11px] text-[#8F9BAD] hover:border-[#368BFF] cursor-pointer"
          >
            <span>Safety &amp; Hotkey</span>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#E8F0FF]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#42C98A]" />
              {prefs.hotkeyEnabled ? 'Active · Password Guard On' : 'Hotkey Paused'}
            </span>
          </button>
        </div>
      )}

      {/* Action Mode Bar */}
      <div className="flex flex-wrap gap-1.5">
        {ACTION_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setAction(opt.id)}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
              action === opt.id
                ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                : 'border-[#343B48] bg-[#161A22] text-[#929DAD] hover:border-[#368BFF]/50 hover:text-[#E8F0FF]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Composer */}
      <div className="space-y-2">
        <textarea
          rows={3}
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="কমান্ড লিখো, মুখের কথা পেস্ট করো, অথবা Inspect Cursor দিয়ে সিলেক্টেড টেক্সট নিয়ে এসো..."
          className="w-full rounded-lg border border-[#343B48] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'auto' | 'bangla' | 'english')}
              className="rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-1.5 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
            >
              <option value="auto">Auto Lang</option>
              <option value="bangla">বাংলা</option>
              <option value="english">English</option>
            </select>
            <button
              type="button"
              onClick={() => void handlePolishOnly()}
              disabled={busy || !inputText.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#161A22] px-3 py-1.5 text-xs text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#5BA2FF]" />
              <span>Polish Only</span>
            </button>
            <button
              type="button"
              onClick={() => void handleGenerateDraft()}
              disabled={busy || !inputText.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Generate Draft</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {config?.lastUndo && !config.lastUndo.undone && (
              <button
                type="button"
                onClick={() => void handleUndo()}
                disabled={busy}
                className="inline-flex items-center gap-1 rounded-lg border border-[#F5B14C]/40 bg-[#F5B14C]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#F5B14C] hover:bg-[#F5B14C]/20 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Undo Last Type</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleTypeAtCursor()}
              disabled={busy || emergencyActive || (!draftText.trim() && !inputText.trim())}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#42C98A]/50 bg-[#42C98A]/10 px-3 py-1.5 text-xs font-medium text-[#42C98A] hover:bg-[#42C98A]/20 cursor-pointer disabled:opacity-50"
            >
              <Keyboard className="h-3.5 w-3.5" />
              <span>Type at Cursor</span>
            </button>
          </div>
        </div>
      </div>

      {statusMsg && <p className="text-xs text-[#42C98A]">{statusMsg}</p>}
      {errorMsg && <p className="text-xs text-[#F06D78]">{errorMsg}</p>}

      {draftText && (
        <div className="rounded-lg border border-[#343B48] bg-[#161A22] p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8F9BAD]">
            <span>
              Ready Preview · {draftMeta?.toneApplied || 'professional'} · {NEWLINE_LABELS[draftMeta?.newlineMode || 'enter']}
              {draftMeta?.matchedRuleLabel ? ` · ${draftMeta.matchedRuleLabel}` : ''}
              {draftMeta?.usedAi ? ' · AI' : ' · Local'}
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(draftText);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              }}
              className="inline-flex items-center gap-1 rounded border border-[#343B48] bg-[#222630] px-2.5 py-1 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
            >
              {copied ? <Check className="h-3 w-3 text-[#42C98A]" /> : <Copy className="h-3 w-3 text-[#5BA2FF]" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-[#E8F0FF]">
            {draftText}
          </pre>
        </div>
      )}

      {/* Per-App Tone & Newline Rules */}
      {prefs && (
        <div className="space-y-2.5 border-t border-[#343B48] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#E8F0FF]">
              Per-App Tone &amp; Newline Safety Rules
            </span>
            <span className="font-mono text-[11px] text-[#8F9BAD] tabular-nums">
              {prefs.appToneRules.filter((r) => r.enabled).length}/{prefs.appToneRules.length} active
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {prefs.appToneRules.map((rule) => (
              <div
                key={rule.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#343B48] bg-[#161A22] px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className={`truncate font-medium ${rule.enabled ? 'text-[#E8F0FF]' : 'text-[#8F9BAD] line-through'}`}>
                    {rule.label}
                  </div>
                  <div className="text-[11px] text-[#8F9BAD]">
                    {rule.tone} · {NEWLINE_LABELS[rule.newlineMode]}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void patchConfig({ toggleRuleId: rule.id })}
                    className={`rounded border px-2 py-0.5 text-[10px] cursor-pointer ${
                      rule.enabled
                        ? 'border-[#42C98A]/40 bg-[#42C98A]/10 text-[#42C98A]'
                        : 'border-[#343B48] text-[#8F9BAD]'
                    }`}
                  >
                    {rule.enabled ? 'On' : 'Off'}
                  </button>
                  {rule.id.startsWith('rule-custom-') && (
                    <button
                      type="button"
                      onClick={() => void patchConfig({ removeRuleId: rule.id })}
                      className="rounded border border-[#F06D78]/40 p-1 text-[#F06D78] hover:bg-[#F06D78]/10 cursor-pointer"
                      aria-label={`Remove ${rule.label}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={(e) => void handleAddRule(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <input
              type="text"
              value={newRuleLabel}
              onChange={(e) => setNewRuleLabel(e.target.value)}
              placeholder="App name (e.g. LinkedIn)"
              className="sm:col-span-3 rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-1.5 text-xs text-[#E8F0FF]"
            />
            <input
              type="text"
              value={newRulePattern}
              onChange={(e) => setNewRulePattern(e.target.value)}
              placeholder="Match pattern (e.g. linkedin|chrome)"
              className="sm:col-span-3 rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-1.5 text-xs text-[#E8F0FF]"
            />
            <select
              value={newRuleTone}
              onChange={(e) => setNewRuleTone(e.target.value as CursorTonePreset)}
              className="sm:col-span-2 rounded-lg border border-[#343B48] bg-[#111318] px-2 py-1.5 text-xs text-[#E8F0FF]"
            >
              <option value="formal">Formal</option>
              <option value="professional">Professional</option>
              <option value="casual">Casual</option>
              <option value="concise">Concise</option>
              <option value="code_comment">Code Comment</option>
            </select>
            <select
              value={newRuleNewline}
              onChange={(e) => setNewRuleNewline(e.target.value as CursorNewlineMode)}
              className="sm:col-span-2 rounded-lg border border-[#343B48] bg-[#111318] px-2 py-1.5 text-xs text-[#E8F0FF]"
            >
              <option value="shift_enter">Shift+Enter</option>
              <option value="enter">Enter</option>
              <option value="strip_trailing_enter">No Auto-Enter</option>
            </select>
            <button
              type="submit"
              className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg border border-[#368BFF]/50 bg-[#223552] px-2.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#2B4368] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Rule</span>
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
