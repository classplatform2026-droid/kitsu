export type GoogleAppId =
  | 'gmail'
  | 'calendar'
  | 'drive'
  | 'docs'
  | 'sheets'
  | 'tasks'
  | 'youtube';

export type ThirdPartyOAuthId = 'github' | 'notion' | 'slack' | 'discord';

export interface GoogleAppCatalogItem {
  id: GoogleAppId;
  name: string;
  description: string;
  capabilities: string;
  writeActionLabel?: string;
}

export interface ThirdPartyAppCatalogItem {
  id: ThirdPartyOAuthId;
  name: string;
  category: 'dev' | 'messaging' | 'productivity';
  description: string;
  oauthEnvHint: string[];
  mcpUrl?: string;
  mcpName?: string;
  devPortalUrl: string;
}

export interface QuickMcpPreset {
  id: string;
  name: string;
  category: 'dev' | 'productivity';
  description: string;
  url: string;
  sourceType: 'official' | 'community';
}

export const GOOGLE_APP_CATALOG: GoogleAppCatalogItem[] = [
  {
    id: 'gmail',
    name: 'Gmail',
    description: 'Read inbox messages & send emails with confirmation',
    capabilities: 'Read & send',
    writeActionLabel: 'Compose email',
  },
  {
    id: 'calendar',
    name: 'Google Calendar',
    description: 'View upcoming events & schedule new meetings',
    capabilities: 'View & create',
    writeActionLabel: 'New event',
  },
  {
    id: 'drive',
    name: 'Google Drive',
    description: 'Browse and search your Drive files',
    capabilities: 'Read only',
  },
  {
    id: 'docs',
    name: 'Google Docs',
    description: 'Open and preview your recent documents',
    capabilities: 'Read only',
  },
  {
    id: 'sheets',
    name: 'Google Sheets',
    description: 'Inspect spreadsheets and cell previews',
    capabilities: 'Read only',
  },
  {
    id: 'tasks',
    name: 'Google Tasks',
    description: 'View and add tasks to your default list',
    capabilities: 'View & create',
    writeActionLabel: 'New task',
  },
  {
    id: 'youtube',
    name: 'YouTube',
    description: 'View your playlists and subscribed channels',
    capabilities: 'Read only',
  },
];

export const THIRD_PARTY_APP_CATALOG: ThirdPartyAppCatalogItem[] = [
  {
    id: 'github',
    name: 'GitHub',
    category: 'dev',
    description: 'Repositories, pull requests, issues & code search',
    oauthEnvHint: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
    mcpUrl: 'https://api.githubcopilot.com/mcp/',
    mcpName: 'GitHub Official MCP',
    devPortalUrl: 'https://github.com/settings/developers',
  },
  {
    id: 'notion',
    name: 'Notion',
    category: 'productivity',
    description: 'Workspace pages, databases & notes search',
    oauthEnvHint: ['NOTION_CLIENT_ID', 'NOTION_CLIENT_SECRET'],
    mcpUrl: 'https://mcp.notion.com/mcp',
    mcpName: 'Notion Official MCP',
    devPortalUrl: 'https://www.notion.so/profile/integrations',
  },
  {
    id: 'slack',
    name: 'Slack',
    category: 'messaging',
    description: 'Channels, team updates & direct messages',
    oauthEnvHint: ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET'],
    devPortalUrl: 'https://api.slack.com/apps',
  },
  {
    id: 'discord',
    name: 'Discord',
    category: 'messaging',
    description: 'Servers, channels & community updates',
    oauthEnvHint: ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET'],
    devPortalUrl: 'https://discord.com/developers/applications',
  },
];

export const QUICK_MCP_PRESETS: QuickMcpPreset[] = [
  {
    id: 'linear',
    name: 'Linear',
    category: 'productivity',
    description: 'Issues, cycles & project boards via official MCP',
    url: 'https://mcp.linear.app/mcp',
    sourceType: 'official',
  },
  {
    id: 'sentry',
    name: 'Sentry',
    category: 'dev',
    description: 'Errors, stack traces & release health via MCP',
    url: 'https://mcp.sentry.dev/mcp',
    sourceType: 'official',
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare Docs',
    category: 'dev',
    description: 'Search official Cloudflare developer docs',
    url: 'https://docs.mcp.cloudflare.com/mcp',
    sourceType: 'official',
  },
  {
    id: 'context7',
    name: 'Context7',
    category: 'dev',
    description: 'Up-to-date library docs & code examples',
    url: 'https://mcp.context7.com/mcp',
    sourceType: 'community',
  },
];
