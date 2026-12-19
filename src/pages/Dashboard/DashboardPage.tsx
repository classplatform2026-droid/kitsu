import { useEffect, useRef, useState } from 'react';
import {
  type KitsuParticleBurst,
  type KitsuPetZone,
} from '../../components/character/KitsuCharacter';
import { DashboardBottomBar } from '../../components/dashboard/DashboardBottomBar';
import { KitsuStageCard } from '../../components/dashboard/KitsuStageCard';
import { RightInfoPanel } from '../../components/dashboard/RightInfoPanel';
import { api } from '../../services/apiClient';
import { unlockAudioContext } from '../../services/voice/voiceEngine';
import { useKitsu } from '../../store/KitsuContext';
import type { KitsuEmotion, ScreenAssistMode } from '../../types/kitsu';

const ZONE_STAGE_REACTIONS: Record<
  KitsuPetZone,
  Array<{ emotion: KitsuEmotion; line: string; burst: KitsuParticleBurst }>
> = {
  head: [
    {
      emotion: 'caring',
      line: 'ম্মম~ মাথায় আদর পেলে মনটা একদম শান্ত হয়ে যায়!',
      burst: 'hearts',
    },
    {
      emotion: 'happy',
      line: 'Hehe, headpats are my favorite~ Ready whenever you are!',
      burst: 'hearts',
    },
  ],
  cheek: [
    {
      emotion: 'shy',
      line: 'ইহ! গাল আর লাল স্কার্ফে সুড়সুড়ি লাগে তো~',
      burst: 'sparkles',
    },
    {
      emotion: 'shy',
      line: 'Oh! Did you just pat my scarf bell? That always makes me smile.',
      burst: 'sparkles',
    },
  ],
  paws: [
    {
      emotion: 'excited',
      line: 'হাই-ফাইভ! চলো আজকের সব কাজ জমিয়ে শেষ করি ♪',
      burst: 'notes',
    },
    {
      emotion: 'happy',
      line: 'Yay! High paw—my tail is wagging already!',
      burst: 'sparkles',
    },
  ],
};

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
    updateCharacterPrefs,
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
    executeAppAutomation,
    notifyPcAction,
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
    proactiveCheckIn,
    dismissProactiveCheckIn,
    handleProactiveAction,
    isScreenAssisting,
    lastScreenAssist,
    clearLastScreenAssist,
    runScreenAssist,
    audioBeatState,
    audioBeatCaptureSource,
    audioBeatError,
    startAudioBeatSync,
    stopAudioBeatSync,
    clearAudioBeatError,
    companionMood,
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
  const [particleBurst, setParticleBurst] = useState<KitsuParticleBurst>('none');
  const [particleBurstKey, setParticleBurstKey] = useState(0);
  const manualOverrideTimerRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);

  useEffect(() => {
    api
      .getSystemInfo()
      .then((res) => setSystemInfo(res.systemInfo))
      .catch(() => setSystemInfo(null));
  }, []);

  useEffect(() => {
    return () => {
      if (manualOverrideTimerRef.current) window.clearTimeout(manualOverrideTimerRef.current);
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
      setUserConversationBusy(false);
    };
  }, [setUserConversationBusy]);

  const triggerBurst = (burst: KitsuParticleBurst) => {
    if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    setParticleBurst(burst);
    setParticleBurstKey((k) => k + 1);
    burstTimerRef.current = window.setTimeout(() => {
      setParticleBurst('none');
    }, 1150);
  };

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

  const triggerZoneReaction = (zone: KitsuPetZone) => {
    notifyUserInteraction();
    clearLastScreenAssist();
    const pool = ZONE_STAGE_REACTIONS[zone];
    const next = pool[reactionIndex % pool.length];
    setReactionIndex((i) => i + 1);
    setEmotion(next.emotion, { durationMs: 3600 });
    triggerBurst(next.burst);
    setTemporaryManualReaction(next.line, 5500);
    recordInteraction();
  };

  const triggerZonePet = (zone: KitsuPetZone) => {
    notifyUserInteraction();
    setEmotion('caring', { durationMs: 3600 });
    triggerBurst(zone === 'paws' ? 'sparkles' : 'hearts');
    setTemporaryManualReaction(
      zone === 'head'
        ? 'পারর~ এভাবে মাথায় হাত বুলিয়ে দিলে খুব শান্তি লাগে!'
        : zone === 'cheek'
          ? 'হাহা~ স্কার্ফের কাছে খুব সুড়সুড়ি লাগে!'
          : 'থ্যাংক ইউ~ পাশে থেকে কাজ দেখছি!',
      4200
    );
    recordInteraction();
  };

  const handleRequestScreenAssist = async (mode: ScreenAssistMode, question?: string) => {
    notifyUserInteraction();
    recordInteraction();
    const shouldSpeak = settings.voice.autoSpeakReplies !== false && settings.voice.ttsEnabled;
    if (shouldSpeak) {
      unlockAudioContext();
    }
    const res = await runScreenAssist({ mode, question });
    if (res.ok && res.answer) {
      triggerBurst('sparkles');
      if (shouldSpeak) {
        void speakMessage(res.answer, res.emotion || 'happy');
      }
    }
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

    if (!cleaned.includes('Attached file (')) {
      const appRes = await executeAppAutomation(cleaned, { speak: shouldSpeak });
      if (appRes?.handled) {
        setTemporaryManualReaction(appRes.replyText, 4800);
        setEmotion(appRes.emotion || 'happy', { durationMs: 3600 });
        return;
      }
    }

    if (!cleaned.includes('Attached file (') && settings.pc_control?.enabled !== false) {
      try {
        const pc = await api.tryPcCommand(cleaned, 'chat');
        if (pc && pc.handled) {
          notifyPcAction(pc);
          setTemporaryManualReaction(
            pc.confirmPromptBangla || pc.bengaliResponse,
            pc.requiresConfirmation ? 9000 : 5500
          );
          setEmotion(pc.emotion || (pc.requiresConfirmation ? 'surprised' : 'happy'), {
            durationMs: 4200,
          });
          if (shouldSpeak && (pc.confirmPromptBangla || pc.bengaliResponse)) {
            void speakMessage(
              pc.confirmPromptBangla || pc.bengaliResponse,
              pc.emotion || 'happy'
            );
          }
          return;
        }
      } catch {
        // fall through to chat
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
    !isScreenAssisting &&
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
    : isScreenAssisting
      ? 'স্ক্রিনটা ভালো করে দেখে নিচ্ছি...'
      : idleSpeechText;

  const handleSpeakBubble = () => {
    notifyUserInteraction();
    unlockAudioContext();
    const spokenText =
      lastScreenAssist?.ok
        ? lastScreenAssist.answer
        : proactiveCheckIn?.message || stageSpeechText;
    setTemporaryManualReaction(spokenText, 6000);
    void speakMessage(spokenText, stageEmotion);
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
            proactiveCheckIn={proactiveCheckIn}
            isScreenAssisting={isScreenAssisting}
            screenAssistResult={lastScreenAssist}
            particleBurst={particleBurst}
            particleBurstKey={particleBurstKey}
            bondLevel={companionMood?.bondLevel}
            moodKind={companionMood?.mood}
            aiActivityState={isScreenAssisting ? 'tool_running' : 'idle'}
            onAcceptGameInvite={acceptGameInvite}
            onRejectGameInvite={rejectGameInvite}
            onProactiveAction={handleProactiveAction}
            onDismissProactive={dismissProactiveCheckIn}
            onRequestScreenAssist={(mode, q) => void handleRequestScreenAssist(mode, q)}
            onDismissScreenAssist={clearLastScreenAssist}
            onContinueScreenInChat={(summary) => {
              clearLastScreenAssist();
              launchChatWithPrompt(
                `এই স্ক্রিন ব্যাখ্যার পরের ধাপ নিয়ে সাহায্য করো: ${summary.slice(0, 260)}`
              );
            }}
            onInteractKitsu={() => triggerZoneReaction('head')}
            onInteractZone={triggerZoneReaction}
            onPetZone={triggerZonePet}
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
            audioBeat={isSpeaking || isLiveVoiceActive ? null : audioBeatState}
            audioBeatSource={audioBeatCaptureSource}
            audioBeatError={audioBeatError}
            onStartAudioBeatSync={(mode) => {
              notifyUserInteraction();
              void startAudioBeatSync(mode);
            }}
            onStopAudioBeatSync={stopAudioBeatSync}
            onClearAudioBeatError={clearAudioBeatError}
            onUpdateBeatStyle={(style) => void updateCharacterPrefs({ beat_style: style })}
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
