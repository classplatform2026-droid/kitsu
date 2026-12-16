import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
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

interface NativeWindowSnapshot {
  pid: number;
  x: number;
  y: number;
  width: number;
  height: number;
  isMinimized: boolean;
  appLabel: string | null;
}

const WIN_FOREGROUND_WORKER_PS = `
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
[Console]::Out.WriteLine('READY')
while (($cmd = [Console]::In.ReadLine()) -ne $null) {
  if ($cmd -eq 'EXIT') { break }
  if ($cmd -ne 'POLL') { continue }
  try {
    $h = [KitsuWinBounds]::GetForegroundWindow()
    if ($h -eq [IntPtr]::Zero) {
      [Console]::Out.WriteLine('NULL')
      continue
    }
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
    $json = @{
      pid = [int]$pidOut
      left = $rect.Left
      top = $rect.Top
      right = $rect.Right
      bottom = $rect.Bottom
      minimized = [bool]$min
      title = $sb.ToString()
      processName = if ($proc) { $proc.ProcessName } else { "" }
    } | ConvertTo-Json -Compress
    [Console]::Out.WriteLine($json)
  } catch {
    [Console]::Out.WriteLine('NULL')
  }
}
`;

const ENCODED_WORKER_SCRIPT = Buffer.from(WIN_FOREGROUND_WORKER_PS, 'utf16le').toString('base64');

type ForegroundPollOutcome =
  | { status: 'window'; snapshot: NativeWindowSnapshot }
  | { status: 'self' }
  | { status: 'empty' }
  | { status: 'error' };

class PersistentWinForegroundClient {
  private child: ChildProcessByStdio<Writable, Readable, null> | null = null;
  private ready = false;
  private stdoutBuf = '';
  private pendingResolve: ((line: string | null) => void) | null = null;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  private ensureStarted(): boolean {
    if (this.disposed || process.platform !== 'win32') return false;
    if (this.child && !this.child.killed) return this.ready;

    try {
      const ps = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', ENCODED_WORKER_SCRIPT],
        {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'ignore'],
        }
      );
      this.child = ps;
      this.ready = false;
      this.stdoutBuf = '';

      ps.stdout.setEncoding('utf8');
      ps.stdout.on('data', (chunk: string) => {
        this.stdoutBuf += chunk;
        let idx = this.stdoutBuf.indexOf('\n');
        while (idx !== -1) {
          const line = this.stdoutBuf.slice(0, idx).replace(/\r$/, '').trim();
          this.stdoutBuf = this.stdoutBuf.slice(idx + 1);
          if (line === 'READY') {
            this.ready = true;
          } else if (line && this.pendingResolve) {
            const resolve = this.pendingResolve;
            this.pendingResolve = null;
            if (this.pendingTimer) {
              clearTimeout(this.pendingTimer);
              this.pendingTimer = null;
            }
            resolve(line);
          }
          idx = this.stdoutBuf.indexOf('\n');
        }
      });

      const cleanup = () => {
        if (this.child === ps) {
          this.child = null;
          this.ready = false;
        }
        if (this.pendingResolve) {
          const resolve = this.pendingResolve;
          this.pendingResolve = null;
          if (this.pendingTimer) {
            clearTimeout(this.pendingTimer);
            this.pendingTimer = null;
          }
          resolve(null);
        }
      };

      ps.on('exit', cleanup);
      ps.on('error', cleanup);
    } catch {
      this.child = null;
      this.ready = false;
    }

    return this.ready;
  }

  async poll(): Promise<ForegroundPollOutcome> {
    if (this.disposed || process.platform !== 'win32') return { status: 'empty' };
    const isReady = this.ensureStarted();
    if (!this.child || !isReady) {
      return { status: 'error' };
    }
    if (this.pendingResolve) {
      return { status: 'error' };
    }

    const line = await new Promise<string | null>((resolve) => {
      this.pendingResolve = resolve;
      this.pendingTimer = setTimeout(() => {
        this.pendingTimer = null;
        if (this.pendingResolve) {
          const r = this.pendingResolve;
          this.pendingResolve = null;
          r(null);
        }
      }, 1400);

      try {
        this.child?.stdin.write('POLL\n');
      } catch {
        if (this.pendingTimer) {
          clearTimeout(this.pendingTimer);
          this.pendingTimer = null;
        }
        this.pendingResolve = null;
        resolve(null);
      }
    });

    if (!line) return { status: 'error' };
    if (line === 'NULL') return { status: 'empty' };

    try {
      const parsed = JSON.parse(line) as {
        pid?: number;
        left?: number;
        top?: number;
        right?: number;
        bottom?: number;
        minimized?: boolean;
        title?: string;
        processName?: string;
      };

      if (!parsed || typeof parsed.pid !== 'number') return { status: 'empty' };
      if (parsed.pid === process.pid) return { status: 'self' };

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
        return { status: 'empty' };
      }

      const physW = Math.round(rawRight - rawLeft);
      const physH = Math.round(rawBottom - rawTop);
      if (physW < 120 || physH < 80) return { status: 'empty' };

      const dipRect = screen.screenToDipRect(null, {
        x: Math.round(rawLeft),
        y: Math.round(rawTop),
        width: physW,
        height: physH,
      });

      return {
        status: 'window',
        snapshot: {
          pid: parsed.pid,
          x: dipRect.x,
          y: dipRect.y,
          width: dipRect.width,
          height: dipRect.height,
          isMinimized: Boolean(parsed.minimized),
          appLabel: sanitizeWindowAppLabel(parsed.title, parsed.processName),
        },
      };
    } catch {
      return { status: 'error' };
    }
  }

  destroy(): void {
    this.disposed = true;
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    this.pendingResolve = null;
    if (this.child) {
      try {
        this.child.stdin.write('EXIT\n');
      } catch {
        // ignore write failure during shutdown
      }
      try {
        this.child.kill();
      } catch {
        // ignore kill failure during shutdown
      }
      this.child = null;
    }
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
  let consecutiveEmptyPolls = 0;
  let windowPollInFlight = false;
  let lastCursorEmitSig = '';
  const cursorTracker = createCursorPlayTrackerState();
  const winForegroundClient = new PersistentWinForegroundClient();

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
      markProgrammaticWindowAdjust(compWin, 450);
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
      const outcome = await winForegroundClient.poll();
      if (outcome.status === 'window') {
        consecutiveEmptyPolls = 0;
        lastTargetWindow = outcome.snapshot;
        applyPerchToWindow(outcome.snapshot, force);
      } else if (outcome.status === 'self') {
        // Keep current perch state while user interacts with Kitsu's card/window
        consecutiveEmptyPolls = 0;
      } else if (outcome.status === 'empty') {
        consecutiveEmptyPolls += 1;
        if (consecutiveEmptyPolls >= 2 || force) {
          isPerched = false;
          edgeZone = 'none';
          targetWindowLabel = null;
        }
      } else {
        // Transient worker startup/timeout error — keep last perch unless repeated
        consecutiveEmptyPolls += 1;
        if (consecutiveEmptyPolls >= 4) {
          isPerched = false;
          edgeZone = 'none';
          targetWindowLabel = null;
        }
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
      winForegroundClient.destroy();
    },
  };
}
