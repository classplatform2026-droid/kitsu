import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, RefreshCw, Unplug, X } from 'lucide-react';
import { api } from '../../services/apiClient';
import type { ThirdPartyAppCatalogItem } from '../../services/connect/appCatalog';

interface ThirdPartyAppStatus {
  configured: boolean;
  connected: boolean;
  accountLabel: string;
  connectedAt: string | null;
}

interface ThirdPartyAppDrawerProps {
  app: ThirdPartyAppCatalogItem;
  status: ThirdPartyAppStatus;
  redirectUri: string;
  isStartingOAuth: boolean;
  onStartOAuth: () => void;
  onDisconnect: () => void;
  onConnectMcp?: () => void;
  mcpAlreadyInstalled?: boolean;
  onClose: () => void;
}

function safeUrl(url: string | undefined): string | null {
  if (!url) return null;
  return /^https?:\/\//i.test(url.trim()) ? url.trim() : null;
}

export function ThirdPartyAppDrawer({
  app,
  status,
  redirectUri,
  isStartingOAuth,
  onStartOAuth,
  onDisconnect,
  onConnectMcp,
  mcpAlreadyInstalled = false,
  onClose,
}: ThirdPartyAppDrawerProps) {
  const [items, setItems] = useState<Array<{ id: string; title: string; subtitle: string; url?: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  const loadData = useCallback(async () => {
    if (!status.connected) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getThirdPartyOAuthData(app.id);
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not load ${app.name} data.`);
    } finally {
      setLoading(false);
    }
  }, [app.id, app.name, status.connected]);

  useEffect(() => {
    setItems([]);
    setError(null);
    if (status.connected) {
      void loadData();
    }
  }, [loadData, status.connected]);

  const handleCopyRedirect = () => {
    if (!redirectUri) return;
    void navigator.clipboard?.writeText(redirectUri).then(() => {
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 1800);
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/55" onClick={onClose} aria-hidden="true" />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#2C3340] bg-[#161A22]">
        <div className="flex items-start justify-between gap-3 border-b border-[#2C3340] px-5 py-4">
          <div className="min-w-0">
            <h3 className="truncate font-display text-base font-semibold text-[#E8F0FF]">
              {app.name}
            </h3>
            <p className="mt-0.5 text-xs text-[#8F9BAD]">
              <span
                className={
                  status.connected
                    ? 'text-[#42C98A]'
                    : status.configured
                      ? 'text-[#5BA2FF]'
                      : 'text-[#8F9BAD]'
                }
              >
                {status.connected
                  ? 'Connected'
                  : status.configured
                    ? 'Ready to connect'
                    : 'Setup needed'}
              </span>
              {status.accountLabel && status.connected && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="truncate">{status.accountLabel}</span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#8F9BAD] hover:bg-[#1D222B] hover:text-[#E8F0FF] cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <p className="text-xs leading-relaxed text-[#8F9BAD]">{app.description}</p>

          {status.connected ? (
            <>
              <div className="flex items-center justify-between gap-2 border-y border-[#2C3340] py-3">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadData()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F06D78]/35 bg-[#F06D78]/10 px-3 py-1.5 text-xs font-medium text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
                >
                  <Unplug className="h-3 w-3" />
                  <span>Disconnect</span>
                </button>
              </div>

              {error && (
                <div className="rounded-lg border border-[#F06D78]/35 bg-[#F06D78]/10 px-3 py-2 text-xs text-[#FAD0D4]">
                  {error}
                </div>
              )}

              {loading ? (
                <p className="text-xs text-[#6F7B8F]">Loading from {app.name}...</p>
              ) : items.length === 0 ? (
                <p className="text-xs text-[#6F7B8F]">No items returned yet.</p>
              ) : (
                <div className="divide-y divide-[#2C3340]">
                  {items.map((item) => (
                    <div key={item.id} className="flex items-start justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[#E8F0FF]">
                          {item.title}
                        </div>
                        <div className="truncate text-[11px] text-[#8F9BAD]">
                          {item.subtitle}
                        </div>
                      </div>
                      {safeUrl(item.url) && (
                        <a
                          href={safeUrl(item.url)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 p-1 text-[#8F9BAD] hover:text-[#E8F0FF]"
                          aria-label={`Open ${item.title}`}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4">
              {status.configured ? (
                <button
                  type="button"
                  disabled={isStartingOAuth}
                  onClick={onStartOAuth}
                  className="w-full min-h-[40px] rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
                >
                  {isStartingOAuth ? 'Opening sign-in...' : `Connect ${app.name}`}
                </button>
              ) : (
                <div className="space-y-3 rounded-xl border border-[#2C3340] bg-[#111318] p-3.5 text-xs">
                  <p className="text-[#E8F0FF] font-medium">
                    One-time OAuth setup required
                  </p>
                  <p className="text-[#8F9BAD] leading-relaxed">
                    Add these keys in Settings → Secrets:
                  </p>
                  <div className="font-mono text-[11px] text-[#A9C7F5] space-y-0.5">
                    {app.oauthEnvHint.map((k) => (
                      <div key={k}>{k}</div>
                    ))}
                  </div>

                  {redirectUri && (
                    <div className="space-y-1 pt-1">
                      <span className="text-[11px] text-[#6F7B8F]">Callback URL</span>
                      <div className="flex items-center gap-1.5">
                        <code className="flex-1 truncate rounded bg-[#1D222B] px-2 py-1.5 font-mono text-[10px] text-[#E8F0FF]">
                          {redirectUri}
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyRedirect}
                          className="shrink-0 rounded border border-[#2C3340] bg-[#1D222B] p-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
                          aria-label="Copy callback URL"
                        >
                          {copiedUri ? <Check className="h-3.5 w-3.5 text-[#42C98A]" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>
                  )}

                  <a
                    href={app.devPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5BA2FF] hover:text-[#8BBFFF]"
                  >
                    <span>Open {app.name} Developer Console</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}

              {app.mcpUrl && onConnectMcp && (
                <div className="flex items-center justify-between gap-3 border-t border-[#2C3340] pt-4">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#E8F0FF]">
                      Or connect via Official MCP
                    </div>
                    <div className="truncate font-mono text-[10px] text-[#6F7B8F]">
                      {app.mcpUrl}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={mcpAlreadyInstalled}
                    onClick={onConnectMcp}
                    className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer disabled:cursor-default ${
                      mcpAlreadyInstalled
                        ? 'border border-[#2C3340] bg-[#1D222B] text-[#42C98A]'
                        : 'bg-[#252B37] text-[#E8F0FF] hover:bg-[#368BFF]'
                    }`}
                  >
                    {mcpAlreadyInstalled ? 'Added' : 'Add MCP'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
