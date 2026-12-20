import type {
  PcPermissionCategoryId,
  PcPermissionMode,
  PcPermissionsConfig,
  PcRiskLevel,
} from '../../types/kitsu.ts';

export type PermissionPresetId = 'balanced' | 'strict' | 'hands_free';

export interface PcPermissionToolMeta {
  name: string;
  label: string;
  defaultRisk: PcRiskLevel;
  category: PcPermissionCategoryId;
}

export interface PcPermissionCategoryMeta {
  id: PcPermissionCategoryId;
  label: string;
  labelBn: string;
  description: string;
  defaultMode: PcPermissionMode;
  defaultRisk: PcRiskLevel;
  tools: PcPermissionToolMeta[];
}

export const PC_PERMISSION_CATEGORIES: PcPermissionCategoryMeta[] = [
  {
    id: 'apps_windows',
    label: 'Apps & Windows',
    labelBn: 'অ্যাপ ও উইন্ডো কন্ট্রোল',
    description: 'Open/close desktop apps, open websites, switch or arrange windows.',
    defaultMode: 'allow',
    defaultRisk: 'low',
    tools: [
      { name: 'OPEN_APPLICATION', label: 'Open Application', defaultRisk: 'low', category: 'apps_windows' },
      { name: 'OPEN_WEBSITE', label: 'Open Website', defaultRisk: 'low', category: 'apps_windows' },
      { name: 'CLOSE_APPLICATION', label: 'Close Application', defaultRisk: 'medium', category: 'apps_windows' },
      { name: 'LIST_RUNNING_APPS', label: 'List Running Apps', defaultRisk: 'low', category: 'apps_windows' },
      { name: 'SEARCH_APPS', label: 'Search Installed Apps', defaultRisk: 'low', category: 'apps_windows' },
      { name: 'MANAGE_WINDOW', label: 'Manage Window', defaultRisk: 'low', category: 'apps_windows' },
    ],
  },
  {
    id: 'file_read',
    label: 'File Search & Reading',
    labelBn: 'ফাইল খোঁজা ও খোলা',
    description: 'Search, inspect, open files & folders inside approved folders.',
    defaultMode: 'allow',
    defaultRisk: 'low',
    tools: [
      { name: 'SEARCH_FILES', label: 'Search Files', defaultRisk: 'low', category: 'file_read' },
      { name: 'LIST_MEDIA_FILES', label: 'List Media Files', defaultRisk: 'low', category: 'file_read' },
      { name: 'OPEN_FOLDER', label: 'Open Folder', defaultRisk: 'low', category: 'file_read' },
      { name: 'OPEN_FILE', label: 'Open File', defaultRisk: 'low', category: 'file_read' },
      { name: 'FILE_METADATA', label: 'Read File Metadata', defaultRisk: 'low', category: 'file_read' },
      { name: 'AUDIT_FOLDER_STORAGE', label: 'Audit Folder Storage', defaultRisk: 'low', category: 'file_read' },
    ],
  },
  {
    id: 'file_modify',
    label: 'File Changes & Organize',
    labelBn: 'ফাইল পরিবর্তন ও সাজানো',
    description: 'Create folders, rename, copy, move, and organize files.',
    defaultMode: 'ask',
    defaultRisk: 'medium',
    tools: [
      { name: 'CREATE_FOLDER', label: 'Create Folder', defaultRisk: 'low', category: 'file_modify' },
      { name: 'RENAME_ITEM', label: 'Rename File / Folder', defaultRisk: 'medium', category: 'file_modify' },
      { name: 'COPY_FILE', label: 'Copy File', defaultRisk: 'medium', category: 'file_modify' },
      { name: 'MOVE_FILE', label: 'Move File', defaultRisk: 'medium', category: 'file_modify' },
      { name: 'ORGANIZE_FOLDER', label: 'Organize Folder', defaultRisk: 'medium', category: 'file_modify' },
    ],
  },
  {
    id: 'file_delete',
    label: 'File Deletion',
    labelBn: 'ফাইল ডিলিট (রিসাইকেল বিন)',
    description: 'Send files or folders to the Recycle Bin.',
    defaultMode: 'ask',
    defaultRisk: 'high',
    tools: [
      { name: 'DELETE_FILE', label: 'Delete File (Recycle Bin)', defaultRisk: 'high', category: 'file_delete' },
    ],
  },
  {
    id: 'mouse_keyboard',
    label: 'Mouse, Keyboard & Smart Typing',
    labelBn: 'মাউস, কিবোর্ড ও স্মার্ট টাইপিং',
    description: 'Simulate clicks, keyboard shortcuts, and type messages into active apps.',
    defaultMode: 'ask',
    defaultRisk: 'medium',
    tools: [
      { name: 'MOUSE_ACTION', label: 'Mouse Action', defaultRisk: 'medium', category: 'mouse_keyboard' },
      { name: 'KEYBOARD_ACTION', label: 'Keyboard Shortcut / Typing', defaultRisk: 'medium', category: 'mouse_keyboard' },
      { name: 'SMART_CONTEXT_TYPE', label: 'Smart Context Typing', defaultRisk: 'medium', category: 'mouse_keyboard' },
    ],
  },
  {
    id: 'screen_capture',
    label: 'Screen Capture & Local OCR',
    labelBn: 'স্ক্রিনশট, OCR ও ভল্ট',
    description: 'Capture local screenshots, detect active window, run local OCR and vault scan.',
    defaultMode: 'allow',
    defaultRisk: 'low',
    tools: [
      { name: 'TAKE_SCREENSHOT', label: 'Take Screenshot', defaultRisk: 'low', category: 'screen_capture' },
      { name: 'GET_ACTIVE_WINDOW', label: 'Get Active Window', defaultRisk: 'low', category: 'screen_capture' },
      { name: 'EXTRACT_SCREEN_OCR', label: 'Extract Screen OCR', defaultRisk: 'low', category: 'screen_capture' },
      { name: 'SEARCH_VAULT', label: 'Search Screenshot Vault', defaultRisk: 'low', category: 'screen_capture' },
      { name: 'SCAN_VAULT', label: 'Scan Screenshot Vault', defaultRisk: 'low', category: 'screen_capture' },
    ],
  },
  {
    id: 'screen_vision_ai',
    label: 'Screen Vision AI Upload',
    labelBn: 'স্ক্রিন ছবি AI-তে পাঠানো',
    description: 'Send captured screenshots to external Gemini Vision AI for analysis.',
    defaultMode: 'ask',
    defaultRisk: 'high',
    tools: [
      { name: 'ANALYZE_SCREENSHOT', label: 'Analyze Screenshot (AI Vision)', defaultRisk: 'high', category: 'screen_vision_ai' },
    ],
  },
  {
    id: 'media_download',
    label: 'Media, Volume & Downloads',
    labelBn: 'ভলিউম, মিডিয়া ও ডাউনলোড',
    description: 'Control volume/playback, play local media, and download media from links.',
    defaultMode: 'allow',
    defaultRisk: 'low',
    tools: [
      { name: 'VOLUME_CONTROL', label: 'Volume Control', defaultRisk: 'low', category: 'media_download' },
      { name: 'MEDIA_KEY', label: 'Media Keys (Play/Pause/Next)', defaultRisk: 'low', category: 'media_download' },
      { name: 'PLAY_MEDIA', label: 'Play Local Media', defaultRisk: 'low', category: 'media_download' },
      { name: 'DOWNLOAD_MEDIA', label: 'Download Media', defaultRisk: 'medium', category: 'media_download' },
    ],
  },
  {
    id: 'system_info',
    label: 'System Info & Status',
    labelBn: 'সিস্টেম তথ্য ও স্ট্যাটাস',
    description: 'Read RAM, CPU, disk, battery, network, time, and process list.',
    defaultMode: 'allow',
    defaultRisk: 'low',
    tools: [
      { name: 'GET_RAM_USAGE', label: 'RAM Usage', defaultRisk: 'low', category: 'system_info' },
      { name: 'GET_CPU_USAGE', label: 'CPU Usage', defaultRisk: 'low', category: 'system_info' },
      { name: 'GET_DISK_USAGE', label: 'Disk Usage', defaultRisk: 'low', category: 'system_info' },
      { name: 'GET_BATTERY_STATUS', label: 'Battery Status', defaultRisk: 'low', category: 'system_info' },
      { name: 'GET_NETWORK_STATUS', label: 'Network Status', defaultRisk: 'low', category: 'system_info' },
      { name: 'GET_SYSTEM_TIME', label: 'System Time', defaultRisk: 'low', category: 'system_info' },
      { name: 'GET_SYSTEM_OVERVIEW', label: 'System Overview', defaultRisk: 'low', category: 'system_info' },
      { name: 'LIST_PROCESSES', label: 'List Processes', defaultRisk: 'low', category: 'system_info' },
    ],
  },
  {
    id: 'system_power',
    label: 'System Power Actions',
    labelBn: 'পাওয়ার কন্ট্রোল (লক/স্লিপ/শাটডাউন)',
    description: 'Lock screen, sleep, restart, or shut down Windows.',
    defaultMode: 'ask',
    defaultRisk: 'high',
    tools: [
      { name: 'SYSTEM_POWER', label: 'Lock / Sleep / Restart / Shutdown', defaultRisk: 'high', category: 'system_power' },
    ],
  },
];

export const PC_TOOL_CATEGORY_MAP: Record<string, PcPermissionCategoryId> = Object.fromEntries(
  PC_PERMISSION_CATEGORIES.flatMap((cat) => cat.tools.map((t) => [t.name, cat.id]))
);

export const ALL_PERMISSION_TOOLS: PcPermissionToolMeta[] = PC_PERMISSION_CATEGORIES.flatMap(
  (cat) => cat.tools
);

export function createDefaultPcPermissions(): PcPermissionsConfig {
  return {
    riskDefaults: {
      low: 'allow',
      medium: 'ask',
      high: 'ask',
    },
    categories: {
      apps_windows: 'allow',
      file_read: 'allow',
      file_modify: 'ask',
      file_delete: 'ask',
      mouse_keyboard: 'ask',
      screen_capture: 'allow',
      screen_vision_ai: 'ask',
      media_download: 'allow',
      system_info: 'allow',
      system_power: 'ask',
    },
    toolOverrides: {},
    cursorTyping: 'allow',
  };
}

export const DEFAULT_PC_PERMISSIONS: PcPermissionsConfig = createDefaultPcPermissions();

function normalizeMode(raw: unknown, fallback: PcPermissionMode): PcPermissionMode {
  return raw === 'allow' || raw === 'ask' || raw === 'deny' ? raw : fallback;
}

export function normalizePcPermissions(
  raw?: Partial<PcPermissionsConfig> | null
): PcPermissionsConfig {
  const defaults = createDefaultPcPermissions();
  if (!raw || typeof raw !== 'object') return defaults;

  const riskRaw = raw.riskDefaults;
  const riskDefaults: PcPermissionsConfig['riskDefaults'] = {
    low: normalizeMode(riskRaw?.low, defaults.riskDefaults.low),
    medium: normalizeMode(riskRaw?.medium, defaults.riskDefaults.medium),
    high: normalizeMode(riskRaw?.high, defaults.riskDefaults.high),
  };

  const catRaw = raw.categories as Partial<Record<PcPermissionCategoryId, unknown>> | undefined;
  const categories = { ...defaults.categories };
  for (const cat of PC_PERMISSION_CATEGORIES) {
    categories[cat.id] = normalizeMode(catRaw?.[cat.id], defaults.categories[cat.id]);
  }

  const toolOverrides: Record<string, PcPermissionMode> = {};
  if (raw.toolOverrides && typeof raw.toolOverrides === 'object') {
    for (const [k, v] of Object.entries(raw.toolOverrides)) {
      if (v === 'allow' || v === 'ask' || v === 'deny') {
        toolOverrides[k] = v;
      }
    }
  }

  return {
    riskDefaults,
    categories,
    toolOverrides,
    cursorTyping: normalizeMode(raw.cursorTyping, defaults.cursorTyping),
  };
}

export interface ResolvedToolPermission {
  mode: PcPermissionMode;
  source: 'tool' | 'category' | 'risk' | 'default';
  category?: PcPermissionCategoryId;
}

/**
 * Resolution precedence:
 * 1. Explicit per-tool override (`toolOverrides[toolName]`)
 * 2. Category policy (`categories[category]`) ONLY if it differs from the
 *    risk level's untouched baseline — actually, category policy directly
 *    governs its tools cleanly unless the tool is overridden individually!
 *    To keep risk defaults intuitive too, for tools with higher risk than
 *    their category default (e.g. CLOSE_APPLICATION in apps_windows is medium,
 *    DOWNLOAD_MEDIA in media_download is medium), if the user hasn't explicitly
 *    loosened that tool, a stricter risk default still wins unless the tool
 *    itself is explicitly overridden.
 * 3. Risk level default (`riskDefaults[riskLevel]`)
 */
export function resolvePcToolPermission(
  toolName: string,
  riskLevel: PcRiskLevel,
  permissions?: PcPermissionsConfig | null
): ResolvedToolPermission {
  const cfg = normalizePcPermissions(permissions);
  const category = PC_TOOL_CATEGORY_MAP[toolName];

  const override = cfg.toolOverrides[toolName];
  if (override) {
    return { mode: override, source: 'tool', category };
  }

  const riskMode = cfg.riskDefaults[riskLevel] ?? (riskLevel === 'low' ? 'allow' : 'ask');
  if (!category) {
    return { mode: riskMode, source: 'risk' };
  }

  const catMode = cfg.categories[category];
  // Precedence order for safety: deny > ask > allow between category and risk
  // unless the user explicitly changed a category below its default to 'allow'.
  const catMeta = PC_PERMISSION_CATEGORIES.find((c) => c.id === category);
  if (catMeta && catMode === 'allow' && catMeta.defaultMode !== 'allow') {
    return { mode: 'allow', source: 'category', category };
  }

  const severity: Record<PcPermissionMode, number> = { allow: 0, ask: 1, deny: 2 };
  if (severity[catMode] >= severity[riskMode]) {
    return { mode: catMode, source: 'category', category };
  }
  return { mode: riskMode, source: 'risk', category };
}

export function buildPermissionPreset(preset: PermissionPresetId): PcPermissionsConfig {
  if (preset === 'strict') {
    return {
      riskDefaults: { low: 'ask', medium: 'ask', high: 'deny' },
      categories: {
        apps_windows: 'ask',
        file_read: 'allow',
        file_modify: 'ask',
        file_delete: 'deny',
        mouse_keyboard: 'ask',
        screen_capture: 'ask',
        screen_vision_ai: 'deny',
        media_download: 'ask',
        system_info: 'allow',
        system_power: 'deny',
      },
      toolOverrides: {},
      cursorTyping: 'ask',
    };
  }
  if (preset === 'hands_free') {
    return {
      riskDefaults: { low: 'allow', medium: 'allow', high: 'ask' },
      categories: {
        apps_windows: 'allow',
        file_read: 'allow',
        file_modify: 'allow',
        file_delete: 'ask',
        mouse_keyboard: 'allow',
        screen_capture: 'allow',
        screen_vision_ai: 'allow',
        media_download: 'allow',
        system_info: 'allow',
        system_power: 'ask',
      },
      toolOverrides: {},
      cursorTyping: 'allow',
    };
  }
  return createDefaultPcPermissions();
}

export function mergePcControlPermissions(
  current: PcPermissionsConfig | undefined,
  patch: Partial<PcPermissionsConfig>
): PcPermissionsConfig {
  const base = normalizePcPermissions(current);
  return normalizePcPermissions({
    riskDefaults: {
      ...base.riskDefaults,
      ...(patch.riskDefaults || {}),
    },
    categories: {
      ...base.categories,
      ...(patch.categories || {}),
    },
    toolOverrides:
      patch.toolOverrides !== undefined ? { ...patch.toolOverrides } : { ...base.toolOverrides },
    cursorTyping: patch.cursorTyping ?? base.cursorTyping,
  });
}
