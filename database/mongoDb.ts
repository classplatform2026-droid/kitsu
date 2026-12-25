import { MongoClient, type Db, type Document } from 'mongodb';
import { addLog, getDb } from './db.ts';

export type MongoSyncDirection = 'push' | 'pull' | 'both';

export interface MongoSyncTableSpec {
  table: string;
  collection: string;
  label: string;
  pk: string;
  timestampCol: string;
  indexFields?: string[];
}

/**
 * Strict allowlist of SQLite tables eligible for MongoDB dual-database mirroring.
 * Credential/token/session tables (ai_providers, mcp_credentials, mcp_oauth_states,
 * mcp_user_sessions) are intentionally excluded so secrets remain strictly local.
 */
export const MONGO_SYNC_TABLES: readonly MongoSyncTableSpec[] = [
  { table: 'conversations', collection: 'conversations', label: 'Conversations', pk: 'id', timestampCol: 'updated_at', indexFields: ['updated_at'] },
  { table: 'messages', collection: 'messages', label: 'Messages', pk: 'id', timestampCol: 'created_at', indexFields: ['conversation_id', 'created_at'] },
  { table: 'memories', collection: 'memories', label: 'Memories', pk: 'id', timestampCol: 'updated_at', indexFields: ['topic', 'updated_at'] },
  { table: 'memory_links', collection: 'memory_links', label: 'Memory Links', pk: 'id', timestampCol: 'created_at', indexFields: ['source_memory_id', 'target_memory_id'] },
  { table: 'memory_events', collection: 'memory_events', label: 'Memory Events', pk: 'id', timestampCol: 'created_at', indexFields: ['event_date'] },
  { table: 'memory_summaries', collection: 'memory_summaries', label: 'Memory Summaries', pk: 'id', timestampCol: 'updated_at', indexFields: ['level', 'updated_at'] },
  { table: 'memory_topics', collection: 'memory_topics', label: 'Memory Topics', pk: 'id', timestampCol: 'updated_at', indexFields: ['slug'] },
  { table: 'memory_permissions', collection: 'memory_permissions', label: 'Memory Privacy', pk: 'scope', timestampCol: 'updated_at' },
  { table: 'settings', collection: 'settings', label: 'App Settings', pk: 'key', timestampCol: 'updated_at' },
  { table: 'character_preferences', collection: 'character_preferences', label: 'Character Look & Motion', pk: 'id', timestampCol: 'updated_at' },
  { table: 'tasks', collection: 'tasks', label: 'Tasks & To-Dos', pk: 'id', timestampCol: 'updated_at', indexFields: ['done', 'due_at'] },
  { table: 'sticky_notes', collection: 'sticky_notes', label: 'Sticky Notes', pk: 'id', timestampCol: 'updated_at', indexFields: ['pinned', 'updated_at'] },
  { table: 'scheduled_automations', collection: 'scheduled_automations', label: 'Schedules', pk: 'id', timestampCol: 'updated_at', indexFields: ['enabled', 'next_run_at'] },
  { table: 'schedule_runs', collection: 'schedule_runs', label: 'Schedule History', pk: 'id', timestampCol: 'executed_at', indexFields: ['schedule_id', 'executed_at'] },
  { table: 'vault_items', collection: 'vault_items', label: 'Photo Vault Index', pk: 'id', timestampCol: 'updated_at', indexFields: ['category', 'captured_at'] },
  { table: 'token_usage', collection: 'token_usage', label: 'Token Usage', pk: 'id', timestampCol: 'created_at', indexFields: ['provider_id', 'created_at'] },
  { table: 'pc_control_actions', collection: 'pc_control_actions', label: 'PC Action Logs', pk: 'id', timestampCol: 'created_at', indexFields: ['status', 'created_at'] },
  { table: 'agent_runs', collection: 'agent_runs', label: 'Agent Runs', pk: 'id', timestampCol: 'updated_at', indexFields: ['created_at'] },
  { table: 'agent_steps', collection: 'agent_steps', label: 'Agent Steps', pk: 'id', timestampCol: 'started_at', indexFields: ['run_id', 'step_index'] },
  { table: 'knowledge_documents', collection: 'knowledge_documents', label: 'Doc Brain Documents', pk: 'id', timestampCol: 'updated_at', indexFields: ['content_hash'] },
  { table: 'knowledge_qa_history', collection: 'knowledge_qa_history', label: 'Doc Brain Q&A', pk: 'id', timestampCol: 'created_at', indexFields: ['created_at'] },
] as const;

export const MONGO_EXCLUDED_LOCAL_TABLES: readonly string[] = [
  'ai_providers',
  'mcp_credentials',
  'mcp_oauth_states',
  'mcp_user_sessions',
];

const SYNC_TABLE_MAP = new Map<string, MongoSyncTableSpec>(
  MONGO_SYNC_TABLES.map((spec) => [spec.table, spec])
);

const AUTO_SYNC_SETTING_KEY = 'mongo_auto_sync_enabled';
const LAST_SYNC_SETTING_KEY = 'mongo_last_synced_at';
const LAST_DIR_SETTING_KEY = 'mongo_last_sync_direction';
const DEFAULT_DB_NAME = 'kitsu_assistant';

export interface MongoCollectionStatus {
  table: string;
  collection: string;
  label: string;
  pk: string;
  localCount: number;
  mongoCount: number | null;
}

export interface MongoDatabaseStatus {
  configured: boolean;
  connected: boolean;
  hostLabel: string | null;
  dbName: string;
  autoSyncEnabled: boolean;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  lastDirection: MongoSyncDirection | null;
  lastError: string | null;
  latencyMs: number | null;
  excludedLocalOnlyTables: string[];
  totalLocalDocs: number;
  totalMongoDocs: number | null;
  collections: MongoCollectionStatus[];
}

export interface MongoSyncTableResult {
  table: string;
  pushed: number;
  pulled: number;
  skipped: number;
  error?: string;
}

export interface MongoSyncResult {
  ok: boolean;
  direction: MongoSyncDirection;
  pushedTotal: number;
  pulledTotal: number;
  durationMs: number;
  syncedAt: string;
  tables: MongoSyncTableResult[];
  error?: string;
}

let mongoClient: MongoClient | null = null;
let mongoDb: Db | null = null;
let mongoConnected = false;
let activeUriSignature = '';
let lastError: string | null = null;
let lastLatencyMs: number | null = null;
let isSyncing = false;
let connectPromise: Promise<Db | null> | null = null;
let autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
let indexesEnsured = false;

export function parseAndValidateMongoUri(rawUri: string | undefined): {
  valid: boolean;
  uri: string;
  hostLabel: string | null;
  embeddedDbName: string | null;
  error?: string;
} {
  const trimmed = (rawUri || '').trim();
  if (!trimmed) {
    return { valid: false, uri: '', hostLabel: null, embeddedDbName: null };
  }
  if (!trimmed.startsWith('mongodb://') && !trimmed.startsWith('mongodb+srv://')) {
    return {
      valid: false,
      uri: '',
      hostLabel: null,
      embeddedDbName: null,
      error: 'MONGODB_URI must start with mongodb:// or mongodb+srv://',
    };
  }
  try {
    // URL parser works smoothly for mongodb:// and mongodb+srv://; strip credentials for display
    const schemeSep = trimmed.indexOf('://');
    const rest = trimmed.slice(schemeSep + 3);
    const queryIdx = rest.indexOf('?');
    const withoutQuery = queryIdx >= 0 ? rest.slice(0, queryIdx) : rest;
    const atIdx = withoutQuery.lastIndexOf('@');
    const hostAndPath = atIdx >= 0 ? withoutQuery.slice(atIdx + 1) : withoutQuery;
    const slashIdx = hostAndPath.indexOf('/');
    const hostPart = (slashIdx >= 0 ? hostAndPath.slice(0, slashIdx) : hostAndPath).trim();
    const dbPart = slashIdx >= 0 ? hostAndPath.slice(slashIdx + 1).trim() : '';

    if (!hostPart) {
      return {
        valid: false,
        uri: '',
        hostLabel: null,
        embeddedDbName: null,
        error: 'MONGODB_URI is missing a host address.',
      };
    }

    const sanitizedHost = hostPart
      .split(',')
      .map((h) => h.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(', ');

    const safeDbName = dbPart && /^[a-zA-Z0-9_-]{1,64}$/.test(dbPart) ? dbPart : null;
    const scheme = trimmed.slice(0, schemeSep);
    return {
      valid: true,
      uri: trimmed,
      hostLabel: `${scheme}://${sanitizedHost}`,
      embeddedDbName: safeDbName,
    };
  } catch {
    return {
      valid: false,
      uri: '',
      hostLabel: null,
      embeddedDbName: null,
      error: 'Invalid MONGODB_URI format.',
    };
  }
}

export function sanitizeMongoErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'MongoDB error');
  // Redact any embedded credentials in connection strings if echoed by drivers
  return raw
    .replace(/mongodb(\+srv)?:\/\/[^/\s@]+@/gi, 'mongodb$1://***:***@')
    .slice(0, 280);
}

function resolveMongoConfig(): {
  configured: boolean;
  uri: string;
  hostLabel: string | null;
  dbName: string;
  validationError?: string;
} {
  const parsed = parseAndValidateMongoUri(process.env.MONGODB_URI);
  const envDbName = (process.env.MONGODB_DB_NAME || '').trim();
  const safeEnvDb = envDbName && /^[a-zA-Z0-9_-]{1,64}$/.test(envDbName) ? envDbName : null;
  const dbName = safeEnvDb || parsed.embeddedDbName || DEFAULT_DB_NAME;

  if (!parsed.valid) {
    return {
      configured: false,
      uri: '',
      hostLabel: null,
      dbName,
      validationError: parsed.error,
    };
  }
  return {
    configured: true,
    uri: parsed.uri,
    hostLabel: parsed.hostLabel,
    dbName,
  };
}

function readLocalSettingValue(key: string): string | null {
  try {
    const db = getDb();
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      | { value?: string }
      | undefined;
    return typeof row?.value === 'string' ? row.value : null;
  } catch {
    return null;
  }
}

function writeLocalSettingValue(key: string, value: string): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, value, now);
}

export function isMongoAutoSyncEnabled(): boolean {
  const val = readLocalSettingValue(AUTO_SYNC_SETTING_KEY);
  // Default to enabled when MongoDB is configured so dual-DB works out of the box
  return val === null ? true : val === 'true';
}

export function setMongoAutoSyncEnabled(enabled: boolean): boolean {
  writeLocalSettingValue(AUTO_SYNC_SETTING_KEY, enabled ? 'true' : 'false');
  if (!enabled && autoSyncTimer) {
    clearTimeout(autoSyncTimer);
    autoSyncTimer = null;
  }
  return enabled;
}

export function isMongoConfigured(): boolean {
  return resolveMongoConfig().configured;
}

export function isMongoConnected(): boolean {
  return mongoConnected && mongoDb !== null;
}

function getSqliteTableColumns(tableName: string): string[] {
  const db = getDb();
  if (!SYNC_TABLE_MAP.has(tableName)) return [];
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name?: string }>;
  return rows.map((r) => String(r.name || '')).filter(Boolean);
}

function tableExistsInSqlite(tableName: string): boolean {
  const db = getDb();
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { name?: string } | undefined;
  return Boolean(row?.name);
}

function getSqliteRowCount(tableName: string): number {
  if (!SYNC_TABLE_MAP.has(tableName) || !tableExistsInSqlite(tableName)) return 0;
  try {
    const db = getDb();
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${tableName}`).get() as { cnt?: number };
    return Number(row?.cnt || 0);
  } catch {
    return 0;
  }
}

async function ensureIndexes(db: Db): Promise<void> {
  if (indexesEnsured) return;
  for (const spec of MONGO_SYNC_TABLES) {
    if (!spec.indexFields || spec.indexFields.length === 0) continue;
    try {
      const col = db.collection(spec.collection);
      const specObj: Record<string, 1 | -1> = {};
      for (const field of spec.indexFields) {
        specObj[field] = field.endsWith('_at') || field === 'event_date' ? -1 : 1;
      }
      await col.createIndex(specObj);
    } catch {
      // Non-fatal index error on restricted MongoDB tiers
    }
  }
  indexesEnsured = true;
}

export async function getMongoDb(forceReconnect = false): Promise<Db | null> {
  const cfg = resolveMongoConfig();
  if (!cfg.configured) {
    if (cfg.validationError) {
      lastError = cfg.validationError;
    } else {
      lastError = null;
    }
    return null;
  }

  const signature = `${cfg.uri}::${cfg.dbName}`;
  if (!forceReconnect && mongoDb && mongoConnected && activeUriSignature === signature) {
    return mongoDb;
  }

  if (connectPromise && !forceReconnect) {
    return connectPromise;
  }

  connectPromise = (async () => {
    const started = Date.now();
    try {
      if (mongoClient) {
        await mongoClient.close().catch(() => {});
        mongoClient = null;
        mongoDb = null;
        mongoConnected = false;
        indexesEnsured = false;
      }

      const client = new MongoClient(cfg.uri, {
        maxPoolSize: 10,
        minPoolSize: 0,
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 5000,
        socketTimeoutMS: 15000,
        appName: 'kitsu-assistant',
      });
      await client.connect();
      const db = client.db(cfg.dbName);
      await db.command({ ping: 1 });

      mongoClient = client;
      mongoDb = db;
      mongoConnected = true;
      activeUriSignature = signature;
      lastLatencyMs = Date.now() - started;
      lastError = null;

      void ensureIndexes(db);
      return db;
    } catch (err) {
      mongoConnected = false;
      mongoDb = null;
      lastLatencyMs = Date.now() - started;
      lastError = sanitizeMongoErrorMessage(err);
      return null;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

export async function initMongoConnection(): Promise<boolean> {
  const cfg = resolveMongoConfig();
  if (!cfg.configured) return false;
  const db = await getMongoDb();
  if (db) {
    addLog('info', 'database', `Connected to MongoDB (${cfg.hostLabel}/${cfg.dbName})`);
    return true;
  }
  if (lastError) {
    addLog('warn', 'database', `MongoDB unavailable; continuing with local SQLite (${lastError})`);
  }
  return false;
}

export async function closeMongo(): Promise<void> {
  if (autoSyncTimer) {
    clearTimeout(autoSyncTimer);
    autoSyncTimer = null;
  }
  if (mongoClient) {
    try {
      await mongoClient.close();
    } catch {
      // ignore close errors during shutdown
    }
    mongoClient = null;
    mongoDb = null;
    mongoConnected = false;
    activeUriSignature = '';
    indexesEnsured = false;
  }
}

export function resolveTimestampMs(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/**
 * Pure helper used by two-way sync (and unit tests) to choose winning record.
 */
export function pickNewerRecord<T extends Record<string, unknown>>(
  localRow: T | undefined,
  remoteRow: T | undefined,
  timestampCol: string
): 'push' | 'pull' | 'equal' {
  if (localRow && !remoteRow) return 'push';
  if (!localRow && remoteRow) return 'pull';
  if (!localRow && !remoteRow) return 'equal';

  const localTs = resolveTimestampMs(localRow?.[timestampCol]);
  const remoteTs = resolveTimestampMs(remoteRow?.[timestampCol]);
  if (localTs > remoteTs) return 'push';
  if (remoteTs > localTs) return 'pull';
  return 'equal';
}

function toMongoDoc(row: Record<string, unknown>, pk: string): Document {
  const doc: Document = { ...row };
  const rawId = row[pk];
  doc._id = String(rawId ?? '');
  doc._kitsuSyncedAt = new Date().toISOString();
  return doc;
}

function sanitizePulledRow(
  doc: Document,
  allowedCols: string[]
): Record<string, string | number | bigint | Uint8Array | null> {
  const row: Record<string, string | number | bigint | Uint8Array | null> = {};
  for (const col of allowedCols) {
    const val = doc[col];
    if (val === undefined || val === null) {
      row[col] = null;
    } else if (typeof val === 'string' || typeof val === 'number' || typeof val === 'bigint') {
      row[col] = val;
    } else if (typeof val === 'boolean') {
      row[col] = val ? 1 : 0;
    } else if (val instanceof Date) {
      row[col] = val.toISOString();
    } else {
      row[col] = JSON.stringify(val);
    }
  }
  return row;
}

function rebuildSearchFtsForPulledTables(pulledTables: Set<string>): void {
  const db = getDb();
  if (pulledTables.has('memories') && tableExistsInSqlite('memories_fts')) {
    try {
      db.exec(`
        DELETE FROM memories_fts;
        INSERT INTO memories_fts (memory_id, title, content, tags, topic)
        SELECT id, title, content, COALESCE(tags, ''), COALESCE(topic, 'general')
        FROM memories
        WHERE is_archived = 0;
      `);
    } catch {
      // non-fatal FTS rebuild error
    }
  }
  if (pulledTables.has('vault_items') && tableExistsInSqlite('vault_items_fts')) {
    try {
      db.exec(`
        DELETE FROM vault_items_fts;
        INSERT INTO vault_items_fts (
          vault_id, title, summary, extracted_text, tags_text, merchant_or_entity, file_name, category
        )
        SELECT
          id, title, COALESCE(summary, ''), COALESCE(extracted_text, ''),
          COALESCE(tags_json, '[]'), COALESCE(merchant_or_entity, ''), file_name, category
        FROM vault_items;
      `);
    } catch {
      // non-fatal FTS rebuild error
    }
  }
}

export async function syncLocalAndMongo(options: {
  direction: MongoSyncDirection;
  tables?: string[];
  silent?: boolean;
}): Promise<MongoSyncResult> {
  const started = Date.now();
  const direction = options.direction;
  if (isSyncing) {
    return {
      ok: false,
      direction,
      pushedTotal: 0,
      pulledTotal: 0,
      durationMs: 0,
      syncedAt: new Date().toISOString(),
      tables: [],
      error: 'A MongoDB sync operation is already in progress.',
    };
  }

  const mongo = await getMongoDb();
  if (!mongo) {
    return {
      ok: false,
      direction,
      pushedTotal: 0,
      pulledTotal: 0,
      durationMs: Date.now() - started,
      syncedAt: new Date().toISOString(),
      tables: [],
      error: lastError || 'MONGODB_URI is not configured on the server.',
    };
  }

  const requestedSpecs =
    Array.isArray(options.tables) && options.tables.length > 0
      ? options.tables
          .map((t) => SYNC_TABLE_MAP.get(t))
          .filter((s): s is MongoSyncTableSpec => Boolean(s))
      : [...MONGO_SYNC_TABLES];

  if (requestedSpecs.length === 0) {
    return {
      ok: false,
      direction,
      pushedTotal: 0,
      pulledTotal: 0,
      durationMs: Date.now() - started,
      syncedAt: new Date().toISOString(),
      tables: [],
      error: 'No valid tables selected for MongoDB sync.',
    };
  }

  isSyncing = true;
  const sqlite = getDb();
  const tableResults: MongoSyncTableResult[] = [];
  const pulledAnyTables = new Set<string>();
  let pushedTotal = 0;
  let pulledTotal = 0;

  try {
    for (const spec of requestedSpecs) {
      if (!tableExistsInSqlite(spec.table)) {
        tableResults.push({ table: spec.table, pushed: 0, pulled: 0, skipped: 0 });
        continue;
      }

      const cols = getSqliteTableColumns(spec.table);
      if (cols.length === 0 || !cols.includes(spec.pk)) {
        tableResults.push({ table: spec.table, pushed: 0, pulled: 0, skipped: 0 });
        continue;
      }

      const col = mongo.collection(spec.collection);
      let pushed = 0;
      let pulled = 0;
      let skipped = 0;

      try {
        // Avoid syncing ephemeral MongoDB metadata keys back and forth in settings
        const isSettingsTable = spec.table === 'settings';
        const filterLocalRow = (r: Record<string, unknown>) =>
          !(isSettingsTable && (r.key === LAST_SYNC_SETTING_KEY || r.key === LAST_DIR_SETTING_KEY));

        const localRows = (
          sqlite.prepare(`SELECT * FROM ${spec.table}`).all() as Array<Record<string, unknown>>
        ).filter(filterLocalRow);

        const remoteDocs =
          direction === 'push'
            ? []
            : (await col.find({}).toArray()).filter((d) =>
                isSettingsTable ? d.key !== LAST_SYNC_SETTING_KEY && d.key !== LAST_DIR_SETTING_KEY : true
              );

        const toPush: Document[] = [];
        const toPull: Array<Record<string, string | number | bigint | Uint8Array | null>> = [];

        if (direction === 'push') {
          for (const lr of localRows) {
            toPush.push(toMongoDoc(lr, spec.pk));
          }
        } else if (direction === 'pull') {
          for (const rd of remoteDocs) {
            if (rd[spec.pk] === undefined || rd[spec.pk] === null) {
              skipped += 1;
              continue;
            }
            toPull.push(sanitizePulledRow(rd, cols));
          }
        } else {
          // Two-way timestamp merge
          const localMap = new Map<string, Record<string, unknown>>();
          for (const lr of localRows) {
            localMap.set(String(lr[spec.pk]), lr);
          }
          const remoteMap = new Map<string, Document>();
          for (const rd of remoteDocs) {
            const key = rd[spec.pk] !== undefined && rd[spec.pk] !== null ? String(rd[spec.pk]) : String(rd._id || '');
            if (!key) continue;
            remoteMap.set(key, rd);
          }

          const allIds = new Set([...localMap.keys(), ...remoteMap.keys()]);
          for (const id of allIds) {
            const lr = localMap.get(id);
            const rr = remoteMap.get(id);
            const winner = pickNewerRecord(lr, rr, spec.timestampCol);
            if (winner === 'push' && lr) {
              toPush.push(toMongoDoc(lr, spec.pk));
            } else if (winner === 'pull' && rr) {
              toPull.push(sanitizePulledRow(rr, cols));
            } else {
              skipped += 1;
            }
          }
        }

        if (toPush.length > 0) {
          const ops = toPush.map((doc) => ({
            replaceOne: {
              filter: { _id: doc._id },
              replacement: doc,
              upsert: true,
            },
          }));
          const chunkSize = 500;
          for (let i = 0; i < ops.length; i += chunkSize) {
            await col.bulkWrite(ops.slice(i, i + chunkSize), { ordered: false });
          }
          pushed = toPush.length;
        }

        if (toPull.length > 0) {
          const colList = cols.join(', ');
          const placeholders = cols.map(() => '?').join(', ');
          const updateSet = cols
            .filter((c) => c !== spec.pk)
            .map((c) => `${c} = excluded.${c}`)
            .join(', ');
          const upsertSql = updateSet
            ? `INSERT INTO ${spec.table} (${colList}) VALUES (${placeholders}) ON CONFLICT(${spec.pk}) DO UPDATE SET ${updateSet}`
            : `INSERT OR IGNORE INTO ${spec.table} (${colList}) VALUES (${placeholders})`;

          const stmt = sqlite.prepare(upsertSql);
          sqlite.exec('PRAGMA foreign_keys = OFF;');
          sqlite.exec('BEGIN');
          try {
            for (const row of toPull) {
              stmt.run(...cols.map((c) => row[c]));
            }
            sqlite.exec('COMMIT');
            pulled = toPull.length;
            pulledAnyTables.add(spec.table);
          } catch (sqlErr) {
            sqlite.exec('ROLLBACK');
            throw sqlErr;
          } finally {
            sqlite.exec('PRAGMA foreign_keys = ON;');
          }
        }

        pushedTotal += pushed;
        pulledTotal += pulled;
        tableResults.push({ table: spec.table, pushed, pulled, skipped });
      } catch (tableErr) {
        tableResults.push({
          table: spec.table,
          pushed,
          pulled,
          skipped,
          error: sanitizeMongoErrorMessage(tableErr),
        });
      }
    }

    if (pulledAnyTables.size > 0) {
      rebuildSearchFtsForPulledTables(pulledAnyTables);
    }

    const syncedAt = new Date().toISOString();
    writeLocalSettingValue(LAST_SYNC_SETTING_KEY, syncedAt);
    writeLocalSettingValue(LAST_DIR_SETTING_KEY, direction);

    const hasTableError = tableResults.some((t) => Boolean(t.error));
    if (!hasTableError) {
      lastError = null;
    }

    const durationMs = Date.now() - started;
    if (!options.silent) {
      addLog(
        hasTableError ? 'warn' : 'info',
        'database',
        `MongoDB sync (${direction}) completed in ${durationMs}ms — pushed ${pushedTotal}, pulled ${pulledTotal}`
      );
    }

    return {
      ok: !hasTableError,
      direction,
      pushedTotal,
      pulledTotal,
      durationMs,
      syncedAt,
      tables: tableResults,
      ...(hasTableError ? { error: 'Some collections failed to sync. Check details.' } : {}),
    };
  } catch (err) {
    const message = sanitizeMongoErrorMessage(err);
    lastError = message;
    return {
      ok: false,
      direction,
      pushedTotal,
      pulledTotal,
      durationMs: Date.now() - started,
      syncedAt: new Date().toISOString(),
      tables: tableResults,
      error: message,
    };
  } finally {
    isSyncing = false;
  }
}

export function scheduleMongoSync(delayMs = 5000): void {
  if (!isMongoConfigured() || !isMongoAutoSyncEnabled()) return;
  if (autoSyncTimer) {
    clearTimeout(autoSyncTimer);
  }
  autoSyncTimer = setTimeout(() => {
    autoSyncTimer = null;
    if (!isMongoConfigured() || !isMongoAutoSyncEnabled()) return;
    void syncLocalAndMongo({ direction: 'push', silent: true });
  }, Math.max(1500, delayMs));
}

export async function testMongoConnection(): Promise<{
  ok: boolean;
  latencyMs: number | null;
  message: string;
  status: MongoDatabaseStatus;
}> {
  const cfg = resolveMongoConfig();
  if (!cfg.configured) {
    const status = await getMongoStatus({ skipCounts: true });
    return {
      ok: false,
      latencyMs: null,
      message:
        cfg.validationError ||
        'MONGODB_URI is not configured yet. Add it to your server environment (.env or Settings → Secrets).',
      status,
    };
  }

  const started = Date.now();
  const db = await getMongoDb(true);
  const latencyMs = Date.now() - started;
  const status = await getMongoStatus();

  if (!db) {
    return {
      ok: false,
      latencyMs,
      message: lastError || 'Could not connect to MongoDB.',
      status,
    };
  }

  return {
    ok: true,
    latencyMs,
    message: `Connected to ${cfg.hostLabel}/${cfg.dbName} (${latencyMs}ms)`,
    status,
  };
}

export async function getMongoStatus(options?: { skipCounts?: boolean }): Promise<MongoDatabaseStatus> {
  const cfg = resolveMongoConfig();
  const autoSyncEnabled = isMongoAutoSyncEnabled();
  const lastSyncedAt = readLocalSettingValue(LAST_SYNC_SETTING_KEY);
  const rawLastDir = readLocalSettingValue(LAST_DIR_SETTING_KEY);
  const lastDirection: MongoSyncDirection | null =
    rawLastDir === 'push' || rawLastDir === 'pull' || rawLastDir === 'both' ? rawLastDir : null;

  let activeDb: Db | null = mongoConnected ? mongoDb : null;
  if (cfg.configured && !activeDb && !options?.skipCounts) {
    activeDb = await getMongoDb();
  }

  let totalLocalDocs = 0;
  let totalMongoDocs: number | null = activeDb ? 0 : null;
  const collections: MongoCollectionStatus[] = [];

  for (const spec of MONGO_SYNC_TABLES) {
    const localCount = getSqliteRowCount(spec.table);
    totalLocalDocs += localCount;

    let mongoCount: number | null = null;
    if (activeDb && !options?.skipCounts) {
      try {
        mongoCount = await activeDb.collection(spec.collection).countDocuments();
        if (totalMongoDocs !== null) totalMongoDocs += mongoCount;
      } catch {
        mongoCount = null;
      }
    }

    collections.push({
      table: spec.table,
      collection: spec.collection,
      label: spec.label,
      pk: spec.pk,
      localCount,
      mongoCount,
    });
  }

  return {
    configured: cfg.configured,
    connected: Boolean(activeDb && mongoConnected),
    hostLabel: cfg.hostLabel,
    dbName: cfg.dbName,
    autoSyncEnabled,
    isSyncing,
    lastSyncedAt,
    lastDirection,
    lastError: cfg.validationError || lastError,
    latencyMs: lastLatencyMs,
    excludedLocalOnlyTables: [...MONGO_EXCLUDED_LOCAL_TABLES],
    totalLocalDocs,
    totalMongoDocs,
    collections,
  };
}
