import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  DATA_DIR,
  DB_PATH,
  addLog,
  addMessage,
  clearConversationMessages,
  closeDb,
  createBackup,
  createConversation,
  createMemory,
  deleteConversation,
  deleteLastAssistantMessage,
  deleteMemory,
  deleteProvider,
  findRelevantMemories,
  getActiveProviderRaw,
  getCharacterPreferences,
  getConversation,
  getDb,
  getLogs,
  getOrderedFailoverChain,
  getProviderRawById,
  getSettings,
  getTokenUsageSummary,
  listBackups,
  listConversations,
  listMemories,
  listMessages,
  listProviders,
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
  updateProviderHealth,
  updateSettings,
  upsertProvider,
} from './database/db.ts';
import {
  buildFastStreamSystemPrompt,
  runAIChatStream,
  testProviderConnection,
} from './src/services/ai/providerAdapter.ts';
import { getSystemInfo, searchApprovedFolders } from './src/services/desktop/desktopBridgeServer.ts';
import {
  streamKitsuVoicePcm,
  synthesizeKitsuVoice,
  toFriendlyVoiceError,
  VoiceSynthesisError,
} from './src/services/voice/kitsuVoiceServer.ts';

async function startServer(): Promise<void> {
  // Initialize SQLite database and run versioned migrations on startup
  getDb();

  const app = express();
  app.use(express.json({ limit: '15mb' }));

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
    if (failoverChain.length === 0) {
      res.status(400).json({ error: 'No active AI provider configured.' });
      return;
    }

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
        // Auto-title conversation on first user message
        const allMsgs = listMessages(conversationId);
        if (allMsgs.filter((m) => m.role === 'user').length === 1 && conv.title === 'New Conversation') {
          renameConversation(conversationId, effectiveUserMessage.slice(0, 48));
        }
        sendEvent('user_message', { message: savedUser });
      }

      const allHistory = listMessages(conversationId);
      const historyWithoutCurrent = allHistory.slice(0, -1);

      const relevantMemories = settings.memory_enabled
        ? findRelevantMemories(effectiveUserMessage, 5)
        : [];

      if (relevantMemories.length > 0) {
        sendEvent('memories_used', { memories: relevantMemories });
      }

      sendEvent('emotion', { emotion: 'thinking' });

      const systemPrompt = buildFastStreamSystemPrompt(
        settings.system_prompt,
        relevantMemories,
        settings.memory_enabled && settings.auto_suggest_memory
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
            callbacks: {
              signal: controller.signal,
              onEmotion: (em) => {
                sendEvent('emotion', { emotion: em });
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

      const usedModel = result.model || winningProvider.config.model;
      const savedAssistant = addMessage({
        conversationId,
        role: 'assistant',
        content: result.structured.reply,
        emotion: result.structured.emotion,
        intent: result.structured.intent,
        taskStatus: result.structured.task_status,
        providerId: winningProvider.config.id,
        model: usedModel,
        tokensInput: result.promptTokens,
        tokensOutput: result.completionTokens,
      });

      if (result.promptTokens > 0 || result.completionTokens > 0) {
        recordTokenUsage({
          providerId: winningProvider.config.id,
          model: usedModel,
          conversationId,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
        });
      }

      sendEvent('done', {
        message: savedAssistant,
        emotion: result.structured.emotion,
        intent: result.structured.intent,
        task_status: result.structured.task_status,
        suggested_memory: result.structured.suggested_memory ?? null,
        provider_name: winningProvider.config.name,
        failover_used: failoverUsed,
      });
      res.end();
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

  // Memories
  app.get('/api/memories', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    res.json({ memories: listMemories(search, category) });
  });

  app.post('/api/memories', (req, res) => {
    const { category, title, content, tags, is_enabled, source_conversation_id } = req.body || {};
    if (typeof title !== 'string' || !title.trim() || typeof content !== 'string' || !content.trim()) {
      res.status(400).json({ error: 'Memory title and content are required.' });
      return;
    }
    const memory = createMemory({
      category: category || 'user_approved',
      title,
      content,
      tags: typeof tags === 'string' ? tags : '',
      isEnabled: is_enabled !== 0 && is_enabled !== false,
      sourceConversationId: typeof source_conversation_id === 'string' ? source_conversation_id : null,
    });
    res.status(201).json({ memory });
  });

  app.patch('/api/memories/:id', (req, res) => {
    const updated = updateMemory(req.params.id, req.body || {});
    if (!updated) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }
    res.json({ memory: updated });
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
    const { id, name, type, base_url, api_key, model, temperature, max_tokens, is_active, priority, failover_enabled } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || typeof model !== 'string' || !model.trim()) {
      res.status(400).json({ error: 'Provider name and model are required.' });
      return;
    }
    const provider = upsertProvider({
      id: typeof id === 'string' ? id : undefined,
      name,
      type: type || 'openai_compatible',
      base_url: typeof base_url === 'string' ? base_url : '',
      api_key: typeof api_key === 'string' ? api_key : undefined,
      model,
      temperature: typeof temperature === 'number' ? temperature : 0.7,
      max_tokens: typeof max_tokens === 'number' ? max_tokens : 2048,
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
    const preferences = updateCharacterPreferences(req.body || {});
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

  // Kitsu Neural Voice TTS (Unary WAV)
  app.post('/api/voice/tts', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text : '';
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

  // Kitsu Neural Voice TTS (Streaming 24kHz mono 16-bit LE PCM)
  app.post('/api/voice/tts-stream', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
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

  const httpServer = http.createServer(app);

  // Vite dev middleware or static dist serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const disableHmr =
      process.env.DISABLE_HMR === 'true' ||
      Boolean(process.env.K_SERVICE) ||
      (process.env.APP_URL || '').includes('.run.app');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : true,
        ws: { server: httpServer },
        watch: disableHmr ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Kitsu server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    httpServer.close(() => {
      closeDb();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Kitsu server:', err);
  process.exit(1);
});
