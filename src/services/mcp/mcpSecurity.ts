import net from 'node:net';
import type { McpToolPermission } from '../../types/kitsu.ts';

export interface UrlValidationResult {
  ok: boolean;
  normalizedUrl?: string;
  isLocalhost?: boolean;
  error?: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  '169.254.169.254',
  '0.0.0.0',
  '::',
  '[::]',
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function isBlockedPrivateOrMetadataIpv4(ip: string): { blocked: boolean; isLoopback: boolean; reason?: string } {
  const num = ipv4ToInt(ip);
  if (num === null) return { blocked: true, isLoopback: false, reason: 'Invalid IPv4 address.' };
  const first = (num >>> 24) & 0xff;
  const second = (num >>> 16) & 0xff;

  if (first === 127) {
    return { blocked: false, isLoopback: true };
  }
  if (first === 169 && second === 254) {
    return { blocked: true, isLoopback: false, reason: 'Link-local / cloud metadata IP addresses are blocked.' };
  }
  if (first === 0) {
    return { blocked: true, isLoopback: false, reason: 'Unspecified network address 0.0.0.0/8 is blocked.' };
  }
  if (first === 10) {
    return { blocked: true, isLoopback: false, reason: 'Private RFC1918 network addresses (10.0.0.0/8) are blocked.' };
  }
  if (first === 172 && second >= 16 && second <= 31) {
    return { blocked: true, isLoopback: false, reason: 'Private RFC1918 network addresses (172.16.0.0/12) are blocked.' };
  }
  if (first === 192 && second === 168) {
    return { blocked: true, isLoopback: false, reason: 'Private RFC1918 network addresses (192.168.0.0/16) are blocked.' };
  }
  if (first === 100 && second >= 64 && second <= 127) {
    return { blocked: true, isLoopback: false, reason: 'Shared CGNAT addresses (100.64.0.0/10) are blocked.' };
  }
  if (first >= 224) {
    return { blocked: true, isLoopback: false, reason: 'Multicast or reserved IP addresses are blocked.' };
  }
  return { blocked: false, isLoopback: false };
}

function isBlockedPrivateOrMetadataIp(host: string): { blocked: boolean; isLoopback: boolean; reason?: string } {
  const cleanHost = host.replace(/^\[|\]$/g, '').toLowerCase();
  const ipVer = net.isIP(cleanHost);
  if (ipVer === 4) {
    return isBlockedPrivateOrMetadataIpv4(cleanHost);
  }
  if (ipVer === 6) {
    if (cleanHost === '::1' || cleanHost === '0:0:0:0:0:0:0:1') {
      return { blocked: false, isLoopback: true };
    }
    if (cleanHost === '::' || cleanHost === '0:0:0:0:0:0:0:0') {
      return { blocked: true, isLoopback: false, reason: 'Unspecified IPv6 address is blocked.' };
    }
    if (cleanHost.startsWith('::ffff:')) {
      const mapped = cleanHost.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isBlockedPrivateOrMetadataIpv4(mapped);
      }
    }
    if (/^(fc|fd)[0-9a-f]{2}:/i.test(cleanHost)) {
      return { blocked: true, isLoopback: false, reason: 'Private IPv6 ULA addresses are blocked.' };
    }
    if (/^fe[89ab][0-9a-f]:/i.test(cleanHost)) {
      return { blocked: true, isLoopback: false, reason: 'Link-local IPv6 addresses are blocked.' };
    }
  }
  return { blocked: false, isLoopback: false };
}

export function validateMcpServerUrl(
  rawUrl: string,
  options?: { allowLocalHttp?: boolean }
): UrlValidationResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'MCP server URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format. Expected https://... or http://localhost:...' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: `Unsupported URL protocol "${parsed.protocol}". Only https:// or http://localhost is allowed.` };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs with embedded credentials are not allowed. Use the Authentication fields instead.' };
  }

  const hostLower = parsed.hostname.toLowerCase();
  if (!hostLower || BLOCKED_HOSTNAMES.has(hostLower) || hostLower.endsWith('.internal')) {
    return { ok: false, error: 'Internal or cloud metadata hostnames are blocked for security.' };
  }

  const isNamedLocalhost = hostLower === 'localhost' || hostLower.endsWith('.localhost');
  const ipCheck = isBlockedPrivateOrMetadataIp(hostLower);
  if (ipCheck.blocked) {
    return { ok: false, error: ipCheck.reason || 'Private network URLs are blocked.' };
  }

  const isLocalhost = isNamedLocalhost || ipCheck.isLoopback;
  const allowLocalHttp = options?.allowLocalHttp !== false;

  if (parsed.protocol === 'http:') {
    if (!isLocalhost || !allowLocalHttp) {
      return { ok: false, error: 'Plain http:// is only allowed for localhost/127.0.0.1. Remote MCP servers must use https://.' };
    }
  }

  return {
    ok: true,
    normalizedUrl: parsed.toString(),
    isLocalhost,
  };
}

const SENSITIVE_KEY_RE =
  /token|secret|password|passphrase|authorization|auth_header|bearer|cookie|api[-_]?key|credential|private_key|client_secret/i;

function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > 5) return '[Truncated]';
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    let scrubbed = value
      .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 [REDACTED]')
      .replace(/\b(sk-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{16,}|ghp_[A-Za-z0-9]{10,}|gho_[A-Za-z0-9]{10,}|ghu_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|xox[bp]-[A-Za-z0-9-]{10,})/g, '[REDACTED_SECRET]');
    return scrubbed.length > 320 ? `${scrubbed.slice(0, 320)}...` : scrubbed;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeValue(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 30);
    for (const [k, v] of entries) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeValue(v, depth + 1);
      }
    }
    return out;
  }

  return String(value);
}

export function redactSensitiveData(input: unknown, maxLength = 800): string {
  try {
    const sanitized = sanitizeValue(input, 0);
    const json = typeof sanitized === 'string' ? sanitized : JSON.stringify(sanitized);
    if (json.length <= maxLength) return json;
    return `${json.slice(0, maxLength)}...`;
  } catch {
    return '[Unserializable]';
  }
}

const DESTRUCTIVE_OR_MUTATING_RE =
  /\b(delete|remove|drop|destroy|purge|erase|wipe|truncate|send|post|email|mail|message|reply|comment|tweet|publish|create|write|save|insert|upsert|update|edit|patch|put|modify|append|execute|run|eval|exec|shell|bash|terminal|cmd|powershell|transfer|pay|charge|refund|invoice|merge|close|reopen|revoke|invite|grant|deploy|restart|kill|shutdown|upload|chmod|chown)\b/i;

const READ_ONLY_PREFIX_RE =
  /^(get|list|read|search|find|fetch|query|view|show|check|count|status|ping|inspect|lookup|describe|resolve|preview|browse|discover|analyze|calculate|convert|whoami|me|info)(_|$|-)/i;

export function classifyMcpToolSensitivity(
  toolName: string,
  description: string,
  annotations?: Record<string, unknown> | null
): { isSensitive: boolean; defaultPermission: McpToolPermission; reason: string } {
  const ann = annotations && typeof annotations === 'object' ? annotations : {};

  if (ann.destructiveHint === true) {
    return {
      isSensitive: true,
      defaultPermission: 'ask',
      reason: 'Marked destructive by MCP server annotations.',
    };
  }

  if (ann.readOnlyHint === true) {
    return {
      isSensitive: false,
      defaultPermission: 'allow',
      reason: 'Marked read-only by MCP server annotations.',
    };
  }

  const normalizedName = (toolName || '').trim().toLowerCase();
  const combined = `${normalizedName} ${(description || '').toLowerCase()}`;

  if (DESTRUCTIVE_OR_MUTATING_RE.test(normalizedName.replace(/[_-]+/g, ' '))) {
    return {
      isSensitive: true,
      defaultPermission: 'ask',
      reason: 'Tool name indicates a mutating, messaging, execution, or destructive operation.',
    };
  }

  if (READ_ONLY_PREFIX_RE.test(normalizedName) && !/\b(delete|destroy|exec|shell|transfer|send)\b/i.test(combined)) {
    return {
      isSensitive: false,
      defaultPermission: 'allow',
      reason: 'Read-only lookup or query tool.',
    };
  }

  if (DESTRUCTIVE_OR_MUTATING_RE.test(combined)) {
    return {
      isSensitive: true,
      defaultPermission: 'ask',
      reason: 'Tool description indicates external side effects or state modification.',
    };
  }

  return {
    isSensitive: true,
    defaultPermission: 'ask',
    reason: 'Default confirmation policy for unclassified external MCP tool.',
  };
}
