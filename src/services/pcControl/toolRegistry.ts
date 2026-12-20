import {
  getSettings,
  recordPcAction,
  updatePcAction,
} from '../../../database/db.ts';
import type { PcControlCommandResponse, PcToolSummary } from '../../types/kitsu.ts';
import { resolvePcToolPermission } from './permissionPolicy.ts';
import {
  closeApplicationGracefully,
  controlAppWindow,
  listRunningApps,
  openApplicationByName,
  openWebsiteInBrowser,
  searchInstalledApps,
} from './appController.ts';
import {
  performKeyboardShortcut,
  performKeyboardType,
  performMouseAction,
  performSmartClipboardType,
  type AllowedShortcut,
} from './automationController.ts';
import { downloadMediaSafe, playMediaTrack } from './mediaController.ts';
import {
  auditSafeFolderStorage,
  copyOrMoveSafeFile,
  createSafeFolder,
  listMediaFilesInSafeFolders,
  openSafePathInOS,
  organizeSafeFolder,
  organizeSafeFoldersBatch,
  readSafeFileMetadata,
  renameSafeItem,
  searchFilesAndFolders,
  sendSafeItemToRecycleBin,
} from './fileController.ts';
import {
  analyzeScreenshotWithVision,
  captureLocalScreenshot,
  extractTextFromScreenshotLocal,
  getActiveWindowInfo,
} from './screenController.ts';
import {
  consumePendingConfirmation,
  getAutomationAbortSignal,
  isEmergencyStopped,
  isSensitiveTextInput,
  storePendingConfirmation,
} from './securityEngine.ts';
import { composeSmartContextDraft } from './smartTyperService.ts';
import {
  scanAndIndexVaultFolders,
  searchVaultItemsNatural,
  indexSingleFileIntoVault,
} from '../vault/screenshotVaultService.ts';
import {
  controlSystemVolume,
  executeSystemPowerAction,
  getBatteryInfo,
  getCpuUsagePct,
  getDiskUsageStats,
  getFormattedSystemTime,
  getNetworkStatusInfo,
  getRamUsageStats,
  getSystemSnapshot,
  listTopProcesses,
  sendWindowsMediaKey,
} from './systemController.ts';
import {
  classifyPcToolError,
  findSafeAutoFallback,
  getToolTimeoutMs,
  isRetryableReadOnlyTool,
  isTransientErrorText,
  runWithTimeout,
  ToolTimeoutError,
} from './errorRecoveryEngine.ts';
import type { PcToolContext, PcToolDefinition } from './types.ts';

const TOOLS: PcToolDefinition[] = [
  {
    name: 'OPEN_APPLICATION',
    intent: 'OPEN_APPLICATION',
    description: 'Open an installed application by name after verifying its executable path',
    riskLevel: 'low',
    validate: (p) => {
      const app = String(p.application || p.app || '').trim();
      if (!app) return { valid: false, normalized: {}, errorBangla: 'তুমি কোন অ্যাপটা চালু করতে চাচ্ছো?' };
      return { valid: true, normalized: { application: app } };
    },
    execute: async (p) => {
      const appName = String(p.application);
      const res = await openApplicationByName(appName);
      if (res.ok && res.openedWebsite) {
        const site = res.openedWebsite;
        return {
          ok: true,
          resultSummary: `Opened website ${site.siteName} (${site.url})`,
          bengaliResponse:
            site.openedLocally === false
              ? `${site.siteName} লিংকটি প্রস্তুত করেছি—নিচের বাটনে ক্লিক করে ব্রাউজারে খুলে নাও!`
              : `হয়ে গেছে! ব্রাউজারে ${site.siteName} খুলে দিয়েছি।`,
          emotion: 'happy',
          data: { website: site, url: site.url },
        };
      }
      if (!res.ok || !res.app) {
        return {
          ok: false,
          resultSummary: `App launch failed: ${appName}`,
          bengaliResponse: res.error || `ওহ! "${appName}" চালু করতে একটু সমস্যা হয়েছে।`,
          emotion: 'sad',
          error: res.error,
        };
      }
      return {
        ok: true,
        resultSummary: `Opened ${res.app.name} (${res.app.executablePath})`,
        bengaliResponse: `হয়ে গেছে! ${res.app.name} খুলে দিয়েছি।`,
        emotion: 'happy',
        data: { app: res.app },
      };
    },
  },
  {
    name: 'OPEN_WEBSITE',
    intent: 'OPEN_WEBSITE',
    description: 'Open a website or web service (such as YouTube, Google, Facebook, or a URL) in the browser',
    riskLevel: 'low',
    validate: (p) => {
      const urlOrSite = String(p.urlOrSite || p.url || p.site || p.website || p.target || '').trim();
      const searchQuery = String(p.searchQuery || p.query || '').trim();
      const preferredBrowser = String(p.preferredBrowser || p.browser || '').trim().toLowerCase();
      if (!urlOrSite && !searchQuery) {
        return { valid: false, normalized: {}, errorBangla: 'কোন ওয়েবসাইট বা কী সার্চ করতে চাচ্ছো?' };
      }
      return {
        valid: true,
        normalized: {
          urlOrSite: urlOrSite || 'google',
          searchQuery,
          preferredBrowser,
        },
      };
    },
    execute: async (p) => {
      const res = await openWebsiteInBrowser({
        urlOrSite: String(p.urlOrSite),
        searchQuery: String(p.searchQuery || '') || undefined,
        preferredBrowser: String(p.preferredBrowser || '') || undefined,
      });
      if (!res.ok || !res.url) {
        return {
          ok: false,
          resultSummary: `Website open failed: ${p.urlOrSite}`,
          bengaliResponse: res.error || 'ওয়েবসাইটটি ব্রাউজারে খোলা যায়নি।',
          emotion: 'sad',
          error: res.error,
        };
      }
      const siteLabel = res.siteName || String(p.urlOrSite);
      const queryNote = p.searchQuery ? ` ("${p.searchQuery}")` : '';
      return {
        ok: true,
        resultSummary: `Opened ${siteLabel}${queryNote} (${res.url})`,
        bengaliResponse:
          res.openedLocally === false
            ? `${siteLabel}${queryNote} লিংকটি তৈরি করেছি—নিচের বাটনে ক্লিক করে ব্রাউজারে খুলে নাও!`
            : `হয়ে গেছে! ${res.browserName ? `${res.browserName}-এ ` : 'ব্রাউজারে '}${siteLabel}${queryNote} খুলে দিয়েছি।`,
        emotion: 'happy',
        data: {
          siteName: siteLabel,
          url: res.url,
          browserName: res.browserName,
          openedLocally: res.openedLocally,
        },
      };
    },
  },
  {
    name: 'CLOSE_APPLICATION',
    intent: 'CLOSE_APPLICATION',
    description: 'Close a running application gracefully',
    riskLevel: 'medium',
    confirmPromptBangla: (p) => `"${p.application}" অ্যাপটি বন্ধ করার আগে তোমার অনুমতি লাগবে। বন্ধ করবো কি?`,
    validate: (p) => {
      const app = String(p.application || p.app || '').trim();
      if (!app) return { valid: false, normalized: {}, errorBangla: 'কোন অ্যাপটি বন্ধ করতে চাচ্ছো?' };
      return { valid: true, normalized: { application: app } };
    },
    execute: async (p) => {
      const appName = String(p.application);
      const res = await closeApplicationGracefully(appName);
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: `Close failed: ${appName}`,
          bengaliResponse: res.error || `"${appName}" বন্ধ করা যায়নি।`,
          emotion: 'sad',
          error: res.error,
        };
      }
      return {
        ok: true,
        resultSummary: `Closed ${res.closedName || appName}`,
        bengaliResponse: `ঠিক আছে, ${res.closedName || appName} বন্ধ করে দিয়েছি।`,
        emotion: 'happy',
      };
    },
  },
  {
    name: 'LIST_RUNNING_APPS',
    intent: 'LIST_RUNNING_APPS',
    description: 'List currently running desktop applications',
    riskLevel: 'low',
    validate: () => ({ valid: true, normalized: {} }),
    execute: async () => {
      const apps = await listRunningApps();
      const names = apps.slice(0, 8).map((a) => a.name).join(', ');
      return {
        ok: true,
        resultSummary: `Running apps count: ${apps.length}`,
        bengaliResponse:
          apps.length > 0
            ? `এখন ${apps.length}টি অ্যাপ বা প্রসেস চলছে, যেমন: ${names}।`
            : 'এখন কোনো সক্রিয় অ্যাপ পাওয়া যায়নি।',
        emotion: 'happy',
        data: { apps },
      };
    },
  },
  {
    name: 'SEARCH_APPS',
    intent: 'SEARCH_APPS',
    description: 'Search installed applications on the system',
    riskLevel: 'low',
    validate: (p) => ({ valid: true, normalized: { query: String(p.query || p.application || '').trim() } }),
    execute: async (p) => {
      const q = String(p.query || '');
      const apps = await searchInstalledApps(q);
      const preview = apps.slice(0, 6).map((a) => a.name).join(', ');
      return {
        ok: true,
        resultSummary: `Found ${apps.length} installed apps for "${q}"`,
        bengaliResponse:
          apps.length > 0
            ? `${apps.length}টি অ্যাপ পাওয়া গেছে: ${preview}।`
            : `"${q}" নামে কোনো ইনস্টল করা অ্যাপ খুঁজে পাইনি।`,
        emotion: apps.length > 0 ? 'happy' : 'thinking',
        data: { apps },
      };
    },
  },
  {
    name: 'MANAGE_WINDOW',
    intent: 'MANAGE_WINDOW',
    description: 'Minimize, maximize, fullscreen, small screen, restore, or switch active or named windows',
    riskLevel: 'low',
    validate: (p) => {
      const action = String(p.action || 'switch').toLowerCase();
      const app = String(p.application || 'active').trim() || 'active';
      if (!['minimize', 'maximize', 'restore', 'switch', 'fullscreen', 'small_screen'].includes(action)) {
        return { valid: false, normalized: {}, errorBangla: 'উইন্ডো অ্যাকশনটি সঠিক নয়।' };
      }
      return { valid: true, normalized: { action, application: app } };
    },
    execute: async (p) => {
      const action = p.action as
        | 'minimize'
        | 'maximize'
        | 'restore'
        | 'switch'
        | 'fullscreen'
        | 'small_screen';
      const res = await controlAppWindow(action, String(p.application || 'active'));
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: `Window action failed`,
          bengaliResponse: res.error || 'উইন্ডো পরিবর্তন করতে সমস্যা হয়েছে।',
          emotion: 'sad',
          error: res.error,
        };
      }
      const winName = res.windowTitle || 'অ্যাক্টিভ উইন্ডো';
      const msgByAction: Record<typeof action, string> = {
        minimize: `হয়ে গেছে! ${winName} মিনিমাইজ করে দিয়েছি।`,
        maximize: `হয়ে গেছে! ${winName} ম্যাক্সিমাইজ করে বড় করেছি।`,
        fullscreen: `হয়ে গেছে! ${winName} ফুল স্ক্রিন (F11) করে দিয়েছি।`,
        small_screen: `হয়ে গেছে! ${winName} ছোট স্ক্রিনে রিসাইজ করে দিয়েছি।`,
        restore: `হয়ে গেছে! ${winName} রিস্টোর করেছি।`,
        switch: `হয়ে গেছে! ${winName} সামনে নিয়ে এসেছি।`,
      };
      return {
        ok: true,
        resultSummary: `Window ${action} on ${winName}`,
        bengaliResponse: msgByAction[action],
        emotion: 'happy',
        data: { action, windowTitle: winName },
      };
    },
  },
  {
    name: 'SEARCH_FILES',
    intent: 'SEARCH_FILES',
    description: 'Search files and folders inside safe user or approved directories',
    riskLevel: 'low',
    validate: (p) => ({
      valid: true,
      normalized: {
        query: String(p.query || '').trim(),
        extension: String(p.extension || '').trim(),
        folder: String(p.folder || '').trim(),
      },
    }),
    execute: async (p, ctx) => {
      const files = searchFilesAndFolders({
        query: String(p.query || ''),
        extension: String(p.extension || '') || undefined,
        folder: String(p.folder || '') || undefined,
        approvedFolders: ctx.approvedFolders,
      });
      const sample = files.slice(0, 10).map((f) => f.name).join(', ');
      return {
        ok: true,
        resultSummary: `Found ${files.length} matching files`,
        bengaliResponse:
          files.length > 0
            ? `${files.length}টি ফাইল বা ফোল্ডার পেয়েছি: ${sample}${files.length > 10 ? '...' : ''}।`
            : 'এই নামে কোনো ফাইল বা ফোল্ডার খুঁজে পাওয়া যায়নি।',
        emotion: files.length > 0 ? 'happy' : 'thinking',
        data: { files },
      };
    },
  },
  {
    name: 'LIST_MEDIA_FILES',
    intent: 'LIST_MEDIA_FILES',
    description:
      'Recursively list audio and video media files inside Downloads, Videos, Music, Desktop, Documents, or approved folders',
    riskLevel: 'low',
    validate: (p) => {
      const rawType = String(p.mediaType || 'all').toLowerCase();
      const mediaType: 'audio' | 'video' | 'all' =
        rawType === 'audio' || rawType === 'sudio'
          ? 'audio'
          : rawType === 'video'
            ? 'video'
            : 'all';
      return {
        valid: true,
        normalized: {
          mediaType,
          folder: String(p.folder || '').trim(),
        },
      };
    },
    execute: async (p, ctx) => {
      const mediaType = (p.mediaType as 'audio' | 'video' | 'all') || 'all';
      const folder = String(p.folder || '').trim();
      const files = listMediaFilesInSafeFolders({
        mediaType,
        folder: folder || undefined,
        approvedFolders: ctx.approvedFolders,
        limit: 40,
      });
      const audioCount = files.filter((f) => f.kind === 'audio').length;
      const videoCount = files.filter((f) => f.kind === 'video').length;
      const scopeLabel = folder ? `"${folder}" ফোল্ডারে` : 'তোমার অনুমোদিত ফোল্ডারগুলোতে';
      const kindLabel =
        mediaType === 'audio' ? 'অডিও' : mediaType === 'video' ? 'ভিডিও' : 'ভিডিও ও অডিও';

      if (files.length === 0) {
        return {
          ok: true,
          resultSummary: `No ${mediaType} files found in ${folder || 'allowed folders'}`,
          bengaliResponse: `${scopeLabel} কোনো ${kindLabel} ফাইল খুঁজে পাইনি। Settings -> Approved Folders-এ অন্য কোনো ফোল্ডার থাকলে যোগ করে নাও!`,
          emotion: 'thinking',
          data: { files: [], audioCount: 0, videoCount: 0, folder, mediaType },
        };
      }

      const previewNames = files
        .slice(0, 10)
        .map((f, idx) => `${idx + 1}. ${f.name} (${f.parentFolder})`)
        .join('\n');
      const countBreakdown =
        mediaType === 'all' ? ` (${videoCount}টি ভিডিও, ${audioCount}টি অডিও)` : '';

      return {
        ok: true,
        resultSummary: `Found ${files.length} media files (${videoCount} video, ${audioCount} audio)`,
        bengaliResponse: `${scopeLabel} মোট ${files.length}টি ${kindLabel} ফাইল পেয়েছি${countBreakdown}:\n${previewNames}${files.length > 10 ? `\n...আরও ${files.length - 10}টি ফাইল নিচের তালিকায় দেখো।` : ''}`,
        emotion: 'happy',
        data: { files, audioCount, videoCount, folder, mediaType },
      };
    },
  },
  {
    name: 'OPEN_FOLDER',
    intent: 'OPEN_FOLDER',
    description: 'Open an approved or user folder such as Downloads, Desktop, or Documents',
    riskLevel: 'low',
    validate: (p) => {
      const folder = String(p.folder || p.path || '').trim();
      if (!folder) return { valid: false, normalized: {}, errorBangla: 'তুমি কোন ফোল্ডারটা খুলতে চাচ্ছো?' };
      return { valid: true, normalized: { folder } };
    },
    execute: async (p, ctx) => {
      const res = openSafePathInOS(String(p.folder), ctx.approvedFolders, true);
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'Open folder failed',
          bengaliResponse: res.errorBangla || 'ফোল্ডারটি খোলা যায়নি।',
          emotion: 'sad',
          error: res.errorBangla,
        };
      }
      return {
        ok: true,
        resultSummary: `Opened folder ${res.openedPath}`,
        bengaliResponse: `হয়ে গেছে! ${p.folder} ফোল্ডার খুলে দিয়েছি।`,
        emotion: 'happy',
        data: { path: res.openedPath },
      };
    },
  },
  {
    name: 'OPEN_FILE',
    intent: 'OPEN_FILE',
    description: 'Open a safe file inside allowed folders',
    riskLevel: 'low',
    validate: (p) => {
      const file = String(p.path || p.file || '').trim();
      if (!file) return { valid: false, normalized: {}, errorBangla: 'তুমি কোন ফাইলটা খুলতে চাচ্ছো?' };
      return { valid: true, normalized: { path: file } };
    },
    execute: async (p, ctx) => {
      const res = openSafePathInOS(String(p.path), ctx.approvedFolders, false);
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'Open file failed',
          bengaliResponse: res.errorBangla || 'ফাইলটি খোলা যায়নি।',
          emotion: 'sad',
          error: res.errorBangla,
        };
      }
      return {
        ok: true,
        resultSummary: `Opened file ${res.openedPath}`,
        bengaliResponse: `হয়ে গেছে! ফাইলটি খুলে দিয়েছি।`,
        emotion: 'happy',
        data: { path: res.openedPath },
      };
    },
  },
  {
    name: 'FILE_METADATA',
    intent: 'FILE_METADATA',
    description: 'Read basic file or folder metadata safely',
    riskLevel: 'low',
    validate: (p) => {
      const target = String(p.path || '').trim();
      if (!target) return { valid: false, normalized: {}, errorBangla: 'কোন ফাইলের তথ্য দেখতে চাচ্ছো?' };
      return { valid: true, normalized: { path: target } };
    },
    execute: async (p, ctx) => {
      const res = readSafeFileMetadata(String(p.path), ctx.approvedFolders);
      if (!res.ok || !res.metadata) {
        return {
          ok: false,
          resultSummary: 'Metadata read failed',
          bengaliResponse: res.errorBangla || 'ফাইলের তথ্য পড়া যায়নি।',
          emotion: 'sad',
          error: res.errorBangla,
        };
      }
      const kb = (res.metadata.sizeBytes / 1024).toFixed(1);
      return {
        ok: true,
        resultSummary: `Metadata read for ${res.metadata.name}`,
        bengaliResponse: `${res.metadata.name}-এর সাইজ ${kb} KB।`,
        emotion: 'happy',
        data: { metadata: res.metadata },
      };
    },
  },
  {
    name: 'CREATE_FOLDER',
    intent: 'CREATE_FOLDER',
    description: 'Create a new folder inside an allowed directory without overwriting',
    riskLevel: 'low',
    validate: (p) => {
      const folderName = String(p.folderName || p.name || '').trim();
      const parentFolder = String(p.parentFolder || 'Documents').trim();
      if (!folderName) return { valid: false, normalized: {}, errorBangla: 'নতুন ফোল্ডারের নাম কী হবে?' };
      return { valid: true, normalized: { folderName, parentFolder } };
    },
    execute: async (p, ctx) => {
      const res = createSafeFolder({
        parentFolder: String(p.parentFolder),
        folderName: String(p.folderName),
        approvedFolders: ctx.approvedFolders,
      });
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'Create folder failed',
          bengaliResponse: res.errorBangla || 'নতুন ফোল্ডার তৈরি করা যায়নি।',
          emotion: 'sad',
          error: res.errorBangla,
        };
      }
      return {
        ok: true,
        resultSummary: `Created folder ${res.createdPath}`,
        bengaliResponse: `হয়ে গেছে! "${p.folderName}" নামে নতুন ফোল্ডার তৈরি করেছি।`,
        emotion: 'happy',
        data: { path: res.createdPath },
      };
    },
  },
  {
    name: 'RENAME_ITEM',
    intent: 'RENAME_ITEM',
    description: 'Rename a file or folder safely without overwriting',
    riskLevel: 'medium',
    confirmPromptBangla: (p) => `"${p.path}"-এর নাম পরিবর্তন করে "${p.newName}" রাখার আগে তোমার অনুমতি লাগবে। করবো কি?`,
    validate: (p) => {
      const targetPath = String(p.path || '').trim();
      const newName = String(p.newName || '').trim();
      if (!targetPath || !newName) {
        return { valid: false, normalized: {}, errorBangla: 'কোন ফাইলের নাম পরিবর্তন করে কী রাখতে চাচ্ছো?' };
      }
      return { valid: true, normalized: { path: targetPath, newName } };
    },
    execute: async (p, ctx) => {
      const res = renameSafeItem({
        targetPath: String(p.path),
        newName: String(p.newName),
        approvedFolders: ctx.approvedFolders,
      });
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'Rename failed',
          bengaliResponse: res.errorBangla || 'নাম পরিবর্তন করা যায়নি।',
          emotion: 'sad',
          error: res.errorBangla,
        };
      }
      return {
        ok: true,
        resultSummary: `Renamed to ${res.newPath}`,
        bengaliResponse: `হয়ে গেছে! নাম পরিবর্তন করে "${p.newName}" রেখেছি।`,
        emotion: 'happy',
        data: { path: res.newPath },
      };
    },
  },
  {
    name: 'COPY_FILE',
    intent: 'COPY_FILE',
    description: 'Copy a file to a safe destination folder without overwriting',
    riskLevel: 'medium',
    confirmPromptBangla: (p) => `"${p.sourcePath}" ফাইলটি "${p.destFolder}"-এ কপি করবো কি?`,
    validate: (p) => {
      const sourcePath = String(p.sourcePath || p.path || '').trim();
      const destFolder = String(p.destFolder || '').trim();
      if (!sourcePath || !destFolder) {
        return { valid: false, normalized: {}, errorBangla: 'কোন ফাইল কোথায় কপি করবো?' };
      }
      return { valid: true, normalized: { sourcePath, destFolder } };
    },
    execute: async (p, ctx) => {
      const res = copyOrMoveSafeFile({
        mode: 'copy',
        sourcePath: String(p.sourcePath),
        destFolder: String(p.destFolder),
        approvedFolders: ctx.approvedFolders,
      });
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'Copy failed',
          bengaliResponse: res.errorBangla || 'ফাইল কপি করা যায়নি।',
          emotion: 'sad',
          error: res.errorBangla,
        };
      }
      return {
        ok: true,
        resultSummary: `Copied to ${res.destPath}`,
        bengaliResponse: 'হয়ে গেছে! ফাইলটি নিরাপদভাবে কপি করে দিয়েছি।',
        emotion: 'happy',
        data: { path: res.destPath },
      };
    },
  },
  {
    name: 'MOVE_FILE',
    intent: 'MOVE_FILE',
    description: 'Move a file to a safe destination folder without overwriting',
    riskLevel: 'medium',
    confirmPromptBangla: (p) => `"${p.sourcePath}" ফাইলটি "${p.destFolder}"-এ সরিয়ে নেবো কি?`,
    validate: (p) => {
      const sourcePath = String(p.sourcePath || p.path || '').trim();
      const destFolder = String(p.destFolder || '').trim();
      if (!sourcePath || !destFolder) {
        return { valid: false, normalized: {}, errorBangla: 'কোন ফাইল কোথায় সরাবো?' };
      }
      return { valid: true, normalized: { sourcePath, destFolder } };
    },
    execute: async (p, ctx) => {
      const res = copyOrMoveSafeFile({
        mode: 'move',
        sourcePath: String(p.sourcePath),
        destFolder: String(p.destFolder),
        approvedFolders: ctx.approvedFolders,
      });
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'Move failed',
          bengaliResponse: res.errorBangla || 'ফাইলটি সরানো যায়নি।',
          emotion: 'sad',
          error: res.errorBangla,
        };
      }
      return {
        ok: true,
        resultSummary: `Moved to ${res.destPath}`,
        bengaliResponse: 'হয়ে গেছে! ফাইলটি নতুন ফোল্ডারে সরিয়ে দিয়েছি।',
        emotion: 'happy',
        data: { path: res.destPath },
      };
    },
  },
  {
    name: 'ORGANIZE_FOLDER',
    intent: 'ORGANIZE_FOLDER',
    description:
      'Organize loose files in one, multiple, or all approved folders into Images, Design, PDFs, Videos, Software, Documents, Audio, Archives, Fonts, Code, and Others subfolders without overwriting and report large or unnecessary files',
    riskLevel: 'medium',
    confirmPromptBangla: (p) => {
      const label =
        p.folder === 'all'
          ? 'সব অনুমোদিত ফোল্ডারের (Downloads, Desktop, Documents, Pictures, Videos, Music)'
          : Array.isArray(p.folders) && p.folders.length > 1
            ? `${(p.folders as string[]).join(', ')} ফোল্ডারের`
            : `"${p.folder}" ফোল্ডারের`;
      return `${label} ছবি, PDF, ভিডিও, ডকুমেন্ট ও সফটওয়্যারগুলো আলাদা ফোল্ডারে গুছিয়ে দিয়ে বড়/অপ্রয়োজনীয় ফাইলগুলো খুঁজে দেখাবো কি?`;
    },
    prepareConfirmation: (p, ctx) => {
      const folder = String(p.folder || 'Downloads');
      const folders = Array.isArray(p.folders)
        ? (p.folders as unknown[]).map((x) => String(x || '').trim()).filter(Boolean)
        : [];
      const isAll = folder.toLowerCase() === 'all';
      const isBatch = isAll || folders.length > 1;
      const thresholdMb =
        typeof p.largeThresholdMb === 'number' && Number.isFinite(p.largeThresholdMb)
          ? p.largeThresholdMb
          : 50;

      const preview = isBatch
        ? organizeSafeFoldersBatch({
            includeAllSafeRoots: isAll,
            folders: isAll ? undefined : folders,
            approvedFolders: ctx.approvedFolders,
            dryRun: true,
            largeThresholdMb: thresholdMb,
          })
        : organizeSafeFolder({
            folder,
            approvedFolders: ctx.approvedFolders,
            dryRun: true,
            largeThresholdMb: thresholdMb,
          });

      if (!preview.ok) {
        return { ok: false, errorBangla: preview.errorBangla || 'ফোল্ডারটি যাচাই করা যায়নি।' };
      }

      const categoryParts = Object.entries(preview.categoryCounts)
        .filter(([, count]) => count > 0)
        .map(([cat, count]) => `${cat}: ${count}`);
      const audit = preview.audit;
      const clutterCount = audit
        ? audit.largeFiles.length + audit.unnecessaryFiles.length
        : 0;
      const targetLabel = isAll
        ? 'সব অনুমোদিত ফোল্ডারে'
        : folders.length > 1
          ? `${folders.join(', ')} ফোল্ডারগুলোতে`
          : `"${folder}" ফোল্ডারে`;

      let promptBangla =
        preview.movedCount > 0
          ? `${targetLabel} ${preview.movedCount}টি ফাইল আলাদা ক্যাটাগরিতে (${categoryParts.join(', ')}) সাজানো যাবে।`
          : `${targetLabel} নতুন সাজানোর মতো কোনো আলগা ফাইল নেই।`;

      if (audit && clutterCount > 0) {
        promptBangla += ` এছাড়া ${audit.largeFiles.length}টি বড় এবং ${audit.unnecessaryFiles.length}টি অপ্রয়োজনীয় ফাইল (${audit.reclaimableFormatted}) পাওয়া গেছে।`;
      }
      promptBangla += ' কাজটা শুরু করবো কি?';

      return {
        ok: true,
        promptBangla,
        previewData: {
          dryRun: true,
          folderPath: preview.folderPath,
          previewCount: preview.movedCount,
          categoryCounts: preview.categoryCounts,
          perFolderResults: 'perFolderResults' in preview ? preview.perFolderResults : undefined,
          summary: preview.summary.slice(0, 15),
          audit: preview.audit,
        },
      };
    },
    validate: (p) => {
      const rawFolders = Array.isArray(p.folders)
        ? (p.folders as unknown[]).map((x) => String(x || '').trim()).filter(Boolean)
        : [];
      const rawFolder = String(p.folder || (rawFolders.length > 1 ? 'multi' : rawFolders[0] || 'Downloads')).trim() || 'Downloads';
      const folder = rawFolder.toLowerCase() === 'all' ? 'all' : rawFolder;
      const largeThresholdMb =
        p.largeThresholdMb !== undefined && Number.isFinite(Number(p.largeThresholdMb))
          ? Math.max(1, Number(p.largeThresholdMb))
          : 50;
      return {
        valid: true,
        normalized: {
          folder,
          ...(rawFolders.length > 0 ? { folders: rawFolders } : {}),
          largeThresholdMb,
        },
      };
    },
    execute: async (p, ctx) => {
      const folder = String(p.folder || 'Downloads');
      const folders = Array.isArray(p.folders)
        ? (p.folders as unknown[]).map((x) => String(x || '').trim()).filter(Boolean)
        : [];
      const isAll = folder.toLowerCase() === 'all';
      const isBatch = isAll || folders.length > 1;
      const thresholdMb = typeof p.largeThresholdMb === 'number' ? p.largeThresholdMb : 50;

      const res = isBatch
        ? organizeSafeFoldersBatch({
            includeAllSafeRoots: isAll,
            folders: isAll ? undefined : folders,
            approvedFolders: ctx.approvedFolders,
            largeThresholdMb: thresholdMb,
          })
        : organizeSafeFolder({
            folder,
            approvedFolders: ctx.approvedFolders,
            largeThresholdMb: thresholdMb,
          });

      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'Organize folder failed',
          bengaliResponse: res.errorBangla || 'ফোল্ডারটি সাজানো যায়নি।',
          emotion: 'sad',
          error: res.errorBangla,
        };
      }

      const catLabels = Object.entries(res.categoryCounts)
        .filter(([, count]) => count > 0)
        .map(([cat, count]) => `${cat}: ${count}টি`);

      const audit = res.audit;
      const largeCount = audit?.largeFiles.length ?? 0;
      const clutterCount = audit?.unnecessaryFiles.length ?? 0;
      const targetDisplay = isAll
        ? `${'foldersProcessed' in res ? res.foldersProcessed : ''}টি ফোল্ডার`
        : folders.length > 1
          ? folders.join(', ')
          : `"${folder}" ফোল্ডার`;

      const parts: string[] = [];
      if (res.movedCount > 0) {
        parts.push(
          `হয়ে গেছে! ${targetDisplay}-এর ${res.movedCount}টি ফাইল সুন্দরভাবে সাজিয়ে দিয়েছি (${catLabels.join(', ')})।`
        );
      } else {
        parts.push(`${targetDisplay} আগে থেকেই গোছানো আছে (নতুন আলগা ফাইল নেই)।`);
      }

      if (res.skippedLockedCount > 0) {
        parts.push(
          `${res.skippedLockedCount}টি ফাইল অন্য প্রোগ্রামে খোলা থাকায় নিরাপদে বাদ দেওয়া হয়েছে।`
        );
      }

      if (audit && (largeCount > 0 || clutterCount > 0)) {
        const topLarge = audit.largeFiles[0];
        const sampleHint = topLarge ? ` সবচেয়ে বড় ফাইল: ${topLarge.name} (${topLarge.sizeFormatted})।` : '';
        parts.push(
          `এছাড়া স্ক্যান করে ${largeCount}টি বড় ফাইল এবং ${clutterCount}টি অপ্রয়োজনীয় ফাইল খুঁজে পেয়েছি (মোট ${audit.reclaimableFormatted} জায়গা খালি করা সম্ভব)।${sampleHint}`
        );
      } else if (audit) {
        parts.push('কোনো বড় বা অপ্রয়োজনীয় ফাইল পাওয়া যায়নি—সবকিছু পরিষ্কার!');
      }

      return {
        ok: true,
        resultSummary: `Organized ${res.movedCount} files in ${isAll ? 'all safe folders' : p.folder} (found ${largeCount} large, ${clutterCount} clutter)`,
        bengaliResponse: parts.join(' '),
        emotion: 'happy',
        data: {
          folderPath: res.folderPath,
          movedCount: res.movedCount,
          skippedCount: res.skippedCount,
          skippedPartialCount: res.skippedPartialCount,
          skippedLockedCount: res.skippedLockedCount,
          categoryCounts: res.categoryCounts,
          perFolderResults: 'perFolderResults' in res ? res.perFolderResults : undefined,
          movedItems: res.movedItems.slice(0, 40),
          summary: res.summary,
          audit: res.audit,
        },
      };
    },
  },
  {
    name: 'AUDIT_FOLDER_STORAGE',
    intent: 'AUDIT_FOLDER_STORAGE',
    description:
      'Scan an approved folder for large files, temporary/incomplete downloads, duplicates, and bulky installers to help free disk space',
    riskLevel: 'low',
    validate: (p) => {
      const folder = String(p.folder || 'Downloads').trim() || 'Downloads';
      const largeThresholdMb =
        p.largeThresholdMb !== undefined && Number.isFinite(Number(p.largeThresholdMb))
          ? Math.max(1, Number(p.largeThresholdMb))
          : 50;
      return { valid: true, normalized: { folder, largeThresholdMb } };
    },
    execute: async (p, ctx) => {
      const audit = auditSafeFolderStorage({
        folder: String(p.folder),
        approvedFolders: ctx.approvedFolders,
        largeThresholdMb:
          typeof p.largeThresholdMb === 'number' ? p.largeThresholdMb : 50,
      });
      if (!audit.ok) {
        return {
          ok: false,
          resultSummary: 'Folder storage audit failed',
          bengaliResponse: audit.errorBangla || 'ফোল্ডারটি স্ক্যান করা যায়নি।',
          emotion: 'sad',
          error: audit.errorBangla,
        };
      }

      const largeCount = audit.largeFiles.length;
      const clutterCount = audit.unnecessaryFiles.length;
      const topLarge = audit.largeFiles[0];
      const topClutter = audit.unnecessaryFiles[0];

      let bengaliResponse = `"${audit.folderName}" ফোল্ডারে মোট ${audit.totalFilesScanned}টি ফাইল (${audit.totalSizeFormatted}) স্ক্যান করেছি। `;
      if (largeCount === 0 && clutterCount === 0) {
        bengaliResponse += `কোনো বড় (${audit.largeThresholdMb} MB+) বা অপ্রয়োজনীয় ফাইল পাওয়া যায়নি!`;
      } else {
        const highlights: string[] = [];
        if (topLarge) highlights.push(`বড়: ${topLarge.name} (${topLarge.sizeFormatted})`);
        if (topClutter) highlights.push(`অপ্রয়োজনীয়: ${topClutter.name} (${topClutter.reasonBangla})`);
        bengaliResponse += `${largeCount}টি বড় ফাইল এবং ${clutterCount}টি অপ্রয়োজনীয়/ডুপ্লিকেট ফাইল পাওয়া গেছে—প্রায় ${audit.reclaimableFormatted} জায়গা বাঁচানো সম্ভব। ${highlights.join(' | ')}`;
      }

      return {
        ok: true,
        resultSummary: `Scanned ${audit.totalFilesScanned} files in ${audit.folderName}: ${largeCount} large, ${clutterCount} clutter`,
        bengaliResponse,
        emotion: largeCount + clutterCount > 0 ? 'surprised' : 'happy',
        data: { audit },
      };
    },
  },
  {
    name: 'DELETE_FILE',
    intent: 'DELETE_FILE',
    description: 'Move a single file or folder safely to the Windows Recycle Bin',
    riskLevel: 'high',
    confirmPromptBangla: (p) => `সতর্কতা: "${p.path}" রিসাইকেল বিনে পাঠানোর আগে তোমার চূড়ান্ত অনুমতি প্রয়োজন। পাঠাবো কি?`,
    validate: (p) => {
      const target = String(p.path || '').trim();
      if (!target) return { valid: false, normalized: {}, errorBangla: 'কোন ফাইলটি রিসাইকেল বিনে পাঠাতে চাচ্ছো?' };
      return { valid: true, normalized: { path: target } };
    },
    execute: async (p, ctx) => {
      const res = await sendSafeItemToRecycleBin({
        targetPath: String(p.path),
        approvedFolders: ctx.approvedFolders,
      });
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'Recycle Bin move failed',
          bengaliResponse: res.errorBangla || 'ফাইলটি রিসাইকেল বিনে পাঠানো যায়নি।',
          emotion: 'sad',
          error: res.errorBangla,
        };
      }
      return {
        ok: true,
        resultSummary: `Moved ${p.path} to Recycle Bin`,
        bengaliResponse: 'ফাইলটি নিরাপদভাবে রিসাইকেল বিনে পাঠিয়ে দিয়েছি।',
        emotion: 'happy',
        data: { recycledPath: res.recycledPath },
      };
    },
  },
  {
    name: 'VOLUME_CONTROL',
    intent: 'VOLUME_CONTROL',
    description: 'Adjust Windows system volume up, down, set level, mute, or unmute',
    riskLevel: 'low',
    validate: (p) => {
      const action = String(p.action || 'status').toLowerCase();
      if (!['up', 'down', 'set', 'mute', 'unmute', 'status'].includes(action)) {
        return { valid: false, normalized: {}, errorBangla: 'ভলিউম অ্যাকশনটি বুঝতে পারিনি।' };
      }
      const amount = p.amount !== undefined ? Number(p.amount) : undefined;
      return { valid: true, normalized: { action, amount } };
    },
    execute: async (p) => {
      const action = p.action as 'up' | 'down' | 'set' | 'mute' | 'unmute' | 'status';
      const res = await controlSystemVolume({
        action,
        amount: typeof p.amount === 'number' ? p.amount : undefined,
      });
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'Volume control unavailable',
          bengaliResponse: res.error || 'ওহ! ভলিউম পরিবর্তন করতে একটু সমস্যা হয়েছে।',
          emotion: 'sad',
          error: res.error,
        };
      }
      const volText = res.volumePct !== undefined ? ` (${res.volumePct}%)` : '';
      const msg =
        action === 'status'
          ? `এখন কম্পিউটারের ভলিউম ${res.volumePct ?? 0}%${res.muted ? ' (মিউট করা)' : ''} আছে।`
          : action === 'mute'
            ? 'হয়ে গেছে! সাউন্ড মিউট করে দিয়েছি।'
            : action === 'unmute'
              ? `হয়ে গেছে! সাউন্ড আনমিউট করে দিয়েছি${volText}।`
              : action === 'up'
                ? `হয়ে গেছে! ভলিউম বাড়িয়ে দিয়েছি${volText}।`
                : action === 'down'
                  ? `হয়ে গেছে! ভলিউম কমিয়ে দিয়েছি${volText}।`
                  : `ভলিউম সেট করা হয়েছে${volText}।`;
      return {
        ok: true,
        resultSummary: `Volume ${action}${volText}`,
        bengaliResponse: msg,
        emotion: 'happy',
        data: res,
      };
    },
  },
  {
    name: 'GET_RAM_USAGE',
    intent: 'GET_RAM_USAGE',
    description: 'Get real-time system RAM memory usage',
    riskLevel: 'low',
    validate: () => ({ valid: true, normalized: {} }),
    execute: async () => {
      const ram = getRamUsageStats();
      return {
        ok: true,
        resultSummary: `RAM ${ram.usedGb}/${ram.totalGb} GB (${ram.usagePct}%)`,
        bengaliResponse: `তোমার কম্পিউটারে এখন ${ram.totalGb} GB-র মধ্যে ${ram.usedGb} GB RAM ব্যবহার হচ্ছে (${ram.usagePct}%)।`,
        emotion: 'happy',
        data: ram,
      };
    },
  },
  {
    name: 'GET_CPU_USAGE',
    intent: 'GET_CPU_USAGE',
    description: 'Get live CPU usage percentage and core count',
    riskLevel: 'low',
    validate: () => ({ valid: true, normalized: {} }),
    execute: async () => {
      const cpu = await getCpuUsagePct();
      return {
        ok: true,
        resultSummary: `CPU ${cpu.usagePct}% (${cpu.cores} cores)`,
        bengaliResponse: `এখন CPU ব্যবহার হচ্ছে ${cpu.usagePct}% এবং মোট ${cpu.cores}টি কোর চালু আছে।`,
        emotion: 'happy',
        data: cpu,
      };
    },
  },
  {
    name: 'GET_DISK_USAGE',
    intent: 'GET_DISK_USAGE',
    description: 'Get primary disk storage usage and free space',
    riskLevel: 'low',
    validate: () => ({ valid: true, normalized: {} }),
    execute: async () => {
      const disk = getDiskUsageStats();
      return {
        ok: true,
        resultSummary: `Disk ${disk.usedGb}/${disk.totalGb} GB (${disk.usagePct}%)`,
        bengaliResponse: `ডিস্কে মোট ${disk.totalGb} GB-র মধ্যে ${disk.freeGb} GB খালি আছে (${disk.usagePct}% ব্যবহৃত)।`,
        emotion: 'happy',
        data: disk,
      };
    },
  },
  {
    name: 'GET_BATTERY_STATUS',
    intent: 'GET_BATTERY_STATUS',
    description: 'Check laptop battery percentage and charging status',
    riskLevel: 'low',
    validate: () => ({ valid: true, normalized: {} }),
    execute: async () => {
      const bat = await getBatteryInfo();
      return {
        ok: true,
        resultSummary: bat.available ? `Battery ${bat.percent}%` : 'No battery detected (AC desktop)',
        bengaliResponse: bat.available
          ? `ব্যাটারি চার্জ এখন ${bat.percent}%${bat.charging ? ' এবং চার্জিং চলছে' : ''}।`
          : 'এই সিস্টেমটি সরাসরি পাওয়ারে চলছে, কোনো ব্যাটারি পাওয়া যায়নি।',
        emotion: 'happy',
        data: bat,
      };
    },
  },
  {
    name: 'GET_NETWORK_STATUS',
    intent: 'GET_NETWORK_STATUS',
    description: 'Check network connectivity and active interfaces',
    riskLevel: 'low',
    validate: () => ({ valid: true, normalized: {} }),
    execute: async () => {
      const net = getNetworkStatusInfo();
      return {
        ok: true,
        resultSummary: net.online ? `Online (${net.interfaces.length} interfaces)` : 'Offline',
        bengaliResponse: net.online
          ? `নেটওয়ার্ক কানেকশন চালু আছে (${net.interfaces[0]?.name || 'Active'})।`
          : 'এখন কোনো সক্রিয় ইন্টারনেট বা নেটওয়ার্ক কানেকশন দেখা যাচ্ছে না।',
        emotion: net.online ? 'happy' : 'caring',
        data: net,
      };
    },
  },
  {
    name: 'GET_SYSTEM_TIME',
    intent: 'GET_SYSTEM_TIME',
    description: 'Read current local system time and date',
    riskLevel: 'low',
    validate: () => ({ valid: true, normalized: {} }),
    execute: async () => {
      const t = getFormattedSystemTime();
      return {
        ok: true,
        resultSummary: t.iso,
        bengaliResponse: `${t.banglaReadable}।`,
        emotion: 'happy',
        data: t,
      };
    },
  },
  {
    name: 'GET_SYSTEM_OVERVIEW',
    intent: 'GET_SYSTEM_OVERVIEW',
    description: 'Get full CPU, RAM, Disk, Battery, and Network snapshot',
    riskLevel: 'low',
    validate: () => ({ valid: true, normalized: {} }),
    execute: async () => {
      const snap = await getSystemSnapshot();
      return {
        ok: true,
        resultSummary: `CPU ${snap.cpuUsagePct}%, RAM ${snap.ramUsagePct}%, Disk ${snap.diskUsagePct}%`,
        bengaliResponse: `কম্পিউটারের অবস্থা: CPU ${snap.cpuUsagePct}%, RAM ${snap.ramUsedGb}/${snap.ramTotalGb} GB (${snap.ramUsagePct}%), এবং ডিস্ক ${snap.diskFreeGb} GB খালি আছে।`,
        emotion: 'happy',
        data: snap as unknown as Record<string, unknown>,
      };
    },
  },
  {
    name: 'LIST_PROCESSES',
    intent: 'LIST_PROCESSES',
    description: 'List top running system processes by memory usage',
    riskLevel: 'low',
    validate: () => ({ valid: true, normalized: {} }),
    execute: async () => {
      const procs = await listTopProcesses(10);
      const top3 = procs.slice(0, 3).map((p) => `${p.name} (${p.memoryMb} MB)`).join(', ');
      return {
        ok: true,
        resultSummary: `Top ${procs.length} processes listed`,
        bengaliResponse:
          procs.length > 0
            ? `সবচেয়ে বেশি মেমোরি ব্যবহার করছে: ${top3}।`
            : 'প্রসেস তালিকা পাওয়া যায়নি।',
        emotion: 'happy',
        data: { processes: procs },
      };
    },
  },
  {
    name: 'TAKE_SCREENSHOT',
    intent: 'TAKE_SCREENSHOT',
    description: 'Capture a local screenshot without uploading externally',
    riskLevel: 'low',
    validate: () => ({ valid: true, normalized: {} }),
    execute: async () => {
      const shot = await captureLocalScreenshot();
      if (!shot.ok) {
        return {
          ok: false,
          resultSummary: 'Screenshot unavailable in current runtime',
          bengaliResponse: shot.errorBangla || 'ওহ! স্ক্রিনশট নিতে একটু সমস্যা হয়েছে।',
          emotion: 'sad',
          error: shot.errorBangla,
        };
      }
      if (shot.filePath) {
        void indexSingleFileIntoVault({
          filePath: shot.filePath,
          sourceFolder: 'Kitsu Captures',
          runOcr: false,
          runAiTagging: false,
        }).catch(() => {});
      }
      return {
        ok: true,
        resultSummary: `Saved local screenshot ${shot.filename}`,
        bengaliResponse: 'হয়ে গেছে! একটা স্ক্রিনশট তুলে লোকালি সেভ করে রেখেছি এবং Vault-এও যোগ করেছি।',
        emotion: 'happy',
        data: shot,
      };
    },
  },
  {
    name: 'SEARCH_VAULT',
    intent: 'SEARCH_VAULT',
    description:
      'Search tagged screenshots, bills/receipts, class routines, and documents in the Smart Vault using natural Bengali, Banglish, or English queries (including relative dates like last week / গত সপ্তাহ)',
    riskLevel: 'low',
    validate: (p) => {
      const query = String(p.query || p.text || '').trim();
      const categoryRaw = String(p.category || 'all').toLowerCase();
      const validCats = new Set(['all', 'screenshot', 'receipt', 'routine', 'document', 'note', 'other']);
      const category = validCats.has(categoryRaw) ? categoryRaw : 'all';
      return {
        valid: true,
        normalized: { query, category },
      };
    },
    execute: async (p) => {
      const query = String(p.query || '').trim();
      const category = String(p.category || 'all') as
        | 'all'
        | 'screenshot'
        | 'receipt'
        | 'routine'
        | 'document'
        | 'note'
        | 'other';

      // Do a fast incremental local scan first so newly dropped/taken screenshots are immediately findable
      await scanAndIndexVaultFolders({ maxNewFiles: 40, maxAiTags: 0, runAiTagging: false }).catch(
        () => {}
      );

      const searchRes = searchVaultItemsNatural({
        query,
        category,
        limit: 8,
      });

      if (searchRes.items.length === 0) {
        return {
          ok: true,
          resultSummary: `No vault items matched "${query}"`,
          bengaliResponse: query
            ? `"${query}"-এর সাথে মেলে এমন কোনো স্ক্রিনশট, বিল বা রুটিন এখনো Vault-এ পাইনি। Tools -> Vault ট্যাবে ছবি আপলোড বা ফোল্ডার স্ক্যান করে দেখতে পারো!`
            : 'তোমার Screenshot & Receipt Vault-এ এখনো কোনো ছবি পাওয়া যায়নি।',
          emotion: 'thinking',
          data: {
            query,
            dateRangeLabel: searchRes.dateRangeLabel || null,
            items: [],
            totalCount: 0,
          },
        };
      }

      const top = searchRes.items[0];
      const topMeta = [top.merchant_or_entity, top.amount_text, top.captured_at.slice(0, 10)]
        .filter(Boolean)
        .join(' · ');
      const countText =
        searchRes.items.length > 1
          ? ` (মোট ${searchRes.totalCount}টি মিলেছে)`
          : '';

      return {
        ok: true,
        resultSummary: `Found ${searchRes.items.length} vault match(es) for "${query || 'recent'}"`,
        bengaliResponse: `পেয়ে গেছি! "${top.title}"${topMeta ? ` (${topMeta})` : ''} সামনে এনে দিয়েছি${countText}।`,
        emotion: 'happy',
        data: {
          query,
          dateRangeLabel: searchRes.dateRangeLabel || null,
          items: searchRes.items,
          totalCount: searchRes.totalCount,
        },
      };
    },
  },
  {
    name: 'SCAN_VAULT',
    intent: 'SCAN_VAULT',
    description:
      'Scan approved local Screenshots, Pictures, Downloads, and Desktop folders to index and tag receipts, routines, and screenshots',
    riskLevel: 'low',
    validate: (p) => ({
      valid: true,
      normalized: { runAiTagging: Boolean(p.runAiTagging) },
    }),
    execute: async (p) => {
      const stats = await scanAndIndexVaultFolders({
        maxNewFiles: 120,
        maxAiTags: p.runAiTagging ? 4 : 2,
        runAiTagging: Boolean(p.runAiTagging),
      });
      return {
        ok: true,
        resultSummary: `Scanned ${stats.scannedFiles} images, indexed ${stats.newlyIndexed} new`,
        bengaliResponse: `ভল্ট স্ক্যান শেষ! মোট ${stats.scannedFiles}টি ছবি দেখে নতুন ${stats.newlyIndexed}টি ট্যাগ করে ভল্টে সাজিয়ে রেখেছি।`,
        emotion: 'happy',
        data: { stats },
      };
    },
  },
  {
    name: 'GET_ACTIVE_WINDOW',
    intent: 'GET_ACTIVE_WINDOW',
    description: 'Detect the currently focused application window title',
    riskLevel: 'low',
    validate: () => ({ valid: true, normalized: {} }),
    execute: async () => {
      const win = await getActiveWindowInfo();
      if (!win.ok) {
        return {
          ok: false,
          resultSummary: 'Active window unavailable',
          bengaliResponse: win.errorBangla || 'অ্যাক্টিভ উইন্ডো শনাক্ত করা যায়নি।',
          emotion: 'thinking',
          error: win.errorBangla,
        };
      }
      return {
        ok: true,
        resultSummary: `Active window: ${win.title}`,
        bengaliResponse: `এখন "${win.title}" উইন্ডোটি খোলা আছে।`,
        emotion: 'happy',
        data: win,
      };
    },
  },
  {
    name: 'ANALYZE_SCREENSHOT',
    intent: 'ANALYZE_SCREENSHOT',
    description: 'Capture or analyze a screenshot with Gemini Vision AI (requires explicit user confirmation)',
    riskLevel: 'high',
    confirmPromptBangla: () =>
      'বর্তমান স্ক্রিনের ছবিটি বিশ্লেষণের জন্য এক্সটার্নাল AI-তে পাঠানোর আগে তোমার অনুমতি লাগবে। পাঠাবো কি?',
    validate: (p) => {
      const filename = String(p.filename || '').trim();
      return {
        valid: true,
        normalized: {
          filename,
          question: String(p.question || '').trim(),
        },
      };
    },
    execute: async (p) => {
      let targetFilename = String(p.filename || '').trim();
      if (!targetFilename) {
        const shot = await captureLocalScreenshot();
        if (!shot.ok || !shot.filename) {
          return {
            ok: false,
            resultSummary: 'Screenshot capture failed before vision analysis',
            bengaliResponse: shot.errorBangla || 'ডেস্কটপ স্ক্রিনশট নেওয়া যায়নি।',
            emotion: 'thinking',
            error: shot.errorBangla,
          };
        }
        targetFilename = shot.filename;
      }

      const res = await analyzeScreenshotWithVision({
        filename: targetFilename,
        question: String(p.question || '') || undefined,
      });
      if (!res.ok || !res.analysis) {
        return {
          ok: false,
          resultSummary: 'Vision analysis failed',
          bengaliResponse: res.errorBangla || 'স্ক্রিনশট বিশ্লেষণ করা যায়নি।',
          emotion: 'sad',
          error: res.errorBangla,
        };
      }
      return {
        ok: true,
        resultSummary: 'Analyzed screenshot with Vision AI',
        bengaliResponse: res.analysis,
        emotion: 'happy',
        data: { analysis: res.analysis, filename: targetFilename },
      };
    },
  },
  {
    name: 'EXTRACT_SCREEN_OCR',
    intent: 'EXTRACT_SCREEN_OCR',
    description: 'Read visible text from a local screenshot using local OCR',
    riskLevel: 'low',
    validate: (p) => {
      const filename = String(p.filename || '').trim();
      if (!filename) return { valid: false, normalized: {}, errorBangla: 'কোন স্ক্রিনশট থেকে লেখা পড়বো?' };
      return { valid: true, normalized: { filename } };
    },
    execute: async (p) => {
      const res = await extractTextFromScreenshotLocal(String(p.filename));
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'Local OCR unavailable',
          bengaliResponse: res.errorBangla || 'স্ক্রিনশট থেকে লেখা পড়া যায়নি।',
          emotion: 'thinking',
          error: res.errorBangla,
        };
      }
      return {
        ok: true,
        resultSummary: `Extracted ${res.text?.length || 0} OCR characters`,
        bengaliResponse: res.text
          ? `স্ক্রিনশটে লেখা পেয়েছি: ${res.text.slice(0, 160)}`
          : 'স্ক্রিনশটে স্পষ্ট কোনো লেখা পাওয়া যায়নি।',
        emotion: 'happy',
        data: { text: res.text || '' },
      };
    },
  },
  {
    name: 'MOUSE_ACTION',
    intent: 'MOUSE_ACTION',
    description: 'Move mouse, click, double-click, or scroll safely within validated coordinates',
    riskLevel: 'medium',
    confirmPromptBangla: (p) => `মাউস অ্যাকশন (${p.action}) চালানোর আগে তোমার অনুমতি লাগবে। চালাবো কি?`,
    validate: (p) => {
      const action = String(p.action || '').toLowerCase();
      if (!['move', 'left_click', 'right_click', 'double_click', 'scroll'].includes(action)) {
        return { valid: false, normalized: {}, errorBangla: 'মাউস অ্যাকশনটি সঠিক নয়।' };
      }
      return {
        valid: true,
        normalized: {
          action,
          x: p.x !== undefined ? Number(p.x) : undefined,
          y: p.y !== undefined ? Number(p.y) : undefined,
          scrollDirection: p.scrollDirection === 'up' ? 'up' : 'down',
          scrollAmount: p.scrollAmount !== undefined ? Number(p.scrollAmount) : 3,
        },
      };
    },
    execute: async (p) => {
      const res = await performMouseAction({
        action: p.action as 'move' | 'left_click' | 'right_click' | 'double_click' | 'scroll',
        x: typeof p.x === 'number' ? p.x : undefined,
        y: typeof p.y === 'number' ? p.y : undefined,
        scrollDirection: p.scrollDirection === 'up' ? 'up' : 'down',
        scrollAmount: typeof p.scrollAmount === 'number' ? p.scrollAmount : 3,
      });
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'Mouse action failed',
          bengaliResponse: res.errorBangla || 'মাউস অ্যাকশন করা যায়নি।',
          emotion: 'sad',
          error: res.errorBangla,
        };
      }
      return {
        ok: true,
        resultSummary: `Mouse ${p.action} executed`,
        bengaliResponse: 'হয়ে গেছে! মাউস অ্যাকশন করে দিয়েছি।',
        emotion: 'happy',
      };
    },
  },
  {
    name: 'KEYBOARD_ACTION',
    intent: 'KEYBOARD_ACTION',
    description: 'Type safe text or execute an allowlisted keyboard shortcut (copy, paste, select_all, switch_app, undo, save, find, new_tab, close_tab, fullscreen)',
    riskLevel: 'medium',
    confirmPromptBangla: (p) => {
      if (p.shortcut === 'close_tab') {
        return 'সক্রিয় ব্রাউজার ট্যাবটি (Ctrl+W) বন্ধ করবো কি?';
      }
      return p.shortcut
        ? `কীবোর্ড শর্টকাট (${p.shortcut}) চালানোর অনুমতি দেবে কি?`
        : 'কীবোর্ডে লেখা টাইপ করার অনুমতি দেবে কি?';
    },
    validate: (p) => {
      if (p.shortcut) {
        const sc = String(p.shortcut).toLowerCase() as AllowedShortcut;
        if (
          ![
            'copy',
            'paste',
            'select_all',
            'switch_app',
            'undo',
            'save',
            'find',
            'new_tab',
            'close_tab',
            'fullscreen',
          ].includes(sc)
        ) {
          return { valid: false, normalized: {}, errorBangla: 'এই কীবোর্ড শর্টকাটটি অনুমোদিত নয়।' };
        }
        return { valid: true, normalized: { shortcut: sc } };
      }
      const text = String(p.text || '').trim();
      if (!text) return { valid: false, normalized: {}, errorBangla: 'কীবোর্ডে কী টাইপ করতে চাচ্ছো?' };
      return { valid: true, normalized: { text } };
    },
    execute: async (p) => {
      const res = p.shortcut
        ? await performKeyboardShortcut(p.shortcut as AllowedShortcut)
        : await performKeyboardType(String(p.text));
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'Keyboard action blocked/failed',
          bengaliResponse: res.errorBangla || 'কীবোর্ড অ্যাকশন করা যায়নি।',
          emotion: 'sad',
          error: res.errorBangla,
        };
      }
      const msg =
        p.shortcut === 'close_tab'
          ? 'হয়ে গেছে! বর্তমান ট্যাবটি বন্ধ করে দিয়েছি।'
          : p.shortcut === 'new_tab'
            ? 'হয়ে গেছে! নতুন ট্যাব খুলে দিয়েছি।'
            : p.shortcut === 'fullscreen'
              ? 'হয়ে গেছে! ফুল স্ক্রিন টগল করেছি।'
              : 'হয়ে গেছে! কীবোর্ড কমান্ড সম্পন্ন করেছি।';
      return {
        ok: true,
        resultSummary: p.shortcut ? `Shortcut ${p.shortcut}` : 'Typed safe text',
        bengaliResponse: msg,
        emotion: 'happy',
      };
    },
  },
  {
    name: 'SMART_CONTEXT_TYPE',
    intent: 'SMART_CONTEXT_TYPE',
    description:
      'Compose a context-aware formal Bangla or English message, email, or leave application and type it directly into the active desktop app/chat box after preview confirmation',
    riskLevel: 'medium',
    confirmPromptBangla: (p) => {
      const target = String(p.targetWindowTitle || p.targetApp || 'অ্যাক্টিভ অ্যাপ');
      const lang = p.language === 'english' ? 'ইংরেজি' : 'বাংলা';
      return `"${target}"-এ নিচের ফরমাল ${lang} ড্রাফটটি টাইপ করে দেবো কি?`;
    },
    validate: (p) => {
      const topic = String(p.topic || p.prompt || p.query || p.text || '').trim();
      const preparedDraftText = String(p.preparedDraftText || '').trim();
      if (!topic && !preparedDraftText) {
        return {
          valid: false,
          normalized: {},
          errorBangla: 'কী বিষয়ে মেসেজ, ইমেইল বা দরখাস্ত লিখে টাইপ করতে চাচ্ছো একটু বলো।',
        };
      }
      if (isSensitiveTextInput(topic) || isSensitiveTextInput(preparedDraftText)) {
        return {
          valid: false,
          normalized: {},
          errorBangla: 'নিরাপত্তার জন্য পাসওয়ার্ড, পিন বা সিক্রেট কী লিখে টাইপ করা অনুমোদিত নয়।',
        };
      }
      const rawLang = String(p.language || 'auto').trim().toLowerCase();
      const language =
        rawLang === 'bangla' || rawLang === 'bengali' || rawLang === 'bn'
          ? 'bangla'
          : rawLang === 'english' || rawLang === 'en'
            ? 'english'
            : 'auto';
      return {
        valid: true,
        normalized: {
          topic: topic || preparedDraftText,
          language,
          targetApp: typeof p.targetApp === 'string' ? p.targetApp.trim() : '',
          contextKind: typeof p.contextKind === 'string' ? p.contextKind.trim() : '',
          preferAi: p.preferAi !== false,
          ...(preparedDraftText ? { preparedDraftText } : {}),
          ...(typeof p.targetWindowTitle === 'string' && p.targetWindowTitle
            ? { targetWindowTitle: p.targetWindowTitle }
            : {}),
          ...(typeof p.targetPid === 'number' ? { targetPid: p.targetPid } : {}),
        },
      };
    },
    prepareConfirmation: async (p) => {
      const draft = await composeSmartContextDraft({
        topic: String(p.topic || ''),
        language: String(p.language || 'auto'),
        targetApp: typeof p.targetApp === 'string' ? p.targetApp : undefined,
        contextKind: typeof p.contextKind === 'string' ? p.contextKind : undefined,
        preferAi: p.preferAi !== false,
      });
      if (!draft.ok || !draft.draftText) {
        return {
          ok: false,
          errorBangla: draft.errorBangla || 'ড্রাফটটি তৈরি করা যায়নি।',
        };
      }
      if (isSensitiveTextInput(draft.draftText)) {
        return {
          ok: false,
          errorBangla: 'নিরাপত্তার জন্য সংবেদনশীল তথ্য অটো-টাইপ করা অনুমোদিত নয়।',
        };
      }
      const targetLabel = draft.targetWindowTitle || draft.targetApp || 'অ্যাক্টিভ অ্যাপ';
      const langLabel = draft.language === 'english' ? 'ইংরেজি' : 'বাংলা';
      return {
        ok: true,
        promptBangla: `"${targetLabel}"-এ নিচের ফরমাল ${langLabel} ড্রাফটটি টাইপ করে দেবো কি?`,
        previewData: {
          draftText: draft.draftText,
          subject: draft.subject,
          language: draft.language,
          contextKind: draft.contextKind,
          category: draft.category,
          targetApp: draft.targetApp,
          targetWindow: targetLabel,
          usedAi: draft.usedAi,
          copyReady: true,
        },
        updatedParameters: {
          ...p,
          preparedDraftText: draft.draftText,
          subject: draft.subject,
          language: draft.language,
          contextKind: draft.contextKind,
          category: draft.category,
          targetApp: draft.targetApp || '',
          targetWindowTitle: targetLabel,
          targetPid: draft.targetPid,
          usedAi: draft.usedAi,
        },
      };
    },
    execute: async (p) => {
      let draftText = String(p.preparedDraftText || '').trim();
      let targetWindow = String(p.targetWindowTitle || p.targetApp || 'Active App');
      let targetPid = typeof p.targetPid === 'number' ? p.targetPid : undefined;
      let language = String(p.language || 'bangla');
      let contextKind = String(p.contextKind || 'general');
      let subject = typeof p.subject === 'string' ? p.subject : undefined;
      let usedAi = Boolean(p.usedAi);

      if (!draftText) {
        const composed = await composeSmartContextDraft({
          topic: String(p.topic || ''),
          language: String(p.language || 'auto'),
          targetApp: typeof p.targetApp === 'string' ? p.targetApp : undefined,
          contextKind: typeof p.contextKind === 'string' ? p.contextKind : undefined,
          preferAi: p.preferAi !== false,
        });
        if (!composed.ok || !composed.draftText) {
          return {
            ok: false,
            resultSummary: 'Smart draft failed',
            bengaliResponse: composed.errorBangla || 'ড্রাফটটি তৈরি করা যায়নি।',
            emotion: 'sad',
            error: composed.errorBangla,
          };
        }
        draftText = composed.draftText;
        targetWindow = composed.targetWindowTitle || composed.targetApp || targetWindow;
        targetPid = composed.targetPid;
        language = composed.language;
        contextKind = composed.contextKind;
        subject = composed.subject;
        usedAi = composed.usedAi;
      }

      const typed = await performSmartClipboardType({
        text: draftText,
        targetPid,
        targetWindowTitle: targetWindow,
      });

      if (typed.nonDesktop) {
        return {
          ok: true,
          resultSummary: `Smart draft ready (${typed.charCount} chars)`,
          bengaliResponse:
            'সুন্দর ড্রাফটটি তৈরি করেছি! এই প্রিভিউ মোডে সরাসরি বাইরের Windows অ্যাপে টাইপ করা যায় না—তবে Copy Draft বাটনে ক্লিক করে পেস্ট করতে পারো (অথবা Windows পিসি / Local Bridge-এ চালু করলে সরাসরি টাইপ হবে)।',
          emotion: 'happy',
          data: {
            draftText,
            typedLocally: false,
            copyReady: true,
            targetWindow,
            language,
            contextKind,
            subject,
            usedAi,
          },
        };
      }

      if (!typed.ok) {
        return {
          ok: false,
          resultSummary: 'Smart context typing failed',
          bengaliResponse: typed.errorBangla || 'ড্রাফটটি টাইপ করা যায়নি।',
          emotion: 'sad',
          error: typed.errorBangla,
          data: {
            draftText,
            typedLocally: false,
            copyReady: true,
            targetWindow,
            language,
            contextKind,
            subject,
            usedAi,
          },
        };
      }

      const finalTarget = typed.targetWindow || targetWindow;
      return {
        ok: true,
        resultSummary: `Typed smart draft (${typed.charCount} chars) into ${finalTarget}`,
        bengaliResponse: `হয়ে গেছে! "${finalTarget}"-এ সুন্দরভাবে ড্রাফটটি লিখে টাইপ করে দিয়েছি।`,
        emotion: 'happy',
        data: {
          draftText,
          typedLocally: true,
          copyReady: true,
          targetWindow: finalTarget,
          charCount: typed.charCount,
          language,
          contextKind,
          subject,
          usedAi,
        },
      };
    },
  },
  {
    name: 'DOWNLOAD_MEDIA',
    intent: 'DOWNLOAD_MEDIA',
    description: 'Safely download a song (audio) or video to the user Downloads folder by URL or title query',
    riskLevel: 'medium',
    confirmPromptBangla: (p) => {
      const targetLabel = String(p.query || p.url || 'মিডিয়া ফাইল');
      const kindLabel = p.mediaType === 'audio' ? 'অডিও/গান' : 'ভিডিও';
      return `"${targetLabel}" (${kindLabel}) তোমার Downloads ফোল্ডারে ডাউনলোড করবো কি?`;
    },
    validate: (p) => {
      const url = String(p.url || '').trim();
      const query = String(p.query || p.title || '').trim();
      const rawType = String(p.mediaType || p.type || 'video').toLowerCase();
      const mediaType: 'audio' | 'video' =
        rawType === 'audio' || rawType === 'sudio' || rawType === 'song' || rawType === 'mp3'
          ? 'audio'
          : 'video';
      if (!url && !query) {
        return {
          valid: false,
          normalized: {},
          errorBangla: 'কোন গান বা ভিডিও ডাউনলোড করতে চাচ্ছো? নাম বা YouTube লিংকটা দাও।',
        };
      }
      return { valid: true, normalized: { url, query, mediaType } };
    },
    execute: async (p, ctx) => {
      const res = await downloadMediaSafe({
        url: String(p.url || '') || undefined,
        query: String(p.query || '') || undefined,
        mediaType: p.mediaType === 'audio' ? 'audio' : 'video',
        approvedFolders: ctx.approvedFolders,
        signal: ctx.signal,
      });
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: res.needsYtDlp ? 'Media download requires yt-dlp' : 'Media download failed',
          bengaliResponse: res.errorBangla || 'গান বা ভিডিওটি ডাউনলোড করা যায়নি।',
          emotion: res.needsYtDlp ? 'thinking' : 'sad',
          error: res.errorBangla,
          data: {
            needsYtDlp: res.needsYtDlp,
            installCommand: res.installCommand,
            searchUrl: res.searchUrl,
            url: res.searchUrl,
          },
        };
      }
      return {
        ok: true,
        resultSummary: `Downloaded ${res.filename} (${res.sizeMb ?? 0} MB)`,
        bengaliResponse: `হয়ে গেছে! "${res.filename}" (${res.sizeMb ?? 0} MB) তোমার Downloads ফোল্ডারে সেভ করেছি।`,
        emotion: 'happy',
        data: {
          filename: res.filename,
          filePath: res.filePath,
          sizeMb: res.sizeMb,
          mediaType: res.mediaType,
        },
      };
    },
  },
  {
    name: 'PLAY_MEDIA',
    intent: 'PLAY_MEDIA',
    description:
      'Play a local song/video from Music or Downloads, or play/search it in YouTube or Spotify in the browser',
    riskLevel: 'low',
    validate: (p) => {
      const query = String(p.query || p.song || p.title || '').trim();
      const url = String(p.url || '').trim();
      const mediaTypeRaw = String(p.mediaType || 'audio').toLowerCase();
      const mediaType: 'audio' | 'video' = mediaTypeRaw === 'video' ? 'video' : 'audio';
      const sourceRaw = String(p.preferredSource || 'auto').toLowerCase();
      const preferredSource: 'auto' | 'local' | 'youtube' | 'spotify' =
        sourceRaw === 'local' || sourceRaw === 'youtube' || sourceRaw === 'spotify'
          ? sourceRaw
          : 'auto';
      const preferredBrowser = String(p.preferredBrowser || '').trim();
      const autoPlay = p.autoPlay === undefined ? true : Boolean(p.autoPlay);
      return {
        valid: true,
        normalized: { query, url, mediaType, preferredSource, preferredBrowser, autoPlay },
      };
    },
    execute: async (p, ctx) => {
      const res = await playMediaTrack({
        query: String(p.query || ''),
        url: String(p.url || '') || undefined,
        mediaType: p.mediaType === 'video' ? 'video' : 'audio',
        preferredSource:
          (p.preferredSource as 'auto' | 'local' | 'youtube' | 'spotify') || 'auto',
        preferredBrowser: String(p.preferredBrowser || ''),
        autoPlay: p.autoPlay !== false,
        approvedFolders: ctx.approvedFolders,
      });

      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'Play media failed',
          bengaliResponse: res.errorBangla || 'গান বা ভিডিওটি চালানো যায়নি।',
          emotion: 'sad',
          error: res.errorBangla,
        };
      }

      if (res.source === 'local') {
        return {
          ok: true,
          resultSummary: `Playing local file ${res.filename}`,
          bengaliResponse: `তোমার পিসি থেকে "${res.filename}" গানটা প্লে করছি!`,
          emotion: 'happy',
          data: {
            source: 'local',
            filename: res.filename,
            filePath: res.filePath,
            mediaType: res.mediaType,
          },
        };
      }

      const queryText = String(p.query || '').trim();
      const displayTitle = res.title || queryText;
      const label = res.mediaType === 'video' ? 'ভিডিও' : 'গান';
      const isDirectAutoPlay = Boolean(res.videoId && res.autoPlay);

      return {
        ok: true,
        resultSummary: `Playing ${displayTitle || label} on ${res.siteName}${isDirectAutoPlay ? ` (videoId=${res.videoId})` : ''}`,
        bengaliResponse: res.openedLocally
          ? isDirectAutoPlay
            ? `${res.browserName}-এ YouTube খুলে "${displayTitle}" ${label}টা অটো-প্লে করে দিয়েছি!`
            : `লোকাল ${label} না পেয়ে ${res.browserName}-এ ${res.siteName}-এ ${queryText ? `"${queryText}"` : 'জনপ্রিয় গান'} চালিয়ে দিয়েছি!`
          : isDirectAutoPlay
            ? `YouTube-এ "${displayTitle}" ${label}টা সরাসরি অটো-প্লে করছি! চাইলে নিচের বাটনে ক্লিক করে ব্রাউজারেও দেখতে পারো।`
            : `${res.siteName}-এ ${queryText ? `"${queryText}"` : 'জনপ্রিয় গান'} প্লে করার লিংক তৈরি করেছি—নিচের বাটনে ক্লিক করে চালিয়ে নাও!`,
        emotion: 'happy',
        data: {
          source: res.source,
          siteName: res.siteName,
          title: res.title,
          url: res.url,
          searchUrl: res.searchUrl,
          videoId: res.videoId,
          embedUrl: res.embedUrl,
          autoPlay: res.autoPlay,
          browserName: res.browserName,
          openedLocally: res.openedLocally,
          mediaType: res.mediaType,
        },
      };
    },
  },
  {
    name: 'SYSTEM_POWER',
    intent: 'SYSTEM_POWER',
    description: 'Lock screen, sleep, restart, or shut down Windows with mandatory confirmation',
    riskLevel: 'high',
    confirmPromptBangla: (p) =>
      `গুরুত্বপূর্ণ: কম্পিউটার "${p.action}" করার আগে তোমার চূড়ান্ত অনুমতি প্রয়োজন। নিশ্চিত করছো কি?`,
    validate: (p) => {
      const action = String(p.action || '').toLowerCase();
      if (!['lock', 'sleep', 'restart', 'shutdown'].includes(action)) {
        return { valid: false, normalized: {}, errorBangla: 'পাওয়ার কমান্ডটি সঠিক নয়।' };
      }
      return { valid: true, normalized: { action } };
    },
    execute: async (p) => {
      const res = await executeSystemPowerAction(
        p.action as 'lock' | 'sleep' | 'restart' | 'shutdown'
      );
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: 'System power failed',
          bengaliResponse: res.error || 'পাওয়ার কমান্ডটি সম্পন্ন করা যায়নি।',
          emotion: 'sad',
          error: res.error,
        };
      }
      return {
        ok: true,
        resultSummary: `System power ${p.action}`,
        bengaliResponse: `ঠিক আছে, সিস্টেম ${p.action} শুরু করেছি।`,
        emotion: 'caring',
      };
    },
  },
  {
    name: 'MEDIA_KEY',
    intent: 'MEDIA_KEY',
    description: 'Send Windows hardware media playback key (play_pause, next, prev)',
    riskLevel: 'low',
    validate: (p) => {
      const action = String(p.action || 'play_pause').toLowerCase();
      if (!['play_pause', 'next', 'prev'].includes(action)) {
        return { valid: false, normalized: {}, errorBangla: 'মিডিয়া অ্যাকশনটি সঠিক নয়।' };
      }
      return { valid: true, normalized: { action } };
    },
    execute: async (p) => {
      const action = p.action as 'play_pause' | 'next' | 'prev';
      const res = await sendWindowsMediaKey(action);
      if (!res.ok) {
        return {
          ok: false,
          resultSummary: `Media key ${action} unavailable`,
          bengaliResponse: res.error || 'মিডিয়া কন্ট্রোল কাজ করেনি।',
          emotion: 'sad',
          error: res.error,
        };
      }
      const msg =
        action === 'play_pause'
          ? 'মিডিয়া Play/Pause টগল করেছি।'
          : action === 'next'
            ? 'পরের ট্র্যাকে চলে গেছি।'
            : 'আগের ট্র্যাকে ফিরে গেছি।';
      return {
        ok: true,
        resultSummary: `Media key ${action}`,
        bengaliResponse: msg,
        emotion: 'happy',
      };
    },
  },
];

const TOOL_MAP = new Map<string, PcToolDefinition>(TOOLS.map((t) => [t.name, t]));

export function listRegisteredPcTools(): PcToolSummary[] {
  return TOOLS.map((t) => ({
    name: t.name,
    intent: t.intent,
    description: t.description,
    riskLevel: t.riskLevel,
  }));
}

export function getRegisteredPcTool(name: string): PcToolDefinition | undefined {
  return TOOL_MAP.get(name);
}

export async function runPcToolWithSecurity(params: {
  toolName: string;
  rawParams: Record<string, unknown>;
  source: 'voice' | 'chat' | 'ui';
  skipConfirmation?: boolean;
  usedAiRouter?: boolean;
  isFallbackAttempt?: boolean;
  disableAutoFallback?: boolean;
}): Promise<PcControlCommandResponse> {
  const startedAt = Date.now();
  if (isEmergencyStopped()) {
    const msg = 'জরুরি স্টপ চালু আছে। আগে রিজিউম করো তারপর নতুন কমান্ড দাও।';
    recordPcAction({
      toolName: params.toolName,
      intent: params.toolName,
      riskLevel: 'high',
      parameters: params.rawParams,
      status: 'aborted',
      errorMessage: 'Emergency stop active',
      bengaliResponse: msg,
      source: params.source,
    });
    return {
      ok: false,
      status: 'aborted',
      toolName: params.toolName,
      intent: params.toolName,
      riskLevel: 'high',
      emotion: 'sad',
      bengaliResponse: msg,
      error: 'Emergency stop active',
      durationMs: Date.now() - startedAt,
      recovery: classifyPcToolError({
        toolName: params.toolName,
        params: params.rawParams,
        status: 'aborted',
        errorMessage: 'Emergency stop active',
        bengaliResponse: msg,
      }),
    };
  }

  const tool = TOOL_MAP.get(params.toolName);
  if (!tool) {
    const msg = 'দুঃখিত, এই কমান্ডটি অনুমোদিত টুল তালিকায় নেই।';
    return {
      ok: false,
      status: 'failed',
      intent: params.toolName,
      riskLevel: 'low',
      emotion: 'thinking',
      bengaliResponse: msg,
      error: `Unknown tool: ${params.toolName}`,
      durationMs: Date.now() - startedAt,
      recovery: classifyPcToolError({
        toolName: params.toolName,
        params: params.rawParams,
        errorMessage: `Unknown tool: ${params.toolName}`,
        bengaliResponse: msg,
      }),
    };
  }

  const validation = tool.validate(params.rawParams || {});
  if (!validation.valid) {
    const msg = validation.errorBangla || 'আর একটু পরিষ্কার করে বলবে কি?';
    return {
      ok: false,
      status: 'clarification',
      toolName: tool.name,
      intent: tool.intent,
      riskLevel: tool.riskLevel,
      emotion: 'thinking',
      needsClarification: true,
      bengaliResponse: msg,
      durationMs: Date.now() - startedAt,
      recovery: classifyPcToolError({
        toolName: tool.name,
        params: params.rawParams || {},
        status: 'clarification',
        bengaliResponse: msg,
      }),
    };
  }

  const settings = getSettings();
  if (settings.pc_control?.enabled === false) {
    const msg = 'PC Control বর্তমানে বন্ধ করা আছে। সেটিংস থেকে চালু করে নাও।';
    return {
      ok: false,
      status: 'aborted',
      toolName: tool.name,
      intent: tool.intent,
      riskLevel: tool.riskLevel,
      emotion: 'caring',
      bengaliResponse: msg,
      durationMs: Date.now() - startedAt,
      recovery: classifyPcToolError({
        toolName: tool.name,
        params: validation.normalized,
        status: 'aborted',
        bengaliResponse: msg,
        errorMessage: 'PC Control disabled',
      }),
    };
  }

  const ctx: PcToolContext = {
    approvedFolders: settings.approved_folders || [],
    allowScreenVisionUpload: Boolean(settings.pc_control?.allowScreenVisionUpload),
    source: params.source,
    signal: getAutomationAbortSignal(),
  };

  let effectiveParams = { ...validation.normalized };

  const permissionPolicy = resolvePcToolPermission(
    tool.name,
    tool.riskLevel,
    settings.pc_control?.permissions
  );

  // Enforce explicit DENY policy from Settings → Permissions
  if (permissionPolicy.mode === 'deny') {
    const msg = `"${tool.name}" কাজের অনুমতি বর্তমানে বন্ধ (Deny) করা আছে। সেটিংস → Permissions ট্যাব থেকে যখন ইচ্ছা চালু করতে পারবে।`;
    recordPcAction({
      toolName: tool.name,
      intent: tool.intent,
      riskLevel: tool.riskLevel,
      parameters: effectiveParams,
      status: 'aborted',
      confirmationState: 'denied',
      bengaliResponse: msg,
      errorMessage: 'Blocked by Permissions policy (deny)',
      source: params.source,
    });
    return {
      ok: false,
      status: 'aborted',
      toolName: tool.name,
      intent: tool.intent,
      riskLevel: tool.riskLevel,
      emotion: 'caring',
      bengaliResponse: msg,
      error: 'Permission denied in Settings → Permissions',
      durationMs: Date.now() - startedAt,
    };
  }

  // Enforce ASK policy from Settings → Permissions (default: medium/high risk require confirmation)
  if (permissionPolicy.mode === 'ask' && !params.skipConfirmation) {
    let promptBangla =
      tool.confirmPromptBangla?.(effectiveParams) ??
      'এই কাজটা করার আগে তোমার অনুমতি লাগবে। করবো কি?';
    let previewData: Record<string, unknown> | undefined;

    if (tool.prepareConfirmation) {
      const prep = await tool.prepareConfirmation(effectiveParams, ctx);
      if (!prep.ok) {
        return {
          ok: false,
          status: 'failed',
          toolName: tool.name,
          intent: tool.intent,
          riskLevel: tool.riskLevel,
          emotion: 'sad',
          bengaliResponse: prep.errorBangla || 'কাজটি যাচাই করা যায়নি।',
          error: prep.errorBangla,
        };
      }
      if (prep.promptBangla) promptBangla = prep.promptBangla;
      previewData = prep.previewData;
      if (prep.updatedParameters) {
        effectiveParams = { ...effectiveParams, ...prep.updatedParameters };
      }
    }

    const logged = recordPcAction({
      toolName: tool.name,
      intent: tool.intent,
      riskLevel: tool.riskLevel,
      parameters: effectiveParams,
      status: 'pending_confirmation',
      confirmationState: 'pending',
      bengaliResponse: promptBangla,
      source: params.source,
    });

    const pending = storePendingConfirmation({
      actionId: logged.id,
      toolName: tool.name,
      intent: tool.intent,
      riskLevel: tool.riskLevel,
      parameters: effectiveParams,
      confirmPromptBangla: promptBangla,
      source: params.source,
    });

    return {
      ok: true,
      status: 'pending_confirmation',
      actionId: logged.id,
      toolName: tool.name,
      intent: tool.intent,
      riskLevel: tool.riskLevel,
      emotion: 'surprised',
      requiresConfirmation: true,
      confirmationId: pending.id,
      confirmPromptBangla: promptBangla,
      bengaliResponse: promptBangla,
      usedAiRouter: params.usedAiRouter,
      data: previewData,
    };
  }

  const timeoutMs = getToolTimeoutMs(tool.name);
  const allowRetry = isRetryableReadOnlyTool(tool.name);
  const maxAttempts = allowRetry ? 2 : 1;
  let attempts = 0;

  let outcome: Awaited<ReturnType<typeof tool.execute>> | null = null;
  let lastErrText = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    attempts = attempt;
    try {
      const candidate = await runWithTimeout(
        () => tool.execute(effectiveParams, ctx),
        timeoutMs,
        ctx.signal
      );
      outcome = candidate;
      if (candidate.ok) break;

      const candidateErr = `${candidate.error || ''} ${candidate.bengaliResponse || ''}`;
      if (attempt < maxAttempts && !isEmergencyStopped() && isTransientErrorText(candidateErr)) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        continue;
      }
      break;
    } catch (err) {
      const isTimeout = err instanceof ToolTimeoutError;
      lastErrText = isTimeout
        ? `Tool "${tool.name}" timed out after ${Math.round(timeoutMs / 1000)}s`
        : err instanceof Error
          ? err.message
          : 'Execution failed.';

      if (
        attempt < maxAttempts &&
        !isEmergencyStopped() &&
        (isTimeout || isTransientErrorText(lastErrText))
      ) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        continue;
      }

      const failMsg = isTimeout
        ? `"${tool.name}" কমান্ডটি সময়সীমার (${Math.round(timeoutMs / 1000)}s) মধ্যে সাড়া দেয়নি।`
        : 'ওহ! কাজটা করতে একটু সমস্যা হয়েছে।';
      const logged = recordPcAction({
        toolName: tool.name,
        intent: tool.intent,
        riskLevel: tool.riskLevel,
        parameters: effectiveParams,
        status: 'failed',
        errorMessage: lastErrText,
        bengaliResponse: failMsg,
        source: params.source,
      });
      const recovery = classifyPcToolError({
        toolName: tool.name,
        params: effectiveParams,
        errorMessage: lastErrText,
        bengaliResponse: failMsg,
      });

      if (!params.disableAutoFallback && !params.isFallbackAttempt && !isEmergencyStopped()) {
        const autoFallback = findSafeAutoFallback({
          toolName: tool.name,
          params: effectiveParams,
          errorCode: recovery.code,
        });
        if (autoFallback) {
          const fallbackRes = await runPcToolWithSecurity({
            toolName: autoFallback.fallbackToolName,
            rawParams: autoFallback.parameters,
            source: params.source,
            usedAiRouter: params.usedAiRouter,
            isFallbackAttempt: true,
          });
          if (fallbackRes.ok) {
            return {
              ...fallbackRes,
              fallbackUsed: true,
              fallbackFromTool: tool.name,
              attempts,
              durationMs: Date.now() - startedAt,
              bengaliResponse: autoFallback.reasonBangla,
            };
          }
        }
      }

      return {
        ok: false,
        status: 'failed',
        actionId: logged.id,
        toolName: tool.name,
        intent: tool.intent,
        riskLevel: tool.riskLevel,
        emotion: 'sad',
        bengaliResponse: failMsg,
        error: lastErrText,
        attempts,
        durationMs: Date.now() - startedAt,
        recovery,
      };
    }
  }

  if (!outcome) {
    const failMsg = 'ওহ! কাজটা করতে একটু সমস্যা হয়েছে।';
    return {
      ok: false,
      status: 'failed',
      toolName: tool.name,
      intent: tool.intent,
      riskLevel: tool.riskLevel,
      emotion: 'sad',
      bengaliResponse: failMsg,
      error: lastErrText || 'Execution failed.',
      attempts,
      durationMs: Date.now() - startedAt,
      recovery: classifyPcToolError({
        toolName: tool.name,
        params: effectiveParams,
        errorMessage: lastErrText || 'Execution failed.',
        bengaliResponse: failMsg,
      }),
    };
  }

  const logged = recordPcAction({
    toolName: tool.name,
    intent: tool.intent,
    riskLevel: tool.riskLevel,
    parameters: effectiveParams,
    status: outcome.ok ? 'executed' : 'failed',
    confirmationState: params.skipConfirmation ? 'approved' : 'none',
    resultSummary: outcome.resultSummary,
    errorMessage: outcome.error || '',
    bengaliResponse: outcome.bengaliResponse,
    source: params.source,
  });

  if (!outcome.ok) {
    const recovery = classifyPcToolError({
      toolName: tool.name,
      params: effectiveParams,
      errorMessage: outcome.error || outcome.resultSummary,
      bengaliResponse: outcome.bengaliResponse,
    });

    // Safe, strictly low-risk automatic fallback routing (e.g., missing desktop app -> official web app)
    if (!params.disableAutoFallback && !params.isFallbackAttempt && !isEmergencyStopped()) {
      const autoFallback = findSafeAutoFallback({
        toolName: tool.name,
        params: effectiveParams,
        errorCode: recovery.code,
      });
      if (autoFallback) {
        const fallbackRes = await runPcToolWithSecurity({
          toolName: autoFallback.fallbackToolName,
          rawParams: autoFallback.parameters,
          source: params.source,
          usedAiRouter: params.usedAiRouter,
          isFallbackAttempt: true,
        });
        if (fallbackRes.ok) {
          return {
            ...fallbackRes,
            fallbackUsed: true,
            fallbackFromTool: tool.name,
            attempts,
            durationMs: Date.now() - startedAt,
            bengaliResponse: autoFallback.reasonBangla,
          };
        }
      }
    }

    return {
      ok: false,
      status: 'failed',
      actionId: logged.id,
      toolName: tool.name,
      intent: tool.intent,
      riskLevel: tool.riskLevel,
      emotion: outcome.emotion,
      bengaliResponse: outcome.bengaliResponse,
      usedAiRouter: params.usedAiRouter,
      data: outcome.data,
      error: outcome.error,
      attempts,
      durationMs: Date.now() - startedAt,
      recovery,
    };
  }

  return {
    ok: true,
    status: 'executed',
    actionId: logged.id,
    toolName: tool.name,
    intent: tool.intent,
    riskLevel: tool.riskLevel,
    emotion: outcome.emotion,
    bengaliResponse: outcome.bengaliResponse,
    usedAiRouter: params.usedAiRouter,
    data: outcome.data,
    attempts,
    durationMs: Date.now() - startedAt,
  };
}

export async function resolvePendingPcConfirmation(params: {
  confirmationId: string;
  approved: boolean;
}): Promise<PcControlCommandResponse> {
  const startedAt = Date.now();
  const pending = consumePendingConfirmation(params.confirmationId);
  if (!pending) {
    const msg = 'এই অনুমতির অনুরোধটির মেয়াদ শেষ হয়ে গেছে বা পাওয়া যায়নি।';
    return {
      ok: false,
      status: 'failed',
      intent: 'CONFIRM_ACTION',
      riskLevel: 'medium',
      emotion: 'thinking',
      bengaliResponse: msg,
      error: 'Confirmation token expired or not found.',
      durationMs: Date.now() - startedAt,
      recovery: classifyPcToolError({
        toolName: 'CONFIRM_ACTION',
        params: {},
        errorMessage: 'Confirmation token expired or not found.',
        bengaliResponse: msg,
      }),
    };
  }

  if (!params.approved) {
    const msg = 'ঠিক আছে, কাজটা বাতিল করে দিয়েছি।';
    updatePcAction(pending.actionId, {
      status: 'rejected',
      confirmationState: 'denied',
      resultSummary: 'Rejected by user',
      bengaliResponse: msg,
    });
    return {
      ok: true,
      status: 'rejected',
      actionId: pending.actionId,
      toolName: pending.toolName,
      intent: pending.intent,
      riskLevel: pending.riskLevel,
      emotion: 'caring',
      bengaliResponse: msg,
    };
  }

  if (isEmergencyStopped()) {
    updatePcAction(pending.actionId, {
      status: 'aborted',
      confirmationState: 'denied',
      errorMessage: 'Emergency stop active',
      bengaliResponse: 'জরুরি স্টপ চালু থাকায় কাজটি চালানো হয়নি।',
    });
    return {
      ok: false,
      status: 'aborted',
      actionId: pending.actionId,
      toolName: pending.toolName,
      intent: pending.intent,
      riskLevel: pending.riskLevel,
      emotion: 'sad',
      bengaliResponse: 'জরুরি স্টপ চালু থাকায় কাজটি চালানো হয়নি।',
    };
  }

  const tool = TOOL_MAP.get(pending.toolName);
  if (!tool) {
    return {
      ok: false,
      status: 'failed',
      intent: pending.intent,
      riskLevel: pending.riskLevel,
      emotion: 'sad',
      bengaliResponse: 'টুলটি পাওয়া যায়নি।',
    };
  }

  const settings = getSettings();
  const ctx: PcToolContext = {
    approvedFolders: settings.approved_folders || [],
    allowScreenVisionUpload: Boolean(settings.pc_control?.allowScreenVisionUpload),
    source: pending.source,
    signal: getAutomationAbortSignal(),
  };

  const timeoutMs = getToolTimeoutMs(tool.name);
  try {
    const outcome = await runWithTimeout(
      () => tool.execute(pending.parameters, ctx),
      timeoutMs,
      ctx.signal
    );
    updatePcAction(pending.actionId, {
      status: outcome.ok ? 'confirmed' : 'failed',
      confirmationState: 'approved',
      resultSummary: outcome.resultSummary,
      errorMessage: outcome.error || '',
      bengaliResponse: outcome.bengaliResponse,
    });
    return {
      ok: outcome.ok,
      status: outcome.ok ? 'confirmed' : 'failed',
      actionId: pending.actionId,
      toolName: tool.name,
      intent: tool.intent,
      riskLevel: tool.riskLevel,
      emotion: outcome.emotion,
      bengaliResponse: outcome.bengaliResponse,
      data: outcome.data,
      error: outcome.error,
      attempts: 1,
      durationMs: Date.now() - startedAt,
      recovery: outcome.ok
        ? undefined
        : classifyPcToolError({
            toolName: tool.name,
            params: pending.parameters,
            errorMessage: outcome.error || outcome.resultSummary,
            bengaliResponse: outcome.bengaliResponse,
          }),
    };
  } catch (err) {
    const isTimeout = err instanceof ToolTimeoutError;
    const errText = isTimeout
      ? `Tool "${tool.name}" timed out after ${Math.round(timeoutMs / 1000)}s`
      : err instanceof Error
        ? err.message
        : 'Execution error';
    const failMsg = isTimeout
      ? `"${tool.name}" কমান্ডটি সময়সীমার (${Math.round(timeoutMs / 1000)}s) মধ্যে সাড়া দেয়নি।`
      : 'ওহ! কাজটা করতে একটু সমস্যা হয়েছে।';
    updatePcAction(pending.actionId, {
      status: 'failed',
      confirmationState: 'approved',
      errorMessage: errText,
      bengaliResponse: failMsg,
    });
    return {
      ok: false,
      status: 'failed',
      actionId: pending.actionId,
      toolName: tool.name,
      intent: tool.intent,
      riskLevel: tool.riskLevel,
      emotion: 'sad',
      bengaliResponse: failMsg,
      error: errText,
      attempts: 1,
      durationMs: Date.now() - startedAt,
      recovery: classifyPcToolError({
        toolName: tool.name,
        params: pending.parameters,
        errorMessage: errText,
        bengaliResponse: failMsg,
      }),
    };
  }
}
