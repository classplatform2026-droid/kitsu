import { useState } from 'react';
import {
  Activity,
  Bell,
  Check,
  FolderSearch,
  Gamepad2,
  MessageSquare,
  Mic,
  Monitor,
  PictureInPicture2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AIProviderConfig, KitsuEmotion } from '../../types/kitsu';

export interface DailyTask {
  id: string;
  title: string;
  done: boolean;
}

interface SystemSummary {
  platform: string;
  arch: string;
  hostname: string;
  cpuCount: number;
  totalMemoryBytes: number;
  freeMemoryBytes: number;
}

interface FileResult {
  name: string;
  fullPath: string;
  sizeBytes: number;
}

interface RightInfoPanelProps {
  emotion: KitsuEmotion;
  isSpeaking: boolean;
  activityText: string;
  activeProvider: AIProviderConfig | null;
  tasks: DailyTask[];
  onToggleTask: (id: string) => void;
  onAddTask: (title: string) => void;
  onDeleteTask: (id: string) => void;
  onQuickChat: () => void;
  onQuickVoice: () => void;
  onQuickPlay: () => void;
  onOpenGames?: () => void;
  gameScore?: number;
  onOpenPcControl?: () => void;
  onToggleFloating: () => void;
  floatingOverlayOpen: boolean;
  systemInfo: SystemSummary | null;
  approvedFoldersCount: number;
  onSearchFiles: (query: string) => Promise<FileResult[]>;
  autonomousEnabled?: boolean;
  onToggleAutonomous?: (enabled: boolean) => void;
}

export function RightInfoPanel({
  isSpeaking,
  activityText,
  activeProvider,
  tasks,
  onToggleTask,
  onAddTask,
  onDeleteTask,
  onQuickChat,
  onQuickVoice,
  onQuickPlay,
  onOpenGames,
  gameScore = 0,
  onOpenPcControl,
  onToggleFloating,
  floatingOverlayOpen,
  systemInfo,
  approvedFoldersCount,
  onSearchFiles,
  autonomousEnabled = true,
  onToggleAutonomous,
}: RightInfoPanelProps) {
  const [utilityPanel, setUtilityPanel] = useState<'none' | 'pc' | 'files' | 'reminder'>('none');
  const [reminderInput, setReminderInput] = useState('');
  const [fileQuery, setFileQuery] = useState('');
  const [fileResults, setFileResults] = useState<FileResult[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [searchingFiles, setSearchingFiles] = useState(false);

  const visibleTasks = tasks.slice(0, 3);

  const handleSaveReminder = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = reminderInput.trim();
    if (!cleaned) return;
    onAddTask(cleaned);
    setReminderInput('');
    setUtilityPanel('none');
  };

  const handleFileSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fileQuery.trim()) return;
    setSearchingFiles(true);
    setFileError(null);
    try {
      const results = await onSearchFiles(fileQuery.trim());
      setFileResults(results);
    } catch (err) {
      setFileResults([]);
      setFileError(err instanceof Error ? err.message : 'File search failed.');
    } finally {
      setSearchingFiles(false);
    }
  };

  const formatBytes = (bytes: number) => `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;

  return (
    <div className="flex flex-col gap-4">
      {/* Card 1: Quick Actions */}
      <section className="rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Quick Actions
          </h3>
          {utilityPanel !== 'none' && (
            <button
              type="button"
              onClick={() => setUtilityPanel('none')}
              className="text-xs text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer inline-flex items-center gap-1"
            >
              <X className="h-3.5 w-3.5" />
              <span>Close</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={onQuickChat}
            className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-[#343B48] bg-[#2B3240]/60 px-2 py-2.5 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF]/60 hover:bg-[#2B3240] transition-colors cursor-pointer whitespace-nowrap"
          >
            <MessageSquare className="h-4 w-4 text-[#5BA2FF]" />
            <span>Chat</span>
          </button>

          <button
            type="button"
            onClick={onQuickVoice}
            className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-[#343B48] bg-[#2B3240]/60 px-2 py-2.5 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF]/60 hover:bg-[#2B3240] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Mic className="h-4 w-4 text-[#5BA2FF]" />
            <span>Voice</span>
          </button>

          <button
            type="button"
            onClick={() => setUtilityPanel((p) => (p === 'pc' ? 'none' : 'pc'))}
            className={`flex flex-col items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              utilityPanel === 'pc'
                ? 'border-[#368BFF] bg-[#2B3240] text-[#E8F0FF]'
                : 'border-[#343B48] bg-[#2B3240]/60 text-[#E8F0FF] hover:border-[#368BFF]/60 hover:bg-[#2B3240]'
            }`}
          >
            <Monitor className="h-4 w-4 text-[#5BA2FF]" />
            <span>PC Control</span>
          </button>

          <button
            type="button"
            onClick={() => setUtilityPanel((p) => (p === 'reminder' ? 'none' : 'reminder'))}
            className={`flex flex-col items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              utilityPanel === 'reminder'
                ? 'border-[#368BFF] bg-[#2B3240] text-[#E8F0FF]'
                : 'border-[#343B48] bg-[#2B3240]/60 text-[#E8F0FF] hover:border-[#368BFF]/60 hover:bg-[#2B3240]'
            }`}
          >
            <Bell className="h-4 w-4 text-[#5BA2FF]" />
            <span>Reminder</span>
          </button>

          <button
            type="button"
            onClick={() => setUtilityPanel((p) => (p === 'files' ? 'none' : 'files'))}
            className={`flex flex-col items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              utilityPanel === 'files'
                ? 'border-[#368BFF] bg-[#2B3240] text-[#E8F0FF]'
                : 'border-[#343B48] bg-[#2B3240]/60 text-[#E8F0FF] hover:border-[#368BFF]/60 hover:bg-[#2B3240]'
            }`}
          >
            <FolderSearch className="h-4 w-4 text-[#5BA2FF]" />
            <span>Files</span>
          </button>

          <button
            type="button"
            onClick={onQuickPlay}
            className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-[#343B48] bg-[#2B3240]/60 px-2 py-2.5 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF]/60 hover:bg-[#2B3240] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="h-4 w-4 text-[#5BA2FF]" />
            <span>Pat Kitsu</span>
          </button>
        </div>

        {onOpenGames && (
          <button
            type="button"
            onClick={onOpenGames}
            className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#368BFF]/40 bg-[#223552]/55 px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] hover:bg-[#223552]/85 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Gamepad2 className="h-4 w-4 text-[#5BA2FF] shrink-0" />
              <span>Play Mini Games with Kitsu</span>
            </span>
            <span className="font-mono text-[11px] text-[#929DAD] tabular-nums">
              {gameScore} pts
            </span>
          </button>
        )}

        {/* Inline Action Tool Area (Expands cleanly inside Quick Actions when triggered) */}
        {utilityPanel === 'pc' && (
          <div className="border-t border-[#343B48] pt-3 space-y-2.5 text-xs">
            {systemInfo && (
              <dl className="space-y-1.5">
                <div className="flex justify-between gap-3">
                  <dt className="text-[#929DAD]">System</dt>
                  <dd className="font-mono text-[#E8F0FF]">
                    {systemInfo.platform} ({systemInfo.arch})
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[#929DAD]">Memory</dt>
                  <dd className="font-mono text-[#E8F0FF] tabular-nums">
                    {formatBytes(systemInfo.freeMemoryBytes)} / {formatBytes(systemInfo.totalMemoryBytes)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[#929DAD]">CPU</dt>
                  <dd className="font-mono text-[#E8F0FF] tabular-nums">
                    {systemInfo.cpuCount} cores
                  </dd>
                </div>
              </dl>
            )}
            <div className="flex flex-col gap-2">
              {onOpenPcControl && (
                <button
                  type="button"
                  onClick={onOpenPcControl}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#368BFF] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                >
                  <Monitor className="h-3.5 w-3.5" />
                  <span>Open Voice PC Control</span>
                </button>
              )}
              <button
                type="button"
                onClick={onToggleFloating}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#2B3240] border border-[#343B48] px-3 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
              >
                <PictureInPicture2 className="h-3.5 w-3.5 text-[#5BA2FF]" />
                <span>{floatingOverlayOpen ? 'Hide Floating Companion' : 'Show Floating Companion'}</span>
              </button>
            </div>
          </div>
        )}

        {utilityPanel === 'files' && (
          <form onSubmit={handleFileSearch} className="border-t border-[#343B48] pt-3 space-y-2">
            <div className="text-[11px] text-[#929DAD]">
              Approved folders: <span className="font-mono text-[#E8F0FF] tabular-nums">{approvedFoldersCount}</span>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={fileQuery}
                onChange={(e) => setFileQuery(e.target.value)}
                placeholder="Search file name..."
                className="min-w-0 flex-1 rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-1.5 text-xs text-[#E8F0FF] placeholder:text-[#929DAD]/60 focus:border-[#368BFF] focus:outline-none"
              />
              <button
                type="submit"
                disabled={searchingFiles}
                className="rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
              >
                {searchingFiles ? '...' : 'Find'}
              </button>
            </div>
            {fileError && <p className="text-[11px] text-[#F06D78]">{fileError}</p>}
            {fileResults.length > 0 && (
              <ul className="max-h-24 overflow-y-auto divide-y divide-[#343B48] text-[11px]">
                {fileResults.map((f) => (
                  <li key={f.fullPath} className="truncate py-1 font-mono text-[#E8F0FF]" title={f.fullPath}>
                    {f.name}
                  </li>
                ))}
              </ul>
            )}
          </form>
        )}

        {utilityPanel === 'reminder' && (
          <form onSubmit={handleSaveReminder} className="border-t border-[#343B48] pt-3 flex gap-1.5">
            <input
              type="text"
              autoFocus
              value={reminderInput}
              onChange={(e) => setReminderInput(e.target.value)}
              placeholder="Add task or reminder..."
              className="min-w-0 flex-1 rounded-lg border border-[#343B48] bg-[#111318] px-2.5 py-1.5 text-xs text-[#E8F0FF] placeholder:text-[#929DAD]/60 focus:border-[#368BFF] focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
            >
              Add
            </button>
          </form>
        )}
      </section>

      {/* Card 2: Kitsu Activity */}
      <section className="rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Kitsu Activity
          </h3>
          <div className="flex items-center gap-2.5 text-xs text-[#929DAD]">
            {onToggleAutonomous && (
              <button
                type="button"
                onClick={() => onToggleAutonomous(!autonomousEnabled)}
                className="text-[11px] text-[#5BA2FF] hover:text-[#E8F0FF] transition-colors cursor-pointer"
                title={autonomousEnabled ? 'Pause autonomous idle life' : 'Resume autonomous idle life'}
              >
                {autonomousEnabled ? 'Auto Life: On' : 'Auto Life: Off'}
              </button>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  isSpeaking ? 'bg-[#368BFF]' : activeProvider?.has_api_key ? 'bg-[#42C98A]' : 'bg-[#929DAD]'
                }`}
                aria-hidden="true"
              />
              <span>{isSpeaking ? 'Live' : activeProvider?.has_api_key ? 'Online' : 'Idle'}</span>
            </span>
          </div>
        </div>

        <div className="flex items-start gap-2.5 text-xs">
          <Activity className="h-4 w-4 text-[#5BA2FF] shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-1">
            <div className="text-[#E8F0FF] font-medium">{activityText}</div>
            <div className="text-[#929DAD]">
              {activeProvider?.has_api_key
                ? `Gemini Auto · ${activeProvider.name}`
                : 'Add a Gemini API key in Settings -> API Keys'}
            </div>
          </div>
        </div>
      </section>

      {/* Card 3: Today's Tasks (Max 3 tasks) */}
      <section className="rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Today&apos;s Tasks
          </h3>
          <button
            type="button"
            onClick={() => setUtilityPanel((p) => (p === 'reminder' ? 'none' : 'reminder'))}
            className="inline-flex items-center gap-1 text-xs text-[#5BA2FF] hover:text-[#368BFF] cursor-pointer whitespace-nowrap"
            title="Add task"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </div>

        {visibleTasks.length === 0 ? (
          <p className="text-xs text-[#929DAD] py-1">
            No tasks for today. Click Add or Reminder to create one.
          </p>
        ) : (
          <ul className="divide-y divide-[#343B48]">
            {visibleTasks.map((task) => (
              <li key={task.id} className="group flex items-center justify-between gap-2.5 py-2 first:pt-0 last:pb-0">
                <button
                  type="button"
                  onClick={() => onToggleTask(task.id)}
                  className="flex flex-1 items-center gap-2.5 text-left min-w-0 cursor-pointer"
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                      task.done
                        ? 'border-[#368BFF] bg-[#368BFF] text-[#E8F0FF]'
                        : 'border-[#343B48] bg-[#191D25] group-hover:border-[#5BA2FF]'
                    }`}
                  >
                    {task.done && <Check className="h-3 w-3" />}
                  </span>
                  <span
                    className={`text-xs truncate ${
                      task.done ? 'text-[#929DAD] line-through' : 'text-[#E8F0FF]'
                    }`}
                  >
                    {task.title}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteTask(task.id)}
                  className="opacity-70 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 text-[#929DAD] hover:text-[#F06D78] transition-opacity cursor-pointer shrink-0 p-1.5 md:p-0.5"
                  aria-label={`Remove task ${task.title}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
