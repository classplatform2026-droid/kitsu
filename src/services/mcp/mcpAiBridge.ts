import { Type, type FunctionDeclaration, type Schema } from '@google/genai';
import { listMcpServers, listMcpTools } from '../../../database/mcpDb.ts';
import type { McpPendingConfirmation } from '../../types/kitsu.ts';
import { executeMcpTool, type ExecuteMcpToolResult } from './mcpClientEngine.ts';
import {
  MCP_META_FUNCTION_DECLARATIONS,
  NON_GEMINI_MCP_MANAGE_DIRECTIVE,
  executeMcpMetaToolCall,
  isMcpMetaToolName,
} from './mcpManagementTool.ts';

export interface ActiveMcpAiBinding {
  callName: string;
  serverId: string;
  serverName: string;
  toolName: string;
  description: string;
  declaration: FunctionDeclaration;
}

export interface ActiveMcpToolSet {
  bindings: ActiveMcpAiBinding[];
  declarations: FunctionDeclaration[];
  lookup: Map<string, ActiveMcpAiBinding>;
  nonGeminiDirective: string;
  executeByCallName: (
    callName: string,
    args: Record<string, unknown>,
    conversationId?: string | null
  ) => Promise<ExecuteMcpToolResult | null>;
}

function mapJsonTypeToGemini(rawType: unknown): Type {
  const t = Array.isArray(rawType) ? rawType.find((x) => x !== 'null') : rawType;
  switch (String(t || '').toLowerCase()) {
    case 'string':
      return Type.STRING;
    case 'number':
      return Type.NUMBER;
    case 'integer':
      return Type.INTEGER;
    case 'boolean':
      return Type.BOOLEAN;
    case 'array':
      return Type.ARRAY;
    case 'object':
      return Type.OBJECT;
    default:
      return Type.STRING;
  }
}

function sanitizeSchemaNode(node: unknown, depth = 0): Schema {
  if (!node || typeof node !== 'object' || depth > 5) {
    return { type: Type.STRING };
  }

  const obj = node as Record<string, unknown>;
  if (Array.isArray(obj.anyOf) && obj.anyOf.length > 0) {
    const nonNull = obj.anyOf.find(
      (b) => b && typeof b === 'object' && (b as Record<string, unknown>).type !== 'null'
    );
    return sanitizeSchemaNode(nonNull ?? obj.anyOf[0], depth + 1);
  }
  if (Array.isArray(obj.oneOf) && obj.oneOf.length > 0) {
    const nonNull = obj.oneOf.find(
      (b) => b && typeof b === 'object' && (b as Record<string, unknown>).type !== 'null'
    );
    return sanitizeSchemaNode(nonNull ?? obj.oneOf[0], depth + 1);
  }

  const geminiType = mapJsonTypeToGemini(obj.type || (obj.properties ? 'object' : 'string'));
  const schema: Schema = {
    type: geminiType,
  };

  if (typeof obj.description === 'string' && obj.description.trim()) {
    schema.description = obj.description.trim().slice(0, 300);
  }

  if (Array.isArray(obj.enum) && obj.enum.length > 0 && geminiType === Type.STRING) {
    schema.enum = obj.enum.filter((v): v is string => typeof v === 'string').slice(0, 25);
  }

  if (geminiType === Type.ARRAY) {
    schema.items = sanitizeSchemaNode(obj.items || { type: 'string' }, depth + 1);
  }

  if (geminiType === Type.OBJECT) {
    const rawProps =
      obj.properties && typeof obj.properties === 'object'
        ? (obj.properties as Record<string, unknown>)
        : {};
    const props: Record<string, Schema> = {};
    for (const [key, val] of Object.entries(rawProps).slice(0, 30)) {
      if (!key.trim()) continue;
      props[key] = sanitizeSchemaNode(val, depth + 1);
    }
    schema.properties = props;
    if (Array.isArray(obj.required)) {
      const validReq = obj.required.filter(
        (r): r is string => typeof r === 'string' && Object.prototype.hasOwnProperty.call(props, r)
      );
      if (validReq.length > 0) {
        schema.required = validReq;
      }
    }
  }

  return schema;
}

export function sanitizeMcpToolSchemaForGemini(rawSchemaInput: string | Record<string, unknown>): Schema | undefined {
  let parsed: Record<string, unknown> = {};
  if (typeof rawSchemaInput === 'string') {
    try {
      parsed = JSON.parse(rawSchemaInput || '{}') as Record<string, unknown>;
    } catch {
      return undefined;
    }
  } else if (rawSchemaInput && typeof rawSchemaInput === 'object') {
    parsed = rawSchemaInput;
  }

  const rawProps =
    parsed.properties && typeof parsed.properties === 'object'
      ? (parsed.properties as Record<string, unknown>)
      : {};
  if (Object.keys(rawProps).length === 0) {
    return undefined;
  }

  const sanitized = sanitizeSchemaNode({ ...parsed, type: 'object' }, 0);
  if (!sanitized.properties || Object.keys(sanitized.properties).length === 0) {
    return undefined;
  }
  return sanitized;
}

function makeUniqueCallName(serverId: string, toolName: string, usedNames: Set<string>): string {
  const shortSid = serverId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6) || 'srv';
  const cleanTool = toolName.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '') || 'tool';
  let candidate = `mcp_${shortSid}_${cleanTool}`.slice(0, 60);
  let suffix = 2;
  while (usedNames.has(candidate)) {
    const tail = `_${suffix++}`;
    candidate = `mcp_${shortSid}_${cleanTool}`.slice(0, 60 - tail.length) + tail;
  }
  usedNames.add(candidate);
  return candidate;
}

export function buildActiveMcpToolSetForUser(
  userId: string,
  options?: { includeManagementTools?: boolean }
): ActiveMcpToolSet {
  const includeManagementTools = Boolean(options?.includeManagementTools);
  const servers = listMcpServers(userId).filter((s) => s.enabled && s.status === 'connected');
  const connectedIds = new Set(servers.map((s) => s.id));
  const serverNameMap = new Map(servers.map((s) => [s.id, s.name]));

  const tools = listMcpTools(userId).filter(
    (t) => connectedIds.has(t.serverId) && t.enabled && t.permission !== 'deny'
  );

  const usedNames = new Set<string>();
  const bindings: ActiveMcpAiBinding[] = [];
  const lookup = new Map<string, ActiveMcpAiBinding>();

  // Respect Gemini tool count practical limits
  const maxExternalTools = includeManagementTools ? 62 : 64;
  for (const t of tools.slice(0, maxExternalTools)) {
    const serverName = serverNameMap.get(t.serverId) || t.serverName || 'MCP Server';
    const callName = makeUniqueCallName(t.serverId, t.toolName, usedNames);
    const parameters = sanitizeMcpToolSchemaForGemini(t.inputSchemaJson);
    const descBase = (t.description || t.title || t.toolName).trim();
    const desc = `[MCP: ${serverName} / ${t.toolName}] ${descBase}`.slice(0, 480);

    const declaration: FunctionDeclaration = parameters
      ? { name: callName, description: desc, parameters }
      : { name: callName, description: desc };

    const binding: ActiveMcpAiBinding = {
      callName,
      serverId: t.serverId,
      serverName,
      toolName: t.toolName,
      description: desc,
      declaration,
    };
    bindings.push(binding);
    lookup.set(callName, binding);
  }

  const declarations = includeManagementTools
    ? [...MCP_META_FUNCTION_DECLARATIONS, ...bindings.map((b) => b.declaration)]
    : bindings.map((b) => b.declaration);

  const externalDirective =
    bindings.length > 0
      ? [
          'CONNECTED MCP TOOLS (Call whenever the user asks to perform or inspect something covered by these external tools):',
          ...bindings.slice(0, 20).map((b) => `- ${b.callName}: ${b.description}`),
          'To call one of these tools, respond ONLY with: [[tool:<callName> {"arg":"value"}]]',
        ].join('\n')
      : '';

  const nonGeminiDirective = [
    includeManagementTools ? NON_GEMINI_MCP_MANAGE_DIRECTIVE : '',
    externalDirective,
  ]
    .filter(Boolean)
    .join('\n\n');

  const executeByCallName = async (
    callName: string,
    args: Record<string, unknown>,
    conversationId?: string | null
  ): Promise<ExecuteMcpToolResult | null> => {
    if (includeManagementTools && isMcpMetaToolName(callName)) {
      return executeMcpMetaToolCall(userId, callName, args);
    }
    const binding = lookup.get(callName);
    if (!binding) return null;
    return executeMcpTool(userId, {
      serverId: binding.serverId,
      toolName: binding.toolName,
      args,
      source: 'ai_agent',
      conversationId: conversationId ?? null,
    });
  };

  return {
    bindings,
    declarations,
    lookup,
    nonGeminiDirective,
    executeByCallName,
  };
}

export function collectPendingConfirmationFromMcpResult(
  res: ExecuteMcpToolResult | null
): McpPendingConfirmation | null {
  if (res && res.requiresConfirmation && res.confirmation) {
    return res.confirmation;
  }
  return null;
}
