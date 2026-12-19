import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  addLog,
  addMessage,
  createConversation,
  createStickyNoteDb,
  createTask,
  getCharacterPreferences,
  getOrderedFailoverChain,
  getSettings,
  listConversations,
  listMessages,
  listStickyNotes,
  listTasks,
  updateSettings,
  updateTask,
} from '../../../database/db.ts';
import type {
  KitsuEmotion,
  MobileRemoteCommandLogItem,
  MobileRemoteCommandResult,
  MobileRemoteDesktopEvent,
  MobileRemoteDeviceInfo,
  MobileRemotePcSessionInfo,
  MobileRemoteStatePayload,
  QuickActionCommandResult,
} from '../../types/kitsu.ts';
import { buildStructuredSystemPrompt, runAIChatStream } from '../ai/providerAdapter.ts';
import { tryProcessChatPcCommand } from '../pcControl/bengaliIntentRouter.ts';
import {
  assistWithScreenVision,
  captureLocalScreenshot,
  getActiveWindowInfo,
} from '../pcControl/screenController.ts';
import { isEmergencyStopped } from '../pcControl/securityEngine.ts';
import { generateCursorActionDraft, polishSpokenTranscript } from '../pcControl/cursorCommandService.ts';
import { inspectActiveCursor, performHybridCursorType } from '../pcControl/cursorHelperBridge.ts';
import {
  controlSystemVolume,
  getBatteryInfo,
  getRamUsageStats,
} from '../pcControl/systemController.ts';
import {
  resolvePendingPcConfirmation,
  runPcToolWithSecurity,
} from '../pcControl/toolRegistry.ts';
import { runAiGuidedQuickAction } from '../quickActions/aiQuickActionBridge.ts';
import { tryProcessQuickActionCommand } from '../quickActions/quickActionCommandRouter.ts';
import { synthesizeKitsuVoice } from '../voice/kitsuVoiceServer.ts';
import {
  bindLiveVoiceSocket,
  transcribeSpeechAudio,
  type BoundLiveVoiceSocket,
  type LiveVoiceClientControlMessage,
} from '../voice/liveVoiceServer.ts';
import {
  attachPhoneMicWebSocket,
  registerPhoneMicPhoneRoutes,
} from '../voice/phoneMicServer.ts';
import { getOrCreateLanTlsCert } from './lanTlsCert.ts';

const PAIR_TTL_MS = 10 * 60 * 1000; // 10 min per generated QR
const DEVICE_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8h paired session cap
const MAX_DEVICES = 8;
const MAX_COMMAND_LOG = 40;
const MAX_DESKTOP_EVENTS = 80;
const RATE_WINDOW_MS = 5 * 60 * 1000;
const MAX_PAIR_FAILURES = 8;
const PREFERRED_LAN_PORT = 3399;
const PREFERRED_LAN_HTTPS_PORT = 3443;
const WS_AUTH_TIMEOUT_MS = 6000;

interface PairedDeviceRecord {
  deviceId: string;
  deviceLabel: string;
  remoteIp: string;
  accessTokenHash: Buffer;
  connectedAt: number;
  lastSeenAt: number;
  expiresAt: number;
}

interface PairingFailureBucket {
  count: number;
  windowStart: number;
}

interface BridgeConfig {
  embeddedMode: boolean;
  distDir: string;
  preferLanPort?: number;
  preferLanHttpsPort?: number;
}

const VIRTUAL_IFACE_REGEX = /vethernet|wsl|docker|virtualbox|vmware|hyper-v|vbox|loopback|tailscale|zerotier|hamachi|tun|tap/i;

function sha256Digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function constantTimeMatch(rawToken: string, expectedDigest: Buffer | null): boolean {
  if (!rawToken || !expectedDigest) return false;
  const candidate = sha256Digest(rawToken);
  if (candidate.length !== expectedDigest.length) return false;
  return crypto.timingSafeEqual(candidate, expectedDigest);
}

function generatePinCode(): string {
  return String(crypto.randomInt(1000, 10000));
}

function summarizeUserAgent(uaRaw: string | undefined): string {
  const ua = (uaRaw || '').trim();
  if (!ua) return 'Mobile Browser';
  if (/iphone/i.test(ua)) return 'iPhone';
  if (/ipad/i.test(ua)) return 'iPad';
  if (/android/i.test(ua)) {
    const match = ua.match(/;\s*([^;)]+?)\s+Build\//i);
    if (match?.[1]) {
      return match[1].trim().slice(0, 32);
    }
    return 'Android Phone';
  }
  if (/windows/i.test(ua)) return 'Windows Browser';
  if (/macintosh/i.test(ua)) return 'Mac Browser';
  return 'Mobile Device';
}

export function normalizeSocketIp(rawIp: string | undefined | null): string {
  const ip = (rawIp || '').trim();
  if (!ip) return '';
  if (ip.startsWith('::ffff:')) {
    return ip.slice(7);
  }
  return ip;
}

export function isLoopbackSocketAddress(rawIp: string | undefined | null): boolean {
  const normalized = normalizeSocketIp(rawIp).toLowerCase();
  return normalized === '127.0.0.1' || normalized === '::1' || normalized === 'localhost';
}

export function isLoopbackRequest(req: Request): boolean {
  return isLoopbackSocketAddress(req.socket?.remoteAddress);
}

export function getLanIpv4Addresses(): string[] {
  const ifaces = os.networkInterfaces();
  const preferred: string[] = [];
  const secondary: string[] = [];

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    const isVirtual = VIRTUAL_IFACE_REGEX.test(name);
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal || !entry.address) continue;
      if (entry.address.startsWith('169.254.')) continue; // link-local fallback
      const target = isVirtual ? secondary : preferred;
      if (!preferred.includes(entry.address) && !secondary.includes(entry.address)) {
        target.push(entry.address);
      }
    }
  }

  return [...preferred, ...secondary];
}

function requireLoopbackOnly(req: Request, res: Response, next: NextFunction): void {
  if (!isLoopbackRequest(req)) {
    res.status(403).json({
      ok: false,
      error: 'This management endpoint is restricted to the local host PC.',
    });
    return;
  }
  next();
}

export class MobileRemoteManager {
  private embeddedMode = false;
  private distDir = '';
  private preferLanPort = PREFERRED_LAN_PORT;
  private preferLanHttpsPort = PREFERRED_LAN_HTTPS_PORT;

  private lanEnabled = false;
  private lanServer: http.Server | null = null;
  private lanPort: number | null = null;
  private lanHttpsServer: https.Server | null = null;
  private lanHttpsPort: number | null = null;
  private lanError: string | null = null;

  private sessionId = crypto.randomUUID();
  private pairToken = crypto.randomBytes(24).toString('base64url');
  private pairTokenHash: Buffer = sha256Digest(this.pairToken);
  private pin = generatePinCode();
  private requirePin = false;
  private pairExpiresAt = Date.now() + PAIR_TTL_MS;

  private devices = new Map<string, PairedDeviceRecord>();
  private pairFailures = new Map<string, PairingFailureBucket>();
  private commandLogs: MobileRemoteCommandLogItem[] = [];
  private desktopEvents: MobileRemoteDesktopEvent[] = [];
  private eventSeq = 0;
  private mobileConversationId: string | null = null;
  private desktopLiveVoice: { active: boolean; state: string; muted: boolean } = {
    active: false,
    state: 'off',
    muted: false,
  };

  public configure(cfg: BridgeConfig): void {
    this.embeddedMode = cfg.embeddedMode;
    this.distDir = cfg.distDir;
    if (typeof cfg.preferLanPort === 'number' && cfg.preferLanPort > 0) {
      this.preferLanPort = cfg.preferLanPort;
    }
    if (typeof cfg.preferLanHttpsPort === 'number' && cfg.preferLanHttpsPort > 0) {
      this.preferLanHttpsPort = cfg.preferLanHttpsPort;
    }
    if (!this.embeddedMode) {
      // Standalone server already binds 0.0.0.0 on process.env.PORT
      this.lanEnabled = true;
    }
  }

  public getActiveLanPort(): number | null {
    if (this.embeddedMode) {
      return this.lanServer && this.lanPort ? this.lanPort : null;
    }
    return Number(process.env.PORT) || 3000;
  }

  public getActiveLanHttpsPort(): number | null {
    if (this.embeddedMode) {
      return this.lanHttpsServer && this.lanHttpsPort ? this.lanHttpsPort : null;
    }
    return null;
  }

  public rotatePairingSession(options?: { newSessionId?: boolean; requirePin?: boolean }): void {
    if (options?.newSessionId) {
      this.sessionId = crypto.randomUUID();
    }
    this.pairToken = crypto.randomBytes(24).toString('base64url');
    this.pairTokenHash = sha256Digest(this.pairToken);
    this.pin = generatePinCode();
    if (typeof options?.requirePin === 'boolean') {
      this.requirePin = options.requirePin;
    }
    this.pairExpiresAt = Date.now() + PAIR_TTL_MS;
  }

  public async setLanEnabled(enabled: boolean): Promise<{ ok: boolean; error?: string }> {
    this.lanError = null;
    if (!this.embeddedMode) {
      this.lanEnabled = enabled;
      if (!enabled) {
        this.revokeAllDevices();
      } else {
        this.rotatePairingSession();
      }
      return { ok: true };
    }

    if (enabled) {
      if (this.lanServer && this.lanPort) {
        this.lanEnabled = true;
        return { ok: true };
      }
      try {
        await this.startEmbeddedLanServer();
        this.lanEnabled = true;
        this.rotatePairingSession();
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to start Wi-Fi LAN bridge.';
        this.lanError = msg;
        this.lanEnabled = false;
        return { ok: false, error: msg };
      }
    } else {
      this.lanEnabled = false;
      this.revokeAllDevices();
      await this.stopEmbeddedLanServer();
      return { ok: true };
    }
  }

  private async startEmbeddedLanServer(): Promise<number> {
    const lanApp = express();
    lanApp.set('trust proxy', false);
    lanApp.use(cookieParser());
    lanApp.use(express.json({ limit: '4mb' }));

    // Only mount safe mobile-facing routes + phone-mic phone routes + static SPA assets
    this.mountPhoneEndpoints(lanApp);
    registerPhoneMicPhoneRoutes(lanApp);

    if (this.distDir && fs.existsSync(path.join(this.distDir, 'index.html'))) {
      lanApp.use(
        express.static(this.distDir, {
          setHeaders: (res, filePath) => {
            if (
              filePath.endsWith('sw.js') ||
              filePath.endsWith('manifest.webmanifest') ||
              filePath.endsWith('index.html')
            ) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        })
      );
      lanApp.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/') || req.path.startsWith('/ws/')) {
          next();
          return;
        }
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(this.distDir, 'index.html'));
      });
    }

    const server = http.createServer(lanApp);
    attachPhoneMicWebSocket(server);
    this.attachMobileRemoteLiveWebSocket(server);

    const listenServer = (srv: http.Server | https.Server, preferredPort: number) =>
      new Promise<number>((resolve, reject) => {
        const tryListen = (portToTry: number, allowFallback: boolean) => {
          const onError = (err: NodeJS.ErrnoException) => {
            srv.removeListener('listening', onListening);
            if (allowFallback && err.code === 'EADDRINUSE' && portToTry !== 0) {
              tryListen(0, false);
              return;
            }
            reject(err);
          };
          const onListening = () => {
            srv.removeListener('error', onError);
            const addr = srv.address();
            resolve(typeof addr === 'object' && addr ? addr.port : portToTry);
          };
          srv.once('error', onError);
          srv.once('listening', onListening);
          srv.listen(portToTry, '0.0.0.0');
        };
        tryListen(preferredPort, true);
      });

    const boundPort = await listenServer(server, this.preferLanPort);

    this.lanServer = server;
    this.lanPort = boundPort;
    process.env.KITSU_LAN_PORT = String(boundPort);
    addLog('info', 'mobile-remote', `Wi-Fi Mobile Remote HTTP bridge listening on 0.0.0.0:${boundPort}`);

    // Start companion HTTPS bridge so mobile browsers get Secure Context (getUserMedia phone mic) on LAN
    try {
      const tlsBundle = getOrCreateLanTlsCert(getLanIpv4Addresses());
      const httpsServer = https.createServer(
        { key: tlsBundle.keyPem, cert: tlsBundle.certPem },
        lanApp
      );
      attachPhoneMicWebSocket(httpsServer as unknown as http.Server);
      this.attachMobileRemoteLiveWebSocket(httpsServer);
      const boundHttpsPort = await listenServer(httpsServer, this.preferLanHttpsPort);
      this.lanHttpsServer = httpsServer;
      this.lanHttpsPort = boundHttpsPort;
      process.env.KITSU_LAN_HTTPS_PORT = String(boundHttpsPort);
      addLog(
        'info',
        'mobile-remote',
        `Wi-Fi Mobile Remote HTTPS (Phone Mic) bridge listening on 0.0.0.0:${boundHttpsPort}`
      );
    } catch (tlsErr) {
      this.lanHttpsServer = null;
      this.lanHttpsPort = null;
      addLog(
        'warn',
        'mobile-remote',
        `HTTPS LAN bridge could not start (HTTP still active): ${
          tlsErr instanceof Error ? tlsErr.message : String(tlsErr)
        }`
      );
    }

    return boundPort;
  }

  public async stopEmbeddedLanServer(): Promise<void> {
    delete process.env.KITSU_LAN_PORT;
    delete process.env.KITSU_LAN_HTTPS_PORT;
    this.lanPort = null;
    this.lanHttpsPort = null;

    const closeOne = async (srv: http.Server | https.Server | null) => {
      if (!srv) return;
      await new Promise<void>((resolve) => {
        srv.close(() => resolve());
        if (typeof srv.closeAllConnections === 'function') {
          srv.closeAllConnections();
        }
      });
    };

    const httpSrv = this.lanServer;
    const httpsSrv = this.lanHttpsServer;
    this.lanServer = null;
    this.lanHttpsServer = null;
    await Promise.all([closeOne(httpSrv), closeOne(httpsSrv)]);
  }

  public revokeAllDevices(): number {
    const count = this.devices.size;
    this.devices.clear();
    return count;
  }

  public revokeDevice(deviceId: string): boolean {
    return this.devices.delete(deviceId);
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [id, dev] of this.devices.entries()) {
      if (now > dev.expiresAt) {
        this.devices.delete(id);
      }
    }
    for (const [ip, bucket] of this.pairFailures.entries()) {
      if (now - bucket.windowStart > RATE_WINDOW_MS) {
        this.pairFailures.delete(ip);
      }
    }
  }

  private recordPairFailure(ip: string): void {
    const now = Date.now();
    const existing = this.pairFailures.get(ip);
    if (!existing || now - existing.windowStart > RATE_WINDOW_MS) {
      this.pairFailures.set(ip, { count: 1, windowStart: now });
      return;
    }
    existing.count += 1;
  }

  private isPairRateLimited(ip: string): boolean {
    this.pruneExpired();
    const bucket = this.pairFailures.get(ip);
    return Boolean(bucket && bucket.count >= MAX_PAIR_FAILURES);
  }

  public authenticateBearerToken(rawToken: string): PairedDeviceRecord | null {
    if (!this.lanEnabled) return null;
    this.pruneExpired();
    const token = rawToken.trim();
    if (!token) return null;

    for (const dev of this.devices.values()) {
      if (constantTimeMatch(token, dev.accessTokenHash)) {
        dev.lastSeenAt = Date.now();
        return dev;
      }
    }
    return null;
  }

  private authenticateBearer(req: Request): PairedDeviceRecord | null {
    const auth = req.header('authorization') || '';
    const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
    return this.authenticateBearerToken(token);
  }

  public attachMobileRemoteLiveWebSocket(server: http.Server | https.Server): void {
    const wss = new WebSocketServer({ noServer: true });

    server.prependListener('upgrade', (req, socket, head) => {
      const reqUrl = req.url || '/';
      let pathname = reqUrl;
      try {
        pathname = new URL(reqUrl, 'http://127.0.0.1').pathname;
      } catch {
        // keep raw path
      }
      if (pathname !== '/ws/mobile-remote-live') {
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    });

    wss.on('connection', (clientWs: WebSocket) => {
      let authenticatedDevice: PairedDeviceRecord | null = null;
      let boundLive: BoundLiveVoiceSocket | null = null;

      const sendRaw = (payload: Record<string, unknown>) => {
        if (clientWs.readyState !== WebSocket.OPEN) return;
        clientWs.send(JSON.stringify(payload));
      };

      const authTimer = setTimeout(() => {
        if (!authenticatedDevice) {
          sendRaw({ type: 'auth_error', error: 'Authentication timeout.' });
          clientWs.close(4401, 'Auth timeout');
        }
      }, WS_AUTH_TIMEOUT_MS);

      clientWs.on('message', (raw) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(raw.toString()) as Record<string, unknown>;
        } catch {
          return;
        }

        if (!authenticatedDevice) {
          if (msg.type !== 'auth' || typeof msg.token !== 'string') {
            clearTimeout(authTimer);
            sendRaw({ type: 'auth_error', error: 'First frame must authenticate with Bearer token.' });
            clientWs.close(4401, 'Unauthorized');
            return;
          }
          const device = this.authenticateBearerToken(msg.token);
          if (!device) {
            clearTimeout(authTimer);
            sendRaw({ type: 'auth_error', error: 'Invalid or expired Mobile Remote session.' });
            clientWs.close(4401, 'Unauthorized');
            return;
          }
          clearTimeout(authTimer);
          authenticatedDevice = device;

          boundLive = bindLiveVoiceSocket(clientWs, {
            onStateChange: (state) => {
              device.lastSeenAt = Date.now();
              if (state === 'listening' || state === 'speaking' || state === 'thinking') {
                this.pushDesktopEvent({
                  type: 'emotion_ping',
                  emotion: state === 'speaking' ? 'happy' : state === 'thinking' ? 'thinking' : 'excited',
                });
              }
            },
            onQuickAction: (quickAction) => {
              const tasks = quickAction.payload?.tasks ?? listTasks();
              const notes = quickAction.payload?.notes ?? listStickyNotes();
              this.pushDesktopEvent({
                type: 'quick_action',
                emotion: quickAction.emotion,
                replyText: quickAction.replyText,
                quickAction,
                tasks,
                notes,
              });
            },
            onPcAction: (pcAction) => {
              this.pushDesktopEvent({
                type: 'pc_action',
                emotion: pcAction.emotion,
                replyText: pcAction.bengaliResponse,
              });
            },
            onTurnComplete: ({ userText, assistantText, emotion }) => {
              device.lastSeenAt = Date.now();
              if (userText || assistantText) {
                this.recordCommandLog({
                  deviceLabel: `${device.deviceLabel} (Mic)`,
                  commandText: userText || 'Phone Voice Turn',
                  kind: 'ai',
                  replyText: assistantText || 'Voice reply sent.',
                  ok: true,
                });
                this.pushDesktopEvent({
                  type: 'emotion_ping',
                  emotion,
                  replyText: assistantText || undefined,
                });
              }
            },
          });

          sendRaw({
            type: 'auth_ok',
            deviceId: device.deviceId,
            deviceLabel: device.deviceLabel,
          });
          return;
        }

        if (boundLive) {
          boundLive.handleMessage(msg as unknown as LiveVoiceClientControlMessage);
        }
      });

      clientWs.on('close', () => {
        clearTimeout(authTimer);
        if (boundLive) {
          boundLive.close();
          boundLive = null;
        }
      });
    });
  }

  private pushDesktopEvent(
    event: Omit<MobileRemoteDesktopEvent, 'seq' | 'createdAt'>
  ): MobileRemoteDesktopEvent {
    this.eventSeq += 1;
    const full: MobileRemoteDesktopEvent = {
      ...event,
      seq: this.eventSeq,
      createdAt: new Date().toISOString(),
    };
    this.desktopEvents.push(full);
    if (this.desktopEvents.length > MAX_DESKTOP_EVENTS) {
      this.desktopEvents.splice(0, this.desktopEvents.length - MAX_DESKTOP_EVENTS);
    }
    return full;
  }

  private recordCommandLog(item: Omit<MobileRemoteCommandLogItem, 'id' | 'createdAt'>): void {
    this.commandLogs.unshift({
      ...item,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    });
    if (this.commandLogs.length > MAX_COMMAND_LOG) {
      this.commandLogs.length = MAX_COMMAND_LOG;
    }
  }

  public getPcSessionSummary(req?: Request): MobileRemotePcSessionInfo {
    this.pruneExpired();
    const lanHosts = getLanIpv4Addresses();
    const activePort = this.getActiveLanPort();
    const activeHttpsPort = this.getActiveLanHttpsPort();
    const lanRunning = this.embeddedMode ? Boolean(this.lanServer && activePort) : this.lanEnabled;

    if (Date.now() > this.pairExpiresAt) {
      this.rotatePairingSession();
    }

    const buildPairUrl = (baseOrigin: string) => {
      const qs = new URLSearchParams({
        'mobile-remote': this.sessionId,
        token: this.pairToken,
      });
      return `${baseOrigin.replace(/\/+$/, '')}/?${qs.toString()}`;
    };

    const pairingUrls =
      activePort && lanHosts.length > 0
        ? lanHosts.map((ip) => buildPairUrl(`http://${ip}:${activePort}`))
        : [];

    const httpsPairingUrls =
      activeHttpsPort && lanHosts.length > 0
        ? lanHosts.map((ip) => buildPairUrl(`https://${ip}:${activeHttpsPort}`))
        : [];

    const fallbackOrigin = req
      ? `${req.protocol}://${req.get('host') || `127.0.0.1:${activePort || 3000}`}`
      : `http://127.0.0.1:${activePort || 3000}`;

    const connectedDevices: MobileRemoteDeviceInfo[] = Array.from(this.devices.values()).map((d) => ({
      deviceId: d.deviceId,
      deviceLabel: d.deviceLabel,
      remoteIp: d.remoteIp,
      connectedAt: new Date(d.connectedAt).toISOString(),
      lastSeenAt: new Date(d.lastSeenAt).toISOString(),
    }));

    return {
      ok: true,
      embeddedMode: this.embeddedMode,
      lanEnabled: this.lanEnabled,
      lanRunning,
      lanPort: activePort,
      lanHttpsPort: activeHttpsPort,
      lanError: this.lanError,
      sessionId: this.sessionId,
      pin: this.pin,
      requirePin: this.requirePin,
      pairExpiresAt: this.pairExpiresAt,
      lanHosts,
      pairingUrls,
      httpsPairingUrls,
      primaryPairingUrl: pairingUrls[0] || buildPairUrl(fallbackOrigin),
      primaryHttpsPairingUrl: httpsPairingUrls[0] || null,
      connectedDevices,
      recentCommands: [...this.commandLogs],
      emergencyStopped: isEmergencyStopped(),
    };
  }

  private getOrCreateMobileConversationId(): string {
    if (this.mobileConversationId) {
      const existing = listConversations().find((c) => c.id === this.mobileConversationId);
      if (existing) return existing.id;
    }
    const found = listConversations().find((c) => c.title === 'Mobile Remote');
    if (found) {
      this.mobileConversationId = found.id;
      return found.id;
    }
    const created = createConversation('Mobile Remote');
    this.mobileConversationId = created.id;
    return created.id;
  }

  private async runAiChatFallback(
    text: string,
    deviceLabel: string
  ): Promise<MobileRemoteCommandResult> {
    const settings = getSettings();
    const chain = getOrderedFailoverChain(settings.auto_failover);
    if (chain.length === 0) {
      return {
        ok: false,
        kind: 'ai',
        replyText: 'AI provider সেট করা নেই। Settings -> AI Providers এ একটি API key যোগ করো।',
        emotion: 'sad',
        error: 'No AI provider configured.',
      };
    }

    const convId = this.getOrCreateMobileConversationId();
    const prefs = getCharacterPreferences();
    addMessage({
      conversationId: convId,
      role: 'user',
      content: `[Mobile Remote · ${deviceLabel}] ${text}`,
    });
    const history = listMessages(convId).slice(-8);

    const systemPrompt = `${buildStructuredSystemPrompt(
      settings.system_prompt,
      [],
      false
    )}\nUser is messaging from their paired phone over Wi-Fi Mobile Remote (${deviceLabel}). Reply naturally, concisely, and warmly in the user's language (Bangladeshi Bengali / Banglish / English).`;

    let lastError = 'AI request failed.';
    for (let idx = 0; idx < chain.length; idx++) {
      const candidate = chain[idx];
      try {
        const res = await runAIChatStream({
          provider: candidate.config,
          apiKey: candidate.decryptedApiKey,
          systemPrompt,
          history: history.slice(0, -1),
          userMessage: text,
          allowModelFallback: idx === chain.length - 1,
          enableLiveInfoTools: true,
          callbacks: {
            onDelta: () => {},
          },
        });

        addMessage({
          conversationId: convId,
          role: 'assistant',
          content: res.structured.reply,
          emotion: res.structured.emotion,
          intent: res.structured.intent || 'mobile_remote_chat',
          taskStatus: res.structured.task_status || 'completed',
          providerId: candidate.config.id,
          model: res.model || candidate.config.model,
          tokensInput: res.promptTokens,
          tokensOutput: res.completionTokens,
        });

        this.pushDesktopEvent({
          type: 'emotion_ping',
          emotion: res.structured.emotion,
          replyText: res.structured.reply,
        });

        void prefs;
        return {
          ok: true,
          kind: 'ai',
          replyText: res.structured.reply,
          emotion: res.structured.emotion,
        };
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'AI error.';
      }
    }

    return {
      ok: false,
      kind: 'ai',
      replyText: `দুঃখিত, এই মুহূর্তে AI উত্তর দিতে পারছে না: ${lastError}`,
      emotion: 'sad',
      error: lastError,
    };
  }

  private async executeRemoteCommand(
    device: PairedDeviceRecord,
    body: Record<string, unknown>
  ): Promise<MobileRemoteCommandResult> {
    const actionType = typeof body.actionType === 'string' ? body.actionType.trim() : '';
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 800) : '';
    const mode = body.mode === 'pc' || body.mode === 'chat' ? body.mode : 'auto';

    if (isEmergencyStopped() && actionType && !actionType.startsWith('timer_') && !actionType.startsWith('task_') && !actionType.startsWith('note_')) {
      return {
        ok: false,
        kind: 'pc',
        replyText: 'পিসিতে Emergency Stop চালু আছে, তাই রিমোট পিসি কন্ট্রোল আপাতত বন্ধ।',
        emotion: 'caring',
        error: 'Emergency stop active.',
      };
    }

    // 1) Direct structured quick actions
    if (actionType) {
      let result: MobileRemoteCommandResult | null = null;

      if (actionType === 'volume_up' || actionType === 'volume_down' || actionType === 'volume_mute' || actionType === 'volume_unmute') {
        const volAction =
          actionType === 'volume_up'
            ? 'up'
            : actionType === 'volume_down'
              ? 'down'
              : actionType === 'volume_mute'
                ? 'mute'
                : 'unmute';
        const pcRes = await runPcToolWithSecurity({
          toolName: 'VOLUME_CONTROL',
          rawParams: { action: volAction },
          source: 'voice',
        });
        const volData = (pcRes.data || {}) as { volumePct?: number; muted?: boolean };
        result = {
          ok: pcRes.ok,
          kind: 'pc',
          replyText: pcRes.bengaliResponse,
          emotion: pcRes.emotion,
          volumePct: typeof volData.volumePct === 'number' ? volData.volumePct : null,
          volumeMuted: Boolean(volData.muted),
          error: pcRes.error,
        };
      } else if (actionType === 'media_play_pause' || actionType === 'media_next' || actionType === 'media_prev') {
        const mediaAction =
          actionType === 'media_play_pause'
            ? 'play_pause'
            : actionType === 'media_next'
              ? 'next'
              : 'prev';
        const pcRes = await runPcToolWithSecurity({
          toolName: 'MEDIA_KEY',
          rawParams: { action: mediaAction },
          source: 'voice',
        });
        result = {
          ok: pcRes.ok,
          kind: 'pc',
          replyText: pcRes.bengaliResponse,
          emotion: pcRes.emotion,
          error: pcRes.error,
        };
      } else if (actionType === 'lock_pc') {
        const pcRes = await runPcToolWithSecurity({
          toolName: 'SYSTEM_POWER',
          rawParams: { action: 'lock' },
          source: 'voice',
        });
        result = {
          ok: pcRes.ok,
          kind: 'pc',
          replyText: pcRes.bengaliResponse,
          emotion: pcRes.emotion,
          requiresConfirmation: pcRes.requiresConfirmation,
          confirmationId: pcRes.confirmationId,
          confirmPromptBangla: pcRes.confirmPromptBangla,
          error: pcRes.error,
        };
      } else if (actionType === 'open_app') {
        const appName = typeof body.appName === 'string' ? body.appName.trim().slice(0, 100) : '';
        const pcRes = await runPcToolWithSecurity({
          toolName: 'OPEN_APPLICATION',
          rawParams: { application: appName },
          source: 'voice',
        });
        result = {
          ok: pcRes.ok,
          kind: 'pc',
          replyText: pcRes.bengaliResponse,
          emotion: pcRes.emotion,
          error: pcRes.error,
        };
      } else if (actionType === 'timer_start' || actionType === 'timer_pause' || actionType === 'timer_resume' || actionType === 'timer_reset') {
        const minutesRaw = Number(body.minutes);
        const durationSeconds =
          Number.isFinite(minutesRaw) && minutesRaw > 0
            ? Math.max(60, Math.min(8 * 3600, Math.round(minutesRaw * 60)))
            : 25 * 60;
        const quickCmd: QuickActionCommandResult = {
          handled: true,
          kind: actionType,
          toolTab: 'timer',
          replyText:
            actionType === 'timer_start'
              ? `${Math.round(durationSeconds / 60)} মিনিটের টাইমার চালু করেছি!`
              : actionType === 'timer_pause'
                ? 'পিসির টাইমার পজ করেছি।'
                : actionType === 'timer_resume'
                  ? 'টাইমার আবার চালু করেছি।'
                  : 'টাইমার রিসেট করেছি।',
          emotion: 'happy',
          payload:
            actionType === 'timer_start'
              ? {
                  durationSeconds,
                  timerMode: durationSeconds === 300 ? 'break' : 'focus',
                  timerLabel: durationSeconds === 300 ? 'Break Timer' : `${Math.round(durationSeconds / 60)}m Focus`,
                }
              : undefined,
        };
        this.pushDesktopEvent({
          type: 'quick_action',
          emotion: quickCmd.emotion,
          replyText: quickCmd.replyText,
          quickAction: quickCmd,
        });
        result = {
          ok: true,
          kind: 'quick',
          replyText: quickCmd.replyText,
          emotion: quickCmd.emotion,
          quickAction: quickCmd,
        };
      } else if (actionType === 'task_add') {
        const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : '';
        if (!title) {
          return {
            ok: false,
            kind: 'quick',
            replyText: 'টাস্কের নাম লিখে পাঠাও।',
            emotion: 'thinking',
            error: 'Task title is required.',
          };
        }
        createTask({
          title,
          priority: body.priority === 'high' ? 'high' : 'normal',
        });
        const tasks = listTasks();
        this.pushDesktopEvent({
          type: 'tasks_changed',
          emotion: 'happy',
          replyText: `নতুন টাস্ক যোগ করেছি: "${title}"`,
          tasks,
        });
        result = {
          ok: true,
          kind: 'quick',
          replyText: `নতুন টাস্ক যোগ করেছি: "${title}"`,
          emotion: 'happy',
          tasks,
        };
      } else if (actionType === 'task_toggle') {
        const taskId = typeof body.taskId === 'string' ? body.taskId.trim() : '';
        const existing = listTasks().find((t) => t.id === taskId);
        if (!existing) {
          return {
            ok: false,
            kind: 'quick',
            replyText: 'টাস্কটি খুঁজে পাওয়া যায়নি।',
            emotion: 'sad',
            error: 'Task not found.',
          };
        }
        updateTask(taskId, { done: !existing.done });
        const tasks = listTasks();
        this.pushDesktopEvent({
          type: 'tasks_changed',
          emotion: 'happy',
          replyText: !existing.done
            ? `"${existing.title}" সম্পন্ন হিসেবে মার্ক করেছি।`
            : `"${existing.title}" আবার পেন্ডিং তালিকায় রেখেছি।`,
          tasks,
        });
        result = {
          ok: true,
          kind: 'quick',
          replyText: !existing.done
            ? `"${existing.title}" সম্পন্ন হিসেবে মার্ক করেছি!`
            : `"${existing.title}" আবার পেন্ডিং করেছি।`,
          emotion: 'happy',
          tasks,
        };
      } else if (actionType === 'note_add') {
        const content = typeof body.content === 'string' ? body.content.trim().slice(0, 600) : '';
        if (!content) {
          return {
            ok: false,
            kind: 'quick',
            replyText: 'নোটের লেখা পাঠাও।',
            emotion: 'thinking',
            error: 'Note content is required.',
          };
        }
        createStickyNoteDb({ content, color: 'blue', pinned: false });
        const notes = listStickyNotes();
        this.pushDesktopEvent({
          type: 'notes_changed',
          emotion: 'happy',
          replyText: 'ফোন থেকে স্টিকি নোট সেভ করেছি!',
          notes,
        });
        result = {
          ok: true,
          kind: 'quick',
          replyText: 'ফোন থেকে নতুন স্টিকি নোট সেভ করেছি!',
          emotion: 'happy',
          notes,
        };
      } else if (
        actionType === 'live_voice_toggle' ||
        actionType === 'live_voice_start' ||
        actionType === 'live_voice_stop'
      ) {
        const nextActive =
          actionType === 'live_voice_start'
            ? true
            : actionType === 'live_voice_stop'
              ? false
              : !this.desktopLiveVoice.active;
        const liveAction: 'toggle' | 'start' | 'stop' =
          actionType === 'live_voice_start'
            ? 'start'
            : actionType === 'live_voice_stop'
              ? 'stop'
              : 'toggle';

        this.desktopLiveVoice = {
          active: nextActive,
          state: nextActive ? 'connecting' : 'off',
          muted: nextActive ? this.desktopLiveVoice.muted : false,
        };
        const replyText = nextActive
          ? 'পিসিতে Live Voice চালু করেছি! এখন সরাসরি কথা বলো।'
          : 'পিসির Live Voice বন্ধ করেছি।';
        this.pushDesktopEvent({
          type: 'live_voice_toggle',
          liveVoiceAction: liveAction,
          emotion: nextActive ? 'excited' : 'neutral',
          replyText,
        });
        result = {
          ok: true,
          kind: 'quick',
          replyText,
          emotion: nextActive ? 'excited' : 'neutral',
          liveVoice: { ...this.desktopLiveVoice },
        };
      } else if (actionType === 'live_voice_mute') {
        if (!this.desktopLiveVoice.active) {
          result = {
            ok: false,
            kind: 'quick',
            replyText: 'আগে Live Voice চালু করো, তারপর মিউট করা যাবে।',
            emotion: 'thinking',
            liveVoice: { ...this.desktopLiveVoice },
          };
        } else {
          const nextMuted = !this.desktopLiveVoice.muted;
          this.desktopLiveVoice = {
            ...this.desktopLiveVoice,
            muted: nextMuted,
          };
          const replyText = nextMuted
            ? 'Live Voice মাইক্রোফোন মিউট করেছি।'
            : 'Live Voice মাইক্রোফোন আনমিউট করেছি।';
          this.pushDesktopEvent({
            type: 'live_voice_mute',
            liveVoiceAction: 'mute_toggle',
            emotion: nextMuted ? 'neutral' : 'happy',
            replyText,
          });
          result = {
            ok: true,
            kind: 'quick',
            replyText,
            emotion: nextMuted ? 'neutral' : 'happy',
            liveVoice: { ...this.desktopLiveVoice },
          };
        }
      }

      if (result) {
        this.recordCommandLog({
          deviceLabel: device.deviceLabel,
          commandText: actionType,
          kind: result.kind,
          replyText: result.replyText,
          ok: result.ok,
        });
        return result;
      }
    }

    // 2) Natural text command pipeline
    if (!text) {
      return {
        ok: false,
        kind: 'ai',
        replyText: 'কমান্ড বা প্রশ্ন লিখে পাঠাও!',
        emotion: 'thinking',
        error: 'Command text is required.',
      };
    }

    let finalResult: MobileRemoteCommandResult | null = null;

    if (mode !== 'chat') {
      // 0) Direct Live Voice natural trigger (English / Bangla / Banglish)
      const lowerText = text.toLowerCase();
      if (/\b(live\s*voice|লাইভ\s*ভয়েস|লাইভ\s*ভয়েস)\b/i.test(text)) {
        const wantsStop = /\b(off|stop|end|close|bondho|bandho|off koro|বন্ধ)\b/i.test(lowerText);
        const wantsStart = /\b(on|start|open|chalu|on koro|চালু)\b/i.test(lowerText);
        const nextActive = wantsStop ? false : wantsStart ? true : !this.desktopLiveVoice.active;
        const liveAction: 'toggle' | 'start' | 'stop' = wantsStop
          ? 'stop'
          : wantsStart
            ? 'start'
            : 'toggle';
        this.desktopLiveVoice = {
          active: nextActive,
          state: nextActive ? 'connecting' : 'off',
          muted: nextActive ? this.desktopLiveVoice.muted : false,
        };
        const replyText = nextActive
          ? 'পিসিতে Live Voice চালু করেছি!'
          : 'পিসির Live Voice বন্ধ করেছি।';
        this.pushDesktopEvent({
          type: 'live_voice_toggle',
          liveVoiceAction: liveAction,
          emotion: nextActive ? 'excited' : 'neutral',
          replyText,
        });
        finalResult = {
          ok: true,
          kind: 'quick',
          replyText,
          emotion: nextActive ? 'excited' : 'neutral',
          liveVoice: { ...this.desktopLiveVoice },
        };
      }

      // A) Try deterministic quick action first (timer, stopwatch, task, note)
      const quickCmd = finalResult ? null : await tryProcessQuickActionCommand(text);
      if (quickCmd?.handled) {
        const tasks = quickCmd.payload?.tasks ?? listTasks();
        const notes = quickCmd.payload?.notes ?? listStickyNotes();
        this.pushDesktopEvent({
          type: 'quick_action',
          emotion: quickCmd.emotion,
          replyText: quickCmd.replyText,
          quickAction: quickCmd,
          tasks,
          notes,
        });
        finalResult = {
          ok: true,
          kind: 'quick',
          replyText: quickCmd.replyText,
          emotion: quickCmd.emotion,
          quickAction: quickCmd,
          tasks,
          notes,
        };
      }

      // B) Try Bengali/Banglish/English PC control intent router
      if (!finalResult) {
        const pcSettings = getSettings().pc_control;
        if (pcSettings?.enabled !== false && !isEmergencyStopped()) {
          const pcMatched = await tryProcessChatPcCommand(text);
          if (pcMatched) {
            this.pushDesktopEvent({
              type: 'pc_action',
              emotion: pcMatched.emotion,
              replyText: pcMatched.bengaliResponse,
            });
            finalResult = {
              ok: pcMatched.ok,
              kind: 'pc',
              replyText: pcMatched.bengaliResponse,
              emotion: pcMatched.emotion,
              requiresConfirmation: pcMatched.requiresConfirmation,
              confirmationId: pcMatched.confirmationId,
              confirmPromptBangla: pcMatched.confirmPromptBangla,
              error: pcMatched.error,
            };
          }
        }
      }

      // C) Try AI-guided quick action if still unhandled
      if (!finalResult && mode === 'pc') {
        const aiQuick = await runAiGuidedQuickAction({
          text,
          userId: 'mobile-remote',
        });
        if (aiQuick.quickAction?.handled) {
          const tasks = aiQuick.quickAction.payload?.tasks ?? listTasks();
          const notes = aiQuick.quickAction.payload?.notes ?? listStickyNotes();
          this.pushDesktopEvent({
            type: 'quick_action',
            emotion: aiQuick.emotion,
            replyText: aiQuick.replyText || aiQuick.quickAction.replyText,
            quickAction: aiQuick.quickAction,
            tasks,
            notes,
          });
          finalResult = {
            ok: true,
            kind: 'quick',
            replyText: aiQuick.replyText || aiQuick.quickAction.replyText,
            emotion: aiQuick.emotion,
            quickAction: aiQuick.quickAction,
            tasks,
            notes,
          };
        }
      }
    }

    // D) Full conversational AI fallback
    if (!finalResult) {
      finalResult = await this.runAiChatFallback(text, device.deviceLabel);
    }

    this.recordCommandLog({
      deviceLabel: device.deviceLabel,
      commandText: text,
      kind: finalResult.kind,
      replyText: finalResult.replyText,
      ok: finalResult.ok,
    });

    return finalResult;
  }

  public mountPhoneEndpoints(app: Express): void {
    // Public check of session validity & whether 4-digit PIN is required
    app.get('/api/mobile-remote/session-info', (req: Request, res: Response) => {
      if (!this.lanEnabled) {
        res.status(503).json({
          valid: false,
          error: 'Mobile Remote is currently turned OFF on the host PC.',
        });
        return;
      }
      const sid = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
      if (!sid || sid !== this.sessionId) {
        res.status(404).json({
          valid: false,
          error: 'QR session expired or replaced. Generate a fresh QR in Tools -> Mobile Remote.',
        });
        return;
      }
      res.json({
        valid: true,
        sessionId: this.sessionId,
        requirePin: this.requirePin,
        hostname: os.hostname(),
        pairExpiresAt: this.pairExpiresAt,
      });
    });

    // Exchange one-time QR pairing token (+ optional PIN) for Bearer accessToken
    app.post('/api/mobile-remote/pair', (req: Request, res: Response) => {
      const clientIp = normalizeSocketIp(req.socket?.remoteAddress) || 'unknown';
      if (!this.lanEnabled) {
        res.status(503).json({ ok: false, error: 'Mobile Remote is disabled on PC.' });
        return;
      }
      if (this.isPairRateLimited(clientIp)) {
        res.status(429).json({
          ok: false,
          error: 'Too many failed pairing attempts. Please wait a few minutes or rotate QR on PC.',
        });
        return;
      }

      const sid = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const pinInput = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
      const customLabel =
        typeof req.body?.deviceLabel === 'string' && req.body.deviceLabel.trim()
          ? req.body.deviceLabel.trim().slice(0, 40)
          : summarizeUserAgent(req.header('user-agent'));

      if (sid !== this.sessionId || Date.now() > this.pairExpiresAt) {
        this.recordPairFailure(clientIp);
        res.status(410).json({
          ok: false,
          error: 'QR code expired. Open Tools -> Mobile Remote on PC for a new QR.',
        });
        return;
      }

      if (!constantTimeMatch(token, this.pairTokenHash)) {
        this.recordPairFailure(clientIp);
        res.status(401).json({
          ok: false,
          error: 'Invalid or already used QR link. Click "New QR" on PC to pair another phone.',
        });
        return;
      }

      if (this.requirePin) {
        const expectedPinHash = sha256Digest(this.pin);
        if (!constantTimeMatch(pinInput, expectedPinHash)) {
          this.recordPairFailure(clientIp);
          res.status(401).json({
            ok: false,
            requirePin: true,
            error: 'PIN code did not match the 4-digit PIN shown on your PC.',
          });
          return;
        }
      }

      this.pruneExpired();
      if (this.devices.size >= MAX_DEVICES) {
        // Evict oldest device
        let oldestId: string | null = null;
        let oldestSeen = Infinity;
        for (const [id, dev] of this.devices.entries()) {
          if (dev.lastSeenAt < oldestSeen) {
            oldestSeen = dev.lastSeenAt;
            oldestId = id;
          }
        }
        if (oldestId) this.devices.delete(oldestId);
      }

      const deviceId = crypto.randomUUID();
      const accessToken = crypto.randomBytes(28).toString('base64url');
      const now = Date.now();
      this.devices.set(deviceId, {
        deviceId,
        deviceLabel: customLabel,
        remoteIp: clientIp,
        accessTokenHash: sha256Digest(accessToken),
        connectedAt: now,
        lastSeenAt: now,
        expiresAt: now + DEVICE_SESSION_TTL_MS,
      });

      // Consume one-time QR token immediately so scanned link cannot be replayed
      this.rotatePairingSession();

      addLog('info', 'mobile-remote', `Paired mobile remote device "${customLabel}" (${clientIp})`);

      res.status(201).json({
        ok: true,
        deviceId,
        deviceLabel: customLabel,
        accessToken,
        expiresAt: now + DEVICE_SESSION_TTL_MS,
        hostname: os.hostname(),
      });
    });

    // Live PC state snapshot for connected phone
    app.get('/api/mobile-remote/state', async (req: Request, res: Response) => {
      const device = this.authenticateBearer(req);
      if (!device) {
        res.status(401).json({ ok: false, error: 'Unauthorized or disconnected session.' });
        return;
      }

      const [winInfo, batteryInfo, volInfo] = await Promise.all([
        getActiveWindowInfo().catch(() => ({ ok: false, title: undefined, processName: undefined })),
        getBatteryInfo().catch(() => ({ available: false, percent: null, charging: null })),
        controlSystemVolume({ action: 'status' }).catch(() => ({ ok: false, volumePct: undefined, muted: false })),
      ]);

      const ram = getRamUsageStats();
      const payload: MobileRemoteStatePayload = {
        ok: true,
        hostname: os.hostname(),
        platform: process.platform,
        deviceLabel: device.deviceLabel,
        emotion: 'happy',
        lanHttpsPort: this.getActiveLanHttpsPort(),
        liveVoice: { ...this.desktopLiveVoice },
        activeWindow: {
          title: winInfo.title || null,
          processName: winInfo.processName || null,
        },
        system: {
          ramUsagePct: ram.usagePct,
          ramUsedGb: ram.usedGb,
          ramTotalGb: ram.totalGb,
          batteryPct: batteryInfo.percent,
          batteryCharging: batteryInfo.charging,
          volumePct: typeof volInfo.volumePct === 'number' ? volInfo.volumePct : null,
          volumeMuted: Boolean(volInfo.muted),
          emergencyStopped: isEmergencyStopped(),
        },
        tasks: listTasks().slice(0, 25),
        notes: listStickyNotes().slice(0, 15),
        recentCommands: this.commandLogs.slice(0, 15),
      };

      res.json(payload);
    });

    // Execute remote quick button, PC command, or AI chat query
    app.post('/api/mobile-remote/command', async (req: Request, res: Response) => {
      const device = this.authenticateBearer(req);
      if (!device) {
        res.status(401).json({ ok: false, error: 'Unauthorized or disconnected session.' });
        return;
      }

      try {
        const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
        const result = await this.executeRemoteCommand(device, body);
        res.json(result);
      } catch (err) {
        res.status(500).json({
          ok: false,
          kind: 'ai',
          replyText: 'কমান্ড চালাতে সমস্যা হয়েছে।',
          emotion: 'sad',
          error: err instanceof Error ? err.message : 'Remote command failed.',
        });
      }
    });

    // Confirm or reject high-risk remote PC action (e.g. Lock PC)
    app.post('/api/mobile-remote/confirm', async (req: Request, res: Response) => {
      const device = this.authenticateBearer(req);
      if (!device) {
        res.status(401).json({ ok: false, error: 'Unauthorized or disconnected session.' });
        return;
      }
      const confirmationId =
        typeof req.body?.confirmationId === 'string' ? req.body.confirmationId.trim() : '';
      if (!confirmationId) {
        res.status(400).json({ ok: false, error: 'confirmationId is required.' });
        return;
      }
      const approved = Boolean(req.body?.approved);
      const pcRes = await resolvePendingPcConfirmation({ confirmationId, approved });
      this.recordCommandLog({
        deviceLabel: device.deviceLabel,
        commandText: approved ? 'Confirm high-risk action' : 'Reject high-risk action',
        kind: 'pc',
        replyText: pcRes.bengaliResponse,
        ok: pcRes.ok,
      });
      res.json({
        ok: pcRes.ok,
        kind: 'pc',
        replyText: pcRes.bengaliResponse,
        emotion: pcRes.emotion,
        error: pcRes.error,
      });
    });

    // Screen Peek + AI Screen Help from phone
    app.post('/api/mobile-remote/screen', async (req: Request, res: Response) => {
      const device = this.authenticateBearer(req);
      if (!device) {
        res.status(401).json({ ok: false, error: 'Unauthorized or disconnected session.' });
        return;
      }

      try {
        const analyze = Boolean(req.body?.analyze);
        const modeRaw = typeof req.body?.mode === 'string' ? req.body.mode : 'explain';
        const mode =
          modeRaw === 'fix_error' || modeRaw === 'translate' || modeRaw === 'custom'
            ? modeRaw
            : 'explain';
        const question = typeof req.body?.question === 'string' ? req.body.question.trim().slice(0, 400) : '';

        const shot = await captureLocalScreenshot();
        let imageDataUrl: string | null = null;
        let imageBase64: string | undefined;

        if (shot.ok && shot.filePath && fs.existsSync(shot.filePath)) {
          const buf = fs.readFileSync(shot.filePath);
          if (buf.byteLength <= 4 * 1024 * 1024) {
            imageBase64 = buf.toString('base64');
            imageDataUrl = `data:image/png;base64,${imageBase64}`;
          }
        }

        let answer = '';
        let emotion: KitsuEmotion = 'happy';
        if (analyze) {
          const visionRes = await assistWithScreenVision({
            mode,
            question,
            source: 'desktop',
            imageBase64,
            mimeType: 'image/png',
          });
          if (visionRes.ok && visionRes.answer) {
            answer = visionRes.answer;
            emotion = visionRes.emotion || 'happy';
          } else {
            answer = visionRes.error || 'স্ক্রিন বিশ্লেষণ করা যায়নি।';
            emotion = 'thinking';
          }
        } else {
          answer = shot.ok
            ? 'বর্তমান পিসির স্ক্রিন ক্যাপচার করে দেখানো হয়েছে।'
            : shot.errorBangla || 'সরাসরি স্ক্রিনশট নেওয়া যায়নি।';
          emotion = shot.ok ? 'happy' : 'thinking';
        }

        this.recordCommandLog({
          deviceLabel: device.deviceLabel,
          commandText: analyze ? `Screen Help (${mode})` : 'Screen Peek',
          kind: 'screen',
          replyText: answer,
          ok: Boolean(shot.ok || answer),
        });

        res.json({
          ok: Boolean(shot.ok || answer),
          imageDataUrl,
          answer,
          emotion,
          width: shot.width || null,
          height: shot.height || null,
        });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Screen capture failed.',
        });
      }
    });

    // Fallback Phone Mic Voice Turn (transcribe audio -> execute command/AI -> optional Kitsu voice audio)
    app.post('/api/mobile-remote/voice-turn', async (req: Request, res: Response) => {
      const device = this.authenticateBearer(req);
      if (!device) {
        res.status(401).json({ ok: false, error: 'Unauthorized or disconnected session.' });
        return;
      }

      const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
      const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'audio/webm';
      const language = typeof req.body?.language === 'string' ? req.body.language.trim() : 'bn-BD';
      const speakReply = req.body?.speakReply !== false;

      if (!audioBase64) {
        res.status(400).json({ ok: false, error: 'audioBase64 is required.' });
        return;
      }

      try {
        const stt = await transcribeSpeechAudio({
          audioBase64,
          mimeType,
          language,
        });
        const transcript = (stt.transcript || '').trim();
        if (!transcript) {
          res.json({
            ok: true,
            transcript: '',
            replyText: '',
            emotion: 'neutral',
          });
          return;
        }

        const cmdResult = await this.executeRemoteCommand(device, {
          text: transcript,
          mode: 'auto',
        });

        let audioReplyBase64: string | null = null;
        let audioReplyMime: string | null = null;
        if (speakReply && cmdResult.replyText) {
          try {
            const settings = getSettings();
            const tts = await synthesizeKitsuVoice({
              text: cmdResult.replyText,
              engine: settings.voice.voiceEngine,
              persona: settings.voice.kitsuPersona,
              emotion: cmdResult.emotion,
              expressiveDelivery: settings.voice.expressiveDelivery,
            });
            audioReplyBase64 = tts.audioBase64;
            audioReplyMime = tts.mimeType;
          } catch {
            // Text reply still succeeds if TTS engine is unavailable
          }
        }

        res.json({
          ...cmdResult,
          transcript,
          audioBase64: audioReplyBase64,
          audioMimeType: audioReplyMime,
        });
      } catch (err) {
        res.status(500).json({
          ok: false,
          replyText: 'ভয়েস বুঝতে সমস্যা হয়েছে। আরেকবার বলো।',
          emotion: 'sad',
          error: err instanceof Error ? err.message : 'Voice turn failed.',
        });
      }
    });

    // Phone Mic / Text -> PC Active Cursor Dictation & Smart Typing
    app.post('/api/mobile-remote/cursor-type', async (req: Request, res: Response) => {
      const device = this.authenticateBearer(req);
      if (!device) {
        res.status(401).json({ ok: false, error: 'Unauthorized or disconnected session.' });
        return;
      }

      if (isEmergencyStopped()) {
        res.status(423).json({
          ok: false,
          replyText: 'জরুরি স্টপ চালু আছে, পিসিতে টাইপিং বন্ধ রাখা হয়েছে।',
          emotion: 'sad',
        });
        return;
      }

      try {
        const audioBase64 =
          typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
        const mimeType =
          typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'audio/webm';
        const languageRaw =
          typeof req.body?.language === 'string' ? req.body.language.trim() : 'auto';
        const language: 'auto' | 'bangla' | 'english' =
          languageRaw.startsWith('bn') || languageRaw === 'bangla'
            ? 'bangla'
            : languageRaw.startsWith('en') || languageRaw === 'english'
              ? 'english'
              : 'auto';

        let rawText = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 2500) : '';
        if (!rawText && audioBase64) {
          const stt = await transcribeSpeechAudio({
            audioBase64,
            mimeType,
            language: language === 'english' ? 'en-US' : 'bn-BD',
          });
          rawText = (stt.transcript || '').trim();
        }

        if (!rawText) {
          res.json({
            ok: false,
            transcript: '',
            replyText: 'কোনো কথা শোনা যায়নি, আরেকবার বলো।',
            emotion: 'neutral',
          });
          return;
        }

        const inspection = await inspectActiveCursor();
        const polished = polishSpokenTranscript(rawText, { language, stripFillers: true });
        const draft = await generateCursorActionDraft({
          action: req.body?.action === 'formal' ? 'formal' : 'dictate',
          instruction: polished,
          language,
          targetProcessName: inspection.processName || undefined,
          targetWindowTitle: inspection.windowTitle || undefined,
          preferAi: req.body?.action === 'formal',
        });

        if (!draft.ok || !draft.draftText) {
          res.status(400).json({
            ok: false,
            transcript: rawText,
            replyText: draft.errorBangla || 'লেখাটি তৈরি করা যায়নি।',
            emotion: 'sad',
          });
          return;
        }

        const typed = await performHybridCursorType({
          text: draft.draftText,
          targetHwnd: inspection.hwnd || undefined,
          targetPid: inspection.pid || undefined,
          targetWindowTitle: inspection.windowTitle || undefined,
          targetProcessName: inspection.processName || undefined,
        });

        if (typed.nonDesktop) {
          res.json({
            ok: true,
            transcript: rawText,
            typedText: draft.draftText,
            typedLocally: false,
            replyText: `পিসির কার্সারে বসানোর জন্য রেডি: "${draft.draftText}"`,
            emotion: 'happy',
          });
          return;
        }

        if (!typed.ok) {
          res.json({
            ok: false,
            transcript: rawText,
            typedText: draft.draftText,
            typedLocally: false,
            replyText: typed.errorBangla || 'পিসির কার্সারে টাইপ করা যায়নি।',
            emotion: 'sad',
          });
          return;
        }

        res.json({
          ok: true,
          transcript: rawText,
          typedText: draft.draftText,
          typedLocally: true,
          targetWindow: typed.targetWindow,
          methodUsed: typed.methodUsed,
          undoId: typed.undoId,
          replyText: `পিসিতে টাইপ করে দিয়েছি: "${draft.draftText}"`,
          emotion: 'happy',
        });
      } catch (err) {
        res.status(500).json({
          ok: false,
          replyText: 'ফোন থেকে পিসিতে টাইপ করতে সমস্যা হয়েছে।',
          emotion: 'sad',
          error: err instanceof Error ? err.message : 'Phone cursor dictation failed.',
        });
      }
    });

    // Clean disconnect from phone
    app.post('/api/mobile-remote/disconnect', (req: Request, res: Response) => {
      const device = this.authenticateBearer(req);
      if (device) {
        this.devices.delete(device.deviceId);
      }
      res.json({ ok: true });
    });
  }

  public mountPcRoutes(app: Express): void {
    // Also mount phone endpoints on main app (used in dev/web mode)
    this.mountPhoneEndpoints(app);

    // Loopback-only management endpoints for the Desktop Electron / local browser UI
    app.get('/api/mobile-remote/pc/session', requireLoopbackOnly, (req: Request, res: Response) => {
      res.json(this.getPcSessionSummary(req));
    });

    app.post('/api/mobile-remote/pc/toggle', requireLoopbackOnly, async (req: Request, res: Response) => {
      const enabled = Boolean(req.body?.enabled);
      const outcome = await this.setLanEnabled(enabled);
      updateSettings({ mobile_remote_auto_start: enabled });
      res.status(outcome.ok ? 200 : 500).json({
        ...this.getPcSessionSummary(req),
        ok: outcome.ok,
        error: outcome.error,
      });
    });

    app.post('/api/mobile-remote/pc/config', requireLoopbackOnly, (req: Request, res: Response) => {
      const rotateQr = Boolean(req.body?.rotateQr);
      const requirePin =
        typeof req.body?.requirePin === 'boolean' ? req.body.requirePin : undefined;
      if (rotateQr) {
        this.rotatePairingSession({ newSessionId: Boolean(req.body?.newSessionId), requirePin });
      } else if (typeof requirePin === 'boolean') {
        this.requirePin = requirePin;
      }
      res.json(this.getPcSessionSummary(req));
    });

    app.post('/api/mobile-remote/pc/revoke', requireLoopbackOnly, (req: Request, res: Response) => {
      const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';
      if (req.body?.revokeAll || !deviceId) {
        this.revokeAllDevices();
      } else {
        this.revokeDevice(deviceId);
      }
      res.json(this.getPcSessionSummary(req));
    });

    app.get('/api/mobile-remote/pc/events', requireLoopbackOnly, (req: Request, res: Response) => {
      if (typeof req.query.lvActive === 'string') {
        const active = req.query.lvActive === '1' || req.query.lvActive === 'true';
        const stateRaw =
          typeof req.query.lvState === 'string' && req.query.lvState.trim()
            ? req.query.lvState.trim().slice(0, 24)
            : active
              ? 'listening'
              : 'off';
        const muted = req.query.lvMuted === '1' || req.query.lvMuted === 'true';
        this.desktopLiveVoice = { active, state: stateRaw, muted };
      }
      const since = Number(req.query.since);
      const safeSince = Number.isFinite(since) ? since : 0;
      const events = this.desktopEvents.filter((e) => e.seq > safeSince);
      res.json({
        ok: true,
        latestSeq: this.eventSeq,
        events,
      });
    });
  }
}

export const mobileRemoteManager = new MobileRemoteManager();
