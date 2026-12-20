import { Type, type FunctionDeclaration } from '@google/genai';
import {
  createMcpServer,
  deleteMcpServer,
  listMcpServers,
  listMcpTools,
  updateMcpServer,
} from '../../../database/mcpDb.ts';
import type { McpAuthType, McpServerPublic, McpTransportType } from '../../types/kitsu.ts';
import {
  connectMcpServer,
  disconnectMcpServer,
  testMcpServerConnection,
  type ExecuteMcpToolResult,
} from './mcpClientEngine.ts';
import { discoverMcpRegistryServers } from './mcpRegistryService.ts';
import { validateMcpServerUrl } from './mcpSecurity.ts';

export const MCP_MANAGER_SERVER_ID = 'kitsu-mcp-manager';
export const MCP_MANAGER_SERVER_NAME = 'Kitsu MCP Manager';
export const MCP_DISCOVER_TOOL_NAME = 'kitsuMcpDiscover';
export const MCP_MANAGE_TOOL_NAME = 'kitsuMcpManage';

const VALID_TRANSPORTS = new Set<McpTransportType>(['auto', 'streamable_http', 'sse']);
const VALID_AUTHS = new Set<McpAuthType>(['none', 'oauth2_pkce', 'bearer_token', 'custom_headers']);

function normalizeAuthType(raw: unknown, hasBearerToken: boolean): McpAuthType {
  if (typeof raw === 'string') {
    const t = raw.trim().toLowerCase();
    if (VALID_AUTHS.has(t as McpAuthType)) return t as McpAuthType;
    if (t === 'oauth' || t === 'oauth2') return 'oauth2_pkce';
    if (t === 'bearer' || t === 'token' || t === 'api_key') return 'bearer_token';
    if (t === 'headers' || t === 'custom') return 'custom_headers';
  }
  return hasBearerToken ? 'bearer_token' : 'none';
}

export function isMcpMetaToolName(name: string): boolean {
  return name === MCP_DISCOVER_TOOL_NAME || name === MCP_MANAGE_TOOL_NAME;
}

export const MCP_META_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: MCP_DISCOVER_TOOL_NAME,
    description:
      'Search and discover MCP (Model Context Protocol) servers from the official MCP Registry and curated catalog. Use whenever the user asks to find, search, browse, or recommend MCP servers/integrations/tools (e.g., GitHub, Notion, Slack, Figma, Google Drive, Postgres, search, weather, etc.).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        search: {
          type: Type.STRING,
          description: 'Keyword to search MCP servers (e.g. "github", "notion", "search", "postgres"). Leave empty to list popular servers.',
        },
        sourceType: {
          type: Type.STRING,
          description: 'Filter source: "all", "official", or "community".',
        },
        remoteOnly: {
          type: Type.BOOLEAN,
          description: 'If true, return only servers with a remote HTTP/SSE URL that can be connected directly.',
        },
        limit: {
          type: Type.NUMBER,
          description: 'Maximum number of results to return (default 10, max 25).',
        },
      },
    },
  },
  {
    name: MCP_MANAGE_TOOL_NAME,
    description:
      'Manage installed MCP servers directly from chat or voice: list installed servers & tools, add a new MCP server (by direct URL OR by searching/installing from the MCP Registry via registryQuery), connect, disconnect, test connection, enable, disable, or remove a server. Always validate and report clearly if OAuth or an API token is still required.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description:
            'One of: "list", "add", "connect", "disconnect", "test", "enable", "disable", "remove".',
        },
        name: {
          type: Type.STRING,
          description: 'Display name when adding a server (optional if registryQuery is used).',
        },
        url: {
          type: Type.STRING,
          description: 'Remote HTTPS MCP server URL (for action="add"). Must be a valid public HTTP/HTTPS URL.',
        },
        registryQuery: {
          type: Type.STRING,
          description:
            'Name or keyword to look up in the MCP Registry and add automatically when action="add" and no explicit URL is given.',
        },
        description: {
          type: Type.STRING,
          description: 'Optional short description for action="add".',
        },
        transportType: {
          type: Type.STRING,
          description: 'Optional transport: "auto", "streamable_http", or "sse".',
        },
        authType: {
          type: Type.STRING,
          description: 'Optional auth type: "none", "oauth2_pkce", "bearer_token", or "custom_headers" (aliases "oauth"/"bearer" also accepted).',
        },
        bearerToken: {
          type: Type.STRING,
          description: 'Optional bearer token ONLY if the user explicitly supplied it for action="add". Never echo it back.',
        },
        serverId: {
          type: Type.STRING,
          description: 'Optional exact MCP server ID from MCP CONTROL INDEX.',
        },
        matchServer: {
          type: Type.STRING,
          description: 'Server name, keyword, URL fragment, or ordinal ("first"/"last") to match an installed server.',
        },
        autoConnect: {
          type: Type.BOOLEAN,
          description: 'Whether to immediately attempt connecting after adding (default true).',
        },
      },
      required: ['action'],
    },
  },
];

export const NON_GEMINI_MCP_MANAGE_DIRECTIVE = [
  'BUILT-IN MCP DISCOVERY & MANAGEMENT TOOLS:',
  `- ${MCP_DISCOVER_TOOL_NAME}: Search official MCP Registry & catalog. Call with {"search":"keyword","remoteOnly":true,"limit":10}.`,
  `- ${MCP_MANAGE_TOOL_NAME}: Manage MCP servers (action: list|add|connect|disconnect|test|enable|disable|remove). Examples: {"action":"list"} or {"action":"add","registryQuery":"github"} or {"action":"add","name":"My MCP","url":"https://..."} or {"action":"connect","matchServer":"github"} or {"action":"remove","matchServer":"github"}.`,
  'To call a tool, respond ONLY with: [[tool:<toolName> {"arg":"value"}]]',
].join('\n');

export function buildMcpControlContext(userId: string): string {
  const servers = listMcpServers(userId);
  if (servers.length === 0) {
    return 'MCP SERVERS (0 installed): None yet. You can search/discover MCP servers with kitsuMcpDiscover and add them with kitsuMcpManage.';
  }
  const allTools = listMcpTools(userId);
  const lines = servers.slice(0, 12).map((s, i) => {
    const serverTools = allTools.filter((t) => t.serverId === s.id && t.enabled && t.permission !== 'deny');
    const state = s.enabled ? s.status : 'disabled';
    return `${i + 1}. [id:${s.id},${state}] ${s.name} (${s.url}) · ${serverTools.length} tools`;
  });
  return `MCP SERVERS (${servers.length} installed):\n${lines.join('\n')}`;
}

function mapRemoteType(rawType?: string): McpTransportType {
  const t = (rawType || '').toLowerCase();
  if (t.includes('sse')) return 'sse';
  if (t.includes('stream') || t.includes('http')) return 'streamable_http';
  return 'auto';
}

function findMatchingMcpServer(
  userId: string,
  matchServer?: string,
  serverId?: string
): McpServerPublic | undefined {
  const servers = listMcpServers(userId);
  if (servers.length === 0) return undefined;
  if (serverId) {
    const byId = servers.find((s) => s.id === serverId.trim());
    if (byId) return byId;
  }
  const q = (matchServer || '').trim().toLowerCase();
  if (q) {
    const idxMatch = /^#?(\d+)$/.exec(q);
    if (idxMatch) {
      const idx = Number(idxMatch[1]) - 1;
      if (idx >= 0 && idx < servers.length) return servers[idx];
    }
    if (/^(?:first|top|latest|newest|prothom|প্রথম|1st)$/.test(q)) {
      return servers[0];
    }
    if (/^(?:last|oldest|shesh|শেষ)$/.test(q)) {
      return servers[servers.length - 1];
    }
    const exact = servers.find((s) => s.name.toLowerCase() === q || s.url.toLowerCase() === q);
    if (exact) return exact;
    const sub = servers.find(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.url.toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q)
    );
    if (sub) return sub;
    if (servers.length === 1) return servers[0];
    return undefined;
  }
  return servers.length === 1 ? servers[0] : undefined;
}

function makeResult(params: {
  ok: boolean;
  toolName: string;
  summary: string;
  outputData: unknown;
  durationMs: number;
  error?: string;
}): ExecuteMcpToolResult {
  return {
    ok: params.ok,
    status: params.ok ? 'success' : 'error',
    outputText: JSON.stringify(params.outputData),
    summary: params.summary,
    durationMs: Math.max(1, Math.round(params.durationMs)),
    serverId: MCP_MANAGER_SERVER_ID,
    serverName: MCP_MANAGER_SERVER_NAME,
    toolName: params.toolName,
    ...(params.error ? { error: params.error } : {}),
  };
}

export async function executeMcpMetaToolCall(
  userId: string,
  callName: string,
  args: Record<string, unknown> = {}
): Promise<ExecuteMcpToolResult> {
  const startedAt = Date.now();

  if (callName === MCP_DISCOVER_TOOL_NAME) {
    try {
      const search = typeof args.search === 'string' ? args.search.trim() : '';
      const rawSource = typeof args.sourceType === 'string' ? args.sourceType.toLowerCase() : 'all';
      const sourceType: 'all' | 'official' | 'community' =
        rawSource === 'official' || rawSource === 'community' ? rawSource : 'all';
      const remoteOnly = Boolean(args.remoteOnly);
      const limit =
        typeof args.limit === 'number' && Number.isFinite(args.limit)
          ? Math.max(1, Math.min(25, Math.round(args.limit)))
          : 10;

      const reg = await discoverMcpRegistryServers({
        search: search || undefined,
        sourceType,
        remoteOnly,
        limit: Math.max(10, limit),
      });

      const items = reg.servers.slice(0, limit).map((s) => {
        const remote = s.remotes?.[0];
        const pkg = s.packages?.[0];
        return {
          name: s.name,
          title: s.title,
          description: s.description.slice(0, 160),
          sourceType: s.sourceType,
          remoteUrl: remote?.url || null,
          transport: remote?.type || null,
          requiresHeaders: Boolean(remote?.headers?.some((h) => h.isRequired || h.isSecret)),
          packageId: pkg ? `${pkg.registryType}:${pkg.identifier}` : null,
          websiteUrl: s.websiteUrl || null,
        };
      });

      return makeResult({
        ok: true,
        toolName: callName,
        summary: `Found ${items.length} MCP server(s)${search ? ` for "${search}"` : ''} (${reg.source}).`,
        outputData: {
          source: reg.source,
          count: items.length,
          servers: items,
        },
        durationMs: Date.now() - startedAt,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'MCP discovery failed.';
      return makeResult({
        ok: false,
        toolName: callName,
        summary: message,
        outputData: { error: message },
        durationMs: Date.now() - startedAt,
        error: message,
      });
    }
  }

  // kitsuMcpManage
  const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : 'list';
  const matchServer = typeof args.matchServer === 'string' ? args.matchServer.trim() : undefined;
  const serverId = typeof args.serverId === 'string' ? args.serverId.trim() : undefined;

  try {
    if (action === 'list') {
      const servers = listMcpServers(userId);
      const tools = listMcpTools(userId);
      const list = servers.map((s) => {
        const sTools = tools.filter((t) => t.serverId === s.id);
        return {
          id: s.id,
          name: s.name,
          url: s.url,
          status: s.status,
          enabled: s.enabled,
          toolCount: sTools.length,
          tools: sTools.slice(0, 12).map((t) => t.toolName),
          lastError: s.lastError || null,
        };
      });
      return makeResult({
        ok: true,
        toolName: callName,
        summary:
          list.length > 0
            ? `${list.length} MCP server(s) installed (${list.filter((s) => s.status === 'connected').length} connected).`
            : 'No MCP servers installed yet.',
        outputData: { count: list.length, servers: list },
        durationMs: Date.now() - startedAt,
      });
    }

    if (action === 'add') {
      let targetUrl = typeof args.url === 'string' ? args.url.trim() : '';
      let targetName = typeof args.name === 'string' ? args.name.trim() : '';
      let targetDesc = typeof args.description === 'string' ? args.description.trim() : '';
      let sourceType: 'official' | 'community' | 'custom' = 'custom';
      let registryServerName = '';
      let registryVersion = '';
      let websiteUrl = '';
      let repositoryUrl = '';
      let transportType: McpTransportType = VALID_TRANSPORTS.has(args.transportType as McpTransportType)
        ? (args.transportType as McpTransportType)
        : 'auto';

      const registryQuery =
        typeof args.registryQuery === 'string' ? args.registryQuery.trim() : '';

      if (!targetUrl && registryQuery) {
        const reg = await discoverMcpRegistryServers({
          search: registryQuery,
          remoteOnly: true,
          limit: 20,
        });
        const q = registryQuery.toLowerCase();
        const match =
          reg.servers.find(
            (s) =>
              s.remotes?.length > 0 &&
              (s.name.toLowerCase() === q || s.title.toLowerCase() === q)
          ) ||
          reg.servers.find(
            (s) =>
              s.remotes?.length > 0 &&
              (s.name.toLowerCase().includes(q) ||
                s.title.toLowerCase().includes(q) ||
                s.description.toLowerCase().includes(q))
          ) ||
          reg.servers.find((s) => s.remotes?.length > 0);

        if (!match || !match.remotes?.[0]?.url) {
          return makeResult({
            ok: false,
            toolName: callName,
            summary: `No remote HTTP/SSE MCP server found for "${registryQuery}". Provide a direct HTTPS URL to add it.`,
            outputData: { ok: false, error: 'No matching remote MCP server in registry.' },
            durationMs: Date.now() - startedAt,
            error: 'No matching remote MCP server in registry.',
          });
        }

        targetUrl = match.remotes[0].url;
        targetName = targetName || match.title || match.name;
        targetDesc = targetDesc || match.description;
        sourceType = match.sourceType;
        registryServerName = match.name;
        registryVersion = match.version || '';
        websiteUrl = match.websiteUrl || '';
        repositoryUrl = match.repositoryUrl || '';
        if (transportType === 'auto') {
          transportType = mapRemoteType(match.remotes[0].type);
        }
      }

      if (!targetUrl) {
        return makeResult({
          ok: false,
          toolName: callName,
          summary: 'Provide either a valid MCP server URL or a registryQuery to add an MCP server.',
          outputData: { ok: false, error: 'Missing url or registryQuery.' },
          durationMs: Date.now() - startedAt,
          error: 'Missing url or registryQuery.',
        });
      }

      const urlCheck = validateMcpServerUrl(targetUrl);
      if (!urlCheck.ok || !urlCheck.normalizedUrl) {
        const msg = urlCheck.error || 'Invalid MCP server URL.';
        return makeResult({
          ok: false,
          toolName: callName,
          summary: `Blocked unsafe or invalid MCP URL: ${msg}`,
          outputData: { ok: false, error: msg },
          durationMs: Date.now() - startedAt,
          error: msg,
        });
      }

      const bearerToken =
        typeof args.bearerToken === 'string' && args.bearerToken.trim()
          ? args.bearerToken.trim()
          : undefined;
      const authType: McpAuthType = normalizeAuthType(args.authType, Boolean(bearerToken));

      const existing = listMcpServers(userId).find(
        (s) => s.url.toLowerCase() === urlCheck.normalizedUrl!.toLowerCase()
      );
      const server =
        existing ??
        createMcpServer(userId, {
          name: (targetName || new URL(urlCheck.normalizedUrl).hostname).slice(0, 80),
          url: urlCheck.normalizedUrl,
          description: targetDesc.slice(0, 400),
          sourceType,
          transportType,
          authType,
          enabled: true,
          registryServerName,
          registryVersion,
          websiteUrl,
          repositoryUrl,
          bearerToken,
        });

      const autoConnect = args.autoConnect !== false;
      let connectOutcome: Awaited<ReturnType<typeof connectMcpServer>> | null = null;
      if (autoConnect) {
        connectOutcome = await connectMcpServer(userId, server.id).catch((err) => ({
          ok: false,
          server,
          tools: [],
          needsOAuth: false,
          error: err instanceof Error ? err.message : 'Connection failed.',
        }));
      }

      const finalServer = connectOutcome?.server ?? server;
      const summary = existing
        ? `MCP "${finalServer.name}" already installed — ${connectOutcome?.ok ? 'connected' : connectOutcome?.needsOAuth ? 'needs OAuth in MCP Hub' : 'ready'}.`
        : connectOutcome?.ok
          ? `Added & connected MCP "${finalServer.name}" (${connectOutcome.tools?.length ?? 0} tools).`
          : connectOutcome?.needsOAuth
            ? `Added MCP "${finalServer.name}" — open MCP Hub to complete OAuth sign-in.`
            : autoConnect
              ? `Added MCP "${finalServer.name}" (connection pending: ${connectOutcome?.error || 'auth or endpoint check needed'}).`
              : `Added MCP "${finalServer.name}".`;

      return makeResult({
        ok: true,
        toolName: callName,
        summary,
        outputData: {
          ok: true,
          alreadyExisted: Boolean(existing),
          connected: Boolean(connectOutcome?.ok),
          needsOAuth: Boolean(connectOutcome?.needsOAuth),
          toolCount: connectOutcome?.tools?.length ?? 0,
          server: {
            id: finalServer.id,
            name: finalServer.name,
            url: finalServer.url,
            status: finalServer.status,
            enabled: finalServer.enabled,
          },
          error: connectOutcome?.ok ? undefined : connectOutcome?.error,
        },
        durationMs: Date.now() - startedAt,
      });
    }

    const target = findMatchingMcpServer(userId, matchServer, serverId);
    if (!target) {
      return makeResult({
        ok: false,
        toolName: callName,
        summary: 'Matching MCP server not found. Use action="list" to check installed servers.',
        outputData: { ok: false, error: 'MCP server not found.' },
        durationMs: Date.now() - startedAt,
        error: 'MCP server not found.',
      });
    }

    if (action === 'connect' || action === 'reconnect') {
      const res = await connectMcpServer(userId, target.id);
      return makeResult({
        ok: Boolean(res.ok),
        toolName: callName,
        summary: res.ok
          ? `Connected "${target.name}" (${res.tools?.length ?? 0} tools).`
          : res.needsOAuth
            ? `"${target.name}" needs OAuth sign-in in MCP Hub.`
            : `Failed to connect "${target.name}": ${res.error || 'Unknown error'}`,
        outputData: {
          ok: Boolean(res.ok),
          needsOAuth: Boolean(res.needsOAuth),
          toolCount: res.tools?.length ?? 0,
          serverId: target.id,
          name: target.name,
          status: res.server?.status,
          error: res.error,
        },
        durationMs: Date.now() - startedAt,
        error: res.ok ? undefined : res.error,
      });
    }

    if (action === 'disconnect') {
      const res = await disconnectMcpServer(userId, target.id);
      return makeResult({
        ok: true,
        toolName: callName,
        summary: `Disconnected "${target.name}".`,
        outputData: { ok: true, serverId: target.id, name: target.name, status: res.server?.status },
        durationMs: Date.now() - startedAt,
      });
    }

    if (action === 'test') {
      const res = await testMcpServerConnection(userId, target.id);
      return makeResult({
        ok: Boolean(res.ok),
        toolName: callName,
        summary: res.ok
          ? `Test passed for "${target.name}" (${res.toolCount ?? 0} tools, ${res.latencyMs ?? 0}ms).`
          : `Test failed for "${target.name}": ${res.error || 'Connection error'}`,
        outputData: res,
        durationMs: Date.now() - startedAt,
        error: res.ok ? undefined : res.error,
      });
    }

    if (action === 'enable' || action === 'disable') {
      const enabled = action === 'enable';
      if (!enabled) await disconnectMcpServer(userId, target.id);
      const updated = updateMcpServer(userId, target.id, { enabled });
      return makeResult({
        ok: Boolean(updated),
        toolName: callName,
        summary: `${enabled ? 'Enabled' : 'Disabled'} "${target.name}".`,
        outputData: { ok: Boolean(updated), serverId: target.id, name: target.name, enabled },
        durationMs: Date.now() - startedAt,
      });
    }

    if (action === 'remove' || action === 'delete') {
      await disconnectMcpServer(userId, target.id);
      const deleted = deleteMcpServer(userId, target.id);
      return makeResult({
        ok: deleted,
        toolName: callName,
        summary: deleted ? `Removed MCP "${target.name}".` : `Could not remove "${target.name}".`,
        outputData: { ok: deleted, serverId: target.id, name: target.name },
        durationMs: Date.now() - startedAt,
        error: deleted ? undefined : 'Delete failed.',
      });
    }

    return makeResult({
      ok: false,
      toolName: callName,
      summary: `Unsupported MCP action "${action}".`,
      outputData: { ok: false, error: `Unsupported action: ${action}` },
      durationMs: Date.now() - startedAt,
      error: `Unsupported action: ${action}`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'MCP management failed.';
    return makeResult({
      ok: false,
      toolName: callName,
      summary: message,
      outputData: { ok: false, error: message },
      durationMs: Date.now() - startedAt,
      error: message,
    });
  }
}
