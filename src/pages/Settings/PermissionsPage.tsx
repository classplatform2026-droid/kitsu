import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronUp,
  Clipboard,
  FolderPlus,
  Keyboard,
  Mic,
  Monitor,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { api } from '../../services/apiClient';
import {
  ALL_PERMISSION_TOOLS,
  buildPermissionPreset,
  createDefaultPcPermissions,
  normalizePcPermissions,
  PC_PERMISSION_CATEGORIES,
  resolvePcToolPermission,
  type PermissionPresetId,
} from '../../services/pcControl/permissionPolicy';
import { useKitsu } from '../../store/KitsuContext';
import type {
  MemoryPermission,
  PcPermissionCategoryId,
  PcPermissionMode,
  PcPermissionsConfig,
  PcRiskLevel,
} from '../../types/kitsu';

type BrowserPermState = 'granted' | 'prompt' | 'denied' | 'unsupported' | 'unknown';

interface BrowserPermSnapshot {
  microphone: BrowserPermState;
  notifications: BrowserPermState;
  clipboardRead: BrowserPermState;
  screenCapture: BrowserPermState;
}

const MODE_LABELS: Record<PcPermissionMode, string> = {
  allow: 'Allow',
  ask: 'Ask',
  deny: 'Deny',
};

function ModeSegmented({
  value,
  onChange,
  ariaLabel,
  compact = false,
}: {
  value: PcPermissionMode;
  onChange: (next: PcPermissionMode) => void;
  ariaLabel: string;
  compact?: boolean;
}) {
  const modes: PcPermissionMode[] = ['allow', 'ask', 'deny'];
  const activeStyle: Record<PcPermissionMode, string> = {
    allow: 'bg-[#42C98A]/20 text-[#42C98A] border-[#42C98A]/50',
    ask: 'bg-[#F5B14C]/20 text-[#F5B14C] border-[#F5B14C]/50',
    deny: 'bg-[#F06D78]/20 text-[#F06D78] border-[#F06D78]/50',
  };

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex items-center gap-0.5 rounded-lg border border-[#2C3340] bg-[#111318] p-0.5 shrink-0"
    >
      {modes.map((m) => {
        const isActive = value === m;
        return (
          <button
            key={m}
            type="button"
            onClick={() => onChange(m)}
            aria-pressed={isActive}
            className={`${
              compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1 text-[11px]'
            } rounded-md border font-medium transition-colors cursor-pointer whitespace-nowrap ${
              isActive
                ? activeStyle[m]
                : 'border-transparent text-[#8F9BAD] hover:text-[#E8F0FF]'
            }`}
          >
            {MODE_LABELS[m]}
          </button>
        );
      })}
    </div>
  );
}

function ToggleCard({
  label,
  description,
  enabled,
  onToggle,
}: {
  label: string;
  description: string;
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={enabled}
      className="flex items-start justify-between gap-3 rounded-lg border border-[#2C3340] bg-[#161A22] px-3.5 py-3 text-left transition-colors hover:border-[#3A4354] cursor-pointer"
    >
      <div className="min-w-0">
        <div className="text-xs font-medium text-[#E8F0FF]">{label}</div>
        <div className="mt-0.5 text-[11px] leading-snug text-[#8F9BAD]">{description}</div>
      </div>
      <span
        className={`mt-0.5 shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium ${
          enabled
            ? 'bg-[#42C98A]/15 text-[#42C98A]'
            : 'bg-[#252B37] text-[#8F9BAD]'
        }`}
      >
        {enabled ? 'On' : 'Off'}
      </span>
    </button>
  );
}

function permBadgeClass(state: BrowserPermState): string {
  if (state === 'granted') return 'bg-[#42C98A]/15 text-[#42C98A]';
  if (state === 'denied') return 'bg-[#F06D78]/15 text-[#F06D78]';
  if (state === 'prompt') return 'bg-[#F5B14C]/15 text-[#F5B14C]';
  return 'bg-[#252B37] text-[#8F9BAD]';
}

function permLabel(state: BrowserPermState): string {
  if (state === 'granted') return 'Granted';
  if (state === 'denied') return 'Blocked';
  if (state === 'prompt') return 'Ask on Use';
  if (state === 'unsupported') return 'Unavailable';
  return 'Unknown';
}

export function PermissionsPage() {
  const { settings, updateAppSettings } = useKitsu();

  const perms = useMemo(
    () => normalizePcPermissions(settings.pc_control?.permissions),
    [settings.pc_control?.permissions]
  );
  const latestPermsRef = useRef<PcPermissionsConfig>(perms);
  useEffect(() => {
    latestPermsRef.current = perms;
  }, [perms]);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [newFolder, setNewFolder] = useState('');
  const [showTools, setShowTools] = useState(false);
  const [toolSearch, setToolSearch] = useState('');
  const [browserPerms, setBrowserPerms] = useState<BrowserPermSnapshot>({
    microphone: 'unknown',
    notifications: 'unknown',
    clipboardRead: 'unknown',
    screenCapture: 'unknown',
  });
  const [busyPerm, setBusyPerm] = useState<string | null>(null);
  const [memoryPerms, setMemoryPerms] = useState<MemoryPermission[]>([]);
  const [memoryPermError, setMemoryPermError] = useState<string | null>(null);

  const loadMemoryPerms = useCallback(async () => {
    try {
      const res = await api.getMemoryLayers();
      setMemoryPerms(res.permissions);
      setMemoryPermError(null);
    } catch (err) {
      setMemoryPermError(
        err instanceof Error ? err.message : 'Could not load memory permissions.'
      );
    }
  }, []);

  useEffect(() => {
    void loadMemoryPerms();
  }, [loadMemoryPerms]);

  const handleMemoryPermToggle = async (
    scope: string,
    field: 'allowed' | 'requires_confirmation',
    nextVal: boolean
  ) => {
    setErrorMsg(null);
    try {
      await api.updateMemoryPermission(scope, { [field]: nextVal });
      await loadMemoryPerms();
      setStatusMsg(`Memory scope "${scope}" updated.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update memory permission.');
    }
  };

  useEffect(() => {
    if (!statusMsg) return;
    const t = window.setTimeout(() => setStatusMsg(null), 3500);
    return () => window.clearTimeout(t);
  }, [statusMsg]);

  useEffect(() => {
    if (!errorMsg) return;
    const t = window.setTimeout(() => setErrorMsg(null), 4500);
    return () => window.clearTimeout(t);
  }, [errorMsg]);

  const queryBrowserPermissions = useCallback(async () => {
    const next: BrowserPermSnapshot = {
      microphone: 'unknown',
      notifications: 'unsupported',
      clipboardRead: 'unknown',
      screenCapture:
        typeof navigator !== 'undefined' &&
        typeof navigator.mediaDevices?.getDisplayMedia === 'function'
          ? typeof window !== 'undefined' && window.kitsuDesktop?.isElectron
            ? 'granted'
            : 'prompt'
          : 'unsupported',
    };

    if (typeof Notification !== 'undefined') {
      next.notifications =
        Notification.permission === 'granted'
          ? 'granted'
          : Notification.permission === 'denied'
            ? 'denied'
            : 'prompt';
    }

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      try {
        const mic = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        next.microphone = mic.state;
      } catch {
        next.microphone =
          typeof navigator.mediaDevices?.getUserMedia === 'function' ? 'prompt' : 'unsupported';
      }
      try {
        const clip = await navigator.permissions.query({
          name: 'clipboard-read' as PermissionName,
        });
        next.clipboardRead = clip.state;
      } catch {
        next.clipboardRead =
          typeof navigator.clipboard?.readText === 'function' ? 'prompt' : 'unsupported';
      }
    } else {
      next.microphone =
        typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'
          ? 'prompt'
          : 'unsupported';
      next.clipboardRead =
        typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function'
          ? 'prompt'
          : 'unsupported';
    }

    setBrowserPerms(next);
  }, []);

  useEffect(() => {
    void queryBrowserPermissions();
  }, [queryBrowserPermissions]);

  const savePermissions = async (nextPerms: PcPermissionsConfig, msg?: string) => {
    latestPermsRef.current = nextPerms;
    setErrorMsg(null);
    try {
      await updateAppSettings({
        pc_control: {
          ...(settings.pc_control || {
            enabled: true,
            wakeWordEnabled: false,
            wakeWord: 'kitsu',
            allowScreenVisionUpload: false,
            logRetentionDays: 30,
          }),
          permissions: nextPerms,
        },
      });
      if (msg) setStatusMsg(msg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Permission update failed.');
    }
  };

  const applySettingUpdate = async (
    updates: Parameters<typeof updateAppSettings>[0],
    msg: string
  ) => {
    setErrorMsg(null);
    try {
      await updateAppSettings(updates);
      setStatusMsg(msg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Setting update failed.');
    }
  };

  const applyPreset = async (preset: PermissionPresetId) => {
    const label =
      preset === 'strict'
        ? 'Strict Safe preset applied.'
        : preset === 'hands_free'
          ? 'Hands-Free preset applied.'
          : 'Balanced preset applied.';
    await savePermissions(buildPermissionPreset(preset), label);
  };

  const updateRiskDefault = (risk: PcRiskLevel, mode: PcPermissionMode) => {
    const curr = latestPermsRef.current;
    void savePermissions(
      {
        ...curr,
        riskDefaults: { ...curr.riskDefaults, [risk]: mode },
      },
      `${risk.toUpperCase()} risk default → ${MODE_LABELS[mode]}`
    );
  };

  const updateCategoryMode = (catId: PcPermissionCategoryId, mode: PcPermissionMode) => {
    const curr = latestPermsRef.current;
    void savePermissions(
      {
        ...curr,
        categories: { ...curr.categories, [catId]: mode },
      },
      `Permission updated → ${MODE_LABELS[mode]}`
    );
  };

  const updateToolOverride = (toolName: string, rawValue: string) => {
    const curr = latestPermsRef.current;
    const nextOverrides = { ...curr.toolOverrides };
    if (rawValue === 'inherit') {
      delete nextOverrides[toolName];
    } else if (rawValue === 'allow' || rawValue === 'ask' || rawValue === 'deny') {
      nextOverrides[toolName] = rawValue;
    }
    void savePermissions(
      { ...curr, toolOverrides: nextOverrides },
      rawValue === 'inherit'
        ? `${toolName} reset to inherit default.`
        : `${toolName} → ${rawValue.toUpperCase()}`
    );
  };

  const requestMicrophone = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Microphone API is not available in this browser.');
      return;
    }
    setBusyPerm('mic');
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setStatusMsg('Microphone permission granted!');
    } catch {
      setErrorMsg('Microphone permission was blocked or unavailable.');
    } finally {
      setBusyPerm(null);
      await queryBrowserPermissions();
    }
  };

  const requestNotifications = async () => {
    if (typeof Notification === 'undefined') {
      setErrorMsg('Notifications are not supported in this browser.');
      return;
    }
    setBusyPerm('notif');
    setErrorMsg(null);
    try {
      const res = await Notification.requestPermission();
      if (res === 'granted') {
        setStatusMsg('Notifications allowed!');
      } else {
        setErrorMsg('Notifications blocked or dismissed — allow in browser site settings.');
      }
    } catch {
      setErrorMsg('Could not request notification permission.');
    } finally {
      setBusyPerm(null);
      await queryBrowserPermissions();
    }
  };

  const sendTestNotification = () => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    try {
      new Notification('Kitsu Assistant', {
        body: 'Notifications are working properly!',
      });
      setStatusMsg('Test notification sent!');
    } catch {
      setErrorMsg('Could not display notification in this environment.');
    }
  };

  const handleAddFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFolder.trim();
    if (!cleaned) return;
    setErrorMsg(null);
    try {
      if (settings.approved_folders.includes(cleaned)) {
        setStatusMsg('Folder is already in the approved list.');
      } else {
        await updateAppSettings({
          approved_folders: [...settings.approved_folders, cleaned],
        });
        setStatusMsg(`Folder approved: ${cleaned}`);
      }
      setNewFolder('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to approve folder.');
    }
  };

  const handleRemoveFolder = async (folder: string) => {
    setErrorMsg(null);
    try {
      await updateAppSettings({
        approved_folders: settings.approved_folders.filter((f) => f !== folder),
      });
      setStatusMsg('Folder removed from approved list.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove folder.');
    }
  };

  const summaryCounts = useMemo(() => {
    let allow = 0;
    let ask = 0;
    let deny = 0;
    for (const tool of ALL_PERMISSION_TOOLS) {
      const r = resolvePcToolPermission(tool.name, tool.defaultRisk, perms);
      if (r.mode === 'allow') allow += 1;
      else if (r.mode === 'ask') ask += 1;
      else deny += 1;
    }
    return { allow, ask, deny, overrides: Object.keys(perms.toolOverrides).length };
  }, [perms]);

  const filteredTools = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    if (!q) return ALL_PERMISSION_TOOLS;
    return ALL_PERMISSION_TOOLS.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.label.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
    );
  }, [toolSearch]);

  const isElectron = typeof window !== 'undefined' && Boolean(window.kitsuDesktop?.isElectron);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {statusMsg && (
        <div className="rounded-xl border border-[#42C98A]/50 bg-[#42C98A]/10 px-4 py-2.5 text-xs text-[#42C98A]">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-[#F06D78]/50 bg-[#F06D78]/10 px-4 py-2.5 text-xs text-[#F06D78]">
          {errorMsg}
        </div>
      )}

      {/* Header + Presets */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#2C3340] pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#2C3340] bg-[#161A22] text-[#368BFF]">
              <Shield className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
                Permissions &amp; Approval Controls
              </h2>
              <p className="text-xs text-[#8F9BAD]">
                সব ধরনের পারমিশন এখান থেকে যখন ইচ্ছা পরিবর্তন করতে পারবে — সব পরিবর্তন সাথে সাথেই কার্যকর হয়।
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              void savePermissions(createDefaultPcPermissions(), 'Permissions reset to defaults.')
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Defaults</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
          <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3">
            <div className="text-[#8F9BAD]">Auto Allow</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-[#42C98A] tabular-nums">
              {summaryCounts.allow}
            </div>
          </div>
          <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3">
            <div className="text-[#8F9BAD]">Ask Popup</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-[#F5B14C] tabular-nums">
              {summaryCounts.ask}
            </div>
          </div>
          <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3">
            <div className="text-[#8F9BAD]">Blocked (Deny)</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-[#F06D78] tabular-nums">
              {summaryCounts.deny}
            </div>
          </div>
          <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3">
            <div className="text-[#8F9BAD]">Approved Folders</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-[#5BA2FF] tabular-nums">
              {settings.approved_folders.length}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs text-[#8F9BAD] mr-1">Quick Preset:</span>
          <button
            type="button"
            onClick={() => void applyPreset('balanced')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#368BFF]/50 bg-[#223552] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#2A4266] cursor-pointer"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[#5BA2FF]" />
            <span>Balanced (Recommended)</span>
          </button>
          <button
            type="button"
            onClick={() => void applyPreset('strict')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:border-[#F5B14C]/60 cursor-pointer"
          >
            <ShieldAlert className="h-3.5 w-3.5 text-[#F5B14C]" />
            <span>Strict Safe</span>
          </button>
          <button
            type="button"
            onClick={() => void applyPreset('hands_free')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:border-[#42C98A]/60 cursor-pointer"
          >
            <Shield className="h-3.5 w-3.5 text-[#42C98A]" />
            <span>Hands-Free Power</span>
          </button>
        </div>
      </section>

      {/* Core Feature & System Permissions */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 sm:p-5 space-y-4">
        <div>
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Core System &amp; App Permissions
          </h3>
          <p className="text-xs text-[#8F9BAD]">
            Master switches for PC automation, Global Cursor Bar, AI vision uploads, voice, memory, and background helpers.
          </p>
        </div>

        {/* Cursor Bar Typing Mode */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#368BFF]/40 bg-[#161A22] px-4 py-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Keyboard className="mt-0.5 h-4 w-4 text-[#5BA2FF] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#E8F0FF]">
                Global Cursor Bar Typing (Alt+Space)
              </div>
              <div className="text-[11px] text-[#8F9BAD]">
                কার্সার যেখানে আছে সেখানে সরাসরি লেখার অনুমতি। <strong>Ask</strong> দিলে প্রিভিউ ছাড়া সরাসরি টাইপ হবে না।
              </div>
            </div>
          </div>
          <ModeSegmented
            value={perms.cursorTyping}
            ariaLabel="Global Cursor Bar typing permission"
            onChange={(next) =>
              void savePermissions(
                { ...perms, cursorTyping: next },
                `Global Cursor Typing → ${MODE_LABELS[next]}`
              )
            }
          />
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <ToggleCard
            label="Windows Voice PC Control (Master)"
            description="Allow Kitsu to execute desktop apps, files, volume, and system actions."
            enabled={settings.pc_control?.enabled !== false}
            onToggle={() =>
              void applySettingUpdate(
                {
                  pc_control: {
                    ...(settings.pc_control || {
                      enabled: true,
                      wakeWordEnabled: false,
                      wakeWord: 'kitsu',
                      allowScreenVisionUpload: false,
                      logRetentionDays: 30,
                    }),
                    enabled: !(settings.pc_control?.enabled ?? true),
                  },
                },
                `Windows Voice PC Control → ${settings.pc_control?.enabled === false ? 'On' : 'Off'}`
              )
            }
          />
          <ToggleCard
            label="Screen Vision AI Upload"
            description="Allow sending captured screenshots to Gemini Vision AI when requested."
            enabled={Boolean(settings.pc_control?.allowScreenVisionUpload)}
            onToggle={() =>
              void applySettingUpdate(
                {
                  pc_control: {
                    ...(settings.pc_control || {
                      enabled: true,
                      wakeWordEnabled: false,
                      wakeWord: 'kitsu',
                      allowScreenVisionUpload: false,
                      logRetentionDays: 30,
                    }),
                    allowScreenVisionUpload: !settings.pc_control?.allowScreenVisionUpload,
                  },
                },
                `Screen Vision AI Upload → ${settings.pc_control?.allowScreenVisionUpload ? 'Off' : 'On'}`
              )
            }
          />
          <ToggleCard
            label="Wake Word Listening ('Kitsu')"
            description="Opt-in local microphone detection to wake Kitsu hands-free."
            enabled={Boolean(settings.pc_control?.wakeWordEnabled)}
            onToggle={() =>
              void applySettingUpdate(
                {
                  pc_control: {
                    ...(settings.pc_control || {
                      enabled: true,
                      wakeWordEnabled: false,
                      wakeWord: 'kitsu',
                      allowScreenVisionUpload: false,
                      logRetentionDays: 30,
                    }),
                    wakeWordEnabled: !settings.pc_control?.wakeWordEnabled,
                  },
                },
                `Wake Word → ${settings.pc_control?.wakeWordEnabled ? 'Off' : 'On'}`
              )
            }
          />
          <ToggleCard
            label="Smart Clipboard Helper"
            description="Allow Kitsu to inspect copied text for quick rewrite/translate actions."
            enabled={settings.smart_clipboard_enabled !== false}
            onToggle={() =>
              void applySettingUpdate(
                { smart_clipboard_enabled: settings.smart_clipboard_enabled === false },
                `Smart Clipboard Helper → ${settings.smart_clipboard_enabled === false ? 'On' : 'Off'}`
              )
            }
          />
          <ToggleCard
            label="Screen-Reading Hotkey (Ctrl+Shift+K)"
            description="Allow global shortcut to capture active screen help."
            enabled={settings.screen_hotkey_enabled !== false}
            onToggle={() =>
              void applySettingUpdate(
                { screen_hotkey_enabled: settings.screen_hotkey_enabled === false },
                `Screen Hotkey → ${settings.screen_hotkey_enabled === false ? 'On' : 'Off'}`
              )
            }
          />
          <ToggleCard
            label="Photo Vault Auto-Scan"
            description="Allow scanning local screenshot folders into Vault index."
            enabled={settings.vault_auto_scan_enabled !== false}
            onToggle={() =>
              void applySettingUpdate(
                { vault_auto_scan_enabled: settings.vault_auto_scan_enabled === false },
                `Photo Vault Auto-Scan → ${settings.vault_auto_scan_enabled === false ? 'On' : 'Off'}`
              )
            }
          />
          <ToggleCard
            label="Photo Vault AI Vision Tagging"
            description="Allow AI tagging of Vault screenshots for smarter search."
            enabled={settings.vault_ai_tagging_enabled !== false}
            onToggle={() =>
              void applySettingUpdate(
                { vault_ai_tagging_enabled: settings.vault_ai_tagging_enabled === false },
                `Photo Vault AI Tagging → ${settings.vault_ai_tagging_enabled === false ? 'On' : 'Off'}`
              )
            }
          />
          <ToggleCard
            label="Wi-Fi Mobile Remote Auto-Start"
            description="Allow starting the local QR mobile remote bridge automatically."
            enabled={Boolean(settings.mobile_remote_auto_start)}
            onToggle={() =>
              void applySettingUpdate(
                { mobile_remote_auto_start: !settings.mobile_remote_auto_start },
                `Mobile Remote Auto-Start → ${settings.mobile_remote_auto_start ? 'Off' : 'On'}`
              )
            }
          />
          <ToggleCard
            label="Memory System"
            description="Allow Kitsu to remember facts and preferences across chats."
            enabled={settings.memory_enabled !== false}
            onToggle={() =>
              void applySettingUpdate(
                { memory_enabled: settings.memory_enabled === false },
                `Memory System → ${settings.memory_enabled === false ? 'On' : 'Off'}`
              )
            }
          />
          <ToggleCard
            label="Auto-Suggest Memories"
            description="Allow Kitsu to suggest new memories for your approval."
            enabled={settings.auto_suggest_memory !== false}
            onToggle={() =>
              void applySettingUpdate(
                { auto_suggest_memory: settings.auto_suggest_memory === false },
                `Auto-Suggest Memories → ${settings.auto_suggest_memory === false ? 'On' : 'Off'}`
              )
            }
          />
          <ToggleCard
            label="Voice Input (Speech-to-Text)"
            description="Allow TopBar, Chat, and Dashboard mic transcription."
            enabled={settings.voice.sttEnabled !== false}
            onToggle={() =>
              void applySettingUpdate(
                { voice: { ...settings.voice, sttEnabled: settings.voice.sttEnabled === false } },
                `Voice Input (STT) → ${settings.voice.sttEnabled === false ? 'On' : 'Off'}`
              )
            }
          />
          <ToggleCard
            label="Voice Replies (Auto-Speak)"
            description="Allow Kitsu to speak replies aloud automatically."
            enabled={settings.voice.autoSpeakReplies !== false}
            onToggle={() =>
              void applySettingUpdate(
                {
                  voice: {
                    ...settings.voice,
                    autoSpeakReplies: settings.voice.autoSpeakReplies === false,
                  },
                },
                `Auto-Speak Replies → ${settings.voice.autoSpeakReplies === false ? 'On' : 'Off'}`
              )
            }
          />
        </div>
      </section>

      {/* Action Approval Policy: Risk Defaults + Category Rules */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 sm:p-5 space-y-4">
        <div>
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Action Approval Policy (Allow / Ask / Deny)
          </h3>
          <p className="text-xs text-[#8F9BAD]">
            কোন কাজে সরাসরি চলবে (<strong>Allow</strong>), কোন কাজে পপআপ অনুমতি চাইবে (<strong>Ask</strong>), আর কোন কাজ পুরো বন্ধ থাকবে (<strong>Deny</strong>) — নিজের মতো ঠিক করো।
          </p>
        </div>

        {/* Risk Level Defaults */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {(
            [
              { risk: 'low', title: 'Low Risk', hint: 'Open apps, stats, search', color: 'text-[#42C98A]' },
              { risk: 'medium', title: 'Medium Risk', hint: 'Move/rename, typing, close app', color: 'text-[#F5B14C]' },
              { risk: 'high', title: 'High Risk', hint: 'Delete, AI vision, power', color: 'text-[#F06D78]' },
            ] as const
          ).map((item) => (
            <div
              key={item.risk}
              className="flex flex-col gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] p-3"
            >
              <div>
                <div className={`text-xs font-semibold ${item.color}`}>{item.title}</div>
                <div className="text-[11px] text-[#8F9BAD]">{item.hint}</div>
              </div>
              <ModeSegmented
                compact
                value={perms.riskDefaults[item.risk]}
                ariaLabel={`${item.title} default permission`}
                onChange={(next) => updateRiskDefault(item.risk, next)}
              />
            </div>
          ))}
        </div>

        {/* Categories */}
        <div className="divide-y divide-[#2C3340] rounded-lg border border-[#2C3340] bg-[#161A22]">
          {PC_PERMISSION_CATEGORIES.map((cat) => (
            <div
              key={cat.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-[#E8F0FF]">{cat.label}</span>
                  <span className="text-[11px] text-[#5BA2FF]">{cat.labelBn}</span>
                  <span className="font-mono text-[10px] text-[#8F9BAD]">
                    {cat.tools.length} tools
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#8F9BAD]">{cat.description}</p>
              </div>
              <ModeSegmented
                value={perms.categories[cat.id]}
                ariaLabel={`${cat.label} permission`}
                onChange={(next) => updateCategoryMode(cat.id, next)}
              />
            </div>
          ))}
        </div>

        {/* Expandable Per-Tool Fine-Tuning */}
        <div className="rounded-lg border border-[#2C3340] bg-[#161A22]">
          <button
            type="button"
            onClick={() => setShowTools((prev) => !prev)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-medium text-[#E8F0FF] hover:bg-[#1E2430] cursor-pointer rounded-lg"
          >
            <span>
              Individual Tool Overrides ({ALL_PERMISSION_TOOLS.length} tools
              {summaryCounts.overrides > 0 ? ` · ${summaryCounts.overrides} customized` : ''})
            </span>
            {showTools ? (
              <ChevronUp className="h-4 w-4 text-[#8F9BAD]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#8F9BAD]" />
            )}
          </button>

          {showTools && (
            <div className="border-t border-[#2C3340] p-3 space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8F9BAD]" />
                <input
                  type="text"
                  value={toolSearch}
                  onChange={(e) => setToolSearch(e.target.value)}
                  placeholder="Search tool name (e.g., DELETE_FILE, SMART_CONTEXT_TYPE, OPEN_APP)..."
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] py-2 pl-9 pr-3 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
              </div>

              <div className="max-h-80 overflow-y-auto divide-y divide-[#2C3340] rounded-lg border border-[#2C3340] bg-[#111318]">
                {filteredTools.map((tool) => {
                  const resolved = resolvePcToolPermission(tool.name, tool.defaultRisk, perms);
                  const overrideVal = perms.toolOverrides[tool.name] ?? 'inherit';
                  const effColor =
                    resolved.mode === 'allow'
                      ? 'text-[#42C98A]'
                      : resolved.mode === 'ask'
                        ? 'text-[#F5B14C]'
                        : 'text-[#F06D78]';

                  return (
                    <div
                      key={tool.name}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-[11px] text-[#E8F0FF]">{tool.name}</span>
                          <span className={`text-[10px] font-medium uppercase ${effColor}`}>
                            {resolved.mode} ({resolved.source})
                          </span>
                        </div>
                        <div className="text-[11px] text-[#8F9BAD]">
                          {tool.label} · {tool.defaultRisk} risk
                        </div>
                      </div>
                      <select
                        value={overrideVal}
                        aria-label={`Override permission for ${tool.name}`}
                        onChange={(e) => updateToolOverride(tool.name, e.target.value)}
                        className="rounded-md border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-[11px] text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                      >
                        <option value="inherit">Inherit Default</option>
                        <option value="allow">Force Allow</option>
                        <option value="ask">Force Ask Popup</option>
                        <option value="deny">Force Deny</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Approved Folders */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 sm:p-5 space-y-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Approved File Search Folders
          </h3>
          <p className="text-xs text-[#8F9BAD]">
            Local file search, organize, and access are strictly restricted to these folders.
          </p>
        </div>

        <form onSubmit={handleAddFolder} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newFolder}
            onChange={(e) => setNewFolder(e.target.value)}
            placeholder="e.g., C:\\Users\\Name\\Documents or ./docs"
            className="w-full sm:w-auto sm:min-w-[200px] sm:flex-1 rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#252B37] border border-[#2C3340] px-3.5 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#2C3340] cursor-pointer whitespace-nowrap shrink-0"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>Approve Folder</span>
          </button>
        </form>

        {settings.approved_folders.length === 0 ? (
          <p className="text-xs text-[#8F9BAD]">No approved folders added yet.</p>
        ) : (
          <ul className="divide-y divide-[#2C3340] border-t border-[#2C3340] pt-1">
            {settings.approved_folders.map((folder) => (
              <li key={folder} className="flex items-center justify-between gap-3 py-2 text-xs">
                <span className="font-mono text-[#E8F0FF] truncate">{folder}</span>
                <button
                  type="button"
                  onClick={() => void handleRemoveFolder(folder)}
                  className="text-[#8F9BAD] hover:text-[#F06D78] cursor-pointer shrink-0"
                  aria-label={`Remove folder ${folder}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Granular Memory Layer Permissions (SQLite) */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
              Memory Layer Permissions
            </h3>
            <p className="text-xs text-[#8F9BAD]">
              কোন মেমোরি লেয়ার সেভ ও সিঙ্ক হতে পারবে এখান থেকে নিয়ন্ত্রণ করো (Memory পেজের Privacy ট্যাবের সাথে সিঙ্কড)।
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadMemoryPerms().then(() => setStatusMsg('Memory permissions refreshed.'));
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#5BA2FF]" />
            <span>Refresh</span>
          </button>
        </div>

        {memoryPermError ? (
          <div className="rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 py-2 text-xs text-[#F06D78]">
            {memoryPermError}
          </div>
        ) : memoryPerms.length === 0 ? (
          <p className="text-xs text-[#8F9BAD]">Loading memory scopes...</p>
        ) : (
          <div className="divide-y divide-[#2C3340] rounded-lg border border-[#2C3340] bg-[#161A22]">
            {memoryPerms.map((perm) => (
              <div
                key={perm.scope}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono text-[#E8F0FF]">{perm.scope}</div>
                  <div className="text-[11px] text-[#8F9BAD]">
                    Updated {new Date(perm.updated_at).toLocaleTimeString()}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void handleMemoryPermToggle(perm.scope, 'allowed', perm.allowed !== 1)
                    }
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                      perm.allowed === 1
                        ? 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                        : 'border-[#F06D78]/40 bg-[#F06D78]/10 text-[#F06D78]'
                    }`}
                  >
                    {perm.allowed === 1 ? 'Allowed' : 'Blocked'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleMemoryPermToggle(
                        perm.scope,
                        'requires_confirmation',
                        perm.requires_confirmation !== 1
                      )
                    }
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                      perm.requires_confirmation === 1
                        ? 'border-[#F5B14C]/50 bg-[#F5B14C]/10 text-[#F5B14C]'
                        : 'border-[#2C3340] bg-[#111318] text-[#8F9BAD]'
                    }`}
                  >
                    {perm.requires_confirmation === 1 ? 'Ask Approval' : 'Auto Save'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Browser & Device Permissions */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
              Device &amp; Browser Permissions
            </h3>
            <p className="text-xs text-[#8F9BAD]">
              Live status from {isElectron ? 'Kitsu Desktop (Electron)' : 'your browser'}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void queryBrowserPermissions().then(() =>
                setStatusMsg('Device permissions refreshed.')
              );
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#5BA2FF]" />
            <span>Re-check</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-[#2C3340] bg-[#161A22] p-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Mic className="h-4 w-4 text-[#5BA2FF] shrink-0" />
              <div className="min-w-0">
                <div className="font-medium text-[#E8F0FF]">Microphone</div>
                <div className="text-[11px] text-[#8F9BAD]">
                  {browserPerms.microphone === 'denied'
                    ? 'Blocked — enable in browser site settings'
                    : 'Voice commands & Live Voice'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${permBadgeClass(browserPerms.microphone)}`}>
                {permLabel(browserPerms.microphone)}
              </span>
              {browserPerms.microphone !== 'granted' && browserPerms.microphone !== 'unsupported' && (
                <button
                  type="button"
                  disabled={busyPerm === 'mic'}
                  onClick={() => void requestMicrophone()}
                  className="rounded-md border border-[#368BFF]/50 bg-[#223552] px-2.5 py-1 text-[10px] font-medium text-[#E8F0FF] hover:bg-[#2A4266] cursor-pointer disabled:opacity-50"
                >
                  {busyPerm === 'mic' ? 'Asking...' : 'Request'}
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-[#2C3340] bg-[#161A22] p-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Bell className="h-4 w-4 text-[#5BA2FF] shrink-0" />
              <div className="min-w-0">
                <div className="font-medium text-[#E8F0FF]">Notifications</div>
                <div className="text-[11px] text-[#8F9BAD]">
                  {browserPerms.notifications === 'denied'
                    ? 'Blocked — enable in browser site settings'
                    : 'Timers & scheduled alerts'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${permBadgeClass(browserPerms.notifications)}`}>
                {permLabel(browserPerms.notifications)}
              </span>
              {browserPerms.notifications === 'prompt' && (
                <button
                  type="button"
                  disabled={busyPerm === 'notif'}
                  onClick={() => void requestNotifications()}
                  className="rounded-md border border-[#368BFF]/50 bg-[#223552] px-2.5 py-1 text-[10px] font-medium text-[#E8F0FF] hover:bg-[#2A4266] cursor-pointer disabled:opacity-50"
                >
                  {busyPerm === 'notif' ? 'Asking...' : 'Request'}
                </button>
              )}
              {browserPerms.notifications === 'granted' && (
                <button
                  type="button"
                  onClick={sendTestNotification}
                  className="rounded-md border border-[#42C98A]/50 bg-[#42C98A]/10 px-2.5 py-1 text-[10px] font-medium text-[#42C98A] hover:bg-[#42C98A]/20 cursor-pointer"
                >
                  Test
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-[#2C3340] bg-[#161A22] p-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Clipboard className="h-4 w-4 text-[#5BA2FF] shrink-0" />
              <div className="min-w-0">
                <div className="font-medium text-[#E8F0FF]">Clipboard Read</div>
                <div className="text-[11px] text-[#8F9BAD]">Smart Clipboard &amp; paste undo</div>
              </div>
            </div>
            <span className={`rounded-md px-2 py-0.5 text-[10px] font-medium shrink-0 ${permBadgeClass(browserPerms.clipboardRead)}`}>
              {permLabel(browserPerms.clipboardRead)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-[#2C3340] bg-[#161A22] p-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Monitor className="h-4 w-4 text-[#5BA2FF] shrink-0" />
              <div className="min-w-0">
                <div className="font-medium text-[#E8F0FF]">Screen Capture</div>
                <div className="text-[11px] text-[#8F9BAD]">
                  {isElectron ? 'Allowed locally in Electron' : 'Prompts per capture in browser'}
                </div>
              </div>
            </div>
            <span className={`rounded-md px-2 py-0.5 text-[10px] font-medium shrink-0 ${permBadgeClass(browserPerms.screenCapture)}`}>
              {permLabel(browserPerms.screenCapture)}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
