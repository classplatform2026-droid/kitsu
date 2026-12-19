import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  Mic,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import QRCode from 'qrcode';
import { api } from '../../services/apiClient';
import type { MobileRemotePcSessionInfo } from '../../types/kitsu';

function formatCountdown(msRemaining: number): string {
  const totalSeconds = Math.max(0, Math.floor(msRemaining / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function MobileRemotePanel() {
  const [info, setInfo] = useState<MobileRemotePcSessionInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [selectedUrlIdx, setSelectedUrlIdx] = useState(0);
  const [linkMode, setLinkMode] = useState<'https' | 'http'>('https');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadSession = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.getMobileRemoteSession();
      setInfo(res);
      setErrorMsg(res.lanError || null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Mobile Remote status.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSession(false);
    const poll = window.setInterval(() => {
      void loadSession(true);
    }, 4000);
    return () => window.clearInterval(poll);
  }, [loadSession]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const hasHttps = Boolean(info && info.httpsPairingUrls && info.httpsPairingUrls.length > 0);
  const effectiveMode: 'https' | 'http' = hasHttps ? linkMode : 'http';

  const availableUrls = useMemo(() => {
    if (!info) return [];
    if (effectiveMode === 'https' && info.httpsPairingUrls?.length > 0) {
      return info.httpsPairingUrls;
    }
    if (info.pairingUrls.length > 0) return info.pairingUrls;
    return info.primaryPairingUrl ? [info.primaryPairingUrl] : [];
  }, [effectiveMode, info]);

  const activeUrl = useMemo(() => {
    if (availableUrls.length === 0) return '';
    return availableUrls[selectedUrlIdx] || availableUrls[0];
  }, [availableUrls, selectedUrlIdx]);

  useEffect(() => {
    if (selectedUrlIdx >= availableUrls.length) {
      setSelectedUrlIdx(0);
    }
  }, [availableUrls.length, selectedUrlIdx]);

  useEffect(() => {
    let cancelled = false;
    if (!activeUrl || !info?.lanEnabled || !info?.lanRunning) {
      setQrDataUrl('');
      return;
    }
    void QRCode.toDataURL(activeUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: '#0B0F17',
        light: '#F5F8FF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [activeUrl, info?.lanEnabled, info?.lanRunning]);

  const handleToggleLan = async () => {
    if (!info || toggling) return;
    setToggling(true);
    setErrorMsg(null);
    try {
      const res = await api.toggleMobileRemoteLan(!info.lanEnabled);
      setInfo(res);
      if (res.error) setErrorMsg(res.error);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to toggle Wi-Fi Mobile Remote.');
    } finally {
      setToggling(false);
    }
  };

  const handleTogglePin = async () => {
    if (!info) return;
    try {
      const res = await api.updateMobileRemoteConfig({ requirePin: !info.requirePin });
      setInfo(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update PIN setting.');
    }
  };

  const handleRotateQr = async () => {
    try {
      const res = await api.updateMobileRemoteConfig({ rotateQr: true, newSessionId: false });
      setInfo(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to rotate QR code.');
    }
  };

  const handleRevoke = async (deviceId?: string) => {
    try {
      const res = await api.revokeMobileRemoteDevices(
        deviceId ? { deviceId } : { revokeAll: true }
      );
      setInfo(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to disconnect device.');
    }
  };

  const handleCopyUrl = async () => {
    if (!activeUrl) return;
    try {
      await navigator.clipboard.writeText(activeUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const msRemaining = info ? Math.max(0, info.pairExpiresAt - nowMs) : 0;

  if (loading && !info) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-[#2C3340] bg-[#161A22] py-16 text-xs text-[#8F9BAD] gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-[#368BFF]" />
        <span>Loading Mobile Remote status...</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Status & ON/OFF Toggle */}
      <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                info?.lanEnabled && info?.lanRunning
                  ? 'border-[#42C98A]/40 bg-[#42C98A]/10 text-[#42C98A]'
                  : 'border-[#2C3340] bg-[#1D222B] text-[#8F9BAD]'
              }`}
            >
              {info?.lanEnabled && info?.lanRunning ? (
                <Wifi className="h-5 w-5" />
              ) : (
                <WifiOff className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
                  Same Wi-Fi Mobile Remote
                </h2>
                <span
                  className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${
                    info?.lanEnabled && info?.lanRunning
                      ? 'border-[#42C98A]/40 bg-[#42C98A]/10 text-[#42C98A]'
                      : 'border-[#2C3340] bg-[#1D222B] text-[#8F9BAD]'
                  }`}
                >
                  {info?.lanEnabled && info?.lanRunning
                    ? info.lanHttpsPort
                      ? `Active · HTTPS ${info.lanHttpsPort} / HTTP ${info.lanPort ?? '3399'}`
                      : `Active · Port ${info.lanPort ?? '3399'}`
                    : 'Off (Local Only)'}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#8F9BAD] leading-relaxed">
                Speak into your phone&apos;s mic for Live Voice, run PC commands, toggle media/volume, take Screen Peek, start timers, or chat over the same Wi-Fi without installing any mobile app.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleToggleLan()}
            disabled={toggling}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              info?.lanEnabled
                ? 'border border-[#F06D78]/40 bg-[#F06D78]/15 text-[#F06D78] hover:bg-[#F06D78]/25'
                : 'bg-[#368BFF] text-[#E8F0FF] hover:bg-[#5BA2FF]'
            }`}
          >
            {toggling ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : info?.lanEnabled ? (
              <WifiOff className="h-3.5 w-3.5" />
            ) : (
              <Wifi className="h-3.5 w-3.5" />
            )}
            <span>{info?.lanEnabled ? 'Turn Off Wi-Fi Remote' : 'Turn On Wi-Fi Remote'}</span>
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3.5 py-2.5 text-xs text-[#F06D78]">
            {errorMsg}
          </div>
        )}

        {info?.emergencyStopped && (
          <div className="flex items-center gap-2 rounded-lg border border-[#F5B74F]/40 bg-[#F5B74F]/10 px-3.5 py-2.5 text-xs text-[#F5B74F]">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>Emergency Stop is active on PC. Remote PC automation actions are paused until reset.</span>
          </div>
        )}
      </section>

      {/* Main Grid: QR Pairing + Devices/Log */}
      {info?.lanEnabled && info?.lanRunning ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: QR Code + Security */}
          <section className="lg:col-span-6 rounded-xl border border-[#2C3340] bg-[#161A22] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#E8F0FF]">
                <QrCode className="h-4 w-4 text-[#5BA2FF]" />
                <span>Scan with Phone Camera</span>
              </div>
              <span className="font-mono text-[11px] text-[#8F9BAD] tabular-nums">
                Expires in {formatCountdown(msRemaining)}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-5">
              <div className="flex h-[228px] w-[228px] shrink-0 items-center justify-center rounded-xl border border-[#2C3340] bg-[#F5F8FF] p-2">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="Scan QR code to open Kitsu Mobile Remote"
                    className="h-52 w-52 rounded-lg"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-xs text-[#475569]">
                    <QrCode className="h-7 w-7 text-[#368BFF]" />
                    <span>Preparing QR...</span>
                  </div>
                )}
              </div>

              <div className="flex-1 w-full space-y-3 text-xs min-w-0">
                <ol className="space-y-1.5 text-[#8F9BAD] list-decimal list-inside leading-relaxed">
                  <li>Connect your phone to the <span className="text-[#E8F0FF] font-medium">same Wi-Fi</span> as this PC.</li>
                  <li>Scan the QR code with your phone camera (or copy link below).</li>
                  <li>Tap <span className="text-[#E8F0FF] font-medium">Live Voice (Phone Mic)</span> to talk directly to Kitsu from your phone.</li>
                </ol>

                {hasHttps && (
                  <div className="space-y-1.5">
                    <div className="inline-flex w-full rounded-lg border border-[#2C3340] bg-[#111318] p-0.5">
                      <button
                        type="button"
                        onClick={() => setLinkMode('https')}
                        className={`flex-1 inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-medium cursor-pointer ${
                          effectiveMode === 'https'
                            ? 'bg-[#223552] text-[#E8F0FF]'
                            : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                        }`}
                      >
                        <Mic className="h-3 w-3 text-[#42C98A]" />
                        <span>HTTPS · Phone Mic</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setLinkMode('http')}
                        className={`flex-1 rounded-md px-2 py-1.5 text-[11px] font-medium cursor-pointer ${
                          effectiveMode === 'http'
                            ? 'bg-[#223552] text-[#E8F0FF]'
                            : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                        }`}
                      >
                        HTTP · Quick
                      </button>
                    </div>
                    {effectiveMode === 'https' && (
                      <p className="text-[11px] text-[#42C98A]/90 leading-snug">
                        First time on phone: tap <span className="font-medium text-[#E8F0FF]">Advanced &rarr; Proceed</span> once so your phone browser unlocks the microphone over Wi-Fi.
                      </p>
                    )}
                  </div>
                )}

                {availableUrls.length > 1 && (
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-[#8F9BAD]">
                      Wi-Fi / LAN Adapter IP
                    </label>
                    <select
                      value={selectedUrlIdx}
                      onChange={(e) => setSelectedUrlIdx(Number(e.target.value))}
                      className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-2.5 py-2 text-xs font-mono text-[#E8F0FF]"
                    >
                      {availableUrls.map((u, idx) => (
                        <option key={u} value={idx}>
                          {new URL(u).host}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-[#42C98A]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-[#8F9BAD]" />
                    )}
                    <span>{copied ? 'Copied URL' : 'Copy Link'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleRotateQr()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-[#5BA2FF]" />
                    <span>New QR</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Security & PIN Bar */}
            <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs">
                  <ShieldCheck className="h-4 w-4 text-[#42C98A] shrink-0" />
                  <span className="font-medium text-[#E8F0FF]">Require 4-digit PIN when pairing</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleTogglePin()}
                  className={`rounded-lg border px-3 py-1 text-xs font-medium cursor-pointer ${
                    info.requirePin
                      ? 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                      : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                  }`}
                >
                  {info.requirePin ? 'PIN On' : 'PIN Off'}
                </button>
              </div>

              {info.requirePin && (
                <div className="flex items-center justify-between rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-[#8F9BAD]">
                    <KeyRound className="h-3.5 w-3.5 text-[#5BA2FF]" />
                    <span>Pairing PIN:</span>
                  </span>
                  <span className="font-mono text-base font-bold tracking-[0.25em] text-[#E8F0FF]">
                    {info.pin}
                  </span>
                </div>
              )}

              <p className="text-[11px] text-[#8F9BAD] leading-relaxed">
                Isolated LAN bridge: only Mobile Remote &amp; Phone Mic endpoints are exposed on Wi-Fi{' '}
                {info.lanHttpsPort ? (
                  <>
                    ports <span className="font-mono text-[#E8F0FF]">{info.lanHttpsPort}</span> (HTTPS) /{' '}
                    <span className="font-mono text-[#E8F0FF]">{info.lanPort}</span> (HTTP)
                  </>
                ) : (
                  <>
                    port <span className="font-mono text-[#E8F0FF]">{info.lanPort}</span>
                  </>
                )}
                . If your phone cannot open the link in <span className="text-[#E8F0FF]">.exe</span>, allow Kitsu in Windows Defender Firewall (Private Network).
              </p>
            </div>
          </section>

          {/* Right: Paired Devices + Live Command Activity */}
          <section className="lg:col-span-6 space-y-5">
            {/* Connected Devices */}
            <div className="rounded-xl border border-[#2C3340] bg-[#161A22] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#E8F0FF]">
                  <Smartphone className="h-4 w-4 text-[#5BA2FF]" />
                  <span>Connected Phones ({info.connectedDevices.length})</span>
                </div>
                {info.connectedDevices.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleRevoke()}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-2.5 py-1 text-[11px] font-medium text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Revoke All</span>
                  </button>
                )}
              </div>

              {info.connectedDevices.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#2C3340] bg-[#111318] px-4 py-5 text-center text-xs text-[#8F9BAD]">
                  No phone paired yet. Scan the QR code to link your phone.
                </div>
              ) : (
                <div className="space-y-2">
                  {info.connectedDevices.map((dev) => (
                    <div
                      key={dev.deviceId}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#E8F0FF] truncate">{dev.deviceLabel}</div>
                        <div className="text-[11px] font-mono text-[#8F9BAD]">
                          {dev.remoteIp} · active {new Date(dev.lastSeenAt).toLocaleTimeString()}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRevoke(dev.deviceId)}
                        className="rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-2.5 py-1 text-[11px] font-medium text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer shrink-0"
                      >
                        Kick
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent Mobile Commands */}
            <div className="rounded-xl border border-[#2C3340] bg-[#161A22] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#E8F0FF]">Recent Remote Commands</h3>
                <span className="font-mono text-[11px] text-[#8F9BAD]">Live feed</span>
              </div>

              {info.recentCommands.length === 0 ? (
                <div className="rounded-lg border border-[#2C3340] bg-[#111318] px-4 py-5 text-center text-xs text-[#8F9BAD]">
                  Commands sent from your paired phone will appear here.
                </div>
              ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {info.recentCommands.map((cmd) => (
                    <div
                      key={cmd.id}
                      className="rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#5BA2FF] truncate">
                          {cmd.deviceLabel}: {cmd.commandText}
                        </span>
                        <span className="font-mono text-[10px] text-[#8F9BAD] shrink-0">
                          {new Date(cmd.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#929DAD] line-clamp-2">{cmd.replyText}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      ) : (
        <div className="rounded-xl border border-[#2C3340] bg-[#161A22] p-6 text-center space-y-2">
          <WifiOff className="mx-auto h-7 w-7 text-[#8F9BAD]" />
          <div className="text-sm font-semibold text-[#E8F0FF]">
            Wi-Fi Mobile Remote is Currently Turned Off
          </div>
          <p className="mx-auto max-w-md text-xs text-[#8F9BAD] leading-relaxed">
            Click <span className="text-[#E8F0FF] font-medium">Turn On Wi-Fi Remote</span> above to start the local LAN bridge and generate a QR code for your phone.
          </p>
        </div>
      )}
    </div>
  );
}
