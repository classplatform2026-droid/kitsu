import type { ClipboardTextKind } from '../types/kitsu';

const SENSITIVE_CLIPBOARD_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/i,
  /\bAIza[0-9A-Za-z\-_]{25,}\b/,
  /\bsk-[0-9A-Za-z\-_]{20,}\b/,
  /\bghp_[0-9A-Za-z]{20,}\b/,
  /\bgithub_pat_[0-9A-Za-z_]{20,}\b/,
  /\bBearer\s+[A-Za-z0-9\-._~+/]+=*\b/i,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  /\b(?:password|passwd|secret_key|api_key|private_key|otp)\s*[:=]\s*\S+/i,
];

const ERROR_OR_STACK_RX =
  /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|Error:|Exception|ENOENT|ECONNREFUSED|UnhandledRejection|Traceback|at\s+\S+\s+\(.*:\d+:\d+\))\b/i;

const CODE_SYNTAX_RX =
  /(?:const\s+\w+\s*=|let\s+\w+\s*=|function\s+\w+\s*\(|import\s+.*from\s+['"]|export\s+(?:default|async|function|const)|=>\s*\{|<\w+[\s\S]*\/?>|def\s+\w+\(|class\s+\w+)/;

export interface ClipboardClassificationResult {
  eligible: boolean;
  reason?: string;
  normalizedText: string;
  preview: string;
  kind: ClipboardTextKind;
}

export function classifyClipboardText(rawText: string): ClipboardClassificationResult {
  const normalizedText = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!normalizedText) {
    return { eligible: false, reason: 'empty', normalizedText: '', preview: '', kind: 'text' };
  }

  if (normalizedText.length < 6) {
    return {
      eligible: false,
      reason: 'too_short',
      normalizedText,
      preview: normalizedText,
      kind: 'text',
    };
  }

  if (normalizedText.length > 12000) {
    return {
      eligible: false,
      reason: 'too_long',
      normalizedText: normalizedText.slice(0, 12000),
      preview: `${normalizedText.slice(0, 117)}...`,
      kind: 'text',
    };
  }

  if (/^[\d\s.,+\-*/=:%()]+$/.test(normalizedText)) {
    return {
      eligible: false,
      reason: 'numeric_only',
      normalizedText,
      preview: normalizedText.slice(0, 120),
      kind: 'text',
    };
  }

  // Single bare URL or local Windows/Unix file path with no prose does not need translation/grammar
  if (
    /^(?:https?:\/\/\S+|[A-Za-z]:\\[^\n]+|\/(?:home|Users|var|etc|app)\/[^\s\n]+)$/i.test(
      normalizedText
    )
  ) {
    return {
      eligible: false,
      reason: 'bare_path_or_url',
      normalizedText,
      preview: normalizedText.slice(0, 120),
      kind: 'text',
    };
  }

  for (const rx of SENSITIVE_CLIPBOARD_PATTERNS) {
    if (rx.test(normalizedText)) {
      return {
        eligible: false,
        reason: 'sensitive_secret',
        normalizedText: '',
        preview: '',
        kind: 'text',
      };
    }
  }

  const singleLine = normalizedText.replace(/\s+/g, ' ').trim();
  const preview = singleLine.length > 118 ? `${singleLine.slice(0, 115)}...` : singleLine;

  let kind: ClipboardTextKind = 'text';
  if (ERROR_OR_STACK_RX.test(normalizedText)) {
    kind = 'error';
  } else if (CODE_SYNTAX_RX.test(normalizedText)) {
    kind = 'code';
  } else if (/[\u0980-\u09FF]/.test(normalizedText)) {
    kind = 'bengali';
  } else if (/[A-Za-z]{2,}/.test(normalizedText)) {
    kind = 'english';
  }

  return {
    eligible: true,
    normalizedText,
    preview,
    kind,
  };
}
