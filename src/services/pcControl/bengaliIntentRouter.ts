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
  { rx: /\bbrave(?:\s*browser)?\b|ব্রেভ(?:\s*ব্রাউজার)?/i, app: 'brave' },
  { rx: /\b(vscode|vs code|visual studio code)\b|ভিএস কোড/i, app: 'vscode' },
  { rx: /\bandroid\s*studio\b|অ্যান্ড্রয়েড\s*স্টুডিও|অ্যান্ড্রয়েড\s*স্টুডিও/i, app: 'android studio' },
  { rx: /\bnotepad\b|নোটপ্যাড/i, app: 'notepad' },
  { rx: /\b(calculator|calc)\b|ক্যালকুলেটর/i, app: 'calculator' },
  { rx: /\bpaint\b|পেইন্ট/i, app: 'paint' },
  { rx: /\b(explorer|file explorer|this pc)\b|এক্সপ্লোরার|ফাইল\s*এক্সপ্লোরার/i, app: 'explorer' },
  { rx: /\b(cmd|command\s*prompt)\b|সিএমডি|কমান্ড\s*প্রম্পট/i, app: 'cmd' },
  { rx: /\b(powershell|pwsh)\b|পাওয়ারশেল|পাওয়ারশেল/i, app: 'powershell' },
  { rx: /\b(windows\s*terminal|terminal|wt)\b|টার্মিনাল/i, app: 'terminal' },
  { rx: /\b(?:windows\s*)?settings\b|সেটিংস/i, app: 'settings' },
  { rx: /\b(?:microsoft|windows|ms)\s*store\b|মাইক্রোসফট\s*স্টোর/i, app: 'microsoft store' },
  { rx: /\btask\s*manager\b|টাস্ক\s*ম্যানেজার/i, app: 'task manager' },
  { rx: /\bsnipping\s*tool\b|স্লিপিং\s*টুল|স্নিপিং\s*টুল/i, app: 'snipping tool' },
  { rx: /\bcamera\b|ক্যামেরা/i, app: 'camera' },
  { rx: /\bphotos\b/i, app: 'photos' },
  { rx: /\b(?:windows\s*)?clock\b|ক্লক/i, app: 'clock' },
  { rx: /\bvlc\b/i, app: 'vlc' },
  { rx: /\bspotify\b|স্পটিফাই/i, app: 'spotify' },
  { rx: /\bdiscord\b|ডিসকর্ড/i, app: 'discord' },
  { rx: /\b(word|winword)\b/i, app: 'word' },
  { rx: /\bexcel\b/i, app: 'excel' },
  { rx: /\bpowerpoint\b/i, app: 'powerpoint' },
  { rx: /\btelegram\b|টেলিগ্রাম/i, app: 'telegram' },
  { rx: /\bwhatsapp\b|হোয়াটসঅ্যাপ|হোয়াটসঅ্যাপ/i, app: 'whatsapp' },
  { rx: /\b(?:adobe\s*)?photoshop\b|ফটোশপ/i, app: 'photoshop' },
  { rx: /\b(?:microsoft\s*)?teams\b|টিমস/i, app: 'teams' },
  { rx: /\bzoom\b|জুম/i, app: 'zoom' },
  { rx: /\bobsidian\b|অবসিডিয়ান|অবসিডিয়ান/i, app: 'obsidian' },
  { rx: /\bnotion\b|নোশন/i, app: 'notion' },
  { rx: /\bcapcut\b|ক্যাপকট/i, app: 'capcut' },
  { rx: /\bobs(?:\s*studio)?\b/i, app: 'obs' },
];

const NON_APP_WORDS = new Set([
  'source',
  'license',
  'code',
  'script',
  'function',
  'complexity',
  'react',
  'js',
  'javascript',
  'typescript',
  'html',
  'css',
  'ai',
  'chat',
  'new',
  'this',
  'that',
  'it',
  'up',
  'down',
  'on',
  'run',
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
  'windows',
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
  'youtobe',
  'utube',
  'youtub',
  'google',
  'facebook',
  'koro',
  'kor',
  'kore',
  'dao',
  'daw',
  'nao',
  'naw',
  'kholo',
  'khulo',
  'khule',
  'chalu',
  'bondho',
  'bandho',
  'open',
  'launch',
  'start',
  'close',
  'er',
  'e',
  'te',
  'ta',
  'ti',
  'ase',
  'ache',
  'ki',
  'kiki',
  'kon',
  'sob',
  'shob',
  'list',
  'yt-dlp',
  'ytdlp',
  'sudio',
  'files',
  'folders',
  'format',
  'formate',
  'amar',
  'amr',
  'my',
  'the',
  'a',
  'an',
  'ekta',
  'akta',
  'please',
  'plz',
  'kono',
  'kon',
  'কোন',
  'কী',
  'কি',
  'একটা',
  'কোনো',
  'আমার',
  'সব',
  'কিছু',
  'ফাইল',
  'ফোল্ডার',
  'ভলিউম',
  'সাউন্ড',
  'গান',
  'ভিডিও',
  'অ্যাপ',
  'টা',
  'টি',
  'প্লিজ',
  'কম্পিউটার',
  'পিসি',
]);

const HARD_NON_APP_TOKENS = new Set([
  'source',
  'license',
  'code',
  'script',
  'function',
  'complexity',
  'react',
  'javascript',
  'typescript',
  'html',
  'css',
  'folder',
  'file',
  'tab',
  'tabs',
]);

function extractAppName(text: string): string | null {
  for (const item of APP_KEYWORDS) {
    if (item.rx.test(text)) return item.app;
  }

  const strippedPrefix = text
    .replace(
      /^(?:(?:amar|amr|my|ei|ekta|akta|please|plz|pc|computer|laptop|windows|আমার|একটা|কোনো|প্লিজ|পিসিতে|কম্পিউটারে|ল্যাপটপে)\s+(?:te|e|এ)?\s*)+/i,
      ''
    )
    .trim();

  const suffixVerbMatch =
    /^([a-zA-Z0-9\u0980-\u09FF._+-]+(?:\s+[a-zA-Z0-9\u0980-\u09FF._+-]+){0,3}?)(?:\s+(?:ta|টা|ti|টি|app|অ্যাপ))?\s+(?:চালু(?:\s*(?:করো|করে\s*দাও))?|খোলো|খুলো|খুলে\s*দাও|ওপেন(?:\s*(?:করো|করে\s*দাও))?|অন\s*করো|রান\s*করো|বন্ধ(?:\s*করো)?|ক্লোজ|মিনিমাইজ|ম্যাক্সিমাইজ|khulo|kholo|khule\s*dao|chalu(?:\s*kore\s*dao|\s*koro)?|open(?:\s*kore\s*dao)?|launch(?:\s*kore\s*dao)?|start(?:\s*koro)?|on\s*koro|run\s*koro|bondho(?:\s*koro)?|bandho(?:\s*koro)?|close)(?=$|[\s.,!?।])/i.exec(
      strippedPrefix
    );

  const prefixVerbMatch =
    /(?:^|\s)(?:open|launch|start|run|close|minimize|maximize|switch to)\s+(?:the\s+|my\s+)?([a-zA-Z0-9\u0980-\u09FF._+-]+(?:\s+[a-zA-Z0-9\u0980-\u09FF._+-]+){0,2}?)(?:\s+(?:app|apps|ta|ti|টা|টি|অ্যাপ|please|plz|koro|kor|kore\s*dao|dao))?(?:[.!?।,\s]*)$/i.exec(
      strippedPrefix
    );

  const rawCandidate = (suffixVerbMatch?.[1] || prefixVerbMatch?.[1] || '').trim();
  if (!rawCandidate) return null;

  const cleanedTokens = rawCandidate
    .split(/\s+/)
    .map((t) => t.replace(/^[.,!?"'|`]+|[.,!?"'|`]+$/g, '').trim())
    .filter(Boolean);

  while (
    cleanedTokens.length > 0 &&
    ['amar', 'amr', 'my', 'the', 'a', 'an', 'ekta', 'akta', 'pc', 'te', 'e', 'আমার', 'একটা'].includes(
      cleanedTokens[0].toLowerCase()
    )
  ) {
    cleanedTokens.shift();
  }
  while (
    cleanedTokens.length > 0 &&
    ['app', 'apps', 'ta', 'ti', 'টা', 'টি', 'অ্যাপ', 'please', 'plz'].includes(
      cleanedTokens[cleanedTokens.length - 1].toLowerCase()
    )
  ) {
    cleanedTokens.pop();
  }

  if (cleanedTokens.length === 0) return null;
  if (cleanedTokens.some((t) => HARD_NON_APP_TOKENS.has(t.toLowerCase()))) return null;
  if (cleanedTokens.length === 1 && NON_APP_WORDS.has(cleanedTokens[0].toLowerCase())) {
    return null;
  }
  if (cleanedTokens.every((t) => NON_APP_WORDS.has(t.toLowerCase()))) {
    return null;
  }

  return cleanedTokens.join(' ');
}

function extractFolderAlias(text: string): string | null {
  const absPathMatch = /([a-zA-Z]:\\[^\s"'|<>]+|\/(?:home|Users)\/[^\s"'|<>]+)/.exec(text);
  if (absPathMatch) return absPathMatch[1].trim();
  const hasExplicitFolderWord = /ফোল্ডার|\bfolder\b/i.test(text);
  const hasStreamingOrMediaActionCue =
    /\b(?:youtube|youtobe|utube|you\s*tube|youtub|yt|spotify|auto[\s-]*play|play|chalao|chala|sunao|shunao|bajao|download|namaw|namao)\b|https?:\/\/|ইউটিউব|স্পটিফাই|অটো[\s-]*প্লে|প্লে|চালাও|শোনাও|বাজাও|ডাউনলোড/i.test(
      text
    );
  if (/\bdownloads?\b|ডাউনলোডস?/i.test(text)) return 'Downloads';
  if (/\bdesktop\b|ডেস্কটপ/i.test(text)) return 'Desktop';
  if (/\bdocuments?\b|ডকুমেন্টস?/i.test(text)) return 'Documents';
  if (/\bvideos?\b|ভিডিও/i.test(text)) {
    // Avoid mistaking "ছবি, PDF, ভিডিও ও সফটওয়্যার" category list or "YouTube video auto play" for the Videos folder
    if (
      (hasExplicitFolderWord || !hasStreamingOrMediaActionCue) &&
      !/গুছিয়ে|সাজাও|অর্গানাইজ|বড়|অপ্রয়োজনীয়|pdf|সফটওয়্যার|\borganize\b|\bsort\b/i.test(text)
    ) {
      return 'Videos';
    }
  }
  if (/\bpictures?\b/i.test(text) && (hasExplicitFolderWord || !hasStreamingOrMediaActionCue)) {
    return 'Pictures';
  }
  if (
    /ছবি/i.test(text) &&
    (hasExplicitFolderWord || !hasStreamingOrMediaActionCue) &&
    !/গুছিয়ে|সাজাও|অর্গানাইজ|pdf|ভিডিও|সফটওয়্যার|\borganize\b/i.test(text)
  ) {
    return 'Pictures';
  }
  if (
    /\bmusic\b|গান/i.test(text) &&
    (hasExplicitFolderWord || !hasStreamingOrMediaActionCue) &&
    !/গুছিয়ে|সাজাও|অর্গানাইজ/i.test(text)
  ) {
    return 'Music';
  }
  if (/অনুমোদিত\s*ফোল্ডার|\bapproved\s*folder\b/i.test(text)) return 'অনুমোদিত ফোল্ডার';
  return null;
}

function extractOrganizeTargets(text: string): {
  isAll: boolean;
  folders: string[];
  singleFolder: string | null;
} {
  const wantsAll =
    /(?:সব(?:গুলো)?\s*(?:ফোল্ডার|ফাইল|কিছু)|সকল\s*(?:কিছু|ফাইল|ফোল্ডার)|পুরো\s*(?:পিসি|কম্পিউটার)|\b(?:all\s+(?:folders?|files?)|everything|sob\s*(?:folder|folders|file|files|kisu|kichu)|sokol\s*(?:kisu|kichu|file|folder)|pc\s*er\s*sob)\b)/i.test(
      text
    );
  if (wantsAll) {
    return { isAll: true, folders: [], singleFolder: 'all' };
  }

  const absPathMatch = /([a-zA-Z]:\\[^\s"'|<>]+|\/(?:home|Users)\/[^\s"'|<>]+)/.exec(text);
  if (absPathMatch) {
    const p = absPathMatch[1].trim();
    return { isAll: false, folders: [p], singleFolder: p };
  }

  const found: string[] = [];
  if (/\bdownloads?\b|ডাউনলোডস?/i.test(text)) found.push('Downloads');
  if (/\bdesktop\b|ডেস্কটপ/i.test(text)) found.push('Desktop');
  if (/\bdocuments?\b|ডকুমেন্টস?/i.test(text)) found.push('Documents');

  const looksLikeCategoryBreakdown =
    /ছবি.*ভিডিও|ভিডিও.*সফটওয়্যার|pdf.*ভিডিও|\b(?:images?|pdfs?|videos?|software)\b.*\band\b/i.test(
      text
    );
  if (
    (/\bvideos?\b|ভিডিও/i.test(text) && !looksLikeCategoryBreakdown) ||
    /(?:\bvideos?\b|ভিডিও)\s*(?:ফোল্ডার|folder)/i.test(text)
  ) {
    found.push('Videos');
  }
  if (
    ((/\bpictures?\b/i.test(text) || /ছবি/i.test(text)) && !looksLikeCategoryBreakdown) ||
    /(?:\bpictures?\b|ছবি)\s*(?:ফোল্ডার|folder)/i.test(text)
  ) {
    found.push('Pictures');
  }
  if (
    ((/\bmusic\b/i.test(text) || /গান/i.test(text)) && !looksLikeCategoryBreakdown) ||
    /(?:\bmusic\b|গান)\s*(?:ফোল্ডার|folder)/i.test(text)
  ) {
    found.push('Music');
  }

  if (found.length === 0) {
    const customNamedFolder =
      /([a-zA-Z0-9._-]{2,32})\s+(?:ফোল্ডার|folder)\b/i.exec(text)?.[1]?.trim() || '';
    if (
      customNamedFolder &&
      !['amar', 'amr', 'my', 'ei', 'this', 'the', 'sob', 'all', 'approved', 'আমার', 'এই', 'সব', 'অনুমোদিত'].includes(
        customNamedFolder.toLowerCase()
      )
    ) {
      found.push(customNamedFolder);
    }
  }

  if (found.length === 0 && /অনুমোদিত\s*ফোল্ডার|\bapproved\s*folder\b/i.test(text)) {
    found.push('অনুমোদিত ফোল্ডার');
  }

  return {
    isAll: false,
    folders: found,
    singleFolder: found.length === 1 ? found[0] : found.length > 1 ? 'multi' : null,
  };
}

function isEducationalOrCodingQuestion(text: string): boolean {
  return /\b(?:how\s+to|what\s+is|explain|complexity|algorithm|write\s+(?:a|an|me)?\s*(?:code|script|function)|javascript|typescript|react|css|html|sql)\b|কীভাবে|কিভাবে|কাকে\s*বলে|উদাহরণ|কোড\s*লিখে/i.test(
    text
  );
}

const KNOWN_SITES: Array<{ rx: RegExp; site: string }> = [
  { rx: /\b(?:youtube\s*music|yt\s*music)\b|ইউটিউব\s*মিউজিক/i, site: 'youtube music' },
  { rx: /\b(?:youtube|youtobe|utube|you\s*tube|youtub|yt)\b|ইউটিউব/i, site: 'youtube' },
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
    .replace(/\byt[-_\s]?dlp\b/gi, ' ')
    .replace(
      /\b(?:please|plz|ekta|akta|kono|amar|amr|jonno|theke|kore|koro|kor|dao|daw|na|song|songs|music|audio|sudio|video|videos|mp3|mp4|download|save|youtube|youtobe|utube|youtub|yt|tool|toolti|use|try|abr|abar|tmi|tumi|file|files|folder|folders|format|formate|e|te|to|er|r|in|on|from|a|an|the|this|that)\b/gi,
      ' '
    )
    .replace(
      /ডাউনলোড|গান|অডিও|ভিডিও|মিউজিক|ইউটিউব|থেকে|একটা|আমার|জন্য|করে|করো|দাও|প্লিজ|টুলটি|টুল|ব্যবহার|ফাইল|ফোল্ডার|ফরম্যাট|ফরম্যাটে|আবার|তুমি/g,
      ' '
    )
    .replace(/(?:^|\s)[-]+|[-]+(?:\s|$)/g, ' ')
    .replace(/[.,!?"'|`]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return q;
}

function extractMediaPlayQuery(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bauto[\s-]*play\b|অটো[\s-]*প্লে/gi, ' ')
    .replace(
      /\b(?:please|plz|ekta|akta|kono|amar|amr|jonno|theke|kore|koro|kor|dao|daw|na|te|e|on|in|from|a|the|song|songs|gan|gaan|music|audio|video|videos|track|play|open|launch|start|dekho|dekhao|chalao|chala|sunao|shunao|shuna|bajao|pc|computer|laptop|offline|local|online|youtube|youtobe|utube|youtub|yt|spotify|chrome|edge|firefox)\b/gi,
      ' '
    )
    .replace(
      /ডাউনলোড|গান|অডিও|ভিডিও|মিউজিক|ইউটিউব|স্পটিফাই|থেকে|একটা|কোনো|আমার|জন্য|করে|করো|দাও|ওপেন|খুলে|খুলো|খোলো|প্লে|চালাও|শোনাও|বাজাও|দেখো|দেখাও|প্লিজ|পিসি|কম্পিউটার|অফলাইন|অনলাইন/g,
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
    .replace(
      /\b(?:youtube|youtobe|utube|you\s*tube|youtub|yt|google|facebook|fb|github|wikipedia|daraz|chrome|edge|firefox)\b/gi,
      ' '
    )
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

function extractSmartTyperTargetApp(text: string): string {
  if (/\b(?:ms\s*word|winword|word)\b|ওয়ার্ড|ওয়ার্ড/i.test(text)) return 'word';
  if (/\bnotepad\b|নোটপ্যাড/i.test(text)) return 'notepad';
  if (/\bwhatsapp\b|হোয়াটসঅ্যাপ|হোয়াটসঅ্যাপ/i.test(text)) return 'whatsapp';
  if (/\bmessenger\b|মেসেঞ্জার/i.test(text)) return 'messenger';
  if (/\bgmail\b|জিমেইল/i.test(text)) return 'gmail';
  if (/\boutlook\b|আউটলুক/i.test(text)) return 'outlook';
  if (/\btelegram\b|টেলিগ্রাম/i.test(text)) return 'telegram';
  if (/\bdiscord\b|ডিসকর্ড/i.test(text)) return 'discord';
  if (/\bslack\b|স্ল্যাক/i.test(text)) return 'slack';
  if (/\bteams\b|টিমস/i.test(text)) return 'teams';
  if (/\bchrome\b|ক্রোম/i.test(text)) return 'chrome';
  if (/\bedge\b|\bmsedge\b|এজ/i.test(text)) return 'edge';
  if (/\bfirefox\b|ফায়ারফক্স|ফায়ারফক্স/i.test(text)) return 'firefox';
  return '';
}

function extractSmartTyperLanguage(text: string): 'auto' | 'bangla' | 'english' {
  if (/\b(?:in\s+english|english\s*(?:e|te|a)|ingrejite|ingraji)\b|ইংরেজিতে/i.test(text)) {
    return 'english';
  }
  if (/\b(?:in\s+bangla|bangla(?:y|te|e)|bengali)\b|বাংলায়|বাংলায়|বাংলাতে/i.test(text)) {
    return 'bangla';
  }
  return 'auto';
}

function looksLikeSmartContextTypeRequest(text: string): boolean {
  if (isEducationalOrCodingQuestion(text)) return false;
  if (
    /(?:^|\s)(?:কিভাবে|কীভাবে|কেমন\s*করে|ফরম্যাট\s*কী|নিয়ম\s*কী|kivabe|kemne|how\s+do\s+i|format\s+ki)/i.test(
      text
    ) &&
    !/টাইপ|পেস্ট|\btype\b|\bpaste\b/i.test(text)
  ) {
    return false;
  }

  const hasComposeNounOrVerb =
    /(?:লিখে|ড্রাফট|আবেদন(?:\s*পত্র)?|দরখাস্ত|মেসেজ|মেইল|ইমেইল|ই-মেইল|চিঠি|ছুটির|\b(?:message|msg|email|mail|application|letter|leave|apology|draft|note|likhe|likho)\b)/i.test(
      text
    );
  const hasTypeActionCue =
    /(?:টাইপ(?:\s*করে|\s*করো)?|বসিয়ে\s*দাও|সরাসরি\s*(?:লিখে|টাইপ)|আমার\s*হয়ে|লিখে\s*টাইপ|\b(?:type(?:\s*(?:it|koro|kore\s*dao|kor))?|auto[\s-]*type|likhe\s*type|likhe\s*dao|likhe\s*de|write\s+and\s+type|amar\s*hoye|on\s*my\s*behalf)\b)/i.test(
      text
    );
  const hasTargetContextCue =
    /(?:কার্সর|চ্যাট\s*বক্স|ওয়ার্ড|ওয়ার্ড|নোটপ্যাড|হোয়াটসঅ্যাপ|হোয়াটসঅ্যাপ|মেসেঞ্জার|জিমেইল|ব্রাউজার|\b(?:cursor|chat\s*box|word|notepad|whatsapp|messenger|gmail|outlook|telegram|discord|slack|teams|browser)\b)/i.test(
      text
    );

  if (hasComposeNounOrVerb && hasTypeActionCue) return true;
  if (
    hasTargetContextCue &&
    /(?:লিখে|টাইপ|ড্রাফট|\b(?:likhe|type|draft|compose|write)\b)/i.test(text) &&
    hasComposeNounOrVerb
  ) {
    return true;
  }
  return false;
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

  if (chatMode && (cleaned.length > 280 || isEducationalOrCodingQuestion(cleaned))) {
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
  const looksLikeMediaFileOrDownload =
    /(?:\b(?:file|files|list|video|videos|mp3|mp4|mkv|download|yt-dlp|ytdlp)\b|ফাইল|লিস্ট|তালিকা|ভিডিও|ডাউনলোড)/i.test(
      cleaned
    ) && !/ভলিউম|সাউন্ড|আওয়াজ|আওয়াজ|\bvolum(?:e)?\b|\bspeaker\b|\bmute\b|\bunmute\b/i.test(cleaned);
  if (
    !looksLikeMediaFileOrDownload &&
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

  // 2.5. Smart Screenshot & Receipt Vault (Scan or Natural Search before TAKE_SCREENSHOT)
  if (
    (/(?:ভল্ট|স্ক্রিনশটগুলো|রশিদগুলো|বিলগুলো)\s*(?:স্ক্যান|ট্যাগ|আপডেট|রিফ্রেশ)|\b(?:scan|reindex|refresh)\s+(?:my\s+)?(?:photo\s+|screenshot\s+)?vault\b/i.test(
      cleaned
    ) ||
      (/\bvault\b|ভল্ট/i.test(cleaned) && /স্ক্যান|ট্যাগ|\bscan\b|\btag\b/i.test(cleaned)))
  ) {
    return {
      kind: 'tool',
      toolName: 'SCAN_VAULT',
      intent: 'SCAN_VAULT',
      parameters: { runAiTagging: true },
      riskLevel: 'low',
      confidence: 0.96,
      usedAiRouter: false,
      emotion: 'thinking',
    };
  }

  const hasVaultCue =
    /(?:বিদ্যুৎ|কারেন্ট|গ্যাস|পানি|ওয়াইফাই|ওয়াইফাই|রশিদ|রসিদ|ভাউচার|রুটিন|সময়সূচি|সার্টিফিকেট|টিকিট|ভল্ট|রিসিট|\b(?:receipts?|invoices?|bills?|routines?|timetables?|vouchers?|vault)\b)/i.test(
      cleaned
    ) ||
    (/(?:স্ক্রিনশট|ছবি|\b(?:screenshots?|photos?|pics?)\b)/i.test(cleaned) &&
      /(?:গত|সপ্তাহ|মাস|আজকের|গতকাল|ওই|বিল|রশিদ|রুটিন|ক্লাস|বিকাশ|নগদ|ডকুমেন্ট|\b(?:last|yesterday|week|month|bill|receipt|routine|class|bkash|nagad|desco|dpdc|electricity|electric)\b)/i.test(
        cleaned
      ));
  const hasVaultLookupVerb =
    /(?:বের|খোঁজো|খুঁজে|খুজো|দেখাও|আনো|দাও|কোথায়|কোথায়|আছে\s*কিনা|\b(?:find|search|show|open|get|lookup|pull\s*up|where|ber\s*koro|dekhao|khojo|khujo)\b)/i.test(
      cleaned
    );
  const wantsNewCapture =
    /(?:স্ক্রিনশট\s*(?:নাও|তোলো|তুলো|নিন)|\btake\s+(?:a\s+)?screenshot\b|\bcapture\s+(?:the\s+)?screen\b)/i.test(
      cleaned
    );
  const wantsLiveScreenExplain =
    /(?:স্ক্রিন\s*দেখে|আমার\s*স্ক্রিন|স্ক্রিনে\s*কী|\bscreen\s*(?:dekhe|dekho|explain|translate|help|assist)\b)/i.test(
      cleaned
    );

  if (hasVaultCue && hasVaultLookupVerb && !wantsNewCapture && !wantsLiveScreenExplain) {
    return {
      kind: 'tool',
      toolName: 'SEARCH_VAULT',
      intent: 'SEARCH_VAULT',
      parameters: { query: cleaned, category: 'all' },
      riskLevel: 'low',
      confidence: 0.96,
      usedAiRouter: false,
      emotion: 'happy',
    };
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

  // 5.5. Smart Context Typer & Quick Email/Application Writer
  if (looksLikeSmartContextTypeRequest(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'SMART_CONTEXT_TYPE',
      intent: 'SMART_CONTEXT_TYPE',
      parameters: {
        topic: cleaned,
        language: extractSmartTyperLanguage(cleaned),
        targetApp: extractSmartTyperTargetApp(cleaned),
      },
      riskLevel: 'medium',
      confidence: 0.96,
      usedAiRouter: false,
      emotion: 'happy',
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
  const organizeTargets = extractOrganizeTargets(cleaned);
  const mentionsOrganize =
    /গুছিয়ে|গুঁছিয়ে|গুছাও|সাজিয়ে|সাজাও|অর্গানাইজ|আলাদা\s*ফোল্ডার|gujhiye|gujhao|guchiye|guchao|guchaw|sajao|sajaw|shajao|shajaw|sajiye|\borganize\b|\barrange\b|\btidy(?:\s+up)?\b|\bsort\s+(?:my\s+)?(?:files|downloads|folder|desktop|documents|everything)\b/i.test(
      cleaned
    );
  const mentionsClutterAudit =
    /(?:বড়(?:\s*ও)?\s*অপ্রয়োজনীয়|অপ্রয়োজনীয়|ডুপ্লিকেট|বাড়তি|জমে\s*থাকা|অদরকারি|বড়\s*ফাইল|জায়গা\s*(?:খালি|বাঁচা|দখল)|ক্লিন\s*আপ|\b(?:large|big|huge|unnecessary|junk|clutter|duplicate|unused|temp)\s*files?\b|\bstorage\s*audit\b|\bspace\s*(?:cleanup|clean|hog)\b)/i.test(
      cleaned
    );

  if (
    mentionsOrganize &&
    (organizeTargets.isAll ||
      organizeTargets.folders.length > 0 ||
      folder ||
      /ফোল্ডার|\bfolder\b|সফটওয়্যার|pdf|ছবি|ভিডিও|ফাইল|\bfiles?\b|সবকিছু|সকল/i.test(cleaned))
  ) {
    return {
      kind: 'tool',
      toolName: 'ORGANIZE_FOLDER',
      intent: 'ORGANIZE_FOLDER',
      parameters: organizeTargets.isAll
        ? { folder: 'all' }
        : organizeTargets.folders.length > 1
          ? { folder: 'multi', folders: organizeTargets.folders }
          : { folder: organizeTargets.singleFolder || folder || 'Downloads' },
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

  // 8.1. List Audio / Video Media Files on PC or inside a safe folder (BEFORE DOWNLOAD_MEDIA & SEARCH_FILES)
  const mentionsMediaKeyword =
    /\b(?:video|videos|audio|sudio|mp3|mp4|mkv|wav|m4a|song|songs|gan|gaan|music|tracks?|media)\b|ভিডিও|অডিও|গান|মিউজিক/i.test(
      cleaned
    );
  const mentionsMediaListQuestion =
    /(?:\b(?:ki\s*ki|kiki|kon\s*kon|ase|ache|list|talika|show|what|which)\b|কী\s*কী|কি\s*কি|কোন\s*কোন|আছে|তালিকা|লিস্ট|দেখাও|খুঁজে|পাওয়া)/i.test(
      cleaned
    );
  const hasExplicitHttpUrl = /https?:\/\//i.test(cleaned);
  const wantsPlayback =
    /(?:\b(?:play|sunao|shunao|shuna|chalao|chala|bajao)\b|প্লে|শোনাও|বাজাও|চালাও)/i.test(cleaned);
  const isMediaListingQuery =
    mentionsMediaKeyword &&
    mentionsMediaListQuestion &&
    !hasExplicitHttpUrl &&
    !wantsPlayback &&
    !/\bnamaw\b|\bnamao\b|ডাউনলোড\s*করো|\bdownload\s+https?:\/\//i.test(cleaned);

  if (isMediaListingQuery) {
    const wantsVideo = /\b(?:video|videos|mp4|mkv)\b|ভিডিও/i.test(cleaned);
    const wantsAudio =
      /\b(?:audio|sudio|mp3|wav|m4a|song|songs|gan|gaan|music)\b|অডিও|গান|মিউজিক/i.test(cleaned);
    const mediaType: 'audio' | 'video' | 'all' =
      wantsVideo && wantsAudio ? 'all' : wantsVideo ? 'video' : wantsAudio ? 'audio' : 'all';
    const targetFolder = folder && !['Videos', 'Music'].includes(folder) ? folder : '';
    return {
      kind: 'tool',
      toolName: 'LIST_MEDIA_FILES',
      intent: 'LIST_MEDIA_FILES',
      parameters: {
        mediaType,
        folder: targetFolder,
      },
      riskLevel: 'low',
      confidence: 0.96,
      usedAiRouter: false,
      emotion: 'happy',
    };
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
  const mentionsDownloadIntent =
    /(?:\b(?:download|namaw|namao|yt-dlp|ytdlp)\b|ডাউনলোড)/i.test(cleaned) &&
    (/(?:https?:\/\/|youtube|youtobe|yt|song|gan|gaan|music|audio|sudio|video|videos|mp3|mp4|track|clip|yt-dlp|ytdlp)/i.test(
      cleaned
    ) ||
      /গান|ভিডিও|অডিও|মিউজিক/.test(cleaned));

  if (mentionsDownloadIntent && !isMediaListingQuery) {
    const urlMatch = /(https?:\/\/[^\s]+)/i.exec(cleaned)?.[1] || '';
    const isAudio =
      /\b(?:song|gan|gaan|music|audio|sudio|mp3|m4a)\b|গান|অডিও|মিউজিক/i.test(cleaned) &&
      (!/\b(?:video|mp4)\b|ভিডিও/i.test(cleaned) || /\bto\s+(?:audio|sudio|mp3)\b/i.test(cleaned));
    const query = extractMediaDownloadQuery(cleaned, urlMatch);
    if (!urlMatch && !query) {
      return {
        kind: 'clarification',
        intent: 'DOWNLOAD_MEDIA',
        parameters: { mediaType: isAudio ? 'audio' : 'video' },
        riskLevel: 'medium',
        confidence: 0.88,
        usedAiRouter: false,
        clarificationBangla: 'কোন গান বা ভিডিও ডাউনলোড করবো? YouTube লিংক বা গানের/ভিডিওর নামটা দাও।',
        emotion: 'thinking',
      };
    }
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

  // 8.6. Play Song / Music / Video & YouTube Video Auto-Play
  const hasPlayVerb =
    /(?:\b(?:auto[\s-]*play|play|sunao|shunao|shuna|chalao|chala|bajao)\b|অটো[\s-]*প্লে|প্লে|শোনাও|বাজাও|চালাও)/i.test(
      cleaned
    );
  const mentionsYoutubePlatform =
    /\b(?:youtube|youtobe|utube|you\s*tube|youtub|yt)\b|ইউটিউব/i.test(cleaned);
  const explicitYoutubePlayUrl =
    /(https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\/\S+)/i.exec(cleaned)?.[1] || '';

  if (
    (hasPlayVerb &&
      /(?:\b(?:song|songs|gan|gaan|music|audio|track)\b|গান|অডিও|মিউজিক)/i.test(cleaned)) ||
    (/(?:\b(?:video|videos)\b|ভিডিও)/i.test(cleaned) &&
      /(?:\b(?:auto[\s-]*play|play|chalao|dekho)\b|অটো[\s-]*প্লে|প্লে|চালাও|দেখো)/i.test(cleaned)) ||
    ((mentionsYoutubePlatform || Boolean(explicitYoutubePlayUrl)) &&
      hasPlayVerb &&
      !/\bsearch\b|সার্চ/i.test(cleaned))
  ) {
    const wantsAudioExplicit =
      /\b(?:song|songs|gan|gaan|music|audio)\b|গান|অডিও|মিউজিক/i.test(cleaned) &&
      !/\b(?:video|videos)\b|ভিডিও/i.test(cleaned);
    const isVideo =
      /\b(?:video|videos)\b|ভিডিও/i.test(cleaned) ||
      ((mentionsYoutubePlatform || Boolean(explicitYoutubePlayUrl)) && !wantsAudioExplicit);
    const preferredSource: 'auto' | 'local' | 'youtube' | 'spotify' = /\bspotify\b|স্পটিফাই/i.test(
      cleaned
    )
      ? 'spotify'
      : mentionsYoutubePlatform || Boolean(explicitYoutubePlayUrl) || /\bonline\b|অনলাইন/i.test(cleaned)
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
        url: explicitYoutubePlayUrl,
        mediaType: isVideo ? 'video' : 'audio',
        preferredSource,
        preferredBrowser: extractBrowserPreference(cleaned),
        autoPlay: true,
      },
      riskLevel: 'low',
      confidence: 0.96,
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
    /চালু(?:\s*(?:করো|করে\s*দাও))?|খোলো|খুলো|খুলে\s*দাও|ওপেন(?:\s*করে\s*দাও)?|অন\s*করো|রান\s*করো|\bchalu(?:\s*kore\s*dao|\s*koro)?\b|\bkhulo\b|\bkholo\b|\bkhule\s*dao\b|\bopen(?:\s*kore\s*dao)?\b|\blaunch(?:\s*kore\s*dao)?\b|\bstart(?:\s*koro)?\b|\bon\s*koro\b|\brun\s*koro\b/i.test(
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
  if (!cleaned || cleaned.length > 200 || isEducationalOrCodingQuestion(cleaned)) {
    return false;
  }
  const hasPcCue =
    /\b(?:pc|computer|laptop|windows|speaker|volum(?:e)?|sound|awaj|aowaj|screenshot|receipt|bill|invoice|routine|vault|folder|downloads?|desktop|documents?|app|chrome|edge|firefox|vscode|notepad|word|whatsapp|messenger|gmail|calculator|vlc|spotify|shutdown|restart|lock|battery|ram|cpu|disk|youtube|youtobe|utube|yt|google|facebook|browser|website|tab|window|screen|fullscreen|minimal|minimize|maximize|soto|choto|small|song|songs|gan|gaan|music|video|audio|sudio|mp3|mp4|pdf|software|large|junk|clutter|duplicate|unnecessary|leave|application|email|draft|cursor|everything|sokol|sob)\b|ভলিউম|সাউন্ড|আওয়াজ|আওয়াজ|স্ক্রিনশট|স্ক্রিন|বিল|রশিদ|রসিদ|রুটিন|ভল্ট|ছবি|ফোল্ডার|কম্পিউটার|পিসি|অ্যাপ|ব্যাটারি|ইউটিউব|গুগল|ফেসবুক|ব্রাউজার|ওয়েবসাইট|ট্যাব|উইন্ডো|মিনিমাইজ|ফুল\s*স্ক্রিন|ছোট\s*স্ক্রিন|গান|ভিডিও|মিউজিক|সফটওয়্যার|পিডিএফ|অপ্রয়োজনীয়|ডুপ্লিকেট|বড়\s*ফাইল|ছুটির|দরখাস্ত|আবেদন|কার্সর|ওয়ার্ড|নোটপ্যাড|সবকিছু|সকল/i.test(
      cleaned
    );
  const hasActionVerb =
    /\b(?:koro|kor|dao|daw|nao|naw|khulo|kholo|khule|chalu|bondho|bandho|barao|baraw|barai|komao|komaw|komai|banao|banaw|gujhiye|gujhao|guchiye|guchao|guchaw|sajao|sajaw|shajao|shajaw|sajiye|check|open|close|increase|decrease|mute|unmute|lock|shutdown|restart|take|download|namaw|namao|minimize|minimal|maximize|fullscreen|dhuko|duko|jao|jaw|chalao|chala|search|watch|play|autoplay|sunao|shunao|shuna|bajao|organize|arrange|tidy|sort|scan|clean|find|show|get|list|ase|ache|run|type|likhe|draft)\b|করো|দাও|নাও|খোলো|খুলো|খুলে|চালু|বন্ধ|বাড়াও|বাড়াও|কমাও|চেক|বানাও|গুছিয়ে|গুছাও|সাজিয়ে|সাজাও|ডাউনলোড|মিনিমাইজ|ম্যাক্সিমাইজ|ঢুকো|যাও|চালাও|অটো\s*প্লে|প্লে|শোনাও|বাজাও|খুঁজে|খোঁজো|খুজো|দেখাও|বের|আনো|আছে|তালিকা|লিস্ট|রান|টাইপ|লিখে/i.test(
      cleaned
    );
  return hasPcCue && hasActionVerb;
}

export interface ChatContextMessage {
  role: string;
  content: string;
  intent?: string | null;
}

function extractRecentMediaUrlFromHistory(recentMessages?: ChatContextMessage[]): string {
  if (!Array.isArray(recentMessages) || recentMessages.length === 0) return '';
  const tail = recentMessages.slice(-8).reverse();
  for (const m of tail) {
    if (m.role !== 'user') continue;
    const match = /(https?:\/\/[^\s<>)"']+)/i.exec(m.content || '');
    if (match?.[1]) return match[1].replace(/[.,!?"']+$/, '');
  }
  return '';
}

function hasRecentDownloadConversationContext(recentMessages?: ChatContextMessage[]): boolean {
  if (!Array.isArray(recentMessages) || recentMessages.length === 0) return false;
  return recentMessages.slice(-6).some(
    (m) =>
      m.intent === 'pc:DOWNLOAD_MEDIA' ||
      /\b(?:download|yt-dlp|ytdlp|youtu\.be|youtube|video\s*format|audio\s*format|sudio|mp3|mp4)\b|ডাউনলোড/i.test(
        m.content || ''
      )
  );
}

function hasRecentFileListContext(recentMessages?: ChatContextMessage[]): boolean {
  if (!Array.isArray(recentMessages) || recentMessages.length === 0) return false;
  return recentMessages.slice(-5).some(
    (m) =>
      m.intent === 'pc:SEARCH_FILES' ||
      m.intent === 'pc:LIST_MEDIA_FILES' ||
      /\b(?:video|audio|file|files|list)\b|ভিডিও|অডিও|ফাইল|লিস্ট/i.test(m.content || '')
  );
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
  text: string,
  recentMessages?: ChatContextMessage[]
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

  const cleaned = normalizeBanglaDigits(stripWakeWord(text));

  // Follow-up: "list ta dao" / "full list dao" right after a file/media query
  if (
    /^(?:full\s+|sob\s+)?(?:list|talika)(?:\s*ta)?\s*(?:dao|daw|dekhao|show)?$/i.test(cleaned) &&
    hasRecentFileListContext(recentMessages)
  ) {
    return runPcToolWithSecurity({
      toolName: 'LIST_MEDIA_FILES',
      rawParams: { mediaType: 'all', folder: '' },
      source: 'chat',
      usedAiRouter: false,
    });
  }

  // Follow-up: user pasted bare media URL or format ("video format e", "audio format e", "tmi koro") during a download thread
  const recentUrl = extractRecentMediaUrlFromHistory(recentMessages);
  const directUrlInText = /(https?:\/\/(?:www\.)?(?:youtube\.com|youtu\.be|vimeo\.com)\S+)/i.exec(
    cleaned
  )?.[1];
  const isFollowUpDownloadDirective =
    /^(?:to\s+)?(?:video|audio|sudio|mp3|mp4)(?:\s*(?:file|format(?:\s*e|\s*a)?))?$/i.test(
      cleaned
    ) ||
    /^(?:tmi|tumi)\s*koro$/i.test(cleaned) ||
    /^(?:abr|abar)\s*try\s*koro$/i.test(cleaned);

  const recentUserRequestedAudio = Boolean(
    recentMessages
      ?.slice(-4)
      .reverse()
      .find((m) => m.role === 'user' && /\b(?:audio|sudio|mp3|video|mp4)\b|অডিও|ভিডিও/i.test(m.content || ''))
      ?.content.match(/\b(?:audio|sudio|mp3)\b|অডিও/i)
  );

  if (directUrlInText && hasRecentDownloadConversationContext(recentMessages) && cleaned === directUrlInText) {
    return runPcToolWithSecurity({
      toolName: 'DOWNLOAD_MEDIA',
      rawParams: {
        url: directUrlInText,
        query: '',
        mediaType: recentUserRequestedAudio ? 'audio' : 'video',
      },
      source: 'chat',
      usedAiRouter: false,
    });
  }

  if (isFollowUpDownloadDirective && recentUrl && hasRecentDownloadConversationContext(recentMessages)) {
    const wantsAudio = /\b(?:audio|sudio|mp3)\b/i.test(cleaned);
    const wantsVideo = /\b(?:video|mp4)\b/i.test(cleaned);
    return runPcToolWithSecurity({
      toolName: 'DOWNLOAD_MEDIA',
      rawParams: {
        url: recentUrl,
        query: '',
        mediaType: wantsAudio ? 'audio' : wantsVideo ? 'video' : recentUserRequestedAudio ? 'audio' : 'video',
      },
      source: 'chat',
      usedAiRouter: false,
    });
  }

  const localDecision = parseLocalBengaliIntent(text, { chatMode: true });
  let decision: ParsedIntentDecision | null = localDecision;

  if (
    decision &&
    decision.kind === 'clarification' &&
    decision.intent === 'DOWNLOAD_MEDIA' &&
    recentUrl
  ) {
    decision = {
      kind: 'tool',
      toolName: 'DOWNLOAD_MEDIA',
      intent: 'DOWNLOAD_MEDIA',
      parameters: {
        url: recentUrl,
        query: '',
        mediaType: decision.parameters.mediaType === 'audio' ? 'audio' : 'video',
      },
      riskLevel: 'medium',
      confidence: 0.92,
      usedAiRouter: false,
      emotion: 'happy',
    };
  }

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
