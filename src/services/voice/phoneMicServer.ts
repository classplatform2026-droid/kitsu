import crypto from 'node:crypto';
import type http from 'node:http';
import os from 'node:os';
import type { Express, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';

const PAIRING_TTL_MS = 5 * 60 * 1000; // 5 minutes to scan & pair
const SESSION_MAX_LIFETIME_MS = 4 * 60 * 60 * 1000; // 4 hours active cap
const SWEEP_INTERVAL_MS = 30 * 1000;
const MAX_WS_PAYLOAD_BYTES = 64 * 1024;
const MAX_ACTIVE_SESSIONS = 32;

interface PhoneMicSession {
  id: string;
  pcSecretHash: Buffer;
  phoneTokenHash: Buffer;
  reconnectTokenHash: Buffer | null;
  createdAt: number;
  pairExpiresAt: number;
  sessionExpiresAt: number;
  paired: boolean;
  revoked: boolean;
  phoneMuted: boolean;
  pcWs: WebSocket | null;
  phoneWs: WebSocket | null;
}

const sessions = new Map<string, PhoneMicSession>();
let sweepTimer: ReturnType<typeof setInterval> | null = null;

function sha256Digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function constantTimeMatch(rawToken: string, expectedDigest: Buffer | null): boolean {
  if (!rawToken || !expectedDigest) return false;
  const candidateDigest = sha256Digest(rawToken);
  if (candidateDigest.length !== expectedDigest.length) return false;
  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
}

function getLanIpv4Addresses(): string[] {
  const ifaces = os.networkInterfaces();
  const addresses: string[] = [];
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal && entry.address) {
        if (!addresses.includes(entry.address)) {
          addresses.push(entry.address);
        }
      }
    }
  }
  return addresses;
}

function closeSocketSafely(ws: WebSocket | null, code = 1000, reason = 'Closed'): void {
  if (!ws) return;
  try {
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close(code, reason);
    }
  } catch {
    // ignore close error
  }
}

function sendJson(ws: WebSocket | null, payload: Record<string, unknown>): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // ignore send error
  }
}

function destroySession(sessionId: string, reason = 'Session closed'): void {
  const session = sessions.get(sessionId);
  if (!session) return;
  session.revoked = true;
  sendJson(session.pcWs, { type: 'session_terminated', reason });
  sendJson(session.phoneWs, { type: 'session_terminated', reason });
  closeSocketSafely(session.pcWs, 1000, reason);
  closeSocketSafely(session.phoneWs, 1000, reason);
  session.pcWs = null;
  session.phoneWs = null;
  sessions.delete(sessionId);
}

function sweepExpiredSessions(): void {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    const expiredUnpaired = !session.paired && now > session.pairExpiresAt;
    const expiredLifetime = now > session.sessionExpiresAt;
    if (session.revoked || expiredUnpaired || expiredLifetime) {
      destroySession(id, 'Pairing token expired');
    }
  }
}

function ensureSweepTimer(): void {
  if (sweepTimer) return;
  sweepTimer = setInterval(sweepExpiredSessions, SWEEP_INTERVAL_MS);
  if (typeof sweepTimer.unref === 'function') {
    sweepTimer.unref();
  }
}

function parseBearerOrHeaderToken(req: Request, headerName: string): string {
  const headerVal = req.header(headerName);
  if (typeof headerVal === 'string' && headerVal.trim()) {
    return headerVal.trim();
  }
  const auth = req.header('authorization');
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

export function registerPhoneMicRoutes(app: Express): void {
  ensureSweepTimer();

  // Create a secure short-lived QR pairing session
  app.post('/api/phone-mic/sessions', (req: Request, res: Response) => {
    sweepExpiredSessions();

    if (sessions.size >= MAX_ACTIVE_SESSIONS) {
      // Evict the oldest unpaired session first if full
      for (const [oldId, oldSession] of sessions.entries()) {
        if (!oldSession.paired) {
          destroySession(oldId, 'Replaced by newer pairing session');
          break;
        }
      }
      if (sessions.size >= MAX_ACTIVE_SESSIONS) {
        res.status(429).json({ error: 'Too many active microphone pairing sessions.' });
        return;
      }
    }

    const sessionId = crypto.randomUUID();
    const pcSecret = crypto.randomBytes(24).toString('base64url');
    const phoneToken = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();
    const pairExpiresAt = now + PAIRING_TTL_MS;

    const session: PhoneMicSession = {
      id: sessionId,
      pcSecretHash: sha256Digest(pcSecret),
      phoneTokenHash: sha256Digest(phoneToken),
      reconnectTokenHash: null,
      createdAt: now,
      pairExpiresAt,
      sessionExpiresAt: now + SESSION_MAX_LIFETIME_MS,
      paired: false,
      revoked: false,
      phoneMuted: false,
      pcWs: null,
      phoneWs: null,
    };
    sessions.set(sessionId, session);

    const port = Number(process.env.KITSU_LAN_PORT) || Number(process.env.PORT) || 3000;
    const lanHosts = getLanIpv4Addresses();
    const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');

    res.status(201).json({
      sessionId,
      pcSecret,
      phoneToken,
      expiresAt: pairExpiresAt,
      expiresInSeconds: Math.round(PAIRING_TTL_MS / 1000),
      port,
      lanHosts,
      appUrl: appUrl || null,
      requestHost: req.get('host') || null,
      requestProtocol: req.protocol,
    });
  });

  // Terminate pairing session from PC
  app.delete('/api/phone-mic/sessions/:id', (req: Request, res: Response) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.json({ ok: true });
      return;
    }
    const pcSecret = parseBearerOrHeaderToken(req, 'x-pc-secret');
    if (!constantTimeMatch(pcSecret, session.pcSecretHash)) {
      res.status(401).json({ error: 'Unauthorized session termination request.' });
      return;
    }
    destroySession(session.id, 'Disconnected by PC');
    res.json({ ok: true });
  });

  registerPhoneMicPhoneRoutes(app);
}

export function registerPhoneMicPhoneRoutes(app: Express): void {
  ensureSweepTimer();

  // Validate a phone QR pairing token before requesting mic permission on phone
  app.get('/api/phone-mic/sessions/:id/validate', (req: Request, res: Response) => {
    sweepExpiredSessions();
    const session = sessions.get(req.params.id);
    const token =
      typeof req.query.token === 'string'
        ? req.query.token.trim()
        : parseBearerOrHeaderToken(req, 'x-phone-token');

    if (!session || session.revoked) {
      res.status(404).json({ valid: false, error: 'Pairing session not found or expired.' });
      return;
    }

    const now = Date.now();
    if (now > session.sessionExpiresAt) {
      destroySession(session.id, 'Session expired');
      res.status(404).json({ valid: false, error: 'Pairing session expired.' });
      return;
    }

    const matchesInitial = constantTimeMatch(token, session.phoneTokenHash);
    const matchesReconnect = constantTimeMatch(token, session.reconnectTokenHash);

    if (!matchesInitial && !matchesReconnect) {
      res.status(401).json({ valid: false, error: 'Invalid or unauthorized pairing token.' });
      return;
    }

    if (session.paired && !matchesReconnect) {
      res.status(409).json({
        valid: false,
        error: 'This QR pairing link has already been claimed. Generate a new QR code on your PC.',
      });
      return;
    }

    if (!session.paired && now > session.pairExpiresAt) {
      destroySession(session.id, 'Pairing token expired');
      res.status(410).json({ valid: false, error: 'QR pairing code expired. Generate a new one on PC.' });
      return;
    }

    if (session.phoneWs && session.phoneWs.readyState === WebSocket.OPEN) {
      res.status(409).json({
        valid: false,
        error: 'A phone microphone is already connected to this session.',
      });
      return;
    }

    res.json({
      valid: true,
      sessionId: session.id,
      paired: session.paired,
      pcOnline: Boolean(session.pcWs && session.pcWs.readyState === WebSocket.OPEN),
      expiresAt: session.pairExpiresAt,
    });
  });
}

// Legacy compatibility wrapper keeping termination endpoint on main PC app
export function attachPhoneMicWebSocket(httpServer: http.Server): void {
  ensureSweepTimer();
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  httpServer.prependListener('upgrade', (req, socket, head) => {
    const reqUrl = req.url || '/';
    let parsed: URL | null = null;
    try {
      parsed = new URL(reqUrl, 'http://127.0.0.1');
    } catch {
      return;
    }

    if (parsed.pathname !== '/ws/phone-mic') {
      return;
    }

    const sessionId = (parsed.searchParams.get('sessionId') || '').trim();
    const role = (parsed.searchParams.get('role') || '').trim();
    const token = (parsed.searchParams.get('token') || '').trim();

    const session = sessions.get(sessionId);
    const now = Date.now();
    if (!session || session.revoked || now > session.sessionExpiresAt) {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    if (role === 'pc') {
      if (!constantTimeMatch(token, session.pcSecretHash)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
    } else if (role === 'phone') {
      const matchesInitial = constantTimeMatch(token, session.phoneTokenHash);
      const matchesReconnect = constantTimeMatch(token, session.reconnectTokenHash);
      if (!matchesInitial && !matchesReconnect) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      if (!session.paired && now > session.pairExpiresAt) {
        socket.write('HTTP/1.1 410 Gone\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      if (session.paired && !matchesReconnect) {
        socket.write('HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      if (session.phoneWs && session.phoneWs.readyState === WebSocket.OPEN) {
        socket.write('HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
    } else {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, { sessionId, role });
    });
  });

  wss.on(
    'connection',
    (
      ws: WebSocket,
      _req: http.IncomingMessage,
      meta: { sessionId: string; role: 'pc' | 'phone' }
    ) => {
      const session = sessions.get(meta.sessionId);
      if (!session || session.revoked) {
        closeSocketSafely(ws, 4404, 'Session unavailable');
        return;
      }

      if (meta.role === 'pc') {
        if (session.pcWs && session.pcWs !== ws) {
          closeSocketSafely(session.pcWs, 4001, 'Replaced by newer PC socket');
        }
        session.pcWs = ws;

        sendJson(ws, {
          type: 'session_ready',
          role: 'pc',
          phoneConnected: Boolean(session.phoneWs && session.phoneWs.readyState === WebSocket.OPEN),
          phoneMuted: session.phoneMuted,
        });

        if (session.phoneWs && session.phoneWs.readyState === WebSocket.OPEN) {
          sendJson(session.phoneWs, { type: 'peer_joined', role: 'pc' });
        }
      } else {
        let issuedReconnectToken: string | undefined;
        if (!session.paired) {
          session.paired = true;
          issuedReconnectToken = crypto.randomBytes(24).toString('base64url');
          session.reconnectTokenHash = sha256Digest(issuedReconnectToken);
        }
        session.phoneWs = ws;

        sendJson(ws, {
          type: 'session_ready',
          role: 'phone',
          pcOnline: Boolean(session.pcWs && session.pcWs.readyState === WebSocket.OPEN),
          reconnectToken: issuedReconnectToken,
          phoneMuted: session.phoneMuted,
        });

        sendJson(session.pcWs, {
          type: 'peer_joined',
          role: 'phone',
          phoneMuted: session.phoneMuted,
        });
      }

      ws.on('message', (rawData) => {
        const active = sessions.get(meta.sessionId);
        if (!active || active.revoked) return;

        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(rawData)) as Record<string, unknown>;
        } catch {
          sendJson(ws, { type: 'error', message: 'Malformed signaling message.' });
          return;
        }

        if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
          return;
        }

        const targetPeer = meta.role === 'pc' ? active.phoneWs : active.pcWs;

        switch (msg.type) {
          case 'ping':
            sendJson(ws, { type: 'pong', ts: Date.now() });
            return;

          case 'offer': {
            if (meta.role !== 'phone') return;
            const sdp = typeof msg.sdp === 'string' ? msg.sdp : '';
            if (!sdp || sdp.length > 32768) return;
            sendJson(active.pcWs, {
              type: 'offer',
              sdp,
            });
            return;
          }

          case 'answer': {
            if (meta.role !== 'pc') return;
            const sdp = typeof msg.sdp === 'string' ? msg.sdp : '';
            if (!sdp || sdp.length > 32768) return;
            sendJson(active.phoneWs, {
              type: 'answer',
              sdp,
            });
            return;
          }

          case 'ice-candidate': {
            const candidate = msg.candidate as Record<string, unknown> | undefined;
            if (!candidate || typeof candidate !== 'object' || typeof candidate.candidate !== 'string') {
              return;
            }
            if (candidate.candidate.length > 2048) return;
            sendJson(targetPeer, {
              type: 'ice-candidate',
              candidate: {
                candidate: candidate.candidate,
                sdpMid: typeof candidate.sdpMid === 'string' ? candidate.sdpMid : null,
                sdpMLineIndex:
                  typeof candidate.sdpMLineIndex === 'number' ? candidate.sdpMLineIndex : null,
              },
            });
            return;
          }

          case 'mute-state': {
            const muted = Boolean(msg.muted);
            active.phoneMuted = muted;
            sendJson(targetPeer, {
              type: 'mute_state',
              muted,
              from: meta.role,
            });
            return;
          }

          case 'disconnect': {
            if (meta.role === 'pc') {
              destroySession(active.id, 'Disconnected by PC');
            } else {
              sendJson(active.pcWs, {
                type: 'peer_left',
                role: 'phone',
                reason: 'Phone microphone disconnected',
              });
              active.phoneWs = null;
              destroySession(active.id, 'Disconnected by Phone');
            }
            return;
          }

          default:
            return;
        }
      });

      ws.on('close', () => {
        const current = sessions.get(meta.sessionId);
        if (!current) return;

        if (meta.role === 'pc' && current.pcWs === ws) {
          current.pcWs = null;
          sendJson(current.phoneWs, {
            type: 'peer_left',
            role: 'pc',
            reason: 'PC disconnected',
          });
        } else if (meta.role === 'phone' && current.phoneWs === ws) {
          current.phoneWs = null;
          sendJson(current.pcWs, {
            type: 'peer_left',
            role: 'phone',
            reason: 'Phone microphone connection lost',
          });
        }
      });
    }
  );
}
