import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-mcp-ai-mgr-'));
process.env.KITSU_DATA_DIR = tmpDir;

const { closeDb, getDb } = await import('../database/db.ts');
const { createMcpGuestUser, listMcpServers } = await import('../database/mcpDb.ts');
const { buildActiveMcpToolSetForUser } = await import('../src/services/mcp/mcpAiBridge.ts');
const {
  MCP_DISCOVER_TOOL_NAME,
  MCP_MANAGE_TOOL_NAME,
  MCP_MANAGER_SERVER_ID,
  buildMcpControlContext,
  executeMcpMetaToolCall,
} = await import('../src/services/mcp/mcpManagementTool.ts');

describe('AI MCP Discovery & Management Tools', () => {
  let userId = '';

  before(() => {
    getDb();
    userId = createMcpGuestUser().id;
  });

  after(() => {
    closeDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('includes management tools only when includeManagementTools is enabled', () => {
    const defaultSet = buildActiveMcpToolSetForUser(userId);
    assert.equal(defaultSet.declarations.some((d) => d.name === MCP_DISCOVER_TOOL_NAME), false);
    assert.equal(defaultSet.declarations.some((d) => d.name === MCP_MANAGE_TOOL_NAME), false);

    const enabledSet = buildActiveMcpToolSetForUser(userId, { includeManagementTools: true });
    assert.equal(enabledSet.declarations.some((d) => d.name === MCP_DISCOVER_TOOL_NAME), true);
    assert.equal(enabledSet.declarations.some((d) => d.name === MCP_MANAGE_TOOL_NAME), true);
    assert.match(enabledSet.nonGeminiDirective, /kitsuMcpDiscover/);
    assert.match(enabledSet.nonGeminiDirective, /kitsuMcpManage/);
  });

  it('discovers MCP servers from the registry or curated catalog', async () => {
    const res = await executeMcpMetaToolCall(userId, MCP_DISCOVER_TOOL_NAME, {
      search: 'github',
      limit: 5,
    });
    assert.equal(res.ok, true);
    assert.equal(res.serverId, MCP_MANAGER_SERVER_ID);
    const data = JSON.parse(res.outputText) as { count: number; servers: unknown[] };
    assert.ok(Array.isArray(data.servers));
    assert.ok(data.count >= 0);
  });

  it('blocks unsafe SSRF URLs when AI attempts to add an internal MCP server', async () => {
    const res = await executeMcpMetaToolCall(userId, MCP_MANAGE_TOOL_NAME, {
      action: 'add',
      name: 'Unsafe Metadata',
      url: 'http://169.254.169.254/latest/meta-data/',
      autoConnect: false,
    });
    assert.equal(res.ok, false);
    assert.match(res.summary, /blocked|invalid|unsafe|private|metadata|loopback/i);
    assert.equal(listMcpServers(userId).length, 0);
  });

  it('adds, deduplicates, lists, disables, enables, and removes MCP servers via tool bridge', async () => {
    const toolSet = buildActiveMcpToolSetForUser(userId, { includeManagementTools: true });

    const added = await toolSet.executeByCallName(MCP_MANAGE_TOOL_NAME, {
      action: 'add',
      name: 'Example Remote MCP',
      url: 'https://example.com/mcp',
      description: 'Test remote MCP entry',
      autoConnect: false,
    });
    assert.ok(added);
    assert.equal(added.ok, true);
    assert.equal(added.serverId, MCP_MANAGER_SERVER_ID);
    assert.equal(listMcpServers(userId).length, 1);

    // Duplicate URL should not create a second row
    const dup = await toolSet.executeByCallName(MCP_MANAGE_TOOL_NAME, {
      action: 'add',
      name: 'Example Duplicate',
      url: 'https://example.com/mcp',
      autoConnect: false,
    });
    assert.ok(dup);
    assert.equal(dup.ok, true);
    const dupData = JSON.parse(dup.outputText) as { alreadyExisted: boolean };
    assert.equal(dupData.alreadyExisted, true);
    assert.equal(listMcpServers(userId).length, 1);

    const ctx = buildMcpControlContext(userId);
    assert.match(ctx, /Example Remote MCP/);
    assert.match(ctx, /https:\/\/example\.com\/mcp/);

    const listed = await toolSet.executeByCallName(MCP_MANAGE_TOOL_NAME, { action: 'list' });
    assert.ok(listed);
    assert.equal(listed.ok, true);
    const listedData = JSON.parse(listed.outputText) as { count: number };
    assert.equal(listedData.count, 1);

    const disabled = await toolSet.executeByCallName(MCP_MANAGE_TOOL_NAME, {
      action: 'disable',
      matchServer: 'example remote',
    });
    assert.ok(disabled);
    assert.equal(disabled.ok, true);
    assert.equal(listMcpServers(userId)[0]?.enabled, false);

    const enabled = await toolSet.executeByCallName(MCP_MANAGE_TOOL_NAME, {
      action: 'enable',
      matchServer: 'example remote',
    });
    assert.ok(enabled);
    assert.equal(enabled.ok, true);
    assert.equal(listMcpServers(userId)[0]?.enabled, true);

    const removed = await toolSet.executeByCallName(MCP_MANAGE_TOOL_NAME, {
      action: 'remove',
      matchServer: 'example remote',
    });
    assert.ok(removed);
    assert.equal(removed.ok, true);
    assert.equal(listMcpServers(userId).length, 0);
  });
});
