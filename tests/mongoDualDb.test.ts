import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getMongoStatus,
  MONGO_EXCLUDED_LOCAL_TABLES,
  MONGO_SYNC_TABLES,
  parseAndValidateMongoUri,
  pickNewerRecord,
  sanitizeMongoErrorMessage,
} from '../database/mongoDb.ts';

describe('MongoDB dual-database helper', () => {
  it('validates mongodb:// and mongodb+srv:// URIs and strips credentials from hostLabel', () => {
    const srv = parseAndValidateMongoUri(
      'mongodb+srv://kitsu_user:s3cr3tP%40ss@cluster0.example.mongodb.net/my_kitsu_db?retryWrites=true&w=majority'
    );
    assert.equal(srv.valid, true);
    assert.equal(srv.hostLabel, 'mongodb+srv://cluster0.example.mongodb.net');
    assert.equal(srv.embeddedDbName, 'my_kitsu_db');
    assert.equal(srv.hostLabel?.includes('s3cr3t'), false);
    assert.equal(srv.hostLabel?.includes('kitsu_user'), false);

    const local = parseAndValidateMongoUri('mongodb://127.0.0.1:27017/kitsu_local');
    assert.equal(local.valid, true);
    assert.equal(local.hostLabel, 'mongodb://127.0.0.1:27017');
    assert.equal(local.embeddedDbName, 'kitsu_local');

    const empty = parseAndValidateMongoUri('   ');
    assert.equal(empty.valid, false);
    assert.equal(empty.error, undefined);

    const badScheme = parseAndValidateMongoUri('postgres://user:pass@localhost:5432/db');
    assert.equal(badScheme.valid, false);
    assert.ok(badScheme.error);

    const missingHost = parseAndValidateMongoUri('mongodb://');
    assert.equal(missingHost.valid, false);
    assert.ok(missingHost.error);
  });

  it('redacts credentials from MongoDB error messages', () => {
    const msg = sanitizeMongoErrorMessage(
      new Error('Failed to connect to mongodb+srv://admin:topSecret123@cluster0.mongodb.net/test')
    );
    assert.equal(msg.includes('topSecret123'), false);
    assert.equal(msg.includes('admin:'), false);
    assert.equal(msg.includes('mongodb+srv://***:***@cluster0.mongodb.net/test'), true);
  });

  it('excludes credential and session tables from the MongoDB sync allowlist', () => {
    const syncedNames = new Set(MONGO_SYNC_TABLES.map((t) => t.table));
    for (const secretTable of [
      'ai_providers',
      'mcp_credentials',
      'mcp_oauth_states',
      'mcp_user_sessions',
    ]) {
      assert.equal(syncedNames.has(secretTable), false, `${secretTable} must remain local-only`);
      assert.equal(MONGO_EXCLUDED_LOCAL_TABLES.includes(secretTable), true);
    }
    assert.equal(syncedNames.has('conversations'), true);
    assert.equal(syncedNames.has('memories'), true);
    assert.equal(syncedNames.has('tasks'), true);
  });

  it('picks the newer record during two-way timestamp merge', () => {
    assert.equal(
      pickNewerRecord({ updated_at: '2026-12-20T10:00:00.000Z' }, undefined, 'updated_at'),
      'push'
    );
    assert.equal(
      pickNewerRecord(undefined, { updated_at: '2026-12-20T10:00:00.000Z' }, 'updated_at'),
      'pull'
    );
    assert.equal(pickNewerRecord(undefined, undefined, 'updated_at'), 'equal');
    assert.equal(
      pickNewerRecord(
        { updated_at: '2026-12-21T10:00:00.000Z' },
        { updated_at: '2026-12-20T10:00:00.000Z' },
        'updated_at'
      ),
      'push'
    );
    assert.equal(
      pickNewerRecord(
        { updated_at: '2026-12-19T10:00:00.000Z' },
        { updated_at: '2026-12-20T10:00:00.000Z' },
        'updated_at'
      ),
      'pull'
    );
    assert.equal(
      pickNewerRecord(
        { updated_at: '2026-12-20T10:00:00.000Z' },
        { updated_at: '2026-12-20T10:00:00.000Z' },
        'updated_at'
      ),
      'equal'
    );
  });

  it('reports unconfigured gracefully when MONGODB_URI is unset', async () => {
    const prevUri = process.env.MONGODB_URI;
    delete process.env.MONGODB_URI;
    try {
      const status = await getMongoStatus({ skipCounts: true });
      assert.equal(status.configured, false);
      assert.equal(status.connected, false);
      assert.equal(status.hostLabel, null);
      assert.equal(status.totalMongoDocs, null);
      assert.ok(status.collections.length === MONGO_SYNC_TABLES.length);
    } finally {
      if (prevUri !== undefined) {
        process.env.MONGODB_URI = prevUri;
      }
    }
  });
});
