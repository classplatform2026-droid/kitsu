export interface SensitivityCheckResult {
  hasSecret: boolean;
  secretReason: string | null;
  hasSensitivePii: boolean;
  piiReason: string | null;
}

const SECRET_PATTERNS: Array<{ rx: RegExp; label: string }> = [
  { rx: /\bAIza[0-9A-Za-z_-]{20,}\b/, label: 'Gemini/Google API key' },
  { rx: /\bsk-(?:proj-|live-|test-)?[0-9A-Za-z_-]{16,}\b/, label: 'Secret API key' },
  { rx: /\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{20,}\b/, label: 'GitHub token' },
  { rx: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/i, label: 'Bearer auth token' },
  { rx: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/, label: 'JWT token' },
  { rx: /-----BEGIN\s+(?:RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY-----/i, label: 'Private key' },
  {
    rx: /\b(?:my\s+)?(?:password|passcode|pin\s*code|otp|api\s*key|secret\s*key|access\s*token|refresh\s*token)\s*(?:is|=|:)\s*\S{4,}/i,
    label: 'Credential or password assignment',
  },
];

const PII_PATTERNS: Array<{ rx: RegExp; label: string }> = [
  { rx: /\b(?:\d[ -]*?){13,16}\b/, label: 'Payment card or bank account number' },
  { rx: /\b\d{3}-\d{2}-\d{4}\b/, label: 'National/SSN identifier' },
  { rx: /\b(?:nid|passport)\s*(?:no|number|#|:|is)?\s*[A-Z0-9-]{6,}\b/i, label: 'Government ID number' },
  {
    rx: /(?:\+\d{1,3}[\s.-]?\d{6,12}|\b(?:\+88)?01[3-9]\d{8}\b|\b(?:\(\d{3,4}\)|\d{3,4})[\s.-]\d{3,4}[\s.-]\d{4}\b|(?:phone|mobile|cell|whatsapp|contact)\s*(?:no|number|#|:|is)?\s*\+?\d[\d\s-]{6,14}\d)/i,
    label: 'Phone number',
  },
  { rx: /\b(?:my\s+)?(?:home\s+address|street\s+address)\s*(?:is|:)\s*.{6,}/i, label: 'Home address' },
  { rx: /\b(?:medical\s+diagnosis|prescription|blood\s+pressure|diabetes)\b/i, label: 'Health/medical context' },
];

export function checkMemorySensitivity(text: string): SensitivityCheckResult {
  for (const p of SECRET_PATTERNS) {
    if (p.rx.test(text)) {
      return {
        hasSecret: true,
        secretReason: p.label,
        hasSensitivePii: true,
        piiReason: p.label,
      };
    }
  }
  for (const p of PII_PATTERNS) {
    if (p.rx.test(text)) {
      return {
        hasSecret: false,
        secretReason: null,
        hasSensitivePii: true,
        piiReason: p.label,
      };
    }
  }
  return {
    hasSecret: false,
    secretReason: null,
    hasSensitivePii: false,
    piiReason: null,
  };
}

export function redactSecrets(text: string): string {
  let out = text;
  for (const p of SECRET_PATTERNS) {
    const flags = p.rx.flags.includes('g') ? p.rx.flags : `${p.rx.flags}g`;
    out = out.replace(new RegExp(p.rx.source, flags), '[REDACTED_SECRET]');
  }
  return out;
}

export function estimateTokens(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return Math.ceil(cleaned.length / 4);
}
