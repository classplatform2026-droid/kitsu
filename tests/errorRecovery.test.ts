import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import {
  classifyPcToolError,
  findSafeAutoFallback,
  findWebFallbackForApp,
  isRetryableReadOnlyTool,
  runWithTimeout,
  ToolTimeoutError,
} from '../src/services/pcControl/errorRecoveryEngine.ts';
import {
  resetEmergencyStop,
  triggerEmergencyStop,
} from '../src/services/pcControl/securityEngine.ts';
import { runPcToolWithSecurity } from '../src/services/pcControl/toolRegistry.ts';

after(() => {
  resetEmergencyStop();
});

describe('Smart Error Recovery & Fallback Routing', () => {
  it('classifies common PC tool failures with actionable Bengali guidance and safe allowlisted options', () => {
    const appMiss = classifyPcToolError({
      toolName: 'OPEN_APPLICATION',
      params: { application: 'Spotify' },
      errorMessage: 'App not installed',
      bengaliResponse: 'Spotify খুঁজে পাইনি',
    });
    assert.equal(appMiss.code, 'APP_NOT_FOUND');
    assert.ok(appMiss.options.some((o) => o.toolName === 'OPEN_WEBSITE'));
    assert.ok(appMiss.options.some((o) => o.toolName === 'SEARCH_APPS'));

    const locked = classifyPcToolError({
      toolName: 'MOVE_FILE',
      params: { sourcePath: 'Downloads/report.pdf', destFolder: 'Documents' },
      errorMessage: 'EBUSY: resource busy or locked',
    });
    assert.equal(locked.code, 'FILE_LOCKED');
    assert.equal(locked.retryable, true);
    assert.ok(locked.options.some((o) => o.kind === 'retry_tool'));
    assert.ok(locked.options.some((o) => o.toolName === 'LIST_RUNNING_APPS'));

    const missingFile = classifyPcToolError({
      toolName: 'OPEN_FILE',
      params: { path: 'Downloads/invoice_2026.pdf' },
      errorMessage: 'ENOENT: no such file or directory',
    });
    assert.equal(missingFile.code, 'FILE_NOT_FOUND');
    const searchOpt = missingFile.options.find((o) => o.toolName === 'SEARCH_FILES');
    assert.ok(searchOpt);
    assert.equal(searchOpt.parameters?.query, 'invoice_2026');

    const outsideRoot = classifyPcToolError({
      toolName: 'OPEN_FOLDER',
      params: { folder: 'C:\\Windows\\System32' },
      errorMessage: 'Path is outside allowed roots',
    });
    assert.equal(outsideRoot.code, 'PATH_OUTSIDE_ALLOWED_ROOTS');
    assert.ok(outsideRoot.options.some((o) => o.kind === 'navigate' && o.navigatePage === 'settings'));

    const expired = classifyPcToolError({
      toolName: 'CONFIRM_ACTION',
      params: {},
      errorMessage: 'Confirmation token expired or not found.',
    });
    assert.equal(expired.code, 'CONFIRMATION_EXPIRED');
    assert.equal(expired.retryable, true);
  });

  it('routes safe low-risk web fallbacks only for known desktop apps and never for mutations', () => {
    const web = findWebFallbackForApp('WhatsApp Desktop');
    assert.ok(web);
    assert.equal(web.urlOrSite, 'https://web.whatsapp.com');

    const autoFallback = findSafeAutoFallback({
      toolName: 'OPEN_APPLICATION',
      params: { application: 'Notion' },
      errorCode: 'APP_NOT_FOUND',
    });
    assert.ok(autoFallback);
    assert.equal(autoFallback.fallbackToolName, 'OPEN_WEBSITE');
    assert.equal(autoFallback.parameters.urlOrSite, 'https://www.notion.so');

    // Must never auto-fallback unknown apps or destructive/medium tools
    assert.equal(
      findSafeAutoFallback({
        toolName: 'OPEN_APPLICATION',
        params: { application: 'CustomInternalBinaryXYZ' },
        errorCode: 'APP_NOT_FOUND',
      }),
      null
    );
    assert.equal(
      findSafeAutoFallback({
        toolName: 'DELETE_FILE',
        params: { path: 'Downloads/foo.txt' },
        errorCode: 'FILE_NOT_FOUND',
      }),
      null
    );
  });

  it('restricts automatic retry strictly to read-only idempotent tools', () => {
    assert.equal(isRetryableReadOnlyTool('GET_RAM_USAGE'), true);
    assert.equal(isRetryableReadOnlyTool('SEARCH_FILES'), true);
    assert.equal(isRetryableReadOnlyTool('AUDIT_FOLDER_STORAGE'), true);

    assert.equal(isRetryableReadOnlyTool('DELETE_FILE'), false);
    assert.equal(isRetryableReadOnlyTool('ORGANIZE_FOLDER'), false);
    assert.equal(isRetryableReadOnlyTool('MOVE_FILE'), false);
    assert.equal(isRetryableReadOnlyTool('RENAME_ITEM'), false);
    assert.equal(isRetryableReadOnlyTool('COPY_FILE'), false);
    assert.equal(isRetryableReadOnlyTool('CLOSE_APPLICATION'), false);
  });

  it('enforces per-tool timeout and external abort signal cleanly', async () => {
    const okVal = await runWithTimeout(async () => 'done', 500);
    assert.equal(okVal, 'done');

    await assert.rejects(
      () => runWithTimeout(() => new Promise((resolve) => setTimeout(resolve, 400)), 40),
      (err) => err instanceof ToolTimeoutError
    );

    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    await assert.rejects(
      () =>
        runWithTimeout(
          () => new Promise((resolve) => setTimeout(resolve, 400)),
          1000,
          controller.signal
        ),
      /Emergency Stop/
    );
  });

  it('attaches structured recovery metadata and durationMs from runPcToolWithSecurity', async () => {
    const unknownRes = await runPcToolWithSecurity({
      toolName: 'DOES_NOT_EXIST_TOOL',
      rawParams: {},
      source: 'ui',
    });
    assert.equal(unknownRes.ok, false);
    assert.equal(unknownRes.recovery?.code, 'TOOL_UNKNOWN');
    assert.equal(typeof unknownRes.durationMs, 'number');

    const ramRes = await runPcToolWithSecurity({
      toolName: 'GET_RAM_USAGE',
      rawParams: {},
      source: 'ui',
    });
    assert.equal(ramRes.ok, true);
    assert.equal(ramRes.attempts, 1);
    assert.equal(typeof ramRes.durationMs, 'number');

    triggerEmergencyStop();
    try {
      const stoppedRes = await runPcToolWithSecurity({
        toolName: 'GET_RAM_USAGE',
        rawParams: {},
        source: 'ui',
      });
      assert.equal(stoppedRes.ok, false);
      assert.equal(stoppedRes.recovery?.code, 'EMERGENCY_STOPPED');
      assert.ok(stoppedRes.recovery?.options.some((o) => o.kind === 'navigate'));
    } finally {
      resetEmergencyStop();
    }
  });
});
