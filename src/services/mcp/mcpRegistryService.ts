import type { McpRegistryServerEntry } from '../../types/kitsu.ts';

const OFFICIAL_PUBLISHER_PREFIXES = [
  'io.modelcontextprotocol.',
  'com.github.',
  'com.notion.',
  'com.stripe.',
  'com.cloudflare.',
  'com.microsoft.',
  'com.google.',
  'ai.linear.',
  'io.sentry.',
  'com.atlassian.',
  'com.vercel.',
  'com.supabase.',
  'com.asana.',
  'com.figma.',
  'com.paypal.',
  'com.intercom.',
  'io.github.github/',
  'modelcontextprotocol/',
];

const OFFICIAL_DOMAIN_HINTS = [
  'modelcontextprotocol.io',
  'github.com/modelcontextprotocol',
  'githubcopilot.com',
  'notion.com',
  'stripe.com',
  'cloudflare.com',
  'linear.app',
  'sentry.dev',
  'atlassian.com',
  'vercel.com',
  'supabase.com',
  'figma.com',
];

const CURATED_FALLBACK_SERVERS: McpRegistryServerEntry[] = [
  {
    name: 'com.github/github-mcp-server',
    title: 'GitHub Official MCP Server',
    description: 'Official GitHub MCP server for repositories, issues, pull requests, and code search.',
    version: '1.0.0',
    sourceType: 'official',
    websiteUrl: 'https://github.com/github/github-mcp-server',
    repositoryUrl: 'https://github.com/github/github-mcp-server',
    remotes: [{ type: 'streamable-http', url: 'https://api.githubcopilot.com/mcp/' }],
    packages: [],
    isLatest: true,
  },
  {
    name: 'com.notion/notion-mcp',
    title: 'Notion Official MCP',
    description: 'Connect your Notion workspace pages, databases, and comments with OAuth 2.0 PKCE.',
    version: '1.0.0',
    sourceType: 'official',
    websiteUrl: 'https://developers.notion.com/docs/mcp',
    repositoryUrl: 'https://github.com/makenotion/notion-mcp-server',
    remotes: [{ type: 'streamable-http', url: 'https://mcp.notion.com/mcp' }],
    packages: [],
    isLatest: true,
  },
  {
    name: 'ai.linear/linear-mcp',
    title: 'Linear Official MCP',
    description: 'Search issues, update tickets, and manage project cycles via Linear remote MCP.',
    version: '1.0.0',
    sourceType: 'official',
    websiteUrl: 'https://linear.app/docs/mcp',
    repositoryUrl: 'https://linear.app',
    remotes: [{ type: 'streamable-http', url: 'https://mcp.linear.app/mcp' }],
    packages: [],
    isLatest: true,
  },
  {
    name: 'io.sentry/sentry-mcp',
    title: 'Sentry Official MCP',
    description: 'Inspect issues, stack traces, and releases directly from Sentry.',
    version: '1.0.0',
    sourceType: 'official',
    websiteUrl: 'https://docs.sentry.io/product/sentry-mcp/',
    repositoryUrl: 'https://github.com/getsentry/sentry-mcp',
    remotes: [{ type: 'streamable-http', url: 'https://mcp.sentry.dev/mcp' }],
    packages: [],
    isLatest: true,
  },
  {
    name: 'com.cloudflare/docs-mcp',
    title: 'Cloudflare Docs MCP',
    description: 'Search and query official Cloudflare developer documentation.',
    version: '1.0.0',
    sourceType: 'official',
    websiteUrl: 'https://developers.cloudflare.com',
    repositoryUrl: 'https://github.com/cloudflare/mcp-server-cloudflare',
    remotes: [{ type: 'streamable-http', url: 'https://docs.mcp.cloudflare.com/mcp' }],
    packages: [],
    isLatest: true,
  },
  {
    name: 'io.modelcontextprotocol.community/context7',
    title: 'Context7 Up-to-Date Docs',
    description: 'Community MCP server delivering version-specific library documentation and code examples.',
    version: '1.0.0',
    sourceType: 'community',
    websiteUrl: 'https://context7.com',
    repositoryUrl: 'https://github.com/upstash/context7',
    remotes: [{ type: 'streamable-http', url: 'https://mcp.context7.com/mcp' }],
    packages: [],
    isLatest: true,
  },
];

interface CachedRegistryResult {
  fetchedAt: number;
  servers: McpRegistryServerEntry[];
  nextCursor: string | null;
}

const g = globalThis as typeof globalThis & {
  __kitsuMcpRegistryCache?: Map<string, CachedRegistryResult>;
};
if (!g.__kitsuMcpRegistryCache) {
  g.__kitsuMcpRegistryCache = new Map();
}

export function classifyRegistrySourceType(
  name: string,
  websiteUrl = '',
  repositoryUrl = ''
): 'official' | 'community' {
  const lowerName = (name || '').toLowerCase();
  const combinedUrls = `${websiteUrl} ${repositoryUrl}`.toLowerCase();

  if (OFFICIAL_PUBLISHER_PREFIXES.some((prefix) => lowerName.startsWith(prefix))) {
    return 'official';
  }
  if (OFFICIAL_DOMAIN_HINTS.some((domain) => combinedUrls.includes(domain))) {
    return 'official';
  }
  return 'community';
}

export function normalizeRegistryEntry(rawItem: unknown): McpRegistryServerEntry | null {
  if (!rawItem || typeof rawItem !== 'object') return null;
  const obj = rawItem as Record<string, unknown>;
  const serverObj =
    obj.server && typeof obj.server === 'object' ? (obj.server as Record<string, unknown>) : obj;
  const metaObj =
    obj._meta && typeof obj._meta === 'object' ? (obj._meta as Record<string, unknown>) : {};
  const officialMeta =
    metaObj['io.modelcontextprotocol.registry/official'] &&
    typeof metaObj['io.modelcontextprotocol.registry/official'] === 'object'
      ? (metaObj['io.modelcontextprotocol.registry/official'] as Record<string, unknown>)
      : {};

  const name = typeof serverObj.name === 'string' ? serverObj.name.trim() : '';
  if (!name) return null;

  const title =
    typeof serverObj.title === 'string' && serverObj.title.trim()
      ? serverObj.title.trim()
      : name.split('/').pop() || name;
  const description = typeof serverObj.description === 'string' ? serverObj.description.trim() : '';
  const version = typeof serverObj.version === 'string' ? serverObj.version.trim() : '';
  const websiteUrl = typeof serverObj.websiteUrl === 'string' ? serverObj.websiteUrl.trim() : '';

  const repoObj =
    serverObj.repository && typeof serverObj.repository === 'object'
      ? (serverObj.repository as Record<string, unknown>)
      : {};
  const repositoryUrl = typeof repoObj.url === 'string' ? repoObj.url.trim() : '';

  const remotesRaw = Array.isArray(serverObj.remotes) ? serverObj.remotes : [];
  const remotes = remotesRaw
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .map((r) => ({
      type: typeof r.type === 'string' ? r.type : 'streamable-http',
      url: typeof r.url === 'string' ? r.url.trim() : '',
      headers: Array.isArray(r.headers)
        ? r.headers
            .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === 'object' && typeof h.name === 'string'))
            .map((h) => ({
              name: String(h.name),
              description: typeof h.description === 'string' ? h.description : undefined,
              isSecret: Boolean(h.isSecret),
              isRequired: Boolean(h.isRequired),
            }))
        : undefined,
    }))
    .filter((r) => Boolean(r.url));

  const packagesRaw = Array.isArray(serverObj.packages) ? serverObj.packages : [];
  const packages = packagesRaw
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
    .map((p) => {
      const tr =
        p.transport && typeof p.transport === 'object'
          ? (p.transport as Record<string, unknown>)
          : null;
      return {
        registryType: typeof p.registryType === 'string' ? p.registryType : 'npm',
        identifier: typeof p.identifier === 'string' ? p.identifier : '',
        version: typeof p.version === 'string' ? p.version : '',
        transport:
          typeof p.transport === 'string'
            ? p.transport
            : typeof tr?.type === 'string'
              ? tr.type
              : undefined,
      };
    })
    .filter((p) => Boolean(p.identifier));

  return {
    name,
    title,
    description,
    version,
    sourceType: classifyRegistrySourceType(name, websiteUrl, repositoryUrl),
    websiteUrl,
    repositoryUrl,
    remotes,
    packages,
    publishedAt: typeof officialMeta.publishedAt === 'string' ? officialMeta.publishedAt : undefined,
    isLatest: typeof officialMeta.isLatest === 'boolean' ? officialMeta.isLatest : undefined,
  };
}

export interface RegistryDiscoveryResult {
  ok: boolean;
  servers: McpRegistryServerEntry[];
  nextCursor: string | null;
  source: 'official_registry' | 'fallback_catalog';
  error?: string;
}

export async function discoverMcpRegistryServers(params: {
  search?: string;
  cursor?: string;
  limit?: number;
  sourceType?: 'all' | 'official' | 'community';
  remoteOnly?: boolean;
}): Promise<RegistryDiscoveryResult> {
  const searchTrimmed = (params.search || '').trim();
  const limit = Math.min(Math.max(10, Number(params.limit || 40)), 100);
  const remoteSearch = searchTrimmed.length >= 3 ? searchTrimmed : '';
  const cacheKey = `${remoteSearch}::${params.cursor || ''}::${limit}`;

  const cached = g.__kitsuMcpRegistryCache?.get(cacheKey);
  const now = Date.now();
  let servers: McpRegistryServerEntry[] | null = null;
  let nextCursor: string | null = null;
  let usedFallback = false;
  let fetchError: string | undefined;

  if (cached && now - cached.fetchedAt < 5 * 60 * 1000) {
    servers = cached.servers;
    nextCursor = cached.nextCursor;
  } else {
    const endpoints = [
      'https://registry.modelcontextprotocol.io/v0.1/servers',
      'https://registry.modelcontextprotocol.io/v0/servers',
    ];

    for (const base of endpoints) {
      try {
        const url = new URL(base);
        url.searchParams.set('limit', String(limit));
        if (params.cursor) url.searchParams.set('cursor', params.cursor);
        if (remoteSearch) url.searchParams.set('search', remoteSearch);

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 9000);
        const resp = await fetch(url.toString(), {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (!resp.ok) {
          fetchError = `Registry returned HTTP ${resp.status}`;
          continue;
        }

        const payload = (await resp.json()) as {
          servers?: unknown[];
          metadata?: { nextCursor?: string };
        };

        const parsed = Array.isArray(payload.servers)
          ? payload.servers.map(normalizeRegistryEntry).filter((x): x is McpRegistryServerEntry => Boolean(x))
          : [];

        // Deduplicate by server name, preferring latest versions and entries with remotes
        const deduped = new Map<string, McpRegistryServerEntry>();
        for (const entry of parsed) {
          const prev = deduped.get(entry.name);
          if (!prev) {
            deduped.set(entry.name, entry);
          } else if (entry.isLatest && !prev.isLatest) {
            deduped.set(entry.name, entry);
          } else if (entry.remotes.length > 0 && prev.remotes.length === 0) {
            deduped.set(entry.name, entry);
          }
        }

        servers = Array.from(deduped.values());
        nextCursor =
          typeof payload.metadata?.nextCursor === 'string' && payload.metadata.nextCursor
            ? payload.metadata.nextCursor
            : null;

        g.__kitsuMcpRegistryCache?.set(cacheKey, {
          fetchedAt: now,
          servers,
          nextCursor,
        });
        break;
      } catch (err) {
        fetchError = err instanceof Error ? err.message : 'Failed to reach Official MCP Registry';
      }
    }
  }

  if (!servers) {
    servers = CURATED_FALLBACK_SERVERS;
    usedFallback = true;
  }

  let filtered = servers;
  if (searchTrimmed && searchTrimmed.length < 3) {
    const q = searchTrimmed.toLowerCase();
    filtered = filtered.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.title.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
    );
  } else if (usedFallback && searchTrimmed) {
    const q = searchTrimmed.toLowerCase();
    filtered = filtered.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.title.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
    );
  }

  if (params.sourceType && params.sourceType !== 'all') {
    filtered = filtered.filter((s) => s.sourceType === params.sourceType);
  }

  if (params.remoteOnly) {
    filtered = filtered.filter((s) => s.remotes.length > 0);
  }

  // Sort remote-ready servers before package-only servers so URL-connectable servers appear prominently
  filtered = [...filtered].sort((a, b) => {
    const aHasRemote = a.remotes.length > 0 ? 1 : 0;
    const bHasRemote = b.remotes.length > 0 ? 1 : 0;
    if (aHasRemote !== bHasRemote) return bHasRemote - aHasRemote;
    if (a.sourceType !== b.sourceType) return a.sourceType === 'official' ? -1 : 1;
    return a.title.localeCompare(b.title);
  });

  return {
    ok: !usedFallback,
    servers: filtered,
    nextCursor,
    source: usedFallback ? 'fallback_catalog' : 'official_registry',
    error: usedFallback ? fetchError : undefined,
  };
}
