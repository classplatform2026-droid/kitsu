import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import {
  clearMcpCredentials,
  createMcpPendingConfirmation,
  getMcpCredentialsDecrypted,
  getMcpPendingConfirmation,
  getMcpServerPublic,
  getMcpServerRow,
  getMcpToolByName,
  recordMcpExecutionLog,
  resolveMcpPendingConfirmationRecord,
  syncMcpToolsForServer,
  touchMcpToolLastCalled,
  updateMcpServer,
  type RawMcpServerRow,
} from '../../../database/mcpDb.ts';
import { validateMcpServerUrl } from './mcpSecurity.ts';
import { DbMcpOAuthClientProvider, getMcpOAuthRedirectUri } from './mcpOAuthManager.ts';
import type {
  McpExecutionLogStatus,
  McpPendingConfirmation,
  McpServerPublic,
  McpToolRecord,
} from '../../types/kitsu.ts';

interface ManagedMcpConnection {
  userId: string;
  serverId: string;
  client: Client;
  transport: StreamableHTTPClientTransport | SSEClientTransport;
  transportUsed: 'streamable_http' | 'sse';
  connectedAt: string;
}

const g = globalThis as typeof globalThis & {
  __kitsuMcpConnections?: Map<string, ManagedMcpConnection>;
};
if (!g.__kitsuMcpConnections) {
  g.__kitsuMcpConnections = new Map();
}

function poolKey(userId: string, serverId: string): string {
  return `${userId}:${serverId}`;
}

function buildAuthHeaders(userId: string, server: RawMcpServerRow): Record<string, string> {
  const creds = getMcpCredentialsDecrypted(userId, server.id);
  const headers: Record<string, string> = {};

  for (const [k, v] of Object.entries(creds.customHeaders)) {
    if (k.trim() && v) {
      headers[k.trim()] = v;
    }
  }

  if (server.auth_type === 'bearer_token' && creds.bearerToken) {
    headers['Authorization'] = creds.bearerToken.startsWith('Bearer ')
      ? creds.bearerToken
      : `Bearer ${creds.bearerToken}`;
  }
  // Note: For oauth2_pkce, StreamableHTTPClientTransport and SSEClientTransport read tokens
  // dynamically via authProvider.tokens() on every request so token refreshes take effect immediately.

  return headers;
}

async function openClientWithTransport(params: {
  userId: string;
  server: RawMcpServerRow;
  mode: 'streamable_http' | 'sse';
  oauthProvider?: DbMcpOAuthClientProvider;
}): Promise<{ client: Client; transport: StreamableHTTPClientTransport | SSEClientTransport }> {
  const headers = buildAuthHeaders(params.userId, params.server);
  const targetUrl = new URL(params.server.url);
  const client = new Client(
    { name: 'kitsu-mcp-client', version: '1.0.0' },
    { capabilities: {} }
  );

  let transport: StreamableHTTPClientTransport | SSEClientTransport;
  const authProvider =
    params.server.auth_type === 'oauth2_pkce' || params.server.auth_type === 'none'
      ? params.oauthProvider
      : undefined;

  if (params.mode === 'streamable_http') {
    transport = new StreamableHTTPClientTransport(targetUrl, {
      authProvider,
      requestInit: Object.keys(headers).length > 0 ? { headers } : undefined,
    });
  } else {
    transport = new SSEClientTransport(targetUrl, {
      authProvider,
      requestInit: Object.keys(headers).length > 0 ? { headers } : undefined,
      eventSourceInit:
        Object.keys(headers).length > 0
          ? ({
              fetch: (url: string | URL | RequestInfo, init?: RequestInit) =>
                fetch(url, {
                  ...init,
                  headers: {
                    ...(init?.headers as Record<string, string> | undefined),
                    ...headers,
                  },
                }),
            } as unknown as Record<string, unknown>)
          : undefined,
    });
  }

  await client.connect(transport, { timeout: 15000 });
  return { client, transport };
}

async function closeManagedConnection(userId: string, serverId: string): Promise<void> {
  const key = poolKey(userId, serverId);
  const existing = g.__kitsuMcpConnections!.get(key);
  if (!existing) return;
  g.__kitsuMcpConnections!.delete(key);
  try {
    await existing.client.close();
  } catch {
    // ignore transport teardown errors
  }
}

export async function connectMcpServer(
  userId: string,
  serverId: string,
  options?: { requestOrigin?: string }
): Promise<{
  ok: boolean;
  server: McpServerPublic | null;
  tools?: McpToolRecord[];
  needsOAuth?: boolean;
  authUrl?: string;
  latencyMs?: number;
  error?: string;
}> {
  const row = getMcpServerRow(userId, serverId);
  if (!row) {
    return { ok: false, server: null, error: 'MCP server not found.' };
  }

  const urlCheck = validateMcpServerUrl(row.url);
  if (!urlCheck.ok) {
    const updated = updateMcpServer(userId, serverId, {
      status: 'error',
      lastError: urlCheck.error || 'Invalid MCP server URL.',
    });
    return { ok: false, server: updated, error: urlCheck.error };
  }

  await closeManagedConnection(userId, serverId);
  updateMcpServer(userId, serverId, { status: 'connecting', lastError: '' });

  const startedAt = Date.now();
  const explicitOrigin = options?.requestOrigin?.trim() || (process.env.APP_URL || '').trim();
  const oauthProvider = new DbMcpOAuthClientProvider({
    userId,
    server: row,
    redirectUri: getMcpOAuthRedirectUri(options?.requestOrigin),
    strictRedirectOrigin: Boolean(explicitOrigin),
  });

  const transportModes: Array<'streamable_http' | 'sse'> =
    row.transport_type === 'streamable_http'
      ? ['streamable_http']
      : row.transport_type === 'sse'
        ? ['sse']
        : ['streamable_http', 'sse'];

  let lastError: unknown = null;

  for (const mode of transportModes) {
    let openedClient: Client | null = null;
    try {
      const { client, transport } = await openClientWithTransport({
        userId,
        server: row,
        mode,
        oauthProvider,
      });
      openedClient = client;

      const listRes = await client.listTools(undefined, { timeout: 15000 });
      const latencyMs = Date.now() - startedAt;
      const serverInfo = client.getServerVersion();
      const capabilities = client.getServerCapabilities();

      const key = poolKey(userId, serverId);
      g.__kitsuMcpConnections!.set(key, {
        userId,
        serverId,
        client,
        transport,
        transportUsed: mode,
        connectedAt: new Date().toISOString(),
      });

      const tools = syncMcpToolsForServer(
        userId,
        serverId,
        (listRes.tools || []).map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema as Record<string, unknown>,
          annotations: t.annotations as Record<string, unknown> | undefined,
        }))
      );

      const updated = updateMcpServer(userId, serverId, {
        status: 'connected',
        serverTitle: serverInfo?.name || '',
        serverVersion: serverInfo?.version || '',
        capabilitiesJson: JSON.stringify(capabilities || {}),
        lastError: '',
        lastLatencyMs: latencyMs,
        lastConnectedAt: new Date().toISOString(),
      });

      return {
        ok: true,
        server: updated,
        tools,
        latencyMs,
      };
    } catch (err) {
      if (openedClient) {
        await openedClient.close().catch(() => {});
      }
      lastError = err;
      const errCode = (err as { code?: unknown } | null)?.code;
      const isHttp401 = errCode === 401;
      if (
        err instanceof UnauthorizedError ||
        oauthProvider.capturedAuthUrl ||
        (isHttp401 && (row.auth_type === 'oauth2_pkce' || row.auth_type === 'none'))
      ) {
        if (isHttp401 && row.auth_type === 'oauth2_pkce') {
          clearMcpCredentials(userId, serverId, 'tokens');
        }
        const updated = updateMcpServer(userId, serverId, {
          authType: 'oauth2_pkce',
          status: 'pending_oauth',
          lastError: oauthProvider.capturedAuthUrl
            ? 'Authorization required via OAuth 2.0 PKCE.'
            : err instanceof Error
              ? err.message
              : 'Unauthorized: OAuth authorization required.',
        });
        return {
          ok: false,
          server: updated,
          needsOAuth: true,
          error: 'OAuth 2.0 authorization is required before connecting.',
        };
      }
    }
  }

  const message = lastError instanceof Error ? lastError.message : 'Failed to connect to MCP server.';
  const updated = updateMcpServer(userId, serverId, {
    status: 'error',
    lastError: message,
  });
  return { ok: false, server: updated, error: message };
}

export async function disconnectMcpServer(
  userId: string,
  serverId: string
): Promise<{ ok: boolean; server: McpServerPublic | null }> {
  const row = getMcpServerRow(userId, serverId);
  if (!row) return { ok: false, server: null };
  await closeManagedConnection(userId, serverId);
  const updated = updateMcpServer(userId, serverId, {
    status: 'disconnected',
    lastError: '',
  });
  return { ok: true, server: updated };
}

export async function reconnectMcpServer(
  userId: string,
  serverId: string,
  options?: { requestOrigin?: string }
) {
  await disconnectMcpServer(userId, serverId);
  return connectMcpServer(userId, serverId, options);
}

export async function testMcpServerConnection(
  userId: string,
  serverId: string,
  options?: { requestOrigin?: string }
): Promise<{
  ok: boolean;
  latencyMs: number;
  toolCount: number;
  serverInfo?: string;
  needsOAuth?: boolean;
  authUrl?: string;
  server: McpServerPublic | null;
  error?: string;
}> {
  const startedAt = Date.now();
  const key = poolKey(userId, serverId);
  const existing = g.__kitsuMcpConnections!.get(key);

  if (existing) {
    try {
      await existing.client.ping({ timeout: 8000 });
      const listRes = await existing.client.listTools(undefined, { timeout: 10000 });
      const latencyMs = Date.now() - startedAt;
      const tools = syncMcpToolsForServer(
        userId,
        serverId,
        (listRes.tools || []).map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema as Record<string, unknown>,
          annotations: t.annotations as Record<string, unknown> | undefined,
        }))
      );
      const updated = updateMcpServer(userId, serverId, {
        status: 'connected',
        lastError: '',
        lastLatencyMs: latencyMs,
        lastConnectedAt: new Date().toISOString(),
      });
      const ver = existing.client.getServerVersion();
      return {
        ok: true,
        latencyMs,
        toolCount: tools.length,
        serverInfo: ver ? `${ver.name} v${ver.version}` : undefined,
        server: updated,
      };
    } catch {
      await closeManagedConnection(userId, serverId);
    }
  }

  const res = await connectMcpServer(userId, serverId, options);
  return {
    ok: res.ok,
    latencyMs: res.latencyMs ?? Date.now() - startedAt,
    toolCount: res.tools?.length ?? 0,
    serverInfo: res.server?.serverTitle ? `${res.server.serverTitle} ${res.server.serverVersion}`.trim() : undefined,
    needsOAuth: res.needsOAuth,
    authUrl: res.authUrl,
    server: res.server,
    error: res.error,
  };
}

function formatMcpCallOutput(result: Record<string, unknown>): string {
  const parts: string[] = [];
  if (Array.isArray(result.content)) {
    for (const block of result.content) {
      if (!block || typeof block !== 'object') continue;
      const item = block as Record<string, unknown>;
      if (item.type === 'text' && typeof item.text === 'string') {
        parts.push(item.text);
      } else if (item.type === 'resource' && item.resource && typeof item.resource === 'object') {
        const res = item.resource as Record<string, unknown>;
        if (typeof res.text === 'string') parts.push(res.text);
      } else if (item.type === 'image') {
        parts.push(`[Image output: ${String(item.mimeType || 'image/*')}]`);
      } else {
        parts.push(JSON.stringify(item));
      }
    }
  }
  if (result.structuredContent && typeof result.structuredContent === 'object') {
    parts.push(JSON.stringify(result.structuredContent, null, 2));
  }
  if (parts.length === 0 && 'toolResult' in result) {
    parts.push(JSON.stringify(result.toolResult));
  }
  return parts.join('\n').trim() || 'Tool executed with empty output.';
}

export interface ExecuteMcpToolResult {
  ok: boolean;
  status: McpExecutionLogStatus;
  outputText: string;
  summary: string;
  durationMs: number;
  serverId: string;
  serverName: string;
  toolName: string;
  requiresConfirmation?: boolean;
  confirmation?: McpPendingConfirmation;
  error?: string;
}

export async function executeMcpTool(
  userId: string,
  params: {
    serverId: string;
    toolName: string;
    args?: Record<string, unknown>;
    source?: 'ai_agent' | 'manual_test' | 'ui';
    conversationId?: string | null;
    bypassConfirmation?: boolean;
  }
): Promise<ExecuteMcpToolResult> {
  const startedAt = Date.now();
  const server = getMcpServerRow(userId, params.serverId);
  if (!server) {
    return {
      ok: false,
      status: 'error',
      outputText: 'MCP server not found or unauthorized.',
      summary: 'Server not found',
      durationMs: 0,
      serverId: params.serverId,
      serverName: 'Unknown',
      toolName: params.toolName,
      error: 'MCP server not found.',
    };
  }

  const tool = getMcpToolByName(userId, server.id, params.toolName);
  if (!tool) {
    return {
      ok: false,
      status: 'error',
      outputText: `Tool "${params.toolName}" was not found on "${server.name}".`,
      summary: 'Tool not found',
      durationMs: 0,
      serverId: server.id,
      serverName: server.name,
      toolName: params.toolName,
      error: 'Tool not found.',
    };
  }

  if (!server.enabled || !tool.enabled || tool.permission === 'deny') {
    const reason = tool.permission === 'deny'
      ? `Tool "${tool.toolName}" is blocked by user permission policy.`
      : `Tool "${tool.toolName}" or server "${server.name}" is disabled.`;
    recordMcpExecutionLog({
      userId,
      serverId: server.id,
      serverName: server.name,
      toolName: tool.toolName,
      status: 'denied',
      confirmationState: 'denied',
      argumentsPayload: params.args || {},
      errorMessage: reason,
      durationMs: Date.now() - startedAt,
      source: params.source ?? 'ai_agent',
      conversationId: params.conversationId ?? null,
    });
    return {
      ok: false,
      status: 'denied',
      outputText: reason,
      summary: 'Denied by permission policy',
      durationMs: Date.now() - startedAt,
      serverId: server.id,
      serverName: server.name,
      toolName: tool.toolName,
      error: reason,
    };
  }

  const needsConfirm = !params.bypassConfirmation && tool.permission === 'ask';
  if (needsConfirm) {
    const reason = tool.isSensitive
      ? `Sensitive MCP action "${tool.toolName}" on "${server.name}" requires user confirmation.`
      : `Tool "${tool.toolName}" is set to Ask before running.`;
    const confirmation = createMcpPendingConfirmation({
      userId,
      serverId: server.id,
      toolId: tool.id,
      toolName: tool.toolName,
      serverName: server.name,
      argumentsPayload: params.args || {},
      reason,
      conversationId: params.conversationId ?? null,
    });
    recordMcpExecutionLog({
      userId,
      serverId: server.id,
      serverName: server.name,
      toolName: tool.toolName,
      status: 'pending_confirmation',
      confirmationState: 'pending',
      argumentsPayload: params.args || {},
      resultPayload: 'Awaiting user confirmation',
      durationMs: Date.now() - startedAt,
      source: params.source ?? 'ai_agent',
      conversationId: params.conversationId ?? null,
    });
    return {
      ok: false,
      status: 'pending_confirmation',
      outputText: reason,
      summary: 'Awaiting confirmation',
      durationMs: Date.now() - startedAt,
      serverId: server.id,
      serverName: server.name,
      toolName: tool.toolName,
      requiresConfirmation: true,
      confirmation,
    };
  }

  const key = poolKey(userId, server.id);
  let conn = g.__kitsuMcpConnections!.get(key);
  if (!conn) {
    const connected = await connectMcpServer(userId, server.id);
    if (!connected.ok) {
      const errMsg = connected.error || 'Could not establish MCP connection.';
      recordMcpExecutionLog({
        userId,
        serverId: server.id,
        serverName: server.name,
        toolName: tool.toolName,
        status: 'error',
        confirmationState: params.bypassConfirmation ? 'approved' : 'none',
        argumentsPayload: params.args || {},
        errorMessage: errMsg,
        durationMs: Date.now() - startedAt,
        source: params.source ?? 'ai_agent',
        conversationId: params.conversationId ?? null,
      });
      return {
        ok: false,
        status: 'error',
        outputText: errMsg,
        summary: 'Connection failed',
        durationMs: Date.now() - startedAt,
        serverId: server.id,
        serverName: server.name,
        toolName: tool.toolName,
        error: errMsg,
      };
    }
    conn = g.__kitsuMcpConnections!.get(key);
  }

  if (!conn) {
    return {
      ok: false,
      status: 'error',
      outputText: 'MCP transport session unavailable.',
      summary: 'Session unavailable',
      durationMs: Date.now() - startedAt,
      serverId: server.id,
      serverName: server.name,
      toolName: tool.toolName,
      error: 'MCP transport session unavailable.',
    };
  }

  try {
    const result = (await conn.client.callTool(
      {
        name: tool.toolName,
        arguments: params.args || {},
      },
      undefined,
      { timeout: 30000 }
    )) as Record<string, unknown>;

    const durationMs = Date.now() - startedAt;
    const outputText = formatMcpCallOutput(result);
    const isToolError = result.isError === true;

    touchMcpToolLastCalled(userId, tool.id);
    recordMcpExecutionLog({
      userId,
      serverId: server.id,
      serverName: server.name,
      toolName: tool.toolName,
      status: isToolError ? 'error' : 'success',
      confirmationState: params.bypassConfirmation ? 'approved' : 'none',
      argumentsPayload: params.args || {},
      resultPayload: outputText,
      errorMessage: isToolError ? outputText.slice(0, 300) : '',
      durationMs,
      source: params.source ?? 'ai_agent',
      conversationId: params.conversationId ?? null,
    });

    return {
      ok: !isToolError,
      status: isToolError ? 'error' : 'success',
      outputText,
      summary: outputText.slice(0, 180),
      durationMs,
      serverId: server.id,
      serverName: server.name,
      toolName: tool.toolName,
      error: isToolError ? outputText : undefined,
    };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const errMsg = err instanceof Error ? err.message : 'MCP tool execution failed.';
    if (err instanceof UnauthorizedError) {
      updateMcpServer(userId, server.id, { status: 'pending_oauth', lastError: errMsg });
      await closeManagedConnection(userId, server.id);
    }
    recordMcpExecutionLog({
      userId,
      serverId: server.id,
      serverName: server.name,
      toolName: tool.toolName,
      status: 'error',
      confirmationState: params.bypassConfirmation ? 'approved' : 'none',
      argumentsPayload: params.args || {},
      errorMessage: errMsg,
      durationMs,
      source: params.source ?? 'ai_agent',
      conversationId: params.conversationId ?? null,
    });
    return {
      ok: false,
      status: 'error',
      outputText: errMsg,
      summary: 'Execution failed',
      durationMs,
      serverId: server.id,
      serverName: server.name,
      toolName: tool.toolName,
      error: errMsg,
    };
  }
}

export async function resolveMcpToolConfirmation(
  userId: string,
  confirmationId: string,
  decision: 'approve' | 'reject'
): Promise<{
  ok: boolean;
  confirmation: McpPendingConfirmation | null;
  execution?: ExecuteMcpToolResult;
  error?: string;
}> {
  const existing = getMcpPendingConfirmation(userId, confirmationId);
  if (!existing) {
    return { ok: false, confirmation: null, error: 'Confirmation request not found.' };
  }
  if (existing.status !== 'pending') {
    return { ok: false, confirmation: existing, error: `Confirmation already ${existing.status}.` };
  }

  if (decision === 'reject') {
    const updated = resolveMcpPendingConfirmationRecord(userId, confirmationId, 'rejected', {
      status: 'rejected',
    });
    recordMcpExecutionLog({
      userId,
      serverId: existing.serverId,
      serverName: existing.serverName,
      toolName: existing.toolName,
      status: 'rejected',
      confirmationState: 'denied',
      argumentsPayload: existing.argumentsJson,
      resultPayload: 'User rejected execution.',
      durationMs: 0,
      source: 'ui',
      conversationId: existing.conversationId,
    });
    return { ok: true, confirmation: updated };
  }

  let parsedArgs: Record<string, unknown> = {};
  try {
    parsedArgs = JSON.parse(existing.argumentsJson) as Record<string, unknown>;
  } catch {
    parsedArgs = {};
  }

  const execution = await executeMcpTool(userId, {
    serverId: existing.serverId,
    toolName: existing.toolName,
    args: parsedArgs,
    source: 'ui',
    conversationId: existing.conversationId,
    bypassConfirmation: true,
  });

  const updated = resolveMcpPendingConfirmationRecord(userId, confirmationId, 'approved', {
    ok: execution.ok,
    output: execution.outputText,
  });

  return { ok: execution.ok, confirmation: updated, execution, error: execution.error };
}

export async function shutdownAllMcpClients(): Promise<void> {
  const entries = Array.from(g.__kitsuMcpConnections!.entries());
  g.__kitsuMcpConnections!.clear();
  await Promise.allSettled(entries.map(([, conn]) => conn.client.close()));
}

export function getActiveMcpConnectionCountForUser(userId: string): number {
  let count = 0;
  for (const conn of g.__kitsuMcpConnections!.values()) {
    if (conn.userId === userId) count += 1;
  }
  return count;
}

export function isMcpServerConnectedInPool(userId: string, serverId: string): boolean {
  return g.__kitsuMcpConnections!.has(poolKey(userId, serverId));
}
