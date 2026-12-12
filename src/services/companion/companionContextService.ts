import crypto from 'node:crypto';
import type {
  CompanionAppCategory,
  CompanionContextSnapshot,
  ContextActivitySuggestion,
  KitsuEmotion,
  KitsuMoodState,
  ProactiveCheckInPayload,
} from '../../types/kitsu.ts';
import { listRunningApps } from '../pcControl/appController.ts';
import { getActiveWindowInfo } from '../pcControl/screenController.ts';
import { getBatteryInfo, getRamUsageStats } from '../pcControl/systemController.ts';

interface ClassifiedContext {
  category: CompanionAppCategory;
  appName: string | null;
  windowTitle: string | null;
  mediaHint: string | null;
  suggestedActivity: ContextActivitySuggestion | null;
  vibeLabel: string;
}

const CONTEXT_CACHE_TTL_MS = 8000;
const BATTERY_CACHE_TTL_MS = 30000;

let cachedSnapshot: CompanionContextSnapshot | null = null;
let cachedAtMs = 0;
let cachedBattery: { available: boolean; percent: number | null; charging: boolean | null } = {
  available: false,
  percent: null,
  charging: null,
};
let cachedBatteryAtMs = 0;

function extractMediaHint(title: string): string | null {
  const clean = title.trim();
  if (!clean) return null;
  const trimmed = clean
    .replace(/\s*[-—|]\s*(?:YouTube Music|YouTube|Spotify|VLC media player|Apple Music|SoundCloud|Google Chrome|Microsoft Edge|Mozilla Firefox|Brave).*$/i, '')
    .trim();
  if (!trimmed || /^(?:spotify|vlc|youtube|youtube music|browser)$/i.test(trimmed)) {
    return null;
  }
  return trimmed.length > 52 ? `${trimmed.slice(0, 49)}...` : trimmed;
}

function normalizeDisplayAppName(rawProcess?: string | null, title?: string | null): string | null {
  const proc = (rawProcess || '').trim();
  const t = (title || '').trim();
  const combined = `${proc} ${t}`.toLowerCase();

  if (/spotify/.test(combined)) return 'Spotify';
  if (/youtube\s*music/.test(combined)) return 'YouTube Music';
  if (/vlc/.test(combined)) return 'VLC';
  if (/foobar2000/.test(combined)) return 'foobar2000';
  if (/soundcloud/.test(combined)) return 'SoundCloud';
  if (/cursor/.test(combined)) return 'Cursor';
  if (/windsurf/.test(combined)) return 'Windsurf';
  if (/visual studio code|\bcode\b/.test(proc.toLowerCase()) || /visual studio code/.test(t.toLowerCase())) {
    return 'VS Code';
  }
  if (/webstorm/.test(combined)) return 'WebStorm';
  if (/intellij/.test(combined)) return 'IntelliJ';
  if (/pycharm/.test(combined)) return 'PyCharm';
  if (/android studio/.test(combined)) return 'Android Studio';
  if (/windowsterminal|\bwt\b|powershell|cmd|alacritty/.test(combined)) return 'Terminal';
  if (/valorant/.test(combined)) return 'Valorant';
  if (/minecraft/.test(combined)) return 'Minecraft';
  if (/genshin/.test(combined)) return 'Genshin Impact';
  if (/steam/.test(combined)) return 'Steam';
  if (/roblox/.test(combined)) return 'Roblox';
  if (/cs2|counter-strike/.test(combined)) return 'CS2';
  if (/obsidian/.test(combined)) return 'Obsidian';
  if (/notion/.test(combined)) return 'Notion';
  if (/winword|\bword\b/.test(combined)) return 'Word';
  if (/acrobat|foxit|sumatrapdf|\.pdf/i.test(combined)) return 'PDF Reader';
  if (/youtube/.test(combined)) return 'YouTube';
  if (/netflix/.test(combined)) return 'Netflix';
  if (/chrome/.test(combined)) return 'Chrome';
  if (/msedge|edge/.test(combined)) return 'Edge';
  if (/firefox/.test(combined)) return 'Firefox';
  if (proc && proc.toLowerCase() !== 'unknown' && proc.toLowerCase() !== 'desktop') {
    return proc.replace(/\.exe$/i, '');
  }
  return null;
}

const MUSIC_APP_RX =
  /\b(?:spotify|vlc|foobar2000|aimp|winamp|musicbee|itunes|apple\s*music|groove)\b|youtube\s*music|soundcloud|lo-?fi|chillhop|beats|playlist|♪|♫/i;
const GAMING_APP_RX =
  /\b(?:valorant|minecraft|genshin|steam|epicgameslauncher|roblox|dota|league\s*of\s*legends|cs2|counter-strike|fortnite|elden|retroarch|ppsspp|pcsx2|gta)\b/i;
const CODING_APP_RX =
  /\b(?:visual\s*studio\s*code|vscode|cursor|windsurf|webstorm|intellij|pycharm|android\s*studio|windowsterminal|wt|powershell|alacritty|github|stackoverflow|replit|codepen|figma)\b|localhost:\d+|\.(?:ts|tsx|js|jsx|py|rs|go|css|html)\b/i;
const READING_APP_RX =
  /\b(?:acrobat|foxit|sumatrapdf|winword|onenote|obsidian|notion|kindle|calibre|zotero)\b|\.pdf\b|docs\.google/i;
const VIDEO_APP_RX =
  /\b(?:youtube|netflix|prime\s*video|potplayer|mpv|mpc-hc|twitch)\b/i;
const BROWSER_APP_RX =
  /\b(?:chrome|msedge|edge|firefox|brave|opera|vivaldi)\b/i;

function classifySingleEntry(
  processName?: string | null,
  windowTitle?: string | null
): ClassifiedContext | null {
  const proc = (processName || '').trim();
  const title = (windowTitle || '').trim();
  const combined = `${proc} ${title}`.trim();
  if (!combined) return null;

  // Ignore Kitsu's own window so background activities reflect the user's real workspace
  if (/kitsu desktop/i.test(title) && (!proc || /electron|kitsu/i.test(proc))) {
    return null;
  }

  const appName = normalizeDisplayAppName(proc, title);

  if (MUSIC_APP_RX.test(combined)) {
    const mediaHint = extractMediaHint(title);
    return {
      category: 'music',
      appName: appName || 'Music',
      windowTitle: title || null,
      mediaHint,
      suggestedActivity: 'listen_music',
      vibeLabel: mediaHint ? `Music · ${mediaHint}` : `Listening on ${appName || 'Music'}`,
    };
  }

  if (GAMING_APP_RX.test(combined)) {
    return {
      category: 'gaming',
      appName: appName || 'Game',
      windowTitle: title || null,
      mediaHint: null,
      suggestedActivity: 'gaming_cheer',
      vibeLabel: `Gaming · ${appName || 'Playing'}`,
    };
  }

  if (CODING_APP_RX.test(combined) || /^code$/i.test(proc)) {
    return {
      category: 'coding',
      appName: appName || 'Code Editor',
      windowTitle: title || null,
      mediaHint: null,
      suggestedActivity: 'coding_buddy',
      vibeLabel: `Coding · ${appName || 'Workspace'}`,
    };
  }

  if (READING_APP_RX.test(combined)) {
    return {
      category: 'reading',
      appName: appName || 'Reader',
      windowTitle: title || null,
      mediaHint: null,
      suggestedActivity: 'read_book',
      vibeLabel: `Reading · ${appName || 'Docs'}`,
    };
  }

  if (VIDEO_APP_RX.test(combined)) {
    const mediaHint = extractMediaHint(title);
    const isMusicVideo = /song|music|lofi|lo-fi|album|cover|remix|ost|গান/i.test(title);
    return {
      category: isMusicVideo ? 'music' : 'video',
      appName: appName || 'Video',
      windowTitle: title || null,
      mediaHint,
      suggestedActivity: isMusicVideo ? 'listen_music' : 'cozy_tea',
      vibeLabel: mediaHint ? `${isMusicVideo ? 'Music' : 'Watching'} · ${mediaHint}` : `${appName || 'Video'}`,
    };
  }

  if (BROWSER_APP_RX.test(combined)) {
    return {
      category: 'browsing',
      appName: appName || 'Browser',
      windowTitle: title || null,
      mediaHint: null,
      suggestedActivity: null,
      vibeLabel: appName ? `Browsing · ${appName}` : 'Browsing',
    };
  }

  return null;
}

export function classifyDesktopContext(input: {
  activeWindowTitle?: string | null;
  activeProcessName?: string | null;
  runningApps?: Array<{ name: string; windowTitle: string }>;
}): ClassifiedContext {
  const fg = classifySingleEntry(input.activeProcessName, input.activeWindowTitle);
  if (fg && fg.suggestedActivity) {
    return fg;
  }

  // Check background running apps (e.g. Spotify or VLC playing while browsing/coding)
  const apps = Array.isArray(input.runningApps) ? input.runningApps : [];
  const candidates: ClassifiedContext[] = [];
  for (const app of apps) {
    const classified = classifySingleEntry(app.name, app.windowTitle);
    if (classified && classified.suggestedActivity) {
      candidates.push(classified);
    }
  }

  // Priority if foreground was browsing or idle: coding/gaming/reading if active in foreground, else background music
  const priorityOrder: CompanionAppCategory[] = ['coding', 'gaming', 'music', 'reading', 'video'];
  for (const cat of priorityOrder) {
    const hit = candidates.find((c) => c.category === cat);
    if (hit) return hit;
  }

  if (fg) return fg;

  return {
    category: 'idle',
    appName: null,
    windowTitle: input.activeWindowTitle || null,
    mediaHint: null,
    suggestedActivity: null,
    vibeLabel: 'Relaxed Desktop',
  };
}

export async function getCachedCompanionContext(
  forceRefresh = false
): Promise<CompanionContextSnapshot> {
  const now = Date.now();
  if (!forceRefresh && cachedSnapshot && now - cachedAtMs < CONTEXT_CACHE_TTL_MS) {
    return cachedSnapshot;
  }

  const batteryNeeded = forceRefresh || now - cachedBatteryAtMs >= BATTERY_CACHE_TTL_MS;
  const [winRes, appsRes, batteryRes] = await Promise.allSettled([
    getActiveWindowInfo(),
    listRunningApps(),
    batteryNeeded ? getBatteryInfo() : Promise.resolve(cachedBattery),
  ]);

  if (batteryRes.status === 'fulfilled' && batteryNeeded) {
    cachedBattery = batteryRes.value;
    cachedBatteryAtMs = now;
  }

  const activeWin = winRes.status === 'fulfilled' && winRes.value.ok ? winRes.value : null;
  const runningApps = appsRes.status === 'fulfilled' ? appsRes.value : [];
  const ram = getRamUsageStats();

  const classified = classifyDesktopContext({
    activeWindowTitle: activeWin?.title || null,
    activeProcessName: activeWin?.processName || null,
    runningApps,
  });

  cachedSnapshot = {
    ok: true,
    platform: process.platform,
    category: classified.category,
    appName: classified.appName,
    windowTitle: classified.windowTitle,
    mediaHint: classified.mediaHint,
    batteryPct: cachedBattery.available ? cachedBattery.percent : null,
    batteryCharging: cachedBattery.available ? cachedBattery.charging : null,
    ramUsagePct: ram.usagePct,
    suggestedActivity: classified.suggestedActivity,
    vibeLabel: classified.vibeLabel,
    detectedAt: new Date(now).toISOString(),
  };
  cachedAtMs = now;
  return cachedSnapshot;
}

function pickPreferenceValue(
  rows: Array<{ category: string; title: string; content: string }>,
  titleHints: string[]
): string | null {
  for (const row of rows) {
    const t = row.title.toLowerCase();
    if (titleHints.some((hint) => t.includes(hint))) {
      const firstItem = row.content
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter(Boolean)[0];
      if (firstItem) return firstItem;
    }
  }
  return null;
}

export function buildProactiveCheckIn(params: {
  sessionMinutes: number;
  timerJustCompleted?: boolean;
  context?: CompanionContextSnapshot;
  memoryRows?: Array<{ category: string; title: string; content: string }>;
  moodState?: KitsuMoodState | null;
  hour?: number;
  lastCheckInReason?: string | null;
}): ProactiveCheckInPayload | null {
  const rows = params.memoryRows ?? [];
  const userName = pickPreferenceValue(rows, ['user name', 'name']);
  const favFood = pickPreferenceValue(rows, ['food', 'drink', 'snack', 'tea', 'coffee']);
  const favHobby = pickPreferenceValue(rows, ['media', 'hobby', 'hobbies', 'music', 'game']);
  const namePrefix = userName ? `${userName}, ` : '';
  const hour = typeof params.hour === 'number' ? params.hour : new Date().getHours();
  const ctx = params.context;
  const nowIso = new Date().toISOString();

  const makePayload = (
    reason: ProactiveCheckInPayload['reason'],
    emotion: KitsuEmotion,
    message: string,
    actions: ProactiveCheckInPayload['actions']
  ): ProactiveCheckInPayload => ({
    id: `proactive-${crypto.randomUUID().slice(0, 8)}`,
    reason,
    emotion,
    message,
    actions,
    createdAt: nowIso,
  });

  if (
    params.moodState?.isSulky &&
    params.moodState.neglectHours >= 4 &&
    params.moodState.reunionGreetingBangla &&
    params.lastCheckInReason !== 'reunion_miss_you'
  ) {
    return makePayload(
      'reunion_miss_you',
      'angry',
      `${namePrefix}${params.moodState.reunionGreetingBangla}`,
      [
        {
          label: 'সরি কিৎসু~',
          kind: 'open_chat_prompt',
          payload: 'সরি কিৎসু, অনেকক্ষণ পর এলাম! তোমার অভিমান ভাঙানোর জন্য একটু গল্প করি?',
        },
        { label: 'হুম~', kind: 'dismiss' },
      ]
    );
  }

  if (params.timerJustCompleted) {
    const snackNote = favFood
      ? `এক কাপ ${favFood} নিয়ে ৫ মিনিট বিশ্রাম নাও!`
      : 'আমার মতো এক কাপ গরম চা বা একটু পানি খেয়ে ৫ মিনিট চোখটা বিশ্রাম দাও!';
    return makePayload(
      'timer_done',
      'excited',
      `দারুণ ${namePrefix}ফোকাস সেশন শেষ! ${snackNote}`,
      [
        { label: '5m Break Timer', kind: 'start_break_timer', payload: '300' },
        { label: 'ঠিক আছে', kind: 'dismiss' },
      ]
    );
  }

  if (
    ctx &&
    ctx.batteryPct !== null &&
    ctx.batteryPct <= 20 &&
    ctx.batteryCharging !== true &&
    params.lastCheckInReason !== 'low_battery'
  ) {
    return makePayload(
      'low_battery',
      'caring',
      `${namePrefix}ল্যাপটপের চার্জ মাত্র ${ctx.batteryPct}% আছে! কাজ সেভ করে চার্জার লাগিয়ে দিও~`,
      [{ label: 'খেয়াল রাখবো', kind: 'dismiss' }]
    );
  }

  if (ctx && ctx.ramUsagePct >= 88 && params.lastCheckInReason !== 'high_ram') {
    return makePayload(
      'high_ram',
      'thinking',
      `${namePrefix}কম্পিউটারের RAM ${ctx.ramUsagePct}% ভর্তি হয়ে আছে—অপ্রয়োজনীয় ট্যাব বা অ্যাপ কমাবো কি?`,
      [
        {
          label: 'সাহায্য করো',
          kind: 'open_chat_prompt',
          payload: 'আমার কম্পিউটারে RAM ব্যবহার কমাতে কী করা যায় সংক্ষেপে বলো।',
        },
        { label: 'এখন না', kind: 'dismiss' },
      ]
    );
  }

  if (params.sessionMinutes >= 45 && params.lastCheckInReason !== 'break_reminder') {
    const snackPart = favFood ? ` এক কাপ ${favFood}` : ' একটু পানি';
    return makePayload(
      'break_reminder',
      'caring',
      `${namePrefix}টানা ${Math.round(params.sessionMinutes)} মিনিট ধরে কাজ করছো!${snackPart} নিয়ে ৫ মিনিট স্ট্রেচ করবে?`,
      [
        { label: '5m Break', kind: 'start_break_timer', payload: '300' },
        { label: 'Help with Screen', kind: 'screen_help' },
        { label: 'পরে নেবো', kind: 'dismiss' },
      ]
    );
  }

  if ((hour >= 23 || hour < 4) && params.sessionMinutes >= 20 && params.lastCheckInReason !== 'night_care') {
    return makePayload(
      'night_care',
      'sleepy',
      `${namePrefix}রাত অনেক হয়েছে—চোখের আরামের জন্য ব্রাইটনেস কমিয়ে কাজ শেষ করে ঘুমিয়ে পড়িও~`,
      [
        { label: '5m Wind-down', kind: 'start_break_timer', payload: '300' },
        { label: 'আচ্ছা', kind: 'dismiss' },
      ]
    );
  }

  if (ctx?.category === 'coding' && params.sessionMinutes >= 15 && params.lastCheckInReason !== 'coding_buddy') {
    return makePayload(
      'coding_buddy',
      'happy',
      `${namePrefix}${ctx.appName || 'কোড এডিটরে'} মন দিয়ে কাজ চলছে! কোনো এরর বা কোড আটকে গেলে আমাকে স্ক্রিন দেখাও~`,
      [
        { label: 'Help with Screen', kind: 'screen_help' },
        { label: 'একটু পর', kind: 'dismiss' },
      ]
    );
  }

  if (ctx?.category === 'music' && params.sessionMinutes >= 12 && params.lastCheckInReason !== 'music_vibe') {
    const track = ctx.mediaHint ? ` (${ctx.mediaHint})` : '';
    const hobbyNote = favHobby ? ` ${favHobby} মুডের সাথে` : '';
    return makePayload(
      'music_vibe',
      'excited',
      `দারুণ গান চলছে তো${track}!${hobbyNote} কাজ বা আড্ডা দুটোই জমছে~`,
      [
        {
          label: 'গল্প করো',
          kind: 'open_chat_prompt',
          payload: 'এখন গান শুনতে শুনতে মন ভালো করার মতো ছোট্ট কিছু কথা বলো।',
        },
        { label: 'হুম~', kind: 'dismiss' },
      ]
    );
  }

  if (params.sessionMinutes >= 20 && params.lastCheckInReason !== 'preference_care') {
    const prefHint = favFood
      ? `কাজের ফাঁকে একটু ${favFood} খেলে কেমন হয়?`
      : favHobby
        ? `হালকা ব্রেক নিয়ে একটু ${favHobby} নিয়ে সময় কাটাবে নাকি?`
        : 'কাজ কেমন চলছে? কোনো সাহায্য লাগলে আমাকে ডাকো!';
    return makePayload('preference_care', 'caring', `${namePrefix}${prefHint}`, [
      { label: 'Help with Screen', kind: 'screen_help' },
      { label: '5m Break', kind: 'start_break_timer', payload: '300' },
      { label: 'ঠিক আছি', kind: 'dismiss' },
    ]);
  }

  return null;
}
