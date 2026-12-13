import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { getGeminiKeyPool, getSettings } from '../../../database/db.ts';
import { MemoryContextBuilder } from '../memory/MemoryContextBuilder.ts';
import { listRunningApps } from './appController.ts';
import { getActiveWindowInfo } from './screenController.ts';
import { isSensitiveTextInput } from './securityEngine.ts';

export type SmartTyperLanguage = 'auto' | 'bangla' | 'english';
export type SmartTyperContextKind = 'document' | 'email' | 'chat' | 'general';
export type SmartTyperCategory =
  | 'sick_leave'
  | 'casual_leave'
  | 'apology_delay'
  | 'work_update'
  | 'thank_you'
  | 'general_formal';

export interface SmartTyperDraftResult {
  ok: boolean;
  draftText: string;
  subject?: string;
  language: 'bangla' | 'english';
  contextKind: SmartTyperContextKind;
  category: SmartTyperCategory;
  targetApp?: string;
  targetWindowTitle?: string;
  targetProcessName?: string;
  targetPid?: number;
  usedAi: boolean;
  errorBangla?: string;
}

const TARGET_APP_PROCESS_HINTS: Record<string, string[]> = {
  word: ['winword', 'word'],
  notepad: ['notepad'],
  whatsapp: ['whatsapp'],
  messenger: ['messenger'],
  telegram: ['telegram'],
  discord: ['discord'],
  teams: ['teams', 'ms-teams'],
  slack: ['slack'],
  outlook: ['outlook', 'olk'],
  gmail: ['gmail', 'chrome', 'msedge', 'firefox', 'brave'],
  chrome: ['chrome'],
  edge: ['msedge', 'edge'],
  firefox: ['firefox'],
  code: ['code'],
  vscode: ['code'],
};

export function resolveSmartTyperLanguage(
  requestedLang: string | undefined,
  topic: string
): 'bangla' | 'english' {
  const req = String(requestedLang || '').trim().toLowerCase();
  if (req === 'english' || req === 'en') return 'english';
  if (req === 'bangla' || req === 'bengali' || req === 'bn') return 'bangla';

  if (/\b(?:in\s+english|english\s*(?:e|te|a)|ingrejite|ingraji)\b|ইংরেজিতে|ইংরেজি/i.test(topic)) {
    return 'english';
  }
  if (/\b(?:in\s+bangla|bangla(?:y|te|e)|bengali)\b|বাংলায়|বাংলায়|বাংলাতে/i.test(topic)) {
    return 'bangla';
  }

  if (/[\u0980-\u09FF]/.test(topic)) {
    return 'bangla';
  }

  if (
    /\b(?:amar|amr|hoye|chuti|dorkhasto|abedon|sir|boss|likhe|type\s+kore\s+dao|koro|dao|ajke|kal|osustho|oshustho)\b/i.test(
      topic
    )
  ) {
    return 'bangla';
  }

  return 'english';
}

export function detectSmartTyperContextKind(params: {
  explicitContext?: string;
  targetApp?: string;
  windowTitle?: string;
  processName?: string;
  topic: string;
}): SmartTyperContextKind {
  const explicit = String(params.explicitContext || '').trim().toLowerCase();
  if (explicit === 'document' || explicit === 'email' || explicit === 'chat' || explicit === 'general') {
    return explicit;
  }

  const combinedMeta = `${params.targetApp || ''} ${params.windowTitle || ''} ${params.processName || ''}`.toLowerCase();
  const topicLower = params.topic.toLowerCase();

  if (
    /\b(?:gmail|outlook|thunderbird|mail|inbox|compose)\b/i.test(combinedMeta) ||
    /\b(?:email|e-mail|mail|gmail)\b|ইমেইল|ই-মেইল|মেইল/i.test(topicLower)
  ) {
    return 'email';
  }

  if (
    /\b(?:winword|word|notepad|wordpad|libreoffice|soffice|docs|google docs)\b/i.test(combinedMeta) ||
    /দরখাস্ত|আবেদন(?:\s*পত্র)?|চিঠি|\b(?:application|letter|formal\s+doc)\b/i.test(topicLower)
  ) {
    return 'document';
  }

  if (
    /\b(?:whatsapp|messenger|telegram|discord|slack|teams)\b/i.test(combinedMeta) ||
    /\b(?:chat|chat\s*box|dm|message|msg|sms)\b|চ্যাট\s*বক্স|মেসেজ/i.test(topicLower)
  ) {
    return 'chat';
  }

  return 'general';
}

export function detectSmartTyperCategory(topic: string): SmartTyperCategory {
  if (
    /\b(?:sick|fever|ill|unwell|doctor|medical|health|osustho|oshustho|jor|jor)\b|অসুস্থ|জ্বর|শরীর\s*খারাপ|ডাক্তার/i.test(
      topic
    )
  ) {
    return 'sick_leave';
  }
  if (/\b(?:leave|chuti|chhuti|absent|off\s*day|vacation|holiday)\b|ছুটি|ছুটির|অনুপস্থিত/i.test(topic)) {
    return 'casual_leave';
  }
  if (
    /\b(?:late|delay|sorry|apolog(?:y|ize)|excuse|deri|maaf|maf)\b|দেরি|দুঃখিত|ক্ষমা|মাপ/i.test(
      topic
    )
  ) {
    return 'apology_delay';
  }
  if (
    /\b(?:update|progress|status|report|completed|finished|submitted|deadline)\b|আপডেট|রিপোর্ট|প্রগ্রেস|কাজ\s*শেষ/i.test(
      topic
    )
  ) {
    return 'work_update';
  }
  if (/\b(?:thank|thanks|grateful|dhonnobad)\b|ধন্যবাদ|কৃতজ্ঞ/i.test(topic)) {
    return 'thank_you';
  }
  return 'general_formal';
}

function detectRecipientRole(topic: string): 'teacher' | 'boss' | 'colleague' | 'general' {
  if (
    /\b(?:teacher|professor|lecturer|principal|headmaster|madam|ma'am|sir)\b|শিক্ষক|প্রিন্সিপাল|অধ্যক্ষ|স্যার|ম্যাডাম/i.test(
      topic
    )
  ) {
    return /\bboss\b|\bmanager\b|বস|ম্যানেজার/i.test(topic) ? 'boss' : 'teacher';
  }
  if (/\b(?:boss|manager|supervisor|lead|hr|director)\b|বস|ম্যানেজার|সুপারভাইজার|অফিস/i.test(topic)) {
    return 'boss';
  }
  if (/\b(?:client|colleague|team|friend|bhai|apu)\b|টিম|ক্লায়েন্ট|সহকর্মী/i.test(topic)) {
    return 'colleague';
  }
  return 'general';
}

function formatTodayDate(lang: 'bangla' | 'english'): string {
  const now = new Date();
  if (lang === 'bangla') {
    return now.toLocaleDateString('bn-BD', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }
  return now.toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function buildDeterministicFormalDraft(params: {
  topic: string;
  language: 'bangla' | 'english';
  contextKind: SmartTyperContextKind;
  category: SmartTyperCategory;
}): { draftText: string; subject?: string } {
  const role = detectRecipientRole(params.topic);
  const { language, contextKind, category } = params;

  if (language === 'bangla') {
    const salutation =
      role === 'boss'
        ? 'আসসালামু আলাইকুম স্যার,'
        : role === 'teacher'
          ? 'আসসালামু আলাইকুম স্যার/ম্যাডাম,'
          : role === 'colleague'
            ? 'আসসালামু আলাইকুম,'
            : 'আসসালামু আলাইকুম স্যার,';

    let subject = 'জরুরি অবহিতকরণ প্রসঙ্গে';
    let coreBody = '';

    if (category === 'sick_leave') {
      subject = 'অসুস্থতার কারণে ছুটির আবেদন';
      coreBody =
        role === 'teacher'
          ? 'বিনীত নিবেদন এই যে, হঠাৎ শারীরিক অসুস্থতার কারণে আজ আমি ক্লাসে উপস্থিত থাকতে পারছি না। এমতাবস্থায়, আমাকে আজকের দিনের জন্য ছুটি মঞ্জুর করে বাধিত করার বিনীত অনুরোধ জানাচ্ছি। সুস্থ হয়ে ওঠা মাত্রই আমি নিয়মিত ক্লাসে অংশগ্রহণ করবো এবং প্রয়োজনীয় পড়াশোনা সম্পন্ন করে নেবো।'
          : 'বিনীত নিবেদন এই যে, হঠাৎ শারীরিক অসুস্থতার কারণে আজ আমার পক্ষে অফিসে উপস্থিত হয়ে কাজ করা সম্ভব হচ্ছে না। তাই আমাকে আজকের দিনের জন্য ছুটি মঞ্জুর করার বিনীত অনুরোধ জানাচ্ছি। জরুরি কোনো প্রয়োজন হলে ফোনে যোগাযোগ করা যাবে এবং আমি দ্রুত সুস্থ হয়ে কাজে যোগ দেবো।';
    } else if (category === 'casual_leave') {
      subject = 'ছুটির আবেদন প্রসঙ্গে';
      coreBody =
        role === 'teacher'
          ? 'বিনীত নিবেদন এই যে, একটি জরুরি ব্যক্তিগত ও পারিবারিক কাজের কারণে আজ আমি ক্লাসে উপস্থিত থাকতে পারছি না। অতএব, আমাকে আজকের দিনের জন্য ছুটি প্রদান করে বাধিত করার অনুরোধ জানাচ্ছি।'
          : 'বিনীত নিবেদন এই যে, একটি জরুরি ব্যক্তিগত ও পারিবারিক প্রয়োজনের কারণে আজ আমার ছুটির প্রয়োজন। অনুগ্রহ করে আমাকে আজকের দিনের ছুটি মঞ্জুর করার জন্য অনুরোধ জানাচ্ছি। আমার চলমান জরুরি কাজগুলো যথাসময়ে সমন্বয় করে রাখা হয়েছে।';
    } else if (category === 'apology_delay') {
      subject = 'সময়মতো উপস্থিত হতে না পারার জন্য দুঃখপ্রকাশ';
      coreBody =
        'অত্যন্ত দুঃখের সাথে জানাচ্ছি যে, অনিবার্য কিছু পরিস্থিতির কারণে আজ নির্ধারিত সময়ে উপস্থিত হতে / কাজটি সম্পন্ন করতে কিছুটা বিলম্ব হচ্ছে। সাময়িক এই অসুবিধার জন্য আমি আন্তরিকভাবে দুঃখিত। খুব দ্রুতই আমি বিষয়টি সম্পন্ন করে আপনাকে অবহিত করছি।';
    } else if (category === 'work_update') {
      subject = 'কাজের অগ্রগতি সম্পর্কে আপডেট';
      coreBody =
        'সম্মানপূর্বক জানাচ্ছি যে, নির্ধারিত কাজটির মূল অংশ ইতোমধ্যে সম্পন্ন হয়েছে এবং বাকি অংশের চূড়ান্ত যাচাইয়ের কাজ চলছে। নির্ধারিত সময়ের মধ্যেই সম্পূর্ণ কাজটি আপনাকে বুঝিয়ে দিতে পারবো বলে আশা করছি। কোনো পরিবর্তনের প্রয়োজন হলে অনুগ্রহ করে জানাবেন।';
    } else if (category === 'thank_you') {
      subject = 'আন্তরিক ধন্যবাদ ও কৃতজ্ঞতা জ্ঞাপন';
      coreBody =
        'আপনার মূল্যবান সময়, সহযোগিতা ও দিকনির্দেশনার জন্য আন্তরিক ধন্যবাদ ও কৃতজ্ঞতা প্রকাশ করছি। আপনার এই সহায়তা আমার কাজটি সুন্দরভাবে সম্পন্ন করতে বিশেষভাবে সাহায্য করেছে।';
    } else {
      subject = 'গুরুত্বপূর্ণ বার্তা প্রসঙ্গে';
      coreBody = `সম্মানপূর্বক জানাচ্ছি যে, "${params.topic.trim()}" বিষয়ে আপনার সদয় দৃষ্টি আকর্ষণ করছি। অনুগ্রহ করে বিষয়টি বিবেচনা করে প্রয়োজনীয় দিকনির্দেশনা প্রদান করলে কৃতজ্ঞ থাকবো।`;
    }

    if (contextKind === 'document') {
      const recipientLine =
        role === 'teacher'
          ? 'বরাবর,\nশ্রদ্ধেয় শিক্ষক / অধ্যক্ষ মহোদয়,'
          : 'বরাবর,\nম্যানেজার / দায়িত্বপ্রাপ্ত মহোদয়,';
      return {
        subject,
        draftText: [
          `তারিখ: ${formatTodayDate('bangla')}`,
          '',
          recipientLine,
          '',
          `বিষয়: ${subject}।`,
          '',
          'মহোদয়,',
          coreBody,
          '',
          'অতএব, অনুগ্রহপূর্বক বিষয়টি সদয় বিবেচনা করার বিনীত অনুরোধ জানাচ্ছি।',
          '',
          'বিনীত নিবেদক,',
          'আপনার বিশ্বস্ত',
        ].join('\n'),
      };
    }

    if (contextKind === 'email') {
      return {
        subject,
        draftText: [
          `Subject: ${subject}`,
          '',
          salutation,
          '',
          coreBody,
          '',
          'ধন্যবাদান্তে,',
          'বিনীত',
        ].join('\n'),
      };
    }

    // Chat / General concise formal message
    const chatOpening = `${salutation}\n${coreBody}\n\nধন্যবাদ।`;
    return { subject, draftText: chatOpening };
  }

  // English polished formal templates
  const enSalutation =
    role === 'boss'
      ? 'Dear Sir/Manager,'
      : role === 'teacher'
        ? 'Respected Sir/Madam,'
        : role === 'colleague'
          ? 'Hello,'
          : 'Dear Sir/Madam,';

  let subject = 'Formal Notice';
  let body = '';

  if (category === 'sick_leave') {
    subject = 'Application for Sick Leave';
    body =
      role === 'teacher'
        ? 'I am writing to respectfully inform you that I am unwell today and unable to attend class. I kindly request you to grant me leave for today. I will catch up on all missed lessons as soon as I recover.'
        : 'I am writing to inform you that I am feeling unwell today and will not be able to attend work. Kindly grant me sick leave for today. I will remain reachable by phone for any urgent matters and resume duties promptly upon recovery.';
  } else if (category === 'casual_leave') {
    subject = 'Request for Leave';
    body =
      role === 'teacher'
        ? 'I respectfully wish to inform you that due to an urgent personal matter, I will be unable to attend class today. Kindly grant me leave for today.'
        : 'I am writing to request leave for today due to an urgent personal commitment. I have ensured that my immediate responsibilities are covered and will resume regular work on the next working day.';
  } else if (category === 'apology_delay') {
    subject = 'Apologies for the Delay';
    body =
      'Please accept my sincere apologies for the slight delay due to unforeseen circumstances. I am actively working on this and will share the completed update shortly. Thank you for your patience and understanding.';
  } else if (category === 'work_update') {
    subject = 'Work Progress Update';
    body =
      'I would like to share a quick update on the assigned task. The primary milestones are complete, and I am currently finalizing the remaining checks to ensure timely delivery. Please let me know if you have any feedback.';
  } else if (category === 'thank_you') {
    subject = 'Thank You';
    body =
      'Thank you very much for your valuable time, guidance, and support. I truly appreciate your assistance and look forward to staying in touch.';
  } else {
    subject = 'Important Message';
    body = `I am writing regarding: ${params.topic.trim()}. I would kindly appreciate your review and guidance on this matter at your convenience.`;
  }

  if (contextKind === 'document') {
    return {
      subject,
      draftText: [
        `Date: ${formatTodayDate('english')}`,
        '',
        enSalutation,
        '',
        `Subject: ${subject}`,
        '',
        body,
        '',
        'Thank you for your kind consideration.',
        '',
        'Sincerely,',
      ].join('\n'),
    };
  }

  if (contextKind === 'email') {
    return {
      subject,
      draftText: [`Subject: ${subject}`, '', enSalutation, '', body, '', 'Best regards,'].join('\n'),
    };
  }

  return {
    subject,
    draftText: `${enSalutation}\n\n${body}\n\nThank you.`,
  };
}

function cleanAiDraftOutput(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:text|markdown|txt)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

async function tryGenerateAiDraft(params: {
  topic: string;
  language: 'bangla' | 'english';
  contextKind: SmartTyperContextKind;
  targetWindowTitle?: string;
}): Promise<string | null> {
  const keys = getGeminiKeyPool();
  if (keys.length === 0) return null;

  const settings = getSettings();
  const memory = MemoryContextBuilder.build({
    query: `${params.topic} user name job school`,
    memoryEnabled: settings.memory_enabled,
    defaultBudgetTokens: 80,
    skipAudit: true,
  });

  const formatGuide =
    params.contextKind === 'document'
      ? 'Format as a clean formal letter/application with Date, Recipient line, Subject, greeting, formal body, and closing.'
      : params.contextKind === 'email'
        ? 'Format as a clean professional email starting with "Subject: ...", then greeting, body, and sign-off.'
        : params.contextKind === 'chat'
          ? 'Format as a concise, polite, respectful chat message suitable for WhatsApp/Slack/Messenger (no letter headers or date lines).'
          : 'Format as a polite, clear, well-structured message ready to type directly into the user application.';

  const langGuide =
    params.language === 'bangla'
      ? 'Write in natural, polite, formal Bangladeshi Bengali (বাংলা লিপি). Do NOT include English translations or explanations.'
      : 'Write in clear, polite, professional English.';

  const prompt = [
    'You are drafting text to be typed directly into an external user application.',
    params.targetWindowTitle ? `Target active window: ${params.targetWindowTitle}` : '',
    memory.contextText ? `Known user profile context (use only if directly relevant for signature/role):\n${memory.contextText}` : '',
    langGuide,
    formatGuide,
    `User request: "${params.topic}"`,
    'CRITICAL RULES: Output ONLY the final ready-to-type text. No markdown fences, no commentary, no intro like "Here is the draft". Never invent or include passwords, API keys, or secrets.',
  ]
    .filter(Boolean)
    .join('\n\n');

  for (const apiKey of keys) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const response = await Promise.race([
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            maxOutputTokens: 650,
          },
        }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Draft timeout')), 8500)),
      ]);
      const cleaned = cleanAiDraftOutput(response.text || '');
      if (cleaned && cleaned.length >= 20 && !isSensitiveTextInput(cleaned)) {
        return cleaned.slice(0, 2800);
      }
    } catch {
      // try next key or deterministic template fallback
    }
  }
  return null;
}

async function resolveTargetWindowContext(targetApp?: string): Promise<{
  targetApp?: string;
  targetWindowTitle?: string;
  targetProcessName?: string;
  targetPid?: number;
}> {
  const cleanTargetApp = String(targetApp || '').trim().toLowerCase();
  if (process.platform !== 'win32') {
    return {
      targetApp: cleanTargetApp || undefined,
      targetWindowTitle: cleanTargetApp ? `${cleanTargetApp} (Active App)` : 'Active App',
    };
  }

  let activeTitle = '';
  let activeProcess = '';
  try {
    const fg = await getActiveWindowInfo();
    if (fg.ok) {
      activeTitle = fg.title || '';
      activeProcess = fg.processName || '';
    }
  } catch {
    // ignore foreground detection failure
  }

  if (cleanTargetApp) {
    try {
      const running = await listRunningApps();
      const hints = TARGET_APP_PROCESS_HINTS[cleanTargetApp] || [cleanTargetApp];
      const match = running.find((proc) =>
        hints.some(
          (h) =>
            proc.name.toLowerCase().includes(h) || proc.windowTitle.toLowerCase().includes(h)
        )
      );
      if (match) {
        return {
          targetApp: cleanTargetApp,
          targetWindowTitle: match.windowTitle || match.name,
          targetProcessName: match.name,
          targetPid: match.pid,
        };
      }
    } catch {
      // ignore process lookup error
    }
  }

  // If the foreground window is a desktop editor/chat app (not Kitsu itself), capture its info
  const isSelfBrowser = /kitsu/i.test(activeTitle);
  if (!isSelfBrowser && (activeTitle || activeProcess)) {
    return {
      targetApp: cleanTargetApp || activeProcess || undefined,
      targetWindowTitle: activeTitle || activeProcess || 'Active Window',
      targetProcessName: activeProcess || undefined,
    };
  }

  return {
    targetApp: cleanTargetApp || undefined,
    targetWindowTitle: cleanTargetApp || activeTitle || 'Active Window',
    targetProcessName: activeProcess || undefined,
  };
}

export async function composeSmartContextDraft(params: {
  topic: string;
  language?: string;
  targetApp?: string;
  contextKind?: string;
  preferAi?: boolean;
}): Promise<SmartTyperDraftResult> {
  const topic = String(params.topic || '').trim();
  if (!topic) {
    return {
      ok: false,
      draftText: '',
      language: 'bangla',
      contextKind: 'general',
      category: 'general_formal',
      usedAi: false,
      errorBangla: 'কী ধরনের মেসেজ বা দরখাস্ত লিখে টাইপ করতে হবে তা বলো।',
    };
  }

  if (isSensitiveTextInput(topic)) {
    return {
      ok: false,
      draftText: '',
      language: 'bangla',
      contextKind: 'general',
      category: 'general_formal',
      usedAi: false,
      errorBangla: 'নিরাপত্তার জন্য পাসওয়ার্ড, পিন বা সিক্রেট কী লিখে টাইপ করা অনুমোদিত নয়।',
    };
  }

  const winCtx = await resolveTargetWindowContext(params.targetApp);
  const language = resolveSmartTyperLanguage(params.language, topic);
  const contextKind = detectSmartTyperContextKind({
    explicitContext: params.contextKind,
    targetApp: winCtx.targetApp,
    windowTitle: winCtx.targetWindowTitle,
    processName: winCtx.targetProcessName,
    topic,
  });
  const category = detectSmartTyperCategory(topic);

  const fallback = buildDeterministicFormalDraft({
    topic,
    language,
    contextKind,
    category,
  });

  let draftText = fallback.draftText;
  let usedAi = false;

  if (params.preferAi !== false) {
    const aiDraft = await tryGenerateAiDraft({
      topic,
      language,
      contextKind,
      targetWindowTitle: winCtx.targetWindowTitle,
    });
    if (aiDraft) {
      draftText = aiDraft;
      usedAi = true;
    }
  }

  return {
    ok: true,
    draftText,
    subject: fallback.subject,
    language,
    contextKind,
    category,
    targetApp: winCtx.targetApp,
    targetWindowTitle: winCtx.targetWindowTitle,
    targetProcessName: winCtx.targetProcessName,
    targetPid: winCtx.targetPid,
    usedAi,
  };
}
