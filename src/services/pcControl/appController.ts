import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { PcAppEntry } from '../../types/kitsu.ts';
import { isEmergencyStopped, runFixedPowerShell, runSafeBinary } from './securityEngine.ts';

let cachedApps: PcAppEntry[] = [];
let cacheUpdatedAt = 0;
const APP_CACHE_TTL_MS = 5 * 60 * 1000;

const APP_ALIASES: Record<string, string[]> = {
  chrome: ['google chrome', 'chrome', 'google-chrome', 'chromium'],
  edge: ['microsoft edge', 'msedge', 'edge'],
  firefox: ['mozilla firefox', 'firefox'],
  vscode: ['visual studio code', 'code', 'vs code'],
  notepad: ['notepad'],
  calculator: ['calculator', 'calc'],
  paint: ['paint', 'mspaint'],
  explorer: ['file explorer', 'explorer', 'windows explorer'],
  terminal: ['windows terminal', 'wt', 'terminal'],
  word: ['microsoft word', 'winword', 'word'],
  excel: ['microsoft excel', 'excel'],
  vlc: ['vlc media player', 'vlc'],
  spotify: ['spotify'],
  discord: ['discord'],
  obs: ['obs studio', 'obs64'],
};

function normalizeAppToken(name: string): string {
  return name.toLowerCase().replace(/\.exe$/i, '').trim();
}

export async function discoverInstalledApps(forceRefresh = false): Promise<PcAppEntry[]> {
  if (!forceRefresh && cachedApps.length > 0 && Date.now() - cacheUpdatedAt < APP_CACHE_TTL_MS) {
    return cachedApps;
  }

  const discovered = new Map<string, PcAppEntry>();
  const addEntry = (name: string, executablePath: string, source: string) => {
    const cleanName = name.trim();
    const cleanPath = executablePath.trim();
    if (!cleanName || !cleanPath || !fs.existsSync(cleanPath)) return;
    const key = cleanName.toLowerCase();
    if (!discovered.has(key)) {
      discovered.set(key, { name: cleanName, executablePath: cleanPath, source });
    }
  };

  if (process.platform === 'win32') {
    try {
      const script = `
$results = @()
$ws = New-Object -ComObject WScript.Shell
$lnkDirs = @(
  "$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs",
  "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs"
)
foreach ($d in $lnkDirs) {
  if (Test-Path $d) {
    Get-ChildItem -Path $d -Filter *.lnk -Recurse -ErrorAction SilentlyContinue | Select-Object -First 180 | ForEach-Object {
      try {
        $sc = $ws.CreateShortcut($_.FullName)
        if ($sc.TargetPath -and $sc.TargetPath.ToLower().EndsWith('.exe') -and (Test-Path $sc.TargetPath)) {
          $results += [PSCustomObject]@{ name = $_.BaseName; path = $sc.TargetPath; source = 'start_menu' }
        }
      } catch {}
    }
  }
}
$regPaths = @(
  'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\*',
  'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\*'
)
foreach ($rp in $regPaths) {
  Get-ItemProperty -Path $rp -ErrorAction SilentlyContinue | ForEach-Object {
    $exe = $_.'(default)'
    if ($exe -and $exe -match '\\.exe"?$') {
      $clean = $exe.Trim('"')
      if (Test-Path $clean) {
        $n = [System.IO.Path]::GetFileNameWithoutExtension($clean)
        $results += [PSCustomObject]@{ name = $n; path = $clean; source = 'registry' }
      }
    }
  }
}
$sysTools = @('notepad.exe','calc.exe','mspaint.exe','explorer.exe')
foreach ($st in $sysTools) {
  $p = Join-Path "$env:WINDIR\\System32" $st
  if (Test-Path $p) {
    $results += [PSCustomObject]@{ name = [System.IO.Path]::GetFileNameWithoutExtension($st); path = $p; source = 'windows_system' }
  } elseif ($st -eq 'explorer.exe') {
    $ep = Join-Path "$env:WINDIR" $st
    if (Test-Path $ep) { $results += [PSCustomObject]@{ name = 'explorer'; path = $ep; source = 'windows_system' } }
  }
}
$results | ConvertTo-Json -Compress
`;
      const { stdout } = await runFixedPowerShell(script, 12000);
      if (stdout) {
        const parsed = JSON.parse(stdout) as unknown;
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of arr as Array<{ name?: string; path?: string; source?: string }>) {
          if (item.name && item.path) {
            addEntry(item.name, item.path, item.source || 'windows');
          }
        }
      }
    } catch {
      // fallback to standard verified path scan if PowerShell is restricted
    }
  } else {
    // Linux / preview environment discovery from standard desktop files and /usr/bin
    const desktopDirs = ['/usr/share/applications', '/usr/local/share/applications'];
    for (const dir of desktopDirs) {
      if (!fs.existsSync(dir)) continue;
      for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith('.desktop')) continue;
        try {
          const content = fs.readFileSync(path.join(dir, file), 'utf8');
          const nameMatch = /^Name=(.+)$/m.exec(content);
          const execMatch = /^Exec=([^\s%]+)/m.exec(content);
          if (nameMatch && execMatch) {
            const bin = execMatch[1].replace(/^["']|["']$/g, '');
            const resolved = path.isAbsolute(bin) ? bin : `/usr/bin/${bin}`;
            addEntry(nameMatch[1], resolved, 'desktop_entry');
          }
        } catch {
          // skip unreadable desktop file
        }
      }
    }
    const commonLinuxBins = ['node', 'python3', 'bash', 'git', 'curl', 'sqlite3'];
    for (const bin of commonLinuxBins) {
      const candidate = `/usr/bin/${bin}`;
      if (fs.existsSync(candidate)) addEntry(bin, candidate, 'usr_bin');
    }
  }

  cachedApps = Array.from(discovered.values()).sort((a, b) => a.name.localeCompare(b.name));
  cacheUpdatedAt = Date.now();
  return cachedApps;
}

export async function searchInstalledApps(query: string): Promise<PcAppEntry[]> {
  const apps = await discoverInstalledApps(false);
  const q = normalizeAppToken(query);
  if (!q) return apps.slice(0, 30);

  const aliasList = APP_ALIASES[q] ?? [q];
  return apps.filter((app) => {
    const lowerName = app.name.toLowerCase();
    const lowerExe = path.basename(app.executablePath).toLowerCase();
    return aliasList.some((term) => lowerName.includes(term) || lowerExe.includes(term));
  });
}

export async function listRunningApps(): Promise<
  Array<{ pid: number; name: string; windowTitle: string }>
> {
  if (process.platform === 'win32') {
    const { stdout } = await runFixedPowerShell(
      "Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | Select-Object Id,ProcessName,MainWindowTitle | ConvertTo-Json -Compress"
    );
    if (!stdout) return [];
    const parsed = JSON.parse(stdout) as unknown;
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    return (arr as Array<{ Id?: number; ProcessName?: string; MainWindowTitle?: string }>).map(
      (p) => ({
        pid: Number(p.Id) || 0,
        name: String(p.ProcessName || ''),
        windowTitle: String(p.MainWindowTitle || ''),
      })
    );
  }

  const { stdout } = await runSafeBinary('ps', ['-eo', 'pid=,comm=']);
  const seen = new Set<string>();
  const list: Array<{ pid: number; name: string; windowTitle: string }> = [];
  for (const line of stdout.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const pid = Number(parts[0]);
    const name = parts.slice(1).join(' ');
    if (!pid || seen.has(name)) continue;
    seen.add(name);
    list.push({ pid, name, windowTitle: name });
    if (list.length >= 25) break;
  }
  return list;
}

export interface WebsiteTarget {
  name: string;
  url: string;
}

const WEBSITE_ALIASES: Array<{
  aliases: string[];
  name: string;
  baseUrl: string;
  searchUrlTemplate?: string;
}> = [
  {
    aliases: ['youtube', 'yt', 'ইউটিউব'],
    name: 'YouTube',
    baseUrl: 'https://www.youtube.com',
    searchUrlTemplate: 'https://www.youtube.com/results?search_query={q}',
  },
  {
    aliases: ['youtube music', 'yt music', 'ইউটিউব মিউজিক'],
    name: 'YouTube Music',
    baseUrl: 'https://music.youtube.com',
    searchUrlTemplate: 'https://music.youtube.com/search?q={q}',
  },
  {
    aliases: ['google', 'গুগল'],
    name: 'Google',
    baseUrl: 'https://www.google.com',
    searchUrlTemplate: 'https://www.google.com/search?q={q}',
  },
  {
    aliases: ['facebook', 'fb', 'ফেসবুক'],
    name: 'Facebook',
    baseUrl: 'https://www.facebook.com',
    searchUrlTemplate: 'https://www.facebook.com/search/top?q={q}',
  },
  {
    aliases: ['instagram', 'insta', 'ইনস্টাগ্রাম'],
    name: 'Instagram',
    baseUrl: 'https://www.instagram.com',
  },
  {
    aliases: ['twitter', 'x', 'x.com', 'টুইটার'],
    name: 'X (Twitter)',
    baseUrl: 'https://x.com',
  },
  {
    aliases: ['whatsapp web', 'হোয়াটসঅ্যাপ ওয়েব', 'হোয়াটসঅ্যাপ ওয়েব'],
    name: 'WhatsApp Web',
    baseUrl: 'https://web.whatsapp.com',
  },
  {
    aliases: ['gmail', 'জিমেইল'],
    name: 'Gmail',
    baseUrl: 'https://mail.google.com',
  },
  {
    aliases: ['google drive', 'drive', 'ড্রাইভ'],
    name: 'Google Drive',
    baseUrl: 'https://drive.google.com',
  },
  {
    aliases: ['google maps', 'maps', 'ম্যাপ'],
    name: 'Google Maps',
    baseUrl: 'https://www.google.com/maps',
    searchUrlTemplate: 'https://www.google.com/maps/search/{q}',
  },
  {
    aliases: ['chatgpt', 'চ্যাটজিপিটি'],
    name: 'ChatGPT',
    baseUrl: 'https://chatgpt.com',
  },
  {
    aliases: ['github', 'গিটহাব'],
    name: 'GitHub',
    baseUrl: 'https://github.com',
    searchUrlTemplate: 'https://github.com/search?q={q}',
  },
  {
    aliases: ['reddit', 'রেডিট'],
    name: 'Reddit',
    baseUrl: 'https://www.reddit.com',
  },
  {
    aliases: ['netflix', 'নেটফ্লিক্স'],
    name: 'Netflix',
    baseUrl: 'https://www.netflix.com',
  },
  {
    aliases: ['wikipedia', 'wiki', 'উইকিপিডিয়া', 'উইকিপিডিয়া'],
    name: 'Wikipedia',
    baseUrl: 'https://en.wikipedia.org',
    searchUrlTemplate: 'https://en.wikipedia.org/wiki/Special:Search?search={q}',
  },
  {
    aliases: ['linkedin', 'লিঙ্কডইন'],
    name: 'LinkedIn',
    baseUrl: 'https://www.linkedin.com',
  },
  {
    aliases: ['spotify web', 'spotify', 'স্পটিফাই ওয়েব', 'স্পটিফাই'],
    name: 'Spotify Web',
    baseUrl: 'https://open.spotify.com',
    searchUrlTemplate: 'https://open.spotify.com/search/{q}',
  },
  {
    aliases: ['daraz', 'দারাজ'],
    name: 'Daraz',
    baseUrl: 'https://www.daraz.com.bd',
    searchUrlTemplate: 'https://www.daraz.com.bd/catalog/?q={q}',
  },
];

export function resolveWebsiteTarget(
  rawSiteOrUrl: string,
  searchQuery?: string
): { ok: boolean; target?: WebsiteTarget; error?: string } {
  const input = rawSiteOrUrl.trim();
  const cleanQuery = (searchQuery || '').trim();
  if (!input && !cleanQuery) {
    return { ok: false, error: 'কোন ওয়েবসাইটটি খুলতে চাচ্ছো?' };
  }

  const lower = input.toLowerCase();

  // Check popular websites first
  for (const entry of WEBSITE_ALIASES) {
    if (entry.aliases.some((alias) => lower === alias || lower.includes(alias))) {
      const targetUrl =
        cleanQuery && entry.searchUrlTemplate
          ? entry.searchUrlTemplate.replace('{q}', encodeURIComponent(cleanQuery))
          : entry.baseUrl;
      return { ok: true, target: { name: entry.name, url: targetUrl } };
    }
  }

  // Explicit URL or domain name
  const withScheme = /^https?:\/\//i.test(input)
    ? input
    : /^[a-z0-9-]+(\.[a-z0-9-]+)+(?:\/[^\s]*)?$/i.test(input)
      ? `https://${input}`
      : '';

  if (withScheme) {
    try {
      const parsed = new URL(withScheme);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return {
          ok: false,
          error: 'নিরাপত্তার জন্য শুধুমাত্র https:// বা http:// ওয়েবসাইট খোলা যাবে।',
        };
      }
      if (parsed.username || parsed.password) {
        return { ok: false, error: 'অনিরাপদ লিংক খোলা অনুমোদিত নয়।' };
      }
      return {
        ok: true,
        target: {
          name: parsed.hostname.replace(/^www\./i, ''),
          url: parsed.href,
        },
      };
    } catch {
      return { ok: false, error: 'ওয়েবসাইটের ঠিকানাটি সঠিক নয়।' };
    }
  }

  if (cleanQuery) {
    return {
      ok: true,
      target: {
        name: 'Google',
        url: `https://www.google.com/search?q=${encodeURIComponent(cleanQuery)}`,
      },
    };
  }

  return { ok: false, error: `"${input}" ওয়েবসাইট বা অ্যাপটি বুঝতে পারিনি।` };
}

export async function openWebsiteInBrowser(params: {
  urlOrSite: string;
  searchQuery?: string;
  preferredBrowser?: string;
}): Promise<{
  ok: boolean;
  siteName?: string;
  url?: string;
  browserName?: string;
  openedLocally?: boolean;
  error?: string;
}> {
  if (isEmergencyStopped()) {
    return { ok: false, error: 'জরুরি স্টপ চালু আছে।' };
  }

  const resolved = resolveWebsiteTarget(params.urlOrSite, params.searchQuery);
  if (!resolved.ok || !resolved.target) {
    return { ok: false, error: resolved.error };
  }

  const { name: siteName, url } = resolved.target;
  const requestedBrowser = (params.preferredBrowser || '').trim().toLowerCase();

  // If user requested a specific browser or we want a verified browser binary
  let browserEntry: PcAppEntry | undefined;
  if (requestedBrowser) {
    const matches = await searchInstalledApps(requestedBrowser).catch(() => []);
    browserEntry = matches[0];
  }

  if (browserEntry && fs.existsSync(browserEntry.executablePath)) {
    try {
      const child = spawn(browserEntry.executablePath, [url], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
      return {
        ok: true,
        siteName,
        url,
        browserName: browserEntry.name,
        openedLocally: true,
      };
    } catch {
      // fall through to OS default browser handler
    }
  }

  if (process.platform === 'win32') {
    try {
      // Safe parameterized Windows default-browser URL handler (no shell invocation)
      const child = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
      return {
        ok: true,
        siteName,
        url,
        browserName: 'Default Browser',
        openedLocally: true,
      };
    } catch {
      for (const fallbackBrowser of ['chrome', 'edge', 'firefox']) {
        const found = await searchInstalledApps(fallbackBrowser).catch(() => []);
        if (found[0] && fs.existsSync(found[0].executablePath)) {
          const child = spawn(found[0].executablePath, [url], {
            detached: true,
            stdio: 'ignore',
            windowsHide: false,
          });
          child.unref();
          return {
            ok: true,
            siteName,
            url,
            browserName: found[0].name,
            openedLocally: true,
          };
        }
      }
      return { ok: false, error: 'ব্রাউজার চালু করে ওয়েবসাইটটি খোলা যায়নি।' };
    }
  }

  if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) {
    try {
      const child = spawn('xdg-open', [url], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      return { ok: true, siteName, url, browserName: 'Default Browser', openedLocally: true };
    } catch {
      // fall through
    }
  }

  return {
    ok: true,
    siteName,
    url,
    browserName: 'Browser',
    openedLocally: false,
  };
}

export async function openApplicationByName(appQuery: string): Promise<{
  ok: boolean;
  app?: PcAppEntry;
  openedWebsite?: { siteName: string; url: string; browserName?: string; openedLocally?: boolean };
  error?: string;
}> {
  if (isEmergencyStopped()) {
    return { ok: false, error: 'জরুরি স্টপ চালু আছে।' };
  }
  const matches = await searchInstalledApps(appQuery);
  if (matches.length === 0) {
    // Fallback: if no installed .exe matches, check if it's a website like YouTube, Facebook, Google, etc.
    const siteCheck = resolveWebsiteTarget(appQuery);
    if (siteCheck.ok && siteCheck.target) {
      const webRes = await openWebsiteInBrowser({ urlOrSite: appQuery });
      if (webRes.ok && webRes.url) {
        return {
          ok: true,
          openedWebsite: {
            siteName: webRes.siteName || siteCheck.target.name,
            url: webRes.url,
            browserName: webRes.browserName,
            openedLocally: webRes.openedLocally,
          },
        };
      }
    }
    return {
      ok: false,
      error: `"${appQuery}" নামের কোনো অনুমোদিত অ্যাপ সিস্টেমে খুঁজে পাওয়া যায়নি।`,
    };
  }
  const chosen = matches[0];
  if (!fs.existsSync(chosen.executablePath)) {
    return {
      ok: false,
      error: `অ্যাপের ফাইল "${chosen.executablePath}" পাওয়া যায়নি।`,
    };
  }

  try {
    const child = spawn(chosen.executablePath, [], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
    return { ok: true, app: chosen };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'অ্যাপটি চালু করা যায়নি।',
    };
  }
}

export async function closeApplicationGracefully(appQuery: string): Promise<{
  ok: boolean;
  closedName?: string;
  error?: string;
}> {
  const clean = normalizeAppToken(appQuery);
  if (!clean) return { ok: false, error: 'কোন অ্যাপ বন্ধ করবো তা বলা হয়নি।' };
  const terms = APP_ALIASES[clean] ?? [clean];

  if (process.platform === 'win32') {
    const running = await listRunningApps();
    const target = running.find((p) =>
      terms.some(
        (t) =>
          p.name.toLowerCase().includes(t) || p.windowTitle.toLowerCase().includes(t)
      )
    );
    if (!target) {
      return { ok: false, error: `"${appQuery}" বর্তমানে চালু নেই।` };
    }
    const { stdout } = await runFixedPowerShell(
      `$p = Get-Process -Id ${target.pid} -ErrorAction SilentlyContinue; if ($p) { $closed = $p.CloseMainWindow(); @{ closed = $closed; name = $p.ProcessName } | ConvertTo-Json -Compress }`
    );
    const parsed = stdout ? (JSON.parse(stdout) as { closed?: boolean; name?: string }) : {};
    return {
      ok: Boolean(parsed.closed),
      closedName: target.name,
      error: parsed.closed ? undefined : `${target.name} গ্র্যাসফুলি বন্ধ করা যায়নি।`,
    };
  }

  return {
    ok: false,
    error: `অ্যাপ গ্র্যাসফুলি বন্ধ করা Windows 10/11 ডেস্কটপ পরিবেশে সাপোর্টেড (${appQuery})।`,
  };
}

export async function controlAppWindow(
  action: 'minimize' | 'maximize' | 'restore' | 'switch' | 'fullscreen' | 'small_screen',
  appQuery = 'active'
): Promise<{ ok: boolean; windowTitle?: string; error?: string }> {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      error:
        'উইন্ডো ম্যানেজমেন্ট (Minimize / Fullscreen / Small Screen / Switch) Windows 10/11 ডেস্কটপে কাজ করে।',
    };
  }

  const clean = normalizeAppToken(appQuery);
  const useActiveForeground = !clean || clean === 'active' || clean === 'current';

  let targetPid = 0;
  let targetTitle = 'Active Window';

  if (!useActiveForeground) {
    const running = await listRunningApps();
    const terms = APP_ALIASES[clean] ?? [clean];
    const target = running.find((p) =>
      terms.some(
        (t) => p.name.toLowerCase().includes(t) || p.windowTitle.toLowerCase().includes(t)
      )
    );
    if (!target) {
      return { ok: false, error: `"${appQuery}"-এর কোনো খোলা উইন্ডো পাওয়া যায়নি।` };
    }
    targetPid = target.pid;
    targetTitle = target.windowTitle || target.name;
  }

  const swCode = action === 'minimize' ? 6 : action === 'maximize' ? 3 : 9;
  const script = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class KitsuWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
}
"@
$hwnd = [IntPtr]::Zero
$title = "${targetTitle.replace(/"/g, '')}"
if (${targetPid} -gt 0) {
  $p = Get-Process -Id ${targetPid} -ErrorAction SilentlyContinue
  if ($p -and $p.MainWindowHandle -ne 0) {
    $hwnd = $p.MainWindowHandle
  }
} else {
  $hwnd = [KitsuWin]::GetForegroundWindow()
  if ($hwnd -ne [IntPtr]::Zero) {
    $sb = New-Object System.Text.StringBuilder 256
    [KitsuWin]::GetWindowText($hwnd, $sb, 256) | Out-Null
    if ($sb.ToString().Trim()) { $title = $sb.ToString().Trim() }
  }
}
if ($hwnd -ne [IntPtr]::Zero) {
  $act = "${action}"
  if ($act -eq "fullscreen") {
    [KitsuWin]::ShowWindowAsync($hwnd, 9) | Out-Null
    [KitsuWin]::SetForegroundWindow($hwnd) | Out-Null
    Start-Sleep -Milliseconds 120
    [System.Windows.Forms.SendKeys]::SendWait('{F11}')
  } elseif ($act -eq "small_screen") {
    [KitsuWin]::ShowWindowAsync($hwnd, 9) | Out-Null
    [KitsuWin]::SetForegroundWindow($hwnd) | Out-Null
    Start-Sleep -Milliseconds 90
    $wa = [System.Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
    $newW = [int][Math]::Max(640, [Math]::Round($wa.Width * 0.72))
    $newH = [int][Math]::Max(460, [Math]::Round($wa.Height * 0.74))
    $newX = $wa.X + [int][Math]::Round(($wa.Width - $newW) / 2)
    $newY = $wa.Y + [int][Math]::Round(($wa.Height - $newH) / 2)
    [KitsuWin]::SetWindowPos($hwnd, [IntPtr]::Zero, $newX, $newY, $newW, $newH, 0x0040) | Out-Null
  } else {
    [KitsuWin]::ShowWindowAsync($hwnd, ${swCode}) | Out-Null
    if ($act -eq "switch" -or $act -eq "restore" -or $act -eq "maximize") {
      [KitsuWin]::SetForegroundWindow($hwnd) | Out-Null
    }
  }
  @{ ok = $true; title = $title } | ConvertTo-Json -Compress
}
`;
  const { stdout } = await runFixedPowerShell(script);
  if (!stdout) {
    return { ok: false, error: 'উইন্ডো পরিবর্তন করা যায়নি।' };
  }
  try {
    const parsed = JSON.parse(stdout) as { ok?: boolean; title?: string };
    return parsed.ok
      ? { ok: true, windowTitle: parsed.title || targetTitle }
      : { ok: false, error: 'উইন্ডো পরিবর্তন করা যায়নি।' };
  } catch {
    return stdout.includes('true')
      ? { ok: true, windowTitle: targetTitle }
      : { ok: false, error: 'উইন্ডো পরিবর্তন করা যায়নি।' };
  }
}
