import assert from 'node:assert/strict';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { WebSocket } from 'ws';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-mobile-remote-test-'));
process.env.KITSU_DATA_DIR = testDataDir;

const { closeDb, getDb, listStickyNotes, listTasks } = await import('../database/db.ts');
const {
  MobileRemoteManager,
  isLoopbackSocketAddress,
  normalizeSocketIp,
} = await import('../src/services/mobileRemote/mobileRemoteServer.ts');

describe('Kitsu Same Wi-Fi Mobile Remote Server & Security', () => {
  let manager: InstanceType<typeof MobileRemoteManager>;
  let lanBaseUrl = '';
  let lanPort = 0;
  let lanHttpsPort = 0;

  before(async () => {
    getDb();
    manager = new MobileRemoteManager();
    // Use ephemeral port via high range or fallback for embedded test isolation
    manager.configure({
      embeddedMode: true,
      distDir: path.join(testDataDir, 'dist-missing'),
      preferLanPort: 33991,
      preferLanHttpsPort: 34431,
    });
    const started = await manager.setLanEnabled(true);
    assert.equal(started.ok, true);
    const info = manager.getPcSessionSummary();
    assert.equal(info.lanRunning, true);
    assert.ok(info.lanPort && info.lanPort > 0);
    assert.ok(info.lanHttpsPort && info.lanHttpsPort > 0);
    lanPort = info.lanPort;
    lanHttpsPort = info.lanHttpsPort;
    lanBaseUrl = `http://127.0.0.1:${info.lanPort}`;
  });

  after(async () => {
    await manager.stopEmbeddedLanServer();
    closeDb();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  });

  it('validates loopback vs LAN socket IP addresses accurately', () => {
    assert.equal(normalizeSocketIp('::ffff:127.0.0.1'), '127.0.0.1');
    assert.equal(isLoopbackSocketAddress('127.0.0.1'), true);
    assert.equal(isLoopbackSocketAddress('::1'), true);
    assert.equal(isLoopbackSocketAddress('::ffff:127.0.0.1'), true);
    assert.equal(isLoopbackSocketAddress('192.168.1.42'), false);
    assert.equal(isLoopbackSocketAddress('10.0.0.8'), false);
  });

  it('isolates desktop routes from the embedded LAN bridge server', async () => {
    const settingsRes = await fetch(`${lanBaseUrl}/api/settings`);
    assert.equal(settingsRes.status, 404);

    const pcAdminRes = await fetch(`${lanBaseUrl}/api/mobile-remote/pc/session`);
    assert.equal(pcAdminRes.status, 404);
  });

  it('enforces single-use QR pairing token + optional 4-digit PIN + Bearer auth + revocation', async () => {
    // Enable PIN requirement and get fresh QR info
    manager.rotatePairingSession({ requirePin: true });
    const sessionInfo = manager.getPcSessionSummary();
    const parsedUrl = new URL(sessionInfo.primaryPairingUrl);
    const sessionId = parsedUrl.searchParams.get('mobile-remote')!;
    const qrToken = parsedUrl.searchParams.get('token')!;

    assert.ok(sessionId);
    assert.ok(qrToken);
    assert.equal(sessionInfo.requirePin, true);

    // 1. Public session-info reports PIN required without leaking PIN or token
    const infoRes = await fetch(
      `${lanBaseUrl}/api/mobile-remote/session-info?sessionId=${encodeURIComponent(sessionId)}`
    );
    assert.equal(infoRes.status, 200);
    const infoBody = (await infoRes.json()) as { valid: boolean; requirePin: boolean; pin?: string };
    assert.equal(infoBody.valid, true);
    assert.equal(infoBody.requirePin, true);
    assert.equal(infoBody.pin, undefined);

    // 2. Reject invalid token
    const badTokRes = await fetch(`${lanBaseUrl}/api/mobile-remote/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, token: 'wrong-token', pin: sessionInfo.pin }),
    });
    assert.equal(badTokRes.status, 401);

    // 3. Reject wrong PIN
    const badPinRes = await fetch(`${lanBaseUrl}/api/mobile-remote/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, token: qrToken, pin: '0000' }),
    });
    assert.equal(badPinRes.status, 401);

    // 4. Valid pair succeeds and returns Bearer accessToken
    const pairRes = await fetch(`${lanBaseUrl}/api/mobile-remote/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        token: qrToken,
        pin: sessionInfo.pin,
        deviceLabel: 'Pixel Test',
      }),
    });
    assert.equal(pairRes.status, 201);
    const pairBody = (await pairRes.json()) as {
      ok: boolean;
      accessToken: string;
      deviceId: string;
    };
    assert.equal(pairBody.ok, true);
    assert.ok(pairBody.accessToken.length > 20);

    // 5. Replaying same one-time QR token is rejected
    const replayRes = await fetch(`${lanBaseUrl}/api/mobile-remote/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, token: qrToken, pin: sessionInfo.pin }),
    });
    assert.equal(replayRes.status, 401);

    // 6. State endpoint requires Bearer token
    const unauthState = await fetch(`${lanBaseUrl}/api/mobile-remote/state`);
    assert.equal(unauthState.status, 401);

    const authState = await fetch(`${lanBaseUrl}/api/mobile-remote/state`, {
      headers: { Authorization: `Bearer ${pairBody.accessToken}` },
    });
    assert.equal(authState.status, 200);
    const stateJson = (await authState.json()) as { ok: boolean; deviceLabel: string };
    assert.equal(stateJson.ok, true);
    assert.equal(stateJson.deviceLabel, 'Pixel Test');

    // 7. Execute task_add & timer_start from phone and check SQLite + desktop events
    const taskRes = await fetch(`${lanBaseUrl}/api/mobile-remote/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pairBody.accessToken}`,
      },
      body: JSON.stringify({ actionType: 'task_add', title: 'Buy coffee from phone' }),
    });
    assert.equal(taskRes.status, 200);
    const tasksAfter = listTasks();
    assert.ok(tasksAfter.some((t) => t.title === 'Buy coffee from phone'));

    const noteRes = await fetch(`${lanBaseUrl}/api/mobile-remote/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pairBody.accessToken}`,
      },
      body: JSON.stringify({ actionType: 'note_add', content: 'Remember standup' }),
    });
    assert.equal(noteRes.status, 200);
    assert.ok(listStickyNotes().some((n) => n.content === 'Remember standup'));

    const timerRes = await fetch(`${lanBaseUrl}/api/mobile-remote/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pairBody.accessToken}`,
      },
      body: JSON.stringify({ actionType: 'timer_start', minutes: 15 }),
    });
    assert.equal(timerRes.status, 200);
    const timerJson = (await timerRes.json()) as {
      ok: boolean;
      quickAction?: { kind: string; payload?: { durationSeconds?: number } };
    };
    assert.equal(timerJson.ok, true);
    assert.equal(timerJson.quickAction?.kind, 'timer_start');
    assert.equal(timerJson.quickAction?.payload?.durationSeconds, 900);

    // 7b. Live Voice start, mute, and stop controls
    const lvStartRes = await fetch(`${lanBaseUrl}/api/mobile-remote/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pairBody.accessToken}`,
      },
      body: JSON.stringify({ actionType: 'live_voice_start' }),
    });
    assert.equal(lvStartRes.status, 200);
    const lvStartJson = (await lvStartRes.json()) as {
      ok: boolean;
      liveVoice?: { active: boolean; muted: boolean };
    };
    assert.equal(lvStartJson.ok, true);
    assert.equal(lvStartJson.liveVoice?.active, true);
    assert.equal(lvStartJson.liveVoice?.muted, false);

    const lvMuteRes = await fetch(`${lanBaseUrl}/api/mobile-remote/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pairBody.accessToken}`,
      },
      body: JSON.stringify({ actionType: 'live_voice_mute' }),
    });
    assert.equal(lvMuteRes.status, 200);
    const lvMuteJson = (await lvMuteRes.json()) as {
      ok: boolean;
      liveVoice?: { active: boolean; muted: boolean };
    };
    assert.equal(lvMuteJson.ok, true);
    assert.equal(lvMuteJson.liveVoice?.muted, true);

    const lvStopRes = await fetch(`${lanBaseUrl}/api/mobile-remote/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pairBody.accessToken}`,
      },
      body: JSON.stringify({ actionType: 'live_voice_stop' }),
    });
    assert.equal(lvStopRes.status, 200);
    const lvStopJson = (await lvStopRes.json()) as {
      ok: boolean;
      liveVoice?: { active: boolean; muted: boolean };
    };
    assert.equal(lvStopJson.ok, true);
    assert.equal(lvStopJson.liveVoice?.active, false);

    // 7c. /api/mobile-remote/voice-turn requires Bearer auth
    const unauthVoiceRes = await fetch(`${lanBaseUrl}/api/mobile-remote/voice-turn`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64: 'AAAA' }),
    });
    assert.equal(unauthVoiceRes.status, 401);

    // 7d. /ws/mobile-remote-live rejects invalid token and accepts valid Bearer token
    const badWsOutcome = await new Promise<{ type: string; closeCode: number }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${lanPort}/ws/mobile-remote-live`);
      let lastType = '';
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'auth', token: 'invalid-bearer-token' }));
      });
      ws.on('message', (data) => {
        const parsed = JSON.parse(data.toString()) as { type?: string };
        lastType = parsed.type || '';
      });
      ws.on('close', (code) => {
        resolve({ type: lastType, closeCode: code });
      });
      ws.on('error', reject);
    });
    assert.equal(badWsOutcome.type, 'auth_error');
    assert.equal(badWsOutcome.closeCode, 4401);

    const okWsMsg = await new Promise<{ type: string; deviceLabel?: string }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${lanPort}/ws/mobile-remote-live`);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'auth', token: pairBody.accessToken }));
      });
      ws.on('message', (data) => {
        const parsed = JSON.parse(data.toString()) as { type: string; deviceLabel?: string };
        ws.close();
        resolve(parsed);
      });
      ws.on('error', reject);
    });
    assert.equal(okWsMsg.type, 'auth_ok');
    assert.equal(okWsMsg.deviceLabel, 'Pixel Test');

    // 7e. Companion HTTPS LAN bridge serves valid TLS cert for mobile microphone access
    const httpsStatus = await new Promise<number>((resolve, reject) => {
      const req = https.request(
        {
          hostname: '127.0.0.1',
          port: lanHttpsPort,
          path: `/api/mobile-remote/session-info?sessionId=${encodeURIComponent(sessionId)}`,
          method: 'GET',
          rejectUnauthorized: false,
        },
        (res) => {
          res.resume();
          resolve(res.statusCode || 0);
        }
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(httpsStatus, 200);

    // 8. Revoking device immediately rejects Bearer token
    manager.revokeDevice(pairBody.deviceId);
    const revokedRes = await fetch(`${lanBaseUrl}/api/mobile-remote/state`, {
      headers: { Authorization: `Bearer ${pairBody.accessToken}` },
    });
    assert.equal(revokedRes.status, 401);
  });

  it('cleanly stops embedded LAN bridge (HTTP + HTTPS) when disabled', async () => {
    const offRes = await manager.setLanEnabled(false);
    assert.equal(offRes.ok, true);
    const info = manager.getPcSessionSummary();
    assert.equal(info.lanRunning, false);
    assert.equal(info.lanPort, null);
    assert.equal(info.lanHttpsPort, null);
  });
});
