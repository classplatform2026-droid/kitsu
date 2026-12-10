import type { KitsuEmotion } from '../../types/kitsu';

export type MiniGameId = 'rps' | 'puzzle' | 'tictactoe';
export type GameOutcome = 'win' | 'loss' | 'draw';
export type GameDifficulty = 'easy' | 'medium' | 'hard';
export type RpsMove = 'rock' | 'paper' | 'scissors';
export type TttCell = 'X' | 'O' | null;

export type GameReactionState =
  | 'idle'
  | 'thinking'
  | 'winning'
  | 'losing'
  | 'celebrating'
  | 'teasing'
  | 'invited';

export interface GameStatsPerGame {
  played: number;
  wins: number;
  losses: number;
  draws: number;
  score: number;
  currentWinStreak: number;
  bestScore: number;
  lastOutcome: GameOutcome | null;
  lastPlayedAt: string | null;
}

export interface GameHistoryEntry {
  id: string;
  gameId: MiniGameId;
  outcome: GameOutcome;
  scoreDelta: number;
  detail: string;
  playedAt: string;
}

export interface GameMemoryStore {
  totalPlayed: number;
  totalWins: number;
  totalLosses: number;
  totalDraws: number;
  totalScore: number;
  userStreak: number;
  kitsuStreak: number;
  byGame: Record<MiniGameId, GameStatsPerGame>;
  recentHistory: GameHistoryEntry[];
  invitationCooldownUntil: number;
  lastInvitedAt: number;
  rejectionsInRow: number;
}

export interface GameInvitation {
  id: string;
  gameId: MiniGameId;
  message: string;
  createdAt: number;
}

export interface GameReactionMessage {
  text: string;
  emotion: KitsuEmotion;
  reaction: GameReactionState;
}
