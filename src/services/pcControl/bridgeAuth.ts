import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { DATA_DIR } from '../../../database/db.ts';

interface BridgeStateFile {
  enabled: boolean;
  token: string;
  allowedOrigins: string[];
  updatedAt: string;
}

const BRIDGE_FILE = path.join(DATA_DIR, 'pc-bridge.json');

function createRandomToken(): string {
  return `kitsu_bridge_${crypto.randomBytes(20).toString('hex')}`;
}

function loadBridgeState(): BridgeStateFile {
  const envToken = (process.env.KITSU_PC_BRIDGE_TOKEN || '').trim();
  const envAllowed = (process.env.KITSU_ALLOWED_BRIDGE_ORIGINS || process.env.APP_URL || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  try {
    if (fs.existsSync(BRIDGE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(BRIDGE_FILE, 'utf8')) as Partial<BridgeStateFile>;
      return {
        enabled: Boolean(parsed.enabled),
        token: typeof parsed.token === 'string' && parsed.token.length >= 16 ? parsed.token : createRandomToken(),
        allowedOrigins: Array.isArray(parsed.allowedOrigins)
          ? parsed.allowedOrigins.filter((o): o is string => typeof o === 'string')
          : envAllowed,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    }
  } catch {
    // fallback to fresh state
  }

  return {
    enabled: Boolean(envToken),
    token: envToken || createRandomToken(),
    allowedOrigins: envAllowed,
    updatedAt: new Date().toISOString(),
  };
}

let bridgeState: BridgeStateFile = loadBridgeState();

function persistBridgeState(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(BRIDGE_FILE, JSON.stringify(bridgeState, null, 2), { mode: 0o600 });
  } catch {
    // ignore disk write issues in read-only test contexts
  }
}

export function getBridgeAdminInfo() {
  return {
    enabled: bridgeState.enabled,
    token: bridgeState.token,
    allowedOrigins: bridgeState.allowedOrigins,
    updatedAt: bridgeState.updatedAt,
  };
}

export function updateBridgeConfig(updates: {
  enabled?: boolean;
  rotateToken?: boolean;
  allowedOrigins?: string[];
}) {
  if (typeof updates.enabled === 'boolean') {
    bridgeState.enabled = updates.enabled;
  }
  if (updates.rotateToken) {
    bridgeState.token = createRandomToken();
  }
  if (Array.isArray(updates.allowedOrigins)) {
    bridgeState.allowedOrigins = updates.allowedOrigins
      .map((item) => item.trim())
      .filter((item) => {
        try {
          const parsed = new URL(item);
          return parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
        } catch {
          return false;
        }
      })
      .slice(0, 12);
  }
  bridgeState.updatedAt = new Date().toISOString();
  persistBridgeState();
  return getBridgeAdminInfo();
}

export function isLoopbackHostname(hostname: string): boolean {
  const clean = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return clean === '127.0.0.1' || clean === 'localhost' || clean === '::1';
}

export function isRequestFromLoopbackHost(req: express.Request): boolean {
  const hostHeader = (req.headers.host || '').split(':')[0].toLowerCase();
  const remoteAddr = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  return isLoopbackHostname(hostHeader) || isLoopbackHostname(remoteAddr);
}

function isOriginAllowed(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' && !isLoopbackHostname(parsed.hostname)) {
      return false;
    }
    if (bridgeState.allowedOrigins.length > 0) {
      return bridgeState.allowedOrigins.some((allowed) => {
        try {
          return new URL(allowed).origin === parsed.origin;
        } catch {
          return false;
        }
      });
    }
    return true;
  } catch {
    return false;
  }
}

function safeTokenEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function pcBridgeMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const hostOrigin = req.headers.host ? `${req.protocol}://${req.headers.host}` : '';
  const isCrossOrigin = Boolean(originHeader && hostOrigin && originHeader !== hostOrigin);

  // Admin routes for viewing/rotating bridge pairing tokens are strictly same-origin loopback only
  if (req.path.startsWith('/bridge/') && req.path !== '/bridge/ping') {
    if (isCrossOrigin || !isRequestFromLoopbackHost(req)) {
      res.status(403).json({
        error: 'Bridge pairing administration is restricted to the local Windows desktop session.',
      });
      return;
    }
    next();
    return;
  }

  if (isCrossOrigin) {
    if (!bridgeState.enabled) {
      res.status(403).json({
        error: 'Windows Local Bridge is disabled on this PC. Enable it inside Kitsu Desktop first.',
      });
      return;
    }
    if (!isOriginAllowed(originHeader)) {
      res.status(403).json({
        error: 'Origin is not allowlisted for Windows PC Local Bridge access.',
      });
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', originHeader);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Kitsu-Bridge-Token');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    const providedToken =
      typeof req.headers['x-kitsu-bridge-token'] === 'string'
        ? req.headers['x-kitsu-bridge-token'].trim()
        : '';
    if (!safeTokenEquals(providedToken, bridgeState.token)) {
      res.status(401).json({
        error: 'Invalid or missing X-Kitsu-Bridge-Token pairing credential.',
      });
      return;
    }
  }

  next();
}
