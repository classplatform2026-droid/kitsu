import crypto from 'node:crypto';
import { decryptSecret, encryptSecret, getDb, maskApiKey } from './db.ts';
import { classifyMcpToolSensitivity, redactSensitiveData } from '../src/services/mcp/mcpSecurity.ts';
import type {
  McpAuthType,
  McpConnectionStatus,
  McpExecutionLogRecord,
  McpExecutionLogStatus,
  McpPendingConfirmation,
  McpServerPublic,
  McpSourceType,
  McpToolPermission,
  McpToolRecord,
  McpTransportType,
  McpUserAccount,
} from '../src/types/kitsu.ts';

interface RawMcpUserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  is_guest: number;
  created_at: string;
  updated_at: string;
}

export interface RawMcpServerRow {
  id: string;
  user_id: string;
  name: string;
  slug: string;
  description: string;
  url: string;
  source_type: McpSourceType;
  transport_type: McpTransportType;
  auth_type: McpAuthType;
  status: McpConnectionStatus;
  enabled: number;
  registry_server_name: string;
  registry_version: string;
  website_url: string;
  repository_url: string;
  server_title: string;
  server_version: string;
  capabilities_json: string;
  oauth_client_id: string;
  oauth_authorize_url: string;
  oauth_token_url: string;
  oauth_scopes: string;
  last_error: string;
  last_latency_ms: number | null;
  last_connected_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RawMcpCredentialsRow {
  id: string;
  user_id: string;
  server_id: string;
  access_token_encrypted: string;
  refresh_token_encrypted: string;
  bearer_token_encrypted: string;
  custom_headers_encrypted: string;
  client_secret_encrypted: string;
  client_info_encrypted: string;
  discovery_state_encrypted: string;
  code_verifier_encrypted: string;
  token_type: string;
  scope: string;
  issuer: string;
  expires_at: string | null;
  updated_at: string;
}

export interface DecryptedMcpCredentials {
  accessToken: string;
  refreshToken: string;
  bearerToken: string;
  customHeaders: Record<string, string>;
  clientSecret: string;
  clientInfoJson: string;
  discoveryStateJson: string;
  codeVerifier: string;
  tokenType: string;
  scope: string;
  issuer: string;
  expiresAt: string | null;
}

interface RawMcpToolRow {
  id: string;
  user_id: string;
  server_id: string;
  server_name?: string;
  tool_name: string;
  title: string;
  description: string;
  input_schema_json: string;
  annotations_json: string;
  permission: McpToolPermission;
  is_sensitive: number;
  enabled: number;
  last_called_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RawMcpExecutionLogRow {
  id: string;
  user_id: string;
  server_id: string | null;
  server_name: string;
  tool_name: string;
  status: McpExecutionLogStatus;
  confirmation_state: 'none' | 'pending' | 'approved' | 'denied';
  arguments_summary: string;
  result_summary: string;
  error_message: string;
  duration_ms: number;
  source: 'ai_agent' | 'manual_test' | 'ui';
  conversation_id: string | null;
  created_at: string;
}

interface RawMcpConfirmationRow {
  id: string;
  user_id: string;
  server_id: string;
  tool_id: string;
  tool_name: string;
  server_name: string;
  arguments_json: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  conversation_id: string | null;
  result_json: string | null;
  created_at: string;
  resolved_at: string | null;
}

function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function toPublicUser(row: RawMcpUserRow): McpUserAccount {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name || row.email.split('@')[0] || 'User',
    isGuest: row.is_guest === 1,
    createdAt: row.created_at,
  };
}

export function createMcpGuestUser(displayName = 'Workspace Guest'): McpUserAccount {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const shortId = id.slice(0, 8);
  const email = `guest-${shortId}@workspace.local`;
  db.prepare(`
    INSERT INTO mcp_users (id, email, display_name, password_hash, is_guest, created_at, updated_at)
    VALUES (?, ?, ?, '', 1, ?, ?)
  `).run(id, email, displayName.trim().slice(0, 80) || 'Workspace Guest', now, now);
  return {
    id,
    email,
    displayName: displayName.trim().slice(0, 80) || 'Workspace Guest',
    isGuest: true,
    createdAt: now,
  };
}

export function createMcpUserAccount(params: {
  email: string;
  password: string;
  displayName?: string;
}): McpUserAccount {
  const db = getDb();
  const normalizedEmail = params.email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM mcp_users WHERE email = ?').get(normalizedEmail) as
    | { id: string }
    | undefined;
  if (existing) {
    throw new Error('An account with this email already exists.');
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const displayName = (params.displayName || normalizedEmail.split('@')[0] || 'User').trim().slice(0, 80);
  const passwordHash = hashPassword(params.password);

  db.prepare(`
    INSERT INTO mcp_users (id, email, display_name, password_hash, is_guest, created_at, updated_at)
    VALUES (?, ?, ?, ?, 0, ?, ?)
  `).run(id, normalizedEmail, displayName, passwordHash, now, now);

  return {
    id,
    email: normalizedEmail,
    displayName,
    isGuest: false,
    createdAt: now,
  };
}

export function upgradeGuestMcpUser(
  guestUserId: string,
  params: { email: string; password: string; displayName?: string }
): McpUserAccount | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM mcp_users WHERE id = ?').get(guestUserId) as unknown as
    | RawMcpUserRow
    | undefined;
  if (!row || row.is_guest !== 1) return null;

  const normalizedEmail = params.email.trim().toLowerCase();
  const conflict = db
    .prepare('SELECT id FROM mcp_users WHERE email = ? AND id != ?')
    .get(normalizedEmail, guestUserId) as { id: string } | undefined;
  if (conflict) {
    throw new Error('An account with this email already exists.');
  }

  const now = new Date().toISOString();
  const displayName = (params.displayName || normalizedEmail.split('@')[0] || 'User').trim().slice(0, 80);
  const passwordHash = hashPassword(params.password);

  db.prepare(`
    UPDATE mcp_users
    SET email = ?, display_name = ?, password_hash = ?, is_guest = 0, updated_at = ?
    WHERE id = ?
  `).run(normalizedEmail, displayName, passwordHash, now, guestUserId);

  const updated = db.prepare('SELECT * FROM mcp_users WHERE id = ?').get(guestUserId) as unknown as RawMcpUserRow;
  return toPublicUser(updated);
}

export function authenticateMcpUser(email: string, password: string): McpUserAccount | null {
  const db = getDb();
  const normalizedEmail = email.trim().toLowerCase();
  const row = db
    .prepare('SELECT * FROM mcp_users WHERE email = ? AND is_guest = 0')
    .get(normalizedEmail) as unknown as RawMcpUserRow | undefined;
  if (!row || !row.password_hash) return null;
  if (!verifyPasswordHash(password, row.password_hash)) return null;
  return toPublicUser(row);
}

export function getMcpUserById(userId: string): McpUserAccount | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM mcp_users WHERE id = ?').get(userId) as unknown as RawMcpUserRow | undefined;
  return row ? toPublicUser(row) : null;
}

export function createMcpUserSession(userId: string, ttlDays = 30): { rawToken: string; expiresAt: string } {
  const db = getDb();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = now.toISOString();

  db.prepare(`
    INSERT INTO mcp_user_sessions (token_hash, user_id, expires_at, created_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(tokenHash, userId, expiresAt, nowIso, nowIso);

  return { rawToken, expiresAt };
}

export function getMcpUserBySessionToken(rawToken: string): McpUserAccount | null {
  if (!rawToken || rawToken.length < 16) return null;
  const db = getDb();
  const tokenHash = hashSessionToken(rawToken);
  const nowIso = new Date().toISOString();
  const row = db
    .prepare(
      `
      SELECT u.*
      FROM mcp_user_sessions s
      JOIN mcp_users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?
    `
    )
    .get(tokenHash, nowIso) as unknown as RawMcpUserRow | undefined;

  if (!row) return null;
  db.prepare('UPDATE mcp_user_sessions SET last_seen_at = ? WHERE token_hash = ?').run(nowIso, tokenHash);
  return toPublicUser(row);
}

export function deleteMcpUserSession(rawToken: string): void {
  if (!rawToken) return;
  const db = getDb();
  db.prepare('DELETE FROM mcp_user_sessions WHERE token_hash = ?').run(hashSessionToken(rawToken));
}

function buildCredentialSummary(
  authType: McpAuthType,
  credRow: RawMcpCredentialsRow | undefined
): { hasCredentials: boolean; credentialPreview: string } {
  if (!credRow) {
    return {
      hasCredentials: false,
      credentialPreview: authType === 'none' ? 'No auth required' : 'Not configured',
    };
  }

  const access = decryptSecret(credRow.access_token_encrypted);
  const bearer = decryptSecret(credRow.bearer_token_encrypted);
  const headersRaw = decryptSecret(credRow.custom_headers_encrypted);

  if (access) {
    return {
      hasCredentials: true,
      credentialPreview: credRow.scope ? `OAuth 2.0 (${credRow.scope})` : 'OAuth 2.0 Authorized',
    };
  }
  if (bearer) {
    return {
      hasCredentials: true,
      credentialPreview: `Bearer ${maskApiKey(bearer)}`,
    };
  }
  if (headersRaw) {
    try {
      const parsed = JSON.parse(headersRaw) as Record<string, string>;
      const keys = Object.keys(parsed);
      if (keys.length > 0) {
        return {
          hasCredentials: true,
          credentialPreview: `${keys.length} encrypted header(s)`,
        };
      }
    } catch {
      // ignore malformed headers JSON
    }
  }

  return {
    hasCredentials: false,
    credentialPreview: authType === 'none' ? 'No auth required' : 'Not configured',
  };
}

function toMcpServerPublic(
  row: RawMcpServerRow,
  credRow: RawMcpCredentialsRow | undefined,
  toolCount: number
): McpServerPublic {
  const { hasCredentials, credentialPreview } = buildCredentialSummary(row.auth_type, credRow);
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    url: row.url,
    sourceType: row.source_type,
    transportType: row.transport_type,
    authType: row.auth_type,
    status: row.status,
    enabled: row.enabled === 1,
    registryServerName: row.registry_server_name,
    registryVersion: row.registry_version,
    websiteUrl: row.website_url,
    repositoryUrl: row.repository_url,
    serverTitle: row.server_title,
    serverVersion: row.server_version,
    oauthClientId: row.oauth_client_id,
    oauthAuthorizeUrl: row.oauth_authorize_url,
    oauthTokenUrl: row.oauth_token_url,
    oauthScopes: row.oauth_scopes,
    hasCredentials,
    credentialPreview,
    tokenExpiresAt: credRow?.expires_at ?? null,
    grantedScope: credRow?.scope ?? '',
    toolCount,
    lastError: row.last_error,
    lastLatencyMs: typeof row.last_latency_ms === 'number' ? row.last_latency_ms : null,
    lastConnectedAt: row.last_connected_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listMcpServers(userId: string): McpServerPublic[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM mcp_servers WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId) as unknown as RawMcpServerRow[];
  const creds = db
    .prepare('SELECT * FROM mcp_credentials WHERE user_id = ?')
    .all(userId) as unknown as RawMcpCredentialsRow[];
  const toolCounts = db
    .prepare('SELECT server_id, COUNT(*) AS cnt FROM mcp_tools WHERE user_id = ? GROUP BY server_id')
    .all(userId) as Array<{ server_id: string; cnt: number }>;

  const credMap = new Map(creds.map((c) => [c.server_id, c]));
  const countMap = new Map(toolCounts.map((t) => [t.server_id, t.cnt]));

  return rows.map((row) => toMcpServerPublic(row, credMap.get(row.id), countMap.get(row.id) ?? 0));
}

export function getMcpServerRow(userId: string, serverId: string): RawMcpServerRow | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM mcp_servers WHERE id = ? AND user_id = ?')
    .get(serverId, userId) as unknown as RawMcpServerRow | undefined;
  return row ?? null;
}

export function getMcpServerPublic(userId: string, serverId: string): McpServerPublic | null {
  const db = getDb();
  const row = getMcpServerRow(userId, serverId);
  if (!row) return null;
  const cred = db
    .prepare('SELECT * FROM mcp_credentials WHERE server_id = ? AND user_id = ?')
    .get(serverId, userId) as unknown as RawMcpCredentialsRow | undefined;
  const countRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM mcp_tools WHERE server_id = ? AND user_id = ?')
    .get(serverId, userId) as { cnt: number };
  return toMcpServerPublic(row, cred, countRow?.cnt ?? 0);
}

function makeSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'mcp-server'
  );
}

export function createMcpServer(
  userId: string,
  input: {
    name: string;
    url: string;
    description?: string;
    sourceType?: McpSourceType;
    transportType?: McpTransportType;
    authType?: McpAuthType;
    enabled?: boolean;
    registryServerName?: string;
    registryVersion?: string;
    websiteUrl?: string;
    repositoryUrl?: string;
    oauthClientId?: string;
    oauthClientSecret?: string;
    oauthAuthorizeUrl?: string;
    oauthTokenUrl?: string;
    oauthScopes?: string;
    bearerToken?: string;
    customHeaders?: Record<string, string>;
  }
): McpServerPublic {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const name = input.name.trim().slice(0, 120);
  const slug = makeSlug(name);

  db.prepare(`
    INSERT INTO mcp_servers (
      id, user_id, name, slug, description, url, source_type, transport_type, auth_type,
      status, enabled, registry_server_name, registry_version, website_url, repository_url,
      oauth_client_id, oauth_authorize_url, oauth_token_url, oauth_scopes,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'disconnected', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    userId,
    name,
    slug,
    (input.description || '').trim().slice(0, 500),
    input.url.trim(),
    input.sourceType ?? 'custom',
    input.transportType ?? 'auto',
    input.authType ?? 'none',
    input.enabled === false ? 0 : 1,
    (input.registryServerName || '').trim().slice(0, 200),
    (input.registryVersion || '').trim().slice(0, 60),
    (input.websiteUrl || '').trim().slice(0, 400),
    (input.repositoryUrl || '').trim().slice(0, 400),
    (input.oauthClientId || '').trim().slice(0, 250),
    (input.oauthAuthorizeUrl || '').trim().slice(0, 500),
    (input.oauthTokenUrl || '').trim().slice(0, 500),
    (input.oauthScopes || '').trim().slice(0, 500),
    now,
    now
  );

  if (
    input.bearerToken?.trim() ||
    input.oauthClientSecret?.trim() ||
    (input.customHeaders && Object.keys(input.customHeaders).length > 0)
  ) {
    saveMcpCredentials(userId, id, {
      bearerToken: input.bearerToken?.trim(),
      clientSecret: input.oauthClientSecret?.trim(),
      customHeaders: input.customHeaders,
    });
  }

  return getMcpServerPublic(userId, id)!;
}

export function updateMcpServer(
  userId: string,
  serverId: string,
  updates: Partial<{
    name: string;
    description: string;
    url: string;
    sourceType: McpSourceType;
    transportType: McpTransportType;
    authType: McpAuthType;
    status: McpConnectionStatus;
    enabled: boolean;
    serverTitle: string;
    serverVersion: string;
    capabilitiesJson: string;
    oauthClientId: string;
    oauthClientSecret: string;
    oauthAuthorizeUrl: string;
    oauthTokenUrl: string;
    oauthScopes: string;
    bearerToken: string;
    customHeaders: Record<string, string>;
    lastError: string;
    lastLatencyMs: number | null;
    lastConnectedAt: string | null;
  }>
): McpServerPublic | null {
  const db = getDb();
  const existing = getMcpServerRow(userId, serverId);
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextName = updates.name !== undefined ? updates.name.trim().slice(0, 120) : existing.name;

  db.prepare(`
    UPDATE mcp_servers
    SET name = ?, slug = ?, description = ?, url = ?, source_type = ?, transport_type = ?,
        auth_type = ?, status = ?, enabled = ?, server_title = ?, server_version = ?,
        capabilities_json = ?, oauth_client_id = ?, oauth_authorize_url = ?, oauth_token_url = ?,
        oauth_scopes = ?, last_error = ?, last_latency_ms = ?, last_connected_at = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    nextName,
    makeSlug(nextName),
    updates.description !== undefined ? updates.description.trim().slice(0, 500) : existing.description,
    updates.url !== undefined ? updates.url.trim() : existing.url,
    updates.sourceType ?? existing.source_type,
    updates.transportType ?? existing.transport_type,
    updates.authType ?? existing.auth_type,
    updates.status ?? existing.status,
    updates.enabled !== undefined ? (updates.enabled ? 1 : 0) : existing.enabled,
    updates.serverTitle !== undefined ? updates.serverTitle.slice(0, 200) : existing.server_title,
    updates.serverVersion !== undefined ? updates.serverVersion.slice(0, 80) : existing.server_version,
    updates.capabilitiesJson ?? existing.capabilities_json,
    updates.oauthClientId !== undefined ? updates.oauthClientId.trim() : existing.oauth_client_id,
    updates.oauthAuthorizeUrl !== undefined ? updates.oauthAuthorizeUrl.trim() : existing.oauth_authorize_url,
    updates.oauthTokenUrl !== undefined ? updates.oauthTokenUrl.trim() : existing.oauth_token_url,
    updates.oauthScopes !== undefined ? updates.oauthScopes.trim() : existing.oauth_scopes,
    updates.lastError !== undefined ? updates.lastError.slice(0, 1000) : existing.last_error,
    updates.lastLatencyMs !== undefined ? updates.lastLatencyMs : existing.last_latency_ms,
    updates.lastConnectedAt !== undefined ? updates.lastConnectedAt : existing.last_connected_at,
    now,
    serverId,
    userId
  );

  if (
    updates.bearerToken !== undefined ||
    updates.oauthClientSecret !== undefined ||
    updates.customHeaders !== undefined
  ) {
    saveMcpCredentials(userId, serverId, {
      bearerToken: updates.bearerToken !== undefined ? updates.bearerToken.trim() : undefined,
      clientSecret: updates.oauthClientSecret !== undefined ? updates.oauthClientSecret.trim() : undefined,
      customHeaders: updates.customHeaders,
    });
  }

  return getMcpServerPublic(userId, serverId);
}

export function deleteMcpServer(userId: string, serverId: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM mcp_servers WHERE id = ? AND user_id = ?').run(serverId, userId);
  return Number(res.changes) > 0;
}

export function getMcpCredentialsDecrypted(userId: string, serverId: string): DecryptedMcpCredentials {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM mcp_credentials WHERE user_id = ? AND server_id = ?')
    .get(userId, serverId) as unknown as RawMcpCredentialsRow | undefined;

  if (!row) {
    return {
      accessToken: '',
      refreshToken: '',
      bearerToken: '',
      customHeaders: {},
      clientSecret: '',
      clientInfoJson: '',
      discoveryStateJson: '',
      codeVerifier: '',
      tokenType: 'Bearer',
      scope: '',
      issuer: '',
      expiresAt: null,
    };
  }

  let customHeaders: Record<string, string> = {};
  const headersRaw = decryptSecret(row.custom_headers_encrypted);
  if (headersRaw) {
    try {
      const parsed = JSON.parse(headersRaw) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) {
        if (k.trim() && typeof v === 'string') {
          customHeaders[k.trim()] = v;
        }
      }
    } catch {
      customHeaders = {};
    }
  }

  return {
    accessToken: decryptSecret(row.access_token_encrypted),
    refreshToken: decryptSecret(row.refresh_token_encrypted),
    bearerToken: decryptSecret(row.bearer_token_encrypted),
    customHeaders,
    clientSecret: decryptSecret(row.client_secret_encrypted),
    clientInfoJson: decryptSecret(row.client_info_encrypted),
    discoveryStateJson: decryptSecret(row.discovery_state_encrypted),
    codeVerifier: decryptSecret(row.code_verifier_encrypted),
    tokenType: row.token_type || 'Bearer',
    scope: row.scope || '',
    issuer: row.issuer || '',
    expiresAt: row.expires_at ?? null,
  };
}

export function saveMcpCredentials(
  userId: string,
  serverId: string,
  updates: Partial<{
    accessToken: string;
    refreshToken: string;
    bearerToken: string;
    customHeaders: Record<string, string>;
    clientSecret: string;
    clientInfoJson: string;
    discoveryStateJson: string;
    codeVerifier: string;
    tokenType: string;
    scope: string;
    issuer: string;
    expiresAt: string | null;
  }>
): void {
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM mcp_credentials WHERE user_id = ? AND server_id = ?')
    .get(userId, serverId) as unknown as RawMcpCredentialsRow | undefined;

  const now = new Date().toISOString();

  const encryptOrKeep = (nextVal: string | undefined, prevEncrypted: string): string => {
    if (nextVal === undefined) return prevEncrypted;
    if (!nextVal) return '';
    return encryptSecret(nextVal);
  };

  const nextHeadersEncrypted =
    updates.customHeaders !== undefined
      ? Object.keys(updates.customHeaders).length > 0
        ? encryptSecret(JSON.stringify(updates.customHeaders))
        : ''
      : existing?.custom_headers_encrypted || '';

  const accessEnc = encryptOrKeep(updates.accessToken, existing?.access_token_encrypted || '');
  const refreshEnc = encryptOrKeep(updates.refreshToken, existing?.refresh_token_encrypted || '');
  const bearerEnc = encryptOrKeep(updates.bearerToken, existing?.bearer_token_encrypted || '');
  const secretEnc = encryptOrKeep(updates.clientSecret, existing?.client_secret_encrypted || '');
  const clientInfoEnc = encryptOrKeep(updates.clientInfoJson, existing?.client_info_encrypted || '');
  const discoveryEnc = encryptOrKeep(updates.discoveryStateJson, existing?.discovery_state_encrypted || '');
  const verifierEnc = encryptOrKeep(updates.codeVerifier, existing?.code_verifier_encrypted || '');

  const tokenType = updates.tokenType ?? existing?.token_type ?? 'Bearer';
  const scope = updates.scope ?? existing?.scope ?? '';
  const issuer = updates.issuer ?? existing?.issuer ?? '';
  const expiresAt = updates.expiresAt !== undefined ? updates.expiresAt : existing?.expires_at ?? null;

  if (existing) {
    db.prepare(`
      UPDATE mcp_credentials
      SET access_token_encrypted = ?, refresh_token_encrypted = ?, bearer_token_encrypted = ?,
          custom_headers_encrypted = ?, client_secret_encrypted = ?, client_info_encrypted = ?,
          discovery_state_encrypted = ?, code_verifier_encrypted = ?,
          token_type = ?, scope = ?, issuer = ?, expires_at = ?, updated_at = ?
      WHERE user_id = ? AND server_id = ?
    `).run(
      accessEnc,
      refreshEnc,
      bearerEnc,
      nextHeadersEncrypted,
      secretEnc,
      clientInfoEnc,
      discoveryEnc,
      verifierEnc,
      tokenType,
      scope,
      issuer,
      expiresAt,
      now,
      userId,
      serverId
    );
  } else {
    db.prepare(`
      INSERT INTO mcp_credentials (
        id, user_id, server_id,
        access_token_encrypted, refresh_token_encrypted, bearer_token_encrypted,
        custom_headers_encrypted, client_secret_encrypted, client_info_encrypted,
        discovery_state_encrypted, code_verifier_encrypted,
        token_type, scope, issuer, expires_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      userId,
      serverId,
      accessEnc,
      refreshEnc,
      bearerEnc,
      nextHeadersEncrypted,
      secretEnc,
      clientInfoEnc,
      discoveryEnc,
      verifierEnc,
      tokenType,
      scope,
      issuer,
      expiresAt,
      now
    );
  }
}

export function clearMcpCredentials(userId: string, serverId: string, scope: 'all' | 'tokens' | 'verifier' = 'all'): void {
  const db = getDb();
  if (scope === 'all') {
    db.prepare('DELETE FROM mcp_credentials WHERE user_id = ? AND server_id = ?').run(userId, serverId);
    return;
  }
  if (scope === 'tokens') {
    saveMcpCredentials(userId, serverId, {
      accessToken: '',
      refreshToken: '',
      bearerToken: '',
      codeVerifier: '',
      scope: '',
      expiresAt: null,
    });
    return;
  }
  saveMcpCredentials(userId, serverId, { codeVerifier: '' });
}

function toMcpToolRecord(row: RawMcpToolRow): McpToolRecord {
  return {
    id: row.id,
    userId: row.user_id,
    serverId: row.server_id,
    serverName: row.server_name,
    toolName: row.tool_name,
    title: row.title,
    description: row.description,
    inputSchemaJson: row.input_schema_json,
    annotationsJson: row.annotations_json,
    permission: row.permission,
    isSensitive: row.is_sensitive === 1,
    enabled: row.enabled === 1,
    lastCalledAt: row.last_called_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function syncMcpToolsForServer(
  userId: string,
  serverId: string,
  discoveredTools: Array<{
    name: string;
    title?: string;
    description?: string;
    inputSchema?: Record<string, unknown>;
    annotations?: Record<string, unknown>;
  }>
): McpToolRecord[] {
  const db = getDb();
  const now = new Date().toISOString();

  const existingRows = db
    .prepare('SELECT * FROM mcp_tools WHERE user_id = ? AND server_id = ?')
    .all(userId, serverId) as unknown as RawMcpToolRow[];
  const existingMap = new Map(existingRows.map((r) => [r.tool_name, r]));
  const discoveredNames = new Set(discoveredTools.map((t) => t.name));

  for (const prev of existingRows) {
    if (!discoveredNames.has(prev.tool_name)) {
      db.prepare('DELETE FROM mcp_tools WHERE id = ? AND user_id = ?').run(prev.id, userId);
    }
  }

  for (const tool of discoveredTools) {
    const classification = classifyMcpToolSensitivity(
      tool.name,
      tool.description || '',
      tool.annotations || null
    );
    const inputSchemaJson = JSON.stringify(tool.inputSchema || { type: 'object', properties: {} });
    const annotationsJson = JSON.stringify(tool.annotations || {});
    const prev = existingMap.get(tool.name);

    if (prev) {
      db.prepare(`
        UPDATE mcp_tools
        SET title = ?, description = ?, input_schema_json = ?, annotations_json = ?,
            is_sensitive = ?, updated_at = ?
        WHERE id = ? AND user_id = ?
      `).run(
        (tool.title || '').slice(0, 200),
        (tool.description || '').slice(0, 2000),
        inputSchemaJson,
        annotationsJson,
        classification.isSensitive ? 1 : 0,
        now,
        prev.id,
        userId
      );
    } else {
      db.prepare(`
        INSERT INTO mcp_tools (
          id, user_id, server_id, tool_name, title, description,
          input_schema_json, annotations_json, permission, is_sensitive,
          enabled, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      `).run(
        crypto.randomUUID(),
        userId,
        serverId,
        tool.name.slice(0, 200),
        (tool.title || '').slice(0, 200),
        (tool.description || '').slice(0, 2000),
        inputSchemaJson,
        annotationsJson,
        classification.defaultPermission,
        classification.isSensitive ? 1 : 0,
        now,
        now
      );
    }
  }

  return listMcpTools(userId, serverId);
}

export function listMcpTools(userId: string, serverId?: string): McpToolRecord[] {
  const db = getDb();
  const rows = serverId
    ? (db
        .prepare(
          `SELECT t.*, s.name AS server_name
           FROM mcp_tools t
           JOIN mcp_servers s ON s.id = t.server_id
           WHERE t.user_id = ? AND t.server_id = ?
           ORDER BY t.tool_name ASC`
        )
        .all(userId, serverId) as unknown as RawMcpToolRow[])
    : (db
        .prepare(
          `SELECT t.*, s.name AS server_name
           FROM mcp_tools t
           JOIN mcp_servers s ON s.id = t.server_id
           WHERE t.user_id = ?
           ORDER BY s.name ASC, t.tool_name ASC`
        )
        .all(userId) as unknown as RawMcpToolRow[]);

  return rows.map(toMcpToolRecord);
}

export function getMcpToolById(userId: string, toolId: string): McpToolRecord | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT t.*, s.name AS server_name
       FROM mcp_tools t
       JOIN mcp_servers s ON s.id = t.server_id
       WHERE t.id = ? AND t.user_id = ?`
    )
    .get(toolId, userId) as unknown as RawMcpToolRow | undefined;
  return row ? toMcpToolRecord(row) : null;
}

export function getMcpToolByName(userId: string, serverId: string, toolName: string): McpToolRecord | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT t.*, s.name AS server_name
       FROM mcp_tools t
       JOIN mcp_servers s ON s.id = t.server_id
       WHERE t.user_id = ? AND t.server_id = ? AND t.tool_name = ?`
    )
    .get(userId, serverId, toolName) as unknown as RawMcpToolRow | undefined;
  return row ? toMcpToolRecord(row) : null;
}

export function updateMcpToolSettings(
  userId: string,
  toolId: string,
  updates: Partial<{ permission: McpToolPermission; enabled: boolean }>
): McpToolRecord | null {
  const db = getDb();
  const existing = getMcpToolById(userId, toolId);
  if (!existing) return null;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE mcp_tools
    SET permission = ?, enabled = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    updates.permission ?? existing.permission,
    updates.enabled !== undefined ? (updates.enabled ? 1 : 0) : existing.enabled ? 1 : 0,
    now,
    toolId,
    userId
  );
  return getMcpToolById(userId, toolId);
}

export function touchMcpToolLastCalled(userId: string, toolId: string): void {
  const db = getDb();
  db.prepare('UPDATE mcp_tools SET last_called_at = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
    new Date().toISOString(),
    new Date().toISOString(),
    toolId,
    userId
  );
}

export function recordMcpExecutionLog(params: {
  userId: string;
  serverId: string | null;
  serverName: string;
  toolName: string;
  status: McpExecutionLogStatus;
  confirmationState?: 'none' | 'pending' | 'approved' | 'denied';
  argumentsPayload?: unknown;
  resultPayload?: unknown;
  errorMessage?: string;
  durationMs?: number;
  source?: 'ai_agent' | 'manual_test' | 'ui';
  conversationId?: string | null;
}): McpExecutionLogRecord {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const argsSummary = redactSensitiveData(params.argumentsPayload ?? {}, 600);
  const resultSummary =
    typeof params.resultPayload === 'string'
      ? redactSensitiveData(params.resultPayload, 800)
      : redactSensitiveData(params.resultPayload ?? '', 800);

  db.prepare(`
    INSERT INTO mcp_execution_logs (
      id, user_id, server_id, server_name, tool_name, status, confirmation_state,
      arguments_summary, result_summary, error_message, duration_ms, source, conversation_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.userId,
    params.serverId ?? null,
    params.serverName.slice(0, 120),
    params.toolName.slice(0, 200),
    params.status,
    params.confirmationState ?? 'none',
    argsSummary,
    resultSummary,
    (params.errorMessage || '').slice(0, 600),
    Math.max(0, Math.round(params.durationMs ?? 0)),
    params.source ?? 'ai_agent',
    params.conversationId ?? null,
    now
  );

  return {
    id,
    userId: params.userId,
    serverId: params.serverId ?? null,
    serverName: params.serverName.slice(0, 120),
    toolName: params.toolName.slice(0, 200),
    status: params.status,
    confirmationState: params.confirmationState ?? 'none',
    argumentsSummary: argsSummary,
    resultSummary,
    errorMessage: (params.errorMessage || '').slice(0, 600),
    durationMs: Math.max(0, Math.round(params.durationMs ?? 0)),
    source: params.source ?? 'ai_agent',
    conversationId: params.conversationId ?? null,
    createdAt: now,
  };
}

export function listMcpExecutionLogs(userId: string, limit = 80, serverId?: string): McpExecutionLogRecord[] {
  const db = getDb();
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 250);
  const rows = serverId
    ? (db
        .prepare(
          'SELECT * FROM mcp_execution_logs WHERE user_id = ? AND server_id = ? ORDER BY created_at DESC LIMIT ?'
        )
        .all(userId, serverId, safeLimit) as unknown as RawMcpExecutionLogRow[])
    : (db
        .prepare('SELECT * FROM mcp_execution_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
        .all(userId, safeLimit) as unknown as RawMcpExecutionLogRow[]);

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    serverId: r.server_id,
    serverName: r.server_name,
    toolName: r.tool_name,
    status: r.status,
    confirmationState: r.confirmation_state,
    argumentsSummary: r.arguments_summary,
    resultSummary: r.result_summary,
    errorMessage: r.error_message,
    durationMs: r.duration_ms,
    source: r.source,
    conversationId: r.conversation_id,
    createdAt: r.created_at,
  }));
}

function toPendingConfirmation(row: RawMcpConfirmationRow): McpPendingConfirmation {
  return {
    id: row.id,
    userId: row.user_id,
    serverId: row.server_id,
    toolId: row.tool_id,
    toolName: row.tool_name,
    serverName: row.server_name,
    argumentsJson: row.arguments_json,
    reason: row.reason,
    status: row.status,
    conversationId: row.conversation_id,
    resultJson: row.result_json,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

export function createMcpPendingConfirmation(params: {
  userId: string;
  serverId: string;
  toolId: string;
  toolName: string;
  serverName: string;
  argumentsPayload: Record<string, unknown>;
  reason: string;
  conversationId?: string | null;
}): McpPendingConfirmation {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const argsJson = redactSensitiveData(params.argumentsPayload, 2000);

  db.prepare(`
    INSERT INTO mcp_pending_confirmations (
      id, user_id, server_id, tool_id, tool_name, server_name,
      arguments_json, reason, status, conversation_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(
    id,
    params.userId,
    params.serverId,
    params.toolId,
    params.toolName,
    params.serverName,
    argsJson,
    params.reason.slice(0, 400),
    params.conversationId ?? null,
    now
  );

  return {
    id,
    userId: params.userId,
    serverId: params.serverId,
    toolId: params.toolId,
    toolName: params.toolName,
    serverName: params.serverName,
    argumentsJson: argsJson,
    reason: params.reason.slice(0, 400),
    status: 'pending',
    conversationId: params.conversationId ?? null,
    resultJson: null,
    createdAt: now,
    resolvedAt: null,
  };
}

export function getMcpPendingConfirmation(userId: string, confirmationId: string): McpPendingConfirmation | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM mcp_pending_confirmations WHERE id = ? AND user_id = ?')
    .get(confirmationId, userId) as unknown as RawMcpConfirmationRow | undefined;
  return row ? toPendingConfirmation(row) : null;
}

export function listMcpPendingConfirmations(userId: string, includeResolved = false): McpPendingConfirmation[] {
  const db = getDb();
  const rows = includeResolved
    ? (db
        .prepare('SELECT * FROM mcp_pending_confirmations WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
        .all(userId) as unknown as RawMcpConfirmationRow[])
    : (db
        .prepare(
          "SELECT * FROM mcp_pending_confirmations WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 50"
        )
        .all(userId) as unknown as RawMcpConfirmationRow[]);
  return rows.map(toPendingConfirmation);
}

export function resolveMcpPendingConfirmationRecord(
  userId: string,
  confirmationId: string,
  status: 'approved' | 'rejected' | 'expired',
  resultPayload?: unknown
): McpPendingConfirmation | null {
  const db = getDb();
  const now = new Date().toISOString();
  const resultJson = resultPayload !== undefined ? redactSensitiveData(resultPayload, 2000) : null;
  db.prepare(`
    UPDATE mcp_pending_confirmations
    SET status = ?, result_json = ?, resolved_at = ?
    WHERE id = ? AND user_id = ?
  `).run(status, resultJson, now, confirmationId, userId);
  return getMcpPendingConfirmation(userId, confirmationId);
}

export interface PersistedMcpOAuthState {
  state: string;
  userId: string;
  serverId: string;
  nonceHash: string;
  redirectUri: string;
  mode: 'sdk' | 'manual';
  expiresAt: number;
}

export function saveMcpOAuthState(record: PersistedMcpOAuthState): void {
  const db = getDb();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  db.prepare('DELETE FROM mcp_oauth_states WHERE expires_at <= ?').run(nowMs);
  db.prepare(`
    INSERT INTO mcp_oauth_states (
      state, user_id, server_id, nonce_hash, redirect_uri, mode, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(state) DO UPDATE SET
      user_id = excluded.user_id,
      server_id = excluded.server_id,
      nonce_hash = excluded.nonce_hash,
      redirect_uri = excluded.redirect_uri,
      mode = excluded.mode,
      expires_at = excluded.expires_at,
      created_at = excluded.created_at
  `).run(
    record.state,
    record.userId,
    record.serverId,
    record.nonceHash,
    record.redirectUri,
    record.mode,
    record.expiresAt,
    nowIso
  );
}

export function consumeMcpOAuthState(state: string): PersistedMcpOAuthState | null {
  const db = getDb();
  const row = db
    .prepare(
      'SELECT state, user_id, server_id, nonce_hash, redirect_uri, mode, expires_at FROM mcp_oauth_states WHERE state = ?'
    )
    .get(state) as
    | {
        state: string;
        user_id: string;
        server_id: string;
        nonce_hash: string;
        redirect_uri: string;
        mode: 'sdk' | 'manual';
        expires_at: number;
      }
    | undefined;
  if (!row) return null;
  db.prepare('DELETE FROM mcp_oauth_states WHERE state = ?').run(state);
  return {
    state: row.state,
    userId: row.user_id,
    serverId: row.server_id,
    nonceHash: row.nonce_hash,
    redirectUri: row.redirect_uri,
    mode: row.mode,
    expiresAt: row.expires_at,
  };
}

