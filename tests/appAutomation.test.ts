import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  appAutomationToQuickActionPayload,
  parseAppAutomationCommand,
} from '../src/services/quickActions/appAutomationRouter.ts';

describe('Full App Voice & Text Automation Router', () => {
  it('navigates to every top-level page in Bangla, Banglish, and English', () => {
    const cases: Array<[string, string]> = [
      ['ড্যাশবোর্ড খোলো', 'dashboard'],
      ['go to home', 'dashboard'],
      ['চ্যাট পেজে যাও', 'chats'],
      ['tools hub open koro', 'tools'],
      ['এমসিপি হাব খোলো', 'mcp'],
      ['open memory page', 'memory'],
      ['ক্যারেক্টার স্টুডিও খোলো', 'character'],
      ['সেটিংস দেখাও', 'settings'],
    ];

    for (const [utterance, expectedPage] of cases) {
      const res = parseAppAutomationCommand(utterance);
      assert.ok(res, `Expected command to match: ${utterance}`);
      assert.equal(res.kind, 'app_navigate');
      assert.equal(res.targetPage, expectedPage);
    }
  });

  it('navigates to every sub-tab across Tools, Chats, Character, Settings, and Dashboard', () => {
    const cases: Array<[string, string, string]> = [
      ['ডকুমেন্ট ব্রেইন খোলো', 'tools', 'doc_brain'],
      ['pdf brain kholo', 'tools', 'doc_brain'],
      ['এজেন্ট মোড চালু করো', 'tools', 'agent'],
      ['open mini games', 'tools', 'games'],
      ['মোবাইল রিমোট খোলো', 'tools', 'mobile_remote'],
      ['স্ক্রিনশট ভল্ট দেখাও', 'tools', 'vault'],
      ['শিডিউল খোলো', 'tools', 'schedules'],
      ['open todo tab', 'tools', 'todo'],
      ['পিসি কন্ট্রোল খোলো', 'tools', 'pc_control'],
      ['কার্সার স্টুডিও দেখাও', 'tools', 'pc_control'],
      ['চ্যাট হিস্ট্রি দেখাও', 'chats', 'history'],
      ['ভয়েস স্টুডিও খোলো', 'character', 'voice'],
      ['open api keys', 'settings', 'api'],
      ['জেনারেল সেটিংস দেখাও', 'settings', 'general'],
      ['টাইমার খোলো', 'dashboard', 'timer'],
      ['স্টপওয়াচ খোলো', 'dashboard', 'stopwatch'],
      ['স্টিকি নোট খোলো', 'dashboard', 'notes'],
    ];

    for (const [utterance, expectedPage, expectedTab] of cases) {
      const res = parseAppAutomationCommand(utterance);
      assert.ok(res, `Expected sub-tab command to match: ${utterance}`);
      assert.equal(res.kind, 'app_navigate');
      assert.equal(res.targetPage, expectedPage);
      assert.equal(res.targetSubTab, expectedTab);
    }
  });

  it('handles global system actions including overlays, voice, chat, and confirmations', () => {
    assert.equal(parseAppAutomationCommand('কার্সার বার খোলো')?.kind, 'app_system');
    assert.equal(
      (parseAppAutomationCommand('cursor bar close koro') as { systemAction?: string })?.systemAction,
      'cursor_hud_close'
    );
    assert.equal(
      (parseAppAutomationCommand('ফোন মাইক খোলো') as { systemAction?: string })?.systemAction,
      'phone_mic_open'
    );
    assert.equal(
      (parseAppAutomationCommand('নতুন চ্যাট খোলো') as { systemAction?: string })?.systemAction,
      'chat_new'
    );
    assert.equal(
      (parseAppAutomationCommand('স্ক্রিন হেল্প দাও') as { systemAction?: string })?.systemAction,
      'screen_help_run'
    );
    assert.equal(
      (parseAppAutomationCommand('ফ্লোটিং কিৎসু লুকাও') as { systemAction?: string })?.systemAction,
      'floating_hide'
    );
    assert.equal(
      (parseAppAutomationCommand('মাইক মিউট করো') as { systemAction?: string })?.systemAction,
      'voice_mute'
    );
    assert.equal(
      (parseAppAutomationCommand('আনমিউট করো') as { systemAction?: string })?.systemAction,
      'voice_unmute'
    );
    assert.equal(
      (parseAppAutomationCommand('চুপ করো') as { systemAction?: string })?.systemAction,
      'voice_stop'
    );
    assert.equal(
      (parseAppAutomationCommand('লাইভ ভয়েস বন্ধ করো') as { systemAction?: string })?.systemAction,
      'live_voice_end'
    );
    assert.equal(
      (parseAppAutomationCommand('অ্যাপ রিফ্রেশ করো') as { systemAction?: string })?.systemAction,
      'workspace_refresh'
    );
    assert.equal(
      (parseAppAutomationCommand('হ্যাঁ', { hasPendingConfirm: true }) as { systemAction?: string })
        ?.systemAction,
      'confirm_approve'
    );
    assert.equal(
      (parseAppAutomationCommand('না বাতিল করো', { hasPendingConfirm: true }) as { systemAction?: string })
        ?.systemAction,
      'confirm_cancel'
    );
    assert.equal(parseAppAutomationCommand('হ্যাঁ', { hasPendingConfirm: false }), null);
  });

  it('toggles app settings and character preferences cleanly', () => {
    const memOff = parseAppAutomationCommand('মেমোরি বন্ধ করো');
    assert.equal(memOff?.kind, 'app_setting');
    assert.equal((memOff as { settingKey: string; settingValue: boolean }).settingKey, 'memory_enabled');
    assert.equal((memOff as { settingKey: string; settingValue: boolean }).settingValue, false);

    const autoSpeakOn = parseAppAutomationCommand('turn on auto speak');
    assert.equal(autoSpeakOn?.kind, 'app_setting');
    assert.equal(
      (autoSpeakOn as { settingKey: string; settingValue: boolean }).settingKey,
      'voice.autoSpeakReplies'
    );
    assert.equal((autoSpeakOn as { settingValue: boolean }).settingValue, true);

    const langBn = parseAppAutomationCommand('ভাষা বাংলা করো');
    assert.equal(langBn?.kind, 'app_setting');
    assert.equal((langBn as { settingValue: string }).settingValue, 'bn');

    const vibeOff = parseAppAutomationCommand('অডিও ভাইব বন্ধ করো');
    assert.equal(vibeOff?.kind, 'character_pref');
    assert.equal((vibeOff as { settingValue: number }).settingValue, 0);

    const sizeBig = parseAppAutomationCommand('কিৎসুর সাইজ বড় করো');
    assert.equal(sizeBig?.kind, 'character_pref');
    assert.equal((sizeBig as { settingValue: number }).settingValue, 230);

    const payload = appAutomationToQuickActionPayload(sizeBig!);
    assert.equal(payload.type, 'character_pref');
    assert.equal(payload.settingKey, 'floating_size');
    assert.equal(payload.settingValue, 230);
  });

  it('avoids hijacking how-to questions, complaints, and normal conversation', () => {
    assert.equal(parseAppAutomationCommand('মেমোরি কীভাবে কাজ করে?'), null);
    assert.equal(parseAppAutomationCommand('what is document brain'), null);
    assert.equal(parseAppAutomationCommand('সেটিংস কাজ করছে না'), null);
    assert.equal(parseAppAutomationCommand('আজকে আমার মনটা ভালো নেই'), null);
    assert.equal(parseAppAutomationCommand('how do I configure API keys'), null);
  });
});
