import { GoogleGenAI } from '@google/genai';
import { getGeminiKeyPool, getSettings } from '../../../database/db.ts';
import type { PcControlCommandResponse, PcRiskLevel } from '../../types/kitsu.ts';
import { MemoryContextBuilder } from '../memory/MemoryContextBuilder.ts';
import { triggerEmergencyStop } from './securityEngine.ts';
import {
  getRegisteredPcTool,
  listRegisteredPcTools,
  runPcToolWithSecurity,
} from './toolRegistry.ts';
import type { ParsedIntentDecision } from './types.ts';

function stripWakeWord(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:hey\s+|ok\s+)?(?:kitsu|কিৎসু|কিটসু)[,\s:!?-]*/i, '')
    .trim();
}

const APP_KEYWORDS: Array<{ rx: RegExp; app: string }> = [
  { rx: /\b(chrome|google chrome)\b|ক্রোম|গুগল ক্রোম/i, app: 'chrome' },
  { rx: /\b(edge|msedge)\b|এজ/i, app: 'edge' },
  { rx: /\bfirefox\b|ফায়ারফক্স|ফায়ারফক্স/i, app: 'firefox' },
  { rx: /\b(vscode|vs code|code)\b|ভিএস কোড/i, app: 'vscode' },
  { rx: /\bnotepad\b|নোটপ্যাড/i, app: 'notepad' },
  { rx: /\b(calculator|calc)\b|ক্যালকুলেটর/i, app: 'calculator' },
  { rx: /\bpaint\b|পেইন্ট/i, app: 'paint' },
  { rx: /\b(explorer|file explorer)\b|এক্সপ্লোরার/i, app: 'explorer' },
  { rx: /\bterminal\b|টার্মিনাল/i, app: 'terminal' },
  { rx: /\bvlc\b/i, app: 'vlc' },
  { rx: /\bspotify\b|স্পটিফাই/i, app: 'spotify' },
  { rx: /\bdiscord\b|ডিসকর্ড/i, app: 'discord' },
];

function extractAppName(text: string): string | null {
  for (const item of APP_KEYWORDS) {
    if (item.rx.test(text)) return item.app;
  }
  const m =
    /(?:open|launch|start|close|minimize|maximize|switch to)\s+([a-zA-Z0-9._-]{2,30})/i.exec(
      text
    ) ||
    /([a-zA-Z0-9._-]{2,30})\s+(?:চালু|খোলো|খুলো|ওপেন|বন্ধ|ক্লোজ|মিনিমাইজ|ম্যাক্সিমাইজ)/i.exec(
      text
    );
  return m ? m[1].trim() : null;
}

function extractFolderAlias(text: string): string | null {
  if (/\bdownloads?\b|ডাউনলোডস?/i.test(text)) return 'Downloads';
  if (/\bdesktop\b|ডেস্কটপ/i.test(text)) return 'Desktop';
  if (/\bdocuments?\b|ডকুমেন্টস?/i.test(text)) return 'Documents';
  if (/\bpictures?\b|ছবি/i.test(text)) return 'Pictures';
  if (/\bmusic\b|গান/i.test(text)) return 'Music';
  if (/\bvideos?\b|ভিডিও/i.test(text)) return 'Videos';
  return null;
}

/**
 * Tier 1: Deterministic local Bangladeshi Bengali / Banglish / English command parser (0 AI tokens).
 */
export function parseLocalBengaliIntent(rawInput: string): ParsedIntentDecision | null {
  const cleaned = stripWakeWord(rawInput);
  if (!cleaned) {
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

  // 1. Emergency stop
  if (
    /emergency\s*stop|জরুরি\s*(?:স্টপ|বন্ধ)|সব\s*(?:অটোমেশন|কাজ)\s*(?:থামাও|বন্ধ\s*করো)|^থামো!?$/i.test(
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

  // 2. Volume / Audio control
  if (/ভলিউম|সাউন্ড|আওয়াজ|আওয়াজ|\bvolume\b|\bsound\b|\bmute\b|\bunmute\b/i.test(cleaned)) {
    if (/\bunmute\b|আনমিউট|সাউন্ড\s*অন/i.test(cleaned)) {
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
    if (/\bmute\b|মিউট|চুপ/i.test(cleaned)) {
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
    if (/কমা|কমিয়ে|কমিয়ে|নিচে|\bdown\b|\blower\b|\bdecrease\b/i.test(cleaned)) {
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
    if (/বাড়া|বাড়া|বাড়িয়ে|বাড়িয়ে|উপরে|\bup\b|\braise\b|\bincrease\b/i.test(cleaned)) {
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
        parameters: { action: 'set', amount: Number(numMatch[1]) },
        riskLevel: 'low',
        confidence: 0.92,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
  }

  // 3. Screenshot & Screen awareness
  if (/স্ক্রিনশট|\bscreenshot\b|স্ক্রিন\s*(?:ছবি|ক্যাপচার)/i.test(cleaned)) {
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
  if (/কোন\s*উইন্ডো|অ্যাক্টিভ\s*উইন্ডো|\bactive\s*window\b/i.test(cleaned)) {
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
  if (/\bram\b|র‍্যাম|র্যাম|মেমোরি\s*(?:কত|ব্যবহার|স্ট্যাটাস)/i.test(cleaned)) {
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
  if (/\bcpu\b|প্রসেসর|সিপিইউ/i.test(cleaned)) {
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
  if (/\bdisk\b|\bstorage\b|ডিস্ক|স্টোরেজ|জায়গা\s*খালি/i.test(cleaned)) {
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
  if (/\bbattery\b|ব্যাটারি|চার্জ\s*কত/i.test(cleaned)) {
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
  if (/\bnetwork\b|\binternet\b|\bwifi\b|ইন্টারনেট|নেটওয়ার্ক|নেটওয়ার্ক|ওয়াইফাই/i.test(cleaned)) {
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
  if (/কয়টা\s*বাজে|কয়টা\s*বাজে|সময়\s*কত|সময়\s*কত|\btime\b|তারিখ/i.test(cleaned)) {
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
  if (/কী\s*কী\s*অ্যাপ\s*চলছে|কোন\s*অ্যাপ\s*চলছে|রানিং\s*অ্যাপ|\brunning\s*apps\b/i.test(cleaned)) {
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
  if (/\bprocess(?:es)?\b|প্রসেস/i.test(cleaned)) {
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
  if (/সিস্টেম\s*(?:স্ট্যাটাস|অবস্থা)|\bsystem\s*(?:status|info|overview)\b/i.test(cleaned)) {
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
  if (/শাটডাউন|কম্পিউটার\s*বন্ধ|\bshut\s*down\b/i.test(cleaned)) {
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
  if (/রিস্টার্ট|\brestart\b|\breboot\b/i.test(cleaned)) {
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
  if (/\bsleep\b|স্লিপ\s*মোড/i.test(cleaned)) {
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
  if (/স্ক্রিন\s*লক|\block\s*(?:pc|screen|computer)\b/i.test(cleaned)) {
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
  if (/কপি\s*করো|\bcopy\b/i.test(cleaned) && !/ফাইল|file/i.test(cleaned)) {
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
  if (/পেস্ট\s*করো|\bpaste\b/i.test(cleaned)) {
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

  // 7. Folder open / organize / search
  const folder = extractFolderAlias(cleaned);
  if (folder && /গুছিয়ে|সাজাও|অর্গানাইজ|\borganize\b/i.test(cleaned)) {
    return {
      kind: 'tool',
      toolName: 'ORGANIZE_FOLDER',
      intent: 'ORGANIZE_FOLDER',
      parameters: { folder },
      riskLevel: 'medium',
      confidence: 0.95,
      usedAiRouter: false,
      emotion: 'thinking',
    };
  }
  if (/ফোল্ডার|\bfolder\b/i.test(cleaned) && /খোলো|খুলো|ওপেন|\bopen\b|দেখাও/i.test(cleaned)) {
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
  if (folder && /খোলো|খুলো|ওপেন|\bopen\b/i.test(cleaned)) {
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

  // 8. File search by query/extension
  if (/ফাইল\s*(?:খোঁজো|খুজো|সার্চ)|\bsearch\s*files?\b|\bfind\s*files?\b/i.test(cleaned)) {
    const extMatch = /\.([a-z0-9]{2,6})\b/i.exec(cleaned);
    const stripped = cleaned
      .replace(/ফাইল\s*(?:খোঁজো|খুজো|সার্চ)|\bsearch\s*files?\b|\bfind\s*files?\b/gi, '')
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

  // 9. Window control
  if (/মিনিমাইজ|\bminimize\b/i.test(cleaned)) {
    const app = extractAppName(cleaned);
    if (app) {
      return {
        kind: 'tool',
        toolName: 'MANAGE_WINDOW',
        intent: 'MANAGE_WINDOW',
        parameters: { action: 'minimize', application: app },
        riskLevel: 'low',
        confidence: 0.92,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
  }
  if (/ম্যাক্সিমাইজ|\bmaximize\b/i.test(cleaned)) {
    const app = extractAppName(cleaned);
    if (app) {
      return {
        kind: 'tool',
        toolName: 'MANAGE_WINDOW',
        intent: 'MANAGE_WINDOW',
        parameters: { action: 'maximize', application: app },
        riskLevel: 'low',
        confidence: 0.92,
        usedAiRouter: false,
        emotion: 'happy',
      };
    }
  }

  // 10. Application Open / Close
  if (/বন্ধ\s*করো|ক্লোজ|\bclose\b/i.test(cleaned)) {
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
  if (/চালু\s*করো|খোলো|খুলো|ওপেন|\bopen\b|\blaunch\b|\bstart\b/i.test(cleaned)) {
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
User Bangladeshi Bengali command: "${commandText}"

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
  const localDecision = parseLocalBengaliIntent(params.text);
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
