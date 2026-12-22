import type { RuleSet } from './rules';

export type LimitTier =
  | ''
  | 'Mangan'
  | 'Haneman'
  | 'Baiman'
  | 'Sanbaiman'
  | 'Kazoe Yakuman'
  | 'Yakuman'
  | 'Double Yakuman'
  | 'Triple Yakuman'
  | 'Quadruple Yakuman';

export interface ScoreInput {
  han: number;
  fu: number;
  yakumanCount?: number;
  isDealer: boolean;
  isTsumo: boolean;
  honba: number;
  riichiSticks: number;
  rules: Pick<RuleSet, 'kiriageMangan' | 'kazoeYakuman' | 'doubleYakuman'>;
}

export interface ScoreResult {
  han: number;
  fu: number;
  yakumanCount: number;
  basicPoints: number;
  limitLabel: LimitTier;
  /** Base ron payment before honba (0 if tsumo) */
  ronBase: number;
  /** Base dealer tsumo share before honba (0 if ron or winner is dealer) */
  tsumoDealerBase: number;
  /** Base non-dealer tsumo share before honba (0 if ron) */
  tsumoNonDealerBase: number;
  /** Total base hand value before honba & riichi sticks */
  handValue: number;
  /** Extra points from honba (300 * honba) */
  honbaBonus: number;
  /** Extra points from riichi stick pot (1000 * riichiSticks) */
  riichiBonus: number;
  /** Total net gain to winner */
  totalWinPoints: number;
  /** What loser pays on Ron (includes honba), or 0 on Tsumo */
  ronPayTotal: number;
  /** What dealer pays on non-dealer Tsumo (includes 100*honba), or 0 */
  tsumoDealerPay: number;
  /** What each non-dealer pays on Tsumo (includes 100*honba), or 0 */
  tsumoNonDealerPay: number;
  /** Short readable summary e.g. "3,900" or "2,000 / 4,000" or "4,000 all" */
  paymentSummary: string;
}

export function roundUp100(value: number): number {
  return Math.ceil(value / 100) * 100;
}

export function getBasicPointsAndLimit(
  han: number,
  fu: number,
  yakumanCount: number,
  rules: Pick<RuleSet, 'kiriageMangan' | 'kazoeYakuman' | 'doubleYakuman'>
): { basicPoints: number; limitLabel: LimitTier } {
  if (yakumanCount > 0) {
    const effective = rules.doubleYakuman ? yakumanCount : 1;
    const labels: Record<number, LimitTier> = {
      1: 'Yakuman',
      2: 'Double Yakuman',
      3: 'Triple Yakuman',
      4: 'Quadruple Yakuman',
    };
    return {
      basicPoints: 8000 * effective,
      limitLabel: labels[effective] ?? 'Quadruple Yakuman',
    };
  }

  if (han >= 13) {
    if (rules.kazoeYakuman) {
      return { basicPoints: 8000, limitLabel: 'Kazoe Yakuman' };
    }
    return { basicPoints: 6000, limitLabel: 'Sanbaiman' };
  }
  if (han >= 11) {
    return { basicPoints: 6000, limitLabel: 'Sanbaiman' };
  }
  if (han >= 8) {
    return { basicPoints: 4000, limitLabel: 'Baiman' };
  }
  if (han >= 6) {
    return { basicPoints: 3000, limitLabel: 'Haneman' };
  }
  if (han === 5) {
    return { basicPoints: 2000, limitLabel: 'Mangan' };
  }
  if (rules.kiriageMangan && ((han === 4 && fu === 30) || (han === 3 && fu === 60))) {
    return { basicPoints: 2000, limitLabel: 'Mangan' };
  }

  const raw = fu * Math.pow(2, han + 2);
  if (raw >= 2000) {
    return { basicPoints: 2000, limitLabel: 'Mangan' };
  }
  return { basicPoints: raw, limitLabel: '' };
}

export function calculateScore(input: ScoreInput): ScoreResult {
  const yakumanCount = input.yakumanCount ?? 0;
  const { basicPoints, limitLabel } = getBasicPointsAndLimit(
    input.han,
    input.fu,
    yakumanCount,
    input.rules
  );

  const honbaBonus = input.honba * 300;
  const riichiBonus = input.riichiSticks * 1000;

  if (!input.isTsumo) {
    const ronBase = roundUp100(basicPoints * (input.isDealer ? 6 : 4));
    const ronPayTotal = ronBase + honbaBonus;
    const totalWinPoints = ronPayTotal + riichiBonus;
    return {
      han: input.han,
      fu: input.fu,
      yakumanCount,
      basicPoints,
      limitLabel,
      ronBase,
      tsumoDealerBase: 0,
      tsumoNonDealerBase: 0,
      handValue: ronBase,
      honbaBonus,
      riichiBonus,
      totalWinPoints,
      ronPayTotal,
      tsumoDealerPay: 0,
      tsumoNonDealerPay: 0,
      paymentSummary: ronBase.toLocaleString(),
    };
  }

  // Tsumo
  if (input.isDealer) {
    const eachBase = roundUp100(basicPoints * 2);
    const eachPay = eachBase + input.honba * 100;
    const handValue = eachBase * 3;
    const totalWinPoints = eachPay * 3 + riichiBonus;
    return {
      han: input.han,
      fu: input.fu,
      yakumanCount,
      basicPoints,
      limitLabel,
      ronBase: 0,
      tsumoDealerBase: 0,
      tsumoNonDealerBase: eachBase,
      handValue,
      honbaBonus,
      riichiBonus,
      totalWinPoints,
      ronPayTotal: 0,
      tsumoDealerPay: 0,
      tsumoNonDealerPay: eachPay,
      paymentSummary: `${eachBase.toLocaleString()} all`,
    };
  } else {
    const dealerBase = roundUp100(basicPoints * 2);
    const nonDealerBase = roundUp100(basicPoints);
    const dealerPay = dealerBase + input.honba * 100;
    const nonDealerPay = nonDealerBase + input.honba * 100;
    const handValue = dealerBase + nonDealerBase * 2;
    const totalWinPoints = dealerPay + nonDealerPay * 2 + riichiBonus;
    return {
      han: input.han,
      fu: input.fu,
      yakumanCount,
      basicPoints,
      limitLabel,
      ronBase: 0,
      tsumoDealerBase: dealerBase,
      tsumoNonDealerBase: nonDealerBase,
      handValue,
      honbaBonus,
      riichiBonus,
      totalWinPoints,
      ronPayTotal: 0,
      tsumoDealerPay: dealerPay,
      tsumoNonDealerPay: nonDealerPay,
      paymentSummary: `${nonDealerBase.toLocaleString()} / ${dealerBase.toLocaleString()}`,
    };
  }
}

export interface PlayerRankingEntry {
  playerIndex: number;
  name: string;
  rank: 1 | 2 | 3 | 4;
  rawPoints: number;
  /** Final score including leftover riichi sticks for 1st place */
  adjustedPoints: number;
  uma: number;
  oka: number;
  finalScore: number;
}

/**
 * Computes final placements & Uma/Oka adjusted scores.
 * Leftover riichi sticks on the table at game end go to 1st place (standard Riichi rules).
 * Ties break by starting seat order (East > South > West > North).
 */
export function calculateFinalStandings(
  players: readonly { name: string; score: number }[],
  leftoverRiichiSticks: number,
  rules: Pick<RuleSet, 'startingPoints' | 'returnPoints' | 'uma'>
): PlayerRankingEntry[] {
  const indexed = players.map((p, i) => ({
    playerIndex: i,
    name: p.name,
    rawPoints: p.score,
  }));

  indexed.sort((a, b) => {
    if (b.rawPoints !== a.rawPoints) return b.rawPoints - a.rawPoints;
    return a.playerIndex - b.playerIndex;
  });

  const oka = ((rules.returnPoints - rules.startingPoints) * 4) / 1000;

  return indexed.map((entry, idx) => {
    const rank = (idx + 1) as 1 | 2 | 3 | 4;
    const adjustedPoints = entry.rawPoints + (idx === 0 ? leftoverRiichiSticks * 1000 : 0);
    const uma = rules.uma[idx];
    const playerOka = idx === 0 ? oka : 0;
    const rawFinal = (adjustedPoints - rules.returnPoints) / 1000 + uma + playerOka;
    const finalScore = Math.round(rawFinal * 10) / 10;

    return {
      playerIndex: entry.playerIndex,
      name: entry.name,
      rank,
      rawPoints: entry.rawPoints,
      adjustedPoints,
      uma,
      oka: playerOka,
      finalScore,
    };
  });
}

/**
 * Returns exhaustive draw (Ryuukyoku) point deltas for 4 players given tenpai flags.
 */
export function calculateRyuukyokuDeltas(tenpaiFlags: readonly [boolean, boolean, boolean, boolean]): [number, number, number, number] {
  const tenpaiCount = tenpaiFlags.filter(Boolean).length;
  if (tenpaiCount === 0 || tenpaiCount === 4) {
    return [0, 0, 0, 0];
  }
  const winEach = 3000 / tenpaiCount;
  const loseEach = -3000 / (4 - tenpaiCount);
  return tenpaiFlags.map((isTenpai) => (isTenpai ? winEach : loseEach)) as [number, number, number, number];
}
