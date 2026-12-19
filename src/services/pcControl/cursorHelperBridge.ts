import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { isEmergencyStopped, isSensitiveTextInput } from './securityEngine.ts';

export type CursorNewlineMode = 'enter' | 'shift_enter' | 'strip_trailing_enter';
export type CursorInjectionMode = 'hybrid' | 'clipboard' | 'unicode';

export interface AppTypingProfile {
  appKey: string;
  newlineMode: CursorNewlineMode;
  isChatApp: boolean;
  isTerminal: boolean;
  isCodeEditor: boolean;
  isEmailApp: boolean;
  isDocumentApp: boolean;
}

export interface CursorInspectionResult {
  ok: boolean;
  nonDesktop?: boolean;
  hwnd: string;
  pid: number;
  processName: string;
  windowTitle: string;
  controlType: string;
  isPassword: boolean;
  selectedText: string;
  caretRect: { x: number; y: number; width: number; height: number } | null;
  profile: AppTypingProfile;
  latencyMs: number;
  helperMode: 'persistent_win32' | 'preview';
  errorBangla?: string;
}

export interface HybridCursorTypeParams {
  text: string;
  targetHwnd?: string;
  targetPid?: number;
  targetWindowTitle?: string;
  targetProcessName?: string;
  injectionMode?: CursorInjectionMode;
  newlineModeOverride?: CursorNewlineMode;
  allowUndoRecord?: boolean;
}

export interface CursorUndoRecord {
  id: string;
  targetHwnd: string;
  targetPid: number;
  targetWindowTitle: string;
  textPreview: string;
  charCount: number;
  methodUsed: 'clipboard' | 'unicode' | 'preview';
  newlineMode: CursorNewlineMode;
  insertedAt: number;
  expiresAt: number;
  undone: boolean;
}

export interface HybridCursorTypeResult {
  ok: boolean;
  typedLocally: boolean;
  nonDesktop?: boolean;
  blockedPassword?: boolean;
  charCount: number;
  methodUsed: 'clipboard' | 'unicode' | 'preview';
  newlineMode: CursorNewlineMode;
  targetWindow?: string;
  targetHwnd?: string;
  clipboardPreserved: boolean;
  adaptiveDelayMs: number;
  latencyMs: number;
  undoId?: string;
  errorBangla?: string;
}

const CHAT_HINTS = ['whatsapp', 'messenger', 'telegram', 'discord', 'slack', 'teams', 'ms-teams', 'signal', 'viber'];
const TERMINAL_HINTS = ['powershell', 'pwsh', 'cmd', 'windowsterminal', 'wt', 'bash', 'mintty', 'conemu', 'wezterm', 'alacritty', 'terminal'];
const CODE_HINTS = ['code', 'cursor', 'devenv', 'idea', 'webstorm', 'pycharm', 'sublime_text', 'notepad++', 'windsurf', 'zed'];
const EMAIL_HINTS = ['outlook', 'olk', 'thunderbird', 'gmail', 'mail', 'proton mail'];
const DOC_HINTS = ['winword', 'word', 'notepad', 'wordpad', 'soffice', 'libreoffice', 'google docs', 'notion', 'obsidian'];

let lastUndoRecord: CursorUndoRecord | null = null;

export function getLastCursorUndoRecord(nowMs = Date.now()): CursorUndoRecord | null {
  if (!lastUndoRecord) return null;
  if (lastUndoRecord.undone || lastUndoRecord.expiresAt <= nowMs) return null;
  return lastUndoRecord;
}

export function clearLastCursorUndoRecord(): void {
  lastUndoRecord = null;
}

export function resolveAppTypingProfile(params: {
  processName?: string;
  windowTitle?: string;
  targetApp?: string;
}): AppTypingProfile {
  const combined = `${params.processName || ''} ${params.windowTitle || ''} ${params.targetApp || ''}`.toLowerCase();
  const isTerminal = TERMINAL_HINTS.some((h) => combined.includes(h));
  const isChatApp = !isTerminal && CHAT_HINTS.some((h) => combined.includes(h));
  const isCodeEditor = !isTerminal && CODE_HINTS.some((h) => combined.includes(h));
  const isEmailApp = !isTerminal && EMAIL_HINTS.some((h) => combined.includes(h));
  const isDocumentApp = !isTerminal && DOC_HINTS.some((h) => combined.includes(h));

  let appKey = 'general';
  let newlineMode: CursorNewlineMode = 'enter';

  if (isTerminal) {
    appKey = 'terminal';
    newlineMode = 'strip_trailing_enter';
  } else if (isChatApp) {
    appKey = CHAT_HINTS.find((h) => combined.includes(h)) || 'chat';
    newlineMode = 'shift_enter';
  } else if (isCodeEditor) {
    appKey = 'code_editor';
    newlineMode = 'enter';
  } else if (isEmailApp) {
    appKey = 'email';
    newlineMode = 'enter';
  } else if (isDocumentApp) {
    appKey = 'document';
    newlineMode = 'enter';
  }

  return {
    appKey,
    newlineMode,
    isChatApp,
    isTerminal,
    isCodeEditor,
    isEmailApp,
    isDocumentApp,
  };
}

/**
 * Normalizes line endings and applies app-safe newline behavior:
 * - Chat apps (WhatsApp/Messenger/Discord/Slack) split into line segments so lines use Shift+Enter.
 * - Terminals strip trailing newlines so commands are draft-inserted, never auto-executed.
 * - Code editors strip markdown code fences if accidentally included.
 */
export function formatTextForApp(params: {
  text: string;
  newlineMode: CursorNewlineMode;
  stripCodeFences?: boolean;
}): {
  normalizedText: string;
  lines: string[];
  usedShiftEnter: boolean;
} {
  let clean = String(params.text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (params.stripCodeFences) {
    clean = clean.replace(/^```[\w-]*\s*\n?/i, '').replace(/\n?```\s*$/i, '');
  }
  if (params.newlineMode === 'strip_trailing_enter') {
    // Prevent accidental execution of pasted shell commands
    clean = clean.replace(/\n+$/g, '').trimEnd();
  }
  const lines = clean.split('\n');
  const usedShiftEnter = params.newlineMode === 'shift_enter' && lines.length > 1;
  return {
    normalizedText: clean,
    lines,
    usedShiftEnter,
  };
}

/**
 * Computes an adaptive restore wait so slow Electron/Word/Chrome targets finish consuming Ctrl+V
 * before the user's original clipboard (including images/files/HTML) is restored.
 */
export function computeAdaptiveClipboardDelayMs(charCount: number): number {
  const safeLen = Math.max(0, Math.floor(charCount));
  if (safeLen <= 120) return 460;
  if (safeLen <= 600) return 560;
  if (safeLen <= 1500) return 700;
  return 880;
}

// ---------- Persistent Windows Win32 + UI Automation JSON-RPC Helper ----------

const PERSISTENT_AGENT_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;

public static class KitsuCursorNative {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();

  public const uint INPUT_KEYBOARD = 1;
  public const uint KEYEVENTF_KEYUP = 0x0002;
  public const uint KEYEVENTF_UNICODE = 0x0004;
  public const ushort VK_CONTROL = 0x11;
  public const ushort VK_SHIFT = 0x10;
  public const ushort VK_RETURN = 0x0D;
  public const ushort VK_V = 0x56;
  public const ushort VK_Z = 0x5A;

  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT {
    public uint type;
    public InputUnion U;
  }

  [StructLayout(LayoutKind.Explicit)]
  public struct InputUnion {
    [FieldOffset(0)] public KEYBDINPUT ki;
    [FieldOffset(0)] public MOUSEINPUT mi;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct KEYBDINPUT {
    public ushort wVk;
    public ushort wScan;
    public uint dwFlags;
    public uint time;
    public IntPtr dwExtraInfo;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct MOUSEINPUT {
    public int dx;
    public int dy;
    public uint mouseData;
    public uint dwFlags;
    public uint time;
    public IntPtr dwExtraInfo;
  }

  [DllImport("user32.dll", SetLastError=true)]
  public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

  private static INPUT MakeKey(ushort vk, ushort scan, uint flags) {
    INPUT inp = new INPUT();
    inp.type = INPUT_KEYBOARD;
    inp.U.ki.wVk = vk;
    inp.U.ki.wScan = scan;
    inp.U.ki.dwFlags = flags;
    inp.U.ki.time = 0;
    inp.U.ki.dwExtraInfo = IntPtr.Zero;
    return inp;
  }

  public static bool SendChord(ushort modifier, ushort key) {
    INPUT[] inputs = new INPUT[] {
      MakeKey(modifier, 0, 0),
      MakeKey(key, 0, 0),
      MakeKey(key, 0, KEYEVENTF_KEYUP),
      MakeKey(modifier, 0, KEYEVENTF_KEYUP)
    };
    return SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT))) == inputs.Length;
  }

  public static bool SendUnicodeText(string text) {
    if (string.IsNullOrEmpty(text)) return true;
    int len = text.Length;
    INPUT[] inputs = new INPUT[len * 2];
    int idx = 0;
    for (int i = 0; i < len; i++) {
      ushort code = text[i];
      inputs[idx++] = MakeKey(0, code, KEYEVENTF_UNICODE);
      inputs[idx++] = MakeKey(0, code, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP);
    }
    return SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT))) > 0;
  }

  public static void FocusWindowRobust(IntPtr hWnd) {
    if (hWnd == IntPtr.Zero) return;
    if (IsIconic(hWnd)) { ShowWindowAsync(hWnd, 9); }
    uint targetPid;
    uint targetTid = GetWindowThreadProcessId(hWnd, out targetPid);
    uint curTid = GetCurrentThreadId();
    bool attached = false;
    try {
      if (targetTid != 0 && targetTid != curTid) {
        attached = AttachThreadInput(curTid, targetTid, true);
      }
      SetForegroundWindow(hWnd);
    } finally {
      if (attached) { AttachThreadInput(curTid, targetTid, false); }
    }
  }
}
"@

function Get-ClipboardSnapshot {
  $snap = @{ hadData = $false; formats = @{} }
  try {
    $dataObj = [System.Windows.Forms.Clipboard]::GetDataObject()
    if ($null -ne $dataObj) {
      $snap.hadData = $true
      foreach ($fmt in $dataObj.GetFormats($false)) {
        try {
          $val = $dataObj.GetData($fmt, $false)
          if ($null -ne $val) {
            $snap.formats[$fmt] = $val
          }
        } catch {}
      }
    }
  } catch {}
  return $snap
}

function Restore-ClipboardSnapshot($snap) {
  try {
    if ($snap -and $snap.hadData -and $snap.formats.Count -gt 0) {
      $restoreObj = New-Object System.Windows.Forms.DataObject
      foreach ($k in $snap.formats.Keys) {
        try { $restoreObj.SetData($k, $snap.formats[$k]) } catch {}
      }
      [System.Windows.Forms.Clipboard]::SetDataObject($restoreObj, $true, 4, 40)
    }
  } catch {}
}

function Get-FocusedMeta {
  $fg = [KitsuCursorNative]::GetForegroundWindow()
  $sb = New-Object System.Text.StringBuilder 512
  [KitsuCursorNative]::GetWindowText($fg, $sb, 512) | Out-Null
  $title = $sb.ToString()
  $procId = 0
  [KitsuCursorNative]::GetWindowThreadProcessId($fg, [ref]$procId) | Out-Null
  $procName = ""
  if ($procId -gt 0) {
    try { $procName = (Get-Process -Id $procId -ErrorAction SilentlyContinue).ProcessName } catch {}
  }

  $isPassword = $false
  $controlType = ""
  $selectedText = ""
  $rect = $null
  try {
    $el = [System.Windows.Automation.AutomationElement]::FocusedElement
    if ($null -ne $el) {
      $isPassword = [bool]$el.Current.IsPassword
      $ct = $el.Current.ControlType
      if ($null -ne $ct) { $controlType = $ct.ProgrammaticName -replace '^ControlType\.', '' }
      $br = $el.Current.BoundingRectangle
      if ($br -and -not [double]::IsInfinity($br.X) -and $br.Width -gt 0 -and $br.Height -gt 0) {
        $rect = @{
          x = [int][Math]::Round($br.X)
          y = [int][Math]::Round($br.Y)
          width = [int][Math]::Round($br.Width)
          height = [int][Math]::Round($br.Height)
        }
      }
      if (-not $isPassword) {
        $pat = $null
        if ($el.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$pat)) {
          $sel = $pat.GetSelection()
          if ($sel -and $sel.Length -gt 0) {
            $txt = $sel[0].GetText(2000)
            if ($txt) { $selectedText = $txt }
          }
        }
      }
    }
  } catch {}

  return @{
    hwnd = "$($fg.ToInt64())"
    pid = [int]$procId
    processName = $procName
    windowTitle = $title
    controlType = $controlType
    isPassword = $isPassword
    selectedText = $selectedText
    caretRect = $rect
  }
}

[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $req = $null
  try {
    $req = $line | ConvertFrom-Json
    $id = "$($req.id)"
    $op = "$($req.op)"

    if ($op -eq 'ping') {
      @{ id = $id; ok = $true; op = 'ping' } | ConvertTo-Json -Compress | Write-Output
      continue
    }

    if ($op -eq 'inspect') {
      $meta = Get-FocusedMeta
      $meta.id = $id
      $meta.ok = $true
      $meta | ConvertTo-Json -Compress -Depth 5 | Write-Output
      continue
    }

    if ($op -eq 'undo') {
      $hwndVal = 0L
      if ($req.hwnd -and [Int64]::TryParse("$($req.hwnd)", [ref]$hwndVal) -and $hwndVal -ne 0L) {
        [KitsuCursorNative]::FocusWindowRobust([IntPtr]$hwndVal)
        Start-Sleep -Milliseconds 70
      }
      $sent = [KitsuCursorNative]::SendChord([KitsuCursorNative]::VK_CONTROL, [KitsuCursorNative]::VK_Z)
      @{ id = $id; ok = [bool]$sent } | ConvertTo-Json -Compress | Write-Output
      continue
    }

    if ($op -eq 'type') {
      $hwndVal = 0L
      if ($req.hwnd -and [Int64]::TryParse("$($req.hwnd)", [ref]$hwndVal) -and $hwndVal -ne 0L) {
        [KitsuCursorNative]::FocusWindowRobust([IntPtr]$hwndVal)
        Start-Sleep -Milliseconds 90
      } elseif ($req.pid -and [int]$req.pid -gt 0) {
        $p = Get-Process -Id ([int]$req.pid) -ErrorAction SilentlyContinue
        if ($p -and $p.MainWindowHandle -ne 0) {
          [KitsuCursorNative]::FocusWindowRobust($p.MainWindowHandle)
          Start-Sleep -Milliseconds 90
        }
      }

      $meta = Get-FocusedMeta
      if ($meta.isPassword) {
        @{ id = $id; ok = $false; blockedPassword = $true; windowTitle = $meta.windowTitle; hwnd = $meta.hwnd } | ConvertTo-Json -Compress | Write-Output
        continue
      }

      $mode = "$($req.mode)"
      $useShiftEnter = [bool]$req.useShiftEnter
      $delayMs = [int]$req.delayMs
      if ($delayMs -lt 250) { $delayMs = 460 }
      $bytes = [System.Convert]::FromBase64String("$($req.textB64)")
      $fullText = [System.Text.Encoding]::UTF8.GetString($bytes)

      $methodUsed = 'clipboard'
      $clipboardPreserved = $false

      if ($mode -eq 'unicode') {
        $methodUsed = 'unicode'
        $segments = $fullText -split "\`r?\`n"
        for ($i = 0; $i -lt $segments.Length; $i++) {
          if ($segments[$i].Length -gt 0) {
            [void][KitsuCursorNative]::SendUnicodeText($segments[$i])
          }
          if ($i -lt $segments.Length - 1) {
            if ($useShiftEnter) {
              [void][KitsuCursorNative]::SendChord([KitsuCursorNative]::VK_SHIFT, [KitsuCursorNative]::VK_RETURN)
            } else {
              [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
            }
            Start-Sleep -Milliseconds 20
          }
        }
      } else {
        $snap = Get-ClipboardSnapshot
        try {
          if ($useShiftEnter) {
            $segments = $fullText -split "\`r?\`n"
            for ($i = 0; $i -lt $segments.Length; $i++) {
              if ($segments[$i].Length -gt 0) {
                [System.Windows.Forms.Clipboard]::SetText($segments[$i])
                Start-Sleep -Milliseconds 40
                $okPaste = [KitsuCursorNative]::SendChord([KitsuCursorNative]::VK_CONTROL, [KitsuCursorNative]::VK_V)
                if (-not $okPaste -and $mode -eq 'hybrid') {
                  $methodUsed = 'unicode'
                  [void][KitsuCursorNative]::SendUnicodeText($segments[$i])
                }
                Start-Sleep -Milliseconds 130
              }
              if ($i -lt $segments.Length - 1) {
                [void][KitsuCursorNative]::SendChord([KitsuCursorNative]::VK_SHIFT, [KitsuCursorNative]::VK_RETURN)
                Start-Sleep -Milliseconds 35
              }
            }
            Start-Sleep -Milliseconds $delayMs
          } else {
            $winText = $fullText -replace "\`r?\`n", "\`r\`n"
            [System.Windows.Forms.Clipboard]::SetText($winText)
            Start-Sleep -Milliseconds 50
            $okPaste = [KitsuCursorNative]::SendChord([KitsuCursorNative]::VK_CONTROL, [KitsuCursorNative]::VK_V)
            if (-not $okPaste -and $mode -eq 'hybrid') {
              $methodUsed = 'unicode'
              [void][KitsuCursorNative]::SendUnicodeText($fullText)
            }
            Start-Sleep -Milliseconds $delayMs
          }
        } finally {
          Restore-ClipboardSnapshot $snap
          $clipboardPreserved = [bool]$snap.hadData
        }
      }

      @{
        id = $id
        ok = $true
        methodUsed = $methodUsed
        clipboardPreserved = $clipboardPreserved
        windowTitle = $meta.windowTitle
        processName = $meta.processName
        hwnd = $meta.hwnd
      } | ConvertTo-Json -Compress | Write-Output
      continue
    }

    @{ id = $id; ok = $false; error = "Unknown op: $op" } | ConvertTo-Json -Compress | Write-Output
  } catch {
    $errId = if ($req -and $req.id) { "$($req.id)" } else { "" }
    @{ id = $errId; ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress | Write-Output
  }
}
`;

interface PendingRpc {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

class PersistentWin32CursorWorker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<string, PendingRpc>();
  private rl: readline.Interface | null = null;

  public isRunning(): boolean {
    return Boolean(this.proc && !this.proc.killed && this.proc.exitCode === null);
  }

  private ensureStarted(): void {
    if (this.isRunning()) return;
    if (process.platform !== 'win32') {
      throw new Error('Persistent Win32 cursor worker requires Windows 10/11.');
    }

    const encoded = Buffer.from(PERSISTENT_AGENT_SCRIPT, 'utf16le').toString('base64');
    const child = spawn(
      'powershell.exe',
      ['-STA', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      }
    );
    this.proc = child;

    const rl = readline.createInterface({ input: child.stdout });
    this.rl = rl;
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) return;
      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        const id = typeof parsed.id === 'string' ? parsed.id : '';
        if (!id) return;
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        clearTimeout(entry.timer);
        entry.resolve(parsed);
      } catch {
        // ignore non-JSON stdout lines
      }
    });

    const cleanup = () => {
      if (this.rl) {
        this.rl.close();
        this.rl = null;
      }
      this.proc = null;
      for (const [, entry] of this.pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error('Win32 cursor helper stopped.'));
      }
      this.pending.clear();
    };

    child.once('exit', cleanup);
    child.once('error', cleanup);
    child.unref?.();
  }

  public async send(
    payload: Record<string, unknown>,
    timeoutMs = 12000
  ): Promise<Record<string, unknown>> {
    this.ensureStarted();
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Win32 cursor helper request timed out.'));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.proc!.stdin.write(`${JSON.stringify({ ...payload, id })}\n`, 'utf8');
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error('Failed writing to Win32 helper stdin.'));
      }
    });
  }

  public dispose(): void {
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.kill();
      } catch {
        // ignore kill failures
      }
    }
    this.proc = null;
  }
}

const cursorWorker = new PersistentWin32CursorWorker();

export function getCursorHelperStatus(): {
  platform: NodeJS.Platform;
  nativeSupported: boolean;
  workerRunning: boolean;
  helperMode: 'persistent_win32' | 'preview';
} {
  const nativeSupported = process.platform === 'win32';
  return {
    platform: process.platform,
    nativeSupported,
    workerRunning: nativeSupported && cursorWorker.isRunning(),
    helperMode: nativeSupported ? 'persistent_win32' : 'preview',
  };
}

export function disposeCursorHelper(): void {
  cursorWorker.dispose();
}

export async function inspectActiveCursor(): Promise<CursorInspectionResult> {
  const start = Date.now();
  if (process.platform !== 'win32') {
    const profile = resolveAppTypingProfile({});
    return {
      ok: true,
      nonDesktop: true,
      hwnd: '',
      pid: 0,
      processName: 'preview',
      windowTitle: 'Active Desktop App (Preview)',
      controlType: 'Edit',
      isPassword: false,
      selectedText: '',
      caretRect: null,
      profile,
      latencyMs: Date.now() - start,
      helperMode: 'preview',
    };
  }

  try {
    const res = await cursorWorker.send({ op: 'inspect' }, 6000);
    const processName = String(res.processName || '');
    const windowTitle = String(res.windowTitle || '');
    const profile = resolveAppTypingProfile({ processName, windowTitle });
    const rawRect = res.caretRect as Record<string, unknown> | null;
    const caretRect =
      rawRect &&
      typeof rawRect.x === 'number' &&
      typeof rawRect.y === 'number' &&
      typeof rawRect.width === 'number' &&
      typeof rawRect.height === 'number'
        ? {
            x: rawRect.x,
            y: rawRect.y,
            width: rawRect.width,
            height: rawRect.height,
          }
        : null;

    return {
      ok: Boolean(res.ok),
      hwnd: String(res.hwnd || ''),
      pid: Number(res.pid) || 0,
      processName,
      windowTitle,
      controlType: String(res.controlType || ''),
      isPassword: Boolean(res.isPassword),
      selectedText: Boolean(res.isPassword) ? '' : String(res.selectedText || '').slice(0, 2000),
      caretRect,
      profile,
      latencyMs: Date.now() - start,
      helperMode: 'persistent_win32',
    };
  } catch (err) {
    return {
      ok: false,
      hwnd: '',
      pid: 0,
      processName: '',
      windowTitle: '',
      controlType: '',
      isPassword: false,
      selectedText: '',
      caretRect: null,
      profile: resolveAppTypingProfile({}),
      latencyMs: Date.now() - start,
      helperMode: 'persistent_win32',
      errorBangla:
        err instanceof Error ? `কার্সার তথ্য পাওয়া যায়নি: ${err.message}` : 'কার্সার তথ্য পাওয়া যায়নি।',
    };
  }
}

export async function performHybridCursorType(
  params: HybridCursorTypeParams
): Promise<HybridCursorTypeResult> {
  const start = Date.now();
  const profile = resolveAppTypingProfile({
    processName: params.targetProcessName,
    windowTitle: params.targetWindowTitle,
  });
  const newlineMode = params.newlineModeOverride || profile.newlineMode;
  const formatted = formatTextForApp({
    text: params.text,
    newlineMode,
    stripCodeFences: profile.isCodeEditor || profile.isTerminal,
  });
  const cleaned = formatted.normalizedText.slice(0, 3000);
  const adaptiveDelayMs = computeAdaptiveClipboardDelayMs(cleaned.length);

  if (isEmergencyStopped()) {
    return {
      ok: false,
      typedLocally: false,
      charCount: 0,
      methodUsed: 'preview',
      newlineMode,
      clipboardPreserved: false,
      adaptiveDelayMs,
      latencyMs: Date.now() - start,
      errorBangla: 'জরুরি স্টপ চালু আছে, অটো-টাইপিং বন্ধ রাখা হয়েছে।',
    };
  }

  if (!cleaned.trim()) {
    return {
      ok: false,
      typedLocally: false,
      charCount: 0,
      methodUsed: 'preview',
      newlineMode,
      clipboardPreserved: false,
      adaptiveDelayMs,
      latencyMs: Date.now() - start,
      errorBangla: 'টাইপ করার মতো কোনো লেখা তৈরি হয়নি।',
    };
  }

  if (isSensitiveTextInput(cleaned)) {
    return {
      ok: false,
      typedLocally: false,
      charCount: 0,
      methodUsed: 'preview',
      newlineMode,
      clipboardPreserved: false,
      adaptiveDelayMs,
      latencyMs: Date.now() - start,
      errorBangla: 'নিরাপত্তার জন্য পাসওয়ার্ড, পিন বা সিক্রেট কী অটো-টাইপ করা অনুমোদিত নয়।',
    };
  }

  if (process.platform !== 'win32') {
    return {
      ok: false,
      typedLocally: false,
      nonDesktop: true,
      charCount: cleaned.length,
      methodUsed: 'preview',
      newlineMode,
      targetWindow: params.targetWindowTitle || 'Active App',
      clipboardPreserved: true,
      adaptiveDelayMs,
      latencyMs: Date.now() - start,
      errorBangla: 'সরাসরি Windows অ্যাপে অটো-টাইপ করতে Windows 10/11 ডেস্কটপ বা Local Bridge প্রয়োজন।',
    };
  }

  const mode: CursorInjectionMode = params.injectionMode || 'hybrid';
  const b64 = Buffer.from(cleaned, 'utf8').toString('base64');

  const res = await cursorWorker.send(
    {
      op: 'type',
      mode,
      hwnd: params.targetHwnd || '',
      pid: params.targetPid || 0,
      textB64: b64,
      useShiftEnter: formatted.usedShiftEnter,
      delayMs: adaptiveDelayMs,
    },
    14000
  );

  if (res.blockedPassword) {
    return {
      ok: false,
      typedLocally: false,
      blockedPassword: true,
      charCount: cleaned.length,
      methodUsed: 'preview',
      newlineMode,
      targetWindow: String(res.windowTitle || params.targetWindowTitle || 'Password Field'),
      targetHwnd: String(res.hwnd || params.targetHwnd || ''),
      clipboardPreserved: true,
      adaptiveDelayMs,
      latencyMs: Date.now() - start,
      errorBangla: 'নিরাপত্তার জন্য পাসওয়ার্ড বক্সে কিৎসু কখনো অটো-টাইপ করে না।',
    };
  }

  if (!res.ok) {
    return {
      ok: false,
      typedLocally: false,
      charCount: cleaned.length,
      methodUsed: 'preview',
      newlineMode,
      clipboardPreserved: true,
      adaptiveDelayMs,
      latencyMs: Date.now() - start,
      errorBangla: String(res.error || 'অটো-টাইপ সম্পন্ন করা যায়নি।'),
    };
  }

  const methodUsed = res.methodUsed === 'unicode' ? 'unicode' : 'clipboard';
  const resolvedHwnd = String(res.hwnd || params.targetHwnd || '');
  const resolvedWindow = String(res.windowTitle || params.targetWindowTitle || 'Active Window');

  let undoId: string | undefined;
  if (params.allowUndoRecord !== false) {
    undoId = crypto.randomUUID();
    const now = Date.now();
    lastUndoRecord = {
      id: undoId,
      targetHwnd: resolvedHwnd,
      targetPid: params.targetPid || 0,
      targetWindowTitle: resolvedWindow,
      textPreview: cleaned.slice(0, 120),
      charCount: cleaned.length,
      methodUsed,
      newlineMode,
      insertedAt: now,
      expiresAt: now + 30_000,
      undone: false,
    };
  }

  return {
    ok: true,
    typedLocally: true,
    charCount: cleaned.length,
    methodUsed,
    newlineMode,
    targetWindow: resolvedWindow,
    targetHwnd: resolvedHwnd,
    clipboardPreserved: Boolean(res.clipboardPreserved),
    adaptiveDelayMs,
    latencyMs: Date.now() - start,
    undoId,
  };
}

export async function undoLastCursorInsertion(undoId?: string): Promise<{
  ok: boolean;
  targetWindow?: string;
  errorBangla?: string;
}> {
  if (isEmergencyStopped()) {
    return { ok: false, errorBangla: 'জরুরি স্টপ চালু আছে।' };
  }
  const rec = getLastCursorUndoRecord();
  if (!rec) {
    return { ok: false, errorBangla: 'Undo করার মতো সাম্প্রতিক কোনো অটো-টাইপ নেই।' };
  }
  if (undoId && rec.id !== undoId) {
    return { ok: false, errorBangla: 'এই Undo টোকেনটির মেয়াদ শেষ হয়ে গেছে।' };
  }
  if (process.platform !== 'win32') {
    rec.undone = true;
    return {
      ok: true,
      targetWindow: rec.targetWindowTitle,
    };
  }

  const res = await cursorWorker.send({ op: 'undo', hwnd: rec.targetHwnd }, 6000);
  if (!res.ok) {
    return { ok: false, errorBangla: 'টার্গেট অ্যাপে Undo (Ctrl+Z) পাঠানো যায়নি।' };
  }
  rec.undone = true;
  return { ok: true, targetWindow: rec.targetWindowTitle };
}
