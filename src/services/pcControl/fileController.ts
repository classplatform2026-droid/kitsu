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
  } else if (!path.isAbsolute(cleaned)) {
    // Check if relative to user roots
    const roots = getAllowedUserRoots(approvedFolders);
    const firstExisting = roots
      .map((r) => path.resolve(r, cleaned))
      .find((p) => fs.existsSync(p));
    candidate = firstExisting || path.resolve(roots[0] || home, cleaned);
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
        const fullPath = path.resolve(current.dir, entry.name);
        if (isSensitivePath(fullPath)) continue;
        if (!fullPath.startsWith(root + path.sep) && fullPath !== root) continue;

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

const ORGANIZE_MAP: Record<string, string> = {
  '.png': 'Images',
  '.jpg': 'Images',
  '.jpeg': 'Images',
  '.webp': 'Images',
  '.gif': 'Images',
  '.svg': 'Images',
  '.pdf': 'Documents',
  '.doc': 'Documents',
  '.docx': 'Documents',
  '.txt': 'Documents',
  '.md': 'Documents',
  '.xlsx': 'Documents',
  '.csv': 'Documents',
  '.mp3': 'Audio',
  '.wav': 'Audio',
  '.flac': 'Audio',
  '.mp4': 'Videos',
  '.mkv': 'Videos',
  '.mov': 'Videos',
  '.zip': 'Archives',
  '.rar': 'Archives',
  '.7z': 'Archives',
  '.ts': 'Code',
  '.tsx': 'Code',
  '.js': 'Code',
  '.py': 'Code',
  '.json': 'Code',
};

export function organizeSafeFolder(params: {
  folder: string;
  approvedFolders: string[];
}): { ok: boolean; movedCount: number; summary: string[]; errorBangla?: string } {
  const dir = resolveSafeFolderOrPath(params.folder, params.approvedFolders);
  if (!dir.ok || !dir.resolvedPath) {
    return { ok: false, movedCount: 0, summary: [], errorBangla: dir.errorBangla };
  }
  if (!fs.existsSync(dir.resolvedPath) || !fs.statSync(dir.resolvedPath).isDirectory()) {
    return { ok: false, movedCount: 0, summary: [], errorBangla: 'ফোল্ডারটি খুঁজে পাওয়া যায়নি।' };
  }

  const entries = fs.readdirSync(dir.resolvedPath, { withFileTypes: true });
  let movedCount = 0;
  const summary: string[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    const ext = path.extname(entry.name).toLowerCase();
    const bucket = ORGANIZE_MAP[ext] || 'Others';
    const srcPath = path.resolve(dir.resolvedPath, entry.name);
    if (isSensitivePath(srcPath)) continue;

    const bucketDir = path.resolve(dir.resolvedPath, bucket);
    if (!fs.existsSync(bucketDir)) {
      fs.mkdirSync(bucketDir);
    }
    const destPath = path.resolve(bucketDir, entry.name);
    if (fs.existsSync(destPath)) continue; // Never overwrite existing file
    fs.renameSync(srcPath, destPath);
    movedCount++;
    summary.push(`${entry.name} -> ${bucket}/`);
  }

  return { ok: true, movedCount, summary };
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
