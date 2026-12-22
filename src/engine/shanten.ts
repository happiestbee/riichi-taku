import { indexToTile, tileNumber, tileToIndex, tilesToCounts, type TileId } from './tiles';

const KOKUSHI_INDICES = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

/**
 * Exact standard shanten calculation (4 melds + 1 pair) for `counts` given `calledMeldCount` already-formed melds.
 * Returns -1 for a complete winning hand, 0 for Tenpai, 1 for 1-shanten, etc.
 */
function calculateStandardShanten(counts: number[], calledMeldCount: number): number {
  let best = 8 - 2 * calledMeldCount;
  const maxMelds = 4 - calledMeldCount;

  // Recursive search extracting complete melds first, then partial melds (taatsu)
  function dfsTaatsu(idx: number, melds: number, taatsu: number, hasPair: number): void {
    const usableTaatsu = Math.min(taatsu, maxMelds - melds);
    const shanten = 8 - 2 * (calledMeldCount + melds) - usableTaatsu - hasPair;
    if (shanten < best) best = shanten;
    if (best <= -1) return;

    // Pruning: even if remaining slots all become taatsu, can we beat best?
    if (8 - 2 * (calledMeldCount + melds) - (maxMelds - melds) - hasPair >= best) return;

    let i = idx;
    while (i < 34 && counts[i] === 0) i++;
    if (i >= 34) return;

    // Pair as taatsu
    if (counts[i] >= 2) {
      counts[i] -= 2;
      dfsTaatsu(i, melds, taatsu + 1, hasPair);
      counts[i] += 2;
    }
    // Adjacent ryanmen/penchan taatsu (i, i+1)
    if (i < 27 && tileNumber(i) <= 8 && counts[i + 1] > 0) {
      counts[i]--;
      counts[i + 1]--;
      dfsTaatsu(i, melds, taatsu + 1, hasPair);
      counts[i]++;
      counts[i + 1]++;
    }
    // Kanchan taatsu (i, i+2)
    if (i < 27 && tileNumber(i) <= 7 && counts[i + 2] > 0) {
      counts[i]--;
      counts[i + 2]--;
      dfsTaatsu(i, melds, taatsu + 1, hasPair);
      counts[i]++;
      counts[i + 2]++;
    }
    // Skip i
    dfsTaatsu(i + 1, melds, taatsu, hasPair);
  }

  function dfsMelds(idx: number, melds: number, hasPair: number): void {
    if (best <= -1) return;

    let i = idx;
    while (i < 34 && counts[i] === 0) i++;

    if (i >= 34) {
      dfsTaatsu(0, melds, 0, hasPair);
      return;
    }

    // Try koutsu
    if (counts[i] >= 3) {
      counts[i] -= 3;
      dfsMelds(i, melds + 1, hasPair);
      counts[i] += 3;
    }

    // Try shuntsu
    if (i < 27 && tileNumber(i) <= 7 && counts[i + 1] > 0 && counts[i + 2] > 0) {
      counts[i]--;
      counts[i + 1]--;
      counts[i + 2]--;
      dfsMelds(i, melds + 1, hasPair);
      counts[i]++;
      counts[i + 1]++;
      counts[i + 2]++;
    }

    // Skip forming a meld starting at i
    dfsMelds(i + 1, melds, hasPair);
  }

  // Case 1: Try picking each possible pair as the jantou (head)
  for (let p = 0; p < 34; p++) {
    if (counts[p] >= 2) {
      counts[p] -= 2;
      dfsMelds(0, 0, 1);
      counts[p] += 2;
      if (best <= -1) return -1;
    }
  }

  // Case 2: No pair yet
  dfsMelds(0, 0, 0);

  return best;
}

/**
 * Exact Chiitoitsu shanten (only valid when calledMeldCount === 0).
 * Accounts for the Riichi rule that 4 of the same tile do not form 2 pairs.
 */
function calculateChiitoitsuShanten(counts: number[]): number {
  let pairs = 0;
  let uniqueTypes = 0;
  for (let i = 0; i < 34; i++) {
    if (counts[i] > 0) uniqueTypes++;
    if (counts[i] >= 2) pairs++;
  }
  const missingTypes = Math.max(0, 7 - uniqueTypes);
  return 6 - pairs + missingTypes;
}

/**
 * Exact Kokushi Musou shanten (only valid when calledMeldCount === 0).
 */
function calculateKokushiShanten(counts: number[]): number {
  let unique = 0;
  let hasPair = false;
  for (const idx of KOKUSHI_INDICES) {
    if (counts[idx] > 0) {
      unique++;
      if (counts[idx] >= 2) hasPair = true;
    }
  }
  return 13 - unique - (hasPair ? 1 : 0);
}

export interface ShantenResult {
  shanten: number;
  standard: number;
  chiitoitsu: number;
  kokushi: number;
}

/**
 * Computes exact shanten for a hand (`closedTiles` + `calledMeldCount`).
 * Works for both waiting hands (3k+1 tiles, e.g. 13) and drawn hands (3k+2 tiles, e.g. 14).
 */
export function calculateShanten(closedTiles: readonly TileId[], calledMeldCount = 0): ShantenResult {
  const counts = tilesToCounts(closedTiles);
  const standard = calculateStandardShanten(counts, calledMeldCount);
  const chiitoitsu = calledMeldCount === 0 ? calculateChiitoitsuShanten(counts) : 99;
  const kokushi = calledMeldCount === 0 ? calculateKokushiShanten(counts) : 99;

  return {
    shanten: Math.min(standard, chiitoitsu, kokushi),
    standard,
    chiitoitsu,
    kokushi,
  };
}

export interface WaitTileInfo {
  tile: TileId;
  remaining: number;
}

export interface DiscardSuggestion {
  discard: TileId;
  resultingShanten: number;
  ukeireTiles: WaitTileInfo[];
  totalUkeire: number;
}

export interface HandAnalysis {
  shanten: number;
  isComplete: boolean;
  isTenpai: boolean;
  /** Winning wait tiles when hand has 3k+1 tiles and is Tenpai */
  waits: WaitTileInfo[];
  /** Useful improving tiles when hand has 3k+1 tiles and shanten > 0 */
  ukeire: WaitTileInfo[];
  totalUkeire: number;
  /** True if any winning wait tile appears in `ownDiscards` */
  isFuriten: boolean;
  furitenTiles: TileId[];
  /** When hand has 3k+2 tiles (just drew), ranked discard suggestions minimizing shanten & maximizing ukeire */
  discardSuggestions: DiscardSuggestion[];
}

/**
 * Analyzes a player's current hand for shanten, waits/ukeire, furiten, and best discards.
 * `visibleTiles` should include closed tiles, called meld tiles, discards, and dora indicators
 * to accurately compute remaining tile counts (out of 4 per tile type).
 */
export function analyzePersonalHand(
  closedTiles: readonly TileId[],
  calledMeldCount: number,
  ownDiscards: readonly TileId[],
  visibleTiles: readonly TileId[] = closedTiles
): HandAnalysis {
  const expectedReady = (4 - calledMeldCount) * 3 + 1;
  const expectedDrawn = expectedReady + 1;

  const visibleCounts = tilesToCounts(visibleTiles);
  const discardSet = new Set(ownDiscards.map(tileToIndex));
  const current = calculateShanten(closedTiles, calledMeldCount);

  if (closedTiles.length === expectedReady) {
    const counts = tilesToCounts(closedTiles);
    const improving: WaitTileInfo[] = [];

    for (let i = 0; i < 34; i++) {
      if (counts[i] >= 4) continue;
      counts[i]++;
      const nextStandard = calculateStandardShanten(counts, calledMeldCount);
      const nextChiitoi = calledMeldCount === 0 ? calculateChiitoitsuShanten(counts) : 99;
      const nextKokushi = calledMeldCount === 0 ? calculateKokushiShanten(counts) : 99;
      const nextShanten = Math.min(nextStandard, nextChiitoi, nextKokushi);
      counts[i]--;

      if (nextShanten < current.shanten) {
        const remaining = Math.max(0, 4 - visibleCounts[i]);
        improving.push({ tile: indexToTile(i), remaining });
      }
    }

    const isTenpai = current.shanten === 0;
    const waits = isTenpai ? improving : [];
    const furitenTiles = waits
      .filter((w) => discardSet.has(tileToIndex(w.tile)))
      .map((w) => w.tile);

    return {
      shanten: current.shanten,
      isComplete: false,
      isTenpai,
      waits,
      ukeire: improving,
      totalUkeire: improving.reduce((sum, w) => sum + w.remaining, 0),
      isFuriten: furitenTiles.length > 0,
      furitenTiles,
      discardSuggestions: [],
    };
  }

  if (closedTiles.length === expectedDrawn) {
    const isComplete = current.shanten === -1;
    const counts = tilesToCounts(closedTiles);
    const seenDiscardIdx = new Set<number>();
    const suggestions: DiscardSuggestion[] = [];

    for (const tile of closedTiles) {
      const idx = tileToIndex(tile);
      if (seenDiscardIdx.has(idx)) continue;
      seenDiscardIdx.add(idx);

      counts[idx]--;
      const afterStd = calculateStandardShanten(counts, calledMeldCount);
      const afterChii = calledMeldCount === 0 ? calculateChiitoitsuShanten(counts) : 99;
      const afterKoku = calledMeldCount === 0 ? calculateKokushiShanten(counts) : 99;
      const afterShanten = Math.min(afterStd, afterChii, afterKoku);

      const ukeireTiles: WaitTileInfo[] = [];
      for (let draw = 0; draw < 34; draw++) {
        if (counts[draw] >= 4) continue;
        counts[draw]++;
        const nextStd = calculateStandardShanten(counts, calledMeldCount);
        const nextChii = calledMeldCount === 0 ? calculateChiitoitsuShanten(counts) : 99;
        const nextKoku = calledMeldCount === 0 ? calculateKokushiShanten(counts) : 99;
        const nextShanten = Math.min(nextStd, nextChii, nextKoku);
        counts[draw]--;

        if (nextShanten < afterShanten) {
          ukeireTiles.push({
            tile: indexToTile(draw),
            remaining: Math.max(0, 4 - visibleCounts[draw]),
          });
        }
      }
      counts[idx]++;

      suggestions.push({
        discard: tile,
        resultingShanten: afterShanten,
        ukeireTiles,
        totalUkeire: ukeireTiles.reduce((sum, u) => sum + u.remaining, 0),
      });
    }

    suggestions.sort((a, b) => {
      if (a.resultingShanten !== b.resultingShanten) {
        return a.resultingShanten - b.resultingShanten;
      }
      return b.totalUkeire - a.totalUkeire;
    });

    // Check if best discard reaches Tenpai
    return {
      shanten: current.shanten,
      isComplete,
      isTenpai: current.shanten === 0,
      waits: [],
      ukeire: [],
      totalUkeire: 0,
      isFuriten: false,
      furitenTiles: [],
      discardSuggestions: suggestions,
    };
  }

  return {
    shanten: current.shanten,
    isComplete: false,
    isTenpai: false,
    waits: [],
    ukeire: [],
    totalUkeire: 0,
    isFuriten: false,
    furitenTiles: [],
    discardSuggestions: [],
  };
}
