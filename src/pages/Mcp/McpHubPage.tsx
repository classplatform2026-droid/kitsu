import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  LogIn,
  LogOut,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Unplug,
  UserCheck,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import { api } from '../../services/apiClient';
import { useKitsu } from '../../store/KitsuContext';
import type {
  McpAuthType,
  McpExecutionLogRecord,
  McpPendingConfirmation,
  McpRegistryServerEntry,
  McpServerPublic,
  McpSourceType,
  McpToolPermission,
  McpToolRecord,
  McpTransportType,
} from '../../types/kitsu';

type McpHubTab = 'connections' | 'registry' | 'tools' | 'logs';

interface ServerFormState {
  editingId: string | null;
  name: string;
  url: string;
  description: string;
  sourceType: McpSourceType;
  transportType: McpTransportType;
  authType: McpAuthType;
  oauthClientId: string;
  oauthClientSecret: string;
  oauthAuthorizeUrl: string;
  oauthTokenUrl: string;
  oauthScopes: string;
  bearerToken: string;
  customHeadersText: string;
}

const EMPTY_FORM: ServerFormState = {
  editingId: null,
  name: '',
  url: '',
  description: '',
  sourceType: 'custom',
  transportType: 'auto',
  authType: 'none',
  oauthClientId: '',
  oauthClientSecret: '',
  oauthAuthorizeUrl: '',
  oauthTokenUrl: '',
  oauthScopes: '',
  bearerToken: '',
  customHeadersText: '',
};

const SOURCE_LABELS: Record<McpSourceType, string> = {
  official: 'Official MCP',
  community: 'Community MCP',
  custom: 'Custom MCP',
};

const STATUS_STYLES: Record<McpServerPublic['status'], { label: string; text: string }> = {
  connected: { label: 'Connected', text: 'text-[#42C98A]' },
  connecting: { label: 'Connecting', text: 'text-[#5BA2FF]' },
  pending_oauth: { label: 'OAuth Required', text: 'text-[#F5B74F]' },
  disconnected: { label: 'Disconnected', text: 'text-[#8F9BAD]' },
  error: { label: 'Error', text: 'text-[#F06D78]' },
};

function safeExternalHttpUrl(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

export function McpHubPage() {
  const {
    mcpUser,
    mcpServers,
    mcpRedirectUri,
    refreshMcpData,
  } = useKitsu();

  const [tab, setTab] = useState<McpHubTab>('connections');
  const [tools, setTools] = useState<McpToolRecord[]>([]);
  const [logs, setLogs] = useState<McpExecutionLogRecord[]>([]);
  const [confirmations, setConfirmations] = useState<McpPendingConfirmation[]>([]);

  const [busyServerId, setBusyServerId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err' | 'warn'; text: string } | null>(null);
  const [pendingOAuthUrl, setPendingOAuthUrl] = useState<string | null>(null);
  const [pendingOAuthServerId, setPendingOAuthServerId] = useState<string | null>(null);

  // Account Switch / Auth drawer
  const [authPanelOpen, setAuthPanelOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authDisplayName, setAuthDisplayName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Add/Edit Server Form Modal
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<ServerFormState>(EMPTY_FORM);
  const [formSaving, setFormSaving] = useState(false);
  const [copiedCallback, setCopiedCallback] = useState(false);

  // Registry State
  const [regSearch, setRegSearch] = useState('');
  const [regSourceFilter, setRegSourceFilter] = useState<'all' | 'official' | 'community'>('all');
  const [regRemoteOnly, setRegRemoteOnly] = useState(true);
  const [regLoading, setRegLoading] = useState(false);
  const [regServers, setRegServers] = useState<McpRegistryServerEntry[]>([]);
  const [regNextCursor, setRegNextCursor] = useState<string | null>(null);
  const [regSourceLabel, setRegSourceLabel] = useState<'official_registry' | 'fallback_catalog'>(
    'official_registry'
  );
  const [addingRegistryName, setAddingRegistryName] = useState<string | null>(null);

  // Tools Filter & Test Modal
  const [toolServerFilter, setToolServerFilter] = useState<string>('all');
  const [toolSearch, setToolSearch] = useState('');
  const [testToolTarget, setTestToolTarget] = useState<McpToolRecord | null>(null);
  const [testToolArgsJson, setTestToolArgsJson] = useState('{}');
  const [testToolRunning, setTestToolRunning] = useState(false);
  const [testToolOutput, setTestToolOutput] = useState<string | null>(null);

  const oauthPopupRef = useRef<Window | null>(null);
  const oauthPollTimerRef = useRef<number | null>(null);
  const oauthCompletedRef = useRef(false);
  const regSearchRef = useRef(regSearch);
  regSearchRef.current = regSearch;

  const loadWorkspaceDetails = useCallback(async () => {
    try {
      const [toolsRes, logsRes, confRes] = await Promise.all([
        api.listMcpTools(),
        api.listMcpLogs(80),
        api.listMcpConfirmations(false),
      ]);
      setTools(toolsRes.tools);
      setLogs(logsRes.logs);
      setConfirmations(confRes.confirmations);
    } catch {
      // non-fatal load failure
    }
  }, []);

  useEffect(() => {
    void refreshMcpData();
    void loadWorkspaceDetails();
  }, [loadWorkspaceDetails, refreshMcpData]);

  const loadRegistry = useCallback(
    async (cursor?: string, append = false) => {
      setRegLoading(true);
      try {
        const res = await api.discoverMcpRegistry({
          search: regSearchRef.current.trim() || undefined,
          cursor,
          limit: 40,
          sourceType: regSourceFilter,
          remoteOnly: regRemoteOnly,
        });
        setRegServers((prev) => (append ? [...prev, ...res.servers] : res.servers));
        setRegNextCursor(res.nextCursor);
        setRegSourceLabel(res.source);
      } catch (err) {
        setBanner({
          kind: 'err',
          text: err instanceof Error ? err.message : 'Failed to query MCP Registry.',
        });
      } finally {
        setRegLoading(false);
      }
    },
    [regRemoteOnly, regSourceFilter]
  );

  useEffect(() => {
    if (tab !== 'registry') return;
    void loadRegistry(undefined, false);
  }, [loadRegistry, tab]);

  // Listen for OAuth PKCE popup callback postMessage (origin-verified)
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { type?: string; serverId?: string; error?: string } | null;
      if (!data || typeof data.type !== 'string') return;

      if (data.type === 'MCP_OAUTH_SUCCESS') {
        oauthCompletedRef.current = true;
        if (oauthPollTimerRef.current) {
          window.clearInterval(oauthPollTimerRef.current);
          oauthPollTimerRef.current = null;
        }
        setPendingOAuthUrl(null);
        setPendingOAuthServerId(null);
        setBanner({
          kind: 'ok',
          text: 'OAuth 2.0 PKCE authorization succeeded. Syncing connected tools...',
        });
        void (async () => {
          try {
            if (data.serverId) {
              const srvRes = await api.listMcpServers();
              const srv = srvRes.servers.find((s) => s.id === data.serverId);
              if (srv && srv.status !== 'connected') {
                await api.connectMcpServer(data.serverId).catch(() => {});
              }
            }
          } finally {
            await refreshMcpData();
            await loadWorkspaceDetails();
          }
        })();
      } else if (data.type === 'MCP_OAUTH_ERROR') {
        oauthCompletedRef.current = true;
        if (oauthPollTimerRef.current) {
          window.clearInterval(oauthPollTimerRef.current);
          oauthPollTimerRef.current = null;
        }
        setPendingOAuthUrl(null);
        setPendingOAuthServerId(null);
        setBanner({
          kind: 'err',
          text: data.error || 'OAuth authorization failed.',
        });
        void refreshMcpData();
        void loadWorkspaceDetails();
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (oauthPollTimerRef.current) {
        window.clearInterval(oauthPollTimerRef.current);
      }
    };
  }, [loadWorkspaceDetails, refreshMcpData]);

  // Background poll while waiting on OAuth (supports Electron external browser, COOP popups, and manual "Open Authorization Page" tabs)
  useEffect(() => {
    if (!pendingOAuthServerId) return;
    let cancelled = false;
    const startedAt = Date.now();
    let connectingTriggered = false;

    const checkStatus = async () => {
      if (cancelled) return;
      if (Date.now() - startedAt > 5 * 60 * 1000) {
        setPendingOAuthServerId(null);
        return;
      }
      try {
        const res = await api.listMcpServers();
        if (cancelled) return;
        const srv = res.servers.find((s) => s.id === pendingOAuthServerId);
        if (!srv) {
          setPendingOAuthServerId(null);
          setPendingOAuthUrl(null);
          return;
        }
        if (srv.status === 'connected') {
          oauthCompletedRef.current = true;
          setPendingOAuthServerId(null);
          setPendingOAuthUrl(null);
          setBanner({
            kind: 'ok',
            text: `Connected "${srv.name}" (${srv.toolCount} tools discovered).`,
          });
          await refreshMcpData();
          await loadWorkspaceDetails();
        } else if (srv.status === 'error' && srv.lastError) {
          oauthCompletedRef.current = true;
          setPendingOAuthServerId(null);
          setPendingOAuthUrl(null);
          setBanner({
            kind: 'err',
            text: srv.lastError,
          });
          await refreshMcpData();
          await loadWorkspaceDetails();
        } else if (
          srv.hasCredentials &&
          srv.status !== 'pending_oauth' &&
          srv.status !== 'connecting' &&
          !connectingTriggered
        ) {
          connectingTriggered = true;
          const conn = await api.connectMcpServer(srv.id).catch(() => null);
          await refreshMcpData();
          await loadWorkspaceDetails();
          if (conn?.ok) {
            oauthCompletedRef.current = true;
            setPendingOAuthServerId(null);
            setPendingOAuthUrl(null);
            setBanner({
              kind: 'ok',
              text: `Connected "${srv.name}" (${conn.tools?.length ?? 0} tools discovered).`,
            });
          }
        }
      } catch {
        // retry on next interval
      }
    };

    const timer = window.setInterval(() => {
      void checkStatus();
    }, 2000);
    const onFocus = () => {
      void checkStatus();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [loadWorkspaceDetails, pendingOAuthServerId, refreshMcpData]);

  const openOAuthPopup = (authUrl: string, serverId: string) => {
    const safeUrl = safeExternalHttpUrl(authUrl);
    if (!safeUrl) {
      setBanner({
        kind: 'err',
        text: 'Invalid OAuth authorization URL returned by MCP server.',
      });
      return;
    }

    oauthCompletedRef.current = false;
    setPendingOAuthUrl(safeUrl);
    setPendingOAuthServerId(serverId);
    const openedAt = Date.now();
    const popup = window.open(
      safeUrl,
      'kitsu_mcp_oauth',
      'width=540,height=720,menubar=no,toolbar=no,status=no'
    );
    oauthPopupRef.current = popup;

    if (!popup) {
      setBanner({
        kind: 'warn',
        text: 'Authorize in the opened browser window or click "Open Authorization Page". Kitsu will connect automatically once approved.',
      });
      return;
    }

    if (oauthPollTimerRef.current) {
      window.clearInterval(oauthPollTimerRef.current);
    }
    oauthPollTimerRef.current = window.setInterval(() => {
      if (Date.now() - openedAt < 2500) {
        return;
      }
      try {
        if (!oauthPopupRef.current || oauthPopupRef.current.closed) {
          if (oauthPollTimerRef.current) {
            window.clearInterval(oauthPollTimerRef.current);
            oauthPollTimerRef.current = null;
          }
          if (!oauthCompletedRef.current) {
            void refreshMcpData();
            void loadWorkspaceDetails();
          }
        }
      } catch {
        // ignore cross-origin window inspection restrictions until popup closes
      }
    }, 800);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setBanner(null);
    try {
      if (authMode === 'register') {
        await api.registerMcpAccount({
          email: authEmail,
          password: authPassword,
          displayName: authDisplayName || undefined,
        });
        setBanner({ kind: 'ok', text: `Signed in as ${authEmail.trim().toLowerCase()}.` });
      } else {
        await api.loginMcpAccount({ email: authEmail, password: authPassword });
        setBanner({ kind: 'ok', text: `Switched workspace to ${authEmail.trim().toLowerCase()}.` });
      }
      setAuthPassword('');
      setAuthPanelOpen(false);
      await refreshMcpData();
      await loadWorkspaceDetails();
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Account authentication failed.',
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    setAuthBusy(true);
    try {
      await api.logoutMcpAccount();
      await refreshMcpData();
      await loadWorkspaceDetails();
      setBanner({
        kind: 'ok',
        text: 'Signed out. Started a clean isolated workspace session.',
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const openAddServerModal = () => {
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };

  const openEditServerModal = (srv: McpServerPublic) => {
    setForm({
      editingId: srv.id,
      name: srv.name,
      url: srv.url,
      description: srv.description,
      sourceType: srv.sourceType,
      transportType: srv.transportType,
      authType: srv.authType,
      oauthClientId: srv.oauthClientId,
      oauthClientSecret: '',
      oauthAuthorizeUrl: srv.oauthAuthorizeUrl,
      oauthTokenUrl: srv.oauthTokenUrl,
      oauthScopes: srv.oauthScopes,
      bearerToken: '',
      customHeadersText: '',
    });
    setFormOpen(true);
  };

  const handleSaveServerForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormSaving(true);
    setBanner(null);
    try {
      let parsedCustomHeaders: Record<string, string> | undefined;
      if (form.customHeadersText.trim()) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(form.customHeadersText);
        } catch {
          throw new Error('Custom headers must be valid JSON.');
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Custom headers must be a JSON object of key/value strings.');
        }
        const normalized: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed)) {
          const trimmedKey = k.trim();
          if (!trimmedKey) {
            throw new Error('Custom header names cannot be empty.');
          }
          if (typeof v !== 'string') {
            throw new Error(`Header "${trimmedKey}" must have a string value.`);
          }
          normalized[trimmedKey] = v;
        }
        parsedCustomHeaders = normalized;
      }

      let savedServer: McpServerPublic;
      if (form.editingId) {
        const res = await api.updateMcpServer(form.editingId, {
          name: form.name,
          url: form.url,
          description: form.description,
          sourceType: form.sourceType,
          transportType: form.transportType,
          authType: form.authType,
          oauthClientId: form.oauthClientId,
          oauthClientSecret: form.oauthClientSecret || undefined,
          oauthAuthorizeUrl: form.oauthAuthorizeUrl,
          oauthTokenUrl: form.oauthTokenUrl,
          oauthScopes: form.oauthScopes,
          bearerToken: form.bearerToken || undefined,
          customHeaders: parsedCustomHeaders,
        });
        savedServer = res.server;
        setBanner({ kind: 'ok', text: `Updated "${savedServer.name}".` });
      } else {
        const res = await api.createMcpServer({
          name: form.name,
          url: form.url,
          description: form.description,
          sourceType: form.sourceType,
          transportType: form.transportType,
          authType: form.authType,
          oauthClientId: form.oauthClientId,
          oauthClientSecret: form.oauthClientSecret || undefined,
          oauthAuthorizeUrl: form.oauthAuthorizeUrl,
          oauthTokenUrl: form.oauthTokenUrl,
          oauthScopes: form.oauthScopes,
          bearerToken: form.bearerToken || undefined,
          customHeaders: parsedCustomHeaders,
        });
        savedServer = res.server;
        setBanner({ kind: 'ok', text: `Added "${savedServer.name}".` });
      }

      setFormOpen(false);
      await refreshMcpData();
      await loadWorkspaceDetails();
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to save MCP server.',
      });
    } finally {
      setFormSaving(false);
    }
  };

  const handleServerAction = async (
    serverId: string,
    action: 'connect' | 'disconnect' | 'reconnect' | 'test' | 'oauth' | 'revoke' | 'delete'
  ) => {
    setBusyServerId(serverId);
    setBanner(null);
    try {
      if (action === 'connect') {
        const res = await api.connectMcpServer(serverId);
        if (res.needsOAuth && res.authUrl) {
          openOAuthPopup(res.authUrl, serverId);
        } else if (res.needsOAuth) {
          const oauthRes = await api.startMcpOAuth(serverId);
          if (oauthRes.authorized) {
            const retried = await api.connectMcpServer(serverId);
            if (retried.ok) {
              setBanner({
                kind: 'ok',
                text: `Connected (${retried.tools?.length ?? 0} tools discovered).`,
              });
            } else {
              setBanner({ kind: 'err', text: retried.error || 'Connection failed.' });
            }
          } else if (oauthRes.authUrl) {
            openOAuthPopup(oauthRes.authUrl, serverId);
          } else {
            setBanner({ kind: 'err', text: oauthRes.error || 'Could not start OAuth authorization.' });
          }
        } else if (res.ok) {
          setPendingOAuthServerId(null);
          setPendingOAuthUrl(null);
          setBanner({
            kind: 'ok',
            text: `Connected (${res.tools?.length ?? 0} tools discovered${
              typeof res.latencyMs === 'number' ? ` · ${res.latencyMs} ms` : ''
            }).`,
          });
        } else {
          setBanner({ kind: 'err', text: res.error || 'Connection failed.' });
        }
      } else if (action === 'disconnect') {
        await api.disconnectMcpServer(serverId);
        setBanner({ kind: 'ok', text: 'Disconnected MCP server.' });
      } else if (action === 'reconnect') {
        const res = await api.reconnectMcpServer(serverId);
        if (res.needsOAuth && res.authUrl) {
          openOAuthPopup(res.authUrl, serverId);
        } else if (res.ok) {
          setPendingOAuthServerId(null);
          setPendingOAuthUrl(null);
          setBanner({
            kind: 'ok',
            text: `Reconnected (${res.tools?.length ?? 0} tools refreshed).`,
          });
        } else {
          setBanner({ kind: 'err', text: res.error || 'Reconnect failed.' });
        }
      } else if (action === 'test') {
        const res = await api.testMcpServer(serverId);
        if (res.needsOAuth && res.authUrl) {
          openOAuthPopup(res.authUrl, serverId);
        } else if (res.ok) {
          setBanner({
            kind: 'ok',
            text: `Health check passed in ${res.latencyMs} ms · ${res.toolCount} tools available${
              res.serverInfo ? ` · ${res.serverInfo}` : ''
            }.`,
          });
        } else {
          setBanner({ kind: 'err', text: res.error || 'Connection test failed.' });
        }
      } else if (action === 'oauth') {
        const res = await api.startMcpOAuth(serverId);
        if (res.authorized) {
          const conn = await api.connectMcpServer(serverId);
          setBanner({
            kind: conn.ok ? 'ok' : 'err',
            text: conn.ok ? 'OAuth credentials valid; server connected.' : conn.error || 'Connection failed.',
          });
        } else if (res.authUrl) {
          openOAuthPopup(res.authUrl, serverId);
        } else {
          setBanner({ kind: 'err', text: res.error || 'Could not start OAuth authorization.' });
        }
      } else if (action === 'revoke') {
        await api.revokeMcpCredentials(serverId);
        setBanner({ kind: 'ok', text: 'Encrypted credentials cleared from backend vault.' });
      } else if (action === 'delete') {
        await api.deleteMcpServer(serverId);
        setBanner({ kind: 'ok', text: 'Server removed from your account.' });
      }
      await refreshMcpData();
      await loadWorkspaceDetails();
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Server operation failed.',
      });
    } finally {
      setBusyServerId(null);
    }
  };

  const handleInstallFromRegistry = async (entry: McpRegistryServerEntry) => {
    const primaryRemote = entry.remotes[0];
    if (!primaryRemote?.url) {
      setBanner({
        kind: 'warn',
        text: `${entry.title} is published as a local package (${entry.packages[0]?.identifier || 'npm'}) and has no remote HTTP/SSE URL. Add a local HTTP bridge URL manually if you run it locally.`,
      });
      return;
    }

    setAddingRegistryName(entry.name);
    setBanner(null);
    try {
      const transportType: McpTransportType = primaryRemote.type?.includes('sse')
        ? 'sse'
        : 'streamable_http';
      const hasSecretHeader = Boolean(primaryRemote.headers?.some((h) => h.isSecret || h.isRequired));
      const created = await api.createMcpServer({
        name: entry.title || entry.name,
        url: primaryRemote.url,
        description: entry.description,
        sourceType: entry.sourceType,
        transportType,
        authType: hasSecretHeader ? 'bearer_token' : 'oauth2_pkce',
        registryServerName: entry.name,
        registryVersion: entry.version,
        websiteUrl: entry.websiteUrl,
        repositoryUrl: entry.repositoryUrl,
      });

      const conn = await api.connectMcpServer(created.server.id);
      if (conn.needsOAuth && conn.authUrl) {
        setTab('connections');
        openOAuthPopup(conn.authUrl, created.server.id);
      } else if (conn.ok) {
        setBanner({
          kind: 'ok',
          text: `Added and connected "${created.server.name}" (${conn.tools?.length ?? 0} tools discovered).`,
        });
        setTab('connections');
      } else {
        setTab('connections');
        setBanner({
          kind: 'warn',
          text: `Added "${created.server.name}" — configure auth or connect from Connections (${conn.error || 'authorization needed'}).`,
        });
      }
      await refreshMcpData();
      await loadWorkspaceDetails();
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to install MCP server.',
      });
    } finally {
      setAddingRegistryName(null);
    }
  };

  const handleToolPermission = async (toolId: string, permission: McpToolPermission) => {
    try {
      const res = await api.updateMcpTool(toolId, { permission });
      setTools((prev) => prev.map((t) => (t.id === toolId ? res.tool : t)));
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not update permission.',
      });
    }
  };

  const handleToolEnabled = async (toolId: string, enabled: boolean) => {
    try {
      const res = await api.updateMcpTool(toolId, { enabled });
      setTools((prev) => prev.map((t) => (t.id === toolId ? res.tool : t)));
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not update tool status.',
      });
    }
  };

  const handleRunManualToolTest = async () => {
    if (!testToolTarget) return;
    setTestToolRunning(true);
    setTestToolOutput(null);
    try {
      let parsedArgs: Record<string, unknown> = {};
      if (testToolArgsJson.trim()) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(testToolArgsJson);
        } catch {
          throw new Error('Arguments must be valid JSON.');
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Arguments must be a JSON object.');
        }
        parsedArgs = parsed as Record<string, unknown>;
      }
      const res = await api.executeMcpTool(testToolTarget.id, parsedArgs);
      if (res.requiresConfirmation && res.confirmation) {
        setTestToolOutput(`Pending Confirmation (${res.confirmation.id}): ${res.confirmation.reason}`);
      } else {
        setTestToolOutput(res.outputText);
      }
      await loadWorkspaceDetails();
    } catch (err) {
      setTestToolOutput(err instanceof Error ? err.message : 'Failed to execute tool.');
    } finally {
      setTestToolRunning(false);
    }
  };

  const handleResolveConfirmation = async (id: string, decision: 'approve' | 'reject') => {
    try {
      const res = await api.resolveMcpConfirmation(id, decision);
      setBanner({
        kind: res.ok ? 'ok' : 'err',
        text:
          decision === 'approve'
            ? res.ok
              ? `Approved & executed: ${res.execution?.summary || 'Done'}`
              : res.error || 'Execution failed.'
            : 'Execution request rejected.',
      });
      await loadWorkspaceDetails();
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not resolve confirmation.',
      });
    }
  };

  const filteredTools = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    return tools.filter((t) => {
      if (toolServerFilter !== 'all' && t.serverId !== toolServerFilter) return false;
      if (q) {
        const hay = `${t.toolName} ${t.title} ${t.description} ${t.serverName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [toolSearch, toolServerFilter, tools]);

  const connectedCount = mcpServers.filter((s) => s.status === 'connected').length;
  const activeToolCount = tools.filter((t) => t.enabled && t.permission !== 'deny').length;
  const safePendingOAuthUrl = safeExternalHttpUrl(pendingOAuthUrl);
  const callbackPreviewUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/mcp/oauth/callback`
      : mcpRedirectUri;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      {/* Workspace Header & Per-User Session Isolation Bar */}
      <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <Plug className="h-5 w-5 text-[#368BFF] shrink-0" />
              <h2 className="font-display text-lg font-semibold text-[#E8F0FF]">
                Universal MCP Client Platform
              </h2>
            </div>
            <p className="text-xs text-[#929DAD] max-w-2xl">
              Connect Official, Community, and Custom MCP servers via Streamable HTTP/SSE with per-user OAuth 2.0 PKCE, auto-discovered AI tools, and granular permission policies.
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#929DAD] tabular-nums">
              <span>
                Connected: <strong className="font-mono text-[#E8F0FF]">{connectedCount}</strong> / {mcpServers.length}
              </span>
              <span className="text-[#4E596C]">·</span>
              <span>
                AI Tools Active: <strong className="font-mono text-[#E8F0FF]">{activeToolCount}</strong>
              </span>
              <span className="text-[#4E596C]">·</span>
              <span>
                Pending Approvals:{' '}
                <strong className={`font-mono ${confirmations.length > 0 ? 'text-[#F5B74F]' : 'text-[#E8F0FF]'}`}>
                  {confirmations.length}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAuthPanelOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer"
            >
              <UserCheck className="h-3.5 w-3.5 text-[#5BA2FF]" />
              <span className="max-w-[180px] truncate">
                {mcpUser ? (mcpUser.isGuest ? 'Guest Workspace' : mcpUser.email) : 'Loading user...'}
              </span>
            </button>

            {mcpUser && !mcpUser.isGuest && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={authBusy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-2 text-xs font-medium text-[#929DAD] hover:text-[#F06D78] cursor-pointer"
                title="Sign out of this MCP account"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            )}

            <button
              type="button"
              onClick={openAddServerModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add MCP Server</span>
            </button>
          </div>
        </div>

        {/* Inline Account Sign-In / Switcher Drawer */}
        {authPanelOpen && (
          <form
            onSubmit={(e) => void handleAuthSubmit(e)}
            className="mt-4 rounded-xl border border-[#2C3340] bg-[#111318] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-[#E8F0FF]">
                  Per-User Isolated Workspace Account
                </h3>
                <p className="text-[11px] text-[#8F9BAD]">
                  Each user has strictly isolated MCP connections, OAuth tokens, permissions, and execution logs.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-[#2C3340] bg-[#161A22] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setAuthMode('register')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer ${
                    authMode === 'register' ? 'bg-[#223552] text-[#E8F0FF]' : 'text-[#8F9BAD]'
                  }`}
                >
                  <UserPlus className="h-3 w-3" />
                  <span>{mcpUser?.isGuest ? 'Save Workspace' : 'Create Account'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer ${
                    authMode === 'login' ? 'bg-[#223552] text-[#E8F0FF]' : 'text-[#8F9BAD]'
                  }`}
                >
                  <LogIn className="h-3 w-3" />
                  <span>Sign In</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="Email address"
                className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
              />
              <input
                type="password"
                required
                minLength={6}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="Password (min 6 chars)"
                className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
              />
              <div className="flex gap-2">
                {authMode === 'register' && (
                  <input
                    type="text"
                    value={authDisplayName}
                    onChange={(e) => setAuthDisplayName(e.target.value)}
                    placeholder="Display name"
                    className="flex-1 min-w-0 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                  />
                )}
                <button
                  type="submit"
                  disabled={authBusy}
                  className="rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {authBusy ? 'Working...' : authMode === 'register' ? 'Save Account' : 'Sign In'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Segmented Sub-navigation */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#2C3340] pt-3">
          <div className="w-full sm:w-auto max-w-full overflow-x-auto no-scrollbar">
            <div className="inline-flex flex-nowrap sm:flex-wrap rounded-xl border border-[#2C3340] bg-[#111318] p-1 gap-1">
              {(
                [
                  { id: 'connections', label: `Connections (${mcpServers.length})`, icon: Server },
                  { id: 'registry', label: 'Registry Discovery', icon: Globe },
                  { id: 'tools', label: `Tools & Permissions (${tools.length})`, icon: Wrench },
                  { id: 'logs', label: 'Execution Logs', icon: Activity },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#223552] text-[#E8F0FF]'
                        : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                    }`}
                  >
                    <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#5BA2FF]' : ''}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              void refreshMcpData();
              void loadWorkspaceDetails();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-1.5 text-xs text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </section>

      {/* Feedback Banner */}
      {(banner || safePendingOAuthUrl) && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            banner?.kind === 'err'
              ? 'border-[#F06D78]/40 bg-[#F06D78]/10 text-[#F06D78]'
              : banner?.kind === 'warn'
                ? 'border-[#F5B74F]/40 bg-[#F5B74F]/10 text-[#F5B74F]'
                : 'border-[#42C98A]/40 bg-[#42C98A]/10 text-[#42C98A]'
          }`}
        >
          <span className="min-w-0 flex-1">{banner?.text || 'Waiting for OAuth authorization in popup window...'}</span>
          <div className="flex items-center gap-2 shrink-0">
            {safePendingOAuthUrl && (
              <a
                href={safePendingOAuthUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-[#368BFF]/50 bg-[#223552] px-3 py-1.5 font-medium text-[#E8F0FF]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Authorization Page</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                setBanner(null);
                setPendingOAuthUrl(null);
                setPendingOAuthServerId(null);
              }}
              className="rounded p-1 hover:bg-black/20 cursor-pointer"
              aria-label="Dismiss message"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Global Pending Confirmation Banner */}
      {confirmations.length > 0 && (
        <section className="rounded-xl border border-[#F5B74F]/40 bg-[#1D222B] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#F5B74F]">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>Action Confirmation Required ({confirmations.length})</span>
          </div>
          <div className="space-y-2">
            {confirmations.map((conf) => (
              <div
                key={conf.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#2C3340] bg-[#161A22] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="font-medium text-[#E8F0FF]">
                    {conf.serverName} · <span className="font-mono text-[#5BA2FF]">{conf.toolName}</span>
                  </div>
                  <div className="text-[11px] text-[#929DAD]">{conf.reason}</div>
                  <div className="font-mono text-[10.5px] text-[#6F7B8F] truncate">
                    Args: {conf.argumentsJson}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleResolveConfirmation(conf.id, 'approve')}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#42C98A] px-3 py-1.5 font-semibold text-[#111318] hover:opacity-90 cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Approve & Run</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResolveConfirmation(conf.id, 'reject')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 py-1.5 font-medium text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Reject</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB 1: CONNECTIONS */}
      {tab === 'connections' && (
        <section className="space-y-3">
          {mcpServers.length === 0 ? (
            <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-8 text-center space-y-3">
              <Plug className="mx-auto h-8 w-8 text-[#5BA2FF]" />
              <div className="space-y-1">
                <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                  No MCP servers connected for this user yet
                </h3>
                <p className="mx-auto max-w-md text-xs text-[#929DAD]">
                  Add a custom MCP Server URL (Streamable HTTP or SSE) or browse Official and Community servers from the Registry Discovery tab.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={openAddServerModal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Connect by URL</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('registry')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer"
                >
                  <Globe className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>Browse Official Registry</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {mcpServers.map((srv) => {
                const st = STATUS_STYLES[srv.status];
                const isBusy = busyServerId === srv.id;
                return (
                  <div
                    key={srv.id}
                    className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-display text-sm font-semibold text-[#E8F0FF]">
                            {srv.name}
                          </span>
                          <span className="text-[#4E596C]">·</span>
                          <span className="text-[#5BA2FF] font-medium">
                            {SOURCE_LABELS[srv.sourceType]}
                          </span>
                          <span className="text-[#4E596C]">·</span>
                          <span className={`font-semibold ${st.text}`}>{st.label}</span>
                          {srv.lastLatencyMs !== null && (
                            <>
                              <span className="text-[#4E596C]">·</span>
                              <span className="font-mono text-[#8F9BAD] tabular-nums">
                                {srv.lastLatencyMs} ms
                              </span>
                            </>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-[#929DAD] truncate">{srv.url}</div>
                        {srv.description && (
                          <p className="text-xs text-[#8F9BAD] line-clamp-2">{srv.description}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px] text-[#8F9BAD]">
                          <span>
                            Transport: <span className="text-[#E8F0FF]">{srv.transportType}</span>
                          </span>
                          <span className="text-[#4E596C]">·</span>
                          <span>
                            Auth: <span className="text-[#E8F0FF]">{srv.credentialPreview}</span>
                          </span>
                          <span className="text-[#4E596C]">·</span>
                          <span>
                            Tools:{' '}
                            <button
                              type="button"
                              onClick={() => {
                                setToolServerFilter(srv.id);
                                setTab('tools');
                              }}
                              className="font-mono text-[#5BA2FF] hover:underline cursor-pointer tabular-nums"
                            >
                              {srv.toolCount} discovered
                            </button>
                          </span>
                        </div>
                        {srv.lastError && (
                          <div className="pt-1 text-[11px] text-[#F06D78]">{srv.lastError}</div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {srv.status === 'connected' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleServerAction(srv.id, 'disconnect')}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] disabled:opacity-50 cursor-pointer"
                          >
                            <Unplug className="h-3.5 w-3.5 text-[#8F9BAD]" />
                            <span>Disconnect</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleServerAction(srv.id, 'connect')}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-2.5 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
                          >
                            <Plug className="h-3.5 w-3.5" />
                            <span>{isBusy ? 'Connecting...' : 'Connect'}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleServerAction(srv.id, 'reconnect')}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] disabled:opacity-50 cursor-pointer"
                          title="Reconnect and re-discover tools"
                        >
                          <RefreshCw className="h-3.5 w-3.5 text-[#5BA2FF]" />
                          <span>Reconnect</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleServerAction(srv.id, 'test')}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] disabled:opacity-50 cursor-pointer"
                          title="Test ping & tool listing"
                        >
                          <Activity className="h-3.5 w-3.5 text-[#42C98A]" />
                          <span>Test</span>
                        </button>

                        {(srv.authType === 'oauth2_pkce' || srv.status === 'pending_oauth') && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleServerAction(srv.id, 'oauth')}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#F5B74F]/40 bg-[#F5B74F]/10 px-2.5 py-1.5 text-xs font-medium text-[#F5B74F] hover:bg-[#F5B74F]/20 disabled:opacity-50 cursor-pointer"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>Authorize OAuth</span>
                          </button>
                        )}

                        {srv.hasCredentials && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleServerAction(srv.id, 'revoke')}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1.5 text-xs text-[#929DAD] hover:text-[#F5B74F] cursor-pointer"
                            title="Revoke stored backend credentials"
                          >
                            <Shield className="h-3.5 w-3.5" />
                            <span>Revoke</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openEditServerModal(srv)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1.5 text-xs text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                        >
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleServerAction(srv.id, 'delete')}
                          className="inline-flex items-center rounded-lg border border-[#2C3340] bg-[#161A22] p-1.5 text-[#929DAD] hover:text-[#F06D78] cursor-pointer"
                          title="Delete MCP server"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: REGISTRY DISCOVERY */}
      {tab === 'registry' && (
        <section className="space-y-3">
          <div className="rounded-xl border border-[#2C3340] bg-[#161A22] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadRegistry(undefined, false);
                }}
                className="flex w-full sm:w-auto sm:flex-1 sm:min-w-[240px] items-center gap-2"
              >
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6F7B8F]" />
                  <input
                    type="text"
                    value={regSearch}
                    onChange={(e) => setRegSearch(e.target.value)}
                    placeholder="Search Official MCP Registry (e.g., github, notion, sentry, stripe)..."
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] py-2 pl-9 pr-3 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={regLoading}
                  className="rounded-lg bg-[#368BFF] px-3.5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
                >
                  {regLoading ? 'Searching...' : 'Search'}
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div className="inline-flex rounded-lg border border-[#2C3340] bg-[#111318] p-0.5">
                  {(['all', 'official', 'community'] as const).map((src) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => setRegSourceFilter(src)}
                      className={`rounded-md px-2.5 py-1 capitalize cursor-pointer ${
                        regSourceFilter === src ? 'bg-[#223552] text-[#E8F0FF]' : 'text-[#8F9BAD]'
                      }`}
                    >
                      {src}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-1.5 text-[#929DAD] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={regRemoteOnly}
                    onChange={(e) => setRegRemoteOnly(e.target.checked)}
                    className="rounded border-[#2C3340] bg-[#111318]"
                  />
                  <span>Remote HTTP URLs only</span>
                </label>

                <button
                  type="button"
                  onClick={() => void loadRegistry(undefined, false)}
                  className="text-[#5BA2FF] hover:underline cursor-pointer"
                >
                  Apply filters
                </button>
              </div>
            </div>

            <div className="text-[11px] text-[#8F9BAD]">
              Source:{' '}
              <span className="text-[#E8F0FF]">
                {regSourceLabel === 'official_registry'
                  ? 'registry.modelcontextprotocol.io (Live Official Registry)'
                  : 'Curated Official & Community Catalog (Offline Fallback)'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {regServers.map((entry) => {
              const hasRemote = entry.remotes.length > 0;
              const isAdding = addingRegistryName === entry.name;
              return (
                <div
                  key={`${entry.name}-${entry.version}`}
                  className="flex flex-col justify-between rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 space-y-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-display text-sm font-semibold text-[#E8F0FF] truncate">
                          {entry.title || entry.name}
                        </h3>
                        <div className="font-mono text-[10.5px] text-[#8F9BAD] truncate">
                          {entry.name} {entry.version ? `· v${entry.version}` : ''}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-medium ${
                          entry.sourceType === 'official' ? 'text-[#42C98A]' : 'text-[#5BA2FF]'
                        }`}
                      >
                        {entry.sourceType === 'official' ? 'Official' : 'Community'}
                      </span>
                    </div>

                    <p className="text-xs text-[#929DAD] line-clamp-2">
                      {entry.description || 'MCP server registered on the Official Model Context Protocol Registry.'}
                    </p>

                    {hasRemote ? (
                      <div className="font-mono text-[10.5px] text-[#5BA2FF] truncate">
                        {entry.remotes[0].url}
                      </div>
                    ) : (
                      <div className="font-mono text-[10.5px] text-[#6F7B8F] truncate">
                        Package: {entry.packages[0]?.registryType || 'stdio'} ·{' '}
                        {entry.packages[0]?.identifier || 'local runtime'}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[#2C3340] pt-2.5 text-xs">
                    <div className="flex items-center gap-3 text-[11px] text-[#8F9BAD]">
                      {(() => {
                        const safeDocsUrl =
                          safeExternalHttpUrl(entry.websiteUrl) ||
                          safeExternalHttpUrl(entry.repositoryUrl);
                        return safeDocsUrl ? (
                          <a
                            href={safeDocsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 hover:text-[#E8F0FF]"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>Docs</span>
                          </a>
                        ) : null;
                      })()}
                    </div>

                    <button
                      type="button"
                      disabled={isAdding}
                      onClick={() => void handleInstallFromRegistry(entry)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                        hasRemote
                          ? 'bg-[#368BFF] text-[#E8F0FF] hover:bg-[#5BA2FF]'
                          : 'border border-[#2C3340] bg-[#161A22] text-[#8F9BAD]'
                      }`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{isAdding ? 'Adding...' : hasRemote ? 'Add & Connect' : 'Package Info'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {regNextCursor && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={regLoading}
                onClick={() => void loadRegistry(regNextCursor, true)}
                className="rounded-lg border border-[#2C3340] bg-[#1D222B] px-4 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer"
              >
                {regLoading ? 'Loading...' : 'Load More Registry Servers'}
              </button>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: TOOLS & PERMISSIONS */}
      {tab === 'tools' && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2C3340] bg-[#161A22] p-3.5">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative w-full sm:w-auto sm:min-w-[200px] sm:flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6F7B8F]" />
                <input
                  type="text"
                  value={toolSearch}
                  onChange={(e) => setToolSearch(e.target.value)}
                  placeholder="Filter discovered MCP tools..."
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] py-1.5 pl-9 pr-3 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                />
              </div>
              <select
                value={toolServerFilter}
                onChange={(e) => setToolServerFilter(e.target.value)}
                className="rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-1.5 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              >
                <option value="all">All Servers</option>
                {mcpServers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-[11px] text-[#8F9BAD]">
              Policy: <strong className="text-[#42C98A]">Allow</strong> runs automatically ·{' '}
              <strong className="text-[#F5B74F]">Ask</strong> prompts before execution ·{' '}
              <strong className="text-[#F06D78]">Deny</strong> hides from AI agent
            </div>
          </div>

          {filteredTools.length === 0 ? (
            <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-8 text-center text-xs text-[#8F9BAD]">
              No discovered MCP tools match your filter. Connect an MCP server to auto-discover its tools.
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-[#2C3340] bg-[#1D222B]">
              <div className="divide-y divide-[#2C3340]">
                {filteredTools.map((tool) => (
                  <div
                    key={tool.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-[#E8F0FF]">
                          {tool.toolName}
                        </span>
                        <span className="text-[#4E596C]">·</span>
                        <span className="text-[#5BA2FF]">{tool.serverName || 'MCP'}</span>
                        <span className="text-[#4E596C]">·</span>
                        <span
                          className={
                            tool.isSensitive ? 'text-[#F5B74F] font-medium' : 'text-[#42C98A]'
                          }
                        >
                          {tool.isSensitive ? 'Sensitive' : 'Read-only'}
                        </span>
                      </div>
                      {tool.description && (
                        <p className="text-[11.5px] text-[#929DAD] line-clamp-2">{tool.description}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div className="inline-flex rounded-lg border border-[#2C3340] bg-[#161A22] p-0.5">
                        {(['allow', 'ask', 'deny'] as const).map((perm) => {
                          const active = tool.permission === perm;
                          const color =
                            perm === 'allow'
                              ? 'bg-[#42C98A]/20 text-[#42C98A]'
                              : perm === 'ask'
                                ? 'bg-[#F5B74F]/20 text-[#F5B74F]'
                                : 'bg-[#F06D78]/20 text-[#F06D78]';
                          return (
                            <button
                              key={perm}
                              type="button"
                              onClick={() => void handleToolPermission(tool.id, perm)}
                              className={`rounded-md px-2.5 py-1 capitalize cursor-pointer ${
                                active ? `${color} font-semibold` : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                              }`}
                            >
                              {perm}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleToolEnabled(tool.id, !tool.enabled)}
                        className={`rounded-lg border px-2.5 py-1 font-medium cursor-pointer ${
                          tool.enabled
                            ? 'border-[#368BFF]/50 bg-[#223552] text-[#E8F0FF]'
                            : 'border-[#2C3340] bg-[#161A22] text-[#6F7B8F]'
                        }`}
                      >
                        {tool.enabled ? 'Enabled' : 'Disabled'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setTestToolTarget(tool);
                          setTestToolArgsJson('{}');
                          setTestToolOutput(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer"
                      >
                        <Play className="h-3 w-3 text-[#5BA2FF]" />
                        <span>Test</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 4: EXECUTION LOGS */}
      {tab === 'logs' && (
        <section className="overflow-hidden rounded-xl border border-[#2C3340] bg-[#1D222B]">
          {logs.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#8F9BAD]">
              No MCP tool execution logs recorded yet for this account.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#2C3340] bg-[#161A22] text-[11px] text-[#8F9BAD]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Time</th>
                    <th className="px-4 py-2.5 font-medium">Server</th>
                    <th className="px-4 py-2.5 font-medium">Tool</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium text-right">Duration</th>
                    <th className="px-4 py-2.5 font-medium">Summary (Redacted)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2C3340]">
                  {logs.map((log) => {
                    const stColor =
                      log.status === 'success' || log.status === 'approved'
                        ? 'text-[#42C98A]'
                        : log.status === 'pending_confirmation'
                          ? 'text-[#F5B74F]'
                          : 'text-[#F06D78]';
                    return (
                      <tr key={log.id} className="hover:bg-[#161A22]/60">
                        <td className="px-4 py-2.5 font-mono text-[11px] text-[#8F9BAD] whitespace-nowrap tabular-nums">
                          {new Date(log.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </td>
                        <td className="px-4 py-2.5 text-[#E8F0FF] whitespace-nowrap">
                          {log.serverName}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[#5BA2FF] whitespace-nowrap">
                          {log.toolName}
                        </td>
                        <td className={`px-4 py-2.5 font-medium capitalize whitespace-nowrap ${stColor}`}>
                          {log.status.replace('_', ' ')}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[#8F9BAD] whitespace-nowrap tabular-nums">
                          {log.durationMs} ms
                        </td>
                        <td className="px-4 py-2.5 max-w-md truncate text-[#929DAD]">
                          {log.errorMessage || log.resultSummary || log.argumentsSummary}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ADD / EDIT SERVER MODAL */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <form
            onSubmit={(e) => void handleSaveServerForm(e)}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#2C3340] bg-[#161A22] p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#2C3340] pb-3">
              <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                {form.editingId ? 'Edit MCP Server Connection' : 'Add MCP Server by URL'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg p-1 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#929DAD]">Server Name</span>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g., Notion Workspace MCP"
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#929DAD]">Connection Type</span>
                <select
                  value={form.sourceType}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, sourceType: e.target.value as McpSourceType }))
                  }
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                >
                  <option value="custom">Custom MCP</option>
                  <option value="official">Official MCP</option>
                  <option value="community">Community MCP</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-[#929DAD]">MCP Server URL (HTTPS or http://localhost)</span>
              <input
                type="url"
                required
                value={form.url}
                onChange={(e) => setForm((p) => ({ ...p, url: e.target.value }))}
                placeholder="https://mcp.example.com/mcp"
                className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 font-mono text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#929DAD]">Transport Protocol</span>
                <select
                  value={form.transportType}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, transportType: e.target.value as McpTransportType }))
                  }
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                >
                  <option value="auto">Auto (Streamable HTTP then SSE)</option>
                  <option value="streamable_http">Streamable HTTP</option>
                  <option value="sse">Legacy SSE</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[#929DAD]">Authentication Method</span>
                <select
                  value={form.authType}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, authType: e.target.value as McpAuthType }))
                  }
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                >
                  <option value="none">None / Public</option>
                  <option value="oauth2_pkce">OAuth 2.0 + PKCE</option>
                  <option value="bearer_token">Bearer Token / API Key</option>
                  <option value="custom_headers">Custom Encrypted Headers</option>
                </select>
              </label>
            </div>

            {form.authType === 'oauth2_pkce' && (
              <div className="space-y-3 rounded-xl border border-[#2C3340] bg-[#111318] p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[#E8F0FF]">
                    OAuth 2.0 PKCE Configuration
                  </span>
                  <span className="text-[11px] text-[#8F9BAD]">
                    Optional if server supports RFC 7591 DCR
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[10.5px] text-[#8F9BAD]">Redirect Callback URI</div>
                    <div className="font-mono text-[11px] text-[#5BA2FF] truncate">
                      {callbackPreviewUrl}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(callbackPreviewUrl);
                      setCopiedCallback(true);
                      window.setTimeout(() => setCopiedCallback(false), 1500);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[#2C3340] px-2.5 py-1 text-[11px] text-[#E8F0FF] cursor-pointer shrink-0"
                  >
                    {copiedCallback ? <Check className="h-3 w-3 text-[#42C98A]" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedCallback ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={form.oauthClientId}
                    onChange={(e) => setForm((p) => ({ ...p, oauthClientId: e.target.value }))}
                    placeholder="Client ID (optional for DCR)"
                    className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  />
                  <input
                    type="password"
                    value={form.oauthClientSecret}
                    onChange={(e) => setForm((p) => ({ ...p, oauthClientSecret: e.target.value }))}
                    placeholder={form.editingId ? 'Client Secret (leave blank to keep)' : 'Client Secret (optional)'}
                    className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  />
                  <input
                    type="url"
                    value={form.oauthAuthorizeUrl}
                    onChange={(e) => setForm((p) => ({ ...p, oauthAuthorizeUrl: e.target.value }))}
                    placeholder="Manual Authorize URL (optional)"
                    className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  />
                  <input
                    type="url"
                    value={form.oauthTokenUrl}
                    onChange={(e) => setForm((p) => ({ ...p, oauthTokenUrl: e.target.value }))}
                    placeholder="Manual Token URL (optional)"
                    className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  />
                </div>
                <input
                  type="text"
                  value={form.oauthScopes}
                  onChange={(e) => setForm((p) => ({ ...p, oauthScopes: e.target.value }))}
                  placeholder="Scopes (space-separated, e.g., read:user repo)"
                  className="w-full rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
              </div>
            )}

            {form.authType === 'bearer_token' && (
              <label className="block space-y-1 text-xs">
                <span className="text-[#929DAD]">
                  Bearer Token / API Key (encrypted on backend, never returned to browser)
                </span>
                <input
                  type="password"
                  value={form.bearerToken}
                  onChange={(e) => setForm((p) => ({ ...p, bearerToken: e.target.value }))}
                  placeholder={form.editingId ? 'Enter new token to replace stored key' : 'Paste Bearer token'}
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
              </label>
            )}

            {form.authType === 'custom_headers' && (
              <label className="block space-y-1 text-xs">
                <span className="text-[#929DAD]">Custom Headers JSON (encrypted on backend)</span>
                <textarea
                  rows={3}
                  value={form.customHeadersText}
                  onChange={(e) => setForm((p) => ({ ...p, customHeadersText: e.target.value }))}
                  placeholder='{"X-API-Key": "your-secret-key"}'
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
              </label>
            )}

            <label className="block space-y-1 text-xs">
              <span className="text-[#929DAD]">Description (optional)</span>
              <input
                type="text"
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Notes about this MCP server"
                className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              />
            </label>

            <div className="flex items-center justify-end gap-2 border-t border-[#2C3340] pt-3">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg border border-[#2C3340] px-4 py-2 text-xs text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={formSaving}
                className="rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
              >
                {formSaving ? 'Saving...' : form.editingId ? 'Save Changes' : 'Save Server'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MANUAL TOOL EXECUTION MODAL */}
      {testToolTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-lg rounded-xl border border-[#2C3340] bg-[#161A22] p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-[#2C3340] pb-2.5">
              <div className="flex items-center gap-2 font-semibold text-[#E8F0FF]">
                <Terminal className="h-4 w-4 text-[#5BA2FF]" />
                <span>Test Tool · {testToolTarget.toolName}</span>
              </div>
              <button
                type="button"
                onClick={() => setTestToolTarget(null)}
                className="rounded p-1 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1">
              <span className="text-[#929DAD]">Arguments JSON</span>
              <textarea
                rows={4}
                value={testToolArgsJson}
                onChange={(e) => setTestToolArgsJson(e.target.value)}
                className="w-full rounded-lg border border-[#2C3340] bg-[#111318] p-2.5 font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              />
            </div>

            {testToolOutput !== null && (
              <div className="space-y-1">
                <span className="text-[#929DAD]">Result</span>
                <pre className="max-h-52 overflow-y-auto rounded-lg border border-[#2C3340] bg-[#111318] p-2.5 whitespace-pre-wrap break-words font-mono text-[11px] text-[#E8F0FF]">
                  {testToolOutput}
                </pre>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTestToolTarget(null)}
                className="rounded-lg border border-[#2C3340] px-3.5 py-1.5 text-[#929DAD] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={testToolRunning}
                onClick={() => void handleRunManualToolTest()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-1.5 font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{testToolRunning ? 'Executing...' : 'Execute Tool'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
