import {
  createAgentRunDb,
  deleteAgentRunDb,
  getAgentRunDb,
  listAgentRunsDb,
  updateAgentRunDb,
  updateAgentStepDb,
} from '../../../database/agentDb.ts';
import {
  addLog,
  createStickyNoteDb,
  createTask,
  getOrderedFailoverChain,
  getSettings,
} from '../../../database/db.ts';
import type {
  AgentActionType,
  AgentApprovalMode,
  AgentMissionPreset,
  AgentRunRecord,
  AgentStepRecord,
  AgentStepRisk,
  QuickActionCommandResult,
} from '../../types/kitsu.ts';
import { runAIChatStream } from '../ai/providerAdapter.ts';
import { fetchLiveNews, fetchLiveWeather } from '../info/liveWeatherNewsService.ts';
import {
  organizeSafeFolder,
  organizeSafeFoldersBatch,
} from '../pcControl/fileController.ts';
import { isEmergencyStopped } from '../pcControl/securityEngine.ts';
import { runPcToolWithSecurity } from '../pcControl/toolRegistry.ts';
import { scanAndIndexVaultFolders } from '../vault/screenshotVaultService.ts';

const MAX_AGENT_STEPS = 8;

export const AGENT_ACTION_RISK: Record<AgentActionType, AgentStepRisk> = {
  AUDIT_FOLDER_STORAGE: 'low',
  ORGANIZE_FOLDER: 'medium',
  SEARCH_FILES: 'low',
  LIST_MEDIA_FILES: 'low',
  CREATE_FOLDER: 'low',
  OPEN_FOLDER: 'low',
  OPEN_APPLICATION: 'low',
  OPEN_WEBSITE: 'low',
  CLOSE_APPLICATION: 'medium',
  VOLUME_CONTROL: 'low',
  MEDIA_KEY: 'low',
  GET_SYSTEM_OVERVIEW: 'low',
  LIST_RUNNING_APPS: 'low',
  LIST_PROCESSES: 'low',
  DELETE_FILE: 'high',
  CREATE_TASK: 'low',
  CREATE_NOTE: 'low',
  START_TIMER: 'low',
  FETCH_WEATHER: 'low',
  FETCH_NEWS: 'low',
  SCAN_VAULT: 'low',
  AI_SYNTHESIZE_REPORT: 'low',
};

const VALID_ACTIONS = new Set<string>(Object.keys(AGENT_ACTION_RISK));

export const AGENT_MISSION_PRESETS: AgentMissionPreset[] = [
  {
    id: 'organize_downloads',
    title: 'Downloads গুছিয়ে অডিট ও সামারি',
    subtitle: 'বড় ফাইল স্ক্যান, ক্যাটাগরি সাজানো (অনুমোদনসহ) এবং নোট সেভ',
    goal: 'আমার Downloads ফোল্ডার অডিট করো, ছবি/PDF/ভিডিও আলাদা ফোল্ডারে গুছিয়ে দাও (আগে অনুমতি নেবে), আর কী কী পেলে তার বাংলা সামারি নোট সেভ করো।',
    approvalMode: 'balanced',
  },
  {
    id: 'pc_health_diagnostic',
    title: 'পিসি হেলথ ও স্টোরেজ ডায়াগনস্টিক',
    subtitle: 'CPU/RAM/Disk, টপ প্রসেস এবং Downloads স্টোরেজ রিপোর্ট',
    goal: 'পিসির CPU, RAM, ডিস্ক ও টপ রানিং প্রসেস চেক করো, Downloads-এ বড়/অপ্রয়োজনীয় ফাইল খুঁজো এবং পুরো হেলথ রিপোর্ট তৈরি করো।',
    approvalMode: 'balanced',
  },
  {
    id: 'study_focus_mode',
    title: 'Study / Deep Work মোড সেটআপ',
    subtitle: 'ভলিউম ৩৫%, ২৫ মিনিট ফোকাস টাইমার এবং স্টাডি টাস্ক তৈরি',
    goal: 'Study Mode চালু করো: পিসির ভলিউম ৩৫% করো, ২৫ মিনিটের ফোকাস টাইমার চালু করো এবং আজকের Deep Work টাস্ক যোগ করো।',
    approvalMode: 'balanced',
  },
  {
    id: 'morning_briefing',
    title: 'সকালের ডেইলি ব্রিফিং ও নোট',
    subtitle: 'লাইভ আবহাওয়া, তাজা খবর ও সিস্টেম স্ট্যাটাস একসাথে',
    goal: 'ঢাকার আজকের আবহাওয়া ও বাংলাদেশের তাজা খবর আনো, পিসির অবস্থা দেখো, তারপর পুরো সকালের ব্রিফিং সামারি করে নোটে সেভ করো।',
    approvalMode: 'balanced',
  },
  {
    id: 'media_vault_inventory',
    title: 'ফটো ভল্ট ও মিডিয়া ইনভেন্টরি',
    subtitle: 'স্ক্রিনশট ভল্ট স্ক্যান এবং অডিও/ভিডিও ফাইল রিপোর্ট',
    goal: 'Screenshot Vault স্ক্যান করো, পিসির অডিও ও ভিডিও মিডিয়া ফাইলগুলো তালিকাভুক্ত করো এবং সংক্ষিপ্ত রিপোর্ট দাও।',
    approvalMode: 'balanced',
  },
];

const activeRunLocks = new Set<string>();
const abortedRunIds = new Set<string>();

export interface PlannedStepDraft {
  title: string;
  rationale: string;
  actionType: AgentActionType;
  params: Record<string, unknown>;
  riskLevel: AgentStepRisk;
}

export interface MissionPlanDraft {
  title: string;
  planSummary: string;
  plannerSource: 'ai' | 'deterministic';
  steps: PlannedStepDraft[];
}

export function sanitizePlannedSteps(rawSteps: unknown[]): PlannedStepDraft[] {
  const cleaned: PlannedStepDraft[] = [];
  for (const item of rawSteps) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const actionRaw = String(obj.actionType || obj.action || '').trim().toUpperCase();
    if (!VALID_ACTIONS.has(actionRaw)) continue;
    const actionType = actionRaw as AgentActionType;
    const title = String(obj.title || actionType.replace(/_/g, ' '))
      .trim()
      .slice(0, 140);
    const rationale = String(obj.rationale || obj.description || '')
      .trim()
      .slice(0, 320);
    const rawParams =
      obj.params && typeof obj.params === 'object' && !Array.isArray(obj.params)
        ? (obj.params as Record<string, unknown>)
        : {};

    // Server strictly enforces the immutable risk tier for every action type
    const riskLevel = AGENT_ACTION_RISK[actionType];
    cleaned.push({
      title: title || actionType,
      rationale: rationale || 'Planned autonomous step.',
      actionType,
      params: rawParams,
      riskLevel,
    });
    if (cleaned.length >= MAX_AGENT_STEPS) break;
  }
  return cleaned;
}

function detectFolderFromGoal(goal: string): string {
  const lower = goal.toLowerCase();
  if (/(সব\s*ফোল্ডার|all\s*folders?)/i.test(goal)) return 'all';
  if (/(desktop|ডেস্কটপ)/i.test(lower)) return 'Desktop';
  if (/(documents?|ডকুমেন্ট)/i.test(lower)) return 'Documents';
  if (/(pictures?|photos?|ছবি\s*ফোল্ডার)/i.test(lower)) return 'Pictures';
  if (/(videos?|ভিডিও\s*ফোল্ডার)/i.test(lower)) return 'Videos';
  if (/(music|মিউজিক)/i.test(lower)) return 'Music';
  return 'Downloads';
}

function extractMinutesFromGoal(goal: string, fallback = 25): number {
  const m = goal.match(/(\d{1,3})\s*(?:min|mins|minute|minutes|মিনিট)/i);
  if (m?.[1]) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val >= 1 && val <= 180) return val;
  }
  return fallback;
}

function extractVolumeFromGoal(goal: string): number | null {
  const m = goal.match(/(?:volume|ভলিউম|সাউন্ড)\D{0,12}(\d{1,3})\s*%?/i);
  if (m?.[1]) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val >= 0 && val <= 100) return val;
  }
  return null;
}

export function buildDeterministicPlan(goal: string): MissionPlanDraft {
  const trimmed = goal.trim();
  const lower = trimmed.toLowerCase();
  const wantsNote = /(note|নোট|save|সেভ)/i.test(trimmed);
  const wantsTask = /(task|টাস্ক|todo|to-do)/i.test(trimmed);
  const steps: PlannedStepDraft[] = [];

  // 1) Organize / Clean folder mission
  if (/(organize|sort|clean|গুছি|সাজা|আলাদা\s*কর|ক্লিন)/i.test(trimmed)) {
    const folder = detectFolderFromGoal(trimmed);
    steps.push({
      title: `${folder === 'all' ? 'Downloads' : folder} স্টোরেজ ও বড় ফাইল অডিট`,
      rationale: 'আগে ফোল্ডারের ফাইল সংখ্যা, বড় ফাইল ও অপ্রয়োজনীয় ফাইল স্ক্যান করে নেওয়া হচ্ছে।',
      actionType: 'AUDIT_FOLDER_STORAGE',
      params: { folder: folder === 'all' ? 'Downloads' : folder, largeThresholdMb: 50 },
      riskLevel: AGENT_ACTION_RISK.AUDIT_FOLDER_STORAGE,
    });
    steps.push({
      title: `${folder} ফোল্ডার ক্যাটাগরি অনুযায়ী গোছানো`,
      rationale: 'ছবি, PDF, ভিডিও, ডকুমেন্ট ও সফটওয়্যার নিরাপদভাবে আলাদা সাব-ফোল্ডারে সরানো হবে (আগে প্রিভিউ ও অনুমোদন নেওয়া হবে)।',
      actionType: 'ORGANIZE_FOLDER',
      params: { folder, largeThresholdMb: 50 },
      riskLevel: AGENT_ACTION_RISK.ORGANIZE_FOLDER,
    });
    steps.push({
      title: 'অডিট ও ফোল্ডার অর্গানাইজ সামারি তৈরি',
      rationale: 'সব ধাপের ফলাফল একত্র করে সংক্ষিপ্ত রিপোর্ট তৈরি করা হচ্ছে।',
      actionType: 'AI_SYNTHESIZE_REPORT',
      params: { focus: 'folder_organization' },
      riskLevel: AGENT_ACTION_RISK.AI_SYNTHESIZE_REPORT,
    });
    if (wantsNote) {
      steps.push({
        title: 'রিপোর্টটি Sticky Note-এ সেভ করা',
        rationale: 'ভবিষ্যতে দেখার জন্য মূল সামারি Kitsu নোটে সংরক্ষণ করা হচ্ছে।',
        actionType: 'CREATE_NOTE',
        params: { fromPreviousReport: true, color: 'blue' },
        riskLevel: AGENT_ACTION_RISK.CREATE_NOTE,
      });
    }
    return {
      title: `${folder} ফোল্ডার অর্গানাইজ ও অডিট প্ল্যান`,
      planSummary: `${folder} ফোল্ডার স্ক্যান, নিরাপদ ক্যাটাগরি অর্গানাইজ (অনুমোদনসহ) এবং চূড়ান্ত সামারি।`,
      plannerSource: 'deterministic',
      steps,
    };
  }

  // 2) Study / Focus / Deep Work / Routine mode
  if (/(study|focus|deep\s*work|পড়াশোনা|ফোকাস|টাইমার|timer|routine|রুটিন)/i.test(trimmed)) {
    const minutes = extractMinutesFromGoal(trimmed, 25);
    const vol = extractVolumeFromGoal(trimmed) ?? 35;
    steps.push({
      title: `সিস্টেম ভলিউম ${vol}%-এ সেট করা`,
      rationale: 'মনোযোগ ধরে রাখতে আরামদায়ক ভলিউম লেভেল সেট করা হচ্ছে।',
      actionType: 'VOLUME_CONTROL',
      params: { action: 'set', amount: vol },
      riskLevel: AGENT_ACTION_RISK.VOLUME_CONTROL,
    });
    if (/(vs\s*code|vscode|কোড)/i.test(lower)) {
      steps.push({
        title: 'VS Code ওপেন করা',
        rationale: 'কোডিং সেশনের জন্য VS Code চালু করা হচ্ছে।',
        actionType: 'OPEN_APPLICATION',
        params: { application: 'VS Code' },
        riskLevel: AGENT_ACTION_RISK.OPEN_APPLICATION,
      });
    } else if (/(chrome|ক্রোম|browser)/i.test(lower)) {
      steps.push({
        title: 'Chrome ব্রাউজার ওপেন করা',
        rationale: 'পড়াশোনা বা রিসার্চের জন্য Chrome চালু করা হচ্ছে।',
        actionType: 'OPEN_APPLICATION',
        params: { application: 'Chrome' },
        riskLevel: AGENT_ACTION_RISK.OPEN_APPLICATION,
      });
    }
    steps.push({
      title: `${minutes} মিনিটের Focus Timer চালু করা`,
      rationale: 'ডিসট্র্যাকশন ছাড়া কাজের জন্য কাউন্টডাউন টাইমার শুরু করা হচ্ছে।',
      actionType: 'START_TIMER',
      params: { minutes, label: `${minutes}m Focus Session` },
      riskLevel: AGENT_ACTION_RISK.START_TIMER,
    });
    steps.push({
      title: 'সেশনের To-Do টাস্ক যুক্ত করা',
      rationale: 'আজকের ফোকাস লক্ষ্য ট্র্যাক করার জন্য To-Do তালিকায় যোগ করা হচ্ছে।',
      actionType: 'CREATE_TASK',
      params: { title: trimmed.slice(0, 100), priority: 'high' },
      riskLevel: AGENT_ACTION_RISK.CREATE_TASK,
    });
    return {
      title: 'ফোকাস ও ওয়ার্কস্পেস সেটআপ মিশন',
      planSummary: `ভলিউম অ্যাডজাস্ট, ${minutes} মিনিট ফোকাস টাইমার এবং টাস্ক ট্র্যাকিং একসাথে সম্পন্ন হবে।`,
      plannerSource: 'deterministic',
      steps,
    };
  }

  // 3) Morning briefing / Weather + News
  if (/(weather|news|briefing|আবহাওয়া|আবহাওয়া|খবর|নিউজ|ব্রিফিং)/i.test(trimmed)) {
    const cityMatch = trimmed.match(/(?:ঢাকা|চট্টগ্রাম|সিলেট|রাজশাহী|খুলনা|dhaka|chittagong|sylhet|london|tokyo)/i);
    const location = cityMatch?.[0] || 'Dhaka';
    steps.push({
      title: `${location}-এর লাইভ আবহাওয়া সংগ্রহ`,
      rationale: 'বর্তমান তাপমাত্রা ও আবহাওয়ার পূর্বাভাস দেখা হচ্ছে।',
      actionType: 'FETCH_WEATHER',
      params: { location },
      riskLevel: AGENT_ACTION_RISK.FETCH_WEATHER,
    });
    steps.push({
      title: 'তাজা খবরের শিরোনাম সংগ্রহ',
      rationale: 'সর্বশেষ গুরুত্বপূর্ণ সংবাদ শিরোনাম আনা হচ্ছে।',
      actionType: 'FETCH_NEWS',
      params: { topic: 'general', lang: 'bn', limit: 5 },
      riskLevel: AGENT_ACTION_RISK.FETCH_NEWS,
    });
    steps.push({
      title: 'পিসির বর্তমান সিস্টেম অবস্থা চেক',
      rationale: 'ব্যাটারি, RAM এবং ডিস্ক স্ট্যাটাস যাচাই করা হচ্ছে।',
      actionType: 'GET_SYSTEM_OVERVIEW',
      params: {},
      riskLevel: AGENT_ACTION_RISK.GET_SYSTEM_OVERVIEW,
    });
    steps.push({
      title: 'ডেইলি ব্রিফিং সামারি তৈরি',
      rationale: 'আবহাওয়া, খবর ও সিস্টেম তথ্য মিলিয়ে পরিষ্কার ব্রিফিং তৈরি করা হচ্ছে।',
      actionType: 'AI_SYNTHESIZE_REPORT',
      params: { focus: 'morning_briefing' },
      riskLevel: AGENT_ACTION_RISK.AI_SYNTHESIZE_REPORT,
    });
    if (wantsNote) {
      steps.push({
        title: 'ব্রিফিংটি Sticky Note-এ সেভ করা',
        rationale: 'ড্যাশবোর্ডে দ্রুত দেখার জন্য ব্রিফিং সংরক্ষণ করা হচ্ছে।',
        actionType: 'CREATE_NOTE',
        params: { fromPreviousReport: true, color: 'amber' },
        riskLevel: AGENT_ACTION_RISK.CREATE_NOTE,
      });
    }
    return {
      title: 'লাইভ ডেইলি ব্রিফিং মিশন',
      planSummary: 'আবহাওয়া, তাজা খবর ও পিসির স্ট্যাটাস একসাথে সংগ্রহ করে বাংলা ব্রিফিং তৈরি করবে।',
      plannerSource: 'deterministic',
      steps,
    };
  }

  // 4) Vault / Media inventory
  if (/(vault|ভল্ট|screenshot|স্ক্রিনশট|media|মিডিয়া|ভিডিও|অডিও)/i.test(trimmed)) {
    steps.push({
      title: 'Screenshot Vault ফোল্ডার স্ক্যান',
      rationale: 'নতুন স্ক্রিনশট বা ডকুমেন্ট ছবিগুলো ইনডেক্স করা হচ্ছে।',
      actionType: 'SCAN_VAULT',
      params: { maxNewFiles: 60 },
      riskLevel: AGENT_ACTION_RISK.SCAN_VAULT,
    });
    steps.push({
      title: 'অডিও ও ভিডিও মিডিয়া ফাইল তালিকাভুক্ত করা',
      rationale: 'অনুমোদিত ফোল্ডারগুলোর মিডিয়া ফাইল খুঁজে বের করা হচ্ছে।',
      actionType: 'LIST_MEDIA_FILES',
      params: { mediaType: 'all' },
      riskLevel: AGENT_ACTION_RISK.LIST_MEDIA_FILES,
    });
    steps.push({
      title: 'মিডিয়া ও ভল্ট ইনভেন্টরি রিপোর্ট তৈরি',
      rationale: 'পাওয়া ফাইলগুলোর সংক্ষিপ্ত সারসংক্ষেপ তৈরি করা হচ্ছে।',
      actionType: 'AI_SYNTHESIZE_REPORT',
      params: { focus: 'media_vault' },
      riskLevel: AGENT_ACTION_RISK.AI_SYNTHESIZE_REPORT,
    });
    return {
      title: 'ফটো ভল্ট ও মিডিয়া ইনভেন্টরি প্ল্যান',
      planSummary: 'ভল্ট স্ক্যান, মিডিয়া ফাইল লিস্ট এবং সারসংক্ষেপ রিপোর্ট।',
      plannerSource: 'deterministic',
      steps,
    };
  }

  // 5) Default: PC Health & Storage Diagnostic + optional Task/Note
  steps.push({
    title: 'পিসির CPU, RAM, ডিস্ক ও ব্যাটারি চেক',
    rationale: 'সিস্টেমের লাইভ পারফরম্যান্স স্ন্যাপশট নেওয়া হচ্ছে।',
    actionType: 'GET_SYSTEM_OVERVIEW',
    params: {},
    riskLevel: AGENT_ACTION_RISK.GET_SYSTEM_OVERVIEW,
  });
  steps.push({
    title: 'বেশি মেমোরি ব্যবহারকারী প্রসেস তালিকা',
    rationale: 'কোন অ্যাপগুলো সবচেয়ে বেশি RAM নিচ্ছে তা শনাক্ত করা হচ্ছে।',
    actionType: 'LIST_PROCESSES',
    params: {},
    riskLevel: AGENT_ACTION_RISK.LIST_PROCESSES,
  });
  steps.push({
    title: 'Downloads ফোল্ডারের স্টোরেজ অডিট',
    rationale: 'বড় এবং অপ্রয়োজনীয় ফাইল খুঁজে বের করা হচ্ছে।',
    actionType: 'AUDIT_FOLDER_STORAGE',
    params: { folder: detectFolderFromGoal(trimmed), largeThresholdMb: 50 },
    riskLevel: AGENT_ACTION_RISK.AUDIT_FOLDER_STORAGE,
  });
  steps.push({
    title: 'কাজের ফলাফল বিশ্লেষণ ও বাংলা রিপোর্ট',
    rationale: 'সব তথ্য মিলিয়ে তোমার লক্ষ্যের জন্য কার্যকরী পরামর্শ ও সামারি তৈরি করা হচ্ছে।',
    actionType: 'AI_SYNTHESIZE_REPORT',
    params: { focus: 'general_goal' },
    riskLevel: AGENT_ACTION_RISK.AI_SYNTHESIZE_REPORT,
  });
  if (wantsTask) {
    steps.push({
      title: 'ফলো-আপ টাস্ক তৈরি',
      rationale: 'পরবর্তী করণীয় To-Do লিস্টে সংরক্ষণ করা হচ্ছে।',
      actionType: 'CREATE_TASK',
      params: { title: trimmed.slice(0, 100), priority: 'normal' },
      riskLevel: AGENT_ACTION_RISK.CREATE_TASK,
    });
  }
  if (wantsNote) {
    steps.push({
      title: 'সামারি Sticky Note-এ সেভ করা',
      rationale: 'রিপোর্টটি নোটে সংরক্ষণ করা হচ্ছে।',
      actionType: 'CREATE_NOTE',
      params: { fromPreviousReport: true, color: 'green' },
      riskLevel: AGENT_ACTION_RISK.CREATE_NOTE,
    });
  }

  return {
    title: trimmed.length > 52 ? `${trimmed.slice(0, 52)}...` : trimmed || 'স্বয়ংক্রিয় টাস্ক প্ল্যান',
    planSummary: 'সিস্টেম ডেটা সংগ্রহ, ফোল্ডার অডিট এবং এআই সামারি রিপোর্ট তৈরি।',
    plannerSource: 'deterministic',
    steps,
  };
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const candidates: string[] = [trimmed];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidates.unshift(fenced[1].trim());
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }
  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

export async function generateMissionPlan(goal: string): Promise<MissionPlanDraft> {
  const cleanGoal = goal.trim().slice(0, 1200);
  const settings = getSettings();
  const chain = getOrderedFailoverChain(settings.auto_failover);

  if (chain.length > 0) {
    const plannerSystemPrompt = [
      'You are Kitsu Autonomous Desktop Task Planner.',
      'Given a user goal (in Bengali, Banglish, or English), decompose it into 2 to 6 concrete sequential steps using ONLY the allowlisted actionType values below.',
      'Allowed actionType values and params:',
      '- AUDIT_FOLDER_STORAGE: { "folder": "Downloads"|"Desktop"|"Documents"|"Pictures"|"Videos"|"Music", "largeThresholdMb": 50 }',
      '- ORGANIZE_FOLDER: { "folder": "Downloads"|"Desktop"|"Documents"|"all", "largeThresholdMb": 50 }',
      '- SEARCH_FILES: { "query": string, "extension"?: string, "folder"?: string }',
      '- LIST_MEDIA_FILES: { "mediaType": "all"|"audio"|"video", "folder"?: string }',
      '- CREATE_FOLDER: { "parentFolder": "Documents"|"Downloads"|"Desktop", "folderName": string }',
      '- OPEN_FOLDER: { "folder": string }',
      '- OPEN_APPLICATION: { "application": string }',
      '- OPEN_WEBSITE: { "urlOrSite": string, "searchQuery"?: string }',
      '- CLOSE_APPLICATION: { "application": string }',
      '- VOLUME_CONTROL: { "action": "set"|"up"|"down"|"mute"|"unmute"|"status", "amount"?: number }',
      '- MEDIA_KEY: { "action": "play_pause"|"next"|"prev" }',
      '- GET_SYSTEM_OVERVIEW: {}',
      '- LIST_RUNNING_APPS: {}',
      '- LIST_PROCESSES: {}',
      '- DELETE_FILE: { "path": string } (ONLY if user explicitly asked to delete a specific file)',
      '- CREATE_TASK: { "title": string, "note"?: string, "priority"?: "normal"|"high" }',
      '- CREATE_NOTE: { "content"?: string, "fromPreviousReport"?: true, "color"?: "blue"|"green"|"amber"|"pink" }',
      '- START_TIMER: { "minutes": number, "label"?: string }',
      '- FETCH_WEATHER: { "location": string }',
      '- FETCH_NEWS: { "query"?: string, "topic"?: string, "lang"?: "bn"|"en", "limit"?: 5 }',
      '- SCAN_VAULT: { "maxNewFiles": 60 }',
      '- AI_SYNTHESIZE_REPORT: { "focus": string } (reads all prior step outputs and writes a concise report in the user language)',
      'Respond with ONLY raw valid JSON matching this schema:',
      '{"title":"Short plan title","planSummary":"1 sentence overview","steps":[{"title":"Step title","rationale":"Why this step runs","actionType":"...","params":{}}]}',
      'Use the same language as the user (natural Bangladeshi Bengali if user wrote Bengali/Banglish, English if English). Never invent actionTypes outside the list.',
    ].join('\n');

    for (let i = 0; i < Math.min(2, chain.length); i += 1) {
      const candidate = chain[i];
      try {
        let rawStreamed = '';
        const res = await runAIChatStream({
          provider: candidate.config,
          apiKey: candidate.decryptedApiKey,
          systemPrompt: plannerSystemPrompt,
          history: [],
          userMessage: `User Goal: ${cleanGoal}`,
          allowModelFallback: i === chain.length - 1,
          enableLiveInfoTools: false,
          callbacks: {
            onDelta: (chunk) => {
              rawStreamed += chunk;
            },
          },
        });
        const parsed =
          extractJsonObject(rawStreamed) || extractJsonObject(res.structured.reply || '');
        if (parsed && Array.isArray(parsed.steps)) {
          const validSteps = sanitizePlannedSteps(parsed.steps);
          if (validSteps.length >= 1) {
            return {
              title: String(parsed.title || cleanGoal.slice(0, 60)).trim().slice(0, 140),
              planSummary: String(
                parsed.planSummary || 'AI-generated multi-step execution plan.'
              )
                .trim()
                .slice(0, 400),
              plannerSource: 'ai',
              steps: validSteps,
            };
          }
        }
      } catch (err) {
        addLog(
          'warn',
          'agent',
          `AI planner attempt failed, falling back: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  return buildDeterministicPlan(cleanGoal);
}

export async function createPlannedAgentRun(input: {
  goal: string;
  approvalMode?: AgentApprovalMode;
}): Promise<AgentRunRecord> {
  const goal = input.goal.trim();
  if (!goal) {
    throw new Error('Please enter a goal for Kitsu Agent Mode.');
  }
  const approvalMode: AgentApprovalMode =
    input.approvalMode === 'step_by_step' ? 'step_by_step' : 'balanced';

  const plan = await generateMissionPlan(goal);
  const run = createAgentRunDb({
    goal,
    title: plan.title,
    planSummary: plan.planSummary,
    approvalMode,
    plannerSource: plan.plannerSource,
    steps: plan.steps,
  });

  addLog('info', 'agent', `Created agent plan "${run.title}" (${run.steps.length} steps, ${run.plannerSource})`);
  return run;
}

function stepNeedsApproval(step: AgentStepRecord, mode: AgentApprovalMode): boolean {
  if (step.riskLevel === 'high') return true;
  if (mode === 'step_by_step') return true;
  return step.riskLevel === 'medium';
}

function buildStepApprovalPreview(step: AgentStepRecord): string {
  const settings = getSettings();
  const approvedFolders = settings.approved_folders || [];

  if (step.actionType === 'ORGANIZE_FOLDER') {
    const folder = String(step.params.folder || 'Downloads');
    const thresholdMb = Number(step.params.largeThresholdMb) || 50;
    const isAll = folder.toLowerCase() === 'all';
    const preview = isAll
      ? organizeSafeFoldersBatch({
          includeAllSafeRoots: true,
          approvedFolders,
          dryRun: true,
          largeThresholdMb: thresholdMb,
        })
      : organizeSafeFolder({
          folder,
          approvedFolders,
          dryRun: true,
          largeThresholdMb: thresholdMb,
        });

    if (!preview.ok) {
      return preview.errorBangla || `ফোল্ডার "${folder}" প্রিভিউ পাওয়া যায়নি।`;
    }
    const cats = Object.entries(preview.categoryCounts)
      .filter(([, count]) => count > 0)
      .map(([k, v]) => `${k}: ${v}`)
      .join(', ');
    const auditHint =
      preview.audit && (preview.audit.largeFiles.length > 0 || preview.audit.unnecessaryFiles.length > 0)
        ? ` এছাড়া ${preview.audit.largeFiles.length}টি বড় ও ${preview.audit.unnecessaryFiles.length}টি অপ্রয়োজনীয় ফাইল (${preview.audit.reclaimableFormatted}) পাওয়া গেছে।`
        : '';
    if (preview.movedCount === 0) {
      return `ড্রাই-রান প্রিভিউ: "${folder}" ফোল্ডারে নতুন সরানোর মতো কোনো আলগা ফাইল নেই।${auditHint}`;
    }
    return `ড্রাই-রান প্রিভিউ: "${folder}"-এর ${preview.movedCount}টি ফাইল আলাদা ফোল্ডারে সাজানো হবে (${cats})। কোনো ফাইল ওভাররাইট বা ডিলিট হবে না।${auditHint}`;
  }

  if (step.actionType === 'DELETE_FILE') {
    return `উচ্চ-ঝুঁকির কাজ: "${String(step.params.path || '')}" ফাইলটি Recycle Bin-এ পাঠানো হবে। নিশ্চিত হলে Approve করো।`;
  }

  if (step.actionType === 'CLOSE_APPLICATION') {
    return `"${String(step.params.application || '')}" অ্যাপটি বন্ধ করা হবে। সেভ না করা কাজ থাকলে আগে সেভ করে নাও।`;
  }

  const paramKeys = Object.keys(step.params || {});
  const paramSummary =
    paramKeys.length > 0
      ? ` (${paramKeys.map((k) => `${k}: ${String(step.params[k])}`).join(', ')})`
      : '';
  return `ধাপটি চালানোর আগে অনুমোদন প্রয়োজন: ${step.title}${paramSummary}`;
}

async function synthesizeRunReport(
  run: AgentRunRecord,
  completedSteps: AgentStepRecord[],
  focus?: string
): Promise<string> {
  const stepLines = completedSteps.map(
    (s, idx) =>
      `${idx + 1}. [${s.actionType}] ${s.title}: ${s.outputSummary || (s.status === 'skipped' ? 'Skipped by user' : 'Done')}`
  );

  const deterministicSummary = [
    `মিশন সম্পন্ন: ${run.title}`,
    '',
    ...stepLines.map((l) => `• ${l}`),
  ].join('\n');

  const settings = getSettings();
  const chain = getOrderedFailoverChain(settings.auto_failover);
  if (chain.length === 0) {
    return deterministicSummary;
  }

  const prompt = [
    'You are Kitsu Desktop Assistant summarizing the completed results of an autonomous multi-step mission.',
    'Write a crisp, helpful, human-friendly executive summary (4-8 lines max, clear bullet points) in the same language as the user goal (Bengali if Bengali/Banglish, English if English).',
    'Include only real observed facts from the step results below—never invent numbers or filenames.',
  ].join('\n');

  const userPayload = [
    `Original Goal: ${run.goal}`,
    focus ? `Summary Focus: ${focus}` : '',
    'Step Execution Results:',
    ...stepLines,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const candidate = chain[0];
    const res = await runAIChatStream({
      provider: candidate.config,
      apiKey: candidate.decryptedApiKey,
      systemPrompt: prompt,
      history: [],
      userMessage: userPayload,
      allowModelFallback: true,
      enableLiveInfoTools: false,
      callbacks: { onDelta: () => {} },
    });
    const text = (res.structured.reply || '').trim();
    if (text.length >= 20) {
      return text;
    }
  } catch {
    // fallback cleanly to deterministic summary
  }
  return deterministicSummary;
}

export interface AgentStepExecutionOutcome {
  ok: boolean;
  outputSummary: string;
  outputData?: Record<string, unknown> | null;
  errorMessage?: string;
  sideEffect?: {
    tasksChanged?: boolean;
    notesChanged?: boolean;
    quickAction?: QuickActionCommandResult;
  };
}

async function executeSingleAgentStep(
  run: AgentRunRecord,
  step: AgentStepRecord
): Promise<AgentStepExecutionOutcome> {
  const p = step.params || {};

  switch (step.actionType) {
    case 'CREATE_TASK': {
      const title = String(p.title || run.title).trim().slice(0, 180);
      const note = typeof p.note === 'string' ? p.note.trim().slice(0, 400) : '';
      const priority = p.priority === 'high' ? 'high' : 'normal';
      const created = createTask({ title, note, priority });
      return {
        ok: true,
        outputSummary: `নতুন টাস্ক যোগ করেছি: "${created.title}" (${priority})।`,
        outputData: { taskId: created.id, title: created.title, priority },
        sideEffect: { tasksChanged: true },
      };
    }

    case 'CREATE_NOTE': {
      let content = typeof p.content === 'string' ? p.content.trim() : '';
      if (!content || p.fromPreviousReport) {
        const freshRun = getAgentRunDb(run.id) || run;
        const priorSynthesis = [...freshRun.steps]
          .reverse()
          .find((s) => s.actionType === 'AI_SYNTHESIZE_REPORT' && s.outputSummary);
        if (priorSynthesis?.outputSummary) {
          content = priorSynthesis.outputSummary;
        } else {
          const completed = freshRun.steps.filter((s) => s.status === 'completed');
          content = await synthesizeRunReport(freshRun, completed);
        }
      }
      const colorRaw = String(p.color || 'blue');
      const color =
        colorRaw === 'emerald' || colorRaw === 'green'
          ? 'emerald'
          : colorRaw === 'amber'
            ? 'amber'
            : colorRaw === 'rose' || colorRaw === 'pink'
              ? 'rose'
              : 'blue';
      const note = createStickyNoteDb({
        content: content.slice(0, 1800),
        color,
        pinned: false,
      });
      return {
        ok: true,
        outputSummary: `Sticky Note-এ সামারি সেভ করেছি (${content.slice(0, 70)}${content.length > 70 ? '...' : ''})।`,
        outputData: { noteId: note.id, color },
        sideEffect: { notesChanged: true },
      };
    }

    case 'START_TIMER': {
      const minutesRaw = Number(p.minutes);
      const minutes =
        Number.isFinite(minutesRaw) && minutesRaw > 0
          ? Math.max(1, Math.min(240, Math.round(minutesRaw)))
          : 25;
      const durationSeconds = minutes * 60;
      const label =
        typeof p.label === 'string' && p.label.trim()
          ? p.label.trim().slice(0, 60)
          : `${minutes}m Focus Timer`;
      const quickAction: QuickActionCommandResult = {
        handled: true,
        kind: 'timer_start',
        toolTab: 'timer',
        replyText: `${minutes} মিনিটের ফোকাস টাইমার চালু করেছি!`,
        emotion: 'happy',
        payload: {
          durationSeconds,
          timerMode: minutes <= 10 ? 'break' : 'focus',
          timerLabel: label,
        },
      };
      return {
        ok: true,
        outputSummary: `${minutes} মিনিটের ফোকাস টাইমার (${label}) চালু হয়েছে।`,
        outputData: { minutes, durationSeconds, label, quickAction },
        sideEffect: { quickAction },
      };
    }

    case 'FETCH_WEATHER': {
      const location = typeof p.location === 'string' && p.location.trim() ? p.location.trim() : 'Dhaka';
      const weather = await fetchLiveWeather({ location });
      if (!weather.ok) {
        return {
          ok: false,
          outputSummary: weather.error || 'আবহাওয়ার তথ্য আনা যায়নি।',
          errorMessage: weather.error || 'Weather lookup failed.',
        };
      }
      const tempC = weather.temperatureC;
      const cond = weather.conditionBn || weather.conditionEn || '';
      const humidity = weather.humidityPct;
      return {
        ok: true,
        outputSummary: `${weather.location}: ${tempC ?? '--'}°C, ${cond}${humidity !== undefined ? `, আর্দ্রতা ${humidity}%` : ''}।`,
        outputData: weather as unknown as Record<string, unknown>,
      };
    }

    case 'FETCH_NEWS': {
      const news = await fetchLiveNews({
        query: typeof p.query === 'string' ? p.query : undefined,
        topic: typeof p.topic === 'string' ? p.topic : 'general',
        lang: p.lang === 'en' ? 'en' : 'bn',
        limit: Math.min(6, Math.max(1, Number(p.limit) || 5)),
      });
      if (!news.ok) {
        return {
          ok: false,
          outputSummary: news.error || 'খবর আনা যায়নি।',
          errorMessage: news.error || 'News lookup failed.',
        };
      }
      const headlines = news.articles
        .slice(0, 4)
        .map((a, idx) => `${idx + 1}) ${a.title}`)
        .join(' | ');
      return {
        ok: true,
        outputSummary:
          news.articles.length > 0
            ? `${news.articles.length}টি তাজা খবর: ${headlines}`
            : 'এই মুহূর্তে নতুন কোনো শিরোনাম পাওয়া যায়নি।',
        outputData: { count: news.articles.length, articles: news.articles.slice(0, 5) },
      };
    }

    case 'SCAN_VAULT': {
      const stats = await scanAndIndexVaultFolders({
        maxNewFiles: Math.min(100, Math.max(10, Number(p.maxNewFiles) || 60)),
        maxAiTags: 1,
        runAiTagging: false,
      });
      return {
        ok: true,
        outputSummary: `Vault স্ক্যান সম্পন্ন: ${stats.scannedFiles}টি ফাইল যাচাই, ${stats.newlyIndexed}টি নতুন ছবি ইনডেক্স হয়েছে।`,
        outputData: stats as unknown as Record<string, unknown>,
      };
    }

    case 'AI_SYNTHESIZE_REPORT': {
      const freshRun = getAgentRunDb(run.id) || run;
      const completed = freshRun.steps.filter(
        (s) => s.status === 'completed' || s.status === 'skipped'
      );
      const report = await synthesizeRunReport(
        freshRun,
        completed,
        typeof p.focus === 'string' ? p.focus : undefined
      );
      return {
        ok: true,
        outputSummary: report,
        outputData: { reportLength: report.length },
      };
    }

    default: {
      // Delegate all PC & filesystem actions through hardened runPcToolWithSecurity
      // Agent Mode already ran its own human approval gate for medium/high risk steps
      const pcRes = await runPcToolWithSecurity({
        toolName: step.actionType,
        rawParams: p,
        source: 'ui',
        skipConfirmation: true,
      });
      const baseData =
        pcRes.data && typeof pcRes.data === 'object' ? { ...pcRes.data } : {};
      const enrichedData: Record<string, unknown> = {
        ...baseData,
        ...(pcRes.attempts !== undefined ? { attempts: pcRes.attempts } : {}),
        ...(pcRes.durationMs !== undefined ? { durationMs: pcRes.durationMs } : {}),
        ...(pcRes.fallbackUsed
          ? { fallbackUsed: true, fallbackFromTool: pcRes.fallbackFromTool }
          : {}),
        ...(pcRes.recovery ? { recovery: pcRes.recovery } : {}),
      };
      const baseSummary = pcRes.bengaliResponse || pcRes.error || 'ধাপটি সম্পন্ন হয়েছে।';
      const outputSummary = pcRes.fallbackUsed
        ? `${baseSummary} (অটো-ফলব্যাক: ${pcRes.fallbackFromTool || step.actionType})`
        : baseSummary;
      const errorMessage = pcRes.ok
        ? ''
        : pcRes.recovery?.suggestedHintBangla
          ? `${pcRes.recovery.diagnosisBangla} — ${pcRes.recovery.suggestedHintBangla}`
          : pcRes.error || pcRes.bengaliResponse || 'PC tool failed.';
      return {
        ok: pcRes.ok,
        outputSummary,
        outputData: Object.keys(enrichedData).length > 0 ? enrichedData : null,
        errorMessage,
      };
    }
  }
}

export interface AgentRunExecutionResult {
  run: AgentRunRecord;
  sideEffects: {
    tasksChanged: boolean;
    notesChanged: boolean;
    quickActions: QuickActionCommandResult[];
  };
}

export async function runAgentUntilPauseOrComplete(
  runId: string,
  options?: { approvedStepId?: string }
): Promise<AgentRunExecutionResult> {
  const initialRun = getAgentRunDb(runId);
  if (!initialRun) {
    throw new Error('Agent run not found.');
  }

  if (activeRunLocks.has(runId)) {
    return {
      run: initialRun,
      sideEffects: { tasksChanged: false, notesChanged: false, quickActions: [] },
    };
  }

  activeRunLocks.add(runId);
  abortedRunIds.delete(runId);

  const sideEffects = {
    tasksChanged: false,
    notesChanged: false,
    quickActions: [] as QuickActionCommandResult[],
  };

  try {
    updateAgentRunDb(runId, { status: 'running', errorMessage: '' });

    while (true) {
      const currentRun = getAgentRunDb(runId);
      if (!currentRun) {
        throw new Error('Agent run disappeared during execution.');
      }

      if (abortedRunIds.has(runId) || currentRun.status === 'aborted') {
        const aborted = updateAgentRunDb(runId, {
          status: 'aborted',
          completedAt: new Date().toISOString(),
        })!;
        return { run: aborted, sideEffects };
      }

      if (isEmergencyStopped()) {
        const halted = updateAgentRunDb(runId, {
          status: 'aborted',
          errorMessage: 'Emergency Stop চালু থাকায় এজেন্ট মিশন থামানো হয়েছে।',
          completedAt: new Date().toISOString(),
        })!;
        return { run: halted, sideEffects };
      }

      const nextStep = currentRun.steps.find(
        (s) => s.status === 'pending' || s.status === 'awaiting_approval'
      );

      if (!nextStep) {
        // All steps done -> build final summary if missing
        const synthStep = [...currentRun.steps]
          .reverse()
          .find((s) => s.actionType === 'AI_SYNTHESIZE_REPORT' && s.outputSummary);
        const completedSteps = currentRun.steps.filter(
          (s) => s.status === 'completed' || s.status === 'skipped'
        );
        const finalSummary =
          synthStep?.outputSummary ||
          (await synthesizeRunReport(currentRun, completedSteps));

        const finished = updateAgentRunDb(runId, {
          status: 'completed',
          finalSummary,
          completedAt: new Date().toISOString(),
        })!;
        return { run: finished, sideEffects };
      }

      const isExplicitlyApproved =
        Boolean(options?.approvedStepId) && options?.approvedStepId === nextStep.id;

      if (!isExplicitlyApproved && stepNeedsApproval(nextStep, currentRun.approvalMode)) {
        const previewText = buildStepApprovalPreview(nextStep);
        updateAgentStepDb(nextStep.id, {
          status: 'awaiting_approval',
          previewText,
        });
        const paused = updateAgentRunDb(runId, { status: 'awaiting_approval' })!;
        return { run: paused, sideEffects };
      }

      // Consume explicit approval so subsequent steps re-evaluate their own gates
      if (isExplicitlyApproved && options) {
        options.approvedStepId = undefined;
      }

      updateAgentStepDb(nextStep.id, {
        status: 'running',
        startedAt: new Date().toISOString(),
        errorMessage: '',
      });

      const outcome = await executeSingleAgentStep(currentRun, nextStep);
      if (outcome.sideEffect?.tasksChanged) sideEffects.tasksChanged = true;
      if (outcome.sideEffect?.notesChanged) sideEffects.notesChanged = true;
      if (outcome.sideEffect?.quickAction) {
        sideEffects.quickActions.push(outcome.sideEffect.quickAction);
      }

      if (outcome.ok) {
        updateAgentStepDb(nextStep.id, {
          status: 'completed',
          outputSummary: outcome.outputSummary,
          outputData: outcome.outputData ?? null,
          completedAt: new Date().toISOString(),
        });
      } else {
        updateAgentStepDb(nextStep.id, {
          status: 'failed',
          outputSummary: outcome.outputSummary,
          errorMessage: outcome.errorMessage || 'Step failed.',
          completedAt: new Date().toISOString(),
        });
        // Continue to next steps only if non-fatal, or pause/fail? Mark run failed if critical step failed
        const hasMoreSteps = currentRun.steps.some(
          (s) => s.stepIndex > nextStep.stepIndex && s.status === 'pending'
        );
        if (!hasMoreSteps) {
          const failedRun = updateAgentRunDb(runId, {
            status: 'failed',
            errorMessage: outcome.errorMessage || outcome.outputSummary,
            completedAt: new Date().toISOString(),
          })!;
          return { run: failedRun, sideEffects };
        }
      }
    }
  } finally {
    activeRunLocks.delete(runId);
  }
}

export async function decideAgentStep(input: {
  runId: string;
  stepId: string;
  decision: 'approve' | 'skip';
}): Promise<AgentRunExecutionResult> {
  const run = getAgentRunDb(input.runId);
  if (!run) {
    throw new Error('Agent run not found.');
  }
  const step = run.steps.find((s) => s.id === input.stepId);
  if (!step) {
    throw new Error('Agent step not found.');
  }
  if (step.status !== 'awaiting_approval' && step.status !== 'pending') {
    throw new Error('This step is not awaiting approval.');
  }

  if (input.decision === 'skip') {
    updateAgentStepDb(step.id, {
      status: 'skipped',
      outputSummary: 'ইউজারের নির্দেশে ধাপটি স্কিপ করা হয়েছে।',
      completedAt: new Date().toISOString(),
    });
    return runAgentUntilPauseOrComplete(run.id);
  }

  return runAgentUntilPauseOrComplete(run.id, { approvedStepId: step.id });
}

export function abortAgentRun(runId: string): AgentRunRecord | null {
  abortedRunIds.add(runId);
  const run = getAgentRunDb(runId);
  if (!run) return null;
  for (const step of run.steps) {
    if (step.status === 'awaiting_approval' || step.status === 'running') {
      updateAgentStepDb(step.id, {
        status: 'skipped',
        outputSummary: 'মিশন বাতিল করা হয়েছে।',
        completedAt: new Date().toISOString(),
      });
    }
  }
  return updateAgentRunDb(runId, {
    status: 'aborted',
    completedAt: new Date().toISOString(),
  });
}

export function listAgentRuns(limit = 25): AgentRunRecord[] {
  return listAgentRunsDb(limit);
}

export function getAgentRun(runId: string): AgentRunRecord | null {
  return getAgentRunDb(runId);
}

export function deleteAgentRun(runId: string): boolean {
  abortedRunIds.add(runId);
  return deleteAgentRunDb(runId);
}
