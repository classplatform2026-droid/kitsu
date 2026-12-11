import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

// Use an isolated temporary SQLite data directory for tests
const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-pc-test-'));
process.env.KITSU_DATA_DIR = testDataDir;

import {
  closeDb,
  getDb,
  listPcActions,
  pruneOldPcActions,
  recordPcAction,
} from '../database/db.ts';
import {
  parseLocalBengaliIntent,
  processBanglaPcCommand,
  tryProcessChatPcCommand,
} from '../src/services/pcControl/bengaliIntentRouter.ts';
import {
  copyOrMoveSafeFile,
  createSafeFolder,
  organizeSafeFolder,
  readSafeFileMetadata,
  renameSafeItem,
  searchFilesAndFolders,
  sendSafeItemToRecycleBin,
} from '../src/services/pcControl/fileController.ts';
import {
  isSensitivePath,
  isSensitiveTextInput,
  resetEmergencyStop,
  triggerEmergencyStop,
  validateScreenCoordinates,
} from '../src/services/pcControl/securityEngine.ts';
import {
  getCpuUsagePct,
  getDiskUsageStats,
  getNetworkStatusInfo,
  getRamUsageStats,
} from '../src/services/pcControl/systemController.ts';
import {
  resolvePendingPcConfirmation,
  runPcToolWithSecurity,
} from '../src/services/pcControl/toolRegistry.ts';

describe('Kitsu Windows PC Control System', () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-files-test-'));

  before(() => {
    getDb();
    resetEmergencyStop();
  });

  after(() => {
    resetEmergencyStop();
    closeDb();
    fs.rmSync(testDataDir, { recursive: true, force: true });
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('parses natural Bangladeshi Bengali voice commands locally with 0 AI tokens', () => {
    const openChrome = parseLocalBengaliIntent('Kitsu, Chrome চালু করো।');
    assert.equal(openChrome?.kind, 'tool');
    assert.equal(openChrome?.toolName, 'OPEN_APPLICATION');
    assert.equal(openChrome?.parameters.application, 'chrome');
    assert.equal(openChrome?.usedAiRouter, false);

    const openDownloads = parseLocalBengaliIntent('Downloads folder খোলো।');
    assert.equal(openDownloads?.toolName, 'OPEN_FOLDER');
    assert.equal(openDownloads?.parameters.folder, 'Downloads');

    const ramQuery = parseLocalBengaliIntent('আমার কম্পিউটারের RAM কত ব্যবহার হচ্ছে?');
    assert.equal(ramQuery?.toolName, 'GET_RAM_USAGE');

    const volDown = parseLocalBengaliIntent('Volume কমিয়ে দাও।');
    assert.equal(volDown?.toolName, 'VOLUME_CONTROL');
    assert.equal(volDown?.parameters.action, 'down');

    const shot = parseLocalBengaliIntent('একটা Screenshot নাও।');
    assert.equal(shot?.toolName, 'TAKE_SCREENSHOT');

    const shutdown = parseLocalBengaliIntent('কম্পিউটার বন্ধ করো');
    assert.equal(shutdown?.toolName, 'SYSTEM_POWER');
    assert.equal(shutdown?.riskLevel, 'high');
    assert.equal(shutdown?.parameters.action, 'shutdown');
  });

  it('detects Banglish chat PC commands cleanly without hijacking regular chat', async () => {
    const volUp = parseLocalBengaliIntent('volum barao', { chatMode: true });
    assert.equal(volUp?.kind, 'tool');
    assert.equal(volUp?.toolName, 'VOLUME_CONTROL');
    assert.equal(volUp?.parameters.action, 'up');

    const chromeOpen = parseLocalBengaliIntent('chrome khulo', { chatMode: true });
    assert.equal(chromeOpen?.toolName, 'OPEN_APPLICATION');
    assert.equal(chromeOpen?.parameters.application, 'chrome');

    const ramBanglish = parseLocalBengaliIntent('ram koto', { chatMode: true });
    assert.equal(ramBanglish?.toolName, 'GET_RAM_USAGE');

    const dlOpen = parseLocalBengaliIntent('downloads folder khulo', { chatMode: true });
    assert.equal(dlOpen?.toolName, 'OPEN_FOLDER');
    assert.equal(dlOpen?.parameters.folder, 'Downloads');

    // Casual chat / coding questions must NOT trigger PC control
    assert.equal(parseLocalBengaliIntent('oi', { chatMode: true }), null);
    assert.equal(parseLocalBengaliIntent('what time complexity is this?', { chatMode: true }), null);
    assert.equal(parseLocalBengaliIntent('copy this react code', { chatMode: true }), null);
    assert.equal(parseLocalBengaliIntent('how to take screenshot in js', { chatMode: true }), null);
    assert.equal(await tryProcessChatPcCommand('open source license ki?'), null);

    // Executing safe RAM check via chat command helper works immediately
    const chatRamResult = await tryProcessChatPcCommand('ram koto');
    assert.equal(chatRamResult?.ok, true);
    assert.equal(chatRamResult?.toolName, 'GET_RAM_USAGE');
  });

  it('asks for clarification when folder command is ambiguous', () => {
    const clarify = parseLocalBengaliIntent('ফোল্ডার খোলো');
    assert.equal(clarify?.kind, 'clarification');
    assert.ok(clarify?.clarificationBangla);
  });

  it('enforces security guards for sensitive paths, credentials, and coordinates', () => {
    assert.equal(isSensitivePath('/home/user/.env'), true);
    assert.equal(isSensitivePath('C:\\Users\\Demo\\.ssh\\id_rsa'), true);
    assert.equal(isSensitivePath('C:\\Windows\\System32\\cmd.exe'), true);
    assert.equal(isSensitivePath('/home/user/Documents/notes.txt'), false);

    assert.equal(isSensitiveTextInput('my password is secret123'), true);
    assert.equal(isSensitiveTextInput('AIzaSyFakeKey12345678901234567890'), true);
    assert.equal(isSensitiveTextInput('Hello Kitsu, write this note'), false);

    const validCoords = validateScreenCoordinates(320, 480);
    assert.equal(validCoords.valid, true);
    const badCoords = validateScreenCoordinates(-10, 999999);
    assert.equal(badCoords.valid, false);
  });

  it('performs safe folder/file operations with overwrite and traversal protection', async () => {
    const created = createSafeFolder({
      parentFolder: workDir,
      folderName: 'BanglaNotes',
      approvedFolders: [workDir],
    });
    assert.equal(created.ok, true);
    assert.ok(created.createdPath);

    // Path traversal must be rejected
    const traversal = createSafeFolder({
      parentFolder: workDir,
      folderName: '../escape-attempt',
      approvedFolders: [workDir],
    });
    assert.equal(traversal.ok, false);

    // Create sample files inside workDir
    const samplePdf = path.join(workDir, 'report.pdf');
    const samplePng = path.join(workDir, 'banner.png');
    fs.writeFileSync(samplePdf, 'pdf-bytes');
    fs.writeFileSync(samplePng, 'png-bytes');

    const found = searchFilesAndFolders({
      query: '',
      extension: 'pdf',
      folder: workDir,
      approvedFolders: [workDir],
    });
    assert.equal(found.length, 1);
    assert.equal(found[0].name, 'report.pdf');

    const meta = readSafeFileMetadata(samplePdf, [workDir]);
    assert.equal(meta.ok, true);
    assert.equal(meta.metadata?.name, 'report.pdf');

    // Rename without overwriting
    const renamed = renameSafeItem({
      targetPath: samplePdf,
      newName: 'report-v2.pdf',
      approvedFolders: [workDir],
    });
    assert.equal(renamed.ok, true);
    assert.ok(renamed.newPath);

    const copied = copyOrMoveSafeFile({
      mode: 'copy',
      sourcePath: renamed.newPath!,
      destFolder: created.createdPath!,
      approvedFolders: [workDir],
    });
    assert.equal(copied.ok, true);

    // Attempting to copy again to the same destination must NOT overwrite
    const duplicateCopy = copyOrMoveSafeFile({
      mode: 'copy',
      sourcePath: renamed.newPath!,
      destFolder: created.createdPath!,
      approvedFolders: [workDir],
    });
    assert.equal(duplicateCopy.ok, false);

    // Safe folder organization moves loose files into Images / Documents subfolders
    const organized = organizeSafeFolder({
      folder: workDir,
      approvedFolders: [workDir],
    });
    assert.equal(organized.ok, true);
    assert.ok(organized.movedCount >= 1);

    // Safe delete moves file to Recycle Bin / reversible trash instead of permanent unlink
    const deleted = await sendSafeItemToRecycleBin({
      targetPath: copied.destPath!,
      approvedFolders: [workDir],
    });
    assert.equal(deleted.ok, true);
    assert.equal(fs.existsSync(copied.destPath!), false);
    if (deleted.recycledPath && deleted.recycledPath.includes('.kitsu-trash') && fs.existsSync(deleted.recycledPath)) {
      fs.rmSync(deleted.recycledPath, { recursive: true, force: true });
    }
  });

  it('requires explicit confirmation for MEDIUM and HIGH risk tools and respects rejection/emergency stop', async () => {
    const powerRes = await processBanglaPcCommand({
      text: 'কম্পিউটার বন্ধ করো',
      source: 'voice',
    });
    assert.equal(powerRes.status, 'pending_confirmation');
    assert.equal(powerRes.requiresConfirmation, true);
    assert.ok(powerRes.confirmationId);

    const rejected = await resolvePendingPcConfirmation({
      confirmationId: powerRes.confirmationId!,
      approved: false,
    });
    assert.equal(rejected.status, 'rejected');

    // Non-allowlisted shortcut must fail validation
    const invalidShortcut = await runPcToolWithSecurity({
      toolName: 'KEYBOARD_ACTION',
      rawParams: { shortcut: 'format_drive' },
      source: 'ui',
    });
    assert.equal(invalidShortcut.status, 'clarification');

    // Emergency stop blocks any subsequent tool call until reset
    triggerEmergencyStop();
    const blocked = await processBanglaPcCommand({
      text: 'আমার কম্পিউটারের RAM কত ব্যবহার হচ্ছে?',
      source: 'voice',
    });
    assert.equal(blocked.status, 'aborted');
    resetEmergencyStop();
  });

  it('reads real system stats and persists/redacts SQLite audit logs', async () => {
    const ram = getRamUsageStats();
    const disk = getDiskUsageStats();
    const net = getNetworkStatusInfo();
    const cpu = await getCpuUsagePct();

    assert.ok(ram.totalGb > 0);
    assert.ok(disk.totalGb > 0);
    assert.equal(typeof net.online, 'boolean');
    assert.ok(cpu.cores >= 1);

    const row = recordPcAction({
      toolName: 'KEYBOARD_ACTION',
      intent: 'KEYBOARD_ACTION',
      riskLevel: 'medium',
      parameters: { text: 'hello', apiKey: 'secret-value-should-redact' },
      status: 'executed',
      bengaliResponse: 'হয়ে গেছে!',
      source: 'ui',
    });

    assert.ok(row.parameters_json.includes('[REDACTED]'));
    assert.equal(row.parameters_json.includes('secret-value-should-redact'), false);

    const history = listPcActions(10);
    assert.ok(history.some((h) => h.id === row.id));
    assert.equal(pruneOldPcActions(30), 0);
  });
});
