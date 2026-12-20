import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_PERMISSION_TOOLS,
  buildPermissionPreset,
  createDefaultPcPermissions,
  mergePcControlPermissions,
  normalizePcPermissions,
  resolvePcToolPermission,
} from '../src/services/pcControl/permissionPolicy.ts';
import { parseAppAutomationCommand } from '../src/services/quickActions/appAutomationRouter.ts';

describe('Permissions Policy & Voice Tab Routing', () => {
  it('defaults to allow for low risk and ask for medium/high risk actions', () => {
    const defaults = createDefaultPcPermissions();
    assert.equal(resolvePcToolPermission('OPEN_APPLICATION', 'low', defaults).mode, 'allow');
    assert.equal(resolvePcToolPermission('GET_RAM_USAGE', 'low', defaults).mode, 'allow');
    assert.equal(resolvePcToolPermission('SMART_CONTEXT_TYPE', 'medium', defaults).mode, 'ask');
    assert.equal(resolvePcToolPermission('DELETE_FILE', 'high', defaults).mode, 'ask');
    assert.equal(resolvePcToolPermission('SYSTEM_POWER', 'high', defaults).mode, 'ask');
    assert.equal(defaults.cursorTyping, 'allow');
  });

  it('respects tool override > category > risk precedence', () => {
    const custom = mergePcControlPermissions(createDefaultPcPermissions(), {
      categories: {
        ...createDefaultPcPermissions().categories,
        mouse_keyboard: 'allow',
        file_delete: 'deny',
      },
      toolOverrides: {
        SMART_CONTEXT_TYPE: 'ask',
        OPEN_APPLICATION: 'deny',
      },
    });

    assert.equal(resolvePcToolPermission('KEYBOARD_ACTION', 'medium', custom).mode, 'allow');
    assert.equal(resolvePcToolPermission('SMART_CONTEXT_TYPE', 'medium', custom).mode, 'ask');
    assert.equal(resolvePcToolPermission('SMART_CONTEXT_TYPE', 'medium', custom).source, 'tool');
    assert.equal(resolvePcToolPermission('OPEN_APPLICATION', 'low', custom).mode, 'deny');
    assert.equal(resolvePcToolPermission('DELETE_FILE', 'high', custom).mode, 'deny');
  });

  it('applies presets cleanly and normalizes invalid values safely', () => {
    const strict = buildPermissionPreset('strict');
    assert.equal(strict.categories.file_delete, 'deny');
    assert.equal(strict.categories.system_power, 'deny');
    assert.equal(strict.cursorTyping, 'ask');

    const handsFree = buildPermissionPreset('hands_free');
    assert.equal(handsFree.categories.mouse_keyboard, 'allow');
    assert.equal(handsFree.categories.file_modify, 'allow');
    assert.equal(handsFree.categories.file_delete, 'ask');

    const normalized = normalizePcPermissions({
      cursorTyping: 'invalid' as 'allow',
      toolOverrides: { OPEN_WEBSITE: 'deny', BAD_TOOL: 'maybe' as 'allow' },
    });
    assert.equal(normalized.cursorTyping, 'allow');
    assert.equal(normalized.toolOverrides.OPEN_WEBSITE, 'deny');
    assert.equal(normalized.toolOverrides.BAD_TOOL, undefined);
    assert.ok(ALL_PERMISSION_TOOLS.length >= 35);
  });

  it('opens Settings → Permissions tab via Bangla, Banglish, and English voice commands', () => {
    for (const phrase of [
      'পারমিশন ট্যাব খোলো',
      'পারমিশন সেটিংস',
      'permissions open koro',
      'open permissions page',
      'অনুমতি সেটিংস দেখাও',
    ]) {
      const cmd = parseAppAutomationCommand(phrase);
      assert.ok(cmd && cmd.kind === 'app_navigate', `Expected match for: ${phrase}`);
      assert.equal(cmd.targetPage, 'settings');
      assert.equal(cmd.targetSubTab, 'permissions');
    }
  });
});
