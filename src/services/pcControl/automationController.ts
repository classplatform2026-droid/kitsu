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
  targetProcessName?: string;
  targetHwnd?: string;
}): Promise<{
  ok: boolean;
  typedLocally: boolean;
  nonDesktop?: boolean;
  blockedPassword?: boolean;
  charCount: number;
  targetWindow?: string;
  methodUsed?: 'clipboard' | 'unicode' | 'preview';
  newlineMode?: 'enter' | 'shift_enter' | 'strip_trailing_enter';
  clipboardPreserved?: boolean;
  undoId?: string;
  errorBangla?: string;
}> {
  const { performHybridCursorType } = await import('./cursorHelperBridge.ts');
  const result = await performHybridCursorType({
    text: params.text,
    targetHwnd: params.targetHwnd,
    targetPid: params.targetPid,
    targetWindowTitle: params.targetWindowTitle,
    targetProcessName: params.targetProcessName,
    injectionMode: 'hybrid',
  });
  return {
    ok: result.ok,
    typedLocally: result.typedLocally,
    nonDesktop: result.nonDesktop,
    blockedPassword: result.blockedPassword,
    charCount: result.charCount,
    targetWindow: result.targetWindow,
    methodUsed: result.methodUsed,
    newlineMode: result.newlineMode,
    clipboardPreserved: result.clipboardPreserved,
    undoId: result.undoId,
    errorBangla: result.errorBangla,
  };
}
