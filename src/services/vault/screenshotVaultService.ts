import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  VAULT_UPLOAD_DIR,
  deleteVaultItemDb,
  getGeminiKeyPool,
  getSettings,
  getVaultItemByFilePath,
  getVaultItemById,
  listVaultItems,
  listVaultItemsNeedingAiTag,
  searchVaultFtsTokens,
  updateVaultItemMeta,
  upsertVaultItem,
} from '../../../database/db.ts';
import type {
  VaultCategory,
  VaultItem,
  VaultScanStats,
  VaultSearchResponse,
} from '../../types/kitsu.ts';
import { SCREENSHOT_DIR } from '../pcControl/screenController.ts';
import {
  getAllowedUserRoots,
  isEmergencyStopped,
  isPathWithinAllowedRoots,
  isSensitivePath,
  runSafeBinary,
} from '../pcControl/securityEngine.ts';

const VAULT_IMAGE_EXT_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
};

const ALLOWED_UPLOAD_MIME_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

const MAX_UPLOAD_IMAGE_BYTES = 8 * 1024 * 1024;
const MIN_SCAN_IMAGE_BYTES = 2048;
const MAX_SCAN_IMAGE_BYTES = 20 * 1024 * 1024;

let lastScanStats: VaultScanStats = {
  scannedFiles: 0,
  newlyIndexed: 0,
  updatedItems: 0,
  aiTagged: 0,
  watchedFolders: [],
  lastScannedAt: '',
};

export function getLastVaultScanStats(): VaultScanStats {
  return lastScanStats;
}

function getVaultAllowedRoots(approvedFolders: string[]): string[] {
  const home = os.homedir();
  const baseRoots = getAllowedUserRoots(approvedFolders);
  const extraVaultCandidates = [
    SCREENSHOT_DIR,
    VAULT_UPLOAD_DIR,
    path.join(home, 'Pictures', 'Screenshots'),
    path.join(home, 'OneDrive', 'Pictures', 'Screenshots'),
    path.join(home, 'OneDrive', 'Desktop'),
  ];
  const merged = new Set<string>(baseRoots.map((r) => path.resolve(r)));
  for (const dir of extraVaultCandidates) {
    if (dir && fs.existsSync(dir)) {
      merged.add(path.resolve(dir));
    }
  }
  return Array.from(merged);
}

export function getWatchedVaultDirectories(approvedFolders: string[]): Array<{
  dir: string;
  label: string;
  maxDepth: number;
}> {
  const home = os.homedir();
  const seen = new Set<string>();
  const dirs: Array<{ dir: string; label: string; maxDepth: number }> = [];

  const pushIfValid = (rawDir: string, label: string, maxDepth: number) => {
    const resolved = path.resolve(rawDir);
    if (seen.has(resolved) || isSensitivePath(resolved) || !fs.existsSync(resolved)) return;
    try {
      const st = fs.statSync(resolved);
      if (!st.isDirectory()) return;
      seen.add(resolved);
      dirs.push({ dir: resolved, label, maxDepth });
    } catch {
      // skip inaccessible directories
    }
  };

  pushIfValid(VAULT_UPLOAD_DIR, 'Vault Uploads', 1);
  pushIfValid(SCREENSHOT_DIR, 'Kitsu Captures', 1);
  pushIfValid(path.join(home, 'Pictures', 'Screenshots'), 'Windows Screenshots', 1);
  pushIfValid(path.join(home, 'OneDrive', 'Pictures', 'Screenshots'), 'OneDrive Screenshots', 1);
  pushIfValid(path.join(home, 'Pictures'), 'Pictures', 1);
  pushIfValid(path.join(home, 'Downloads'), 'Downloads', 1);
  pushIfValid(path.join(home, 'Desktop'), 'Desktop', 1);

  for (const folder of approvedFolders) {
    if (!folder || !folder.trim()) continue;
    pushIfValid(folder.trim(), path.basename(folder.trim()) || 'Approved Folder', 2);
  }

  return dirs;
}

function isRealPathSafeInside(filePath: string, rootDir: string): boolean {
  try {
    const realRoot = fs.realpathSync(rootDir);
    const realTarget = fs.realpathSync(filePath);
    return realTarget === realRoot || realTarget.startsWith(realRoot + path.sep);
  } catch {
    return false;
  }
}

export function resolveSafeVaultImagePath(
  item: VaultItem,
  approvedFolders: string[]
): string | null {
  if (!item.file_path || isSensitivePath(item.file_path)) return null;
  const resolved = path.resolve(item.file_path);
  const allowedRoots = [
    path.resolve(VAULT_UPLOAD_DIR),
    path.resolve(SCREENSHOT_DIR),
    ...getVaultAllowedRoots(approvedFolders),
  ];
  if (!isPathWithinAllowedRoots(resolved, allowedRoots)) {
    return null;
  }
  const matchingRoot = allowedRoots.find(
    (root) => resolved === root || resolved.startsWith(root + path.sep)
  );
  if (!matchingRoot || !fs.existsSync(resolved)) return null;
  if (!isRealPathSafeInside(resolved, matchingRoot)) return null;
  const ext = path.extname(resolved).toLowerCase();
  if (!VAULT_IMAGE_EXT_MIME[ext]) return null;
  return resolved;
}

export function readImageDimensions(filePath: string): { width: number; height: number } {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(65536);
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    const slice = buf.subarray(0, bytesRead);

    // PNG: 8-byte signature + IHDR chunk (width at offset 16, height at offset 20)
    if (
      bytesRead >= 24 &&
      slice[0] === 0x89 &&
      slice[1] === 0x50 &&
      slice[2] === 0x4e &&
      slice[3] === 0x47
    ) {
      return {
        width: slice.readUInt32BE(16),
        height: slice.readUInt32BE(20),
      };
    }

    // JPEG: scan SOF0..SOF3 markers
    if (bytesRead >= 4 && slice[0] === 0xff && slice[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < bytesRead) {
        if (slice[offset] !== 0xff) break;
        const marker = slice[offset + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
          return {
            height: slice.readUInt16BE(offset + 5),
            width: slice.readUInt16BE(offset + 7),
          };
        }
        const segLen = slice.readUInt16BE(offset + 2);
        if (segLen < 2) break;
        offset += 2 + segLen;
      }
    }

    // WEBP: RIFF....WEBP
    if (
      bytesRead >= 30 &&
      slice.subarray(0, 4).toString('ascii') === 'RIFF' &&
      slice.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      const chunk = slice.subarray(12, 16).toString('ascii');
      if (chunk === 'VP8X') {
        const w = 1 + (slice[24] | (slice[25] << 8) | (slice[26] << 16));
        const h = 1 + (slice[27] | (slice[28] << 8) | (slice[29] << 16));
        return { width: w, height: h };
      }
      if (chunk === 'VP8 ' && bytesRead >= 30) {
        return {
          width: slice.readUInt16LE(26) & 0x3fff,
          height: slice.readUInt16LE(28) & 0x3fff,
        };
      }
    }
  } catch {
    // ignore header parse errors
  }
  return { width: 0, height: 0 };
}

interface BilingualConceptRule {
  pattern: RegExp;
  categoryHint?: VaultCategory;
  merchant?: string;
  tags: string[];
  titleHint?: string;
}

const BILINGUAL_CONCEPT_RULES: BilingualConceptRule[] = [
  {
    pattern: /\b(?:desco|dpdc|nesco|wzpdcl|bpdb|breb|reb|pdb|electric|electricity|power\s*bill|meter)\b|বিদ্যুৎ|কারেন্ট|মিটার/i,
    categoryHint: 'receipt',
    tags: ['electricity', 'electric bill', 'power bill', 'utility', 'receipt', 'বিদ্যুৎ', 'বিদ্যুৎ বিল', 'কারেন্ট বিল'],
    titleHint: 'Electricity Bill',
  },
  {
    pattern: /\bdesco\b|ডেসকো/i,
    categoryHint: 'receipt',
    merchant: 'DESCO',
    tags: ['desco', 'ডেসকো', 'electricity', 'বিদ্যুৎ বিল'],
  },
  {
    pattern: /\bdpdc\b|ডিপিডিসি/i,
    categoryHint: 'receipt',
    merchant: 'DPDC',
    tags: ['dpdc', 'ডিপিডিসি', 'electricity', 'বিদ্যুৎ বিল'],
  },
  {
    pattern: /\b(?:titas|gas\s*bill|bakhrabad|karnaphuli)\b|গ্যাস|তিতাস/i,
    categoryHint: 'receipt',
    merchant: 'Titas Gas',
    tags: ['gas', 'gas bill', 'titas', 'utility', 'গ্যাস', 'গ্যাস বিল'],
    titleHint: 'Gas Bill',
  },
  {
    pattern: /\b(?:wasa|water\s*bill)\b|পানি|ওয়াসা|ওয়াসা/i,
    categoryHint: 'receipt',
    merchant: 'WASA',
    tags: ['water', 'water bill', 'wasa', 'utility', 'পানি', 'পানির বিল'],
    titleHint: 'Water Bill',
  },
  {
    pattern: /\b(?:wifi|internet|broadband|isp|amber\s*it|carnival|link3|dot\s*internet)\b|ওয়াইফাই|ওয়াইফাই|ইন্টারনেট/i,
    categoryHint: 'receipt',
    tags: ['internet', 'wifi', 'broadband', 'bill', 'ইন্টারনেট বিল', 'ওয়াইফাই'],
    titleHint: 'Internet / Wi-Fi Bill',
  },
  {
    pattern: /\b(?:bkash|bKash)\b|বিকাশ/i,
    categoryHint: 'receipt',
    merchant: 'bKash',
    tags: ['bkash', 'বিকাশ', 'payment', 'receipt', 'transaction', 'trxid', 'রশিদ'],
  },
  {
    pattern: /\bnagad\b|নগদ/i,
    categoryHint: 'receipt',
    merchant: 'Nagad',
    tags: ['nagad', 'নগদ', 'payment', 'receipt', 'transaction', 'রশিদ'],
  },
  {
    pattern: /\b(?:rocket|dbbl|upay|sslcommerz)\b|রকেট|উপায়/i,
    categoryHint: 'receipt',
    tags: ['mobile banking', 'payment', 'receipt', 'রশিদ'],
  },
  {
    pattern: /\b(?:receipt|invoice|bill|challan|voucher|payment|paid|trx|transaction|bdt|taka)\b|বিল|রশিদ|রসিদ|ইনভয়েস|ভাউচার|পেমেন্ট|টাকা/i,
    categoryHint: 'receipt',
    tags: ['bill', 'receipt', 'invoice', 'payment', 'বিল', 'রশিদ'],
  },
  {
    pattern: /\b(?:routine|timetable|schedule|class\s*routine|exam\s*routine|semester|syllabus|lecture)\b|রুটিন|ক্লাস|পরীক্ষা|সময়সূচি|টাইমটেবিল/i,
    categoryHint: 'routine',
    tags: ['routine', 'class routine', 'schedule', 'timetable', 'exam', 'রুটিন', 'ক্লাস রুটিন', 'সময়সূচি'],
    titleHint: 'Class / Exam Routine',
  },
  {
    pattern: /\b(?:nid|passport|certificate|transcript|marksheet|admit|ticket|boarding|visa|birth|license|cv|resume)\b|সার্টিফিকেট|টিকিট|ডকুমেন্ট|আইডি|পাসপোর্ট|ফর্ম/i,
    categoryHint: 'document',
    tags: ['document', 'id', 'certificate', 'ticket', 'ডকুমেন্ট', 'সার্টিফিকেট', 'টিকিট'],
  },
  {
    pattern: /\b(?:chaldal|foodpanda|daraz|pathao|uber|shohoz|pickaboo|rokomari|amazon)\b/i,
    categoryHint: 'receipt',
    tags: ['order', 'receipt', 'shopping', 'delivery', 'অর্ডার', 'রশিদ'],
  },
  {
    pattern: /\b(?:note|notes|todo|reminder|memo|lecture\s*note|study)\b|নোট|পড়া/i,
    categoryHint: 'note',
    tags: ['note', 'study', 'নোট'],
  },
  {
    pattern: /\b(?:screenshot|snip|capture|kitsu-screen|screen|prtscn)\b|স্ক্রিনশট/i,
    categoryHint: 'screenshot',
    tags: ['screenshot', 'screen capture', 'স্ক্রিনশট'],
  },
];

function formatTitleFromFilename(filename: string): string {
  const base = path.basename(filename, path.extname(filename));
  const clean = base
    .replace(/^kitsu-screen-\d+/i, 'Kitsu Screenshot')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return filename;
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function extractAmountFromText(text: string): string {
  const match =
    /(?:৳|BDT|Tk\.?|টাকা|USD|\$)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i.exec(text) ||
    /([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:৳|BDT|Tk\.?|টাকা)/i.exec(text);
  if (!match) return '';
  return match[0].trim().slice(0, 40);
}

function extractDateFromText(text: string): string | null {
  const isoMatch = /\b(20[1-3][0-9])[-_/](0[1-9]|1[0-2])[-_/](0[1-9]|[12][0-9]|3[01])\b/.exec(text);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  const dmyMatch = /\b(0?[1-9]|[12][0-9]|3[01])[-/.](0?[1-9]|1[0-2])[-/.](20[1-3][0-9])\b/.exec(text);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }
  return null;
}

export function classifyVaultItemLocally(params: {
  fileName: string;
  sourceFolder: string;
  extractedText?: string;
  capturedAtIso: string;
  customHint?: string;
}): {
  category: VaultCategory;
  title: string;
  summary: string;
  tags: string[];
  merchant_or_entity: string;
  amount_text: string;
  document_date: string | null;
} {
  const corpus = [
    params.fileName,
    params.sourceFolder,
    params.extractedText || '',
    params.customHint || '',
  ]
    .filter(Boolean)
    .join(' ');

  const tagSet = new Set<string>();
  let detectedCategory: VaultCategory = 'screenshot';
  let categoryPriority = 0;
  let merchant = '';
  let titleHint = '';

  const categoryWeight: Record<VaultCategory, number> = {
    receipt: 4,
    routine: 4,
    document: 3,
    note: 2,
    screenshot: 1,
    other: 0,
  };

  const ruleCorpus = corpus.replace(/[_-]+/g, ' ');
  for (const rule of BILINGUAL_CONCEPT_RULES) {
    if (rule.pattern.test(ruleCorpus)) {
      for (const t of rule.tags) tagSet.add(t);
      if (rule.merchant && !merchant) merchant = rule.merchant;
      if (rule.titleHint && !titleHint) titleHint = rule.titleHint;
      if (rule.categoryHint && categoryWeight[rule.categoryHint] > categoryPriority) {
        detectedCategory = rule.categoryHint;
        categoryPriority = categoryWeight[rule.categoryHint];
      }
    }
  }

  // Add tokens from filename as tags
  const filenameWords = params.fileName
    .replace(/\.[^.]+$/, '')
    .split(/[^a-zA-Z0-9\u0980-\u09FF]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !/^\d{8,}$/.test(w));
  for (const w of filenameWords.slice(0, 8)) {
    tagSet.add(w.toLowerCase());
  }

  tagSet.add(params.sourceFolder.toLowerCase());
  const amountText = extractAmountFromText(corpus);
  const documentDate = extractDateFromText(corpus);
  const niceName = formatTitleFromFilename(params.fileName);

  let title = niceName;
  if (titleHint && !niceName.toLowerCase().includes(titleHint.toLowerCase().split(' ')[0])) {
    title = merchant ? `${merchant} ${titleHint}` : `${titleHint} · ${niceName}`;
  } else if (merchant && !niceName.toLowerCase().includes(merchant.toLowerCase())) {
    title = `${merchant} · ${niceName}`;
  }

  const dateLabel = (documentDate || params.capturedAtIso.slice(0, 10));
  const summaryParts = [
    detectedCategory === 'receipt'
      ? 'বিল/রশিদ'
      : detectedCategory === 'routine'
        ? 'রুটিন/সময়সূচি'
        : detectedCategory === 'document'
          ? 'ডকুমেন্ট'
          : detectedCategory === 'note'
            ? 'নোট'
            : 'স্ক্রিনশট',
    merchant || null,
    amountText || null,
    dateLabel,
  ].filter(Boolean);

  return {
    category: detectedCategory,
    title: title.slice(0, 160),
    summary: summaryParts.join(' · '),
    tags: Array.from(tagSet).slice(0, 20),
    merchant_or_entity: merchant,
    amount_text: amountText,
    document_date: documentDate,
  };
}

async function tryLocalTesseractOcr(filePath: string): Promise<string> {
  if (isEmergencyStopped()) return '';
  try {
    const { stdout } = await runSafeBinary('tesseract', [filePath, 'stdout', '-l', 'ben+eng'], 7000);
    return (stdout || '').replace(/\s+/g, ' ').trim().slice(0, 2500);
  } catch {
    return '';
  }
}

export async function tagVaultItemWithGeminiVision(itemId: string): Promise<{
  ok: boolean;
  item?: VaultItem;
  error?: string;
}> {
  if (isEmergencyStopped()) {
    return { ok: false, error: 'Emergency stop active.' };
  }
  const item = getVaultItemById(itemId);
  if (!item) return { ok: false, error: 'Vault item not found.' };

  const settings = getSettings();
  const safePath = resolveSafeVaultImagePath(item, settings.approved_folders || []);
  if (!safePath) {
    return { ok: false, error: 'Image file not found or outside approved folders.' };
  }

  const keys = getGeminiKeyPool();
  if (keys.length === 0) {
    return { ok: false, error: 'No Gemini API key configured.' };
  }

  const stat = fs.statSync(safePath);
  if (stat.size > MAX_UPLOAD_IMAGE_BYTES) {
    return { ok: false, error: 'Image exceeds 8 MB limit for vision tagging.' };
  }

  const ext = path.extname(safePath).toLowerCase();
  const mimeType = VAULT_IMAGE_EXT_MIME[ext] || item.mime_type || 'image/png';
  const base64Data = fs.readFileSync(safePath).toString('base64');

  const prompt = `Analyze this user screenshot, bill/receipt, class routine, or document image for a personal searchable vault in Bangladesh.
Extract accurate metadata so the user can find it later using natural Bangladeshi Bengali, Banglish, or English queries (e.g. "গত সপ্তাহের বিদ্যুৎ বিল", "ক্লাস রুটিন", "bKash receipt").
Filename hint: "${item.file_name}"
Captured date: "${item.captured_at.slice(0, 10)}"

Return structured JSON with:
- category: one of screenshot, receipt, routine, document, note, other
- title: clear concise title (include vendor/subject if visible, max 90 chars)
- summary: 1 short helpful sentence in Bengali or English summarizing what this image shows
- merchant_or_entity: vendor, bank, utility company (DESCO, DPDC, Titas, WASA, bKash), university/department, or app name (empty string if none)
- amount_text: total bill/payment amount with currency if receipt/bill (e.g. "৳ 1,450" or empty string)
- document_date: YYYY-MM-DD visible on receipt/routine if present, else empty string
- extracted_text: key readable text, headings, course names, bill numbers, or items (max 900 chars)
- tags: 6 to 12 bilingual search keywords combining English and Bengali terms (e.g. ["electricity bill", "বিদ্যুৎ বিল", "desco", "utility", "receipt"]).`;

  for (const apiKey of keys) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const res = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inlineData: { mimeType, data: base64Data } },
            ],
          },
        ],
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              category: { type: Type.STRING },
              title: { type: Type.STRING },
              summary: { type: Type.STRING },
              merchant_or_entity: { type: Type.STRING },
              amount_text: { type: Type.STRING },
              document_date: { type: Type.STRING },
              extracted_text: { type: Type.STRING },
              tags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
          },
        },
      });

      const raw = (res.text || '').trim();
      if (!raw) continue;
      const parsed = JSON.parse(raw) as {
        category?: string;
        title?: string;
        summary?: string;
        merchant_or_entity?: string;
        amount_text?: string;
        document_date?: string;
        extracted_text?: string;
        tags?: string[];
      };

      const validCat = new Set<VaultCategory>([
        'screenshot',
        'receipt',
        'routine',
        'document',
        'note',
        'other',
      ]);
      const nextCategory: VaultCategory = validCat.has(parsed.category as VaultCategory)
        ? (parsed.category as VaultCategory)
        : item.category;

      const localEnriched = classifyVaultItemLocally({
        fileName: item.file_name,
        sourceFolder: item.source_folder,
        extractedText: [
          parsed.title || '',
          parsed.summary || '',
          parsed.merchant_or_entity || '',
          parsed.extracted_text || '',
          ...(Array.isArray(parsed.tags) ? parsed.tags : []),
        ].join(' '),
        capturedAtIso: item.captured_at,
      });

      const mergedTags = Array.from(
        new Set([
          ...(Array.isArray(parsed.tags) ? parsed.tags : []),
          ...localEnriched.tags,
          ...item.tags,
        ])
      ).slice(0, 24);

      const updated = updateVaultItemMeta(item.id, {
        category: nextCategory,
        title: (parsed.title || item.title).trim(),
        summary: (parsed.summary || item.summary).trim(),
        merchant_or_entity: (parsed.merchant_or_entity || localEnriched.merchant_or_entity).trim(),
        amount_text: (parsed.amount_text || localEnriched.amount_text).trim(),
        document_date: parsed.document_date?.trim() || item.document_date || localEnriched.document_date,
        extracted_text: (parsed.extracted_text || item.extracted_text).trim(),
        tags: mergedTags,
        tagged_by: 'gemini_vision',
      });

      if (updated) {
        return { ok: true, item: updated };
      }
    } catch {
      // try next key
    }
  }

  return { ok: false, error: 'AI ভিশন দিয়ে ছবিটি ট্যাগ করা যায়নি।' };
}

export async function indexSingleFileIntoVault(params: {
  filePath: string;
  sourceFolder?: string;
  customTitle?: string;
  customHint?: string;
  runOcr?: boolean;
  runAiTagging?: boolean;
}): Promise<{ ok: boolean; item?: VaultItem; newlyIndexed?: boolean; error?: string }> {
  const resolved = path.resolve(params.filePath);
  if (isSensitivePath(resolved) || !fs.existsSync(resolved)) {
    return { ok: false, error: 'File does not exist or is protected.' };
  }

  let st: fs.Stats;
  try {
    st = fs.lstatSync(resolved);
  } catch {
    return { ok: false, error: 'Unable to stat file.' };
  }
  if (!st.isFile() || st.isSymbolicLink()) {
    return { ok: false, error: 'Only regular image files can be indexed.' };
  }
  if (st.size < MIN_SCAN_IMAGE_BYTES || st.size > MAX_SCAN_IMAGE_BYTES) {
    return { ok: false, error: 'Image file size outside supported range.' };
  }

  const ext = path.extname(resolved).toLowerCase();
  const mimeType = VAULT_IMAGE_EXT_MIME[ext];
  if (!mimeType) {
    return { ok: false, error: 'Unsupported image format.' };
  }

  const fileFingerprint = `${st.size}:${Math.round(st.mtimeMs)}`;
  const existing = getVaultItemByFilePath(resolved);
  if (existing && existing.file_hash === fileFingerprint) {
    return { ok: true, item: existing, newlyIndexed: false };
  }

  const sourceFolder = params.sourceFolder || path.basename(path.dirname(resolved)) || 'Screenshots';
  const fileName = path.basename(resolved);
  const capturedMs =
    st.birthtimeMs && st.birthtimeMs > 0 ? Math.min(st.birthtimeMs, st.mtimeMs) : st.mtimeMs;
  const capturedAt = new Date(capturedMs).toISOString();
  const dims = readImageDimensions(resolved);

  let ocrText = '';
  if (params.runOcr) {
    ocrText = await tryLocalTesseractOcr(resolved);
  }

  const localMeta = classifyVaultItemLocally({
    fileName,
    sourceFolder,
    extractedText: ocrText,
    capturedAtIso: capturedAt,
    customHint: params.customHint,
  });

  let saved = upsertVaultItem({
    file_path: resolved,
    file_name: fileName,
    source_folder: sourceFolder,
    category: localMeta.category,
    title: params.customTitle?.trim() || localMeta.title,
    summary: localMeta.summary,
    extracted_text: ocrText,
    tags: localMeta.tags,
    merchant_or_entity: localMeta.merchant_or_entity,
    amount_text: localMeta.amount_text,
    document_date: localMeta.document_date,
    file_hash: fileFingerprint,
    mime_type: mimeType,
    width: dims.width,
    height: dims.height,
    size_bytes: st.size,
    captured_at: capturedAt,
    tagged_by: ocrText ? 'ocr' : 'local',
  });

  if (params.runAiTagging) {
    const aiRes = await tagVaultItemWithGeminiVision(saved.id);
    if (aiRes.ok && aiRes.item) {
      saved = aiRes.item;
    }
  }

  return { ok: true, item: saved, newlyIndexed: !existing };
}

let activeScanPromise: Promise<VaultScanStats> | null = null;

export async function scanAndIndexVaultFolders(options?: {
  maxNewFiles?: number;
  maxAiTags?: number;
  runAiTagging?: boolean;
  runLocalOcr?: boolean;
}): Promise<VaultScanStats> {
  if (activeScanPromise) return activeScanPromise;

  activeScanPromise = (async () => {
    const settings = getSettings();
    const watched = getWatchedVaultDirectories(settings.approved_folders || []);
    const maxNewFiles = Math.min(250, Math.max(10, options?.maxNewFiles ?? 120));
    const maxAiTags = Math.min(6, Math.max(0, options?.maxAiTags ?? 2));
    const allowAi =
      Boolean(options?.runAiTagging) &&
      settings.vault_ai_tagging_enabled !== false &&
      !isEmergencyStopped() &&
      getGeminiKeyPool().length > 0;

    let scannedFiles = 0;
    let newlyIndexed = 0;
    let updatedItems = 0;
    let aiTagged = 0;
    const candidates: Array<{ fullPath: string; label: string; mtimeMs: number }> = [];

    for (const entry of watched) {
      const queue: Array<{ dir: string; depth: number }> = [{ dir: entry.dir, depth: 0 }];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (cur.depth > entry.maxDepth) continue;
        let dirEntries: fs.Dirent[];
        try {
          dirEntries = fs.readdirSync(cur.dir, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const item of dirEntries) {
          if (item.isSymbolicLink() || item.name.startsWith('.')) continue;
          const fullPath = path.resolve(cur.dir, item.name);
          if (isSensitivePath(fullPath) || !isRealPathSafeInside(fullPath, entry.dir)) continue;

          if (item.isDirectory()) {
            if (item.name !== 'node_modules' && cur.depth < entry.maxDepth) {
              queue.push({ dir: fullPath, depth: cur.depth + 1 });
            }
            continue;
          }

          if (!item.isFile()) continue;
          const ext = path.extname(item.name).toLowerCase();
          if (!VAULT_IMAGE_EXT_MIME[ext]) continue;

          try {
            const st = fs.statSync(fullPath);
            if (st.size < MIN_SCAN_IMAGE_BYTES || st.size > MAX_SCAN_IMAGE_BYTES) continue;
            scannedFiles++;
            candidates.push({ fullPath, label: entry.label, mtimeMs: st.mtimeMs });
          } catch {
            // skip unreadable files
          }
        }
      }
    }

    // Prioritize most recently created/modified screenshots & receipts first
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);

    let processedChanges = 0;
    for (const cand of candidates) {
      if (processedChanges >= maxNewFiles) break;
      const existing = getVaultItemByFilePath(cand.fullPath);
      try {
        const st = fs.statSync(cand.fullPath);
        const fingerprint = `${st.size}:${Math.round(st.mtimeMs)}`;
        if (existing && existing.file_hash === fingerprint) {
          continue;
        }
      } catch {
        continue;
      }

      const res = await indexSingleFileIntoVault({
        filePath: cand.fullPath,
        sourceFolder: cand.label,
        runOcr: Boolean(options?.runLocalOcr),
        runAiTagging: false,
      });
      if (res.ok) {
        processedChanges++;
        if (res.newlyIndexed) newlyIndexed++;
        else updatedItems++;
      }
    }

    if (allowAi && maxAiTags > 0) {
      const pendingAi = listVaultItemsNeedingAiTag(maxAiTags);
      for (const item of pendingAi) {
        const aiRes = await tagVaultItemWithGeminiVision(item.id);
        if (aiRes.ok) aiTagged++;
      }
    }

    const stats: VaultScanStats = {
      scannedFiles,
      newlyIndexed,
      updatedItems,
      aiTagged,
      watchedFolders: watched.map((w) => w.dir),
      lastScannedAt: new Date().toISOString(),
    };
    lastScanStats = stats;
    return stats;
  })().finally(() => {
    activeScanPromise = null;
  });

  return activeScanPromise;
}

export async function saveUploadedImageToVault(params: {
  imageBase64: string;
  mimeType?: string;
  originalName?: string;
  title?: string;
  category?: VaultCategory;
  note?: string;
  runAiTagging?: boolean;
}): Promise<{ ok: boolean; item?: VaultItem; error?: string }> {
  let cleanBase64 = String(params.imageBase64 || '').trim();
  let resolvedMime = String(params.mimeType || 'image/png').trim().toLowerCase();

  const dataUriMatch = /^data:(image\/[a-z0-9+.-]+);base64,(.+)$/i.exec(cleanBase64);
  if (dataUriMatch) {
    resolvedMime = dataUriMatch[1].toLowerCase();
    cleanBase64 = dataUriMatch[2].trim();
  }

  const ext = ALLOWED_UPLOAD_MIME_EXT[resolvedMime];
  if (!ext) {
    return { ok: false, error: 'শুধুমাত্র PNG, JPEG বা WebP ছবি আপলোড করা যাবে।' };
  }

  if (!cleanBase64 || cleanBase64.length < 32) {
    return { ok: false, error: 'ছবির ডেটা খালি বা অকার্যকর।' };
  }

  const cleanNoWs = cleanBase64.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(cleanNoWs)) {
    return { ok: false, error: 'Invalid base64 image encoding.' };
  }

  const buf = Buffer.from(cleanNoWs, 'base64');
  if (buf.byteLength < 64 || buf.byteLength > MAX_UPLOAD_IMAGE_BYTES) {
    return { ok: false, error: 'ছবির সাইজ ৮ MB-এর মধ্যে হতে হবে।' };
  }

  fs.mkdirSync(VAULT_UPLOAD_DIR, { recursive: true });
  const safeBaseRaw = path
    .basename(params.originalName || 'vault-image', path.extname(params.originalName || ''))
    .replace(/[^a-zA-Z0-9\u0980-\u09FF._ -]+/g, '_')
    .trim()
    .slice(0, 64);
  const diskFilename = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeBaseRaw || 'item'}${ext}`;
  const targetPath = path.resolve(VAULT_UPLOAD_DIR, diskFilename);
  if (!targetPath.startsWith(VAULT_UPLOAD_DIR + path.sep)) {
    return { ok: false, error: 'Invalid upload destination.' };
  }

  fs.writeFileSync(targetPath, buf);

  const settings = getSettings();
  const shouldAiTag =
    params.runAiTagging !== false &&
    settings.vault_ai_tagging_enabled !== false &&
    !isEmergencyStopped() &&
    getGeminiKeyPool().length > 0;

  const indexed = await indexSingleFileIntoVault({
    filePath: targetPath,
    sourceFolder: 'Vault Uploads',
    customTitle: params.title,
    customHint: [params.originalName || '', params.note || '', params.category || ''].join(' '),
    runOcr: false,
    runAiTagging: shouldAiTag,
  });

  if (!indexed.ok || !indexed.item) {
    return { ok: false, error: indexed.error || 'ছবিটি ভল্টে সেভ করা যায়নি।' };
  }

  let finalItem = indexed.item;
  if (params.category || params.note?.trim()) {
    const updated = updateVaultItemMeta(finalItem.id, {
      category: params.category || finalItem.category,
      summary: params.note?.trim() || finalItem.summary,
      tags: Array.from(
        new Set([...finalItem.tags, ...(params.note ? params.note.trim().split(/\s+/).slice(0, 6) : [])])
      ),
    });
    if (updated) finalItem = updated;
  }

  return { ok: true, item: finalItem };
}

// Natural Bengali / Banglish / English search query intelligence
interface ParsedRelativeDateWindow {
  startMs: number;
  endMs: number;
  label: string;
}

export function extractRelativeDateWindow(
  query: string,
  nowMs = Date.now()
): ParsedRelativeDateWindow | null {
  const q = query.toLowerCase();
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 86_400_000;

  if (/\b(?:today|ajke|ajker|aaj|aajker)\b|আজ(?:কের)?/i.test(q)) {
    return { startMs: startOfToday, endMs: nowMs + dayMs, label: 'আজকের' };
  }
  if (/\b(?:yesterday|gotokal|gotokaler|kal)\b|গতকাল(?:ের)?/i.test(q)) {
    return {
      startMs: startOfToday - dayMs,
      endMs: startOfToday + 3600_000,
      label: 'গতকালের',
    };
  }
  const daysMatch =
    /\blast\s+(\d{1,3})\s+days?\b/i.exec(q) ||
    /গত\s+(\d{1,3}|[০-৯]{1,3})\s+দিন/i.exec(q);
  if (daysMatch) {
    const banglaDigits = '০১২৩৪৫৬৭৮৯';
    const normalizedNum = daysMatch[1].replace(/[০-৯]/g, (d) =>
      String(banglaDigits.indexOf(d))
    );
    const days = Math.min(365, Math.max(1, Number(normalizedNum) || 7));
    return {
      startMs: nowMs - days * dayMs,
      endMs: nowMs + dayMs,
      label: `গত ${days} দিনের`,
    };
  }
  if (/\b(?:last\s+week|goto\s*soptah(?:er|o)?|pichoner\s*week)\b|গত\s*সপ্তাহ(?:ের)?/i.test(q)) {
    // Cover 2 to 15 days ago generously (typical "last week")
    return {
      startMs: startOfToday - 15 * dayMs,
      endMs: startOfToday - 1 * dayMs,
      label: 'গত সপ্তাহের',
    };
  }
  if (/\b(?:this\s+week|ei\s*soptah(?:er|o)?)\b|এই\s*সপ্তাহ(?:ের)?/i.test(q)) {
    return {
      startMs: startOfToday - 7 * dayMs,
      endMs: nowMs + dayMs,
      label: 'এই সপ্তাহের',
    };
  }
  if (/\b(?:last\s+month|goto\s*mas(?:er|h|her)?)\b|গত\s*মাস(?:ের)?/i.test(q)) {
    return {
      startMs: startOfToday - 62 * dayMs,
      endMs: startOfToday - 10 * dayMs,
      label: 'গত মাসের',
    };
  }
  if (/\b(?:this\s+month|ei\s*mas(?:er|h|her)?)\b|এই\s*মাস(?:ের)?/i.test(q)) {
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return {
      startMs: monthStart,
      endMs: nowMs + dayMs,
      label: 'এই মাসের',
    };
  }
  return null;
}

const BILINGUAL_SEARCH_SYNONYMS: Array<[RegExp, string[]]> = [
  [/বিদ্যুৎ|কারেন্ট|বৈদ্যুতিক|\b(?:electricity|electric|power|current|desco|dpdc|nesco)\b/i, ['electricity', 'electric', 'desco', 'dpdc', 'nesco', 'pdb', 'reb', 'power', 'utility', 'বিদ্যুৎ', 'বিদ্যুৎ বিল', 'কারেন্ট']],
  [/বিল|রশিদ|রসিদ|ভাউচার|রিসিট|পেমেন্ট|\b(?:bill|bills|receipt|receipts|invoice|voucher|payment|challan)\b/i, ['bill', 'receipt', 'invoice', 'payment', 'voucher', 'challan', 'বিল', 'রশিদ']],
  [/গ্যাস|তিতাস|\b(?:gas|titas)\b/i, ['gas', 'titas', 'গ্যাস', 'গ্যাস বিল']],
  [/পানি|ওয়াসা|ওয়াসা|\b(?:water|wasa)\b/i, ['water', 'wasa', 'পানি', 'পানির বিল']],
  [/ওয়াইফাই|ওয়াইফাই|নেট|ইন্টারনেট|\b(?:wifi|internet|broadband|isp)\b/i, ['wifi', 'internet', 'broadband', 'ওয়াইফাই', 'ইন্টারনেট']],
  [/রুটিন|সময়সূচি|টাইমটেবিল|ক্লাস|পরীক্ষা|\b(?:routine|schedule|timetable|class|exam|semester)\b/i, ['routine', 'class', 'schedule', 'timetable', 'exam', 'রুটিন', 'ক্লাস', 'সময়সূচি']],
  [/বিকাশ|\bbkash\b/i, ['bkash', 'বিকাশ', 'payment', 'receipt']],
  [/নগদ|\bnagad\b/i, ['nagad', 'নগদ', 'payment', 'receipt']],
  [/ডকুমেন্ট|সার্টিফিকেট|টিকিট|আইডি|\b(?:document|certificate|ticket|nid|passport|admit)\b/i, ['document', 'certificate', 'ticket', 'nid', 'passport', 'admit', 'ডকুমেন্ট', 'সার্টিফিকেট', 'টিকিট']],
  [/স্ক্রিনশট|ছবি|পিক|\b(?:screenshot|screen|capture|photo|pic|image)\b/i, ['screenshot', 'screen', 'capture', 'স্ক্রিনশট']],
];

const QUERY_STOP_WORDS = new Set([
  'গত', 'সপ্তাহের', 'সপ্তাহ', 'মাসের', 'মাস', 'আজকের', 'আজ', 'গতকালের', 'গতকাল',
  'এই', 'ওই', 'সেই', 'একটা', 'কোনো', 'আমার', 'ছবিটা', 'ছবি', 'স্ক্রিনশটটা', 'স্ক্রিনশট',
  'বের', 'করে', 'করো', 'দাও', 'দেখাও', 'খোঁজো', 'খুঁজে', 'খুজো', 'আনো', 'নিয়ে', 'আসো',
  'গুলো', 'টা', 'টি', 'এর', 'তে', 'এ', 'ও', 'এবং',
  'find', 'show', 'open', 'get', 'search', 'me', 'my', 'the', 'a', 'an', 'of', 'from',
  'last', 'week', 'month', 'today', 'yesterday', 'screenshot', 'image', 'photo', 'pic',
  'please', 'plz', 'dekhao', 'ber', 'koro', 'dao', 'khojo', 'khujo', 'oi', 'sei',
  'goto', 'soptaher', 'maser', 'chobi', 'chobita', 'screenshotta',
]);

function expandSearchQueryTerms(query: string): {
  rawTokens: string[];
  expandedTokens: string[];
  categoryBoost: VaultCategory | null;
} {
  const cleaned = query
    .replace(/[.,!?"'|।]+/g, ' ')
    .trim();

  const rawWords = cleaned
    .split(/\s+/)
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length >= 2 && !QUERY_STOP_WORDS.has(w));

  const expanded = new Set<string>(rawWords);
  let categoryBoost: VaultCategory | null = null;

  for (const [rx, syns] of BILINGUAL_SEARCH_SYNONYMS) {
    if (rx.test(query)) {
      for (const s of syns) {
        expanded.add(s.toLowerCase());
      }
      if (/বিদ্যুৎ|বিল|রশিদ|রসিদ|গ্যাস|পানি|বিকাশ|নগদ|\b(?:bill|receipt|invoice|bkash|nagad|desco|dpdc)\b/i.test(query)) {
        categoryBoost = 'receipt';
      } else if (/রুটিন|ক্লাস|পরীক্ষা|\b(?:routine|schedule|timetable|class|exam)\b/i.test(query)) {
        categoryBoost = categoryBoost || 'routine';
      } else if (/ডকুমেন্ট|সার্টিফিকেট|টিকিট|\b(?:document|certificate|ticket|nid)\b/i.test(query)) {
        categoryBoost = categoryBoost || 'document';
      }
    }
  }

  return {
    rawTokens: rawWords,
    expandedTokens: Array.from(expanded),
    categoryBoost,
  };
}

export function searchVaultItemsNatural(params: {
  query?: string;
  category?: VaultCategory | 'all';
  dateFilter?: 'all' | 'today' | '7d' | '30d';
  limit?: number;
  nowMs?: number;
}): VaultSearchResponse {
  const nowMs = params.nowMs ?? Date.now();
  const rawQuery = (params.query || '').trim();
  const maxResults = Math.min(100, Math.max(1, params.limit ?? 30));

  const allItems = listVaultItems({
    category: params.category && params.category !== 'all' ? params.category : 'all',
    limit: 200,
  });

  // Relative date filter from natural query OR explicit UI date filter
  let dateWindow = rawQuery ? extractRelativeDateWindow(rawQuery, nowMs) : null;
  if (!dateWindow && params.dateFilter && params.dateFilter !== 'all') {
    const dayMs = 86_400_000;
    const now = new Date(nowMs);
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (params.dateFilter === 'today') {
      dateWindow = { startMs: startOfToday, endMs: nowMs + dayMs, label: 'আজকের' };
    } else if (params.dateFilter === '7d') {
      dateWindow = { startMs: nowMs - 7 * dayMs, endMs: nowMs + dayMs, label: 'গত ৭ দিনের' };
    } else if (params.dateFilter === '30d') {
      dateWindow = { startMs: nowMs - 30 * dayMs, endMs: nowMs + dayMs, label: 'গত ৩০ দিনের' };
    }
  }

  const { rawTokens, expandedTokens, categoryBoost } = expandSearchQueryTerms(rawQuery);
  const ftsHits = expandedTokens.length > 0 ? searchVaultFtsTokens(expandedTokens, 80) : new Set<string>();

  const hasKeywordQuery = rawTokens.length > 0 || expandedTokens.length > 0;

  const scoreItem = (item: VaultItem, enforceDateWindow: boolean): { score: number; reason: string } => {
    const capturedMs = Date.parse(item.captured_at) || Date.parse(item.created_at) || 0;
    const docMs = item.document_date ? Date.parse(item.document_date) : 0;
    const effectiveMs = capturedMs || docMs;

    if (enforceDateWindow && dateWindow && effectiveMs > 0) {
      const inRange =
        (capturedMs >= dateWindow.startMs && capturedMs <= dateWindow.endMs) ||
        (docMs > 0 && docMs >= dateWindow.startMs && docMs <= dateWindow.endMs);
      if (!inRange) return { score: -1, reason: '' };
    }

    let score = 0;
    const reasons: string[] = [];

    if (dateWindow) {
      score += 12;
      reasons.push(dateWindow.label);
    }

    if (ftsHits.has(item.id)) {
      score += 22;
    }

    const titleLower = item.title.toLowerCase();
    const summaryLower = item.summary.toLowerCase();
    const extractedLower = item.extracted_text.toLowerCase();
    const tagsJoined = item.tags.join(' ').toLowerCase();
    const merchantLower = item.merchant_or_entity.toLowerCase();
    const fileLower = item.file_name.toLowerCase();
    const fullHaystack = `${titleLower} ${summaryLower} ${tagsJoined} ${merchantLower} ${fileLower} ${extractedLower}`;

    for (const token of rawTokens) {
      if (titleLower.includes(token) || merchantLower.includes(token)) {
        score += 35;
        reasons.push(token);
      } else if (tagsJoined.includes(token) || fileLower.includes(token)) {
        score += 24;
        reasons.push(token);
      } else if (extractedLower.includes(token) || summaryLower.includes(token)) {
        score += 16;
        reasons.push(token);
      }
    }

    for (const token of expandedTokens) {
      if (rawTokens.includes(token)) continue;
      if (titleLower.includes(token) || merchantLower.includes(token)) {
        score += 18;
      } else if (tagsJoined.includes(token) || summaryLower.includes(token)) {
        score += 12;
      } else if (fullHaystack.includes(token)) {
        score += 8;
      }
    }

    if (categoryBoost && item.category === categoryBoost) {
      score += 18;
      reasons.push(categoryBoost);
    }

    if (hasKeywordQuery && score <= (dateWindow ? 12 : 0)) {
      return { score: -1, reason: '' };
    }

    if (item.is_pinned) score += 3;
    return {
      score,
      reason: Array.from(new Set(reasons)).slice(0, 3).join(' · '),
    };
  };

  let scored = allItems
    .map((item) => {
      const s = scoreItem(item, true);
      return { item, score: s.score, reason: s.reason };
    })
    .filter((entry) => entry.score >= 0);

  // Soft date fallback: if strict relative window returned 0 matches for a specific keyword query,
  // try matching keyword across all dates so the user still finds their electricity bill screenshot
  let usedDateLabel = dateWindow?.label ?? null;
  if (scored.length === 0 && dateWindow && hasKeywordQuery) {
    scored = allItems
      .map((item) => {
        const s = scoreItem(item, false);
        return { item, score: s.score, reason: s.reason };
      })
      .filter((entry) => entry.score >= 0);
    if (scored.length > 0) {
      usedDateLabel = `${dateWindow.label} (সব সময় থেকে মিলানো)`;
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return Date.parse(b.item.captured_at) - Date.parse(a.item.captured_at);
  });

  const resultItems = scored.slice(0, maxResults).map((entry) => ({
    ...entry.item,
    match_reason: entry.reason || undefined,
  }));

  return {
    ok: true,
    query: rawQuery,
    dateRangeLabel: usedDateLabel,
    items: resultItems,
    totalCount: scored.length,
  };
}

export function deleteVaultItemAndOptionalFile(id: string): boolean {
  const existing = getVaultItemById(id);
  if (!existing) return false;
  const deleted = deleteVaultItemDb(id);
  // Only delete physical file if it's an internal vault upload copy inside VAULT_UPLOAD_DIR
  if (deleted && existing.file_path) {
    const resolved = path.resolve(existing.file_path);
    if (resolved.startsWith(path.resolve(VAULT_UPLOAD_DIR) + path.sep) && fs.existsSync(resolved)) {
      try {
        fs.unlinkSync(resolved);
      } catch {
        // ignore cleanup failure
      }
    }
  }
  return deleted;
}
