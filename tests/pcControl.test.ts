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
  isNoiseAppName,
  openApplicationByName,
  rankInstalledApps,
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
  listMediaFilesInSafeFolders,
  organizeSafeFolder,
  organizeSafeFoldersBatch,
  readSafeFileMetadata,
  renameSafeItem,
  searchFilesAndFolders,
  sendSafeItemToRecycleBin,
} from '../src/services/pcControl/fileController.ts';
import {
  extractFirstYoutubeVideoFromHtml,
  extractYoutubeVideoId,
  findLocalPlayableMedia,
  playMediaTrack,
  resolveSafeDownloadDirectory,
  resolveYoutubeAutoPlayVideo,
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
      // Collision protection preserved original content AND renamed colliding file safely
      assert.equal(
        fs.readFileSync(path.join(smartDir, 'PDFs', 'existing.pdf'), 'utf8'),
        'original-protected'
      );
      assert.equal(
        fs.readFileSync(path.join(smartDir, 'PDFs', 'existing (1).pdf'), 'utf8'),
        'newer-collision'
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

  it('organizes Design/Fonts/Code/Audio, protects Desktop shortcuts & benign filenames, and batches multi/all folders cleanly', async () => {
    const batchParent = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-batch-org-'));
    const dirA = path.join(batchParent, 'Desktop');
    const dirB = path.join(batchParent, 'Projects');
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });

    try {
      // Desktop folder: shortcuts must stay on Desktop, benign filename must organize normally
      fs.writeFileSync(path.join(dirA, 'Chrome.lnk'), 'shortcut-binary');
      fs.writeFileSync(path.join(dirA, 'Kitsu.url'), '[InternetShortcut]');
      fs.writeFileSync(path.join(dirA, 'wifi_password_notes.pdf'), 'wifi-note');
      fs.writeFileSync(path.join(dirA, 'banner.psd'), 'psd-data');
      fs.writeFileSync(path.join(dirA, 'hero.fig'), 'figma-data');
      fs.writeFileSync(path.join(dirA, 'Roboto.ttf'), 'font-data');

      // Projects folder: Code, Audio, Archives, and Office lock file
      fs.writeFileSync(path.join(dirB, 'app.ts'), 'console.log(1);');
      fs.writeFileSync(path.join(dirB, 'theme.mp3'), 'audio-data');
      fs.writeFileSync(path.join(dirB, 'backup.zip'), 'zip-data');
      fs.writeFileSync(path.join(dirB, '~$locked-doc.docx'), 'lock');

      assert.equal(isSensitivePath(path.join(dirA, 'wifi_password_notes.pdf')), false);
      assert.equal(isSensitivePath(path.join(dirA, '.env')), true);

      const batchPreview = organizeSafeFoldersBatch({
        folders: [dirA, dirB],
        approvedFolders: [dirA, dirB],
        dryRun: true,
      });
      assert.equal(batchPreview.ok, true);
      assert.equal(batchPreview.foldersProcessed, 2);
      assert.equal(batchPreview.movedCount, 7);
      assert.equal(batchPreview.categoryCounts.Design, 2);
      assert.equal(batchPreview.categoryCounts.Fonts, 1);
      assert.equal(batchPreview.categoryCounts.PDFs, 1);
      assert.equal(batchPreview.categoryCounts.Code, 1);
      assert.equal(batchPreview.categoryCounts.Audio, 1);
      assert.equal(batchPreview.categoryCounts.Archives, 1);

      updateSettings({ approved_folders: [dirA, dirB] });
      const pendingMulti = await runPcToolWithSecurity({
        toolName: 'ORGANIZE_FOLDER',
        rawParams: { folder: 'multi', folders: [dirA, dirB] },
        source: 'chat',
      });
      assert.equal(pendingMulti.status, 'pending_confirmation');
      assert.ok(pendingMulti.confirmationId);

      const confirmedMulti = await resolvePendingPcConfirmation({
        confirmationId: pendingMulti.confirmationId!,
        approved: true,
      });
      assert.equal(confirmedMulti.ok, true);
      assert.equal(confirmedMulti.status, 'confirmed');
      // Desktop shortcuts remain untouched on Desktop
      assert.equal(fs.existsSync(path.join(dirA, 'Chrome.lnk')), true);
      assert.equal(fs.existsSync(path.join(dirA, 'Kitsu.url')), true);
      // Organized files placed in target category buckets
      assert.equal(fs.existsSync(path.join(dirA, 'PDFs', 'wifi_password_notes.pdf')), true);
      assert.equal(fs.existsSync(path.join(dirA, 'Design', 'banner.psd')), true);
      assert.equal(fs.existsSync(path.join(dirA, 'Design', 'hero.fig')), true);
      assert.equal(fs.existsSync(path.join(dirA, 'Fonts', 'Roboto.ttf')), true);
      assert.equal(fs.existsSync(path.join(dirB, 'Code', 'app.ts')), true);
      assert.equal(fs.existsSync(path.join(dirB, 'Audio', 'theme.mp3')), true);
      assert.equal(fs.existsSync(path.join(dirB, 'Archives', 'backup.zip')), true);
      // Office lock file remains untouched
      assert.equal(fs.existsSync(path.join(dirB, '~$locked-doc.docx')), true);

      // Verify intent routing for all-folder and multi-folder Bengali/Banglish organize requests
      const allBn = parseLocalBengaliIntent('আমার সবকিছু গুছিয়ে দাও', { chatMode: true });
      assert.equal(allBn?.toolName, 'ORGANIZE_FOLDER');
      assert.equal(allBn?.parameters.folder, 'all');

      const allEn = parseLocalBengaliIntent('sob kisu organize kore dao', { chatMode: true });
      assert.equal(allEn?.toolName, 'ORGANIZE_FOLDER');
      assert.equal(allEn?.parameters.folder, 'all');

      const allFoldersBn = parseLocalBengaliIntent('সকল ফোল্ডার সাজিয়ে দাও', { chatMode: true });
      assert.equal(allFoldersBn?.toolName, 'ORGANIZE_FOLDER');
      assert.equal(allFoldersBn?.parameters.folder, 'all');

      const multiTarget = parseLocalBengaliIntent('Desktop ar Downloads sajaw', { chatMode: true });
      assert.equal(multiTarget?.toolName, 'ORGANIZE_FOLDER');
      assert.deepEqual(multiTarget?.parameters.folders, ['Downloads', 'Desktop']);
    } finally {
      updateSettings({ approved_folders: [] });
      fs.rmSync(batchParent, { recursive: true, force: true });
    }
  });

  it('routes transcript regressions accurately (LIST_MEDIA_FILES, youtobe typo, and yt-dlp/sudio clarification)', () => {
    const pcMedia = parseLocalBengaliIntent('pc te video and audio ase kiki', { chatMode: true });
    assert.equal(pcMedia?.kind, 'tool');
    assert.equal(pcMedia?.toolName, 'LIST_MEDIA_FILES');
    assert.equal(pcMedia?.parameters.mediaType, 'all');
    assert.equal(pcMedia?.parameters.folder, '');

    const listAll = parseLocalBengaliIntent('ekta list dao sob video and audio file er', {
      chatMode: true,
    });
    assert.equal(listAll?.kind, 'tool');
    assert.equal(listAll?.toolName, 'LIST_MEDIA_FILES');
    assert.equal(listAll?.parameters.mediaType, 'all');

    const dlVideosQ1 = parseLocalBengaliIntent('download e kiki video ase', { chatMode: true });
    assert.equal(dlVideosQ1?.kind, 'tool');
    assert.equal(dlVideosQ1?.toolName, 'LIST_MEDIA_FILES');
    assert.equal(dlVideosQ1?.parameters.mediaType, 'video');
    assert.equal(dlVideosQ1?.parameters.folder, 'Downloads');

    const dlVideosQ2 = parseLocalBengaliIntent('download folder e ki ki video ase', {
      chatMode: true,
    });
    assert.equal(dlVideosQ2?.kind, 'tool');
    assert.equal(dlVideosQ2?.toolName, 'LIST_MEDIA_FILES');
    assert.equal(dlVideosQ2?.parameters.mediaType, 'video');
    assert.equal(dlVideosQ2?.parameters.folder, 'Downloads');

    const sudioClarify = parseLocalBengaliIntent('download a yt video to sudio file', {
      chatMode: true,
    });
    assert.equal(sudioClarify?.kind, 'clarification');
    assert.equal(sudioClarify?.intent, 'DOWNLOAD_MEDIA');
    assert.equal(sudioClarify?.parameters.mediaType, 'audio');

    const ytdlpClarify = parseLocalBengaliIntent('yt-dlp টুলটি use koro', { chatMode: true });
    assert.equal(ytdlpClarify?.kind, 'clarification');
    assert.equal(ytdlpClarify?.intent, 'DOWNLOAD_MEDIA');

    const youtobeOpen = parseLocalBengaliIntent('youtobe e open koro', { chatMode: true });
    assert.equal(youtobeOpen?.kind, 'tool');
    assert.equal(youtobeOpen?.toolName, 'OPEN_WEBSITE');
    assert.equal(youtobeOpen?.parameters.urlOrSite, 'youtube');
    assert.equal(youtobeOpen?.parameters.searchQuery, '');

    const resolvedTypo = resolveWebsiteTarget('youtobe');
    assert.equal(resolvedTypo.ok, true);
    assert.equal(resolvedTypo.target?.url, 'https://www.youtube.com');
  });

  it('executes recursive LIST_MEDIA_FILES and preserves multi-turn download URL & list context', async () => {
    const mediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-media-list-'));
    try {
      const subDir = path.join(mediaDir, 'Clips');
      fs.mkdirSync(subDir, { recursive: true });
      fs.writeFileSync(path.join(subDir, 'demo-video.mp4'), 'video-bytes');
      fs.writeFileSync(path.join(subDir, 'demo-song.mp3'), 'audio-bytes');

      const foundMedia = listMediaFilesInSafeFolders({
        mediaType: 'all',
        folder: mediaDir,
        approvedFolders: [mediaDir],
      });
      assert.equal(foundMedia.length, 2);
      assert.ok(foundMedia.some((f) => f.name === 'demo-video.mp4' && f.kind === 'video'));
      assert.ok(foundMedia.some((f) => f.name === 'demo-song.mp3' && f.kind === 'audio'));

      updateSettings({ approved_folders: [mediaDir] });

      const listRes = await tryProcessChatPcCommand('ekta list dao sob video and audio file er');
      assert.equal(listRes?.ok, true);
      assert.equal(listRes?.toolName, 'LIST_MEDIA_FILES');
      const listedFiles = (listRes?.data?.files as Array<{ name: string }>) || [];
      assert.ok(listedFiles.some((f) => f.name === 'demo-video.mp4'));
      assert.ok(listedFiles.some((f) => f.name === 'demo-song.mp3'));

      const followUpList = await tryProcessChatPcCommand('list ta dao', [
        {
          role: 'user',
          content: 'ekta list dao sob video and audio file er',
          intent: null,
        },
        {
          role: 'assistant',
          content: listRes?.bengaliResponse || '',
          intent: 'pc:LIST_MEDIA_FILES',
        },
      ]);
      assert.equal(followUpList?.ok, true);
      assert.equal(followUpList?.toolName, 'LIST_MEDIA_FILES');

      const sampleYtUrl = 'https://youtu.be/Amx8pAT42kg?si=GCLFAgYuLfNZKLYZ';
      const downloadHistory = [
        { role: 'user', content: `download ${sampleYtUrl}`, intent: null },
        {
          role: 'assistant',
          content: `"${sampleYtUrl}" (ভিডিও) তোমার Downloads ফোল্ডারে ডাউনলোড করবো কি?`,
          intent: 'pc:DOWNLOAD_MEDIA',
        },
      ];

      for (const [followUp, expectedKind] of [
        ['video format e', 'ভিডিও'],
        ['audio format e', 'অডিও'],
        ['yt-dlp টুলটি use koro', 'ভিডিও'],
        ['tmi koro', 'ভিডিও'],
        ['abr try koro', 'ভিডিও'],
      ] as const) {
        const res = await tryProcessChatPcCommand(followUp, downloadHistory);
        assert.equal(res?.toolName, 'DOWNLOAD_MEDIA', `Failed for "${followUp}"`);
        assert.equal(res?.status, 'pending_confirmation', `Failed status for "${followUp}"`);
        assert.ok(
          res?.bengaliResponse.includes(sampleYtUrl),
          `Missing URL context for "${followUp}"`
        );
        assert.ok(
          res?.bengaliResponse.includes(expectedKind),
          `Expected ${expectedKind} for "${followUp}"`
        );
        if (res?.confirmationId) {
          await resolvePendingPcConfirmation({
            confirmationId: res.confirmationId,
            approved: false,
          });
        }
      }
    } finally {
      updateSettings({ approved_folders: [] });
      fs.rmSync(mediaDir, { recursive: true, force: true });
    }
  });

  it('routes YouTube open + video auto-play intents and resolves direct watch?v=...&autoplay=1 URLs', async () => {
    const genericAutoPlay = parseLocalBengaliIntent('YouTube open Kore video auto play', {
      chatMode: true,
    });
    assert.equal(genericAutoPlay?.kind, 'tool');
    assert.equal(genericAutoPlay?.toolName, 'PLAY_MEDIA');
    assert.equal(genericAutoPlay?.parameters.preferredSource, 'youtube');
    assert.equal(genericAutoPlay?.parameters.mediaType, 'video');
    assert.equal(genericAutoPlay?.parameters.autoPlay, true);
    assert.equal(genericAutoPlay?.parameters.query, '');

    const namedAutoPlay = parseLocalBengaliIntent(
      'YouTube open kore lo-fi beats video auto play koro',
      { chatMode: true }
    );
    assert.equal(namedAutoPlay?.toolName, 'PLAY_MEDIA');
    assert.equal(namedAutoPlay?.parameters.preferredSource, 'youtube');
    assert.equal(namedAutoPlay?.parameters.mediaType, 'video');
    assert.equal(namedAutoPlay?.parameters.autoPlay, true);
    assert.equal(namedAutoPlay?.parameters.query, 'lo-fi beats');

    const typoAutoPlay = parseLocalBengaliIntent('youtobe open kore auto play', {
      chatMode: true,
    });
    assert.equal(typoAutoPlay?.toolName, 'PLAY_MEDIA');
    assert.equal(typoAutoPlay?.parameters.preferredSource, 'youtube');
    assert.equal(typoAutoPlay?.parameters.autoPlay, true);

    const directUrlPlay = parseLocalBengaliIntent('https://youtu.be/ybvjWKHVHPU play koro', {
      chatMode: true,
    });
    assert.equal(directUrlPlay?.toolName, 'PLAY_MEDIA');
    assert.equal(directUrlPlay?.parameters.url, 'https://youtu.be/ybvjWKHVHPU');
    assert.equal(directUrlPlay?.parameters.autoPlay, true);

    // Website open & explicit search intents remain intact
    const plainOpen = parseLocalBengaliIntent('YouTube open koro', { chatMode: true });
    assert.equal(plainOpen?.toolName, 'OPEN_WEBSITE');
    assert.equal(plainOpen?.parameters.urlOrSite, 'youtube');

    const preservedWatch = resolveWebsiteTarget(
      'https://www.youtube.com/watch?v=ybvjWKHVHPU&autoplay=1'
    );
    assert.equal(preservedWatch.ok, true);
    assert.equal(
      preservedWatch.target?.url,
      'https://www.youtube.com/watch?v=ybvjWKHVHPU&autoplay=1'
    );

    assert.equal(extractYoutubeVideoId('https://youtu.be/ybvjWKHVHPU?si=test'), 'ybvjWKHVHPU');
    assert.equal(
      extractYoutubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s'),
      'dQw4w9WgXcQ'
    );
    assert.equal(extractYoutubeVideoId('https://www.youtube.com/shorts/abcDEF12345'), 'abcDEF12345');
    assert.equal(extractYoutubeVideoId('https://example.com/watch?v=invalid'), null);

    const sampleYtHtml = `<html><script>var ytInitialData = {"contents":{"videoRenderer":{"videoId":"dQw4w9WgXcQ","title":{"runs":[{"text":"Lo-Fi Chill \\u0026 Study Beats"}]}}}};</script></html>`;
    const parsedHtml = extractFirstYoutubeVideoFromHtml(sampleYtHtml);
    assert.equal(parsedHtml?.videoId, 'dQw4w9WgXcQ');
    assert.equal(parsedHtml?.title, 'Lo-Fi Chill & Study Beats');

    const mockFetch = (async () =>
      new Response(sampleYtHtml, { status: 200 })) as unknown as typeof fetch;

    const resolvedAuto = await resolveYoutubeAutoPlayVideo('lo-fi beats', {
      fetchFn: mockFetch,
      useYtDlp: false,
    });
    assert.equal(resolvedAuto.ok, true);
    assert.equal(resolvedAuto.videoId, 'dQw4w9WgXcQ');
    assert.equal(resolvedAuto.watchUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&autoplay=1');
    assert.equal(resolvedAuto.embedUrl, 'https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0');

    const autoPlayed = await playMediaTrack({
      query: 'lo-fi beats',
      mediaType: 'video',
      preferredSource: 'youtube',
      autoPlay: true,
      approvedFolders: [workDir],
      fetchFn: mockFetch,
    });
    assert.equal(autoPlayed.ok, true);
    assert.equal(autoPlayed.autoPlay, true);
    assert.equal(autoPlayed.videoId, 'dQw4w9WgXcQ');
    assert.equal(autoPlayed.url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&autoplay=1');
    assert.equal(autoPlayed.embedUrl, 'https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0');
  });

  it('ranks installed apps cleanly (filtering Uninstallers, respecting word boundaries, UWP/URI, multi-word & Bangla parsing)', () => {
    assert.equal(isNoiseAppName('Uninstall Visual Studio Code'), true);
    assert.equal(isNoiseAppName('Discord Updater'), true);
    assert.equal(isNoiseAppName('Command Prompt'), false);

    const syntheticApps = [
      { name: 'Obsidian', executablePath: 'C:\\Apps\\Obsidian.exe', source: 'start_menu', launchType: 'exe' as const },
      { name: 'OBS Studio', executablePath: 'C:\\Apps\\obs64.exe', source: 'start_menu', launchType: 'exe' as const },
      { name: 'OBS Updater', executablePath: 'C:\\Apps\\updater.exe', source: 'start_menu', launchType: 'exe' as const },
      { name: 'WordPad', executablePath: 'C:\\Apps\\wordpad.exe', source: 'start_menu', launchType: 'exe' as const },
      { name: 'Microsoft Word', executablePath: 'C:\\Apps\\WINWORD.EXE', source: 'start_menu', launchType: 'exe' as const },
      { name: 'Uninstall Visual Studio Code', executablePath: 'C:\\Apps\\unins000.exe', source: 'start_menu', launchType: 'exe' as const },
      { name: 'Visual Studio Code - Insiders', executablePath: 'C:\\Apps\\Code - Insiders.exe', source: 'start_menu', launchType: 'exe' as const },
      { name: 'Visual Studio Code', executablePath: 'C:\\Apps\\Code.exe', source: 'start_menu', launchType: 'exe' as const },
      { name: 'Windows Terminal', executablePath: 'C:\\Apps\\wt.exe', source: 'windows_apps_alias', launchType: 'exe' as const },
      { name: 'cmd', executablePath: 'C:\\Windows\\System32\\cmd.exe', source: 'windows_system', launchType: 'exe' as const },
      { name: 'powershell', executablePath: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', source: 'windows_system', launchType: 'exe' as const },
      { name: 'WhatsApp', executablePath: 'shell:AppsFolder\\5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App', source: 'uwp_store', launchType: 'uwp' as const },
      { name: 'Settings', executablePath: 'ms-settings:', source: 'windows_uri', launchType: 'uri' as const },
    ];

    const obsRanked = rankInstalledApps(syntheticApps, 'obs');
    assert.equal(obsRanked.length, 1);
    assert.equal(obsRanked[0].name, 'OBS Studio');

    const wordRanked = rankInstalledApps(syntheticApps, 'word');
    assert.equal(wordRanked[0].name, 'Microsoft Word');

    const vscodeRanked = rankInstalledApps(syntheticApps, 'vscode');
    assert.equal(vscodeRanked[0].name, 'Visual Studio Code');
    assert.equal(vscodeRanked.some((a) => a.name.includes('Uninstall')), false);

    assert.equal(rankInstalledApps(syntheticApps, 'cmd')[0]?.name, 'cmd');
    assert.equal(rankInstalledApps(syntheticApps, 'powershell')[0]?.name, 'powershell');
    assert.equal(rankInstalledApps(syntheticApps, 'whatsapp')[0]?.launchType, 'uwp');
    assert.equal(rankInstalledApps(syntheticApps, 'settings')[0]?.launchType, 'uri');

    // Multi-word, Bangla script, split cmd/powershell, and Banglish launch verbs
    assert.equal(
      parseLocalBengaliIntent('cmd khulo', { chatMode: true })?.parameters.application,
      'cmd'
    );
    assert.equal(
      parseLocalBengaliIntent('powershell on koro', { chatMode: true })?.parameters.application,
      'powershell'
    );
    assert.equal(
      parseLocalBengaliIntent('সেটিংস খোলো', { chatMode: true })?.parameters.application,
      'settings'
    );
    assert.equal(
      parseLocalBengaliIntent('Android Studio open koro', { chatMode: true })?.parameters.application,
      'android studio'
    );
    assert.equal(
      parseLocalBengaliIntent('amar pc te PyCharm Community open kore dao', { chatMode: true })?.parameters.application,
      'PyCharm Community'
    );
    assert.equal(
      parseLocalBengaliIntent('ফটোশপ খোলো', { chatMode: true })?.parameters.application,
      'photoshop'
    );
    assert.equal(
      parseLocalBengaliIntent('পাইচার্ম ওপেন করো', { chatMode: true })?.parameters.application,
      'পাইচার্ম'
    );
    assert.equal(
      parseLocalBengaliIntent('calculator ta on koro', { chatMode: true })?.parameters.application,
      'calculator'
    );
    assert.equal(
      parseLocalBengaliIntent('notepad run koro', { chatMode: true })?.parameters.application,
      'notepad'
    );
    assert.equal(
      parseLocalBengaliIntent('discord khule dao', { chatMode: true })?.parameters.application,
      'discord'
    );

    // Non-app chat phrases remain null
    assert.equal(parseLocalBengaliIntent('open source license ki?', { chatMode: true }), null);
    assert.equal(parseLocalBengaliIntent('ekta kotha bolbo', { chatMode: true }), null);
  });
});

