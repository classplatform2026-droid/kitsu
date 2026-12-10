import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Brain,
  Cpu,
  FolderSearch,
  HardDrive,
  MessageSquare,
  Monitor,
  PictureInPicture2,
  Sparkles,
} from 'lucide-react';
import { KitsuCharacter } from '../../components/character/KitsuCharacter';
import { api } from '../../services/apiClient';
import { useKitsu } from '../../store/KitsuContext';

interface SysInfo {
  platform: string;
  arch: string;
  hostname: string;
  osRelease: string;
  cpuCount: number;
  cpuModel: string;
  totalMemoryBytes: number;
  freeMemoryBytes: number;
  uptimeSeconds: number;
  nodeVersion: string;
}

export function DashboardPage() {
  const {
    emotion,
    setEmotion,
    isSpeaking,
    mouthLevel,
    characterPrefs,
    conversations,
    memories,
    activeProvider,
    usage,
    settings,
    setPage,
    openConversationInChat,
    createNewChat,
    floatingOverlayOpen,
    setFloatingOverlayOpen,
  } = useKitsu();

  const [systemInfo, setSystemInfo] = useState<SysInfo | null>(null);
  const [fileQuery, setFileQuery] = useState('');
  const [fileResults, setFileResults] = useState<
    Array<{ name: string; fullPath: string; sizeBytes: number }>
  >([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [searchingFiles, setSearchingFiles] = useState(false);

  useEffect(() => {
    api
      .getSystemInfo()
      .then((res) => setSystemInfo(res.systemInfo))
      .catch(() => setSystemInfo(null));
  }, []);

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? 'Good morning!' : hour < 18 ? 'Good afternoon!' : 'Good evening!';

  const enabledMemoriesCount = memories.filter((m) => m.is_enabled === 1).length;

  const handleKitsuPoke = () => {
    setEmotion('excited', { durationMs: 3200 });
  };

  const handleFileSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fileQuery.trim()) return;
    setSearchingFiles(true);
    setFileError(null);
    try {
      const res = await api.searchApprovedFiles(fileQuery);
      setFileResults(res.results);
    } catch (err) {
      setFileResults([]);
      setFileError(err instanceof Error ? err.message : 'File search failed.');
    } finally {
      setSearchingFiles(false);
    }
  };

  const formatBytes = (bytes: number) => {
    const gb = bytes / (1024 * 1024 * 1024);
    return `${gb.toFixed(1)} GB`;
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Primary Hero Row */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-between rounded-xl border border-[#2C3340] bg-[#1D222B] p-6">
          <div className="space-y-2.5">
            <div className="text-xs font-medium text-[#5BA2FF]">
              Kitsu Companion · {activeProvider ? activeProvider.name : 'Provider Unset'}
            </div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#E8F0FF]">
              {greeting} Ready to work together today?
            </h2>
            <p className="text-sm leading-relaxed text-[#8F9BAD] max-w-xl">
              Chat naturally in English, বাংলা, or Banglish, keep approved project memories,
              hear cute neural voice replies, and float Kitsu beside your workspace.
            </p>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void createNewChat()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquare className="h-3.5 w-3.5 shrink-0" />
              <span>Start Conversation</span>
            </button>
            <button
              type="button"
              onClick={() =>
                window.kitsuDesktop?.isElectron
                  ? window.kitsuDesktop.toggleCompanion?.()
                  : setFloatingOverlayOpen(!floatingOverlayOpen)
              }
              className="inline-flex items-center gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PictureInPicture2 className="h-3.5 w-3.5 shrink-0 text-[#5BA2FF]" />
              <span>{floatingOverlayOpen ? 'Hide Floating Kitsu' : 'Launch Floating Kitsu'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPage('studio')}
              className="inline-flex items-center gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-2 text-xs font-medium text-[#8F9BAD] hover:text-[#E8F0FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>Character Studio</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col items-center justify-center rounded-xl border border-[#2C3340] bg-[#1D222B] p-6 text-center">
          <KitsuCharacter
            emotion={emotion}
            preferences={characterPrefs}
            isSpeaking={isSpeaking}
            mouthLevel={mouthLevel}
            sizePx={184}
            onInteractClick={handleKitsuPoke}
          />
          <div className="mt-2 text-xs text-[#8F9BAD]">
            Mood: <span className="font-medium text-[#E8F0FF]">{emotion}</span> · Click Kitsu to interact
          </div>
        </div>
      </section>

      {/* Clean Single-Surface Summary Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setPage('providers')}
          className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 text-left hover:border-[#368BFF]/50 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[#8F9BAD]">
            <span>AI Provider</span>
            <Cpu className="h-4 w-4 text-[#5BA2FF]" />
          </div>
          <div className="mt-2 font-display text-base font-semibold text-[#E8F0FF] truncate">
            {activeProvider ? activeProvider.model : 'Not configured'}
          </div>
          <div className="mt-1 text-xs text-[#8F9BAD] flex items-center gap-1.5">
            <span className={activeProvider?.has_api_key || activeProvider?.type === 'ollama' ? 'text-[#42C98A]' : 'text-[#F06D78]'}>
              {activeProvider?.has_api_key || activeProvider?.type === 'ollama' ? 'Ready' : 'Key Required'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{activeProvider?.name || 'None'}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPage('history')}
          className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 text-left hover:border-[#368BFF]/50 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[#8F9BAD]">
            <span>Conversations</span>
            <MessageSquare className="h-4 w-4 text-[#5BA2FF]" />
          </div>
          <div className="mt-2 font-display text-2xl font-semibold text-[#E8F0FF] tabular-nums">
            {conversations.length}
          </div>
          <div className="mt-1 text-xs text-[#8F9BAD]">Saved locally in SQLite</div>
        </button>

        <button
          type="button"
          onClick={() => setPage('memory')}
          className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 text-left hover:border-[#368BFF]/50 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[#8F9BAD]">
            <span>Active Memories</span>
            <Brain className="h-4 w-4 text-[#5BA2FF]" />
          </div>
          <div className="mt-2 font-display text-2xl font-semibold text-[#E8F0FF] tabular-nums">
            {enabledMemoriesCount} / {memories.length}
          </div>
          <div className="mt-1 text-xs text-[#8F9BAD]">
            {settings.memory_enabled ? 'Memory context active' : 'Memory paused'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPage('providers')}
          className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 text-left hover:border-[#368BFF]/50 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[#8F9BAD]">
            <span>Token Usage</span>
            <HardDrive className="h-4 w-4 text-[#5BA2FF]" />
          </div>
          <div className="mt-2 font-display text-2xl font-semibold text-[#E8F0FF] tabular-nums">
            {(usage?.total_tokens ?? 0).toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-[#8F9BAD] tabular-nums">
            {(usage?.request_count ?? 0).toLocaleString()} AI turns logged
          </div>
        </button>
      </section>

      {/* Recent Conversations & System Assistant */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
          <div className="flex items-center justify-between border-b border-[#2C3340] pb-3">
            <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
              Recent Conversations
            </h3>
            <button
              type="button"
              onClick={() => setPage('history')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#5BA2FF] hover:text-[#368BFF] cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>View all</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {conversations.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#8F9BAD]">
              No conversations yet. Start a new chat with Kitsu above.
            </div>
          ) : (
            <div className="divide-y divide-[#2C3340]">
              {conversations.slice(0, 5).map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => openConversationInChat(conv.id)}
                  className="flex w-full items-center justify-between gap-4 py-3 text-left hover:bg-[#252B37]/60 px-2 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#E8F0FF] truncate">
                      {conv.title}
                    </div>
                    <div className="mt-0.5 text-xs text-[#8F9BAD] truncate">
                      {conv.last_message_preview || 'Empty conversation'}
                    </div>
                  </div>
                  <div className="shrink-0 text-right text-xs text-[#8F9BAD] tabular-nums">
                    <div>{conv.message_count ?? 0} msgs</div>
                    <div>{new Date(conv.updated_at).toLocaleDateString()}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Desktop & File Assistant Panel (No nested card boxes) */}
        <div className="lg:col-span-5 flex flex-col justify-between space-y-4 rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
          <div>
            <div className="flex items-center justify-between border-b border-[#2C3340] pb-3">
              <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                Desktop &amp; File Assistant
              </h3>
              <Monitor className="h-4 w-4 text-[#5BA2FF]" />
            </div>

            {systemInfo && (
              <dl className="mt-3 divide-y divide-[#2C3340] text-xs">
                <div className="flex items-center justify-between py-2">
                  <dt className="text-[#8F9BAD]">Platform</dt>
                  <dd className="font-mono text-[#E8F0FF]">
                    {systemInfo.platform} ({systemInfo.arch})
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-[#8F9BAD]">Memory Free</dt>
                  <dd className="font-mono text-[#E8F0FF] tabular-nums">
                    {formatBytes(systemInfo.freeMemoryBytes)} / {formatBytes(systemInfo.totalMemoryBytes)}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-[#8F9BAD]">CPU Cores</dt>
                  <dd className="font-mono text-[#E8F0FF] tabular-nums">
                    {systemInfo.cpuCount} cores
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2 gap-4">
                  <dt className="text-[#8F9BAD] shrink-0">Host</dt>
                  <dd className="font-mono text-[#E8F0FF] truncate">{systemInfo.hostname}</dd>
                </div>
              </dl>
            )}
          </div>

          <form onSubmit={handleFileSearch} className="space-y-2 border-t border-[#2C3340] pt-3">
            <label className="block text-xs font-medium text-[#8F9BAD]">
              Search Approved Folders ({settings.approved_folders.length} approved)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={fileQuery}
                onChange={(e) => setFileQuery(e.target.value)}
                placeholder="Search file name..."
                className="min-w-0 flex-1 rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#8F9BAD]/60 focus:border-[#368BFF] focus:outline-none"
              />
              <button
                type="submit"
                disabled={searchingFiles}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#252B37] border border-[#2C3340] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#2C3340] cursor-pointer whitespace-nowrap shrink-0"
              >
                <FolderSearch className="h-3.5 w-3.5" />
                <span>{searchingFiles ? 'Searching...' : 'Search'}</span>
              </button>
            </div>
            {fileError && <p className="text-xs text-[#F06D78]">{fileError}</p>}
            {fileResults.length > 0 && (
              <ul className="max-h-28 overflow-y-auto divide-y divide-[#2C3340] text-xs">
                {fileResults.map((f) => (
                  <li key={f.fullPath} className="truncate py-1 font-mono text-[#E8F0FF]" title={f.fullPath}>
                    {f.name} · <span className="text-[#8F9BAD]">{f.fullPath}</span>
                  </li>
                ))}
              </ul>
            )}
          </form>
        </div>
      </section>
    </div>
  );
}
