import { GoogleGenAI } from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getGeminiKeyPool } from '../../../database/db.ts';
import { runFixedPowerShell, runSafeBinary } from './securityEngine.ts';

export const SCREENSHOT_DIR = path.join(DATA_DIR, 'screenshots');

export function resolveSafeScreenshotPath(filename: string): string {
  const base = path.basename(filename);
  const resolved = path.resolve(SCREENSHOT_DIR, base);
  if (!resolved.startsWith(SCREENSHOT_DIR + path.sep)) {
    throw new Error('Invalid screenshot filename.');
  }
  return resolved;
}

export async function captureLocalScreenshot(): Promise<{
  ok: boolean;
  filename?: string;
  filePath?: string;
  width?: number;
  height?: number;
  errorBangla?: string;
}> {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const filename = `kitsu-screen-${Date.now()}.png`;
  const targetPath = path.join(SCREENSHOT_DIR, filename);

  if (process.platform === 'win32') {
    try {
      const escaped = targetPath.replace(/'/g, "''");
      const script = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$bmp.Save('${escaped}', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
@{ width = $bounds.Width; height = $bounds.Height } | ConvertTo-Json -Compress
`;
      const { stdout } = await runFixedPowerShell(script, 10000);
      if (fs.existsSync(targetPath)) {
        const dims = stdout ? (JSON.parse(stdout) as { width?: number; height?: number }) : {};
        return {
          ok: true,
          filename,
          filePath: targetPath,
          width: dims.width,
          height: dims.height,
        };
      }
    } catch (err) {
      return {
        ok: false,
        errorBangla:
          err instanceof Error ? err.message : 'স্ক্রিনশট নিতে সমস্যা হয়েছে।',
      };
    }
  }

  // Try Linux desktop screenshot utilities if an X11/Wayland display exists
  if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) {
    for (const [bin, args] of [
      ['import', ['-window', 'root', targetPath]],
      ['scrot', [targetPath]],
      ['gnome-screenshot', ['-f', targetPath]],
    ] as Array<[string, string[]]>) {
      try {
        await runSafeBinary(bin, args, 8000);
        if (fs.existsSync(targetPath)) {
          return { ok: true, filename, filePath: targetPath };
        }
      } catch {
        // try next utility
      }
    }
  }

  return {
    ok: false,
    errorBangla:
      'এই হেডলেস সার্ভার পরিবেশে স্ক্রিন ডিসপ্লে নেই; Windows 10/11 ডেস্কটপ অ্যাপে চালালে সাথে সাথে স্ক্রিনশট নেবে।',
  };
}

export async function getActiveWindowInfo(): Promise<{
  ok: boolean;
  title?: string;
  processName?: string;
  errorBangla?: string;
}> {
  if (process.platform === 'win32') {
    const script = `
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class KitsuFg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}
"@
$h = [KitsuFg]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder 512
[KitsuFg]::GetWindowText($h, $sb, 512) | Out-Null
$pidOut = 0
[KitsuFg]::GetWindowThreadProcessId($h, [ref]$pidOut) | Out-Null
$p = Get-Process -Id $pidOut -ErrorAction SilentlyContinue
@{ title = $sb.ToString(); processName = $p.ProcessName } | ConvertTo-Json -Compress
`;
    const { stdout } = await runFixedPowerShell(script);
    const parsed = stdout ? (JSON.parse(stdout) as { title?: string; processName?: string }) : {};
    return {
      ok: true,
      title: parsed.title || 'Unknown Window',
      processName: parsed.processName || 'Unknown',
    };
  }

  if (process.env.DISPLAY) {
    try {
      const { stdout } = await runSafeBinary('xdotool', ['getactivewindow', 'getwindowname']);
      return { ok: true, title: stdout || 'Active Window', processName: 'desktop' };
    } catch {
      // fall through
    }
  }

  return {
    ok: false,
    errorBangla: 'Windows 10/11 ডেস্কটপে চালালে অ্যাক্টিভ উইন্ডোর নাম পড়া যাবে।',
  };
}

export async function extractTextFromScreenshotLocal(filename: string): Promise<{
  ok: boolean;
  text?: string;
  errorBangla?: string;
}> {
  const filePath = resolveSafeScreenshotPath(filename);
  if (!fs.existsSync(filePath)) {
    return { ok: false, errorBangla: 'স্ক্রিনশট ফাইলটি পাওয়া যায়নি।' };
  }
  try {
    const { stdout } = await runSafeBinary('tesseract', [filePath, 'stdout', '-l', 'ben+eng'], 12000);
    return { ok: true, text: stdout.trim() };
  } catch {
    return {
      ok: false,
      errorBangla: 'লোকাল OCR (tesseract) ইনস্টল করা নেই।',
    };
  }
}

export async function analyzeScreenshotWithVision(params: {
  filename: string;
  question?: string;
}): Promise<{ ok: boolean; analysis?: string; errorBangla?: string }> {
  const filePath = resolveSafeScreenshotPath(params.filename);
  if (!fs.existsSync(filePath)) {
    return { ok: false, errorBangla: 'বিশ্লেষণের জন্য স্ক্রিনশট ফাইলটি পাওয়া যায়নি।' };
  }
  const keys = getGeminiKeyPool();
  if (keys.length === 0) {
    return { ok: false, errorBangla: 'স্ক্রিন বিশ্লেষণের জন্য একটি Gemini API কী প্রয়োজন।' };
  }

  const imageBase64 = fs.readFileSync(filePath).toString('base64');
  const prompt =
    params.question?.trim() ||
    'এই স্ক্রিনশটে কী দেখা যাচ্ছে তা সংক্ষেপে স্বাভাবিক বাংলাদেশি বাংলায় ব্যাখ্যা করো।';

  for (const apiKey of keys) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const res = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inlineData: { mimeType: 'image/png', data: imageBase64 } },
            ],
          },
        ],
      });
      const text = (res.text || '').trim();
      if (text) return { ok: true, analysis: text };
    } catch {
      // try next key
    }
  }
  return { ok: false, errorBangla: 'AI ভিশন দিয়ে স্ক্রিনশট বিশ্লেষণ করা যায়নি।' };
}
