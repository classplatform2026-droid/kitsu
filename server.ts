import 'dotenv/config';
import cookieParser from 'cookie-parser';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  DATA_DIR,
  DB_PATH,
  addLog,
  addMessage,
  clearAllMemories,
  clearCompletedTasksDb,
  clearConversationMessages,
  closeDb,
  createBackup,
  createConversation,
  createMemory,
  createStickyNoteDb,
  createTask,
  deleteConversation,
  deleteLastAssistantMessage,
  deleteMemory,
  deleteProvider,
  deleteStickyNoteDb,
  deleteTaskDb,
  getVaultItemById,
  updateVaultItemMeta,
  exportAllMemoryData,
  getActiveProviderRaw,
  getCharacterPreferences,
  getConversation,
  getDb,
  getLogs,
  getMemoryDiagnostics,
  getOrderedFailoverChain,
  getProviderRawById,
  getSettings,
  getTokenUsageSummary,
  inferMemoryLayerFromCategory,
  isMemoryScopeAllowed,
  listBackups,
  listConversations,
  listMemories,
  listMemoryEvents,
  listMemoryLinks,
  listMemoryPermissions,
  listMemorySummaries,
  listMemoryTopics,
  listMessages,
  listPcActions,
  listProviders,
  listStickyNotes,
  listTasks,
  recordMemoryAudit,
  recordPcAction,
  recordTokenUsage,
  renameConversation,
  reorderProviders,
  resolveSafeBackupPath,
  restoreFromBackupBuffer,
  restoreFromExistingBackup,
  setActiveProvider,
  setProviderFailoverEnabled,
  updateCharacterPreferences,
  updateMemory,
  updateMemoryPermission,
  updateProviderHealth,
  updateSettings,
  updateStickyNoteDb,
  updateTask,
  upsertProvider,
} from './database/db.ts';
import {
  buildFastStreamSystemPrompt,
  runAIChatStream,
  testProviderConnection,
} from './src/services/ai/providerAdapter.ts';
import { assistWithClipboardText } from './src/services/ai/clipboardAssistant.ts';
import { getSystemInfo, searchApprovedFolders } from './src/services/desktop/desktopBridgeServer.ts';
import { MemoryContextBuilder } from './src/services/memory/MemoryContextBuilder.ts';
import {
  runIncrementalConsolidation,
  scheduleConversationConsolidation,
} from './src/services/memory/memoryConsolidator.ts';
import {
  ingestAiSuggestedMemory,
  runLocalMemoryPipeline,
} from './src/services/memory/memoryPipeline.ts';
import { checkMemorySensitivity } from './src/services/memory/sensitiveFilter.ts';
import { listRunningApps, searchInstalledApps } from './src/services/pcControl/appController.ts';
import {
  getBridgeAdminInfo,
  pcBridgeMiddleware,
  updateBridgeConfig,
} from './src/services/pcControl/bridgeAuth.ts';
import {
  processBanglaPcCommand,
  tryProcessChatPcCommand,
} from './src/services/pcControl/bengaliIntentRouter.ts';
import {
  assistWithScreenVision,
  resolveSafeScreenshotPath,
} from './src/services/pcControl/screenController.ts';
import {
  buildProactiveCheckIn,
  getCachedCompanionContext,
} from './src/services/companion/companionContextService.ts';
import {
  buildPersonalityPromptContext,
  getKitsuSelfLore,
  getMoodStateSnapshot,
  recordCompanionInteraction,
  updateKitsuSelfLore,
} from './src/services/companion/personalityMemoryService.ts';
import { generateNextStoryRpgStep } from './src/services/games/storyRpgAiServer.ts';
import { fetchLiveNews, fetchLiveWeather } from './src/services/info/liveWeatherNewsService.ts';
import {
  isEmergencyStopped,
  resetEmergencyStop,
  triggerEmergencyStop,
} from './src/services/pcControl/securityEngine.ts';
import {
  inspectDroppedFilesForRecycleBin,
  recycleDroppedFilesSafely,
} from './src/services/pcControl/fileController.ts';
import {
  controlSystemVolume,
  getSystemSnapshot,
} from './src/services/pcControl/systemController.ts';
import {
  listRegisteredPcTools,
  resolvePendingPcConfirmation,
  runPcToolWithSecurity,
} from './src/services/pcControl/toolRegistry.ts';
import {
  getCustomVoiceEngineStatus,
  getOrLoadCustomTts,
  streamKitsuVoicePcm,
  synthesizeKitsuVoice,
  toFriendlyVoiceError,
  VoiceSynthesisError,
  warmUpCustomVoiceEngine,
} from './src/services/voice/kitsuVoiceServer.ts';
import {
  attachLiveVoiceWebSocket,
  transcribeSpeechAudio,
} from './src/services/voice/liveVoiceServer.ts';
import {
  attachPhoneMicWebSocket,
  registerPhoneMicRoutes,
} from './src/services/voice/phoneMicServer.ts';
import { mobileRemoteManager } from './src/services/mobileRemote/mobileRemoteServer.ts';
import {
  buildCurrentDateTimeContext,
  buildMemoryControlContext,
  buildQuickActionsPromptInstructions,
  buildQuickActionsStateContext,
  executeAiQuickActionsBatch,
  runAiGuidedQuickAction,
} from './src/services/quickActions/aiQuickActionBridge.ts';
import type { ClientTimeContext, ScreenAssistMode } from './src/types/kitsu.ts';
import {
  executeTaskWithKitsuAI,
  processDueScheduledTasks,
  setSchedulerClientTimeHint,
} from './src/services/tasks/taskScheduler.ts';
import {
  deleteVaultItemAndOptionalFile,
  getLastVaultScanStats,
  resolveSafeVaultImagePath,
  saveUploadedImageToVault,
  scanAndIndexVaultFolders,
  searchVaultItemsNatural,
  tagVaultItemWithGeminiVision,
} from './src/services/vault/screenshotVaultService.ts';
import { openSafePathInOS } from './src/services/pcControl/fileController.ts';
import { buildActiveMcpToolSetForUser } from './src/services/mcp/mcpAiBridge.ts';
import { shutdownAllMcpClients } from './src/services/mcp/mcpClientEngine.ts';
import { buildMcpControlContext } from './src/services/mcp/mcpManagementTool.ts';
import { registerThirdPartyOAuthRoutes } from './src/services/connect/thirdPartyOAuthRoutes.ts';
import { registerMcpRoutes } from './src/services/mcp/mcpRoutes.ts';
import { resolveOrCreateMcpUser } from './src/services/mcp/mcpUserSession.ts';
import {
  registerScheduleRoutes,
  startBackgroundScheduler,
} from './src/services/scheduler/scheduleRoutes.ts';
import { registerAgentRoutes } from './src/services/agent/agentRoutes.ts';
import { registerDocBrainRoutes } from './src/services/docBrain/docBrainRoutes.ts';
import { registerCursorRoutes } from './src/services/pcControl/cursorRoutes.ts';
import {
  closeMongo,
  initMongoConnection,
  isMongoConfigured,
  isMongoConnected,
  scheduleMongoSync,
} from './database/mongoDb.ts';
import { registerMongoRoutes } from './src/services/database/mongoRoutes.ts';

export interface StartedKitsuServer {
  httpServer: http.Server;
  port: number;
  close: () => Promise<void>;
}

function resolveDistDir(): string {
  const localDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd();
  const candidates = [
    process.env.KITSU_DIST_DIR,
    path.resolve(localDir, '..', 'dist'),
    path.resolve(process.cwd(), 'dist'),
  ].filter((v): v is string => Boolean(v && v.trim()));

  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'index.html'))) {
      return path.resolve(candidate);
    }
  }
  return path.resolve(candidates[0] || path.join(process.cwd(), 'dist'));
}

export async function startServer(options?: {
  embedded?: boolean;
  port?: number;
}): Promise<StartedKitsuServer> {
  // Initialize SQLite database and run versioned migrations on startup
  getDb();

  const app = express();
  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(express.json({ limit: '15mb' }));

  // Debounced background mirror push to MongoDB after successful local mutations
  const AUTO_SYNC_EXCLUDED_PREFIXES = [
    '/api/database/mongo',
    '/api/providers',
    '/api/health',
    '/api/tts',
    '/api/voice',
    '/api/backups',
    '/api/mcp/oauth',
    '/api/connect',
    '/api/phone-mic',
  ];
  app.use((req, res, next) => {
    const method = req.method.toUpperCase();
    if (
      (method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE') &&
      req.path.startsWith('/api/') &&
      !AUTO_SYNC_EXCLUDED_PREFIXES.some((prefix) => req.path.startsWith(prefix))
    ) {
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 400) {
          scheduleMongoSync(5000);
        }
      });
    }
    next();
  });

  // Health
  app.get('/api/health', (_req, res) => {
    const active = getActiveProviderRaw();
    res.json({
      ok: true,
      app: 'Kitsu Desktop Assistant',
      version: '1.0.0',
      dataDir: DATA_DIR,
      dbPath: DB_PATH,
      activeProvider: active?.config ?? null,
      databases: {
        sqlite: true,
        mongo: {
          configured: isMongoConfigured(),
          connected: isMongoConnected(),
        },
      },
    });
  });

  // Conversations
  app.get('/api/conversations', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    res.json({ conversations: listConversations(search) });
  });

  app.post('/api/conversations', (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
    const conversation = createConversation(title);
    res.status(201).json({ conversation });
  });

  app.patch('/api/conversations/:id', (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title : '';
    const updated = renameConversation(req.params.id, title);
    if (!updated) {
      res.status(404).json({ error: 'Conversation not found or invalid title.' });
      return;
    }
    res.json({ conversation: updated });
  });

  app.delete('/api/conversations/:id', (req, res) => {
    const deleted = deleteConversation(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/conversations/:id/clear', (req, res) => {
    const conv = getConversation(req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    clearConversationMessages(req.params.id);
    res.json({ ok: true });
  });

  app.get('/api/conversations/:id/messages', (req, res) => {
    const conv = getConversation(req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ conversation: conv, messages: listMessages(req.params.id) });
  });

  // Chat streaming (SSE)
  async function handleStreamingChat(
    req: express.Request,
    res: express.Response,
    opts: { isRegenerate: boolean }
  ): Promise<void> {
    const conversationId = typeof req.body?.conversationId === 'string' ? req.body.conversationId : '';
    const rawUserMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

    if (!conversationId) {
      res.status(400).json({ error: 'conversationId is required.' });
      return;
    }

    const conv = getConversation(conversationId);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const settings = getSettings();
    const failoverChain = getOrderedFailoverChain(settings.auto_failover);
    const pcEnabled = settings.pc_control?.enabled !== false;
    const mcpUser = resolveOrCreateMcpUser(req, res);
    const activeMcpToolSet = buildActiveMcpToolSetForUser(mcpUser.id, {
      includeManagementTools: true,
    });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    try {
      let effectiveUserMessage = rawUserMessage;
      let savedUserMessageId = '';
      if (opts.isRegenerate) {
        deleteLastAssistantMessage(conversationId);
        const existingMsgs = listMessages(conversationId);
        const lastUser = [...existingMsgs].reverse().find((m) => m.role === 'user');
        if (!lastUser) {
          sendEvent('error', { error: 'No user message found to regenerate from.' });
          res.end();
          return;
        }
        effectiveUserMessage = lastUser.content;
        savedUserMessageId = lastUser.id;
      } else {
        if (!effectiveUserMessage) {
          sendEvent('error', { error: 'Message cannot be empty.' });
          res.end();
          return;
        }
        const savedUser = addMessage({
          conversationId,
          role: 'user',
          content: effectiveUserMessage,
          emotion: 'neutral',
        });
        savedUserMessageId = savedUser.id;
        // Auto-title conversation on first user message
        const allMsgs = listMessages(conversationId);
        if (allMsgs.filter((m) => m.role === 'user').length === 1 && conv.title === 'New Conversation') {
          renameConversation(conversationId, effectiveUserMessage.slice(0, 48));
        }
        sendEvent('user_message', { message: savedUser });
      }

      if (pcEnabled) {
        const recentHistory = listMessages(conversationId)
          .slice(0, opts.isRegenerate ? undefined : -1)
          .slice(-8)
          .map((m) => ({
            role: m.role,
            content: m.content,
            intent: m.intent,
          }));
        const pcResult = await tryProcessChatPcCommand(effectiveUserMessage, recentHistory);
        if (pcResult) {
          let replyText = pcResult.bengaliResponse;
          const filename =
            pcResult.data && typeof pcResult.data.filename === 'string' ? pcResult.data.filename : '';
          if (pcResult.ok && pcResult.toolName === 'TAKE_SCREENSHOT' && filename) {
            replyText = `${pcResult.bengaliResponse} (${filename})`;
          }

          sendEvent('emotion', { emotion: pcResult.emotion });
          sendEvent('delta', { text: replyText });

          const savedAssistant = addMessage({
            conversationId,
            role: 'assistant',
            content: replyText,
            emotion: pcResult.emotion,
            intent: `pc:${pcResult.intent}`,
            taskStatus: pcResult.status,
            model: 'kitsu-pc-control',
          });

          sendEvent('done', {
            message: savedAssistant,
            emotion: pcResult.emotion,
            intent: `pc:${pcResult.intent}`,
            task_status: pcResult.status,
            suggested_memory: null,
            provider_name: 'Kitsu PC Control',
            failover_used: false,
            pc_action: pcResult,
          });
          res.end();
          return;
        }
      }

      if (failoverChain.length === 0) {
        sendEvent('error', { error: 'No active AI provider configured.' });
        res.end();
        return;
      }

      const allHistory = listMessages(conversationId);
      const historyWithoutCurrent = allHistory.slice(0, -1);

      const builtMemory = MemoryContextBuilder.build({
        query: effectiveUserMessage,
        conversationId,
        memoryEnabled: settings.memory_enabled,
        defaultBudgetTokens: settings.memory_context_budget,
      });

      if (builtMemory.selectedMemories.length > 0) {
        sendEvent('memories_used', { memories: builtMemory.selectedMemories });
      }

      sendEvent('emotion', { emotion: 'thinking' });

      const voiceMode = Boolean(req.body?.voiceMode);
      const clientTime =
        req.body?.clientTime && typeof req.body.clientTime === 'object'
          ? (req.body.clientTime as Partial<ClientTimeContext>)
          : null;
      if (clientTime) {
        setSchedulerClientTimeHint(clientTime);
      }
      const dateTimeContext = buildCurrentDateTimeContext(clientTime);
      const quickActionsState = buildQuickActionsStateContext(clientTime);
      const memoryControlContext = buildMemoryControlContext();
      const quickActionsGuide = buildQuickActionsPromptInstructions();

      let latestMoodState: import('./src/types/kitsu.ts').KitsuMoodState | null = null;
      if (!opts.isRegenerate && effectiveUserMessage) {
        try {
          const moodOutcome = recordCompanionInteraction({
            type: 'chat',
            text: effectiveUserMessage,
          });
          latestMoodState = moodOutcome.moodState;
          sendEvent('mood_update', { moodState: moodOutcome.moodState });
          if (moodOutcome.moodState.isAngry || moodOutcome.moodState.isSulky) {
            sendEvent('emotion', { emotion: moodOutcome.moodState.recommendedEmotion });
          }
        } catch {
          // non-fatal mood interaction update
        }
      }

      const desktopContext = await getCachedCompanionContext(false).catch(() => null);
      const personalityContext = buildPersonalityPromptContext({ desktopContext });

      const pcCapabilityGuide = pcEnabled
        ? [
            'KITSU PC & MEDIA CAPABILITIES (HONESTY RULE):',
            '- You HAVE built-in safe Windows/PC Control tools: `LIST_MEDIA_FILES` (recursively lists audio & video files in Downloads, Videos, Music, Desktop, Documents, and user-approved folders), `SEARCH_FILES`, `OPEN_WEBSITE`, `OPEN_APPLICATION`, `PLAY_MEDIA` (plays local audio/video OR opens YouTube directly at the resolved video watch URL with auto-play), `DOWNLOAD_MEDIA` (which downloads YouTube/video/audio into the user Downloads folder using yt-dlp after user confirmation), and `SMART_CONTEXT_TYPE` (composes formal Bengali/English emails, leave applications, or chat replies and types them directly into the active desktop app after user preview confirmation).',
            '- NEVER falsely claim "আমি ফোল্ডারের ভেতরের ফাইল দেখতে পারি না" or "আমি শুধু ব্রাউজারের ভার্চুয়াল কম্প্যানিয়ন, পিসি বা yt-dlp চালাতে পারি না".',
            '- If a user asks about files on their PC or downloading via yt-dlp and the message fell through to you, tell them clearly how to trigger it directly (e.g., paste the exact YouTube URL with "download https://..." or ask "download folder e ki ki video ase") or note if Local PC Bridge / yt-dlp needs to be running/installed on their Windows PC.',
          ].join('\n')
        : '';

      const mcpControlContext = buildMcpControlContext(mcpUser.id);
      const unifiedToolGuide = [
        'UNIFIED TOOL & MCP CONTROL:',
        '- You can run ANY Kitsu tool directly when asked: Quick Actions (tasks, notes, timers, stopwatch, schedules, app navigation/settings), Autonomous Memory (add/edit/delete/toggle/list), Live Weather & News, PC Control (when enabled), and ALL connected MCP tools.',
        '- You can also search/discover MCP servers from the official MCP Registry with `kitsuMcpDiscover`, and list/add/connect/disconnect/test/enable/disable/remove MCP servers with `kitsuMcpManage`. When the user asks to find or add an MCP (e.g. "GitHub MCP khuje add koro"), call `kitsuMcpDiscover` and/or `kitsuMcpManage` right away and report clearly if OAuth/API token sign-in is still needed in MCP Hub.',
      ].join('\n');

      const baseSystemPrompt = [
        settings.system_prompt,
        personalityContext,
        dateTimeContext,
        quickActionsState,
        memoryControlContext,
        mcpControlContext,
        quickActionsGuide,
        unifiedToolGuide,
        pcCapabilityGuide,
        voiceMode
          ? 'LIVE VOICE REPLY MODE: Answer conversationally in warm, natural Bangladeshi Bengali (or English if the user spoke English) in 1-3 concise spoken sentences without Markdown formatting, code blocks, or bullet symbols.'
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const systemPrompt = buildFastStreamSystemPrompt(
        baseSystemPrompt,
        builtMemory.selectedMemories,
        settings.memory_enabled && settings.auto_suggest_memory,
        builtMemory.contextText
      );

      let result: Awaited<ReturnType<typeof runAIChatStream>> | null = null;
      let winningProvider = failoverChain[0];
      let failoverUsed = false;
      const failureSummaries: string[] = [];

      for (let idx = 0; idx < failoverChain.length; idx++) {
        if (controller.signal.aborted) {
          throw new Error('Request aborted by user');
        }
        const candidate = failoverChain[idx];
        const startedAt = Date.now();
        let lastSentText = '';
        let emittedDeltaForCandidate = false;

        try {
          if (idx > 0) {
            failoverUsed = true;
            sendEvent('provider_failover', {
              fromProvider: failoverChain[idx - 1].config.name,
              toProvider: candidate.config.name,
              model: candidate.config.model,
              reason: failureSummaries[failureSummaries.length - 1] || 'Primary provider failed',
            });
          }

          result = await runAIChatStream({
            provider: candidate.config,
            apiKey: candidate.decryptedApiKey,
            systemPrompt,
            history: historyWithoutCurrent,
            userMessage: effectiveUserMessage,
            allowModelFallback: idx === failoverChain.length - 1,
            enableLiveInfoTools: true,
            mcpTools:
              activeMcpToolSet.declarations.length > 0
                ? {
                    declarations: activeMcpToolSet.declarations,
                    nonGeminiDirective: activeMcpToolSet.nonGeminiDirective,
                    executeCall: (callName, args) =>
                      activeMcpToolSet.executeByCallName(callName, args, conversationId),
                  }
                : undefined,
            callbacks: {
              signal: controller.signal,
              onEmotion: (em) => {
                sendEvent('emotion', { emotion: em });
              },
              onLiveToolStatus: (statusText) => {
                sendEvent('live_tool_status', { statusText });
              },
              onLiveInfo: (info) => {
                sendEvent('live_info', { info });
              },
              onMcpToolEvent: (event) => {
                sendEvent('mcp_tool_event', { event });
              },
              onMcpConfirmation: (confirmation) => {
                sendEvent('mcp_confirmation', { confirmation });
              },
              onDelta: (visibleTextSoFar) => {
                if (visibleTextSoFar !== lastSentText) {
                  lastSentText = visibleTextSoFar;
                  emittedDeltaForCandidate = true;
                  sendEvent('delta', { text: visibleTextSoFar });
                }
              },
            },
          });

          winningProvider = candidate;
          updateProviderHealth(candidate.config.id, 'ok', Date.now() - startedAt, '');
          if (failoverUsed) {
            setActiveProvider(candidate.config.id);
            addLog('info', 'ai', `Auto-switched active Gemini key to ${candidate.config.name}`);
          }
          break;
        } catch (candidateErr) {
          if (controller.signal.aborted) {
            throw candidateErr;
          }
          const reason = candidateErr instanceof Error ? candidateErr.message : 'AI request failed.';
          updateProviderHealth(candidate.config.id, 'error', Date.now() - startedAt, reason);
          failureSummaries.push(`${candidate.config.name}: ${reason}`);

          const hasNext = idx + 1 < failoverChain.length;
          if (!emittedDeltaForCandidate && hasNext) {
            addLog(
              'warn',
              'ai',
              `Provider ${candidate.config.name} failed (${reason}). Auto-switching to ${failoverChain[idx + 1].config.name}.`
            );
            continue;
          }
          if (hasNext && emittedDeltaForCandidate) {
            throw candidateErr;
          }
        }
      }

      if (!result) {
        const combined =
          failureSummaries.length === 1
            ? failureSummaries[0]
            : `All ${failoverChain.length} configured API providers failed — ${failureSummaries.join(' | ')}`;
        throw new Error(combined);
      }

      const executedQuickActions = await executeAiQuickActionsBatch(
        result.structured.suggested_actions,
        result.structured.reply,
        result.structured.emotion,
        {
          userId: mcpUser.id,
          conversationId,
          clientTime,
        }
      );
      const aiManagedMemory = executedQuickActions.some((qa) =>
        qa.kind === 'memory_add' ||
        qa.kind === 'memory_update' ||
        qa.kind === 'memory_delete' ||
        qa.kind === 'memory_toggle'
      );
      const primaryQuickAction = executedQuickActions[0] ?? undefined;
      const finalIntent = primaryQuickAction
        ? `quick:${primaryQuickAction.kind}`
        : result.structured.intent;

      const usedModel = result.model || winningProvider.config.model;
      const savedAssistant = addMessage({
        conversationId,
        role: 'assistant',
        content: result.structured.reply,
        emotion: result.structured.emotion,
        intent: finalIntent,
        taskStatus: result.structured.task_status,
        providerId: winningProvider.config.id,
        model: usedModel,
        tokensInput: result.promptTokens,
        tokensOutput: result.completionTokens,
      });

      let memorySaved = aiManagedMemory;
      if (!opts.isRegenerate && savedUserMessageId) {
        try {
          const memOutcome = runLocalMemoryPipeline({
            conversationId,
            userMessageId: savedUserMessageId,
            userMessage: effectiveUserMessage,
            assistantEmotion: result.structured.emotion,
            assistantIntent: result.structured.intent,
            assistantTaskStatus: result.structured.task_status,
            memoryEnabled: settings.memory_enabled,
            autoSaveSuggested: settings.memory_enabled && settings.auto_suggest_memory,
            assistantSuggestedMemory: aiManagedMemory
              ? null
              : (result.structured.suggested_memory ?? null),
          });
          memorySaved = memorySaved || memOutcome.savedCount > 0;
        } catch {
          // non-fatal local extraction failure
        }
      }

      sendEvent('done', {
        message: savedAssistant,
        emotion: result.structured.emotion,
        intent: finalIntent,
        task_status: result.structured.task_status,
        suggested_memory:
          settings.memory_enabled && settings.auto_suggest_memory
            ? null
            : (result.structured.suggested_memory ?? null),
        memory_saved: memorySaved,
        provider_name: winningProvider.config.name,
        failover_used: failoverUsed,
        quick_action: primaryQuickAction,
        quick_actions: executedQuickActions.length > 0 ? executedQuickActions : undefined,
        live_infos: result.liveInfos && result.liveInfos.length > 0 ? result.liveInfos : undefined,
        mcp_tool_events:
          result.mcpToolEvents && result.mcpToolEvents.length > 0 ? result.mcpToolEvents : undefined,
        mcp_confirmations:
          result.mcpConfirmations && result.mcpConfirmations.length > 0
            ? result.mcpConfirmations
            : undefined,
        mood_state: latestMoodState ?? undefined,
      });
      res.end();

      // Defer non-critical usage recording & incremental consolidation off the response critical path
      setImmediate(() => {
        try {
          if (result.promptTokens > 0 || result.completionTokens > 0) {
            recordTokenUsage({
              providerId: winningProvider.config.id,
              model: usedModel,
              conversationId,
              promptTokens: result.promptTokens,
              completionTokens: result.completionTokens,
            });
          }
          if (!opts.isRegenerate && savedUserMessageId) {
            scheduleConversationConsolidation(conversationId);
          }
        } catch {
          // non-fatal background bookkeeping
        }
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'AI request failed.';
      if (!controller.signal.aborted) {
        addLog('error', 'ai', errorMessage);
        sendEvent('error', { error: errorMessage });
      }
      res.end();
    }
  }

  app.post('/api/chat/stream', (req, res) => {
    void handleStreamingChat(req, res, { isRegenerate: false });
  });

  app.post('/api/chat/regenerate', (req, res) => {
    void handleStreamingChat(req, res, { isRegenerate: true });
  });

  // Memories & Human-Like Memory Controls
  app.get('/api/memories', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const memoryType = typeof req.query.memory_type === 'string' ? req.query.memory_type : undefined;
    res.json({ memories: listMemories(search, category, memoryType) });
  });

  const VALID_MEMORY_CATEGORIES = new Set([
    'user_preferences',
    'important_instructions',
    'ongoing_projects',
    'conversation_facts',
    'user_approved',
  ]);
  const VALID_MEMORY_LAYERS = new Set(['working', 'episodic', 'personal', 'emotional', 'long_term']);

  app.post('/api/memories', (req, res) => {
    const {
      category,
      memory_type,
      title,
      content,
      tags,
      importance,
      topic,
      emotional_valence,
      is_enabled,
      source_conversation_id,
      merge_slot,
    } = req.body || {};

    if (typeof title !== 'string' || !title.trim() || typeof content !== 'string' || !content.trim()) {
      res.status(400).json({ error: 'Memory title and content are required.' });
      return;
    }

    const resolvedCategory =
      typeof category === 'string' && category.trim() ? category.trim() : 'user_approved';
    if (!VALID_MEMORY_CATEGORIES.has(resolvedCategory)) {
      res.status(400).json({ error: 'Invalid memory category.' });
      return;
    }
    const rawMemoryType =
      typeof memory_type === 'string' && memory_type.trim() ? memory_type.trim() : undefined;
    if (
      memory_type !== undefined &&
      memory_type !== null &&
      !(typeof memory_type === 'string' && memory_type.trim() === '') &&
      (!rawMemoryType || !VALID_MEMORY_LAYERS.has(rawMemoryType))
    ) {
      res.status(400).json({ error: 'Invalid memory layer.' });
      return;
    }

    const sensitivity = checkMemorySensitivity(`${title} ${content}`);
    if (sensitivity.hasSecret) {
      recordMemoryAudit({
        operation: 'privacy_block',
        details: { reason: sensitivity.secretReason, stage: 'manual_create' },
      });
      res.status(400).json({
        error: `Blocked: ${sensitivity.secretReason}. Secrets, passwords, and API keys cannot be stored in memory.`,
      });
      return;
    }

    const resolvedLayer =
      rawMemoryType ??
      inferMemoryLayerFromCategory(resolvedCategory as Parameters<typeof createMemory>[0]['category']);
    const scopePerm = isMemoryScopeAllowed(resolvedLayer);
    if (!scopePerm.allowed) {
      res.status(403).json({
        error: `Memory layer "${resolvedLayer}" is currently disabled in Privacy Controls.`,
      });
      return;
    }

    let isSensitive = false;
    let consentStatus: 'approved' | 'pending' = 'approved';
    if (sensitivity.hasSensitivePii) {
      const piiPerm = isMemoryScopeAllowed('sensitive_pii');
      if (!piiPerm.allowed && !piiPerm.requiresConfirmation) {
        recordMemoryAudit({
          operation: 'privacy_block',
          details: { reason: sensitivity.piiReason, stage: 'manual_create' },
        });
        res.status(403).json({
          error: `Blocked: ${sensitivity.piiReason}. Sensitive PII storage is disabled in Privacy Controls.`,
        });
        return;
      }
      isSensitive = true;
      if (piiPerm.requiresConfirmation || !piiPerm.allowed) {
        consentStatus = 'pending';
      }
    }

    try {
      if (merge_slot === true && !isSensitive) {
        const merged = ingestAiSuggestedMemory({
          suggested: {
            title: title.trim(),
            category: resolvedCategory as Parameters<typeof createMemory>[0]['category'],
            content: content.trim(),
          },
          conversationId: typeof source_conversation_id === 'string' ? source_conversation_id : '',
        });
        if (merged.saved && merged.item) {
          res.status(201).json({ memory: merged.item });
          return;
        }
      }

      const parsedImportance =
        typeof importance === 'number'
          ? importance
          : typeof importance === 'string' && importance.trim()
            ? Number(importance)
            : undefined;

      const memory = createMemory({
        category: resolvedCategory as Parameters<typeof createMemory>[0]['category'],
        memory_type: resolvedLayer as Parameters<typeof createMemory>[0]['memory_type'],
        title,
        content,
        tags: typeof tags === 'string' ? tags : '',
        importance:
          typeof parsedImportance === 'number' && Number.isFinite(parsedImportance)
            ? parsedImportance
            : undefined,
        topic: typeof topic === 'string' ? topic : undefined,
        emotional_valence: typeof emotional_valence === 'string' ? emotional_valence : undefined,
        is_sensitive: isSensitive,
        consent_status: consentStatus,
        isEnabled: is_enabled !== 0 && is_enabled !== false,
        sourceConversationId:
          typeof source_conversation_id === 'string' && source_conversation_id.trim()
            ? source_conversation_id.trim()
            : null,
      });
      res.status(201).json({ memory });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to create memory.',
      });
    }
  });

  app.get('/api/memories/diagnostics', (_req, res) => {
    res.json({ diagnostics: getMemoryDiagnostics() });
  });

  app.get('/api/memories/layers', (_req, res) => {
    res.json({
      links: listMemoryLinks(80),
      events: listMemoryEvents(50),
      summaries: listMemorySummaries(),
      topics: listMemoryTopics(),
      permissions: listMemoryPermissions(),
    });
  });

  app.get('/api/memories/export', (_req, res) => {
    res.json(exportAllMemoryData());
  });

  app.patch('/api/memories/permissions/:scope', (req, res) => {
    const updated = updateMemoryPermission(req.params.scope, {
      allowed: typeof req.body?.allowed === 'boolean' ? req.body.allowed : undefined,
      requires_confirmation:
        typeof req.body?.requires_confirmation === 'boolean' ? req.body.requires_confirmation : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'Permission scope not found.' });
      return;
    }
    res.json({ permission: updated });
  });

  app.post('/api/memories/consolidate', async (req, res) => {
    try {
      const result = await runIncrementalConsolidation({
        runAiBatch: Boolean(req.body?.runAiBatch),
        conversationId: typeof req.body?.conversationId === 'string' ? req.body.conversationId : undefined,
      });
      res.json({ result });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Consolidation failed.' });
    }
  });

  app.post('/api/memories/test-retrieval', (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query : '';
    const conversationId =
      typeof req.body?.conversationId === 'string' ? req.body.conversationId : undefined;
    const budget =
      typeof req.body?.budgetTokens === 'number' && Number.isFinite(req.body.budgetTokens)
        ? req.body.budgetTokens
        : getSettings().memory_context_budget;
    const settings = getSettings();
    const built = MemoryContextBuilder.build({
      query,
      conversationId,
      memoryEnabled: settings.memory_enabled,
      defaultBudgetTokens: budget,
      skipAudit: true,
    });
    res.json({ built });
  });

  app.post('/api/memories/resolve-conflict', (req, res) => {
    const linkId = typeof req.body?.linkId === 'string' ? req.body.linkId : '';
    const action = typeof req.body?.action === 'string' ? req.body.action : '';
    if (!linkId || !['keep_new', 'keep_old', 'dismiss'].includes(action)) {
      res.status(400).json({ error: 'Valid linkId and action are required.' });
      return;
    }
    const db = getDb();
    const link = db
      .prepare('SELECT id, source_memory_id, target_memory_id, relation_type FROM memory_links WHERE id = ?')
      .get(linkId) as
      | { id: string; source_memory_id: string; target_memory_id: string; relation_type: string }
      | undefined;
    if (!link) {
      res.status(404).json({ error: 'Conflict link not found.' });
      return;
    }

    if (action === 'keep_new') {
      updateMemory(link.source_memory_id, { consent_status: 'approved', is_archived: 0 });
      updateMemory(link.target_memory_id, { is_archived: 1 });
      db.prepare('DELETE FROM memories_fts WHERE memory_id = ?').run(link.target_memory_id);
      db.prepare("UPDATE memory_links SET relation_type = 'updates' WHERE id = ?").run(link.id);
    } else if (action === 'keep_old') {
      updateMemory(link.source_memory_id, { is_archived: 1 });
      db.prepare('DELETE FROM memories_fts WHERE memory_id = ?').run(link.source_memory_id);
      db.prepare('DELETE FROM memory_links WHERE id = ?').run(link.id);
    } else {
      updateMemory(link.source_memory_id, { consent_status: 'approved' });
      db.prepare('DELETE FROM memory_links WHERE id = ?').run(link.id);
    }

    recordMemoryAudit({
      operation: 'conflict_resolved',
      details: { linkId, action },
    });
    res.json({ ok: true });
  });

  app.delete('/api/memories', (_req, res) => {
    const deletedCount = clearAllMemories();
    res.json({ ok: true, deletedCount });
  });

  app.patch('/api/memories/:id', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const db = getDb();
    const existing = db
      .prepare('SELECT id, title, content FROM memories WHERE id = ?')
      .get(req.params.id) as { id: string; title: string; content: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }

    if (body.title !== undefined && (typeof body.title !== 'string' || !body.title.trim())) {
      res.status(400).json({ error: 'Memory title cannot be empty.' });
      return;
    }
    if (body.content !== undefined && (typeof body.content !== 'string' || !body.content.trim())) {
      res.status(400).json({ error: 'Memory content cannot be empty.' });
      return;
    }
    if (body.category !== undefined && (typeof body.category !== 'string' || !VALID_MEMORY_CATEGORIES.has(body.category))) {
      res.status(400).json({ error: 'Invalid memory category.' });
      return;
    }
    if (body.memory_type !== undefined && (typeof body.memory_type !== 'string' || !VALID_MEMORY_LAYERS.has(body.memory_type))) {
      res.status(400).json({ error: 'Invalid memory layer.' });
      return;
    }
    if (
      body.consent_status !== undefined &&
      body.consent_status !== 'approved' &&
      body.consent_status !== 'pending' &&
      body.consent_status !== 'denied'
    ) {
      res.status(400).json({ error: 'Invalid consent status.' });
      return;
    }

    const nextTitle = typeof body.title === 'string' ? body.title : existing.title;
    const nextContent = typeof body.content === 'string' ? body.content : existing.content;
    const check = checkMemorySensitivity(`${nextTitle} ${nextContent}`);
    if (check.hasSecret) {
      res.status(400).json({
        error: `Blocked: ${check.secretReason}. Secrets, passwords, and API keys cannot be stored in memory.`,
      });
      return;
    }

    const safeUpdates: Parameters<typeof updateMemory>[1] = {};
    if (typeof body.category === 'string') safeUpdates.category = body.category as Parameters<typeof createMemory>[0]['category'];
    if (typeof body.memory_type === 'string') safeUpdates.memory_type = body.memory_type as Parameters<typeof createMemory>[0]['memory_type'];
    if (typeof body.title === 'string') safeUpdates.title = body.title;
    if (typeof body.content === 'string') safeUpdates.content = body.content;
    if (typeof body.tags === 'string') safeUpdates.tags = body.tags;
    if (typeof body.importance === 'number' && Number.isFinite(body.importance)) safeUpdates.importance = body.importance;
    if (typeof body.confidence === 'number' && Number.isFinite(body.confidence)) safeUpdates.confidence = body.confidence;
    if (typeof body.topic === 'string') safeUpdates.topic = body.topic;
    if (typeof body.emotional_valence === 'string') safeUpdates.emotional_valence = body.emotional_valence;
    if (typeof body.consent_status === 'string') safeUpdates.consent_status = body.consent_status as 'approved' | 'pending' | 'denied';
    if (typeof body.is_archived === 'number') safeUpdates.is_archived = body.is_archived ? 1 : 0;
    if (typeof body.is_enabled === 'number') safeUpdates.is_enabled = body.is_enabled ? 1 : 0;
    else if (typeof body.is_enabled === 'boolean') safeUpdates.is_enabled = body.is_enabled ? 1 : 0;

    try {
      const updated = updateMemory(req.params.id, safeUpdates);
      if (!updated) {
        res.status(404).json({ error: 'Memory not found.' });
        return;
      }
      res.json({ memory: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to update memory.',
      });
    }
  });

  app.delete('/api/memories/:id', (req, res) => {
    const ok = deleteMemory(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // AI Providers
  app.get('/api/providers', (_req, res) => {
    res.json({ providers: listProviders() });
  });

  app.post('/api/providers', (req, res) => {
    const { id, name, api_key, is_active, priority, failover_enabled } = req.body || {};
    const cleanKey = typeof api_key === 'string' ? api_key.trim() : '';
    if (!id && !cleanKey) {
      res.status(400).json({ error: 'Gemini API key is required.' });
      return;
    }
    const provider = upsertProvider({
      id: typeof id === 'string' ? id : undefined,
      name: typeof name === 'string' && name.trim() ? name.trim() : undefined,
      type: 'gemini',
      base_url: '',
      api_key: cleanKey || undefined,
      model: 'auto',
      temperature: 0.7,
      max_tokens: 2048,
      is_active: typeof is_active === 'boolean' ? is_active : undefined,
      priority: typeof priority === 'number' ? priority : undefined,
      failover_enabled: typeof failover_enabled === 'boolean' ? failover_enabled : undefined,
    });
    res.json({ provider });
  });

  app.post('/api/providers/reorder', (req, res) => {
    const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds : null;
    if (!orderedIds || orderedIds.length === 0) {
      res.status(400).json({ error: 'orderedIds array is required.' });
      return;
    }
    const providers = reorderProviders(orderedIds);
    res.json({ providers });
  });

  app.patch('/api/providers/:id/failover', (req, res) => {
    const enabled = Boolean(req.body?.failover_enabled);
    const provider = setProviderFailoverEnabled(req.params.id, enabled);
    if (!provider) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    res.json({ provider });
  });

  app.post('/api/providers/:id/activate', (req, res) => {
    const provider = setActiveProvider(req.params.id);
    if (!provider) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    addLog('info', 'ai', `Switched active AI provider to ${provider.name} (${provider.model})`);
    res.json({ provider });
  });

  app.post('/api/providers/:id/test', async (req, res) => {
    const raw = getProviderRawById(req.params.id);
    if (!raw) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    const result = await testProviderConnection(raw.config, raw.decryptedApiKey);
    updateProviderHealth(
      raw.config.id,
      result.ok ? 'ok' : 'error',
      result.latencyMs,
      result.ok ? '' : result.message
    );
    res.json(result);
  });

  app.delete('/api/providers/:id', (req, res) => {
    const ok = deleteProvider(req.params.id);
    if (!ok) {
      res.status(400).json({ error: 'Cannot delete built-in or missing provider.' });
      return;
    }
    res.json({ ok: true });
  });

  // Token Usage
  app.get('/api/usage', (_req, res) => {
    res.json({ usage: getTokenUsageSummary() });
  });

  // Character Preferences
  app.get('/api/character', (_req, res) => {
    res.json({ preferences: getCharacterPreferences() });
  });

  app.patch('/api/character', (req, res) => {
    const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const sanitized: Record<string, number | string> = {};
    const toggleKeys = [
      'idle_breathing',
      'gentle_floating',
      'blinking',
      'tail_wagging',
      'ear_movement',
      'head_tilting',
      'floating_enabled',
      'window_sitting_enabled',
      'cursor_play_enabled',
      'audio_vibe_sync_enabled',
    ] as const;

    for (const k of toggleKeys) {
      if (typeof raw[k] === 'number' && Number.isFinite(raw[k])) {
        sanitized[k] = raw[k] ? 1 : 0;
      } else if (typeof raw[k] === 'boolean') {
        sanitized[k] = raw[k] ? 1 : 0;
      }
    }
    if (typeof raw.character_size === 'number' && Number.isFinite(raw.character_size)) {
      sanitized.character_size = Math.max(0.5, Math.min(2.0, raw.character_size));
    }
    if (typeof raw.floating_size === 'number' && Number.isFinite(raw.floating_size)) {
      sanitized.floating_size = Math.max(80, Math.min(340, Math.round(raw.floating_size)));
    }
    if (typeof raw.animation_speed === 'number' && Number.isFinite(raw.animation_speed)) {
      sanitized.animation_speed = Math.max(0.3, Math.min(3.0, raw.animation_speed));
    }
    if (typeof raw.floating_x === 'number' && Number.isFinite(raw.floating_x)) {
      sanitized.floating_x = Math.max(-4000, Math.min(8000, Math.round(raw.floating_x)));
    }
    if (typeof raw.floating_y === 'number' && Number.isFinite(raw.floating_y)) {
      sanitized.floating_y = Math.max(-4000, Math.min(8000, Math.round(raw.floating_y)));
    }
    if (typeof raw.beat_sensitivity === 'number' && Number.isFinite(raw.beat_sensitivity)) {
      sanitized.beat_sensitivity = Math.max(0.4, Math.min(1.8, Math.round(raw.beat_sensitivity * 100) / 100));
    }
    if (
      typeof raw.beat_style === 'string' &&
      ['auto', 'lofi', 'edm', 'acoustic', 'cinema', 'match'].includes(raw.beat_style)
    ) {
      sanitized.beat_style = raw.beat_style;
    }
    if (
      typeof raw.fur_variant === 'string' &&
      ['classic_fox', 'arctic_fox', 'sakura_fox', 'midnight_kitsune'].includes(raw.fur_variant)
    ) {
      sanitized.fur_variant = raw.fur_variant;
    }
    if (
      typeof raw.accessory === 'string' &&
      ['none', 'round_glasses', 'coding_visor', 'sakura_clip', 'cozy_beret'].includes(raw.accessory)
    ) {
      sanitized.accessory = raw.accessory;
    }

    const preferences = updateCharacterPreferences(sanitized);
    res.json({ preferences });
  });

  // Settings
  app.get('/api/settings', (_req, res) => {
    res.json({ settings: getSettings() });
  });

  app.patch('/api/settings', (req, res) => {
    const settings = updateSettings(req.body || {});
    res.json({ settings });
  });

  // Logs
  app.get('/api/logs', (req, res) => {
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
    res.json({ logs: getLogs(Number.isFinite(limit) ? limit : 50) });
  });

  // Quick Actions: Tasks, Scheduled AI Tasks, Sticky Notes & Voice/Chat Router
  app.get('/api/tasks', (_req, res) => {
    res.json({ tasks: listTasks() });
  });

  app.post('/api/tasks', (req, res) => {
    const { id, title, note, due_at, priority, done, ai_action_status, createdAt } = req.body || {};
    if (typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ error: 'Task title is required.' });
      return;
    }
    const validAiStatuses = ['none', 'scheduled', 'running', 'completed', 'failed'] as const;
    const aiActionStatus =
      typeof ai_action_status === 'string' &&
      (validAiStatuses as readonly string[]).includes(ai_action_status)
        ? (ai_action_status as (typeof validAiStatuses)[number])
        : undefined;
    const task = createTask({
      id: typeof id === 'string' ? id : undefined,
      title,
      note: typeof note === 'string' ? note : '',
      due_at: typeof due_at === 'string' ? due_at : null,
      priority: priority === 'high' ? 'high' : 'normal',
      done: Boolean(done),
      ai_action_status: aiActionStatus,
      createdAt: typeof createdAt === 'string' ? createdAt : undefined,
    });
    res.status(201).json({ task });
  });

  app.post('/api/tasks/clear-completed', (_req, res) => {
    const deletedCount = clearCompletedTasksDb();
    res.json({ ok: true, deletedCount, tasks: listTasks() });
  });

  app.post('/api/tasks/process-due', async (req, res) => {
    try {
      const clientTime =
        req.body?.clientTime && typeof req.body.clientTime === 'object'
          ? (req.body.clientTime as Partial<ClientTimeContext>)
          : null;
      if (clientTime) {
        setSchedulerClientTimeHint(clientTime);
      }
      const executed = await processDueScheduledTasks();
      res.json({ executed, tasks: listTasks() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to process due tasks.' });
    }
  });

  app.patch('/api/tasks/:id', (req, res) => {
    const updated = updateTask(req.params.id, req.body || {});
    if (!updated) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ task: updated });
  });

  app.delete('/api/tasks/:id', (req, res) => {
    const ok = deleteTaskDb(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/tasks/:id/execute', async (req, res) => {
    try {
      const task = await executeTaskWithKitsuAI(req.params.id);
      if (!task) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }
      res.json({ task, tasks: listTasks() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to execute task with AI.' });
    }
  });

  app.get('/api/notes', (_req, res) => {
    res.json({ notes: listStickyNotes() });
  });

  app.post('/api/notes', (req, res) => {
    const { id, content, pinned, color, updatedAt } = req.body || {};
    if (typeof content !== 'string' || !content.trim()) {
      res.status(400).json({ error: 'Note content is required.' });
      return;
    }
    const note = createStickyNoteDb({
      id: typeof id === 'string' ? id : undefined,
      content,
      pinned: Boolean(pinned),
      color,
      updatedAt: typeof updatedAt === 'string' ? updatedAt : undefined,
    });
    res.status(201).json({ note });
  });

  app.patch('/api/notes/:id', (req, res) => {
    const updated = updateStickyNoteDb(req.params.id, req.body || {});
    if (!updated) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    res.json({ note: updated });
  });

  app.delete('/api/notes/:id', (req, res) => {
    const ok = deleteStickyNoteDb(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/quick-actions/command', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text) {
        res.json({ handled: false });
        return;
      }
      const history = Array.isArray(req.body?.history)
        ? (req.body.history as Array<{ role: 'user' | 'assistant'; content: string }>).filter(
            (h) => (h?.role === 'user' || h?.role === 'assistant') && typeof h?.content === 'string'
          )
        : [];
      const mcpUser = resolveOrCreateMcpUser(req, res);
      const clientTime =
        req.body?.clientTime && typeof req.body.clientTime === 'object'
          ? (req.body.clientTime as Partial<ClientTimeContext>)
          : null;
      if (clientTime) {
        setSchedulerClientTimeHint(clientTime);
      }

      const aiRes = await runAiGuidedQuickAction({
        text,
        history,
        clientTime,
        userId: mcpUser.id,
      });
      if (aiRes.quickAction) {
        res.json({
          ...aiRes.quickAction,
          replyText: aiRes.replyText,
          emotion: aiRes.emotion,
          aiAnswered: true,
          quickActions: aiRes.quickActions,
        });
        return;
      }

      res.json({
        handled: false,
        aiAnswered: aiRes.aiAnswered,
        replyText: aiRes.replyText,
        emotion: aiRes.emotion,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Quick action failed.' });
    }
  });

  // Custom Unlimited Voice Engine Status & Warmup
  app.get('/api/voice/status', (_req, res) => {
    res.json(getCustomVoiceEngineStatus());
  });

  app.post('/api/voice/warmup', async (_req, res) => {
    try {
      await getOrLoadCustomTts();
      res.json(getCustomVoiceEngineStatus());
    } catch (err) {
      res.status(500).json({
        ...getCustomVoiceEngineStatus(),
        error: err instanceof Error ? err.message : 'Failed to warm up custom voice model.',
      });
    }
  });

  // Live Pipeline Fallback Speech-to-Text Transcription (Gemini 3.5 Transcribe)
  app.post('/api/voice/transcribe', async (req, res) => {
    try {
      const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
      const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/pcm;rate=16000';
      const language = typeof req.body?.language === 'string' ? req.body.language : 'bn-BD';
      if (!audioBase64) {
        res.status(400).json({ error: 'audioBase64 is required for transcription.' });
        return;
      }
      const result = await transcribeSpeechAudio({ audioBase64, mimeType, language });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Speech transcription failed.';
      res.status(500).json({ error: message });
    }
  });

  // Kitsu Voice TTS (Unary WAV)
  app.post('/api/voice/tts', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text : '';
      const engine = typeof req.body?.engine === 'string' ? req.body.engine : undefined;
      const persona = typeof req.body?.persona === 'string' ? req.body.persona : undefined;
      const emotion = typeof req.body?.emotion === 'string' ? req.body.emotion : undefined;
      const expressiveDelivery =
        typeof req.body?.expressiveDelivery === 'boolean' ? req.body.expressiveDelivery : true;
      if (!text.trim()) {
        res.status(400).json({ error: 'Text is required for voice synthesis.' });
        return;
      }
      const result = await synthesizeKitsuVoice({
        text,
        engine: engine as Parameters<typeof synthesizeKitsuVoice>[0]['engine'],
        persona: persona as Parameters<typeof synthesizeKitsuVoice>[0]['persona'],
        emotion: emotion as Parameters<typeof synthesizeKitsuVoice>[0]['emotion'],
        expressiveDelivery,
      });
      res.json(result);
    } catch (err) {
      const statusCode = err instanceof VoiceSynthesisError ? err.statusCode : 500;
      const errorMessage = err instanceof Error ? err.message : 'Voice synthesis failed.';
      addLog('error', 'voice', errorMessage);
      res.status(statusCode).json({ error: errorMessage });
    }
  });

  // Kitsu Voice TTS (Streaming 24kHz mono 16-bit LE PCM)
  app.post('/api/voice/tts-stream', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    const engine = typeof req.body?.engine === 'string' ? req.body.engine : undefined;
    const persona = typeof req.body?.persona === 'string' ? req.body.persona : undefined;
    const emotion = typeof req.body?.emotion === 'string' ? req.body.emotion : undefined;
    const expressiveDelivery =
      typeof req.body?.expressiveDelivery === 'boolean' ? req.body.expressiveDelivery : true;

    if (!text.trim()) {
      res.status(400).json({ error: 'Text is required for voice synthesis.' });
      return;
    }

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    let headersSent = false;
    try {
      await streamKitsuVoicePcm({
        text,
        engine: engine as Parameters<typeof streamKitsuVoicePcm>[0]['engine'],
        persona: persona as Parameters<typeof streamKitsuVoicePcm>[0]['persona'],
        emotion: emotion as Parameters<typeof streamKitsuVoicePcm>[0]['emotion'],
        expressiveDelivery,
        signal: controller.signal,
        onStartHeaders: (model, cached) => {
          headersSent = true;
          res.status(200);
          res.setHeader('Content-Type', 'audio/l16');
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('X-Voice-Model', model);
          res.setHeader('X-Voice-Cached', cached ? '1' : '0');
          res.flushHeaders();
        },
        onPcmChunk: (chunk) => {
          if (!res.writableEnded) {
            res.write(chunk);
          }
        },
      });
      if (!res.writableEnded) {
        res.end();
      }
    } catch (err) {
      const friendly = toFriendlyVoiceError(err);
      if (!controller.signal.aborted) {
        addLog('error', 'voice', friendly.message);
      }
      if (!headersSent) {
        res.status(friendly.statusCode).json({ error: friendly.message });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Desktop Safe Operations
  app.get('/api/desktop/system-info', (_req, res) => {
    res.json({ systemInfo: getSystemInfo() });
  });

  app.post('/api/desktop/search-files', (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query : '';
    const settings = getSettings();
    if (settings.approved_folders.length === 0) {
      res.status(403).json({
        error: 'No approved folders configured. Add an approved folder in General Settings first.',
      });
      return;
    }
    const results = searchApprovedFolders(settings.approved_folders, query);
    res.json({ results });
  });

  app.post('/api/desktop/log-action', (req, res) => {
    const action = typeof req.body?.action === 'string' ? req.body.action : 'unknown';
    const details = typeof req.body?.details === 'string' ? req.body.details : null;
    addLog('info', 'desktop', action, details);
    res.json({ ok: true });
  });

  // Companion Context, Proactive Check-In & User-Triggered Screen-Aware Vision Assist
  app.get('/api/companion/context', async (req, res) => {
    try {
      const force = req.query.force === '1' || req.query.force === 'true';
      const context = await getCachedCompanionContext(force);
      res.json(context);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to detect companion context.' });
    }
  });

  app.get('/api/companion/personality', (_req, res) => {
    try {
      const moodState = getMoodStateSnapshot();
      const lore = getKitsuSelfLore();
      res.json({ moodState, lore });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load companion personality.',
      });
    }
  });

  app.patch('/api/companion/lore', (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const lore = updateKitsuSelfLore({
        bioBangla: typeof body.bioBangla === 'string' ? body.bioBangla : undefined,
        signatureTea: typeof body.signatureTea === 'string' ? body.signatureTea : undefined,
        favoriteWeather: typeof body.favoriteWeather === 'string' ? body.favoriteWeather : undefined,
        favoriteMusic: typeof body.favoriteMusic === 'string' ? body.favoriteMusic : undefined,
        favoriteActivity: typeof body.favoriteActivity === 'string' ? body.favoriteActivity : undefined,
        togglePreferenceId:
          typeof body.togglePreferenceId === 'string' ? body.togglePreferenceId : undefined,
        addPreference:
          body.addPreference && typeof body.addPreference === 'object'
            ? {
                label: String(body.addPreference.label || ''),
                category: body.addPreference.category,
                note: typeof body.addPreference.note === 'string' ? body.addPreference.note : undefined,
              }
            : undefined,
        removePreferenceId:
          typeof body.removePreferenceId === 'string' ? body.removePreferenceId : undefined,
      });
      res.json({ lore });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to update companion lore.',
      });
    }
  });

  app.post('/api/companion/interact', (req, res) => {
    try {
      const rawType = typeof req.body?.type === 'string' ? req.body.type.trim() : 'cheer';
      const allowedTypes = new Set([
        'chat',
        'voice',
        'pet',
        'poke',
        'praise',
        'apology',
        'cheer',
        'tea_offer',
        'game',
      ]);
      const type = (allowedTypes.has(rawType)
        ? rawType
        : 'cheer') as import('./src/types/kitsu.ts').CompanionInteractionType;
      const text = typeof req.body?.text === 'string' ? req.body.text.slice(0, 500) : undefined;
      const intensity =
        typeof req.body?.intensity === 'number' && Number.isFinite(req.body.intensity)
          ? Math.max(1, Math.min(10, Math.round(req.body.intensity)))
          : undefined;
      const outcome = recordCompanionInteraction({ type, text, intensity });
      res.json(outcome);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to record companion interaction.',
      });
    }
  });

  app.post('/api/companion/proactive-checkin', async (req, res) => {
    try {
      const sessionMinutesRaw = Number(req.body?.sessionMinutes ?? 0);
      const sessionMinutes = Number.isFinite(sessionMinutesRaw)
        ? Math.max(0, Math.min(1440, sessionMinutesRaw))
        : 0;
      const timerJustCompleted = Boolean(req.body?.timerJustCompleted);
      const lastCheckInReason =
        typeof req.body?.lastCheckInReason === 'string'
          ? req.body.lastCheckInReason.slice(0, 60)
          : null;
      const hour =
        typeof req.body?.hour === 'number' && Number.isFinite(req.body.hour)
          ? Math.max(0, Math.min(23, Math.floor(req.body.hour)))
          : new Date().getHours();

      const [context, settings] = await Promise.all([
        getCachedCompanionContext(false).catch(() => undefined),
        Promise.resolve(getSettings()),
      ]);
      const moodState = getMoodStateSnapshot();
      const memories = settings.memory_enabled
        ? listMemories().map((m) => ({
            category: m.category,
            title: m.title,
            content: m.content,
          }))
        : [];

      const checkIn = buildProactiveCheckIn({
        sessionMinutes,
        timerJustCompleted,
        context,
        memoryRows: memories,
        moodState,
        hour,
        lastCheckInReason,
      });

      res.json({ checkIn });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Proactive check-in failed.' });
    }
  });

  app.post('/api/screen/assist', async (req, res) => {
    try {
      const rawMode = typeof req.body?.mode === 'string' ? req.body.mode.trim() : 'explain';
      const mode: ScreenAssistMode =
        rawMode === 'fix_error' || rawMode === 'translate' || rawMode === 'custom'
          ? rawMode
          : 'explain';
      const question =
        typeof req.body?.question === 'string' ? req.body.question.trim().slice(0, 500) : '';
      const source =
        req.body?.source === 'desktop' || req.body?.source === 'browser' ? req.body.source : 'auto';
      const imageBase64 =
        typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64 : undefined;
      const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : undefined;
      const windowHint =
        typeof req.body?.windowHint === 'string' ? req.body.windowHint.slice(0, 200) : undefined;

      const result = await assistWithScreenVision({
        mode,
        question,
        source,
        imageBase64,
        mimeType,
        windowHint,
      });

      if (!result.ok) {
        res.status(result.statusCode || 400).json({
          ok: false,
          answer: '',
          emotion: 'thinking',
          sourceUsed: result.sourceUsed,
          needsBrowserCapture: Boolean(result.needsBrowserCapture),
          error: result.error || 'Screen analysis failed.',
        });
        return;
      }

      const answerText = result.answer || '';
      const emotion = result.emotion || 'happy';

      const activeProv = getActiveProviderRaw()?.config;
      let savedMessages: ReturnType<typeof addMessage>[] | undefined;
      let resolvedConversationId: string | undefined;
      if (req.body?.saveToConversation) {
        const requestedConvId =
          typeof req.body?.conversationId === 'string' ? req.body.conversationId.trim() : '';
        const existingConv = requestedConvId ? getConversation(requestedConvId) : null;
        const conv = existingConv || createConversation('Screen Help');
        resolvedConversationId = conv.id;

        const userLabelMap: Record<ScreenAssistMode, string> = {
          explain: 'আমার বর্তমান স্ক্রিন দেখে সংক্ষেপে বুঝিয়ে দাও।',
          fix_error: 'আমার স্ক্রিনের এরর বা সমস্যা দেখে সমাধান দাও।',
          translate: 'আমার স্ক্রিনের লেখাগুলো বাংলায় অনুবাদ করে দাও।',
          custom: question || 'আমার স্ক্রিন দেখে সাহায্য করো।',
        };
        const userPromptText =
          mode !== 'custom' && question
            ? `${userLabelMap[mode]} (${question})`
            : userLabelMap[mode];

        const userMsg = addMessage({
          conversationId: conv.id,
          role: 'user',
          content: `[Screen Assist · ${result.activeWindowTitle || result.sourceUsed}] ${userPromptText}`,
        });
        const assistantMsg = addMessage({
          conversationId: conv.id,
          role: 'assistant',
          content: answerText,
          emotion,
          intent: 'screen_assist',
          taskStatus: 'completed',
          providerId: activeProv?.id || null,
          model: result.model || 'gemini-4-hydrogen',
          tokensInput: result.tokensInput ?? 0,
          tokensOutput: result.tokensOutput ?? 0,
        });
        savedMessages = [userMsg, assistantMsg];
      }

      // Log token usage for observability if available
      if ((result.tokensInput ?? 0) > 0 || (result.tokensOutput ?? 0) > 0) {
        recordTokenUsage({
          providerId: activeProv?.id || 'provider-gemini-default',
          model: result.model || 'gemini-4-hydrogen',
          conversationId: resolvedConversationId ?? null,
          promptTokens: result.tokensInput ?? 0,
          completionTokens: result.tokensOutput ?? 0,
        });
      }

      const ctx = await getCachedCompanionContext(false).catch(() => null);

      res.json({
        ok: true,
        answer: answerText,
        emotion,
        sourceUsed: result.sourceUsed,
        activeWindowTitle: result.activeWindowTitle ?? ctx?.windowTitle ?? null,
        appCategory: ctx?.category ?? 'idle',
        model: result.model,
        tokensInput: result.tokensInput,
        tokensOutput: result.tokensOutput,
        conversationId: resolvedConversationId,
        savedMessages,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        answer: '',
        emotion: 'sad',
        sourceUsed: 'desktop',
        error: err instanceof Error ? err.message : 'Screen assistance failed.',
      });
    }
  });

  app.post('/api/clipboard/assist', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text : '';
      const rawMode = typeof req.body?.mode === 'string' ? req.body.mode.trim() : 'translate';
      const mode: import('./src/types/kitsu.ts').ClipboardAssistMode =
        rawMode === 'summarize' || rawMode === 'grammar' || rawMode === 'explain'
          ? rawMode
          : 'translate';
      const targetLang =
        typeof req.body?.targetLang === 'string' ? req.body.targetLang.trim().slice(0, 60) : undefined;

      const result = await assistWithClipboardText({ text, mode, targetLang });

      if (result.ok && ((result.tokensInput ?? 0) > 0 || (result.tokensOutput ?? 0) > 0)) {
        const activeProv = getActiveProviderRaw()?.config;
        recordTokenUsage({
          providerId: activeProv?.id || 'provider-gemini-default',
          model: result.model || 'gemini-4-hydrogen',
          conversationId: null,
          promptTokens: result.tokensInput ?? 0,
          completionTokens: result.tokensOutput ?? 0,
        });
      }

      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        mode: 'translate',
        sourceText: '',
        resultText: '',
        emotion: 'sad',
        error: err instanceof Error ? err.message : 'Clipboard assist failed.',
      });
    }
  });

  app.post('/api/games/story/step', async (req, res) => {
    try {
      const rawGenre = typeof req.body?.genre === 'string' ? req.body.genre.trim() : 'mystery';
      const genre = (
        rawGenre === 'fantasy' || rawGenre === 'scifi' || rawGenre === 'slice_of_life'
          ? rawGenre
          : 'mystery'
      ) as import('./src/services/games/gameTypes.ts').StoryGenreId;

      const customPremise =
        typeof req.body?.customPremise === 'string'
          ? req.body.customPremise.trim().slice(0, 140)
          : undefined;
      const chapter = Math.max(1, Math.min(10, Math.round(Number(req.body?.chapter) || 1)));
      const maxChapters = Math.max(
        chapter,
        Math.min(10, Math.round(Number(req.body?.maxChapters) || 5))
      );
      const rawStats = req.body?.stats && typeof req.body.stats === 'object' ? req.body.stats : {};
      const stats: import('./src/services/games/gameTypes.ts').StoryRpgStats = {
        hp: Math.max(0, Math.min(200, Number(rawStats.hp ?? 100))),
        maxHp: Math.max(50, Math.min(200, Number(rawStats.maxHp ?? 100))),
        energy: Math.max(0, Math.min(100, Number(rawStats.energy ?? 85))),
        gold: Math.max(0, Number(rawStats.gold ?? 10)),
        items: Array.isArray(rawStats.items)
          ? rawStats.items.slice(0, 12).map((x: unknown) => String(x).slice(0, 50))
          : [],
      };
      const currentSceneTitle =
        typeof req.body?.currentSceneTitle === 'string'
          ? req.body.currentSceneTitle.slice(0, 120)
          : '';
      const currentNarrative =
        typeof req.body?.currentNarrative === 'string'
          ? req.body.currentNarrative.slice(0, 1200)
          : '';
      const userAction =
        typeof req.body?.userAction === 'string' && req.body.userAction.trim()
          ? req.body.userAction.trim().slice(0, 260)
          : '__START__';
      const historySummary =
        typeof req.body?.historySummary === 'string'
          ? req.body.historySummary.slice(0, 700)
          : undefined;

      const result = await generateNextStoryRpgStep({
        genre,
        customPremise,
        chapter,
        maxChapters,
        stats,
        currentSceneTitle,
        currentNarrative,
        userAction,
        historySummary,
      });

      if (result.ok && ((result.tokensInput ?? 0) > 0 || (result.tokensOutput ?? 0) > 0)) {
        const activeProv = getActiveProviderRaw()?.config;
        recordTokenUsage({
          providerId: activeProv?.id || 'provider-gemini-default',
          model: result.model || 'gemini-4-hydrogen',
          conversationId: null,
          promptTokens: result.tokensInput ?? 0,
          completionTokens: result.tokensOutput ?? 0,
        });
      }

      if (result.ok && result.step?.status === 'victory') {
        try {
          recordCompanionInteraction({ type: 'game' });
        } catch {
          // non-fatal mood boost
        }
      }

      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        fallback: true,
        error: err instanceof Error ? err.message : 'Story RPG generation failed.',
      });
    }
  });

  // Live Weather & News API (called on-demand when AI detects weather/news requests or user queries directly)
  app.get('/api/live/weather', async (req, res) => {
    try {
      const location = typeof req.query.location === 'string' ? req.query.location : '';
      const weather = await fetchLiveWeather({ location });
      res.status(weather.ok ? 200 : 502).json(weather);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Live weather lookup failed.',
      });
    }
  });

  app.get('/api/live/news', async (req, res) => {
    try {
      const query = typeof req.query.query === 'string' ? req.query.query : '';
      const topic = typeof req.query.topic === 'string' ? req.query.topic : 'general';
      const rawLang = typeof req.query.lang === 'string' ? req.query.lang : 'auto';
      const lang = rawLang === 'bn' || rawLang === 'en' ? rawLang : 'auto';
      const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 5;
      const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(8, Math.round(rawLimit))) : 5;

      const news = await fetchLiveNews({ query, topic, lang, limit });
      res.status(news.ok ? 200 : 502).json(news);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Live news lookup failed.',
      });
    }
  });

  // Advanced Windows PC Control System (protected by authenticated loopback bridge middleware)
  app.use('/api/pc', pcBridgeMiddleware);

  app.get('/api/pc/bridge/ping', (_req, res) => {
    const currentSettings = getSettings();
    res.json({
      ok: true,
      platform: process.platform,
      hostname: os.hostname(),
      pcControlEnabled: currentSettings.pc_control?.enabled !== false,
    });
  });

  app.get('/api/pc/bridge/info', (_req, res) => {
    res.json({ bridge: getBridgeAdminInfo() });
  });

  app.post('/api/pc/bridge/config', (req, res) => {
    const enabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined;
    const rotateToken = Boolean(req.body?.rotateToken);
    const allowedOrigins = Array.isArray(req.body?.allowedOrigins)
      ? (req.body.allowedOrigins as string[])
      : undefined;
    const bridge = updateBridgeConfig({ enabled, rotateToken, allowedOrigins });
    res.json({ bridge });
  });

  app.get('/api/pc/tools', (_req, res) => {
    res.json({ tools: listRegisteredPcTools() });
  });

  app.get('/api/pc/status', async (_req, res) => {
    try {
      const [snapshot, volume, runningApps] = await Promise.all([
        getSystemSnapshot(),
        controlSystemVolume({ action: 'status' }).catch(() => ({ ok: false })),
        listRunningApps().catch(() => []),
      ]);
      res.json({ snapshot, volume, runningApps });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load PC status.' });
    }
  });

  app.get('/api/pc/apps', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
      const [installedApps, runningApps] = await Promise.all([
        searchInstalledApps(q),
        listRunningApps(),
      ]);
      res.json({ installedApps, runningApps });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list apps.' });
    }
  });

  app.get('/api/pc/history', (req, res) => {
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
    res.json({ actions: listPcActions(Number.isFinite(limit) ? limit : 50) });
  });

  app.post('/api/pc/command', async (req, res) => {
    try {
      const currentSettings = getSettings();
      if (currentSettings.pc_control?.enabled === false) {
        res.status(403).json({ error: 'Windows PC Control is currently disabled in Settings.' });
        return;
      }
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text || text.length > 800) {
        res.status(400).json({ error: 'Command text (1-800 chars) is required.' });
        return;
      }
      if (req.body?.chatMode) {
        const rawRecent: unknown[] = Array.isArray(req.body?.recentMessages)
          ? req.body.recentMessages
          : [];
        const recentMessages = rawRecent
          .slice(-8)
          .filter(
            (m: unknown): m is { role: string; content: string; intent?: string | null } =>
              Boolean(
                m &&
                  typeof m === 'object' &&
                  typeof (m as { role?: unknown }).role === 'string' &&
                  typeof (m as { content?: unknown }).content === 'string'
              )
          )
          .map((m: { role: string; content: string; intent?: string | null }) => ({
            role: m.role,
            content: m.content.slice(0, 600),
            intent: typeof m.intent === 'string' ? m.intent : null,
          }));
        const matched = await tryProcessChatPcCommand(text, recentMessages);
        if (!matched) {
          res.json({ handled: false });
          return;
        }
        res.json({ handled: true, ...matched });
        return;
      }
      const source =
        req.body?.source === 'chat' || req.body?.source === 'ui' ? req.body.source : 'voice';
      const result = await processBanglaPcCommand({ text, source });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'PC command failed.' });
    }
  });

  app.post('/api/pc/tool', async (req, res) => {
    try {
      const currentSettings = getSettings();
      if (currentSettings.pc_control?.enabled === false) {
        res.status(403).json({ error: 'Windows PC Control is currently disabled in Settings.' });
        return;
      }
      const toolName = typeof req.body?.toolName === 'string' ? req.body.toolName.trim() : '';
      if (!toolName) {
        res.status(400).json({ error: 'toolName is required.' });
        return;
      }
      const rawParams =
        req.body?.parameters && typeof req.body.parameters === 'object'
          ? (req.body.parameters as Record<string, unknown>)
          : {};
      const source =
        req.body?.source === 'voice' || req.body?.source === 'chat' ? req.body.source : 'ui';
      const result = await runPcToolWithSecurity({
        toolName,
        rawParams,
        source,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'PC tool execution failed.' });
    }
  });

  app.post('/api/pc/confirm', async (req, res) => {
    try {
      const confirmationId =
        typeof req.body?.confirmationId === 'string' ? req.body.confirmationId.trim() : '';
      if (!confirmationId) {
        res.status(400).json({ error: 'confirmationId is required.' });
        return;
      }
      const approved = Boolean(req.body?.approved);
      const result = await resolvePendingPcConfirmation({ confirmationId, approved });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Confirmation failed.' });
    }
  });

  app.post('/api/pc/emergency-stop', (req, res) => {
    const active = Boolean(req.body?.active);
    if (active) {
      const result = triggerEmergencyStop();
      res.json({ emergencyStopped: true, ...result });
      return;
    }
    resetEmergencyStop();
    res.json({ emergencyStopped: false });
  });

  app.get('/api/pc/screenshots/:filename', (req, res) => {
    try {
      const safePath = resolveSafeScreenshotPath(req.params.filename);
      if (!fs.existsSync(safePath)) {
        res.status(404).json({ error: 'Screenshot not found.' });
        return;
      }
      res.sendFile(safePath);
    } catch {
      res.status(400).json({ error: 'Invalid screenshot filename.' });
    }
  });

  app.post('/api/pc/desk-trash/inspect', (req, res) => {
    try {
      const currentSettings = getSettings();
      if (currentSettings.pc_control?.enabled === false) {
        res.status(403).json({
          ok: false,
          items: [],
          allowedCount: 0,
          blockedCount: 0,
          error: 'Windows PC Control is disabled in Settings.',
        });
        return;
      }
      if (isEmergencyStopped()) {
        res.status(403).json({
          ok: false,
          items: [],
          allowedCount: 0,
          blockedCount: 0,
          error: 'Emergency Stop চালু আছে—ফাইল অপারেশন আপাতত বন্ধ।',
        });
        return;
      }
      const inspected = inspectDroppedFilesForRecycleBin({
        paths: req.body?.paths,
        approvedFolders: currentSettings.approved_folders,
      });
      res.json(inspected);
    } catch (err) {
      res.status(500).json({
        ok: false,
        items: [],
        allowedCount: 0,
        blockedCount: 0,
        error: err instanceof Error ? err.message : 'Failed to inspect dropped files.',
      });
    }
  });

  app.post('/api/pc/desk-trash/recycle', async (req, res) => {
    try {
      const currentSettings = getSettings();
      if (currentSettings.pc_control?.enabled === false) {
        res.status(403).json({
          ok: false,
          recycledCount: 0,
          failedCount: 0,
          recycledItems: [],
          errors: [],
          bengaliResponse: 'Settings থেকে PC Control চালু করো।',
          error: 'Windows PC Control is disabled in Settings.',
        });
        return;
      }
      if (isEmergencyStopped()) {
        res.status(403).json({
          ok: false,
          recycledCount: 0,
          failedCount: 0,
          recycledItems: [],
          errors: [],
          bengaliResponse: 'Emergency Stop চালু আছে—ফাইল Recycle Bin-এ পাঠানো যায়নি।',
          error: 'Emergency Stop is active.',
        });
        return;
      }

      const result = await recycleDroppedFilesSafely({
        paths: req.body?.paths,
        approvedFolders: currentSettings.approved_folders,
      });

      recordPcAction({
        toolName: 'DESK_FOX_RECYCLE_DROP',
        intent: 'DELETE_FILE',
        riskLevel: 'high',
        parameters: {
          count: Array.isArray(req.body?.paths) ? req.body.paths.length : 0,
          names: result.recycledItems.map((i) => i.name),
        },
        status: result.ok ? 'confirmed' : 'failed',
        confirmationState: result.ok ? 'approved' : 'denied',
        resultSummary: result.ok
          ? `Sent ${result.recycledCount} dropped item(s) to Recycle Bin`
          : result.errors[0]?.reason || 'Blocked or failed dropped file recycle',
        errorMessage: result.errors[0]?.reason || '',
        bengaliResponse: result.bengaliResponse,
        source: 'ui',
      });

      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        recycledCount: 0,
        failedCount: 0,
        recycledItems: [],
        errors: [],
        bengaliResponse: 'ফাইলটি Recycle Bin-এ পাঠানো যায়নি।',
        error: err instanceof Error ? err.message : 'Recycle failed.',
      });
    }
  });

  // Smart Screenshot & Receipt Vault
  app.get('/api/vault/items', (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const categoryRaw = typeof req.query.category === 'string' ? req.query.category : 'all';
      const dateFilterRaw = typeof req.query.dateFilter === 'string' ? req.query.dateFilter : 'all';
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 80));

      const searchResult = searchVaultItemsNatural({
        query: q,
        category: categoryRaw as import('./src/types/kitsu.ts').VaultCategory | 'all',
        dateFilter: (['today', '7d', '30d'].includes(dateFilterRaw)
          ? dateFilterRaw
          : 'all') as 'all' | 'today' | '7d' | '30d',
        limit,
      });

      res.json({
        ...searchResult,
        stats: getLastVaultScanStats(),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        items: [],
        totalCount: 0,
        error: err instanceof Error ? err.message : 'Failed to list vault items.',
      });
    }
  });

  app.post('/api/vault/scan', async (req, res) => {
    try {
      const runAiTagging = Boolean(req.body?.runAiTagging);
      const runLocalOcr = Boolean(req.body?.runLocalOcr);
      const maxAiTags = typeof req.body?.maxAiTags === 'number' ? req.body.maxAiTags : 2;
      const stats = await scanAndIndexVaultFolders({
        maxNewFiles: 120,
        maxAiTags,
        runAiTagging,
        runLocalOcr,
      });
      const latest = searchVaultItemsNatural({ limit: 80 });
      res.json({
        ok: true,
        stats,
        items: latest.items,
        totalCount: latest.totalCount,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to scan folders.',
      });
    }
  });

  app.post('/api/vault/upload', async (req, res) => {
    try {
      const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64 : '';
      const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : undefined;
      const originalName = typeof req.body?.originalName === 'string' ? req.body.originalName : undefined;
      const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
      const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
      const category =
        typeof req.body?.category === 'string'
          ? (req.body.category as import('./src/types/kitsu.ts').VaultCategory)
          : undefined;
      const runAiTagging = req.body?.runAiTagging !== false;

      const saved = await saveUploadedImageToVault({
        imageBase64,
        mimeType,
        originalName,
        title,
        category,
        note,
        runAiTagging,
      });
      if (!saved.ok || !saved.item) {
        res.status(400).json({ ok: false, error: saved.error || 'Upload failed.' });
        return;
      }
      res.status(201).json({ ok: true, item: saved.item });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Vault upload failed.',
      });
    }
  });

  app.post('/api/vault/items/:id/tag-ai', async (req, res) => {
    try {
      const result = await tagVaultItemWithGeminiVision(req.params.id);
      if (!result.ok || !result.item) {
        res.status(400).json({ ok: false, error: result.error || 'AI tagging failed.' });
        return;
      }
      res.json({ ok: true, item: result.item });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'AI tagging failed.',
      });
    }
  });

  app.patch('/api/vault/items/:id', (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const updated = updateVaultItemMeta(req.params.id, {
        category: typeof body.category === 'string' ? body.category : undefined,
        title: typeof body.title === 'string' ? body.title : undefined,
        summary: typeof body.summary === 'string' ? body.summary : undefined,
        extracted_text: typeof body.extracted_text === 'string' ? body.extracted_text : undefined,
        tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
        merchant_or_entity:
          typeof body.merchant_or_entity === 'string' ? body.merchant_or_entity : undefined,
        amount_text: typeof body.amount_text === 'string' ? body.amount_text : undefined,
        document_date:
          body.document_date === null || typeof body.document_date === 'string'
            ? body.document_date
            : undefined,
        is_pinned: typeof body.is_pinned === 'boolean' || typeof body.is_pinned === 'number'
          ? Boolean(body.is_pinned)
          : undefined,
        tagged_by: 'manual',
      });
      if (!updated) {
        res.status(404).json({ ok: false, error: 'Vault item not found.' });
        return;
      }
      res.json({ ok: true, item: updated });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Update failed.',
      });
    }
  });

  app.delete('/api/vault/items/:id', (req, res) => {
    const deleted = deleteVaultItemAndOptionalFile(req.params.id);
    if (!deleted) {
      res.status(404).json({ ok: false, error: 'Vault item not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/vault/items/:id/open', (req, res) => {
    const item = getVaultItemById(req.params.id);
    if (!item) {
      res.status(404).json({ ok: false, error: 'Vault item not found.' });
      return;
    }
    const currentSettings = getSettings();
    const safePath = resolveSafeVaultImagePath(item, currentSettings.approved_folders || []);
    if (!safePath) {
      res.status(404).json({ ok: false, error: 'File no longer exists or is outside approved folders.' });
      return;
    }
    const openRes = openSafePathInOS(safePath, currentSettings.approved_folders || [], false);
    if (!openRes.ok) {
      res.status(400).json({ ok: false, error: openRes.errorBangla || 'Could not open file.' });
      return;
    }
    res.json({ ok: true, openedPath: openRes.openedPath });
  });

  app.get('/api/vault/items/:id/image', (req, res) => {
    const item = getVaultItemById(req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Vault item not found.' });
      return;
    }
    const currentSettings = getSettings();
    const safePath = resolveSafeVaultImagePath(item, currentSettings.approved_folders || []);
    if (!safePath) {
      res.status(404).json({ error: 'Image file unavailable.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=120');
    res.sendFile(safePath);
  });

  // Backups & Restore
  app.get('/api/backups', (_req, res) => {
    res.json({ backups: listBackups(), dataDir: DATA_DIR });
  });

  app.post('/api/backups', async (req, res) => {
    try {
      const label = typeof req.body?.label === 'string' ? req.body.label : undefined;
      const backup = await createBackup(label);
      res.status(201).json({ backup });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Backup failed.' });
    }
  });

  app.get('/api/backups/:filename/download', (req, res) => {
    try {
      const filePath = resolveSafeBackupPath(req.params.filename);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Backup not found.' });
        return;
      }
      res.download(filePath, path.basename(filePath));
    } catch {
      res.status(400).json({ error: 'Invalid backup filename.' });
    }
  });

  app.post('/api/backups/restore', async (req, res) => {
    try {
      const base64 = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64 : '';
      if (!base64) {
        res.status(400).json({ error: 'Backup file payload is required.' });
        return;
      }
      const buffer = Buffer.from(base64, 'base64');
      const result = await restoreFromBackupBuffer(buffer);
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
    }
  });

  app.post('/api/backups/restore-file', async (req, res) => {
    try {
      const filename = typeof req.body?.filename === 'string' ? req.body.filename : '';
      if (!filename) {
        res.status(400).json({ error: 'filename is required.' });
        return;
      }
      const result = await restoreFromExistingBackup(filename);
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
    }
  });

  mobileRemoteManager.configure({
    embeddedMode: Boolean(options?.embedded),
    distDir: resolveDistDir(),
  });
  mobileRemoteManager.mountPcRoutes(app);

  registerPhoneMicRoutes(app);
  registerMcpRoutes(app);
  registerThirdPartyOAuthRoutes(app);
  registerScheduleRoutes(app);
  registerAgentRoutes(app);
  registerDocBrainRoutes(app);
  registerCursorRoutes(app);
  registerMongoRoutes(app);

  const httpServer = http.createServer(app);
  attachLiveVoiceWebSocket(httpServer);
  attachPhoneMicWebSocket(httpServer);
  mobileRemoteManager.attachMobileRemoteLiveWebSocket(httpServer);

  // Vite dev middleware or static dist serving
  const isProd = process.env.NODE_ENV === 'production' || Boolean(options?.embedded);
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr =
      process.env.DISABLE_HMR === 'true' ||
      Boolean(process.env.K_SERVICE) ||
      (process.env.APP_URL || '').includes('.run.app');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: disableHmr ? false : true,
        ws: { server: httpServer },
        watch: disableHmr ? null : undefined,
        forwardConsole: disableHmr ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = resolveDistDir();
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.webmanifest') ||
            filePath.endsWith('index.html')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const preferredPort =
    typeof options?.port === 'number' && Number.isFinite(options.port)
      ? options.port
      : Number(process.env.PORT) || 3000;
  const host = options?.embedded ? '127.0.0.1' : '0.0.0.0';

  const actualPort = await new Promise<number>((resolve, reject) => {
    const tryListen = (portToTry: number, allowFallback: boolean) => {
      const onError = (err: NodeJS.ErrnoException) => {
        httpServer.removeListener('listening', onListening);
        if (allowFallback && err.code === 'EADDRINUSE' && portToTry !== 0) {
          tryListen(0, false);
          return;
        }
        reject(err);
      };
      const onListening = () => {
        httpServer.removeListener('error', onError);
        const addr = httpServer.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : portToTry;
        resolve(boundPort);
      };
      httpServer.once('error', onError);
      httpServer.once('listening', onListening);
      httpServer.listen(portToTry, host);
    };
    tryListen(preferredPort, Boolean(options?.embedded));
  });

  process.env.PORT = String(actualPort);
  console.log(`Kitsu server listening on http://${host}:${actualPort}`);

  // Connect to optional MongoDB dual-database mirror without blocking local startup
  void initMongoConnection();

  if (options?.embedded && getSettings().mobile_remote_auto_start === true) {
    void mobileRemoteManager.setLanEnabled(true).catch(() => {});
  }

  const warmUpTimer =
    process.env.KITSU_SKIP_TTS_WARMUP === '1'
      ? null
      : setTimeout(() => {
          warmUpCustomVoiceEngine();
        }, 1200);

  const initialVaultTimer = setTimeout(() => {
    const s = getSettings();
    if (s.vault_auto_scan_enabled !== false && !isEmergencyStopped()) {
      void scanAndIndexVaultFolders({
        maxNewFiles: 80,
        maxAiTags: 1,
        runAiTagging: s.vault_ai_tagging_enabled !== false,
      }).catch(() => {});
    }
  }, 6000);

  const vaultScanInterval = setInterval(() => {
    const s = getSettings();
    if (s.vault_auto_scan_enabled !== false && !isEmergencyStopped()) {
      void scanAndIndexVaultFolders({
        maxNewFiles: 60,
        maxAiTags: 2,
        runAiTagging: s.vault_ai_tagging_enabled !== false,
      }).catch(() => {});
    }
  }, 120_000);

  const stopBackgroundScheduler = startBackgroundScheduler(20_000);

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    stopBackgroundScheduler();
    if (warmUpTimer) clearTimeout(warmUpTimer);
    clearTimeout(initialVaultTimer);
    clearInterval(vaultScanInterval);
    await mobileRemoteManager.stopEmbeddedLanServer().catch(() => {});
    await shutdownAllMcpClients().catch(() => {});
    await closeMongo().catch(() => {});
    await new Promise<void>((resolve) => {
      httpServer.close(() => {
        closeDb();
        resolve();
      });
      if (typeof httpServer.closeAllConnections === 'function') {
        httpServer.closeAllConnections();
      }
    });
  };

  if (!options?.embedded) {
    const shutdown = () => {
      void close().then(() => process.exit(0));
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }

  return {
    httpServer,
    port: actualPort,
    close,
  };
}

if (process.env.KITSU_EMBEDDED_SERVER !== '1') {
  startServer().catch((err) => {
    console.error('Failed to start Kitsu server:', err);
    process.exit(1);
  });
}
