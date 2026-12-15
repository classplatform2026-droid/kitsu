import type { Express, Request, Response } from 'express';
import {
  clearMcpCredentials,
  createMcpServer,
  deleteMcpServer,
  getMcpServerPublic,
  getMcpToolById,
  listMcpExecutionLogs,
  listMcpPendingConfirmations,
  listMcpServers,
  listMcpTools,
  updateMcpServer,
  updateMcpToolSettings,
} from '../../../database/mcpDb.ts';
import {
  connectMcpServer,
  disconnectMcpServer,
  executeMcpTool,
  reconnectMcpServer,
  resolveMcpToolConfirmation,
  testMcpServerConnection,
} from './mcpClientEngine.ts';
import {
  completeMcpOAuthCallback,
  getMcpOAuthRedirectUri,
  getRequestBaseUrl,
  renderMcpOAuthCallbackHtml,
  startMcpOAuthFlow,
} from './mcpOAuthManager.ts';
import { discoverMcpRegistryServers } from './mcpRegistryService.ts';
import { validateMcpServerUrl } from './mcpSecurity.ts';
import {
  enforceMcpOriginGuard,
  loginMcpAccount,
  logoutMcpAccount,
  registerOrUpgradeMcpAccount,
  resolveOrCreateMcpUser,
} from './mcpUserSession.ts';
import type {
  McpAuthType,
  McpSourceType,
  McpToolPermission,
  McpTransportType,
} from '../../types/kitsu.ts';

const VALID_SOURCES = new Set<McpSourceType>(['official', 'community', 'custom']);
const VALID_TRANSPORTS = new Set<McpTransportType>(['auto', 'streamable_http', 'sse']);
const VALID_AUTHS = new Set<McpAuthType>(['none', 'oauth2_pkce', 'bearer_token', 'custom_headers']);
const VALID_PERMISSIONS = new Set<McpToolPermission>(['allow', 'ask', 'deny']);

function sanitizeHeadersInput(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = k.trim();
    if (!cleanKey || typeof v !== 'string') continue;
    out[cleanKey] = v;
  }
  return out;
}

export function registerMcpRoutes(app: Express): void {
  // Per-user session & account authentication
  app.get('/api/mcp/session', (req: Request, res: Response) => {
    const user = resolveOrCreateMcpUser(req, res);
    res.json({
      user,
      redirectUri: getMcpOAuthRedirectUri(getRequestBaseUrl(req)),
    });
  });

  app.post('/api/mcp/auth/register', (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const displayName =
      typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : undefined;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'A valid email address is required.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    try {
      const user = registerOrUpgradeMcpAccount(req, res, { email, password, displayName });
      res.status(201).json({ user });
    } catch (err) {
      res.status(409).json({
        error: err instanceof Error ? err.message : 'Could not register account.',
      });
    }
  });

  app.post('/api/mcp/auth/login', (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const user = loginMcpAccount(req, res, { email, password });
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    res.json({ user });
  });

  app.post('/api/mcp/auth/logout', (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const user = logoutMcpAccount(req, res);
    res.json({ user });
  });

  // Official MCP Registry Discovery
  app.get('/api/mcp/registry', async (req: Request, res: Response) => {
    resolveOrCreateMcpUser(req, res);
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : '';
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 40;
    const rawSource = typeof req.query.sourceType === 'string' ? req.query.sourceType : 'all';
    const sourceType =
      rawSource === 'official' || rawSource === 'community' ? rawSource : 'all';
    const remoteOnly = req.query.remoteOnly === 'true' || req.query.remoteOnly === '1';

    const result = await discoverMcpRegistryServers({
      search,
      cursor,
      limit: Number.isFinite(limit) ? limit : 40,
      sourceType,
      remoteOnly,
    });
    res.json(result);
  });

  // Per-user MCP Server CRUD
  app.get('/api/mcp/servers', (req: Request, res: Response) => {
    const user = resolveOrCreateMcpUser(req, res);
    res.json({ servers: listMcpServers(user.id) });
  });

  app.post('/api/mcp/servers', (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const user = resolveOrCreateMcpUser(req, res);
    const body = (req.body || {}) as Record<string, unknown>;

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Server name is required.' });
      return;
    }

    const urlCheck = validateMcpServerUrl(rawUrl);
    if (!urlCheck.ok || !urlCheck.normalizedUrl) {
      res.status(400).json({ error: urlCheck.error || 'Invalid MCP server URL.' });
      return;
    }

    const sourceType = VALID_SOURCES.has(body.sourceType as McpSourceType)
      ? (body.sourceType as McpSourceType)
      : 'custom';
    const transportType = VALID_TRANSPORTS.has(body.transportType as McpTransportType)
      ? (body.transportType as McpTransportType)
      : 'auto';
    const authType = VALID_AUTHS.has(body.authType as McpAuthType)
      ? (body.authType as McpAuthType)
      : 'none';

    const oauthAuthorizeUrl =
      typeof body.oauthAuthorizeUrl === 'string' ? body.oauthAuthorizeUrl.trim() : '';
    const oauthTokenUrl =
      typeof body.oauthTokenUrl === 'string' ? body.oauthTokenUrl.trim() : '';

    if (oauthAuthorizeUrl) {
      const check = validateMcpServerUrl(oauthAuthorizeUrl);
      if (!check.ok) {
        res.status(400).json({ error: `Invalid Authorize URL: ${check.error}` });
        return;
      }
    }
    if (oauthTokenUrl) {
      const check = validateMcpServerUrl(oauthTokenUrl);
      if (!check.ok) {
        res.status(400).json({ error: `Invalid Token URL: ${check.error}` });
        return;
      }
    }

    const server = createMcpServer(user.id, {
      name,
      url: urlCheck.normalizedUrl,
      description: typeof body.description === 'string' ? body.description : '',
      sourceType,
      transportType,
      authType,
      enabled: body.enabled !== false,
      registryServerName:
        typeof body.registryServerName === 'string' ? body.registryServerName : '',
      registryVersion: typeof body.registryVersion === 'string' ? body.registryVersion : '',
      websiteUrl: typeof body.websiteUrl === 'string' ? body.websiteUrl : '',
      repositoryUrl: typeof body.repositoryUrl === 'string' ? body.repositoryUrl : '',
      oauthClientId: typeof body.oauthClientId === 'string' ? body.oauthClientId : '',
      oauthClientSecret: typeof body.oauthClientSecret === 'string' ? body.oauthClientSecret : '',
      oauthAuthorizeUrl,
      oauthTokenUrl,
      oauthScopes: typeof body.oauthScopes === 'string' ? body.oauthScopes : '',
      bearerToken: typeof body.bearerToken === 'string' ? body.bearerToken : undefined,
      customHeaders: sanitizeHeadersInput(body.customHeaders),
    });

    res.status(201).json({ server });
  });

  app.patch('/api/mcp/servers/:id', async (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const user = resolveOrCreateMcpUser(req, res);
    const existing = getMcpServerPublic(user.id, req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'MCP server not found.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    let nextUrl: string | undefined;
    if (typeof body.url === 'string') {
      const check = validateMcpServerUrl(body.url);
      if (!check.ok || !check.normalizedUrl) {
        res.status(400).json({ error: check.error || 'Invalid MCP server URL.' });
        return;
      }
      nextUrl = check.normalizedUrl;
    }

    if (typeof body.oauthAuthorizeUrl === 'string' && body.oauthAuthorizeUrl.trim()) {
      const check = validateMcpServerUrl(body.oauthAuthorizeUrl);
      if (!check.ok) {
        res.status(400).json({ error: `Invalid Authorize URL: ${check.error}` });
        return;
      }
    }
    if (typeof body.oauthTokenUrl === 'string' && body.oauthTokenUrl.trim()) {
      const check = validateMcpServerUrl(body.oauthTokenUrl);
      if (!check.ok) {
        res.status(400).json({ error: `Invalid Token URL: ${check.error}` });
        return;
      }
    }

    const shouldDisconnectPool =
      body.enabled === false ||
      (nextUrl !== undefined && nextUrl !== existing.url) ||
      (typeof body.transportType === 'string' && body.transportType !== existing.transportType) ||
      (typeof body.authType === 'string' && body.authType !== existing.authType) ||
      (typeof body.bearerToken === 'string' && Boolean(body.bearerToken.trim())) ||
      (typeof body.oauthClientSecret === 'string' && Boolean(body.oauthClientSecret.trim())) ||
      body.customHeaders !== undefined;

    if (shouldDisconnectPool) {
      await disconnectMcpServer(user.id, req.params.id);
    }

    const updated = updateMcpServer(user.id, req.params.id, {
      name: typeof body.name === 'string' ? body.name : undefined,
      description: typeof body.description === 'string' ? body.description : undefined,
      url: nextUrl,
      sourceType: VALID_SOURCES.has(body.sourceType as McpSourceType)
        ? (body.sourceType as McpSourceType)
        : undefined,
      transportType: VALID_TRANSPORTS.has(body.transportType as McpTransportType)
        ? (body.transportType as McpTransportType)
        : undefined,
      authType: VALID_AUTHS.has(body.authType as McpAuthType)
        ? (body.authType as McpAuthType)
        : undefined,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      oauthClientId: typeof body.oauthClientId === 'string' ? body.oauthClientId : undefined,
      oauthClientSecret:
        typeof body.oauthClientSecret === 'string' && body.oauthClientSecret.trim()
          ? body.oauthClientSecret
          : undefined,
      oauthAuthorizeUrl:
        typeof body.oauthAuthorizeUrl === 'string' ? body.oauthAuthorizeUrl : undefined,
      oauthTokenUrl: typeof body.oauthTokenUrl === 'string' ? body.oauthTokenUrl : undefined,
      oauthScopes: typeof body.oauthScopes === 'string' ? body.oauthScopes : undefined,
      bearerToken:
        typeof body.bearerToken === 'string' && body.bearerToken.trim()
          ? body.bearerToken
          : undefined,
      customHeaders: sanitizeHeadersInput(body.customHeaders),
    });

    res.json({ server: updated });
  });

  app.delete('/api/mcp/servers/:id', async (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const user = resolveOrCreateMcpUser(req, res);
    await disconnectMcpServer(user.id, req.params.id);
    const deleted = deleteMcpServer(user.id, req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'MCP server not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Connection lifecycle: Connect, Disconnect, Reconnect, Test Connection
  app.post('/api/mcp/servers/:id/connect', async (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const user = resolveOrCreateMcpUser(req, res);
    const requestOrigin = getRequestBaseUrl(req);
    const result = await connectMcpServer(user.id, req.params.id, { requestOrigin });
    if (!result.server) {
      res.status(404).json({ error: result.error || 'MCP server not found.' });
      return;
    }
    if (result.needsOAuth) {
      const oauth = await startMcpOAuthFlow(req, res, user.id, req.params.id);
      if (oauth.ok && oauth.authorized) {
        const retried = await connectMcpServer(user.id, req.params.id, { requestOrigin });
        res.json(retried);
        return;
      }
      if (oauth.ok && oauth.authUrl) {
        res.json({ ...result, authUrl: oauth.authUrl });
        return;
      }
      res.json({
        ...result,
        needsOAuth: false,
        ok: false,
        error: oauth.error || result.error || 'Could not start OAuth authorization.',
      });
      return;
    }
    res.json(result);
  });

  app.post('/api/mcp/servers/:id/disconnect', async (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const user = resolveOrCreateMcpUser(req, res);
    const result = await disconnectMcpServer(user.id, req.params.id);
    if (!result.server) {
      res.status(404).json({ error: 'MCP server not found.' });
      return;
    }
    res.json(result);
  });

  app.post('/api/mcp/servers/:id/reconnect', async (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const user = resolveOrCreateMcpUser(req, res);
    const requestOrigin = getRequestBaseUrl(req);
    const result = await reconnectMcpServer(user.id, req.params.id, { requestOrigin });
    if (!result.server) {
      res.status(404).json({ error: result.error || 'MCP server not found.' });
      return;
    }
    if (result.needsOAuth) {
      const oauth = await startMcpOAuthFlow(req, res, user.id, req.params.id);
      if (oauth.ok && oauth.authorized) {
        const retried = await connectMcpServer(user.id, req.params.id, { requestOrigin });
        res.json(retried);
        return;
      }
      if (oauth.ok && oauth.authUrl) {
        res.json({ ...result, authUrl: oauth.authUrl });
        return;
      }
      res.json({
        ...result,
        needsOAuth: false,
        ok: false,
        error: oauth.error || result.error || 'Could not start OAuth authorization.',
      });
      return;
    }
    res.json(result);
  });

  app.post('/api/mcp/servers/:id/test', async (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const user = resolveOrCreateMcpUser(req, res);
    const requestOrigin = getRequestBaseUrl(req);
    const result = await testMcpServerConnection(user.id, req.params.id, { requestOrigin });
    if (!result.server) {
      res.status(404).json({ error: result.error || 'MCP server not found.' });
      return;
    }
    if (result.needsOAuth) {
      const oauth = await startMcpOAuthFlow(req, res, user.id, req.params.id);
      if (oauth.ok && oauth.authorized) {
        const retried = await testMcpServerConnection(user.id, req.params.id, { requestOrigin });
        res.json(retried);
        return;
      }
      if (oauth.ok && oauth.authUrl) {
        res.json({ ...result, authUrl: oauth.authUrl });
        return;
      }
      res.json({
        ...result,
        needsOAuth: false,
        ok: false,
        error: oauth.error || result.error || 'Could not start OAuth authorization.',
      });
      return;
    }
    res.json(result);
  });

  // OAuth 2.0 PKCE start, callback, and token revocation
  app.post('/api/mcp/servers/:id/oauth/start', async (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const user = resolveOrCreateMcpUser(req, res);
    const result = await startMcpOAuthFlow(req, res, user.id, req.params.id);
    if (!result.ok && result.error === 'MCP server not found for current user.') {
      res.status(404).json(result);
      return;
    }
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.get(
    [
      '/api/mcp/oauth/callback',
      '/api/mcp/oauth/callback/',
      '/auth/mcp/callback',
      '/auth/mcp/callback/',
    ],
    async (req: Request, res: Response) => {
      try {
        const outcome = await completeMcpOAuthCallback(req, res);
        if (outcome.ok && outcome.userId && outcome.serverId) {
          // Connect and discover tools synchronously before returning callback HTML so UI & external browsers see final state immediately
          const conn = await connectMcpServer(outcome.userId, outcome.serverId, {
            requestOrigin: getRequestBaseUrl(req),
          }).catch((err) => ({
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to connect after OAuth.',
          }));
        res
          .status(200)
          .type('html')
          .send(
            renderMcpOAuthCallbackHtml({
              ok: true,
              serverId: outcome.serverId,
              connectNote: !conn.ok
                ? `OAuth authorized and tokens saved. Connection note: ${
                    conn.error || 'Click Connect in Kitsu to finish tool discovery.'
                  }`
                : undefined,
            })
          );
        return;
      }
      res
        .status(outcome.ok ? 200 : 400)
        .type('html')
        .send(
          renderMcpOAuthCallbackHtml({
            ok: outcome.ok,
            serverId: outcome.serverId,
            error: outcome.error,
          })
        );
      } catch (err) {
        res
          .status(500)
          .type('html')
          .send(
            renderMcpOAuthCallbackHtml({
              ok: false,
              error: err instanceof Error ? err.message : 'Unexpected OAuth callback error.',
            })
          );
      }
    }
  );

  app.post('/api/mcp/servers/:id/credentials/revoke', async (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const user = resolveOrCreateMcpUser(req, res);
    const existing = getMcpServerPublic(user.id, req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'MCP server not found.' });
      return;
    }
    await disconnectMcpServer(user.id, req.params.id);
    clearMcpCredentials(user.id, req.params.id, 'all');
    const updated = updateMcpServer(user.id, req.params.id, {
      status: 'disconnected',
      lastError: '',
    });
    res.json({ ok: true, server: updated });
  });

  // Discovered Tools, Permissions & Manual Execution
  app.get('/api/mcp/tools', (req: Request, res: Response) => {
    const user = resolveOrCreateMcpUser(req, res);
    const serverId = typeof req.query.serverId === 'string' ? req.query.serverId : undefined;
    res.json({ tools: listMcpTools(user.id, serverId) });
  });

  app.patch('/api/mcp/tools/:toolId', (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const user = resolveOrCreateMcpUser(req, res);
    const body = (req.body || {}) as Record<string, unknown>;

    let permission: McpToolPermission | undefined;
    if (body.permission !== undefined) {
      if (!VALID_PERMISSIONS.has(body.permission as McpToolPermission)) {
        res.status(400).json({ error: 'Invalid permission. Must be allow, ask, or deny.' });
        return;
      }
      permission = body.permission as McpToolPermission;
    }

    const updated = updateMcpToolSettings(user.id, req.params.toolId, {
      permission,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'MCP tool not found.' });
      return;
    }
    res.json({ tool: updated });
  });

  app.post('/api/mcp/tools/:toolId/execute', async (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const user = resolveOrCreateMcpUser(req, res);
    const tool = getMcpToolById(user.id, req.params.toolId);
    if (!tool) {
      res.status(404).json({ error: 'MCP tool not found.' });
      return;
    }
    const args =
      req.body?.arguments && typeof req.body.arguments === 'object' && !Array.isArray(req.body.arguments)
        ? (req.body.arguments as Record<string, unknown>)
        : {};
    const result = await executeMcpTool(user.id, {
      serverId: tool.serverId,
      toolName: tool.toolName,
      args,
      source: 'manual_test',
    });
    res.json(result);
  });

  // Execution Logs & Confirmations
  app.get('/api/mcp/logs', (req: Request, res: Response) => {
    const user = resolveOrCreateMcpUser(req, res);
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 80;
    const serverId = typeof req.query.serverId === 'string' ? req.query.serverId : undefined;
    res.json({
      logs: listMcpExecutionLogs(user.id, Number.isFinite(limit) ? limit : 80, serverId),
    });
  });

  app.get('/api/mcp/confirmations', (req: Request, res: Response) => {
    const user = resolveOrCreateMcpUser(req, res);
    const includeResolved = req.query.all === 'true' || req.query.all === '1';
    res.json({ confirmations: listMcpPendingConfirmations(user.id, includeResolved) });
  });

  app.post('/api/mcp/confirmations/:id/resolve', async (req: Request, res: Response) => {
    if (!enforceMcpOriginGuard(req, res)) return;
    const user = resolveOrCreateMcpUser(req, res);
    const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
    if (!decision) {
      res.status(400).json({ error: 'decision must be "approve" or "reject".' });
      return;
    }
    const result = await resolveMcpToolConfirmation(user.id, req.params.id, decision);
    if (!result.confirmation) {
      res.status(404).json({ error: result.error || 'Confirmation not found.' });
      return;
    }
    res.json(result);
  });
}
