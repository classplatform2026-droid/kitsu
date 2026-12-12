import type {
  GameMemoryStore,
  GameOutcome,
  GameReactionMessage,
  GameStatsPerGame,
  MiniGameId,
} from './gameTypes';

const STORAGE_KEY = 'kitsu_mini_games_memory_v1';

function createEmptyGameStats(): GameStatsPerGame {
  return {
    played: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    score: 0,
    currentWinStreak: 0,
    bestScore: 0,
    lastOutcome: null,
    lastPlayedAt: null,
  };
}

export function createInitialGameMemory(): GameMemoryStore {
  return {
    totalPlayed: 0,
    totalWins: 0,
    totalLosses: 0,
    totalDraws: 0,
    totalScore: 0,
    userStreak: 0,
    kitsuStreak: 0,
    byGame: {
      rps: createEmptyGameStats(),
      puzzle: createEmptyGameStats(),
      tictactoe: createEmptyGameStats(),
      story_rpg: createEmptyGameStats(),
    },
    recentHistory: [],
    invitationCooldownUntil: 0,
    lastInvitedAt: 0,
    rejectionsInRow: 0,
  };
}

export function loadGameMemory(): GameMemoryStore {
  const fallback = createInitialGameMemory();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<GameMemoryStore>;
    return {
      totalPlayed: Number(parsed.totalPlayed) || 0,
      totalWins: Number(parsed.totalWins) || 0,
      totalLosses: Number(parsed.totalLosses) || 0,
      totalDraws: Number(parsed.totalDraws) || 0,
      totalScore: Number(parsed.totalScore) || 0,
      userStreak: Number(parsed.userStreak) || 0,
      kitsuStreak: Number(parsed.kitsuStreak) || 0,
      byGame: {
        rps: { ...createEmptyGameStats(), ...(parsed.byGame?.rps || {}) },
        puzzle: { ...createEmptyGameStats(), ...(parsed.byGame?.puzzle || {}) },
        tictactoe: { ...createEmptyGameStats(), ...(parsed.byGame?.tictactoe || {}) },
        story_rpg: { ...createEmptyGameStats(), ...(parsed.byGame?.story_rpg || {}) },
      },
      recentHistory: Array.isArray(parsed.recentHistory)
        ? parsed.recentHistory.slice(0, 20)
        : [],
      invitationCooldownUntil: Number(parsed.invitationCooldownUntil) || 0,
      lastInvitedAt: Number(parsed.lastInvitedAt) || 0,
      rejectionsInRow: Number(parsed.rejectionsInRow) || 0,
    };
  } catch {
    return fallback;
  }
}

export function saveGameMemory(store: GameMemoryStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function resetGameMemory(): GameMemoryStore {
  const fresh = createInitialGameMemory();
  saveGameMemory(fresh);
  return fresh;
}

const GAME_NAMES_BN: Record<MiniGameId, string> = {
  rps: 'পাথর-কাগজ-কাঁচি',
  puzzle: 'Mini Puzzle',
  tictactoe: 'Tic-Tac-Toe',
  story_rpg: 'গল্প ও RPG',
};

export function buildMemoryCommentForOutcome(
  store: GameMemoryStore,
  gameId: MiniGameId,
  outcome: GameOutcome
): GameReactionMessage {
  const gameStats = store.byGame[gameId];
  const gameLabel = GAME_NAMES_BN[gameId];

  // User lost -> Kitsu won!
  if (outcome === 'loss') {
    if (store.kitsuStreak >= 3) {
      return {
        text: `আবারও আমি জিতেছি! হিহি! পরপর ${store.kitsuStreak} বার জিতে নিলাম—আমার শেয়াল বুদ্ধি কম না কিন্তু!`,
        emotion: 'excited',
        reaction: 'teasing',
      };
    }
    if (store.kitsuStreak === 2) {
      return {
        text: `আবারও আমি জিতেছি! হিহি! ${gameLabel}-এ কিৎসু এগিয়ে যাচ্ছে~`,
        emotion: 'happy',
        reaction: 'teasing',
      };
    }
    if (gameStats.losses > gameStats.wins && gameStats.played >= 3) {
      return {
        text: `হিহি! ${gameLabel}-এ আমার জয় এখন ${gameStats.losses}টা! আরেকটা রাউন্ড খেলবে নাকি?`,
        emotion: 'excited',
        reaction: 'celebrating',
      };
    }
    return {
      text: 'ইয়ে! এবার আমি জিতে গেছি! পরের বার সাবধানে খেলো কিন্তু~ হিহি!',
      emotion: 'excited',
      reaction: 'winning',
    };
  }

  // User won!
  if (outcome === 'win') {
    if (store.userStreak >= 3) {
      return {
        text: `উফফ! পরপর ${store.userStreak} বার হারিয়ে দিলে আমাকে! তুমি তো জিনিয়াস... এবার কিন্তু আমি সিরিয়াস হব!`,
        emotion: 'shy',
        reaction: 'losing',
      };
    }
    if (store.userStreak === 2) {
      return {
        text: `বাহ! আবার জিতে গেলে! মোট ${store.totalWins} বার জয় হয়ে গেল তোমার!`,
        emotion: 'surprised',
        reaction: 'celebrating',
      };
    }
    if (store.totalWins === 1) {
      return {
        text: `দারুণ খেলেছ! ${gameLabel}-এ তোমার প্রথম দারুণ জয়! কংগ্র্যাটস~`,
        emotion: 'happy',
        reaction: 'celebrating',
      };
    }
    return {
      text: `আরে বাহ, জিতে গেলে তো! তোমার স্কোর এখন ${store.totalScore}—খুব সুন্দর খেলছ!`,
      emotion: 'caring',
      reaction: 'losing',
    };
  }

  // Draw
  return {
    text: `দুজনেই একদম সমান! ${gameLabel}-এ এবার ড্র হলো—আরেকটা চাল দিয়ে দেখি কে জেতে?`,
    emotion: 'happy',
    reaction: 'teasing',
  };
}

export function recordGameOutcome(
  current: GameMemoryStore,
  gameId: MiniGameId,
  outcome: GameOutcome,
  scoreDelta: number,
  detail: string
): {
  nextStore: GameMemoryStore;
  reaction: GameReactionMessage;
} {
  const nowIso = new Date().toISOString();
  const prevGame = current.byGame[gameId];
  const nextGameScore = Math.max(0, prevGame.score + scoreDelta);
  const nextGameStreak = outcome === 'win' ? prevGame.currentWinStreak + 1 : 0;

  const updatedGame: GameStatsPerGame = {
    played: prevGame.played + 1,
    wins: prevGame.wins + (outcome === 'win' ? 1 : 0),
    losses: prevGame.losses + (outcome === 'loss' ? 1 : 0),
    draws: prevGame.draws + (outcome === 'draw' ? 1 : 0),
    score: nextGameScore,
    currentWinStreak: nextGameStreak,
    bestScore: Math.max(prevGame.bestScore, nextGameScore),
    lastOutcome: outcome,
    lastPlayedAt: nowIso,
  };

  const entry = {
    id: `gm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    gameId,
    outcome,
    scoreDelta,
    detail,
    playedAt: nowIso,
  };

  const nextStore: GameMemoryStore = {
    ...current,
    totalPlayed: current.totalPlayed + 1,
    totalWins: current.totalWins + (outcome === 'win' ? 1 : 0),
    totalLosses: current.totalLosses + (outcome === 'loss' ? 1 : 0),
    totalDraws: current.totalDraws + (outcome === 'draw' ? 1 : 0),
    totalScore: Math.max(0, current.totalScore + scoreDelta),
    userStreak: outcome === 'win' ? current.userStreak + 1 : outcome === 'loss' ? 0 : current.userStreak,
    kitsuStreak: outcome === 'loss' ? current.kitsuStreak + 1 : outcome === 'win' ? 0 : current.kitsuStreak,
    byGame: {
      ...current.byGame,
      [gameId]: updatedGame,
    },
    recentHistory: [entry, ...current.recentHistory].slice(0, 20),
    // Playing a round puts random invitations on calm cooldown
    invitationCooldownUntil: Math.max(
      current.invitationCooldownUntil,
      Date.now() + 4 * 60 * 1000
    ),
    rejectionsInRow: outcome === 'win' || outcome === 'loss' ? 0 : current.rejectionsInRow,
  };

  saveGameMemory(nextStore);
  const reaction = buildMemoryCommentForOutcome(nextStore, gameId, outcome);
  return { nextStore, reaction };
}

export function getGreetingWithGameMemory(store: GameMemoryStore): string {
  if (store.totalPlayed === 0) {
    return 'চলো আজকে প্রথমবার একসাথে মিনি গেম খেলি! পাথর-কাগজ-কাঁচি, ধাঁধা বা Tic-Tac-Toe—কোনটা খেলবে?';
  }
  if (store.kitsuStreak >= 2) {
    return `মনে আছে? আমি কিন্তু পরপর ${store.kitsuStreak}টা ম্যাচে জিতে আছি! আজকে আমাকে হারাতে পারবে? হিহি!`;
  }
  if (store.userStreak >= 2) {
    return `তুমি তো দারুণ ফর্মে আছো—আগেই পরপর ${store.userStreak} বার জিতেছ! আজ আবার পরীক্ষা হয়ে যাক!`;
  }
  return `এ পর্যন্ত আমরা ${store.totalPlayed}টা গেম খেলেছি আর তোমার স্কোর ${store.totalScore}! চলো নতুন রাউন্ড শুরু করি!`;
}
