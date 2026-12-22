import { tileSuit, tileNumber, tileToIndex, type TileId } from './tiles';

export type MeldType = 'chi' | 'pon' | 'kan_open' | 'kan_closed';

export interface CalledMeld {
  type: MeldType;
  /** The 3 or 4 tiles making up this called meld (preserves aka dora TileIds) */
  tiles: TileId[];
}

export interface GroupMeld {
  type: 'shuntsu' | 'koutsu' | 'kantsu';
  /** Lowest tile index for shuntsu, or the tile index for koutsu/kantsu */
  tileIndex: number;
  isOpen: boolean;
}

export type WaitType = 'ryanmen' | 'kanchan' | 'penchan' | 'shanpon' | 'tanki';

export interface StandardDecomposition {
  kind: 'standard';
  pairIndex: number;
  /** All 4 melds (closed melds from hand + called melds) */
  melds: GroupMeld[];
  /** Index into `melds` where the winning tile was placed, or -1 if it completed the pair (tanki) */
  winMeldIndex: number;
  waitType: WaitType;
  /** Whether the hand has zero open called melds (closed kans keep hand closed) */
  isMenzen: boolean;
}

export interface ChiitoitsuDecomposition {
  kind: 'chiitoitsu';
  pairIndices: number[]; // 7 distinct tile indices
  waitType: 'tanki';
  isMenzen: true;
}

export interface KokushiDecomposition {
  kind: 'kokushi';
  pairIndex: number;
  /** True when the 13 tiles prior to winning had all 13 unique terminals/honors */
  isThirteenWait: boolean;
  isMenzen: true;
}

export type HandDecomposition =
  | StandardDecomposition
  | ChiitoitsuDecomposition
  | KokushiDecomposition;

const KOKUSHI_INDICES = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

export function isHandMenzen(calledMelds: readonly CalledMeld[]): boolean {
  return calledMelds.every((m) => m.type === 'kan_closed');
}

export function calledMeldToGroup(meld: CalledMeld): GroupMeld {
  const indices = meld.tiles.map(tileToIndex).sort((a, b) => a - b);
  if (meld.type === 'chi') {
    return { type: 'shuntsu', tileIndex: indices[0], isOpen: true };
  }
  if (meld.type === 'pon') {
    return { type: 'koutsu', tileIndex: indices[0], isOpen: true };
  }
  return {
    type: 'kantsu',
    tileIndex: indices[0],
    isOpen: meld.type === 'kan_open',
  };
}

/**
 * Finds all ways to extract `neededMelds` closed melds (shuntsu/koutsu) from `counts`.
 */
function extractClosedMelds(
  counts: number[],
  neededMelds: number,
  startIdx: number,
  acc: GroupMeld[],
  results: GroupMeld[][]
): void {
  if (neededMelds === 0) {
    results.push([...acc]);
    return;
  }

  let i = startIdx;
  while (i < 34 && counts[i] === 0) i++;
  if (i >= 34) return;

  // Try koutsu (triplet)
  if (counts[i] >= 3) {
    counts[i] -= 3;
    acc.push({ type: 'koutsu', tileIndex: i, isOpen: false });
    extractClosedMelds(counts, neededMelds - 1, i, acc, results);
    acc.pop();
    counts[i] += 3;
  }

  // Try shuntsu (sequence) - only for numbered suits with rank <= 7
  if (i < 27 && tileNumber(i) <= 7 && counts[i + 1] > 0 && counts[i + 2] > 0) {
    counts[i]--;
    counts[i + 1]--;
    counts[i + 2]--;
    acc.push({ type: 'shuntsu', tileIndex: i, isOpen: false });
    extractClosedMelds(counts, neededMelds - 1, i, acc, results);
    acc.pop();
    counts[i]++;
    counts[i + 1]++;
    counts[i + 2]++;
  }
}

function classifySequenceWait(startIdx: number, winIdx: number): WaitType {
  const startNum = tileNumber(startIdx);
  if (winIdx === startIdx + 1) return 'kanchan';
  if (winIdx === startIdx) {
    // Waiting on lowest tile of sequence: 7-8-9 waiting on 7 is penchan
    return startNum === 7 ? 'penchan' : 'ryanmen';
  }
  // Waiting on highest tile of sequence: 1-2-3 waiting on 3 is penchan
  return startNum === 1 ? 'penchan' : 'ryanmen';
}

/**
 * Decomposes a complete winning hand (closedTiles INCLUDING winTile, plus calledMelds).
 * Expected: closedTiles.length === (4 - calledMelds.length) * 3 + 2.
 */
export function decomposeWinningHand(
  closedTiles: readonly TileId[],
  calledMelds: readonly CalledMeld[],
  winTile: TileId,
  isTsumo: boolean
): HandDecomposition[] {
  const expectedClosed = (4 - calledMelds.length) * 3 + 2;
  if (closedTiles.length !== expectedClosed) {
    return [];
  }

  const counts = new Array<number>(34).fill(0);
  for (const t of closedTiles) {
    counts[tileToIndex(t)]++;
  }
  const winIdx = tileToIndex(winTile);
  if (counts[winIdx] <= 0) {
    return [];
  }

  const menzen = isHandMenzen(calledMelds);
  const results: HandDecomposition[] = [];

  // 1. Check Kokushi Musou (only when 0 called melds)
  if (calledMelds.length === 0) {
    let validKokushi = true;
    let pairIndex = -1;
    let total = 0;
    for (const kIdx of KOKUSHI_INDICES) {
      if (counts[kIdx] === 0 || counts[kIdx] > 2) {
        validKokushi = false;
        break;
      }
      if (counts[kIdx] === 2) {
        if (pairIndex !== -1) {
          validKokushi = false;
          break;
        }
        pairIndex = kIdx;
      }
      total += counts[kIdx];
    }
    if (validKokushi && pairIndex !== -1 && total === 14) {
      results.push({
        kind: 'kokushi',
        pairIndex,
        isThirteenWait: winIdx === pairIndex,
        isMenzen: true,
      });
    }
  }

  // 2. Check Chiitoitsu (7 distinct pairs, 0 called melds)
  if (calledMelds.length === 0) {
    const pairIndices: number[] = [];
    let validChiitoi = true;
    for (let i = 0; i < 34; i++) {
      if (counts[i] === 2) {
        pairIndices.push(i);
      } else if (counts[i] !== 0) {
        validChiitoi = false;
        break;
      }
    }
    if (validChiitoi && pairIndices.length === 7) {
      results.push({
        kind: 'chiitoitsu',
        pairIndices,
        waitType: 'tanki',
        isMenzen: true,
      });
    }
  }

  // 3. Standard decompositions (1 pair + 4 melds)
  const calledGroups = calledMelds.map(calledMeldToGroup);
  const neededClosedMelds = 4 - calledGroups.length;
  const seenKeys = new Set<string>();

  for (let p = 0; p < 34; p++) {
    if (counts[p] < 2) continue;
    counts[p] -= 2;

    const closedCombinations: GroupMeld[][] = [];
    extractClosedMelds(counts, neededClosedMelds, 0, [], closedCombinations);
    counts[p] += 2;

    for (const closedMelds of closedCombinations) {
      // Enumerate all ways the winning tile could have completed this decomposition
      // Case A: winTile completed the pair (tanki wait)
      if (p === winIdx) {
        const allMelds = [...closedMelds, ...calledGroups];
        const key = buildDecompKey(p, allMelds, -1, 'tanki');
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          results.push({
            kind: 'standard',
            pairIndex: p,
            melds: allMelds,
            winMeldIndex: -1,
            waitType: 'tanki',
            isMenzen: menzen,
          });
        }
      }

      // Case B: winTile completed one of the closed melds
      for (let mi = 0; mi < closedMelds.length; mi++) {
        const m = closedMelds[mi];
        let matches = false;
        let waitType: WaitType = 'ryanmen';

        if (m.type === 'koutsu' && m.tileIndex === winIdx) {
          matches = true;
          waitType = 'shanpon';
        } else if (
          m.type === 'shuntsu' &&
          tileSuit(m.tileIndex) === tileSuit(winIdx) &&
          winIdx >= m.tileIndex &&
          winIdx <= m.tileIndex + 2
        ) {
          matches = true;
          waitType = classifySequenceWait(m.tileIndex, winIdx);
        }

        if (matches) {
          // On a Ron completing a koutsu (shanpon wait), that koutsu counts as open for Fu & Sanankou/Suuankou
          const adjustedClosed = closedMelds.map((cm, idx) =>
            idx === mi && cm.type === 'koutsu' && !isTsumo
              ? { ...cm, isOpen: true }
              : { ...cm }
          );
          const allMelds = [...adjustedClosed, ...calledGroups];
          const key = buildDecompKey(p, allMelds, mi, waitType);
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            results.push({
              kind: 'standard',
              pairIndex: p,
              melds: allMelds,
              winMeldIndex: mi,
              waitType,
              isMenzen: menzen,
            });
          }
        }
      }
    }
  }

  return results;
}

function buildDecompKey(
  pairIndex: number,
  melds: GroupMeld[],
  winMeldIndex: number,
  waitType: WaitType
): string {
  const meldStr = melds
    .map((m, idx) => `${m.type}:${m.tileIndex}:${m.isOpen ? 'o' : 'c'}:${idx === winMeldIndex ? 'w' : ''}`)
    .join('|');
  return `${pairIndex}#${waitType}#${meldStr}`;
}
