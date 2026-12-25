import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Backpack,
  BookOpen,
  Brain,
  Coins,
  Gamepad2,
  Grid3X3,
  Hand,
  Heart,
  HelpCircle,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  RotateCcw,
  Scissors,
  ScrollText,
  Send,
  Sparkles,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { KitsuCharacter } from '../../components/character/KitsuCharacter';
import { api } from '../../services/apiClient';
import { getGreetingWithGameMemory } from '../../services/games/gameMemoryStore';
import {
  evaluateRps,
  evaluateTttWinner,
  pickKitsuRpsMove,
  pickKitsuTttMove,
  pickRandomPuzzle,
  RPS_LABELS_BN,
  type MiniPuzzleItem,
} from '../../services/games/miniGameLogic';
import {
  advanceOfflineStorySession,
  applyStoryStepToStats,
  createNewStorySession,
  formatDeltaSummary,
  STORY_GENRES,
} from '../../services/games/storyRpgLogic';
import { parseVoiceGameCommand } from '../../services/games/voiceGameCommandParser';
import type {
  GameDifficulty,
  GameOutcome,
  MiniGameId,
  RpsMove,
  StoryGenreId,
  StoryRpgSession,
  TttCell,
} from '../../services/games/gameTypes';
import { unlockAudioContext } from '../../services/voice/voiceEngine';
import { useKitsu } from '../../store/KitsuContext';
import type { KitsuEmotion } from '../../types/kitsu';

const GAME_TABS: Array<{
  id: MiniGameId;
  label: string;
  subLabelBn: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'story_rpg', label: 'Story RPG', subLabelBn: 'গল্প ও অ্যাডভেঞ্চার', icon: BookOpen },
  { id: 'rps', label: 'Rock Paper Scissors', subLabelBn: 'পাথর-কাগজ-কাঁচি', icon: Hand },
  { id: 'puzzle', label: 'Mini Puzzle', subLabelBn: 'ধাঁধা ও বুদ্ধি', icon: Brain },
  { id: 'tictactoe', label: 'Tic-Tac-Toe', subLabelBn: 'কাটাকুটি (X-O)', icon: Grid3X3 },
];

const RPS_MOVES: Array<{
  id: RpsMove;
  labelBn: string;
  labelEn: string;
  emoji: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'rock', labelBn: 'পাথর', labelEn: 'Rock', emoji: '🪨', icon: Hand },
  { id: 'paper', labelBn: 'কাগজ', labelEn: 'Paper', emoji: '📄', icon: ScrollText },
  { id: 'scissors', labelBn: 'কাঁচি', labelEn: 'Scissors', emoji: '✂️', icon: Scissors },
];

const DIFFICULTY_LABELS: Record<GameDifficulty, { label: string; bn: string }> = {
  easy: { label: 'Easy', bn: 'সহজ' },
  medium: { label: 'Medium', bn: 'মাঝারি' },
  hard: { label: 'Hard', bn: 'কঠিন' },
};

const OUTCOME_BADGE: Record<GameOutcome, { label: string; colorClass: string }> = {
  win: { label: 'জয় (Win)', colorClass: 'text-[#42C98A]' },
  loss: { label: 'হার (Loss)', colorClass: 'text-[#F06D78]' },
  draw: { label: 'ড্র (Draw)', colorClass: 'text-[#FBBF24]' },
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function GamesPage() {
  const {
    emotion,
    setEmotion,
    isSpeaking,
    mouthLevel,
    characterPrefs,
    settings,
    speakMessage,
    selectedMiniGame,
    setSelectedMiniGame,
    gameMemory,
    gameReaction,
    setGameReactionState,
    recordMiniGameResult,
    resetMiniGameStats,
    registerGameVoiceHandler,
    isLiveVoiceActive,
    liveVoiceState,
    isMicMuted,
    liveMicLevel,
    liveInputTranscript,
    liveVoiceError,
    startLiveConversation,
    endLiveConversation,
    toggleLiveMute,
    notifyUserInteraction,
    recordMoodInteraction,
  } = useKitsu();

  // Stage speech & voice controls
  const [kitsuLine, setKitsuLine] = useState<string>(() =>
    getGreetingWithGameMemory(gameMemory)
  );
  const [voiceRepliesEnabled, setVoiceRepliesEnabled] = useState(true);
  const [commandInput, setCommandInput] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  // 1. Rock Paper Scissors state
  const [rpsUserMove, setRpsUserMove] = useState<RpsMove | null>(null);
  const [rpsKitsuMove, setRpsKitsuMove] = useState<RpsMove | null>(null);
  const [rpsLastOutcome, setRpsLastOutcome] = useState<GameOutcome | null>(null);
  const [rpsBusy, setRpsBusy] = useState(false);
  const [rpsRecentMoves, setRpsRecentMoves] = useState<RpsMove[]>([]);

  // 2. Mini Puzzle state
  const [puzzleDifficulty, setPuzzleDifficulty] = useState<GameDifficulty>('easy');
  const [seenPuzzleIds, setSeenPuzzleIds] = useState<string[]>([]);
  const [currentPuzzle, setCurrentPuzzle] = useState<MiniPuzzleItem>(() =>
    pickRandomPuzzle('easy')
  );
  const [puzzleHintsUsed, setPuzzleHintsUsed] = useState(0);
  const [puzzleSelectedOpt, setPuzzleSelectedOpt] = useState<number | null>(null);
  const [puzzleSolvedOutcome, setPuzzleSolvedOutcome] = useState<GameOutcome | null>(null);

  // 3. Tic-Tac-Toe state
  const [tttDifficulty, setTttDifficulty] = useState<GameDifficulty>('medium');
  const [tttPlayerSymbol, setTttPlayerSymbol] = useState<'X' | 'O'>('X');
  const [tttBoard, setTttBoard] = useState<TttCell[]>(() => Array(9).fill(null));
  const [tttBusy, setTttBusy] = useState(false);
  const [tttOutcome, setTttOutcome] = useState<GameOutcome | null>(null);
  const [tttWinLine, setTttWinLine] = useState<[number, number, number] | null>(null);

  // 4. Interactive Story & Text RPG state
  const [storyGenre, setStoryGenre] = useState<StoryGenreId>('mystery');
  const [storyUseAi, setStoryUseAi] = useState(true);
  const [storyPremiseInput, setStoryPremiseInput] = useState('');
  const [storyCustomActionInput, setStoryCustomActionInput] = useState('');
  const [storyBusy, setStoryBusy] = useState(false);
  const [storySession, setStorySession] = useState<StoryRpgSession>(() =>
    createNewStorySession({ genre: 'mystery', mode: 'ai' })
  );

  const speakIfManual = useCallback(
    (text: string, targetEmotion: KitsuEmotion) => {
      if (!isLiveVoiceActive && voiceRepliesEnabled && settings.voice.ttsEnabled) {
        unlockAudioContext();
        void speakMessage(text, targetEmotion);
      }
    },
    [isLiveVoiceActive, voiceRepliesEnabled, settings.voice.ttsEnabled, speakMessage]
  );

  // Switch games cleanly
  const handleSelectGame = useCallback(
    (gameId: MiniGameId) => {
      notifyUserInteraction();
      setSelectedMiniGame(gameId);
      setGameReactionState('idle', 0);
      if (gameId === 'rps') {
        setKitsuLine('পাথর, কাগজ নাকি কাঁচি? বলো বা বাটন চাপো—দেখি কে জেতে!');
      } else if (gameId === 'puzzle') {
        setKitsuLine('ধাঁধা মোড রেডি! উত্তর বলো অথবা সাহায্য লাগলে বলো "Hint দাও"!');
      } else if (gameId === 'story_rpg') {
        setKitsuLine('চলো দুজনে মিলে গল্পের ভেতর অ্যাডভেঞ্চার করি! অপশন বেছে নাও বা নিজের সিদ্ধান্ত বলো~');
      } else {
        setKitsuLine('Tic-Tac-Toe শুরু! ঘর ১-৯ বা "মাঝখানে" বলো, অথবা "আমি O নেব" বলতে পারো!');
      }
      setEmotion('happy', { durationMs: 2200 });
    },
    [notifyUserInteraction, setSelectedMiniGame, setGameReactionState, setEmotion]
  );

  /* ------------------------- Interactive Story RPG ------------------------ */
  const startNewStoryRpg = useCallback(
    async (
      nextGenre: StoryGenreId = storyGenre,
      nextUseAi: boolean = storyUseAi,
      premiseOverride?: string,
      fromLiveVoice = false
    ): Promise<{ replyText: string; emotion: KitsuEmotion }> => {
      notifyUserInteraction();
      const cleanPremise = (premiseOverride ?? storyPremiseInput).trim();
      const base = createNewStorySession({
        genre: nextGenre,
        mode: nextUseAi ? 'ai' : 'offline',
        customPremise: cleanPremise || undefined,
      });

      setStoryGenre(nextGenre);
      setStoryUseAi(nextUseAi);
      setStorySession(base);
      setGameReactionState('thinking', 0);
      setEmotion('excited', { durationMs: 2200 });

      if (nextUseAi && (typeof navigator === 'undefined' || navigator.onLine)) {
        setStoryBusy(true);
        setKitsuLine('নতুন গল্প সাজাচ্ছি... একটু অপেক্ষা করো~');
        try {
          const aiRes = await api.stepStoryRpg({
            genre: nextGenre,
            customPremise: cleanPremise || undefined,
            chapter: 1,
            maxChapters: base.maxChapters,
            stats: base.stats,
            currentSceneTitle: '',
            currentNarrative: '',
            userAction: '__START__',
          });
          if (aiRes.ok && aiRes.step) {
            const aiStep = aiRes.step;
            setStorySession((prev) => ({
              ...prev,
              currentStep: aiStep,
              mode: 'ai',
            }));
            setStoryBusy(false);
            setGameReactionState('idle', 0);
            setKitsuLine(aiStep.kitsuAside);
            setEmotion(aiStep.emotion, { durationMs: 3600 });
            const spoken = `${aiStep.sceneTitle}। ${aiStep.narrative} ${aiStep.kitsuAside}`;
            if (!fromLiveVoice) speakIfManual(aiStep.kitsuAside, aiStep.emotion);
            return { replyText: spoken, emotion: aiStep.emotion };
          }
        } catch {
          // Graceful silent fallback to built-in offline story
        } finally {
          setStoryBusy(false);
        }
      }

      setGameReactionState('idle', 0);
      setKitsuLine(base.currentStep.kitsuAside);
      if (!fromLiveVoice) speakIfManual(base.currentStep.kitsuAside, base.currentStep.emotion);
      return {
        replyText: `${base.currentStep.sceneTitle}। ${base.currentStep.narrative}`,
        emotion: base.currentStep.emotion,
      };
    },
    [
      notifyUserInteraction,
      setEmotion,
      setGameReactionState,
      speakIfManual,
      storyGenre,
      storyPremiseInput,
      storyUseAi,
    ]
  );

  const playStoryStep = useCallback(
    async (
      action: { choiceId?: string; customActionText?: string },
      fromLiveVoice = false
    ): Promise<{ replyText: string; emotion: KitsuEmotion }> => {
      if (storyBusy) {
        return { replyText: 'একটু দাঁড়াও, পরের দৃশ্য তৈরি হচ্ছে!', emotion: 'thinking' };
      }
      if (storySession.currentStep.status !== 'ongoing') {
        const line = 'এই গল্পটা শেষ হয়েছে! নতুন অ্যাডভেঞ্চার শুরু করতে "নতুন গল্প" বাটনে চাপো।';
        setKitsuLine(line);
        return { replyText: line, emotion: 'happy' };
      }

      notifyUserInteraction();
      const chosenObj = action.choiceId
        ? storySession.currentStep.choices.find((c) => c.id === action.choiceId)
        : undefined;
      const actionLabel =
        action.customActionText?.trim() || chosenObj?.label || 'এগিয়ে যাও';

      setStoryBusy(true);
      setGameReactionState('thinking', 0);
      setEmotion('thinking', { durationMs: 1400 });

      const finishTurn = (
        nextSess: StoryRpgSession,
        aside: string,
        nextEmotion: KitsuEmotion,
        narrative: string
      ): { replyText: string; emotion: KitsuEmotion } => {
        setStorySession(nextSess);
        setStoryBusy(false);
        setKitsuLine(aside);
        setEmotion(nextEmotion, { durationMs: 4200 });

        if (nextSess.currentStep.status === 'victory') {
          const scoreEarned = Math.max(
            25,
            Math.round(nextSess.stats.gold + nextSess.stats.hp * 0.4)
          );
          recordMiniGameResult(
            'story_rpg',
            'win',
            scoreEarned,
            `${nextSess.title} · জয় (+${scoreEarned})`
          );
          void recordMoodInteraction('game', { applyEmotion: false });
          setGameReactionState('celebrating', 3800);
        } else if (nextSess.currentStep.status === 'defeat') {
          recordMiniGameResult(
            'story_rpg',
            'loss',
            10,
            `${nextSess.title} · পরাজয়`
          );
          setGameReactionState('losing', 3200);
        } else {
          setGameReactionState('idle', 0);
        }

        const spoken = `${narrative} ${aside}`;
        if (!fromLiveVoice) speakIfManual(aside, nextEmotion);
        return { replyText: spoken, emotion: nextEmotion };
      };

      // Try AI Dynamic Step if enabled & online
      if (storyUseAi && storySession.mode === 'ai' && (typeof navigator === 'undefined' || navigator.onLine)) {
        try {
          const nextChapter = storySession.chapter + 1;
          const historySummary = storySession.history
            .slice(-3)
            .map((h) => `Ch${h.chapter} (${h.userAction || ''}): ${h.sceneTitle}`)
            .join(' -> ');

          const aiRes = await api.stepStoryRpg({
            genre: storySession.genre,
            customPremise: storySession.customPremise,
            chapter: nextChapter,
            maxChapters: storySession.maxChapters,
            stats: storySession.stats,
            currentSceneTitle: storySession.currentStep.sceneTitle,
            currentNarrative: storySession.currentStep.narrative,
            userAction: actionLabel,
            historySummary,
          });

          if (aiRes.ok && aiRes.step) {
            const step = aiRes.step;
            const nextStats = applyStoryStepToStats(storySession.stats, step);
            if (nextStats.hp <= 0) {
              step.status = 'defeat';
              step.choices = [];
            }
            const nextSess: StoryRpgSession = {
              ...storySession,
              chapter: Math.min(storySession.maxChapters, nextChapter),
              stats: nextStats,
              currentStep: step,
              history: [
                ...storySession.history,
                {
                  id: `turn-${storySession.chapter}-${Date.now()}`,
                  chapter: storySession.chapter,
                  userAction: actionLabel,
                  sceneTitle: storySession.currentStep.sceneTitle,
                  narrative: storySession.currentStep.narrative,
                  kitsuAside: storySession.currentStep.kitsuAside,
                  deltaSummary: formatDeltaSummary(step),
                },
              ],
            };
            return finishTurn(nextSess, step.kitsuAside, step.emotion, step.narrative);
          }
        } catch {
          // Graceful offline branch fallback below
        }
      }

      // Offline curated story graph fallback
      const offline = advanceOfflineStorySession(storySession, action);
      return finishTurn(
        offline.nextSession,
        offline.stepOutcome.kitsuAside,
        offline.stepOutcome.emotion,
        offline.stepOutcome.narrative
      );
    },
    [
      notifyUserInteraction,
      recordMiniGameResult,
      recordMoodInteraction,
      setEmotion,
      setGameReactionState,
      speakIfManual,
      storyBusy,
      storySession,
      storyUseAi,
    ]
  );

  /* ------------------------- Rock Paper Scissors -------------------------- */
  const playRpsRound = useCallback(
    async (move: RpsMove, fromLiveVoice = false): Promise<{ replyText: string; emotion: KitsuEmotion }> => {
      if (rpsBusy) {
        return { replyText: 'একটু দাঁড়াও, হাত তুলছি!', emotion: 'thinking' };
      }
      notifyUserInteraction();
      setRpsBusy(true);
      setRpsUserMove(move);
      setRpsKitsuMove(null);
      setRpsLastOutcome(null);
      setGameReactionState('thinking', 0);
      setEmotion('thinking', { durationMs: 800 });
      setKitsuLine('হুমম... পাথর... কাগজ... কাঁচি...!');

      await sleep(360);

      const kitsuChoice = pickKitsuRpsMove(rpsRecentMoves);
      const evaluation = evaluateRps(move, kitsuChoice);
      const reaction = recordMiniGameResult(
        'rps',
        evaluation.outcome,
        evaluation.scoreDelta,
        `${RPS_LABELS_BN[move]} vs ${RPS_LABELS_BN[kitsuChoice]}`
      );

      const combinedLine = `${evaluation.summaryBn} ${reaction.text}`;
      setRpsKitsuMove(kitsuChoice);
      setRpsLastOutcome(evaluation.outcome);
      setRpsRecentMoves((prev) => [move, ...prev].slice(0, 6));
      setKitsuLine(combinedLine);
      setRpsBusy(false);

      if (!fromLiveVoice) {
        speakIfManual(combinedLine, reaction.emotion);
      }
      return { replyText: combinedLine, emotion: reaction.emotion };
    },
    [
      rpsBusy,
      rpsRecentMoves,
      notifyUserInteraction,
      setGameReactionState,
      setEmotion,
      recordMiniGameResult,
      speakIfManual,
    ]
  );

  /* ----------------------------- Mini Puzzle ------------------------------ */
  const loadNextPuzzle = useCallback(
    (diff: GameDifficulty = puzzleDifficulty) => {
      notifyUserInteraction();
      const next = pickRandomPuzzle(diff, [...seenPuzzleIds, currentPuzzle.id]);
      setSeenPuzzleIds((prev) => [...prev.slice(-10), next.id]);
      setCurrentPuzzle(next);
      setPuzzleHintsUsed(0);
      setPuzzleSelectedOpt(null);
      setPuzzleSolvedOutcome(null);
      setGameReactionState('idle', 0);
      const line = `নতুন ${DIFFICULTY_LABELS[diff].bn} ধাঁধা: ${next.questionBn}`;
      setKitsuLine(line);
      setEmotion('thinking', { durationMs: 2600 });
      return line;
    },
    [
      puzzleDifficulty,
      seenPuzzleIds,
      currentPuzzle.id,
      notifyUserInteraction,
      setGameReactionState,
      setEmotion,
    ]
  );

  const handleChangePuzzleDifficulty = (diff: GameDifficulty) => {
    setPuzzleDifficulty(diff);
    const next = pickRandomPuzzle(diff, [currentPuzzle.id]);
    setCurrentPuzzle(next);
    setPuzzleHintsUsed(0);
    setPuzzleSelectedOpt(null);
    setPuzzleSolvedOutcome(null);
    setGameReactionState('idle', 0);
    setKitsuLine(`${DIFFICULTY_LABELS[diff].bn} লেভেল চালু! ${next.questionBn}`);
  };

  const revealPuzzleHint = useCallback(
    (fromLiveVoice = false): { replyText: string; emotion: KitsuEmotion } => {
      notifyUserInteraction();
      if (puzzleSolvedOutcome !== null) {
        const line = 'এই ধাঁধা তো শেষ হয়ে গেছে! পরের ধাঁধা নেবে?';
        setKitsuLine(line);
        if (!fromLiveVoice) speakIfManual(line, 'happy');
        return { replyText: line, emotion: 'happy' };
      }
      const nextHintCount = Math.min(2, puzzleHintsUsed + 1);
      setPuzzleHintsUsed(nextHintCount);
      const hintText = currentPuzzle.hints[nextHintCount - 1];
      setGameReactionState('thinking', 2400);
      setEmotion('caring', { durationMs: 2800 });
      const line = `এই নাও হিন্ট ${nextHintCount}: ${hintText}`;
      setKitsuLine(line);
      if (!fromLiveVoice) speakIfManual(line, 'caring');
      return { replyText: line, emotion: 'caring' };
    },
    [
      notifyUserInteraction,
      puzzleSolvedOutcome,
      puzzleHintsUsed,
      currentPuzzle.hints,
      setGameReactionState,
      setEmotion,
      speakIfManual,
    ]
  );

  const answerPuzzleOption = useCallback(
    (optIndex: number, fromLiveVoice = false): { replyText: string; emotion: KitsuEmotion } => {
      notifyUserInteraction();
      if (puzzleSolvedOutcome !== null) {
        const line = 'এই ধাঁধার উত্তর হয়ে গেছে! "পরের ধাঁধা" বলো বা চাপো।';
        setKitsuLine(line);
        return { replyText: line, emotion: 'happy' };
      }
      setPuzzleSelectedOpt(optIndex);
      const isCorrect = optIndex === currentPuzzle.correctIndex;
      const earnedPoints = isCorrect
        ? Math.max(5, currentPuzzle.basePoints - puzzleHintsUsed * 5)
        : 0;
      const outcome: GameOutcome = isCorrect ? 'win' : 'loss';
      setPuzzleSolvedOutcome(outcome);

      const reaction = recordMiniGameResult(
        'puzzle',
        outcome,
        earnedPoints,
        `${currentPuzzle.categoryBn} (${DIFFICULTY_LABELS[currentPuzzle.difficulty].label})`
      );

      const replyText = isCorrect
        ? `সঠিক উত্তর! (+${earnedPoints} পয়েন্ট) ${currentPuzzle.explanationBn} ${reaction.text}`
        : `উহু, এটা হলো না! সঠিক উত্তর ছিল "${currentPuzzle.options[currentPuzzle.correctIndex]}"। ${currentPuzzle.explanationBn} ${reaction.text}`;

      setKitsuLine(replyText);
      if (!fromLiveVoice) speakIfManual(replyText, reaction.emotion);
      return { replyText, emotion: reaction.emotion };
    },
    [
      notifyUserInteraction,
      puzzleSolvedOutcome,
      currentPuzzle,
      puzzleHintsUsed,
      recordMiniGameResult,
      speakIfManual,
    ]
  );

  const tryMatchPuzzleTextAnswer = useCallback(
    (spokenText: string, fromLiveVoice = false): { handled: boolean; replyText?: string; emotion?: KitsuEmotion } => {
      const normalized = spokenText.trim().toLowerCase();
      if (!normalized) return { handled: false };

      const aliasMatched = currentPuzzle.acceptedAliases.some((alias) =>
        normalized.includes(alias.toLowerCase())
      );
      if (aliasMatched) {
        const res = answerPuzzleOption(currentPuzzle.correctIndex, fromLiveVoice);
        return { handled: true, ...res };
      }

      const optMatchIdx = currentPuzzle.options.findIndex((opt) =>
        normalized.includes(opt.toLowerCase())
      );
      if (optMatchIdx !== -1) {
        const res = answerPuzzleOption(optMatchIdx, fromLiveVoice);
        return { handled: true, ...res };
      }

      return { handled: false };
    },
    [currentPuzzle, answerPuzzleOption]
  );

  /* ----------------------------- Tic-Tac-Toe ------------------------------ */
  const startNewTttGame = useCallback(
    async (
      playerSymbolOverride?: 'X' | 'O',
      difficultyOverride?: GameDifficulty,
      fromLiveVoice = false
    ): Promise<{ replyText: string; emotion: KitsuEmotion }> => {
      notifyUserInteraction();
      const playerSym = playerSymbolOverride ?? tttPlayerSymbol;
      const diff = difficultyOverride ?? tttDifficulty;
      const kitsuSym: 'X' | 'O' = playerSym === 'X' ? 'O' : 'X';

      setTttPlayerSymbol(playerSym);
      setTttDifficulty(diff);
      setTttOutcome(null);
      setTttWinLine(null);
      setGameReactionState('idle', 0);

      const freshBoard: TttCell[] = Array(9).fill(null);

      // If user chose O, X goes first -> Kitsu plays opening X move
      if (playerSym === 'O') {
        setTttBoard(freshBoard);
        setTttBusy(true);
        setGameReactionState('thinking', 0);
        setKitsuLine('আচ্ছা, তুমি O নিলে! তাহলে আমি X দিয়ে প্রথম চাল দিচ্ছি...');
        await sleep(380);
        const firstMove = pickKitsuTttMove(freshBoard, kitsuSym, diff);
        freshBoard[firstMove] = kitsuSym;
        setTttBoard([...freshBoard]);
        setTttBusy(false);
        setGameReactionState('idle', 0);
        setEmotion('happy', { durationMs: 2200 });
        const line = `আমি ${firstMove + 1} নম্বর ঘরে X বসালাম! এবার তোমার O চাল দাও!`;
        setKitsuLine(line);
        if (!fromLiveVoice) speakIfManual(line, 'happy');
        return { replyText: line, emotion: 'happy' };
      }

      setTttBoard(freshBoard);
      setTttBusy(false);
      setEmotion('happy', { durationMs: 2200 });
      const line = 'তুমি X নিলে—তোমার প্রথম চাল! ঘর ১ থেকে ৯ অথবা "মাঝখানে" বলো।';
      setKitsuLine(line);
      if (!fromLiveVoice) speakIfManual(line, 'happy');
      return { replyText: line, emotion: 'happy' };
    },
    [
      notifyUserInteraction,
      tttPlayerSymbol,
      tttDifficulty,
      setGameReactionState,
      setEmotion,
      speakIfManual,
    ]
  );

  const playTttCell = useCallback(
    async (cellIdx: number, fromLiveVoice = false): Promise<{ replyText: string; emotion: KitsuEmotion }> => {
      if (tttBusy || tttOutcome !== null) {
        const line =
          tttOutcome !== null
            ? 'এই গেম তো শেষ! "আবার খেলি" বলো বা Rematch চাপো।'
            : 'একটু অপেক্ষা করো, আমি ভাবছি!';
        return { replyText: line, emotion: 'thinking' };
      }
      if (cellIdx < 0 || cellIdx > 8 || tttBoard[cellIdx] !== null) {
        const line = `${cellIdx + 1} নম্বর ঘরটা খালি নেই! অন্য কোনো খালি ঘর বলো।`;
        setKitsuLine(line);
        setEmotion('shy', { durationMs: 1800 });
        if (!fromLiveVoice) speakIfManual(line, 'shy');
        return { replyText: line, emotion: 'shy' };
      }

      notifyUserInteraction();
      const kitsuSym: 'X' | 'O' = tttPlayerSymbol === 'X' ? 'O' : 'X';
      const afterUser = [...tttBoard];
      afterUser[cellIdx] = tttPlayerSymbol;
      setTttBoard(afterUser);

      const userCheck = evaluateTttWinner(afterUser);
      if (userCheck.winner !== null) {
        const outcome: GameOutcome = userCheck.winner === 'draw' ? 'draw' : 'win';
        const pts =
          outcome === 'win'
            ? tttDifficulty === 'hard'
              ? 35
              : tttDifficulty === 'medium'
                ? 25
                : 15
            : 8;
        setTttOutcome(outcome);
        setTttWinLine(userCheck.line);
        const reaction = recordMiniGameResult(
          'tictactoe',
          outcome,
          pts,
          `${tttPlayerSymbol} (${DIFFICULTY_LABELS[tttDifficulty].label})`
        );
        setKitsuLine(reaction.text);
        if (!fromLiveVoice) speakIfManual(reaction.text, reaction.emotion);
        return { replyText: reaction.text, emotion: reaction.emotion };
      }

      // Kitsu thinks and responds
      setTttBusy(true);
      setGameReactionState('thinking', 0);
      setEmotion('thinking', { durationMs: 900 });
      setKitsuLine('হুমম... কোথায় বসানো যায় ভাবি...');
      await sleep(390);

      const kitsuCell = pickKitsuTttMove(afterUser, kitsuSym, tttDifficulty);
      const afterKitsu = [...afterUser];
      if (kitsuCell >= 0) {
        afterKitsu[kitsuCell] = kitsuSym;
      }
      setTttBoard(afterKitsu);
      setTttBusy(false);

      const kitsuCheck = evaluateTttWinner(afterKitsu);
      if (kitsuCheck.winner !== null) {
        const outcome: GameOutcome = kitsuCheck.winner === 'draw' ? 'draw' : 'loss';
        const pts = outcome === 'draw' ? 8 : 0;
        setTttOutcome(outcome);
        setTttWinLine(kitsuCheck.line);
        const reaction = recordMiniGameResult(
          'tictactoe',
          outcome,
          pts,
          `${tttPlayerSymbol} (${DIFFICULTY_LABELS[tttDifficulty].label})`
        );
        setKitsuLine(reaction.text);
        if (!fromLiveVoice) speakIfManual(reaction.text, reaction.emotion);
        return { replyText: reaction.text, emotion: reaction.emotion };
      }

      setGameReactionState('idle', 0);
      setEmotion('happy', { durationMs: 2000 });
      const line = `আমি ${kitsuCell + 1} নম্বর ঘরে ${kitsuSym} দিলাম! এবার তোমার পালা!`;
      setKitsuLine(line);
      if (!fromLiveVoice) speakIfManual(line, 'happy');
      return { replyText: line, emotion: 'happy' };
    },
    [
      tttBusy,
      tttOutcome,
      tttBoard,
      tttPlayerSymbol,
      tttDifficulty,
      notifyUserInteraction,
      recordMiniGameResult,
      setGameReactionState,
      setEmotion,
      speakIfManual,
    ]
  );

  /* ------------------ Unified Voice & Text Command Router ----------------- */
  const handleGameCommand = useCallback(
    async (
      transcript: string,
      fromLiveVoice: boolean
    ): Promise<{ handled: boolean; replyText?: string; emotion?: KitsuEmotion } | null> => {
      const parsed = parseVoiceGameCommand(transcript, {
        hasPendingInvite: false,
        activeGame: selectedMiniGame,
      });

      if (!parsed) return null;

      switch (parsed.type) {
        case 'select_game': {
          handleSelectGame(parsed.gameId);
          const labels: Record<MiniGameId, string> = {
            rps: 'চলো পাথর-কাগজ-কাঁচি খেলি! বলো—পাথর, কাগজ নাকি কাঁচি?',
            puzzle: 'Mini Puzzle খুলে দিয়েছি! উত্তর বলো বা "Hint দাও" বলো।',
            tictactoe: 'Tic-Tac-Toe চালু! ঘর ১ থেকে ৯ অথবা "আমি X নেব" বলো।',
            story_rpg: 'চলো ইন্টারেক্টিভ গল্প ও অ্যাডভেঞ্চার খেলি! ১, ২, ৩ বলো বা নিজের সিদ্ধান্ত বলো।',
          };
          return { handled: true, replyText: labels[parsed.gameId], emotion: 'excited' };
        }

        case 'rps_move': {
          if (selectedMiniGame !== 'rps') setSelectedMiniGame('rps');
          const res = await playRpsRound(parsed.move, fromLiveVoice);
          return { handled: true, ...res };
        }

        case 'choose_symbol': {
          if (selectedMiniGame !== 'tictactoe') setSelectedMiniGame('tictactoe');
          const res = await startNewTttGame(parsed.symbol, tttDifficulty, fromLiveVoice);
          return { handled: true, ...res };
        }

        case 'ttt_move': {
          if (selectedMiniGame !== 'tictactoe') setSelectedMiniGame('tictactoe');
          const res = await playTttCell(parsed.index, fromLiveVoice);
          return { handled: true, ...res };
        }

        case 'puzzle_hint': {
          if (selectedMiniGame !== 'puzzle') setSelectedMiniGame('puzzle');
          const res = revealPuzzleHint(fromLiveVoice);
          return { handled: true, ...res };
        }

        case 'puzzle_next': {
          if (selectedMiniGame !== 'puzzle') setSelectedMiniGame('puzzle');
          const line = loadNextPuzzle(puzzleDifficulty);
          if (!fromLiveVoice) speakIfManual(line, 'happy');
          return { handled: true, replyText: line, emotion: 'happy' };
        }

        case 'puzzle_option': {
          if (selectedMiniGame !== 'puzzle') return null;
          const res = answerPuzzleOption(parsed.index, fromLiveVoice);
          return { handled: true, ...res };
        }

        case 'story_choice': {
          if (selectedMiniGame !== 'story_rpg') setSelectedMiniGame('story_rpg');
          const targetChoice = storySession.currentStep.choices[parsed.index];
          if (!targetChoice) {
            const line = 'এই মুহূর্তে এতগুলো অপশন নেই—১ থেকে ৩ এর মধ্যে বলো বা নিজের সিদ্ধান্ত বলো!';
            setKitsuLine(line);
            return { handled: true, replyText: line, emotion: 'thinking' };
          }
          const res = await playStoryStep({ choiceId: targetChoice.id }, fromLiveVoice);
          return { handled: true, ...res };
        }

        case 'raw_answer': {
          if (selectedMiniGame === 'story_rpg') {
            const res = await playStoryStep({ customActionText: parsed.text }, fromLiveVoice);
            return { handled: true, ...res };
          }
          if (selectedMiniGame !== 'puzzle') return null;
          const matched = tryMatchPuzzleTextAnswer(parsed.text, fromLiveVoice);
          if (matched.handled) return matched;
          const fallbackLine = `আমি শুনলাম "${parsed.text}", কিন্তু অপশন ১ থেকে ৪ বা হিন্টের জন্য "Hint দাও" বললে সুবিধা হবে!`;
          setKitsuLine(fallbackLine);
          if (!fromLiveVoice) speakIfManual(fallbackLine, 'thinking');
          return { handled: true, replyText: fallbackLine, emotion: 'thinking' };
        }

        case 'play_again': {
          if (selectedMiniGame === 'story_rpg') {
            const res = await startNewStoryRpg(storyGenre, storyUseAi, undefined, fromLiveVoice);
            return { handled: true, ...res };
          }
          if (selectedMiniGame === 'tictactoe') {
            const res = await startNewTttGame(tttPlayerSymbol, tttDifficulty, fromLiveVoice);
            return { handled: true, ...res };
          }
          if (selectedMiniGame === 'puzzle') {
            const line = loadNextPuzzle(puzzleDifficulty);
            if (!fromLiveVoice) speakIfManual(line, 'happy');
            return { handled: true, replyText: line, emotion: 'happy' };
          }
          const line = 'চলছেই তো! বলো—পাথর, কাগজ নাকি কাঁচি?';
          setKitsuLine(line);
          return { handled: true, replyText: line, emotion: 'excited' };
        }

        default:
          return null;
      }
    },
    [
      selectedMiniGame,
      setSelectedMiniGame,
      handleSelectGame,
      playRpsRound,
      startNewTttGame,
      tttDifficulty,
      tttPlayerSymbol,
      playTttCell,
      revealPuzzleHint,
      loadNextPuzzle,
      puzzleDifficulty,
      answerPuzzleOption,
      tryMatchPuzzleTextAnswer,
      speakIfManual,
      storySession.currentStep.choices,
      playStoryStep,
      startNewStoryRpg,
      storyGenre,
      storyUseAi,
    ]
  );

  // Keep latest voice command handler registered while Mini Games page is mounted
  const voiceHandlerRef = useRef(handleGameCommand);
  voiceHandlerRef.current = handleGameCommand;

  useEffect(() => {
    registerGameVoiceHandler((transcript) => voiceHandlerRef.current(transcript, true));
    return () => {
      registerGameVoiceHandler(null);
      setGameReactionState('idle', 0);
    };
  }, [registerGameVoiceHandler, setGameReactionState]);

  const handleSubmitTextCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commandInput.trim();
    if (!trimmed) return;
    setCommandInput('');
    const res = await handleGameCommand(trimmed, false);
    if (!res?.handled) {
      setKitsuLine(`"${trimmed}" বুঝতে পারিনি—গেমের মুভ বা "Hint দাও" লিখে দেখতে পারো!`);
    }
  };

  const handleToggleVoiceGame = () => {
    notifyUserInteraction();
    if (isLiveVoiceActive) {
      endLiveConversation();
    } else {
      unlockAudioContext();
      void startLiveConversation({ gameVoiceMode: true });
    }
  };

  const activeStats = gameMemory.byGame[selectedMiniGame];

  const voiceHintText = useMemo(() => {
    if (selectedMiniGame === 'story_rpg') {
      return 'ভয়েস কমান্ড: "১ / ২ / ৩", অথবা নিজের যেকোনো সিদ্ধান্ত বলো (যেমন: "দরজা খুলি")';
    }
    if (selectedMiniGame === 'rps') {
      return 'ভয়েস কমান্ড: "পাথর", "কাগজ", "কাঁচি"';
    }
    if (selectedMiniGame === 'puzzle') {
      return 'ভয়েস কমান্ড: "Hint দাও", "১–৪", উত্তর বলো, বা "পরের ধাঁধা"';
    }
    return 'ভয়েস কমান্ড: "আমি X নেব", "মাঝখানে", "উপরে ডান", বা "১–৯"';
  }, [selectedMiniGame]);

  const liveStatusLabel = !isLiveVoiceActive
    ? 'Voice Game Off'
    : isMicMuted
      ? 'Mic Muted'
      : liveVoiceState === 'speaking'
        ? 'Kitsu Speaking'
        : liveVoiceState === 'thinking'
          ? 'Thinking...'
          : 'Listening in Bangla';

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      {/* Top Bar: Game Tabs + Voice Control */}
      <section className="flex flex-col gap-3 rounded-xl border border-[#343B48] bg-[#222630] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {GAME_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = selectedMiniGame === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectGame(tab.id)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                      : 'border-[#343B48] bg-[#191D25] text-[#929DAD] hover:text-[#E8F0FF] hover:border-[#368BFF]/50'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#5BA2FF]' : ''}`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setVoiceRepliesEnabled((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                voiceRepliesEnabled
                  ? 'border-[#343B48] bg-[#191D25] text-[#E8F0FF]'
                  : 'border-[#343B48] bg-[#191D25] text-[#929DAD]'
              }`}
              title="Toggle spoken game reactions"
            >
              {voiceRepliesEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>Auto Speak</span>
            </button>

            {isLiveVoiceActive && (
              <button
                type="button"
                onClick={toggleLiveMute}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isMicMuted
                    ? 'border-[#EAB308]/60 bg-[#EAB308]/10 text-[#EAB308]'
                    : 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                }`}
              >
                {isMicMuted ? <MicOff className="h-3.5 w-3.5 shrink-0" /> : <Mic className="h-3.5 w-3.5 shrink-0" />}
                <span>{isMicMuted ? 'Unmute' : 'Mute'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleVoiceGame}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isLiveVoiceActive
                  ? 'border-[#F06D78]/60 bg-[#F06D78]/15 text-[#F06D78] hover:bg-[#F06D78]/25'
                  : 'border-[#368BFF] bg-[#368BFF] text-[#E8F0FF] hover:bg-[#5BA2FF]'
              }`}
            >
              {isLiveVoiceActive ? (
                <PhoneOff className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <PhoneCall className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{isLiveVoiceActive ? 'Stop Voice Game' : 'Play with Bangla Voice'}</span>
            </button>
          </div>
        </div>

        {/* Voice Command Helper + Inline Command Input */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-t border-[#343B48] pt-3 text-xs">
          <div className="flex items-center gap-2 min-w-0 text-[#929DAD]">
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                isLiveVoiceActive
                  ? isMicMuted
                    ? 'bg-[#EAB308]'
                    : 'bg-[#42C98A]'
                  : 'bg-[#929DAD]'
              }`}
              aria-hidden="true"
            />
            <span className="font-medium text-[#E8F0FF] shrink-0">{liveStatusLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">
              {liveVoiceError
                ? liveVoiceError
                : isLiveVoiceActive && liveInputTranscript
                  ? `শুনলাম: "${liveInputTranscript}"`
                  : voiceHintText}
            </span>
          </div>

          {isLiveVoiceActive && (
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] text-[#929DAD]">Mic</span>
              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[#191D25]">
                <div
                  className="h-full rounded-full bg-[#42C98A] transition-[width] duration-75"
                  style={{ width: `${Math.min(100, Math.round(liveMicLevel * 140))}%` }}
                />
              </div>
            </div>
          )}

          <form onSubmit={handleSubmitTextCommand} className="flex items-center gap-1.5 sm:w-64 shrink-0">
            <input
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder='লিখে খেলো (যেমন: "পাথর", "Hint দাও")'
              className="min-w-0 flex-1 rounded-lg border border-[#343B48] bg-[#161A22] px-2.5 py-1.5 text-xs text-[#E8F0FF] placeholder:text-[#929DAD]/60 focus:border-[#368BFF] focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center rounded-lg border border-[#343B48] bg-[#191D25] p-1.5 text-[#5BA2FF] hover:border-[#368BFF] cursor-pointer shrink-0"
              title="Send command"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      </section>

      {/* Main Content: Playable Game Area (Left) + Kitsu Character & Memory Stats (Right) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        {/* Left/Center: Interactive Game Board */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-5">
          {/* 1. ROCK PAPER SCISSORS */}
          {selectedMiniGame === 'rps' && (
            <section className="rounded-xl border border-[#343B48] bg-[#222630] p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
                    Rock Paper Scissors · পাথর-কাগজ-কাঁচি
                  </h2>
                  <p className="text-xs text-[#929DAD] mt-0.5">
                    বাটনে চাপ দাও বা বাংলায় বলো: &ldquo;পাথর&rdquo;, &ldquo;কাগজ&rdquo;, &ldquo;কাঁচি&rdquo;
                  </p>
                </div>
                <div className="text-xs text-[#929DAD] font-mono tabular-nums">
                  W {activeStats.wins} · L {activeStats.losses} · D {activeStats.draws}
                </div>
              </div>

              {/* Duel Arena */}
              <div className="grid grid-cols-2 gap-4 rounded-xl border border-[#343B48] bg-[#191D25] p-5 text-center">
                <div className="space-y-2">
                  <div className="text-xs font-medium text-[#929DAD]">তোমার চাল (You)</div>
                  <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-2xl border border-[#343B48] bg-[#222630] text-4xl">
                    {rpsUserMove
                      ? RPS_MOVES.find((m) => m.id === rpsUserMove)?.emoji
                      : '❔'}
                  </div>
                  <div className="text-xs font-medium text-[#E8F0FF]">
                    {rpsUserMove ? RPS_LABELS_BN[rpsUserMove] : 'অপেক্ষায়...'}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-medium text-[#929DAD]">কিৎসুর চাল (Kitsu)</div>
                  <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-2xl border border-[#343B48] bg-[#222630] text-4xl">
                    {rpsBusy
                      ? '🦊'
                      : rpsKitsuMove
                        ? RPS_MOVES.find((m) => m.id === rpsKitsuMove)?.emoji
                        : '🦊'}
                  </div>
                  <div className="text-xs font-medium text-[#E8F0FF]">
                    {rpsBusy
                      ? 'ভাবছে...'
                      : rpsKitsuMove
                        ? RPS_LABELS_BN[rpsKitsuMove]
                        : 'রেডি!'}
                  </div>
                </div>
              </div>

              {rpsLastOutcome && (
                <div className="flex items-center justify-between rounded-lg border border-[#343B48] bg-[#191D25] px-4 py-2.5 text-xs">
                  <span className={`font-semibold ${OUTCOME_BADGE[rpsLastOutcome].colorClass}`}>
                    ফলাফল: {OUTCOME_BADGE[rpsLastOutcome].label}
                  </span>
                  <span className="text-[#929DAD]">
                    {rpsLastOutcome === 'win'
                      ? '+15 pts'
                      : rpsLastOutcome === 'draw'
                        ? '+4 pts'
                        : '+0 pts'}
                  </span>
                </div>
              )}

              {/* Move Buttons */}
              <div className="grid grid-cols-3 gap-3">
                {RPS_MOVES.map((m) => {
                  const Icon = m.icon;
                  const chosen = rpsUserMove === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={rpsBusy}
                      onClick={() => void playRpsRound(m.id, false)}
                      className={`flex flex-col items-center justify-center gap-2 rounded-xl border p-4 transition-colors cursor-pointer disabled:opacity-60 ${
                        chosen
                          ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                          : 'border-[#343B48] bg-[#191D25] text-[#E8F0FF] hover:border-[#368BFF]/60 hover:bg-[#2B3240]'
                      }`}
                    >
                      <span className="text-3xl leading-none">{m.emoji}</span>
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                        <Icon className="h-3.5 w-3.5 text-[#5BA2FF]" />
                        <span>{m.labelBn}</span>
                      </span>
                      <span className="text-[11px] text-[#929DAD]">{m.labelEn}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 2. MINI PUZZLE */}
          {selectedMiniGame === 'puzzle' && (
            <section className="rounded-xl border border-[#343B48] bg-[#222630] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
                    Mini Puzzle · {currentPuzzle.categoryBn}
                  </h2>
                  <p className="text-xs text-[#929DAD] mt-0.5">
                    সঠিক উত্তর দাও বা বলো &ldquo;Hint দাও&rdquo; (+{currentPuzzle.basePoints} pts base)
                  </p>
                </div>

                {/* Difficulty Selector */}
                <div className="flex items-center gap-1.5">
                  {(['easy', 'medium', 'hard'] as GameDifficulty[]).map((diff) => (
                    <button
                      key={diff}
                      type="button"
                      onClick={() => handleChangePuzzleDifficulty(diff)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        puzzleDifficulty === diff
                          ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                          : 'border-[#343B48] bg-[#191D25] text-[#929DAD] hover:text-[#E8F0FF]'
                      }`}
                    >
                      {DIFFICULTY_LABELS[diff].label} ({DIFFICULTY_LABELS[diff].bn})
                    </button>
                  ))}
                </div>
              </div>

              {/* Puzzle Prompt Card */}
              <div className="rounded-xl border border-[#343B48] bg-[#191D25] p-4 space-y-3">
                <div className="text-sm md:text-base font-medium leading-relaxed text-[#E8F0FF]">
                  {currentPuzzle.questionBn}
                </div>

                {puzzleHintsUsed > 0 && (
                  <div className="space-y-1.5 border-t border-[#343B48] pt-3 text-xs text-[#FBBF24]">
                    <div>হিন্ট ১: {currentPuzzle.hints[0]}</div>
                    {puzzleHintsUsed >= 2 && <div>হিন্ট ২: {currentPuzzle.hints[1]}</div>}
                  </div>
                )}
              </div>

              {/* 4 Numbered Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {currentPuzzle.options.map((opt, idx) => {
                  const isChosen = puzzleSelectedOpt === idx;
                  const isCorrect = idx === currentPuzzle.correctIndex;
                  const revealed = puzzleSolvedOutcome !== null;

                  let styleClass =
                    'border-[#343B48] bg-[#191D25] text-[#E8F0FF] hover:border-[#368BFF]/70 hover:bg-[#2B3240]';
                  if (revealed) {
                    if (isCorrect) {
                      styleClass = 'border-[#42C98A] bg-[#42C98A]/15 text-[#E8F0FF]';
                    } else if (isChosen) {
                      styleClass = 'border-[#F06D78] bg-[#F06D78]/15 text-[#F06D78]';
                    } else {
                      styleClass = 'border-[#343B48] bg-[#191D25]/60 text-[#929DAD]';
                    }
                  }

                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={revealed}
                      onClick={() => answerPuzzleOption(idx, false)}
                      className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left text-xs md:text-sm font-medium transition-colors cursor-pointer disabled:cursor-default ${styleClass}`}
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#343B48] bg-[#222630] font-mono text-xs text-[#5BA2FF]">
                        {idx + 1}
                      </span>
                      <span className="min-w-0 flex-1">{opt}</span>
                    </button>
                  );
                })}
              </div>

              {/* Explanation after solve */}
              {puzzleSolvedOutcome !== null && (
                <div className="rounded-lg border border-[#343B48] bg-[#191D25] px-4 py-3 text-xs text-[#E8F0FF]">
                  <span className="font-semibold text-[#5BA2FF]">ব্যাখ্যা: </span>
                  {currentPuzzle.explanationBn}
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={puzzleSolvedOutcome !== null || puzzleHintsUsed >= 2}
                  onClick={() => revealPuzzleHint(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#191D25] px-3 py-2 text-xs font-medium text-[#FBBF24] hover:border-[#FBBF24]/60 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  <span>Hint দাও ({puzzleHintsUsed}/2)</span>
                </button>

                <button
                  type="button"
                  onClick={() => loadNextPuzzle(puzzleDifficulty)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>পরের ধাঁধা (Next Puzzle)</span>
                </button>
              </div>
            </section>
          )}

          {/* 3. TIC-TAC-TOE */}
          {selectedMiniGame === 'tictactoe' && (
            <section className="rounded-xl border border-[#343B48] bg-[#222630] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
                    Tic-Tac-Toe · কাটাকুটি (X-O)
                  </h2>
                  <p className="text-xs text-[#929DAD] mt-0.5">
                    ঘর ১–৯ চাপো বা বলো: &ldquo;আমি X নেব&rdquo;, &ldquo;মাঝখানে&rdquo;, &ldquo;উপরে ডান&rdquo;
                  </p>
                </div>

                {/* Difficulty */}
                <div className="flex items-center gap-1.5">
                  {(['easy', 'medium', 'hard'] as GameDifficulty[]).map((diff) => (
                    <button
                      key={diff}
                      type="button"
                      onClick={() => void startNewTttGame(tttPlayerSymbol, diff, false)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        tttDifficulty === diff
                          ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                          : 'border-[#343B48] bg-[#191D25] text-[#929DAD] hover:text-[#E8F0FF]'
                      }`}
                    >
                      {DIFFICULTY_LABELS[diff].label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Symbol Selection & Rematch */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#343B48] bg-[#191D25] px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-[#929DAD]">তোমার প্রতীক:</span>
                  {(['X', 'O'] as const).map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => void startNewTttGame(sym, tttDifficulty, false)}
                      className={`rounded-md border px-2.5 py-1 font-mono font-semibold transition-colors cursor-pointer ${
                        tttPlayerSymbol === sym
                          ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                          : 'border-[#343B48] bg-[#222630] text-[#929DAD] hover:text-[#E8F0FF]'
                      }`}
                    >
                      {sym}
                    </button>
                  ))}
                  <span className="text-[#929DAD] ml-1">
                    · কিৎসু: <strong className="text-[#E8F0FF]">{tttPlayerSymbol === 'X' ? 'O' : 'X'}</strong>
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void startNewTttGame(tttPlayerSymbol, tttDifficulty, false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#343B48] bg-[#222630] px-2.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>আবার খেলি (Reset)</span>
                </button>
              </div>

              {/* 3x3 Board */}
              <div className="mx-auto grid max-w-[300px] grid-cols-3 gap-2.5 py-1">
                {tttBoard.map((cell, idx) => {
                  const isWinCell = tttWinLine?.includes(idx) ?? false;
                  const isUserSym = cell === tttPlayerSymbol;
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={cell !== null || tttBusy || tttOutcome !== null}
                      onClick={() => void playTttCell(idx, false)}
                      className={`relative flex aspect-square items-center justify-center rounded-xl border text-3xl font-bold transition-colors cursor-pointer disabled:cursor-default ${
                        isWinCell
                          ? 'border-[#42C98A] bg-[#42C98A]/15'
                          : cell !== null
                            ? 'border-[#343B48] bg-[#191D25]'
                            : 'border-[#343B48] bg-[#191D25] hover:border-[#368BFF] hover:bg-[#2B3240]'
                      }`}
                    >
                      {cell ? (
                        <span className={isUserSym ? 'text-[#5BA2FF]' : 'text-[#FFA564]'}>
                          {cell}
                        </span>
                      ) : (
                        <span className="font-mono text-xs text-[#929DAD]/45">{idx + 1}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {tttOutcome && (
                <div className="flex items-center justify-between rounded-lg border border-[#343B48] bg-[#191D25] px-4 py-2.5 text-xs">
                  <span className={`font-semibold ${OUTCOME_BADGE[tttOutcome].colorClass}`}>
                    ম্যাচ ফলাফল: {OUTCOME_BADGE[tttOutcome].label}
                  </span>
                  <button
                    type="button"
                    onClick={() => void startNewTttGame(tttPlayerSymbol, tttDifficulty, false)}
                    className="font-medium text-[#5BA2FF] hover:text-[#E8F0FF] cursor-pointer"
                  >
                    নতুন রাউন্ড শুরু করো →
                  </button>
                </div>
              )}
            </section>
          )}

          {/* 4. INTERACTIVE STORY & TEXT RPG */}
          {selectedMiniGame === 'story_rpg' && (
            <section className="rounded-xl border border-[#343B48] bg-[#222630] p-5 space-y-4">
              {/* Header & Mode Switch */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
                    {storySession.title}
                  </h2>
                  <p className="text-xs text-[#929DAD] mt-0.5">
                    অপশন বেছে নাও অথবা নিজের মতো যেকোনো সিদ্ধান্ত লিখে বা ভয়েসে বলো!
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={storyBusy}
                    onClick={() => void startNewStoryRpg(storyGenre, !storyUseAi)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      storyUseAi
                        ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                        : 'border-[#343B48] bg-[#191D25] text-[#929DAD] hover:text-[#E8F0FF]'
                    }`}
                    title="AI Dynamic Story uses Gemini; Offline Classic uses instant local story paths"
                  >
                    {storyUseAi ? 'AI Dynamic Mode' : 'Classic Offline Mode'}
                  </button>
                  <button
                    type="button"
                    disabled={storyBusy}
                    onClick={() => void startNewStoryRpg(storyGenre, storyUseAi)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>নতুন গল্প</span>
                  </button>
                </div>
              </div>

              {/* Genre Picker + Optional Custom Premise */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {STORY_GENRES.map((g) => {
                  const active = storyGenre === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      disabled={storyBusy}
                      onClick={() => void startNewStoryRpg(g.id, storyUseAi)}
                      className={`rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                        active
                          ? 'border-[#368BFF] bg-[#223552] text-[#E8F0FF]'
                          : 'border-[#343B48] bg-[#191D25] text-[#929DAD] hover:text-[#E8F0FF]'
                      }`}
                    >
                      <div className="text-xs font-semibold truncate">{g.titleBn}</div>
                      <div className="text-[10px] opacity-75 truncate mt-0.5">{g.subtitleBn}</div>
                    </button>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void startNewStoryRpg(storyGenre, true, storyPremiseInput);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={storyPremiseInput}
                  onChange={(e) => setStoryPremiseInput(e.target.value)}
                  placeholder='নিজের গল্পের থিম দিতে পারো (যেমন: "ভুতুড়ে ট্রেনে মধ্যরাত")...'
                  className="min-w-0 flex-1 rounded-lg border border-[#343B48] bg-[#161A22] px-3 py-1.5 text-xs text-[#E8F0FF] placeholder:text-[#929DAD]/60 focus:border-[#368BFF] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={storyBusy || !storyPremiseInput.trim()}
                  className="rounded-lg border border-[#343B48] bg-[#191D25] px-3 py-1.5 text-xs font-medium text-[#5BA2FF] hover:border-[#368BFF] disabled:opacity-45 cursor-pointer whitespace-nowrap"
                >
                  থিম দিয়ে শুরু
                </button>
              </form>

              {/* RPG HUD Stats Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border border-[#343B48] bg-[#191D25] p-3 text-xs">
                <div className="flex items-center gap-2">
                  <Heart className="h-4 w-4 text-[#F06D78] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[10px] text-[#929DAD]">স্বাস্থ্য (HP)</div>
                    <div className="font-mono font-semibold text-[#E8F0FF] tabular-nums">
                      {storySession.stats.hp}/{storySession.stats.maxHp}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-[#FBBF24] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[10px] text-[#929DAD]">এনার্জি</div>
                    <div className="font-mono font-semibold text-[#E8F0FF] tabular-nums">
                      {storySession.stats.energy}%
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Coins className="h-4 w-4 text-[#42C98A] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[10px] text-[#929DAD]">কয়েন / সূত্র</div>
                    <div className="font-mono font-semibold text-[#E8F0FF] tabular-nums">
                      {storySession.stats.gold}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Backpack className="h-4 w-4 text-[#5BA2FF] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[10px] text-[#929DAD]">ব্যাগ ({storySession.stats.items.length})</div>
                    <div className="truncate font-medium text-[#E8F0FF]" title={storySession.stats.items.join(', ')}>
                      {storySession.stats.items.length > 0
                        ? storySession.stats.items.join(', ')
                        : 'খালি'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Previous Chapters Log */}
              {storySession.history.length > 0 && (
                <div className="max-h-40 overflow-y-auto space-y-2 rounded-xl border border-[#343B48]/80 bg-[#161A22]/85 p-3 text-xs">
                  {storySession.history.map((h) => (
                    <div key={h.id} className="border-b border-[#2C3340] last:border-b-0 pb-2 last:pb-0 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#8F9BAD]">
                        <span className="font-semibold text-[#5BA2FF]">{h.sceneTitle}</span>
                        {h.deltaSummary && (
                          <span className="font-mono text-[10px] text-[#42C98A]">{h.deltaSummary}</span>
                        )}
                      </div>
                      {h.userAction && (
                        <div className="text-[11px] text-[#E8F0FF]/85">
                          ▸ তোমার পদক্ষেপ: {h.userAction}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Active Scene Narrative Card */}
              <div className="rounded-xl border border-[#368BFF]/40 bg-[#191D25] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#5BA2FF]">
                    {storySession.currentStep.sceneTitle}
                  </span>
                  <span className="font-mono text-[11px] text-[#929DAD]">
                    Chapter {storySession.chapter}/{storySession.maxChapters} ·{' '}
                    {storySession.currentStep.usedAi ? 'AI' : 'Classic'}
                  </span>
                </div>

                {storyBusy ? (
                  <div className="flex items-center gap-2 py-4 text-xs text-[#929DAD]">
                    <Sparkles className="h-4 w-4 text-[#5BA2FF] animate-pulse" />
                    <span>পরের অধ্যায় তৈরি হচ্ছে... কিৎসু পরিস্থিতি দেখছে~</span>
                  </div>
                ) : (
                  <>
                    <p className="text-sm leading-relaxed text-[#E8F0FF]">
                      {storySession.currentStep.narrative}
                    </p>
                    <div className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-xs text-[#A9C7F5]">
                      <span className="font-semibold text-[#5BA2FF]">কিৎসু: </span>
                      {storySession.currentStep.kitsuAside}
                    </div>
                  </>
                )}
              </div>

              {/* Choices or Ending Banner */}
              {storySession.currentStep.status === 'ongoing' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-2">
                    {storySession.currentStep.choices.map((choice, idx) => (
                      <button
                        key={choice.id}
                        type="button"
                        disabled={storyBusy}
                        onClick={() => void playStoryStep({ choiceId: choice.id }, false)}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#343B48] bg-[#191D25] px-3.5 py-2.5 text-left text-xs md:text-sm font-medium text-[#E8F0FF] hover:border-[#368BFF] hover:bg-[#223552]/65 disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#343B48] bg-[#222630] font-mono text-xs text-[#5BA2FF]">
                            {idx + 1}
                          </span>
                          <span className="leading-snug">{choice.label}</span>
                        </span>
                        {choice.hint && (
                          <span className="shrink-0 text-[11px] text-[#8F9BAD] hidden sm:inline">
                            {choice.hint}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>

                  {/* Custom Player Action Form */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = storyCustomActionInput.trim();
                      if (!clean || storyBusy) return;
                      setStoryCustomActionInput('');
                      void playStoryStep({ customActionText: clean }, false);
                    }}
                    className="flex items-center gap-2 pt-1"
                  >
                    <input
                      type="text"
                      value={storyCustomActionInput}
                      onChange={(e) => setStoryCustomActionInput(e.target.value)}
                      disabled={storyBusy}
                      placeholder='বা নিজের সিদ্ধান্ত লিখো (যেমন: "লণ্ঠন জ্বালিয়ে ভেতরে ঢুকি")...'
                      className="min-w-0 flex-1 rounded-lg border border-[#343B48] bg-[#161A22] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#929DAD]/60 focus:border-[#368BFF] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={storyBusy || !storyCustomActionInput.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-45 cursor-pointer shrink-0"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>করো</span>
                    </button>
                  </form>
                </div>
              ) : (
                <div
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                    storySession.currentStep.status === 'victory'
                      ? 'border-[#42C98A]/60 bg-[#42C98A]/10 text-[#E8F0FF]'
                      : 'border-[#F06D78]/60 bg-[#F06D78]/10 text-[#F06D78]'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-sm">
                      {storySession.currentStep.status === 'victory'
                        ? 'অ্যাডভেঞ্চার সফলভাবে সম্পন্ন!'
                        : 'অ্যাডভেঞ্চার এখানেই থেমে গেল!'}
                    </div>
                    <div className="text-[11px] opacity-85 mt-0.5">
                      মোট কয়েন/সূত্র: {storySession.stats.gold} · সংগ্রহ:{' '}
                      {storySession.stats.items.join(', ') || 'কিছুই না'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void startNewStoryRpg(storyGenre, storyUseAi)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>আরেকটি গল্প খেলো</span>
                  </button>
                </div>
              )}
            </section>
          )}
        </div>

        {/* Right Column: Kitsu Animated Companion + Game Memory & History */}
        <div className="lg:col-span-5 xl:col-span-4 space-y-5">
          {/* Kitsu Reaction Stage */}
          <section className="flex flex-col items-center rounded-xl border border-[#343B48] bg-[#222630] p-4 text-center">
            <div className="flex w-full items-center justify-between text-xs text-[#929DAD] mb-3">
              <span className="inline-flex items-center gap-1.5 text-[#E8F0FF] font-medium">
                <Sparkles className="h-3.5 w-3.5 text-[#5BA2FF]" />
                <span>Kitsu · {gameReaction === 'idle' ? 'Ready' : gameReaction}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  unlockAudioContext();
                  void speakMessage(kitsuLine, emotion);
                }}
                className="inline-flex items-center gap-1 text-xs text-[#5BA2FF] hover:text-[#E8F0FF] cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>Speak</span>
              </button>
            </div>

            <div className="relative mb-3 w-full rounded-xl border border-[#343B48] bg-[#191D25] px-3.5 py-2.5 text-xs md:text-sm leading-relaxed text-[#E8F0FF]">
              {kitsuLine}
            </div>

            <KitsuCharacter
              emotion={emotion}
              preferences={characterPrefs}
              isSpeaking={isSpeaking}
              isListening={isLiveVoiceActive && liveVoiceState === 'listening' && !isMicMuted}
              isInterrupted={liveVoiceState === 'interrupted'}
              mouthLevel={mouthLevel}
              sizePx={178}
              gameReaction={gameReaction}
              onInteractClick={() => {
                notifyUserInteraction();
                setGameReactionState('teasing', 1800);
                setEmotion('happy', { durationMs: 2200 });
              }}
            />
          </section>

          {/* Game Memory & Scoreboard */}
          <section className="rounded-xl border border-[#343B48] bg-[#222630] p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="inline-flex items-center gap-2 font-display text-sm font-semibold text-[#E8F0FF]">
                <Trophy className="h-4 w-4 text-[#FBBF24]" />
                <span>Game Memory & Score</span>
              </h3>
              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-1 text-[11px] text-[#929DAD] hover:text-[#F06D78] cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      resetMiniGameStats();
                      setConfirmReset(false);
                      setKitsuLine('সব স্কোর নতুন করে রিসেট করেছি! নতুন করে খেলা যাক!');
                    }}
                    className="font-semibold text-[#F06D78] cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="text-[#929DAD] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            {/* Summary KPI Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg border border-[#343B48] bg-[#191D25] p-2.5 text-center">
              <div>
                <div className="text-[11px] text-[#929DAD]">Played</div>
                <div className="font-mono text-sm font-semibold text-[#E8F0FF] tabular-nums">
                  {gameMemory.totalPlayed}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#929DAD]">Wins</div>
                <div className="font-mono text-sm font-semibold text-[#42C98A] tabular-nums">
                  {gameMemory.totalWins}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#929DAD]">Losses</div>
                <div className="font-mono text-sm font-semibold text-[#F06D78] tabular-nums">
                  {gameMemory.totalLosses}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#929DAD]">Score</div>
                <div className="font-mono text-sm font-semibold text-[#5BA2FF] tabular-nums">
                  {gameMemory.totalScore}
                </div>
              </div>
            </div>

            {/* Per-Game Breakdown */}
            <div className="space-y-1.5 text-xs">
              {GAME_TABS.map((g) => {
                const st = gameMemory.byGame[g.id];
                return (
                  <div
                    key={g.id}
                    className="flex items-center justify-between rounded-lg bg-[#191D25] px-3 py-2"
                  >
                    <span className="inline-flex items-center gap-2 text-[#E8F0FF]">
                      <Gamepad2 className="h-3.5 w-3.5 text-[#5BA2FF]" />
                      <span>{g.subLabelBn}</span>
                    </span>
                    <span className="font-mono text-[11px] text-[#929DAD] tabular-nums">
                      {st.wins}W · {st.losses}L · {st.draws}D · {st.score} pts
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Recent Match History */}
            <div className="border-t border-[#343B48] pt-3 space-y-2">
              <div className="text-xs font-medium text-[#929DAD]">সাম্প্রতিক খেলা (Recent)</div>
              {gameMemory.recentHistory.length === 0 ? (
                <p className="text-xs text-[#929DAD]/75">
                  এখনও কোনো ম্যাচ খেলা হয়নি—একটা রাউন্ড শুরু করো!
                </p>
              ) : (
                <ul className="max-h-40 overflow-y-auto divide-y divide-[#343B48] text-xs">
                  {gameMemory.recentHistory.slice(0, 6).map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-2 py-1.5">
                      <span className="truncate text-[#E8F0FF]" title={item.detail}>
                        {item.detail}
                      </span>
                      <span className={`shrink-0 font-medium ${OUTCOME_BADGE[item.outcome].colorClass}`}>
                        {item.outcome === 'win'
                          ? `+${item.scoreDelta}`
                          : item.outcome === 'draw'
                            ? `ড্র +${item.scoreDelta}`
                            : 'কিৎসু জয়ী'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
