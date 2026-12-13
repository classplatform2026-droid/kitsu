import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getAllowedUserRoots,
  isPathWithinAllowedRoots,
  isSensitivePath,
  runFixedPowerShell,
} from './securityEngine.ts';

const FOLDER_ALIASES: Record<string, string> = {
  downloads: 'Downloads',
  download: 'Downloads',
  ডাউনলোড: 'Downloads',
  ডাউনলোডস: 'Downloads',
  desktop: 'Desktop',
  ডেস্কটপ: 'Desktop',
  documents: 'Documents',
  document: 'Documents',
  ডকুমেন্ট: 'Documents',
  ডকুমেন্টস: 'Documents',
  pictures: 'Pictures',
  picture: 'Pictures',
  ছবি: 'Pictures',
  music: 'Music',
  গান: 'Music',
  videos: 'Videos',
  video: 'Videos',
  ভিডিও: 'Videos',
};

export function resolveSafeFolderOrPath(
  rawInput: string,
  approvedFolders: string[]
): { ok: boolean; resolvedPath?: string; errorBangla?: string } {
  const cleaned = rawInput.trim();
  if (!cleaned) {
    return { ok: false, errorBangla: 'কোন ফোল্ডার বা ফাইলের কথা বলছো তা পরিষ্কার নয়।' };
  }

  const home = os.homedir();
  const aliasKey = cleaned.toLowerCase();
  let candidate = cleaned;

  if (FOLDER_ALIASES[aliasKey]) {
    candidate = path.join(home, FOLDER_ALIASES[aliasKey]);
  } else if (/^(?:approved(?:\s+folder)?|অনুমোদিত(?:\s+ফোল্ডার)?)$/i.test(cleaned)) {
    const firstApproved = approvedFolders.find((f) => f && f.trim());
    candidate = firstApproved ? firstApproved.trim() : path.join(home, 'Downloads');
  } else if (!path.isAbsolute(cleaned)) {
    // Check if matches an approved custom folder by basename first
    const matchedApproved = approvedFolders.find(
      (f) => f && path.basename(path.resolve(f.trim())).toLowerCase() === aliasKey
    );
    if (matchedApproved) {
      candidate = path.resolve(matchedApproved.trim());
    } else {
      // Check if relative to user roots
      const roots = getAllowedUserRoots(approvedFolders);
      const firstExisting = roots
        .map((r) => path.resolve(r, cleaned))
        .find((p) => fs.existsSync(p));
      candidate = firstExisting || path.resolve(roots[0] || home, cleaned);
    }
  }

  const resolved = path.resolve(candidate);
  if (isSensitivePath(resolved)) {
    return {
      ok: false,
      errorBangla: 'নিরাপত্তার জন্য সিস্টেম বা সংবেদনশীল ফোল্ডারে অ্যাক্সেস অনুমোদিত নয়।',
    };
  }

  const allowedRoots = getAllowedUserRoots(approvedFolders);
  if (!isPathWithinAllowedRoots(resolved, allowedRoots)) {
    return {
      ok: false,
      errorBangla:
        'এই লোকেশনটি অনুমোদিত ফোল্ডারের বাইরে। Settings থেকে ফোল্ডারটি অনুমোদন করে নাও।',
    };
  }

  return { ok: true, resolvedPath: resolved };
}

function isRealPathWithinRoot(targetPath: string, rootPath: string): boolean {
  try {
    const realRoot = fs.realpathSync(rootPath);
    const realTarget = fs.realpathSync(targetPath);
    return realTarget === realRoot || realTarget.startsWith(realRoot + path.sep);
  } catch {
    return false;
  }
}

export function searchFilesAndFolders(params: {
  query: string;
  extension?: string;
  folder?: string;
  approvedFolders: string[];
  limit?: number;
}): Array<{ name: string; fullPath: string; isDirectory: boolean; sizeBytes: number; modifiedAt: string }> {
  const roots = params.folder
    ? (() => {
        const res = resolveSafeFolderOrPath(params.folder, params.approvedFolders);
        return res.ok && res.resolvedPath ? [res.resolvedPath] : [];
      })()
    : getAllowedUserRoots(params.approvedFolders);

  const q = params.query.trim().toLowerCase();
  const extFilter = params.extension
    ? (params.extension.startsWith('.') ? params.extension : `.${params.extension}`).toLowerCase()
    : '';
  const maxResults = Math.min(40, Math.max(1, params.limit ?? 20));
  const results: Array<{
    name: string;
    fullPath: string;
    isDirectory: boolean;
    sizeBytes: number;
    modifiedAt: string;
  }> = [];

  for (const root of roots) {
    if (results.length >= maxResults || !fs.existsSync(root)) continue;
    const queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];

    while (queue.length > 0 && results.length < maxResults) {
      const current = queue.shift()!;
      if (current.depth > 3) continue;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(current.dir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (results.length >= maxResults) break;
        if (entry.isSymbolicLink()) continue;
        const fullPath = path.resolve(current.dir, entry.name);
        if (isSensitivePath(fullPath)) continue;
        if (!fullPath.startsWith(root + path.sep) && fullPath !== root) continue;
        if (!isRealPathWithinRoot(fullPath, root)) continue;

        const lowerName = entry.name.toLowerCase();
        const matchesQuery = !q || lowerName.includes(q);
        const matchesExt = !extFilter || (!entry.isDirectory() && lowerName.endsWith(extFilter));

        if (matchesQuery && matchesExt) {
          try {
            const st = fs.statSync(fullPath);
            results.push({
              name: entry.name,
              fullPath,
              isDirectory: entry.isDirectory(),
              sizeBytes: st.size,
              modifiedAt: st.mtime.toISOString(),
            });
          } catch {
            // skip unreadable item
          }
        }

        if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') {
          queue.push({ dir: fullPath, depth: current.depth + 1 });
        }
      }
    }
  }

  return results;
}

const AUDIO_MEDIA_EXTS = new Set(['.mp3', '.m4a', '.wav', '.flac', '.ogg', '.aac', '.opus', '.wma']);
const VIDEO_MEDIA_EXTS = new Set(['.mp4', '.mkv', '.webm', '.mov', '.avi', '.m4v', '.flv']);

export function listMediaFilesInSafeFolders(params: {
  mediaType?: 'audio' | 'video' | 'all';
  folder?: string;
  approvedFolders: string[];
  limit?: number;
}): Array<{
  name: string;
  fullPath: string;
  kind: 'audio' | 'video';
  ext: string;
  parentFolder: string;
  sizeBytes: number;
  modifiedAt: string;
}> {
  const mediaType = params.mediaType || 'all';
  const maxResults = Math.min(80, Math.max(1, params.limit ?? 40));

  const roots = params.folder
    ? (() => {
        const res = resolveSafeFolderOrPath(params.folder, params.approvedFolders);
        return res.ok && res.resolvedPath ? [res.resolvedPath] : [];
      })()
    : (() => {
        const home = os.homedir();
        const allowed = getAllowedUserRoots(params.approvedFolders);
        const preferred = [
          path.resolve(home, 'Downloads'),
          path.resolve(home, 'Videos'),
          path.resolve(home, 'Music'),
          path.resolve(home, 'Desktop'),
          path.resolve(home, 'Documents'),
          ...allowed,
        ];
        const unique: string[] = [];
        for (const r of preferred) {
          const resolved = path.resolve(r);
          if (
            !unique.includes(resolved) &&
            !isSensitivePath(resolved) &&
            isPathWithinAllowedRoots(resolved, allowed)
          ) {
            unique.push(resolved);
          }
        }
        return unique;
      })();

  const results: Array<{
    name: string;
    fullPath: string;
    kind: 'audio' | 'video';
    ext: string;
    parentFolder: string;
    sizeBytes: number;
    modifiedAt: string;
  }> = [];
  const seenFiles = new Set<string>();

  for (const root of roots) {
    if (results.length >= maxResults || !fs.existsSync(root)) continue;
    const queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];

    while (queue.length > 0 && results.length < maxResults) {
      const current = queue.shift()!;
      if (current.depth > 4) continue;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(current.dir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (results.length >= maxResults) break;
        if (entry.isSymbolicLink()) continue;
        const fullPath = path.resolve(current.dir, entry.name);
        if (isSensitivePath(fullPath)) continue;
        if (!fullPath.startsWith(root + path.sep) && fullPath !== root) continue;
        if (!isRealPathWithinRoot(fullPath, root)) continue;

        if (entry.isDirectory()) {
          if (!entry.name.startsWith('.') && entry.name !== 'node_modules') {
            queue.push({ dir: fullPath, depth: current.depth + 1 });
          }
          continue;
        }

        if (!entry.isFile()) continue;
        const ext = path.extname(entry.name).toLowerCase();
        const isAudio = AUDIO_MEDIA_EXTS.has(ext);
        const isVideo = VIDEO_MEDIA_EXTS.has(ext);
        if (!isAudio && !isVideo) continue;
        if (mediaType === 'audio' && !isAudio) continue;
        if (mediaType === 'video' && !isVideo) continue;
        if (seenFiles.has(fullPath)) continue;
        seenFiles.add(fullPath);

        try {
          const st = fs.statSync(fullPath);
          results.push({
            name: entry.name,
            fullPath,
            kind: isVideo ? 'video' : 'audio',
            ext,
            parentFolder: path.basename(current.dir) || root,
            sizeBytes: st.size,
            modifiedAt: st.mtime.toISOString(),
          });
        } catch {
          // skip unreadable file
        }
      }
    }
  }

  results.sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt));
  return results;
}

export function readSafeFileMetadata(
  targetInput: string,
  approvedFolders: string[]
): {
  ok: boolean;
  metadata?: {
    name: string;
    fullPath: string;
    extension: string;
    isDirectory: boolean;
    sizeBytes: number;
    createdAt: string;
    modifiedAt: string;
  };
  errorBangla?: string;
} {
  const resolved = resolveSafeFolderOrPath(targetInput, approvedFolders);
  if (!resolved.ok || !resolved.resolvedPath) {
    return { ok: false, errorBangla: resolved.errorBangla };
  }
  if (!fs.existsSync(resolved.resolvedPath)) {
    return { ok: false, errorBangla: `"${path.basename(resolved.resolvedPath)}" খুঁজে পাওয়া যায়নি।` };
  }
  const st = fs.statSync(resolved.resolvedPath);
  return {
    ok: true,
    metadata: {
      name: path.basename(resolved.resolvedPath),
      fullPath: resolved.resolvedPath,
      extension: path.extname(resolved.resolvedPath),
      isDirectory: st.isDirectory(),
      sizeBytes: st.size,
      createdAt: st.birthtime.toISOString(),
      modifiedAt: st.mtime.toISOString(),
    },
  };
}

export function openSafePathInOS(
  targetInput: string,
  approvedFolders: string[],
  expectDirectory = false
): { ok: boolean; openedPath?: string; errorBangla?: string } {
  const resolved = resolveSafeFolderOrPath(targetInput, approvedFolders);
  if (!resolved.ok || !resolved.resolvedPath) {
    return { ok: false, errorBangla: resolved.errorBangla };
  }
  if (!fs.existsSync(resolved.resolvedPath)) {
    return {
      ok: false,
      errorBangla: `"${path.basename(resolved.resolvedPath)}" খুঁজে পাওয়া যায়নি।`,
    };
  }
  const st = fs.statSync(resolved.resolvedPath);
  if (expectDirectory && !st.isDirectory()) {
    return { ok: false, errorBangla: 'এটি কোনো ফোল্ডার নয়।' };
  }

  if (process.platform === 'win32') {
    const child = spawn('explorer.exe', [resolved.resolvedPath], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    return { ok: true, openedPath: resolved.resolvedPath };
  }

  // On headless Linux preview, verify existence & list preview safely
  return { ok: true, openedPath: resolved.resolvedPath };
}

export function createSafeFolder(params: {
  parentFolder: string;
  folderName: string;
  approvedFolders: string[];
}): { ok: boolean; createdPath?: string; errorBangla?: string } {
  const rawName = params.folderName.trim();
  if (!rawName || rawName === '.' || rawName.includes('..') || /[<>:"/\\|?*]/.test(rawName)) {
    return { ok: false, errorBangla: 'অননুমোদিত ফোল্ডারের নাম বা পাথ ট্রাভার্সাল ব্লক করা হয়েছে।' };
  }
  const cleanName = rawName;

  const parentResolved = resolveSafeFolderOrPath(params.parentFolder, params.approvedFolders);
  if (!parentResolved.ok || !parentResolved.resolvedPath) {
    return { ok: false, errorBangla: parentResolved.errorBangla };
  }
  if (!fs.existsSync(parentResolved.resolvedPath)) {
    return { ok: false, errorBangla: 'প্যারেন্ট ফোল্ডারটি খুঁজে পাওয়া যায়নি।' };
  }

  const target = path.resolve(parentResolved.resolvedPath, cleanName);
  if (!target.startsWith(parentResolved.resolvedPath + path.sep)) {
    return { ok: false, errorBangla: 'অননুমোদিত ফোল্ডার পাথ।' };
  }
  if (fs.existsSync(target)) {
    return { ok: false, errorBangla: `"${cleanName}" ফোল্ডারটি আগে থেকেই আছে।` };
  }

  fs.mkdirSync(target, { recursive: false });
  return { ok: true, createdPath: target };
}

export function renameSafeItem(params: {
  targetPath: string;
  newName: string;
  approvedFolders: string[];
}): { ok: boolean; newPath?: string; errorBangla?: string } {
  const cleanNewName = path.basename(params.newName.trim()).replace(/[<>:"/\\|?*]/g, '');
  if (!cleanNewName) {
    return { ok: false, errorBangla: 'নতুন নামটি সঠিক নয়।' };
  }
  const src = resolveSafeFolderOrPath(params.targetPath, params.approvedFolders);
  if (!src.ok || !src.resolvedPath) {
    return { ok: false, errorBangla: src.errorBangla };
  }
  if (!fs.existsSync(src.resolvedPath)) {
    return { ok: false, errorBangla: 'টার্গেট ফাইল বা ফোল্ডারটি পাওয়া যায়নি।' };
  }
  const dest = path.resolve(path.dirname(src.resolvedPath), cleanNewName);
  if (fs.existsSync(dest)) {
    return { ok: false, errorBangla: `"${cleanNewName}" নামে আগেই একটি ফাইল আছে, ওভাররাইট করা হয়নি।` };
  }
  fs.renameSync(src.resolvedPath, dest);
  return { ok: true, newPath: dest };
}

export function copyOrMoveSafeFile(params: {
  mode: 'copy' | 'move';
  sourcePath: string;
  destFolder: string;
  approvedFolders: string[];
}): { ok: boolean; destPath?: string; errorBangla?: string } {
  const src = resolveSafeFolderOrPath(params.sourcePath, params.approvedFolders);
  const dstDir = resolveSafeFolderOrPath(params.destFolder, params.approvedFolders);
  if (!src.ok || !src.resolvedPath) return { ok: false, errorBangla: src.errorBangla };
  if (!dstDir.ok || !dstDir.resolvedPath) return { ok: false, errorBangla: dstDir.errorBangla };

  if (!fs.existsSync(src.resolvedPath)) {
    return { ok: false, errorBangla: 'সোর্স ফাইলটি খুঁজে পাওয়া যায়নি।' };
  }
  if (!fs.existsSync(dstDir.resolvedPath) || !fs.statSync(dstDir.resolvedPath).isDirectory()) {
    return { ok: false, errorBangla: 'গন্তব্য ফোল্ডারটি সঠিক নয়।' };
  }

  const finalDest = path.resolve(dstDir.resolvedPath, path.basename(src.resolvedPath));
  if (fs.existsSync(finalDest)) {
    return {
      ok: false,
      errorBangla: `গন্তব্যে "${path.basename(finalDest)}" আগেই আছে, দুর্ঘটনাবশত ওভাররাইট এড়াতে অপারেশন বাতিল করা হয়েছে।`,
    };
  }

  if (params.mode === 'copy') {
    fs.cpSync(src.resolvedPath, finalDest, { recursive: true, errorOnExist: true });
  } else {
    try {
      fs.renameSync(src.resolvedPath, finalDest);
    } catch {
      fs.cpSync(src.resolvedPath, finalDest, { recursive: true, errorOnExist: true });
      fs.rmSync(src.resolvedPath, { recursive: true, force: false });
    }
  }
  return { ok: true, destPath: finalDest };
}

export const ORGANIZE_MAP: Record<string, string> = {
  // Images (ছবি)
  '.png': 'Images',
  '.jpg': 'Images',
  '.jpeg': 'Images',
  '.webp': 'Images',
  '.gif': 'Images',
  '.svg': 'Images',
  '.heic': 'Images',
  '.heif': 'Images',
  '.avif': 'Images',
  '.bmp': 'Images',
  '.ico': 'Images',
  '.tiff': 'Images',
  // PDFs (পিডিএফ)
  '.pdf': 'PDFs',
  // Videos (ভিডিও)
  '.mp4': 'Videos',
  '.mkv': 'Videos',
  '.mov': 'Videos',
  '.webm': 'Videos',
  '.avi': 'Videos',
  '.wmv': 'Videos',
  '.flv': 'Videos',
  '.m4v': 'Videos',
  '.3gp': 'Videos',
  // Software / Installers (সফটওয়্যার)
  '.exe': 'Software',
  '.msi': 'Software',
  '.msix': 'Software',
  '.msixbundle': 'Software',
  '.dmg': 'Software',
  '.pkg': 'Software',
  '.deb': 'Software',
  '.rpm': 'Software',
  '.appimage': 'Software',
  '.apk': 'Software',
  '.apkm': 'Software',
  '.xapk': 'Software',
  '.bat': 'Software',
  '.cmd': 'Software',
  // Documents (ডকুমেন্টস)
  '.doc': 'Documents',
  '.docx': 'Documents',
  '.txt': 'Documents',
  '.md': 'Documents',
  '.rtf': 'Documents',
  '.odt': 'Documents',
  '.xlsx': 'Documents',
  '.xls': 'Documents',
  '.csv': 'Documents',
  '.pptx': 'Documents',
  '.ppt': 'Documents',
  '.epub': 'Documents',
  // Audio (অডিও)
  '.mp3': 'Audio',
  '.wav': 'Audio',
  '.flac': 'Audio',
  '.aac': 'Audio',
  '.ogg': 'Audio',
  '.m4a': 'Audio',
  '.opus': 'Audio',
  '.wma': 'Audio',
  // Archives (আর্কাইভ)
  '.zip': 'Archives',
  '.rar': 'Archives',
  '.7z': 'Archives',
  '.tar': 'Archives',
  '.gz': 'Archives',
  '.bz2': 'Archives',
  '.xz': 'Archives',
  '.iso': 'Archives',
  // Code (কোড)
  '.ts': 'Code',
  '.tsx': 'Code',
  '.js': 'Code',
  '.jsx': 'Code',
  '.py': 'Code',
  '.json': 'Code',
  '.html': 'Code',
  '.css': 'Code',
  '.scss': 'Code',
  '.sql': 'Code',
  '.yaml': 'Code',
  '.yml': 'Code',
  '.xml': 'Code',
};

const PARTIAL_DOWNLOAD_EXTS = new Set([
  '.crdownload',
  '.part',
  '.opdownload',
  '.download',
  '.!ut',
  '.tmp',
]);

const TEMP_CLUTTER_EXTS = new Set([
  '.tmp',
  '.bak',
  '.old',
  '.crdownload',
  '.part',
  '.opdownload',
  '.download',
  '.!ut',
  '.dmp',
]);

const TEMP_SYSTEM_FILENAMES = new Set(['thumbs.db', '.ds_store', 'desktop.ini']);

const INSTALLER_CLUTTER_EXTS = new Set([
  '.exe',
  '.msi',
  '.msix',
  '.msixbundle',
  '.dmg',
  '.pkg',
  '.deb',
  '.appimage',
  '.iso',
]);

export type ClutterReasonCode =
  | 'large_file'
  | 'temp_partial'
  | 'empty_file'
  | 'duplicate_copy'
  | 'bulky_installer';

export interface StorageFileFinding {
  name: string;
  fullPath: string;
  parentDir: string;
  relativePath: string;
  category: string;
  sizeBytes: number;
  sizeFormatted: string;
  modifiedAt: string;
  reasonCode: ClutterReasonCode;
  reasonLabel: string;
  reasonBangla: string;
}

export interface FolderStorageAudit {
  ok: boolean;
  folderPath?: string;
  folderName?: string;
  totalFilesScanned: number;
  totalSizeBytes: number;
  totalSizeFormatted: string;
  largeThresholdMb: number;
  categoryBreakdown: Array<{
    category: string;
    count: number;
    totalBytes: number;
    totalSizeFormatted: string;
  }>;
  largeFiles: StorageFileFinding[];
  unnecessaryFiles: StorageFileFinding[];
  reclaimableBytes: number;
  reclaimableFormatted: string;
  errorBangla?: string;
}

export function formatBytesReadable(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

function classifyOrganizeCategory(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  return ORGANIZE_MAP[ext] || 'Others';
}

function detectUnnecessaryClutter(
  filename: string,
  ext: string,
  sizeBytes: number
): { code: ClutterReasonCode; label: string; bangla: string } | null {
  const lower = filename.toLowerCase();
  if (TEMP_CLUTTER_EXTS.has(ext) || TEMP_SYSTEM_FILENAMES.has(lower) || lower.startsWith('~$')) {
    return {
      code: 'temp_partial',
      label: 'Temp / Incomplete File',
      bangla: 'অস্থায়ী বা অসম্পূর্ণ ফাইল',
    };
  }
  if (ext === '.log' && sizeBytes >= 1024 * 1024) {
    return {
      code: 'temp_partial',
      label: 'Large Log File',
      bangla: 'অপ্রয়োজনীয় বড় লগ ফাইল',
    };
  }
  if (sizeBytes === 0) {
    return {
      code: 'empty_file',
      label: 'Empty (0-byte) File',
      bangla: 'খালি ফাইল (0 byte)',
    };
  }
  const stem = ext ? filename.slice(0, -ext.length) : filename;
  if (/\(\d+\)$/.test(stem) || /\s-\sCopy(?:\s*\(\d+\))?$/i.test(stem) || /\s-\sকপি$/i.test(stem)) {
    return {
      code: 'duplicate_copy',
      label: 'Duplicate Copy',
      bangla: 'ডুপ্লিকেট কপি ফাইল',
    };
  }
  if (INSTALLER_CLUTTER_EXTS.has(ext) && sizeBytes >= 10 * 1024 * 1024) {
    return {
      code: 'bulky_installer',
      label: 'Large Installer / Disk Image',
      bangla: 'বড় সফটওয়্যার ইনস্টলার / ইমেজ',
    };
  }
  return null;
}

export function auditSafeFolderStorage(params: {
  folder: string;
  approvedFolders: string[];
  largeThresholdMb?: number;
  maxFiles?: number;
}): FolderStorageAudit {
  const dir = resolveSafeFolderOrPath(params.folder, params.approvedFolders);
  if (!dir.ok || !dir.resolvedPath) {
    return {
      ok: false,
      totalFilesScanned: 0,
      totalSizeBytes: 0,
      totalSizeFormatted: '0 B',
      largeThresholdMb: params.largeThresholdMb ?? 50,
      categoryBreakdown: [],
      largeFiles: [],
      unnecessaryFiles: [],
      reclaimableBytes: 0,
      reclaimableFormatted: '0 B',
      errorBangla: dir.errorBangla,
    };
  }
  if (!fs.existsSync(dir.resolvedPath) || !fs.statSync(dir.resolvedPath).isDirectory()) {
    return {
      ok: false,
      totalFilesScanned: 0,
      totalSizeBytes: 0,
      totalSizeFormatted: '0 B',
      largeThresholdMb: params.largeThresholdMb ?? 50,
      categoryBreakdown: [],
      largeFiles: [],
      unnecessaryFiles: [],
      reclaimableBytes: 0,
      reclaimableFormatted: '0 B',
      errorBangla: 'ফোল্ডারটি খুঁজে পাওয়া যায়নি।',
    };
  }

  const rootDir = dir.resolvedPath;
  const largeThresholdMb =
    typeof params.largeThresholdMb === 'number' && Number.isFinite(params.largeThresholdMb)
      ? Math.max(1, params.largeThresholdMb)
      : 50;
  const largeThresholdBytes = largeThresholdMb * 1024 * 1024;
  const maxFiles = Math.min(2500, Math.max(50, params.maxFiles ?? 1500));

  const categoryTotals = new Map<string, { count: number; totalBytes: number }>();
  const largeFiles: StorageFileFinding[] = [];
  const unnecessaryFiles: StorageFileFinding[] = [];
  const reclaimablePaths = new Set<string>();

  let totalFilesScanned = 0;
  let totalSizeBytes = 0;
  let reclaimableBytes = 0;

  const queue: Array<{ dirPath: string; depth: number }> = [{ dirPath: rootDir, depth: 0 }];

  while (queue.length > 0 && totalFilesScanned < maxFiles) {
    const current = queue.shift()!;
    if (current.depth > 3) continue;

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current.dirPath, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (totalFilesScanned >= maxFiles) break;
      if (entry.isSymbolicLink()) continue;

      const fullPath = path.resolve(current.dirPath, entry.name);
      if (!fullPath.startsWith(rootDir + path.sep) && fullPath !== rootDir) continue;
      if (isSensitivePath(fullPath) || !isRealPathWithinRoot(fullPath, rootDir)) continue;

      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && entry.name !== 'node_modules') {
          queue.push({ dirPath: fullPath, depth: current.depth + 1 });
        }
        continue;
      }

      if (!entry.isFile()) continue;

      let st: fs.Stats;
      try {
        st = fs.lstatSync(fullPath);
        if (!st.isFile() || st.isSymbolicLink()) continue;
      } catch {
        continue;
      }

      totalFilesScanned++;
      totalSizeBytes += st.size;

      const ext = path.extname(entry.name).toLowerCase();
      const category = classifyOrganizeCategory(entry.name);
      const bucketStat = categoryTotals.get(category) ?? { count: 0, totalBytes: 0 };
      bucketStat.count += 1;
      bucketStat.totalBytes += st.size;
      categoryTotals.set(category, bucketStat);

      const relPath = path.relative(rootDir, fullPath);
      const modifiedAt = st.mtime.toISOString();

      if (st.size >= largeThresholdBytes) {
        largeFiles.push({
          name: entry.name,
          fullPath,
          parentDir: path.dirname(fullPath),
          relativePath: relPath,
          category,
          sizeBytes: st.size,
          sizeFormatted: formatBytesReadable(st.size),
          modifiedAt,
          reasonCode: 'large_file',
          reasonLabel: `Large File (>= ${largeThresholdMb} MB)`,
          reasonBangla: `বড় ফাইল (${formatBytesReadable(st.size)})`,
        });
      }

      const clutter = detectUnnecessaryClutter(entry.name, ext, st.size);
      if (clutter) {
        unnecessaryFiles.push({
          name: entry.name,
          fullPath,
          parentDir: path.dirname(fullPath),
          relativePath: relPath,
          category,
          sizeBytes: st.size,
          sizeFormatted: formatBytesReadable(st.size),
          modifiedAt,
          reasonCode: clutter.code,
          reasonLabel: clutter.label,
          reasonBangla: clutter.bangla,
        });
        if (!reclaimablePaths.has(fullPath)) {
          reclaimablePaths.add(fullPath);
          reclaimableBytes += st.size;
        }
      }
    }
  }

  for (const lf of largeFiles) {
    if (!reclaimablePaths.has(lf.fullPath)) {
      reclaimablePaths.add(lf.fullPath);
      reclaimableBytes += lf.sizeBytes;
    }
  }

  largeFiles.sort((a, b) => b.sizeBytes - a.sizeBytes);
  unnecessaryFiles.sort((a, b) => b.sizeBytes - a.sizeBytes);

  const categoryBreakdown = Array.from(categoryTotals.entries())
    .map(([category, info]) => ({
      category,
      count: info.count,
      totalBytes: info.totalBytes,
      totalSizeFormatted: formatBytesReadable(info.totalBytes),
    }))
    .sort((a, b) => b.totalBytes - a.totalBytes || b.count - a.count);

  return {
    ok: true,
    folderPath: rootDir,
    folderName: path.basename(rootDir),
    totalFilesScanned,
    totalSizeBytes,
    totalSizeFormatted: formatBytesReadable(totalSizeBytes),
    largeThresholdMb,
    categoryBreakdown,
    largeFiles: largeFiles.slice(0, 25),
    unnecessaryFiles: unnecessaryFiles.slice(0, 40),
    reclaimableBytes,
    reclaimableFormatted: formatBytesReadable(reclaimableBytes),
  };
}

export function organizeSafeFolder(params: {
  folder: string;
  approvedFolders: string[];
  dryRun?: boolean;
  largeThresholdMb?: number;
}): {
  ok: boolean;
  folderPath?: string;
  movedCount: number;
  skippedCount: number;
  skippedPartialCount: number;
  categoryCounts: Record<string, number>;
  summary: string[];
  movedItems: Array<{
    name: string;
    category: string;
    sizeBytes: number;
    fromPath: string;
    toPath: string;
  }>;
  audit?: FolderStorageAudit;
  errorBangla?: string;
} {
  const dir = resolveSafeFolderOrPath(params.folder, params.approvedFolders);
  if (!dir.ok || !dir.resolvedPath) {
    return {
      ok: false,
      movedCount: 0,
      skippedCount: 0,
      skippedPartialCount: 0,
      categoryCounts: {},
      summary: [],
      movedItems: [],
      errorBangla: dir.errorBangla,
    };
  }
  if (!fs.existsSync(dir.resolvedPath) || !fs.statSync(dir.resolvedPath).isDirectory()) {
    return {
      ok: false,
      movedCount: 0,
      skippedCount: 0,
      skippedPartialCount: 0,
      categoryCounts: {},
      summary: [],
      movedItems: [],
      errorBangla: 'ফোল্ডারটি খুঁজে পাওয়া যায়নি।',
    };
  }

  const rootDir = dir.resolvedPath;
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  let movedCount = 0;
  let skippedCount = 0;
  let skippedPartialCount = 0;
  const categoryCounts: Record<string, number> = {};
  const summary: string[] = [];
  const movedItems: Array<{
    name: string;
    category: string;
    sizeBytes: number;
    fromPath: string;
    toPath: string;
  }> = [];

  for (const entry of entries) {
    if (entry.isSymbolicLink() || !entry.isFile() || entry.name.startsWith('.')) continue;

    const ext = path.extname(entry.name).toLowerCase();
    if (PARTIAL_DOWNLOAD_EXTS.has(ext) || TEMP_SYSTEM_FILENAMES.has(entry.name.toLowerCase())) {
      skippedPartialCount++;
      continue;
    }

    const srcPath = path.resolve(rootDir, entry.name);
    if (
      !srcPath.startsWith(rootDir + path.sep) ||
      isSensitivePath(srcPath) ||
      !isRealPathWithinRoot(srcPath, rootDir)
    ) {
      skippedCount++;
      continue;
    }

    let st: fs.Stats;
    try {
      st = fs.lstatSync(srcPath);
      if (!st.isFile() || st.isSymbolicLink()) continue;
    } catch {
      skippedCount++;
      continue;
    }

    const bucket = ORGANIZE_MAP[ext] || 'Others';
    const bucketDir = path.resolve(rootDir, bucket);
    if (!bucketDir.startsWith(rootDir + path.sep)) {
      skippedCount++;
      continue;
    }

    const destPath = path.resolve(bucketDir, entry.name);
    if (!destPath.startsWith(bucketDir + path.sep)) {
      skippedCount++;
      continue;
    }

    if (fs.existsSync(destPath)) {
      skippedCount++;
      continue; // Never overwrite existing file
    }

    if (!params.dryRun) {
      if (!fs.existsSync(bucketDir)) {
        fs.mkdirSync(bucketDir);
      }
      fs.renameSync(srcPath, destPath);
    }

    movedCount++;
    categoryCounts[bucket] = (categoryCounts[bucket] ?? 0) + 1;
    summary.push(`${entry.name} -> ${bucket}/`);
    movedItems.push({
      name: entry.name,
      category: bucket,
      sizeBytes: st.size,
      fromPath: srcPath,
      toPath: destPath,
    });
  }

  const audit = auditSafeFolderStorage({
    folder: rootDir,
    approvedFolders: params.approvedFolders,
    largeThresholdMb: params.largeThresholdMb,
  });

  return {
    ok: true,
    folderPath: rootDir,
    movedCount,
    skippedCount,
    skippedPartialCount,
    categoryCounts,
    summary,
    movedItems,
    audit,
  };
}

export async function sendSafeItemToRecycleBin(params: {
  targetPath: string;
  approvedFolders: string[];
}): Promise<{ ok: boolean; recycledPath?: string; errorBangla?: string }> {
  if (/[*?]/.test(params.targetPath)) {
    return {
      ok: false,
      errorBangla: 'ওয়াইল্ডকার্ড দিয়ে একসাথে একাধিক ফাইল ডিলিট করা অনুমোদিত নয়।',
    };
  }
  const target = resolveSafeFolderOrPath(params.targetPath, params.approvedFolders);
  if (!target.ok || !target.resolvedPath) {
    return { ok: false, errorBangla: target.errorBangla };
  }
  if (!fs.existsSync(target.resolvedPath)) {
    return { ok: false, errorBangla: 'ডিলিট করার জন্য ফাইলটি খুঁজে পাওয়া যায়নি।' };
  }

  if (process.platform === 'win32') {
    const escaped = target.resolvedPath.replace(/'/g, "''");
    const isDir = fs.statSync(target.resolvedPath).isDirectory();
    const method = isDir ? 'DeleteDirectory' : 'DeleteFile';
    const script = `
Add-Type -AssemblyName Microsoft.VisualBasic
[Microsoft.VisualBasic.FileIO.FileSystem]::${method}(
  '${escaped}',
  [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs,
  [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin
)
`;
    await runFixedPowerShell(script);
    return { ok: true, recycledPath: target.resolvedPath };
  }

  // Non-Windows safe reversible trash inside allowed folder root (never permanent unlink)
  const trashDir = path.join(os.homedir(), '.kitsu-trash');
  fs.mkdirSync(trashDir, { recursive: true });
  const dest = path.join(trashDir, `${Date.now()}-${path.basename(target.resolvedPath)}`);
  try {
    fs.renameSync(target.resolvedPath, dest);
  } catch {
    fs.cpSync(target.resolvedPath, dest, { recursive: true, errorOnExist: true });
    fs.rmSync(target.resolvedPath, { recursive: true, force: false });
  }
  return { ok: true, recycledPath: dest };
}

export interface DroppedTrashCandidateInfo {
  path: string;
  name: string;
  isDirectory: boolean;
  sizeBytes: number;
  sizeFormatted: string;
  allowed: boolean;
  reasonBangla?: string;
}

const MAX_DROPPED_TRASH_ITEMS = 10;

export function inspectDroppedFilesForRecycleBin(params: {
  paths: unknown;
  approvedFolders: string[];
}): {
  ok: boolean;
  items: DroppedTrashCandidateInfo[];
  allowedCount: number;
  blockedCount: number;
  error?: string;
} {
  if (!Array.isArray(params.paths) || params.paths.length === 0) {
    return {
      ok: false,
      items: [],
      allowedCount: 0,
      blockedCount: 0,
      error: 'কোনো বৈধ ফাইল পাওয়া যায়নি।',
    };
  }

  const allowedRoots = getAllowedUserRoots(params.approvedFolders);
  const seen = new Set<string>();
  const items: DroppedTrashCandidateInfo[] = [];

  for (const rawEntry of params.paths.slice(0, MAX_DROPPED_TRASH_ITEMS)) {
    if (typeof rawEntry !== 'string') continue;
    const raw = rawEntry.trim();
    if (!raw || raw.includes('\0')) continue;

    const fallbackName = path.basename(raw) || raw;
    if (/[*?]/.test(raw) || !path.isAbsolute(raw)) {
      items.push({
        path: raw,
        name: fallbackName,
        isDirectory: false,
        sizeBytes: 0,
        sizeFormatted: '0 B',
        allowed: false,
        reasonBangla: 'নিরাপত্তার জন্য অসম্পূর্ণ বা ওয়াইল্ডকার্ড পাথ অনুমোদিত নয়।',
      });
      continue;
    }

    const resolved = path.resolve(raw);
    if (seen.has(resolved)) continue;
    seen.add(resolved);

    if (isSensitivePath(resolved)) {
      items.push({
        path: resolved,
        name: path.basename(resolved),
        isDirectory: false,
        sizeBytes: 0,
        sizeFormatted: '0 B',
        allowed: false,
        reasonBangla: 'সিস্টেম বা সংবেদনশীল ফাইল Recycle Bin-এ পাঠানো যাবে না।',
      });
      continue;
    }

    if (!isPathWithinAllowedRoots(resolved, allowedRoots)) {
      items.push({
        path: resolved,
        name: path.basename(resolved),
        isDirectory: false,
        sizeBytes: 0,
        sizeFormatted: '0 B',
        allowed: false,
        reasonBangla: 'ফাইলটি অনুমোদিত ফোল্ডারের বাইরে—Settings থেকে ফোল্ডারটি অনুমোদন করো।',
      });
      continue;
    }

    // Never allow trashing a top-level user root directory itself (e.g. Downloads, Desktop)
    if (allowedRoots.some((root) => path.resolve(root) === resolved)) {
      items.push({
        path: resolved,
        name: path.basename(resolved),
        isDirectory: true,
        sizeBytes: 0,
        sizeFormatted: '0 B',
        allowed: false,
        reasonBangla: 'মূল ইউজার ফোল্ডার সরাসরি Recycle Bin-এ পাঠানো যাবে না।',
      });
      continue;
    }

    if (!fs.existsSync(resolved)) {
      items.push({
        path: resolved,
        name: path.basename(resolved),
        isDirectory: false,
        sizeBytes: 0,
        sizeFormatted: '0 B',
        allowed: false,
        reasonBangla: 'ফাইলটি খুঁজে পাওয়া যায়নি।',
      });
      continue;
    }

    let st: fs.Stats;
    try {
      st = fs.lstatSync(resolved);
    } catch {
      items.push({
        path: resolved,
        name: path.basename(resolved),
        isDirectory: false,
        sizeBytes: 0,
        sizeFormatted: '0 B',
        allowed: false,
        reasonBangla: 'ফাইলটির তথ্য পড়া যায়নি।',
      });
      continue;
    }

    if (st.isSymbolicLink()) {
      items.push({
        path: resolved,
        name: path.basename(resolved),
        isDirectory: false,
        sizeBytes: 0,
        sizeFormatted: '0 B',
        allowed: false,
        reasonBangla: 'নিরাপত্তার জন্য সিম্বলিক লিংক ট্র্যাশ করা অনুমোদিত নয়।',
      });
      continue;
    }

    const matchingRoot = allowedRoots.find((root) => {
      const r = path.resolve(root);
      return resolved.startsWith(r + path.sep);
    });
    if (!matchingRoot || !isRealPathWithinRoot(resolved, matchingRoot)) {
      items.push({
        path: resolved,
        name: path.basename(resolved),
        isDirectory: st.isDirectory(),
        sizeBytes: 0,
        sizeFormatted: '0 B',
        allowed: false,
        reasonBangla: 'ফাইলের আসল পাথ অনুমোদিত ফোল্ডারের বাইরে।',
      });
      continue;
    }

    items.push({
      path: resolved,
      name: path.basename(resolved),
      isDirectory: st.isDirectory(),
      sizeBytes: st.isDirectory() ? 0 : st.size,
      sizeFormatted: st.isDirectory() ? 'Folder' : formatBytesReadable(st.size),
      allowed: true,
    });
  }

  const allowedCount = items.filter((item) => item.allowed).length;
  const blockedCount = items.length - allowedCount;

  return {
    ok: items.length > 0,
    items,
    allowedCount,
    blockedCount,
  };
}

export async function recycleDroppedFilesSafely(params: {
  paths: unknown;
  approvedFolders: string[];
}): Promise<{
  ok: boolean;
  recycledCount: number;
  failedCount: number;
  recycledItems: Array<{ name: string; recycledPath: string }>;
  errors: Array<{ path: string; reason: string }>;
  bengaliResponse: string;
}> {
  const inspected = inspectDroppedFilesForRecycleBin({
    paths: params.paths,
    approvedFolders: params.approvedFolders,
  });

  if (!inspected.ok) {
    return {
      ok: false,
      recycledCount: 0,
      failedCount: 0,
      recycledItems: [],
      errors: [],
      bengaliResponse: inspected.error || 'ডিলিট করার মতো বৈধ ফাইল পাওয়া যায়নি।',
    };
  }

  const recycledItems: Array<{ name: string; recycledPath: string }> = [];
  const errors: Array<{ path: string; reason: string }> = [];

  for (const item of inspected.items) {
    if (!item.allowed) {
      errors.push({
        path: item.path,
        reason: item.reasonBangla || 'অনুমোদিত নয়।',
      });
      continue;
    }

    try {
      const res = await sendSafeItemToRecycleBin({
        targetPath: item.path,
        approvedFolders: params.approvedFolders,
      });
      if (res.ok) {
        recycledItems.push({
          name: item.name,
          recycledPath: res.recycledPath || item.path,
        });
      } else {
        errors.push({
          path: item.path,
          reason: res.errorBangla || 'Recycle Bin-এ পাঠানো যায়নি।',
        });
      }
    } catch (err) {
      errors.push({
        path: item.path,
        reason: err instanceof Error ? err.message : 'Recycle Bin ত্রুটি।',
      });
    }
  }

  const recycledCount = recycledItems.length;
  const failedCount = errors.length;
  const bengaliResponse =
    recycledCount > 0
      ? recycledCount === 1
        ? `খপ! "${recycledItems[0].name}" নিরাপদে Recycle Bin-এ পাঠিয়ে দিয়েছি~`
        : `খপ! ${recycledCount}টি ফাইল নিরাপদে Recycle Bin-এ পাঠিয়ে দিয়েছি~`
      : errors[0]?.reason || 'কোনো ফাইল Recycle Bin-এ পাঠানো যায়নি।';

  return {
    ok: recycledCount > 0,
    recycledCount,
    failedCount,
    recycledItems,
    errors,
    bengaliResponse,
  };
}

