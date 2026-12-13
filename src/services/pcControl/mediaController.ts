import { execFile } from 'node:child_process';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { openWebsiteInBrowser } from './appController.ts';
import { openSafePathInOS } from './fileController.ts';
import {
  getAllowedUserRoots,
  isEmergencyStopped,
  isPathWithinAllowedRoots,
  isSensitivePath,
} from './securityEngine.ts';

const execFileAsync = promisify(execFile);

const MAX_DIRECT_DOWNLOAD_BYTES = 250 * 1024 * 1024; // 250 MB safety limit
const DIRECT_MEDIA_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.m4a',
  '.aac',
  '.ogg',
  '.flac',
  '.opus',
  '.mp4',
  '.webm',
  '.mkv',
  '.mov',
]);

function isPrivateOrLoopbackIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '').toLowerCase();
  if (clean === '::1' || clean === '::' || clean === '0.0.0.0') return true;
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    return (
      clean === '::1' ||
      clean.startsWith('fe80:') ||
      clean.startsWith('fc') ||
      clean.startsWith('fd')
    );
  }
  return true;
}

export async function validatePublicDownloadUrl(
  rawUrl: string
): Promise<{ valid: boolean; url?: URL; errorBangla?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, errorBangla: 'ডাউনলোডের লিংকটি সঠিক নয়।' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      errorBangla: 'নিরাপত্তার জন্য শুধুমাত্র https:// বা http:// লিংক ডাউনলোড করা যাবে।',
    };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, errorBangla: 'ইউজারনেম/পাসওয়ার্ডসহ URL অনুমোদিত নয়।' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return {
      valid: false,
      errorBangla: 'নিরাপত্তার জন্য লোকাল বা প্রাইভেট নেটওয়ার্ক লিংক ডাউনলোড করা যাবে না।',
    };
  }

  if (net.isIP(host)) {
    if (isPrivateOrLoopbackIp(host)) {
      return {
        valid: false,
        errorBangla: 'নিরাপত্তার জন্য প্রাইভেট বা লোকাল আইপি থেকে ডাউনলোড ব্লক করা হয়েছে।',
      };
    }
    return { valid: true, url: parsed };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (records.some((rec) => isPrivateOrLoopbackIp(rec.address))) {
      return {
        valid: false,
        errorBangla: 'নিরাপত্তার জন্য প্রাইভেট নেটওয়ার্ক ঠিকানা ডাউনলোড ব্লক করা হয়েছে।',
      };
    }
  } catch {
    // Allow external tool (like yt-dlp) or fetch to report unreachable DNS cleanly if needed
  }

  return { valid: true, url: parsed };
}

export function sanitizeMediaFilename(rawName: string, fallbackExt = '.mp4'): string {
  const withoutTraversal = path.basename(rawName.trim());
  const cleaned = withoutTraversal
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned || `kitsu-media-${Date.now()}${fallbackExt}`;
  const ext = path.extname(base);
  const stem = (ext ? base.slice(0, -ext.length) : base).slice(0, 96).trim() || 'kitsu-media';
  const safeExt = ext && /^[a-z0-9.]{2,10}$/i.test(ext) ? ext : fallbackExt;
  return `${stem}${safeExt}`;
}

export function resolveSafeDownloadDirectory(
  mediaType: 'audio' | 'video',
  approvedFolders: string[]
): { ok: boolean; dir?: string; errorBangla?: string } {
  const home = os.homedir();
  const downloadsDir = path.resolve(home, 'Downloads');
  const preferredSub = mediaType === 'audio' ? path.resolve(home, 'Music') : downloadsDir;

  const targetDir = fs.existsSync(downloadsDir)
    ? downloadsDir
    : fs.existsSync(preferredSub)
      ? preferredSub
      : downloadsDir;

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const allowedRoots = getAllowedUserRoots(approvedFolders);
  if (isSensitivePath(targetDir) || !isPathWithinAllowedRoots(targetDir, allowedRoots)) {
    return {
      ok: false,
      errorBangla: 'নিরাপত্তার জন্য Downloads ফোল্ডার অ্যাক্সেস অনুমোদিত নয়।',
    };
  }

  return { ok: true, dir: targetDir };
}

function buildUniqueTargetPath(dir: string, filename: string): string {
  const safeDir = path.resolve(dir);
  const safeName = sanitizeMediaFilename(filename);
  const ext = path.extname(safeName);
  const stem = safeName.slice(0, safeName.length - ext.length);

  for (let i = 0; i < 100; i++) {
    const candidateName = i === 0 ? `${stem}${ext}` : `${stem}-${i}${ext}`;
    const resolved = path.resolve(safeDir, candidateName);
    if (!resolved.startsWith(safeDir + path.sep)) {
      throw new Error('Path traversal blocked.');
    }
    if (!fs.existsSync(resolved)) {
      return resolved;
    }
  }
  const fallback = path.resolve(safeDir, `${stem}-${Date.now()}${ext}`);
  if (!fallback.startsWith(safeDir + path.sep)) {
    throw new Error('Path traversal blocked.');
  }
  return fallback;
}

function isDirectMediaUrl(urlObj: URL): boolean {
  const ext = path.extname(urlObj.pathname.toLowerCase());
  return DIRECT_MEDIA_EXTENSIONS.has(ext);
}

async function findYtDlpCommand(): Promise<{ bin: string; prefixArgs: string[] } | null> {
  const candidates: Array<{ bin: string; prefixArgs: string[] }> = [];

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || '';
    const userProfile = os.homedir();
    const wingetPkgDir = localAppData
      ? path.join(localAppData, 'Microsoft', 'WinGet', 'Packages')
      : '';
    if (wingetPkgDir && fs.existsSync(wingetPkgDir)) {
      try {
        for (const entry of fs.readdirSync(wingetPkgDir)) {
          if (entry.toLowerCase().startsWith('yt-dlp')) {
            const exeCandidate = path.join(wingetPkgDir, entry, 'yt-dlp.exe');
            if (fs.existsSync(exeCandidate)) {
              candidates.push({ bin: exeCandidate, prefixArgs: [] });
            }
          }
        }
      } catch {
        // ignore unreadable WinGet folder
      }
    }
    candidates.push(
      { bin: 'yt-dlp.exe', prefixArgs: [] },
      { bin: 'yt-dlp', prefixArgs: [] },
      { bin: path.join(userProfile, 'scoop', 'shims', 'yt-dlp.exe'), prefixArgs: [] },
      { bin: 'python', prefixArgs: ['-m', 'yt_dlp'] },
      { bin: 'py', prefixArgs: ['-m', 'yt_dlp'] }
    );
  } else {
    candidates.push(
      { bin: 'yt-dlp', prefixArgs: [] },
      { bin: '/usr/local/bin/yt-dlp', prefixArgs: [] },
      { bin: '/usr/bin/yt-dlp', prefixArgs: [] },
      { bin: 'python3', prefixArgs: ['-m', 'yt_dlp'] }
    );
  }

  for (const cand of candidates) {
    if (path.isAbsolute(cand.bin) && !fs.existsSync(cand.bin)) continue;
    try {
      await execFileAsync(cand.bin, [...cand.prefixArgs, '--version'], {
        timeout: 4000,
        windowsHide: true,
      });
      return cand;
    } catch {
      // try next candidate
    }
  }

  // Final check: try locating via OS PATH lookup (`where.exe` on Windows, `which` on POSIX)
  try {
    const lookupBin = process.platform === 'win32' ? 'where.exe' : 'which';
    const { stdout } = await execFileAsync(lookupBin, ['yt-dlp'], {
      timeout: 3000,
      windowsHide: true,
    });
    const firstFound = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean);
    if (firstFound && fs.existsSync(firstFound)) {
      return { bin: firstFound, prefixArgs: [] };
    }
  } catch {
    // not found on PATH
  }
  return null;
}

async function downloadDirectUrlToFolder(params: {
  initialUrl: URL;
  destDir: string;
  mediaType: 'audio' | 'video';
  signal?: AbortSignal;
}): Promise<{
  ok: boolean;
  filePath?: string;
  filename?: string;
  sizeMb?: number;
  errorBangla?: string;
}> {
  let currentUrl = params.initialUrl;
  let res: Response | null = null;

  for (let redirects = 0; redirects < 4; redirects++) {
    const check = await validatePublicDownloadUrl(currentUrl.href);
    if (!check.valid || !check.url) {
      return { ok: false, errorBangla: check.errorBangla };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    const onParentAbort = () => controller.abort();
    params.signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const response = await fetch(check.url.href, {
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'Kitsu-Desktop-Companion/1.0' },
      });

      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        if (!loc) {
          return { ok: false, errorBangla: 'ডাউনলোড রিডাইরেক্ট লিংকটি সঠিক নয়।' };
        }
        currentUrl = new URL(loc, check.url.href);
        continue;
      }

      res = response;
      break;
    } finally {
      clearTimeout(timer);
      params.signal?.removeEventListener('abort', onParentAbort);
    }
  }

  if (!res || !res.ok || !res.body) {
    return {
      ok: false,
      errorBangla: `ফাইলটি ডাউনলোড করা যায়নি (HTTP ${res?.status ?? 'error'})।`,
    };
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    return {
      ok: false,
      errorBangla: 'এই লিংকটি সরাসরি অডিও/ভিডিও ফাইল নয়, বরং একটি ওয়েবপেজ।',
    };
  }

  const lenHeader = Number(res.headers.get('content-length') || 0);
  if (Number.isFinite(lenHeader) && lenHeader > MAX_DIRECT_DOWNLOAD_BYTES) {
    return {
      ok: false,
      errorBangla: 'ফাইলটি ২৫০ MB নিরাপত্তা সীমার চেয়ে বড়।',
    };
  }

  const defaultExt =
    contentType.includes('audio/mpeg') || contentType.includes('mp3')
      ? '.mp3'
      : contentType.includes('audio/mp4') || contentType.includes('m4a')
        ? '.m4a'
        : contentType.includes('webm')
          ? '.webm'
          : params.mediaType === 'audio'
            ? '.mp3'
            : '.mp4';

  const urlBase = path.basename(currentUrl.pathname) || `kitsu-${params.mediaType}${defaultExt}`;
  const finalPath = buildUniqueTargetPath(params.destDir, sanitizeMediaFilename(urlBase, defaultExt));
  const tempPath = `${finalPath}.part`;

  let downloadedBytes = 0;
  try {
    const nodeStream = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream);
    nodeStream.on('data', (chunk: Buffer) => {
      downloadedBytes += chunk.length;
      if (downloadedBytes > MAX_DIRECT_DOWNLOAD_BYTES) {
        nodeStream.destroy(new Error('File exceeds 250 MB safety limit.'));
      }
    });
    await pipeline(nodeStream, fs.createWriteStream(tempPath), { signal: params.signal });
    fs.renameSync(tempPath, finalPath);
    const stat = fs.statSync(finalPath);
    return {
      ok: true,
      filePath: finalPath,
      filename: path.basename(finalPath),
      sizeMb: Math.round((stat.size / (1024 * 1024)) * 10) / 10,
    };
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // ignore cleanup failure
      }
    }
    return {
      ok: false,
      errorBangla:
        err instanceof Error ? `ডাউনলোড ব্যর্থ হয়েছে: ${err.message}` : 'ডাউনলোড সম্পন্ন করা যায়নি।',
    };
  }
}

export async function downloadMediaSafe(params: {
  url?: string;
  query?: string;
  mediaType?: 'audio' | 'video';
  approvedFolders: string[];
  signal?: AbortSignal;
}): Promise<{
  ok: boolean;
  filePath?: string;
  filename?: string;
  sizeMb?: number;
  mediaType: 'audio' | 'video';
  needsYtDlp?: boolean;
  installCommand?: string;
  searchUrl?: string;
  errorBangla?: string;
}> {
  const mediaType = params.mediaType === 'audio' ? 'audio' : 'video';

  if (isEmergencyStopped()) {
    return { ok: false, mediaType, errorBangla: 'জরুরি স্টপ চালু আছে।' };
  }

  const dest = resolveSafeDownloadDirectory(mediaType, params.approvedFolders);
  if (!dest.ok || !dest.dir) {
    return { ok: false, mediaType, errorBangla: dest.errorBangla };
  }

  const rawUrl = (params.url || '').trim();
  const rawQuery = (params.query || '').trim();

  if (!rawUrl && !rawQuery) {
    return {
      ok: false,
      mediaType,
      errorBangla: 'কোন গান বা ভিডিও ডাউনলোড করবো? নাম বা লিংকটা বলো।',
    };
  }

  // Case 1: Direct URL download (no yt-dlp needed)
  if (rawUrl) {
    const urlCheck = await validatePublicDownloadUrl(rawUrl);
    if (!urlCheck.valid || !urlCheck.url) {
      return { ok: false, mediaType, errorBangla: urlCheck.errorBangla };
    }

    if (isDirectMediaUrl(urlCheck.url)) {
      const direct = await downloadDirectUrlToFolder({
        initialUrl: urlCheck.url,
        destDir: dest.dir,
        mediaType,
        signal: params.signal,
      });
      return { ...direct, mediaType };
    }
  }

  // Case 2: Streaming URL (YouTube, etc.) or Song/Video Search Query via yt-dlp
  const ytdlp = await findYtDlpCommand();
  const fallbackSearchText = rawQuery || rawUrl;
  const youtubeSearchUrl = rawUrl
    ? rawUrl
    : `https://www.youtube.com/results?search_query=${encodeURIComponent(fallbackSearchText)}`;

  if (!ytdlp) {
    return {
      ok: false,
      mediaType,
      needsYtDlp: true,
      installCommand: 'winget install yt-dlp.yt-dlp',
      searchUrl: youtubeSearchUrl,
      errorBangla:
        'YouTube বা নাম থেকে সরাসরি গান/ভিডিও ডাউনলোড করতে Windows-এ `yt-dlp` টুলটি দরকার (টার্মিনালে `winget install yt-dlp.yt-dlp` চালালেই ইনস্টল হবে)। সরাসরি `.mp3`/`.mp4` লিংক দিলে এখনই ডাউনলোড করতে পারবো!',
    };
  }

  const targetArg = rawUrl ? rawUrl : `ytsearch1:${rawQuery}`;
  const baseCommonArgs = [
    ...ytdlp.prefixArgs,
    '--no-playlist',
    '--no-exec',
    '--restrict-filenames',
    '--no-part',
    '-P',
    dest.dir,
    '-o',
    '%(title).80s.%(ext)s',
    '--print',
    'after_move:filepath',
  ];

  const attemptArgSets: string[][] =
    mediaType === 'audio'
      ? [
          [...baseCommonArgs, '-x', '--audio-format', 'mp3', targetArg],
          [...baseCommonArgs, '-f', 'bestaudio[ext=m4a]/bestaudio/best', targetArg],
        ]
      : [
          [
            ...baseCommonArgs,
            '-f',
            'best[ext=mp4]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best',
            targetArg,
          ],
        ];

  let lastErr = '';
  for (const args of attemptArgSets) {
    try {
      const { stdout } = await execFileAsync(ytdlp.bin, args, {
        timeout: 180_000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
        signal: params.signal,
      });
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const printedPath = lines[lines.length - 1] || '';
      const resolvedOut = printedPath ? path.resolve(printedPath) : '';
      if (
        resolvedOut &&
        resolvedOut.startsWith(path.resolve(dest.dir) + path.sep) &&
        fs.existsSync(resolvedOut)
      ) {
        const stat = fs.statSync(resolvedOut);
        return {
          ok: true,
          mediaType,
          filePath: resolvedOut,
          filename: path.basename(resolvedOut),
          sizeMb: Math.round((stat.size / (1024 * 1024)) * 10) / 10,
        };
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    ok: false,
    mediaType,
    searchUrl: youtubeSearchUrl,
    errorBangla: lastErr
      ? `ডাউনলোড করা যায়নি (${lastErr.slice(0, 120)})।`
      : 'গান বা ভিডিওটি ডাউনলোড করা যায়নি।',
  };
}

const PLAYABLE_AUDIO_EXTS = new Set(['.mp3', '.m4a', '.wav', '.flac', '.ogg', '.aac', '.opus', '.wma']);
const PLAYABLE_VIDEO_EXTS = new Set(['.mp4', '.mkv', '.webm', '.mov', '.avi']);

export interface LocalMediaMatch {
  name: string;
  fullPath: string;
  modifiedAtMs: number;
}

export function findLocalPlayableMedia(params: {
  mediaType: 'audio' | 'video';
  query?: string;
  approvedFolders: string[];
}): LocalMediaMatch | null {
  const allowedRoots = getAllowedUserRoots(params.approvedFolders);
  const home = os.homedir();
  const preferredDirs =
    params.mediaType === 'audio'
      ? [path.resolve(home, 'Music'), path.resolve(home, 'Downloads'), ...allowedRoots]
      : [path.resolve(home, 'Videos'), path.resolve(home, 'Downloads'), ...allowedRoots];

  const uniqueDirs: string[] = [];
  for (const dir of preferredDirs) {
    const resolved = path.resolve(dir);
    if (
      !uniqueDirs.includes(resolved) &&
      !isSensitivePath(resolved) &&
      isPathWithinAllowedRoots(resolved, allowedRoots) &&
      fs.existsSync(resolved)
    ) {
      uniqueDirs.push(resolved);
    }
  }

  const extSet = params.mediaType === 'audio' ? PLAYABLE_AUDIO_EXTS : PLAYABLE_VIDEO_EXTS;
  const collected: LocalMediaMatch[] = [];
  const seenPaths = new Set<string>();

  for (const rootDir of uniqueDirs) {
    if (collected.length >= 120) break;
    const queue: Array<{ dir: string; depth: number }> = [{ dir: rootDir, depth: 0 }];
    while (queue.length > 0 && collected.length < 120) {
      const current = queue.shift()!;
      if (current.depth > 2) continue;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(current.dir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (collected.length >= 120) break;
        const fullPath = path.resolve(current.dir, entry.name);
        if (isSensitivePath(fullPath) || !isPathWithinAllowedRoots(fullPath, allowedRoots)) {
          continue;
        }
        if (entry.isDirectory()) {
          if (!entry.name.startsWith('.') && entry.name !== 'node_modules') {
            queue.push({ dir: fullPath, depth: current.depth + 1 });
          }
          continue;
        }
        const ext = path.extname(entry.name).toLowerCase();
        if (!extSet.has(ext) || seenPaths.has(fullPath)) continue;
        seenPaths.add(fullPath);
        try {
          const stat = fs.statSync(fullPath);
          if (stat.isFile()) {
            collected.push({
              name: entry.name,
              fullPath,
              modifiedAtMs: stat.mtimeMs,
            });
          }
        } catch {
          // ignore unreadable media entry
        }
      }
    }
  }

  if (collected.length === 0) return null;

  const cleanQuery = (params.query || '').trim().toLowerCase();
  if (cleanQuery) {
    const tokens = cleanQuery.split(/\s+/).filter((t) => t.length >= 2);
    let best: LocalMediaMatch | null = null;
    let bestScore = 0;

    for (const item of collected) {
      const lower = item.name.toLowerCase();
      let score = 0;
      if (lower.includes(cleanQuery)) {
        score += 100;
      }
      for (const tok of tokens) {
        if (lower.includes(tok)) score += 20;
      }
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
    return bestScore > 0 ? best : null;
  }

  // Generic request ("Ekta gan play koro"): pick randomly from the newest tracks
  collected.sort((a, b) => b.modifiedAtMs - a.modifiedAtMs);
  const topPool = collected.slice(0, Math.min(8, collected.length));
  return topPool[Math.floor(Math.random() * topPool.length)] ?? collected[0];
}

const YOUTUBE_VIDEO_ID_RX = /^[A-Za-z0-9_-]{11}$/;

export function extractYoutubeVideoId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (YOUTUBE_VIDEO_ID_RX.test(trimmed)) return trimmed;

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
    return YOUTUBE_VIDEO_ID_RX.test(seg) ? seg : null;
  }

  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    const vParam = parsed.searchParams.get('v') || '';
    if (YOUTUBE_VIDEO_ID_RX.test(vParam)) return vParam;

    const parts = parsed.pathname.split('/').filter(Boolean);
    if (
      parts.length >= 2 &&
      (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') &&
      YOUTUBE_VIDEO_ID_RX.test(parts[1])
    ) {
      return parts[1];
    }
  }

  return null;
}

export function buildYoutubeAutoPlayUrls(videoId: string): {
  watchUrl: string;
  embedUrl: string;
} {
  return {
    watchUrl: `https://www.youtube.com/watch?v=${videoId}&autoplay=1`,
    embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0`,
  };
}

function decodeJsonStringFragment(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw.replace(/\\u0026/gi, '&').replace(/\\"/g, '"').trim();
  }
}

export function extractFirstYoutubeVideoFromHtml(
  html: string
): { videoId: string; title?: string } | null {
  if (!html) return null;
  const rx = /"videoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"/g;
  const match = rx.exec(html);
  if (!match?.[1] || !YOUTUBE_VIDEO_ID_RX.test(match[1])) {
    return null;
  }

  const videoId = match[1];
  const windowSlice = html.slice(match.index, match.index + 2400);
  const titleMatch =
    /"title":\{"runs":\[\{"text":"([^"\\]*(?:\\.[^"\\]*)*)"/.exec(windowSlice) ||
    /"title":\{"simpleText":"([^"\\]*(?:\\.[^"\\]*)*)"/.exec(windowSlice);

  const title = titleMatch?.[1] ? decodeJsonStringFragment(titleMatch[1]).trim() : undefined;
  return { videoId, title };
}

export async function resolveYoutubeAutoPlayVideo(
  queryOrUrl: string,
  options?: {
    fetchFn?: typeof fetch;
    useYtDlp?: boolean;
  }
): Promise<{
  ok: boolean;
  videoId?: string;
  title?: string;
  watchUrl?: string;
  embedUrl?: string;
  searchUrl: string;
}> {
  const clean = queryOrUrl.trim();
  const directId = extractYoutubeVideoId(clean);
  if (directId) {
    const urls = buildYoutubeAutoPlayUrls(directId);
    return {
      ok: true,
      videoId: directId,
      watchUrl: urls.watchUrl,
      embedUrl: urls.embedUrl,
      searchUrl: urls.watchUrl,
    };
  }

  const effectiveQuery = clean || 'trending music videos';
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(effectiveQuery)}`;
  const fetchImpl = options?.fetchFn ?? fetch;

  // Step 1: Fast zero-key lookup from YouTube search ytInitialData
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetchImpl(`${searchUrl}&hl=en`, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (res.ok) {
        const html = await res.text();
        const extracted = extractFirstYoutubeVideoFromHtml(html);
        if (extracted?.videoId) {
          const urls = buildYoutubeAutoPlayUrls(extracted.videoId);
          return {
            ok: true,
            videoId: extracted.videoId,
            title: extracted.title,
            watchUrl: urls.watchUrl,
            embedUrl: urls.embedUrl,
            searchUrl,
          };
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Fall through to yt-dlp or search URL fallback
  }

  // Step 2: Optional local yt-dlp resolution fallback
  if (options?.useYtDlp !== false) {
    try {
      const ytdlp = await findYtDlpCommand();
      if (ytdlp) {
        const { stdout } = await execFileAsync(
          ytdlp.bin,
          [
            ...ytdlp.prefixArgs,
            '--no-playlist',
            '--no-exec',
            '--get-id',
            '--get-title',
            `ytsearch1:${effectiveQuery}`,
          ],
          { timeout: 7000, windowsHide: true }
        );
        const lines = stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        const foundId = lines.find((l) => YOUTUBE_VIDEO_ID_RX.test(l));
        if (foundId) {
          const title = lines.find((l) => l !== foundId);
          const urls = buildYoutubeAutoPlayUrls(foundId);
          return {
            ok: true,
            videoId: foundId,
            title,
            watchUrl: urls.watchUrl,
            embedUrl: urls.embedUrl,
            searchUrl,
          };
        }
      }
    } catch {
      // Fallback gracefully to YouTube search URL
    }
  }

  return { ok: false, searchUrl };
}

export async function playMediaTrack(params: {
  query?: string;
  url?: string;
  mediaType?: 'audio' | 'video';
  preferredSource?: 'auto' | 'local' | 'youtube' | 'spotify';
  preferredBrowser?: string;
  autoPlay?: boolean;
  approvedFolders: string[];
  fetchFn?: typeof fetch;
}): Promise<{
  ok: boolean;
  source: 'local' | 'youtube' | 'spotify';
  mediaType: 'audio' | 'video';
  title: string;
  filePath?: string;
  filename?: string;
  url?: string;
  searchUrl?: string;
  videoId?: string;
  embedUrl?: string;
  autoPlay?: boolean;
  siteName?: string;
  browserName?: string;
  openedLocally?: boolean;
  errorBangla?: string;
}> {
  const mediaType = params.mediaType === 'video' ? 'video' : 'audio';
  const directUrl = (params.url || '').trim();
  const preferredSource = directUrl ? 'youtube' : params.preferredSource || 'auto';
  const cleanQuery = (params.query || '').trim();
  const autoPlay = Boolean(params.autoPlay || directUrl);

  if (isEmergencyStopped()) {
    return {
      ok: false,
      source: 'youtube',
      mediaType,
      title: cleanQuery || 'Media',
      errorBangla: 'জরুরি স্টপ চালু আছে।',
    };
  }

  // Try safe local audio/video playback first when user requested local or auto (and no direct URL)
  if (!directUrl && (preferredSource === 'auto' || preferredSource === 'local')) {
    const localHit = findLocalPlayableMedia({
      mediaType,
      query: cleanQuery,
      approvedFolders: params.approvedFolders,
    });
    if (localHit) {
      const opened = openSafePathInOS(localHit.fullPath, params.approvedFolders, false);
      if (opened.ok) {
        return {
          ok: true,
          source: 'local',
          mediaType,
          title: localHit.name,
          filePath: localHit.fullPath,
          filename: localHit.name,
          openedLocally: process.platform === 'win32',
        };
      }
    }
    if (preferredSource === 'local') {
      return {
        ok: false,
        source: 'local',
        mediaType,
        title: cleanQuery || 'Local Media',
        errorBangla: cleanQuery
          ? `তোমার পিসির Music বা Downloads ফোল্ডারে "${cleanQuery}" খুঁজে পাওয়া যায়নি। চাইলে নাম বলে অনলাইনে YouTube থেকে চালিয়ে দিতে পারি!`
          : 'তোমার পিসির Music বা Downloads ফোল্ডারে কোনো গান পাওয়া যায়নি। চাইলে কোনো গানের নাম বলো, আমি YouTube-এ চালিয়ে দিচ্ছি!',
      };
    }
  }

  const targetSite = preferredSource === 'spotify' ? 'spotify' : 'youtube';
  const effectiveQuery =
    cleanQuery ||
    (targetSite === 'youtube'
      ? mediaType === 'audio'
        ? 'top bangla songs mix'
        : 'trending music videos'
      : 'top hits');

  if (targetSite === 'youtube' && autoPlay) {
    const resolvedYt = await resolveYoutubeAutoPlayVideo(directUrl || effectiveQuery, {
      fetchFn: params.fetchFn,
      useYtDlp: !params.fetchFn,
    });

    if (resolvedYt.ok && resolvedYt.watchUrl && resolvedYt.videoId) {
      const webRes = await openWebsiteInBrowser({
        urlOrSite: resolvedYt.watchUrl,
        preferredBrowser: params.preferredBrowser,
      });

      return {
        ok: webRes.ok,
        source: 'youtube',
        mediaType,
        title: resolvedYt.title || cleanQuery || 'YouTube Video',
        url: webRes.url || resolvedYt.watchUrl,
        searchUrl: resolvedYt.searchUrl,
        videoId: resolvedYt.videoId,
        embedUrl: resolvedYt.embedUrl,
        autoPlay: true,
        siteName: 'YouTube',
        browserName: webRes.browserName,
        openedLocally: webRes.openedLocally,
        errorBangla: webRes.error,
      };
    }
  }

  const webRes = await openWebsiteInBrowser({
    urlOrSite: targetSite,
    searchQuery: effectiveQuery,
    preferredBrowser: params.preferredBrowser,
  });

  return {
    ok: webRes.ok,
    source: targetSite,
    mediaType,
    title: cleanQuery || (mediaType === 'audio' ? `${targetSite} Song` : `${targetSite} Video`),
    url: webRes.url,
    searchUrl: webRes.url,
    autoPlay,
    siteName: webRes.siteName || (targetSite === 'spotify' ? 'Spotify Web' : 'YouTube'),
    browserName: webRes.browserName,
    openedLocally: webRes.openedLocally,
    errorBangla: webRes.error,
  };
}
