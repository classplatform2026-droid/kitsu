import { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  FolderPlus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton';
import { api } from '../../services/apiClient';
import { exportPortableBundle, type PortableSyncBundle } from '../../services/offline/indexedDbStore';
import { useKitsu } from '../../store/KitsuContext';
import type { BackupEntry, MongoDatabaseStatus, MongoSyncDirection } from '../../types/kitsu';

export function SettingsPage() {
  const {
    settings,
    updateAppSettings,
    characterPrefs,
    updateCharacterPrefs,
    floatingOverlayOpen,
    setFloatingOverlayOpen,
    dataDir,
    logs,
    refreshAll,
    isOnline,
    isUsingOfflineCache,
    pendingOfflineCount,
    lastOfflineSyncedAt,
    conversations,
    memories,
    setPage,
    setToolsTab,
  } = useKitsu();

  const [systemPrompt, setSystemPrompt] = useState(settings.system_prompt);
  const [newFolder, setNewFolder] = useState('');
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [backupDir, setBackupDir] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingRestoreFilename, setPendingRestoreFilename] = useState<string | null>(null);
  const [pendingUploadBase64, setPendingUploadBase64] = useState<string | null>(null);
  const [pendingUploadName, setPendingUploadName] = useState<string>('');
  const [mongoStatus, setMongoStatus] = useState<MongoDatabaseStatus | null>(null);
  const [mongoLoading, setMongoLoading] = useState(false);
  const [mongoAction, setMongoAction] = useState<'test' | MongoSyncDirection | 'toggle' | null>(null);
  const [mongoNotice, setMongoNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [showMongoCollections, setShowMongoCollections] = useState(false);

  useEffect(() => {
    setSystemPrompt(settings.system_prompt);
  }, [settings.system_prompt]);

  const loadBackups = async () => {
    const res = await api.listBackups();
    setBackups(res.backups);
    setBackupDir(res.dataDir);
  };

  const loadMongoStatus = async () => {
    setMongoLoading(true);
    try {
      const res = await api.getMongoStatus();
      setMongoStatus(res.status);
    } catch (err) {
      setMongoNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to load MongoDB status.',
      });
    } finally {
      setMongoLoading(false);
    }
  };

  useEffect(() => {
    void loadBackups();
    void loadMongoStatus();
  }, []);

  useEffect(() => {
    if (!statusMsg) return;
    const timer = window.setTimeout(() => setStatusMsg(null), 4000);
    return () => window.clearTimeout(timer);
  }, [statusMsg]);

  const handleSavePrompt = async () => {
    try {
      await updateAppSettings({ system_prompt: systemPrompt });
      setStatusMsg('System prompt saved.');
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save system prompt.');
    }
  };

  const handleAddFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFolder.trim();
    if (!cleaned) return;
    setErrorMsg(null);
    try {
      if (!settings.approved_folders.includes(cleaned)) {
        await updateAppSettings({
          approved_folders: [...settings.approved_folders, cleaned],
        });
        setStatusMsg(`Folder approved: ${cleaned}`);
      } else {
        setStatusMsg('Folder is already approved.');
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
      setStatusMsg('Folder removed.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove folder.');
    }
  };

  const handleCreateBackup = async () => {
    setErrorMsg(null);
    try {
      const res = await api.createBackup('manual');
      setStatusMsg(`Backup created: ${res.backup.filename}`);
      await loadBackups();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Backup creation failed.');
    }
  };

  const handleConfirmRestoreFile = async () => {
    if (!pendingRestoreFilename) return;
    setErrorMsg(null);
    try {
      const res = await api.restoreBackupFile(pendingRestoreFilename);
      setStatusMsg(`Database restored. Safety snapshot: ${res.safetyBackup}`);
      setPendingRestoreFilename(null);
      await refreshAll();
      await loadBackups();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Restore failed.');
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    setPendingUploadBase64(btoa(binary));
    setPendingUploadName(file.name);
  };

  const handleConfirmUploadRestore = async () => {
    if (!pendingUploadBase64) return;
    setErrorMsg(null);
    try {
      const res = await api.restoreBackupBuffer(pendingUploadBase64);
      setStatusMsg(`Imported backup restored. Safety snapshot: ${res.safetyBackup}`);
      setPendingUploadBase64(null);
      setPendingUploadName('');
      await refreshAll();
      await loadBackups();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Uploaded backup validation failed.');
    }
  };

  const handleTestMongo = async () => {
    setMongoAction('test');
    setMongoNotice(null);
    try {
      const res = await api.testMongoConnection();
      setMongoStatus(res.status);
      setMongoNotice({ kind: res.ok ? 'ok' : 'error', text: res.message });
    } catch (err) {
      setMongoNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'MongoDB connection test failed.',
      });
      await loadMongoStatus();
    } finally {
      setMongoAction(null);
    }
  };

  const handleSyncMongo = async (direction: MongoSyncDirection) => {
    setMongoAction(direction);
    setMongoNotice(null);
    try {
      const res = await api.syncMongo(direction);
      setMongoStatus(res.status);
      const summary = `Sync (${direction}) finished in ${res.result.durationMs}ms — pushed ${res.result.pushedTotal}, pulled ${res.result.pulledTotal}.`;
      setMongoNotice({
        kind: res.result.ok ? 'ok' : 'error',
        text: res.result.error ? `${summary} ${res.result.error}` : summary,
      });
      if (res.result.pulledTotal > 0) {
        await refreshAll();
      }
    } catch (err) {
      setMongoNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'MongoDB sync failed.',
      });
      await loadMongoStatus();
    } finally {
      setMongoAction(null);
    }
  };

  const handleToggleMongoAutoSync = async () => {
    if (!mongoStatus) return;
    setMongoAction('toggle');
    setMongoNotice(null);
    try {
      const next = !mongoStatus.autoSyncEnabled;
      const res = await api.setMongoAutoSync(next);
      setMongoStatus((prev) =>
        prev ? { ...prev, autoSyncEnabled: res.autoSyncEnabled } : res.status
      );
      setMongoNotice({
        kind: 'ok',
        text: res.autoSyncEnabled
          ? 'Auto-sync enabled: local changes will mirror to MongoDB automatically.'
          : 'Auto-sync paused: use manual Push/Pull/Sync whenever you want.',
      });
    } catch (err) {
      setMongoNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to update auto-sync setting.',
      });
    } finally {
      setMongoAction(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {statusMsg && (
        <div className="rounded-xl border border-[#42C98A]/50 bg-[#42C98A]/10 px-4 py-3 text-xs text-[#42C98A]">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-[#F06D78]/50 bg-[#F06D78]/10 px-4 py-3 text-xs text-[#F06D78]">
          {errorMsg}
        </div>
      )}

      {/* PWA App Install, Offline Cache & Portable Sync */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2C3340] pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#2C3340] bg-[#161A22] text-[#368BFF]">
              <Smartphone className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
                PWA Install &amp; Offline Sync
              </h2>
              <p className="text-xs text-[#8F9BAD]">
                Install Kitsu on Android/Windows, inspect local IndexedDB cache, or transfer data across devices.
              </p>
            </div>
          </div>

          <PWAInstallButton showGuideWhenUnavailable />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
          <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3 space-y-1">
            <div className="text-[#8F9BAD]">Connectivity</div>
            <div className={isOnline ? 'font-semibold text-[#42C98A]' : 'font-semibold text-[#F5B74F]'}>
              {isOnline ? (isUsingOfflineCache ? 'Online (Cache Fallback)' : 'Online · Connected') : 'Offline Mode'}
            </div>
          </div>
          <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3 space-y-1">
            <div className="text-[#8F9BAD]">IndexedDB Local Cache</div>
            <div className="font-mono text-[#E8F0FF] tabular-nums">
              {conversations.length} chats · {memories.length} memories
            </div>
          </div>
          <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3 space-y-1">
            <div className="text-[#8F9BAD]">Sync Status</div>
            <div className="text-[#E8F0FF] truncate">
              {pendingOfflineCount > 0
                ? `${pendingOfflineCount} offline edits queued`
                : lastOfflineSyncedAt
                  ? `Cached ${new Date(lastOfflineSyncedAt).toLocaleTimeString()}`
                  : 'Local storage active'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-[#8F9BAD] max-w-xl">
            Cloud Sync via Firebase is disabled. Export a portable JSON sync bundle (API keys excluded) to transfer chats, memories, and preferences across devices.
          </p>
          <button
            type="button"
            onClick={() => {
              void (async () => {
                setErrorMsg(null);
                try {
                  const bundle: PortableSyncBundle = await exportPortableBundle();
                  const blob = new Blob([JSON.stringify(bundle, null, 2)], {
                    type: 'application/json',
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `kitsu-sync-bundle-${new Date().toISOString().slice(0, 10)}.json`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                  setStatusMsg('Portable JSON sync bundle exported (API keys excluded).');
                } catch (err) {
                  setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
                }
              })();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3.5 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5 text-[#5BA2FF]" />
            <span>Export JSON Sync Bundle</span>
          </button>
        </div>
      </section>

      {/* System Prompt */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
              Kitsu System Prompt
            </h2>
            <p className="text-xs text-[#8F9BAD]">
              Customize Kitsu&apos;s core personality, conciseness, and multilingual behavior.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSavePrompt()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save Prompt</span>
          </button>
        </div>

        <textarea
          rows={6}
          value={systemPrompt}
          onChange={(e) => setSystemPrompt(e.target.value)}
          className="w-full rounded-lg border border-[#2C3340] bg-[#111318] p-3.5 text-xs font-mono leading-relaxed text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
        />
      </section>

      {/* Desktop, Windows & Language Behavior */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-4">
        <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
          Desktop &amp; Behavior
        </h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#8F9BAD] mb-1.5">
              Preferred Language
            </label>
            <select
              value={settings.language}
              onChange={(e) => void updateAppSettings({ language: e.target.value })}
              className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
            >
              <option value="auto">Auto-detect (English / বাংলা / Banglish)</option>
              <option value="en">English</option>
              <option value="bn">Bangla (বাংলা)</option>
              <option value="banglish">Banglish</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8F9BAD] mb-1.5">
              Interface Theme
            </label>
            <div className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-sm text-[#E8F0FF]">
              Graphite + Electric Blue (Dark)
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-1">
          <button
            type="button"
            onClick={() =>
              void updateAppSettings({ start_with_windows: !settings.start_with_windows })
            }
            className="flex items-center justify-between gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-3 text-xs cursor-pointer hover:bg-[#252B37]/60"
          >
            <span className="text-[#E8F0FF]">Start with Windows</span>
            <span className={settings.start_with_windows ? 'text-[#42C98A] font-medium' : 'text-[#8F9BAD]'}>
              {settings.start_with_windows ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              void updateAppSettings({ minimize_to_tray: !settings.minimize_to_tray })
            }
            className="flex items-center justify-between gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-3 text-xs cursor-pointer hover:bg-[#252B37]/60"
          >
            <span className="text-[#E8F0FF]">Minimize to System Tray</span>
            <span className={settings.minimize_to_tray ? 'text-[#42C98A] font-medium' : 'text-[#8F9BAD]'}>
              {settings.minimize_to_tray ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (window.kitsuDesktop?.isElectron) {
                void updateCharacterPrefs({
                  floating_enabled: characterPrefs.floating_enabled === 1 ? 0 : 1,
                });
              } else {
                setFloatingOverlayOpen(!floatingOverlayOpen);
              }
            }}
            className="flex items-center justify-between gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-3 text-xs cursor-pointer hover:bg-[#252B37]/60"
          >
            <span className="text-[#E8F0FF]">
              {typeof window !== 'undefined' && window.kitsuDesktop?.isElectron
                ? 'Desktop Floating Companion'
                : 'Floating Companion Overlay'}
            </span>
            <span
              className={
                (
                  typeof window !== 'undefined' && window.kitsuDesktop?.isElectron
                    ? Boolean(characterPrefs.floating_enabled)
                    : floatingOverlayOpen
                )
                  ? 'text-[#42C98A] font-medium'
                  : 'text-[#8F9BAD]'
              }
            >
              {typeof window !== 'undefined' && window.kitsuDesktop?.isElectron
                ? characterPrefs.floating_enabled
                  ? 'Enabled'
                  : 'Hidden'
                : floatingOverlayOpen
                  ? 'Visible'
                  : 'Hidden'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-2 border-t border-[#2C3340]">
          <button
            type="button"
            onClick={() => {
              setToolsTab('mobile_remote');
              setPage('tools');
            }}
            className="flex items-center justify-between gap-2 rounded-lg border border-[#368BFF]/40 bg-[#161A22] px-4 py-3 text-xs cursor-pointer hover:bg-[#223552]/50"
          >
            <span className="inline-flex items-center gap-2 text-[#E8F0FF]">
              <Smartphone className="h-3.5 w-3.5 text-[#5BA2FF]" />
              <span>Wi-Fi Mobile Remote</span>
            </span>
            <span
              className={
                settings.mobile_remote_auto_start
                  ? 'text-[#42C98A] font-medium'
                  : 'text-[#5BA2FF] font-medium'
              }
            >
              {settings.mobile_remote_auto_start ? 'Auto On · Open' : 'Open QR'}
            </span>
          </button>
          <button
            type="button"
            onClick={() =>
              void updateAppSettings({
                smart_clipboard_enabled: settings.smart_clipboard_enabled === false,
              })
            }
            className="flex items-center justify-between gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-3 text-xs cursor-pointer hover:bg-[#252B37]/60"
          >
            <span className="text-[#E8F0FF]">Smart Clipboard Helper</span>
            <span
              className={
                settings.smart_clipboard_enabled !== false
                  ? 'text-[#42C98A] font-medium'
                  : 'text-[#8F9BAD]'
              }
            >
              {settings.smart_clipboard_enabled !== false ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              void updateAppSettings({
                screen_hotkey_enabled: settings.screen_hotkey_enabled === false,
              })
            }
            className="flex items-center justify-between gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-3 text-xs cursor-pointer hover:bg-[#252B37]/60"
          >
            <span className="text-[#E8F0FF]">Screen-Reading Hotkey (Ctrl+Shift+K)</span>
            <span
              className={
                settings.screen_hotkey_enabled !== false
                  ? 'text-[#42C98A] font-medium'
                  : 'text-[#8F9BAD]'
              }
            >
              {settings.screen_hotkey_enabled !== false ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              void updateAppSettings({
                vault_auto_scan_enabled: settings.vault_auto_scan_enabled === false,
              })
            }
            className="flex items-center justify-between gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-3 text-xs cursor-pointer hover:bg-[#252B37]/60"
          >
            <span className="text-[#E8F0FF]">Photo Vault Auto-Scan</span>
            <span
              className={
                settings.vault_auto_scan_enabled !== false
                  ? 'text-[#42C98A] font-medium'
                  : 'text-[#8F9BAD]'
              }
            >
              {settings.vault_auto_scan_enabled !== false ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              void updateAppSettings({
                vault_ai_tagging_enabled: settings.vault_ai_tagging_enabled === false,
              })
            }
            className="flex items-center justify-between gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-3 text-xs cursor-pointer hover:bg-[#252B37]/60"
          >
            <span className="text-[#E8F0FF]">Photo Vault AI Vision Tagging</span>
            <span
              className={
                settings.vault_ai_tagging_enabled !== false
                  ? 'text-[#42C98A] font-medium'
                  : 'text-[#8F9BAD]'
              }
            >
              {settings.vault_ai_tagging_enabled !== false ? 'On' : 'Off'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-2 border-t border-[#2C3340]">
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
                  enabled: !(settings.pc_control?.enabled ?? true),
                },
              })
            }
            className="flex items-center justify-between gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-3 text-xs cursor-pointer hover:bg-[#252B37]/60"
          >
            <span className="text-[#E8F0FF]">Windows Voice PC Control</span>
            <span
              className={
                settings.pc_control?.enabled !== false
                  ? 'text-[#42C98A] font-medium'
                  : 'text-[#8F9BAD]'
              }
            >
              {settings.pc_control?.enabled !== false ? 'Enabled' : 'Disabled'}
            </span>
          </button>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-2 text-xs">
            <label htmlFor="pc-log-retention" className="text-[#E8F0FF]">
              PC Control Log Retention
            </label>
            <select
              id="pc-log-retention"
              value={settings.pc_control?.logRetentionDays ?? 30}
              onChange={(e) =>
                void updateAppSettings({
                  pc_control: {
                    ...(settings.pc_control || {
                      enabled: true,
                      wakeWordEnabled: false,
                      wakeWord: 'kitsu',
                      allowScreenVisionUpload: false,
                      logRetentionDays: 30,
                    }),
                    logRetentionDays: Number(e.target.value) || 30,
                  },
                })
              }
              className="rounded border border-[#2C3340] bg-[#111318] px-2 py-1 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
            >
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
              <option value={90}>90 days</option>
            </select>
          </div>
        </div>
      </section>

      {/* Approved Folders for Safe File Access */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-3">
        <div>
          <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
            Approved File Search Folders
          </h2>
          <p className="text-xs text-[#8F9BAD]">
            Local file search is strictly restricted to folders you explicitly approve here.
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

        {settings.approved_folders.length > 0 && (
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

      {/* Dual Database: Local SQLite + MongoDB Sync */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2C3340] pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#2C3340] bg-[#161A22] text-[#42C98A]">
              <Database className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
                  MongoDB Cloud Sync (Dual DB)
                </h2>
                <span
                  className={
                    mongoStatus?.connected
                      ? 'rounded-md border border-[#42C98A]/40 bg-[#42C98A]/10 px-2 py-0.5 text-[11px] font-medium text-[#42C98A]'
                      : mongoStatus?.configured
                        ? 'rounded-md border border-[#F5B74F]/40 bg-[#F5B74F]/10 px-2 py-0.5 text-[11px] font-medium text-[#F5B74F]'
                        : 'rounded-md border border-[#2C3340] bg-[#161A22] px-2 py-0.5 text-[11px] font-medium text-[#8F9BAD]'
                  }
                >
                  {mongoStatus?.connected
                    ? 'Connected'
                    : mongoStatus?.configured
                      ? 'Offline'
                      : 'Not Configured'}
                </span>
              </div>
              <p className="text-xs text-[#8F9BAD]">
                Keep local SQLite as the fast primary DB and mirror chats, memories, tasks, notes, schedules, and Doc Brain to MongoDB.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!mongoStatus || mongoAction !== null}
              onClick={() => void handleToggleMongoAutoSync()}
              className="flex items-center gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs hover:border-[#368BFF] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <span className="text-[#8F9BAD]">Auto-Sync</span>
              <span
                className={
                  mongoStatus?.autoSyncEnabled ? 'font-semibold text-[#42C98A]' : 'text-[#8F9BAD]'
                }
              >
                {mongoStatus?.autoSyncEnabled ? 'On' : 'Off'}
              </span>
            </button>

            <button
              type="button"
              disabled={mongoLoading || mongoAction !== null}
              onClick={() => void loadMongoStatus()}
              className="inline-flex items-center justify-center rounded-lg border border-[#2C3340] bg-[#161A22] p-2 text-[#8F9BAD] hover:border-[#368BFF] hover:text-[#E8F0FF] disabled:opacity-50 cursor-pointer"
              aria-label="Refresh MongoDB status"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${mongoLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3 space-y-1 min-w-0">
            <div className="text-[#8F9BAD]">Cluster Host</div>
            <div
              className="font-mono text-[#E8F0FF] truncate"
              title={mongoStatus?.hostLabel || 'Not configured'}
            >
              {mongoStatus?.hostLabel || 'Env not set'}
            </div>
          </div>

          <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3 space-y-1 min-w-0">
            <div className="text-[#8F9BAD]">MongoDB Database</div>
            <div className="font-mono text-[#E8F0FF] truncate">
              {mongoStatus?.dbName || 'kitsu_assistant'}
            </div>
          </div>

          <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3 space-y-1">
            <div className="text-[#8F9BAD]">Records (SQLite / Mongo)</div>
            <div className="font-mono text-[#E8F0FF] tabular-nums">
              {mongoStatus
                ? `${mongoStatus.totalLocalDocs} / ${mongoStatus.totalMongoDocs === null ? '—' : mongoStatus.totalMongoDocs}`
                : '—'}
            </div>
          </div>

          <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3 space-y-1">
            <div className="text-[#8F9BAD]">Last Sync / Latency</div>
            <div className="text-[#E8F0FF] truncate tabular-nums">
              {mongoStatus?.lastSyncedAt
                ? `${new Date(mongoStatus.lastSyncedAt).toLocaleTimeString()}${mongoStatus.latencyMs !== null ? ` · ${mongoStatus.latencyMs}ms` : ''}`
                : mongoStatus?.latencyMs !== null && mongoStatus?.latencyMs !== undefined
                  ? `Never · ${mongoStatus.latencyMs}ms`
                  : 'Never synced'}
            </div>
          </div>
        </div>

        {mongoNotice && (
          <div
            className={
              mongoNotice.kind === 'ok'
                ? 'rounded-lg border border-[#42C98A]/40 bg-[#42C98A]/10 px-3 py-2 text-xs text-[#42C98A]'
                : 'rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 py-2 text-xs text-[#F06D78]'
            }
          >
            {mongoNotice.text}
          </div>
        )}

        {!mongoNotice && mongoStatus?.lastError && (
          <div className="rounded-lg border border-[#F5B74F]/40 bg-[#F5B74F]/10 px-3 py-2 text-xs text-[#F5B74F]">
            {mongoStatus.lastError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={mongoAction !== null}
            onClick={() => void handleTestMongo()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3.5 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#5BA2FF] ${mongoAction === 'test' ? 'animate-spin' : ''}`} />
            <span>{mongoAction === 'test' ? 'Testing...' : 'Test Connection'}</span>
          </button>

          <button
            type="button"
            disabled={!mongoStatus?.configured || mongoAction !== null}
            onClick={() => void handleSyncMongo('push')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3.5 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <ArrowUpFromLine className="h-3.5 w-3.5 text-[#42C98A]" />
            <span>{mongoAction === 'push' ? 'Pushing...' : 'Push → MongoDB'}</span>
          </button>

          <button
            type="button"
            disabled={!mongoStatus?.configured || mongoAction !== null}
            onClick={() => void handleSyncMongo('pull')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3.5 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <ArrowDownToLine className="h-3.5 w-3.5 text-[#F5B74F]" />
            <span>{mongoAction === 'pull' ? 'Pulling...' : 'Pull ← MongoDB'}</span>
          </button>

          <button
            type="button"
            disabled={!mongoStatus?.configured || mongoAction !== null}
            onClick={() => void handleSyncMongo('both')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span>{mongoAction === 'both' ? 'Syncing...' : 'Two-Way Sync'}</span>
          </button>

          {mongoStatus && mongoStatus.collections.length > 0 && (
            <button
              type="button"
              onClick={() => setShowMongoCollections((prev) => !prev)}
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
            >
              <span>Collections ({mongoStatus.collections.length})</span>
              {showMongoCollections ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>

        {showMongoCollections && mongoStatus && (
          <div className="overflow-x-auto rounded-lg border border-[#2C3340] bg-[#161A22]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#2C3340] text-[#8F9BAD]">
                <tr>
                  <th className="px-3 py-2 font-medium">Collection</th>
                  <th className="px-3 py-2 font-medium text-right">Local SQLite</th>
                  <th className="px-3 py-2 font-medium text-right">MongoDB</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2C3340]">
                {mongoStatus.collections.map((c) => (
                  <tr key={c.table}>
                    <td className="px-3 py-2">
                      <div className="text-[#E8F0FF]">{c.label}</div>
                      <div className="font-mono text-[11px] text-[#8F9BAD]">{c.collection}</div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-[#E8F0FF] tabular-nums">
                      {c.localCount}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-[#8F9BAD] tabular-nums">
                      {c.mongoCount === null ? '—' : c.mongoCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-start gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2.5 text-[11px] text-[#8F9BAD]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#42C98A] mt-0.5" />
          <div className="space-y-1">
            <div>
              Configure <span className="font-mono text-[#E8F0FF]">MONGODB_URI</span> (and optional{' '}
              <span className="font-mono text-[#E8F0FF]">MONGODB_DB_NAME</span>) on the server via{' '}
              <span className="font-mono text-[#E8F0FF]">.env</span> or environment secrets, then click{' '}
              <strong className="text-[#E8F0FF]">Test Connection</strong>. Credentials are never exposed to the browser.
            </div>
            <div>
              Local-only security tables excluded from MongoDB sync:{' '}
              <span className="font-mono text-[#E8F0FF]">
                {(mongoStatus?.excludedLocalOnlyTables || [
                  'ai_providers',
                  'mcp_credentials',
                  'mcp_oauth_states',
                  'mcp_user_sessions',
                ]).join(', ')}
              </span>
              .
            </div>
          </div>
        </div>
      </section>

      {/* Backup and Restore */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2C3340] pb-3">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
              Database Backup &amp; Restore
            </h2>
            <p className="text-xs text-[#8F9BAD] font-mono truncate" title={backupDir || dataDir || './data'}>
              Data directory: {backupDir || dataDir || './data'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCreateBackup()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Create Backup</span>
            </button>

            <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer whitespace-nowrap shrink-0">
              <Upload className="h-3.5 w-3.5" />
              <span>Import Backup File</span>
              <input
                type="file"
                accept=".sqlite,.db"
                onChange={(e) => void handleFileSelected(e)}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {pendingUploadBase64 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#F06D78]/50 bg-[#F06D78]/10 p-3 text-xs">
            <span className="text-[#E8F0FF]">
              Confirm restoring from uploaded file <strong>{pendingUploadName}</strong>? A safety snapshot will be created first.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleConfirmUploadRestore()}
                className="rounded-lg bg-[#F06D78] px-3 py-1.5 font-semibold text-[#111318] cursor-pointer whitespace-nowrap shrink-0"
              >
                Confirm Restore
              </button>
              <button
                type="button"
                onClick={() => setPendingUploadBase64(null)}
                className="rounded-lg border border-[#2C3340] px-3 py-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {pendingRestoreFilename && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#F06D78]/50 bg-[#F06D78]/10 p-3 text-xs">
            <span className="text-[#E8F0FF]">
              Confirm overwriting active database with <strong>{pendingRestoreFilename}</strong>?
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleConfirmRestoreFile()}
                className="rounded-lg bg-[#F06D78] px-3 py-1.5 font-semibold text-[#111318] cursor-pointer whitespace-nowrap shrink-0"
              >
                Overwrite &amp; Restore
              </button>
              <button
                type="button"
                onClick={() => setPendingRestoreFilename(null)}
                className="rounded-lg border border-[#2C3340] px-3 py-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {backups.length === 0 ? (
          <p className="text-xs text-[#8F9BAD]">No backups created yet.</p>
        ) : (
          <div className="divide-y divide-[#2C3340]">
            {backups.map((b) => (
              <div key={b.filename} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                <div className="min-w-0">
                  <div className="font-mono text-[#E8F0FF] truncate">{b.filename}</div>
                  <div className="text-[#8F9BAD] tabular-nums">
                    {(b.sizeBytes / 1024).toFixed(1)} KB · {new Date(b.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={`/api/backups/${encodeURIComponent(b.filename)}/download`}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-[#E8F0FF] hover:bg-[#252B37] whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setPendingRestoreFilename(b.filename)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-[#E8F0FF] hover:bg-[#223552] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Restore</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Application Logs & About */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8 rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Recent Application Logs
          </h3>
          {logs.length === 0 ? (
            <p className="mt-3 text-xs text-[#8F9BAD]">No recent application logs yet.</p>
          ) : (
            <div className="mt-3 max-h-48 overflow-y-auto divide-y divide-[#2C3340] text-xs">
              {logs.map((l) => (
                <div key={l.id} className="py-2 flex items-start justify-between gap-3">
                  <div className="min-w-0 break-words">
                    <span className="font-mono text-[#5BA2FF]">[{l.category}]</span>{' '}
                    <span className={l.level === 'error' ? 'text-[#F06D78]' : 'text-[#E8F0FF]'}>
                      {l.message}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-[#8F9BAD] shrink-0 tabular-nums">
                    {new Date(l.created_at).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-2">
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">About Kitsu</h3>
          <p className="text-xs text-[#8F9BAD] leading-relaxed">
            Kitsu Desktop Assistant v1.0.0 — Local-first AI desktop companion for Windows 10 &amp; 11 with SVG fox character, SQLite persistence, and multi-provider AI integration.
          </p>
          <div className="pt-2 text-xs text-[#8F9BAD] space-y-1">
            <div>Database: SQLite (WAL) + MongoDB (optional sync)</div>
            <div>Renderer: React 19 + TypeScript</div>
            <div>Desktop Shell: Electron + Preload IPC</div>
          </div>
        </div>
      </section>
    </div>
  );
}
