import { BookOpen, Bot, CalendarClock, CheckSquare, Gamepad2, Images, Monitor, Smartphone } from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';
import { GamesPage } from '../Games/GamesPage';
import { PcControlPage } from '../PcControl/PcControlPage';
import { ScreenshotVaultPage } from '../Vault/ScreenshotVaultPage';
import { AgentModePanel } from './AgentModePanel';
import { DocBrainPanel } from './DocBrainPanel';
import { MobileRemotePanel } from './MobileRemotePanel';
import { SchedulesPanel } from './SchedulesPanel';
import { TodoListPanel } from './TodoListPanel';

export function ToolsHubPage() {
  const {
    toolsTab,
    setToolsTab,
    gameMemory,
    tasks,
    schedules,
    pendingScheduleApprovals,
    missedSchedules,
  } = useKitsu();
  const pendingTasksCount = tasks.filter((t) => !t.done).length;
  const activeSchedulesCount = schedules.filter((s) => s.enabled).length;
  const scheduleAttentionCount = pendingScheduleApprovals.length + missedSchedules.length;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      {/* Unified Tools Segmented Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-full md:w-auto max-w-full overflow-x-auto no-scrollbar">
          <div
            className="inline-flex flex-nowrap md:flex-wrap items-center gap-1 rounded-xl border border-[#2C3340] bg-[#161A22] p-1"
            role="tablist"
            aria-label="Tools sections"
          >
            <button
              type="button"
              role="tab"
              aria-selected={toolsTab === 'agent'}
              onClick={() => setToolsTab('agent')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                toolsTab === 'agent'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <Bot className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>AI Agent</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={toolsTab === 'doc_brain'}
              onClick={() => setToolsTab('doc_brain')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                toolsTab === 'doc_brain'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>Doc Brain</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={toolsTab === 'games'}
              onClick={() => setToolsTab('games')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                toolsTab === 'games'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <Gamepad2 className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>Mini Games</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={toolsTab === 'pc_control'}
              onClick={() => setToolsTab('pc_control')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                toolsTab === 'pc_control'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <Monitor className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>PC Control</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={toolsTab === 'mobile_remote'}
              onClick={() => setToolsTab('mobile_remote')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                toolsTab === 'mobile_remote'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>Mobile Remote</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={toolsTab === 'vault'}
              onClick={() => setToolsTab('vault')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                toolsTab === 'vault'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <Images className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>Photo Vault</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={toolsTab === 'todo'}
              onClick={() => setToolsTab('todo')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                toolsTab === 'todo'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <CheckSquare className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>To-Do List</span>
              {pendingTasksCount > 0 && (
                <span className="font-mono text-[11px] text-[#8F9BAD] tabular-nums">
                  {pendingTasksCount}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={toolsTab === 'schedules'}
              onClick={() => setToolsTab('schedules')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                toolsTab === 'schedules'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <CalendarClock className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>Automations</span>
              {(scheduleAttentionCount > 0 || activeSchedulesCount > 0) && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    scheduleAttentionCount > 0 ? 'text-[#F59E0B]' : 'text-[#8F9BAD]'
                  }`}
                >
                  {scheduleAttentionCount > 0 ? scheduleAttentionCount : activeSchedulesCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="text-xs text-[#8F9BAD] tabular-nums">
          Game Score: {gameMemory.totalScore} · Pending Tasks: {pendingTasksCount} · Automations: {activeSchedulesCount}
        </div>
      </div>

      {toolsTab === 'agent' && <AgentModePanel />}
      {toolsTab === 'doc_brain' && <DocBrainPanel />}
      {toolsTab === 'games' && <GamesPage />}
      {toolsTab === 'pc_control' && <PcControlPage />}
      {toolsTab === 'mobile_remote' && <MobileRemotePanel />}
      {toolsTab === 'vault' && <ScreenshotVaultPage />}
      {toolsTab === 'todo' && <TodoListPanel />}
      {toolsTab === 'schedules' && <SchedulesPanel />}
    </div>
  );
}
