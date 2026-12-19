import type { Express, Request, Response } from 'express';
import {
  askDocBrain,
  deleteDocBrainDocument,
  deleteDocBrainQaRecord,
  getDocBrainDocumentDetail,
  getDocBrainOverview,
  importDocumentsFromSafeFolder,
  ingestUploadedDocument,
} from './docBrainService.ts';

export function registerDocBrainRoutes(app: Express): void {
  // Overview: indexed documents, corpus stats, recent Q&A history, and safe local import folders
  app.get('/api/doc-brain/overview', (_req: Request, res: Response) => {
    try {
      const overview = getDocBrainOverview();
      res.json({ ok: true, ...overview });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to load Doc Brain overview.',
      });
    }
  });

  // Single document detail with its page-numbered chunks
  app.get('/api/doc-brain/documents/:id', (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    const detail = getDocBrainDocumentDetail(id);
    if (!detail) {
      res.status(404).json({ ok: false, error: 'Document not found.' });
      return;
    }
    res.json({ ok: true, ...detail });
  });

  // Upload a PDF/DOCX/TXT/MD/code file (base64) or raw pasted note
  app.post('/api/doc-brain/upload', async (req: Request, res: Response) => {
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName : 'document.txt';
    const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
    const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : undefined;
    const textContent = typeof req.body?.textContent === 'string' ? req.body.textContent : undefined;

    try {
      const result = await ingestUploadedDocument({
        fileName,
        title,
        base64Data,
        textContent,
        sourceType: textContent ? 'paste' : 'upload',
      });
      res.status(result.duplicate ? 200 : 201).json({
        ok: true,
        document: result.document,
        duplicate: result.duplicate,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to parse and index document.',
      });
    }
  });

  // Import supported documents directly from a verified safe local folder (Documents / Downloads / Desktop)
  app.post('/api/doc-brain/import-folder', async (req: Request, res: Response) => {
    const folder = typeof req.body?.folder === 'string' ? req.body.folder.trim() : '';
    if (!folder) {
      res.status(400).json({ ok: false, error: 'Folder path or alias is required.' });
      return;
    }

    try {
      const result = await importDocumentsFromSafeFolder(folder);
      res.json({ ok: true, result });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to import folder.',
      });
    }
  });

  // Ask a grounded question or run study/summary/action-item extraction over local documents
  app.post('/api/doc-brain/ask', async (req: Request, res: Response) => {
    const question = typeof req.body?.question === 'string' ? req.body.question : '';
    const documentIds = Array.isArray(req.body?.documentIds)
      ? req.body.documentIds.filter((x: unknown): x is string => typeof x === 'string')
      : [];
    const mode =
      req.body?.mode === 'summary' ||
      req.body?.mode === 'exam_questions' ||
      req.body?.mode === 'action_items'
        ? req.body.mode
        : 'qa';

    try {
      const record = await askDocBrain({ question, documentIds, mode });
      res.status(201).json({ ok: true, record });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to answer question.',
      });
    }
  });

  // Delete an indexed document (cascades chunks)
  app.delete('/api/doc-brain/documents/:id', (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    const deleted = deleteDocBrainDocument(id);
    if (!deleted) {
      res.status(404).json({ ok: false, error: 'Document not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Delete a Q&A history record
  app.delete('/api/doc-brain/history/:id', (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    const deleted = deleteDocBrainQaRecord(id);
    if (!deleted) {
      res.status(404).json({ ok: false, error: 'Q&A record not found.' });
      return;
    }
    res.json({ ok: true });
  });
}
