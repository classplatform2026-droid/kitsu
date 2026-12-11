import type { ClientTimeContext, ClientWorkbenchSnapshot } from '../types/kitsu';

let cachedWorkbenchSnapshot: ClientWorkbenchSnapshot | null = null;

export function setClientWorkbenchSnapshot(snapshot: ClientWorkbenchSnapshot): void {
  cachedWorkbenchSnapshot = snapshot;
}

function resolveLiveWorkbenchSnapshot(): ClientWorkbenchSnapshot | undefined {
  if (!cachedWorkbenchSnapshot) return undefined;
  const nowMs = Date.now();
  const snap: ClientWorkbenchSnapshot = {};

  if (cachedWorkbenchSnapshot.timer) {
    const t = cachedWorkbenchSnapshot.timer;
    const rem =
      t.status === 'running' && t.targetEndMs !== null
        ? Math.max(0, Math.ceil((t.targetEndMs - nowMs) / 1000))
        : t.remainingSeconds;
    snap.timer = {
      ...t,
      remainingSeconds: rem,
    };
  }

  if (cachedWorkbenchSnapshot.stopwatch) {
    const sw = cachedWorkbenchSnapshot.stopwatch;
    const elapsed =
      sw.status === 'running' && sw.startedAtMs !== null
        ? Math.max(0, nowMs - sw.startedAtMs)
        : sw.elapsedMs;
    snap.stopwatch = {
      ...sw,
      elapsedMs: elapsed,
    };
  }

  return snap;
}

export function getClientTimeContext(now = new Date()): ClientTimeContext {
  let timeZone = 'UTC';
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    timeZone = 'UTC';
  }

  let localDateTime = now.toString();
  try {
    localDateTime = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      timeZone,
    }).format(now);
  } catch {
    localDateTime = now.toLocaleString();
  }

  return {
    iso: now.toISOString(),
    localDateTime,
    timeZone,
    // Standard JS getTimezoneOffset returns minutes behind UTC (e.g. -360 for +06:00).
    // Store signed UTC offset minutes (e.g. +360 for Asia/Dhaka) for clarity.
    utcOffsetMinutes: -now.getTimezoneOffset(),
    workbench: resolveLiveWorkbenchSnapshot(),
  };
}
