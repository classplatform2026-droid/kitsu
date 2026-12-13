export interface DeskRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type DeskPerchEdgeZone = 'titlebar' | 'top-workarea' | 'none';

export interface DeskFoxTelemetry {
  isPerched: boolean;
  edgeZone: DeskPerchEdgeZone;
  targetWindowLabel: string | null;
  gazeOffset: { x: number; y: number };
  cursorDistancePx: number;
  cursorPlayHeat: number;
  isCursorPlaying: boolean;
  curiosityTilt: number;
  pointerSpeedPxPerSec: number;
}

export interface PerchCalculationInput {
  targetWindow: (DeskRect & { isMinimized?: boolean; title?: string }) | null;
  companionSize: { width: number; height: number; characterSize: number };
  workArea: DeskRect;
  displayBounds?: DeskRect;
  anchorRatio?: number;
}

export interface PerchCalculationResult {
  canPerch: boolean;
  x: number;
  y: number;
  edgeZone: DeskPerchEdgeZone;
  reason?: string;
}

export function sanitizeWindowAppLabel(rawTitle?: string | null, processName?: string | null): string | null {
  const proc = (processName || '').replace(/\.exe$/i, '').trim();
  const title = (rawTitle || '').trim();
  const lower = `${proc} ${title}`.toLowerCase();

  if (!lower.trim()) return null;
  if (lower.includes('chrome')) return 'Chrome';
  if (lower.includes('msedge') || lower.includes('edge')) return 'Edge';
  if (lower.includes('firefox')) return 'Firefox';
  if (lower.includes('brave')) return 'Brave';
  if (lower.includes('code') || lower.includes('visual studio code')) return 'VS Code';
  if (lower.includes('explorer')) return 'Explorer';
  if (lower.includes('notepad')) return 'Notepad';
  if (lower.includes('terminal') || lower.includes('powershell') || lower.includes('cmd')) return 'Terminal';
  if (lower.includes('spotify')) return 'Spotify';
  if (lower.includes('discord')) return 'Discord';
  if (lower.includes('vlc')) return 'VLC';

  if (proc) {
    return proc.slice(0, 24);
  }
  const parts = title.split(/\s[-–—|]\s/);
  const tail = parts[parts.length - 1] || title;
  return tail.trim().slice(0, 24) || null;
}

export function isFullscreenExclusiveWindow(
  target: DeskRect,
  workArea: DeskRect,
  displayBounds?: DeskRect
): boolean {
  if (!displayBounds) return false;
  const coversDisplayWidth = target.width >= displayBounds.width - 4;
  const coversDisplayHeight = target.height >= displayBounds.height - 4;
  const startsAtOrigin =
    Math.abs(target.x - displayBounds.x) <= 4 && Math.abs(target.y - displayBounds.y) <= 4;
  const hasTaskbarDifference =
    displayBounds.height > workArea.height + 6 || displayBounds.width > workArea.width + 6;
  return coversDisplayWidth && coversDisplayHeight && startsAtOrigin && hasTaskbarDifference;
}

export function computeWindowPerchPosition(
  input: PerchCalculationInput
): PerchCalculationResult {
  const { targetWindow, companionSize, workArea, displayBounds } = input;
  const fallback = {
    canPerch: false,
    x: workArea.x,
    y: workArea.y,
    edgeZone: 'none' as const,
  };

  if (!targetWindow || targetWindow.isMinimized) {
    return { ...fallback, reason: 'no_visible_window' };
  }
  if (targetWindow.width < 240 || targetWindow.height < 160) {
    return { ...fallback, reason: 'window_too_small' };
  }
  if (isFullscreenExclusiveWindow(targetWindow, workArea, displayBounds)) {
    return { ...fallback, reason: 'fullscreen_paused' };
  }

  const ratio =
    typeof input.anchorRatio === 'number' && Number.isFinite(input.anchorRatio)
      ? Math.max(0.14, Math.min(0.88, input.anchorRatio))
      : 0.8;

  const minX = Math.max(workArea.x, targetWindow.x + 8);
  const maxX = Math.min(
    workArea.x + workArea.width - companionSize.width,
    targetWindow.x + targetWindow.width - companionSize.width - 8
  );

  const desiredX = targetWindow.x + targetWindow.width * ratio - companionSize.width / 2;
  const clampedX =
    maxX >= minX
      ? Math.round(Math.max(minX, Math.min(maxX, desiredX)))
      : Math.round(
          Math.max(
            workArea.x,
            Math.min(workArea.x + workArea.width - companionSize.width, desiredX)
          )
        );

  // Dangling feet hang ~16% of character size below Kitsu's body base onto the window titlebar
  const feetOverhangPx = Math.round(Math.max(14, Math.min(44, companionSize.characterSize * 0.16)));
  const titlebarDesiredY = targetWindow.y + feetOverhangPx - companionSize.height;

  if (titlebarDesiredY >= workArea.y - 6) {
    const maxY = Math.max(workArea.y, workArea.y + workArea.height - companionSize.height);
    return {
      canPerch: true,
      x: clampedX,
      y: Math.round(Math.max(workArea.y, Math.min(maxY, titlebarDesiredY))),
      edgeZone: 'titlebar',
    };
  }

  // Window is maximized or near top of monitor — perch right at top workArea edge
  return {
    canPerch: true,
    x: clampedX,
    y: Math.round(workArea.y),
    edgeZone: 'top-workarea',
  };
}

export interface CursorPlayTrackerState {
  prevX: number | null;
  prevY: number | null;
  prevAtMs: number;
  smoothSpeed: number;
  heat: number;
}

export function createCursorPlayTrackerState(): CursorPlayTrackerState {
  return {
    prevX: null,
    prevY: null,
    prevAtMs: 0,
    smoothSpeed: 0,
    heat: 0,
  };
}

export function stepCursorPlayTelemetry(params: {
  tracker: CursorPlayTrackerState;
  cursorX: number;
  cursorY: number;
  foxCenterX: number;
  foxCenterY: number;
  nowMs: number;
  enabled: boolean;
}): {
  gazeOffset: { x: number; y: number };
  cursorDistancePx: number;
  cursorPlayHeat: number;
  isCursorPlaying: boolean;
  curiosityTilt: number;
  pointerSpeedPxPerSec: number;
} {
  const { tracker, cursorX, cursorY, foxCenterX, foxCenterY, nowMs, enabled } = params;

  const dx = cursorX - foxCenterX;
  const dy = cursorY - foxCenterY;
  const dist = Math.hypot(dx, dy);
  const safeDist = dist || 1;

  if (!enabled) {
    tracker.prevX = cursorX;
    tracker.prevY = cursorY;
    tracker.prevAtMs = nowMs;
    tracker.smoothSpeed = 0;
    tracker.heat = 0;
    return {
      gazeOffset: { x: 0, y: 0 },
      cursorDistancePx: Math.round(dist),
      cursorPlayHeat: 0,
      isCursorPlaying: false,
      curiosityTilt: 0,
      pointerSpeedPxPerSec: 0,
    };
  }

  const dtSec =
    tracker.prevAtMs > 0 ? Math.max(0.016, Math.min(0.5, (nowMs - tracker.prevAtMs) / 1000)) : 0.08;
  const stepDist =
    tracker.prevX !== null && tracker.prevY !== null
      ? Math.hypot(cursorX - tracker.prevX, cursorY - tracker.prevY)
      : 0;
  const rawSpeed = stepDist / dtSec;

  tracker.prevX = cursorX;
  tracker.prevY = cursorY;
  tracker.prevAtMs = nowMs;
  tracker.smoothSpeed = tracker.smoothSpeed * 0.55 + Math.min(3000, rawSpeed) * 0.45;

  // Decay heat smoothly over time, then boost when cursor moves or hovers nearby
  const decay = Math.max(0, 1 - dtSec * 0.65);
  let nextHeat = tracker.heat * decay;

  if (dist < 250 && stepDist > 4) {
    const proximityWeight = 1 - Math.min(1, dist / 250);
    const speedFactor = Math.min(1, tracker.smoothSpeed / 650);
    nextHeat = Math.min(1, nextHeat + (0.14 + speedFactor * 0.28) * (0.4 + proximityWeight * 0.6));
  } else if (dist < 130) {
    nextHeat = Math.min(0.58, Math.max(nextHeat, 0.34));
  }

  tracker.heat = Number(nextHeat.toFixed(3));

  const gazeStrength = Math.min(1, dist / 240);
  const gazeOffset = {
    x: Number(((dx / safeDist) * 3.4 * gazeStrength).toFixed(2)),
    y: Number(((dy / safeDist) * 2.6 * gazeStrength).toFixed(2)),
  };

  const horizontalBias = Math.max(-1, Math.min(1, dx / 180));
  const curiosityTilt = Number((horizontalBias * (3.2 + tracker.heat * 4.8)).toFixed(2));

  return {
    gazeOffset,
    cursorDistancePx: Math.round(dist),
    cursorPlayHeat: tracker.heat,
    isCursorPlaying: tracker.heat >= 0.42,
    curiosityTilt,
    pointerSpeedPxPerSec: Math.round(tracker.smoothSpeed),
  };
}
