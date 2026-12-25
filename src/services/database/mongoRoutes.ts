import type { Express } from 'express';
import {
  getMongoStatus,
  isMongoAutoSyncEnabled,
  MONGO_SYNC_TABLES,
  setMongoAutoSyncEnabled,
  syncLocalAndMongo,
  testMongoConnection,
  type MongoSyncDirection,
} from '../../../database/mongoDb.ts';

const ALLOWED_DIRECTIONS = new Set<MongoSyncDirection>(['push', 'pull', 'both']);
const ALLOWED_TABLES = new Set(MONGO_SYNC_TABLES.map((t) => t.table));

export function registerMongoRoutes(app: Express): void {
  app.get('/api/database/mongo/status', async (_req, res) => {
    try {
      const status = await getMongoStatus();
      res.json({ status });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to inspect MongoDB status.',
      });
    }
  });

  app.post('/api/database/mongo/test', async (_req, res) => {
    try {
      const result = await testMongoConnection();
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        latencyMs: null,
        message: err instanceof Error ? err.message : 'MongoDB connection test failed.',
      });
    }
  });

  app.post('/api/database/mongo/sync', async (req, res) => {
    const rawDirection = typeof req.body?.direction === 'string' ? req.body.direction : 'both';
    if (!ALLOWED_DIRECTIONS.has(rawDirection as MongoSyncDirection)) {
      res.status(400).json({ error: 'Invalid sync direction. Use push, pull, or both.' });
      return;
    }

    let tables: string[] | undefined;
    if (Array.isArray(req.body?.tables)) {
      const cleaned = req.body.tables.filter(
        (item: unknown): item is string => typeof item === 'string' && ALLOWED_TABLES.has(item)
      );
      if (cleaned.length === 0) {
        res.status(400).json({ error: 'No valid collections were specified.' });
        return;
      }
      tables = cleaned;
    }

    try {
      const result = await syncLocalAndMongo({
        direction: rawDirection as MongoSyncDirection,
        tables,
      });
      const status = await getMongoStatus();
      res.status(result.ok ? 200 : 400).json({ result, status });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'MongoDB sync failed.',
      });
    }
  });

  app.patch('/api/database/mongo/settings', async (req, res) => {
    if (typeof req.body?.autoSyncEnabled !== 'boolean') {
      res.status(400).json({ error: 'autoSyncEnabled boolean is required.' });
      return;
    }
    const enabled = setMongoAutoSyncEnabled(req.body.autoSyncEnabled);
    const status = await getMongoStatus({ skipCounts: true });
    res.json({ autoSyncEnabled: isMongoAutoSyncEnabled(), enabled, status });
  });
}
