import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  getGeminiKeyPool,
  getStoredSettingJson,
  setStoredSettingJson,
} from '../../../database/db.ts';
import type { CursorInjectionMode, CursorNewlineMode } from './cursorHelperBridge.ts';
import { resolveAppTypingProfile } from './cursorHelperBridge.ts';
import { isSensitiveTextInput } from './securityEngine.ts';

const CURSOR_PREFS_KEY = 'cursor_typing_prefs_v1';

export type CursorCommandAction =
  | 'compose'
  | 'dictate'
  | 'rewrite'
  | 'formal'
  | 'casual'
  | 'fix_grammar'
  | 'translate_en'
  | 'translate_bn'
  | 'shorten'
  | 'reply';

export type CursorTonePreset =
  | 'formal'
  | 'casual'
  | 'concise'
  | 'professional'
  | 'code_comment';

export type CursorHotkeyPreset =
  | 'Alt+Space'
  | 'CommandOrControl+Alt+Space'
  | 'CommandOrControl+Shift+Space';

export interface AppToneRule {
  id: string;
  appPattern: string;
  label: string;
  tone: CursorTonePreset;
  language: 'auto' | 'bangla' | 'english';
  newlineMode: CursorNewlineMode;
  enabled: boolean;
}

export interface CursorTypingPrefs {
  hotkeyEnabled: boolean;
  globalHotkey: CursorHotkeyPreset;
  defaultMode: 'preview' | 'instant';
  defaultInjection: CursorInjectionMode;
  polishVoiceFillers: boolean;
  autoAppRules: boolean;
  appToneRules: AppToneRule[];
}

export interface CursorDraftResult {
  ok: boolean;
  action: CursorCommandAction;
  draftText: string;
  language: 'bangla' | 'english';
  toneApplied: CursorTonePreset;
  newlineMode: CursorNewlineMode;
  matchedRuleLabel: string | null;
  usedAi: boolean;
  polishedFromVoice: boolean;
  errorBangla?: string;
}

export const DEFAULT_APP_TONE_RULES: AppToneRule[] = [
  {
    id: 'rule-whatsapp',
    appPattern: 'whatsapp|messenger|telegram',
    label: 'WhatsApp / Messenger / Telegram',
    tone: 'casual',
    language: 'auto',
    newlineMode: 'shift_enter',
    enabled: true,
  },
  {
    id: 'rule-team-chat',
    appPattern: 'discord|slack|teams|ms-teams',
    label: 'Discord / Slack / Teams',
    tone: 'concise',
    language: 'auto',
    newlineMode: 'shift_enter',
    enabled: true,
  },
  {
    id: 'rule-email',
    appPattern: 'gmail|outlook|olk|thunderbird|mail',
    label: 'Gmail / Outlook',
    tone: 'formal',
    language: 'auto',
    newlineMode: 'enter',
    enabled: true,
  },
  {
    id: 'rule-docs',
    appPattern: 'winword|word|docs|notion|obsidian|notepad',
    label: 'Word / Docs / Notepad',
    tone: 'professional',
    language: 'auto',
    newlineMode: 'enter',
    enabled: true,
  },
  {
    id: 'rule-code',
    appPattern: 'code|cursor|windsurf|webstorm|pycharm|zed|devenv',
    label: 'VS Code / Code Editor',
    tone: 'code_comment',
    language: 'english',
    newlineMode: 'enter',
    enabled: true,
  },
  {
    id: 'rule-terminal',
    appPattern: 'powershell|pwsh|cmd|windowsterminal|wt|bash|terminal',
    label: 'Terminal / PowerShell',
    tone: 'concise',
    language: 'english',
    newlineMode: 'strip_trailing_enter',
    enabled: true,
  },
];

const DEFAULT_PREFS: CursorTypingPrefs = {
  hotkeyEnabled: true,
  globalHotkey: 'Alt+Space',
  defaultMode: 'preview',
  defaultInjection: 'hybrid',
  polishVoiceFillers: true,
  autoAppRules: true,
  appToneRules: DEFAULT_APP_TONE_RULES,
};

function sanitizeHotkey(raw: unknown): CursorHotkeyPreset {
  if (
    raw === 'Alt+Space' ||
    raw === 'CommandOrControl+Alt+Space' ||
    raw === 'CommandOrControl+Shift+Space'
  ) {
    return raw;
  }
  return 'Alt+Space';
}

function sanitizeTone(raw: unknown): CursorTonePreset {
  if (
    raw === 'formal' ||
    raw === 'casual' ||
    raw === 'concise' ||
    raw === 'professional' ||
    raw === 'code_comment'
  ) {
    return raw;
  }
  return 'professional';
}

function sanitizeNewlineMode(raw: unknown): CursorNewlineMode {
  if (raw === 'shift_enter' || raw === 'strip_trailing_enter' || raw === 'enter') {
    return raw;
  }
  return 'enter';
}

function sanitizeRule(rule: Partial<AppToneRule>, idx: number): AppToneRule | null {
  const pattern = String(rule.appPattern || '').trim().slice(0, 120);
  const label = String(rule.label || pattern).trim().slice(0, 80);
  if (!pattern || !label) return null;
  const lang =
    rule.language === 'bangla' || rule.language === 'english' ? rule.language : 'auto';
  return {
    id: String(rule.id || `rule-custom-${idx}-${Date.now().toString(36)}`).slice(0, 64),
    appPattern: pattern,
    label,
    tone: sanitizeTone(rule.tone),
    language: lang,
    newlineMode: sanitizeNewlineMode(rule.newlineMode),
    enabled: rule.enabled !== false,
  };
}

export function getCursorTypingPrefs(): CursorTypingPrefs {
  const raw = getStoredSettingJson<Partial<CursorTypingPrefs>>(CURSOR_PREFS_KEY, {});
  const storedRules = Array.isArray(raw.appToneRules) ? raw.appToneRules : null;
  const rules = storedRules
    ? storedRules
        .map((r, i) => sanitizeRule(r, i))
        .filter((r): r is AppToneRule => r !== null)
        .slice(0, 20)
    : DEFAULT_APP_TONE_RULES;

  return {
    hotkeyEnabled: raw.hotkeyEnabled !== false,
    globalHotkey: sanitizeHotkey(raw.globalHotkey),
    defaultMode: raw.defaultMode === 'instant' ? 'instant' : 'preview',
    defaultInjection:
      raw.defaultInjection === 'clipboard' || raw.defaultInjection === 'unicode'
        ? raw.defaultInjection
        : 'hybrid',
    polishVoiceFillers: raw.polishVoiceFillers !== false,
    autoAppRules: raw.autoAppRules !== false,
    appToneRules: rules.length > 0 ? rules : DEFAULT_APP_TONE_RULES,
  };
}

export function updateCursorTypingPrefs(
  patch: Partial<{
    hotkeyEnabled: boolean;
    globalHotkey: CursorHotkeyPreset;
    defaultMode: 'preview' | 'instant';
    defaultInjection: CursorInjectionMode;
    polishVoiceFillers: boolean;
    autoAppRules: boolean;
    appToneRules: AppToneRule[];
    addRule: Partial<AppToneRule>;
    removeRuleId: string;
    toggleRuleId: string;
  }>
): CursorTypingPrefs {
  const current = getCursorTypingPrefs();
  let rules = [...current.appToneRules];

  if (Array.isArray(patch.appToneRules)) {
    const cleaned = patch.appToneRules
      .map((r, i) => sanitizeRule(r, i))
      .filter((r): r is AppToneRule => r !== null)
      .slice(0, 20);
    if (cleaned.length > 0) rules = cleaned;
  }
  if (patch.toggleRuleId) {
    rules = rules.map((r) => (r.id === patch.toggleRuleId ? { ...r, enabled: !r.enabled } : r));
  }
  if (patch.addRule) {
    const created = sanitizeRule(
      {
        ...patch.addRule,
        id: `rule-custom-${Date.now().toString(36)}`,
        enabled: true,
      },
      rules.length
    );
    if (created && rules.length < 20) rules.push(created);
  }
  if (patch.removeRuleId && patch.removeRuleId.startsWith('rule-custom-')) {
    rules = rules.filter((r) => r.id !== patch.removeRuleId);
  }

  const next: CursorTypingPrefs = {
    hotkeyEnabled:
      typeof patch.hotkeyEnabled === 'boolean' ? patch.hotkeyEnabled : current.hotkeyEnabled,
    globalHotkey: patch.globalHotkey ? sanitizeHotkey(patch.globalHotkey) : current.globalHotkey,
    defaultMode:
      patch.defaultMode === 'instant' || patch.defaultMode === 'preview'
        ? patch.defaultMode
        : current.defaultMode,
    defaultInjection:
      patch.defaultInjection === 'clipboard' ||
      patch.defaultInjection === 'unicode' ||
      patch.defaultInjection === 'hybrid'
        ? patch.defaultInjection
        : current.defaultInjection,
    polishVoiceFillers:
      typeof patch.polishVoiceFillers === 'boolean'
        ? patch.polishVoiceFillers
        : current.polishVoiceFillers,
    autoAppRules:
      typeof patch.autoAppRules === 'boolean' ? patch.autoAppRules : current.autoAppRules,
    appToneRules: rules,
  };

  setStoredSettingJson(CURSOR_PREFS_KEY, next);
  return next;
}

export function matchAppToneRule(params: {
  processName?: string;
  windowTitle?: string;
  targetApp?: string;
  rules?: AppToneRule[];
}): AppToneRule | null {
  const haystack = `${params.processName || ''} ${params.windowTitle || ''} ${params.targetApp || ''}`.toLowerCase();
  if (!haystack.trim()) return null;
  const rules = params.rules || DEFAULT_APP_TONE_RULES;
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const tokens = rule.appPattern
      .split('|')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (tokens.some((tok) => haystack.includes(tok))) {
      return rule;
    }
  }
  return null;
}

function detectLanguage(text: string, fallback: 'auto' | 'bangla' | 'english'): 'bangla' | 'english' {
  if (fallback === 'bangla') return 'bangla';
  if (fallback === 'english') return 'english';
  if (/[\u0980-\u09FF]/.test(text)) return 'bangla';
  if (/\b(ami|amr|amar|tumi|tomar|apni|apnar|ajke|kal|koro|dao|ekta|khub|valo|bhalo|bolchi|hobe|korbo|kotha)\b/i.test(text)) {
    return 'bangla';
  }
  return 'english';
}

/**
 * Cleans spoken Bangla/Banglish/English transcripts:
 * - Strips hesitation fillers ("umm", "uh", "উম", "আহ", "ইয়ে", repeated "মানে মানে")
 * - Normalizes whitespace & punctuation spacing
 * - Adds sentence-ending Dari (।) for Bengali or period (.) for English if missing
 */
export function polishSpokenTranscript(
  rawText: string,
  options?: { language?: 'auto' | 'bangla' | 'english'; stripFillers?: boolean }
): string {
  let s = String(rawText || '').trim();
  if (!s) return '';

  const stripFillers = options?.stripFillers !== false;
  if (stripFillers) {
    // Strip leading/mid-sentence English hesitation fillers safely
    s = s.replace(/\b(?:u+m+|u+h+|er+m?|ah+|hmm+|you know|i mean)\b(?:[.,…\s]*)/gi, ' ');
    // Strip common Bengali hesitation fillers when standalone tokens
    s = s.replace(/(^|[\s,])(?:উম+|আহ+|হুম+|ইয়ে|ইয়ে|মানে\s+মানে|এটা\s+এটা)(?=$|[\s,।?!.…])/g, '$1');
    // Remove accidental immediate duplicate words (e.g., "আমি আমি" -> "আমি")
    s = s.replace(/\b([a-zA-Z]+)\s+\1\b/gi, '$1');
    s = s.replace(/([\u0980-\u09FF]{2,})\s+\1(?=\s|$|[।,?!])/g, '$1');
    // Strip leading leftover ellipses and conversational opener fillers
    s = s.replace(/^[.,…\s]+/, '');
    s = s.replace(/^(?:actually|basically|like|well|so)[,.\s…]+/i, '');
  }

  // Normalize spaces & punctuation spacing
  s = s
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+([,।.?!;:])/g, '$1')
    .replace(/([,।?!;:])(?=\S)/g, '$1 ')
    .replace(/^[,.\s…]+/, '')
    .trim();

  if (!s) return '';

  const lang = detectLanguage(s, options?.language || 'auto');
  if (lang === 'english') {
    s = s.charAt(0).toUpperCase() + s.slice(1);
    if (s.split(/\s+/).length >= 3 && !/[.?!]$/.test(s)) {
      s += '.';
    }
  } else {
    if (s.split(/\s+/).length >= 3 && !/[।.?!]$/.test(s)) {
      s += '।';
    }
  }

  return s;
}

function buildDeterministicActionDraft(params: {
  action: CursorCommandAction;
  text: string;
  language: 'bangla' | 'english';
  tone: CursorTonePreset;
}): string {
  const clean = params.text.trim();
  if (!clean) return '';

  if (params.action === 'dictate') {
    return polishSpokenTranscript(clean, { language: params.language, stripFillers: true });
  }
  if (params.action === 'fix_grammar') {
    return polishSpokenTranscript(clean, { language: params.language, stripFillers: true });
  }
  if (params.action === 'shorten') {
    const firstSentence = clean.split(/(?<=[।.?!])\s+/)[0] || clean;
    return firstSentence.length > 160 ? `${firstSentence.slice(0, 157).trim()}...` : firstSentence;
  }
  if (params.action === 'formal' && params.language === 'bangla') {
    const polished = polishSpokenTranscript(clean, { language: 'bangla', stripFillers: true });
    return `আসসালামু আলাইকুম,\n${polished}\n\nধন্যবাদ।`;
  }
  if (params.action === 'formal' && params.language === 'english') {
    const polished = polishSpokenTranscript(clean, { language: 'english', stripFillers: true });
    return `Hello,\n\n${polished}\n\nBest regards,`;
  }
  if (params.action === 'reply' && params.language === 'bangla') {
    return `জি, আপনার বার্তাটি পেয়েছি। বিষয়টি দেখে খুব শীঘ্রই আপনাকে জানাচ্ছি। ধন্যবাদ!`;
  }
  if (params.action === 'reply' && params.language === 'english') {
    return `Thanks for your message! I've noted this and will get back to you shortly.`;
  }
  return polishSpokenTranscript(clean, { language: params.language, stripFillers: true });
}

function buildActionInstruction(params: {
  action: CursorCommandAction;
  language: 'bangla' | 'english';
  tone: CursorTonePreset;
  windowTitle?: string;
}): string {
  const langRule =
    params.action === 'translate_en'
      ? 'Output strictly in natural, fluent English.'
      : params.action === 'translate_bn'
        ? 'Output strictly in natural, clear Bangladeshi Bengali (বাংলা ইউনিকোড).'
        : params.language === 'bangla'
          ? 'Output strictly in natural Bangladeshi Bengali (বাংলা ইউনিকোড).'
          : 'Output strictly in clear, natural English.';

  const toneMap: Record<CursorTonePreset, string> = {
    formal: 'Tone: formal, respectful, polished.',
    professional: 'Tone: clear, polite, professional.',
    casual: 'Tone: warm, friendly, conversational, concise.',
    concise: 'Tone: very brief, direct, no fluff.',
    code_comment: 'Tone: concise technical style suitable for a code editor comment or doc string.',
  };

  const taskMap: Record<CursorCommandAction, string> = {
    compose: 'Write ready-to-insert text fulfilling the user command directly.',
    dictate: 'Clean up this voice transcript: remove filler words (umm, মানে, uh), fix punctuation and grammar, preserve exact meaning.',
    rewrite: 'Rewrite the provided text to be clearer, smoother, and more natural while preserving its original meaning.',
    formal: 'Rewrite the provided text into a polite, formal, respectful message.',
    casual: 'Rewrite the provided text into a friendly, natural, casual tone.',
    fix_grammar: 'Fix spelling, grammar, punctuation, and sentence flow without changing the meaning.',
    translate_en: 'Translate the provided text accurately into natural English.',
    translate_bn: 'Translate the provided text accurately into natural Bangladeshi Bengali.',
    shorten: 'Make the provided text significantly shorter and sharper while keeping the key point.',
    reply: 'Write a polite, concise, directly sendable reply to the provided message.',
  };

  return [
    'You are Kitsu Cursor Writer, producing text that will be typed DIRECTLY at the user cursor in their active desktop app.',
    params.windowTitle ? `Active app/window: ${params.windowTitle}` : '',
    taskMap[params.action],
    toneMap[params.tone],
    langRule,
    'STRICT OUTPUT RULE: Return ONLY the final ready-to-paste text. No markdown fences, no quotes around the whole text, no explanations, no intro/outro. Never output passwords, API keys, or secrets.',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function generateCursorActionDraft(params: {
  action: CursorCommandAction;
  instruction?: string;
  selectedText?: string;
  language?: 'auto' | 'bangla' | 'english';
  targetProcessName?: string;
  targetWindowTitle?: string;
  targetApp?: string;
  toneOverride?: CursorTonePreset;
  preferAi?: boolean;
}): Promise<CursorDraftResult> {
  const prefs = getCursorTypingPrefs();
  const baseText = (params.selectedText || params.instruction || '').trim();
  if (!baseText) {
    return {
      ok: false,
      action: params.action,
      draftText: '',
      language: 'bangla',
      toneApplied: 'professional',
      newlineMode: 'enter',
      matchedRuleLabel: null,
      usedAi: false,
      polishedFromVoice: false,
      errorBangla: 'কমান্ড বা সিলেক্টেড টেক্সট দাও, তাহলেই কিৎসু লিখে দেবে।',
    };
  }

  if (isSensitiveTextInput(baseText)) {
    return {
      ok: false,
      action: params.action,
      draftText: '',
      language: 'bangla',
      toneApplied: 'professional',
      newlineMode: 'enter',
      matchedRuleLabel: null,
      usedAi: false,
      polishedFromVoice: false,
      errorBangla: 'নিরাপত্তার জন্য পাসওয়ার্ড, পিন বা সিক্রেট কী প্রসেস/টাইপ করা অনুমোদিত নয়।',
    };
  }

  const profile = resolveAppTypingProfile({
    processName: params.targetProcessName,
    windowTitle: params.targetWindowTitle,
    targetApp: params.targetApp,
  });
  const matchedRule = prefs.autoAppRules
    ? matchAppToneRule({
        processName: params.targetProcessName,
        windowTitle: params.targetWindowTitle,
        targetApp: params.targetApp,
        rules: prefs.appToneRules,
      })
    : null;

  const toneApplied: CursorTonePreset =
    params.toneOverride ||
    (params.action === 'formal'
      ? 'formal'
      : params.action === 'casual'
        ? 'casual'
        : params.action === 'shorten'
          ? 'concise'
          : matchedRule?.tone || 'professional');

  const newlineMode: CursorNewlineMode = matchedRule?.newlineMode || profile.newlineMode;
  const effectiveLangPref =
    params.action === 'translate_en'
      ? 'english'
      : params.action === 'translate_bn'
        ? 'bangla'
        : params.language && params.language !== 'auto'
          ? params.language
          : matchedRule?.language || 'auto';

  const resolvedLanguage = detectLanguage(baseText, effectiveLangPref);
  const inputForModel =
    params.action === 'dictate' || prefs.polishVoiceFillers
      ? polishSpokenTranscript(baseText, {
          language: effectiveLangPref,
          stripFillers: prefs.polishVoiceFillers,
        })
      : baseText;

  // Fast local path for dictate-polish when fillers were requested and no AI needed
  const deterministic = buildDeterministicActionDraft({
    action: params.action,
    text: inputForModel,
    language: resolvedLanguage,
    tone: toneApplied,
  });

  if (params.preferAi !== false && params.action !== 'dictate') {
    const keys = getGeminiKeyPool();
    const systemInstruction = buildActionInstruction({
      action: params.action,
      language: resolvedLanguage,
      tone: toneApplied,
      windowTitle: params.targetWindowTitle,
    });
    const userBlock = params.selectedText
      ? `${params.instruction ? `Instruction: ${params.instruction}\n\n` : ''}Text:\n${params.selectedText.slice(0, 2800)}`
      : inputForModel.slice(0, 2000);

    for (const apiKey of keys) {
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const response = await Promise.race([
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `${systemInstruction}\n\n${userBlock}`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              maxOutputTokens: 700,
            },
          }),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Cursor draft timeout')), 8000)),
        ]);
        const rawOut = (response.text || '')
          .trim()
          .replace(/^```[\w-]*\s*\n?/i, '')
          .replace(/\n?```\s*$/i, '')
          .trim();
        if (rawOut && !isSensitiveTextInput(rawOut)) {
          return {
            ok: true,
            action: params.action,
            draftText: rawOut.slice(0, 3000),
            language: resolvedLanguage,
            toneApplied,
            newlineMode,
            matchedRuleLabel: matchedRule?.label || null,
            usedAi: true,
            polishedFromVoice: prefs.polishVoiceFillers !== false,
          };
        }
      } catch {
        // fall through to next key or deterministic polish
      }
    }
  }

  return {
    ok: true,
    action: params.action,
    draftText: deterministic,
    language: resolvedLanguage,
    toneApplied,
    newlineMode,
    matchedRuleLabel: matchedRule?.label || null,
    usedAi: false,
    polishedFromVoice: params.action === 'dictate' || prefs.polishVoiceFillers,
  };
}
