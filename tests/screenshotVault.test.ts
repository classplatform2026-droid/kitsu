import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-vault-test-'));
process.env.KITSU_DATA_DIR = testDataDir;

import {
  VAULT_UPLOAD_DIR,
  closeDb,
  getDb,
  getVaultItemById,
  listVaultItems,
  updateSettings,
  updateVaultItemMeta,
} from '../database/db.ts';
import {
  parseLocalBengaliIntent,
  tryProcessChatPcCommand,
} from '../src/services/pcControl/bengaliIntentRouter.ts';
import { resetEmergencyStop } from '../src/services/pcControl/securityEngine.ts';
import {
  classifyVaultItemLocally,
  deleteVaultItemAndOptionalFile,
  extractRelativeDateWindow,
  readImageDimensions,
  resolveSafeVaultImagePath,
  saveUploadedImageToVault,
  scanAndIndexVaultFolders,
  searchVaultItemsNatural,
} from '../src/services/vault/screenshotVaultService.ts';

// Minimal valid 1x1 PNG (padded slightly above MIN_SCAN_IMAGE_BYTES for scanner tests)
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ScAAAAASUVORK5CYII=';

function makeValidSizedPngBuffer(): Buffer {
  const base = Buffer.from(TINY_PNG_BASE64, 'base64');
  // Pad trailing bytes after IEND so file size > 2048 bytes for folder scanner while PNG IHDR remains intact
  return Buffer.concat([base, Buffer.alloc(2200, 0)]);
}

describe('Smart Screenshot & Receipt Vault', () => {
  const watchedWorkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-vault-watch-'));

  before(() => {
    getDb();
    resetEmergencyStop();
    updateSettings({ approved_folders: [watchedWorkDir] });
  });

  after(() => {
    resetEmergencyStop();
    closeDb();
    fs.rmSync(testDataDir, { recursive: true, force: true });
    fs.rmSync(watchedWorkDir, { recursive: true, force: true });
  });

  it('classifies receipts, utility bills, routines, and screenshots with bilingual tags', () => {
    const bill = classifyVaultItemLocally({
      fileName: 'desco-electric-bill-2026-12-05.png',
      sourceFolder: 'Screenshots',
      extractedText: 'DESCO Prepaid Meter Paid ৳ 1,450',
      capturedAtIso: '2026-12-05T10:00:00.000Z',
    });
    assert.equal(bill.category, 'receipt');
    assert.equal(bill.merchant_or_entity, 'DESCO');
    assert.equal(bill.amount_text, '৳ 1,450');
    assert.equal(bill.document_date, '2026-12-05');
    assert.ok(bill.tags.includes('বিদ্যুৎ বিল'));
    assert.ok(bill.tags.includes('electricity'));

    const routine = classifyVaultItemLocally({
      fileName: 'CSE_Fall_Class_Routine.jpg',
      sourceFolder: 'Downloads',
      capturedAtIso: '2026-12-10T09:00:00.000Z',
    });
    assert.equal(routine.category, 'routine');
    assert.ok(routine.tags.includes('রুটিন'));
    assert.ok(routine.tags.includes('class routine'));

    const bkash = classifyVaultItemLocally({
      fileName: 'IMG_bkash_trx_2026.png',
      sourceFolder: 'Pictures',
      extractedText: 'bKash Payment BDT 850',
      capturedAtIso: '2026-12-11T09:00:00.000Z',
    });
    assert.equal(bkash.category, 'receipt');
    assert.equal(bkash.merchant_or_entity, 'bKash');
    assert.equal(bkash.amount_text, 'BDT 850');
  });

  it('parses Bengali, Banglish, and English relative date windows accurately', () => {
    const now = new Date('2026-12-12T12:00:00.000Z').getTime();

    const lastWeek = extractRelativeDateWindow(
      'গত সপ্তাহের ওই বিদ্যুৎ বিলের স্ক্রিনশটটা বের করো',
      now
    );
    assert.equal(lastWeek?.label, 'গত সপ্তাহের');
    assert.ok(lastWeek && lastWeek.endMs > lastWeek.startMs);

    const yesterday = extractRelativeDateWindow('গতকালের ক্লাস রুটিন দেখাও', now);
    assert.equal(yesterday?.label, 'গতকালের');

    const today = extractRelativeDateWindow('আজকের স্ক্রিনশট', now);
    assert.equal(today?.label, 'আজকের');

    const tenDays = extractRelativeDateWindow('গত ১০ দিনের সব বিল', now);
    assert.equal(tenDays?.label, 'গত 10 দিনের');
  });

  it('scans approved folders and finds Bengali electricity bill & routine queries via bilingual FTS', async () => {
    const now = Date.now();
    const dayMs = 86_400_000;

    const billPath = path.join(watchedWorkDir, 'desco_electricity_bill_dec.png');
    const routinePath = path.join(watchedWorkDir, 'class_routine_semester.png');
    const otherPath = path.join(watchedWorkDir, 'valorant_match_score.png');

    const pngBuf = makeValidSizedPngBuffer();
    fs.writeFileSync(billPath, pngBuf);
    fs.writeFileSync(routinePath, pngBuf);
    fs.writeFileSync(otherPath, pngBuf);

    // Backdate mtimes so relative date windows match realistically
    const sixDaysAgo = new Date(now - 6 * dayMs);
    const yesterday = new Date(now - 1 * dayMs);
    fs.utimesSync(billPath, sixDaysAgo, sixDaysAgo);
    fs.utimesSync(routinePath, yesterday, yesterday);

    const stats = await scanAndIndexVaultFolders({
      runAiTagging: false,
      runLocalOcr: false,
      maxNewFiles: 50,
    });
    assert.ok(stats.newlyIndexed >= 3);

    const dims = readImageDimensions(billPath);
    assert.deepEqual(dims, { width: 1, height: 1 });

    // Bengali natural query for last week's electricity bill
    const billSearch = searchVaultItemsNatural({
      query: 'গত সপ্তাহের ওই বিদ্যুৎ বিলের স্ক্রিনশটটা বের করো',
      nowMs: now,
    });
    assert.ok(billSearch.items.length >= 1);
    assert.equal(billSearch.items[0].file_name, 'desco_electricity_bill_dec.png');
    assert.equal(billSearch.items[0].category, 'receipt');
    assert.equal(billSearch.dateRangeLabel, 'গত সপ্তাহের');

    // Yesterday's class routine query
    const routineSearch = searchVaultItemsNatural({
      query: 'গতকালের ক্লাস রুটিন',
      nowMs: now,
    });
    assert.ok(routineSearch.items.length >= 1);
    assert.equal(routineSearch.items[0].file_name, 'class_routine_semester.png');

    // Soft fallback check when date window differs
    const softFallback = searchVaultItemsNatural({
      query: 'গত মাসের বিদ্যুৎ বিল',
      nowMs: now,
    });
    assert.ok(softFallback.items.some((it) => it.file_name === 'desco_electricity_bill_dec.png'));
  });

  it('routes Bengali vault search & scan intents without breaking screenshot capture', async () => {
    const searchIntent = parseLocalBengaliIntent(
      'গত সপ্তাহের ওই বিদ্যুৎ বিলের স্ক্রিনশটটা বের করো',
      { chatMode: true }
    );
    assert.equal(searchIntent?.kind, 'tool');
    assert.equal(searchIntent?.toolName, 'SEARCH_VAULT');

    const routineIntent = parseLocalBengaliIntent('আমার ক্লাস রুটিন ছবি দেখাও', {
      chatMode: true,
    });
    assert.equal(routineIntent?.toolName, 'SEARCH_VAULT');

    const scanIntent = parseLocalBengaliIntent('ভল্ট স্ক্যান করো');
    assert.equal(scanIntent?.toolName, 'SCAN_VAULT');

    const captureIntent = parseLocalBengaliIntent('একটা স্ক্রিনশট নাও');
    assert.equal(captureIntent?.toolName, 'TAKE_SCREENSHOT');

    const explainIntent = parseLocalBengaliIntent('আমার স্ক্রিন দেখে সাহায্য করো');
    assert.equal(explainIntent?.toolName, 'ANALYZE_SCREENSHOT');

    const chatHandled = await tryProcessChatPcCommand(
      'গত সপ্তাহের ওই বিদ্যুৎ বিলের স্ক্রিনশটটা বের করো'
    );
    assert.ok(chatHandled?.ok);
    assert.equal(chatHandled?.toolName, 'SEARCH_VAULT');
    const foundItems = (chatHandled?.data?.items as Array<{ file_name: string }>) || [];
    assert.ok(foundItems.some((it) => it.file_name === 'desco_electricity_bill_dec.png'));
  });

  it('handles browser uploads, manual metadata edits, and path confinement safely', async () => {
    // Reject SVG / non-raster upload
    const badMime = await saveUploadedImageToVault({
      imageBase64: Buffer.from('<svg></svg>').toString('base64'),
      mimeType: 'image/svg+xml',
      originalName: 'bad.svg',
      runAiTagging: false,
    });
    assert.equal(badMime.ok, false);

    // Accept valid PNG upload
    const goodUpload = await saveUploadedImageToVault({
      imageBase64: `data:image/png;base64,${makeValidSizedPngBuffer().toString('base64')}`,
      mimeType: 'image/png',
      originalName: 'bkash-bill-upload.png',
      title: 'bKash Gas Bill',
      category: 'receipt',
      note: 'Titas 950 taka',
      runAiTagging: false,
    });
    assert.equal(goodUpload.ok, true);
    assert.ok(goodUpload.item);
    assert.ok(goodUpload.item!.file_path.startsWith(path.resolve(VAULT_UPLOAD_DIR)));

    const resolvedSafe = resolveSafeVaultImagePath(goodUpload.item!, [watchedWorkDir]);
    assert.equal(resolvedSafe, path.resolve(goodUpload.item!.file_path));

    // Reject path traversal / outside path when serving images
    const tamperedItem = {
      ...goodUpload.item!,
      file_path: path.join(os.homedir(), '.ssh', 'id_rsa.png'),
    };
    assert.equal(resolveSafeVaultImagePath(tamperedItem, [watchedWorkDir]), null);

    // Update metadata and verify FTS re-indexing
    const edited = updateVaultItemMeta(goodUpload.item!.id, {
      amount_text: '৳ 950',
      merchant_or_entity: 'Titas Gas',
      tags: ['titas', 'গ্যাস বিল', 'bkash'],
    });
    assert.equal(edited?.amount_text, '৳ 950');

    const stored = getVaultItemById(goodUpload.item!.id);
    assert.equal(stored?.merchant_or_entity, 'Titas Gas');

    // Clean delete removes upload file inside VAULT_UPLOAD_DIR
    const uploadedPath = goodUpload.item!.file_path;
    assert.equal(fs.existsSync(uploadedPath), true);
    assert.equal(deleteVaultItemAndOptionalFile(goodUpload.item!.id), true);
    assert.equal(fs.existsSync(uploadedPath), false);

    // Ensure listVaultItems stays coherent
    const remaining = listVaultItems({ limit: 50 });
    assert.ok(!remaining.some((it) => it.id === goodUpload.item!.id));
  });
});
