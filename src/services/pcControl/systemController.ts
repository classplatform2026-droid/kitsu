import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PcSystemSnapshot } from '../../types/kitsu.ts';
import { isEmergencyStopped, runFixedPowerShell, runSafeBinary } from './securityEngine.ts';

function readCpuTimes(): { idle: number; total: number } {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  return { idle, total };
}

export async function getCpuUsagePct(): Promise<{
  usagePct: number;
  cores: number;
  model: string;
}> {
  const t1 = readCpuTimes();
  await new Promise((r) => setTimeout(r, 180));
  const t2 = readCpuTimes();
  const idleDiff = Math.max(0, t2.idle - t1.idle);
  const totalDiff = Math.max(1, t2.total - t1.total);
  const usagePct = Math.min(100, Math.max(0, Math.round((1 - idleDiff / totalDiff) * 1000) / 10));
  const cpus = os.cpus();
  return {
    usagePct,
    cores: cpus.length,
    model: cpus[0]?.model?.trim() || 'Unknown CPU',
  };
}

export function getRamUsageStats(): {
  usedGb: number;
  totalGb: number;
  freeGb: number;
  usagePct: number;
} {
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const toGb = (b: number) => Math.round((b / 1024 ** 3) * 10) / 10;
  const usagePct = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 1000) / 10 : 0;
  return {
    usedGb: toGb(usedBytes),
    totalGb: toGb(totalBytes),
    freeGb: toGb(freeBytes),
    usagePct,
  };
}

export function getDiskUsageStats(): {
  usedGb: number;
  totalGb: number;
  freeGb: number;
  usagePct: number;
  mountPath: string;
} {
  const rootPath = process.platform === 'win32' ? `${path.parse(process.cwd()).root || 'C:\\'}` : '/';
  try {
    const stats = fs.statfsSync(rootPath);
    const totalBytes = Number(stats.blocks) * Number(stats.bsize);
    const freeBytes = Number(stats.bavail) * Number(stats.bsize);
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const toGb = (b: number) => Math.round((b / 1024 ** 3) * 10) / 10;
    const usagePct = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 1000) / 10 : 0;
    return {
      usedGb: toGb(usedBytes),
      totalGb: toGb(totalBytes),
      freeGb: toGb(freeBytes),
      usagePct,
      mountPath: rootPath,
    };
  } catch {
    return {
      usedGb: 0,
      totalGb: 0,
      freeGb: 0,
      usagePct: 0,
      mountPath: rootPath,
    };
  }
}

export async function getBatteryInfo(): Promise<{
  available: boolean;
  percent: number | null;
  charging: boolean | null;
}> {
  if (process.platform === 'win32') {
    try {
      const { stdout } = await runFixedPowerShell(
        '$b = Get-CimInstance Win32_Battery | Select-Object -First 1 EstimatedChargeRemaining,BatteryStatus; if ($b) { $b | ConvertTo-Json -Compress }'
      );
      if (stdout) {
        const parsed = JSON.parse(stdout) as {
          EstimatedChargeRemaining?: number;
          BatteryStatus?: number;
        };
        if (typeof parsed.EstimatedChargeRemaining === 'number') {
          return {
            available: true,
            percent: parsed.EstimatedChargeRemaining,
            charging: parsed.BatteryStatus === 2 || parsed.BatteryStatus === 6 || parsed.BatteryStatus === 7,
          };
        }
      }
    } catch {
      // fall through
    }
    return { available: false, percent: null, charging: null };
  }

  try {
    const supplyDir = '/sys/class/power_supply';
    if (fs.existsSync(supplyDir)) {
      const bat = fs.readdirSync(supplyDir).find((d) => d.startsWith('BAT'));
      if (bat) {
        const capPath = path.join(supplyDir, bat, 'capacity');
        const statusPath = path.join(supplyDir, bat, 'status');
        const pct = Number(fs.readFileSync(capPath, 'utf8').trim());
        const status = fs.existsSync(statusPath) ? fs.readFileSync(statusPath, 'utf8').trim() : '';
        if (Number.isFinite(pct)) {
          return {
            available: true,
            percent: pct,
            charging: /charging|full/i.test(status) && !/discharging/i.test(status),
          };
        }
      }
    }
  } catch {
    // desktop or no sysfs battery
  }
  return { available: false, percent: null, charging: null };
}

export function getNetworkStatusInfo(): {
  online: boolean;
  interfaces: Array<{ name: string; ip: string }>;
} {
  const nets = os.networkInterfaces();
  const active: Array<{ name: string; ip: string }> = [];
  for (const [name, list] of Object.entries(nets)) {
    if (!list) continue;
    for (const item of list) {
      if (!item.internal && item.family === 'IPv4') {
        active.push({ name, ip: item.address });
      }
    }
  }
  return {
    online: active.length > 0,
    interfaces: active,
  };
}

export function getFormattedSystemTime(): {
  iso: string;
  banglaReadable: string;
  timeShort: string;
  dateShort: string;
} {
  const now = new Date();
  const timeShort = now.toLocaleTimeString('bn-BD', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const dateShort = now.toLocaleDateString('bn-BD', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  return {
    iso: now.toISOString(),
    banglaReadable: `এখন সময় ${timeShort}, ${dateShort}`,
    timeShort,
    dateShort,
  };
}

export async function getSystemSnapshot(): Promise<PcSystemSnapshot> {
  const [cpu, battery] = await Promise.all([getCpuUsagePct(), getBatteryInfo()]);
  const ram = getRamUsageStats();
  const disk = getDiskUsageStats();
  const net = getNetworkStatusInfo();
  const time = getFormattedSystemTime();

  return {
    platform: os.platform(),
    arch: os.arch(),
    hostname: os.hostname(),
    osRelease: os.release(),
    cpuUsagePct: cpu.usagePct,
    cpuCores: cpu.cores,
    cpuModel: cpu.model,
    ramUsedGb: ram.usedGb,
    ramTotalGb: ram.totalGb,
    ramFreeGb: ram.freeGb,
    ramUsagePct: ram.usagePct,
    diskUsedGb: disk.usedGb,
    diskTotalGb: disk.totalGb,
    diskFreeGb: disk.freeGb,
    diskUsagePct: disk.usagePct,
    batteryPct: battery.percent,
    batteryCharging: battery.charging,
    networkOnline: net.online,
    networkInterfaces: net.interfaces,
    localTimeText: `${time.timeShort} · ${time.dateShort}`,
    uptimeSeconds: Math.floor(os.uptime()),
    emergencyStopped: isEmergencyStopped(),
  };
}

export async function listTopProcesses(limit = 12): Promise<
  Array<{ pid: number; name: string; memoryMb: number; cpuPercent?: number }>
> {
  const safeLimit = Math.min(25, Math.max(3, Math.round(limit)));
  if (process.platform === 'win32') {
    const { stdout } = await runFixedPowerShell(
      `Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First ${safeLimit} Id,ProcessName,@{Name='MemMb';Expression={[math]::Round($_.WorkingSet64/1MB,1)}} | ConvertTo-Json -Compress`
    );
    if (!stdout) return [];
    const raw = JSON.parse(stdout) as unknown;
    const arr = Array.isArray(raw) ? raw : [raw];
    return arr.map((p: Record<string, unknown>) => ({
      pid: Number(p.Id) || 0,
      name: String(p.ProcessName || 'process'),
      memoryMb: Number(p.MemMb) || 0,
    }));
  }

  const { stdout } = await runSafeBinary('ps', [
    '-eo',
    'pid=,comm=,rss=,%cpu=',
    '--sort=-rss',
  ]);
  return stdout
    .split('\n')
    .slice(0, safeLimit)
    .map((line) => {
      const parts = line.trim().split(/\s+/);
      const pid = Number(parts[0]) || 0;
      const cpu = Number(parts[parts.length - 1]) || 0;
      const rssKb = Number(parts[parts.length - 2]) || 0;
      const name = parts.slice(1, parts.length - 2).join(' ') || 'process';
      return {
        pid,
        name,
        memoryMb: Math.round((rssKb / 1024) * 10) / 10,
        cpuPercent: cpu,
      };
    })
    .filter((p) => p.pid > 0);
}

const WIN_AUDIO_CSHARP = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int RegisterControlChangeNotify(IntPtr pNotify);
  int UnregisterControlChangeNotify(IntPtr pNotify);
  int GetChannelCount(out uint pnChannelCount);
  int SetMasterVolumeLevel(float fLevelDB, Guid pguidEventContext);
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int GetMasterVolumeLevel(out float pfLevelDB);
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int SetChannelVolumeLevel(uint nChannel, float fLevelDB, Guid pguidEventContext);
  int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, Guid pguidEventContext);
  int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
  int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);
  int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject {}
public class KitsuAudio {
  private static IAudioEndpointVolume Vol() {
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
    IMMDevice dev;
    enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
    Guid iid = typeof(IAudioEndpointVolume).GUID;
    object o;
    dev.Activate(ref iid, 23, IntPtr.Zero, out o);
    return (IAudioEndpointVolume)o;
  }
  public static int GetPercent() {
    float v; Vol().GetMasterVolumeLevelScalar(out v); return (int)Math.Round(v * 100);
  }
  public static bool GetMute() {
    bool m; Vol().GetMute(out m); return m;
  }
  public static int SetPercent(int pct) {
    float f = Math.Max(0f, Math.Min(1f, pct / 100f));
    Vol().SetMasterVolumeLevelScalar(f, Guid.Empty);
    return GetPercent();
  }
  public static bool SetMute(bool mute) {
    Vol().SetMute(mute, Guid.Empty);
    return GetMute();
  }
}
"@
`;

export async function controlSystemVolume(params: {
  action: 'up' | 'down' | 'set' | 'mute' | 'unmute' | 'status';
  amount?: number;
}): Promise<{ ok: boolean; volumePct?: number; muted?: boolean; error?: string }> {
  const step = Math.min(50, Math.max(2, Math.round(params.amount ?? 10)));

  if (process.platform === 'win32') {
    try {
      let cmd = '';
      if (params.action === 'mute') {
        cmd = `${WIN_AUDIO_CSHARP}\n$m = [KitsuAudio]::SetMute($true); $v = [KitsuAudio]::GetPercent(); @{volume=$v;muted=$m} | ConvertTo-Json -Compress`;
      } else if (params.action === 'unmute') {
        cmd = `${WIN_AUDIO_CSHARP}\n$m = [KitsuAudio]::SetMute($false); $v = [KitsuAudio]::GetPercent(); @{volume=$v;muted=$m} | ConvertTo-Json -Compress`;
      } else if (params.action === 'set') {
        const target = Math.min(100, Math.max(0, Math.round(params.amount ?? 50)));
        cmd = `${WIN_AUDIO_CSHARP}\n$v = [KitsuAudio]::SetPercent(${target}); $m = [KitsuAudio]::GetMute(); @{volume=$v;muted=$m} | ConvertTo-Json -Compress`;
      } else if (params.action === 'up') {
        cmd = `${WIN_AUDIO_CSHARP}\n$cur = [KitsuAudio]::GetPercent(); $v = [KitsuAudio]::SetPercent($cur + ${step}); $m = [KitsuAudio]::GetMute(); @{volume=$v;muted=$m} | ConvertTo-Json -Compress`;
      } else if (params.action === 'down') {
        cmd = `${WIN_AUDIO_CSHARP}\n$cur = [KitsuAudio]::GetPercent(); $v = [KitsuAudio]::SetPercent($cur - ${step}); $m = [KitsuAudio]::GetMute(); @{volume=$v;muted=$m} | ConvertTo-Json -Compress`;
      } else {
        cmd = `${WIN_AUDIO_CSHARP}\n$v = [KitsuAudio]::GetPercent(); $m = [KitsuAudio]::GetMute(); @{volume=$v;muted=$m} | ConvertTo-Json -Compress`;
      }
      const { stdout } = await runFixedPowerShell(cmd, 15000);
      const parsed = JSON.parse(stdout) as { volume: number; muted: boolean };
      return { ok: true, volumePct: parsed.volume, muted: parsed.muted };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Windows audio control failed.',
      };
    }
  }

  // Linux ALSA/Pulse fallback for desktop Linux/container environments
  try {
    if (params.action === 'mute') {
      await runSafeBinary('pactl', ['set-sink-mute', '@DEFAULT_SINK@', '1']);
      return { ok: true, muted: true };
    }
    if (params.action === 'unmute') {
      await runSafeBinary('pactl', ['set-sink-mute', '@DEFAULT_SINK@', '0']);
      return { ok: true, muted: false };
    }
    if (params.action === 'up') {
      await runSafeBinary('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `+${step}%`]);
      return { ok: true };
    }
    if (params.action === 'down') {
      await runSafeBinary('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `-${step}%`]);
      return { ok: true };
    }
    if (params.action === 'set') {
      const target = Math.min(100, Math.max(0, Math.round(params.amount ?? 50)));
      await runSafeBinary('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${target}%`]);
      return { ok: true, volumePct: target };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'এই পরিবেশে সিস্টেম অডিও ডিভাইস পাওয়া যায়নি (Windows 10/11 ডেস্কটপ মোডে সরাসরি কাজ করবে)।',
    };
  }
}

export async function executeSystemPowerAction(
  action: 'lock' | 'sleep' | 'restart' | 'shutdown'
): Promise<{ ok: boolean; error?: string }> {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      error: 'Power control actions (Lock/Sleep/Restart/Shutdown) are only executed on Windows 10/11 desktop.',
    };
  }

  if (action === 'lock') {
    await runSafeBinary('rundll32.exe', ['user32.dll,LockWorkStation']);
    return { ok: true };
  }
  if (action === 'sleep') {
    await runFixedPowerShell(
      'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState([System.Windows.Forms.PowerState]::Suspend, $false, $false)'
    );
    return { ok: true };
  }
  if (action === 'restart') {
    await runSafeBinary('shutdown.exe', ['/r', '/t', '5']);
    return { ok: true };
  }
  if (action === 'shutdown') {
    await runSafeBinary('shutdown.exe', ['/s', '/t', '5']);
    return { ok: true };
  }
  return { ok: false, error: 'Unsupported power action.' };
}

export async function sendWindowsMediaKey(
  action: 'play_pause' | 'next' | 'prev'
): Promise<{ ok: boolean; error?: string }> {
  if (isEmergencyStopped()) {
    return { ok: false, error: 'Emergency stop is active.' };
  }
  if (process.platform !== 'win32') {
    return {
      ok: false,
      error: 'মিডিয়া কন্ট্রোল (Play/Pause/Next/Prev) Windows 10/11 ডেস্কটপ মোডে কাজ করে।',
    };
  }

  const vkMap: Record<'play_pause' | 'next' | 'prev', number> = {
    play_pause: 0xb3, // VK_MEDIA_PLAY_PAUSE
    next: 0xb0, // VK_MEDIA_NEXT_TRACK
    prev: 0xb1, // VK_MEDIA_PREV_TRACK
  };
  const vk = vkMap[action];
  const script = `
Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public class KitsuMediaKey {
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, int dwFlags, int dwExtraInfo);
}
"@
[KitsuMediaKey]::keybd_event(${vk}, 0, 0, 0)
Start-Sleep -Milliseconds 30
[KitsuMediaKey]::keybd_event(${vk}, 0, 2, 0)
`;
  try {
    await runFixedPowerShell(script, 8000);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Media key dispatch failed.',
    };
  }
}
