import {
  isDragon,
  isTerminalOrHonor,
  WIND_TILE_INDEX,
  indexToTile,
  getTileShortName,
  type Wind,
} from './tiles';
import type { HandDecomposition, StandardDecomposition } from './handDecomposer';

export interface FuItem {
  label: string;
  fu: number;
}

export interface FuResult {
  rawFu: number;
  roundedFu: number;
  isPinfuShape: boolean;
  items: FuItem[];
}

export function isYakuhaiPair(pairIndex: number, seatWind: Wind, roundWind: Wind): boolean {
  if (isDragon(pairIndex)) return true;
  if (pairIndex === WIND_TILE_INDEX[seatWind]) return true;
  if (pairIndex === WIND_TILE_INDEX[roundWind]) return true;
  return false;
}

export function isStandardPinfu(
  decomp: StandardDecomposition,
  seatWind: Wind,
  roundWind: Wind
): boolean {
  if (!decomp.isMenzen) return false;
  if (decomp.waitType !== 'ryanmen') return false;
  if (isYakuhaiPair(decomp.pairIndex, seatWind, roundWind)) return false;
  return decomp.melds.every((m) => m.type === 'shuntsu');
}

export function calculateFu(
  decomp: HandDecomposition,
  isTsumo: boolean,
  seatWind: Wind,
  roundWind: Wind
): FuResult {
  if (decomp.kind === 'chiitoitsu') {
    return {
      rawFu: 25,
      roundedFu: 25,
      isPinfuShape: false,
      items: [{ label: 'Chiitoitsu (fixed)', fu: 25 }],
    };
  }

  if (decomp.kind === 'kokushi') {
    return {
      rawFu: 30,
      roundedFu: 30,
      isPinfuShape: false,
      items: [{ label: 'Yakuman (Fu unused)', fu: 30 }],
    };
  }

  const items: FuItem[] = [{ label: 'Base Fu (Fuutei)', fu: 20 }];
  let rawFu = 20;

  const pinfu = isStandardPinfu(decomp, seatWind, roundWind);

  // Special case: Menzen Pinfu Tsumo is always 20 fu (no +2 tsumo fu)
  if (pinfu && isTsumo) {
    return {
      rawFu: 20,
      roundedFu: 20,
      isPinfuShape: true,
      items: [
        { label: 'Base Fu (Fuutei)', fu: 20 },
        { label: 'Pinfu Tsumo (fixed 20 fu)', fu: 0 },
      ],
    };
  }

  // Menzen Ron (+10)
  if (decomp.isMenzen && !isTsumo) {
    rawFu += 10;
    items.push({ label: 'Closed Ron (Menzen Kafu)', fu: 10 });
  }

  // Non-pinfu Tsumo (+2)
  if (isTsumo && !pinfu) {
    rawFu += 2;
    items.push({ label: 'Tsumo', fu: 2 });
  }

  // Pair fu
  const seatIdx = WIND_TILE_INDEX[seatWind];
  const roundIdx = WIND_TILE_INDEX[roundWind];
  if (isDragon(decomp.pairIndex)) {
    rawFu += 2;
    items.push({ label: `Dragon pair (${getTileShortName(indexToTile(decomp.pairIndex))})`, fu: 2 });
  } else {
    let windFu = 0;
    const isSeat = decomp.pairIndex === seatIdx;
    const isRound = decomp.pairIndex === roundIdx;
    if (isSeat) windFu += 2;
    if (isRound) windFu += 2;
    if (windFu > 0) {
      rawFu += windFu;
      const desc = isSeat && isRound ? 'Double Wind pair' : isSeat ? 'Seat Wind pair' : 'Round Wind pair';
      items.push({ label: desc, fu: windFu });
    }
  }

  // Wait fu
  if (decomp.waitType === 'kanchan') {
    rawFu += 2;
    items.push({ label: 'Closed wait (Kanchan)', fu: 2 });
  } else if (decomp.waitType === 'penchan') {
    rawFu += 2;
    items.push({ label: 'Edge wait (Penchan)', fu: 2 });
  } else if (decomp.waitType === 'tanki') {
    rawFu += 2;
    items.push({ label: 'Pair wait (Tanki)', fu: 2 });
  }

  // Melds fu (triplets & quads)
  for (const m of decomp.melds) {
    if (m.type === 'shuntsu') continue;
    const termHonor = isTerminalOrHonor(m.tileIndex);
    const tileLabel = getTileShortName(indexToTile(m.tileIndex));
    let fu = 0;
    if (m.type === 'koutsu') {
      fu = m.isOpen ? (termHonor ? 4 : 2) : (termHonor ? 8 : 4);
      items.push({
        label: `${m.isOpen ? 'Open' : 'Closed'} ${termHonor ? 'Term/Honor' : 'Simple'} Pon (${tileLabel})`,
        fu,
      });
    } else if (m.type === 'kantsu') {
      fu = m.isOpen ? (termHonor ? 16 : 8) : (termHonor ? 32 : 16);
      items.push({
        label: `${m.isOpen ? 'Open' : 'Closed'} ${termHonor ? 'Term/Honor' : 'Simple'} Kan (${tileLabel})`,
        fu,
      });
    }
    rawFu += fu;
  }

  // Open Pinfu-shaped Ron edge case: 20 raw fu with open hand always becomes 30 fu
  if (!decomp.isMenzen && rawFu === 20) {
    rawFu = 22;
    items.push({ label: 'Open Pinfu-shape minimum (rounds to 30)', fu: 2 });
  }

  const roundedFu = Math.ceil(rawFu / 10) * 10;

  return {
    rawFu,
    roundedFu,
    isPinfuShape: pinfu,
    items,
  };
}
