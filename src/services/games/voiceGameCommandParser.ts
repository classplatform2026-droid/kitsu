import type { MiniGameId, RpsMove } from './gameTypes';

export type ParsedGameVoiceCommand =
  | { type: 'accept_invite' }
  | { type: 'reject_invite' }
  | { type: 'select_game'; gameId: MiniGameId }
  | { type: 'rps_move'; move: RpsMove }
  | { type: 'choose_symbol'; symbol: 'X' | 'O' }
  | { type: 'ttt_move'; index: number }
  | { type: 'puzzle_hint' }
  | { type: 'puzzle_next' }
  | { type: 'puzzle_option'; index: number }
  | { type: 'story_choice'; index: number }
  | { type: 'play_again' }
  | { type: 'raw_answer'; text: string };

const BENGALI_NUMBERS: Array<{ patterns: RegExp[]; num: number }> = [
  { patterns: [/\b1\b/, /১/, /এক/, /\bone\b/, /\bfirst\b/, /প্রথম/, /^ক$/], num: 1 },
  { patterns: [/\b2\b/, /২/, /দুই/, /\btwo\b/, /\bsecond\b/, /দ্বিতীয়/, /^খ$/], num: 2 },
  { patterns: [/\b3\b/, /৩/, /তিন/, /\bthree\b/, /\bthird\b/, /তৃতীয়/, /^গ$/], num: 3 },
  { patterns: [/\b4\b/, /৪/, /চার/, /\bfour\b/, /\bfourth\b/, /চতুর্থ/, /^ঘ$/], num: 4 },
  { patterns: [/\b5\b/, /৫/, /পাঁচ/, /পাচ/, /\bfive\b/], num: 5 },
  { patterns: [/\b6\b/, /৬/, /ছয়/, /ছয়/, /\bsix\b/], num: 6 },
  { patterns: [/\b7\b/, /৭/, /সাত/, /\bseven\b/], num: 7 },
  { patterns: [/\b8\b/, /৮/, /আট/, /\beight\b/], num: 8 },
  { patterns: [/\b9\b/, /৯/, /নয়/, /নয়/, /\bnine\b/], num: 9 },
];

export function extractBengaliOrDigitNumber(text: string): number | null {
  const cleaned = text.trim().toLowerCase();
  for (const item of BENGALI_NUMBERS) {
    if (item.patterns.some((rx) => rx.test(cleaned))) {
      return item.num;
    }
  }
  return null;
}

export function parseVoiceGameCommand(
  transcript: string,
  context: {
    hasPendingInvite?: boolean;
    activeGame?: MiniGameId | null;
  } = {}
): ParsedGameVoiceCommand | null {
  const raw = transcript.trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  // 1. Pending random game invitation responses
  if (context.hasPendingInvite) {
    if (/(না|এখন না|পরে|থাক|ব্যস্ত|\bno\b|\blater\b|\bnot now\b|\bcancel\b)/i.test(lower)) {
      return { type: 'reject_invite' };
    }
    if (/(হ্যাঁ|হ্যা|চলো|খেলি|খেলব|আচ্ছা|শুরু করো|\byes\b|\bok\b|\bplay\b|\bsure\b|\blet'?s\b)/i.test(lower)) {
      return { type: 'accept_invite' };
    }
  }

  // 2. Rock Paper Scissors commands
  if (/(পাথর|পাথড়|\brock\b|\bstone\b|pathor|pather)/i.test(lower)) {
    return { type: 'rps_move', move: 'rock' };
  }
  if (/(কাগজ|\bpaper\b|kagoj|kagoz)/i.test(lower)) {
    return { type: 'rps_move', move: 'paper' };
  }
  if (/(কাঁচি|কাচি|কেঁচি|কেচি|\bscissors?\b|kachi|kechi)/i.test(lower)) {
    return { type: 'rps_move', move: 'scissors' };
  }

  // 3. Tic-Tac-Toe X / O symbol selection (e.g., "আমি X নেব")
  if (/(আমি\s*x|x\s*নেব|এক্স\s*নেব|এক্স\s*দাও|\btake\s*x\b|\bchoose\s*x\b|\bplay\s*as\s*x\b)/i.test(lower)) {
    return { type: 'choose_symbol', symbol: 'X' };
  }
  if (/(আমি\s*o|o\s*নেব|ও\s*নেব|জিরো\s*নেব|\btake\s*o\b|\bchoose\s*o\b|\bplay\s*as\s*o\b)/i.test(lower)) {
    return { type: 'choose_symbol', symbol: 'O' };
  }

  // 4. Puzzle hint / next
  if (/(hint|হিন্ট|ইশারা|সাহায্য|ক্লু|\bclue\b|\bhelp\b)/i.test(lower)) {
    return { type: 'puzzle_hint' };
  }
  if (/(পরের\s*ধাঁধা|আরেকটা\s*ধাঁধা|নতুন\s*ধাঁধা|\bnext\s*puzzle\b|\bskip\b)/i.test(lower)) {
    return { type: 'puzzle_next' };
  }

  // 5. Switch games by voice
  if (/(পাথর\s*কাগজ|rock\s*paper)/i.test(lower)) {
    return { type: 'select_game', gameId: 'rps' };
  }
  if (/(ধাঁধা|পাজল|\bpuzzle\b)/i.test(lower)) {
    return { type: 'select_game', gameId: 'puzzle' };
  }
  if (/(কাটাকুটি|টিক\s*ট্যাক|tic\s*tac)/i.test(lower)) {
    return { type: 'select_game', gameId: 'tictactoe' };
  }
  if (/(গল্প|অ্যাডভেঞ্চার|টেক্সট\s*আরপিজি|\brpg\b|\bstory\b|\badventure\b)/i.test(lower)) {
    return { type: 'select_game', gameId: 'story_rpg' };
  }

  // 6. Rematch / play again
  if (/(আবার\s*খেলি|নতুন\s*রাউন্ড|নতুন\s*গেম|\bplay\s*again\b|\brematch\b|\brestart\b)/i.test(lower)) {
    return { type: 'play_again' };
  }

  // 7. Tic-Tac-Toe named cell positions or numbers 1-9
  if (context.activeGame === 'tictactoe') {
    if (/(উপরে\s*বাম|top\s*left)/i.test(lower)) return { type: 'ttt_move', index: 0 };
    if (/(উপরে\s*মাঝ|উপরে\s*মধ্য|top\s*center|top\s*middle)/i.test(lower)) return { type: 'ttt_move', index: 1 };
    if (/(উপরে\s*ডান|top\s*right)/i.test(lower)) return { type: 'ttt_move', index: 2 };
    if (/(মাঝে\s*বাম|বাম\s*মাঝ|middle\s*left)/i.test(lower)) return { type: 'ttt_move', index: 3 };
    if (/(মাঝখান|মাঝে|সেন্টার|\bcenter\b|\bmiddle\b)/i.test(lower)) return { type: 'ttt_move', index: 4 };
    if (/(মাঝে\s*ডান|ডান\s*মাঝ|middle\s*right)/i.test(lower)) return { type: 'ttt_move', index: 5 };
    if (/(নিচে\s*বাম|bottom\s*left)/i.test(lower)) return { type: 'ttt_move', index: 6 };
    if (/(নিচে\s*মাঝ|bottom\s*center|bottom\s*middle)/i.test(lower)) return { type: 'ttt_move', index: 7 };
    if (/(নিচে\s*ডান|bottom\s*right)/i.test(lower)) return { type: 'ttt_move', index: 8 };

    const cellNum = extractBengaliOrDigitNumber(lower);
    if (cellNum !== null && cellNum >= 1 && cellNum <= 9) {
      return { type: 'ttt_move', index: cellNum - 1 };
    }
  }

  // 8. Puzzle option number (1-4) or spoken raw answer
  if (context.activeGame === 'puzzle') {
    const optNum = extractBengaliOrDigitNumber(lower);
    if (optNum !== null && optNum >= 1 && optNum <= 4 && raw.length <= 24) {
      return { type: 'puzzle_option', index: optNum - 1 };
    }
    return { type: 'raw_answer', text: raw };
  }

  // 9. Story RPG choice number (1-3) or free-form custom player action
  if (context.activeGame === 'story_rpg') {
    const choiceNum = extractBengaliOrDigitNumber(lower);
    if (choiceNum !== null && choiceNum >= 1 && choiceNum <= 3 && raw.length <= 22) {
      return { type: 'story_choice', index: choiceNum - 1 };
    }
    return { type: 'raw_answer', text: raw };
  }

  return null;
}
