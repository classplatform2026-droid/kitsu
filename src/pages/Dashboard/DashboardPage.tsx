import { useEffect, useRef, useState } from 'react';
import { DashboardBottomBar } from '../../components/dashboard/DashboardBottomBar';
import { KitsuStageCard } from '../../components/dashboard/KitsuStageCard';
import { RightInfoPanel } from '../../components/dashboard/RightInfoPanel';
import { api } from '../../services/apiClient';
import { unlockAudioContext } from '../../services/voice/voiceEngine';
import { useKitsu } from '../../store/KitsuContext';
import type { KitsuEmotion } from '../../types/kitsu';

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
    setChatsTab,
    setToolsTab,
    setCharacterTab,
    tasks,
    addTask,
    toggleTask,
    deleteTask,
    floatingOverlayOpen,
    setFloatingOverlayOpen,
    liveVoiceState,
    isLiveVoiceActive,
    isMicMuted,
    liveInputTranscript,
    liveOutputTranscript,
    liveVoiceError,
    startLiveConversation,
    endLiveConversation,
    toggleLiveMute,
    autonomousState,
    autonomousEnabled,
    setAutonomousEnabled,
    notifyUserInteraction,
    setUserConversationBusy,
    gameMemory,
    gameReaction,
    pendingGameInvite,
    acceptGameInvite,
    rejectGameInvite,
    openMiniGame,
  } = useKitsu();

  const [systemInfo, setSystemInfo] = useState<{
    platform: string;
    arch: string;
    hostname: string;
    cpuCount: number;
    totalMemoryBytes: number;
    freeMemoryBytes: number;
  } | null>(null);

  const [manualSpeechText, setManualSpeechText] = useState<string | null>(null);
  const [manualActivityText, setManualActivityText] = useState<string | null>(null);
  const [reactionIndex, setReactionIndex] = useState(0);
  const manualOverrideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    api
      .getSystemInfo()
      .then((res) => setSystemInfo(res.systemInfo))
      .catch(() => setSystemInfo(null));
  }, []);

  useEffect(() => {
    return () => {
      if (manualOverrideTimerRef.current) {
        window.clearTimeout(manualOverrideTimerRef.current);
      }
      setUserConversationBusy(false);
    };
  }, [setUserConversationBusy]);

  const setTemporaryManualReaction = (line: string, activity: string, ms = 5500) => {
    if (manualOverrideTimerRef.current) {
      window.clearTimeout(manualOverrideTimerRef.current);
    }
    setManualSpeechText(line);
    setManualActivityText(activity);
    manualOverrideTimerRef.current = window.setTimeout(() => {
      setManualSpeechText(null);
      setManualActivityText(null);
    }, ms);
  };

  const enabledMemoriesCount = memories.filter((m) => m.is_enabled === 1).length;

  const triggerPlayReaction = () => {
    notifyUserInteraction();
    const next = INTERACT_REACTIONS[reactionIndex % INTERACT_REACTIONS.length];
    setReactionIndex((i) => i + 1);
    setEmotion(next.emotion, { durationMs: 3600 });
    setTemporaryManualReaction(next.line, next.activity, 5500);
    recordInteraction();
  };

  const handleAddTask = (title: string) => {
    notifyUserInteraction();
    addTask(title);
    setTemporaryManualReaction(
      `Got it! I added "${title}" to Today's Tasks.`,
      'Updated your task list',
      4500
    );
    setEmotion('happy', { durationMs: 2800 });
  };

  const handleToggleFloating = () => {
    if (window.kitsuDesktop?.isElectron) {
      window.kitsuDesktop.toggleCompanion?.();
    } else {
      setFloatingOverlayOpen(!floatingOverlayOpen);
    }
  };

  const handleSearchFiles = async (query: string) => {
    notifyUserInteraction();
    setTemporaryManualReaction(
      `Searching your approved folders for "${query}"...`,
      `Searching files for "${query}"`,
      4500
    );
    const res = await api.searchApprovedFiles(query);
    return res.results;
  };

  const isAutonomousStageActive =
    !isLiveVoiceActive &&
    !isSpeaking &&
    !manualSpeechText &&
    emotion === 'neutral' &&
    autonomousState.activity !== 'idle';

  const stageEmotion = isAutonomousStageActive ? autonomousState.emotion : emotion;
  const stageActivity = isAutonomousStageActive ? autonomousState.activity : 'idle';

  const liveActivity = isSpeaking
    ? 'Speaking aloud'
    : isLiveVoiceActive
      ? 'Live voice conversation'
      : manualActivityText || autonomousState.label;

  const idleSpeechText =
    manualSpeechText ||
    (isAutonomousStageActive && autonomousState.bubbleText
      ? autonomousState.bubbleText
      : getTimeGreeting());

  const stageSpeechText = isLiveVoiceActive
    ? liveVoiceError
      ? liveVoiceError
      : liveOutputTranscript
        ? liveOutputTranscript
        : liveInputTranscript
          ? `Heard: "${liveInputTranscript}"`
          : liveVoiceState === 'thinking'
            ? 'একটু ভাবছি...'
            : isMicMuted
              ? 'মাইক্রোফোন মিউট করা আছে — কথা বলতে Unmute চাপো।'
              : 'শুনছি... বাংলাদেশি বাংলায় বা ইংরেজিতে নির্দ্বিধায় বলো।'
    : idleSpeechText;

  const handleSpeakBubble = () => {
    notifyUserInteraction();
    unlockAudioContext();
    setTemporaryManualReaction(stageSpeechText, 'Speaking with you', 6000);
    void speakMessage(stageSpeechText, stageEmotion);
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      {/* Center Kitsu Stage + Right Info Column */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 xl:col-span-8 flex flex-col">
          <KitsuStageCard
            emotion={stageEmotion}
            preferences={characterPrefs}
            isSpeaking={isSpeaking}
            isListening={isLiveVoiceActive && liveVoiceState === 'listening' && !isMicMuted}
            isInterrupted={liveVoiceState === 'interrupted'}
            isLiveVoiceActive={isLiveVoiceActive}
            liveVoiceState={liveVoiceState}
            isMicMuted={isMicMuted}
            mouthLevel={mouthLevel}
            speechText={stageSpeechText}
            autonomousActivity={stageActivity}
            activityLabel={autonomousState.label}
            walkX={autonomousState.walkX}
            walkY={autonomousState.walkY}
            activityFacing={autonomousState.facing}
            approachScale={autonomousState.approachScale}
            gameReaction={gameReaction}
            pendingGameInvite={pendingGameInvite}
            onAcceptGameInvite={acceptGameInvite}
            onRejectGameInvite={rejectGameInvite}
            onInteractKitsu={triggerPlayReaction}
            onSpeakBubble={handleSpeakBubble}
            onToggleLiveVoice={() => {
              notifyUserInteraction();
              if (isLiveVoiceActive) {
                endLiveConversation();
              } else {
                void startLiveConversation();
              }
            }}
            onToggleLiveMute={toggleLiveMute}
          />
        </div>

        <div className="lg:col-span-5 xl:col-span-4">
          <RightInfoPanel
            emotion={stageEmotion}
            isSpeaking={isSpeaking}
            activityText={liveActivity}
            activeProvider={activeProvider}
            tasks={tasks}
            onToggleTask={toggleTask}
            onAddTask={handleAddTask}
            onDeleteTask={deleteTask}
            onQuickChat={() => {
              setChatsTab('chat');
              setPage('chats');
            }}
            onQuickVoice={() => {
              setCharacterTab('voice');
              setPage('character');
            }}
            onQuickPlay={triggerPlayReaction}
            onOpenGames={() => openMiniGame()}
            gameScore={gameMemory.totalScore}
            onOpenPcControl={() => {
              setToolsTab('pc_control');
              setPage('tools');
            }}
            onToggleFloating={handleToggleFloating}
            floatingOverlayOpen={floatingOverlayOpen}
            systemInfo={systemInfo}
            approvedFoldersCount={settings.approved_folders.length}
            onSearchFiles={handleSearchFiles}
            autonomousEnabled={autonomousEnabled}
            onToggleAutonomous={setAutonomousEnabled}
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
        onUserInteraction={notifyUserInteraction}
        onRecordingChange={setUserConversationBusy}
      />
    </div>
  );
}
