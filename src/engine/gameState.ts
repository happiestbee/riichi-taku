import { DEFAULT_RULES, type RuleSet } from './rules';
import { calculateRyuukyokuDeltas, calculateScore, type ScoreResult } from './scoring';
import { getSeatWindForPlayer, WIND_KANJI, WIND_LABEL, type TileId, type Wind } from './tiles';

export interface PlayerState {
  id: number; // 0..3 (starting seat index: 0=East, 1=South, 2=West, 3=North)
  name: string;
  score: number;
  isRiichi: boolean;
  /** Stats accumulated across the match */
  stats: {
    wins: number;
    tsumoWins: number;
    ronWins: number;
    dealIns: number;
    riichiCount: number;
    highestWin: number;
  };
}

export type RoundWind = 'east' | 'south' | 'west';

export type AbortiveDrawReason =
  | 'four_winds'
  | 'four_riichi'
  | 'nine_terminals'
  | 'four_kans'
  | 'triple_ron';

export const ABORTIVE_DRAW_LABELS: Record<AbortiveDrawReason, string> = {
  four_winds: 'Four Same Winds (Suufon Renda)',
  four_riichi: 'Four Riichi (Suucha Riichi)',
  nine_terminals: 'Nine Terminals/Honors (Kyuushu Kyuuhai)',
  four_kans: 'Four Kans (Suukaikan)',
  triple_ron: 'Triple Ron Abort (Sanchahou)',
};

export interface SingleWinEntry {
  winnerIndex: number;
  han: number;
  fu: number;
  yakumanCount?: number;
  yakuNames: string[];
  doraCount?: number;
}

export interface WinRecordPayload {
  isTsumo: boolean;
  /** Required when !isTsumo */
  loserIndex?: number;
  winners: SingleWinEntry[];
}

export interface RoundEvent {
  id: string;
  timestamp: number;
  roundWind: RoundWind;
  roundNumber: number; // 1..4
  honba: number;
  dealerIndex: number;
  type: 'win' | 'ryuukyoku' | 'abortive_draw' | 'chombo' | 'manual';
  summary: string;
  details: string[];
  deltas: [number, number, number, number];
  scoresAfter: [number, number, number, number];
  riichiPotAwarded: number;
}

export interface GameSnapshot {
  players: PlayerState[];
  roundWind: RoundWind;
  roundNumber: number;
  dealerIndex: number;
  honba: number;
  riichiSticks: number;
  riichiPlacedThisHand: [boolean, boolean, boolean, boolean];
  doraIndicators: TileId[];
  isFinished: boolean;
  finishReason?: string;
}

export interface GameState extends GameSnapshot {
  gameId: string;
  rules: RuleSet;
  history: RoundEvent[];
  undoStack: GameSnapshot[];
}

function clonePlayers(players: readonly PlayerState[]): PlayerState[] {
  return players.map((p) => ({ ...p, stats: { ...p.stats } }));
}

function takeSnapshot(state: GameState): GameSnapshot {
  return {
    players: clonePlayers(state.players),
    roundWind: state.roundWind,
    roundNumber: state.roundNumber,
    dealerIndex: state.dealerIndex,
    honba: state.honba,
    riichiSticks: state.riichiSticks,
    riichiPlacedThisHand: [...state.riichiPlacedThisHand] as [boolean, boolean, boolean, boolean],
    doraIndicators: [...state.doraIndicators],
    isFinished: state.isFinished,
    finishReason: state.finishReason,
  };
}

export function formatRoundLabel(roundWind: RoundWind, roundNumber: number): {
  kanji: string;
  english: string;
} {
  return {
    kanji: `${WIND_KANJI[roundWind]}${roundNumber}局`,
    english: `${WIND_LABEL[roundWind]} ${roundNumber}`,
  };
}

export function isAllLast(state: Pick<GameState, 'roundWind' | 'roundNumber' | 'rules'>): boolean {
  if (state.rules.gameLength === 'tonpuusen') {
    return state.roundWind === 'east' && state.roundNumber === 4;
  }
  return state.roundWind === 'south' && state.roundNumber === 4;
}

export function createNewGame(
  playerNames: [string, string, string, string] = ['East', 'South', 'West', 'North'],
  rules: RuleSet = DEFAULT_RULES
): GameState {
  const players: PlayerState[] = playerNames.map((rawName, idx) => ({
    id: idx,
    name: rawName.trim() || `Player ${idx + 1}`,
    score: rules.startingPoints,
    isRiichi: false,
    stats: {
      wins: 0,
      tsumoWins: 0,
      ronWins: 0,
      dealIns: 0,
      riichiCount: 0,
      highestWin: 0,
    },
  }));

  return {
    gameId: `game_${Date.now()}`,
    rules: { ...rules, uma: [...rules.uma] as [number, number, number, number] },
    players,
    roundWind: 'east',
    roundNumber: 1,
    dealerIndex: 0,
    honba: 0,
    riichiSticks: 0,
    riichiPlacedThisHand: [false, false, false, false],
    doraIndicators: [],
    isFinished: false,
    history: [],
    undoStack: [],
  };
}

export function getPlayerSeatWind(state: Pick<GameState, 'dealerIndex'>, playerIndex: number): Wind {
  return getSeatWindForPlayer(playerIndex, state.dealerIndex);
}

/**
 * Toggles Riichi for a player during the active hand.
 * Placing Riichi deducts 1,000 points and adds 1 stick to the center pot;
 * tapping again cancels it cleanly before the hand resolves.
 */
export function toggleRiichi(state: GameState, playerIndex: number): GameState {
  if (state.isFinished) return state;
  const players = clonePlayers(state.players);
  const player = players[playerIndex];
  const riichiPlaced = [...state.riichiPlacedThisHand] as [boolean, boolean, boolean, boolean];

  let riichiSticks = state.riichiSticks;
  if (player.isRiichi) {
    player.isRiichi = false;
    player.score += 1000;
    player.stats.riichiCount = Math.max(0, player.stats.riichiCount - 1);
    riichiSticks = Math.max(0, riichiSticks - 1);
    riichiPlaced[playerIndex] = false;
  } else {
    player.isRiichi = true;
    player.score -= 1000;
    player.stats.riichiCount += 1;
    riichiSticks += 1;
    riichiPlaced[playerIndex] = true;
  }

  return {
    ...state,
    players,
    riichiSticks,
    riichiPlacedThisHand: riichiPlaced,
  };
}

export function setDoraIndicators(state: GameState, indicators: TileId[]): GameState {
  return {
    ...state,
    doraIndicators: [...indicators],
  };
}

/**
 * Updates a player's display name (used when players nickname themselves in a room or My Seat view).
 */
export function renamePlayer(state: GameState, playerIndex: number, rawName: string): GameState {
  if (playerIndex < 0 || playerIndex >= state.players.length) return state;
  const trimmed = rawName.trim().slice(0, 18);
  if (!trimmed || state.players[playerIndex].name === trimmed) return state;
  const players = clonePlayers(state.players);
  players[playerIndex].name = trimmed;
  return {
    ...state,
    players,
  };
}

function advanceDealer(
  roundWind: RoundWind,
  roundNumber: number,
  dealerIndex: number,
  rules: RuleSet
): { roundWind: RoundWind; roundNumber: number; dealerIndex: number; gameEnded: boolean; reason?: string } {
  const nextDealer = (dealerIndex + 1) % 4;
  if (roundNumber < 4) {
    return {
      roundWind,
      roundNumber: roundNumber + 1,
      dealerIndex: nextDealer,
      gameEnded: false,
    };
  }

  // Completed round 4 of current wind
  if (rules.gameLength === 'tonpuusen' && roundWind === 'east') {
    return {
      roundWind,
      roundNumber,
      dealerIndex,
      gameEnded: true,
      reason: 'Completed East 4 (Tonpuusen)',
    };
  }

  if (roundWind === 'east') {
    return {
      roundWind: 'south',
      roundNumber: 1,
      dealerIndex: nextDealer,
      gameEnded: false,
    };
  }

  // Completed South 4 (or West 4)
  return {
    roundWind,
    roundNumber,
    dealerIndex,
    gameEnded: true,
    reason: 'Completed South 4 (Hanchan)',
  };
}

function isDealerFirstAndAboveReturn(
  players: readonly PlayerState[],
  dealerIndex: number,
  returnPoints: number
): boolean {
  const dealerScore = players[dealerIndex].score;
  if (dealerScore < returnPoints) return false;
  return players.every((p, idx) => {
    if (idx === dealerIndex) return true;
    if (p.score > dealerScore) return false;
    if (p.score === dealerScore && idx < dealerIndex) return false;
    return true;
  });
}

function checkTobi(players: readonly PlayerState[], rules: RuleSet): string | undefined {
  if (!rules.tobi) return undefined;
  const busted = players.find((p) => p.score < 0);
  if (busted) {
    return `${busted.name} dropped below 0 (Tobi)`;
  }
  return undefined;
}

export interface WinPreview {
  deltas: [number, number, number, number];
  results: { winnerIndex: number; score: ScoreResult }[];
  dealerRetains: boolean;
  nextHonba: number;
  riichiWinnerIndex: number;
}

/**
 * Pure preview of a win event (used both by the UI preview and by `recordWin`).
 */
export function previewWin(state: GameState, payload: WinRecordPayload): WinPreview {
  const deltas: [number, number, number, number] = [0, 0, 0, 0];
  const results: { winnerIndex: number; score: ScoreResult }[] = [];

  if (payload.winners.length === 0) {
    return {
      deltas,
      results,
      dealerRetains: false,
      nextHonba: state.honba,
      riichiWinnerIndex: state.dealerIndex,
    };
  }

  if (payload.isTsumo) {
    const win = payload.winners[0];
    const isDealer = win.winnerIndex === state.dealerIndex;
    const score = calculateScore({
      han: win.han,
      fu: win.fu,
      yakumanCount: win.yakumanCount ?? 0,
      isDealer,
      isTsumo: true,
      honba: state.honba,
      riichiSticks: state.riichiSticks,
      rules: state.rules,
    });
    results.push({ winnerIndex: win.winnerIndex, score });

    for (let i = 0; i < 4; i++) {
      if (i === win.winnerIndex) {
        deltas[i] += score.totalWinPoints;
      } else if (isDealer) {
        deltas[i] -= score.tsumoNonDealerPay;
      } else {
        deltas[i] -= i === state.dealerIndex ? score.tsumoDealerPay : score.tsumoNonDealerPay;
      }
    }

    return {
      deltas,
      results,
      dealerRetains: isDealer,
      nextHonba: isDealer ? state.honba + 1 : 0,
      riichiWinnerIndex: win.winnerIndex,
    };
  }

  // Ron (supports single, double, triple ron)
  const loserIdx = payload.loserIndex ?? 0;
  // Sort winners counter-clockwise starting after loser (closest gets Riichi sticks & Honba)
  const sortedWinners = [...payload.winners].sort((a, b) => {
    const distA = (a.winnerIndex - loserIdx + 4) % 4;
    const distB = (b.winnerIndex - loserIdx + 4) % 4;
    return distA - distB;
  });

  const closestWinnerIndex = sortedWinners[0].winnerIndex;

  sortedWinners.forEach((win, idx) => {
    const isDealer = win.winnerIndex === state.dealerIndex;
    const getsBonuses = idx === 0;
    const score = calculateScore({
      han: win.han,
      fu: win.fu,
      yakumanCount: win.yakumanCount ?? 0,
      isDealer,
      isTsumo: false,
      honba: getsBonuses ? state.honba : 0,
      riichiSticks: getsBonuses ? state.riichiSticks : 0,
      rules: state.rules,
    });
    results.push({ winnerIndex: win.winnerIndex, score });
    deltas[win.winnerIndex] += score.totalWinPoints;
    deltas[loserIdx] -= score.ronPayTotal;
  });

  const dealerRetains = sortedWinners.some((w) => w.winnerIndex === state.dealerIndex);

  return {
    deltas,
    results,
    dealerRetains,
    nextHonba: dealerRetains ? state.honba + 1 : 0,
    riichiWinnerIndex: closestWinnerIndex,
  };
}

export function recordWin(state: GameState, payload: WinRecordPayload): GameState {
  if (state.isFinished || payload.winners.length === 0) return state;

  const snapshot = takeSnapshot(state);
  const preview = previewWin(state, payload);
  const players = clonePlayers(state.players);

  for (let i = 0; i < 4; i++) {
    players[i].score += preview.deltas[i];
    players[i].isRiichi = false;
  }

  // Update stats
  if (!payload.isTsumo && payload.loserIndex !== undefined) {
    players[payload.loserIndex].stats.dealIns += 1;
  }
  for (const res of preview.results) {
    const p = players[res.winnerIndex];
    p.stats.wins += 1;
    if (payload.isTsumo) p.stats.tsumoWins += 1;
    else p.stats.ronWins += 1;
    if (res.score.handValue > p.stats.highestWin) {
      p.stats.highestWin = res.score.handValue;
    }
  }

  // Build readable history summary
  const winnerSummaries = preview.results.map(({ winnerIndex, score }) => {
    const winInput = payload.winners.find((w) => w.winnerIndex === winnerIndex)!;
    const tier = score.limitLabel ? `${score.limitLabel}` : `${score.han} Han ${score.fu} Fu`;
    const yakuStr = winInput.yakuNames.length > 0 ? ` (${winInput.yakuNames.join(', ')})` : '';
    return `${players[winnerIndex].name}: ${tier} — ${score.paymentSummary}${yakuStr}`;
  });

  const headline = payload.isTsumo
    ? `${players[preview.results[0].winnerIndex].name} Tsumo (${preview.results[0].score.limitLabel || `${preview.results[0].score.han}h ${preview.results[0].score.fu}f`})`
    : preview.results.length > 1
      ? `${preview.results.length}× Ron off ${players[payload.loserIndex ?? 0].name}`
      : `${players[preview.results[0].winnerIndex].name} Ron off ${players[payload.loserIndex ?? 0].name}`;

  const event: RoundEvent = {
    id: `evt_${Date.now()}_${state.history.length}`,
    timestamp: Date.now(),
    roundWind: state.roundWind,
    roundNumber: state.roundNumber,
    honba: state.honba,
    dealerIndex: state.dealerIndex,
    type: 'win',
    summary: headline,
    details: winnerSummaries,
    deltas: preview.deltas,
    scoresAfter: players.map((p) => p.score) as [number, number, number, number],
    riichiPotAwarded: state.riichiSticks * 1000,
  };

  // Determine next round state & game completion
  let roundWind = state.roundWind;
  let roundNumber = state.roundNumber;
  let dealerIndex = state.dealerIndex;
  let honba = preview.nextHonba;
  let isFinished = false;
  let finishReason: string | undefined;

  const tobiReason = checkTobi(players, state.rules);
  if (tobiReason) {
    isFinished = true;
    finishReason = tobiReason;
  } else if (preview.dealerRetains) {
    // Check Agari-yame in All Last
    if (
      state.rules.agariYame &&
      isAllLast(state) &&
      isDealerFirstAndAboveReturn(players, dealerIndex, state.rules.returnPoints)
    ) {
      isFinished = true;
      finishReason = `${players[dealerIndex].name} finished in 1st (Agari-yame)`;
    }
  } else {
    const next = advanceDealer(roundWind, roundNumber, dealerIndex, state.rules);
    roundWind = next.roundWind;
    roundNumber = next.roundNumber;
    dealerIndex = next.dealerIndex;
    isFinished = next.gameEnded;
    finishReason = next.reason;
  }

  return {
    ...state,
    players,
    roundWind,
    roundNumber,
    dealerIndex,
    honba,
    riichiSticks: 0,
    riichiPlacedThisHand: [false, false, false, false],
    doraIndicators: [],
    isFinished,
    finishReason,
    history: [...state.history, event],
    undoStack: [...state.undoStack, snapshot],
  };
}

export function recordExhaustiveDraw(
  state: GameState,
  tenpaiFlags: [boolean, boolean, boolean, boolean]
): GameState {
  if (state.isFinished) return state;

  const snapshot = takeSnapshot(state);
  const deltas = calculateRyuukyokuDeltas(tenpaiFlags);
  const players = clonePlayers(state.players);

  for (let i = 0; i < 4; i++) {
    players[i].score += deltas[i];
    players[i].isRiichi = false;
  }

  const tenpaiNames = players.filter((_, i) => tenpaiFlags[i]).map((p) => p.name);
  const dealerTenpai = tenpaiFlags[state.dealerIndex];

  const event: RoundEvent = {
    id: `evt_${Date.now()}_${state.history.length}`,
    timestamp: Date.now(),
    roundWind: state.roundWind,
    roundNumber: state.roundNumber,
    honba: state.honba,
    dealerIndex: state.dealerIndex,
    type: 'ryuukyoku',
    summary:
      tenpaiNames.length === 0
        ? 'Exhaustive Draw (All Noten)'
        : tenpaiNames.length === 4
          ? 'Exhaustive Draw (All Tenpai)'
          : `Exhaustive Draw — Tenpai: ${tenpaiNames.join(', ')}`,
    details: [
      dealerTenpai
        ? `${players[state.dealerIndex].name} stays Dealer (Tenpai) • Honba +1`
        : `Dealership passes (Dealer Noten) • Honba +1`,
    ],
    deltas,
    scoresAfter: players.map((p) => p.score) as [number, number, number, number],
    riichiPotAwarded: 0,
  };

  let roundWind = state.roundWind;
  let roundNumber = state.roundNumber;
  let dealerIndex = state.dealerIndex;
  const honba = state.honba + 1;
  let isFinished = false;
  let finishReason: string | undefined;

  const tobiReason = checkTobi(players, state.rules);
  if (tobiReason) {
    isFinished = true;
    finishReason = tobiReason;
  } else if (dealerTenpai) {
    if (
      state.rules.agariYame &&
      isAllLast(state) &&
      isDealerFirstAndAboveReturn(players, dealerIndex, state.rules.returnPoints)
    ) {
      isFinished = true;
      finishReason = `${players[dealerIndex].name} Tenpai in 1st (Tenpai-yame)`;
    }
  } else {
    const next = advanceDealer(roundWind, roundNumber, dealerIndex, state.rules);
    roundWind = next.roundWind;
    roundNumber = next.roundNumber;
    dealerIndex = next.dealerIndex;
    isFinished = next.gameEnded;
    finishReason = next.reason;
  }

  return {
    ...state,
    players,
    roundWind,
    roundNumber,
    dealerIndex,
    honba,
    // Riichi sticks stay on the table on exhaustive draw!
    riichiPlacedThisHand: [false, false, false, false],
    doraIndicators: [],
    isFinished,
    finishReason,
    history: [...state.history, event],
    undoStack: [...state.undoStack, snapshot],
  };
}

export function recordAbortiveDraw(state: GameState, reason: AbortiveDrawReason): GameState {
  if (state.isFinished) return state;

  const snapshot = takeSnapshot(state);
  const players = clonePlayers(state.players);
  for (const p of players) p.isRiichi = false;

  const event: RoundEvent = {
    id: `evt_${Date.now()}_${state.history.length}`,
    timestamp: Date.now(),
    roundWind: state.roundWind,
    roundNumber: state.roundNumber,
    honba: state.honba,
    dealerIndex: state.dealerIndex,
    type: 'abortive_draw',
    summary: `Abortive Draw — ${ABORTIVE_DRAW_LABELS[reason]}`,
    details: [`Dealer stays • Honba +1 • Riichi sticks carry over`],
    deltas: [0, 0, 0, 0],
    scoresAfter: players.map((p) => p.score) as [number, number, number, number],
    riichiPotAwarded: 0,
  };

  return {
    ...state,
    players,
    honba: state.honba + 1,
    riichiPlacedThisHand: [false, false, false, false],
    doraIndicators: [],
    history: [...state.history, event],
    undoStack: [...state.undoStack, snapshot],
  };
}

export function recordChombo(state: GameState, offenderIndex: number): GameState {
  if (state.isFinished) return state;

  const snapshot = takeSnapshot(state);
  const players = clonePlayers(state.players);
  let riichiSticks = state.riichiSticks;

  // Refund any Riichi sticks placed during this aborted/invalidated hand
  for (let i = 0; i < 4; i++) {
    if (state.riichiPlacedThisHand[i]) {
      players[i].score += 1000;
      players[i].stats.riichiCount = Math.max(0, players[i].stats.riichiCount - 1);
      riichiSticks = Math.max(0, riichiSticks - 1);
    }
    players[i].isRiichi = false;
  }

  const deltas: [number, number, number, number] = [0, 0, 0, 0];
  const isOffenderDealer = offenderIndex === state.dealerIndex;

  if (state.rules.chomboRule === 'mangan_reverse') {
    if (isOffenderDealer) {
      // Dealer pays 4,000 to each of the 3 non-dealers (12,000 total)
      for (let i = 0; i < 4; i++) {
        deltas[i] = i === offenderIndex ? -12000 : 4000;
      }
    } else {
      // Non-dealer pays 4,000 to dealer and 2,000 to each other non-dealer (8,000 total)
      for (let i = 0; i < 4; i++) {
        if (i === offenderIndex) deltas[i] = -8000;
        else if (i === state.dealerIndex) deltas[i] = 4000;
        else deltas[i] = 2000;
      }
    }
  } else if (state.rules.chomboRule === 'flat_12000') {
    for (let i = 0; i < 4; i++) {
      deltas[i] = i === offenderIndex ? -12000 : 4000;
    }
  } else {
    // flat_8000 split evenly ~3000/3000/2000 or dealer gets 4000/2000/2000
    for (let i = 0; i < 4; i++) {
      if (i === offenderIndex) deltas[i] = -8000;
      else if (i === state.dealerIndex) deltas[i] = 4000;
      else deltas[i] = 2000;
    }
  }

  for (let i = 0; i < 4; i++) {
    players[i].score += deltas[i];
  }

  const event: RoundEvent = {
    id: `evt_${Date.now()}_${state.history.length}`,
    timestamp: Date.now(),
    roundWind: state.roundWind,
    roundNumber: state.roundNumber,
    honba: state.honba,
    dealerIndex: state.dealerIndex,
    type: 'chombo',
    summary: `Chombo Penalty — ${players[offenderIndex].name}`,
    details: [
      `${players[offenderIndex].name} pays ${Math.abs(deltas[offenderIndex]).toLocaleString()} pts • Hand replayed (no rotation)`,
    ],
    deltas,
    scoresAfter: players.map((p) => p.score) as [number, number, number, number],
    riichiPotAwarded: 0,
  };

  return {
    ...state,
    players,
    riichiSticks,
    riichiPlacedThisHand: [false, false, false, false],
    doraIndicators: [],
    history: [...state.history, event],
    undoStack: [...state.undoStack, snapshot],
  };
}

export function adjustScoresManual(
  state: GameState,
  deltas: [number, number, number, number],
  note: string
): GameState {
  const snapshot = takeSnapshot(state);
  const players = clonePlayers(state.players);
  for (let i = 0; i < 4; i++) {
    players[i].score += deltas[i];
  }

  const event: RoundEvent = {
    id: `evt_${Date.now()}_${state.history.length}`,
    timestamp: Date.now(),
    roundWind: state.roundWind,
    roundNumber: state.roundNumber,
    honba: state.honba,
    dealerIndex: state.dealerIndex,
    type: 'manual',
    summary: note.trim() || 'Manual Score Adjustment',
    details: players.map((p, i) => `${p.name}: ${deltas[i] >= 0 ? '+' : ''}${deltas[i].toLocaleString()}`),
    deltas,
    scoresAfter: players.map((p) => p.score) as [number, number, number, number],
    riichiPotAwarded: 0,
  };

  return {
    ...state,
    players,
    history: [...state.history, event],
    undoStack: [...state.undoStack, snapshot],
  };
}

export function finishGameManually(state: GameState): GameState {
  if (state.isFinished) return state;
  const snapshot = takeSnapshot(state);
  return {
    ...state,
    isFinished: true,
    finishReason: 'Ended manually',
    undoStack: [...state.undoStack, snapshot],
  };
}

export function undoLastEvent(state: GameState): GameState {
  if (state.undoStack.length === 0) return state;
  const previous = state.undoStack[state.undoStack.length - 1];
  const nextUndoStack = state.undoStack.slice(0, -1);
  // If we undid a manual finish that did not append a history entry, preserve history
  const shouldPopHistory =
    !(state.isFinished && !previous.isFinished && state.finishReason === 'Ended manually');

  return {
    ...state,
    ...previous,
    players: clonePlayers(previous.players),
    riichiPlacedThisHand: [...previous.riichiPlacedThisHand] as [boolean, boolean, boolean, boolean],
    doraIndicators: [...previous.doraIndicators],
    history: shouldPopHistory ? state.history.slice(0, -1) : state.history,
    undoStack: nextUndoStack,
  };
}
