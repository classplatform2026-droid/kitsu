import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addLog } from '../../../database/db.ts';

export interface SystemInfoSummary {
  platform: string;
  arch: string;
  hostname: string;
  osRelease: string;
  cpuCount: number;
  cpuModel: string;
  totalMemoryBytes: number;
  freeMemoryBytes: number;
  uptimeSeconds: number;
  nodeVersion: string;
}

export interface FileSearchResult {
  name: string;
  fullPath: string;
  sizeBytes: number;
  modifiedAt: string;
}

export function getSystemInfo(): SystemInfoSummary {
  const cpus = os.cpus();
  return {
    platform: os.platform(),
    arch: os.arch(),
    hostname: os.hostname(),
    osRelease: os.release(),
    cpuCount: cpus.length,
    cpuModel: cpus[0]?.model || 'Unknown CPU',
    totalMemoryBytes: os.totalmem(),
    freeMemoryBytes: os.freemem(),
    uptimeSeconds: Math.floor(os.uptime()),
    nodeVersion: process.version,
  };
}

export function searchApprovedFolders(
  approvedFolders: string[],
  query: string,
  limit = 25
): FileSearchResult[] {
  const cleanQuery = query.trim().toLowerCase();
  if (!cleanQuery || approvedFolders.length === 0) return [];

  const results: FileSearchResult[] = [];
  const maxResults = Math.min(Math.max(1, limit), 50);

  for (const rawFolder of approvedFolders) {
    if (results.length >= maxResults) break;
    const baseDir = path.resolve(rawFolder);
    if (!fs.existsSync(baseDir)) continue;
    let stat: fs.Stats;
    try {
      stat = fs.statSync(baseDir);
    } catch {
      continue;
    }
    if (!stat.isDirectory()) continue;

    const queue: Array<{ dir: string; depth: number }> = [{ dir: baseDir, depth: 0 }];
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
        const resolvedPath = path.resolve(current.dir, entry.name);
        // Path confinement check
        if (!resolvedPath.startsWith(baseDir + path.sep)) continue;

        if (entry.isDirectory()) {
          if (!entry.name.startsWith('.') && entry.name !== 'node_modules') {
            queue.push({ dir: resolvedPath, depth: current.depth + 1 });
          }
        } else if (entry.isFile()) {
          if (entry.name.toLowerCase().includes(cleanQuery)) {
            try {
              const fileStat = fs.statSync(resolvedPath);
              results.push({
                name: entry.name,
                fullPath: resolvedPath,
                sizeBytes: fileStat.size,
                modifiedAt: fileStat.mtime.toISOString(),
              });
            } catch {
              // skip unreadable file
            }
          }
        }
      }
    }
  }

  addLog('info', 'desktop', `Searched approved folders for "${cleanQuery}" (${results.length} matches)`);
  return results;
}
