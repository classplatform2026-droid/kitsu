import {
  isEmergencyStopped,
  isSensitiveTextInput,
  runFixedPowerShell,
  validateScreenCoordinates,
} from './securityEngine.ts';

export type AllowedShortcut =
  | 'copy'
  | 'paste'
  | 'select_all'
  | 'switch_app'
  | 'undo'
  | 'save'
  | 'find'
  | 'new_tab'
  | 'close_tab'
  | 'fullscreen';

const SHORTCUT_SENDKEYS: Record<AllowedShortcut, string> = {
  copy: '^c',
  paste: '^v',
  select_all: '^a',
  switch_app: '%{TAB}',
  undo: '^z',
  save: '^s',
  find: '^f',
  new_tab: '^t',
  close_tab: '^w',
  fullscreen: '{F11}',
};

export async function performMouseAction(params: {
  action: 'move' | 'left_click' | 'right_click' | 'double_click' | 'scroll';
  x?: number;
  y?: number;
  scrollDirection?: 'up' | 'down';
  scrollAmount?: number;
}): Promise<{ ok: boolean; errorBangla?: string }> {
  if (isEmergencyStopped()) {
    return { ok: false, errorBangla: 'জরুরি স্টপ চালু আছে, মাউস অটোমেশন বন্ধ রাখা হয়েছে।' };
  }

  if (
    params.action === 'move' ||
    (params.x !== undefined && params.y !== undefined)
  ) {
    const check = validateScreenCoordinates(params.x, params.y);
    if (!check.valid) {
      return { ok: false, errorBangla: check.error };
    }
  }

  if (process.platform !== 'win32') {
    return {
      ok: false,
      errorBangla: 'মাউস কন্ট্রোল Windows 10/11 ডেস্কটপ পরিবেশে কাজ করে।',
    };
  }

  const movePart =
    params.x !== undefined && params.y !== undefined
      ? `[KitsuMouse]::SetCursorPos(${Math.round(params.x)}, ${Math.round(params.y)}) | Out-Null;`
      : '';

  const wheelDelta =
    (params.scrollDirection === 'up' ? 1 : -1) *
    Math.min(600, Math.max(120, (params.scrollAmount ?? 3) * 120));

  let actionCall = '';
  if (params.action === 'left_click') {
    actionCall = '[KitsuMouse]::LeftClick();';
  } else if (params.action === 'right_click') {
    actionCall = '[KitsuMouse]::RightClick();';
  } else if (params.action === 'double_click') {
    actionCall = '[KitsuMouse]::LeftClick(); Start-Sleep -Milliseconds 70; [KitsuMouse]::LeftClick();';
  } else if (params.action === 'scroll') {
    actionCall = `[KitsuMouse]::Scroll(${wheelDelta});`;
  }

  const script = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class KitsuMouse {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, int dwData, UIntPtr dwExtraInfo);
  public static void LeftClick() {
    mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
    mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
  }
  public static void RightClick() {
    mouse_event(0x0008, 0, 0, 0, UIntPtr.Zero);
    mouse_event(0x0010, 0, 0, 0, UIntPtr.Zero);
  }
  public static void Scroll(int delta) {
    mouse_event(0x0800, 0, 0, delta, UIntPtr.Zero);
  }
}
"@
${movePart}
${actionCall}
`;
  await runFixedPowerShell(script);
  return { ok: true };
}

export async function performKeyboardType(text: string): Promise<{
  ok: boolean;
  errorBangla?: string;
}> {
  if (isEmergencyStopped()) {
    return { ok: false, errorBangla: 'জরুরি স্টপ চালু আছে।' };
  }
  const cleaned = text.slice(0, 400);
  if (!cleaned.trim()) {
    return { ok: false, errorBangla: 'টাইপ করার মতো কোনো লেখা দেওয়া হয়নি।' };
  }
  if (isSensitiveTextInput(cleaned)) {
    return {
      ok: false,
      errorBangla: 'নিরাপত্তার জন্য পাসওয়ার্ড, পিন বা সিক্রেট কী টাইপ করা অনুমোদিত নয়।',
    };
  }
  if (process.platform !== 'win32') {
    return {
      ok: false,
      errorBangla: 'কীবোর্ড অটোমেশন Windows 10/11 ডেস্কটপ পরিবেশে কাজ করে।',
    };
  }

  // Escape SendKeys special characters safely
  const escaped = cleaned
    .replace(/([+^%~(){}[\]])/g, '{$1}')
    .replace(/'/g, "''");

  await runFixedPowerShell(
    `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${escaped}')`
  );
  return { ok: true };
}

export async function performKeyboardShortcut(shortcut: AllowedShortcut): Promise<{
  ok: boolean;
  errorBangla?: string;
}> {
  if (isEmergencyStopped()) {
    return { ok: false, errorBangla: 'জরুরি স্টপ চালু আছে।' };
  }
  const sendKey = SHORTCUT_SENDKEYS[shortcut];
  if (!sendKey) {
    return { ok: false, errorBangla: 'এই কীবোর্ড শর্টকাটটি অনুমোদিত নয়।' };
  }
  if (process.platform !== 'win32') {
    return {
      ok: false,
      errorBangla: 'কীবোর্ড শর্টকাট Windows 10/11 ডেস্কটপে কাজ করে।',
    };
  }

  await runFixedPowerShell(
    `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${sendKey}')`
  );
  return { ok: true };
}

export async function performSmartClipboardType(params: {
  text: string;
  targetPid?: number;
  targetWindowTitle?: string;
}): Promise<{
  ok: boolean;
  typedLocally: boolean;
  nonDesktop?: boolean;
  charCount: number;
  targetWindow?: string;
  errorBangla?: string;
}> {
  if (isEmergencyStopped()) {
    return {
      ok: false,
      typedLocally: false,
      charCount: 0,
      errorBangla: 'জরুরি স্টপ চালু আছে, অটো-টাইপিং বন্ধ রাখা হয়েছে।',
    };
  }

  const cleaned = String(params.text || '').trim().slice(0, 3000);
  if (!cleaned) {
    return {
      ok: false,
      typedLocally: false,
      charCount: 0,
      errorBangla: 'টাইপ করার মতো কোনো লেখা তৈরি হয়নি।',
    };
  }

  if (isSensitiveTextInput(cleaned)) {
    return {
      ok: false,
      typedLocally: false,
      charCount: 0,
      errorBangla: 'নিরাপত্তার জন্য পাসওয়ার্ড, পিন বা সিক্রেট কী অটো-টাইপ করা অনুমোদিত নয়।',
    };
  }

  if (process.platform !== 'win32') {
    return {
      ok: false,
      typedLocally: false,
      nonDesktop: true,
      charCount: cleaned.length,
      targetWindow: params.targetWindowTitle || 'Active App',
      errorBangla: 'সরাসরি Windows অ্যাপে অটো-টাইপ করতে Windows 10/11 ডেস্কটপ বা Local Bridge প্রয়োজন।',
    };
  }

  const windowsNewlines = cleaned.replace(/\r?\n/g, '\r\n');
  const b64 = Buffer.from(windowsNewlines, 'utf8').toString('base64');
  const safePid =
    typeof params.targetPid === 'number' && Number.isInteger(params.targetPid) && params.targetPid > 0
      ? params.targetPid
      : 0;

  const script = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class KitsuTyperWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
}
"@
$targetPid = ${safePid}
if ($targetPid -gt 0) {
  $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
  if ($proc -and $proc.MainWindowHandle -ne 0) {
    if ([KitsuTyperWin]::IsIconic($proc.MainWindowHandle)) {
      [KitsuTyperWin]::ShowWindowAsync($proc.MainWindowHandle, 9) | Out-Null
    }
    [KitsuTyperWin]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null
    Start-Sleep -Milliseconds 180
  }
}

$fg = [KitsuTyperWin]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder 512
[KitsuTyperWin]::GetWindowText($fg, $sb, 512) | Out-Null
$activeTitle = $sb.ToString()

$hadPrevText = $false
$prevText = ""
try {
  if ([System.Windows.Forms.Clipboard]::ContainsText()) {
    $prevText = [System.Windows.Forms.Clipboard]::GetText()
    $hadPrevText = $true
  }
} catch {}

$bytes = [System.Convert]::FromBase64String('${b64}')
$draftText = [System.Text.Encoding]::UTF8.GetString($bytes)

try {
  [System.Windows.Forms.Clipboard]::SetText($draftText)
  Start-Sleep -Milliseconds 70
  [System.Windows.Forms.SendKeys]::SendWait('^v')
  Start-Sleep -Milliseconds 220
} finally {
  try {
    if ($hadPrevText) {
      [System.Windows.Forms.Clipboard]::SetText($prevText)
    } else {
      [System.Windows.Forms.Clipboard]::Clear()
    }
  } catch {}
}

@{ ok = $true; targetWindow = $activeTitle } | ConvertTo-Json -Compress
`;

  const { stdout } = await runFixedPowerShell(script, 12000, { sta: true });
  let resolvedWindow = params.targetWindowTitle || 'Active Window';
  try {
    const parsed = stdout ? (JSON.parse(stdout) as { targetWindow?: string }) : {};
    if (parsed.targetWindow && parsed.targetWindow.trim()) {
      resolvedWindow = parsed.targetWindow.trim();
    }
  } catch {
    // keep fallback title
  }

  return {
    ok: true,
    typedLocally: true,
    charCount: cleaned.length,
    targetWindow: resolvedWindow,
  };
}
