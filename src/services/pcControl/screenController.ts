import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getGeminiKeyPool, getSettings } from '../../../database/db.ts';
import type { KitsuEmotion, ScreenAssistMode } from '../../types/kitsu.ts';
import { MemoryContextBuilder } from '../memory/MemoryContextBuilder.ts';
import { isEmergencyStopped, runFixedPowerShell, runSafeBinary } from './securityEngine.ts';

export const SCREENSHOT_DIR = path.join(DATA_DIR, 'screenshots');
const ALLOWED_SCREEN_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_SCREEN_IMAGE_BYTES = 4 * 1024 * 1024;
const VALID_EMOTIONS = new Set<KitsuEmotion>([
  'neutral',
  'happy',
  'excited',
  'sad',
  'angry',
  'shy',
  'sleepy',
  'thinking',
  'surprised',
  'caring',
]);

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
Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public class KitsuDpi {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@
[KitsuDpi]::SetProcessDPIAware() | Out-Null
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$outBmp = $bmp
if ($bounds.Width -gt 1920) {
  $scale = 1920.0 / $bounds.Width
  $targetW = 1920
  $targetH = [int][Math]::Round($bounds.Height * $scale)
  $scaled = New-Object System.Drawing.Bitmap $targetW, $targetH
  $sg = [System.Drawing.Graphics]::FromImage($scaled)
  $sg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $sg.DrawImage($bmp, 0, 0, $targetW, $targetH)
  $sg.Dispose()
  $outBmp = $scaled
}
$outBmp.Save('${escaped}', [System.Drawing.Imaging.ImageFormat]::Png)
if ($outBmp -ne $bmp) { $outBmp.Dispose() }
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
      'এই পরিবেশে সরাসরি ডেস্কটপ ডিসপ্লে নেই; ব্রাউজার স্ক্রিন শেয়ার দিয়েই স্ক্রিন দেখে সাহায্য করতে পারি।',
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

function buildVisionAssistInstruction(mode: ScreenAssistMode, question?: string, windowTitle?: string | null): string {
  const baseModePrompt: Record<ScreenAssistMode, string> = {
    explain:
      'স্ক্রিনে কী আছে (ব্রাউজার, কোড এডিটর, পিডিএফ বা অন্য অ্যাপ) তা স্পষ্টভাবে স্বাভাবিক বাংলাদেশি বাংলায় ব্যাখ্যা করো। যদি কোনো প্রশ্ন, সমস্যা বা এরর দেখা যায়, সরাসরি সমাধান বা উত্তরও দিয়ে দাও।',
    fix_error:
      'স্ক্রিনে কোনো এরর, বাগ, ওয়ার্নিং বা সমস্যা থাকলে সেটি শনাক্ত করো এবং ঠিক করার সরাসরি ধাপগুলো বাংলায় (প্রয়োজনে ছোট কোড স্নিপেটসহ) বলো।',
    translate:
      'স্ক্রিনের মূল লেখা, বাটন বা বিষয়বস্তু স্বাভাবিক বাংলাদেশি বাংলায় অনুবাদ করে সংক্ষেপে বুঝিয়ে দাও।',
    custom:
      question?.trim() ||
      'এই স্ক্রিনশট দেখে ইউজারকে সবচেয়ে দরকারি ও সংক্ষিপ্ত সাহায্য বাংলায় দাও।',
  };

  const userTask =
    mode === 'custom'
      ? baseModePrompt.custom
      : question?.trim()
        ? `${baseModePrompt[mode]}\nইউজারের অতিরিক্ত প্রশ্ন: ${question.trim()}`
        : baseModePrompt[mode];

  return [
    'You are Kitsu, a helpful desktop AI companion.',
    windowTitle ? `Active window hint: ${windowTitle}` : '',
    'Reply in natural Bangladeshi Bengali (mix English technical terms naturally where helpful). Keep the answer concise, practical, and easy to act on.',
    'Begin your response with [EMOTION: happy|thinking|caring|excited|surprised|sad] on the very first line, then your answer.',
    `Task: ${userTask}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function parseVisionAssistOutput(rawText: string): { answer: string; emotion: KitsuEmotion } {
  const trimmed = rawText.trim();
  const m = /^\[EMOTION:\s*([a-z]+)\]\s*/i.exec(trimmed);
  if (m) {
    const candidate = m[1].toLowerCase() as KitsuEmotion;
    const answer = trimmed.slice(m[0].length).trim();
    return {
      emotion: VALID_EMOTIONS.has(candidate) ? candidate : 'happy',
      answer: answer || trimmed,
    };
  }
  return { emotion: 'happy', answer: trimmed };
}

export function validateScreenImagePayload(imageBase64Raw: string, mimeTypeRaw?: string): {
  ok: boolean;
  base64?: string;
  mimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
  error?: string;
} {
  let cleanBase64 = String(imageBase64Raw || '').trim();
  let resolvedMime = String(mimeTypeRaw || 'image/jpeg').trim().toLowerCase();

  const dataUriMatch = /^data:(image\/[a-z0-9+.-]+);base64,(.+)$/i.exec(cleanBase64);
  if (dataUriMatch) {
    resolvedMime = dataUriMatch[1].toLowerCase();
    cleanBase64 = dataUriMatch[2].trim();
  }

  if (!ALLOWED_SCREEN_MIME.has(resolvedMime)) {
    return { ok: false, error: 'Unsupported image format. Only PNG, JPEG, or WebP are allowed.' };
  }

  if (!cleanBase64 || cleanBase64.length < 64) {
    return { ok: false, error: 'Screen image payload is empty or invalid.' };
  }

  const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
  if (approxBytes > MAX_SCREEN_IMAGE_BYTES) {
    return { ok: false, error: 'Screen image exceeds the 4 MB safety limit.' };
  }

  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(cleanBase64)) {
    return { ok: false, error: 'Invalid base64 image encoding.' };
  }

  return {
    ok: true,
    base64: cleanBase64.replace(/\s+/g, ''),
    mimeType: resolvedMime as 'image/png' | 'image/jpeg' | 'image/webp',
  };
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
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const res = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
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

export async function assistWithScreenVision(params: {
  mode?: ScreenAssistMode;
  question?: string;
  source?: 'auto' | 'desktop' | 'browser';
  imageBase64?: string;
  mimeType?: string;
  windowHint?: string;
}): Promise<{
  ok: boolean;
  answer?: string;
  emotion?: KitsuEmotion;
  sourceUsed: 'desktop' | 'browser';
  activeWindowTitle?: string | null;
  model?: string;
  tokensInput?: number;
  tokensOutput?: number;
  needsBrowserCapture?: boolean;
  statusCode?: number;
  error?: string;
}> {
  if (isEmergencyStopped()) {
    return {
      ok: false,
      sourceUsed: params.imageBase64 ? 'browser' : 'desktop',
      statusCode: 403,
      error: 'জরুরি স্টপ চালু আছে — স্ক্রিন বিশ্লেষণ আপাতত বন্ধ।',
    };
  }

  const mode: ScreenAssistMode = params.mode || 'explain';
  const keys = getGeminiKeyPool();
  if (keys.length === 0) {
    return {
      ok: false,
      sourceUsed: params.imageBase64 ? 'browser' : 'desktop',
      statusCode: 400,
      error: 'স্ক্রিন দেখে সাহায্য করতে Settings -> AI Providers-এ একটি Gemini API key যোগ করো।',
    };
  }

  let imageBase64 = '';
  let mimeType: 'image/png' | 'image/jpeg' | 'image/webp' = 'image/png';
  let sourceUsed: 'desktop' | 'browser' = 'desktop';
  let activeWindowTitle: string | null = params.windowHint?.trim() || null;
  let tempCapturePath: string | null = null;

  if (params.imageBase64) {
    const validated = validateScreenImagePayload(params.imageBase64, params.mimeType);
    if (!validated.ok || !validated.base64 || !validated.mimeType) {
      return {
        ok: false,
        sourceUsed: 'browser',
        statusCode: 400,
        error: validated.error || 'Invalid screen image.',
      };
    }
    imageBase64 = validated.base64;
    mimeType = validated.mimeType;
    sourceUsed = 'browser';
  } else {
    if (params.source === 'browser') {
      return {
        ok: false,
        sourceUsed: 'browser',
        needsBrowserCapture: true,
        statusCode: 422,
        error: 'ব্রাউজার থেকে স্ক্রিন ক্যাপচার ছবি পাওয়া যায়নি।',
      };
    }

    const [shot, win] = await Promise.all([captureLocalScreenshot(), getActiveWindowInfo().catch(() => null)]);
    if (!shot.ok || !shot.filePath) {
      return {
        ok: false,
        sourceUsed: 'desktop',
        needsBrowserCapture: true,
        statusCode: 200,
        error: shot.errorBangla || 'ডেস্কটপ স্ক্রিনশট নেওয়া যায়নি; ব্রাউজার স্ক্রিন শেয়ার ব্যবহার করো।',
      };
    }
    if (win && win.ok && win.title) {
      activeWindowTitle = win.title;
    }
    imageBase64 = fs.readFileSync(shot.filePath).toString('base64');
    mimeType = 'image/png';
    sourceUsed = 'desktop';
    tempCapturePath = shot.filePath;
  }

  try {
    const settings = getSettings();
    const mem = MemoryContextBuilder.build({
      query: `${params.question || ''} ${activeWindowTitle || ''} screen help`,
      memoryEnabled: settings.memory_enabled,
      defaultBudgetTokens: 90,
      skipAudit: true,
    });

    const instruction = buildVisionAssistInstruction(mode, params.question, activeWindowTitle);
    const fullPrompt = mem.contextText
      ? `${instruction}\n\n${mem.contextText}`
      : instruction;

    for (const apiKey of keys) {
      for (const model of ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const) {
        try {
          const ai = new GoogleGenAI({
            apiKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
          });
          const res = await ai.models.generateContent({
            model,
            config:
              model === 'gemini-4-hydrogen'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }, maxOutputTokens: 700 }
                : { maxOutputTokens: 700 },
            contents: [
              {
                role: 'user',
                parts: [
                  { text: fullPrompt },
                  { inlineData: { mimeType, data: imageBase64 } },
                ],
              },
            ],
          });
          const raw = (res.text || '').trim();
          if (raw) {
            const parsed = parseVisionAssistOutput(raw);
            return {
              ok: true,
              answer: parsed.answer,
              emotion: parsed.emotion,
              sourceUsed,
              activeWindowTitle,
              model,
              tokensInput: res.usageMetadata?.promptTokenCount ?? 0,
              tokensOutput: res.usageMetadata?.candidatesTokenCount ?? 0,
            };
          }
        } catch {
          // try fallback model or next key
        }
      }
    }

    return {
      ok: false,
      sourceUsed,
      activeWindowTitle,
      statusCode: 502,
      error: 'AI ভিশন দিয়ে স্ক্রিন বিশ্লেষণ করা যায়নি — একটু পর আবার চেষ্টা করো।',
    };
  } finally {
    if (tempCapturePath && fs.existsSync(tempCapturePath)) {
      try {
        fs.unlinkSync(tempCapturePath);
      } catch {
        // ignore cleanup errors
      }
    }
  }
}

