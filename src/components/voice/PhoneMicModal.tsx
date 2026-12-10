import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Loader2,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  QrCode,
  RefreshCw,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useKitsu } from '../../store/KitsuContext';

function formatCountdown(msRemaining: number): string {
  const totalSeconds = Math.max(0, Math.floor(msRemaining / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function PhoneMicModal() {
  const {
    phoneMicModalOpen,
    setPhoneMicModalOpen,
    phoneMicStatus,
    phoneMicSession,
    phoneMicMuted,
    phoneMicLevel,
    phoneMicError,
    isPhoneMicConnected,
    startPhoneMicPairing,
    disconnectPhoneMic,
    togglePhoneMicMute,
    isLiveVoiceActive,
    startLiveConversation,
    endLiveConversation,
  } = useKitsu();

  const [urlMode, setUrlMode] = useState<'internet' | 'lan'>('internet');
  const [selectedLanIdx, setSelectedLanIdx] = useState(0);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Automatically create a pairing session when opening the modal while idle
  useEffect(() => {
    if (!phoneMicModalOpen) return;
    if (phoneMicStatus === 'idle' && !phoneMicSession) {
      void startPhoneMicPairing();
    }
  }, [phoneMicModalOpen, phoneMicStatus, phoneMicSession, startPhoneMicPairing]);

  // Default to best reachable URL whenever a fresh session arrives
  useEffect(() => {
    if (!phoneMicSession) return;
    setSelectedLanIdx(0);
    if (phoneMicSession.internetUrl) {
      setUrlMode('internet');
    } else if (phoneMicSession.lanUrls.length > 0) {
      setUrlMode('lan');
    }
  }, [phoneMicSession]);

  // Countdown tick for token expiration
  useEffect(() => {
    if (!phoneMicModalOpen || !phoneMicSession || isPhoneMicConnected) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [phoneMicModalOpen, phoneMicSession, isPhoneMicConnected]);

  const activeUrl = useMemo(() => {
    if (!phoneMicSession) return '';
    if (urlMode === 'lan' && phoneMicSession.lanUrls.length > 0) {
      return phoneMicSession.lanUrls[selectedLanIdx] || phoneMicSession.lanUrls[0];
    }
    return phoneMicSession.internetUrl || phoneMicSession.primaryUrl;
  }, [phoneMicSession, urlMode, selectedLanIdx]);

  const msRemaining = phoneMicSession ? Math.max(0, phoneMicSession.expiresAt - nowMs) : 0;
  const isExpired = Boolean(phoneMicSession && !isPhoneMicConnected && msRemaining <= 0);
  const activeUrlIsHttpLan = activeUrl.startsWith('http://') && !activeUrl.includes('localhost');

  // Generate QR Code DataURL locally whenever activeUrl changes
  useEffect(() => {
    let cancelled = false;
    if (!activeUrl || isExpired) {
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
  }, [activeUrl, isExpired]);

  if (!phoneMicModalOpen) return null;

  const handleCopyUrl = async () => {
    if (!activeUrl) return;
    try {
      await navigator.clipboard.writeText(activeUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked fallback ignored
    }
  };

  const statusMeta =
    phoneMicStatus === 'connected'
      ? { label: phoneMicMuted ? 'Connected · Muted' : 'Connected · Streaming Live', color: 'text-[#42C98A]' }
      : phoneMicStatus === 'connecting'
        ? { label: 'Phone joined · Negotiating WebRTC...', color: 'text-[#5BA2FF]' }
        : phoneMicStatus === 'reconnecting'
          ? { label: 'Reconnecting stream...', color: 'text-[#EAB308]' }
          : phoneMicStatus === 'error'
            ? { label: 'Connection Error', color: 'text-[#F06D78]' }
            : isExpired
              ? { label: 'QR Code Expired', color: 'text-[#F06D78]' }
              : { label: 'Waiting for phone scan...', color: 'text-[#5BA2FF]' };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="phone-mic-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#2C3340] bg-[#161A22] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#2C3340] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#223552] text-[#5BA2FF] shrink-0">
              <Smartphone className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="phone-mic-modal-title"
                className="font-display text-sm font-semibold text-[#E8F0FF] truncate"
              >
                Connect Phone Microphone
              </h3>
              <p className={`text-[11px] font-medium ${statusMeta.color}`}>{statusMeta.label}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPhoneMicModalOpen(false)}
            className="rounded-lg border border-[#2C3340] bg-[#1D222B] p-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Connected View */}
          {isPhoneMicConnected ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#42C98A]/35 bg-[#42C98A]/10 p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#42C98A]" />
                    <span className="text-xs font-semibold text-[#E8F0FF]">
                      Phone Audio Active via WebRTC
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-[#42C98A]">Low Latency</span>
                </div>

                {/* Live Phone Audio Meter */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[#8F9BAD]">
                    <span>Incoming Phone Mic Level</span>
                    <span>{phoneMicMuted ? 'Muted' : `${Math.round(phoneMicLevel * 100)}%`}</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#111318] border border-[#2C3340]">
                    <div
                      className="h-full bg-[#42C98A] transition-[width] duration-75"
                      style={{
                        width: `${phoneMicMuted ? 0 : Math.min(100, Math.round(phoneMicLevel * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-3.5 text-xs text-[#8F9BAD] leading-relaxed">
                Your phone microphone is connected directly to Kitsu&apos;s Live Voice system. Start a Live Conversation below to talk hands-free in Bangladeshi Bengali or English.
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {isLiveVoiceActive ? (
                  <button
                    type="button"
                    onClick={endLiveConversation}
                    className="inline-flex flex-1 min-w-[160px] items-center justify-center gap-2 rounded-lg bg-[#F06D78] px-4 py-2.5 text-xs font-semibold text-[#111318] hover:opacity-90 cursor-pointer"
                  >
                    <PhoneOff className="h-4 w-4" />
                    <span>End Live Conversation</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startLiveConversation()}
                    className="inline-flex flex-1 min-w-[160px] items-center justify-center gap-2 rounded-lg bg-[#368BFF] px-4 py-2.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                  >
                    <PhoneCall className="h-4 w-4" />
                    <span>Start Live Talk Now</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={togglePhoneMicMute}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium cursor-pointer ${
                    phoneMicMuted
                      ? 'border-[#EAB308]/60 bg-[#EAB308]/10 text-[#EAB308]'
                      : 'border-[#2C3340] bg-[#1D222B] text-[#E8F0FF] hover:border-[#368BFF]'
                  }`}
                >
                  {phoneMicMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  <span>{phoneMicMuted ? 'Unmute' : 'Mute'}</span>
                </button>

                <button
                  type="button"
                  onClick={disconnectPhoneMic}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3.5 py-2.5 text-xs font-medium text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
                >
                  <span>Disconnect</span>
                </button>
              </div>
            </div>
          ) : (
            /* QR Pairing View */
            <>
              <div className="flex flex-col sm:flex-row gap-5 items-center">
                {/* QR Box */}
                <div className="flex h-[228px] w-[228px] shrink-0 flex-col items-center justify-center rounded-xl border border-[#2C3340] bg-[#F5F8FF] p-2">
                  {phoneMicStatus === 'connecting' ? (
                    <div className="flex flex-col items-center gap-2 text-[#161A22]">
                      <Loader2 className="h-7 w-7 animate-spin text-[#368BFF]" />
                      <span className="text-xs font-medium">Linking audio stream...</span>
                    </div>
                  ) : qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="Scan QR code with your phone camera to connect microphone"
                      className="h-52 w-52 rounded-lg"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-center px-3 text-[#475569]">
                      <QrCode className="h-8 w-8 text-[#368BFF]" />
                      <span className="text-xs font-medium">
                        {isExpired ? 'QR code expired' : 'Generating QR...'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Instructions & Mode Switcher */}
                <div className="flex-1 space-y-3 text-xs min-w-0 w-full">
                  <ol className="space-y-2 text-[#8F9BAD] list-decimal list-inside leading-relaxed">
                    <li>Open your phone&apos;s camera or QR scanner.</li>
                    <li>Scan the QR code to open the lightweight mobile mic page (no app needed).</li>
                    <li>Tap <span className="text-[#E8F0FF] font-medium">Start Microphone</span> on your phone and allow permission.</li>
                  </ol>

                  {phoneMicSession && (
                    <div className="flex items-center justify-between rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-[11px]">
                      <span className="text-[#8F9BAD]">Token expires in</span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          msRemaining < 45000 ? 'text-[#F06D78]' : 'text-[#E8F0FF]'
                        }`}
                      >
                        {formatCountdown(msRemaining)}
                      </span>
                    </div>
                  )}

                  {/* Connection Mode Selector (Internet vs Same Wi-Fi LAN) */}
                  {phoneMicSession && (phoneMicSession.internetUrl || phoneMicSession.lanUrls.length > 0) && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-[#8F9BAD]">Pairing Route</div>
                      <div className="grid grid-cols-2 gap-2">
                        {phoneMicSession.internetUrl && (
                          <button
                            type="button"
                            onClick={() => setUrlMode('internet')}
                            className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer ${
                              urlMode === 'internet'
                                ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                                : 'border-[#2C3340] bg-[#111318] text-[#8F9BAD] hover:text-[#E8F0FF]'
                            }`}
                          >
                            <Globe className="h-3.5 w-3.5" />
                            <span>Internet / HTTPS</span>
                          </button>
                        )}
                        {phoneMicSession.lanUrls.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setUrlMode('lan')}
                            className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer ${
                              urlMode === 'lan'
                                ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                                : 'border-[#2C3340] bg-[#111318] text-[#8F9BAD] hover:text-[#E8F0FF]'
                            }`}
                          >
                            <Wifi className="h-3.5 w-3.5" />
                            <span>Same Wi-Fi LAN</span>
                          </button>
                        )}
                      </div>

                      {urlMode === 'lan' && phoneMicSession.lanUrls.length > 1 && (
                        <select
                          value={selectedLanIdx}
                          onChange={(e) => setSelectedLanIdx(Number(e.target.value))}
                          className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-2.5 py-1.5 text-[11px] text-[#E8F0FF]"
                        >
                          {phoneMicSession.lanUrls.map((u, i) => (
                            <option key={u} value={i}>
                              {new URL(u).host}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {activeUrlIsHttpLan && (
                <div className="rounded-lg border border-[#EAB308]/35 bg-[#EAB308]/10 px-3 py-2 text-[11px] text-[#EAB308] leading-relaxed">
                  Note: Mobile browsers restrict microphone access on plain HTTP LAN addresses unless served over HTTPS or localhost tunneling. Switch to <span className="font-semibold">Internet / HTTPS</span> when hosted online.
                </div>
              )}

              {phoneMicError && (
                <div className="rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 py-2 text-xs text-[#F06D78]">
                  {phoneMicError}
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2C3340] pt-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void startPhoneMicPairing()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-[#5BA2FF]" />
                    <span>Regenerate QR</span>
                  </button>

                  {activeUrl && (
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
                      <span>{copied ? 'Copied' : 'Copy Link'}</span>
                    </button>
                  )}
                </div>

                {phoneMicSession && (
                  <button
                    type="button"
                    onClick={() => {
                      disconnectPhoneMic();
                      setPhoneMicModalOpen(false);
                    }}
                    className="rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 py-2 text-xs font-medium text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
                  >
                    Cancel Session
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
