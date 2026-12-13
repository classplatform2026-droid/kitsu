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
  updateSettings,
} from '../database/db.ts';
import {
  openApplicationByName,
  resolveWebsiteTarget,
} from '../src/services/pcControl/appController.ts';
import {
  parseLocalBengaliIntent,
  processBanglaPcCommand,
  tryProcessChatPcCommand,
} from '../src/services/pcControl/bengaliIntentRouter.ts';
import {
  auditSafeFolderStorage,
  copyOrMoveSafeFile,
  createSafeFolder,
  organizeSafeFolder,
  readSafeFileMetadata,
  renameSafeItem,
  searchFilesAndFolders,
  sendSafeItemToRecycleBin,
} from '../src/services/pcControl/fileController.ts';
import {
  findLocalPlayableMedia,
  playMediaTrack,
  resolveSafeDownloadDirectory,
  sanitizeMediaFilename,
  validatePublicDownloadUrl,
} from '../src/services/pcControl/mediaController.ts';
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

    // Website & YouTube requests in chat open in browser instead of failing as missing desktop app
    const ytIntent = parseLocalBengaliIntent('YouTube open koro', { chatMode: true });
    assert.equal(ytIntent?.toolName, 'OPEN_WEBSITE');
    assert.equal(ytIntent?.parameters.urlOrSite, 'youtube');

    const ytSearch = parseLocalBengaliIntent('youtube e lo-fi beats search koro', {
      chatMode: true,
    });
    assert.equal(ytSearch?.toolName, 'OPEN_WEBSITE');
    assert.equal(ytSearch?.parameters.urlOrSite, 'youtube');
    assert.match(String(ytSearch?.parameters.searchQuery || ''), /lo-fi beats/i);

    const fbBrowser = parseLocalBengaliIntent('Chrome e facebook khulo', { chatMode: true });
    assert.equal(fbBrowser?.toolName, 'OPEN_WEBSITE');
    assert.equal(fbBrowser?.parameters.preferredBrowser, 'chrome');
    assert.equal(fbBrowser?.parameters.urlOrSite, 'facebook');

    // Tab & screen window commands work in both voice and chatMode
    const tabClose = parseLocalBengaliIntent('tab close koro', { chatMode: true });
    assert.equal(tabClose?.toolName, 'KEYBOARD_ACTION');
    assert.equal(tabClose?.parameters.shortcut, 'close_tab');

    const newTab = parseLocalBengaliIntent('notun tab khulo', { chatMode: true });
    assert.equal(newTab?.toolName, 'KEYBOARD_ACTION');
    assert.equal(newTab?.parameters.shortcut, 'new_tab');

    const minimalWindow = parseLocalBengaliIntent('minimal koro', { chatMode: true });
    assert.equal(minimalWindow?.toolName, 'MANAGE_WINDOW');
    assert.equal(minimalWindow?.parameters.action, 'minimize');
    assert.equal(minimalWindow?.parameters.application, 'active');

    const fullScreen = parseLocalBengaliIntent('full screen koro', { chatMode: true });
    assert.equal(fullScreen?.toolName, 'MANAGE_WINDOW');
    assert.equal(fullScreen?.parameters.action, 'fullscreen');

    const smallScreen = parseLocalBengaliIntent('soto screen koro', { chatMode: true });
    assert.equal(smallScreen?.toolName, 'MANAGE_WINDOW');
    assert.equal(smallScreen?.parameters.action, 'small_screen');

    // Song and video download intent routing
    const songDl = parseLocalBengaliIntent('Shape of You song download koro', { chatMode: true });
    assert.equal(songDl?.toolName, 'DOWNLOAD_MEDIA');
    assert.equal(songDl?.parameters.mediaType, 'audio');
    assert.match(String(songDl?.parameters.query || ''), /Shape of You/i);

    const videoDl = parseLocalBengaliIntent('video download https://example.com/clip.mp4', {
      chatMode: true,
    });
    assert.equal(videoDl?.toolName, 'DOWNLOAD_MEDIA');
    assert.equal(videoDl?.parameters.mediaType, 'video');
    assert.equal(videoDl?.parameters.url, 'https://example.com/clip.mp4');

    // Song / Music playback routing ("Ekta gan play koro" & named song requests)
    const playAnySong = parseLocalBengaliIntent('Ekta gan play koro', { chatMode: true });
    assert.equal(playAnySong?.toolName, 'PLAY_MEDIA');
    assert.equal(playAnySong?.parameters.mediaType, 'audio');
    assert.equal(playAnySong?.parameters.preferredSource, 'auto');
    assert.equal(playAnySong?.parameters.query, '');

    const playNamedSong = parseLocalBengaliIntent('Shape of You gan play koro', {
      chatMode: true,
    });
    assert.equal(playNamedSong?.toolName, 'PLAY_MEDIA');
    assert.equal(playNamedSong?.parameters.mediaType, 'audio');
    assert.match(String(playNamedSong?.parameters.query || ''), /Shape of You/i);

    const playSpotify = parseLocalBengaliIntent('Spotify te Kesariya song play koro', {
      chatMode: true,
    });
    assert.equal(playSpotify?.toolName, 'PLAY_MEDIA');
    assert.equal(playSpotify?.parameters.preferredSource, 'spotify');
    assert.match(String(playSpotify?.parameters.query || ''), /Kesariya/i);
  });

  it('plays local approved audio files when available and falls back safely to YouTube', async () => {
    const sampleMp3 = path.join(workDir, 'amar-sonar-gan.mp3');
    fs.writeFileSync(sampleMp3, 'fake-mp3-bytes');

    const localMatch = findLocalPlayableMedia({
      mediaType: 'audio',
      query: 'amar sonar',
      approvedFolders: [workDir],
    });
    assert.ok(localMatch);
    assert.equal(localMatch?.name, 'amar-sonar-gan.mp3');

    const localPlayed = await playMediaTrack({
      query: 'amar sonar',
      mediaType: 'audio',
      preferredSource: 'local',
      approvedFolders: [workDir],
    });
    assert.equal(localPlayed.ok, true);
    assert.equal(localPlayed.source, 'local');
    assert.equal(localPlayed.filename, 'amar-sonar-gan.mp3');

    const youtubeFallback = await playMediaTrack({
      query: 'Unmatched Song Name 12345',
      mediaType: 'audio',
      preferredSource: 'youtube',
      approvedFolders: [workDir],
    });
    assert.equal(youtubeFallback.ok, true);
    assert.equal(youtubeFallback.source, 'youtube');
    assert.ok(youtubeFallback.url?.includes('youtube.com/results?search_query='));
  });

  it('resolves websites as browser fallback and enforces SSRF/path safety on media downloads', async () => {
    const resolvedYt = resolveWebsiteTarget('youtube', 'lo-fi');
    assert.equal(resolvedYt.ok, true);
    assert.equal(resolvedYt.target?.name, 'YouTube');
    assert.ok(resolvedYt.target?.url.includes('youtube.com/results?search_query=lo-fi'));

    const fallbackOpen = await openApplicationByName('YouTube');
    assert.equal(fallbackOpen.ok, true);
    assert.equal(fallbackOpen.openedWebsite?.url, 'https://www.youtube.com');

    assert.equal(resolveWebsiteTarget('javascript:alert(1)').ok, false);

    // Media URL SSRF checks (sync hostname/scheme + async DNS)
    const loopbackBlocked = await validatePublicDownloadUrl('http://127.0.0.1/test.mp3');
    assert.equal(loopbackBlocked.valid, false);
    const metadataBlocked = await validatePublicDownloadUrl('http://169.254.169.254/latest/meta-data');
    assert.equal(metadataBlocked.valid, false);
    const fileSchemeBlocked = await validatePublicDownloadUrl('file:///etc/passwd');
    assert.equal(fileSchemeBlocked.valid, false);

    assert.equal(sanitizeMediaFilename('../../bad:file?.mp4'), 'bad_file_.mp4');
    const audioDir = resolveSafeDownloadDirectory('audio', []);
    assert.equal(audioDir.ok, true);
    assert.equal(path.basename(audioDir.dir || ''), 'Downloads');

    // Download tool requires explicit user confirmation (medium risk)
    const dlPrompt = await tryProcessChatPcCommand('Shape of You song download koro');
    assert.equal(dlPrompt?.status, 'pending_confirmation');
    assert.equal(dlPrompt?.requiresConfirmation, true);
    assert.equal(dlPrompt?.toolName, 'DOWNLOAD_MEDIA');
    if (dlPrompt?.confirmationId) {
      await resolvePendingPcConfirmation({
        confirmationId: dlPrompt.confirmationId,
        approved: false,
      });
    }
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

  it('parses Bengali Smart Organizer and large/unnecessary file audit intents with 0 tokens', () => {
    const orgIntent = parseLocalBengaliIntent('আমার Downloads ফোল্ডার গুছিয়ে দাও');
    assert.ok(orgIntent);
    assert.equal(orgIntent.kind, 'tool');
    assert.equal(orgIntent.toolName, 'ORGANIZE_FOLDER');
    assert.equal(orgIntent.parameters.folder, 'Downloads');
    assert.equal(orgIntent.usedAiRouter, false);

    const catListIntent = parseLocalBengaliIntent(
      'ছবি, PDF, ভিডিও ও সফটওয়্যারগুলো আলাদা ফোল্ডারে সাজিয়ে দাও'
    );
    assert.ok(catListIntent);
    assert.equal(catListIntent.toolName, 'ORGANIZE_FOLDER');
    assert.equal(catListIntent.parameters.folder, 'Downloads');

    const auditIntent = parseLocalBengaliIntent(
      'Downloads এ বড় ও অপ্রয়োজনীয় ফাইল খুঁজে দেখাও'
    );
    assert.ok(auditIntent);
    assert.equal(auditIntent.kind, 'tool');
    assert.equal(auditIntent.toolName, 'AUDIT_FOLDER_STORAGE');
    assert.equal(auditIntent.parameters.folder, 'Downloads');
    assert.equal(auditIntent.riskLevel, 'low');
  });

  it('organizes Images, PDFs, Videos, and Software cleanly, skips partial downloads, and detects large & unnecessary clutter', async () => {
    const smartDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-smart-org-'));
    try {
      // Loose files across requested categories + clutter
      fs.writeFileSync(path.join(smartDir, 'vacation.jpg'), 'img-data');
      fs.writeFileSync(path.join(smartDir, 'vacation (1).jpg'), 'dup-img-data');
      fs.writeFileSync(path.join(smartDir, 'lecture.pdf'), 'pdf-data');
      fs.writeFileSync(path.join(smartDir, 'movie-clip.mp4'), 'video-data');
      fs.writeFileSync(path.join(smartDir, 'vscode-setup.exe'), 'installer-data');
      fs.writeFileSync(path.join(smartDir, 'active-download.crdownload'), 'partial');
      fs.writeFileSync(path.join(smartDir, 'empty-note.txt'), '');

      // Large file (>= 2 MB when threshold is set to 1 MB)
      const largeBuf = Buffer.alloc(1500 * 1024, 1);
      fs.writeFileSync(path.join(smartDir, 'big-archive.zip'), largeBuf);

      // Dry-run preview must NOT move anything yet
      const preview = organizeSafeFolder({
        folder: smartDir,
        approvedFolders: [smartDir],
        dryRun: true,
        largeThresholdMb: 1,
      });
      assert.equal(preview.ok, true);
      assert.equal(preview.movedCount, 7); // skips .crdownload partial file
      assert.equal(preview.skippedPartialCount, 1);
      assert.equal(preview.categoryCounts.Images, 2);
      assert.equal(preview.categoryCounts.PDFs, 1);
      assert.equal(preview.categoryCounts.Videos, 1);
      assert.equal(preview.categoryCounts.Software, 1);
      assert.equal(preview.categoryCounts.Documents, 1);
      assert.equal(preview.categoryCounts.Archives, 1);
      assert.equal(fs.existsSync(path.join(smartDir, 'lecture.pdf')), true);

      // Pre-create collision file inside PDFs/ to guarantee never-overwrite guard
      fs.mkdirSync(path.join(smartDir, 'PDFs'), { recursive: true });
      fs.writeFileSync(path.join(smartDir, 'PDFs', 'existing.pdf'), 'original-protected');
      fs.writeFileSync(path.join(smartDir, 'existing.pdf'), 'newer-collision');

      // Full tool execution through security confirmation pipeline
      updateSettings({ approved_folders: [smartDir] });
      const pending = await runPcToolWithSecurity({
        toolName: 'ORGANIZE_FOLDER',
        rawParams: { folder: smartDir, largeThresholdMb: 1 },
        source: 'chat',
      });
      assert.equal(pending.status, 'pending_confirmation');
      assert.ok(pending.confirmationId);
      assert.ok(pending.data?.categoryCounts);

      const confirmed = await resolvePendingPcConfirmation({
        confirmationId: pending.confirmationId!,
        approved: true,
      });
      assert.equal(confirmed.ok, true);
      assert.equal(confirmed.status, 'confirmed');
      assert.equal(fs.existsSync(path.join(smartDir, 'Images', 'vacation.jpg')), true);
      assert.equal(fs.existsSync(path.join(smartDir, 'PDFs', 'lecture.pdf')), true);
      assert.equal(fs.existsSync(path.join(smartDir, 'Videos', 'movie-clip.mp4')), true);
      assert.equal(fs.existsSync(path.join(smartDir, 'Software', 'vscode-setup.exe')), true);
      assert.equal(fs.existsSync(path.join(smartDir, 'active-download.crdownload')), true);
      // Collision protection preserved original content
      assert.equal(
        fs.readFileSync(path.join(smartDir, 'PDFs', 'existing.pdf'), 'utf8'),
        'original-protected'
      );

      // Verify AUDIT_FOLDER_STORAGE findings
      const auditRes = await runPcToolWithSecurity({
        toolName: 'AUDIT_FOLDER_STORAGE',
        rawParams: { folder: smartDir, largeThresholdMb: 1 },
        source: 'ui',
      });
      assert.equal(auditRes.ok, true);
      const audit = auditRes.data?.audit as ReturnType<typeof auditSafeFolderStorage>;
      assert.ok(audit);
      assert.ok(audit.largeFiles.some((f) => f.name === 'big-archive.zip'));
      assert.ok(audit.unnecessaryFiles.some((f) => f.reasonCode === 'duplicate_copy'));
      assert.ok(audit.unnecessaryFiles.some((f) => f.reasonCode === 'temp_partial'));
      assert.ok(audit.unnecessaryFiles.some((f) => f.reasonCode === 'empty_file'));

      // Unapproved directory must remain blocked
      const outsideBlocked = auditSafeFolderStorage({
        folder: path.join(os.tmpdir(), 'kitsu-not-approved-xyz'),
        approvedFolders: [smartDir],
      });
      assert.equal(outsideBlocked.ok, false);
    } finally {
      updateSettings({ approved_folders: [] });
      fs.rmSync(smartDir, { recursive: true, force: true });
    }
  });
});
