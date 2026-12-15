import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import {
  auth,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
} from '@modelcontextprotocol/sdk/client/auth.js';
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import {
  clearMcpCredentials,
  consumeMcpOAuthState,
  getMcpCredentialsDecrypted,
  getMcpServerRow,
  saveMcpCredentials,
  saveMcpOAuthState,
  updateMcpServer,
  type RawMcpServerRow,
} from '../../../database/mcpDb.ts';
import { validateMcpServerUrl } from './mcpSecurity.ts';
import { getExistingMcpSessionUser, isHttpsRuntime } from './mcpUserSession.ts';

export const MCP_OAUTH_STATE_COOKIE = 'mcp_oauth_state_nonce';

interface PendingOAuthAttempt {
  userId: string;
  serverId: string;
  nonceHash: string;
  redirectUri: string;
  mode: 'sdk' | 'manual';
  expiresAt: number;
}

const g = globalThis as typeof globalThis & {
  __kitsuMcpPendingOAuth?: Map<string, PendingOAuthAttempt>;
};
if (!g.__kitsuMcpPendingOAuth) {
  g.__kitsuMcpPendingOAuth = new Map();
}

function cleanupExpiredOAuthStates(): void {
  const store = g.__kitsuMcpPendingOAuth!;
  const now = Date.now();
  for (const [key, item] of store.entries()) {
    if (item.expiresAt <= now) {
      store.delete(key);
    }
  }
  if (store.size > 500) {
    const oldest = Array.from(store.keys()).slice(0, store.size - 500);
    for (const k of oldest) store.delete(k);
  }
}

export function getRequestBaseUrl(req?: Request): string {
  if (req) {
    const forwardedHost = req.headers['x-forwarded-host'];
    const rawHost =
      (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) ||
      req.headers.host ||
      '';
    const cleanHost = rawHost.split(',')[0].trim();
    if (cleanHost) {
      const proto = isHttpsRuntime(req) ? 'https' : 'http';
      return `${proto}://${cleanHost}`;
    }
  }
  return 'http://127.0.0.1:3000';
}

export function getMcpOAuthRedirectUri(requestOrigin?: string): string {
  const cleanRequest = (requestOrigin || '').trim().replace(/\/+$/, '');
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const base = cleanRequest || configured || 'http://127.0.0.1:3000';
  return `${base}/api/mcp/oauth/callback`;
}

export function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

function issueOAuthStateBinding(
  req: Request,
  res: Response,
  params: { userId: string; serverId: string; redirectUri: string; mode: 'sdk' | 'manual' }
): string {
  cleanupExpiredOAuthStates();
  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(24).toString('base64url');
  const nonceHash = crypto.createHash('sha256').update(nonce).digest('hex');

  const expiresAt = Date.now() + 10 * 60 * 1000;
  const record: PendingOAuthAttempt = {
    userId: params.userId,
    serverId: params.serverId,
    nonceHash,
    redirectUri: params.redirectUri,
    mode: params.mode,
    expiresAt,
  };
  g.__kitsuMcpPendingOAuth!.set(state, record);
  try {
    saveMcpOAuthState({ state, ...record });
  } catch {
    // non-fatal if DB table unavailable in isolated unit call
  }

  const secure = isHttpsRuntime(req);
  res.cookie(MCP_OAUTH_STATE_COOKIE, nonce, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
    maxAge: 10 * 60 * 1000,
  });

  return state;
}

export class DbMcpOAuthClientProvider implements OAuthClientProvider {
  public capturedAuthUrl: string | null = null;
  private readonly userId: string;
  private readonly server: RawMcpServerRow;
  private readonly redirectUri: string;
  private readonly strictRedirectOrigin: boolean;
  private readonly stateGenerator?: () => string;

  constructor(params: {
    userId: string;
    server: RawMcpServerRow;
    redirectUri: string;
    strictRedirectOrigin?: boolean;
    stateGenerator?: () => string;
  }) {
    this.userId = params.userId;
    this.server = serverFromParams(params.server);
    this.redirectUri = params.redirectUri;
    this.strictRedirectOrigin = Boolean(params.strictRedirectOrigin);
    this.stateGenerator = params.stateGenerator;
  }

  get redirectUrl(): string {
    return this.redirectUri;
  }

  get clientMetadata(): OAuthClientMetadata {
    const creds = getMcpCredentialsDecrypted(this.userId, this.server.id);
    const hasSecret = Boolean(creds.clientSecret);
    return {
      client_name: 'Kitsu AI MCP Client',
      redirect_uris: [this.redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: hasSecret ? 'client_secret_post' : 'none',
      scope: this.server.oauth_scopes || undefined,
    };
  }

  state(): string {
    if (this.stateGenerator) {
      return this.stateGenerator();
    }
    return crypto.randomBytes(24).toString('base64url');
  }

  clientInformation(): OAuthClientInformationMixed | undefined {
    const creds = getMcpCredentialsDecrypted(this.userId, this.server.id);
    if (this.server.oauth_client_id) {
      const info: OAuthClientInformationMixed = {
        client_id: this.server.oauth_client_id,
      };
      if (creds.clientSecret) {
        (info as OAuthClientInformationMixed & { client_secret?: string }).client_secret = creds.clientSecret;
      }
      if (creds.issuer) {
        (info as OAuthClientInformationMixed & { issuer?: string }).issuer = creds.issuer;
      }
      return info;
    }

    if (creds.clientInfoJson) {
      try {
        const parsed = JSON.parse(creds.clientInfoJson) as OAuthClientInformationMixed & {
          client_secret?: string;
          redirect_uris?: unknown;
        };
        if (Array.isArray(parsed.redirect_uris) && parsed.redirect_uris.length > 0) {
          const registeredUris = parsed.redirect_uris.filter(
            (u): u is string => typeof u === 'string'
          );
          if (registeredUris.length > 0) {
            if (this.strictRedirectOrigin) {
              if (!registeredUris.includes(this.redirectUri)) {
                return undefined;
              }
            } else {
              const targetPath = new URL(this.redirectUri).pathname;
              const hasMatchingPath = registeredUris.some((u) => {
                try {
                  return new URL(u).pathname === targetPath;
                } catch {
                  return false;
                }
              });
              if (!hasMatchingPath) {
                return undefined;
              }
            }
          }
        }
        if (creds.clientSecret && !parsed.client_secret) {
          parsed.client_secret = creds.clientSecret;
        }
        return parsed;
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  saveClientInformation(clientInformation: OAuthClientInformationMixed): void {
    const infoWithSecret = clientInformation as OAuthClientInformationMixed & {
      client_secret?: string;
      issuer?: string;
    };
    const { client_secret, ...rest } = infoWithSecret;
    saveMcpCredentials(this.userId, this.server.id, {
      clientInfoJson: JSON.stringify(rest),
      clientSecret: client_secret || undefined,
      issuer: typeof infoWithSecret.issuer === 'string' ? infoWithSecret.issuer : undefined,
    });
  }

  tokens(): OAuthTokens | undefined {
    const creds = getMcpCredentialsDecrypted(this.userId, this.server.id);
    if (!creds.accessToken && !creds.refreshToken) return undefined;
    let expiresIn: number | undefined;
    if (creds.expiresAt) {
      const msRemaining = new Date(creds.expiresAt).getTime() - Date.now();
      expiresIn = Math.max(0, Math.floor(msRemaining / 1000));
    }
    return {
      access_token: creds.accessToken,
      token_type: creds.tokenType || 'Bearer',
      refresh_token: creds.refreshToken || undefined,
      scope: creds.scope || undefined,
      expires_in: expiresIn,
      ...(creds.issuer ? { issuer: creds.issuer } : {}),
    } as OAuthTokens;
  }

  saveTokens(tokens: OAuthTokens): void {
    const expiresAt =
      typeof tokens.expires_in === 'number' && Number.isFinite(tokens.expires_in)
        ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
        : null;
    const tokenWithIssuer = tokens as OAuthTokens & { issuer?: string };
    saveMcpCredentials(this.userId, this.server.id, {
      accessToken: tokens.access_token || '',
      refreshToken: tokens.refresh_token !== undefined ? tokens.refresh_token : undefined,
      tokenType: tokens.token_type || 'Bearer',
      scope: tokens.scope || '',
      issuer: typeof tokenWithIssuer.issuer === 'string' ? tokenWithIssuer.issuer : undefined,
      expiresAt,
    });
  }

  redirectToAuthorization(authorizationUrl: URL): void {
    this.capturedAuthUrl = authorizationUrl.toString();
  }

  saveCodeVerifier(codeVerifier: string): void {
    saveMcpCredentials(this.userId, this.server.id, { codeVerifier });
  }

  codeVerifier(): string {
    const creds = getMcpCredentialsDecrypted(this.userId, this.server.id);
    return creds.codeVerifier || '';
  }

  saveDiscoveryState(state: OAuthDiscoveryState): void {
    saveMcpCredentials(this.userId, this.server.id, {
      discoveryStateJson: JSON.stringify(state),
    });
  }

  discoveryState(): OAuthDiscoveryState | undefined {
    const creds = getMcpCredentialsDecrypted(this.userId, this.server.id);
    if (!creds.discoveryStateJson) return undefined;
    try {
      return JSON.parse(creds.discoveryStateJson) as OAuthDiscoveryState;
    } catch {
      return undefined;
    }
  }

  invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery'): void {
    if (scope === 'all') {
      clearMcpCredentials(this.userId, this.server.id, 'all');
    } else if (scope === 'tokens') {
      clearMcpCredentials(this.userId, this.server.id, 'tokens');
    } else if (scope === 'verifier') {
      clearMcpCredentials(this.userId, this.server.id, 'verifier');
    } else if (scope === 'client') {
      saveMcpCredentials(this.userId, this.server.id, { clientInfoJson: '', clientSecret: '' });
    } else if (scope === 'discovery') {
      saveMcpCredentials(this.userId, this.server.id, { discoveryStateJson: '' });
    }
  }
}

function serverFromParams(server: RawMcpServerRow): RawMcpServerRow {
  return server;
}

export async function startMcpOAuthFlow(
  req: Request,
  res: Response,
  userId: string,
  serverId: string
): Promise<{
  ok: boolean;
  authorized?: boolean;
  authUrl?: string;
  error?: string;
}> {
  const server = getMcpServerRow(userId, serverId);
  if (!server) {
    return { ok: false, error: 'MCP server not found for current user.' };
  }

  const urlCheck = validateMcpServerUrl(server.url);
  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.error };
  }

  const redirectUri = getMcpOAuthRedirectUri(getRequestBaseUrl(req));

  // Path A: Explicit OAuth 2.0 endpoints configured by user
  if (server.oauth_authorize_url && server.oauth_token_url) {
    const authUrlCheck = validateMcpServerUrl(server.oauth_authorize_url);
    const tokenUrlCheck = validateMcpServerUrl(server.oauth_token_url);
    if (!authUrlCheck.ok) return { ok: false, error: `Invalid Authorize URL: ${authUrlCheck.error}` };
    if (!tokenUrlCheck.ok) return { ok: false, error: `Invalid Token URL: ${tokenUrlCheck.error}` };
    if (!server.oauth_client_id) {
      return { ok: false, error: 'OAuth Client ID is required when using custom OAuth endpoints.' };
    }

    const state = issueOAuthStateBinding(req, res, { userId, serverId, redirectUri, mode: 'manual' });
    const { codeVerifier, codeChallenge } = createPkcePair();
    saveMcpCredentials(userId, serverId, { codeVerifier });

    const authorizeUrl = new URL(server.oauth_authorize_url);
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('client_id', server.oauth_client_id);
    authorizeUrl.searchParams.set('redirect_uri', redirectUri);
    authorizeUrl.searchParams.set('state', state);
    authorizeUrl.searchParams.set('code_challenge', codeChallenge);
    authorizeUrl.searchParams.set('code_challenge_method', 'S256');
    if (server.oauth_scopes.trim()) {
      authorizeUrl.searchParams.set('scope', server.oauth_scopes.trim());
    }

    updateMcpServer(userId, serverId, {
      authType: 'oauth2_pkce',
      status: 'pending_oauth',
      lastError: '',
    });

    return { ok: true, authUrl: authorizeUrl.toString() };
  }

  // Path B: Official MCP SDK OAuth 2.0 + PKCE + RFC 9728 / RFC 8414 / Dynamic Client Registration
  const provider = new DbMcpOAuthClientProvider({
    userId,
    server,
    redirectUri,
    strictRedirectOrigin: true,
    stateGenerator: () => issueOAuthStateBinding(req, res, { userId, serverId, redirectUri, mode: 'sdk' }),
  });

  try {
    const result = await auth(provider, {
      serverUrl: server.url,
      scope: server.oauth_scopes || undefined,
    });

    if (result === 'AUTHORIZED') {
      return { ok: true, authorized: true };
    }

    if (provider.capturedAuthUrl) {
      updateMcpServer(userId, serverId, {
        authType: 'oauth2_pkce',
        status: 'pending_oauth',
        lastError: '',
      });
      return { ok: true, authUrl: provider.capturedAuthUrl };
    }

    return {
      ok: false,
      error: 'Authorization server did not return an authorization redirect URL.',
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'OAuth discovery failed.';
    updateMcpServer(userId, serverId, {
      status: 'error',
      lastError: message,
    });
    return {
      ok: false,
      error: `${message}. If this server does not advertise .well-known OAuth metadata, configure Authorize URL, Token URL, and Client ID manually.`,
    };
  }
}

export async function completeMcpOAuthCallback(
  req: Request,
  res: Response
): Promise<{
  ok: boolean;
  serverId?: string;
  userId?: string;
  error?: string;
}> {
  const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
  const oauthErrorDesc =
    typeof req.query.error_description === 'string' ? req.query.error_description : '';
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';

  const secure = isHttpsRuntime(req);
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  const nonceCookie = cookies?.[MCP_OAUTH_STATE_COOKIE] || '';

  if (oauthError) {
    return { ok: false, error: oauthErrorDesc || `OAuth error: ${oauthError}` };
  }

  if (!state || !code) {
    return { ok: false, error: 'Missing OAuth authorization code or state parameter.' };
  }

  const memPending = g.__kitsuMcpPendingOAuth?.get(state);
  g.__kitsuMcpPendingOAuth?.delete(state);
  let dbPending: PendingOAuthAttempt | null = null;
  try {
    dbPending = consumeMcpOAuthState(state);
  } catch {
    dbPending = null;
  }
  const pending = memPending || dbPending;

  if (!pending || pending.expiresAt <= Date.now()) {
    return { ok: false, error: 'OAuth state expired or was already consumed. Please retry connecting.' };
  }

  if (nonceCookie) {
    res.clearCookie(MCP_OAUTH_STATE_COOKIE, {
      httpOnly: true,
      secure,
      sameSite: secure ? 'none' : 'lax',
      path: '/',
    });
    const actualNonceHash = crypto.createHash('sha256').update(nonceCookie).digest('hex');
    const expectedBuf = Buffer.from(pending.nonceHash, 'hex');
    const actualBuf = Buffer.from(actualNonceHash, 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      return { ok: false, error: 'OAuth state binding check failed.' };
    }
  } else {
    // External browser (e.g. Electron shell.openExternal / another browser profile) will not carry the opener's nonce cookie.
    // Enforce strict user isolation if a Kitsu session cookie is present on this browser.
    const sessionUser = getExistingMcpSessionUser(req);
    if (sessionUser && sessionUser.id !== pending.userId) {
      return { ok: false, error: 'OAuth callback belongs to a different Kitsu workspace account.' };
    }
  }

  const server = getMcpServerRow(pending.userId, pending.serverId);
  if (!server) {
    return { ok: false, error: 'MCP server no longer exists for this user.' };
  }

  const redirectUri = pending.redirectUri || getMcpOAuthRedirectUri(getRequestBaseUrl(req));

  try {
    if (pending.mode === 'manual' && server.oauth_token_url) {
      const creds = getMcpCredentialsDecrypted(pending.userId, server.id);
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: server.oauth_client_id,
        code_verifier: creds.codeVerifier,
      });
      if (creds.clientSecret) {
        body.set('client_secret', creds.clientSecret);
      }

      const tokenResp = await fetch(server.oauth_token_url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: body.toString(),
      });

      if (!tokenResp.ok) {
        const errBody = await tokenResp.text().catch(() => '');
        throw new Error(`Token endpoint returned HTTP ${tokenResp.status}: ${errBody.slice(0, 200)}`);
      }

      const tokenJson = (await tokenResp.json()) as {
        access_token?: string;
        refresh_token?: string;
        token_type?: string;
        scope?: string;
        expires_in?: number;
      };
      if (!tokenJson.access_token) {
        throw new Error('Token response did not include an access_token.');
      }

      const expiresAt =
        typeof tokenJson.expires_in === 'number' && Number.isFinite(tokenJson.expires_in)
          ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString()
          : null;

      saveMcpCredentials(pending.userId, server.id, {
        accessToken: tokenJson.access_token,
        refreshToken: tokenJson.refresh_token || '',
        tokenType: tokenJson.token_type || 'Bearer',
        scope: tokenJson.scope || server.oauth_scopes || '',
        codeVerifier: '',
        expiresAt,
      });
    } else {
      const provider = new DbMcpOAuthClientProvider({
        userId: pending.userId,
        server,
        redirectUri,
        strictRedirectOrigin: true,
      });
      const authOutcome = await auth(provider, {
        serverUrl: server.url,
        authorizationCode: code,
        scope: server.oauth_scopes || undefined,
      });
      if (authOutcome !== 'AUTHORIZED') {
        throw new Error('OAuth token exchange did not reach authorized state.');
      }
      saveMcpCredentials(pending.userId, server.id, { codeVerifier: '' });
    }

    updateMcpServer(pending.userId, server.id, {
      authType: 'oauth2_pkce',
      lastError: '',
    });

    return { ok: true, serverId: server.id, userId: pending.userId };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'OAuth token exchange failed.';
    updateMcpServer(pending.userId, server.id, {
      status: 'error',
      lastError: message,
    });
    return { ok: false, serverId: server.id, userId: pending.userId, error: message };
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderMcpOAuthCallbackHtml(params: {
  ok: boolean;
  serverId?: string;
  error?: string;
  connectNote?: string;
}): string {
  const payload = params.ok
    ? { type: 'MCP_OAUTH_SUCCESS', serverId: params.serverId || '' }
    : { type: 'MCP_OAUTH_ERROR', serverId: params.serverId || '', error: params.error || 'Authentication failed.' };
  const statusHeading = params.ok ? 'Authorization Successful' : 'Authorization Failed';
  const statusDetail = params.ok
    ? params.connectNote ||
      'Your MCP server credentials were securely saved on the server. You can close this window.'
    : params.error || 'Could not complete OAuth authorization.';

  const safeJsonPayload = JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Kitsu MCP Authorization</title>
  <style>
    body {
      margin: 0;
      font-family: system-ui, -apple-system, sans-serif;
      background: #111318;
      color: #F3F6FB;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
    }
    .card {
      max-width: 420px;
      padding: 24px;
      border-radius: 12px;
      background: #1D222B;
      border: 1px solid #2C3340;
      text-align: center;
    }
    h1 { font-size: 16px; margin: 0 0 8px; }
    p { font-size: 13px; color: #9DA9BD; line-height: 1.5; margin: 0 0 16px; }
    .ok { color: #42C98A; }
    .err { color: #F06D78; }
    button {
      background: #368BFF;
      color: #fff;
      border: none;
      border-radius: 8px;
      padding: 8px 16px;
      font-size: 13px;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="${params.ok ? 'ok' : 'err'}">${escapeHtml(statusHeading)}</h1>
    <p>${escapeHtml(statusDetail)}</p>
    <button onclick="window.close()">Close Window</button>
  </div>
  <script>
    (function () {
      var payload = ${safeJsonPayload};
      try {
        if (window.opener) {
          window.opener.postMessage(payload, window.location.origin);
        }
      } catch (e) {}
      if (payload.type === 'MCP_OAUTH_SUCCESS') {
        setTimeout(function () { window.close(); }, 600);
      }
    })();
  </script>
</body>
</html>`;
}
