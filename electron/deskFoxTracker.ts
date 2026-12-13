import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { screen } from 'electron';
import type { BrowserWindow } from 'electron';
import {
  computeWindowPerchPosition,
  createCursorPlayTrackerState,
  sanitizeWindowAppLabel,
  stepCursorPlayTelemetry,
  type DeskFoxTelemetry,
  type DeskPerchEdgeZone,
  type DeskRect,
} from '../src/services/companion/deskFoxEngine';
import { clampBoundsToWorkArea, markProgrammaticWindowAdjust } from './windows/companionWindow';

const execFileAsync = promisify(execFile);

interface NativeWindowSnapshot {
  pid: number;
  x: number;
  y: number;
  width: number;
  height: number;
  isMinimized: boolean;
  appLabel: string | null;
}

const WIN_FOREGROUND_BOUNDS_PS = `
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public struct KITSU_RECT {
  public int Left;
  public int Top;
  public int Right;
  public int Bottom;
}
public class KitsuWinBounds {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out KITSU_RECT rect);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hWnd, int attr, out KITSU_RECT rect, int cbAttribute);
}
"@
$h = [KitsuWinBounds]::GetForegroundWindow()
if ($h -eq [IntPtr]::Zero) { exit 0 }
$min = [KitsuWinBounds]::IsIconic($h)
$pidOut = 0
[KitsuWinBounds]::GetWindowThreadProcessId($h, [ref]$pidOut) | Out-Null
$rect = New-Object KITSU_RECT
$hr = [KitsuWinBounds]::DwmGetWindowAttribute($h, 9, [ref]$rect, [System.Runtime.InteropServices.Marshal]::SizeOf([type][KITSU_RECT]))
if ($hr -ne 0) {
  [KitsuWinBounds]::GetWindowRect($h, [ref]$rect) | Out-Null
}
$sb = New-Object System.Text.StringBuilder 128
[KitsuWinBounds]::GetWindowText($h, $sb, 128) | Out-Null
$proc = Get-Process -Id $pidOut -ErrorAction SilentlyContinue
@{
  pid = [int]$pidOut
  left = $rect.Left
  top = $rect.Top
  right = $rect.Right
  bottom = $rect.Bottom
  minimized = [bool]$min
  title = $sb.ToString()
  processName = if ($proc) { $proc.ProcessName } else { "" }
} | ConvertTo-Json -Compress
`;

const ENCODED_FOREGROUND_SCRIPT = Buffer.from(WIN_FOREGROUND_BOUNDS_PS, 'utf16le').toString('base64');

async function getForeignForegroundWindowBounds(): Promise<NativeWindowSnapshot | null> {
  if (process.platform !== 'win32') return null;

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', ENCODED_FOREGROUND_SCRIPT],
      {
        timeout: 1800,
        windowsHide: true,
        maxBuffer: 512 * 1024,
      }
    );
    const trimmed = stdout.trim();
    if (!trimmed) return null;

    const parsed = JSON.parse(trimmed) as {
      pid?: number;
      left?: number;
      top?: number;
      right?: number;
      bottom?: number;
      minimized?: boolean;
      title?: string;
      processName?: string;
    };

    if (!parsed || typeof parsed.pid !== 'number') return null;
    // Never snap onto Kitsu's own companion/main windows
    if (parsed.pid === process.pid) return null;

    const rawLeft = Number(parsed.left);
    const rawTop = Number(parsed.top);
    const rawRight = Number(parsed.right);
    const rawBottom = Number(parsed.bottom);
    if (
      !Number.isFinite(rawLeft) ||
      !Number.isFinite(rawTop) ||
      !Number.isFinite(rawRight) ||
      !Number.isFinite(rawBottom)
    ) {
      return null;
    }

    const physW = Math.round(rawRight - rawLeft);
    const physH = Math.round(rawBottom - rawTop);
    if (physW < 120 || physH < 80) return null;

    const dipRect = screen.screenToDipRect(null, {
      x: Math.round(rawLeft),
      y: Math.round(rawTop),
      width: physW,
      height: physH,
    });

    return {
      pid: parsed.pid,
      x: dipRect.x,
      y: dipRect.y,
      width: dipRect.width,
      height: dipRect.height,
      isMinimized: Boolean(parsed.minimized),
      appLabel: sanitizeWindowAppLabel(parsed.title, parsed.processName),
    };
  } catch {
    return null;
  }
}

export interface DeskFoxTrackerHandle {
  setWindowSittingEnabled: (enabled: boolean) => void;
  setCursorPlayEnabled: (enabled: boolean) => void;
  setUserDragging: (dragging: boolean) => void;
  setCardExpanded: (expanded: boolean) => void;
  notifyManualMove: (bounds: DeskRect) => void;
  snapNow: () => Promise<boolean>;
  destroy: () => void;
}

export function createDeskFoxTracker(params: {
  getCompanionWindow: () => BrowserWindow | null;
  getCharacterSize: () => number;
  initialWindowSittingEnabled: boolean;
  initialCursorPlayEnabled: boolean;
}): DeskFoxTrackerHandle {
  let windowSittingEnabled = params.initialWindowSittingEnabled;
  let cursorPlayEnabled = params.initialCursorPlayEnabled;
  let isDragging = false;
  let isCardExpanded = false;
  let manualPauseUntil = 0;
  let anchorRatio = 0.8;
  let destroyed = false;

  let isPerched = false;
  let edgeZone: DeskPerchEdgeZone = 'none';
  let targetWindowLabel: string | null = null;
  let lastTargetWindow: NativeWindowSnapshot | null = null;
  let windowPollInFlight = false;
  let lastCursorEmitSig = '';
  const cursorTracker = createCursorPlayTrackerState();

  const emitTelemetry = (telemetry: DeskFoxTelemetry) => {
    const compWin = params.getCompanionWindow();
    if (!compWin || compWin.isDestroyed()) return;
    compWin.webContents.send('kitsu:desk-fox-telemetry', telemetry);
  };

  const applyPerchToWindow = (target: NativeWindowSnapshot | null, force = false): boolean => {
    const compWin = params.getCompanionWindow();
    if (!compWin || compWin.isDestroyed() || !compWin.isVisible()) {
      isPerched = false;
      edgeZone = 'none';
      return false;
    }

    if (!windowSittingEnabled) {
      isPerched = false;
      edgeZone = 'none';
      return false;
    }

    if (!force && (isDragging || isCardExpanded || Date.now() < manualPauseUntil)) {
      return isPerched;
    }

    if (!target) {
      isPerched = false;
      edgeZone = 'none';
      return false;
    }

    const compBounds = compWin.getBounds();
    const display = screen.getDisplayMatching({
      x: target.x,
      y: target.y,
      width: target.width,
      height: target.height,
    });

    const perch = computeWindowPerchPosition({
      targetWindow: target,
      companionSize: {
        width: compBounds.width,
        height: compBounds.height,
        characterSize: params.getCharacterSize(),
      },
      workArea: display.workArea,
      displayBounds: display.bounds,
      anchorRatio,
    });

    if (!perch.canPerch) {
      isPerched = false;
      edgeZone = 'none';
      return false;
    }

    const clamped = clampBoundsToWorkArea(perch.x, perch.y, compBounds.width, compBounds.height);
    const dx = Math.abs(clamped.x - compBounds.x);
    const dy = Math.abs(clamped.y - compBounds.y);
    if (dx > 3 || dy > 3) {
      markProgrammaticWindowAdjust(compWin, 320);
      compWin.setBounds(clamped);
    }

    isPerched = true;
    edgeZone = perch.edgeZone;
    targetWindowLabel = target.appLabel;
    return true;
  };

  const pollActiveWindow = async (force = false) => {
    if (destroyed || windowPollInFlight) return;
    const compWin = params.getCompanionWindow();
    if (!compWin || compWin.isDestroyed() || !compWin.isVisible()) {
      isPerched = false;
      edgeZone = 'none';
      return;
    }
    if (!windowSittingEnabled) {
      if (isPerched) {
        isPerched = false;
        edgeZone = 'none';
      }
      return;
    }

    windowPollInFlight = true;
    try {
      const snapshot = await getForeignForegroundWindowBounds();
      if (snapshot) {
        lastTargetWindow = snapshot;
        applyPerchToWindow(snapshot, force);
      } else {
        isPerched = false;
        edgeZone = 'none';
        targetWindowLabel = null;
      }
    } finally {
      windowPollInFlight = false;
    }
  };

  const windowTimer = setInterval(() => {
    void pollActiveWindow(false);
  }, 1100);

  const cursorTimer = setInterval(() => {
    if (destroyed) return;
    const compWin = params.getCompanionWindow();
    if (!compWin || compWin.isDestroyed() || !compWin.isVisible()) return;
    if (isDragging) return;

    const compBounds = compWin.getBounds();
    const charSize = params.getCharacterSize();
    const foxCenterX = compBounds.x + compBounds.width / 2;
    const foxCenterY = compBounds.y + compBounds.height - charSize * 0.56;
    const cursor = screen.getCursorScreenPoint();

    const step = stepCursorPlayTelemetry({
      tracker: cursorTracker,
      cursorX: cursor.x,
      cursorY: cursor.y,
      foxCenterX,
      foxCenterY,
      nowMs: Date.now(),
      enabled: cursorPlayEnabled,
    });

    const sig = `${isPerched ? 1 : 0}:${edgeZone}:${targetWindowLabel || ''}:${step.gazeOffset.x}:${step.gazeOffset.y}:${step.cursorPlayHeat > 0.05 ? step.cursorPlayHeat.toFixed(1) : '0'}`;
    if (sig === lastCursorEmitSig) return;
    lastCursorEmitSig = sig;

    emitTelemetry({
      isPerched,
      edgeZone,
      targetWindowLabel,
      gazeOffset: step.gazeOffset,
      cursorDistancePx: step.cursorDistancePx,
      cursorPlayHeat: step.cursorPlayHeat,
      isCursorPlaying: step.isCursorPlaying,
      curiosityTilt: step.curiosityTilt,
      pointerSpeedPxPerSec: step.pointerSpeedPxPerSec,
    });
  }, 85);

  return {
    setWindowSittingEnabled: (enabled: boolean) => {
      windowSittingEnabled = Boolean(enabled);
      if (!windowSittingEnabled) {
        isPerched = false;
        edgeZone = 'none';
        targetWindowLabel = null;
        lastCursorEmitSig = '';
      } else {
        manualPauseUntil = 0;
        void pollActiveWindow(true);
      }
    },
    setCursorPlayEnabled: (enabled: boolean) => {
      cursorPlayEnabled = Boolean(enabled);
      lastCursorEmitSig = '';
    },
    setUserDragging: (dragging: boolean) => {
      isDragging = Boolean(dragging);
      if (!dragging) {
        lastCursorEmitSig = '';
      }
    },
    setCardExpanded: (expanded: boolean) => {
      isCardExpanded = Boolean(expanded);
    },
    notifyManualMove: (bounds: DeskRect) => {
      if (!windowSittingEnabled) return;
      if (lastTargetWindow) {
        const expected = computeWindowPerchPosition({
          targetWindow: lastTargetWindow,
          companionSize: {
            width: bounds.width,
            height: bounds.height,
            characterSize: params.getCharacterSize(),
          },
          workArea: screen.getDisplayMatching(bounds).workArea,
          anchorRatio,
        });
        // If user dragged horizontally near the window's top edge, update perch anchor ratio!
        if (expected.canPerch && Math.abs(bounds.y - expected.y) <= 56) {
          const nextRatio =
            (bounds.x + bounds.width / 2 - lastTargetWindow.x) /
            Math.max(1, lastTargetWindow.width);
          anchorRatio = Math.max(0.14, Math.min(0.88, nextRatio));
          manualPauseUntil = Date.now() + 900;
          return;
        }
      }
      // User intentionally moved Kitsu elsewhere on screen — pause auto-perch briefly
      isPerched = false;
      edgeZone = 'none';
      manualPauseUntil = Date.now() + 10000;
    },
    snapNow: async () => {
      manualPauseUntil = 0;
      windowSittingEnabled = true;
      await pollActiveWindow(true);
      return isPerched;
    },
    destroy: () => {
      destroyed = true;
      clearInterval(windowTimer);
      clearInterval(cursorTimer);
    },
  };
}
