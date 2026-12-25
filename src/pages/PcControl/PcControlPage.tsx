import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  BatteryCharging,
  Camera,
  Check,
  Copy,
  Cpu,
  FolderOpen,
  FolderPlus,
  HardDrive,
  History,
  Keyboard,
  Mic,
  MicOff,
  Monitor,
  MousePointerClick,
  OctagonAlert,
  Play,
  Power,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import { KitsuCharacter } from '../../components/character/KitsuCharacter';
import { api } from '../../services/apiClient';
import { CursorStudioPanel } from './CursorStudioPanel';
import {
  clearLocalBridgeConfig,
  getLocalBridgeConfig,
  isMobileOrTouchDevice,
  isRunningOnLocalDesktopHost,
  saveLocalBridgeConfig,
  validateLoopbackBridgeUrl,
} from '../../services/pcControl/localBridgeClient';
import {
  getSpeechCapabilities,
  startSmartVoiceCapture,
  startSpeechRecognition,
  unlockAudioContext,
} from '../../services/voice/voiceEngine';
import { useKitsu } from '../../store/KitsuContext';
import type {
  PcActionRecord,
  PcAppEntry,
  PcControlCommandResponse,
  PcRecoveryOption,
  PcSystemSnapshot,
} from '../../types/kitsu';

type PcTab = 'system' | 'apps' | 'files' | 'automation';

const SAMPLE_COMMANDS = [
  'আমার হয়ে বস/স্যারকে একটা ছুটির মেসেজ লিখে টাইপ করে দাও।',
  'Kitsu, Chrome চালু করো।',
  'আমার Downloads ফোল্ডার গুছিয়ে দাও।',
  'Downloads এ বড় ও অপ্রয়োজনীয় ফাইল খুঁজে দেখাও।',
  'আমার কম্পিউটারের RAM কত ব্যবহার হচ্ছে?',
  'Volume কমিয়ে দাও।',
];

interface StorageFindingUi {
  name: string;
  fullPath: string;
  parentDir: string;
  relativePath: string;
  category: string;
  sizeBytes: number;
  sizeFormatted: string;
  reasonCode: string;
  reasonLabel: string;
  reasonBangla: string;
}

interface StorageAuditUi {
  ok: boolean;
  folderPath?: string;
  folderName?: string;
  totalFilesScanned: number;
  totalSizeBytes: number;
  totalSizeFormatted: string;
  largeThresholdMb: number;
  categoryBreakdown: Array<{
    category: string;
    count: number;
    totalBytes: number;
    totalSizeFormatted: string;
  }>;
  largeFiles: StorageFindingUi[];
  unnecessaryFiles: StorageFindingUi[];
  reclaimableBytes: number;
  reclaimableFormatted: string;
}

interface OrganizeSummaryUi {
  folderPath?: string;
  movedCount: number;
  skippedCount?: number;
  skippedPartialCount?: number;
  skippedLockedCount?: number;
  categoryCounts?: Record<string, number>;
  perFolderResults?: Array<{
    folderName: string;
    movedCount: number;
  }>;
  summary?: string[];
  isPreview?: boolean;
}

const RISK_BADGE: Record<'low' | 'medium' | 'high', string> = {
  low: 'border-[#42C98A]/40 bg-[#42C98A]/10 text-[#42C98A]',
  medium: 'border-[#F5B74F]/40 bg-[#F5B74F]/10 text-[#F5B74F]',
  high: 'border-[#F06D78]/40 bg-[#F06D78]/10 text-[#F06D78]',
};

export function PcControlPage() {
  const {
    emotion,
    setEmotion,
    isSpeaking,
    mouthLevel,
    characterPrefs,
    settings,
    updateAppSettings,
    speakMessage,
    stopVoicePlayback,
    setPage,
    setSettingsTab,
    setToolsTab,
    notifyPcAction,
    pendingPcConfirmation,
  } = useKitsu();

  const [activeTab, setActiveTab] = useState<PcTab>('system');
  const [commandInput, setCommandInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isWakeListening, setIsWakeListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [kitsuReply, setKitsuReply] = useState<string>(
    'হ্যালো! বলো, তোমার Windows পিসিতে এখন কী কাজ করে দিতে হবে?'
  );
  const [lastResult, setLastResult] = useState<PcControlCommandResponse | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PcControlCommandResponse | null>(null);

  const [snapshot, setSnapshot] = useState<PcSystemSnapshot | null>(null);
  const [volumePct, setVolumePct] = useState<number | null>(null);
  const [volumeMuted, setVolumeMuted] = useState<boolean>(false);
  const [runningApps, setRunningApps] = useState<
    Array<{ pid: number; name: string; windowTitle: string }>
  >([]);
  const [installedApps, setInstalledApps] = useState<PcAppEntry[]>([]);
  const [appSearch, setAppSearch] = useState('');

  const [fileQuery, setFileQuery] = useState('');
  const [fileExt, setFileExt] = useState('');
  const [fileFolder, setFileFolder] = useState('Downloads');
  const [newFolderName, setNewFolderName] = useState('');
  const [fileResults, setFileResults] = useState<
    Array<{ name: string; fullPath: string; isDirectory: boolean; sizeBytes: number }>
  >([]);
  const [organizeSummary, setOrganizeSummary] = useState<OrganizeSummaryUi | null>(null);
  const [storageAudit, setStorageAudit] = useState<StorageAuditUi | null>(null);

  const [latestScreenshot, setLatestScreenshot] = useState<string | null>(null);
  const [ocrText, setOcrText] = useState<string | null>(null);
  const [visionAnalysis, setVisionAnalysis] = useState<string | null>(null);

  const [typeText, setTypeText] = useState('');
  const [mouseX, setMouseX] = useState('400');
  const [mouseY, setMouseY] = useState('400');
  const [smartPrompt, setSmartPrompt] = useState('');
  const [smartLang, setSmartLang] = useState<'auto' | 'bangla' | 'english'>('auto');
  const [smartTargetApp, setSmartTargetApp] = useState('');
  const [copiedSmartDraft, setCopiedSmartDraft] = useState(false);

  const [history, setHistory] = useState<PcActionRecord[]>([]);

  const isLocalHost = isRunningOnLocalDesktopHost();
  const isTouchDevice = isMobileOrTouchDevice();
  const [bridgeAdmin, setBridgeAdmin] = useState<{
    enabled: boolean;
    token: string;
    allowedOrigins: string[];
  } | null>(null);
  const [showBridgeToken, setShowBridgeToken] = useState(false);
  const [remoteBridgeCfg, setRemoteBridgeCfg] = useState(() => getLocalBridgeConfig());
  const [bridgeUrlDraft, setBridgeUrlDraft] = useState(remoteBridgeCfg.url);
  const [bridgeTokenDraft, setBridgeTokenDraft] = useState(remoteBridgeCfg.token);
  const [bridgeStatus, setBridgeStatus] = useState<{
    connected: boolean;
    message: string;
  }>({
    connected: isLocalHost,
    message: isLocalHost
      ? 'Connected directly to local desktop host'
      : remoteBridgeCfg.enabled
        ? 'Checking paired Windows Local Bridge...'
        : 'Bridge not paired (PWA sandbox cannot directly control OS)',
  });

  const stopPttRef = useRef<(() => void) | null>(null);
  const stopWakeRef = useRef<(() => void) | null>(null);
  const wakeActiveRef = useRef(false);
  const lastTranscriptRef = useRef('');

  const speechCaps = getSpeechCapabilities();
  const wakeWordEnabled = Boolean(settings.pc_control?.wakeWordEnabled);
  const wakeWord = (settings.pc_control?.wakeWord || 'kitsu').trim().toLowerCase();

  const canQueryPcApi = isLocalHost || remoteBridgeCfg.enabled;

  const refreshStatusAndHistory = useCallback(async () => {
    if (!canQueryPcApi) return;
    try {
      const [statusRes, histRes] = await Promise.all([api.getPcStatus(), api.getPcHistory(40)]);
      setSnapshot(statusRes.snapshot);
      setRunningApps(statusRes.runningApps || []);
      if (statusRes.volume?.ok) {
        if (typeof statusRes.volume.volumePct === 'number') setVolumePct(statusRes.volume.volumePct);
        if (typeof statusRes.volume.muted === 'boolean') setVolumeMuted(statusRes.volume.muted);
      }
      setHistory(histRes.actions || []);
      if (!isLocalHost) {
        setBridgeStatus({
          connected: true,
          message: `Paired with Windows host (${statusRes.snapshot.hostname})`,
        });
      }
    } catch (err) {
      if (!isLocalHost) {
        setBridgeStatus({
          connected: false,
          message:
            err instanceof Error
              ? err.message
              : 'Unable to reach Windows Local Bridge on loopback.',
        });
      }
    }
  }, [canQueryPcApi, isLocalHost]);

  const refreshApps = useCallback(
    async (query = '') => {
      if (!canQueryPcApi) return;
      try {
        const res = await api.getPcApps(query);
        setInstalledApps(res.installedApps || []);
        setRunningApps(res.runningApps || []);
      } catch {
        // ignore app scan failures
      }
    },
    [canQueryPcApi]
  );

  useEffect(() => {
    if (!isLocalHost) return;
    api
      .getPcBridgeInfo()
      .then((res) => setBridgeAdmin(res.bridge))
      .catch(() => setBridgeAdmin(null));
  }, [isLocalHost]);

  useEffect(() => {
    if (!canQueryPcApi) return;
    void refreshStatusAndHistory();
    void refreshApps('');
    const timer = window.setInterval(() => {
      void refreshStatusAndHistory();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [canQueryPcApi, refreshStatusAndHistory, refreshApps]);

  const handleToggleHostBridge = async (enabled: boolean) => {
    try {
      const res = await api.updatePcBridgeConfig({ enabled });
      setBridgeAdmin(res.bridge);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Failed to update Local Bridge.');
    }
  };

  const handleRotateHostBridgeToken = async () => {
    try {
      const res = await api.updatePcBridgeConfig({ rotateToken: true });
      setBridgeAdmin(res.bridge);
      setShowBridgeToken(true);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Failed to rotate pairing token.');
    }
  };

  const handlePairRemoteBridge = async (e: React.FormEvent) => {
    e.preventDefault();
    setVoiceError(null);
    const urlCheck = validateLoopbackBridgeUrl(bridgeUrlDraft);
    if (!urlCheck.valid || !urlCheck.normalized) {
      setBridgeStatus({
        connected: false,
        message: urlCheck.error || 'Invalid loopback URL.',
      });
      return;
    }
    if (!bridgeTokenDraft.trim()) {
      setBridgeStatus({
        connected: false,
        message: 'Pairing token from Windows Kitsu app is required.',
      });
      return;
    }

    try {
      const ping = await api.pingPcBridge(urlCheck.normalized, bridgeTokenDraft);
      const saved = saveLocalBridgeConfig({
        enabled: true,
        url: urlCheck.normalized,
        token: bridgeTokenDraft,
      });
      setRemoteBridgeCfg(saved);
      setBridgeStatus({
        connected: true,
        message: `Paired securely with ${ping.hostname} (${ping.platform})`,
      });
    } catch (err) {
      setBridgeStatus({
        connected: false,
        message:
          err instanceof Error
            ? err.message
            : 'Bridge pairing failed. Confirm Kitsu Desktop is running with Remote Bridge enabled.',
      });
    }
  };

  const handleDisconnectRemoteBridge = () => {
    clearLocalBridgeConfig();
    const cleared = getLocalBridgeConfig();
    setRemoteBridgeCfg(cleared);
    setBridgeStatus({
      connected: false,
      message: 'Disconnected from Windows Local Bridge.',
    });
  };

  const applyCommandResponse = useCallback(
    async (res: PcControlCommandResponse, shouldSpeak = true) => {
      setLastResult(res);
      setKitsuReply(res.bengaliResponse);
      setEmotion(res.emotion || (res.ok ? 'happy' : 'sad'), { durationMs: 4200 });
      notifyPcAction(res);

      if (res.requiresConfirmation && res.confirmationId) {
        setPendingConfirm(res);
      } else {
        setPendingConfirm(null);
      }

      if (res.toolName === 'TAKE_SCREENSHOT' && res.data?.filename) {
        setLatestScreenshot(String(res.data.filename));
        setOcrText(null);
        setVisionAnalysis(null);
      }
      if (res.toolName === 'SEARCH_FILES' && Array.isArray(res.data?.files)) {
        setFileResults(
          res.data.files as Array<{
            name: string;
            fullPath: string;
            isDirectory: boolean;
            sizeBytes: number;
          }>
        );
      }
      if (
        (res.toolName === 'ORGANIZE_FOLDER' || res.toolName === 'AUDIT_FOLDER_STORAGE') &&
        res.data
      ) {
        const auditData = res.data.audit as StorageAuditUi | undefined;
        if (auditData && typeof auditData === 'object' && auditData.ok) {
          setStorageAudit(auditData);
        }
        if (res.toolName === 'ORGANIZE_FOLDER') {
          const isPreview = Boolean(res.data.dryRun);
          const count = isPreview
            ? Number(res.data.previewCount ?? 0)
            : Number(res.data.movedCount ?? 0);
          setOrganizeSummary({
            folderPath: typeof res.data.folderPath === 'string' ? res.data.folderPath : undefined,
            movedCount: Number.isFinite(count) ? count : 0,
            skippedCount:
              typeof res.data.skippedCount === 'number' ? res.data.skippedCount : undefined,
            skippedPartialCount:
              typeof res.data.skippedPartialCount === 'number'
                ? res.data.skippedPartialCount
                : undefined,
            skippedLockedCount:
              typeof res.data.skippedLockedCount === 'number'
                ? res.data.skippedLockedCount
                : undefined,
            categoryCounts:
              res.data.categoryCounts && typeof res.data.categoryCounts === 'object'
                ? (res.data.categoryCounts as Record<string, number>)
                : {},
            perFolderResults: Array.isArray(res.data.perFolderResults)
              ? (res.data.perFolderResults as Array<{ folderName: string; movedCount: number }>)
              : undefined,
            summary: Array.isArray(res.data.summary) ? (res.data.summary as string[]) : [],
            isPreview,
          });
        }
      }
      if (res.toolName === 'EXTRACT_SCREEN_OCR' && typeof res.data?.text === 'string') {
        setOcrText(res.data.text);
      }
      if (res.toolName === 'ANALYZE_SCREENSHOT' && typeof res.data?.analysis === 'string') {
        setVisionAnalysis(res.data.analysis);
      }

      if (shouldSpeak && settings.voice.autoSpeakReplies !== false && res.bengaliResponse) {
        void speakMessage(res.bengaliResponse, res.emotion || 'happy');
      }

      await refreshStatusAndHistory();
    },
    [notifyPcAction, refreshStatusAndHistory, setEmotion, settings.voice.autoSpeakReplies, speakMessage]
  );

  useEffect(() => {
    setPendingConfirm((prev) => {
      if (!prev?.confirmationId) return prev;
      if (
        !pendingPcConfirmation ||
        pendingPcConfirmation.confirmationId !== prev.confirmationId ||
        !pendingPcConfirmation.requiresConfirmation
      ) {
        return null;
      }
      return prev;
    });
  }, [pendingPcConfirmation]);

  const executeVoiceOrTextCommand = useCallback(
    async (text: string, source: 'voice' | 'ui' = 'voice') => {
      const cleaned = text.trim();
      if (!cleaned) return;
      unlockAudioContext();
      setBusy(true);
      setVoiceError(null);
      try {
        const res = await api.runPcCommand(cleaned, source);
        await applyCommandResponse(res, true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'PC command failed.';
        setVoiceError(msg);
        setKitsuReply('ওহ! কমান্ডটা চালাতে একটু সমস্যা হয়েছে।');
        setEmotion('sad');
      } finally {
        setBusy(false);
      }
    },
    [applyCommandResponse, setEmotion]
  );

  const runDirectTool = useCallback(
    async (toolName: string, parameters: Record<string, unknown> = {}) => {
      unlockAudioContext();
      setBusy(true);
      setVoiceError(null);
      try {
        const res = await api.runPcToolDirect(toolName, parameters, 'ui');
        await applyCommandResponse(res, true);
      } catch (err) {
        setVoiceError(err instanceof Error ? err.message : 'Action failed.');
      } finally {
        setBusy(false);
      }
    },
    [applyCommandResponse]
  );

  const handleRecoveryOption = useCallback(
    async (opt: PcRecoveryOption) => {
      if (opt.kind === 'navigate' && opt.navigatePage) {
        if (opt.navigatePage === 'settings') {
          setSettingsTab(
            opt.navigateTab === 'api'
              ? 'api'
              : opt.navigateTab === 'permissions'
                ? 'permissions'
                : 'general'
          );
          setPage('settings');
          return;
        }
        if (opt.navigatePage === 'tools' && opt.navigateTab === 'pc_control') {
          setToolsTab('pc_control');
          setPage('tools');
          return;
        }
        setPage(opt.navigatePage);
        return;
      }
      if (opt.toolName) {
        await runDirectTool(opt.toolName, opt.parameters || {});
      }
    },
    [runDirectTool, setPage, setSettingsTab, setToolsTab]
  );

  const handleConfirmDecision = async (approved: boolean) => {
    if (!pendingConfirm?.confirmationId) return;
    unlockAudioContext();
    setBusy(true);
    const confirmationId = pendingConfirm.confirmationId;
    try {
      const res = await api.confirmPcAction(confirmationId, approved);
      await applyCommandResponse({ ...res, confirmationId, requiresConfirmation: false }, true);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Confirmation failed.');
      setPendingConfirm(null);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEmergencyStop = async () => {
    unlockAudioContext();
    const nextActive = !snapshot?.emergencyStopped;
    if (nextActive) {
      stopVoicePlayback();
    }
    const res = await api.setPcEmergencyStop(nextActive);
    setPendingConfirm(null);
    setKitsuReply(
      res.emergencyStopped
        ? 'জরুরি স্টপ চালু হয়েছে! সব অটোমেশন ও ভয়েস অ্যাকশন থামানো হয়েছে।'
        : 'জরুরি স্টপ বন্ধ হয়েছে! এখন আবার নিরাপদভাবে কমান্ড দিতে পারো।'
    );
    setEmotion(res.emergencyStopped ? 'caring' : 'happy', { durationMs: 3600 });
    await refreshStatusAndHistory();
  };

  const handlePushToTalkToggle = () => {
    unlockAudioContext();
    if (isListening) {
      stopPttRef.current?.();
      stopPttRef.current = null;
      setIsListening(false);
      return;
    }

    if (!speechCaps.sttSupported) {
      setVoiceError(
        'এই ব্রাউজার/পরিবেশে সরাসরি মাইক্রোফোন STT সাপোর্ট নেই; নিচের বাংলা ইনপুট বক্স বা কুইক কমান্ড ব্যবহার করতে পারো।'
      );
      return;
    }

    lastTranscriptRef.current = '';
    setVoiceError(null);
    setIsListening(true);

    let submitted = false;
    const stopFn = startSmartVoiceCapture({
      lang: settings.voice.recognitionLang || 'bn-BD',
      transcribeAudio: (payload) => api.transcribeAudio(payload),
      onInterimOrFinal: (transcript, isFinal) => {
        lastTranscriptRef.current = transcript;
        setCommandInput(transcript);
        if (isFinal && transcript.trim() && !submitted) {
          submitted = true;
          stopPttRef.current?.();
          stopPttRef.current = null;
          setIsListening(false);
          void executeVoiceOrTextCommand(transcript, 'voice');
        }
      },
      onError: (err) => {
        setVoiceError(err);
        setIsListening(false);
      },
      onEnd: () => {
        setIsListening(false);
        stopPttRef.current = null;
        if (lastTranscriptRef.current.trim() && !submitted) {
          submitted = true;
          void executeVoiceOrTextCommand(lastTranscriptRef.current.trim(), 'voice');
        }
      },
    });
    stopPttRef.current = stopFn;
  };

  // Optional opt-in wake word ("Kitsu") continuous loop — disabled by default unless user consents
  useEffect(() => {
    wakeActiveRef.current = wakeWordEnabled && !isListening && !snapshot?.emergencyStopped;
    if (!wakeActiveRef.current || !speechCaps.sttSupported) {
      stopWakeRef.current?.();
      stopWakeRef.current = null;
      setIsWakeListening(false);
      return;
    }

    let cancelled = false;
    const launchLoop = () => {
      if (cancelled || !wakeActiveRef.current) return;
      setIsWakeListening(true);
      const stop = startSpeechRecognition({
        lang: settings.voice.recognitionLang || 'bn-BD',
        onInterimOrFinal: (transcript, isFinal) => {
          if (!isFinal || !transcript.trim()) return;
          const lower = transcript.toLowerCase();
          if (
            lower.includes(wakeWord) ||
            transcript.includes('কিৎসু') ||
            transcript.includes('কিটসু')
          ) {
            setCommandInput(transcript);
            void executeVoiceOrTextCommand(transcript, 'voice');
          }
        },
        onError: () => {
          setIsWakeListening(false);
        },
        onEnd: () => {
          setIsWakeListening(false);
          if (!cancelled && wakeActiveRef.current) {
            window.setTimeout(launchLoop, 450);
          }
        },
      });
      stopWakeRef.current = stop;
    };

    launchLoop();
    return () => {
      cancelled = true;
      stopWakeRef.current?.();
      stopWakeRef.current = null;
      setIsWakeListening(false);
    };
  }, [
    wakeWordEnabled,
    wakeWord,
    isListening,
    snapshot?.emergencyStopped,
    speechCaps.sttSupported,
    settings.voice.recognitionLang,
    executeVoiceOrTextCommand,
  ]);

  const emergencyActive = Boolean(snapshot?.emergencyStopped);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      {/* Secure Windows Local Bridge Status & Pairing */}
      <section className="rounded-xl border border-[#343B48] bg-[#191D25] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#E8F0FF]">
              <ShieldCheck
                className={`h-4 w-4 shrink-0 ${
                  bridgeStatus.connected ? 'text-[#42C98A]' : 'text-[#F5B74F]'
                }`}
              />
              <span>Windows PC Control · Local Bridge Security</span>
            </div>
            <p className="text-xs text-[#929DAD]">{bridgeStatus.message}</p>
          </div>

          {isLocalHost && bridgeAdmin && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleToggleHostBridge(!bridgeAdmin.enabled)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  bridgeAdmin.enabled
                    ? 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                    : 'border-[#343B48] bg-[#222630] text-[#929DAD] hover:text-[#E8F0FF]'
                }`}
              >
                {bridgeAdmin.enabled ? 'PWA Bridge Enabled' : 'Enable PWA Bridge'}
              </button>
              <button
                type="button"
                onClick={() => setShowBridgeToken((v) => !v)}
                className="rounded-lg border border-[#343B48] bg-[#222630] px-3 py-1.5 text-xs text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
              >
                {showBridgeToken ? 'Hide Pairing Token' : 'Show Pairing Token'}
              </button>
              <button
                type="button"
                onClick={() => void handleRotateHostBridgeToken()}
                className="rounded-lg border border-[#343B48] bg-[#222630] px-3 py-1.5 text-xs text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
              >
                Rotate Token
              </button>
              <button
                type="button"
                onClick={() => setToolsTab('mobile_remote')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#368BFF]/50 bg-[#223552] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#2c4469] cursor-pointer"
              >
                <Smartphone className="h-3.5 w-3.5 text-[#5BA2FF]" />
                <span>Mobile Remote (Wi-Fi)</span>
              </button>
            </div>
          )}
        </div>

        {isLocalHost && bridgeAdmin && showBridgeToken && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#343B48] bg-[#111318] px-3 py-2 text-xs">
            <div className="min-w-0">
              <span className="text-[#929DAD]">Loopback Pairing Token: </span>
              <code className="font-mono text-[#5BA2FF] break-all">{bridgeAdmin.token}</code>
            </div>
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(bridgeAdmin.token)}
              className="rounded border border-[#343B48] bg-[#222630] px-2.5 py-1 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer shrink-0"
            >
              Copy Token
            </button>
          </div>
        )}

        {!isLocalHost && (
          <div className="space-y-2.5 border-t border-[#343B48] pt-3">
            {isTouchDevice ? (
              <p className="text-xs text-[#929DAD] leading-relaxed">
                Android and mobile browsers cannot directly control Windows system APIs. Install the Kitsu PWA on your Windows 10/11 PC and run the local companion service to control that PC.
              </p>
            ) : (
              <form
                onSubmit={(e) => void handlePairRemoteBridge(e)}
                className="grid grid-cols-1 gap-2 sm:grid-cols-12"
              >
                <input
                  type="url"
                  value={bridgeUrlDraft}
                  onChange={(e) => setBridgeUrlDraft(e.target.value)}
                  placeholder="http://127.0.0.1:3000"
                  aria-label="Local Windows bridge URL"
                  className="sm:col-span-4 rounded-lg border border-[#343B48] bg-[#111318] px-3 py-2 font-mono text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
                <input
                  type="password"
                  value={bridgeTokenDraft}
                  onChange={(e) => setBridgeTokenDraft(e.target.value)}
                  placeholder="Paste Windows pairing token..."
                  aria-label="Bridge pairing token"
                  className="sm:col-span-5 rounded-lg border border-[#343B48] bg-[#111318] px-3 py-2 font-mono text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
                <div className="sm:col-span-3 flex items-center gap-2">
                  <button
                    type="submit"
                    className="flex-1 rounded-lg bg-[#368BFF] px-3 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap"
                  >
                    Pair Bridge
                  </button>
                  {remoteBridgeCfg.enabled && (
                    <button
                      type="button"
                      onClick={handleDisconnectRemoteBridge}
                      className="rounded-lg border border-[#343B48] bg-[#222630] px-2.5 py-2 text-xs text-[#929DAD] hover:text-[#F06D78] cursor-pointer"
                    >
                      Unpair
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        )}
      </section>

      {/* Top Voice Command Bar + Emergency Stop */}
      <section className="rounded-xl border border-[#343B48] bg-[#222630] p-4 md:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#343B48] bg-[#2B3240]">
              <Monitor className="h-5 w-5 text-[#368BFF]" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
                Voice Windows PC Control
              </h2>
              <p className="text-xs text-[#929DAD]">
                Natural Bangladeshi Bengali voice commands with 3-tier safety confirmation
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void updateAppSettings({
                  pc_control: {
                    ...(settings.pc_control || {
                      enabled: true,
                      wakeWordEnabled: false,
                      wakeWord: 'kitsu',
                      allowScreenVisionUpload: false,
                      logRetentionDays: 30,
                    }),
                    wakeWordEnabled: !wakeWordEnabled,
                  },
                })
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                wakeWordEnabled
                  ? 'border-[#368BFF] bg-[#2B3240] text-[#E8F0FF]'
                  : 'border-[#343B48] bg-[#191D25] text-[#929DAD] hover:text-[#E8F0FF]'
              }`}
              title="Opt-in local microphone wake-word detection for 'Kitsu'"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#5BA2FF]" />
              <span>
                Wake Word (&quot;Kitsu&quot;): {wakeWordEnabled ? (isWakeListening ? 'Listening' : 'On') : 'Off'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleToggleEmergencyStop()}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                emergencyActive
                  ? 'border-[#42C98A]/60 bg-[#42C98A]/15 text-[#42C98A] hover:bg-[#42C98A]/25'
                  : 'border-[#F06D78]/60 bg-[#F06D78]/15 text-[#F06D78] hover:bg-[#F06D78]/25'
              }`}
            >
              <OctagonAlert className="h-4 w-4" />
              <span>{emergencyActive ? 'Resume Automation' : 'Emergency Stop'}</span>
            </button>
          </div>
        </div>

        {/* Interactive Kitsu Voice Stage + Push-to-Talk */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-center">
          <div className="lg:col-span-4 flex items-center gap-3 rounded-xl border border-[#343B48] bg-[#191D25] p-3">
            <div className="shrink-0">
              <KitsuCharacter
                emotion={emotion}
                isSpeaking={isSpeaking}
                mouthLevel={mouthLevel}
                preferences={{ ...characterPrefs, gentle_floating: 0 }}
                sizePx={96}
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center gap-2 text-[11px] font-medium text-[#929DAD]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#42C98A]" />
                <span>{emergencyActive ? 'Emergency Stop Active' : 'Safe Guard Ready'}</span>
              </div>
              <p className="text-xs leading-relaxed text-[#E8F0FF]">{kitsuReply}</p>
              {lastResult && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[10px] font-mono tabular-nums text-[#929DAD]">
                  <span
                    className={`uppercase font-medium ${
                      lastResult.riskLevel === 'high'
                        ? 'text-[#F06D78]'
                        : lastResult.riskLevel === 'medium'
                          ? 'text-[#F5B74F]'
                          : 'text-[#42C98A]'
                    }`}
                  >
                    {lastResult.riskLevel} risk
                  </span>
                  <span>·</span>
                  <span>{lastResult.intent}</span>
                  <span>·</span>
                  <span>{lastResult.usedAiRouter ? 'AI router' : 'Local'}</span>
                  {typeof lastResult.durationMs === 'number' && (
                    <>
                      <span>·</span>
                      <span>{lastResult.durationMs}ms</span>
                    </>
                  )}
                  {typeof lastResult.attempts === 'number' && lastResult.attempts > 1 && (
                    <>
                      <span>·</span>
                      <span className="text-[#F5B74F]">{lastResult.attempts} attempts</span>
                    </>
                  )}
                  {lastResult.fallbackUsed && (
                    <>
                      <span>·</span>
                      <span className="text-[#5BA2FF]">
                        Auto-fallback from {lastResult.fallbackFromTool}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-8 space-y-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void executeVoiceOrTextCommand(commandInput, 'ui');
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <button
                type="button"
                onClick={handlePushToTalkToggle}
                disabled={busy || emergencyActive}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                  isListening
                    ? 'bg-[#F06D78] text-[#E8F0FF]'
                    : 'bg-[#368BFF] text-[#E8F0FF] hover:bg-[#5BA2FF]'
                } disabled:opacity-50`}
              >
                {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                <span>{isListening ? 'Stop Mic' : 'Push to Talk (বাংলা)'}</span>
              </button>

              <input
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder='বলো বা লেখো: "Kitsu, Chrome চালু করো" বা "RAM কত ব্যবহার হচ্ছে?"'
                className="w-full sm:w-auto sm:min-w-[220px] sm:flex-1 rounded-lg border border-[#343B48] bg-[#111318] px-3 py-2.5 text-xs text-[#E8F0FF] placeholder:text-[#929DAD]/70 focus:border-[#368BFF] focus:outline-none"
              />

              <button
                type="submit"
                disabled={busy || !commandInput.trim() || emergencyActive}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#2B3240] px-4 py-2.5 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Send className="h-3.5 w-3.5 text-[#5BA2FF]" />
                <span>{busy ? 'Running...' : 'Run'}</span>
              </button>
            </form>

            {/* Quick Bangladeshi Bengali sample voice phrases */}
            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_COMMANDS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  disabled={busy || emergencyActive}
                  onClick={() => {
                    setCommandInput(sample);
                    void executeVoiceOrTextCommand(sample, 'voice');
                  }}
                  className="rounded-lg border border-[#343B48] bg-[#191D25] px-2.5 py-1 text-[11px] text-[#929DAD] hover:border-[#368BFF]/60 hover:text-[#E8F0FF] disabled:opacity-50 cursor-pointer"
                >
                  {sample}
                </button>
              ))}
            </div>

            {voiceError && (
              <p className="text-xs text-[#F06D78]">{voiceError}</p>
            )}
          </div>
        </div>

        {/* Smart Error Recovery & Fallback Suggestions */}
        {lastResult && !lastResult.ok && lastResult.recovery && (
          <div className="rounded-xl border border-[#F06D78]/45 bg-[#1B1619] p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 text-xs font-medium text-[#F06D78]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{lastResult.recovery.labelBangla}</span>
                  <span className="font-mono text-[10px] text-[#8F9BAD]">
                    · {lastResult.recovery.code}
                  </span>
                </div>
                <p className="text-xs text-[#E8F0FF]/90">
                  {lastResult.recovery.diagnosisBangla}
                </p>
                <p className="text-[11px] text-[#A5B2C6]">
                  {lastResult.recovery.suggestedHintBangla}
                </p>
              </div>
            </div>

            {lastResult.recovery.options.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {lastResult.recovery.options.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={busy}
                    title={opt.description}
                    onClick={() => void handleRecoveryOption(opt)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                      opt.kind === 'retry_tool'
                        ? 'bg-[#368BFF] text-white hover:bg-[#2B7AE8]'
                        : 'border border-[#2C3340] bg-[#161A22] text-[#E8F0FF] hover:border-[#368BFF]/60'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Pending Confirmation Banner for MEDIUM / HIGH Risk Actions */}
        {pendingConfirm && (
          <div className="space-y-3 rounded-xl border border-[#F5B74F]/60 bg-[#F5B74F]/10 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-[#F5B74F] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-[#E8F0FF]">
                    অনুমতি প্রয়োজন ({pendingConfirm.riskLevel.toUpperCase()} Risk · {pendingConfirm.toolName})
                  </div>
                  <p className="text-xs text-[#E8F0FF]/90">
                    {pendingConfirm.confirmPromptBangla || pendingConfirm.bengaliResponse}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmDecision(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>হ্যাঁ, করো (Approve)</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmDecision(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#222630] px-3.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:border-[#F06D78] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5 text-[#F06D78]" />
                  <span>বাতিল (Cancel)</span>
                </button>
              </div>
            </div>
            {typeof pendingConfirm.data?.draftText === 'string' &&
              pendingConfirm.data.draftText.trim() && (
                <div className="rounded-lg border border-[#343B48] bg-[#161A22] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#929DAD]">
                      Draft Preview ·{' '}
                      {String(pendingConfirm.data?.targetWindow || 'Active App')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(
                          String(pendingConfirm.data?.draftText || '')
                        );
                        setCopiedSmartDraft(true);
                        window.setTimeout(() => setCopiedSmartDraft(false), 1600);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-[#343B48] bg-[#222630] px-2 py-1 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                    >
                      <Copy className="h-3 w-3 text-[#5BA2FF]" />
                      <span>{copiedSmartDraft ? 'Copied' : 'Copy Draft'}</span>
                    </button>
                  </div>
                  <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-[#E8F0FF]">
                    {String(pendingConfirm.data.draftText)}
                  </pre>
                </div>
              )}
          </div>
        )}
      </section>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'system' as PcTab, label: 'System & Screen', icon: Cpu },
            { id: 'apps' as PcTab, label: 'Apps & Windows', icon: AppWindow },
            { id: 'files' as PcTab, label: 'Safe Files', icon: FolderOpen },
            { id: 'automation' as PcTab, label: 'Automation & History', icon: History },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-[#368BFF] bg-[#2B3240] text-[#E8F0FF]'
                    : 'border-[#343B48] bg-[#222630] text-[#929DAD] hover:text-[#E8F0FF]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 text-[#5BA2FF]" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            void refreshStatusAndHistory();
            void refreshApps(appSearch);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#222630] px-3 py-1.5 text-xs text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh Live Metrics</span>
        </button>
      </div>

      {/* TAB 1: SYSTEM & SCREEN */}
      {activeTab === 'system' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[#343B48] bg-[#222630] p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs text-[#929DAD]">
                  <Cpu className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>CPU Usage</span>
                </div>
                <div className="font-mono text-lg font-semibold text-[#E8F0FF] tabular-nums">
                  {snapshot ? `${snapshot.cpuUsagePct}%` : '—'}
                </div>
                <div className="text-[11px] text-[#929DAD]">
                  {snapshot ? `${snapshot.cpuCores} cores · ${snapshot.platform}` : 'Loading...'}
                </div>
              </div>

              <div className="rounded-xl border border-[#343B48] bg-[#222630] p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs text-[#929DAD]">
                  <Activity className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>RAM Usage</span>
                </div>
                <div className="font-mono text-lg font-semibold text-[#E8F0FF] tabular-nums">
                  {snapshot ? `${snapshot.ramUsagePct}%` : '—'}
                </div>
                <div className="text-[11px] text-[#929DAD] tabular-nums">
                  {snapshot ? `${snapshot.ramUsedGb} / ${snapshot.ramTotalGb} GB` : 'Loading...'}
                </div>
              </div>

              <div className="rounded-xl border border-[#343B48] bg-[#222630] p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs text-[#929DAD]">
                  <HardDrive className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>Disk Storage</span>
                </div>
                <div className="font-mono text-lg font-semibold text-[#E8F0FF] tabular-nums">
                  {snapshot ? `${snapshot.diskFreeGb} GB free` : '—'}
                </div>
                <div className="text-[11px] text-[#929DAD] tabular-nums">
                  {snapshot ? `${snapshot.diskUsagePct}% of ${snapshot.diskTotalGb} GB` : 'Loading...'}
                </div>
              </div>

              <div className="rounded-xl border border-[#343B48] bg-[#222630] p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs text-[#929DAD]">
                  <BatteryCharging className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>Battery</span>
                </div>
                <div className="font-mono text-lg font-semibold text-[#E8F0FF] tabular-nums">
                  {snapshot?.batteryPct !== null && snapshot?.batteryPct !== undefined
                    ? `${snapshot.batteryPct}%`
                    : 'AC Power'}
                </div>
                <div className="text-[11px] text-[#929DAD]">
                  {snapshot?.batteryCharging ? 'Charging' : 'System Power'}
                </div>
              </div>

              <div className="rounded-xl border border-[#343B48] bg-[#222630] p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs text-[#929DAD]">
                  <Wifi className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>Network</span>
                </div>
                <div className="text-sm font-semibold text-[#E8F0FF]">
                  {snapshot?.networkOnline ? 'Connected' : 'Offline'}
                </div>
                <div className="text-[11px] text-[#929DAD] truncate">
                  {snapshot?.networkInterfaces?.[0]?.ip || 'No active adapter'}
                </div>
              </div>

              <div className="rounded-xl border border-[#343B48] bg-[#222630] p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs text-[#929DAD]">
                  <Volume2 className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>Audio Output</span>
                </div>
                <div className="font-mono text-lg font-semibold text-[#E8F0FF] tabular-nums">
                  {volumeMuted ? 'Muted' : volumePct !== null ? `${volumePct}%` : 'Ready'}
                </div>
                <div className="text-[11px] text-[#929DAD]">Windows / Host Audio</div>
              </div>
            </div>

            {/* Volume & Power Quick Controls */}
            <section className="rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-3">
              <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                Volume & Power Actions
              </h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void runDirectTool('VOLUME_CONTROL', { action: 'down', amount: 10 })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#2B3240] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>Volume -10%</span>
                </button>
                <button
                  type="button"
                  onClick={() => void runDirectTool('VOLUME_CONTROL', { action: 'up', amount: 10 })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#2B3240] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>Volume +10%</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runDirectTool('VOLUME_CONTROL', { action: volumeMuted ? 'unmute' : 'mute' })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#2B3240] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                >
                  <VolumeX className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>{volumeMuted ? 'Unmute' : 'Mute'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void runDirectTool('SYSTEM_POWER', { action: 'lock' })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 py-2 text-xs font-medium text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
                >
                  <Power className="h-3.5 w-3.5" />
                  <span>Lock Screen (Confirm)</span>
                </button>
                <button
                  type="button"
                  onClick={() => void runDirectTool('SYSTEM_POWER', { action: 'sleep' })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 py-2 text-xs font-medium text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
                >
                  <Power className="h-3.5 w-3.5" />
                  <span>Sleep (Confirm)</span>
                </button>
              </div>
            </section>
          </div>

          {/* Screen Awareness Card */}
          <div className="lg:col-span-5">
            <section className="rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-3 h-full">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                  Screen Awareness
                </h3>
                <span className="text-[11px] text-[#929DAD]">Local-first · Opt-in Vision</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void runDirectTool('TAKE_SCREENSHOT', {})}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>Take Local Screenshot</span>
                </button>
                <button
                  type="button"
                  onClick={() => void runDirectTool('GET_ACTIVE_WINDOW', {})}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#2B3240] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                >
                  <AppWindow className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>Active Window</span>
                </button>
              </div>

              {latestScreenshot ? (
                <div className="space-y-2.5 pt-1">
                  <img
                    src={`/api/pc/screenshots/${encodeURIComponent(latestScreenshot)}`}
                    alt="Captured local desktop screenshot"
                    className="w-full rounded-lg border border-[#343B48] bg-[#111318] object-contain max-h-56"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void runDirectTool('EXTRACT_SCREEN_OCR', { filename: latestScreenshot })
                      }
                      className="rounded-lg border border-[#343B48] bg-[#2B3240] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                    >
                      Read Text (Local OCR)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runDirectTool('ANALYZE_SCREENSHOT', { filename: latestScreenshot })
                      }
                      className="rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 py-1.5 text-xs font-medium text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
                    >
                      Analyze with AI Vision (Confirm)
                    </button>
                  </div>
                  {ocrText && (
                    <div className="rounded-lg border border-[#343B48] bg-[#191D25] p-2.5 text-xs text-[#E8F0FF]">
                      <div className="text-[11px] font-medium text-[#929DAD] mb-1">Local OCR</div>
                      {ocrText}
                    </div>
                  )}
                  {visionAnalysis && (
                    <div className="rounded-lg border border-[#368BFF]/40 bg-[#191D25] p-2.5 text-xs text-[#E8F0FF]">
                      <div className="text-[11px] font-medium text-[#5BA2FF] mb-1">AI Vision</div>
                      {visionAnalysis}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#929DAD] py-4">
                  Screenshots save strictly locally inside Kitsu&apos;s data directory and are never uploaded unless you confirm an AI Vision request.
                </p>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: APPS & WINDOWS */}
      {activeTab === 'apps' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                Installed Applications ({installedApps.length})
              </h3>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void refreshApps(appSearch);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={appSearch}
                onChange={(e) => setAppSearch(e.target.value)}
                placeholder="Search app (Chrome, Notepad, VS Code...)"
                className="min-w-0 flex-1 rounded-lg border border-[#343B48] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#368BFF] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            </form>
            <div className="max-h-72 overflow-y-auto divide-y divide-[#343B48]">
              {installedApps.length === 0 ? (
                <p className="py-4 text-xs text-[#929DAD]">No matching applications discovered.</p>
              ) : (
                installedApps.slice(0, 30).map((app) => (
                  <div
                    key={`${app.name}-${app.executablePath}`}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#E8F0FF] truncate">{app.name}</div>
                      <div className="font-mono text-[10px] text-[#929DAD] truncate">
                        {app.executablePath}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void runDirectTool('OPEN_APPLICATION', { application: app.name })}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#343B48] bg-[#2B3240] px-2.5 py-1 text-[11px] font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer shrink-0"
                    >
                      <Play className="h-3 w-3 text-[#42C98A]" />
                      <span>Open</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
              Running Windows & Processes ({runningApps.length})
            </h3>
            <div className="max-h-80 overflow-y-auto divide-y divide-[#343B48]">
              {runningApps.map((proc) => (
                <div
                  key={`${proc.pid}-${proc.name}`}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#E8F0FF] truncate">
                      {proc.windowTitle || proc.name}
                    </div>
                    <div className="font-mono text-[10px] text-[#929DAD]">
                      {proc.name} · PID {proc.pid}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void runDirectTool('MANAGE_WINDOW', {
                          action: 'minimize',
                          application: proc.name,
                        })
                      }
                      className="rounded border border-[#343B48] bg-[#191D25] px-2 py-1 text-[10px] text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                    >
                      Min
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runDirectTool('MANAGE_WINDOW', {
                          action: 'small_screen',
                          application: proc.name,
                        })
                      }
                      className="rounded border border-[#343B48] bg-[#191D25] px-2 py-1 text-[10px] text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                    >
                      Small
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runDirectTool('MANAGE_WINDOW', {
                          action: 'fullscreen',
                          application: proc.name,
                        })
                      }
                      className="rounded border border-[#343B48] bg-[#191D25] px-2 py-1 text-[10px] text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                    >
                      Full
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runDirectTool('CLOSE_APPLICATION', { application: proc.name })
                      }
                      className="rounded border border-[#F5B74F]/40 bg-[#F5B74F]/10 px-2 py-1 text-[10px] text-[#F5B74F] hover:bg-[#F5B74F]/20 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: SAFE FILES */}
      {activeTab === 'files' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <section className="lg:col-span-5 rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                  Smart File & Downloads Organizer
                </h3>
                <span className="rounded-md border border-[#343B48] bg-[#191D25] px-2 py-0.5 text-[10px] text-[#929DAD]">
                  Approved Folders Only
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {['Downloads', 'Desktop', 'Documents', 'Pictures'].map((folder) => (
                  <button
                    key={folder}
                    type="button"
                    onClick={() => void runDirectTool('OPEN_FOLDER', { folder })}
                    className="flex items-center gap-2 rounded-lg border border-[#343B48] bg-[#2B3240] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-[#5BA2FF]" />
                    <span>Open {folder}</span>
                  </button>
                ))}
              </div>

              <div className="space-y-2 pt-2 border-t border-[#343B48]">
                <label className="block text-[11px] font-medium text-[#929DAD]">
                  Target Approved Folder
                </label>
                <select
                  value={fileFolder}
                  onChange={(e) => setFileFolder(e.target.value)}
                  className="w-full rounded-lg border border-[#343B48] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                >
                  <option value="all">All Safe Folders (সব ফোল্ডার)</option>
                  {['Downloads', 'Desktop', 'Documents', 'Pictures', 'Videos', 'Music'].map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                  {(settings.approved_folders || []).map((customFolder) => (
                    <option key={customFolder} value={customFolder}>
                      Approved: {customFolder}
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => void runDirectTool('ORGANIZE_FOLDER', { folder: fileFolder })}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-[#F5B74F]/45 bg-[#F5B74F]/12 px-3 py-2 text-xs font-medium text-[#F5B74F] hover:bg-[#F5B74F]/20 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    <span>{fileFolder === 'all' ? 'Organize All Folders' : 'Organize Folder'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void runDirectTool('AUDIT_FOLDER_STORAGE', {
                        folder: fileFolder === 'all' ? 'Downloads' : fileFolder,
                      })
                    }
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-[#368BFF]/45 bg-[#368BFF]/12 px-3 py-2 text-xs font-medium text-[#5BA2FF] hover:bg-[#368BFF]/20 cursor-pointer"
                  >
                    <HardDrive className="h-3.5 w-3.5 shrink-0" />
                    <span>Scan Large & Clutter</span>
                  </button>
                </div>
                <p className="text-[11px] text-[#929DAD]">
                  Sorts loose files into <span className="text-[#E8F0FF]">Images</span>,{' '}
                  <span className="text-[#E8F0FF]">Design</span>,{' '}
                  <span className="text-[#E8F0FF]">PDFs</span>,{' '}
                  <span className="text-[#E8F0FF]">Videos</span>,{' '}
                  <span className="text-[#E8F0FF]">Software</span>,{' '}
                  <span className="text-[#E8F0FF]">Documents</span>,{' '}
                  <span className="text-[#E8F0FF]">Audio</span>,{' '}
                  <span className="text-[#E8F0FF]">Fonts</span>,{' '}
                  <span className="text-[#E8F0FF]">Code</span> &{' '}
                  <span className="text-[#E8F0FF]">Archives</span> safely without overwriting, and spots large or duplicate clutter.
                </p>
              </div>

              {organizeSummary && (
                <div className="rounded-lg border border-[#343B48] bg-[#191D25] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#E8F0FF]">
                      {organizeSummary.isPreview ? 'Organize Preview' : 'Organized Summary'}
                    </span>
                    <span className="font-mono text-[11px] text-[#42C98A]">
                      {organizeSummary.movedCount}{' '}
                      {organizeSummary.isPreview ? 'ready to sort' : 'files moved'}
                    </span>
                  </div>
                  {organizeSummary.perFolderResults &&
                    organizeSummary.perFolderResults.length > 1 && (
                      <div className="space-y-1 border-t border-[#343B48]/70 pt-1.5 text-[11px] text-[#929DAD]">
                        {organizeSummary.perFolderResults.map((pf) => (
                          <div key={pf.folderName} className="flex items-center justify-between">
                            <span className="text-[#E8F0FF]">{pf.folderName}</span>
                            <span className="font-mono text-[#42C98A]">{pf.movedCount} files</span>
                          </div>
                        ))}
                      </div>
                    )}
                  {organizeSummary.categoryCounts &&
                    Object.keys(organizeSummary.categoryCounts).length > 0 && (
                      <div className="grid grid-cols-2 gap-1.5">
                        {Object.entries(organizeSummary.categoryCounts).map(([cat, count]) => (
                          <div
                            key={cat}
                            className="flex items-center justify-between rounded-md border border-[#343B48] bg-[#111318] px-2 py-1 text-[11px]"
                          >
                            <span className="text-[#E8F0FF]">{cat}</span>
                            <span className="font-mono text-[#5BA2FF]">{count}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  {(organizeSummary.skippedLockedCount ?? 0) > 0 && (
                    <div className="text-[11px] text-[#F5B74F]">
                      {organizeSummary.skippedLockedCount} open/locked files skipped safely
                    </div>
                  )}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newFolderName.trim()) return;
                  void runDirectTool('CREATE_FOLDER', {
                    parentFolder: fileFolder === 'all' ? 'Documents' : fileFolder,
                    folderName: newFolderName.trim(),
                  });
                  setNewFolderName('');
                }}
                className="flex gap-2 pt-2 border-t border-[#343B48]"
              >
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder={`New folder in ${fileFolder === 'all' ? 'Documents' : fileFolder}...`}
                  className="min-w-0 flex-1 rounded-lg border border-[#343B48] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span>Create</span>
                </button>
              </form>
            </section>

            <section className="lg:col-span-7 rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-3">
              <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                Search Safe User & Approved Directories
              </h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runDirectTool('SEARCH_FILES', {
                    query: fileQuery,
                    extension: fileExt,
                    folder: fileFolder === 'all' ? '' : fileFolder,
                  });
                }}
                className="grid grid-cols-1 gap-2 sm:grid-cols-12"
              >
                <input
                  type="text"
                  value={fileQuery}
                  onChange={(e) => setFileQuery(e.target.value)}
                  placeholder="File name..."
                  className="sm:col-span-5 rounded-lg border border-[#343B48] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
                <input
                  type="text"
                  value={fileExt}
                  onChange={(e) => setFileExt(e.target.value)}
                  placeholder="Ext (.pdf)"
                  className="sm:col-span-2 rounded-lg border border-[#343B48] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
                <select
                  value={fileFolder}
                  onChange={(e) => setFileFolder(e.target.value)}
                  className="sm:col-span-3 rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                >
                  <option value="all">All Safe Folders</option>
                  <option value="Downloads">Downloads</option>
                  <option value="Desktop">Desktop</option>
                  <option value="Documents">Documents</option>
                  <option value="Pictures">Pictures</option>
                  <option value="Videos">Videos</option>
                  <option value="Music">Music</option>
                  {(settings.approved_folders || []).map((customFolder) => (
                    <option key={customFolder} value={customFolder}>
                      {customFolder}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="sm:col-span-2 rounded-lg bg-[#368BFF] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                >
                  Search
                </button>
              </form>

              <div className="max-h-72 overflow-y-auto divide-y divide-[#343B48]">
                {fileResults.length === 0 ? (
                  <p className="py-4 text-xs text-[#929DAD]">
                    Search results from allowed folders appear here. System files and sensitive credentials remain strictly blocked.
                  </p>
                ) : (
                  fileResults.map((f) => (
                    <div key={f.fullPath} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#E8F0FF] truncate">{f.name}</div>
                        <div className="font-mono text-[10px] text-[#929DAD] truncate">
                          {f.fullPath}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void runDirectTool(f.isDirectory ? 'OPEN_FOLDER' : 'OPEN_FILE', {
                              [f.isDirectory ? 'folder' : 'path']: f.fullPath,
                            })
                          }
                          className="rounded border border-[#343B48] bg-[#2B3240] px-2 py-1 text-[10px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => void runDirectTool('DELETE_FILE', { path: f.fullPath })}
                          className="rounded border border-[#F06D78]/40 bg-[#F06D78]/10 p-1 text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
                          title="Move to Recycle Bin (Confirm)"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {storageAudit && (
            <section className="rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                    Large & Unnecessary Files Report · {storageAudit.folderName || fileFolder}
                  </h3>
                  <p className="text-xs text-[#929DAD]">
                    Scanned {storageAudit.totalFilesScanned} files ({storageAudit.totalSizeFormatted}) · Reclaimable candidate space:{' '}
                    <span className="font-semibold text-[#F5B74F]">
                      {storageAudit.reclaimableFormatted}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void runDirectTool('AUDIT_FOLDER_STORAGE', { folder: fileFolder })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#2B3240] px-3 py-1.5 text-xs text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Rescan Folder</span>
                </button>
              </div>

              {storageAudit.categoryBreakdown.length > 0 && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                  {storageAudit.categoryBreakdown.map((bucket) => (
                    <div
                      key={bucket.category}
                      className="rounded-lg border border-[#343B48] bg-[#191D25] px-3 py-2"
                    >
                      <div className="text-[11px] font-medium text-[#E8F0FF]">{bucket.category}</div>
                      <div className="mt-0.5 flex items-baseline justify-between font-mono text-[10px] text-[#929DAD]">
                        <span>{bucket.count} files</span>
                        <span className="text-[#5BA2FF]">{bucket.totalSizeFormatted}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-lg border border-[#343B48] bg-[#191D25] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#E8F0FF]">
                      Large Files (&ge; {storageAudit.largeThresholdMb} MB)
                    </span>
                    <span className="font-mono text-[11px] text-[#F5B74F]">
                      {storageAudit.largeFiles.length} found
                    </span>
                  </div>
                  {storageAudit.largeFiles.length === 0 ? (
                    <p className="py-3 text-xs text-[#929DAD]">
                      No files larger than {storageAudit.largeThresholdMb} MB detected.
                    </p>
                  ) : (
                    <div className="max-h-60 overflow-y-auto divide-y divide-[#343B48]">
                      {storageAudit.largeFiles.map((item) => (
                        <div
                          key={item.fullPath}
                          className="flex items-center justify-between gap-2 py-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-medium text-[#E8F0FF] truncate">
                                {item.name}
                              </span>
                              <span className="rounded border border-[#F5B74F]/40 bg-[#F5B74F]/10 px-1.5 py-0.5 font-mono text-[10px] text-[#F5B74F] shrink-0">
                                {item.sizeFormatted}
                              </span>
                            </div>
                            <div className="font-mono text-[10px] text-[#929DAD] truncate">
                              {item.relativePath} · {item.category}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                void runDirectTool('OPEN_FOLDER', { folder: item.parentDir })
                              }
                              className="rounded border border-[#343B48] bg-[#2B3240] px-2 py-1 text-[10px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                            >
                              Folder
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void runDirectTool('DELETE_FILE', { path: item.fullPath })
                              }
                              className="rounded border border-[#F06D78]/40 bg-[#F06D78]/10 p-1 text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
                              title="Move to Recycle Bin (Confirm)"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-[#343B48] bg-[#191D25] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#E8F0FF]">
                      Unnecessary / Duplicate / Temp Files
                    </span>
                    <span className="font-mono text-[11px] text-[#F06D78]">
                      {storageAudit.unnecessaryFiles.length} found
                    </span>
                  </div>
                  {storageAudit.unnecessaryFiles.length === 0 ? (
                    <p className="py-3 text-xs text-[#929DAD]">
                      No duplicate copies, temp files, or clutter installers detected.
                    </p>
                  ) : (
                    <div className="max-h-60 overflow-y-auto divide-y divide-[#343B48]">
                      {storageAudit.unnecessaryFiles.map((item) => (
                        <div
                          key={item.fullPath}
                          className="flex items-center justify-between gap-2 py-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-medium text-[#E8F0FF] truncate">
                                {item.name}
                              </span>
                              <span className="rounded border border-[#343B48] bg-[#111318] px-1.5 py-0.5 font-mono text-[10px] text-[#929DAD] shrink-0">
                                {item.sizeFormatted}
                              </span>
                            </div>
                            <div className="text-[10px] text-[#F5B74F] truncate">
                              {item.reasonBangla} · <span className="text-[#929DAD] font-mono">{item.relativePath}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                void runDirectTool('OPEN_FOLDER', { folder: item.parentDir })
                              }
                              className="rounded border border-[#343B48] bg-[#2B3240] px-2 py-1 text-[10px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                            >
                              Folder
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void runDirectTool('DELETE_FILE', { path: item.fullPath })
                              }
                              className="rounded border border-[#F06D78]/40 bg-[#F06D78]/10 p-1 text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
                              title="Move to Recycle Bin (Confirm)"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 4: AUTOMATION & AUDIT HISTORY */}
      {activeTab === 'automation' && (
        <div className="space-y-4">
          <CursorStudioPanel
            emergencyActive={emergencyActive}
            onOpenHud={() => window.dispatchEvent(new CustomEvent('kitsu:open-cursor-hud'))}
          />
          <section className="rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                  Smart Context Typer & Quick Email / Application Writer
                </h3>
                <p className="text-xs text-[#929DAD]">
                  Drafts a formal Bangla or English message/application for your active Word, Notepad, or browser chat window and types it safely after preview confirmation.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                {
                  label: 'Leave to Boss (BN)',
                  prompt: 'আমার হয়ে বসকে আজ অসুস্থতার জন্য একটা ছুটির মেসেজ লিখে টাইপ করে দাও',
                  lang: 'bangla' as const,
                },
                {
                  label: 'Leave Application (BN)',
                  prompt: 'স্যারকে অসুস্থতার ছুটির দরখাস্ত লিখে টাইপ করো',
                  lang: 'bangla' as const,
                },
                {
                  label: 'Sick Leave Email (EN)',
                  prompt: 'Write a formal sick leave email to my manager and type it',
                  lang: 'english' as const,
                },
                {
                  label: 'Delay Apology',
                  prompt: 'মিটিংয়ে সামান্য দেরি হবে জানিয়ে বসকে একটা ভদ্র মেসেজ লিখে দাও',
                  lang: 'auto' as const,
                },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setSmartPrompt(preset.prompt);
                    setSmartLang(preset.lang);
                  }}
                  className="rounded-lg border border-[#343B48] bg-[#191D25] px-2.5 py-1 text-[11px] text-[#929DAD] hover:border-[#368BFF] hover:text-[#E8F0FF] cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!smartPrompt.trim()) return;
                void runDirectTool('SMART_CONTEXT_TYPE', {
                  topic: smartPrompt.trim(),
                  language: smartLang,
                  targetApp: smartTargetApp,
                });
              }}
              className="grid grid-cols-1 gap-2.5 md:grid-cols-12"
            >
              <input
                type="text"
                value={smartPrompt}
                onChange={(e) => setSmartPrompt(e.target.value)}
                placeholder='e.g. আমার হয়ে বসকে একটা ছুটির মেসেজ লিখে টাইপ করে দাও'
                className="md:col-span-6 rounded-lg border border-[#343B48] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              />
              <select
                value={smartLang}
                onChange={(e) =>
                  setSmartLang(e.target.value as 'auto' | 'bangla' | 'english')
                }
                aria-label="Draft language"
                className="md:col-span-2 rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              >
                <option value="auto">Auto Lang</option>
                <option value="bangla">বাংলা</option>
                <option value="english">English</option>
              </select>
              <select
                value={smartTargetApp}
                onChange={(e) => setSmartTargetApp(e.target.value)}
                aria-label="Target application"
                className="md:col-span-2 rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              >
                <option value="">Active Window</option>
                <option value="word">Word</option>
                <option value="notepad">Notepad</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="gmail">Gmail / Email</option>
                <option value="chrome">Chrome Chat</option>
              </select>
              <button
                type="submit"
                disabled={busy || !smartPrompt.trim() || emergencyActive}
                className="md:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#368BFF] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Draft & Type</span>
              </button>
            </form>

            {lastResult?.toolName === 'SMART_CONTEXT_TYPE' &&
              typeof lastResult.data?.draftText === 'string' &&
              lastResult.data.draftText.trim() && (
                <div className="rounded-lg border border-[#343B48] bg-[#161A22] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#929DAD]">
                      Latest Draft · {String(lastResult.data.targetWindow || 'Active App')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(
                          String(lastResult.data?.draftText || '')
                        );
                        setCopiedSmartDraft(true);
                        window.setTimeout(() => setCopiedSmartDraft(false), 1600);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-[#343B48] bg-[#222630] px-2.5 py-1 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                    >
                      <Copy className="h-3 w-3 text-[#5BA2FF]" />
                      <span>{copiedSmartDraft ? 'Copied' : 'Copy Draft'}</span>
                    </button>
                  </div>
                  <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-[#E8F0FF]">
                    {String(lastResult.data.draftText)}
                  </pre>
                </div>
              )}
          </section>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section className="lg:col-span-5 rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-4">
            <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
              Safe Keyboard & Mouse Automation (Confirmed)
            </h3>

            <div className="space-y-2">
              <div className="text-[11px] font-medium text-[#929DAD]">Allowlisted Shortcuts</div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'copy', label: 'Copy (Ctrl+C)' },
                  { id: 'paste', label: 'Paste (Ctrl+V)' },
                  { id: 'select_all', label: 'Select All' },
                  { id: 'undo', label: 'Undo' },
                  { id: 'save', label: 'Save' },
                  { id: 'new_tab', label: 'New Tab' },
                  { id: 'close_tab', label: 'Close Tab' },
                  { id: 'fullscreen', label: 'Full Screen (F11)' },
                  { id: 'switch_app', label: 'Switch App' },
                ].map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => void runDirectTool('KEYBOARD_ACTION', { shortcut: sc.id })}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#343B48] bg-[#2B3240] px-2.5 py-1.5 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                  >
                    <Copy className="h-3 w-3 text-[#5BA2FF]" />
                    <span>{sc.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!typeText.trim()) return;
                void runDirectTool('KEYBOARD_ACTION', { text: typeText.trim() });
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={typeText}
                onChange={(e) => setTypeText(e.target.value)}
                placeholder="Safe text to type..."
                className="min-w-0 flex-1 rounded-lg border border-[#343B48] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
              >
                <Keyboard className="h-3.5 w-3.5" />
                <span>Type</span>
              </button>
            </form>

            <div className="flex items-center gap-2 pt-2 border-t border-[#343B48]">
              <input
                type="number"
                value={mouseX}
                onChange={(e) => setMouseX(e.target.value)}
                className="w-20 rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-1.5 font-mono text-xs text-[#E8F0FF]"
                aria-label="Mouse X coordinate"
              />
              <input
                type="number"
                value={mouseY}
                onChange={(e) => setMouseY(e.target.value)}
                className="w-20 rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-1.5 font-mono text-xs text-[#E8F0FF]"
                aria-label="Mouse Y coordinate"
              />
              <button
                type="button"
                onClick={() =>
                  void runDirectTool('MOUSE_ACTION', {
                    action: 'move',
                    x: Number(mouseX),
                    y: Number(mouseY),
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[#343B48] bg-[#2B3240] px-3 py-1.5 text-xs text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
              >
                <MousePointerClick className="h-3.5 w-3.5 text-[#5BA2FF]" />
                <span>Move Mouse</span>
              </button>
            </div>
          </section>

          <section className="lg:col-span-7 rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                SQLite PC Control Audit Log
              </h3>
              <span className="text-[11px] text-[#929DAD]">
                Retention: {settings.pc_control?.logRetentionDays ?? 30} days
              </span>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-[#343B48]">
              {history.length === 0 ? (
                <p className="py-4 text-xs text-[#929DAD]">No PC control actions recorded yet.</p>
              ) : (
                history.map((item) => (
                  <div key={item.id} className="py-2.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase ${RISK_BADGE[item.risk_level]}`}
                        >
                          {item.risk_level}
                        </span>
                        <span className="font-mono text-xs font-semibold text-[#E8F0FF]">
                          {item.tool_name}
                        </span>
                        <span className="text-[11px] text-[#929DAD]">({item.status})</span>
                      </div>
                      <span className="font-mono text-[10px] text-[#929DAD]">
                        {new Date(item.created_at).toLocaleTimeString()}
                      </span>
                    </div>
                    {item.bengali_response && (
                      <p className="text-xs text-[#E8F0FF]/85">{item.bengali_response}</p>
                    )}
                    {item.result_summary && (
                      <p className="font-mono text-[10px] text-[#929DAD]">{item.result_summary}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
        </div>
      )}
    </div>
  );
}
