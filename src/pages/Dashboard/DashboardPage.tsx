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
    settings,
    relationship,
    recordInteraction,
    launchChatWithPrompt,
    speakMessage,
    setPage,
    setToolsTab,
    tasks,
    addTask,
    toggleTask,
    deleteTask,
    clearCompletedTasks,
    applyQuickActionCommand,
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
    notifyUserInteraction,
    setUserConversationBusy,
    gameReaction,
    pendingGameInvite,
    acceptGameInvite,
    rejectGameInvite,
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

  const setTemporaryManualReaction = (line: string, ms = 5500) => {
    if (manualOverrideTimerRef.current) {
      window.clearTimeout(manualOverrideTimerRef.current);
    }
    setManualSpeechText(line);
    manualOverrideTimerRef.current = window.setTimeout(() => {
      setManualSpeechText(null);
    }, ms);
  };

  const enabledMemoriesCount = memories.filter((m) => m.is_enabled === 1).length;

  const triggerPlayReaction = () => {
    notifyUserInteraction();
    const next = INTERACT_REACTIONS[reactionIndex % INTERACT_REACTIONS.length];
    setReactionIndex((i) => i + 1);
    setEmotion(next.emotion, { durationMs: 3600 });
    setTemporaryManualReaction(next.line, 5500);
    recordInteraction();
  };

  const handleAddTask = (
    title: string,
    priority: 'normal' | 'high' = 'normal',
    options?: { note?: string; due_at?: string | null }
  ) => {
    notifyUserInteraction();
    addTask(title, priority, options);
    const dueMsg = options?.due_at
      ? ` (scheduled for ${new Date(options.due_at).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })})`
      : '';
    setTemporaryManualReaction(`Got it! I added "${title}"${dueMsg}.`, 4500);
    setEmotion('happy', { durationMs: 2800 });
  };

  const handleDashboardMessage = async (promptText: string) => {
    const cleaned = promptText.trim();
    if (!cleaned) return;
    notifyUserInteraction();
    recordInteraction();

    const shouldSpeak = settings.voice.autoSpeakReplies !== false && settings.voice.ttsEnabled;
    if (shouldSpeak) {
      unlockAudioContext();
    }

    // Check Quick Actions Workbench voice/text commands right on Dashboard
    if (!cleaned.includes('Attached file (')) {
      try {
        const qa = await api.runQuickActionCommand(cleaned);
        if (qa && qa.handled) {
          applyQuickActionCommand(qa);
          setTemporaryManualReaction(qa.replyText, 5500);
          setEmotion(qa.emotion || 'happy', { durationMs: 4200 });
          if (shouldSpeak && qa.replyText) {
            void speakMessage(qa.replyText, qa.emotion || 'happy');
          }
          return;
        }
      } catch {
        // fall through to PC check or chat
      }

      if (settings.pc_control?.enabled !== false) {
        try {
          const pc = await api.tryPcCommand(cleaned, 'chat');
          if (pc && pc.handled && !pc.requiresConfirmation) {
            setTemporaryManualReaction(pc.bengaliResponse, 5500);
            setEmotion(pc.emotion || 'happy', { durationMs: 4200 });
            if (shouldSpeak && pc.bengaliResponse) {
              void speakMessage(pc.bengaliResponse, pc.emotion || 'happy');
            }
            return;
          }
        } catch {
          // fall through to chat
        }
      }
    }

    launchChatWithPrompt(cleaned);
  };

  const handleToggleFloating = () => {
    if (window.kitsuDesktop?.isElectron) {
      window.kitsuDesktop.toggleCompanion?.();
    } else {
      setFloatingOverlayOpen(!floatingOverlayOpen);
    }
  };

  const isAutonomousStageActive =
    !isLiveVoiceActive &&
    !isSpeaking &&
    !manualSpeechText &&
    emotion === 'neutral' &&
    autonomousState.activity !== 'idle';

  const stageEmotion = isAutonomousStageActive ? autonomousState.emotion : emotion;
  const stageActivity = isAutonomousStageActive ? autonomousState.activity : 'idle';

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
    setTemporaryManualReaction(stageSpeechText, 6000);
    void speakMessage(stageSpeechText, stageEmotion);
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-2.5">
      {/* Center Kitsu Stage + Right Info Column */}
      <div className="grid grid-cols-1 gap-2.5 min-[960px]:grid-cols-12 items-stretch">
        <div className="min-[960px]:col-span-7 xl:col-span-8 flex flex-col">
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

        <div className="min-[960px]:col-span-5 xl:col-span-4">
          <RightInfoPanel
            tasks={tasks}
            onToggleTask={toggleTask}
            onAddTask={handleAddTask}
            onDeleteTask={deleteTask}
            onClearCompletedTasks={clearCompletedTasks}
            onOpenPcControl={() => {
              setToolsTab('pc_control');
              setPage('tools');
            }}
            onToggleFloating={handleToggleFloating}
            floatingOverlayOpen={floatingOverlayOpen}
            systemInfo={systemInfo}
            conversationsCount={conversations.length}
            memoriesCount={memories.length}
            enabledMemoriesCount={enabledMemoriesCount}
            relationship={relationship}
          />
        </div>
      </div>

      {/* Bottom Chat Input */}
      <DashboardBottomBar
        recognitionLang={settings.voice.recognitionLang || 'bn-BD'}
        onSendMessage={(msg) => void handleDashboardMessage(msg)}
        onUserInteraction={notifyUserInteraction}
        onRecordingChange={setUserConversationBusy}
      />
    </div>
  );
}
