import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import cookieParser from 'cookie-parser';
import express from 'express';
import { registerThirdPartyOAuthRoutes } from '../src/services/connect/thirdPartyOAuthRoutes.ts';
import { GOOGLE_APP_CATALOG, THIRD_PARTY_APP_CATALOG } from '../src/services/connect/appCatalog.ts';

describe('Connect Third-Party OAuth Routes & App Catalog', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    process.env['APP_URL'] = 'https://kitsu-test.example.run.app';
    delete process.env['GITHUB_CLIENT_ID'];
    delete process.env['GITHUB_CLIENT_SECRET'];
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    registerThirdPartyOAuthRoutes(app);
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('includes Google Workspace, YouTube, GitHub, Notion, Slack, and Discord in catalogs', () => {
    const googleIds = GOOGLE_APP_CATALOG.map((a) => a.id);
    assert.ok(googleIds.includes('gmail'));
    assert.ok(googleIds.includes('calendar'));
    assert.ok(googleIds.includes('drive'));
    assert.ok(googleIds.includes('docs'));
    assert.ok(googleIds.includes('sheets'));
    assert.ok(googleIds.includes('tasks'));
    assert.ok(googleIds.includes('youtube'));

    const thirdPartyIds = THIRD_PARTY_APP_CATALOG.map((a) => a.id);
    assert.ok(thirdPartyIds.includes('github'));
    assert.ok(thirdPartyIds.includes('notion'));
    assert.ok(thirdPartyIds.includes('slack'));
    assert.ok(thirdPartyIds.includes('discord'));
  });

  it('returns status with APP_URL-derived callback URL and never exposes secrets', async () => {
    const res = await fetch(`${baseUrl}/api/connect/oauth/status`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      redirectUri: string;
      providers: Record<string, { configured: boolean; connected: boolean }>;
    };
    assert.equal(data.redirectUri, 'https://kitsu-test.example.run.app/auth/callback');
    assert.equal(data.providers.github.configured, false);
    assert.equal(data.providers.github.connected, false);
  });

  it('returns 400 with env var guidance when provider credentials are missing', async () => {
    const res = await fetch(`${baseUrl}/api/connect/oauth/github/url`);
    assert.equal(res.status, 400);
    const data = (await res.json()) as { error: string };
    assert.match(data.error, /GITHUB_CLIENT_ID/);
    assert.match(data.error, /GITHUB_CLIENT_SECRET/);
  });

  it('rejects missing/mismatched Origin on cookie-authenticated disconnect mutations', async () => {
    const bad = await fetch(`${baseUrl}/api/connect/oauth/github/disconnect`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(bad.status, 403);

    const good = await fetch(`${baseUrl}/api/connect/oauth/github/disconnect`, {
      method: 'POST',
      headers: { Origin: 'https://kitsu-test.example.run.app' },
    });
    assert.equal(good.status, 200);
  });

  it('handles both /auth/callback and /auth/callback/ safely on invalid state', async () => {
    const r1 = await fetch(`${baseUrl}/auth/callback?code=abc&state=invalid`);
    assert.equal(r1.status, 400);
    assert.match(await r1.text(), /OAUTH_AUTH_ERROR/);

    const r2 = await fetch(`${baseUrl}/auth/callback/?code=abc&state=invalid`);
    assert.equal(r2.status, 400);
    assert.match(await r2.text(), /OAUTH_AUTH_ERROR/);
  });
});
