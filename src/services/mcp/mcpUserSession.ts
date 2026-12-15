import type { Request, Response } from 'express';
import {
  authenticateMcpUser,
  createMcpGuestUser,
  createMcpUserAccount,
  createMcpUserSession,
  deleteMcpUserSession,
  getMcpUserBySessionToken,
  upgradeGuestMcpUser,
} from '../../../database/mcpDb.ts';
import type { McpUserAccount } from '../../types/kitsu.ts';

export const MCP_SESSION_COOKIE = 'kitsu_mcp_session';

export function isHttpsRuntime(req?: Request): boolean {
  if (req) {
    if (req.secure) return true;
    const proto = req.headers['x-forwarded-proto'];
    if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') {
      return true;
    }
    const host = (req.hostname || '').toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost') {
      return false;
    }
  }
  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl.startsWith('https://')) return true;
  return false;
}

export function setMcpSessionCookie(req: Request, res: Response, rawToken: string): void {
  const secure = isHttpsRuntime(req);
  res.cookie(MCP_SESSION_COOKIE, rawToken, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

export function clearMcpSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRuntime(req);
  res.clearCookie(MCP_SESSION_COOKIE, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
  });
}

export function getExistingMcpSessionUser(req: Request): McpUserAccount | null {
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  const rawToken = cookies?.[MCP_SESSION_COOKIE] || '';
  if (!rawToken) return null;
  return getMcpUserBySessionToken(rawToken);
}

export function resolveOrCreateMcpUser(req: Request, res: Response): McpUserAccount {
  const cached = (req as Request & { _mcpUser?: McpUserAccount })._mcpUser;
  if (cached) return cached;

  const existing = getExistingMcpSessionUser(req);
  if (existing) {
    (req as Request & { _mcpUser?: McpUserAccount })._mcpUser = existing;
    return existing;
  }

  const guest = createMcpGuestUser();
  const { rawToken } = createMcpUserSession(guest.id);
  setMcpSessionCookie(req, res, rawToken);
  (req as Request & { _mcpUser?: McpUserAccount })._mcpUser = guest;
  return guest;
}

export function registerOrUpgradeMcpAccount(
  req: Request,
  res: Response,
  params: { email: string; password: string; displayName?: string }
): McpUserAccount {
  const existingUser = getExistingMcpSessionUser(req);
  let account: McpUserAccount | null = null;

  if (existingUser?.isGuest) {
    account = upgradeGuestMcpUser(existingUser.id, params);
  }
  if (!account) {
    account = createMcpUserAccount(params);
    const { rawToken } = createMcpUserSession(account.id);
    setMcpSessionCookie(req, res, rawToken);
  }

  return account;
}

export function loginMcpAccount(
  req: Request,
  res: Response,
  params: { email: string; password: string }
): McpUserAccount | null {
  const user = authenticateMcpUser(params.email, params.password);
  if (!user) return null;

  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  const oldToken = cookies?.[MCP_SESSION_COOKIE] || '';
  if (oldToken) {
    deleteMcpUserSession(oldToken);
  }

  const { rawToken } = createMcpUserSession(user.id);
  setMcpSessionCookie(req, res, rawToken);
  return user;
}

export function logoutMcpAccount(req: Request, res: Response): McpUserAccount {
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  const oldToken = cookies?.[MCP_SESSION_COOKIE] || '';
  if (oldToken) {
    deleteMcpUserSession(oldToken);
  }
  clearMcpSessionCookie(req, res);

  // Start a clean isolated guest session immediately so UI stays scoped and functional
  const freshGuest = createMcpGuestUser();
  const { rawToken } = createMcpUserSession(freshGuest.id);
  setMcpSessionCookie(req, res, rawToken);
  return freshGuest;
}

export function enforceMcpOriginGuard(req: Request, res: Response): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const origin = req.headers.origin;
  if (!origin) {
    return true;
  }

  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl) {
    try {
      const expectedOrigin = new URL(appUrl).origin;
      if (origin === expectedOrigin) return true;
      // Allow explicit localhost dev origin during local development
      if (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
        return true;
      }
      res.status(403).json({ ok: false, error: 'Blocked cross-origin request.' });
      return false;
    } catch {
      // fall through to host check
    }
  }

  const host = req.headers.host;
  if (host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
      res.status(403).json({ ok: false, error: 'Blocked cross-origin request.' });
      return false;
    } catch {
      res.status(403).json({ ok: false, error: 'Invalid Origin header.' });
      return false;
    }
  }

  return true;
}
