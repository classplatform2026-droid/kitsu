import type { KitsuEmotion } from '../../types/kitsu';

export type MiniGameId = 'rps' | 'puzzle' | 'tictactoe' | 'story_rpg';
export type GameOutcome = 'win' | 'loss' | 'draw';
export type GameDifficulty = 'easy' | 'medium' | 'hard';
export type RpsMove = 'rock' | 'paper' | 'scissors';
export type TttCell = 'X' | 'O' | null;

export type StoryGenreId = 'mystery' | 'fantasy' | 'scifi' | 'slice_of_life';

export interface StoryRpgStats {
  hp: number;
  maxHp: number;
  energy: number;
  gold: number;
  items: string[];
}

export interface StoryRpgChoice {
  id: string;
  label: string;
  hint?: string;
}

export interface StoryRpgStepOutcome {
  nodeId: string;
  sceneTitle: string;
  narrative: string;
  kitsuAside: string;
  emotion: KitsuEmotion;
  hpDelta: number;
  energyDelta: number;
  goldDelta: number;
  gainedItem?: string | null;
  usedItem?: string | null;
  status: 'ongoing' | 'victory' | 'defeat';
  choices: StoryRpgChoice[];
  usedAi?: boolean;
}

export interface StoryRpgHistoryEntry {
  id: string;
  chapter: number;
  userAction?: string;
  sceneTitle: string;
  narrative: string;
  kitsuAside: string;
  deltaSummary?: string;
}

export interface StoryRpgSession {
  id: string;
  genre: StoryGenreId;
  title: string;
  chapter: number;
  maxChapters: number;
  stats: StoryRpgStats;
  currentStep: StoryRpgStepOutcome;
  history: StoryRpgHistoryEntry[];
  mode: 'ai' | 'offline';
  customPremise?: string;
}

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
