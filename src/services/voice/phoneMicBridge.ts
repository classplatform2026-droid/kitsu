const WEBRTC_ICE_SERVERS: RTCIceServer[] = [
  {
    urls: [
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
    ],
  },
];

export type PhoneMicStatus =
  | 'idle'
  | 'waiting_scan'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export interface PhoneMicPairingSessionInfo {
  sessionId: string;
  phoneToken: string;
  expiresAt: number;
  primaryUrl: string;
  internetUrl: string | null;
  lanUrls: string[];
  isHttpsOrigin: boolean;
}

interface CreateSessionResponse {
  sessionId: string;
  pcSecret: string;
  phoneToken: string;
  expiresAt: number;
  expiresInSeconds: number;
  port: number;
  lanHosts: string[];
  appUrl: string | null;
  requestHost: string | null;
  requestProtocol: string;
}

export interface ValidateSessionResponse {
  valid: boolean;
  sessionId?: string;
  paired?: boolean;
  pcOnline?: boolean;
  expiresAt?: number;
  error?: string;
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower === '[::1]';
}

function buildPairingQueryUrl(baseOrigin: string, sessionId: string, token: string): string {
  const cleanOrigin = baseOrigin.replace(/\/+$/, '');
  const params = new URLSearchParams({
    'phone-mic': sessionId,
    token,
  });
  return `${cleanOrigin}/?${params.toString()}`;
}

export function buildWsSignalingUrl(params: {
  sessionId: string;
  role: 'pc' | 'phone';
  token: string;
}): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const query = new URLSearchParams({
    sessionId: params.sessionId,
    role: params.role,
    token: params.token,
  });
  return `${proto}//${window.location.host}/ws/phone-mic?${query.toString()}`;
}

function createAudioLevelMonitor(
  stream: MediaStream,
  onLevel: (level: number) => void
): () => void {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return () => {};

  let stopped = false;
  let rafId: number | null = null;
  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  let source: MediaStreamAudioSourceNode | null = null;
  try {
    source = ctx.createMediaStreamSource(stream);
  } catch {
    void ctx.close().catch(() => {});
    return () => {};
  }

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.5;
  source.connect(analyser);

  const data = new Uint8Array(analyser.fftSize);
  const tick = () => {
    if (stopped) return;
    analyser.getByteTimeDomainData(data);
    let sumSq = 0;
    for (let i = 0; i < data.length; i++) {
      const sample = (data[i] - 128) / 128;
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / data.length);
    onLevel(Math.min(1, rms * 7.5));
    rafId = window.requestAnimationFrame(tick);
  };
  rafId = window.requestAnimationFrame(tick);

  return () => {
    stopped = true;
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    try {
      source?.disconnect();
    } catch {
      // ignore
    }
    void ctx.close().catch(() => {});
    onLevel(0);
  };
}

export interface PhoneMicPcBridgeCallbacks {
  onStatusChange: (status: PhoneMicStatus) => void;
  onSessionChange: (session: PhoneMicPairingSessionInfo | null) => void;
  onRemoteStreamChange: (stream: MediaStream | null) => void;
  onMutedChange: (muted: boolean) => void;
  onAudioLevel: (level: number) => void;
  onError: (error: string | null) => void;
}

export class PhoneMicPcBridge {
  private callbacks: PhoneMicPcBridgeCallbacks;
  private status: PhoneMicStatus = 'idle';
  private sessionId: string | null = null;
  private pcSecret: string | null = null;
  private sessionInfo: PhoneMicPairingSessionInfo | null = null;

  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private pendingIceCandidates: RTCIceCandidateInit[] = [];
  private remoteStream: MediaStream | null = null;
  private hiddenAudioEl: HTMLAudioElement | null = null;
  private stopLevelMonitor: (() => void) | null = null;
  private pingTimer: number | null = null;
  private muted = false;
  private destroyed = false;

  constructor(callbacks: PhoneMicPcBridgeCallbacks) {
    this.callbacks = callbacks;
  }

  public getRemoteStream(): MediaStream | null {
    return this.remoteStream;
  }

  public isConnected(): boolean {
    return this.status === 'connected' && Boolean(this.remoteStream);
  }

  private setStatus(next: PhoneMicStatus): void {
    this.status = next;
    this.callbacks.onStatusChange(next);
  }

  public async createPairing(): Promise<PhoneMicPairingSessionInfo | null> {
    this.cleanupSession(false);
    this.destroyed = false;
    this.callbacks.onError(null);
    this.setStatus('waiting_scan');

    try {
      const res = await fetch('/api/phone-mic/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = (await res.json().catch(() => ({}))) as CreateSessionResponse & { error?: string };
      if (!res.ok || !data.sessionId || !data.pcSecret || !data.phoneToken) {
        throw new Error(data.error || 'Could not generate pairing session.');
      }

      if (this.destroyed) return null;

      this.sessionId = data.sessionId;
      this.pcSecret = data.pcSecret;

      const origin = window.location.origin;
      const isHttpsOrigin = window.location.protocol === 'https:';
      const currentIsLoopback = isLoopbackHost(window.location.hostname);

      const internetOrigin = data.appUrl || (!currentIsLoopback ? origin : null);
      const internetUrl = internetOrigin
        ? buildPairingQueryUrl(internetOrigin, data.sessionId, data.phoneToken)
        : null;

      const lanProto = isHttpsOrigin ? 'https:' : 'http:';
      const portSuffix = data.port ? `:${data.port}` : '';
      const lanUrls = (data.lanHosts || []).map((ip) =>
        buildPairingQueryUrl(`${lanProto}//${ip}${portSuffix}`, data.sessionId, data.phoneToken)
      );

      const primaryUrl =
        internetUrl ||
        lanUrls[0] ||
        buildPairingQueryUrl(origin, data.sessionId, data.phoneToken);

      const info: PhoneMicPairingSessionInfo = {
        sessionId: data.sessionId,
        phoneToken: data.phoneToken,
        expiresAt: data.expiresAt,
        primaryUrl,
        internetUrl,
        lanUrls,
        isHttpsOrigin: Boolean(isHttpsOrigin || (data.appUrl && data.appUrl.startsWith('https://'))),
      };

      this.sessionInfo = info;
      this.callbacks.onSessionChange(info);
      this.openSignalingSocket();
      return info;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to start phone mic pairing.';
      this.callbacks.onError(msg);
      this.setStatus('error');
      return null;
    }
  }

  private openSignalingSocket(): void {
    if (!this.sessionId || !this.pcSecret || this.destroyed) return;
    if (this.ws) {
      try {
        this.ws.close(1000, 'Reopening');
      } catch {
        // ignore
      }
      this.ws = null;
    }

    const wsUrl = buildWsSignalingUrl({
      sessionId: this.sessionId,
      role: 'pc',
      token: this.pcSecret,
    });
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws || this.destroyed) return;
      if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 15000);
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws || this.destroyed) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'peer_joined' && msg.role === 'phone') {
        this.callbacks.onError(null);
        this.muted = Boolean(msg.phoneMuted);
        this.callbacks.onMutedChange(this.muted);
        this.setStatus('connecting');
        this.preparePeerConnection();
        return;
      }

      if (msg.type === 'offer' && typeof msg.sdp === 'string') {
        void this.handleIncomingOffer(msg.sdp);
        return;
      }

      if (msg.type === 'ice-candidate' && msg.candidate) {
        const candidate = msg.candidate as RTCIceCandidateInit;
        if (this.pc && this.pc.remoteDescription) {
          void this.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        } else {
          this.pendingIceCandidates.push(candidate);
        }
        return;
      }

      if (msg.type === 'mute_state') {
        this.muted = Boolean(msg.muted);
        this.callbacks.onMutedChange(this.muted);
        this.applyMutedToRemoteTracks(this.muted);
        return;
      }

      if (msg.type === 'peer_left' && msg.role === 'phone') {
        this.teardownWebRtcOnly();
        this.callbacks.onError(
          typeof msg.reason === 'string' ? msg.reason : 'Phone microphone disconnected.'
        );
        this.setStatus('waiting_scan');
        return;
      }

      if (msg.type === 'session_terminated') {
        const reason = typeof msg.reason === 'string' ? msg.reason : 'Pairing session ended.';
        this.cleanupSession(false);
        this.callbacks.onError(reason);
        this.setStatus('idle');
      }
    };

    ws.onerror = () => {
      if (this.ws !== ws || this.destroyed) return;
      this.callbacks.onError('Signaling connection interrupted.');
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws || this.destroyed) return;
      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (ev.code === 1000) return;
      if (this.status === 'connected' || this.status === 'waiting_scan' || this.status === 'connecting') {
        this.setStatus('reconnecting');
        window.setTimeout(() => {
          if (!this.destroyed && this.sessionId && this.pcSecret) {
            this.openSignalingSocket();
          }
        }, 1200);
      }
    };
  }

  private preparePeerConnection(): RTCPeerConnection {
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
    }
    this.pendingIceCandidates = [];

    const pc = new RTCPeerConnection({
      iceServers: WEBRTC_ICE_SERVERS,
    });
    this.pc = pc;

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(
          JSON.stringify({
            type: 'ice-candidate',
            candidate: ev.candidate.toJSON(),
          })
        );
      }
    };

    pc.ontrack = (ev) => {
      const incoming = ev.streams?.[0] || new MediaStream([ev.track]);
      this.attachRemoteStream(incoming);
    };

    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === 'connected') {
        this.setStatus('connected');
      } else if (pc.connectionState === 'disconnected') {
        this.setStatus('reconnecting');
      } else if (pc.connectionState === 'failed') {
        this.callbacks.onError('WebRTC peer connection failed. Try reconnecting from your phone.');
        this.setStatus('error');
      }
    };

    return pc;
  }

  private async handleIncomingOffer(sdp: string): Promise<void> {
    try {
      const pc = this.pc || this.preparePeerConnection();
      await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp }));

      while (this.pendingIceCandidates.length > 0) {
        const candidate = this.pendingIceCandidates.shift();
        if (candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        }
      }

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      if (this.ws?.readyState === WebSocket.OPEN && answer.sdp) {
        this.ws.send(
          JSON.stringify({
            type: 'answer',
            sdp: answer.sdp,
          })
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to negotiate WebRTC audio.';
      this.callbacks.onError(msg);
      this.setStatus('error');
    }
  }

  private attachRemoteStream(stream: MediaStream): void {
    this.remoteStream = stream;
    this.applyMutedToRemoteTracks(this.muted);

    // Chrome/Chromium requires a muted <audio> sink on remote WebRTC streams
    // so the jitter buffer continuously pumps samples into Web Audio nodes.
    if (!this.hiddenAudioEl) {
      const el = document.createElement('audio');
      el.autoplay = true;
      el.muted = true;
      el.setAttribute('playsinline', 'true');
      el.style.display = 'none';
      document.body.appendChild(el);
      this.hiddenAudioEl = el;
    }
    this.hiddenAudioEl.srcObject = stream;
    void this.hiddenAudioEl.play().catch(() => {});

    this.stopLevelMonitor?.();
    this.stopLevelMonitor = createAudioLevelMonitor(stream, (lvl) => {
      this.callbacks.onAudioLevel(this.muted ? 0 : lvl);
    });

    this.callbacks.onRemoteStreamChange(stream);
    this.setStatus('connected');
  }

  private applyMutedToRemoteTracks(muted: boolean): void {
    if (!this.remoteStream) return;
    this.remoteStream.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.callbacks.onMutedChange(muted);
    this.applyMutedToRemoteTracks(muted);
    if (muted) {
      this.callbacks.onAudioLevel(0);
    }
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'mute-state', muted }));
    }
  }

  private teardownWebRtcOnly(): void {
    this.stopLevelMonitor?.();
    this.stopLevelMonitor = null;
    if (this.hiddenAudioEl) {
      this.hiddenAudioEl.srcObject = null;
      this.hiddenAudioEl.remove();
      this.hiddenAudioEl = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    this.pendingIceCandidates = [];
    if (this.remoteStream) {
      this.remoteStream = null;
      this.callbacks.onRemoteStreamChange(null);
    }
  }

  private cleanupSession(notifyServer: boolean): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }

    const sid = this.sessionId;
    const secret = this.pcSecret;

    if (notifyServer && this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'disconnect' }));
      } catch {
        // ignore
      }
    }

    if (this.ws) {
      try {
        this.ws.close(1000, 'Closed by PC');
      } catch {
        // ignore
      }
      this.ws = null;
    }

    this.teardownWebRtcOnly();

    if (notifyServer && sid && secret) {
      void fetch(`/api/phone-mic/sessions/${encodeURIComponent(sid)}`, {
        method: 'DELETE',
        headers: { 'x-pc-secret': secret },
      }).catch(() => {});
    }

    this.sessionId = null;
    this.pcSecret = null;
    this.sessionInfo = null;
    this.muted = false;
    this.callbacks.onMutedChange(false);
    this.callbacks.onSessionChange(null);
  }

  public disconnect(): void {
    this.destroyed = true;
    this.cleanupSession(true);
    this.callbacks.onError(null);
    this.setStatus('idle');
  }
}

export interface PhoneSenderCallbacks {
  onStatusChange: (status: PhoneMicStatus) => void;
  onMutedChange: (muted: boolean) => void;
  onAudioLevel: (level: number) => void;
  onError: (error: string | null) => void;
}

export class PhoneMicSenderClient {
  private callbacks: PhoneSenderCallbacks;
  private sessionId: string;
  private activeToken: string;
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private pendingIceCandidates: RTCIceCandidateInit[] = [];
  private stopLevelMonitor: (() => void) | null = null;
  private pingTimer: number | null = null;
  private muted = false;
  private closedByUser = false;

  constructor(sessionId: string, token: string, callbacks: PhoneSenderCallbacks) {
    this.sessionId = sessionId;
    this.activeToken = token;
    this.callbacks = callbacks;
  }

  public static async validate(sessionId: string, token: string): Promise<ValidateSessionResponse> {
    const res = await fetch(
      `/api/phone-mic/sessions/${encodeURIComponent(sessionId)}/validate?token=${encodeURIComponent(token)}`
    );
    const data = (await res.json().catch(() => ({}))) as ValidateSessionResponse;
    if (!res.ok) {
      return {
        valid: false,
        error: data.error || 'Pairing link invalid or expired.',
      };
    }
    return data;
  }

  public async connectAndStream(): Promise<boolean> {
    this.closedByUser = false;
    this.callbacks.onError(null);
    this.callbacks.onStatusChange('connecting');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      this.callbacks.onError(
        'Microphone capture requires a secure HTTPS connection in mobile browsers.'
      );
      this.callbacks.onStatusChange('error');
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      if (this.closedByUser) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }

      this.localStream = stream;
      this.stopLevelMonitor?.();
      this.stopLevelMonitor = createAudioLevelMonitor(stream, (lvl) => {
        this.callbacks.onAudioLevel(this.muted ? 0 : lvl);
      });

      this.openSignalingAndOffer();
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to access phone microphone.';
      const isDenied = /NotAllowedError|PermissionDenied|denied|dismissed/i.test(msg);
      this.callbacks.onError(
        isDenied
          ? 'Microphone permission was denied. Please allow mic access in your browser settings and try again.'
          : msg
      );
      this.callbacks.onStatusChange('error');
      return false;
    }
  }

  private openSignalingAndOffer(): void {
    if (this.closedByUser) return;
    if (this.ws) {
      try {
        this.ws.close(1000, 'Reconnecting');
      } catch {
        // ignore
      }
      this.ws = null;
    }

    const wsUrl = buildWsSignalingUrl({
      sessionId: this.sessionId,
      role: 'phone',
      token: this.activeToken,
    });
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws || this.closedByUser) return;
      if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 15000);
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws || this.closedByUser) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'session_ready') {
        if (typeof msg.reconnectToken === 'string' && msg.reconnectToken) {
          this.activeToken = msg.reconnectToken;
        }
        if (typeof msg.phoneMuted === 'boolean') {
          this.applyLocalMute(msg.phoneMuted, false);
        }
        if (msg.pcOnline) {
          void this.startOffer();
        }
        return;
      }

      if (msg.type === 'peer_joined' && msg.role === 'pc') {
        void this.startOffer();
        return;
      }

      if (msg.type === 'answer' && typeof msg.sdp === 'string') {
        void this.handleAnswer(msg.sdp);
        return;
      }

      if (msg.type === 'ice-candidate' && msg.candidate && this.pc) {
        const candidate = msg.candidate as RTCIceCandidateInit;
        if (this.pc.remoteDescription) {
          void this.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        } else {
          this.pendingIceCandidates.push(candidate);
        }
        return;
      }

      if (msg.type === 'mute_state') {
        this.applyLocalMute(Boolean(msg.muted), false);
        return;
      }

      if (msg.type === 'session_terminated' || (msg.type === 'peer_left' && msg.role === 'pc')) {
        const reason =
          typeof msg.reason === 'string'
            ? msg.reason
            : 'Disconnected from Kitsu on PC.';
        this.stopAll(false);
        this.callbacks.onError(reason);
        this.callbacks.onStatusChange('idle');
      }
    };

    ws.onerror = () => {
      if (this.ws !== ws || this.closedByUser) return;
      this.callbacks.onError('Could not connect to Kitsu signaling server.');
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws || this.closedByUser) return;
      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (ev.code === 1000) return;
      if (ev.code === 4401 || ev.code === 4404 || ev.code === 4409) {
        this.callbacks.onError('Pairing session rejected or expired.');
        this.callbacks.onStatusChange('error');
        return;
      }
      this.callbacks.onStatusChange('reconnecting');
      window.setTimeout(() => {
        if (!this.closedByUser) {
          this.openSignalingAndOffer();
        }
      }, 1500);
    };
  }

  private async startOffer(): Promise<void> {
    if (!this.localStream || this.closedByUser) return;
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
    }
    this.pendingIceCandidates = [];

    const pc = new RTCPeerConnection({
      iceServers: WEBRTC_ICE_SERVERS,
      iceCandidatePoolSize: 4,
    });
    this.pc = pc;

    this.localStream.getAudioTracks().forEach((track) => {
      track.enabled = !this.muted;
      pc.addTrack(track, this.localStream!);
    });

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(
          JSON.stringify({
            type: 'ice-candidate',
            candidate: ev.candidate.toJSON(),
          })
        );
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === 'connected') {
        this.callbacks.onError(null);
        this.callbacks.onStatusChange('connected');
      } else if (pc.connectionState === 'disconnected') {
        this.callbacks.onStatusChange('reconnecting');
      } else if (pc.connectionState === 'failed') {
        this.callbacks.onError('Audio stream connection failed. Tap Retry to reconnect.');
        this.callbacks.onStatusChange('error');
      }
    };

    const offer = await pc.createOffer({
      offerToReceiveAudio: false,
      offerToReceiveVideo: false,
    });
    await pc.setLocalDescription(offer);

    if (this.ws?.readyState === WebSocket.OPEN && offer.sdp) {
      this.ws.send(
        JSON.stringify({
          type: 'offer',
          sdp: offer.sdp,
        })
      );
    }
  }

  private async handleAnswer(sdp: string): Promise<void> {
    if (!this.pc) return;
    await this.pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp }));
    while (this.pendingIceCandidates.length > 0) {
      const candidate = this.pendingIceCandidates.shift();
      if (candidate) {
        await this.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      }
    }
  }

  private applyLocalMute(muted: boolean, notifyPeer: boolean): void {
    this.muted = muted;
    this.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
    if (muted) {
      this.callbacks.onAudioLevel(0);
    }
    this.callbacks.onMutedChange(muted);
    if (notifyPeer && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'mute-state', muted }));
    }
  }

  public setMuted(muted: boolean): void {
    this.applyLocalMute(muted, true);
  }

  public disconnect(): void {
    this.closedByUser = true;
    this.stopAll(true);
    this.callbacks.onStatusChange('idle');
  }

  private stopAll(notifyPeer: boolean): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (notifyPeer && this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'disconnect' }));
      } catch {
        // ignore
      }
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Disconnected by user');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    this.stopLevelMonitor?.();
    this.stopLevelMonitor = null;
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
  }
}
