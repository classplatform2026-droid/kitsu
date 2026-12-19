import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import zlib from 'node:zlib';
import {
  askDocBrain,
  deleteDocBrainDocument,
  deleteDocBrainQaRecord,
  getDocBrainDocumentDetail,
  getDocBrainOverview,
  importDocumentsFromSafeFolder,
  ingestUploadedDocument,
  retrieveRelevantChunks,
} from '../src/services/docBrain/docBrainService.ts';
import { parseDocumentBuffer } from '../src/services/docBrain/docParser.ts';

const createdDocIds: string[] = [];
const createdQaIds: string[] = [];

after(() => {
  for (const qaId of createdQaIds) {
    try {
      deleteDocBrainQaRecord(qaId);
    } catch {
      // ignore cleanup
    }
  }
  for (const docId of createdDocIds) {
    try {
      deleteDocBrainDocument(docId);
    } catch {
      // ignore cleanup
    }
  }
});

/**
 * Builds a minimal valid 2-page PDF binary in memory for testing real unpdf parsing.
 */
function buildMinimalTwoPagePdf(page1Text: string, page2Text: string): Buffer {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const stream1 = `BT /F1 12 Tf 72 720 Td (${esc(page1Text)}) Tj ET`;
  const stream2 = `BT /F1 12 Tf 72 720 Td (${esc(page2Text)}) Tj ET`;

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `6 0 obj\n<< /Length ${Buffer.byteLength(stream1, 'utf8')} >>\nstream\n${stream1}\nendstream\nendobj\n`,
    `7 0 obj\n<< /Length ${Buffer.byteLength(stream2, 'utf8')} >>\nstream\n${stream2}\nendstream\nendobj\n`,
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += obj;
  }

  const xrefOffset = Buffer.byteLength(body, 'utf8');
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'utf8');
}

/**
 * Builds a minimal valid DOCX (ZIP archive with word/document.xml) using pure Node zlib.
 */
function buildMinimalDocx(paragraphs: string[]): Buffer {
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>` +
    paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('') +
    `</w:body></w:document>`;

  const fileName = Buffer.from('word/document.xml', 'utf8');
  const uncompressed = Buffer.from(xml, 'utf8');
  const compressed = zlib.deflateRawSync(uncompressed);

  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0); // local file header sig
  localHeader.writeUInt16LE(20, 4); // version
  localHeader.writeUInt16LE(0, 6); // flags
  localHeader.writeUInt16LE(8, 8); // deflate
  localHeader.writeUInt16LE(0, 10); // time
  localHeader.writeUInt16LE(0, 12); // date
  localHeader.writeUInt32LE(0, 14); // crc32 (unused by inflateRawSync)
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(uncompressed.length, 22);
  localHeader.writeUInt16LE(fileName.length, 26);
  localHeader.writeUInt16LE(0, 28);

  const cdOffset = localHeader.length + fileName.length + compressed.length;
  const centralHeader = Buffer.alloc(46);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(0, 8);
  centralHeader.writeUInt16LE(8, 10);
  centralHeader.writeUInt16LE(0, 12);
  centralHeader.writeUInt16LE(0, 14);
  centralHeader.writeUInt32LE(0, 16);
  centralHeader.writeUInt32LE(compressed.length, 20);
  centralHeader.writeUInt32LE(uncompressed.length, 24);
  centralHeader.writeUInt16LE(fileName.length, 28);
  centralHeader.writeUInt16LE(0, 30);
  centralHeader.writeUInt16LE(0, 32);
  centralHeader.writeUInt16LE(0, 34);
  centralHeader.writeUInt16LE(0, 36);
  centralHeader.writeUInt32LE(0, 38);
  centralHeader.writeUInt32LE(0, 42); // local header offset = 0

  const cdSize = centralHeader.length + fileName.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([localHeader, fileName, compressed, centralHeader, fileName, eocd]);
}

describe('Local Document & PDF Brain (Personal Knowledge Q&A)', () => {
  it('parses real multi-page PDF binary preserving page numbers and rejects unsupported binaries', async () => {
    const pdfBuf = buildMinimalTwoPagePdf(
      'Chapter 4 Kinematics Formula: v = u + at and s = ut + 0.5at^2',
      'Chapter 5 Thermodynamics: First Law states deltaU = Q - W'
    );

    const parsed = await parseDocumentBuffer({
      fileName: 'Physics_Notes.pdf',
      buffer: pdfBuf,
    });

    assert.equal(parsed.fileType, 'pdf');
    assert.equal(parsed.pageCount, 2);
    assert.equal(parsed.chunks.length, 2);
    assert.equal(parsed.chunks[0].pageNumber, 1);
    assert.ok(parsed.chunks[0].content.includes('Kinematics Formula'));
    assert.equal(parsed.chunks[1].pageNumber, 2);
    assert.ok(parsed.chunks[1].content.includes('Thermodynamics'));

    await assert.rejects(
      () =>
        parseDocumentBuffer({
          fileName: 'malware.exe',
          buffer: Buffer.from('MZfake'),
        }),
      /Unsupported file format/
    );
  });

  it('extracts clean text from DOCX archive safely', async () => {
    const docxBuf = buildMinimalDocx([
      'Resume Project: Kitsu AI Desktop Companion',
      'Stack: React 19, TypeScript, Express, Electron, SQLite',
    ]);
    const parsed = await parseDocumentBuffer({
      fileName: 'My_Resume.docx',
      buffer: docxBuf,
    });

    assert.equal(parsed.fileType, 'docx');
    assert.ok(parsed.chunks[0].content.includes('Kitsu AI Desktop Companion'));
    assert.ok(parsed.chunks[0].content.includes('Electron, SQLite'));
  });

  it('indexes documents into SQLite, deduplicates identical uploads, retrieves bilingual hits, and answers with page citations', async () => {
    const pdfBuf = buildMinimalTwoPagePdf(
      'Quantum Mechanics Lecture 1: Planck constant h equals 6.626e-34 Joule seconds.',
      'Quantum Mechanics Lecture 2: Schrodinger wave equation describes quantum state evolution.'
    );

    const first = await ingestUploadedDocument({
      fileName: 'Quantum_Lecture.pdf',
      base64Data: pdfBuf.toString('base64'),
    });
    createdDocIds.push(first.document.id);
    assert.equal(first.duplicate, false);
    assert.equal(first.document.pageCount, 2);

    // Duplicate check
    const second = await ingestUploadedDocument({
      fileName: 'Quantum_Lecture_Copy.pdf',
      base64Data: pdfBuf.toString('base64'),
    });
    assert.equal(second.duplicate, true);
    assert.equal(second.document.id, first.document.id);

    // Bengali note ingestion
    const bnNote = await ingestUploadedDocument({
      fileName: 'physics_bn.md',
      title: 'পদার্থবিজ্ঞান ক্লাস নোট',
      textContent: 'নিউটনের দ্বিতীয় সূত্র হলো F = ma এবং ভরবেগের সংরক্ষণ সূত্র সব বদ্ধ সিস্টেমে প্রযোজ্য।',
    });
    createdDocIds.push(bnNote.document.id);
    assert.equal(bnNote.duplicate, false);

    // Retrieval accuracy check for page 2
    const hits = retrieveRelevantChunks({
      question: 'Schrodinger wave equation on page 2',
      documentIds: [first.document.id],
      topK: 3,
    });
    assert.ok(hits.length >= 1);
    assert.equal(hits[0].chunk.pageNumber, 2);

    // Grounded Q&A check (Bengali query)
    const qa = await askDocBrain({
      question: 'নিউটনের দ্বিতীয় সূত্র কী?',
      documentIds: [bnNote.document.id],
      mode: 'qa',
    });
    createdQaIds.push(qa.id);

    assert.ok(qa.answer.length > 10);
    assert.ok(qa.citations.length >= 1);
    assert.equal(qa.citations[0].documentId, bnNote.document.id);
    assert.equal(qa.citations[0].pageNumber, 1);

    // Verify document detail & overview
    const detail = getDocBrainDocumentDetail(first.document.id);
    assert.ok(detail);
    assert.equal(detail.chunks.length, 2);

    const overview = getDocBrainOverview();
    assert.ok(overview.documents.some((d) => d.id === first.document.id));
    assert.ok(overview.history.some((h) => h.id === qa.id));
  });

  it('blocks unsafe folder traversal outside allowed user directories', async () => {
    await assert.rejects(
      () => importDocumentsFromSafeFolder('/etc'),
      /নিরাপত্তার কারণে শুধুমাত্র অনুমোদিত/
    );
    await assert.rejects(
      () => importDocumentsFromSafeFolder('../../../etc'),
      /নিরাপত্তার কারণে শুধুমাত্র অনুমোদিত/
    );
  });
});
