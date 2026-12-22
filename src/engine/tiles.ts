export type Suit = 'm' | 'p' | 's' | 'z';

export type Wind = 'east' | 'south' | 'west' | 'north';

export type TileId =
  | '1m' | '2m' | '3m' | '4m' | '5m' | '0m' | '6m' | '7m' | '8m' | '9m'
  | '1p' | '2p' | '3p' | '4p' | '5p' | '0p' | '6p' | '7p' | '8p' | '9p'
  | '1s' | '2s' | '3s' | '4s' | '5s' | '0s' | '6s' | '7s' | '8s' | '9s'
  | '1z' | '2z' | '3z' | '4z' | '5z' | '6z' | '7z';

export const WINDS: readonly Wind[] = ['east', 'south', 'west', 'north'] as const;

export const WIND_KANJI: Record<Wind, string> = {
  east: '東',
  south: '南',
  west: '西',
  north: '北',
};

export const WIND_LABEL: Record<Wind, string> = {
  east: 'East',
  south: 'South',
  west: 'West',
  north: 'North',
};

export const WIND_TILE_INDEX: Record<Wind, number> = {
  east: 27,
  south: 28,
  west: 29,
  north: 30,
};

export const ALL_STANDARD_TILES: readonly TileId[] = [
  '1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m',
  '1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p',
  '1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s',
  '1z', '2z', '3z', '4z', '5z', '6z', '7z',
] as const;

export const ALL_TILES_WITH_AKA: readonly TileId[] = [
  '1m', '2m', '3m', '4m', '5m', '0m', '6m', '7m', '8m', '9m',
  '1p', '2p', '3p', '4p', '5p', '0p', '6p', '7p', '8p', '9p',
  '1s', '2s', '3s', '4s', '5s', '0s', '6s', '7s', '8s', '9s',
  '1z', '2z', '3z', '4z', '5z', '6z', '7z',
] as const;

export const AKA_TILES: readonly TileId[] = ['0m', '0p', '0s'] as const;

export function isAkaDora(tile: TileId): boolean {
  return tile === '0m' || tile === '0p' || tile === '0s';
}

export function normalizeTile(tile: TileId): TileId {
  if (tile === '0m') return '5m';
  if (tile === '0p') return '5p';
  if (tile === '0s') return '5s';
  return tile;
}

/**
 * Converts a TileId (including red 5s '0m'/'0p'/'0s') to its 0..33 canonical tile index.
 */
export function tileToIndex(tile: TileId): number {
  const suit = tile[1] as Suit;
  const rawNum = Number(tile[0]);
  const num = rawNum === 0 ? 5 : rawNum;
  switch (suit) {
    case 'm':
      return num - 1;
    case 'p':
      return 9 + (num - 1);
    case 's':
      return 18 + (num - 1);
    case 'z':
      return 27 + (num - 1);
  }
}

export function indexToTile(idx: number): TileId {
  if (idx < 0 || idx > 33) {
    throw new Error(`Invalid tile index: ${idx}`);
  }
  return ALL_STANDARD_TILES[idx];
}

export function tileSuit(idx: number): Suit {
  if (idx < 9) return 'm';
  if (idx < 18) return 'p';
  if (idx < 27) return 's';
  return 'z';
}

/** 1..9 for suits, 1..7 for honors */
export function tileNumber(idx: number): number {
  if (idx < 9) return idx + 1;
  if (idx < 18) return idx - 9 + 1;
  if (idx < 27) return idx - 18 + 1;
  return idx - 27 + 1;
}

export function isHonor(idx: number): boolean {
  return idx >= 27;
}

export function isWind(idx: number): boolean {
  return idx >= 27 && idx <= 30;
}

export function isDragon(idx: number): boolean {
  return idx >= 31 && idx <= 33;
}

export function isTerminal(idx: number): boolean {
  if (idx >= 27) return false;
  const n = tileNumber(idx);
  return n === 1 || n === 9;
}

export function isTerminalOrHonor(idx: number): boolean {
  return isHonor(idx) || isTerminal(idx);
}

export function isSimple(idx: number): boolean {
  return !isTerminalOrHonor(idx);
}

/** Green tiles for Ryuuiisou (All Green): 2s, 3s, 4s, 6s, 8s, Hatsu (6z) */
const GREEN_INDICES = new Set([19, 20, 21, 23, 25, 32]);

export function isGreenTile(idx: number): boolean {
  return GREEN_INDICES.has(idx);
}

export function doraIndexFromIndicator(indicator: TileId): number {
  const idx = tileToIndex(indicator);
  if (idx < 27) {
    const base = Math.floor(idx / 9) * 9;
    return base + ((idx - base + 1) % 9);
  }
  if (idx <= 30) {
    // Winds: East(27)->South(28)->West(29)->North(30)->East(27)
    return 27 + ((idx - 27 + 1) % 4);
  }
  // Dragons: Haku(31)->Hatsu(32)->Chun(33)->Haku(31)
  return 31 + ((idx - 31 + 1) % 3);
}

export function doraTileFromIndicator(indicator: TileId): TileId {
  return indexToTile(doraIndexFromIndicator(indicator));
}

export function tilesToCounts(tiles: readonly TileId[]): number[] {
  const counts = new Array<number>(34).fill(0);
  for (const t of tiles) {
    counts[tileToIndex(t)]++;
  }
  return counts;
}

export function sortTiles(tiles: readonly TileId[]): TileId[] {
  return [...tiles].sort((a, b) => {
    const ia = tileToIndex(a);
    const ib = tileToIndex(b);
    if (ia !== ib) return ia - ib;
    // Place red 5 right after regular 5
    const aa = isAkaDora(a) ? 1 : 0;
    const ab = isAkaDora(b) ? 1 : 0;
    return aa - ab;
  });
}

export function getTileName(tile: TileId): string {
  if (tile === '0m') return 'Red 5 Man';
  if (tile === '0p') return 'Red 5 Pin';
  if (tile === '0s') return 'Red 5 Sou';
  const suit = tile[1] as Suit;
  const num = Number(tile[0]);
  if (suit === 'm') return `${num} Man`;
  if (suit === 'p') return `${num} Pin`;
  if (suit === 's') return `${num} Sou`;
  const honorNames = ['East', 'South', 'West', 'North', 'Haku (White)', 'Hatsu (Green)', 'Chun (Red)'];
  return honorNames[num - 1] ?? tile;
}

export function getTileShortName(tile: TileId): string {
  if (tile === '0m') return 'r5m';
  if (tile === '0p') return 'r5p';
  if (tile === '0s') return 'r5s';
  if (tile === '1z') return 'E';
  if (tile === '2z') return 'S';
  if (tile === '3z') return 'W';
  if (tile === '4z') return 'N';
  if (tile === '5z') return 'Wh';
  if (tile === '6z') return 'Gr';
  if (tile === '7z') return 'Rd';
  return tile;
}

export function getSeatWindForPlayer(playerIndex: number, dealerIndex: number): Wind {
  const offset = (playerIndex - dealerIndex + 4) % 4;
  return WINDS[offset];
}

export function nextWind(wind: Wind): Wind {
  const idx = WINDS.indexOf(wind);
  return WINDS[(idx + 1) % 4];
}
