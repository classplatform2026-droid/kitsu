import crypto from 'node:crypto';
import path from 'node:path';
import zlib from 'node:zlib';
import { extractText } from 'unpdf';
import type { DocBrainFileType } from '../../types/kitsu.ts';

export const MAX_DOC_BINARY_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_DOC_TEXT_CHARS = 1_500_000;
const MAX_DOCX_XML_UNCOMPRESSED_BYTES = 10 * 1024 * 1024; // 10 MB zip-bomb cap
const MAX_DOCX_ENTRIES = 512;
const CHUNK_TARGET_CHARS = 950;
const CHUNK_OVERLAP_CHARS = 160;
const MAX_CHUNKS_PER_DOC = 600;

export const ALLOWED_DOC_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.json',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.py',
  '.java',
  '.c',
  '.cpp',
  '.h',
  '.cs',
  '.go',
  '.rs',
  '.sql',
  '.html',
  '.htm',
  '.xml',
  '.yaml',
  '.yml',
  '.log',
]);

export interface ParsedDocumentPage {
  pageNumber: number;
  text: string;
}

export interface ParsedDocumentOutput {
  title: string;
  fileName: string;
  fileType: DocBrainFileType;
  pageCount: number;
  wordCount: number;
  contentHash: string;
  previewExcerpt: string;
  chunks: Array<{ pageNumber: number; content: string; wordCount: number }>;
}

export function sanitizeFileName(rawName: string): string {
  const base = path.basename(String(rawName || 'document.txt').trim());
  const cleaned = base.replace(/[\x00-\x1f<>:"/\\|?*]+/g, '_').trim();
  return (cleaned || 'document.txt').slice(0, 180);
}

export function inferDocFileType(fileName: string): DocBrainFileType | null {
  const ext = path.extname(fileName).toLowerCase();
  if (!ALLOWED_DOC_EXTENSIONS.has(ext)) return null;
  if (ext === '.pdf') return 'pdf';
  if (ext === '.docx') return 'docx';
  if (ext === '.md' || ext === '.markdown') return 'markdown';
  if (ext === '.csv') return 'csv';
  if (ext === '.json') return 'json';
  if (ext === '.txt' || ext === '.log') return 'text';
  return 'code';
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function normalizeWhitespace(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    });
}

/**
 * Pure-Node DOCX text extractor with strict zip-bomb limits.
 * Reads ZIP central directory / local headers and inflates only word/document.xml.
 */
function extractDocxTextSafe(buffer: Buffer): string {
  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end of buffer
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid DOCX archive (missing ZIP directory).');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (totalEntries > MAX_DOCX_ENTRIES) {
    throw new Error('DOCX archive exceeds safe entry limit.');
  }

  let cursor = cdOffset;
  let documentXmlBuffer: Buffer | null = null;

  for (let entryIdx = 0; entryIdx < totalEntries; entryIdx += 1) {
    if (cursor + 46 > buffer.length) break;
    const sig = buffer.readUInt32LE(cursor);
    if (sig !== 0x02014b50) break;

    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const entryName = buffer
      .subarray(cursor + 46, cursor + 46 + fileNameLen)
      .toString('utf8');
    cursor += 46 + fileNameLen + extraLen + commentLen;

    if (entryName === 'word/document.xml') {
      if (uncompressedSize > MAX_DOCX_XML_UNCOMPRESSED_BYTES) {
        throw new Error('DOCX document content exceeds maximum safe uncompressed size.');
      }
      if (localHeaderOffset + 30 > buffer.length) {
        throw new Error('Corrupted DOCX local header.');
      }
      const localSig = buffer.readUInt32LE(localHeaderOffset);
      if (localSig !== 0x04034b50) {
        throw new Error('Corrupted DOCX local entry.');
      }
      const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > buffer.length) {
        throw new Error('Truncated DOCX entry.');
      }
      const slice = buffer.subarray(dataStart, dataEnd);
      if (compressionMethod === 0) {
        documentXmlBuffer = slice;
      } else if (compressionMethod === 8) {
        documentXmlBuffer = zlib.inflateRawSync(slice, {
          maxOutputLength: MAX_DOCX_XML_UNCOMPRESSED_BYTES,
        });
      } else {
        throw new Error(`Unsupported DOCX compression method (${compressionMethod}).`);
      }
      break;
    }
  }

  if (!documentXmlBuffer) {
    throw new Error('DOCX file does not contain readable text (word/document.xml missing).');
  }

  const xml = documentXmlBuffer.toString('utf8');
  const withBreaks = xml
    .replace(/<\/w:p>/g, '\n\n')
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<[^>]+>/g, '');

  return normalizeWhitespace(decodeXmlEntities(withBreaks));
}

function stripHtmlTags(raw: string): string {
  const withoutScripts = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const textOnly = withoutScripts
    .replace(/<\/(p|div|li|h[1-6]|tr|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return normalizeWhitespace(decodeXmlEntities(textOnly));
}

export function chunkDocumentPages(
  pages: ParsedDocumentPage[]
): Array<{ pageNumber: number; content: string; wordCount: number }> {
  const chunks: Array<{ pageNumber: number; content: string; wordCount: number }> = [];

  for (const page of pages) {
    const clean = normalizeWhitespace(page.text);
    if (!clean) continue;

    if (clean.length <= CHUNK_TARGET_CHARS) {
      chunks.push({
        pageNumber: page.pageNumber,
        content: clean,
        wordCount: countWords(clean),
      });
      if (chunks.length >= MAX_CHUNKS_PER_DOC) break;
      continue;
    }

    let start = 0;
    while (start < clean.length && chunks.length < MAX_CHUNKS_PER_DOC) {
      let end = Math.min(clean.length, start + CHUNK_TARGET_CHARS);
      if (end < clean.length) {
        // Prefer splitting on paragraph or sentence boundaries
        const windowText = clean.slice(start, end);
        const lastPara = windowText.lastIndexOf('\n\n');
        const lastNewline = windowText.lastIndexOf('\n');
        const lastSentence = Math.max(
          windowText.lastIndexOf('. '),
          windowText.lastIndexOf('। '),
          windowText.lastIndexOf('? '),
          windowText.lastIndexOf('! ')
        );
        const minSplit = Math.floor(CHUNK_TARGET_CHARS * 0.55);
        if (lastPara >= minSplit) {
          end = start + lastPara;
        } else if (lastSentence >= minSplit) {
          end = start + lastSentence + 1;
        } else if (lastNewline >= minSplit) {
          end = start + lastNewline;
        }
      }

      const slice = clean.slice(start, end).trim();
      if (slice.length > 0) {
        chunks.push({
          pageNumber: page.pageNumber,
          content: slice,
          wordCount: countWords(slice),
        });
      }

      if (end >= clean.length) break;
      const nextStart = Math.max(start + 120, end - CHUNK_OVERLAP_CHARS);
      start = nextStart;
    }

    if (chunks.length >= MAX_CHUNKS_PER_DOC) break;
  }

  return chunks;
}

export async function parseDocumentBuffer(input: {
  fileName: string;
  title?: string;
  buffer: Buffer;
}): Promise<ParsedDocumentOutput> {
  if (input.buffer.length === 0) {
    throw new Error('File is empty.');
  }
  if (input.buffer.length > MAX_DOC_BINARY_BYTES) {
    throw new Error('File exceeds the 15 MB limit.');
  }

  const fileName = sanitizeFileName(input.fileName);
  const fileType = inferDocFileType(fileName);
  if (!fileType) {
    throw new Error(
      `Unsupported file format (${path.extname(fileName) || 'unknown'}). Supported: PDF, DOCX, TXT, MD, CSV, JSON, and code files.`
    );
  }

  const ext = path.extname(fileName).toLowerCase();
  let pages: ParsedDocumentPage[] = [];

  if (fileType === 'pdf') {
    const extracted = await extractText(new Uint8Array(input.buffer), {
      mergePages: false,
    });
    const rawPages = Array.isArray(extracted.text) ? extracted.text : [String(extracted.text || '')];
    pages = rawPages.map((pageText, idx) => ({
      pageNumber: idx + 1,
      text: normalizeWhitespace(String(pageText || '')),
    }));
  } else if (fileType === 'docx') {
    const text = extractDocxTextSafe(input.buffer);
    // Estimate logical pages (~2200 chars per page) for readable citations
    pages = splitLongTextIntoLogicalPages(text, 2200);
  } else {
    const rawUtf8 = input.buffer.toString('utf8').slice(0, MAX_DOC_TEXT_CHARS);
    const cleaned =
      ext === '.html' || ext === '.htm' ? stripHtmlTags(rawUtf8) : normalizeWhitespace(rawUtf8);
    pages = splitLongTextIntoLogicalPages(cleaned, 2600);
  }

  const nonEmptyPages = pages.filter((p) => p.text.length > 0);
  if (nonEmptyPages.length === 0) {
    throw new Error(
      fileType === 'pdf'
        ? 'এই PDF ফাইল থেকে কোনো সিলেক্টেবল টেক্সট পাওয়া যায়নি (সম্ভবত এটি স্ক্যান করা ইমেজ PDF)।'
        : 'ফাইলটিতে ইনডেক্স করার মতো কোনো লেখা পাওয়া যায়নি।'
    );
  }

  const fullText = nonEmptyPages.map((p) => p.text).join('\n\n');
  const chunks = chunkDocumentPages(nonEmptyPages);
  if (chunks.length === 0) {
    throw new Error('Could not build searchable chunks from this document.');
  }

  const contentHash = crypto.createHash('sha256').update(fullText).digest('hex');
  const defaultTitle = path.basename(fileName, ext).replace(/[_-]+/g, ' ').trim() || fileName;
  const title = (input.title?.trim() || defaultTitle).slice(0, 140);
  const previewExcerpt = fullText.slice(0, 260).replace(/\s+/g, ' ').trim();

  return {
    title,
    fileName,
    fileType,
    pageCount: Math.max(1, pages.length),
    wordCount: countWords(fullText),
    contentHash,
    previewExcerpt,
    chunks,
  };
}

function splitLongTextIntoLogicalPages(text: string, charsPerPage: number): ParsedDocumentPage[] {
  const clean = normalizeWhitespace(text);
  if (!clean) return [];
  if (clean.length <= charsPerPage) {
    return [{ pageNumber: 1, text: clean }];
  }

  const pages: ParsedDocumentPage[] = [];
  let cursor = 0;
  let pageNumber = 1;
  while (cursor < clean.length) {
    let end = Math.min(clean.length, cursor + charsPerPage);
    if (end < clean.length) {
      const breakIdx = clean.lastIndexOf('\n\n', end);
      if (breakIdx > cursor + charsPerPage * 0.5) {
        end = breakIdx;
      }
    }
    const part = clean.slice(cursor, end).trim();
    if (part) {
      pages.push({ pageNumber, text: part });
      pageNumber += 1;
    }
    cursor = end;
  }
  return pages;
}
