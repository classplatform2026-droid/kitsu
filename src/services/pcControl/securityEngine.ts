import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { PendingPcConfirmation } from './types.ts';

const execFileAsync = promisify(execFile);

let emergencyStopped = false;
let emergencyAbortController = new AbortController();

const pendingConfirmations = new Map<string, PendingPcConfirmation>();
const CONFIRMATION_TTL_MS = 5 * 60 * 1000;

export function isEmergencyStopped(): boolean {
  return emergencyStopped;
}

export function getAutomationAbortSignal(): AbortSignal {
  return emergencyAbortController.signal;
}

export function triggerEmergencyStop(): { stoppedAt: string; cancelledCount: number } {
  emergencyStopped = true;
  emergencyAbortController.abort(new Error('Global emergency stop activated by user.'));
  const cancelledCount = pendingConfirmations.size;
  pendingConfirmations.clear();
  return {
    stoppedAt: new Date().toISOString(),
    cancelledCount,
  };
}

export function resetEmergencyStop(): { resumedAt: string } {
  emergencyStopped = false;
  emergencyAbortController = new AbortController();
  return { resumedAt: new Date().toISOString() };
}

export function storePendingConfirmation(
  item: Omit<PendingPcConfirmation, 'id' | 'createdAt' | 'expiresAt'>
): PendingPcConfirmation {
  pruneExpiredConfirmations();
  const now = Date.now();
  const entry: PendingPcConfirmation = {
    ...item,
    id: crypto.randomUUID(),
    createdAt: now,
    expiresAt: now + CONFIRMATION_TTL_MS,
  };
  pendingConfirmations.set(entry.id, entry);
  return entry;
}

export function getPendingConfirmation(id: string): PendingPcConfirmation | null {
  pruneExpiredConfirmations();
  return pendingConfirmations.get(id) ?? null;
}

export function consumePendingConfirmation(id: string): PendingPcConfirmation | null {
  pruneExpiredConfirmations();
  const hit = pendingConfirmations.get(id) ?? null;
  if (hit) pendingConfirmations.delete(id);
  return hit;
}

export function getLatestPendingConfirmation(
  maxAgeMs = 2 * 60 * 1000
): PendingPcConfirmation | null {
  pruneExpiredConfirmations();
  const now = Date.now();
  let latest: PendingPcConfirmation | null = null;
  for (const item of pendingConfirmations.values()) {
    if (now - item.createdAt <= maxAgeMs) {
      if (!latest || item.createdAt > latest.createdAt) {
        latest = item;
      }
    }
  }
  return latest;
}

function pruneExpiredConfirmations(): void {
  const now = Date.now();
  for (const [key, value] of pendingConfirmations.entries()) {
    if (value.expiresAt <= now) {
      pendingConfirmations.delete(key);
    }
  }
}

const SENSITIVE_PATH_PATTERNS: RegExp[] = [
  /[/\\]\.ssh([/\\]|$)/i,
  /[/\\]\.gnupg([/\\]|$)/i,
  /[/\\]\.aws([/\\]|$)/i,
  /[/\\]\.env(\.|$)/i,
  /[/\\]windows[/\\]system32([/\\]|$)/i,
  /[/\\]windows[/\\]syswow64([/\\]|$)/i,
  /[/\\]appdata[/\\]local[/\\]microsoft[/\\]credentials/i,
  /[/\\]sam$/i,
  /[/\\](?:id_rsa|id_ed25519|known_hosts|credentials\.json|token\.json)$/i,
  /(?:private[_-]?key|secret[_-]?key).*\.(?:pem|key|p12|pfx|json|env|txt)$/i,
  /\.(?:kdbx|pem|pfx|p12)$/i,
];

export function isSensitivePath(targetPath: string): boolean {
  const normalized = path.resolve(targetPath);
  return SENSITIVE_PATH_PATTERNS.some((rx) => rx.test(normalized));
}

export function isSensitiveTextInput(text: string): boolean {
  const lower = text.toLowerCase();
  if (/\b(?:password|passcode|pin|otp|api[_-]?key|secret|bearer|token)\b\s*(?:[:=]|is\b)/i.test(lower)) {
    return true;
  }
  if (/(?:sk-[a-zA-Z0-9]{16,}|AIza[a-zA-Z0-9_-]{20,}|ghp_[a-zA-Z0-9]{20,})/.test(text)) {
    return true;
  }
  return false;
}

export function getAllowedUserRoots(approvedFolders: string[]): string[] {
  const home = os.homedir();
  const oneDriveRoot = process.env.OneDrive?.trim() || path.join(home, 'OneDrive');
  const standardCandidates = [
    path.join(home, 'Downloads'),
    path.join(home, 'Desktop'),
    path.join(home, 'Documents'),
    path.join(home, 'Pictures'),
    path.join(home, 'Music'),
    path.join(home, 'Videos'),
    path.join(oneDriveRoot, 'Desktop'),
    path.join(oneDriveRoot, 'Documents'),
    path.join(oneDriveRoot, 'Pictures'),
  ];
  const roots = new Set<string>();
  for (const dir of standardCandidates) {
    if (fs.existsSync(dir)) roots.add(path.resolve(dir));
  }
  for (const folder of approvedFolders) {
    if (folder && folder.trim()) {
      roots.add(path.resolve(folder.trim()));
    }
  }
  return Array.from(roots);
}

export function isPathWithinAllowedRoots(
  candidatePath: string,
  allowedRoots: string[]
): boolean {
  if (!candidatePath || isSensitivePath(candidatePath)) return false;
  const resolved = path.resolve(candidatePath);
  return allowedRoots.some((root) => {
    const resolvedRoot = path.resolve(root);
    return (
      resolved === resolvedRoot ||
      resolved.startsWith(resolvedRoot + path.sep)
    );
  });
}

export function validateScreenCoordinates(
  x: unknown,
  y: unknown
): { valid: boolean; x: number; y: number; error?: string } {
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
    return { valid: false, x: 0, y: 0, error: 'স্ক্রিনের কোঅর্ডিনেট সঠিক নয়।' };
  }
  const rx = Math.round(nx);
  const ry = Math.round(ny);
  if (rx < 0 || ry < 0 || rx > 7680 || ry > 4320) {
    return {
      valid: false,
      x: 0,
      y: 0,
      error: 'স্ক্রিনের কোঅর্ডিনেট অনুমোদিত সীমার বাইরে।',
    };
  }
  return { valid: true, x: rx, y: ry };
}

/**
 * Runs a fixed, parameterized Windows PowerShell script via -EncodedCommand (UTF-16LE)
 * without shell invocation or untrusted string interpolation.
 */
export async function runFixedPowerShell(
  scriptBody: string,
  timeoutMs = 10000,
  options?: { sta?: boolean }
): Promise<{ stdout: string; stderr: string }> {
  if (process.platform !== 'win32') {
    throw new Error('Windows automation bridge requires Windows 10 or Windows 11.');
  }
  if (isEmergencyStopped()) {
    throw new Error('Emergency stop is active.');
  }
  const encoded = Buffer.from(scriptBody, 'utf16le').toString('base64');
  const psArgs = [
    ...(options?.sta ? ['-STA'] : []),
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    encoded,
  ];
  const { stdout, stderr } = await execFileAsync('powershell.exe', psArgs, {
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 2 * 1024 * 1024,
  });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

export async function runSafeBinary(
  binary: string,
  args: string[],
  timeoutMs = 8000
): Promise<{ stdout: string; stderr: string }> {
  if (isEmergencyStopped()) {
    throw new Error('Emergency stop is active.');
  }
  const { stdout, stderr } = await execFileAsync(binary, args, {
    timeout: timeoutMs,
    maxBuffer: 2 * 1024 * 1024,
  });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}
