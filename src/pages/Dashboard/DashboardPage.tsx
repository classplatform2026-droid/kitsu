import { useEffect, useState } from 'react';
import { DashboardBottomBar } from '../../components/dashboard/DashboardBottomBar';
import { KitsuStageCard } from '../../components/dashboard/KitsuStageCard';
import { RightInfoPanel, type DailyTask } from '../../components/dashboard/RightInfoPanel';
import { api } from '../../services/apiClient';
import { unlockAudioContext } from '../../services/voice/voiceEngine';
import { useKitsu } from '../../store/KitsuContext';
import type { KitsuEmotion } from '../../types/kitsu';

const TASKS_STORAGE_KEY = 'kitsu_today_tasks_v1';

const DEFAULT_TASKS: DailyTask[] = [
  { id: 'task-1', title: 'Check Gemini API key status', done: false },
  { id: 'task-2', title: 'Review project memories', done: false },
  { id: 'task-3', title: 'Say hello to Kitsu', done: false },
];

const INTERACT_REACTIONS: Array<{ emotion: KitsuEmotion; line: string; activity: string }> = [
  {
    emotion: 'happy',
    line: 'Hehe, ready whenever you are! What are we building today?',
    activity: 'Enjoying your company',
  },
  {
    emotion: 'excited',
    line: 'Yay! My tail is wagging already—let us get things done together!',
    activity: 'Playing together happily',
  },
  {
    emotion: 'caring',
    line: 'Remember to take a quick sip of water if you have been working long.',
    activity: 'Looking out for you',
  },
  {
    emotion: 'shy',
    line: 'Oh! Did you just pat my scarf? That always makes me smile.',
    activity: 'Blushing softly',
  },
];

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning! Cozy morning desk vibes—ready when you are.';
  if (hour < 18) return 'Good afternoon! Keeping your workspace calm and ready.';
  return 'Good evening! Quiet moonlight study session—what shall we focus on?';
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
    settings,
    relationship,
    recordInteraction,
    launchChatWithPrompt,
    speakMessage,
    setPage,
    floatingOverlayOpen,
    setFloatingOverlayOpen,
  } = useKitsu();

  const [systemInfo, setSystemInfo] = useState<{
    platform: string;
    arch: string;
    hostname: string;
    cpuCount: number;
    totalMemoryBytes: number;
    freeMemoryBytes: number;
  } | null>(null);

  const [tasks, setTasks] = useState<DailyTask[]>(() => {
    try {
      const raw = window.localStorage.getItem(TASKS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DailyTask[];
        if (Array.isArray(parsed)) return parsed.slice(0, 3);
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_TASKS;
  });

  const [speechText, setSpeechText] = useState<string>(() => getTimeGreeting());
  const [activityText, setActivityText] = useState<string>('Relaxing in study room');
  const [reactionIndex, setReactionIndex] = useState(0);

  useEffect(() => {
    api
      .getSystemInfo()
      .then((res) => setSystemInfo(res.systemInfo))
      .catch(() => setSystemInfo(null));
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(tasks.slice(0, 3)));
    } catch {
      // ignore storage errors
    }
  }, [tasks]);

  const enabledMemoriesCount = memories.filter((m) => m.is_enabled === 1).length;

  const triggerPlayReaction = () => {
    const next = INTERACT_REACTIONS[reactionIndex % INTERACT_REACTIONS.length];
    setReactionIndex((i) => i + 1);
    setEmotion(next.emotion, { durationMs: 3600 });
    setSpeechText(next.line);
    setActivityText(next.activity);
    recordInteraction();
  };

  const handleSpeakBubble = () => {
    unlockAudioContext();
    setActivityText('Speaking with you');
    void speakMessage(speechText, emotion);
  };

  const handleToggleTask = (id: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
    );
  };

  const handleAddTask = (title: string) => {
    const newTask: DailyTask = {
      id: `task-${Date.now()}`,
      title,
      done: false,
    };
    setTasks((prev) => [newTask, ...prev].slice(0, 3));
    setSpeechText(`Got it! I added "${title}" to Today's Tasks.`);
    setEmotion('happy', { durationMs: 2800 });
  };

  const handleDeleteTask = (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const handleToggleFloating = () => {
    if (window.kitsuDesktop?.isElectron) {
      window.kitsuDesktop.toggleCompanion?.();
    } else {
      setFloatingOverlayOpen(!floatingOverlayOpen);
    }
  };

  const handleSearchFiles = async (query: string) => {
    setActivityText(`Searching files for "${query}"`);
    const res = await api.searchApprovedFiles(query);
    return res.results;
  };

  const liveActivity = isSpeaking ? 'Speaking aloud' : activityText;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      {/* Center Kitsu Stage + Right Info Column */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 xl:col-span-8 flex flex-col">
          <KitsuStageCard
            emotion={emotion}
            preferences={characterPrefs}
            isSpeaking={isSpeaking}
            mouthLevel={mouthLevel}
            speechText={speechText}
            onInteractKitsu={triggerPlayReaction}
            onSpeakBubble={handleSpeakBubble}
          />
        </div>

        <div className="lg:col-span-5 xl:col-span-4">
          <RightInfoPanel
            emotion={emotion}
            isSpeaking={isSpeaking}
            activityText={liveActivity}
            activeProvider={activeProvider}
            tasks={tasks}
            onToggleTask={handleToggleTask}
            onAddTask={handleAddTask}
            onDeleteTask={handleDeleteTask}
            onQuickChat={() => setPage('chat')}
            onQuickVoice={() => setPage('voice')}
            onQuickPlay={triggerPlayReaction}
            onOpenPcControl={() => setPage('pc_control')}
            onToggleFloating={handleToggleFloating}
            floatingOverlayOpen={floatingOverlayOpen}
            systemInfo={systemInfo}
            approvedFoldersCount={settings.approved_folders.length}
            onSearchFiles={handleSearchFiles}
          />
        </div>
      </div>

      {/* Bottom Compact Statistics + Chat Input */}
      <DashboardBottomBar
        conversationsCount={conversations.length}
        memoriesCount={memories.length}
        enabledMemoriesCount={enabledMemoriesCount}
        relationship={relationship}
        recognitionLang={settings.voice.recognitionLang || 'bn-BD'}
        onSendMessage={launchChatWithPrompt}
      />
    </div>
  );
}
