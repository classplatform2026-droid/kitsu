import type {
  AiQuickActionPayload,
  CharacterHubTab,
  ChatsHubTab,
  KitsuEmotion,
  NavPage,
  QuickActionToolId,
  SettingsHubTab,
  ToolsHubTab,
} from '../../types/kitsu.ts';

export type AppSystemActionId =
  | 'chat_new'
  | 'cursor_hud_open'
  | 'cursor_hud_close'
  | 'phone_mic_open'
  | 'phone_mic_close'
  | 'floating_show'
  | 'floating_hide'
  | 'floating_toggle'
  | 'screen_help_run'
  | 'voice_stop'
  | 'voice_mute'
  | 'voice_unmute'
  | 'live_voice_start'
  | 'live_voice_end'
  | 'confirm_approve'
  | 'confirm_cancel'
  | 'workspace_refresh'
  | 'app_status';

export type AppSettingKey =
  | 'memory_enabled'
  | 'auto_failover'
  | 'smart_clipboard_enabled'
  | 'screen_hotkey_enabled'
  | 'vault_auto_scan_enabled'
  | 'pc_control.enabled'
  | 'voice.autoSpeakReplies'
  | 'voice.ttsEnabled'
  | 'language';

export type CharacterPrefKey =
  | 'audio_vibe_sync_enabled'
  | 'window_sitting_enabled'
  | 'cursor_play_enabled'
  | 'floating_size';

export type AppAutomationCommand =
  | {
      kind: 'app_navigate';
      targetPage: NavPage;
      targetSubTab?:
        | ChatsHubTab
        | ToolsHubTab
        | CharacterHubTab
        | SettingsHubTab
        | QuickActionToolId;
      prefillText?: string;
      replyText: string;
      emotion: KitsuEmotion;
    }
  | {
      kind: 'app_system';
      systemAction: AppSystemActionId;
      prefillText?: string;
      replyText: string;
      emotion: KitsuEmotion;
    }
  | {
      kind: 'app_setting';
      settingKey: AppSettingKey;
      settingValue: boolean | string;
      replyText: string;
      emotion: KitsuEmotion;
    }
  | {
      kind: 'character_pref';
      settingKey: CharacterPrefKey;
      settingValue: number;
      replyText: string;
      emotion: KitsuEmotion;
    };

function stripWakeWord(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:hey\s+|ok\s+|oi\s+|hello\s+)?(?:kitsu|কিৎসু|কিটসু)[,\s:!?-]*/i, '')
    .trim();
}

function isInformationalQuestion(text: string): boolean {
  if (
    /\b(?:how\s+(?:do|does|to|can)|what\s+(?:is|are)|why\s+(?:is|does|do)|explain|meaning\s+of|tutorial)\b|কীভাবে|কিভাবে|কাকে\s*বলে|মানে\s*কি|কেন\s+(?:কাজ|হয়|হয়|বন্ধ|চালু)/i.test(
      text
    )
  ) {
    return true;
  }
  if (
    /\b(?:broken|not\s+working|doesn'?t\s+work|bug|error|vul|bhul)\b|কাজ\s*করছে\s*না|হচ্ছে\s*না|হয়\s*না|হয়\s*না/i.test(
      text
    )
  ) {
    return true;
  }
  return false;
}

const ON_RX =
  /\b(?:on|enable|turn\s*on|activate|start|chalu|on\s*koro|chalao)\b|চালু|অন\s*কর|খুলে\s*দাও|সক্রিয়|সক্রিয়/i;
const OFF_RX =
  /\b(?:off|disable|turn\s*off|deactivate|stop|bondho|bandho|off\s*koro|mute)\b|বন্ধ|অফ\s*কর|নিষ্ক্রিয়|নিষ্ক্রিয়|থামাও/i;

const OPEN_NAV_RX =
  /\b(?:open|go\s*to|show|switch\s*to|navigate|launch|start|activate|kholo|khulo|khola|jao|dao|dekhao|cholo|chalu|on\s*koro)\b|খোলো|খুলে\s*দাও|যাও|দেখাও|নিয়ে\s*যাও|নিয়ে\s*যাও|ওপেন|চালু|অন\s*কর/i;

function extractToggleBoolean(text: string): boolean | null {
  const hasOff = OFF_RX.test(text);
  const hasOn = ON_RX.test(text);
  if (hasOff && !hasOn) return false;
  if (hasOn && !hasOff) return true;
  if (/\b(?:turn\s*off|disable|bondho|off\s*koro)\b|বন্ধ\s*কর|অফ\s*কর/i.test(text)) return false;
  if (/\b(?:turn\s*on|enable|chalu|on\s*koro)\b|চালু\s*কর|অন\s*কর/i.test(text)) return true;
  return null;
}

function hasNavigationIntent(text: string, exactPhrases: RegExp): boolean {
  if (OPEN_NAV_RX.test(text)) return true;
  // Allow short direct command utterances like "memory", "agent mode", "doc brain", "এপিআই কি"
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  return wordCount <= 3 && exactPhrases.test(text);
}

/**
 * Deterministic, zero-latency bilingual (Bangla / Banglish / English) router
 * that automates every Kitsu page, sub-tab, modal/overlay, setting, character
 * control, voice control, and confirmation action.
 *
 * Safe to import from both browser renderer and Node.js backend.
 */
export function parseAppAutomationCommand(
  rawText: string,
  options?: { hasPendingConfirm?: boolean }
): AppAutomationCommand | null {
  const text = stripWakeWord(String(rawText || ''));
  if (!text || text.length > 260) return null;
  if (isInformationalQuestion(text)) return null;

  // 1. Pending confirmation approvals / cancellations (only when a confirmation is active)
  if (options?.hasPendingConfirm) {
    if (
      /^(?:(?:হ্যাঁ|হ্যা|হাঁ|জি|জ্বি|ha+|haa+|haan|yes|yep|yeah|ok|okay)[,\s]+)?(?:হ্যাঁ|হ্যা|হাঁ|জি|জ্বি|অনুমতি\s*দাও|এগিয়ে\s*যাও|করো|করে\s*দাও|ঠিক\s*আছে|ha+|haa+|haan|yes|yep|yeah|ok|okay|approve|allow|confirm|go\s*ahead|do\s*it)[.!\s]*$/i.test(
        text
      )
    ) {
      return {
        kind: 'app_system',
        systemAction: 'confirm_approve',
        replyText: 'ঠিক আছে, অনুমতি নিয়ে কাজটা এগিয়ে নিচ্ছি!',
        emotion: 'happy',
      };
    }
    if (
      /^(?:(?:না|na+|no|nope)[,\s]+)?(?:না|বাতিল|বাতিল\s*করো|থাক|দরকার\s*নেই|লাগবে\s*না|ক্যান্সেল|na+|no|nope|cancel|deny|reject|stop|skip)[.!\s]*$/i.test(
        text
      )
    ) {
      return {
        kind: 'app_system',
        systemAction: 'confirm_cancel',
        replyText: 'আচ্ছা, কাজটা বাতিল করে দিলাম।',
        emotion: 'neutral',
      };
    }
  }

  // 2. Voice & Live Conversation controls
  if (
    /^(?:চুপ\s*করো|চুপ|কথা\s*থামাও|বলা\s*থামাও|থামো|chup|stop\s*(?:talking|speaking)|quiet|silence)[.!\s]*$/i.test(
      text
    )
  ) {
    return {
      kind: 'app_system',
      systemAction: 'voice_stop',
      replyText: 'আচ্ছা, চুপ করলাম।',
      emotion: 'neutral',
    };
  }
  if (
    /\b(?:unmute(?:\s*(?:the\s*)?mic)?|mic\s*(?:on|unmute)|unmute\s*koro)\b|আনমিউট|মাইক\s*(?:চালু|অন)/i.test(
      text
    )
  ) {
    return {
      kind: 'app_system',
      systemAction: 'voice_unmute',
      replyText: 'মাইক্রোফোন আনমিউট করে দিয়েছি।',
      emotion: 'happy',
    };
  }
  if (
    /\b(?:mute(?:\s*(?:the\s*)?mic)?|mic\s*(?:off|mute)|mute\s*koro)\b|(?<!আন)মিউট|মাইক\s*(?:বন্ধ|অফ)/i.test(
      text
    )
  ) {
    return {
      kind: 'app_system',
      systemAction: 'voice_mute',
      replyText: 'মাইক্রোফোন মিউট করে দিয়েছি।',
      emotion: 'neutral',
    };
  }
  if (
    /\b(?:live\s*voice|live\s*conversation|voice\s*call|voice\s*mode)\b|লাইভ\s*ভয়েস|লাইভ\s*ভয়েস|লাইভ\s*কথা/i.test(
      text
    )
  ) {
    const toggle = extractToggleBoolean(text);
    if (toggle === false || /\bend\b|\bclose\b|\bdisconnect\b|কেটে\s*দাও/i.test(text)) {
      return {
        kind: 'app_system',
        systemAction: 'live_voice_end',
        replyText: 'লাইভ ভয়েস বন্ধ করে দিলাম।',
        emotion: 'neutral',
      };
    }
    if (toggle === true || OPEN_NAV_RX.test(text) || text.split(/\s+/).length <= 3) {
      return {
        kind: 'app_system',
        systemAction: 'live_voice_start',
        replyText: 'লাইভ ভয়েস চালু করছি!',
        emotion: 'excited',
      };
    }
  }

  // 3. Global Overlays & Companion System Actions
  if (
    /\b(?:cursor\s*bar|cursor\s*hud|typing\s*bar|cursor\s*overlay)\b|কার্সার\s*বার|কার্সর\s*বার|কার্সার\s*এইচইউডি/i.test(
      text
    )
  ) {
    const wantsClose =
      /\b(?:close|hide|off|bondho|stop)\b|বন্ধ|লুকাও|হাইড/i.test(text);
    return {
      kind: 'app_system',
      systemAction: wantsClose ? 'cursor_hud_close' : 'cursor_hud_open',
      replyText: wantsClose
        ? 'Kitsu Cursor Bar বন্ধ করেছি।'
        : 'Kitsu Cursor Bar খুলে দিয়েছি!',
      emotion: wantsClose ? 'neutral' : 'happy',
    };
  }

  if (
    /\b(?:phone\s*mic|mobile\s*mic|pair\s*phone\s*mic)\b|ফোন\s*মাইক|মোবাইল\s*মাইক/i.test(text)
  ) {
    const wantsClose = /\b(?:close|hide|disconnect|off|bondho)\b|বন্ধ|ডিসকানেক্ট/i.test(text);
    return {
      kind: 'app_system',
      systemAction: wantsClose ? 'phone_mic_close' : 'phone_mic_open',
      replyText: wantsClose
        ? 'ফোন মাইক প্যানেল বন্ধ করেছি।'
        : 'ফোন মাইক পেয়ারিং প্যানেল খুলে দিয়েছি!',
      emotion: wantsClose ? 'neutral' : 'happy',
    };
  }

  if (
    /\b(?:screen\s*help|help\s*with\s*screen|read\s*(?:my|this)\s*screen|what(?:'s|s|\s+is)\s+on\s+(?:my|the)\s*screen)\b|স্ক্রিন\s*হেল্প|স্ক্রিনটা\s*দেখো|স্ক্রিনে\s*কী\s*আছে/i.test(
      text
    )
  ) {
    return {
      kind: 'app_system',
      systemAction: 'screen_help_run',
      replyText: 'স্ক্রিনটা দেখে নিচ্ছি...',
      emotion: 'thinking',
    };
  }

  if (
    /\b(?:floating\s*(?:kitsu|companion|mode|widget|fox)|mini\s*kitsu|desktop\s*companion)\b|ফ্লোটিং\s*কিৎসু|ফ্লোটিং\s*কম্প্যানিয়ন|ফ্লোটিং\s*মোড/i.test(
      text
    )
  ) {
    const wantsHide = /\b(?:hide|off|close|bondho|disable)\b|লুকাও|বন্ধ|হাইড/i.test(text);
    const wantsShow = /\b(?:show|on|open|enable|chalu)\b|দেখাও|চালু|খোলো/i.test(text);
    if (wantsHide && !wantsShow) {
      return {
        kind: 'app_system',
        systemAction: 'floating_hide',
        replyText: 'ফ্লোটিং কিৎসু লুকিয়ে রেখেছি।',
        emotion: 'shy',
      };
    }
    if (wantsShow && !wantsHide) {
      return {
        kind: 'app_system',
        systemAction: 'floating_show',
        replyText: 'ফ্লোটিং কিৎসু চালু করে দিয়েছি!',
        emotion: 'excited',
      };
    }
    return {
      kind: 'app_system',
      systemAction: 'floating_toggle',
      replyText: 'ফ্লোটিং কিৎসু টগল করে দিলাম!',
      emotion: 'happy',
    };
  }

  if (
    /\b(?:new\s*chat|fresh\s*chat|start\s*(?:a\s*)?new\s*chat|notun\s*chat)\b|নতুন\s*চ্যাট/i.test(
      text
    )
  ) {
    return {
      kind: 'app_system',
      systemAction: 'chat_new',
      replyText: 'নতুন চ্যাট খুলে দিয়েছি!',
      emotion: 'happy',
    };
  }

  if (
    /\b(?:refresh\s*(?:app|workspace|data)|sync\s*(?:app|workspace|data)|reload\s*data)\b|অ্যাপ\s*রিফ্রেশ|ডেটা\s*রিফ্রেশ|রিফ্রেশ\s*করো/i.test(
      text
    )
  ) {
    return {
      kind: 'app_system',
      systemAction: 'workspace_refresh',
      replyText: 'অ্যাপের সব ডেটা রিফ্রেশ করে দিচ্ছি!',
      emotion: 'happy',
    };
  }

  if (
    /\b(?:which\s*page|what\s*page|app\s*status|current\s*page)\b|কোন\s*পেজে\s*আছো|অ্যাপের\s*অবস্থা/i.test(
      text
    )
  ) {
    return {
      kind: 'app_system',
      systemAction: 'app_status',
      replyText: 'এখনকার পেজের অবস্থা বলে দিচ্ছি।',
      emotion: 'thinking',
    };
  }

  // 4. App Settings Toggles (live persisted)
  if (
    /\b(?:auto\s*failover|failover)\b|অটো\s*ফেইলওভার|ফেইলওভার/i.test(text)
  ) {
    const val = extractToggleBoolean(text);
    if (val !== null) {
      return {
        kind: 'app_setting',
        settingKey: 'auto_failover',
        settingValue: val,
        replyText: val
          ? 'Auto Failover চালু করে দিয়েছি!'
          : 'Auto Failover বন্ধ করে দিয়েছি।',
        emotion: 'happy',
      };
    }
  }

  if (
    /\b(?:smart\s*clipboard|clipboard\s*assist)\b|স্মার্ট\s*ক্লিপবোর্ড/i.test(text)
  ) {
    const val = extractToggleBoolean(text);
    if (val !== null) {
      return {
        kind: 'app_setting',
        settingKey: 'smart_clipboard_enabled',
        settingValue: val,
        replyText: val
          ? 'স্মার্ট ক্লিপবোর্ড চালু করেছি!'
          : 'স্মার্ট ক্লিপবোর্ড বন্ধ করেছি।',
        emotion: 'happy',
      };
    }
  }

  if (
    /\b(?:screen\s*hotkey|ctrl\+shift\+k)\b|স্ক্রিন\s*হটকি/i.test(text)
  ) {
    const val = extractToggleBoolean(text);
    if (val !== null) {
      return {
        kind: 'app_setting',
        settingKey: 'screen_hotkey_enabled',
        settingValue: val,
        replyText: val
          ? 'স্ক্রিন হটকি চালু করে দিয়েছি!'
          : 'স্ক্রিন হটকি বন্ধ করে দিয়েছি।',
        emotion: 'happy',
      };
    }
  }

  if (
    /\b(?:vault\s*auto\s*scan|auto\s*scan\s*vault)\b|ভল্ট\s*অটো\s*স্ক্যান/i.test(text)
  ) {
    const val = extractToggleBoolean(text);
    if (val !== null) {
      return {
        kind: 'app_setting',
        settingKey: 'vault_auto_scan_enabled',
        settingValue: val,
        replyText: val
          ? 'ভল্ট অটো স্ক্যান চালু করেছি!'
          : 'ভল্ট অটো স্ক্যান বন্ধ করেছি।',
        emotion: 'happy',
      };
    }
  }

  if (
    /\b(?:auto\s*speak|speak\s*replies|auto\s*voice\s*reply)\b|অটো\s*স্পিক|মুখে\s*বলা/i.test(text)
  ) {
    const val = extractToggleBoolean(text);
    if (val !== null) {
      return {
        kind: 'app_setting',
        settingKey: 'voice.autoSpeakReplies',
        settingValue: val,
        replyText: val
          ? 'অটো স্পিক চালু করে দিয়েছি!'
          : 'অটো স্পিক বন্ধ করে দিয়েছি।',
        emotion: 'happy',
      };
    }
  }

  if (/\b(?:tts|voice\s*output|kitsu\s*voice\s*output)\b|ভয়েস\s*আউটপুট|ভয়েস\s*আউটপুট/i.test(text)) {
    const val = extractToggleBoolean(text);
    if (val !== null) {
      return {
        kind: 'app_setting',
        settingKey: 'voice.ttsEnabled',
        settingValue: val,
        replyText: val
          ? 'ভয়েস আউটপুট চালু করেছি!'
          : 'ভয়েস আউটপুট বন্ধ করেছি।',
        emotion: 'happy',
      };
    }
  }

  if (/\b(?:pc\s*control|desktop\s*control)\b|পিসি\s*কন্ট্রোল/i.test(text)) {
    const val = extractToggleBoolean(text);
    if (val !== null && !/\b(?:open|show|tab|page)\b|খোলো|যাও|দেখাও/i.test(text)) {
      return {
        kind: 'app_setting',
        settingKey: 'pc_control.enabled',
        settingValue: val,
        replyText: val
          ? 'Windows PC Control চালু করে দিয়েছি!'
          : 'Windows PC Control বন্ধ করে দিয়েছি।',
        emotion: val ? 'happy' : 'caring',
      };
    }
  }

  if (/\b(?:memory\s*(?:system|mode)?)\b|মেমোরি|স্মৃতি/i.test(text)) {
    const val = extractToggleBoolean(text);
    if (val !== null && !/\b(?:open|show|page|tab|view)\b|খোলো|দেখাও|যাও/i.test(text)) {
      return {
        kind: 'app_setting',
        settingKey: 'memory_enabled',
        settingValue: val,
        replyText: val
          ? 'মেমোরি সিস্টেম চালু করে দিয়েছি!'
          : 'মেমোরি সিস্টেম বন্ধ করে দিয়েছি।',
        emotion: 'happy',
      };
    }
  }

  if (
    /\b(?:language|bhasha|vasa)\b|ভাষা/i.test(text) &&
    /\b(?:bangla|bengali|english|auto|koro|set|change)\b|বাংলা|ইংরেজি|অটো|করো|বদলাও/i.test(text)
  ) {
    if (/\b(?:english|en)\b|ইংরেজি/i.test(text)) {
      return {
        kind: 'app_setting',
        settingKey: 'language',
        settingValue: 'en',
        replyText: 'অ্যাপের ভাষা English করে দিয়েছি।',
        emotion: 'happy',
      };
    }
    if (/\b(?:bangla|bengali|bn)\b|বাংলা/i.test(text)) {
      return {
        kind: 'app_setting',
        settingKey: 'language',
        settingValue: 'bn',
        replyText: 'অ্যাপের ভাষা বাংলা করে দিয়েছি।',
        emotion: 'happy',
      };
    }
    if (/\bauto\b|অটো/i.test(text)) {
      return {
        kind: 'app_setting',
        settingKey: 'language',
        settingValue: 'auto',
        replyText: 'অ্যাপের ভাষা Auto করে দিয়েছি।',
        emotion: 'happy',
      };
    }
  }

  // 5. Character Preferences Toggles & Floating Size
  if (/\b(?:audio\s*vibe|beat\s*sync|vibe\s*sync)\b|অডিও\s*ভাইব|বিট\s*সিঙ্ক/i.test(text)) {
    const val = extractToggleBoolean(text);
    if (val !== null) {
      return {
        kind: 'character_pref',
        settingKey: 'audio_vibe_sync_enabled',
        settingValue: val ? 1 : 0,
        replyText: val
          ? 'অডিও বিট ভাইব সিঙ্ক চালু করেছি!'
          : 'অডিও বিট ভাইব সিঙ্ক বন্ধ করেছি।',
        emotion: val ? 'excited' : 'neutral',
      };
    }
  }

  if (/\b(?:window\s*sit(?:ting)?|sit\s*on\s*window)\b|উইন্ডোর\s*(?:ওপর|উপরে)\s*বসা/i.test(text)) {
    const val = extractToggleBoolean(text);
    if (val !== null) {
      return {
        kind: 'character_pref',
        settingKey: 'window_sitting_enabled',
        settingValue: val ? 1 : 0,
        replyText: val
          ? 'উইন্ডোর ওপর বসা চালু করে দিয়েছি!'
          : 'উইন্ডোর ওপর বসা বন্ধ করে দিয়েছি।',
        emotion: 'happy',
      };
    }
  }

  if (/\b(?:cursor\s*play|follow\s*(?:mouse|cursor))\b|কার্সার\s*ফলো|মাউস\s*ফলো/i.test(text)) {
    const val = extractToggleBoolean(text);
    if (val !== null) {
      return {
        kind: 'character_pref',
        settingKey: 'cursor_play_enabled',
        settingValue: val ? 1 : 0,
        replyText: val
          ? 'কার্সার ফলো চালু করে দিয়েছি!'
          : 'কার্সার ফলো বন্ধ করে দিয়েছি।',
        emotion: 'happy',
      };
    }
  }

  if (
    /\b(?:kitsu(?:'s)?\s*size|companion\s*size|floating\s*size)\b|কিৎসুর\s*সাইজ|সাইজ/i.test(text) &&
    /\b(?:small|tiny|mini|medium|normal|large|big|xl|extra\s*large|boro|choto)\b|ছোট|বড়|বড়|মিডিয়াম|মিডিয়াম|মাঝারি/i.test(
      text
    )
  ) {
    if (/\b(?:extra\s*large|xl)\b/i.test(text)) {
      return {
        kind: 'character_pref',
        settingKey: 'floating_size',
        settingValue: 280,
        replyText: 'কিৎসুর সাইজ Extra Large (280px) করে দিয়েছি!',
        emotion: 'excited',
      };
    }
    if (/\b(?:large|big|boro)\b|বড়|বড়/i.test(text)) {
      return {
        kind: 'character_pref',
        settingKey: 'floating_size',
        settingValue: 230,
        replyText: 'কিৎসুর সাইজ বড় (230px) করে দিয়েছি!',
        emotion: 'excited',
      };
    }
    if (/\b(?:small|tiny|mini|choto)\b|ছোট/i.test(text)) {
      return {
        kind: 'character_pref',
        settingKey: 'floating_size',
        settingValue: 130,
        replyText: 'কিৎসুর সাইজ ছোট (130px) করে দিয়েছি!',
        emotion: 'shy',
      };
    }
    return {
      kind: 'character_pref',
      settingKey: 'floating_size',
      settingValue: 180,
      replyText: 'কিৎসুর সাইজ মিডিয়াম (180px) করে দিয়েছি!',
      emotion: 'happy',
    };
  }

  // 6. Full Page & Sub-Tab Navigation (Every single Kitsu page & tab!)
  const navRules: Array<{
    test: RegExp;
    exact: RegExp;
    targetPage: NavPage;
    targetSubTab?:
      | ChatsHubTab
      | ToolsHubTab
      | CharacterHubTab
      | SettingsHubTab
      | QuickActionToolId;
    replyText: string;
    emotion?: KitsuEmotion;
  }> = [
    // Tools Hub sub-tabs (check specific tabs before generic "tools")
    {
      test: /\b(?:doc(?:ument)?\s*brain|pdf\s*brain|knowledge\s*base|pdf\s*qa)\b|ডকুমেন্ট\s*ব্রেইন|পিডিএফ\s*ব্রেইন|লোকাল\s*ডকুমেন্ট/i,
      exact: /^(?:doc(?:ument)?\s*brain|pdf\s*brain|ডকুমেন্ট\s*ব্রেইন|পিডিএফ\s*ব্রেইন)$/i,
      targetPage: 'tools',
      targetSubTab: 'doc_brain',
      replyText: 'Tools → Document Brain খুলে দিয়েছি!',
    },
    {
      test: /\b(?:agent\s*mode|auto\s*agent|multi[- ]step\s*agent)\b|এজেন্ট\s*মোড|এজেন্ট\s*প্যানেল/i,
      exact: /^(?:agent\s*mode|agent|এজেন্ট\s*মোড|এজেন্ট)$/i,
      targetPage: 'tools',
      targetSubTab: 'agent',
      replyText: 'Tools → Agent Mode খুলে দিয়েছি!',
    },
    {
      test: /\b(?:mini\s*games?|games?\s*(?:hub|page|tab)|story\s*rpg)\b|মিনি\s*গেম|গেমস?|স্টোরি\s*আরপিজি/i,
      exact: /^(?:mini\s*games?|games?|মিনি\s*গেম|গেমস?)$/i,
      targetPage: 'tools',
      targetSubTab: 'games',
      replyText: 'Tools → Games খুলে দিয়েছি! চলো খেলি!',
      emotion: 'excited',
    },
    {
      test: /\b(?:mobile\s*remote|phone\s*remote|remote\s*control)\b|মোবাইল\s*রিমোট|ফোন\s*রিমোট/i,
      exact: /^(?:mobile\s*remote|phone\s*remote|মোবাইল\s*রিমোট|ফোন\s*রিমোট)$/i,
      targetPage: 'tools',
      targetSubTab: 'mobile_remote',
      replyText: 'Tools → Mobile Remote খুলে দিয়েছি!',
    },
    {
      test: /\b(?:screenshot\s*vault|photo\s*vault|receipt\s*vault|vault\s*(?:page|tab))\b|স্ক্রিনশট\s*ভল্ট|ফটো\s*ভল্ট|ভল্ট/i,
      exact: /^(?:screenshot\s*vault|photo\s*vault|vault|স্ক্রিনশট\s*ভল্ট|ভল্ট)$/i,
      targetPage: 'tools',
      targetSubTab: 'vault',
      replyText: 'Tools → Screenshot Vault খুলে দিয়েছি!',
    },
    {
      test: /\b(?:schedules?\s*(?:page|tab|panel)?|automation\s*schedules?|routines?)\b|শিডিউল(?:স)?|অটোমেশন\s*শিডিউল|রুটিন/i,
      exact: /^(?:schedules?|শিডিউল(?:স)?|রুটিন)$/i,
      targetPage: 'tools',
      targetSubTab: 'schedules',
      replyText: 'Tools → Schedules খুলে দিয়েছি!',
    },
    {
      test: /\b(?:todo\s*(?:page|tab|list)?|to-?do\s*page|scheduled\s*tasks?)\b|টু-?ডু\s*পেজ|টু-?ডু\s*ট্যাব/i,
      exact: /^(?:todo|to-?do|টু-?ডু)$/i,
      targetPage: 'tools',
      targetSubTab: 'todo',
      replyText: 'Tools → Todo প্যানেল খুলে দিয়েছি!',
    },
    {
      test: /\b(?:pc\s*control|automation\s*tab|cursor\s*studio)\b|পিসি\s*কন্ট্রোল|কার্সার\s*স্টুডিও/i,
      exact: /^(?:pc\s*control|cursor\s*studio|পিসি\s*কন্ট্রোল|কার্সার\s*স্টুডিও)$/i,
      targetPage: 'tools',
      targetSubTab: 'pc_control',
      replyText: 'Tools → PC Control খুলে দিয়েছি!',
    },
    // Settings sub-tabs
    {
      test: /\b(?:permissions?\s*(?:tab|page|settings?|panel)?|approvals?\s*(?:tab|settings?)|access\s*control)\b|পারমিশন(?:স)?(?:\s*ট্যাব|\s*পেজ|\s*সেটিংস)?|অনুমতি(?:\s*ট্যাব|\s*পেজ|\s*সেটিংস)/i,
      exact: /^(?:permissions?(?:\s*(?:tab|page|settings?|panel))?|পারমিশন(?:স)?(?:\s*(?:ট্যাব|পেজ|সেটিংস))?|অনুমতি\s*(?:ট্যাব|পেজ|সেটিংস))$/i,
      targetPage: 'settings',
      targetSubTab: 'permissions',
      replyText: 'Settings → Permissions ট্যাব খুলে দিয়েছি!',
    },
    {
      test: /\b(?:api\s*keys?|api\s*settings?|ai\s*providers?|providers?\s*tab|gemini\s*key)\b|এপিআই\s*কি|এপিআই\s*সেটিংস|প্রোভাইডার/i,
      exact: /^(?:api\s*keys?|api\s*settings?|providers?|এপিআই\s*কি|এপিআই\s*সেটিংস)$/i,
      targetPage: 'settings',
      targetSubTab: 'api',
      replyText: 'Settings → API Keys & Providers খুলে দিয়েছি!',
    },
    {
      test: /\b(?:general\s*settings?|settings?\s*(?:page|tab)?|preferences?)\b|জেনারেল\s*সেটিংস|সেটিংস|সেটিং/i,
      exact: /^(?:settings?|preferences?|সেটিংস|সেটিং)$/i,
      targetPage: 'settings',
      targetSubTab: 'general',
      replyText: 'Settings পেজ খুলে দিয়েছি!',
    },
    // Character Hub sub-tabs
    {
      test: /\b(?:voice\s*studio|voice\s*settings?|voice\s*tab|tts\s*settings?)\b|ভয়েস\s*স্টুডিও|ভয়েস\s*স্টুডিও|ভয়েস\s*সেটিংস|ভয়েস\s*সেটিংস|গলার\s*সেটিংস/i,
      exact: /^(?:voice\s*studio|voice\s*settings?|ভয়েস\s*স্টুডিও|ভয়েস\s*স্টুডিও)$/i,
      targetPage: 'character',
      targetSubTab: 'voice',
      replyText: 'Character → Voice Studio খুলে দিয়েছি!',
    },
    {
      test: /\b(?:character\s*(?:studio|page|tab|look)?|appearance|look\s*tab|avatar\s*settings?)\b|ক্যারেক্টার(?:\s*স্টুডিও)?|অ্যাপিয়ারেন্স|লুক\s*ট্যাব/i,
      exact: /^(?:character(?:\s*studio)?|appearance|ক্যারেক্টার)$/i,
      targetPage: 'character',
      targetSubTab: 'look',
      replyText: 'Character Studio খুলে দিয়েছি!',
    },
    // Chats Hub sub-tabs
    {
      test: /\b(?:chat\s*history|conversation\s*history|history\s*tab|old\s*chats?)\b|চ্যাট\s*হিস্ট্রি|পুরোনো\s*চ্যাট|হিস্ট্রি/i,
      exact: /^(?:chat\s*history|history|চ্যাট\s*হিস্ট্রি|হিস্ট্রি)$/i,
      targetPage: 'chats',
      targetSubTab: 'history',
      replyText: 'Chats → History খুলে দিয়েছি!',
    },
    {
      test: /\b(?:chat\s*(?:page|tab|hub)?|chats)\b|চ্যাট(?:\s*পেজ)?/i,
      exact: /^(?:chat|chats|চ্যাট)$/i,
      targetPage: 'chats',
      targetSubTab: 'chat',
      replyText: 'Chats পেজ খুলে দিয়েছি!',
    },
    // Top-level pages
    {
      test: /\b(?:mcp\s*(?:hub|page|connectors?)?|connectors?)\b|এমসিপি(?:\s*হাব)?|কানেক্টর/i,
      exact: /^(?:mcp(?:\s*hub)?|এমসিপি)$/i,
      targetPage: 'mcp',
      replyText: 'MCP Hub খুলে দিয়েছি!',
    },
    {
      test: /\b(?:memory\s*(?:page|hub|tab)?|memories)\b|মেমোরি(?:\s*পেজ)?|স্মৃতি/i,
      exact: /^(?:memory|memories|মেমোরি|স্মৃতি)$/i,
      targetPage: 'memory',
      replyText: 'Memory পেজ খুলে দিয়েছি!',
    },
    {
      test: /\b(?:dashboard|home\s*(?:page|screen)?|main\s*page)\b|ড্যাশবোর্ড|হোম(?:\s*পেজ)?/i,
      exact: /^(?:dashboard|home|ড্যাশবোর্ড|হোম)$/i,
      targetPage: 'dashboard',
      replyText: 'Dashboard-এ ফিরে এসেছি!',
    },
    {
      test: /\b(?:tools?\s*(?:hub|page)?)\b|টুলস(?:\s*হাব|\s*পেজ)?/i,
      exact: /^(?:tools?|টুলস)$/i,
      targetPage: 'tools',
      replyText: 'Tools Hub খুলে দিয়েছি!',
    },
    // Dashboard Quick Action workbench tabs
    {
      test: /\b(?:timer\s*tab|open\s*timer|show\s*timer)\b|টাইমার\s*খোলো|টাইমার\s*ট্যাব/i,
      exact: /^(?:timer|টাইমার)$/i,
      targetPage: 'dashboard',
      targetSubTab: 'timer',
      replyText: 'Dashboard → Timer খুলে দিয়েছি!',
    },
    {
      test: /\b(?:stopwatch\s*tab|open\s*stopwatch|show\s*stopwatch)\b|স্টপওয়াচ\s*খোলো|স্টপওয়াচ\s*খোলো/i,
      exact: /^(?:stopwatch|স্টপওয়াচ|স্টপওয়াচ)$/i,
      targetPage: 'dashboard',
      targetSubTab: 'stopwatch',
      replyText: 'Dashboard → Stopwatch খুলে দিয়েছি!',
    },
    {
      test: /\b(?:sticky\s*notes?\s*tab|notes?\s*tab|open\s*notes?)\b|স্টিকি\s*নোট\s*খোলো|নোট\s*ট্যাব/i,
      exact: /^(?:sticky\s*notes?|notes?|নোটস?)$/i,
      targetPage: 'dashboard',
      targetSubTab: 'notes',
      replyText: 'Dashboard → Sticky Notes খুলে দিয়েছি!',
    },
  ];

  for (const rule of navRules) {
    if (rule.test.test(text) && hasNavigationIntent(text, rule.exact)) {
      return {
        kind: 'app_navigate',
        targetPage: rule.targetPage,
        targetSubTab: rule.targetSubTab,
        replyText: rule.replyText,
        emotion: rule.emotion || 'happy',
      };
    }
  }

  return null;
}

export function appAutomationToQuickActionPayload(
  cmd: AppAutomationCommand
): AiQuickActionPayload {
  switch (cmd.kind) {
    case 'app_navigate':
      return {
        type: 'app_navigate',
        targetPage: cmd.targetPage,
        targetSubTab: cmd.targetSubTab,
        prefillText: cmd.prefillText,
      };
    case 'app_system':
      return {
        type: 'app_system',
        systemAction: cmd.systemAction,
        prefillText: cmd.prefillText,
      };
    case 'app_setting':
      return {
        type: 'app_setting',
        settingKey: cmd.settingKey,
        settingValue: cmd.settingValue,
      };
    case 'character_pref':
      return {
        type: 'character_pref',
        settingKey: cmd.settingKey,
        settingValue: cmd.settingValue,
      };
  }
}
