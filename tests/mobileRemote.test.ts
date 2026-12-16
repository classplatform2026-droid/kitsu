import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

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

  before(async () => {
    getDb();
    manager = new MobileRemoteManager();
    // Use ephemeral port via high range or fallback for embedded test isolation
    manager.configure({
      embeddedMode: true,
      distDir: path.join(testDataDir, 'dist-missing'),
      preferLanPort: 33991,
    });
    const started = await manager.setLanEnabled(true);
    assert.equal(started.ok, true);
    const info = manager.getPcSessionSummary();
    assert.equal(info.lanRunning, true);
    assert.ok(info.lanPort && info.lanPort > 0);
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

    // 8. Revoking device immediately rejects Bearer token
    manager.revokeDevice(pairBody.deviceId);
    const revokedRes = await fetch(`${lanBaseUrl}/api/mobile-remote/state`, {
      headers: { Authorization: `Bearer ${pairBody.accessToken}` },
    });
    assert.equal(revokedRes.status, 401);
  });

  it('cleanly stops embedded LAN bridge when disabled', async () => {
    const offRes = await manager.setLanEnabled(false);
    assert.equal(offRes.ok, true);
    const info = manager.getPcSessionSummary();
    assert.equal(info.lanRunning, false);
    assert.equal(info.lanPort, null);
  });
});
