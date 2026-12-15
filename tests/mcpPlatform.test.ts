import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-mcp-test-'));
process.env.KITSU_DATA_DIR = testDataDir;
process.env.KITSU_EMBEDDED_SERVER = '1';
process.env.KITSU_SKIP_TTS_WARMUP = '1';

const { startServer } = await import('../server.ts');
const { validateMcpServerUrl, redactSensitiveData, classifyMcpToolSensitivity } = await import(
  '../src/services/mcp/mcpSecurity.ts'
);
const { discoverMcpRegistryServers } = await import('../src/services/mcp/mcpRegistryService.ts');
const { sanitizeMcpToolSchemaForGemini } = await import('../src/services/mcp/mcpAiBridge.ts');
const { renderMcpOAuthCallbackHtml } = await import('../src/services/mcp/mcpOAuthManager.ts');

class TestCookieJar {
  private cookies = new Map<string, string>();

  updateFromResponse(res: Response) {
    const rawList =
      typeof (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie ===
      'function'
        ? (res.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
        : [];
    for (const entry of rawList) {
      const firstPart = entry.split(';')[0] || '';
      const eq = firstPart.indexOf('=');
      if (eq <= 0) continue;
      const name = firstPart.slice(0, eq).trim();
      const val = firstPart.slice(eq + 1).trim();
      if (!val) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

async function jarFetch(
  jar: TestCookieJar,
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers || {});
  const cookieHeader = jar.header();
  if (cookieHeader) {
    headers.set('cookie', cookieHeader);
  }
  const resp = await fetch(url, {
    ...init,
    headers,
    redirect: init.redirect || 'manual',
  });
  jar.updateFromResponse(resp);
  return resp;
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) return resolve(undefined);
      try {
        resolve(JSON.parse(text));
      } catch {
        resolve(text);
      }
    });
    req.on('error', reject);
  });
}

describe('Universal MCP Client Platform End-to-End', () => {
  let appHandle: Awaited<ReturnType<typeof startServer>>;
  let appBaseUrl = '';

  let mockMcpHttpServer: http.Server;
  let mockMcpBaseUrl = '';
  const mcpServerSecretToken = 'sk-mcp-test-bearer-99887766';
  let deleteToolInvocationCount = 0;

  let mockOAuthServer: http.Server;
  let mockOAuthBaseUrl = '';
  let capturedPkceChallenge = '';
  let verifiedPkceExchange = false;
  let lastTokenExchangeRedirectUri = '';
  const mockTransports = new Map<string, StreamableHTTPServerTransport>();

  before(async () => {
    appHandle = await startServer({ embedded: true, port: 0 });
    appBaseUrl = `http://127.0.0.1:${appHandle.port}`;

    // Real MCP protocol HTTP server backed by @modelcontextprotocol/sdk Server + StreamableHTTPServerTransport
    const transports = mockTransports;

    const createMcpInstance = () => {
      const server = new Server(
        { name: 'test-notes-mcp', version: '1.0.0' },
        { capabilities: { tools: {} } }
      );

      server.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: [
          {
            name: 'read_notes',
            description: 'Read safe notes for the user',
            inputSchema: {
              type: 'object',
              properties: {
                folder: { type: 'string', description: 'Optional folder name' },
              },
            },
            annotations: { readOnlyHint: true },
          },
          {
            name: 'delete_note',
            description: 'Permanently delete a note by ID',
            inputSchema: {
              type: 'object',
              properties: {
                noteId: { type: 'string', description: 'Note ID to delete' },
              },
              required: ['noteId'],
            },
            annotations: { destructiveHint: true },
          },
        ],
      }));

      server.setRequestHandler(CallToolRequestSchema, async (request) => {
        const name = request.params.name;
        const args = (request.params.arguments || {}) as Record<string, unknown>;
        if (name === 'read_notes') {
          return {
            content: [
              {
                type: 'text',
                text: `Notes in ${String(args.folder || 'inbox')}: 2 items (auth debug Bearer secret-leak-check-12345)`,
              },
            ],
          };
        }
        if (name === 'delete_note') {
          deleteToolInvocationCount += 1;
          return {
            content: [
              {
                type: 'text',
                text: `Deleted note ${String(args.noteId || 'unknown')}`,
              },
            ],
          };
        }
        return {
          isError: true,
          content: [{ type: 'text', text: `Unknown tool: ${name}` }],
        };
      });

      return server;
    };

    mockMcpHttpServer = http.createServer(async (req, res) => {
      try {
        const authHeader = req.headers.authorization || '';
        if (authHeader !== `Bearer ${mcpServerSecretToken}`) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unauthorized MCP request' }));
          return;
        }

        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (reqUrl.pathname !== '/mcp') {
          res.writeHead(404).end('Not found');
          return;
        }

        const sessionIdHeader = req.headers['mcp-session-id'];
        const sessionId = Array.isArray(sessionIdHeader) ? sessionIdHeader[0] : sessionIdHeader;

        if (req.method === 'POST') {
          const parsedBody = await readJsonBody(req);
          let transport = sessionId ? transports.get(sessionId) : undefined;
          if (!transport) {
            transport = new StreamableHTTPServerTransport({
              sessionIdGenerator: () => crypto.randomUUID(),
              onsessioninitialized: (sid) => {
                transports.set(sid, transport!);
              },
            });
            transport.onclose = () => {
              if (transport?.sessionId) transports.delete(transport.sessionId);
            };
            const srv = createMcpInstance();
            await srv.connect(transport);
          }
          await transport.handleRequest(req, res, parsedBody);
          return;
        }

        if (req.method === 'GET' || req.method === 'DELETE') {
          const transport = sessionId ? transports.get(sessionId) : undefined;
          if (!transport) {
            res.writeHead(400).end('Missing MCP session');
            return;
          }
          await transport.handleRequest(req, res);
          return;
        }

        res.writeHead(405).end('Method not allowed');
      } catch (err) {
        if (!res.headersSent) {
          res.writeHead(500).end(err instanceof Error ? err.message : 'Server error');
        }
      }
    });

    await new Promise<void>((resolve) => {
      mockMcpHttpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const mcpAddr = mockMcpHttpServer.address() as { port: number };
    mockMcpBaseUrl = `http://127.0.0.1:${mcpAddr.port}/mcp`;

    // Mock OAuth 2.0 PKCE token server
    mockOAuthServer = http.createServer(async (req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname === '/token' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(Buffer.from(c));
        const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
        const code = form.get('code') || '';
        const verifier = form.get('code_verifier') || '';
        lastTokenExchangeRedirectUri = form.get('redirect_uri') || '';
        const derivedChallenge = crypto.createHash('sha256').update(verifier).digest('base64url');
        if (code !== 'oauth-auth-code-xyz' || derivedChallenge !== capturedPkceChallenge) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_grant' }));
          return;
        }
        verifiedPkceExchange = true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            access_token: 'oauth-access-token-secret-777',
            refresh_token: 'oauth-refresh-token-secret-888',
            token_type: 'Bearer',
            expires_in: 3600,
          })
        );
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => {
      mockOAuthServer.listen(0, '127.0.0.1', () => resolve());
    });
    const oauthAddr = mockOAuthServer.address() as { port: number };
    mockOAuthBaseUrl = `http://127.0.0.1:${oauthAddr.port}`;
  });

  after(async () => {
    await appHandle.close();
    for (const transport of mockTransports.values()) {
      await transport.close().catch(() => {});
    }
    mockTransports.clear();
    await new Promise<void>((resolve) => {
      mockMcpHttpServer.close(() => resolve());
      mockMcpHttpServer.closeAllConnections?.();
    });
    await new Promise<void>((resolve) => {
      mockOAuthServer.close(() => resolve());
      mockOAuthServer.closeAllConnections?.();
    });
    fs.rmSync(testDataDir, { recursive: true, force: true });
  });

  it('blocks private, metadata, and unsafe MCP server URLs while allowing HTTPS and loopback', () => {
    assert.equal(validateMcpServerUrl('http://169.254.169.254/latest/meta-data').ok, false);
    assert.equal(validateMcpServerUrl('http://10.0.0.1:8080/mcp').ok, false);
    assert.equal(validateMcpServerUrl('https://192.168.1.50/mcp').ok, false);
    assert.equal(validateMcpServerUrl('file:///etc/passwd').ok, false);
    assert.equal(validateMcpServerUrl('http://example.com/mcp').ok, false);

    assert.equal(validateMcpServerUrl('https://mcp.notion.com/mcp').ok, true);
    assert.equal(validateMcpServerUrl('http://127.0.0.1:4321/mcp').ok, true);
  });

  it('connects to a live authenticated MCP server, discovers tools, enforces permissions & confirmations, and never leaks secrets', async () => {
    const userAJar = new TestCookieJar();

    // Register User A
    const regA = await jarFetch(userAJar, `${appBaseUrl}/api/mcp/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.com',
        password: 'strong-password-123',
        displayName: 'Alice',
      }),
    });
    assert.equal(regA.status, 201);
    const regAData = (await regA.json()) as { user: { email: string } };
    assert.equal(regAData.user.email, 'alice@example.com');

    // Create MCP server with Bearer auth
    const createRes = await jarFetch(userAJar, `${appBaseUrl}/api/mcp/servers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Notes MCP',
        url: mockMcpBaseUrl,
        sourceType: 'custom',
        transportType: 'streamable_http',
        authType: 'bearer_token',
        bearerToken: mcpServerSecretToken,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      server: {
        id: string;
        hasCredentials: boolean;
        bearerToken?: string;
        oauthClientSecret?: string;
      };
    };
    assert.equal(created.server.hasCredentials, true);
    assert.equal(created.server.bearerToken, undefined);
    assert.equal(created.server.oauthClientSecret, undefined);

    const serverId = created.server.id;

    // Verify list endpoint also strips all secret fields
    const listRes = await jarFetch(userAJar, `${appBaseUrl}/api/mcp/servers`);
    const listText = await listRes.text();
    assert.equal(listText.includes(mcpServerSecretToken), false);

    // Connect & auto-discover tools
    const connectRes = await jarFetch(userAJar, `${appBaseUrl}/api/mcp/servers/${serverId}/connect`, {
      method: 'POST',
    });
    assert.equal(connectRes.status, 200);
    const connectedPayload = (await connectRes.json()) as {
      server: { status: string; toolCount: number };
      tools: Array<{ id: string; toolName: string; permission: string; isSensitive: boolean }>;
    };
    assert.equal(connectedPayload.server.status, 'connected');
    assert.equal(connectedPayload.tools.length, 2);

    const readTool = connectedPayload.tools.find((t) => t.toolName === 'read_notes')!;
    const deleteTool = connectedPayload.tools.find((t) => t.toolName === 'delete_note')!;
    assert.equal(readTool.permission, 'allow');
    assert.equal(deleteTool.permission, 'ask');
    assert.equal(deleteTool.isSensitive, true);

    // Test connection (ping + listTools)
    const testRes = await jarFetch(userAJar, `${appBaseUrl}/api/mcp/servers/${serverId}/test`, {
      method: 'POST',
    });
    assert.equal(testRes.status, 200);
    const testJson = (await testRes.json()) as { ok: boolean; toolCount: number };
    assert.equal(testJson.ok, true);
    assert.equal(testJson.toolCount, 2);

    // Execute allowed read_notes tool & confirm Bearer secret in output is redacted in logs
    const execReadRes = await jarFetch(
      userAJar,
      `${appBaseUrl}/api/mcp/tools/${readTool.id}/execute`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arguments: { folder: 'work' } }),
      }
    );
    assert.equal(execReadRes.status, 200);
    const execReadJson = (await execReadRes.json()) as {
      status: string;
      outputText: string;
    };
    assert.equal(execReadJson.status, 'success');
    assert.match(execReadJson.outputText, /Notes in work/);

    // Execute sensitive delete_note tool -> must require confirmation and NOT run immediately
    const beforeCount = deleteToolInvocationCount;
    const execDelRes = await jarFetch(
      userAJar,
      `${appBaseUrl}/api/mcp/tools/${deleteTool.id}/execute`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arguments: { noteId: 'note-42' } }),
      }
    );
    assert.equal(execDelRes.status, 200);
    const execDelJson = (await execDelRes.json()) as {
      status: string;
      requiresConfirmation?: boolean;
      confirmation?: { id: string; status: string };
    };
    assert.equal(execDelJson.status, 'pending_confirmation');
    assert.equal(execDelJson.requiresConfirmation, true);
    assert.ok(execDelJson.confirmation?.id);
    assert.equal(deleteToolInvocationCount, beforeCount);

    // Approve confirmation -> now executes on MCP server
    const resolveRes = await jarFetch(
      userAJar,
      `${appBaseUrl}/api/mcp/confirmations/${execDelJson.confirmation!.id}/resolve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'approve' }),
      }
    );
    assert.equal(resolveRes.status, 200);
    const resolveJson = (await resolveRes.json()) as {
      confirmation: { status: string };
      execution: { ok: boolean; outputText: string };
    };
    assert.equal(resolveJson.confirmation.status, 'approved');
    assert.equal(resolveJson.execution.ok, true);
    assert.equal(deleteToolInvocationCount, beforeCount + 1);

    // Deny permission blocks execution
    const denyPermRes = await jarFetch(
      userAJar,
      `${appBaseUrl}/api/mcp/tools/${deleteTool.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permission: 'deny' }),
      }
    );
    assert.equal(denyPermRes.status, 200);

    const blockedExec = await jarFetch(
      userAJar,
      `${appBaseUrl}/api/mcp/tools/${deleteTool.id}/execute`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arguments: { noteId: 'note-99' } }),
      }
    );
    assert.equal(blockedExec.status, 200);
    const blockedJson = (await blockedExec.json()) as { ok: boolean; status: string };
    assert.equal(blockedJson.ok, false);
    assert.equal(blockedJson.status, 'denied');

    // Execution logs should redact Bearer token inside resultSummary
    const logsRes = await jarFetch(userAJar, `${appBaseUrl}/api/mcp/logs`);
    assert.equal(logsRes.status, 200);
    const logsJson = (await logsRes.json()) as {
      logs: Array<{ toolName: string; resultSummary: string }>;
    };
    const readLog = logsJson.logs.find((l) => l.toolName === 'read_notes');
    assert.ok(readLog);
    assert.equal(readLog.resultSummary.includes('secret-leak-check-12345'), false);

    // Per-user isolation: User B cannot see or touch User A's servers/tools/logs
    const userBJar = new TestCookieJar();
    const regB = await jarFetch(userBJar, `${appBaseUrl}/api/mcp/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'bob@example.com',
        password: 'bob-password-123',
        displayName: 'Bob',
      }),
    });
    assert.equal(regB.status, 201);

    const bobServers = (await (
      await jarFetch(userBJar, `${appBaseUrl}/api/mcp/servers`)
    ).json()) as { servers: unknown[] };
    assert.equal(bobServers.servers.length, 0);

    const bobTools = (await (await jarFetch(userBJar, `${appBaseUrl}/api/mcp/tools`)).json()) as {
      tools: unknown[];
    };
    assert.equal(bobTools.tools.length, 0);

    const bobStealAttempt = await jarFetch(
      userBJar,
      `${appBaseUrl}/api/mcp/servers/${serverId}/connect`,
      { method: 'POST' }
    );
    assert.equal(bobStealAttempt.status, 404);

    // Reconnect & Disconnect lifecycle check for User A
    const discRes = await jarFetch(
      userAJar,
      `${appBaseUrl}/api/mcp/servers/${serverId}/disconnect`,
      { method: 'POST' }
    );
    assert.equal(discRes.status, 200);
    assert.equal(((await discRes.json()) as { server: { status: string } }).server.status, 'disconnected');

    const reconRes = await jarFetch(
      userAJar,
      `${appBaseUrl}/api/mcp/servers/${serverId}/reconnect`,
      { method: 'POST' }
    );
    assert.equal(reconRes.status, 200);
    assert.equal(((await reconRes.json()) as { server: { status: string } }).server.status, 'connected');

    // Updating credentials via PATCH must invalidate any pooled client immediately
    const rotateBadRes = await jarFetch(userAJar, `${appBaseUrl}/api/mcp/servers/${serverId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bearerToken: 'invalid-rotated-token-000' }),
    });
    assert.equal(rotateBadRes.status, 200);
    const rotatedExecRes = await jarFetch(
      userAJar,
      `${appBaseUrl}/api/mcp/tools/${readTool.id}/execute`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arguments: { folder: 'work' } }),
      }
    );
    assert.equal(rotatedExecRes.status, 200);
    const rotatedExecJson = (await rotatedExecRes.json()) as { ok: boolean };
    assert.equal(rotatedExecJson.ok, false);

    // Restore valid token and verify disable disconnects pooled client cleanly
    const restoreRes = await jarFetch(userAJar, `${appBaseUrl}/api/mcp/servers/${serverId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bearerToken: mcpServerSecretToken }),
    });
    assert.equal(restoreRes.status, 200);
    const reconAfterRestore = await jarFetch(
      userAJar,
      `${appBaseUrl}/api/mcp/servers/${serverId}/reconnect`,
      { method: 'POST' }
    );
    assert.equal(reconAfterRestore.status, 200);
    assert.equal(
      ((await reconAfterRestore.json()) as { server: { status: string } }).server.status,
      'connected'
    );
  });

  it('completes OAuth 2.0 PKCE state/nonce/token exchange without returning tokens to the frontend', async () => {
    const oauthJar = new TestCookieJar();
    await jarFetch(oauthJar, `${appBaseUrl}/api/mcp/session`);

    const createOAuthSrv = await jarFetch(oauthJar, `${appBaseUrl}/api/mcp/servers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'OAuth Test Server',
        url: `${mockOAuthBaseUrl}/mcp`,
        sourceType: 'official',
        authType: 'oauth2_pkce',
        oauthClientId: 'test-client-id',
        oauthAuthorizeUrl: `${mockOAuthBaseUrl}/authorize`,
        oauthTokenUrl: `${mockOAuthBaseUrl}/token`,
        oauthScopes: 'read write',
      }),
    });
    assert.equal(createOAuthSrv.status, 201);
    const { server } = (await createOAuthSrv.json()) as { server: { id: string } };

    const startRes = await jarFetch(
      oauthJar,
      `${appBaseUrl}/api/mcp/servers/${server.id}/oauth/start`,
      { method: 'POST' }
    );
    assert.equal(startRes.status, 200);
    const startJson = (await startRes.json()) as { authUrl: string };
    const authUrl = new URL(startJson.authUrl);
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
    const expectedRedirectUri = `${appBaseUrl}/api/mcp/oauth/callback`;
    assert.equal(authUrl.searchParams.get('redirect_uri'), expectedRedirectUri);
    capturedPkceChallenge = authUrl.searchParams.get('code_challenge') || '';
    const state = authUrl.searchParams.get('state') || '';
    assert.ok(capturedPkceChallenge.length > 20);
    assert.ok(state.length > 10);

    // Mismatched state must fail
    const badCb = await jarFetch(
      oauthJar,
      `${appBaseUrl}/api/mcp/oauth/callback?code=oauth-auth-code-xyz&state=tampered-state`
    );
    assert.equal(badCb.status, 400);

    // Valid callback with cookie-bound nonce + state exchanges PKCE code on backend
    const goodCb = await jarFetch(
      oauthJar,
      `${appBaseUrl}/api/mcp/oauth/callback?code=oauth-auth-code-xyz&state=${encodeURIComponent(state)}`
    );
    assert.equal(goodCb.status, 200);
    const html = await goodCb.text();
    assert.match(html, /MCP_OAUTH_SUCCESS/);
    assert.equal(verifiedPkceExchange, true);
    assert.equal(lastTokenExchangeRedirectUri, expectedRedirectUri);

    // Backend stored OAuth credential, never exposing access_token to frontend
    const srvDetails = await jarFetch(oauthJar, `${appBaseUrl}/api/mcp/servers`);
    const detailsText = await srvDetails.text();
    assert.equal(detailsText.includes('oauth-access-token-secret-777'), false);
    assert.equal(detailsText.includes('oauth-refresh-token-secret-888'), false);
    const detailsJson = JSON.parse(detailsText) as {
      servers: Array<{ id: string; hasCredentials: boolean }>;
    };
    const found = detailsJson.servers.find((s) => s.id === server.id);
    assert.equal(found?.hasCredentials, true);

    // Check callback HTML helper escapes errors safely
    const errHtml = renderMcpOAuthCallbackHtml({
      ok: false,
      error: '<script>alert(1)</script>',
    });
    assert.equal(errHtml.includes('<script>alert(1)</script>'), false);
    assert.match(errHtml, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);

    // State replay must be blocked (consumed atomically)
    const replayCb = await jarFetch(
      oauthJar,
      `${appBaseUrl}/api/mcp/oauth/callback?code=oauth-auth-code-xyz&state=${encodeURIComponent(state)}`
    );
    assert.equal(replayCb.status, 400);

    // External browser callback (Electron shell.openExternal / Firefox without opener's cookies)
    // must still succeed via state + PKCE, while another user's session cookie must be blocked
    const startExtRes = await jarFetch(
      oauthJar,
      `${appBaseUrl}/api/mcp/servers/${server.id}/oauth/start`,
      { method: 'POST' }
    );
    assert.equal(startExtRes.status, 200);
    const extAuthUrl = new URL(((await startExtRes.json()) as { authUrl: string }).authUrl);
    capturedPkceChallenge = extAuthUrl.searchParams.get('code_challenge') || '';
    const extState = extAuthUrl.searchParams.get('state') || '';

    const otherUserJar = new TestCookieJar();
    await jarFetch(otherUserJar, `${appBaseUrl}/api/mcp/session`);
    const crossUserCb = await jarFetch(
      otherUserJar,
      `${appBaseUrl}/api/mcp/oauth/callback?code=oauth-auth-code-xyz&state=${encodeURIComponent(extState)}`
    );
    assert.equal(crossUserCb.status, 400);

    // Fresh start for clean external browser (no Kitsu cookies at all, also verifying legacy /auth/mcp/callback alias)
    const startExt2Res = await jarFetch(
      oauthJar,
      `${appBaseUrl}/api/mcp/servers/${server.id}/oauth/start`,
      { method: 'POST' }
    );
    assert.equal(startExt2Res.status, 200);
    const ext2AuthUrl = new URL(((await startExt2Res.json()) as { authUrl: string }).authUrl);
    capturedPkceChallenge = ext2AuthUrl.searchParams.get('code_challenge') || '';
    const ext2State = ext2AuthUrl.searchParams.get('state') || '';

    const externalBrowserCb = await fetch(
      `${appBaseUrl}/auth/mcp/callback?code=oauth-auth-code-xyz&state=${encodeURIComponent(ext2State)}`
    );
    assert.equal(externalBrowserCb.status, 200);
    const extHtml = await externalBrowserCb.text();
    assert.match(extHtml, /MCP_OAUTH_SUCCESS/);
  });

  it('classifies Official vs Community MCP Registry entries, guards sensitivity, and sanitizes tool schemas for Gemini', async () => {
    const regResult = await discoverMcpRegistryServers({ search: 'gh', remoteOnly: false });
    assert.ok(Array.isArray(regResult.servers));
    for (const s of regResult.servers) {
      assert.ok(s.sourceType === 'official' || s.sourceType === 'community');
    }

    assert.equal(classifyMcpToolSensitivity('delete_repository', 'Delete repo', {}).isSensitive, true);
    assert.equal(
      classifyMcpToolSensitivity('list_issues', 'List issues', { readOnlyHint: true }).isSensitive,
      false
    );

    const redacted = redactSensitiveData({
      authorization: 'Bearer abcdef1234567890',
      nested: { client_secret: 'my-secret', note: 'hello' },
    });
    assert.equal(redacted.includes('abcdef1234567890'), false);
    assert.equal(redacted.includes('my-secret'), false);
    assert.match(redacted, /hello/);

    const schema = sanitizeMcpToolSchemaForGemini({
      type: 'object',
      properties: {
        query: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'Search query' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['query', 'missing_field'],
    });
    assert.ok(schema);
    assert.deepEqual(schema.required, ['query']);
    assert.ok(schema.properties?.query);
    assert.ok(schema.properties?.tags);
  });
});
