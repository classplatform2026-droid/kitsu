import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';

export type ThirdPartyOAuthProvider = 'github' | 'notion' | 'slack' | 'discord';

interface ProviderSpec {
  id: ThirdPartyOAuthProvider;
  label: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  scopeSeparator: string;
  tokenAuthStyle: 'body' | 'basic';
}

const PROVIDER_SPECS: Record<ThirdPartyOAuthProvider, ProviderSpec> = {
  github: {
    id: 'github',
    label: 'GitHub',
    clientIdEnv: 'GITHUB_CLIENT_ID',
    clientSecretEnv: 'GITHUB_CLIENT_SECRET',
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scopes: ['read:user', 'repo'],
    scopeSeparator: ' ',
    tokenAuthStyle: 'body',
  },
  notion: {
    id: 'notion',
    label: 'Notion',
    clientIdEnv: 'NOTION_CLIENT_ID',
    clientSecretEnv: 'NOTION_CLIENT_SECRET',
    authorizeUrl: 'https://api.notion.com/v1/oauth/authorize',
    tokenUrl: 'https://api.notion.com/v1/oauth/token',
    scopes: [],
    scopeSeparator: ' ',
    tokenAuthStyle: 'basic',
  },
  slack: {
    id: 'slack',
    label: 'Slack',
    clientIdEnv: 'SLACK_CLIENT_ID',
    clientSecretEnv: 'SLACK_CLIENT_SECRET',
    authorizeUrl: 'https://slack.com/oauth/v2/authorize',
    tokenUrl: 'https://slack.com/api/oauth.v2.access',
    scopes: ['channels:read', 'groups:read', 'users:read'],
    scopeSeparator: ',',
    tokenAuthStyle: 'body',
  },
  discord: {
    id: 'discord',
    label: 'Discord',
    clientIdEnv: 'DISCORD_CLIENT_ID',
    clientSecretEnv: 'DISCORD_CLIENT_SECRET',
    authorizeUrl: 'https://discord.com/oauth2/authorize',
    tokenUrl: 'https://discord.com/api/oauth2/token',
    scopes: ['identify', 'guilds'],
    scopeSeparator: ' ',
    tokenAuthStyle: 'body',
  },
};

const STATE_COOKIE_NAME = 'kitsu_3p_oauth_nonce';
const SESSION_COOKIE_NAME = 'kitsu_3p_oauth_session';
const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 2000;

interface PendingStateEntry {
  provider: ThirdPartyOAuthProvider;
  nonceHash: string;
  expiresAt: number;
}

interface StoredProviderToken {
  accessToken: string;
  accountLabel: string;
  connectedAt: string;
}

interface SessionEntry {
  providers: Partial<Record<ThirdPartyOAuthProvider, StoredProviderToken>>;
  expiresAt: number;
}

const g = globalThis as typeof globalThis & {
  __kitsu3pPendingStates?: Map<string, PendingStateEntry>;
  __kitsu3pSessions?: Map<string, SessionEntry>;
};

const pendingStates: Map<string, PendingStateEntry> = (g.__kitsu3pPendingStates ??= new Map());
const sessions: Map<string, SessionEntry> = (g.__kitsu3pSessions ??= new Map());

function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

function getRedirectUri(): string {
  return `${getAppUrl()}/auth/callback`;
}

function isAllowedOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return false;
  try {
    return origin === new URL(getAppUrl()).origin;
  } catch {
    return false;
  }
}

function isSecureCookieContext(): boolean {
  return getAppUrl().startsWith('https://');
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function parseProvider(raw: string): ThirdPartyOAuthProvider | null {
  if (raw === 'github' || raw === 'notion' || raw === 'slack' || raw === 'discord') {
    return raw;
  }
  return null;
}

function getProviderCreds(spec: ProviderSpec): { clientId: string; clientSecret: string } | null {
  const clientId = (process.env[spec.clientIdEnv] || '').trim();
  const clientSecret = (process.env[spec.clientSecretEnv] || '').trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function cleanupExpired() {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt <= now) pendingStates.delete(k);
  }
  for (const [k, v] of sessions.entries()) {
    if (v.expiresAt <= now) sessions.delete(k);
  }
}

function getOrCreateSessionId(req: Request, res: Response): string {
  cleanupExpired();
  const existing = typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
    ? req.cookies[SESSION_COOKIE_NAME]
    : '';
  if (existing && sessions.has(existing)) {
    const entry = sessions.get(existing)!;
    entry.expiresAt = Date.now() + SESSION_TTL_MS;
    return existing;
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldest = sessions.keys().next().value;
    if (!oldest) break;
    sessions.delete(oldest);
  }
  const sid = existing && existing.length >= 24 ? existing : crypto.randomBytes(32).toString('hex');
  sessions.set(sid, { providers: {}, expiresAt: Date.now() + SESSION_TTL_MS });
  const secure = isSecureCookieContext();
  res.cookie(SESSION_COOKIE_NAME, sid, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS,
  });
  return sid;
}

function getExistingSession(req: Request): SessionEntry | null {
  cleanupExpired();
  const sid = typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
    ? req.cookies[SESSION_COOKIE_NAME]
    : '';
  if (!sid) return null;
  return sessions.get(sid) || null;
}

function renderCallbackHtml(payload: {
  type: 'OAUTH_AUTH_SUCCESS' | 'OAUTH_AUTH_ERROR';
  provider?: string;
  error?: string;
}): string {
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const text =
    payload.type === 'OAUTH_AUTH_SUCCESS'
      ? `${payload.provider ? `${payload.provider} connected.` : 'Connected.'} You can close this window.`
      : payload.error || 'Authorization failed. Please close this window and try again.';
  const escapedText = text.replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch)
  );
  return `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Kitsu Connect</title></head>
  <body style="font-family:system-ui,sans-serif;background:#111318;color:#E8F0FF;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
    <div>
      <p style="font-size:14px;">${escapedText}</p>
      <script>
        (function () {
          try {
            if (window.opener) {
              window.opener.postMessage(${safeJson}, window.location.origin);
              window.close();
            } else {
              window.location.href = '/';
            }
          } catch (e) {}
        })();
      </script>
    </div>
  </body>
</html>`;
}

async function fetchAccountLabel(
  provider: ThirdPartyOAuthProvider,
  accessToken: string,
  rawTokenData: Record<string, unknown>
): Promise<string> {
  try {
    if (provider === 'github') {
      const r = await fetch('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Kitsu-Connect',
        },
      });
      if (r.ok) {
        const u = (await r.json()) as { login?: string; name?: string };
        return u.login ? `@${u.login}` : u.name || 'GitHub account';
      }
    } else if (provider === 'notion') {
      const ws = typeof rawTokenData.workspace_name === 'string' ? rawTokenData.workspace_name : '';
      return ws || 'Notion workspace';
    } else if (provider === 'slack') {
      const team = rawTokenData.team as { name?: string } | undefined;
      return team?.name || 'Slack workspace';
    } else if (provider === 'discord') {
      const r = await fetch('https://discord.com/api/v10/users/@me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (r.ok) {
        const u = (await r.json()) as { username?: string; global_name?: string };
        return u.global_name || u.username || 'Discord account';
      }
    }
  } catch {
    // ignore label lookup error
  }
  return PROVIDER_SPECS[provider].label;
}

export interface ConnectItemPreview {
  id: string;
  title: string;
  subtitle: string;
  url?: string;
}

async function fetchLiveProviderData(
  provider: ThirdPartyOAuthProvider,
  accessToken: string
): Promise<{ ok: boolean; items: ConnectItemPreview[]; error?: string }> {
  if (provider === 'github') {
    const r = await fetch(
      'https://api.github.com/user/repos?sort=updated&per_page=10',
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Kitsu-Connect',
        },
      }
    );
    if (!r.ok) return { ok: false, items: [], error: `GitHub API returned ${r.status}` };
    const repos = (await r.json()) as Array<{
      id: number;
      full_name: string;
      description?: string | null;
      private?: boolean;
      html_url?: string;
    }>;
    return {
      ok: true,
      items: repos.map((repo) => ({
        id: String(repo.id),
        title: repo.full_name,
        subtitle: repo.description || (repo.private ? 'Private repository' : 'Public repository'),
        url: repo.html_url,
      })),
    };
  }

  if (provider === 'notion') {
    const r = await fetch('https://api.notion.com/v1/search', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Notion-Version': '2022-06-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ page_size: 10 }),
    });
    if (!r.ok) return { ok: false, items: [], error: `Notion API returned ${r.status}` };
    const data = (await r.json()) as {
      results?: Array<{
        id: string;
        object: string;
        url?: string;
        properties?: Record<string, { title?: Array<{ plain_text?: string }> }>;
        title?: Array<{ plain_text?: string }>;
      }>;
    };
    const items: ConnectItemPreview[] = (data.results || []).map((item) => {
      let title = 'Untitled';
      if (Array.isArray(item.title) && item.title[0]?.plain_text) {
        title = item.title.map((t) => t.plain_text || '').join('');
      } else if (item.properties) {
        const titleProp = Object.values(item.properties).find(
          (p) => Array.isArray(p?.title) && p.title.length > 0
        );
        if (titleProp?.title) {
          title = titleProp.title.map((t) => t.plain_text || '').join('');
        }
      }
      return {
        id: item.id,
        title: title || 'Untitled',
        subtitle: item.object === 'database' ? 'Database' : 'Page',
        url: item.url,
      };
    });
    return { ok: true, items };
  }

  if (provider === 'slack') {
    const r = await fetch(
      'https://slack.com/api/conversations.list?types=public_channel,private_channel&limit=12',
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!r.ok) return { ok: false, items: [], error: `Slack API returned ${r.status}` };
    const data = (await r.json()) as {
      ok: boolean;
      error?: string;
      channels?: Array<{ id: string; name: string; num_members?: number; is_private?: boolean }>;
    };
    if (!data.ok) return { ok: false, items: [], error: data.error || 'Slack API error' };
    return {
      ok: true,
      items: (data.channels || []).map((ch) => ({
        id: ch.id,
        title: `#${ch.name}`,
        subtitle: `${ch.is_private ? 'Private' : 'Public'}${
          typeof ch.num_members === 'number' ? ` · ${ch.num_members} members` : ''
        }`,
      })),
    };
  }

  // discord
  const r = await fetch('https://discord.com/api/v10/users/@me/guilds', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!r.ok) return { ok: false, items: [], error: `Discord API returned ${r.status}` };
  const guilds = (await r.json()) as Array<{ id: string; name: string; owner?: boolean }>;
  return {
    ok: true,
    items: guilds.slice(0, 12).map((g) => ({
      id: g.id,
      title: g.name,
      subtitle: g.owner ? 'Owner' : 'Member',
    })),
  };
}

export function registerThirdPartyOAuthRoutes(app: Express): void {
  // Status overview (never returns tokens or secrets)
  app.get('/api/connect/oauth/status', (req: Request, res: Response) => {
    const session = getExistingSession(req);
    const providers: Record<
      ThirdPartyOAuthProvider,
      { configured: boolean; connected: boolean; accountLabel: string; connectedAt: string | null }
    > = {
      github: { configured: false, connected: false, accountLabel: '', connectedAt: null },
      notion: { configured: false, connected: false, accountLabel: '', connectedAt: null },
      slack: { configured: false, connected: false, accountLabel: '', connectedAt: null },
      discord: { configured: false, connected: false, accountLabel: '', connectedAt: null },
    };

    for (const id of Object.keys(PROVIDER_SPECS) as ThirdPartyOAuthProvider[]) {
      const spec = PROVIDER_SPECS[id];
      const tok = session?.providers[id];
      providers[id] = {
        configured: Boolean(getProviderCreds(spec)),
        connected: Boolean(tok?.accessToken),
        accountLabel: tok?.accountLabel || '',
        connectedAt: tok?.connectedAt || null,
      };
    }

    res.json({
      redirectUri: getRedirectUri(),
      providers,
    });
  });

  // Start popup OAuth flow — returns provider authorize URL directly
  app.get('/api/connect/oauth/:provider/url', (req: Request, res: Response) => {
    const provider = parseProvider(String(req.params.provider || ''));
    if (!provider) {
      res.status(404).json({ error: 'Unsupported OAuth provider.' });
      return;
    }
    const spec = PROVIDER_SPECS[provider];
    const creds = getProviderCreds(spec);
    if (!creds) {
      res.status(400).json({
        error: `${spec.label} OAuth is not configured yet. Set ${spec.clientIdEnv} and ${spec.clientSecretEnv} in Settings → Secrets.`,
      });
      return;
    }

    cleanupExpired();
    while (pendingStates.size >= MAX_PENDING_STATES) {
      const oldest = pendingStates.keys().next().value;
      if (!oldest) break;
      pendingStates.delete(oldest);
    }

    const state = crypto.randomBytes(32).toString('hex');
    const nonce = crypto.randomBytes(32).toString('hex');
    pendingStates.set(state, {
      provider,
      nonceHash: sha256Hex(nonce),
      expiresAt: Date.now() + STATE_TTL_MS,
    });

    const secure = isSecureCookieContext();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      httpOnly: true,
      secure,
      sameSite: secure ? 'none' : 'lax',
      path: '/auth/callback',
      maxAge: STATE_TTL_MS,
    });

    const params = new URLSearchParams({
      client_id: creds.clientId,
      redirect_uri: getRedirectUri(),
      response_type: 'code',
      state,
    });
    if (provider === 'notion') {
      params.set('owner', 'user');
    } else if (spec.scopes.length > 0) {
      params.set('scope', spec.scopes.join(spec.scopeSeparator));
    }

    res.json({ url: `${spec.authorizeUrl}?${params.toString()}` });
  });

  // Callback handler — register BOTH /auth/callback and /auth/callback/
  const handleCallback = async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
    const cookieNonce =
      typeof req.cookies?.[STATE_COOKIE_NAME] === 'string'
        ? req.cookies[STATE_COOKIE_NAME]
        : '';

    const secure = isSecureCookieContext();
    res.clearCookie(STATE_COOKIE_NAME, {
      httpOnly: true,
      secure,
      sameSite: secure ? 'none' : 'lax',
      path: '/auth/callback',
    });

    if (errorParam) {
      res
        .status(400)
        .type('html')
        .send(renderCallbackHtml({ type: 'OAUTH_AUTH_ERROR', error: `Authorization cancelled: ${errorParam}` }));
      return;
    }

    const entry = state ? pendingStates.get(state) : undefined;
    if (state) pendingStates.delete(state);

    if (!entry || entry.expiresAt <= Date.now() || !cookieNonce || !code) {
      res
        .status(400)
        .type('html')
        .send(renderCallbackHtml({ type: 'OAUTH_AUTH_ERROR', error: 'Invalid or expired sign-in state. Please try again.' }));
      return;
    }

    const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
    const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      res
        .status(400)
        .type('html')
        .send(renderCallbackHtml({ type: 'OAUTH_AUTH_ERROR', error: 'Browser verification failed. Please retry.' }));
      return;
    }

    const spec = PROVIDER_SPECS[entry.provider];
    const creds = getProviderCreds(spec);
    if (!creds) {
      res
        .status(400)
        .type('html')
        .send(renderCallbackHtml({ type: 'OAUTH_AUTH_ERROR', error: `${spec.label} OAuth credentials missing on server.` }));
      return;
    }

    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      let body: string;

      if (spec.tokenAuthStyle === 'basic') {
        const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
        headers['Authorization'] = `Basic ${basic}`;
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify({
          grant_type: 'authorization_code',
          code,
          redirect_uri: getRedirectUri(),
        });
      } else {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        const form = new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          code,
          redirect_uri: getRedirectUri(),
        });
        body = form.toString();
      }

      const tokenRes = await fetch(spec.tokenUrl, { method: 'POST', headers, body });
      const rawText = await tokenRes.text();
      let tokenJson: Record<string, unknown> = {};
      try {
        tokenJson = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        res
          .status(500)
          .type('html')
          .send(renderCallbackHtml({ type: 'OAUTH_AUTH_ERROR', error: `${spec.label} returned an invalid token response.` }));
        return;
      }

      const accessToken =
        typeof tokenJson.access_token === 'string' && tokenJson.access_token
          ? tokenJson.access_token
          : '';
      if (!tokenRes.ok || !accessToken) {
        const errMsg =
          typeof tokenJson.error_description === 'string'
            ? tokenJson.error_description
            : typeof tokenJson.error === 'string'
              ? tokenJson.error
              : `Could not exchange ${spec.label} code for access token.`;
        res
          .status(400)
          .type('html')
          .send(renderCallbackHtml({ type: 'OAUTH_AUTH_ERROR', error: errMsg }));
        return;
      }

      const accountLabel = await fetchAccountLabel(entry.provider, accessToken, tokenJson);
      const sid = getOrCreateSessionId(req, res);
      const session = sessions.get(sid);
      if (session) {
        session.providers[entry.provider] = {
          accessToken,
          accountLabel,
          connectedAt: new Date().toISOString(),
        };
      }

      res
        .status(200)
        .type('html')
        .send(renderCallbackHtml({ type: 'OAUTH_AUTH_SUCCESS', provider: spec.label }));
    } catch {
      res
        .status(500)
        .type('html')
        .send(renderCallbackHtml({ type: 'OAUTH_AUTH_ERROR', error: `Failed to reach ${spec.label}.` }));
    }
  };

  app.get('/auth/callback', (req, res) => {
    void handleCallback(req, res);
  });
  app.get('/auth/callback/', (req, res) => {
    void handleCallback(req, res);
  });

  // Live data preview (uses server-side session token)
  app.get('/api/connect/oauth/:provider/data', async (req: Request, res: Response) => {
    const provider = parseProvider(String(req.params.provider || ''));
    if (!provider) {
      res.status(404).json({ error: 'Unsupported OAuth provider.' });
      return;
    }
    const session = getExistingSession(req);
    const tok = session?.providers[provider];
    if (!tok?.accessToken) {
      res.status(401).json({ error: `${PROVIDER_SPECS[provider].label} is not connected.` });
      return;
    }
    try {
      const data = await fetchLiveProviderData(provider, tok.accessToken);
      if (!data.ok) {
        res.status(400).json({ error: data.error || 'Failed to load data.', items: [] });
        return;
      }
      res.json({ items: data.items, accountLabel: tok.accountLabel });
    } catch {
      res.status(500).json({ error: `Could not reach ${PROVIDER_SPECS[provider].label}.`, items: [] });
    }
  });

  // Disconnect (Origin-verified CSRF protection)
  app.post('/api/connect/oauth/:provider/disconnect', (req: Request, res: Response) => {
    if (!isAllowedOrigin(req)) {
      res.status(403).json({ error: 'Forbidden origin.' });
      return;
    }
    const provider = parseProvider(String(req.params.provider || ''));
    if (!provider) {
      res.status(404).json({ error: 'Unsupported OAuth provider.' });
      return;
    }
    const session = getExistingSession(req);
    if (session) {
      delete session.providers[provider];
    }
    res.json({ ok: true });
  });
}
