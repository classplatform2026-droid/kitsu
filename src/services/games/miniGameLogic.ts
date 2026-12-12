import type {
  GameDifficulty,
  GameOutcome,
  MiniGameId,
  RpsMove,
  TttCell,
} from './gameTypes';

/* -------------------------------------------------------------------------- */
/* 1. Rock Paper Scissors                                                     */
/* -------------------------------------------------------------------------- */

export const RPS_LABELS_BN: Record<RpsMove, string> = {
  rock: 'পাথর (Rock)',
  paper: 'কাগজ (Paper)',
  scissors: 'কাঁচি (Scissors)',
};

export function pickKitsuRpsMove(recentUserMoves: RpsMove[]): RpsMove {
  const moves: RpsMove[] = ['rock', 'paper', 'scissors'];
  // Playful counter if user spams exact same move 3 times in a row (40% chance)
  if (
    recentUserMoves.length >= 3 &&
    recentUserMoves[0] === recentUserMoves[1] &&
    recentUserMoves[1] === recentUserMoves[2] &&
    Math.random() < 0.4
  ) {
    const repeated = recentUserMoves[0];
    if (repeated === 'rock') return 'paper';
    if (repeated === 'paper') return 'scissors';
    return 'rock';
  }
  return moves[Math.floor(Math.random() * moves.length)];
}

export function evaluateRps(
  userMove: RpsMove,
  kitsuMove: RpsMove
): { outcome: GameOutcome; scoreDelta: number; summaryBn: string } {
  if (userMove === kitsuMove) {
    return {
      outcome: 'draw',
      scoreDelta: 4,
      summaryBn: `তুমি দিয়েছ ${RPS_LABELS_BN[userMove]} আর আমিও ${RPS_LABELS_BN[kitsuMove]}! একদম ড্র!`,
    };
  }
  const userWins =
    (userMove === 'rock' && kitsuMove === 'scissors') ||
    (userMove === 'paper' && kitsuMove === 'rock') ||
    (userMove === 'scissors' && kitsuMove === 'paper');

  if (userWins) {
    return {
      outcome: 'win',
      scoreDelta: 15,
      summaryBn: `তোমার ${RPS_LABELS_BN[userMove]} আমার ${RPS_LABELS_BN[kitsuMove]}-কে হারিয়ে দিয়েছে!`,
    };
  }
  return {
    outcome: 'loss',
    scoreDelta: 0,
    summaryBn: `আমার ${RPS_LABELS_BN[kitsuMove]} তোমার ${RPS_LABELS_BN[userMove]}-কে ধরে ফেলেছে!`,
  };
}

/* -------------------------------------------------------------------------- */
/* 2. Mini Puzzles (Multiple puzzles, difficulty levels, hints & scoring)     */
/* -------------------------------------------------------------------------- */

export interface MiniPuzzleItem {
  id: string;
  difficulty: GameDifficulty;
  categoryBn: string;
  questionBn: string;
  options: string[];
  correctIndex: number;
  acceptedAliases: string[];
  hints: [string, string];
  explanationBn: string;
  basePoints: number;
}

export const PUZZLE_BANK: MiniPuzzleItem[] = [
  // EASY
  {
    id: 'ez-1',
    difficulty: 'easy',
    categoryBn: 'সংখ্যার ধারা',
    questionBn: 'ধারাটি সম্পূর্ণ করো: ২, ৪, ৬, ৮, ?',
    options: ['৯', '১০', '১২', '১৪'],
    correctIndex: 1,
    acceptedAliases: ['10', '১০', 'দশ', 'dos'],
    hints: [
      'প্রতিটি সংখ্যার সাথে একটি নির্দিষ্ট সংখ্যা যোগ হচ্ছে।',
      'প্রতি ধাপে +২ করে বাড়ছে—তাহলে ৮ + ২ কত হবে?',
    ],
    explanationBn: 'প্রতিটি সংখ্যা ২ করে বাড়ছে, তাই ৮ + ২ = ১০!',
    basePoints: 15,
  },
  {
    id: 'ez-2',
    difficulty: 'easy',
    categoryBn: 'বাংলা ধাঁধা',
    questionBn: 'চোখ নেই তবু কাঁদে, ডানা নেই তবু আকাশে ওড়ে। বলো তো আমি কে?',
    options: ['পাখি', 'মেঘ', 'ঘুড়ি', 'নদী'],
    correctIndex: 1,
    acceptedAliases: ['মেঘ', 'cloud', 'megh'],
    hints: [
      'আকাশে ভেসে থাকে, আর বৃষ্টি হয়ে ঝরে পড়ে।',
      'বর্ষাকালে আকাশ ভরে কালো বা সাদা রঙের হয়ে থাকে—উত্তর ২ অক্ষরের!',
    ],
    explanationBn: 'মেঘ আকাশে ওড়ে আর বৃষ্টি হয়ে কাঁদে!',
    basePoints: 15,
  },
  {
    id: 'ez-3',
    difficulty: 'easy',
    categoryBn: 'বুদ্ধির খেলা',
    questionBn: 'এক ঝুড়িতে ৫টি আম ছিল। তুমি ৩টি নিয়ে নিলে। এখন তোমার কাছে কয়টি আম আছে?',
    options: ['২টি', '৩টি', '৫টি', '৮টি'],
    correctIndex: 1,
    acceptedAliases: ['3', '৩', 'তিন', 'তিনটি', '৩টি', 'tin'],
    hints: [
      'প্রশ্নটা ভালো করে পড়ো—ঝুড়িতে কয়টি আছে সেটা জিজ্ঞেস করিনি!',
      'তুমি যে কয়টি নিয়েছ, তোমার হাতে ঠিক সেই কয়টিই আছে।',
    ],
    explanationBn: 'তুমি ৩টি আম নিয়েছ, তাই তোমার কাছে ৩টি আমই আছে!',
    basePoints: 15,
  },
  {
    id: 'ez-4',
    difficulty: 'easy',
    categoryBn: 'শব্দ ধাঁধা',
    questionBn: 'এমন কোন জিনিস যত ব্যবহার করবে ততই ছোট হতে থাকে?',
    options: ['বই', 'মোমবাতি / পেন্সিল', 'আয়না', 'ঘড়ি'],
    correctIndex: 1,
    acceptedAliases: ['মোমবাতি', 'পেন্সিল', 'pencil', 'candle', 'mombati'],
    hints: [
      'আলো দেয় অথবা লেখালেখির কাজে লাগে।',
      'পড়াশোনা বা লোডশেডিংয়ে এটা ব্যবহার হয় আর ক্ষয় হয়ে ছোট হয়!',
    ],
    explanationBn: 'মোমবাতি বা পেন্সিল ব্যবহারের সাথে সাথে ছোট হয়ে যায়!',
    basePoints: 15,
  },
  {
    id: 'ez-5',
    difficulty: 'easy',
    categoryBn: 'শেয়ালের গণনা',
    questionBn: 'একটি রুমে ৪ কোনায় ৪টি বিড়াল বসে আছে, প্রত্যেক বিড়ালের সামনে ৩টি করে বিড়াল। মোট কয়টি বিড়াল?',
    options: ['১২টি', '১৬টি', '৪টি', '৭টি'],
    correctIndex: 2,
    acceptedAliases: ['4', '৪', 'চার', 'চারটি', '৪টি'],
    hints: [
      'রুমের চার কোনায় বিড়ালগুলো একে অপরের দিকে তাকিয়ে আছে!',
      'নতুন কোনো বিড়াল নেই, ওই কোনাগুলোর বিড়ালই একে অপরের সামনে!',
    ],
    explanationBn: 'রুমের ৪ কোনায় ৪টি বিড়াল থাকলে প্রত্যেকের সামনেই বাকি ৩টি বিড়াল থাকে!',
    basePoints: 15,
  },

  // MEDIUM
  {
    id: 'md-1',
    difficulty: 'medium',
    categoryBn: 'সংখ্যার প্যাটার্ন',
    questionBn: 'শূন্যস্থানে কী বসবে? ৩, ৬, ১২, ২৪, ?',
    options: ['৩৬', '৪২', '৪৮', '৩০'],
    correctIndex: 2,
    acceptedAliases: ['48', '৪৮', 'আটচল্লিশ'],
    hints: [
      'এখানে যোগ নয়, গুণ হচ্ছে প্রতি ধাপে!',
      'প্রতিটি সংখ্যা তার আগের সংখ্যার ঠিক দ্বিগুণ (×২)।',
    ],
    explanationBn: 'প্রতিটি সংখ্যা দ্বিগুণ হচ্ছে, তাই ২৪ × ২ = ৪৮!',
    basePoints: 25,
  },
  {
    id: 'md-2',
    difficulty: 'medium',
    categoryBn: 'বাংলা ধাঁধা',
    questionBn: 'জলে জন্ম, স্থলে বাস; রোদে গেলে শেষ নিঃশ্বাস। কী জিনিস?',
    options: ['বরফ', 'লবণ', 'মাছ', 'কাগজ'],
    correctIndex: 1,
    acceptedAliases: ['লবণ', 'নুন', 'salt', 'lobon'],
    hints: [
      'রান্নাঘরে প্রতিদিনই এই সাদা জিনিসটা লাগে!',
      'সমুদ্রের পানি থেকে তৈরি হয় এবং রোদে শুকিয়ে আলাদা করা হয়।',
    ],
    explanationBn: 'লবণ সমুদ্রের জলে জন্ম নেয়, কিন্তু রোদে শুকিয়ে নিলে শুকনো স্ফটিক হয়ে যায় (বা জলে ফিরে গলে যায়)!',
    basePoints: 25,
  },
  {
    id: 'md-3',
    difficulty: 'medium',
    categoryBn: 'লজিক পাজল',
    questionBn: 'যদি CAT = ২৪ এবং DOG = ২৬ হয়, তবে FOX = কত? (সহজ নয়, কিন্তু ফিক্সড নিয়ম!)',
    options: ['৪৫', '৪২', '৩৯', '৩৬'],
    correctIndex: 0,
    acceptedAliases: ['45', '৪৫'],
    hints: [
      'ইংরেজি বর্ণমালায় প্রতিটি অক্ষরের অবস্থান (A=1, B=2...) যোগ করে দেখো!',
      'F=6, O=15, X=24 — এই তিনটা যোগ করলে কত হয়?',
    ],
    explanationBn: 'F(6) + O(15) + X(24) = ৪৫!',
    basePoints: 25,
  },
  {
    id: 'md-4',
    difficulty: 'medium',
    categoryBn: 'ক্যালেন্ডার বুদ্ধি',
    questionBn: 'আজ শুক্রবার হলে, ঠিক ৮ দিন পর কী বার হবে?',
    options: ['শুক্রবার', 'শনিবার', 'রবিবার', 'বৃহস্পতিবার'],
    correctIndex: 1,
    acceptedAliases: ['শনিবার', 'saturday', 'shonibar'],
    hints: [
      '৭ দিন পর ঠিক একই বার ফিরে আসে।',
      '৭ দিন পর শুক্রবার, তাহলে আরও ১ দিন যোগ করলে কী বার?',
    ],
    explanationBn: '৭ দিন পর শুক্রবার, তাই ৮ দিন পর শনিবার হবে!',
    basePoints: 25,
  },
  {
    id: 'md-5',
    difficulty: 'medium',
    categoryBn: 'বাংলা ধাঁধা',
    questionBn: 'মুখ আছে কথা বলে না, পাতা আছে গাছ না। বলো তো কী?',
    options: ['চামচ', 'বই', 'আয়না', 'নদী'],
    correctIndex: 1,
    acceptedAliases: ['বই', 'book', 'boi'],
    hints: [
      'কিৎসুর খুব প্রিয় জিনিস—জ্ঞান ও গল্পে ভরা থাকে!',
      'এর অনেকগুলো কাগজের পাতা থাকে।',
    ],
    explanationBn: 'বই-এর মলাট/মুখ আর পাতা থাকে, কিন্তু কথা বলে না!',
    basePoints: 25,
  },

  // HARD
  {
    id: 'hd-1',
    difficulty: 'hard',
    categoryBn: 'ফিবোনাচ্চি ধারা',
    questionBn: 'ধারার পরের সংখ্যা কী? ১, ১, ২, ৩, ৫, ৮, ১৩, ?',
    options: ['১৯', '২০', '২১', '২২'],
    correctIndex: 2,
    acceptedAliases: ['21', '২১', 'একুশ'],
    hints: [
      'আগের দুটি সংখ্যা যোগ করে পরের সংখ্যা তৈরি হচ্ছে।',
      '৮ + ১৩ যোগ করলে কত পাওয়া যায়?',
    ],
    explanationBn: 'এটি ফিবোনাচ্চি ধারা: ৮ + ১৩ = ২১!',
    basePoints: 40,
  },
  {
    id: 'hd-2',
    difficulty: 'hard',
    categoryBn: 'লজিক চ্যালেঞ্জ',
    questionBn: 'একজন মানুষ কোনো ছাতা বা রেইনকোট ছাড়া প্রবল বৃষ্টির মধ্যে হাঁটছিল, তবু তার মাথার একটি চুলও ভেজেনি। কীভাবে সম্ভব?',
    options: [
      'সে খুব জোরে দৌড়াচ্ছিল',
      'মানুষটির মাথায় চুলই ছিল না (টাক)',
      'বৃষ্টি থেমে গিয়েছিল',
      'সে ঘরের ভেতর ছিল',
    ],
    correctIndex: 1,
    acceptedAliases: ['টাক', 'চুল ছিল না', 'bald', 'no hair'],
    hints: [
      'মানুষটির মাথার দিকে একটু আলাদা করে ভাবো!',
      'যদি চুল ভেজার কথাই না ওঠে... কেন ভিজবে না?',
    ],
    explanationBn: 'মানুষটি টাক ছিল—মাথায় চুলই না থাকলে চুল ভিজবে কী করে!',
    basePoints: 40,
  },
  {
    id: 'hd-3',
    difficulty: 'hard',
    categoryBn: 'গণিত ধাঁধা',
    questionBn: '২টি হাঁস ২টি হাঁসের সামনে, ২টি হাঁস ২টি হাঁসের পেছনে আর ২টি হাঁস মাঝখানে। সর্বনিম্ন মোট কয়টি হাঁস আছে?',
    options: ['৬টি', '৪টি', '৮টি', '১২টি'],
    correctIndex: 1,
    acceptedAliases: ['4', '৪', 'চার', 'চারটি', '৪টি'],
    hints: [
      'হাঁসগুলো এক লাইনে সারিবদ্ধ হয়ে হাঁটছে!',
      'লাইনে একদম সামনের জোড়া বাদেও মোট কয়টি থাকলে শর্ত মেলে? ৪ থেকে শুরু করে দেখো!',
    ],
    explanationBn: 'এক লাইনে ৪টি হাঁস হাঁটলে সামনের ২টির পেছনে ২টি, পেছনের ২টির সামনে ২টি, আর মাঝে ২টি থাকে!',
    basePoints: 40,
  },
  {
    id: 'hd-4',
    difficulty: 'hard',
    categoryBn: 'বুদ্ধির প্যাটার্ন',
    questionBn: 'এই সংখ্যাগুলোর মধ্যে কোনটি বেমানান? ৯, ১৬, ২৫, ৩৫, ৪৯',
    options: ['৯', '১৬', '৩৫', '৪৯'],
    correctIndex: 2,
    acceptedAliases: ['35', '৩৫'],
    hints: [
      'সংখ্যাগুলোর বর্গমূল (Square Root) বের করে দেখো!',
      '৩², ৪², ৫², ৭² সব পূর্ণবর্গ—কিন্তু একটা সংখ্যা পূর্ণবর্গ নয়!',
    ],
    explanationBn: '৯(৩²), ১৬(৪²), ২৫(৫²) এবং ৪৯(৭²) পূর্ণবর্গ সংখ্যা, কিন্তু ৩৫ পূর্ণবর্গ নয়!',
    basePoints: 40,
  },
];

export function pickRandomPuzzle(
  difficulty: GameDifficulty,
  excludeIds: string[] = []
): MiniPuzzleItem {
  const pool = PUZZLE_BANK.filter((p) => p.difficulty === difficulty);
  const fresh = pool.filter((p) => !excludeIds.includes(p.id));
  const candidates = fresh.length > 0 ? fresh : pool;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

/* -------------------------------------------------------------------------- */
/* 3. Tic-Tac-Toe AI (Easy / Medium / Hard)                                   */
/* -------------------------------------------------------------------------- */

export const TTT_WIN_LINES: [number, number, number][] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export function evaluateTttWinner(board: TttCell[]): {
  winner: 'X' | 'O' | 'draw' | null;
  line: [number, number, number] | null;
} {
  for (const line of TTT_WIN_LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line };
    }
  }
  if (board.every((cell) => cell !== null)) {
    return { winner: 'draw', line: null };
  }
  return { winner: null, line: null };
}

function findImmediateWinningMove(board: TttCell[], symbol: 'X' | 'O'): number | null {
  for (let i = 0; i < 9; i++) {
    if (board[i] !== null) continue;
    const copy = [...board];
    copy[i] = symbol;
    if (evaluateTttWinner(copy).winner === symbol) {
      return i;
    }
  }
  return null;
}

function minimaxTtt(
  board: TttCell[],
  depth: number,
  isMaximizing: boolean,
  aiSymbol: 'X' | 'O',
  humanSymbol: 'X' | 'O'
): number {
  const { winner } = evaluateTttWinner(board);
  if (winner === aiSymbol) return 10 - depth;
  if (winner === humanSymbol) return depth - 10;
  if (winner === 'draw') return 0;

  if (isMaximizing) {
    let best = -Infinity;
    for (let i = 0; i < 9; i++) {
      if (board[i] === null) {
        board[i] = aiSymbol;
        best = Math.max(best, minimaxTtt(board, depth + 1, false, aiSymbol, humanSymbol));
        board[i] = null;
      }
    }
    return best;
  }

  let best = Infinity;
  for (let i = 0; i < 9; i++) {
    if (board[i] === null) {
      board[i] = humanSymbol;
      best = Math.min(best, minimaxTtt(board, depth + 1, true, aiSymbol, humanSymbol));
      board[i] = null;
    }
  }
  return best;
}

export function pickKitsuTttMove(
  board: TttCell[],
  aiSymbol: 'X' | 'O',
  difficulty: GameDifficulty
): number {
  const empty = board
    .map((cell, idx) => (cell === null ? idx : -1))
    .filter((idx) => idx !== -1);
  if (empty.length === 0) return -1;

  const humanSymbol: 'X' | 'O' = aiSymbol === 'X' ? 'O' : 'X';

  // Easy: playful casual play (occasional win, mostly random)
  if (difficulty === 'easy') {
    if (Math.random() < 0.35) {
      const winMove = findImmediateWinningMove(board, aiSymbol);
      if (winMove !== null) return winMove;
    }
    return empty[Math.floor(Math.random() * empty.length)];
  }

  // Medium: takes immediate wins, blocks obvious threats, otherwise prefers center/corners
  if (difficulty === 'medium') {
    const winMove = findImmediateWinningMove(board, aiSymbol);
    if (winMove !== null) return winMove;
    if (Math.random() < 0.8) {
      const blockMove = findImmediateWinningMove(board, humanSymbol);
      if (blockMove !== null) return blockMove;
    }
    if (board[4] === null && Math.random() < 0.65) return 4;
    const corners = [0, 2, 6, 8].filter((i) => board[i] === null);
    if (corners.length > 0 && Math.random() < 0.7) {
      return corners[Math.floor(Math.random() * corners.length)];
    }
    return empty[Math.floor(Math.random() * empty.length)];
  }

  // Hard: optimal minimax with random tie-break among equal best scores
  let bestScore = -Infinity;
  let bestMoves: number[] = [];
  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = aiSymbol;
    const score = minimaxTtt(copy, 0, false, aiSymbol, humanSymbol);
    if (score > bestScore) {
      bestScore = score;
      bestMoves = [idx];
    } else if (score === bestScore) {
      bestMoves.push(idx);
    }
  }
  return bestMoves[Math.floor(Math.random() * bestMoves.length)] ?? empty[0];
}

export const RANDOM_GAME_INVITATIONS: Array<{
  gameId: MiniGameId;
  messages: string[];
}> = [
  {
    gameId: 'rps',
    messages: [
      'এই! চলো একটু Rock Paper Scissors খেলি!',
      'একটু ব্রেক নেবে? পাথর-কাগজ-কাঁচিতে আমার সাথে পারবে নাকি দেখো তো!',
    ],
  },
  {
    gameId: 'puzzle',
    messages: [
      'একটা দারুণ মজার ধাঁধা মনে পড়েছে! চলো Mini Puzzle খেলি!',
      'মাথাটা একটু ফ্রেশ করবে? আমার কাছে ছোট্ট একটা পাজল আছে—খেলবে নাকি?',
    ],
  },
  {
    gameId: 'tictactoe',
    messages: [
      'চলো না এক রাউন্ড Tic-Tac-Toe খেলি! আমি X নাকি O নেব?',
      'কাটাকুটি (Tic-Tac-Toe) খেলবে নাকি? এবার কিন্তু আমিও রেডি!',
    ],
  },
  {
    gameId: 'story_rpg',
    messages: [
      'চলো আমরা দুজন মিলে একটা ইন্টারেক্টিভ রহস্য গল্প আর টেক্সট RPG অ্যাডভেঞ্চার খেলি!',
      'একটা জমজমাট গল্পের অ্যাডভেঞ্চার খেলবে নাকি? তোমার সিদ্ধান্তেই গল্প এগোবে!',
    ],
  },
];
