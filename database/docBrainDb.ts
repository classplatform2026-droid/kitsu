import crypto from 'node:crypto';
import type {
  DocBrainAskMode,
  DocBrainChunk,
  DocBrainCitation,
  DocBrainDocument,
  DocBrainFileType,
  DocBrainQaRecord,
  DocBrainSourceType,
  DocBrainStats,
} from '../src/types/kitsu.ts';
import { getDb } from './db.ts';

interface RawDocumentRow {
  id: string;
  title: string;
  file_name: string;
  file_type: DocBrainFileType;
  source_type: DocBrainSourceType;
  source_path: string;
  file_size_bytes: number;
  page_count: number;
  chunk_count: number;
  word_count: number;
  content_hash: string;
  preview_excerpt: string;
  created_at: string;
  updated_at: string;
}

interface RawChunkJoinRow {
  id: string;
  document_id: string;
  document_title: string;
  file_name: string;
  chunk_index: number;
  page_number: number;
  content: string;
  word_count: number;
}

interface RawQaRow {
  id: string;
  question: string;
  mode: DocBrainAskMode;
  scope_doc_ids_json: string;
  answer: string;
  answer_source: 'ai' | 'extractive';
  citations_json: string;
  created_at: string;
}

function mapDocRow(row: RawDocumentRow): DocBrainDocument {
  return {
    id: row.id,
    title: row.title,
    fileName: row.file_name,
    fileType: row.file_type,
    sourceType: row.source_type,
    sourcePath: row.source_path,
    fileSizeBytes: Number(row.file_size_bytes || 0),
    pageCount: Number(row.page_count || 1),
    chunkCount: Number(row.chunk_count || 0),
    wordCount: Number(row.word_count || 0),
    contentHash: row.content_hash,
    previewExcerpt: row.preview_excerpt,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapChunkRow(row: RawChunkJoinRow): DocBrainChunk {
  return {
    id: row.id,
    documentId: row.document_id,
    documentTitle: row.document_title,
    fileName: row.file_name,
    chunkIndex: Number(row.chunk_index || 0),
    pageNumber: Number(row.page_number || 1),
    content: row.content,
    wordCount: Number(row.word_count || 0),
  };
}

function mapQaRow(row: RawQaRow): DocBrainQaRecord {
  let scopeDocumentIds: string[] = [];
  let citations: DocBrainCitation[] = [];
  try {
    const parsedScope = JSON.parse(row.scope_doc_ids_json || '[]');
    if (Array.isArray(parsedScope)) {
      scopeDocumentIds = parsedScope.filter((x): x is string => typeof x === 'string');
    }
  } catch {
    scopeDocumentIds = [];
  }
  try {
    const parsedCitations = JSON.parse(row.citations_json || '[]');
    if (Array.isArray(parsedCitations)) {
      citations = parsedCitations as DocBrainCitation[];
    }
  } catch {
    citations = [];
  }

  return {
    id: row.id,
    question: row.question,
    mode: row.mode,
    scopeDocumentIds,
    answer: row.answer,
    answerSource: row.answer_source,
    citations,
    createdAt: row.created_at,
  };
}

export function findDocBrainDocumentByHashDb(contentHash: string): DocBrainDocument | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM knowledge_documents WHERE content_hash = ? LIMIT 1')
    .get(contentHash) as RawDocumentRow | undefined;
  return row ? mapDocRow(row) : null;
}

export function createDocBrainDocumentDb(input: {
  title: string;
  fileName: string;
  fileType: DocBrainFileType;
  sourceType: DocBrainSourceType;
  sourcePath?: string;
  fileSizeBytes: number;
  pageCount: number;
  wordCount: number;
  contentHash: string;
  previewExcerpt: string;
  chunks: Array<{ pageNumber: number; content: string; wordCount: number }>;
}): DocBrainDocument {
  const db = getDb();
  const now = new Date().toISOString();
  const docId = `kdoc_${crypto.randomBytes(8).toString('hex')}`;

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO knowledge_documents (
        id, title, file_name, file_type, source_type, source_path,
        file_size_bytes, page_count, chunk_count, word_count,
        content_hash, preview_excerpt, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      docId,
      input.title,
      input.fileName,
      input.fileType,
      input.sourceType,
      input.sourcePath || '',
      input.fileSizeBytes,
      input.pageCount,
      input.chunks.length,
      input.wordCount,
      input.contentHash,
      input.previewExcerpt,
      now,
      now
    );

    const insertChunk = db.prepare(
      `INSERT INTO knowledge_chunks (
        id, document_id, chunk_index, page_number, content, word_count
      ) VALUES (?, ?, ?, ?, ?, ?)`
    );

    for (let idx = 0; idx < input.chunks.length; idx += 1) {
      const ch = input.chunks[idx];
      const chunkId = `kchk_${crypto.randomBytes(8).toString('hex')}`;
      insertChunk.run(chunkId, docId, idx, ch.pageNumber, ch.content, ch.wordCount);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getDocBrainDocumentDb(docId)!;
}

export function getDocBrainDocumentDb(docId: string): DocBrainDocument | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM knowledge_documents WHERE id = ?')
    .get(docId) as RawDocumentRow | undefined;
  return row ? mapDocRow(row) : null;
}

export function listDocBrainDocumentsDb(limit = 100): DocBrainDocument[] {
  const db = getDb();
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
  const rows = db
    .prepare('SELECT * FROM knowledge_documents ORDER BY created_at DESC LIMIT ?')
    .all(safeLimit) as unknown as RawDocumentRow[];
  return rows.map(mapDocRow);
}

export function deleteDocBrainDocumentDb(docId: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM knowledge_documents WHERE id = ?').run(docId);
  return Number(res.changes || 0) > 0;
}

export function getDocBrainStatsDb(): DocBrainStats {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT
        COUNT(*) AS total_documents,
        COALESCE(SUM(page_count), 0) AS total_pages,
        COALESCE(SUM(chunk_count), 0) AS total_chunks,
        COALESCE(SUM(word_count), 0) AS total_words,
        COALESCE(SUM(file_size_bytes), 0) AS total_size_bytes
      FROM knowledge_documents`
    )
    .get() as {
    total_documents: number;
    total_pages: number;
    total_chunks: number;
    total_words: number;
    total_size_bytes: number;
  };

  return {
    totalDocuments: Number(row?.total_documents || 0),
    totalPages: Number(row?.total_pages || 0),
    totalChunks: Number(row?.total_chunks || 0),
    totalWords: Number(row?.total_words || 0),
    totalSizeBytes: Number(row?.total_size_bytes || 0),
  };
}

export function listDocBrainChunksDb(options?: {
  documentIds?: string[];
  limit?: number;
}): DocBrainChunk[] {
  const db = getDb();
  const safeLimit = Math.min(4000, Math.max(1, Math.floor(options?.limit ?? 2500)));
  const docIds = (options?.documentIds || []).filter((id) => typeof id === 'string' && id.trim().length > 0);

  if (docIds.length > 0) {
    const placeholders = docIds.map(() => '?').join(', ');
    const rows = db
      .prepare(
        `SELECT
          c.id, c.document_id, d.title AS document_title, d.file_name,
          c.chunk_index, c.page_number, c.content, c.word_count
        FROM knowledge_chunks c
        INNER JOIN knowledge_documents d ON d.id = c.document_id
        WHERE c.document_id IN (${placeholders})
        ORDER BY d.created_at DESC, c.chunk_index ASC
        LIMIT ?`
      )
      .all(...docIds, safeLimit) as unknown as RawChunkJoinRow[];
    return rows.map(mapChunkRow);
  }

  const rows = db
    .prepare(
      `SELECT
        c.id, c.document_id, d.title AS document_title, d.file_name,
        c.chunk_index, c.page_number, c.content, c.word_count
      FROM knowledge_chunks c
      INNER JOIN knowledge_documents d ON d.id = c.document_id
      ORDER BY d.created_at DESC, c.chunk_index ASC
      LIMIT ?`
    )
    .all(safeLimit) as unknown as RawChunkJoinRow[];
  return rows.map(mapChunkRow);
}

export function createDocBrainQaRecordDb(input: {
  question: string;
  mode: DocBrainAskMode;
  scopeDocumentIds: string[];
  answer: string;
  answerSource: 'ai' | 'extractive';
  citations: DocBrainCitation[];
}): DocBrainQaRecord {
  const db = getDb();
  const id = `kqa_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO knowledge_qa_history (
      id, question, mode, scope_doc_ids_json, answer, answer_source, citations_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.question,
    input.mode,
    JSON.stringify(input.scopeDocumentIds),
    input.answer,
    input.answerSource,
    JSON.stringify(input.citations),
    now
  );

  return {
    id,
    question: input.question,
    mode: input.mode,
    scopeDocumentIds: input.scopeDocumentIds,
    answer: input.answer,
    answerSource: input.answerSource,
    citations: input.citations,
    createdAt: now,
  };
}

export function listDocBrainQaHistoryDb(limit = 30): DocBrainQaRecord[] {
  const db = getDb();
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
  const rows = db
    .prepare('SELECT * FROM knowledge_qa_history ORDER BY created_at DESC LIMIT ?')
    .all(safeLimit) as unknown as RawQaRow[];
  return rows.map(mapQaRow);
}

export function deleteDocBrainQaRecordDb(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM knowledge_qa_history WHERE id = ?').run(id);
  return Number(res.changes || 0) > 0;
}
