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

export async function openApplicationByName(appQuery: string): Promise<{
  ok: boolean;
  app?: PcAppEntry;
  error?: string;
}> {
  if (isEmergencyStopped()) {
    return { ok: false, error: 'জরুরি স্টপ চালু আছে।' };
  }
  const matches = await searchInstalledApps(appQuery);
  if (matches.length === 0) {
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
  action: 'minimize' | 'maximize' | 'restore' | 'switch',
  appQuery: string
): Promise<{ ok: boolean; windowTitle?: string; error?: string }> {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      error: 'উইন্ডো ম্যানেজমেন্ট (Minimize/Maximize/Switch) Windows 10/11 ডেস্কটপে কাজ করে।',
    };
  }

  const running = await listRunningApps();
  const clean = normalizeAppToken(appQuery);
  const terms = APP_ALIASES[clean] ?? [clean];
  const target = running.find((p) =>
    terms.some(
      (t) => p.name.toLowerCase().includes(t) || p.windowTitle.toLowerCase().includes(t)
    )
  );
  if (!target) {
    return { ok: false, error: `"${appQuery}"-এর কোনো খোলা উইন্ডো পাওয়া যায়নি।` };
  }

  const swCode = action === 'minimize' ? 6 : action === 'maximize' ? 3 : 9;
  const script = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class KitsuWin {
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@
$p = Get-Process -Id ${target.pid} -ErrorAction SilentlyContinue
if ($p -and $p.MainWindowHandle -ne 0) {
  [KitsuWin]::ShowWindowAsync($p.MainWindowHandle, ${swCode}) | Out-Null
  if ("${action}" -eq "switch" -or "${action}" -eq "restore") {
    [KitsuWin]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
  }
  "OK"
}
`;
  const { stdout } = await runFixedPowerShell(script);
  return stdout.includes('OK')
    ? { ok: true, windowTitle: target.windowTitle || target.name }
    : { ok: false, error: 'উইন্ডো পরিবর্তন করা যায়নি।' };
}
