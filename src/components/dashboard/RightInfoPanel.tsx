import type { RelationshipStats } from '../../store/KitsuContext';
import type { TodoTaskItem } from '../../types/kitsu';
import { DashboardStatsRings } from './DashboardStatsRings';
import { QuickActionsWorkbench } from './QuickActionsWorkbench';
import { TimeDateCard } from './TimeDateCard';

export type DailyTask = TodoTaskItem;

interface SystemSummary {
  platform: string;
  arch: string;
  hostname: string;
  cpuCount: number;
  totalMemoryBytes: number;
  freeMemoryBytes: number;
}

interface RightInfoPanelProps {
  tasks: TodoTaskItem[];
  onToggleTask: (id: string) => void;
  onAddTask: (
    title: string,
    priority?: 'normal' | 'high',
    options?: { note?: string; due_at?: string | null }
  ) => void;
  onDeleteTask: (id: string) => void;
  onClearCompletedTasks: () => void;
  onOpenPcControl?: () => void;
  onToggleFloating: () => void;
  floatingOverlayOpen: boolean;
  systemInfo: SystemSummary | null;
  conversationsCount: number;
  memoriesCount: number;
  enabledMemoriesCount: number;
  relationship: RelationshipStats;
}

export function RightInfoPanel({
  tasks,
  onToggleTask,
  onAddTask,
  onDeleteTask,
  onClearCompletedTasks,
  onOpenPcControl,
  onToggleFloating,
  floatingOverlayOpen,
  systemInfo,
  conversationsCount,
  memoriesCount,
  enabledMemoriesCount,
  relationship,
}: RightInfoPanelProps) {
  return (
    <div className="flex flex-col gap-2.5">
      {/* Top Right: Live 12-Hour Time & Date (Opposite Sidebar) */}
      <TimeDateCard />

      {/* Below Time & Date: Interactive Quick Actions Workbench */}
      <QuickActionsWorkbench
        tasks={tasks}
        onToggleTask={onToggleTask}
        onAddTask={onAddTask}
        onDeleteTask={onDeleteTask}
        onClearCompletedTasks={onClearCompletedTasks}
        onOpenPcControl={onOpenPcControl}
        onToggleFloating={onToggleFloating}
        floatingOverlayOpen={floatingOverlayOpen}
        systemInfo={systemInfo}
      />

      {/* Below Quick Actions: Minimal Round Progress Rings */}
      <DashboardStatsRings
        conversationsCount={conversationsCount}
        memoriesCount={memoriesCount}
        enabledMemoriesCount={enabledMemoriesCount}
        relationship={relationship}
      />
    </div>
  );
}
