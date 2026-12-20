import path from 'node:path';
import type {
  PcErrorCode,
  PcErrorRecoveryInfo,
  PcRecoveryOption,
} from '../../types/kitsu.ts';

/**
 * Known desktop apps with safe canonical web fallbacks when the native app isn't installed.
 * Only HTTPS official origins are allowlisted here.
 */
const APP_WEB_FALLBACKS: Array<{
  pattern: RegExp;
  siteName: string;
  urlOrSite: string;
}> = [
  { pattern: /\bspotify\b/i, siteName: 'Spotify Web', urlOrSite: 'https://open.spotify.com' },
  { pattern: /\bwhatsapp\b/i, siteName: 'WhatsApp Web', urlOrSite: 'https://web.whatsapp.com' },
  { pattern: /\btelegram\b/i, siteName: 'Telegram Web', urlOrSite: 'https://web.telegram.org' },
  { pattern: /\bdiscord\b/i, siteName: 'Discord Web', urlOrSite: 'https://discord.com/app' },
  { pattern: /\bnotion\b/i, siteName: 'Notion Web', urlOrSite: 'https://www.notion.so' },
  { pattern: /\bfigma\b/i, siteName: 'Figma Web', urlOrSite: 'https://www.figma.com' },
  { pattern: /\bcanva\b/i, siteName: 'Canva Web', urlOrSite: 'https://www.canva.com' },
  { pattern: /\byoutube\b/i, siteName: 'YouTube', urlOrSite: 'https://www.youtube.com' },
  { pattern: /\bgmail\b/i, siteName: 'Gmail', urlOrSite: 'https://mail.google.com' },
  { pattern: /\bgithub\b/i, siteName: 'GitHub', urlOrSite: 'https://github.com' },
  { pattern: /\bfacebook\b|\bfb\b/i, siteName: 'Facebook', urlOrSite: 'https://www.facebook.com' },
  { pattern: /\bmessenger\b/i, siteName: 'Messenger', urlOrSite: 'https://www.messenger.com' },
  { pattern: /\bchatgpt\b/i, siteName: 'ChatGPT', urlOrSite: 'https://chatgpt.com' },
  { pattern: /\bslack\b/i, siteName: 'Slack Web', urlOrSite: 'https://app.slack.com' },
  { pattern: /\bnetflix\b/i, siteName: 'Netflix', urlOrSite: 'https://www.netflix.com' },
  { pattern: /\breddit\b/i, siteName: 'Reddit', urlOrSite: 'https://www.reddit.com' },
  { pattern: /\blinkedin\b/i, siteName: 'LinkedIn', urlOrSite: 'https://www.linkedin.com' },
  { pattern: /\bgoogle\s*docs?\b/i, siteName: 'Google Docs', urlOrSite: 'https://docs.google.com' },
  { pattern: /\bgoogle\s*drive\b/i, siteName: 'Google Drive', urlOrSite: 'https://drive.google.com' },
  { pattern: /\bvs\s*code\b|\bvscode\b/i, siteName: 'VS Code Web', urlOrSite: 'https://vscode.dev' },
  { pattern: /\btrello\b/i, siteName: 'Trello', urlOrSite: 'https://trello.com' },
  { pattern: /\bzoom\b/i, siteName: 'Zoom Web', urlOrSite: 'https://zoom.us/join' },
  { pattern: /\bmeet\b/i, siteName: 'Google Meet', urlOrSite: 'https://meet.google.com' },
  { pattern: /\btwitter\b|\bx\.com\b/i, siteName: 'X', urlOrSite: 'https://x.com' },
  { pattern: /\binstagram\b/i, siteName: 'Instagram', urlOrSite: 'https://www.instagram.com' },
];

/**
 * Strictly read-only, idempotent tools eligible for automatic 1-shot retry on transient failure.
 */
const RETRYABLE_READ_ONLY_TOOLS = new Set<string>([
  'GET_RAM_USAGE',
  'GET_CPU_USAGE',
  'GET_DISK_USAGE',
  'GET_BATTERY_STATUS',
  'GET_NETWORK_STATUS',
  'GET_SYSTEM_TIME',
  'GET_SYSTEM_OVERVIEW',
  'LIST_RUNNING_APPS',
  'LIST_PROCESSES',
  'SEARCH_APPS',
  'SEARCH_FILES',
  'LIST_MEDIA_FILES',
  'FILE_METADATA',
  'AUDIT_FOLDER_STORAGE',
  'GET_ACTIVE_WINDOW',
]);

export function isRetryableReadOnlyTool(toolName: string): boolean {
  return RETRYABLE_READ_ONLY_TOOLS.has(toolName.toUpperCase());
}

export function getToolTimeoutMs(toolName: string): number {
  const upper = toolName.toUpperCase();
  if (
    upper === 'GET_RAM_USAGE' ||
    upper === 'GET_DISK_USAGE' ||
    upper === 'GET_NETWORK_STATUS' ||
    upper === 'GET_SYSTEM_TIME'
  ) {
    return 5_000;
  }
  if (
    upper === 'ORGANIZE_FOLDER' ||
    upper === 'AUDIT_FOLDER_STORAGE' ||
    upper === 'SCAN_VAULT' ||
    upper === 'DOWNLOAD_MEDIA' ||
    upper === 'ANALYZE_SCREEN' ||
    upper === 'OCR_SCREEN' ||
    upper === 'SMART_CONTEXT_TYPE'
  ) {
    return 25_000;
  }
  return 12_000;
}

export function isTransientErrorText(rawText: string): boolean {
  return /(?:ETIMEDOUT|ECONNRESET|EAI_AGAIN|EBUSY|timed?\s*out|temporarily\s*unavailable|socket\s*hang\s*up|try\s*again)/i.test(
    rawText
  );
}

export class ToolTimeoutError extends Error {
  public readonly timeoutMs: number;
  constructor(toolName: string, timeoutMs: number) {
    super(`Tool "${toolName}" timed out after ${Math.round(timeoutMs / 1000)}s`);
    this.name = 'ToolTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

export async function runWithTimeout<T>(
  work: () => Promise<T>,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<T> {
  if (externalSignal?.aborted) {
    throw new Error('Action aborted by Emergency Stop.');
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  let onAbort: (() => void) | null = null;

  try {
    return await new Promise<T>((resolve, reject) => {
      let settled = false;
      const done = (fn: () => void) => {
        if (settled) return;
        settled = true;
        fn();
      };

      timer = setTimeout(() => {
        done(() => reject(new ToolTimeoutError('PC_TOOL', timeoutMs)));
      }, timeoutMs);

      if (externalSignal) {
        onAbort = () => {
          done(() => reject(new Error('Action aborted by Emergency Stop.')));
        };
        externalSignal.addEventListener('abort', onAbort, { once: true });
      }

      Promise.resolve()
        .then(work)
        .then((val) => done(() => resolve(val)))
        .catch((err) => done(() => reject(err)));
    });
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal && onAbort) {
      externalSignal.removeEventListener('abort', onAbort);
    }
  }
}

export function findWebFallbackForApp(
  appName: string
): { siteName: string; urlOrSite: string } | null {
  const cleaned = String(appName || '').trim();
  if (!cleaned) return null;
  for (const entry of APP_WEB_FALLBACKS) {
    if (entry.pattern.test(cleaned)) {
      return { siteName: entry.siteName, urlOrSite: entry.urlOrSite };
    }
  }
  return null;
}

export interface SafeAutoFallbackPlan {
  fallbackToolName: string;
  parameters: Record<string, unknown>;
  reasonBangla: string;
  label: string;
}

/**
 * Returns a strictly LOW-RISK, non-destructive automatic fallback plan when appropriate.
 * Never auto-falls back medium/high risk mutations or security blocks.
 */
export function findSafeAutoFallback(input: {
  toolName: string;
  params: Record<string, unknown>;
  errorCode: PcErrorCode;
}): SafeAutoFallbackPlan | null {
  if (
    input.toolName === 'OPEN_APPLICATION' &&
    input.errorCode === 'APP_NOT_FOUND'
  ) {
    const appName = String(input.params.application || input.params.app || '').trim();
    const web = findWebFallbackForApp(appName);
    if (web) {
      return {
        fallbackToolName: 'OPEN_WEBSITE',
        parameters: { urlOrSite: web.urlOrSite },
        reasonBangla: `"${appName}" ডেস্কটপ অ্যাপটি ইনস্টল না থাকায় ব্রাউজারে ${web.siteName} খুলে দিয়েছি।`,
        label: `Open ${web.siteName}`,
      };
    }
  }
  return null;
}

function extractFileKeyword(rawPath: unknown): string {
  const text = String(rawPath || '').trim();
  if (!text) return '';
  const base = path.basename(text);
  const ext = path.extname(base);
  const stem = ext ? base.slice(0, -ext.length) : base;
  return stem.trim().slice(0, 60);
}

export function detectPcErrorCode(input: {
  toolName?: string;
  errorMessage?: string;
  bengaliResponse?: string;
  status?: string;
}): PcErrorCode {
  const combined = `${input.errorMessage || ''} ${input.bengaliResponse || ''}`.toLowerCase();
  const tool = String(input.toolName || '').toUpperCase();

  if (input.status === 'aborted' && /emergency\s*stop|জরুরি\s*স্টপ/i.test(combined)) {
    return 'EMERGENCY_STOPPED';
  }
  if (/pc\s*control.*disabled|বন্ধ\s*করা\s*আছে/i.test(combined)) {
    return 'PC_CONTROL_DISABLED';
  }
  if (/confirmation\s*token\s*expired|মেয়াদ\s*শেষ|not\s*found.*confirmation/i.test(combined)) {
    return 'CONFIRMATION_EXPIRED';
  }
  if (/unknown\s*tool|অনুমোদিত\s*টুল\s*তালিকায়\s*নেই/i.test(combined)) {
    return 'TOOL_UNKNOWN';
  }
  if (/sensitive\s*path|সংবেদনশীল/i.test(combined)) {
    return 'SENSITIVE_PATH_BLOCKED';
  }
  if (
    /outside\s*allowed|allowed\s*roots|approved\s*folder|অনুমোদিত\s*ফোল্ডারের\s*বাইরে|অনুমোদিত\s*সীমানার\s*বাইরে/i.test(
      combined
    )
  ) {
    return 'PATH_OUTSIDE_ALLOWED_ROOTS';
  }
  if (
    /timed?\s*out|etimedout|abort(?:ed|error)|সময়\s*শেষ/i.test(combined) &&
    !/emergency\s*stop/i.test(combined)
  ) {
    return 'TIMEOUT';
  }
  if (
    /ebusy|sharing\s*violation|being\s*used\s*by\s*another|locked|অন্য\s*প্রোগ্রামে\s*খোলা|ব্যবহারে\s*আছে/i.test(
      combined
    )
  ) {
    return 'FILE_LOCKED';
  }
  if (
    /eacces|eperm|access\s*(?:is\s*)?denied|permission\s*denied|অনুমতি\s*নেই|প্রবেশাধিকার/i.test(
      combined
    )
  ) {
    return 'PERMISSION_DENIED';
  }
  if (/eexist|already\s*exists|ইতিমধ্যে\s*আছে/i.test(combined)) {
    return 'ALREADY_EXISTS';
  }
  if (
    tool === 'OPEN_APPLICATION' ||
    tool === 'CLOSE_APPLICATION'
  ) {
    if (
      /not\s*(?:found|installed)|could\s*not\s*find|no\s*matching|খুঁজে\s*পাইনি|পাওয়া\s*যায়নি|ইনস্টল/i.test(
        combined
      )
    ) {
      return 'APP_NOT_FOUND';
    }
  }
  if (tool === 'MANAGE_WINDOW' && /window|উইন্ডো|not\s*found|পাওয়া\s*যায়নি/i.test(combined)) {
    return 'WINDOW_NOT_FOUND';
  }
  if (tool === 'VOLUME_CONTROL') {
    return 'VOLUME_UNAVAILABLE';
  }
  if (
    /enoent|no\s*such\s*file|cannot\s*find\s*the\s*(?:file|path)|পাওয়া\s*যায়নি|খুঁজে\s*পাওয়া\s*যায়নি/i.test(
      combined
    )
  ) {
    return 'FILE_NOT_FOUND';
  }
  if (
    /enotfound|econnrefused|econnreset|fetch\s*failed|network|offline|ইন্টারনেট/i.test(combined)
  ) {
    return 'NETWORK_OFFLINE';
  }
  if (/only\s*supported\s*on\s*windows|windows\s*only|not\s*supported\s*on\s*(?:linux|darwin)/i.test(combined)) {
    return 'PLATFORM_UNSUPPORTED';
  }
  if (tool === 'PLAY_MEDIA' || tool === 'DOWNLOAD_MEDIA') {
    return 'MEDIA_PLAYBACK_FAILED';
  }
  if (input.status === 'clarification' || /সঠিক\s*নয়|বুঝতে\s*পারিনি|required/i.test(combined)) {
    return 'VALIDATION_ERROR';
  }
  return 'UNKNOWN_ERROR';
}

export function classifyPcToolError(input: {
  toolName: string;
  params: Record<string, unknown>;
  errorMessage?: string;
  bengaliResponse?: string;
  status?: string;
}): PcErrorRecoveryInfo {
  const code = detectPcErrorCode(input);
  const p = input.params || {};
  const options: PcRecoveryOption[] = [];

  const addRetry = (label = 'আবার চেষ্টা করো', description = 'একই কমান্ড পুনরায় চালাও।') => {
    if (!input.toolName) return;
    options.push({
      id: 'retry',
      label,
      description,
      kind: 'retry_tool',
      toolName: input.toolName,
      parameters: { ...p },
    });
  };

  switch (code) {
    case 'EMERGENCY_STOPPED':
      return {
        code,
        labelBangla: 'Emergency Stop চালু',
        diagnosisBangla: 'নিরাপত্তার জন্য জরুরি স্টপ চালু থাকায় কাজটি থামানো হয়েছে।',
        suggestedHintBangla: 'আবার কাজ চালাতে PC Control-এ গিয়ে Resume করো।',
        retryable: false,
        options: [
          {
            id: 'open_pc',
            label: 'PC Control খোলো',
            description: 'Emergency Stop রিসেট করতে PC Control প্যানেলে যাও।',
            kind: 'navigate',
            navigatePage: 'tools',
            navigateTab: 'pc_control',
          },
        ],
      };

    case 'PC_CONTROL_DISABLED':
      return {
        code,
        labelBangla: 'PC Control বন্ধ',
        diagnosisBangla: 'সেটিংসে PC Control বন্ধ থাকায় টুলটি চলেনি।',
        suggestedHintBangla: 'Settings থেকে PC Control চালু করে আবার চেষ্টা করো।',
        retryable: false,
        options: [
          {
            id: 'open_settings',
            label: 'Settings খোলো',
            description: 'PC Control চালু করতে সেটিংসে যাও।',
            kind: 'navigate',
            navigatePage: 'settings',
            navigateTab: 'permissions',
          },
        ],
      };

    case 'APP_NOT_FOUND': {
      const appName = String(p.application || p.app || '').trim();
      const web = findWebFallbackForApp(appName);
      if (web) {
        options.push({
          id: 'open_web',
          label: `${web.siteName} খোলো`,
          description: 'ডেস্কটপ অ্যাপ না থাকলে ব্রাউজারে সরাসরি খোলো।',
          kind: 'run_tool',
          toolName: 'OPEN_WEBSITE',
          parameters: { urlOrSite: web.urlOrSite },
        });
      }
      options.push({
        id: 'search_apps',
        label: 'ইনস্টল করা অ্যাপ খুঁজো',
        description: `পিসিতে "${appName || 'app'}" নামে অন্য অ্যাপ আছে কি না দেখো।`,
        kind: 'run_tool',
        toolName: 'SEARCH_APPS',
        parameters: { query: appName },
      });
      options.push({
        id: 'list_running',
        label: 'চলমান অ্যাপ দেখো',
        description: 'বর্তমানে খোলা অ্যাপগুলোর তালিকা দেখো।',
        kind: 'run_tool',
        toolName: 'LIST_RUNNING_APPS',
        parameters: {},
      });
      return {
        code,
        labelBangla: 'অ্যাপ পাওয়া যায়নি',
        diagnosisBangla: `"${appName || 'অ্যাপ'}" এই পিসিতে খুঁজে পাওয়া যায়নি বা চালু নেই।`,
        suggestedHintBangla: web
          ? `চাইলে ব্রাউজারে ${web.siteName} খুলতে পারো অথবা ইনস্টল করা অ্যাপ সার্চ করো।`
          : 'বানান যাচাই করে ইনস্টল করা অ্যাপের তালিকায় খুঁজে দেখো।',
        retryable: false,
        options,
      };
    }

    case 'FILE_LOCKED':
      addRetry('আবার চেষ্টা করো', 'অ্যাপটি বন্ধ করার পর ফাইলটি আবার প্রসেস করো।');
      options.push({
        id: 'list_running',
        label: 'চলমান অ্যাপ দেখো',
        description: 'কোন অ্যাপ ফাইলটি খোলা রেখেছে তা খুঁজে দেখো।',
        kind: 'run_tool',
        toolName: 'LIST_RUNNING_APPS',
        parameters: {},
      });
      return {
        code,
        labelBangla: 'ফাইলটি লক করা আছে',
        diagnosisBangla: 'অন্য কোনো প্রোগ্রামে ফাইলটি খোলা থাকায় পরিবর্তন করা যায়নি।',
        suggestedHintBangla: 'সংশ্লিষ্ট অ্যাপটি বন্ধ করে আবার চেষ্টা করো।',
        retryable: true,
        options,
      };

    case 'FILE_NOT_FOUND': {
      const keyword = extractFileKeyword(p.path || p.sourcePath || p.file || p.folder);
      if (keyword) {
        options.push({
          id: 'search_files',
          label: `"${keyword}" খুঁজো`,
          description: 'অনুমোদিত ফোল্ডারগুলোতে ফাইলটির সঠিক অবস্থান খুঁজে দেখো।',
          kind: 'run_tool',
          toolName: 'SEARCH_FILES',
          parameters: { query: keyword },
        });
      }
      options.push({
        id: 'open_downloads',
        label: 'Downloads খোলো',
        description: 'Downloads ফোল্ডারে ফাইলটি আছে কি না নিজে দেখো।',
        kind: 'run_tool',
        toolName: 'OPEN_FOLDER',
        parameters: { folder: 'Downloads' },
      });
      return {
        code,
        labelBangla: 'ফাইল/ফোল্ডার পাওয়া যায়নি',
        diagnosisBangla: 'নির্ধারিত পাথে ফাইল বা ফোল্ডারটি খুঁজে পাওয়া যায়নি।',
        suggestedHintBangla: 'সম্ভবত ফাইলটি সরানো বা রিনেম হয়েছে—সার্চ করে সঠিক পাথ বের করো।',
        retryable: false,
        options,
      };
    }

    case 'PATH_OUTSIDE_ALLOWED_ROOTS':
    case 'SENSITIVE_PATH_BLOCKED':
      return {
        code,
        labelBangla: code === 'SENSITIVE_PATH_BLOCKED' ? 'সংবেদনশীল ফাইল সুরক্ষিত' : 'অনুমোদিত ফোল্ডারের বাইরে',
        diagnosisBangla:
          code === 'SENSITIVE_PATH_BLOCKED'
            ? 'নিরাপত্তার কারণে সিস্টেম বা কী/ক্রেডেনশিয়াল ফাইলে অ্যাক্সেস ব্লক করা হয়েছে।'
            : 'এই ফোল্ডারটি Kitsu-এর Approved Folders তালিকায় নেই।',
        suggestedHintBangla:
          code === 'SENSITIVE_PATH_BLOCKED'
            ? 'শুধুমাত্র সাধারণ ইউজার ফোল্ডার (Downloads, Documents, Desktop) ব্যবহার করো।'
            : 'Settings -> Approved Folders-এ ফোল্ডারটি যোগ করলে কাজটি করা যাবে।',
        retryable: false,
        options:
          code === 'PATH_OUTSIDE_ALLOWED_ROOTS'
            ? [
                {
                  id: 'open_settings',
                  label: 'Approved Folders সেটিংস',
                  description: 'Settings-এ গিয়ে ফোল্ডারটি অনুমোদন করো।',
                  kind: 'navigate',
                  navigatePage: 'settings',
                  navigateTab: 'permissions',
                },
                {
                  id: 'open_downloads',
                  label: 'Downloads খোলো',
                  description: 'অনুমোদিত Downloads ফোল্ডারে কাজ করো।',
                  kind: 'run_tool',
                  toolName: 'OPEN_FOLDER',
                  parameters: { folder: 'Downloads' },
                },
              ]
            : [],
      };

    case 'PERMISSION_DENIED':
      options.push({
        id: 'open_downloads',
        label: 'Documents খোলো',
        description: 'ফোল্ডারের পারমিশন হাতে যাচাই করতে খোলো।',
        kind: 'run_tool',
        toolName: 'OPEN_FOLDER',
        parameters: { folder: 'Documents' },
      });
      return {
        code,
        labelBangla: 'অ্যাক্সেস পারমিশন নেই',
        diagnosisBangla: 'উইন্ডোজ বা ফোল্ডার পারমিশনের কারণে কাজটি সম্পন্ন করা যায়নি।',
        suggestedHintBangla: 'ফাইলটি Read-Only বা অ্যাডমিন ফোল্ডারে থাকলে হাতে পারমিশন যাচাই করো।',
        retryable: false,
        options,
      };

    case 'WINDOW_NOT_FOUND':
      return {
        code,
        labelBangla: 'উইন্ডো পাওয়া যায়নি',
        diagnosisBangla: 'লক্ষ্য করা অ্যাপের কোনো সক্রিয় উইন্ডো সামনে পাওয়া যায়নি।',
        suggestedHintBangla: 'চলমান অ্যাপগুলোর তালিকা দেখে সঠিক নাম বেছে নাও।',
        retryable: false,
        options: [
          {
            id: 'list_running',
            label: 'চলমান অ্যাপ দেখো',
            description: 'এখন যে উইন্ডোগুলো খোলা আছে সেগুলো দেখো।',
            kind: 'run_tool',
            toolName: 'LIST_RUNNING_APPS',
            parameters: {},
          },
        ],
      };

    case 'TIMEOUT':
      addRetry('আবার চেষ্টা করো', 'কমান্ডটি সময়সীমার মধ্যে শেষ হয়নি—পুনরায় চেষ্টা করো।');
      return {
        code,
        labelBangla: 'সময় শেষ (Timeout)',
        diagnosisBangla: 'টুলটি নির্ধারিত সময়ের মধ্যে সাড়া দেয়নি।',
        suggestedHintBangla: 'সিস্টেম ব্যস্ত থাকলে একটু অপেক্ষা করে আবার চেষ্টা করো।',
        retryable: true,
        options,
      };

    case 'NETWORK_OFFLINE':
      addRetry('আবার চেষ্টা করো', 'কানেকশন ঠিক হলে পুনরায় চালাও।');
      options.push({
        id: 'check_network',
        label: 'নেটওয়ার্ক স্ট্যাটাস চেক',
        description: 'ইন্টারনেট বা Wi-Fi সংযোগ সক্রিয় আছে কি না দেখো।',
        kind: 'run_tool',
        toolName: 'GET_NETWORK_STATUS',
        parameters: {},
      });
      return {
        code,
        labelBangla: 'নেটওয়ার্ক সমস্যা',
        diagnosisBangla: 'ইন্টারনেট সংযোগ বা রিমোট সার্ভারে পৌঁছানো যায়নি।',
        suggestedHintBangla: 'নেটওয়ার্ক চেক করে আবার চেষ্টা করো।',
        retryable: true,
        options,
      };

    case 'VOLUME_UNAVAILABLE':
      addRetry('আবার চেষ্টা করো', 'ভলিউম কন্ট্রোল পুনরায় চেষ্টা করো।');
      options.push({
        id: 'sys_overview',
        label: 'সিস্টেম স্ট্যাটাস দেখো',
        description: 'বর্তমান পিসি অবস্থা যাচাই করো।',
        kind: 'run_tool',
        toolName: 'GET_SYSTEM_OVERVIEW',
        parameters: {},
      });
      return {
        code,
        labelBangla: 'ভলিউম কন্ট্রোল পাওয়া যায়নি',
        diagnosisBangla: 'এই ডিভাইস বা পরিবেশে সিস্টেম অডিও কন্ট্রোল সাড়া দেয়নি।',
        suggestedHintBangla: 'Windows ডেস্কটপ অ্যাপ (.exe) ব্যবহার করে ভলিউম নিয়ন্ত্রণ করো।',
        retryable: true,
        options,
      };

    case 'CONFIRMATION_EXPIRED':
      addRetry('নতুন করে অনুমতি চাও', 'একই কাজ নিরাপদে আবার অনুমোদনের জন্য পাঠাও।');
      return {
        code,
        labelBangla: 'অনুমতির মেয়াদ শেষ',
        diagnosisBangla: '৫ মিনিট পেরিয়ে যাওয়ায় আগের অনুমতির টোকেন বাতিল হয়েছে।',
        suggestedHintBangla: 'কাজটি আবার চালিয়ে নতুন করে অনুমোদন দাও।',
        retryable: true,
        options,
      };

    case 'PLATFORM_UNSUPPORTED':
      return {
        code,
        labelBangla: 'Windows ডেস্কটপ প্রয়োজন',
        diagnosisBangla: 'এই কমান্ডটি শুধুমাত্র Windows ডেস্কটপ (.exe) পরিবেশে সমর্থিত।',
        suggestedHintBangla: 'অন্য ফাইল/সিস্টেম তথ্য বা AI টুলগুলো এখান থেকেই ব্যবহার করতে পারো।',
        retryable: false,
        options: [
          {
            id: 'sys_overview',
            label: 'সিস্টেম স্ট্যাটাস দেখো',
            description: 'উপলব্ধ সিস্টেম তথ্য দেখে নাও।',
            kind: 'run_tool',
            toolName: 'GET_SYSTEM_OVERVIEW',
            parameters: {},
          },
        ],
      };

    case 'ALREADY_EXISTS':
      return {
        code,
        labelBangla: 'ফাইলটি আগে থেকেই আছে',
        diagnosisBangla: 'ডেটা হারানো ঠেকাতে বিদ্যমান ফাইল ওভাররাইট করা হয়নি।',
        suggestedHintBangla: 'অন্য নাম ব্যবহার করো অথবা টার্গেট ফোল্ডারটি চেক করো।',
        retryable: false,
        options: [
          {
            id: 'open_downloads',
            label: 'Downloads খোলো',
            description: 'বিদ্যমান ফাইলটি দেখে নিতে ফোল্ডার খোলো।',
            kind: 'run_tool',
            toolName: 'OPEN_FOLDER',
            parameters: { folder: 'Downloads' },
          },
        ],
      };

    case 'MEDIA_PLAYBACK_FAILED':
      addRetry('আবার চেষ্টা করো', 'মিডিয়া কমান্ডটি পুনরায় চালাও।');
      options.push({
        id: 'list_media',
        label: 'লোকাল মিডিয়া ফাইল দেখো',
        description: 'পিসিতে থাকা অডিও/ভিডিও ফাইলগুলো খুঁজে নাও।',
        kind: 'run_tool',
        toolName: 'LIST_MEDIA_FILES',
        parameters: { mediaType: 'all' },
      });
      return {
        code,
        labelBangla: 'মিডিয়া চালু হয়নি',
        diagnosisBangla: 'চাওয়া গান বা ভিডিওটি চালু করা যায়নি।',
        suggestedHintBangla: 'লোকাল মিডিয়া তালিকা চেক করে অথবা ব্রাউজারে চালিয়ে দেখতে পারো।',
        retryable: true,
        options,
      };

    case 'TOOL_UNKNOWN':
    case 'VALIDATION_ERROR':
      return {
        code,
        labelBangla: code === 'TOOL_UNKNOWN' ? 'অসমর্থিত টুল' : 'ইনপুট সঠিক নয়',
        diagnosisBangla:
          input.bengaliResponse || input.errorMessage || 'কমান্ডটির তথ্য অসম্পূর্ণ বা অসমর্থিত।',
        suggestedHintBangla: 'অ্যাপ বা ফাইলের নাম আরেকটু পরিষ্কার করে লিখে আবার বলো।',
        retryable: false,
        options: [],
      };

    case 'UNKNOWN_ERROR':
    default:
      addRetry('আবার চেষ্টা করো', 'কাজটি আরেকবার চালিয়ে দেখো।');
      return {
        code: 'UNKNOWN_ERROR',
        labelBangla: 'অপ্রত্যাশিত ত্রুটি',
        diagnosisBangla:
          input.bengaliResponse || 'কমান্ডটি চালানোর সময় একটি অপ্রত্যাশিত সমস্যা হয়েছে।',
        suggestedHintBangla: 'চাইলে আবার চেষ্টা করো অথবা সিস্টেম স্ট্যাটাস চেক করে দেখো।',
        retryable: true,
        options: [
          ...options,
          {
            id: 'sys_overview',
            label: 'সিস্টেম স্ট্যাটাস দেখো',
            description: 'পিসির CPU, RAM ও ডিস্ক অবস্থা দেখে নাও।',
            kind: 'run_tool',
            toolName: 'GET_SYSTEM_OVERVIEW',
            parameters: {},
          },
        ],
      };
  }
}
