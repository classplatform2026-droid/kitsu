import { GoogleGenAI } from '@google/genai';
import { getGeminiKeyPool, getSettings } from '../../../database/db.ts';
import type { PcControlCommandResponse, PcRiskLevel } from '../../types/kitsu.ts';
import { MemoryContextBuilder } from '../memory/MemoryContextBuilder.ts';
import {
  getLatestPendingConfirmation,
  triggerEmergencyStop,
} from './securityEngine.ts';
import {
  getRegisteredPcTool,
  listRegisteredPcTools,
  resolvePendingPcConfirmation,
  runPcToolWithSecurity,
} from './toolRegistry.ts';
import type { ParsedIntentDecision } from './types.ts';

function stripWakeWord(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:hey\s+|ok\s+)?(?:kitsu|কিৎসু|কিটসু)[,\s:!?-]*/i, '')
    .trim();
}

function normalizeBanglaDigits(raw: string): string {
  const map: Record<string, string> = {
    '০': '0',
    '১': '1',
    '২': '2',
    '৩': '3',
    '৪': '4',
    '৫': '5',
    '৬': '6',
    '৭': '7',
    '৮': '8',
    '৯': '9',
  };
  return raw.replace(/[০-৯]/g, (d) => map[d] || d);
}

const APP_KEYWORDS: Array<{ rx: RegExp; app: string }> = [
  { rx: /\b(chrome|google chrome)\b|ক্রোম|গুগল ক্রোম/i, app: 'chrome' },
  { rx: /\b(edge|msedge)\b|এজ/i, app: 'edge' },
  { rx: /\bfirefox\b|ফায়ারফক্স|ফায়ারফক্স/i, app: 'firefox' },
  { rx: /\b(vscode|vs code|code)\b|ভিএস কোড/i, app: 'vscode' },
  { rx: /\bnotepad\b|নোটপ্যাড/i, app: 'notepad' },
  { rx: /\b(calculator|calc)\b|ক্যালকুলেটর/i, app: 'calculator' },
  { rx: /\bpaint\b|পেইন্ট/i, app: 'paint' },
  { rx: /\b(explorer|file explorer|this pc)\b|এক্সপ্লোরার/i, app: 'explorer' },
  { rx: /\b(terminal|powershell|cmd)\b|টার্মিনাল/i, app: 'terminal' },
  { rx: /\bvlc\b/i, app: 'vlc' },
  { rx: /\bspotify\b|স্পটিফাই/i, app: 'spotify' },
  { rx: /\bdiscord\b|ডিসকর্ড/i, app: 'discord' },
  { rx: /\b(word|winword)\b/i, app: 'word' },
  { rx: /\bexcel\b/i, app: 'excel' },
  { rx: /\bpowerpoint\b/i, app: 'powerpoint' },
  { rx: /\btelegram\b|টেলিগ্রাম/i, app: 'telegram' },
  { rx: /\bwhatsapp\b|হোয়াটসঅ্যাপ|হোয়াটসঅ্যাপ/i, app: 'whatsapp' },
  { rx: /\bobs\b/i, app: 'obs' },
];

const NON_APP_WORDS = new Set([
  'source',
  'ai',
  'chat',
  'new',
  'this',
  'that',
  'it',
  'up',
  'down',
  'mind',
  'question',
  'ended',
  'conversation',
  'app',
  'apps',
  'folder',
  'file',
  'pc',
  'computer',
  'laptop',
  'screen',
  'tab',
  'window',
  'volume',
  'volum',
  'sound',
  'mic',
  'voice',
  'learning',
  'coding',
  'minimal',
  'minimize',
  'maximize',
  'full',
  'fullscreen',
  'soto',
  'choto',
  'chhoto',
  'small',
  'boro',
  'tabs',
  'song',
  'gan',
  'gaan',
  'video',
  'audio',
  'mp3',
  'mp4',
  'download',
  'youtube',
  'google',
  'facebook',
]);

function extractAppName(text: string): string | null {
  for (const item of APP_KEYWORDS) {
    if (item.rx.test(text)) return item.app;
  }
  const m =
    /(?:^|\s)(?:open|launch|start|close|minimize|maximize|switch to)\s+(?:the\s+)?([a-zA-Z0-9._-]{2,30})\b/i.exec(
      text
    ) ||
    /(?:^|\s)([a-zA-Z0-9._-]{2,30})(?:\s+(?:ta|টা|ti|টি|app|অ্যাপ))?\s+(?:চালু(?:\s*করো)?|খোলো|খুলো|ওপেন|বন্ধ(?:\s*করো)?|ক্লোজ|মিনিমাইজ|ম্যাক্সিমাইজ|khulo|kholo|chalu(?:\s*koro)?|open|bondho(?:\s*koro)?|bandho(?:\s*koro)?|close)\b/i.exec(
      text
    );
  if (!m) return null;
  const candidate = m[1].trim();
  if (NON_APP_WORDS.has(candidate.toLowerCase())) return null;
  return candidate;
}

function extractFolderAlias(text: string): string | null {
  const absPathMatch = /([a-zA-Z]:\\[^\s"'|<>]+|\/(?:home|Users)\/[^\s"'|<>]+)/.exec(text);
  if (absPathMatch) return absPathMatch[1].trim();
  if (/\bdownloads?\b|ডাউনলোডস?/i.test(text)) return 'Downloads';
  if (/\bdesktop\b|ডেস্কটপ/i.test(text)) return 'Desktop';
  if (/\bdocuments?\b|ডকুমেন্টস?/i.test(text)) return 'Documents';
  if (/\bvideos?\b|ভিডিও/i.test(text)) {
    // Avoid mistaking "ছবি, PDF, ভিডিও ও সফটওয়্যার" category list for the Videos folder
    if (!/গুছিয়ে|সাজাও|অর্গানাইজ|বড়|অপ্রয়োজনীয়|pdf|সফটওয়্যার|\borganize\b|\bsort\b/i.test(text)) {
      return 'Videos';
    }
  }
  if (/\bpictures?\b/i.test(text)) return 'Pictures';
  if (/ছবি/i.test(text) && !/গুছিয়ে|সাজাও|অর্গানাইজ|pdf|ভিডিও|সফটওয়্যার|\borganize\b/i.test(text)) {
    return 'Pictures';
  }
  if (/\bmusic\b|গান/i.test(text) && !/গুছিয়ে|সাজাও|অর্গানাইজ/i.test(text)) return 'Music';
  if (/অনুমোদিত\s*ফোল্ডার|\bapproved\s*folder\b/i.test(text)) return 'অনুমোদিত ফোল্ডার';
  return null;
}

function isEducationalOrCodingQuestion(text: string): boolean {
  return /\b(?:how\s+to|what\s+is|explain|complexity|algorithm|write\s+(?:a|an|me)?\s*(?:code|script|function)|javascript|typescript|react|css|html|sql)\b|কীভাবে|কিভাবে|কাকে\s*বলে|উদাহরণ|কোড\s*লিখে/i.test(
    text
  );
}

const KNOWN_SITES: Array<{ rx: RegExp; site: string }> = [
  { rx: /\b(?:youtube\s*music|yt\s*music)\b|ইউটিউব\s*মিউজিক/i, site: 'youtube music' },
  { rx: /\b(?:youtube|yt)\b|ইউটিউব/i, site: 'youtube' },
  { rx: /\bfacebook\b|\bfb\b|ফেসবুক/i, site: 'facebook' },
  { rx: /\binstagram\b|\binsta\b|ইনস্টাগ্রাম/i, site: 'instagram' },
  { rx: /\b(?:twitter|x\.com)\b|টুইটার/i, site: 'twitter' },
  { rx: /\bwhatsapp\s*web\b|হোয়াটসঅ্যাপ\s*ওয়েব|হোয়াটসঅ্যাপ\s*ওয়েব/i, site: 'whatsapp web' },
  { rx: /\bgmail\b|জিমেইল/i, site: 'gmail' },
  { rx: /\bgoogle\s*drive\b|ড্রাইভ/i, site: 'google drive' },
  { rx: /\bgoogle\s*maps\b|গুগল\s*ম্যাপ/i, site: 'google maps' },
  { rx: /\bgoogle\b|গুগল/i, site: 'google' },
  { rx: /\bchatgpt\b|চ্যাটজিপিটি/i, site: 'chatgpt' },
  { rx: /\bgithub\b|গিটহাব/i, site: 'github' },
  { rx: /\bnetflix\b|নেটফ্লিক্স/i, site: 'netflix' },
  { rx: /\bwikipedia\b|\bwiki\b|উইকিপিডিয়া|উইকিপিডিয়া/i, site: 'wikipedia' },
  { rx: /\bdaraz\b|দারাজ/i, site: 'daraz' },
  { rx: /\breddit\b|রেডিট/i, site: 'reddit' },
  { rx: /\blinkedin\b|লিঙ্কডইন/i, site: 'linkedin' },
  { rx: /\bspotify\b|স্পটিফাই/i, site: 'spotify' },
];

function extractBrowserPreference(text: string): string {
  if (/\bchrome\b|ক্রোম/i.test(text)) return 'chrome';
  if (/\bedge\b|\bmsedge\b|এজ/i.test(text)) return 'edge';
  if (/\bfirefox\b|ফায়ারফক্স|ফায়ারফক্স/i.test(text)) return 'firefox';
  return '';
}

function extractMediaDownloadQuery(text: string, urlMatch: string): string {
  let q = text;
  if (urlMatch) q = q.replace(urlMatch, ' ');
  q = q
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(
      /\b(?:please|plz|ekta|akta|kono|amar|jonno|theke|kore|koro|kor|dao|daw|na|song|songs|music|audio|video|videos|mp3|mp4|download|save|youtube|yt|in|on|from|a|the|this|that)\b/gi,
      ' '
    )
    .replace(
      /ডাউনলোড|গান|অডিও|ভিডিও|মিউজিক|ইউটিউব|থেকে|একটা|আমার|জন্য|করে|করো|দাও|প্লিজ/g,
      ' '
    )
    .replace(/[.,!?"'|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return q;
}

function extractMediaPlayQuery(text: string): string {
  return text
    .replace(
      /\b(?:please|plz|ekta|akta|kono|amar|amr|jonno|theke|kore|koro|kor|dao|daw|na|te|e|on|in|from|a|the|song|songs|gan|gaan|music|audio|video|videos|track|play|chalao|chala|sunao|shunao|shuna|bajao|pc|computer|laptop|offline|local|online|youtube|yt|spotify|chrome|edge|firefox)\b/gi,
      ' '
    )
    .replace(
      /ডাউনলোড|গান|অডিও|ভিডিও|মিউজিক|ইউটিউব|স্পটিফাই|থেকে|একটা|কোনো|আমার|জন্য|করে|করো|দাও|প্লে|চালাও|শোনাও|বাজাও|প্লিজ|পিসি|কম্পিউটার|অফলাইন|অনলাইন/g,
      ' '
    )
    .replace(/\b(?:er|r)\b/gi, ' ')
    .replace(/[.,!?"'|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractWebsiteSearchQuery(text: string, site: string): string {
  let q = text;
  q = q
    .replace(new RegExp(`\\b${site.replace(/\s+/g, '\\s*')}\\b`, 'gi'), ' ')
    .replace(/\b(?:youtube|yt|google|facebook|fb|github|wikipedia|daraz|chrome|edge|firefox)\b/gi, ' ')
    .replace(/ইউটিউব|গুগল|ফেসবুক|ক্রোম/g, ' ')
    .replace(
      /\b(?:browser|duke|dhuke|dhuko|duko|diye|te|e|on|in|open|launch|start|go|to|visit|search|play|watch|dekho|chalao|chala|koro|khulo|kholo|jao|jaw)\b/gi,
      ' '
    )
    .replace(/ব্রাউজার|ঢুকে|গিয়ে|খোলো|খুলো|চালু|করো|সার্চ|দেখো|চালাও/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return q;
}

/**
 * Tier 1: Deterministic local Bangladeshi Bengali / Banglish / English command parser (0 AI tokens).
 * When `chatMode: true`, guards against casual chat / programming false positives while supporting natural Banglish.
 */
export function parseLocalBengaliIntent(
  rawInput: string,
  options?: { chatMode?: boolean }
): ParsedIntentDecision | null {
  const chatMode = Boolean(options?.chatMode);
  const cleaned = normalizeBanglaDigits(stripWakeWord(rawInput));
  if (!cleaned) {
    if (chatMode) return null;
    return {
      kind: 'clarification',
      intent: 'CLARIFY',
      parameters: {},
      riskLevel: 'low',
      confidence: 1,
      usedAiRouter: false,
      clarificationBangla: 'হ্যাঁ বলো, আমি শুনছি! কম্পিউটারে কী কাজ করে দিতে হবে?',
      emotion: 'happy',
    };
  }

  if (chatMode && (cleaned.length > 220 || isEducationalOrCodingQuestion(cleaned))) {
    return null;
  }

  // 1. Emergency stop
  if (
    /emergency\s*stop|জরুরি\s*(?:স্টপ|বন্ধ)|সব\s*(?:অটোমেশন|কাজ)\s*(?:থামাও|বন্ধ\s*করো)|sob\s*(?:automation|kaj)\s*(?:bondho|thamao)|^থামো!?$/i.test(
      cleaned
    )
  ) {
    return {
      kind: 'tool',
      toolName: 'EMERGENCY_STOP',
      intent: 'EMERGENCY_STOP',
      parameters: {},
      riskLevel: 'high',
      confidence: 1,
      usedAiRouter: false,
      emotion: 'caring',
    };
  }

  // 2. Volume / Audio control (Bangla, Banglish, English + common typos like "volum")
  if (
    /ভলিউম|সাউন্ড|আওয়াজ|আওয়াজ|\bvolum(?:e)?\b|\bsound\b|\baudio\b|\bawaj\b|\baowaj\b|\bspeaker\b|\bmute\b|\bunmute\b/i.test(
      cleaned
    )
  ) {
    if (/\bunmute\b|আনমিউট|সাউন্ড\s*অন|sound\s*on|awaj\s*(?:on|chalu)|volum(?:e)?\s*(?:on|chalu)/i.test(cleaned)) {
      return {
        kind: 'tool',
        toolName: 'VOLUME_CONTROL',
        intent: 'VOLUME_CONTROL',
        parameters: { action: 'unmute' },
        riskLevel: 'low',
        confidence: 0.96,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
    if (/\bmute\b|মিউট|চুপ|sound\s*off|awaj\s*bondho|volum(?:e)?\s*bondho/i.test(cleaned)) {
      return {
        kind: 'tool',
        toolName: 'VOLUME_CONTROL',
        intent: 'VOLUME_CONTROL',
        parameters: { action: 'mute' },
        riskLevel: 'low',
        confidence: 0.96,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
    if (/কমা|কমিয়ে|কমিয়ে|নিচে|\bdown\b|\blower\b|\bdecrease\b|\breduce\b|\bkoma(?:o|w|i|n)?\b|\bkomiy?e\b/i.test(cleaned)) {
      return {
        kind: 'tool',
        toolName: 'VOLUME_CONTROL',
        intent: 'VOLUME_CONTROL',
        parameters: { action: 'down', amount: 12 },
        riskLevel: 'low',
        confidence: 0.96,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
    if (/বাড়া|বাড়া|বাড়িয়ে|বাড়িয়ে|উপরে|\bup\b|\braise\b|\bincrease\b|\bboost\b|\bbara(?:o|w|i|n)?\b|\bbariy?e\b|\bbeshi\b/i.test(cleaned)) {
      return {
        kind: 'tool',
        toolName: 'VOLUME_CONTROL',
        intent: 'VOLUME_CONTROL',
        parameters: { action: 'up', amount: 12 },
        riskLevel: 'low',
        confidence: 0.96,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
    const numMatch = /\b(\d{1,3})\b/.exec(cleaned);
    if (numMatch) {
      return {
        kind: 'tool',
        toolName: 'VOLUME_CONTROL',
        intent: 'VOLUME_CONTROL',
        parameters: { action: 'set', amount: Math.min(100, Math.max(0, Number(numMatch[1]))) },
        riskLevel: 'low',
        confidence: 0.93,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
    if (/কত|\bkoto\b|\bstatus\b|\bcheck\b/i.test(cleaned)) {
      return {
        kind: 'tool',
        toolName: 'VOLUME_CONTROL',
        intent: 'VOLUME_CONTROL',
        parameters: { action: 'status' },
        riskLevel: 'low',
        confidence: 0.9,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
  }

  // 3. Screenshot & Screen awareness
  if (
    /(?:স্ক্রিন\s*দেখে|আমার\s*স্ক্রিন|স্ক্রিনে\s*কী|স্ক্রিনের\s*(?:এরর|সমস্যা|লেখা)|\bscreen\s*(?:dekhe|dekho|explain|translate|help|assist)\b|\bhelp\s+with\s+(?:my\s+)?screen\b|\bexplain\s+(?:my\s+|this\s+)?screen\b|\bfix\s+(?:this\s+|screen\s+)?error\b)/i.test(
      cleaned
    )
  ) {
    return {
      kind: 'tool',
      toolName: 'ANALYZE_SCREENSHOT',
      intent: 'ANALYZE_SCREENSHOT',
      parameters: { question: cleaned },
      riskLevel: 'high',
      confidence: 0.94,
      usedAiRouter: false,
      emotion: 'thinking',
    };
  }
  if (/স্ক্রিনশট|স্ক্রিন\s*শট|\bscreen\s*shot\b|স্ক্রিন\s*(?:ছবি|ক্যাপচার)|screen\s*er\s*chobi/i.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'TAKE_SCREENSHOT',
      intent: 'TAKE_SCREENSHOT',
      parameters: {},
      riskLevel: 'low',
      confidence: 0.97,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }
  if (/কোন\s*উইন্ডো|অ্যাক্টিভ\s*উইন্ডো|\bactive\s*window\b|\bkon\s*window\b/i.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'GET_ACTIVE_WINDOW',
      intent: 'GET_ACTIVE_WINDOW',
      parameters: {},
      riskLevel: 'low',
      confidence: 0.94,
      usedAiRouter: false,
      emotion: 'thinking',
    };
  }

  // 4. System monitoring (RAM, CPU, Disk, Battery, Network, Time, Processes)
  const ramPattern = chatMode
    ? /র‍্যাম|র্যাম|\bram\s*(?:usage|status|check|koto|কত|দেখাও|dekhao)\b|(?:check|show)\s+ram\b/i
    : /\bram\b|র‍্যাম|র্যাম|মেমোরি\s*(?:কত|ব্যবহার|স্ট্যাটাস)/i;
  if (ramPattern.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'GET_RAM_USAGE',
      intent: 'GET_RAM_USAGE',
      parameters: {},
      riskLevel: 'low',
      confidence: 0.97,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

  const cpuPattern = chatMode
    ? /প্রসেসর|সিপিইউ|\bcpu\s*(?:usage|status|check|koto|কত|দেখাও|dekhao)\b|(?:check|show)\s+cpu\b/i
    : /\bcpu\b|প্রসেসর|সিপিইউ/i;
  if (cpuPattern.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'GET_CPU_USAGE',
      intent: 'GET_CPU_USAGE',
      parameters: {},
      riskLevel: 'low',
      confidence: 0.96,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

  const diskPattern = chatMode
    ? /ডিস্ক|স্টোরেজ|জায়গা\s*খালি|\b(?:disk|storage)\s*(?:usage|space|free|status|check|koto|কত|দেখাও|dekhao)\b/i
    : /\bdisk\b|\bstorage\b|ডিস্ক|স্টোরেজ|জায়গা\s*খালি/i;
  if (diskPattern.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'GET_DISK_USAGE',
      intent: 'GET_DISK_USAGE',
      parameters: {},
      riskLevel: 'low',
      confidence: 0.96,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

  const batteryPattern = chatMode
    ? /ব্যাটারি|চার্জ\s*কত|\bbattery\s*(?:status|percent|percentage|check|koto|কত|দেখাও|dekhao)\b|\bcharge\s*koto\b/i
    : /\bbattery\b|ব্যাটারি|চার্জ\s*কত/i;
  if (batteryPattern.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'GET_BATTERY_STATUS',
      intent: 'GET_BATTERY_STATUS',
      parameters: {},
      riskLevel: 'low',
      confidence: 0.96,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

  const networkPattern = chatMode
    ? /ওয়াইফাই|ওয়াইফাই|\b(?:wifi|network|internet)\s*(?:status|check|ache|koto)\b|\bnet\s*(?:ache|check)\b/i
    : /\bnetwork\b|\binternet\b|\bwifi\b|ইন্টারনেট|নেটওয়ার্ক|নেটওয়ার্ক|ওয়াইফাই/i;
  if (networkPattern.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'GET_NETWORK_STATUS',
      intent: 'GET_NETWORK_STATUS',
      parameters: {},
      riskLevel: 'low',
      confidence: 0.95,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

  const timePattern = chatMode
    ? /কয়টা\s*বাজে|কয়টা\s*বাজে|সময়\s*কত|সময়\s*কত|\bkoy?ta\s*baje\b|\b(?:somoy|shomoy)\s*koto\b|\b(?:what\s+time\s+is\s+it|current\s+time)\b/i
    : /কয়টা\s*বাজে|কয়টা\s*বাজে|সময়\s*কত|সময়\s*কত|\bkoy?ta\s*baje\b|\btime\b|তারিখ/i;
  if (timePattern.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'GET_SYSTEM_TIME',
      intent: 'GET_SYSTEM_TIME',
      parameters: {},
      riskLevel: 'low',
      confidence: 0.95,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

  if (
    /কী\s*কী\s*অ্যাপ\s*চলছে|কোন\s*অ্যাপ\s*চলছে|রানিং\s*অ্যাপ|\brunning\s*apps\b|\b(?:ki\s+ki|kon)\s*apps?\s*cholche\b/i.test(
      cleaned
    )
  ) {
    return {
      kind: 'tool',
      toolName: 'LIST_RUNNING_APPS',
      intent: 'LIST_RUNNING_APPS',
      parameters: {},
      riskLevel: 'low',
      confidence: 0.95,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

  if (chatMode ? /প্রসেস|\b(?:running|top|list)\s+process(?:es)?\b/i.test(cleaned) : /\bprocess(?:es)?\b|প্রসেস/i.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'LIST_PROCESSES',
      intent: 'LIST_PROCESSES',
      parameters: {},
      riskLevel: 'low',
      confidence: 0.93,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

  if (
    /সিস্টেম\s*(?:স্ট্যাটাস|অবস্থা)|কম্পিউটারের\s*অবস্থা|\b(?:system|pc|computer)\s*(?:status|info|overview|er\s*obostha)\b/i.test(
      cleaned
    )
  ) {
    return {
      kind: 'tool',
      toolName: 'GET_SYSTEM_OVERVIEW',
      intent: 'GET_SYSTEM_OVERVIEW',
      parameters: {},
      riskLevel: 'low',
      confidence: 0.95,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

  // 5. System Power (HIGH risk -> confirmation required)
  if (
    /শাটডাউন|কম্পিউটার\s*বন্ধ|\bshut\s*down\b|\b(?:pc|computer|laptop)\s*(?:shutdown|shut\s*down|bondho(?:\s*koro)?)\b/i.test(
      cleaned
    )
  ) {
    return {
      kind: 'tool',
      toolName: 'SYSTEM_POWER',
      intent: 'SYSTEM_POWER',
      parameters: { action: 'shutdown' },
      riskLevel: 'high',
      confidence: 0.97,
      usedAiRouter: false,
      emotion: 'surprised',
    };
  }
  if (
    /রিস্টার্ট|\breboot\b|\brestart\s*(?:pc|computer|laptop)?\b|\b(?:pc|computer|laptop)\s*restart\b/i.test(
      cleaned
    ) &&
    (!chatMode || /pc|computer|laptop|windows|রিস্টার্ট|reboot/i.test(cleaned))
  ) {
    return {
      kind: 'tool',
      toolName: 'SYSTEM_POWER',
      intent: 'SYSTEM_POWER',
      parameters: { action: 'restart' },
      riskLevel: 'high',
      confidence: 0.97,
      usedAiRouter: false,
      emotion: 'surprised',
    };
  }
  if (/\bsleep\s*(?:mode|pc|computer|laptop)\b|\b(?:pc|computer|laptop)\s*sleep\b|স্লিপ\s*মোড/i.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'SYSTEM_POWER',
      intent: 'SYSTEM_POWER',
      parameters: { action: 'sleep' },
      riskLevel: 'high',
      confidence: 0.94,
      usedAiRouter: false,
      emotion: 'sleepy',
    };
  }
  if (/স্ক্রিন\s*লক|\block\s*(?:pc|screen|computer|windows)\b|\b(?:pc|screen|computer)\s*lock\b/i.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'SYSTEM_POWER',
      intent: 'SYSTEM_POWER',
      parameters: { action: 'lock' },
      riskLevel: 'high',
      confidence: 0.94,
      usedAiRouter: false,
      emotion: 'surprised',
    };
  }

  // 6. Keyboard shortcuts
  if (
    (chatMode ? /কপি\s*করো|\bcopy\s*koro\b/i : /কপি\s*করো|\bcopy(?:\s*koro)?\b/i).test(cleaned) &&
    !/ফাইল|file|code/i.test(cleaned)
  ) {
    return {
      kind: 'tool',
      toolName: 'KEYBOARD_ACTION',
      intent: 'KEYBOARD_ACTION',
      parameters: { shortcut: 'copy' },
      riskLevel: 'medium',
      confidence: 0.9,
      usedAiRouter: false,
      emotion: 'thinking',
    };
  }
  if ((chatMode ? /পেস্ট\s*করো|\bpaste\s*koro\b/i : /পেস্ট\s*করো|\bpaste(?:\s*koro)?\b/i).test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'KEYBOARD_ACTION',
      intent: 'KEYBOARD_ACTION',
      parameters: { shortcut: 'paste' },
      riskLevel: 'medium',
      confidence: 0.9,
      usedAiRouter: false,
      emotion: 'thinking',
    };
  }
  if (/সিলেক্ট\s*অল|\bselect\s*all\b/i.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'KEYBOARD_ACTION',
      intent: 'KEYBOARD_ACTION',
      parameters: { shortcut: 'select_all' },
      riskLevel: 'medium',
      confidence: 0.92,
      usedAiRouter: false,
      emotion: 'thinking',
    };
  }

  // 6. Tab & Keyboard shortcuts
  if (
    /(?:\btab\s*(?:close|bondho|bandho|kat|kato)|(?:close|bondho|bandho|kat|kato)\s*(?:the\s+|this\s+|ei\s+)?tab\b|ট্যাব\s*(?:বন্ধ|ক্লোজ|কাটো)|(?:এই\s+)?ট্যাব(?:টা|টি)?\s*(?:বন্ধ\s*করো|কাটো))/i.test(
      cleaned
    )
  ) {
    return {
      kind: 'tool',
      toolName: 'KEYBOARD_ACTION',
      intent: 'KEYBOARD_ACTION',
      parameters: { shortcut: 'close_tab' },
      riskLevel: 'medium',
      confidence: 0.96,
      usedAiRouter: false,
      emotion: 'thinking',
    };
  }
  if (
    /(?:\b(?:new|notun)\s*tab\b|\btab\s*(?:khulo|kholo|open)\b|নতুন\s*ট্যাব|ট্যাব\s*খোলো)/i.test(
      cleaned
    )
  ) {
    return {
      kind: 'tool',
      toolName: 'KEYBOARD_ACTION',
      intent: 'KEYBOARD_ACTION',
      parameters: { shortcut: 'new_tab' },
      riskLevel: 'medium',
      confidence: 0.95,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

  // 7. Folder organize / storage audit / open / create / search
  const folder = extractFolderAlias(cleaned);
  const mentionsOrganize =
    /গুছিয়ে|গুঁছিয়ে|সাজিয়ে|সাজাও|অর্গানাইজ|আলাদা\s*ফোল্ডার|gujhiye|guchiye|sajao|shajao|sajiye|\borganize\b|\bsort\s+(?:my\s+)?(?:files|downloads|folder)\b/i.test(
      cleaned
    );
  const mentionsClutterAudit =
    /(?:বড়(?:\s*ও)?\s*অপ্রয়োজনীয়|অপ্রয়োজনীয়|ডুপ্লিকেট|বাড়তি|জমে\s*থাকা|অদরকারি|বড়\s*ফাইল|জায়গা\s*(?:খালি|বাঁচা|দখল)|ক্লিন\s*আপ|\b(?:large|big|huge|unnecessary|junk|clutter|duplicate|unused|temp)\s*files?\b|\bstorage\s*audit\b|\bspace\s*(?:cleanup|clean|hog)\b)/i.test(
      cleaned
    );

  if (mentionsOrganize && (folder || /ফোল্ডার|\bfolder\b|সফটওয়্যার|pdf|ছবি|ভিডিও/i.test(cleaned))) {
    return {
      kind: 'tool',
      toolName: 'ORGANIZE_FOLDER',
      intent: 'ORGANIZE_FOLDER',
      parameters: { folder: folder || 'Downloads' },
      riskLevel: 'medium',
      confidence: 0.96,
      usedAiRouter: false,
      emotion: 'thinking',
    };
  }

  if (mentionsClutterAudit && (folder || /ফোল্ডার|\bfolder\b|ডাউনলোড|ফাইল|\bfiles?\b/i.test(cleaned))) {
    return {
      kind: 'tool',
      toolName: 'AUDIT_FOLDER_STORAGE',
      intent: 'AUDIT_FOLDER_STORAGE',
      parameters: { folder: folder || 'Downloads' },
      riskLevel: 'low',
      confidence: 0.94,
      usedAiRouter: false,
      emotion: 'thinking',
    };
  }
  if (/ফোল্ডার|\bfolder\b/i.test(cleaned) && /খোলো|খুলো|ওপেন|দেখাও|\bkhulo\b|\bkholo\b|\bopen\b|\bdekhao\b/i.test(cleaned)) {
    if (!folder) {
      return {
        kind: 'clarification',
        intent: 'OPEN_FOLDER',
        parameters: {},
        riskLevel: 'low',
        confidence: 0.9,
        usedAiRouter: false,
        clarificationBangla: 'তুমি কোন ফোল্ডারটা খুলতে চাচ্ছো? যেমন Downloads, Desktop বা Documents?',
        emotion: 'thinking',
      };
    }
    return {
      kind: 'tool',
      toolName: 'OPEN_FOLDER',
      intent: 'OPEN_FOLDER',
      parameters: { folder },
      riskLevel: 'low',
      confidence: 0.97,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }
  if (folder && /খোলো|খুলো|ওপেন|দেখাও|\bkhulo\b|\bkholo\b|\bopen\b|\bdekhao\b/i.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'OPEN_FOLDER',
      intent: 'OPEN_FOLDER',
      parameters: { folder },
      riskLevel: 'low',
      confidence: 0.94,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

  const createFolderMatch =
    /(?:create|make)\s+(?:a\s+)?(?:new\s+)?folder\s+(?:named\s+|called\s+)?["']?([a-zA-Z0-9._ -]{1,40})["']?/i.exec(
      cleaned
    ) ||
    /["']?([a-zA-Z0-9._ -]{1,40})["']?\s+(?:name|নামে)\s+(?:ekta\s+)?folder\s+(?:banao|banaw|create|তৈরি|বানাও)/i.exec(
      cleaned
    );
  if (createFolderMatch) {
    const newFolderName = createFolderMatch[1].trim();
    if (newFolderName) {
      return {
        kind: 'tool',
        toolName: 'CREATE_FOLDER',
        intent: 'CREATE_FOLDER',
        parameters: { folderName: newFolderName, parentFolder: folder || 'Documents' },
        riskLevel: 'low',
        confidence: 0.92,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
  }

  // 8. File search by query/extension
  if (/ফাইল\s*(?:খোঁজো|খুজো|সার্চ)|\bsearch\s*files?\b|\bfind\s*files?\b|\bfile\s*khojo\b/i.test(cleaned)) {
    const extMatch = /\.([a-z0-9]{2,6})\b/i.exec(cleaned);
    const stripped = cleaned
      .replace(/ফাইল\s*(?:খোঁজো|খুজো|সার্চ)|\bsearch\s*files?\b|\bfind\s*files?\b|\bfile\s*khojo\b/gi, '')
      .trim();
    return {
      kind: 'tool',
      toolName: 'SEARCH_FILES',
      intent: 'SEARCH_FILES',
      parameters: {
        query: stripped.replace(/\.[a-z0-9]{2,6}\b/i, '').trim(),
        extension: extMatch ? extMatch[1] : '',
        folder: folder || '',
      },
      riskLevel: 'low',
      confidence: 0.88,
      usedAiRouter: false,
      emotion: 'thinking',
    };
  }

  // 8.5. Safe Song / Video Media Download
  if (
    /(?:\bdownload\b|ডাউনলোড|\bnamaw\b|\bnamao\b)/i.test(cleaned) &&
    (/(?:https?:\/\/|youtube|yt|song|gan|gaan|music|audio|video|mp3|mp4|track|clip)/i.test(
      cleaned
    ) ||
      /গান|ভিডিও|অডিও|মিউজিক/.test(cleaned))
  ) {
    const urlMatch = /(https?:\/\/[^\s]+)/i.exec(cleaned)?.[1] || '';
    const isAudio =
      /\b(?:song|gan|gaan|music|audio|mp3|m4a)\b|গান|অডিও|মিউজিক/i.test(cleaned) &&
      !/\b(?:video|mp4)\b|ভিডিও/i.test(cleaned);
    const query = extractMediaDownloadQuery(cleaned, urlMatch);
    if (!urlMatch && !query) {
      if (!chatMode) {
        return {
          kind: 'clarification',
          intent: 'DOWNLOAD_MEDIA',
          parameters: {},
          riskLevel: 'medium',
          confidence: 0.85,
          usedAiRouter: false,
          clarificationBangla: 'কোন গান বা ভিডিও ডাউনলোড করতে চাচ্ছো? নাম বা লিংকটা বলো।',
          emotion: 'thinking',
        };
      }
    } else {
      return {
        kind: 'tool',
        toolName: 'DOWNLOAD_MEDIA',
        intent: 'DOWNLOAD_MEDIA',
        parameters: {
          url: urlMatch,
          query,
          mediaType: isAudio ? 'audio' : 'video',
        },
        riskLevel: 'medium',
        confidence: 0.94,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
  }

  // 8.6. Play Song / Music / Video (local Music/Downloads or automatic YouTube/Spotify fallback)
  if (
    (/(?:\b(?:play|sunao|shunao|shuna|chalao|chala|bajao)\b|প্লে|শোনাও|বাজাও|চালাও)/i.test(
      cleaned
    ) &&
      /(?:\b(?:song|songs|gan|gaan|music|audio|track)\b|গান|অডিও|মিউজিক)/i.test(cleaned)) ||
    (/(?:\b(?:video|videos)\b|ভিডিও)/i.test(cleaned) &&
      /(?:\b(?:play|chalao|dekho)\b|প্লে|চালাও|দেখো)/i.test(cleaned))
  ) {
    const isVideo = /\b(?:video|videos)\b|ভিডিও/i.test(cleaned);
    const preferredSource: 'auto' | 'local' | 'youtube' | 'spotify' = /\bspotify\b|স্পটিফাই/i.test(
      cleaned
    )
      ? 'spotify'
      : /\b(?:youtube|yt|online)\b|ইউটিউব|অনলাইন/i.test(cleaned)
        ? 'youtube'
        : /\b(?:offline|local|pc|computer|downloads?|music\s*folder)\b|পিসি|অফলাইন|ফোল্ডার/i.test(
              cleaned
            )
          ? 'local'
          : 'auto';

    return {
      kind: 'tool',
      toolName: 'PLAY_MEDIA',
      intent: 'PLAY_MEDIA',
      parameters: {
        query: extractMediaPlayQuery(cleaned),
        mediaType: isVideo ? 'video' : 'audio',
        preferredSource,
        preferredBrowser: extractBrowserPreference(cleaned),
      },
      riskLevel: 'low',
      confidence: 0.95,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

  // 9. Window controls (supports named app OR active window, plus fullscreen & small screen)
  if (
    /(?:\bfull\s*screen\b|\bfullscreen\b|ফুল\s*স্ক্রিন|বড়\s*স্ক্রিন|\bboro\s*screen\b)/i.test(
      cleaned
    )
  ) {
    const app = extractAppName(cleaned) || 'active';
    return {
      kind: 'tool',
      toolName: 'MANAGE_WINDOW',
      intent: 'MANAGE_WINDOW',
      parameters: { action: 'fullscreen', application: app },
      riskLevel: 'low',
      confidence: 0.95,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }
  if (
    /(?:\b(?:soto|choto|chhoto|small)\s*screen\b|\brestore\s*(?:window|screen)?\b|ছোট\s*স্ক্রিন|উইন্ডো\s*ছোট)/i.test(
      cleaned
    )
  ) {
    const app = extractAppName(cleaned) || 'active';
    return {
      kind: 'tool',
      toolName: 'MANAGE_WINDOW',
      intent: 'MANAGE_WINDOW',
      parameters: { action: 'small_screen', application: app },
      riskLevel: 'low',
      confidence: 0.95,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }
  if (/মিনিমাইজ|\bminimize\b|\bminimal\b/i.test(cleaned)) {
    const app = extractAppName(cleaned) || 'active';
    return {
      kind: 'tool',
      toolName: 'MANAGE_WINDOW',
      intent: 'MANAGE_WINDOW',
      parameters: { action: 'minimize', application: app },
      riskLevel: 'low',
      confidence: 0.94,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }
  if (/ম্যাক্সিমাইজ|\bmaximize\b/i.test(cleaned)) {
    const app = extractAppName(cleaned) || 'active';
    return {
      kind: 'tool',
      toolName: 'MANAGE_WINDOW',
      intent: 'MANAGE_WINDOW',
      parameters: { action: 'maximize', application: app },
      riskLevel: 'low',
      confidence: 0.94,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

  // 9.5. Browser / Website Launching (e.g. YouTube, Google, Facebook, URLs, search in browser)
  const matchedSite = KNOWN_SITES.find((s) => s.rx.test(cleaned));
  const explicitUrlMatch = /(https?:\/\/[^\s]+|\b[a-z0-9-]{2,}\.(?:com|org|net|io|bd|dev|tv|ai)(?:\/[^\s]*)?)/i.exec(
    cleaned
  );
  const hasOpenOrBrowseVerb =
    /চালু\s*করো|খোলো|খুলো|ওপেন|ঢোকো|ঢুকো|যাও|দেখো|সার্চ|চালাও|\bchalu(?:\s*koro)?\b|\bkhulo\b|\bkholo\b|\bopen\b|\blaunch\b|\bvisit\b|\bgo\s+to\b|\bsearch\b|\bdhuko\b|\bduko\b|\bjao\b|\bjaw\b|\bdekho\b|\bchalao\b/i.test(
      cleaned
    );
  if ((matchedSite || explicitUrlMatch) && hasOpenOrBrowseVerb) {
    const preferredBrowser = extractBrowserPreference(cleaned);
    if (explicitUrlMatch) {
      return {
        kind: 'tool',
        toolName: 'OPEN_WEBSITE',
        intent: 'OPEN_WEBSITE',
        parameters: {
          urlOrSite: explicitUrlMatch[1],
          preferredBrowser,
        },
        riskLevel: 'low',
        confidence: 0.96,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
    if (matchedSite) {
      const searchQuery = extractWebsiteSearchQuery(cleaned, matchedSite.site);
      return {
        kind: 'tool',
        toolName: 'OPEN_WEBSITE',
        intent: 'OPEN_WEBSITE',
        parameters: {
          urlOrSite: matchedSite.site,
          searchQuery,
          preferredBrowser,
        },
        riskLevel: 'low',
        confidence: 0.97,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
  }

  // 10. Application Open / Close
  if (/বন্ধ\s*করো|ক্লোজ|\bbondho(?:\s*koro)?\b|\bbandho(?:\s*koro)?\b|\bclose\b/i.test(cleaned)) {
    const app = extractAppName(cleaned);
    if (app) {
      return {
        kind: 'tool',
        toolName: 'CLOSE_APPLICATION',
        intent: 'CLOSE_APPLICATION',
        parameters: { application: app },
        riskLevel: 'medium',
        confidence: 0.93,
        usedAiRouter: false,
        emotion: 'surprised',
      };
    }
  }
  if (
    /চালু\s*করো|খোলো|খুলো|ওপেন|\bchalu(?:\s*koro)?\b|\bkhulo\b|\bkholo\b|\bopen\b|\blaunch\b|\bstart\b/i.test(
      cleaned
    )
  ) {
    const app = extractAppName(cleaned);
    if (app) {
      return {
        kind: 'tool',
        toolName: 'OPEN_APPLICATION',
        intent: 'OPEN_APPLICATION',
        parameters: { application: app },
        riskLevel: 'low',
        confidence: 0.96,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
    if (!chatMode) {
      return {
        kind: 'clarification',
        intent: 'OPEN_APPLICATION',
        parameters: {},
        riskLevel: 'low',
        confidence: 0.85,
        usedAiRouter: false,
        clarificationBangla: 'তুমি কোন অ্যাপ বা ফাইলটা খুলতে চাচ্ছো? নামটা একটু বলো।',
        emotion: 'thinking',
      };
    }
  }

  return null;
}

/**
 * Tier 2: Compact structured JSON AI fallback (only invoked when local parser finds no clear match).
 */
async function routeViaCompactAi(commandText: string): Promise<ParsedIntentDecision> {
  const keys = getGeminiKeyPool();
  if (keys.length === 0) {
    return {
      kind: 'unsupported',
      intent: 'UNSUPPORTED',
      parameters: {},
      riskLevel: 'low',
      confidence: 0,
      usedAiRouter: false,
      clarificationBangla:
        'এই কমান্ডটা আমি এখনো বুঝতে পারিনি। যেমন: "Chrome চালু করো", "Downloads folder খোলো", "RAM কত ব্যবহার হচ্ছে?" বা "Screenshot নাও" বলতে পারো।',
      emotion: 'thinking',
    };
  }

  const settings = getSettings();
  const compactTools = listRegisteredPcTools()
    .map((t) => `${t.name} (${t.riskLevel}): ${t.description}`)
    .join('\n');

  const memory = MemoryContextBuilder.build({
    query: commandText,
    memoryEnabled: settings.memory_enabled,
    defaultBudgetTokens: 120,
    skipAudit: true,
  });

  const prompt = `Select ONE approved Windows PC tool in strict JSON ONLY. Never output shell scripts or code.
Approved tools:
${compactTools}

${memory.contextText ? `Relevant memory:\n${memory.contextText}\n` : ''}
User Bangladeshi Bengali / Banglish / English command: "${commandText}"

Return ONLY valid JSON:
{"intent":"TOOL_NAME_OR_CLARIFY_OR_UNSUPPORTED","parameters":{},"risk_level":"low|medium|high","clarification_bangla":null}`;

  for (const apiKey of keys) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const res = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          maxOutputTokens: 220,
        },
      });

      const raw = (res.text || '').trim();
      const parsed = JSON.parse(raw) as {
        intent?: string;
        parameters?: Record<string, unknown>;
        risk_level?: PcRiskLevel;
        clarification_bangla?: string | null;
      };

      const intentName = String(parsed.intent || '').trim();
      if (intentName === 'CLARIFY' || parsed.clarification_bangla) {
        return {
          kind: 'clarification',
          intent: 'CLARIFY',
          parameters: {},
          riskLevel: 'low',
          confidence: 0.7,
          usedAiRouter: true,
          clarificationBangla:
            parsed.clarification_bangla || 'তুমি কোন কাজটা করতে চাচ্ছো, আরেকটু পরিষ্কার করে বলবে কি?',
          emotion: 'thinking',
        };
      }

      const registered = getRegisteredPcTool(intentName);
      if (registered) {
        return {
          kind: 'tool',
          toolName: registered.name,
          intent: registered.intent,
          parameters: parsed.parameters && typeof parsed.parameters === 'object' ? parsed.parameters : {},
          riskLevel: registered.riskLevel,
          confidence: 0.85,
          usedAiRouter: true,
          emotion: 'happy',
        };
      }
      break;
    } catch {
      // try next key on failure
    }
  }

  return {
    kind: 'unsupported',
    intent: 'UNSUPPORTED',
    parameters: {},
    riskLevel: 'low',
    confidence: 0,
    usedAiRouter: true,
    clarificationBangla:
      'দুঃখিত, এই কমান্ডটা আমার নিরাপদ পিসি কন্ট্রোল তালিকায় নেই বা ঠিক বুঝতে পারিনি।',
    emotion: 'thinking',
  };
}

function shouldTryChatPcFallback(rawText: string): boolean {
  const cleaned = stripWakeWord(rawText);
  if (!cleaned || cleaned.length > 150 || isEducationalOrCodingQuestion(cleaned)) {
    return false;
  }
  const hasPcCue =
    /\b(?:pc|computer|laptop|windows|speaker|volum(?:e)?|sound|awaj|aowaj|screenshot|folder|downloads?|desktop|documents?|app|chrome|edge|firefox|vscode|notepad|calculator|vlc|spotify|shutdown|restart|lock|battery|ram|cpu|disk|youtube|yt|google|facebook|browser|website|tab|window|screen|fullscreen|minimal|minimize|maximize|soto|choto|small|song|songs|gan|gaan|music|video|audio|mp3|mp4|pdf|software|large|junk|clutter|duplicate|unnecessary)\b|ভলিউম|সাউন্ড|আওয়াজ|আওয়াজ|স্ক্রিনশট|স্ক্রিন|ফোল্ডার|কম্পিউটার|পিসি|অ্যাপ|ব্যাটারি|ইউটিউব|গুগল|ফেসবুক|ব্রাউজার|ওয়েবসাইট|ট্যাব|উইন্ডো|মিনিমাইজ|ফুল\s*স্ক্রিন|ছোট\s*স্ক্রিন|গান|ভিডিও|মিউজিক|সফটওয়্যার|পিডিএফ|অপ্রয়োজনীয়|ডুপ্লিকেট|বড়\s*ফাইল/i.test(
      cleaned
    );
  const hasActionVerb =
    /\b(?:koro|kor|dao|daw|nao|naw|khulo|kholo|chalu|bondho|bandho|barao|baraw|barai|komao|komaw|komai|banao|banaw|gujhiye|guchiye|sajao|sajiye|check|open|close|increase|decrease|mute|unmute|lock|shutdown|restart|take|download|namaw|namao|minimize|minimal|maximize|fullscreen|dhuko|duko|jao|jaw|chalao|chala|search|watch|play|sunao|shunao|shuna|bajao|organize|sort|scan|clean|find)\b|করো|দাও|নাও|খোলো|খুলো|চালু|বন্ধ|বাড়াও|বাড়াও|কমাও|চেক|বানাও|গুছিয়ে|সাজিয়ে|সাজাও|ডাউনলোড|মিনিমাইজ|ম্যাক্সিমাইজ|ঢুকো|যাও|চালাও|প্লে|শোনাও|বাজাও|খুঁজে|দেখাও/i.test(
      cleaned
    );
  return hasPcCue && hasActionVerb;
}

function tryMatchPendingConfirmationReply(text: string): boolean | null {
  const clean = stripWakeWord(text).replace(/[.!?।,\s]+$/g, '').trim();
  if (!clean) return null;
  if (
    /^(?:হ্যাঁ|হাঁ|জি|অবশ্যই|ঠিক\s*আছে|হয়ে\s*যাক|করো|দাও|haan|ha|haa|ji|yes|yep|yeah|ok|okay|sure|approve|confirm|koro|dao)$/i.test(
      clean
    )
  ) {
    return true;
  }
  if (
    /^(?:না|নাহ|না\s*থাক|বাতিল|বাদ\s*দাও|বন্ধ\s*করো|no|nah|na|cancel|reject|abort|thak)$/i.test(
      clean
    )
  ) {
    return false;
  }
  return null;
}

/**
 * Executes a PC control command detected inside a regular Chat message,
 * returning null when the message is ordinary conversation so normal AI chat runs untouched.
 */
export async function tryProcessChatPcCommand(
  text: string
): Promise<PcControlCommandResponse | null> {
  const pendingLatest = getLatestPendingConfirmation();
  if (pendingLatest) {
    const decisionReply = tryMatchPendingConfirmationReply(text);
    if (decisionReply !== null) {
      return resolvePendingPcConfirmation({
        confirmationId: pendingLatest.id,
        approved: decisionReply,
      });
    }
  }

  const localDecision = parseLocalBengaliIntent(text, { chatMode: true });
  let decision: ParsedIntentDecision | null = localDecision;

  if (!decision && shouldTryChatPcFallback(text)) {
    const aiDecision = await routeViaCompactAi(text);
    if (aiDecision.kind === 'tool') {
      decision = aiDecision;
    }
  }

  if (!decision || decision.kind === 'unsupported') {
    return null;
  }

  if (decision.kind === 'tool' && decision.toolName === 'EMERGENCY_STOP') {
    const res = triggerEmergencyStop();
    return {
      ok: true,
      status: 'aborted',
      toolName: 'EMERGENCY_STOP',
      intent: 'EMERGENCY_STOP',
      riskLevel: 'high',
      emotion: 'caring',
      bengaliResponse: 'জরুরি স্টপ চালু করেছি! সব অটোমেশন সাথে সাথে বন্ধ করা হয়েছে।',
      data: res,
    };
  }

  if (decision.kind === 'clarification' || !decision.toolName) {
    return {
      ok: true,
      status: 'clarification',
      intent: decision.intent,
      riskLevel: 'low',
      emotion: decision.emotion,
      needsClarification: true,
      usedAiRouter: decision.usedAiRouter,
      bengaliResponse:
        decision.clarificationBangla || 'তুমি কী করতে চাচ্ছো আরেকটু পরিষ্কার করে বলবে কি?',
    };
  }

  return runPcToolWithSecurity({
    toolName: decision.toolName,
    rawParams: decision.parameters,
    source: 'chat',
    usedAiRouter: decision.usedAiRouter,
  });
}

/**
 * Full 10-step Bangladeshi Bengali PC Command Processing Pipeline:
 * Text -> Local NLU (0 tokens) -> Optional Compact AI Intent Router -> Allowlist Validation ->
 * Permission Check -> Safe Execution -> Verify -> Natural Bengali Response + SQLite Audit Log.
 */
export async function processBanglaPcCommand(params: {
  text: string;
  source?: 'voice' | 'chat' | 'ui';
}): Promise<PcControlCommandResponse> {
  const source = params.source || 'voice';
  const localDecision = parseLocalBengaliIntent(params.text, { chatMode: false });
  const decision = localDecision ?? (await routeViaCompactAi(params.text));

  if (decision.kind === 'tool' && decision.toolName === 'EMERGENCY_STOP') {
    const res = triggerEmergencyStop();
    return {
      ok: true,
      status: 'aborted',
      toolName: 'EMERGENCY_STOP',
      intent: 'EMERGENCY_STOP',
      riskLevel: 'high',
      emotion: 'caring',
      bengaliResponse: 'জরুরি স্টপ চালু করেছি! সব অটোমেশন সাথে সাথে বন্ধ করা হয়েছে।',
      data: res,
    };
  }

  if (decision.kind === 'clarification' || decision.kind === 'unsupported' || !decision.toolName) {
    return {
      ok: decision.kind === 'clarification',
      status: 'clarification',
      intent: decision.intent,
      riskLevel: 'low',
      emotion: decision.emotion,
      needsClarification: true,
      usedAiRouter: decision.usedAiRouter,
      bengaliResponse:
        decision.clarificationBangla || 'তুমি কী করতে চাচ্ছো আরেকটু পরিষ্কার করে বলবে কি?',
    };
  }

  return runPcToolWithSecurity({
    toolName: decision.toolName,
    rawParams: decision.parameters,
    source,
    usedAiRouter: decision.usedAiRouter,
  });
}
