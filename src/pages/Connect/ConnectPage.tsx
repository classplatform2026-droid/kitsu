import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  CheckSquare,
  Cpu,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  GitBranch,
  Globe,
  Hash,
  KeyRound,
  Layers,
  Mail,
  MessageCircle,
  Mic,
  Monitor,
  NotebookPen,
  PauseCircle,
  PlayCircle,
  Plug,
  PlaySquare,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { GoogleAppDrawer } from '../../components/connect/GoogleAppDrawer';
import { GoogleSignInButton } from '../../components/connect/GoogleSignInButton';
import { ThirdPartyAppDrawer } from '../../components/connect/ThirdPartyAppDrawer';
import { api } from '../../services/apiClient';
import {
  GOOGLE_APP_CATALOG,
  QUICK_MCP_PRESETS,
  THIRD_PARTY_APP_CATALOG,
  type GoogleAppCatalogItem,
  type GoogleAppId,
  type ThirdPartyAppCatalogItem,
  type ThirdPartyOAuthId,
} from '../../services/connect/appCatalog';
import {
  clearGoogleAccessToken,
  initGoogleAuth,
  signInWithGoogleWorkspace,
  signOutGoogleWorkspace,
} from '../../services/google/googleAuth';
import { useKitsu } from '../../store/KitsuContext';
import type {
  McpAuthType,
  McpRegistryServerEntry,
  McpServerPublic,
  McpToolPermission,
  McpToolRecord,
} from '../../types/kitsu';
import { McpHubPage } from '../Mcp/McpHubPage';

type ConnectFilter = 'all' | 'google' | 'apps' | 'devices' | 'providers' | 'discover';

const STATUS_META: Record<
  McpServerPublic['status'],
  { label: string; colorClass: string }
> = {
  connected: { label: 'Connected', colorClass: 'text-[#42C98A]' },
  connecting: { label: 'Connecting', colorClass: 'text-[#5BA2FF]' },
  pending_oauth: { label: 'Needs login', colorClass: 'text-[#F5B74F]' },
  disconnected: { label: 'Disconnected', colorClass: 'text-[#8F9BAD]' },
  error: { label: 'Error', colorClass: 'text-[#F06D78]' },
};

const SOURCE_TEXT: Record<McpServerPublic['sourceType'], string> = {
  official: 'Official',
  community: 'Community',
  custom: 'Custom',
};

const GOOGLE_ICONS: Record<GoogleAppId, React.ComponentType<{ className?: string }>> = {
  gmail: Mail,
  calendar: Calendar,
  drive: FolderOpen,
  docs: FileText,
  sheets: FileSpreadsheet,
  tasks: CheckSquare,
  youtube: PlaySquare,
};

const THIRD_PARTY_ICONS: Record<ThirdPartyOAuthId, React.ComponentType<{ className?: string }>> = {
  github: GitBranch,
  notion: NotebookPen,
  slack: Hash,
  discord: MessageCircle,
};

const PREFS_KEY = 'kitsu_google_apps_enabled_v1';

function loadGoogleAppPrefs(): Record<GoogleAppId, boolean> {
  const defaults: Record<GoogleAppId, boolean> = {
    gmail: true,
    calendar: true,
    drive: true,
    docs: true,
    sheets: true,
    tasks: true,
    youtube: true,
  };
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Record<GoogleAppId, boolean>>;
    return { ...defaults, ...parsed };
  } catch {
    return defaults;
  }
}

function safeExternalUrl(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Never';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function mapRemoteTransport(rawType?: string): 'auto' | 'streamable_http' | 'sse' {
  const t = (rawType || '').toLowerCase();
  if (t.includes('sse')) return 'sse';
  if (t.includes('stream') || t.includes('http')) return 'streamable_http';
  return 'auto';
}

type OAuthStatusMap = Record<
  ThirdPartyOAuthId,
  { configured: boolean; connected: boolean; accountLabel: string; connectedAt: string | null }
>;

const EMPTY_OAUTH_STATUS: OAuthStatusMap = {
  github: { configured: false, connected: false, accountLabel: '', connectedAt: null },
  notion: { configured: false, connected: false, accountLabel: '', connectedAt: null },
  slack: { configured: false, connected: false, accountLabel: '', connectedAt: null },
  discord: { configured: false, connected: false, accountLabel: '', connectedAt: null },
};

export function ConnectPage() {
  const {
    mcpServers,
    providers,
    refreshMcpData,
    setPage,
    setChatsTab,
    setToolsTab,
    setSettingsTab,
    phoneMicStatus,
    isPhoneMicConnected,
    setPhoneMicModalOpen,
    disconnectPhoneMic,
  } = useKitsu();

  const [advancedMode, setAdvancedMode] = useState(false);
  const [filter, setFilter] = useState<ConnectFilter>('all');
  const [search, setSearch] = useState('');

  // Notice banner
  const [notice, setNotice] = useState<{
    kind: 'ok' | 'err' | 'warn';
    text: string;
    authUrl?: string;
  } | null>(null);

  // Google Workspace & YouTube (Firebase Auth + in-memory token ONLY)
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [googleChecking, setGoogleChecking] = useState(true);
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [googlePrefs, setGooglePrefs] = useState<Record<GoogleAppId, boolean>>(() =>
    loadGoogleAppPrefs()
  );
  const [selectedGoogleApp, setSelectedGoogleApp] = useState<GoogleAppCatalogItem | null>(null);

  // Third-Party OAuth (GitHub, Notion, Slack, Discord)
  const [oauthStatus, setOauthStatus] = useState<OAuthStatusMap>(EMPTY_OAUTH_STATUS);
  const [oauthRedirectUri, setOauthRedirectUri] = useState('');
  const [startingOAuthId, setStartingOAuthId] = useState<ThirdPartyOAuthId | null>(null);
  const [selectedThirdPartyApp, setSelectedThirdPartyApp] =
    useState<ThirdPartyAppCatalogItem | null>(null);
  const oauthPopupRef = useRef<Window | null>(null);
  const oauthPollRef = useRef<number | null>(null);

  // MCP busy states
  const [busyServerId, setBusyServerId] = useState<string | null>(null);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [addingRegistryName, setAddingRegistryName] = useState<string | null>(null);

  // Discover catalog state (real official MCP registry + curated catalog)
  const [regServers, setRegServers] = useState<McpRegistryServerEntry[]>([]);
  const [regLoading, setRegLoading] = useState(false);
  const [regSourceFilter, setRegSourceFilter] = useState<'all' | 'official' | 'community'>('all');
  const [regSourceLabel, setRegSourceLabel] = useState<'official_registry' | 'fallback_catalog'>(
    'official_registry'
  );
  const [regLoadedOnce, setRegLoadedOnce] = useState(false);
  const searchRef = useRef(search);
  searchRef.current = search;

  // Slide-over drawer for an installed MCP server
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [drawerTools, setDrawerTools] = useState<McpToolRecord[]>([]);
  const [drawerToolsLoading, setDrawerToolsLoading] = useState(false);
  const [drawerTestInfo, setDrawerTestInfo] = useState<string | null>(null);
  const [busyToolId, setBusyToolId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  // Add custom MCP modal
  const [addOpen, setAddOpen] = useState(false);
  const [formName, setFormName] = useState('');
  const [formUrl, setFormUrl] = useState('');
  const [formAuth, setFormAuth] = useState<McpAuthType>('none');
  const [formToken, setFormToken] = useState('');
  const [formSaving, setFormSaving] = useState(false);

  const isElectronDesktop =
    typeof window !== 'undefined' && Boolean(window.kitsuDesktop?.isElectron);

  // Init Firebase Google Workspace Auth listener
  useEffect(() => {
    const unsub = initGoogleAuth(({ user, accessToken, isChecking }) => {
      setGoogleEmail(user?.email || null);
      setGoogleToken(accessToken);
      setGoogleChecking(isChecking);
    });
    return unsub;
  }, []);

  const refreshOAuthStatus = useCallback(async () => {
    try {
      const res = await api.getThirdPartyOAuthStatus();
      setOauthStatus(res.providers);
      setOauthRedirectUri(res.redirectUri || `${window.location.origin}/auth/callback`);
    } catch {
      // keep existing status on transient error
    }
  }, []);

  useEffect(() => {
    void refreshMcpData();
    void refreshOAuthStatus();
  }, [refreshMcpData, refreshOAuthStatus]);

  const handleGoogleSignIn = async () => {
    setGoogleSigningIn(true);
    setNotice(null);
    try {
      const res = await signInWithGoogleWorkspace();
      setGoogleEmail(res.user.email || null);
      setGoogleToken(res.accessToken);
      setNotice({
        kind: 'ok',
        text: `Connected Google account${res.user.email ? ` (${res.user.email})` : ''}.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Google sign-in was cancelled or blocked. Allow pop-ups and try again.',
      });
    } finally {
      setGoogleSigningIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    try {
      await signOutGoogleWorkspace();
      setGoogleToken(null);
      setGoogleEmail(null);
      setSelectedGoogleApp(null);
      setNotice({ kind: 'ok', text: 'Signed out from Google.' });
    } catch {
      setNotice({ kind: 'err', text: 'Could not sign out from Google.' });
    }
  };

  const handleToggleGooglePref = (id: GoogleAppId) => {
    setGooglePrefs((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage error
      }
      return next;
    });
  };

  const handleStartThirdPartyOAuth = async (providerId: ThirdPartyOAuthId) => {
    setStartingOAuthId(providerId);
    setNotice(null);
    try {
      const { url } = await api.getThirdPartyOAuthUrl(providerId);
      const safe = safeExternalUrl(url);
      if (!safe) {
        setNotice({ kind: 'err', text: 'Invalid authorization URL returned by server.' });
        setStartingOAuthId(null);
        return;
      }

      const popup = window.open(safe, 'kitsu_3p_oauth', 'width=600,height=720');
      oauthPopupRef.current = popup;
      if (!popup) {
        setNotice({
          kind: 'warn',
          text: 'Pop-up was blocked. Open the sign-in link directly to connect.',
          authUrl: safe,
        });
        setStartingOAuthId(null);
        return;
      }

      if (oauthPollRef.current) window.clearInterval(oauthPollRef.current);
      oauthPollRef.current = window.setInterval(() => {
        if (!popup || popup.closed) {
          if (oauthPollRef.current) {
            window.clearInterval(oauthPollRef.current);
            oauthPollRef.current = null;
          }
          setStartingOAuthId(null);
          void refreshOAuthStatus();
        }
      }, 600);
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not start OAuth flow.',
      });
      setStartingOAuthId(null);
    }
  };

  const handleDisconnectThirdParty = async (providerId: ThirdPartyOAuthId) => {
    try {
      await api.disconnectThirdPartyOAuth(providerId);
      await refreshOAuthStatus();
      setNotice({ kind: 'ok', text: `Disconnected ${providerId}.` });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not disconnect app.',
      });
    }
  };

  // Listen for BOTH MCP OAuth and 3P OAuth completion messages (strict origin check)
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as {
        type?: string;
        serverId?: string;
        provider?: string;
        error?: string;
      } | null;
      if (!data || typeof data.type !== 'string') return;

      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        if (oauthPollRef.current) {
          window.clearInterval(oauthPollRef.current);
          oauthPollRef.current = null;
        }
        setStartingOAuthId(null);
        setNotice({
          kind: 'ok',
          text: `${data.provider || 'App'} connected successfully.`,
        });
        void refreshOAuthStatus();
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        if (oauthPollRef.current) {
          window.clearInterval(oauthPollRef.current);
          oauthPollRef.current = null;
        }
        setStartingOAuthId(null);
        setNotice({ kind: 'err', text: data.error || 'Authorization failed.' });
      } else if (data.type === 'MCP_OAUTH_SUCCESS') {
        setNotice({ kind: 'ok', text: 'Login succeeded. Syncing tools...' });
        void (async () => {
          try {
            if (data.serverId) {
              await api.connectMcpServer(data.serverId).catch(() => {});
            }
          } finally {
            await refreshMcpData();
          }
        })();
      } else if (data.type === 'MCP_OAUTH_ERROR') {
        setNotice({ kind: 'err', text: data.error || 'MCP authorization failed.' });
        void refreshMcpData();
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (oauthPollRef.current) window.clearInterval(oauthPollRef.current);
    };
  }, [refreshMcpData, refreshOAuthStatus]);

  const selectedServer = useMemo(
    () => mcpServers.find((s) => s.id === selectedServerId) ?? null,
    [mcpServers, selectedServerId]
  );

  const googleEnabledCount = useMemo(
    () =>
      googleToken
        ? GOOGLE_APP_CATALOG.filter((a) => googlePrefs[a.id]).length
        : 0,
    [googlePrefs, googleToken]
  );
  const thirdPartyConnectedCount = useMemo(
    () => Object.values(oauthStatus).filter((s) => s.connected).length,
    [oauthStatus]
  );
  const mcpConnectedCount = useMemo(
    () => mcpServers.filter((s) => s.status === 'connected').length,
    [mcpServers]
  );
  const totalActiveCount = googleEnabledCount + thirdPartyConnectedCount + mcpConnectedCount;
  const totalToolsCount = useMemo(
    () => mcpServers.reduce((acc, s) => acc + (s.toolCount || 0), 0),
    [mcpServers]
  );
  const anyEnabledServer = useMemo(
    () => mcpServers.some((s) => s.enabled),
    [mcpServers]
  );
  const installedUrls = useMemo(
    () => new Set(mcpServers.map((s) => s.url.toLowerCase())),
    [mcpServers]
  );

  const loadDrawerTools = useCallback(async (serverId: string) => {
    setDrawerToolsLoading(true);
    try {
      const res = await api.listMcpTools(serverId);
      setDrawerTools(res.tools);
    } catch {
      setDrawerTools([]);
    } finally {
      setDrawerToolsLoading(false);
    }
  }, []);

  const loadDiscover = useCallback(
    async (queryOverride?: string) => {
      setRegLoading(true);
      try {
        const q = (queryOverride !== undefined ? queryOverride : searchRef.current).trim();
        const res = await api.discoverMcpRegistry({
          search: q || undefined,
          limit: 24,
          sourceType: regSourceFilter,
          remoteOnly: true,
        });
        setRegServers(res.servers);
        setRegSourceLabel(res.source);
        setRegLoadedOnce(true);
      } catch (err) {
        setNotice({
          kind: 'err',
          text: err instanceof Error ? err.message : 'Could not load MCP registry.',
        });
      } finally {
        setRegLoading(false);
      }
    },
    [regSourceFilter]
  );

  useEffect(() => {
    if (filter === 'discover' && !regLoadedOnce) {
      void loadDiscover();
    }
  }, [filter, loadDiscover, regLoadedOnce]);

  useEffect(() => {
    if (filter === 'discover' && regLoadedOnce) {
      void loadDiscover();
    }
  }, [filter, loadDiscover, regLoadedOnce, regSourceFilter]);

  useEffect(() => {
    if (selectedServerId) {
      setDrawerTestInfo(null);
      setConfirmRemoveId(null);
      void loadDrawerTools(selectedServerId);
    }
  }, [loadDrawerTools, selectedServerId]);

  const handleServerAction = async (
    server: McpServerPublic,
    action: 'connect' | 'reconnect' | 'disconnect' | 'test' | 'oauth' | 'delete'
  ) => {
    setBusyServerId(server.id);
    setNotice(null);
    try {
      if (action === 'connect' || action === 'reconnect') {
        if (!server.enabled) {
          await api.updateMcpServer(server.id, { enabled: true });
        }
        const res =
          action === 'reconnect'
            ? await api.reconnectMcpServer(server.id)
            : await api.connectMcpServer(server.id);
        if (res.needsOAuth) {
          const oauth = await api.startMcpOAuth(server.id);
          if (oauth.authUrl && safeExternalUrl(oauth.authUrl)) {
            setNotice({
              kind: 'warn',
              text: `${server.name} requires sign-in to connect.`,
              authUrl: safeExternalUrl(oauth.authUrl) || undefined,
            });
          } else {
            setNotice({
              kind: 'warn',
              text: oauth.error || `${server.name} requires OAuth setup in Advanced MCP.`,
            });
          }
        } else if (res.ok) {
          setNotice({
            kind: 'ok',
            text: `Connected ${server.name} (${res.tools?.length ?? 0} tools).`,
          });
        } else {
          setNotice({
            kind: 'err',
            text: res.error || `Could not connect ${server.name}.`,
          });
        }
      } else if (action === 'oauth') {
        const oauth = await api.startMcpOAuth(server.id);
        if (oauth.authorized) {
          const conn = await api.connectMcpServer(server.id);
          setNotice({
            kind: conn.ok ? 'ok' : 'err',
            text: conn.ok ? `Connected ${server.name}.` : conn.error || 'Connection failed.',
          });
        } else if (oauth.authUrl && safeExternalUrl(oauth.authUrl)) {
          setNotice({
            kind: 'warn',
            text: `Open the sign-in link to authorize ${server.name}.`,
            authUrl: safeExternalUrl(oauth.authUrl) || undefined,
          });
        } else {
          setNotice({
            kind: 'warn',
            text: oauth.error || 'Configure OAuth details in Advanced MCP first.',
          });
        }
      } else if (action === 'disconnect') {
        await api.disconnectMcpServer(server.id);
        setNotice({ kind: 'ok', text: `Disconnected ${server.name}.` });
      } else if (action === 'test') {
        const res = await api.testMcpServer(server.id);
        if (res.ok) {
          const msg = `Healthy · ${res.toolCount} tools · ${res.latencyMs}ms`;
          setDrawerTestInfo(msg);
          setNotice({ kind: 'ok', text: `${server.name}: ${msg}` });
        } else {
          const msg = res.error || 'Connection test failed.';
          setDrawerTestInfo(msg);
          setNotice({ kind: 'err', text: `${server.name}: ${msg}` });
        }
      } else if (action === 'delete') {
        await api.deleteMcpServer(server.id);
        setSelectedServerId(null);
        setConfirmRemoveId(null);
        setNotice({ kind: 'ok', text: `Removed ${server.name}.` });
      }
      await refreshMcpData();
      if (action !== 'delete' && selectedServerId === server.id) {
        await loadDrawerTools(server.id);
      }
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Connection action failed.',
      });
    } finally {
      setBusyServerId(null);
    }
  };

  const handleQuickAddMcp = async (params: {
    key: string;
    name: string;
    url: string;
    description: string;
    sourceType: 'official' | 'community';
    transport?: string;
    registryServerName?: string;
  }) => {
    setAddingRegistryName(params.key);
    setNotice(null);
    try {
      const existing = mcpServers.find(
        (s) => s.url.toLowerCase() === params.url.toLowerCase()
      );
      const server =
        existing ??
        (
          await api.createMcpServer({
            name: params.name.slice(0, 80),
            url: params.url,
            description: params.description,
            sourceType: params.sourceType,
            transportType: mapRemoteTransport(params.transport),
            authType: 'none',
            enabled: true,
            registryServerName: params.registryServerName || '',
          })
        ).server;

      const conn = await api.connectMcpServer(server.id).catch((err) => ({
        ok: false,
        needsOAuth: false,
        tools: [],
        error: err instanceof Error ? err.message : 'Connection pending.',
      }));
      await refreshMcpData();
      setSelectedThirdPartyApp(null);
      setSelectedServerId(server.id);

      if (conn.needsOAuth) {
        const oauth = await api.startMcpOAuth(server.id).catch(() => null);
        setNotice({
          kind: 'warn',
          text: `Added ${server.name}. Sign in to complete setup.`,
          authUrl: safeExternalUrl(oauth?.authUrl) || undefined,
        });
      } else if (conn.ok) {
        setNotice({
          kind: 'ok',
          text: `Connected ${server.name} (${conn.tools?.length ?? 0} tools).`,
        });
      } else {
        setNotice({
          kind: 'warn',
          text: `Added ${server.name}. ${conn.error || 'Open the drawer to finish setup.'}`,
        });
      }
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to add MCP server.',
      });
    } finally {
      setAddingRegistryName(null);
    }
  };

  const handleTogglePauseAll = async () => {
    if (mcpServers.length === 0) return;
    setPauseBusy(true);
    setNotice(null);
    try {
      const nextEnabled = !anyEnabledServer;
      await Promise.all(
        mcpServers.map(async (s) => {
          if (!nextEnabled && s.status === 'connected') {
            await api.disconnectMcpServer(s.id).catch(() => {});
          }
          await api.updateMcpServer(s.id, { enabled: nextEnabled });
        })
      );
      await refreshMcpData();
      setNotice({
        kind: 'ok',
        text: nextEnabled
          ? 'MCP connections resumed. Reconnect individual apps as needed.'
          : 'All MCP connections paused.',
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not update connections.',
      });
    } finally {
      setPauseBusy(false);
    }
  };

  const handleToggleToolEnabled = async (tool: McpToolRecord) => {
    setBusyToolId(tool.id);
    try {
      const res = await api.updateMcpTool(tool.id, { enabled: !tool.enabled });
      setDrawerTools((prev) => prev.map((t) => (t.id === tool.id ? res.tool : t)));
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not update tool state.',
      });
    } finally {
      setBusyToolId(null);
    }
  };

  const handleChangeToolPermission = async (
    tool: McpToolRecord,
    permission: McpToolPermission
  ) => {
    setBusyToolId(tool.id);
    try {
      const res = await api.updateMcpTool(tool.id, { permission });
      setDrawerTools((prev) => prev.map((t) => (t.id === tool.id ? res.tool : t)));
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not update permission.',
      });
    } finally {
      setBusyToolId(null);
    }
  };

  const handleSubmitCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = formUrl.trim();
    const name = formName.trim();
    if (!url) {
      setNotice({ kind: 'err', text: 'Enter a valid HTTPS MCP URL.' });
      return;
    }
    setFormSaving(true);
    setNotice(null);
    try {
      const created = await api.createMcpServer({
        name: name || url.replace(/^https?:\/\//i, '').split('/')[0] || 'Custom MCP',
        url,
        sourceType: 'custom',
        transportType: 'auto',
        authType: formAuth,
        enabled: true,
        bearerToken:
          formAuth === 'bearer_token' && formToken.trim() ? formToken.trim() : undefined,
      });
      setAddOpen(false);
      setFormName('');
      setFormUrl('');
      setFormAuth('none');
      setFormToken('');

      const conn = await api.connectMcpServer(created.server.id).catch((err) => ({
        ok: false,
        needsOAuth: false,
        tools: [],
        error: err instanceof Error ? err.message : 'Connection failed.',
      }));
      await refreshMcpData();
      setSelectedServerId(created.server.id);

      if (conn.needsOAuth) {
        const oauth = await api.startMcpOAuth(created.server.id).catch(() => null);
        setNotice({
          kind: 'warn',
          text: `Added ${created.server.name}. Sign in to complete setup.`,
          authUrl: safeExternalUrl(oauth?.authUrl) || undefined,
        });
      } else if (conn.ok) {
        setNotice({
          kind: 'ok',
          text: `Connected ${created.server.name} (${conn.tools?.length ?? 0} tools).`,
        });
      } else {
        setNotice({
          kind: 'warn',
          text: `Added ${created.server.name}. ${conn.error || 'Check auth settings in drawer.'}`,
        });
      }
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not add connection.',
      });
    } finally {
      setFormSaving(false);
    }
  };

  const q = search.trim().toLowerCase();

  const visibleGoogleApps = useMemo(
    () =>
      GOOGLE_APP_CATALOG.filter(
        (a) =>
          !q ||
          a.name.toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q) ||
          'google workspace'.includes(q)
      ),
    [q]
  );

  const visibleThirdParty = useMemo(
    () =>
      THIRD_PARTY_APP_CATALOG.filter(
        (a) =>
          !q ||
          a.name.toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q)
      ),
    [q]
  );

  const visiblePresets = useMemo(
    () =>
      QUICK_MCP_PRESETS.filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q)
      ),
    [q]
  );

  const filteredServers = useMemo(() => {
    if (!q) return mcpServers;
    return mcpServers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.url.toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q)
    );
  }, [mcpServers, q]);

  const filteredProviders = useMemo(() => {
    if (!q) return providers;
    return providers.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.type.toLowerCase().includes(q) ||
        p.model.toLowerCase().includes(q)
    );
  }, [providers, q]);

  const deviceItems = useMemo(() => {
    const list = [
      {
        id: 'phone-mic',
        title: 'Phone Mic',
        statusText: isPhoneMicConnected
          ? 'Connected'
          : phoneMicStatus === 'waiting_scan'
            ? 'Waiting for QR'
            : phoneMicStatus === 'connecting' || phoneMicStatus === 'reconnecting'
              ? 'Connecting'
              : phoneMicStatus === 'error'
                ? 'Error'
                : 'Disconnected',
        statusColor: isPhoneMicConnected
          ? 'text-[#42C98A]'
          : phoneMicStatus === 'waiting_scan' ||
              phoneMicStatus === 'connecting' ||
              phoneMicStatus === 'reconnecting'
            ? 'text-[#5BA2FF]'
            : phoneMicStatus === 'error'
              ? 'text-[#F06D78]'
              : 'text-[#8F9BAD]',
        detail: 'Stream voice from mobile',
        icon: Mic,
        actionLabel: isPhoneMicConnected ? 'Disconnect' : 'Pair',
        onAction: () => {
          if (isPhoneMicConnected) disconnectPhoneMic();
          else setPhoneMicModalOpen(true);
        },
      },
      {
        id: 'mobile-remote',
        title: 'Mobile Remote',
        statusText: 'Ready',
        statusColor: 'text-[#8F9BAD]',
        detail: 'QR companion control',
        icon: Smartphone,
        actionLabel: 'Open',
        onAction: () => {
          setToolsTab('mobile_remote');
          setPage('tools');
        },
      },
      {
        id: 'pc-control',
        title: 'Desktop PC',
        statusText: isElectronDesktop ? 'Desktop ready' : 'Browser mode',
        statusColor: isElectronDesktop ? 'text-[#42C98A]' : 'text-[#8F9BAD]',
        detail: 'Local apps & system actions',
        icon: Monitor,
        actionLabel: 'Open',
        onAction: () => {
          setToolsTab('pc_control');
          setPage('tools');
        },
      },
    ];
    if (!q) return list;
    return list.filter(
      (d) => d.title.toLowerCase().includes(q) || d.detail.toLowerCase().includes(q)
    );
  }, [
    disconnectPhoneMic,
    isElectronDesktop,
    isPhoneMicConnected,
    phoneMicStatus,
    q,
    setPage,
    setPhoneMicModalOpen,
    setToolsTab,
  ]);

  if (advancedMode) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setAdvancedMode(false)}
            className="inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Connect</span>
          </button>
          <span className="text-xs text-[#8F9BAD] truncate">
            Advanced MCP controls, raw logs & OAuth client settings
          </span>
        </div>
        <McpHubPage />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-1 pb-8">
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-[#2C3340] pb-4">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-semibold tracking-tight text-[#E8F0FF]">
            Connect
          </h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#8F9BAD] tabular-nums">
            <span>{totalActiveCount} connected</span>
            <span aria-hidden="true">·</span>
            <span>{totalToolsCount} MCP tools</span>
            {googleEmail && googleToken && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{googleEmail}</span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {mcpServers.length > 0 && (
            <button
              type="button"
              onClick={() => void handleTogglePauseAll()}
              disabled={pauseBusy}
              className="inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {anyEnabledServer ? (
                <>
                  <PauseCircle className="h-3.5 w-3.5 text-[#8F9BAD]" />
                  <span>Pause MCP</span>
                </>
              ) : (
                <>
                  <PlayCircle className="h-3.5 w-3.5 text-[#42C98A]" />
                  <span>Resume MCP</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setAdvancedMode(true)}
            className="inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-xs font-medium text-[#8F9BAD] hover:bg-[#252B37] hover:text-[#E8F0FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Advanced MCP</span>
          </button>

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add custom</span>
          </button>
        </div>
      </div>

      {/* Transient Notice */}
      {notice && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
            notice.kind === 'ok'
              ? 'border-[#42C98A]/35 bg-[#42C98A]/10 text-[#C8F5DF]'
              : notice.kind === 'warn'
                ? 'border-[#F5B74F]/35 bg-[#F5B74F]/10 text-[#FDE8B8]'
                : 'border-[#F06D78]/35 bg-[#F06D78]/10 text-[#FAD0D4]'
          }`}
        >
          <span className="min-w-0 flex-1">{notice.text}</span>
          <div className="flex items-center gap-2 shrink-0">
            {notice.authUrl && (
              <a
                href={notice.authUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-[#E8F0FF]/10 px-2.5 py-1 font-medium text-[#E8F0FF] hover:bg-[#E8F0FF]/20 transition-colors whitespace-nowrap"
              >
                <span>Open sign-in</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="rounded-md p-1 text-current/70 hover:text-current cursor-pointer"
              aria-label="Dismiss notice"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Search + Segmented Filter Tabs */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6F7B8F]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filter === 'discover') {
                void loadDiscover(e.currentTarget.value);
              }
            }}
            placeholder="Search Google, GitHub, Notion, Slack..."
            className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] py-2 pl-9 pr-3 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-lg bg-[#161A22] p-1 border border-[#2C3340]">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'google', label: 'Google' },
              { id: 'apps', label: 'Apps' },
              { id: 'devices', label: 'Devices' },
              { id: 'providers', label: 'AI Providers' },
              { id: 'discover', label: 'MCP Registry' },
            ] as Array<{ id: ConnectFilter; label: string }>
          ).map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`min-h-[34px] md:min-h-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#252B37] text-[#E8F0FF]'
                    : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Google Workspace & YouTube */}
      {(filter === 'all' || filter === 'google') && visibleGoogleApps.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-xs font-semibold text-[#8F9BAD]">
                Google Workspace & YouTube
              </h3>
              <p className="mt-0.5 text-[11px] text-[#6F7B8F]">
                {googleToken
                  ? `Signed in${googleEmail ? ` as ${googleEmail}` : ''} · Click any app to view live data`
                  : 'One sign-in unlocks Gmail, Calendar, Drive, Docs, Sheets, Tasks, and YouTube'}
              </p>
            </div>

            {googleChecking ? (
              <span className="text-xs text-[#6F7B8F]">Checking...</span>
            ) : googleToken ? (
              <button
                type="button"
                onClick={() => void handleGoogleSignOut()}
                className="rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] whitespace-nowrap cursor-pointer"
              >
                Sign out
              </button>
            ) : (
              <GoogleSignInButton
                onClick={() => void handleGoogleSignIn()}
                disabled={googleSigningIn}
                compact
                label={googleSigningIn ? 'Signing in...' : 'Sign in with Google'}
              />
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {visibleGoogleApps.map((app) => {
              const Icon = GOOGLE_ICONS[app.id];
              const isConnected = Boolean(googleToken) && googlePrefs[app.id];
              const isPaused = Boolean(googleToken) && !googlePrefs[app.id];
              return (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => setSelectedGoogleApp(app)}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 text-left transition-colors hover:border-[#3D4759] cursor-pointer"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#161A22] text-[#8F9BAD]">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-[#E8F0FF]">
                        {app.name}
                      </div>
                      <div className="mt-0.5 text-xs text-[#8F9BAD]">
                        <span
                          className={
                            isConnected
                              ? 'text-[#42C98A]'
                              : isPaused
                                ? 'text-[#F5B74F]'
                                : 'text-[#8F9BAD]'
                          }
                        >
                          {isConnected ? 'Connected' : isPaused ? 'Paused' : 'Not connected'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-[#2C3340]/70 pt-2.5 text-[11px] text-[#6F7B8F]">
                    <span className="truncate">{app.capabilities}</span>
                    <span className="text-[#E8F0FF] font-medium whitespace-nowrap">
                      {googleToken ? 'Open' : 'Connect'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Popular Third-Party Apps (GitHub, Notion, Slack, Discord + Official MCP Presets) */}
      {(filter === 'all' || filter === 'apps') &&
        (visibleThirdParty.length > 0 || visiblePresets.length > 0) && (
          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-[#8F9BAD]">
              Apps & integrations
            </h3>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {visibleThirdParty.map((app) => {
                const Icon = THIRD_PARTY_ICONS[app.id];
                const st = oauthStatus[app.id];
                const mcpAdded = Boolean(
                  app.mcpUrl && installedUrls.has(app.mcpUrl.toLowerCase())
                );
                const statusLabel = st.connected
                  ? 'Connected'
                  : mcpAdded
                    ? 'Connected via MCP'
                    : st.configured
                      ? 'Ready'
                      : 'Setup';
                const statusColor =
                  st.connected || mcpAdded
                    ? 'text-[#42C98A]'
                    : st.configured
                      ? 'text-[#5BA2FF]'
                      : 'text-[#8F9BAD]';

                return (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => setSelectedThirdPartyApp(app)}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 text-left transition-colors hover:border-[#3D4759] cursor-pointer"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#161A22] text-[#8F9BAD]">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-[#E8F0FF]">
                          {app.name}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-[#8F9BAD]">
                          <span className={statusColor}>{statusLabel}</span>
                          {st.connected && st.accountLabel && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span>{st.accountLabel}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-[#2C3340]/70 pt-2.5 text-[11px] text-[#6F7B8F]">
                      <span className="truncate capitalize">{app.category}</span>
                      <span className="font-medium text-[#E8F0FF] whitespace-nowrap">
                        {st.connected ? 'Manage' : 'Connect'}
                      </span>
                    </div>
                  </button>
                );
              })}

              {visiblePresets.map((preset) => {
                const added = installedUrls.has(preset.url.toLowerCase());
                const isAdding = addingRegistryName === preset.id;
                return (
                  <div
                    key={preset.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-[#2C3340] bg-[#1D222B] p-4"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#161A22] text-[#8F9BAD]">
                        <Globe className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-[#E8F0FF]">
                          {preset.name}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-[#8F9BAD]">
                          <span className={added ? 'text-[#42C98A]' : 'text-[#8F9BAD]'}>
                            {added ? 'Added' : preset.sourceType === 'official' ? 'Official MCP' : 'MCP'}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-[#2C3340]/70 pt-2.5">
                      <span className="truncate text-[11px] text-[#6F7B8F] capitalize">
                        {preset.category}
                      </span>
                      <button
                        type="button"
                        disabled={isAdding || added}
                        onClick={() =>
                          void handleQuickAddMcp({
                            key: preset.id,
                            name: preset.name,
                            url: preset.url,
                            description: preset.description,
                            sourceType: preset.sourceType,
                          })
                        }
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer disabled:cursor-default ${
                          added
                            ? 'text-[#42C98A]'
                            : 'bg-[#252B37] text-[#E8F0FF] hover:bg-[#368BFF]'
                        }`}
                      >
                        {added ? 'Added' : isAdding ? 'Adding...' : 'Connect'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

      {/* Installed Custom & MCP Servers */}
      {(filter === 'all' || filter === 'apps') && filteredServers.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#8F9BAD]">
              Installed MCP servers
            </h3>
            <span className="text-xs text-[#6F7B8F] tabular-nums">
              {filteredServers.length} total
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredServers.map((server) => {
              const st = STATUS_META[server.status];
              const isBusy = busyServerId === server.id;
              const displayStatus = !server.enabled ? 'Paused' : st.label;
              const displayColor = !server.enabled ? 'text-[#8F9BAD]' : st.colorClass;

              return (
                <div
                  key={server.id}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 transition-colors hover:border-[#3D4759]"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#161A22] text-[#8F9BAD]">
                      <Plug className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setSelectedServerId(server.id)}
                        className="block max-w-full truncate text-left text-sm font-medium text-[#E8F0FF] hover:text-[#5BA2FF] transition-colors cursor-pointer"
                      >
                        {server.name}
                      </button>
                      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-[#8F9BAD] tabular-nums">
                        <span className={displayColor}>{displayStatus}</span>
                        <span aria-hidden="true">·</span>
                        <span>{server.toolCount} tools</span>
                        <span aria-hidden="true">·</span>
                        <span>{SOURCE_TEXT[server.sourceType]}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[#2C3340]/70 pt-3">
                    <span className="truncate text-[11px] text-[#6F7B8F]">
                      {formatRelativeTime(server.lastConnectedAt)}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {server.status === 'pending_oauth' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleServerAction(server, 'oauth')}
                          className="rounded-md bg-[#368BFF] px-2.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          Sign in
                        </button>
                      ) : server.status !== 'connected' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleServerAction(server, 'connect')}
                          className="rounded-md bg-[#368BFF] px-2.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {isBusy ? 'Connecting...' : 'Connect'}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setSelectedServerId(server.id)}
                        className="rounded-md border border-[#2C3340] bg-[#161A22] px-2.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] whitespace-nowrap cursor-pointer"
                      >
                        Manage
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Devices */}
      {(filter === 'all' || filter === 'devices') && deviceItems.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-xs font-semibold text-[#8F9BAD]">Devices & local</h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {deviceItems.map((dev) => {
              const Icon = dev.icon;
              return (
                <div
                  key={dev.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#2C3340] bg-[#1D222B] p-4"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#161A22] text-[#8F9BAD]">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-[#E8F0FF]">
                        {dev.title}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#8F9BAD] truncate">
                        <span className={dev.statusColor}>{dev.statusText}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{dev.detail}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={dev.onAction}
                    className="rounded-md border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {dev.actionLabel}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* AI Providers */}
      {(filter === 'all' || filter === 'providers') && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#8F9BAD]">AI providers</h3>
            <button
              type="button"
              onClick={() => {
                setSettingsTab('api');
                setPage('settings');
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#5BA2FF] hover:text-[#8BBFFF] whitespace-nowrap cursor-pointer"
            >
              <span>Configure API keys</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {filteredProviders.length === 0 ? (
            <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] px-4 py-4 text-xs text-[#8F9BAD]">
              No matching AI providers.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredProviders.map((prov) => (
                <div
                  key={prov.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#2C3340] bg-[#1D222B] p-4"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#161A22] text-[#8F9BAD]">
                      <Cpu className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-[#E8F0FF]">
                        {prov.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#8F9BAD] truncate">
                        <span
                          className={
                            prov.is_active === 1 ? 'text-[#42C98A]' : 'text-[#8F9BAD]'
                          }
                        >
                          {prov.is_active === 1 ? 'Active' : 'Standby'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{prov.model}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsTab('api');
                      setPage('settings');
                    }}
                    className="rounded-md border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Manage
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Full Live MCP Registry Discovery Tab */}
      {filter === 'discover' && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <h3 className="font-semibold text-[#8F9BAD]">MCP Registry catalog</h3>
              <span className="text-[#6F7B8F]" aria-hidden="true">
                ·
              </span>
              <span className="text-[#6F7B8F]">
                {regSourceLabel === 'official_registry' ? 'Live registry' : 'Curated catalog'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 rounded-md border border-[#2C3340] bg-[#161A22] p-0.5">
                {(['all', 'official', 'community'] as const).map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setRegSourceFilter(src)}
                    className={`rounded px-2 py-1 text-[11px] font-medium capitalize whitespace-nowrap cursor-pointer ${
                      regSourceFilter === src
                        ? 'bg-[#252B37] text-[#E8F0FF]'
                        : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                    }`}
                  >
                    {src}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => void loadDiscover()}
                disabled={regLoading}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2C3340] bg-[#161A22] px-2.5 py-1.5 text-xs font-medium text-[#8F9BAD] hover:text-[#E8F0FF] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${regLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {regLoading && regServers.length === 0 ? (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-[116px] rounded-xl border border-[#2C3340] bg-[#1D222B]/70"
                />
              ))}
            </div>
          ) : regServers.length === 0 ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-[#2C3340] bg-[#1D222B] px-4 py-5 text-xs text-[#8F9BAD]">
              <span>No remote MCP servers matched your search.</span>
              <button
                type="button"
                onClick={() => {
                  setChatsTab('chat');
                  setPage('chats');
                }}
                className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 font-medium text-[#E8F0FF] hover:bg-[#252B37] whitespace-nowrap cursor-pointer"
              >
                Ask Kitsu in Chat
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {regServers.map((entry) => {
                const remote = entry.remotes?.[0];
                if (!remote?.url) return null;
                const alreadyInstalled = installedUrls.has(remote.url.toLowerCase());
                const isAdding = addingRegistryName === entry.name;

                return (
                  <div
                    key={entry.name}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-[#2C3340] bg-[#1D222B] p-4"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#161A22] text-[#8F9BAD]">
                        <Globe className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-[#E8F0FF]">
                          {entry.title || entry.name}
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#8F9BAD]">
                          {entry.description || entry.name}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#2C3340]/70 pt-3">
                      <span className="truncate text-[11px] text-[#6F7B8F]">
                        {entry.sourceType === 'official' ? 'Official' : 'Community'}
                      </span>
                      <button
                        type="button"
                        disabled={isAdding || alreadyInstalled}
                        onClick={() =>
                          void handleQuickAddMcp({
                            key: entry.name,
                            name: entry.title || entry.name,
                            url: remote.url,
                            description: entry.description || '',
                            sourceType: entry.sourceType,
                            transport: remote.type,
                            registryServerName: entry.name,
                          })
                        }
                        className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer disabled:cursor-default ${
                          alreadyInstalled
                            ? 'border border-[#2C3340] bg-[#161A22] text-[#42C98A]'
                            : 'bg-[#252B37] text-[#E8F0FF] hover:bg-[#368BFF]'
                        }`}
                      >
                        {alreadyInstalled ? 'Added' : isAdding ? 'Adding...' : 'Connect'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Quiet Global Permissions Shortcut */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2C3340] pt-4 text-xs text-[#8F9BAD]">
        <div className="flex items-center gap-2">
          <Shield className="h-3.5 w-3.5 text-[#6F7B8F]" />
          <span>Google tokens stay in memory only. Write actions always ask before running.</span>
        </div>
        <button
          type="button"
          onClick={() => {
            setSettingsTab('permissions');
            setPage('settings');
          }}
          className="inline-flex items-center gap-1 font-medium text-[#E8F0FF] hover:text-[#5BA2FF] transition-colors whitespace-nowrap cursor-pointer"
        >
          <span>Open Permissions</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Google App Drawer */}
      {selectedGoogleApp && (
        <GoogleAppDrawer
          app={selectedGoogleApp}
          accessToken={googleToken}
          userEmail={googleEmail}
          enabledForAi={googlePrefs[selectedGoogleApp.id]}
          onToggleEnabled={() => handleToggleGooglePref(selectedGoogleApp.id)}
          onSignIn={() => void handleGoogleSignIn()}
          isSigningIn={googleSigningIn}
          onTokenExpired={() => {
            clearGoogleAccessToken();
            setGoogleToken(null);
          }}
          onClose={() => setSelectedGoogleApp(null)}
        />
      )}

      {/* Third-Party App Drawer (GitHub, Notion, Slack, Discord) */}
      {selectedThirdPartyApp && (
        <ThirdPartyAppDrawer
          app={selectedThirdPartyApp}
          status={oauthStatus[selectedThirdPartyApp.id]}
          redirectUri={oauthRedirectUri}
          isStartingOAuth={startingOAuthId === selectedThirdPartyApp.id}
          onStartOAuth={() => void handleStartThirdPartyOAuth(selectedThirdPartyApp.id)}
          onDisconnect={() => void handleDisconnectThirdParty(selectedThirdPartyApp.id)}
          mcpAlreadyInstalled={Boolean(
            selectedThirdPartyApp.mcpUrl &&
              installedUrls.has(selectedThirdPartyApp.mcpUrl.toLowerCase())
          )}
          onConnectMcp={
            selectedThirdPartyApp.mcpUrl
              ? () =>
                  void handleQuickAddMcp({
                    key: `3p-mcp-${selectedThirdPartyApp.id}`,
                    name: selectedThirdPartyApp.mcpName || `${selectedThirdPartyApp.name} MCP`,
                    url: selectedThirdPartyApp.mcpUrl!,
                    description: selectedThirdPartyApp.description,
                    sourceType: 'official',
                  })
              : undefined
          }
          onClose={() => setSelectedThirdPartyApp(null)}
        />
      )}

      {/* Right-Side MCP Server Drawer */}
      {selectedServer && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/55"
            onClick={() => setSelectedServerId(null)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#2C3340] bg-[#161A22] pb-[env(safe-area-inset-bottom)]">
            <div className="flex items-start justify-between gap-3 border-b border-[#2C3340] px-5 py-4">
              <div className="min-w-0">
                <h3 className="truncate font-display text-base font-semibold text-[#E8F0FF]">
                  {selectedServer.name}
                </h3>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-[#8F9BAD] tabular-nums">
                  <span
                    className={
                      !selectedServer.enabled
                        ? 'text-[#8F9BAD]'
                        : STATUS_META[selectedServer.status].colorClass
                    }
                  >
                    {!selectedServer.enabled
                      ? 'Paused'
                      : STATUS_META[selectedServer.status].label}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{SOURCE_TEXT[selectedServer.sourceType]}</span>
                  <span aria-hidden="true">·</span>
                  <span>Last synced {formatRelativeTime(selectedServer.lastConnectedAt)}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedServerId(null)}
                className="rounded-lg p-1.5 text-[#8F9BAD] hover:bg-[#1D222B] hover:text-[#E8F0FF] cursor-pointer"
                aria-label="Close drawer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#6F7B8F]">Endpoint</span>
                  <span className="max-w-[260px] truncate font-mono text-[#E8F0FF]">
                    {selectedServer.url}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#6F7B8F]">Credentials</span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[#8F9BAD]">
                    <KeyRound className="h-3 w-3" />
                    <span>
                      {selectedServer.hasCredentials
                        ? selectedServer.credentialPreview || '••••••'
                        : 'None stored'}
                    </span>
                  </span>
                </div>
                {drawerTestInfo && <div className="text-xs text-[#A9C7F5]">{drawerTestInfo}</div>}
                {selectedServer.lastError && selectedServer.status === 'error' && (
                  <div className="text-xs text-[#F06D78] break-words">
                    {selectedServer.lastError}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 border-y border-[#2C3340] py-3.5">
                {selectedServer.status === 'pending_oauth' ? (
                  <button
                    type="button"
                    disabled={busyServerId === selectedServer.id}
                    onClick={() => void handleServerAction(selectedServer, 'oauth')}
                    className="rounded-lg bg-[#368BFF] px-3 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
                  >
                    Sign in
                  </button>
                ) : selectedServer.status === 'connected' ? (
                  <button
                    type="button"
                    disabled={busyServerId === selectedServer.id}
                    onClick={() => void handleServerAction(selectedServer, 'disconnect')}
                    className="rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] disabled:opacity-50 cursor-pointer"
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyServerId === selectedServer.id}
                    onClick={() => void handleServerAction(selectedServer, 'connect')}
                    className="rounded-lg bg-[#368BFF] px-3 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
                  >
                    Connect
                  </button>
                )}

                <button
                  type="button"
                  disabled={busyServerId === selectedServer.id}
                  onClick={() => void handleServerAction(selectedServer, 'reconnect')}
                  className="rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] disabled:opacity-50 cursor-pointer"
                >
                  Reconnect
                </button>

                <button
                  type="button"
                  disabled={busyServerId === selectedServer.id}
                  onClick={() => void handleServerAction(selectedServer, 'test')}
                  className="rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] disabled:opacity-50 cursor-pointer"
                >
                  Test
                </button>

                {confirmRemoveId === selectedServer.id ? (
                  <button
                    type="button"
                    disabled={busyServerId === selectedServer.id}
                    onClick={() => void handleServerAction(selectedServer, 'delete')}
                    className="ml-auto inline-flex items-center gap-1 rounded-lg bg-[#F06D78]/20 px-3 py-2 text-xs font-medium text-[#F06D78] hover:bg-[#F06D78]/30 cursor-pointer"
                  >
                    Confirm remove
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmRemoveId(selectedServer.id)}
                    className="ml-auto inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-medium text-[#8F9BAD] hover:text-[#F06D78] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remove</span>
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-[#8F9BAD]">
                    AI tools & permissions
                  </h4>
                  <span className="text-xs text-[#6F7B8F] tabular-nums">
                    {drawerTools.length} tools
                  </span>
                </div>

                {drawerToolsLoading ? (
                  <p className="text-xs text-[#6F7B8F]">Loading tools...</p>
                ) : drawerTools.length === 0 ? (
                  <p className="text-xs text-[#6F7B8F]">
                    Connect this app to discover its AI tools.
                  </p>
                ) : (
                  <div className="divide-y divide-[#2C3340] border-y border-[#2C3340]">
                    {drawerTools.map((tool) => {
                      const tBusy = busyToolId === tool.id;
                      return (
                        <div key={tool.id} className="space-y-2 py-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate font-mono text-xs font-medium text-[#E8F0FF]">
                                {tool.toolName}
                              </div>
                              {tool.description && (
                                <p className="mt-0.5 line-clamp-2 text-[11px] text-[#8F9BAD]">
                                  {tool.description}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={tBusy}
                              onClick={() => void handleToggleToolEnabled(tool)}
                              className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer ${
                                tool.enabled
                                  ? 'bg-[#223552] text-[#5BA2FF]'
                                  : 'bg-[#1D222B] text-[#6F7B8F]'
                              }`}
                            >
                              {tool.enabled ? 'On' : 'Off'}
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-[#6F7B8F]">
                              {tool.isSensitive ? 'Sensitive action' : 'Standard tool'}
                            </span>
                            <div className="flex items-center gap-0.5 rounded-md border border-[#2C3340] bg-[#111318] p-0.5">
                              {(['allow', 'ask', 'deny'] as McpToolPermission[]).map((perm) => (
                                <button
                                  key={perm}
                                  type="button"
                                  disabled={tBusy}
                                  onClick={() => void handleChangeToolPermission(tool, perm)}
                                  className={`rounded px-2 py-0.5 text-[11px] font-medium capitalize cursor-pointer ${
                                    tool.permission === perm
                                      ? perm === 'deny'
                                        ? 'bg-[#F06D78]/20 text-[#F06D78]'
                                        : perm === 'ask'
                                          ? 'bg-[#F5B74F]/20 text-[#F5B74F]'
                                          : 'bg-[#42C98A]/20 text-[#42C98A]'
                                      : 'text-[#6F7B8F] hover:text-[#E8F0FF]'
                                  }`}
                                >
                                  {perm}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="border-t border-[#2C3340] px-5 py-3 flex items-center justify-between text-xs">
              <span className="text-[#6F7B8F]">Need OAuth client keys or logs?</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedServerId(null);
                  setAdvancedMode(true);
                }}
                className="font-medium text-[#5BA2FF] hover:text-[#8BBFFF] cursor-pointer"
              >
                Advanced MCP
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Add Custom Connection Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setAddOpen(false)}
            aria-hidden="true"
          />
          <form
            onSubmit={handleSubmitCustom}
            className="relative z-10 w-full max-w-md space-y-4 rounded-xl border border-[#2C3340] bg-[#161A22] p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-[#E8F0FF]">
                Add custom MCP
              </h3>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="rounded-lg p-1 text-[#8F9BAD] hover:bg-[#1D222B] hover:text-[#E8F0FF] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#8F9BAD]">Name</span>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="My MCP Server..."
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#8F9BAD]">Remote MCP URL</span>
                <input
                  type="url"
                  required
                  value={formUrl}
                  onChange={(e) => setFormUrl(e.target.value)}
                  placeholder="https://mcp.example.com/mcp"
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 font-mono text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#8F9BAD]">Authentication</span>
                <select
                  value={formAuth}
                  onChange={(e) => setFormAuth(e.target.value as McpAuthType)}
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                >
                  <option value="none">Auto / None</option>
                  <option value="oauth2_pkce">OAuth 2.0 PKCE</option>
                  <option value="bearer_token">Bearer token</option>
                  <option value="custom_headers">Custom headers (set in Advanced MCP)</option>
                </select>
              </label>

              {formAuth === 'bearer_token' && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#8F9BAD]">Bearer token</span>
                  <input
                    type="password"
                    autoComplete="off"
                    value={formToken}
                    onChange={(e) => setFormToken(e.target.value)}
                    placeholder="Stored encrypted on server"
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 font-mono text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                  />
                </label>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[#2C3340] pt-3">
              <button
                type="button"
                onClick={() => {
                  setAddOpen(false);
                  setAdvancedMode(true);
                }}
                className="text-xs font-medium text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
              >
                Advanced setup
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSaving}
                  className="rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
                >
                  {formSaving ? 'Connecting...' : 'Add & connect'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
