import { useEffect, useRef, useState } from 'react';
import {
  Brain,
  Check,
  CloudSun,
  Copy,
  Download,
  ExternalLink,
  Film,
  Folder,
  Images,
  Monitor,
  Mic,
  MicOff,
  Music,
  Newspaper,
  PhoneCall,
  PhoneOff,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { KitsuCharacter } from '../../components/character/KitsuCharacter';
import { MarkdownMessage } from '../../components/chat/MarkdownMessage';
import { LiveVoicePanel } from '../../components/voice/LiveVoicePanel';
import { api, streamChatEndpoint } from '../../services/apiClient';
import {
  cacheConversationMessages,
  getCachedConversationMessages,
} from '../../services/offline/indexedDbStore';
import { resolvePcBridgeTarget } from '../../services/pcControl/localBridgeClient';
import { startSmartVoiceCapture, unlockAudioContext } from '../../services/voice/voiceEngine';
import { getClientTimeContext } from '../../utils/clientTime';
import { useKitsu } from '../../store/KitsuContext';
import type {
  ChatMessage,
  LiveInfoPayload,
  McpChatToolEvent,
  McpPendingConfirmation,
  MemoryCategory,
  MemoryItem,
  PcControlCommandResponse,
  QuickActionCommandResult,
  VaultItem,
} from '../../types/kitsu';

export function ChatPage() {
  const {
    activeConversationId,
    setActiveConversationId,
    setPage,
    setToolsTab,
    conversations,
    emotion,
    setEmotion,
    characterPrefs,
    settings,
    updateAppSettings,
    isSpeaking,
    isSynthesizingVoice,
    mouthLevel,
    voiceError,
    clearVoiceError,
    speakMessage,
    stopVoicePlayback,
    refreshConversations,
    refreshMemories,
    refreshProviders,
    refreshUsage,
    createNewChat,
    pendingChatPrompt,
    clearPendingChatPrompt,
    liveVoiceState,
    isLiveVoiceActive,
    isMicMuted,
    lastLiveTurnVersion,
    startLiveConversation,
    endLiveConversation,
    isOnline,
    notifyUserInteraction,
    setUserConversationBusy,
    applyQuickActionCommand,
    executeAppAutomation,
    lastPcAction,
    notifyPcAction,
    isScreenAssisting,
    runScreenAssist,
    mcpServers,
    refreshMcpData,
    companionMood,
    applyCompanionMood,
  } = useKitsu();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [failoverNotice, setFailoverNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [memoriesUsed, setMemoriesUsed] = useState<MemoryItem[]>([]);
  const [suggestedMemory, setSuggestedMemory] = useState<{
    title: string;
    category: MemoryCategory;
    content: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribingMic, setIsTranscribingMic] = useState(false);
  const [screenModeBarOpen, setScreenModeBarOpen] = useState(false);
  const [pcActionsByMsgId, setPcActionsByMsgId] = useState<Record<string, PcControlCommandResponse>>({});
  const [quickActionsByMsgId, setQuickActionsByMsgId] = useState<
    Record<string, QuickActionCommandResult>
  >({});
  const [liveInfosByMsgId, setLiveInfosByMsgId] = useState<Record<string, LiveInfoPayload[]>>({});
  const [mcpEventsByMsgId, setMcpEventsByMsgId] = useState<Record<string, McpChatToolEvent[]>>({});
  const [mcpConfirmationsByMsgId, setMcpConfirmationsByMsgId] = useState<
    Record<string, McpPendingConfirmation[]>
  >({});
  const [confirmingMcpId, setConfirmingMcpId] = useState<string | null>(null);
  const [liveToolNotice, setLiveToolNotice] = useState<string | null>(null);
  const [confirmingMsgId, setConfirmingMsgId] = useState<string | null>(null);
  const [previewVaultItem, setPreviewVaultItem] = useState<VaultItem | null>(null);
  const [vaultImgErrors, setVaultImgErrors] = useState<Record<string, boolean>>({});
  const [inlineYoutubePlayers, setInlineYoutubePlayers] = useState<Record<string, boolean>>({});

  const autoSpeak = settings.voice.autoSpeakReplies !== false && settings.voice.ttsEnabled;
  const autoSpeakRef = useRef(autoSpeak);
  autoSpeakRef.current = autoSpeak;

  const abortRef = useRef<AbortController | null>(null);
  const stopRecognitionRef = useRef<(() => void) | null>(null);
  const micSubmittedRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setUserConversationBusy(isStreaming || isRecording);
  }, [isStreaming, isRecording, setUserConversationBusy]);

  useEffect(() => {
    return () => {
      setUserConversationBusy(false);
    };
  }, [setUserConversationBusy]);

  useEffect(() => {
    setMemoriesUsed([]);
    setSuggestedMemory(null);
    if (!activeConversationId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    const loadMessages = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = await getCachedConversationMessages(activeConversationId);
        if (!cancelled) setMessages(cached);
        return;
      }
      try {
        const res = await api.listMessages(activeConversationId);
        if (!cancelled) setMessages(res.messages);
        await cacheConversationMessages(activeConversationId, res.messages);
      } catch (err) {
        const cached = await getCachedConversationMessages(activeConversationId);
        if (!cancelled) {
          if (cached.length > 0) {
            setMessages(cached);
          } else {
            setErrorMsg(err instanceof Error ? err.message : 'Failed to load messages.');
          }
        }
      }
    };
    void loadMessages();
    return () => {
      cancelled = true;
    };
  }, [activeConversationId, lastLiveTurnVersion]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: streamingText ? 'auto' : 'smooth' });
  }, [messages, streamingText]);

  const hasPendingMcpConfirmation = Object.values(mcpConfirmationsByMsgId).some((list) =>
    list.some((c) => c.status === 'pending')
  );

  useEffect(() => {
    if (!hasPendingMcpConfirmation) return;
    let cancelled = false;
    const syncConfirmations = async () => {
      try {
        const res = await api.listMcpConfirmations(true);
        if (cancelled) return;
        const byId = new Map(res.confirmations.map((c) => [c.id, c]));
        setMcpConfirmationsByMsgId((prev) => {
          let changed = false;
          const next: Record<string, McpPendingConfirmation[]> = {};
          for (const [msgId, list] of Object.entries(prev)) {
            next[msgId] = list.map((item) => {
              const fresh = byId.get(item.id);
              if (fresh && fresh.status !== item.status) {
                changed = true;
                return fresh;
              }
              return item;
            });
          }
          return changed ? next : prev;
        });
      } catch {
        // non-fatal sync error
      }
    };
    void syncConfirmations();
    const onFocus = () => void syncConfirmations();
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
    };
  }, [hasPendingMcpConfirmation, mcpServers, activeConversationId]);

  const handleSendRef = useRef<(overrideText?: string) => Promise<void>>(async () => {});

  useEffect(() => {
    if (pendingChatPrompt && !isStreaming) {
      const textToSend = pendingChatPrompt;
      clearPendingChatPrompt();
      void handleSendRef.current(textToSend);
    }
  }, [pendingChatPrompt, isStreaming, clearPendingChatPrompt]);

  const ensureConversation = async (): Promise<string> => {
    if (activeConversationId) return activeConversationId;
    const conv = await createNewChat();
    setActiveConversationId(conv.id);
    return conv.id;
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || isStreaming) return;
    notifyUserInteraction();
    if (!text.includes('Attached file (')) {
      const appRes = await executeAppAutomation(text, { speak: autoSpeakRef.current });
      if (appRes?.handled) {
        if (!overrideText) setInput('');
        return;
      }
    }
    if (!isOnline) {
      setErrorMsg(
        'Offline Mode: Sending AI messages requires an internet connection. Cached conversations remain readable.'
      );
      return;
    }

    // Unlock browser AudioContext synchronously inside user gesture for automatic reply voice
    if (autoSpeakRef.current) {
      unlockAudioContext();
    }
    stopVoicePlayback();

    setErrorMsg(null);
    setFailoverNotice(null);
    setSuggestedMemory(null);
    setMemoriesUsed([]);
    if (!overrideText) setInput('');

    const convId = await ensureConversation();
    const bridgeTarget = resolvePcBridgeTarget('/api/pc/command');
    if (bridgeTarget.usingRemoteBridge && settings.pc_control?.enabled !== false) {
      try {
        const recentContext = messages.slice(-8).map((m) => ({
          role: m.role,
          content: m.content,
          intent: m.intent,
        }));
        const pcResult = await api.tryPcCommand(text, 'chat', recentContext);
        if (pcResult && pcResult.handled) {
          const nowIso = new Date().toISOString();
          const userMsg: ChatMessage = {
            id: `local-user-${Date.now()}`,
            conversation_id: convId,
            role: 'user',
            content: text,
            emotion: 'neutral',
            intent: null,
            task_status: null,
            provider_id: null,
            model: null,
            tokens_input: 0,
            tokens_output: 0,
            created_at: nowIso,
          };
          const assistantMsg: ChatMessage = {
            id: `local-pc-${Date.now() + 1}`,
            conversation_id: convId,
            role: 'assistant',
            content: pcResult.bengaliResponse || 'হয়ে গেছে!',
            emotion: pcResult.emotion || 'happy',
            intent: `pc:${pcResult.intent || 'PC_ACTION'}`,
            task_status: pcResult.status,
            provider_id: null,
            model: 'kitsu-pc-bridge',
            tokens_input: 0,
            tokens_output: 0,
            created_at: new Date().toISOString(),
          };
          setMessages((prev) => {
            const next = [...prev, userMsg, assistantMsg];
            void cacheConversationMessages(convId, next);
            return next;
          });
          notifyPcAction(pcResult);
          setPcActionsByMsgId((prev) => ({
            ...prev,
            [assistantMsg.id]: pcResult,
          }));
          setEmotion(pcResult.emotion || 'happy', { durationMs: 6000 });
          if (autoSpeakRef.current && assistantMsg.content) {
            void speakMessage(assistantMsg.content, assistantMsg.emotion);
          }
          return;
        }
      } catch {
        // Fall through to standard chat stream when local bridge cannot process this turn
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);
    setStreamingText('');
    setLiveToolNotice(null);
    setEmotion('thinking', { persistent: true });

    try {
      await streamChatEndpoint(
        '/api/chat/stream',
        { conversationId: convId, message: text, clientTime: getClientTimeContext() },
        controller.signal,
        {
          onUserMessage: (msg) => {
            setMessages((prev) => [...prev, msg]);
          },
          onMemoriesUsed: (mems) => {
            setMemoriesUsed(mems);
          },
          onEmotion: (em) => {
            setEmotion(em, { persistent: true });
          },
          onMoodUpdate: (moodState) => {
            applyCompanionMood(moodState);
          },
          onLiveToolStatus: (statusText) => {
            if (statusText) setLiveToolNotice(statusText);
          },
          onMcpToolEvent: (evt) => {
            setLiveToolNotice(`MCP: ${evt.serverName} · ${evt.toolName} (${evt.status})`);
          },
          onMcpConfirmation: (conf) => {
            setLiveToolNotice(`MCP confirmation required for ${conf.toolName}`);
          },
          onProviderFailover: (info) => {
            setFailoverNotice(`Auto-switched from ${info.fromProvider} to ${info.toProvider}`);
          },
          onDelta: (visible) => {
            setLiveToolNotice(null);
            setStreamingText(visible);
          },
          onDone: (payload) => {
            setMessages((prev) => {
              const next = [...prev, payload.message];
              void cacheConversationMessages(convId, next);
              return next;
            });
            if (Array.isArray(payload.live_infos) && payload.live_infos.length > 0) {
              setLiveInfosByMsgId((prev) => ({
                ...prev,
                [payload.message.id]: payload.live_infos!,
              }));
            }
            if (Array.isArray(payload.mcp_tool_events) && payload.mcp_tool_events.length > 0) {
              setMcpEventsByMsgId((prev) => ({
                ...prev,
                [payload.message.id]: payload.mcp_tool_events!,
              }));
              if (payload.mcp_tool_events.some((e) => e.serverId === 'kitsu-mcp-manager')) {
                void refreshMcpData();
              }
            }
            if (Array.isArray(payload.mcp_confirmations) && payload.mcp_confirmations.length > 0) {
              setMcpConfirmationsByMsgId((prev) => ({
                ...prev,
                [payload.message.id]: payload.mcp_confirmations!,
              }));
            }
            if (payload.pc_action) {
              notifyPcAction(payload.pc_action);
              setPcActionsByMsgId((prev) => ({
                ...prev,
                [payload.message.id]: payload.pc_action!,
              }));
            }
            const actionsToApply =
              Array.isArray(payload.quick_actions) && payload.quick_actions.length > 0
                ? payload.quick_actions
                : payload.quick_action
                  ? [payload.quick_action]
                  : [];
            if (actionsToApply.length > 0) {
              for (const qa of actionsToApply) {
                applyQuickActionCommand(qa);
              }
              setQuickActionsByMsgId((prev) => ({
                ...prev,
                [payload.message.id]: actionsToApply[0],
              }));
            }
            setStreamingText('');
            setEmotion(payload.emotion, { durationMs: 6000 });
            if (payload.mood_state) {
              applyCompanionMood(payload.mood_state);
            }
            if (payload.suggested_memory) {
              setSuggestedMemory(payload.suggested_memory);
            }
            if (payload.memory_saved) {
              void refreshMemories();
            }
            if (autoSpeakRef.current) {
              void speakMessage(payload.message.content, payload.emotion);
            }
            void refreshConversations();
            void refreshUsage();
            if (payload.failover_used) {
              void refreshProviders();
            }
          },
          onError: (err) => {
            setErrorMsg(err);
            setEmotion('sad', { durationMs: 4000 });
          },
        }
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to reach AI provider.');
        setEmotion('sad', { durationMs: 4000 });
      } else {
        setEmotion('neutral', { persistent: true });
      }
    } finally {
      setIsStreaming(false);
      setStreamingText('');
      setFailoverNotice(null);
      setLiveToolNotice(null);
      abortRef.current = null;
    }
  };
  handleSendRef.current = handleSend;

  const handleRegenerate = async () => {
    if (!activeConversationId || isStreaming) return;
    if (!isOnline) {
      setErrorMsg('Offline Mode: Regenerating replies requires an internet connection.');
      return;
    }
    if (autoSpeakRef.current) {
      unlockAudioContext();
    }
    stopVoicePlayback();
    setErrorMsg(null);
    setFailoverNotice(null);
    setMemoriesUsed([]);
    setSuggestedMemory(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);
    setStreamingText('');
    setLiveToolNotice(null);
    setEmotion('thinking', { persistent: true });

    setMessages((prev) => {
      if (prev.length > 0 && prev[prev.length - 1].role === 'assistant') {
        return prev.slice(0, -1);
      }
      return prev;
    });

    try {
      await streamChatEndpoint(
        '/api/chat/regenerate',
        { conversationId: activeConversationId, clientTime: getClientTimeContext() },
        controller.signal,
        {
          onMemoriesUsed: (mems) => setMemoriesUsed(mems),
          onEmotion: (em) => setEmotion(em, { persistent: true }),
          onLiveToolStatus: (statusText) => {
            if (statusText) setLiveToolNotice(statusText);
          },
          onMcpToolEvent: (evt) => {
            setLiveToolNotice(`MCP: ${evt.serverName} · ${evt.toolName} (${evt.status})`);
          },
          onMcpConfirmation: (conf) => {
            setLiveToolNotice(`MCP confirmation required for ${conf.toolName}`);
          },
          onProviderFailover: (info) => {
            setFailoverNotice(`Auto-switched from ${info.fromProvider} to ${info.toProvider}`);
          },
          onDelta: (visible) => {
            setLiveToolNotice(null);
            setStreamingText(visible);
          },
          onDone: (payload) => {
            setMessages((prev) => {
              const next = [...prev, payload.message];
              void cacheConversationMessages(activeConversationId, next);
              return next;
            });
            if (Array.isArray(payload.live_infos) && payload.live_infos.length > 0) {
              setLiveInfosByMsgId((prev) => ({
                ...prev,
                [payload.message.id]: payload.live_infos!,
              }));
            }
            if (Array.isArray(payload.mcp_tool_events) && payload.mcp_tool_events.length > 0) {
              setMcpEventsByMsgId((prev) => ({
                ...prev,
                [payload.message.id]: payload.mcp_tool_events!,
              }));
              if (payload.mcp_tool_events.some((e) => e.serverId === 'kitsu-mcp-manager')) {
                void refreshMcpData();
              }
            }
            if (Array.isArray(payload.mcp_confirmations) && payload.mcp_confirmations.length > 0) {
              setMcpConfirmationsByMsgId((prev) => ({
                ...prev,
                [payload.message.id]: payload.mcp_confirmations!,
              }));
            }
            const actionsToApply =
              Array.isArray(payload.quick_actions) && payload.quick_actions.length > 0
                ? payload.quick_actions
                : payload.quick_action
                  ? [payload.quick_action]
                  : [];
            if (actionsToApply.length > 0) {
              for (const qa of actionsToApply) {
                applyQuickActionCommand(qa);
              }
              setQuickActionsByMsgId((prev) => ({
                ...prev,
                [payload.message.id]: actionsToApply[0],
              }));
            }
            setStreamingText('');
            setEmotion(payload.emotion, { durationMs: 6000 });
            if (autoSpeakRef.current) {
              void speakMessage(payload.message.content, payload.emotion);
            }
            void refreshConversations();
            void refreshUsage();
            if (payload.failover_used) {
              void refreshProviders();
            }
          },
          onError: (err) => {
            setErrorMsg(err);
            setEmotion('sad', { durationMs: 4000 });
          },
        }
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : 'Regeneration failed.');
      }
    } finally {
      setIsStreaming(false);
      setStreamingText('');
      setFailoverNotice(null);
      setLiveToolNotice(null);
      abortRef.current = null;
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setStreamingText('');
    setEmotion('neutral', { persistent: true });
  };

  const handleClear = async () => {
    if (!activeConversationId) return;
    await api.clearConversation(activeConversationId);
    setMessages([]);
    setConfirmClear(false);
    setSuggestedMemory(null);
    setMemoriesUsed([]);
    await refreshConversations();
  };

  const handleCopyMessage = (id: string, content: string) => {
    void navigator.clipboard.writeText(content);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1600);
  };

  const handleSaveSuggestedMemory = async () => {
    if (!suggestedMemory) return;
    try {
      await api.createMemory({
        title: suggestedMemory.title,
        category: suggestedMemory.category,
        content: suggestedMemory.content,
        source_conversation_id: activeConversationId,
        merge_slot: true,
      });
      setSuggestedMemory(null);
      await refreshMemories();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save suggested memory.');
    }
  };

  const handleConfirmChatPcAction = async (
    messageId: string,
    confirmationId: string,
    approved: boolean
  ) => {
    setConfirmingMsgId(messageId);
    try {
      const result = await api.confirmPcAction(confirmationId, approved);
      notifyPcAction({ ...result, confirmationId, requiresConfirmation: false });
      setPcActionsByMsgId((prev) => ({
        ...prev,
        [messageId]: { ...result, requiresConfirmation: false },
      }));
      setEmotion(result.emotion || (approved ? 'happy' : 'neutral'), { durationMs: 4000 });
      if (autoSpeakRef.current && result.bengaliResponse) {
        void speakMessage(result.bengaliResponse, result.emotion || 'happy');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PC action confirmation failed.');
    } finally {
      setConfirmingMsgId(null);
    }
  };

  useEffect(() => {
    if (!lastPcAction?.confirmationId || lastPcAction.requiresConfirmation) return;
    setPcActionsByMsgId((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [msgId, action] of Object.entries(prev)) {
        if (
          action.requiresConfirmation &&
          action.confirmationId === lastPcAction.confirmationId
        ) {
          next[msgId] = { ...lastPcAction, requiresConfirmation: false };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [lastPcAction]);

  const handleResolveMcpConfirmation = async (
    messageId: string,
    confirmationId: string,
    decision: 'approve' | 'reject'
  ) => {
    setConfirmingMcpId(confirmationId);
    setErrorMsg(null);
    try {
      const res = await api.resolveMcpConfirmation(confirmationId, decision);
      const updatedConf = res.confirmation;
      if (updatedConf) {
        setMcpConfirmationsByMsgId((prev) => ({
          ...prev,
          [messageId]: (prev[messageId] || []).map((c) =>
            c.id === confirmationId ? updatedConf : c
          ),
        }));
      }
      const exec = res.execution;
      if (exec && updatedConf) {
        setMcpEventsByMsgId((prev) => ({
          ...prev,
          [messageId]: [
            ...(prev[messageId] || []),
            {
              serverId: updatedConf.serverId,
              serverName: updatedConf.serverName || 'MCP Server',
              toolName: updatedConf.toolName,
              status: exec.ok ? 'success' : decision === 'reject' ? 'rejected' : 'error',
              summary:
                exec.outputText || exec.summary || exec.error || 'Executed after confirmation',
              durationMs: exec.durationMs,
            },
          ],
        }));
      }
      await refreshMcpData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'MCP confirmation update failed.');
    } finally {
      setConfirmingMcpId(null);
    }
  };

  const handleChatScreenHelp = async (mode: 'explain' | 'fix_error' | 'translate' | 'custom') => {
    if (isStreaming || isScreenAssisting) return;
    notifyUserInteraction();
    setScreenModeBarOpen(false);
    if (!isOnline) {
      setErrorMsg('Offline Mode: Screen analysis requires an internet connection.');
      return;
    }
    if (autoSpeakRef.current) {
      unlockAudioContext();
    }
    stopVoicePlayback();
    setErrorMsg(null);

    const typedQuestion = input.trim();
    const convId = await ensureConversation();
    const res = await runScreenAssist({
      mode: typedQuestion && mode === 'explain' ? 'custom' : mode,
      question: typedQuestion || undefined,
      conversationId: convId,
      saveToConversation: true,
    });

    if (res.ok) {
      if (typedQuestion) setInput('');
      if (res.savedMessages && res.savedMessages.length > 0) {
        setMessages((prev) => {
          const next = [...prev, ...res.savedMessages!];
          void cacheConversationMessages(convId, next);
          return next;
        });
      }
      if (autoSpeakRef.current && res.answer) {
        void speakMessage(res.answer, res.emotion || 'happy');
      }
    } else if (res.error) {
      setErrorMsg(res.error);
    }
  };

  const toggleVoiceRecording = () => {
    notifyUserInteraction();
    if (isRecording) {
      stopRecognitionRef.current?.();
      stopRecognitionRef.current = null;
      setIsRecording(false);
      return;
    }
    if (autoSpeakRef.current) {
      unlockAudioContext();
    }
    setErrorMsg(null);
    setIsRecording(true);
    micSubmittedRef.current = false;
    let latestTranscript = '';

    const submitRecognizedText = (raw: string) => {
      const cleaned = raw.trim();
      if (!cleaned || micSubmittedRef.current) return;
      micSubmittedRef.current = true;
      stopRecognitionRef.current?.();
      stopRecognitionRef.current = null;
      setIsRecording(false);
      void handleSendRef.current(cleaned);
    };

    const stop = startSmartVoiceCapture({
      lang: settings.voice.recognitionLang || 'bn-BD',
      transcribeAudio: (payload) => api.transcribeAudio(payload),
      onInterimOrFinal: (text, isFinal) => {
        latestTranscript = text;
        setInput(text);
        if (isFinal && text.trim()) {
          submitRecognizedText(text);
        }
      },
      onTranscribing: (busy) => {
        setIsTranscribingMic(busy);
      },
      onError: (err) => {
        setErrorMsg(err);
        setIsRecording(false);
        setIsTranscribingMic(false);
      },
      onEnd: () => {
        setIsRecording(false);
        setIsTranscribingMic(false);
        stopRecognitionRef.current = null;
        if (latestTranscript.trim()) {
          submitRecognizedText(latestTranscript);
        }
      },
    });
    if (!stop) {
      setIsRecording(false);
    } else {
      stopRecognitionRef.current = stop;
    }
  };

  const activeConv = conversations.find((c) => c.id === activeConversationId);

  return (
    <div className="mx-auto flex h-full min-h-0 md:min-h-[400px] max-w-6xl gap-4 md:gap-5">
      {/* Main Chat Column */}
      <div className="flex flex-1 flex-col rounded-xl border border-[#2C3340] bg-[#1D222B] overflow-hidden min-w-0">
        {/* Chat Subheader */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2C3340] bg-[#161A22] px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="xl:hidden flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#2C3340] bg-[#1D222B] overflow-hidden">
              <KitsuCharacter
                emotion={emotion}
                preferences={{ ...characterPrefs, gentle_floating: 0 }}
                isSpeaking={isSpeaking}
                isListening={isLiveVoiceActive && liveVoiceState === 'listening' && !isMicMuted}
                isInterrupted={liveVoiceState === 'interrupted'}
                mouthLevel={mouthLevel}
                sizePx={30}
                bondLevel={companionMood?.bondLevel}
                moodKind={companionMood?.mood}
                aiActivityState={
                  hasPendingMcpConfirmation
                    ? 'awaiting_approval'
                    : isStreaming || isScreenAssisting
                      ? 'thinking'
                      : 'idle'
                }
              />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-[#E8F0FF] truncate">
                {activeConv?.title || 'New Conversation'}
              </h2>
              <p className="text-xs text-[#8F9BAD] truncate">
                {messages.length} messages · English, বাংলা, Banglish
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPage('mcp')}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mcpServers.some((s) => s.status === 'connected')
                  ? 'border-[#368BFF]/50 bg-[#223552] text-[#E8F0FF] hover:bg-[#2A4266]'
                  : 'border-[#2C3340] bg-[#1D222B] text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
              title="Manage external MCP servers and tool permissions"
            >
              <Plug className="h-3.5 w-3.5 shrink-0 text-[#5BA2FF]" />
              <span>
                {(() => {
                  const count = mcpServers.filter((s) => s.status === 'connected').length;
                  return count > 0 ? `MCP · ${count}` : 'MCP';
                })()}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (isLiveVoiceActive) {
                  endLiveConversation();
                } else {
                  if (isRecording) {
                    stopRecognitionRef.current?.();
                    stopRecognitionRef.current = null;
                    setIsRecording(false);
                  }
                  void startLiveConversation();
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isLiveVoiceActive
                  ? 'border-[#42C98A]/60 bg-[#42C98A]/15 text-[#42C98A]'
                  : 'border-[#368BFF]/50 bg-[#223552] text-[#E8F0FF] hover:bg-[#2A4266]'
              }`}
              title="Start continuous hands-free real-time voice chat with Kitsu"
            >
              {isLiveVoiceActive ? (
                <PhoneOff className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <PhoneCall className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{isLiveVoiceActive ? 'End Live Voice' : 'Live Voice'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !autoSpeak;
                if (next) unlockAudioContext();
                else stopVoicePlayback();
                void updateAppSettings({
                  voice: {
                    ...settings.voice,
                    autoSpeakReplies: next,
                    voiceConversationMode: next,
                    ttsEnabled: next ? true : settings.voice.ttsEnabled,
                  },
                });
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                autoSpeak
                  ? 'border-[#368BFF]/60 bg-[#223552] text-[#E8F0FF]'
                  : 'border-[#2C3340] bg-[#1D222B] text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
              title="Automatically speak every AI reply aloud in Kitsu's voice"
            >
              <Volume2 className="h-3.5 w-3.5 shrink-0" />
              <span>{autoSpeak ? 'Auto-Voice On' : 'Auto-Voice Off'}</span>
            </button>

            <button
              type="button"
              onClick={() => void createNewChat()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>New</span>
            </button>

            {confirmClear ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleClear()}
                  className="rounded-lg bg-[#F06D78] px-3 py-1.5 text-xs font-semibold text-[#111318] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-lg border border-[#2C3340] px-2.5 py-1.5 text-xs text-[#8F9BAD] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                disabled={messages.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-1.5 text-xs font-medium text-[#8F9BAD] hover:text-[#F06D78] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {isLiveVoiceActive && <LiveVoicePanel compact />}

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 && !isStreaming && (
            <div className="flex h-full flex-col items-center justify-center text-center py-12">
              <p className="text-sm font-medium text-[#E8F0FF]">
                Start chatting with Kitsu
              </p>
              <p className="mt-1 max-w-md text-xs text-[#929DAD]">
                Ask for help with coding, writing, desktop workflows, or casual conversation in English, বাংলা, or Banglish.
              </p>
            </div>
          )}

          {messages.map((msg, index) => {
            const isUser = msg.role === 'user';
            const isLastAssistant = !isUser && index === messages.length - 1;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] min-w-0 break-words rounded-xl px-4 py-3 border ${
                    isUser
                      ? 'bg-[#223552] border-[#368BFF]/40 text-[#E8F0FF]'
                      : 'bg-[#161A22] border-[#2C3340] text-[#E8F0FF]'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-4 text-[11px] text-[#8F9BAD]">
                    <span>
                      {isUser ? 'You' : `Kitsu · ${msg.emotion}`}
                    </span>
                    <span className="tabular-nums">
                      {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>

                  {isUser ? (
                    <p className="whitespace-pre-wrap break-words text-[14.5px] leading-relaxed">{msg.content}</p>
                  ) : (
                    <>
                      <MarkdownMessage content={msg.content} />
                      {(quickActionsByMsgId[msg.id] || msg.intent?.startsWith('quick:')) && (() => {
                        const qa = quickActionsByMsgId[msg.id];
                        const rawKind = qa?.kind || msg.intent?.replace(/^quick:/, '') || 'quick_action';
                        const kindLabel = rawKind.replace(/_/g, ' ');
                        const isMemoryAction = rawKind.startsWith('memory_');
                        return (
                          <div className="mt-2.5 rounded-lg border border-[#368BFF]/35 bg-[#111318]/90 px-3 py-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-medium text-[#E8F0FF] capitalize">
                                <Zap className="h-3.5 w-3.5 text-[#5BA2FF]" />
                                <span>Quick Action: {kindLabel}</span>
                              </span>
                              <div className="flex items-center gap-2.5">
                                {isMemoryAction && (
                                  <button
                                    type="button"
                                    onClick={() => setPage('memory')}
                                    className="text-[#5BA2FF] hover:underline cursor-pointer"
                                  >
                                    Open Memory
                                  </button>
                                )}
                                <span className="font-medium text-[#42C98A]">Applied</span>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                      {(pcActionsByMsgId[msg.id] || msg.intent?.startsWith('pc:')) && (() => {
                        const pcAction = pcActionsByMsgId[msg.id];
                        const toolLabel =
                          pcAction?.toolName ||
                          pcAction?.intent ||
                          msg.intent?.replace(/^pc:/, '') ||
                          'PC_ACTION';
                        const status = pcAction?.status || msg.task_status || 'executed';
                        const needsConfirm = Boolean(
                          pcAction?.requiresConfirmation && pcAction?.confirmationId
                        );
                        const rawUrl =
                          typeof pcAction?.data?.url === 'string'
                            ? pcAction.data.url
                            : typeof pcAction?.data?.searchUrl === 'string'
                              ? pcAction.data.searchUrl
                              : '';
                        const safeActionUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : '';
                        const savedFilename =
                          typeof pcAction?.data?.filename === 'string'
                            ? pcAction.data.filename
                            : '';
                        return (
                          <div className="mt-2.5 rounded-lg border border-[#2C3340] bg-[#111318]/90 px-3 py-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-medium text-[#E8F0FF]">
                                {needsConfirm ? (
                                  <ShieldAlert className="h-3.5 w-3.5 text-[#FBBF24]" />
                                ) : (
                                  <Monitor className="h-3.5 w-3.5 text-[#5BA2FF]" />
                                )}
                                <span>PC Action: {toolLabel}</span>
                              </span>
                              <span
                                className={`font-medium capitalize ${
                                  status === 'executed' || status === 'confirmed'
                                    ? 'text-[#42C98A]'
                                    : status === 'pending_confirmation'
                                      ? 'text-[#FBBF24]'
                                      : 'text-[#F06D78]'
                                }`}
                              >
                                {status.replace('_', ' ')}
                              </span>
                            </div>
                            {pcAction && !needsConfirm && pcAction.bengaliResponse !== msg.content && (
                              <p className="mt-1 text-[11px] text-[#929DAD]">
                                {pcAction.bengaliResponse}
                              </p>
                            )}
                            {(() => {
                              const counts =
                                pcAction?.data?.categoryCounts &&
                                typeof pcAction.data.categoryCounts === 'object'
                                  ? Object.entries(
                                      pcAction.data.categoryCounts as Record<string, number>
                                    ).filter(([, n]) => typeof n === 'number' && n > 0)
                                  : [];
                              const audit = pcAction?.data?.audit as
                                | {
                                    reclaimableFormatted?: string;
                                    largeFiles?: Array<{
                                      name: string;
                                      sizeFormatted: string;
                                    }>;
                                    unnecessaryFiles?: Array<{
                                      name: string;
                                      sizeFormatted: string;
                                      reasonBangla: string;
                                    }>;
                                  }
                                | undefined;
                              const largeFiles = Array.isArray(audit?.largeFiles)
                                ? audit!.largeFiles.slice(0, 4)
                                : [];
                              const unnecessaryFiles = Array.isArray(audit?.unnecessaryFiles)
                                ? audit!.unnecessaryFiles.slice(0, 4)
                                : [];

                              const perFolder = Array.isArray(pcAction?.data?.perFolderResults)
                                ? (
                                    pcAction!.data!.perFolderResults as Array<{
                                      folderName: string;
                                      movedCount: number;
                                    }>
                                  ).filter((pf) => pf.movedCount > 0)
                                : [];

                              if (
                                counts.length === 0 &&
                                perFolder.length === 0 &&
                                largeFiles.length === 0 &&
                                unnecessaryFiles.length === 0
                              ) {
                                return null;
                              }
                              return (
                                <div className="mt-2 space-y-1.5 border-t border-[#2C3340] pt-2">
                                  {perFolder.length > 1 && (
                                    <div className="flex flex-wrap gap-2 text-[11px] text-[#929DAD]">
                                      {perFolder.map((pf) => (
                                        <span key={pf.folderName}>
                                          {pf.folderName}:{' '}
                                          <span className="font-mono text-[#42C98A]">
                                            {pf.movedCount}
                                          </span>
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {counts.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                      {counts.map(([cat, count]) => (
                                        <span
                                          key={cat}
                                          className="rounded-md border border-[#343B48] bg-[#191D25] px-2 py-0.5 text-[10px] text-[#E8F0FF]"
                                        >
                                          {cat}: <span className="font-mono text-[#5BA2FF]">{count}</span>
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {(largeFiles.length > 0 || unnecessaryFiles.length > 0) && (
                                    <div className="space-y-1 text-[11px] text-[#929DAD]">
                                      {audit?.reclaimableFormatted && (
                                        <div className="font-medium text-[#F5B74F]">
                                          বড়/অপ্রয়োজনীয় ফাইল ({audit.reclaimableFormatted}):
                                        </div>
                                      )}
                                      {largeFiles.map((lf) => (
                                        <div key={`lf-${lf.name}`} className="truncate">
                                          • বড় ফাইল: <span className="text-[#E8F0FF]">{lf.name}</span> ({lf.sizeFormatted})
                                        </div>
                                      ))}
                                      {unnecessaryFiles.map((uf) => (
                                        <div key={`uf-${uf.name}`} className="truncate">
                                          • {uf.reasonBangla}: <span className="text-[#E8F0FF]">{uf.name}</span> ({uf.sizeFormatted})
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                            {(() => {
                              const rawFiles = Array.isArray(pcAction?.data?.files)
                                ? (pcAction!.data!.files as Array<{
                                    name?: string;
                                    fullPath?: string;
                                    kind?: 'audio' | 'video';
                                    parentFolder?: string;
                                    isDirectory?: boolean;
                                    sizeBytes?: number;
                                  }>)
                                : [];
                              const isListTool =
                                toolLabel === 'LIST_MEDIA_FILES' || toolLabel === 'SEARCH_FILES';
                              if (!isListTool || rawFiles.length === 0) return null;
                              const formatBytes = (bytes?: number) => {
                                if (typeof bytes !== 'number' || bytes <= 0) return '';
                                if (bytes >= 1024 * 1024 * 1024) {
                                  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
                                }
                                if (bytes >= 1024 * 1024) {
                                  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
                                }
                                return `${Math.max(1, Math.round(bytes / 1024))} KB`;
                              };
                              return (
                                <div className="mt-2 max-h-52 space-y-1 overflow-y-auto border-t border-[#2C3340] pt-2 pr-1">
                                  {rawFiles.map((fileItem, fIdx) => {
                                    const sizeText = fileItem.isDirectory
                                      ? 'Folder'
                                      : formatBytes(fileItem.sizeBytes);
                                    const folderHint =
                                      fileItem.parentFolder ||
                                      (fileItem.fullPath
                                        ? fileItem.fullPath.split(/[\\/]/).slice(-2, -1)[0] || ''
                                        : '');
                                    return (
                                      <div
                                        key={`${fileItem.fullPath || fileItem.name || 'file'}-${fIdx}`}
                                        className="flex items-center justify-between gap-2 rounded-md border border-[#2C3340]/80 bg-[#161A22] px-2.5 py-1.5 text-[11px]"
                                      >
                                        <div className="flex min-w-0 items-center gap-2">
                                          {fileItem.kind === 'video' ? (
                                            <Film className="h-3.5 w-3.5 shrink-0 text-[#5BA2FF]" />
                                          ) : fileItem.kind === 'audio' ? (
                                            <Music className="h-3.5 w-3.5 shrink-0 text-[#42C98A]" />
                                          ) : (
                                            <Folder className="h-3.5 w-3.5 shrink-0 text-[#929DAD]" />
                                          )}
                                          <div className="min-w-0">
                                            <div className="truncate font-medium text-[#E8F0FF]">
                                              {fileItem.name || 'Unnamed file'}
                                            </div>
                                            {folderHint && (
                                              <div className="truncate text-[10px] text-[#8F9BAD]">
                                                {folderHint}
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                        {sizeText && (
                                          <span className="shrink-0 font-mono text-[10px] text-[#8F9BAD] tabular-nums">
                                            {sizeText}
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            })()}
                            {(() => {
                              const vaultItems = Array.isArray(pcAction?.data?.items)
                                ? (pcAction!.data!.items as VaultItem[]).slice(0, 4)
                                : [];
                              const isVaultTool =
                                toolLabel === 'SEARCH_VAULT' || toolLabel === 'SCAN_VAULT';
                              if (!isVaultTool && vaultItems.length === 0) return null;
                              return (
                                <div className="mt-2 space-y-2 border-t border-[#2C3340] pt-2">
                                  {vaultItems.length > 0 && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      {vaultItems.map((vItem) => {
                                        const safeImg =
                                          typeof vItem.image_url === 'string' &&
                                          vItem.image_url.startsWith('/api/vault/items/') &&
                                          !vaultImgErrors[vItem.id] &&
                                          vItem.file_exists !== false;
                                        const metaLine = [
                                          vItem.merchant_or_entity || vItem.category,
                                          vItem.amount_text || null,
                                          (vItem.document_date || vItem.captured_at || '').slice(0, 10) || null,
                                        ]
                                          .filter(Boolean)
                                          .join(' · ');
                                        return (
                                          <button
                                            key={vItem.id}
                                            type="button"
                                            onClick={() => setPreviewVaultItem(vItem)}
                                            className="flex items-center gap-2.5 rounded-lg border border-[#2C3340] bg-[#161A22] p-2 text-left hover:border-[#368BFF] cursor-pointer min-w-0"
                                          >
                                            <div className="h-12 w-16 shrink-0 overflow-hidden rounded bg-[#111318] flex items-center justify-center">
                                              {safeImg ? (
                                                <img
                                                  src={vItem.image_url}
                                                  alt={vItem.title || vItem.file_name}
                                                  loading="lazy"
                                                  referrerPolicy="no-referrer"
                                                  onError={() =>
                                                    setVaultImgErrors((prev) => ({
                                                      ...prev,
                                                      [vItem.id]: true,
                                                    }))
                                                  }
                                                  className="h-full w-full object-cover"
                                                />
                                              ) : (
                                                <Images className="h-4 w-4 text-[#5BA2FF]/70" />
                                              )}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                              <div className="truncate text-[11.5px] font-medium text-[#E8F0FF]">
                                                {vItem.title || vItem.file_name}
                                              </div>
                                              <div className="truncate text-[10.5px] text-[#8F9BAD] tabular-nums">
                                                {metaLine}
                                              </div>
                                              {vItem.match_reason && (
                                                <div className="truncate text-[10px] text-[#5BA2FF]">
                                                  {vItem.match_reason}
                                                </div>
                                              )}
                                            </div>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setToolsTab('vault');
                                        setPage('tools');
                                      }}
                                      className="inline-flex items-center gap-1 rounded-md border border-[#368BFF]/50 bg-[#223552] px-2.5 py-1 text-[11px] font-medium text-[#E8F0FF] hover:bg-[#2A4266] cursor-pointer"
                                    >
                                      <Images className="h-3 w-3" />
                                      <span>Open Photo Vault</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })()}
                            {(() => {
                              const rawVid =
                                typeof pcAction?.data?.videoId === 'string'
                                  ? pcAction.data.videoId
                                  : '';
                              const ytVideoId = /^[A-Za-z0-9_-]{11}$/.test(rawVid) ? rawVid : '';
                              if (!ytVideoId) return null;
                              const ytTitle =
                                typeof pcAction?.data?.title === 'string'
                                  ? pcAction.data.title
                                  : 'YouTube Video';
                              const openedLocally = pcAction?.data?.openedLocally === true;
                              const autoShow = Boolean(pcAction?.data?.autoPlay) && !openedLocally;
                              const showInlinePlayer = inlineYoutubePlayers[msg.id] ?? autoShow;
                              return (
                                <div className="mt-2 space-y-2 border-t border-[#2C3340] pt-2">
                                  <div className="flex items-center justify-between gap-2 rounded-md border border-[#2C3340] bg-[#161A22] px-2.5 py-1.5">
                                    <div className="flex min-w-0 items-center gap-2">
                                      <Film className="h-3.5 w-3.5 shrink-0 text-[#5BA2FF]" />
                                      <span className="truncate text-[11px] font-medium text-[#E8F0FF]">
                                        {ytTitle}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setInlineYoutubePlayers((prev) => ({
                                          ...prev,
                                          [msg.id]: !showInlinePlayer,
                                        }))
                                      }
                                      className="inline-flex shrink-0 items-center gap-1 rounded border border-[#368BFF]/50 bg-[#223552] px-2 py-0.5 text-[10.5px] font-medium text-[#E8F0FF] hover:bg-[#2A4266] cursor-pointer"
                                    >
                                      {showInlinePlayer ? (
                                        <>
                                          <X className="h-3 w-3" />
                                          <span>Hide Player</span>
                                        </>
                                      ) : (
                                        <>
                                          <Play className="h-3 w-3" />
                                          <span>Play Inline</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                  {showInlinePlayer && (
                                    <div className="overflow-hidden rounded-lg border border-[#2C3340] bg-black">
                                      <iframe
                                        src={`https://www.youtube.com/embed/${ytVideoId}?autoplay=1&rel=0`}
                                        title={ytTitle}
                                        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                                        allowFullScreen
                                        className="aspect-video w-full border-0"
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                            {(() => {
                              const draftText =
                                typeof pcAction?.data?.draftText === 'string'
                                  ? pcAction.data.draftText.trim()
                                  : '';
                              if (!draftText) return null;
                              const targetWin =
                                typeof pcAction?.data?.targetWindow === 'string'
                                  ? pcAction.data.targetWindow
                                  : '';
                              const langLabel =
                                pcAction?.data?.language === 'english'
                                  ? 'English'
                                  : pcAction?.data?.language === 'bangla'
                                    ? 'বাংলা'
                                    : '';
                              const ctxLabel =
                                typeof pcAction?.data?.contextKind === 'string'
                                  ? pcAction.data.contextKind
                                  : '';
                              const metaLine = [targetWin, langLabel, ctxLabel]
                                .filter(Boolean)
                                .join(' · ');
                              const draftCopyKey = `draft-${msg.id}`;
                              const typedLocally = pcAction?.data?.typedLocally;
                              return (
                                <div className="mt-2 space-y-2 border-t border-[#2C3340] pt-2">
                                  <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3 space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="min-w-0">
                                        <div className="text-[11px] font-semibold text-[#E8F0FF]">
                                          Smart Context Draft
                                        </div>
                                        {metaLine && (
                                          <div className="truncate text-[10.5px] text-[#8F9BAD]">
                                            {metaLine}
                                          </div>
                                        )}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void navigator.clipboard.writeText(draftText);
                                          setCopiedId(draftCopyKey);
                                          window.setTimeout(() => setCopiedId(null), 1600);
                                        }}
                                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#343B48] bg-[#222630] px-2.5 py-1 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                                      >
                                        {copiedId === draftCopyKey ? (
                                          <>
                                            <Check className="h-3 w-3 text-[#42C98A]" />
                                            <span>Copied</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="h-3 w-3 text-[#5BA2FF]" />
                                            <span>Copy Draft</span>
                                          </>
                                        )}
                                      </button>
                                    </div>
                                    <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words font-sans text-[12.5px] leading-relaxed text-[#E8F0FF]">
                                      {draftText}
                                    </pre>
                                    {typedLocally === true && (
                                      <div className="text-[10.5px] font-medium text-[#42C98A]">
                                        Typed directly into target app
                                      </div>
                                    )}
                                    {typedLocally === false && (
                                      <div className="text-[10.5px] text-[#8F9BAD]">
                                        Ready to paste with Copy Draft, or connect Windows / Local Bridge to auto-type
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })()}
                            {(safeActionUrl || savedFilename) && (
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                {safeActionUrl && (
                                  <a
                                    href={safeActionUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 rounded-md border border-[#368BFF]/50 bg-[#223552] px-2.5 py-1 text-[11px] font-medium text-[#E8F0FF] hover:bg-[#2A4266]"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    <span>Open in Browser</span>
                                  </a>
                                )}
                                {savedFilename && (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-[#42C98A]/40 bg-[#42C98A]/10 px-2 py-0.5 text-[11px] text-[#42C98A]">
                                    <Download className="h-3 w-3" />
                                    <span>{savedFilename}</span>
                                  </span>
                                )}
                              </div>
                            )}
                            {needsConfirm && pcAction?.confirmationId && (
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={confirmingMsgId === msg.id}
                                  onClick={() =>
                                    void handleConfirmChatPcAction(
                                      msg.id,
                                      pcAction.confirmationId!,
                                      true
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md bg-[#42C98A] px-2.5 py-1 text-[11px] font-semibold text-[#111318] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                                >
                                  <Check className="h-3 w-3" />
                                  <span>Approve & Run</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={confirmingMsgId === msg.id}
                                  onClick={() =>
                                    void handleConfirmChatPcAction(
                                      msg.id,
                                      pcAction.confirmationId!,
                                      false
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-[#F06D78]/50 bg-[#F06D78]/10 px-2.5 py-1 text-[11px] font-medium text-[#F06D78] hover:bg-[#F06D78]/20 disabled:opacity-50 cursor-pointer"
                                >
                                  <X className="h-3 w-3" />
                                  <span>Cancel</span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      {Array.isArray(liveInfosByMsgId[msg.id]) &&
                        liveInfosByMsgId[msg.id].map((item, idx) =>
                          item.kind === 'weather' && item.weather.ok ? (
                            <div
                              key={`${msg.id}-w-${idx}`}
                              className="mt-2.5 rounded-lg border border-[#368BFF]/35 bg-[#111318]/90 px-3 py-2.5 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-[#E8F0FF]">
                                  <CloudSun className="h-3.5 w-3.5 text-[#5BA2FF]" />
                                  <span>
                                    Live Weather · {item.weather.location}
                                    {item.weather.country ? `, ${item.weather.country}` : ''}
                                  </span>
                                </span>
                                <span className="font-semibold text-[#42C98A]">
                                  {item.weather.temperatureC}°C · {item.weather.conditionBn}
                                </span>
                              </div>
                              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#929DAD]">
                                <span>Feels like: {item.weather.feelsLikeC}°C</span>
                                <span>Humidity: {item.weather.humidityPct}%</span>
                                <span>Wind: {item.weather.windKmh} km/h</span>
                                <span>Source: {item.weather.source}</span>
                              </div>
                            </div>
                          ) : item.kind === 'news' && item.news.ok && item.news.articles.length > 0 ? (
                            <div
                              key={`${msg.id}-n-${idx}`}
                              className="mt-2.5 rounded-lg border border-[#368BFF]/35 bg-[#111318]/90 px-3 py-2.5 text-xs"
                            >
                              <div className="mb-1.5 flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-[#E8F0FF]">
                                  <Newspaper className="h-3.5 w-3.5 text-[#5BA2FF]" />
                                  <span>
                                    Live News · {item.news.query || item.news.topic}
                                  </span>
                                </span>
                                <span className="text-[11px] text-[#929DAD]">
                                  {item.news.providerLabel}
                                </span>
                              </div>
                              <div className="space-y-1.5">
                                {item.news.articles.slice(0, 5).map((art, aIdx) => {
                                  const safeUrl = /^https?:\/\//i.test(art.url) ? art.url : '';
                                  return (
                                    <div key={`${msg.id}-art-${aIdx}`} className="flex items-start justify-between gap-2 text-[11.5px]">
                                      {safeUrl ? (
                                        <a
                                          href={safeUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="text-[#9AC5FF] hover:text-[#E8F0FF] hover:underline line-clamp-1"
                                        >
                                          {aIdx + 1}. {art.title}
                                        </a>
                                      ) : (
                                        <span className="text-[#E8F0FF]">
                                          {aIdx + 1}. {art.title}
                                        </span>
                                      )}
                                      <span className="shrink-0 text-[10.5px] text-[#8F9BAD]">
                                        {art.source}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ) : null
                        )}
                      {Array.isArray(mcpEventsByMsgId[msg.id]) &&
                        mcpEventsByMsgId[msg.id].length > 0 && (
                          <div className="mt-2.5 space-y-1.5">
                            {mcpEventsByMsgId[msg.id].map((evt, idx) => (
                              <div
                                key={`${msg.id}-mcp-${idx}`}
                                className="rounded-lg border border-[#2C3340] bg-[#111318]/90 px-3 py-2 text-xs"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 font-medium text-[#E8F0FF]">
                                    <Plug className="h-3.5 w-3.5 text-[#5BA2FF]" />
                                    <span>
                                      {evt.serverName} · {evt.toolName}
                                    </span>
                                  </span>
                                  <span
                                    className={`font-mono text-[11px] ${
                                      evt.status === 'success' || evt.status === 'approved'
                                        ? 'text-[#42C98A]'
                                        : evt.status === 'pending_confirmation'
                                          ? 'text-[#EAB308]'
                                          : 'text-[#F06D78]'
                                    }`}
                                  >
                                    {evt.status}
                                    {typeof evt.durationMs === 'number' ? ` · ${evt.durationMs}ms` : ''}
                                  </span>
                                </div>
                                {evt.summary && (
                                  <p className="mt-1 whitespace-pre-wrap break-words text-[11px] text-[#929DAD] line-clamp-4">
                                    {evt.summary}
                                  </p>
                                )}
                                {evt.serverId === 'kitsu-mcp-manager' && (
                                  <button
                                    type="button"
                                    onClick={() => setPage('mcp')}
                                    className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#79B4FF] hover:text-[#A9CEFF] transition-colors"
                                  >
                                    Open Connect
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      {Array.isArray(mcpConfirmationsByMsgId[msg.id]) &&
                        mcpConfirmationsByMsgId[msg.id].length > 0 && (
                          <div className="mt-2.5 space-y-2">
                            {mcpConfirmationsByMsgId[msg.id].map((conf) => (
                              <div
                                key={conf.id}
                                className="rounded-lg border border-[#EAB308]/45 bg-[#EAB308]/10 px-3 py-2.5 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#E8F0FF]">
                                    <ShieldAlert className="h-3.5 w-3.5 text-[#EAB308]" />
                                    <span>MCP Confirmation · {conf.toolName}</span>
                                  </span>
                                  <span className="font-mono text-[11px] text-[#EAB308]">
                                    {conf.status}
                                  </span>
                                </div>
                                <p className="mt-1 text-[11px] text-[#B8C4D6]">
                                  {conf.reason}
                                </p>
                                <pre className="mt-1.5 max-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded border border-[#2C3340] bg-[#111318] px-2 py-1 font-mono text-[10.5px] text-[#929DAD]">
                                  {conf.argumentsJson || '{}'}
                                </pre>
                                {conf.status === 'pending' && (
                                  <div className="mt-2 flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={confirmingMcpId === conf.id}
                                      onClick={() =>
                                        void handleResolveMcpConfirmation(msg.id, conf.id, 'approve')
                                      }
                                      className="inline-flex items-center gap-1 rounded-md bg-[#42C98A] px-2.5 py-1 text-[11px] font-semibold text-[#111318] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                                    >
                                      <Check className="h-3 w-3" />
                                      <span>Approve &amp; Run</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={confirmingMcpId === conf.id}
                                      onClick={() =>
                                        void handleResolveMcpConfirmation(msg.id, conf.id, 'reject')
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-[#F06D78]/50 bg-[#F06D78]/10 px-2.5 py-1 text-[11px] font-medium text-[#F06D78] hover:bg-[#F06D78]/20 disabled:opacity-50 cursor-pointer"
                                    >
                                      <X className="h-3 w-3" />
                                      <span>Reject</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                    </>
                  )}

                  {!isUser && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-3 border-t border-[#2C3340]/70 pt-2 text-xs text-[#8F9BAD]">
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(msg.id, msg.content)}
                        className="inline-flex items-center gap-1 hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
                      >
                        {copiedId === msg.id ? (
                          <Check className="h-3.5 w-3.5 text-[#42C98A]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (isSpeaking || isSynthesizingVoice) {
                            stopVoicePlayback();
                          } else {
                            unlockAudioContext();
                            void speakMessage(msg.content, msg.emotion);
                          }
                        }}
                        className="inline-flex items-center gap-1 hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
                      >
                        {isSpeaking || isSynthesizingVoice ? (
                          <VolumeX className="h-3.5 w-3.5 text-[#F06D78]" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {isSynthesizingVoice
                            ? 'Preparing...'
                            : isSpeaking
                              ? 'Stop Voice'
                              : 'Speak'}
                        </span>
                      </button>

                      {isLastAssistant && !isStreaming && (
                        <button
                          type="button"
                          onClick={() => void handleRegenerate()}
                          className="inline-flex items-center gap-1 hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Regenerate</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {isStreaming && (
            <div className="flex flex-col items-start">
              <div className="max-w-[85%] min-w-0 break-words rounded-xl border border-[#2C3340] bg-[#161A22] px-4 py-3 text-[#E8F0FF]">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-[#5BA2FF]">
                  <span>Kitsu · {liveToolNotice || 'thinking...'}</span>
                  {failoverNotice && (
                    <span className="text-[#E8F0FF]">· {failoverNotice}</span>
                  )}
                </div>
                {streamingText ? (
                  <MarkdownMessage content={streamingText} />
                ) : (
                  <div className="text-sm text-[#8F9BAD]">
                    {liveToolNotice || 'Formulating response...'}
                  </div>
                )}
              </div>
            </div>
          )}

          {suggestedMemory && (
            <div className="rounded-xl border border-[#368BFF]/50 bg-[#263C5B]/60 p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-[#5BA2FF] flex items-center gap-1.5">
                    <Brain className="h-3.5 w-3.5" />
                    <span>Save Suggested Memory?</span>
                  </div>
                  <div className="mt-1 text-sm font-medium text-[#E8F0FF]">
                    {suggestedMemory.title}
                  </div>
                  <div className="mt-0.5 text-xs text-[#929DAD]">{suggestedMemory.content}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleSaveSuggestedMemory()}
                    className="rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                  >
                    Approve & Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setSuggestedMemory(null)}
                    className="rounded-lg border border-[#343B48] px-3 py-1.5 text-xs text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          )}

          {(errorMsg || voiceError) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F06D78]/50 bg-[#F06D78]/10 px-4 py-3 text-xs text-[#F06D78]">
              <span>{errorMsg || voiceError}</span>
              <div className="flex items-center gap-2 shrink-0">
                {errorMsg && !isStreaming && messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleRegenerate()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#F06D78]/40 bg-[#191D25] px-2.5 py-1 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Retry</span>
                  </button>
                )}
                {voiceError && !errorMsg && (
                  <button
                    type="button"
                    onClick={() => {
                      clearVoiceError();
                      unlockAudioContext();
                      void updateAppSettings({
                        voice: {
                          ...settings.voice,
                          voiceEngine: 'browser_tts',
                          ttsEnabled: true,
                        },
                      });
                    }}
                    className="rounded-md border border-[#F06D78]/40 bg-[#191D25] px-2.5 py-1 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Switch to Offline Voice
                  </button>
                )}
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Input Composer */}
        <div className="border-t border-[#2C3340] bg-[#161A22] p-2.5 sm:p-4">
          {companionMood && (companionMood.isAngry || companionMood.isSulky) && !isStreaming && (
            <div
              className={`mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                companionMood.isAngry
                  ? 'border-[#F06D78]/40 bg-[#F06D78]/10 text-[#F06D78]'
                  : 'border-[#F5B14C]/40 bg-[#F5B14C]/10 text-[#F5B14C]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <span className="font-semibold">{companionMood.moodLabelBangla}</span>
                {companionMood.moodTriggerReason && (
                  <span className="ml-2 text-[#E8F0FF]/80">
                    — {companionMood.moodTriggerReason}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  'সরি কিৎসু, রাগ করো না~',
                  'তুমি তো খুব মিষ্টি!',
                  'চলো এক কাপ চা খাবে?',
                ].map((sweetLine) => (
                  <button
                    key={sweetLine}
                    type="button"
                    onClick={() => void handleSend(sweetLine)}
                    className="rounded-md border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-[11px] text-[#E8F0FF] hover:border-[#5BA2FF] cursor-pointer"
                  >
                    {sweetLine}
                  </button>
                ))}
              </div>
            </div>
          )}

          {screenModeBarOpen && (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#368BFF]/40 bg-[#1D222B] px-3 py-2 text-xs">
              <span className="text-[#8F9BAD]">
                {input.trim()
                  ? `Analyze screen with your question: "${input.trim().slice(0, 40)}"`
                  : 'Choose how Kitsu should help with your screen:'}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleChatScreenHelp(input.trim() ? 'custom' : 'explain')}
                  className="rounded-md bg-[#368BFF] px-2.5 py-1 text-[11px] font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                >
                  {input.trim() ? 'Analyze Screen' : 'Explain Screen'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleChatScreenHelp('fix_error')}
                  className="rounded-md border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                >
                  Fix Error
                </button>
                <button
                  type="button"
                  onClick={() => void handleChatScreenHelp('translate')}
                  className="rounded-md border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                >
                  Translate
                </button>
                <button
                  type="button"
                  onClick={() => setScreenModeBarOpen(false)}
                  className="rounded-md px-2 py-1 text-[11px] text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-end gap-2 sm:gap-2.5"
          >
            <button
              type="button"
              onClick={toggleVoiceRecording}
              disabled={isTranscribingMic}
              className={`flex h-11 w-11 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer disabled:opacity-60 ${
                isRecording
                  ? 'border-[#F06D78] bg-[#F06D78]/20 text-[#F06D78]'
                  : 'border-[#2C3340] bg-[#1D222B] text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
              title={
                isTranscribingMic
                  ? 'Transcribing speech...'
                  : isRecording
                    ? 'Stop voice input & send'
                    : 'Start voice input'
              }
            >
              {isRecording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => setScreenModeBarOpen((v) => !v)}
              disabled={isStreaming || isScreenAssisting}
              className={`flex h-11 w-11 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                screenModeBarOpen || isScreenAssisting
                  ? 'border-[#368BFF] bg-[#263C5B] text-[#5BA2FF]'
                  : 'border-[#2C3340] bg-[#1D222B] text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
              title={isScreenAssisting ? 'Reading screen...' : 'Analyze current screen with Kitsu'}
            >
              <Monitor className="h-4 w-4" />
            </button>

            <textarea
              rows={2}
              value={input}
              onFocus={() => notifyUserInteraction()}
              onChange={(e) => {
                notifyUserInteraction();
                setInput(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                isOnline
                  ? 'Message Kitsu in English, বাংলা, or Banglish...'
                  : 'Offline Mode — Cached chat readable; reconnect to send messages'
              }
              className="min-w-0 flex-1 resize-none rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] placeholder:text-[#8F9BAD]/60 focus:border-[#368BFF] focus:outline-none"
            />

            {isStreaming ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex h-11 sm:h-10 items-center gap-1.5 rounded-lg bg-[#F06D78] px-3.5 sm:px-4 text-xs font-semibold text-[#111318] hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() || !isOnline}
                className="inline-flex h-11 sm:h-10 items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 sm:px-4 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Send</span>
              </button>
            )}
          </form>
        </div>
      </div>

      {/* Right Companion Side Panel */}
      <aside className="hidden xl:flex w-72 shrink-0 flex-col gap-4 self-start xl:sticky xl:top-0">
        <div className="flex flex-col items-center rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 text-center">
          <KitsuCharacter
            emotion={emotion}
            preferences={characterPrefs}
            isSpeaking={isSpeaking}
            isListening={isLiveVoiceActive && liveVoiceState === 'listening' && !isMicMuted}
            isInterrupted={liveVoiceState === 'interrupted'}
            mouthLevel={mouthLevel}
            sizePx={180}
            bondLevel={companionMood?.bondLevel}
            moodKind={companionMood?.mood}
            aiActivityState={
              hasPendingMcpConfirmation
                ? 'awaiting_approval'
                : isStreaming || isScreenAssisting
                  ? 'thinking'
                  : 'idle'
            }
            onInteractClick={() => setEmotion('happy', { durationMs: 2500 })}
          />
          <div className="mt-2 text-xs text-[#8F9BAD]">
            Expression: <span className="font-medium text-[#E8F0FF]">{emotion}</span>
          </div>
        </div>

        <div className="flex flex-col rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 max-h-64">
          <div className="flex items-center justify-between border-b border-[#2C3340] pb-2.5 shrink-0">
            <h3 className="text-xs font-semibold text-[#E8F0FF]">Memories Referenced</h3>
            <span className="text-xs text-[#8F9BAD] tabular-nums">{memoriesUsed.length}</span>
          </div>
          {memoriesUsed.length === 0 ? (
            <p className="mt-3 text-xs text-[#8F9BAD] leading-relaxed">
              Relevant saved memories appear here when used to personalize Kitsu&apos;s answer.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-[#2C3340] overflow-y-auto pr-1 min-h-0">
              {memoriesUsed.map((m) => (
                <li key={m.id} className="py-2.5">
                  <div className="text-xs font-medium text-[#E8F0FF]">{m.title}</div>
                  <div className="mt-0.5 text-[11px] text-[#8F9BAD]">{m.content}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      {previewVaultItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setPreviewVaultItem(null)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#2C3340] bg-[#161A22]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#2C3340] px-4 py-3">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-[#E8F0FF]">
                  {previewVaultItem.title || previewVaultItem.file_name}
                </h3>
                <p className="truncate text-[11px] text-[#8F9BAD] tabular-nums">
                  {[
                    previewVaultItem.category,
                    previewVaultItem.merchant_or_entity || null,
                    previewVaultItem.amount_text || null,
                    (previewVaultItem.document_date || previewVaultItem.captured_at || '').slice(
                      0,
                      10
                    ) || null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewVaultItem(null)}
                className="rounded-lg border border-[#2C3340] p-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-1 items-center justify-center overflow-auto bg-[#111318] p-4">
              {typeof previewVaultItem.image_url === 'string' &&
              previewVaultItem.image_url.startsWith('/api/vault/items/') &&
              !vaultImgErrors[previewVaultItem.id] ? (
                <img
                  src={previewVaultItem.image_url}
                  alt={previewVaultItem.title || previewVaultItem.file_name}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setVaultImgErrors((prev) => ({ ...prev, [previewVaultItem.id]: true }))
                  }
                  className="max-h-[58vh] w-auto rounded-lg object-contain"
                />
              ) : (
                <div className="py-12 text-center text-xs text-[#8F9BAD]">
                  Preview unavailable ({previewVaultItem.file_name})
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2C3340] px-4 py-3 text-xs">
              <span className="truncate text-[11px] text-[#929DAD] max-w-md">
                {previewVaultItem.summary || previewVaultItem.file_name}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {previewVaultItem.file_exists !== false && (
                  <button
                    type="button"
                    onClick={() => void api.openVaultItemInOs(previewVaultItem.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3 py-1.5 text-xs text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-[#5BA2FF]" />
                    <span>Open on PC</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setPreviewVaultItem(null);
                    setToolsTab('vault');
                    setPage('tools');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                >
                  <Images className="h-3.5 w-3.5" />
                  <span>Open Photo Vault</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
