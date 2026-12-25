import { useCallback, useEffect, useState } from 'react';
import type { CalledMeld, MeldType } from '../engine/handDecomposer';
import { sortTiles, tileToIndex, type TileId } from '../engine/tiles';

const HAND_STORAGE_KEY = 'riichi_taku_hand_v1';

export interface HandLogEntry {
  id: string;
  turn: number;
  action: 'setup' | 'draw' | 'discard' | 'call';
  tiles: TileId[];
  detail?: string;
  timestamp: number;
}

export interface ArchivedHand {
  id: string;
  roundLabel: string;
  closedTiles: TileId[];
  calledMelds: CalledMeld[];
  discards: TileId[];
  turnCount: number;
  timestamp: number;
}

interface HandSnapshot {
  closedTiles: TileId[];
  calledMelds: CalledMeld[];
  discards: TileId[];
  lastDrawnTile: TileId | null;
  timeline: HandLogEntry[];
}

export interface PersonalHandState extends HandSnapshot {
  seatPlayerIndex: number;
  autoSort: boolean;
  undoStack: HandSnapshot[];
  pastHands: ArchivedHand[];
}

function createInitialHandState(): PersonalHandState {
  return {
    seatPlayerIndex: 0,
    autoSort: true,
    closedTiles: [],
    calledMelds: [],
    discards: [],
    lastDrawnTile: null,
    timeline: [],
    undoStack: [],
    pastHands: [],
  };
}

function loadSavedHand(): PersonalHandState {
  try {
    const raw = localStorage.getItem(HAND_STORAGE_KEY);
    if (!raw) return createInitialHandState();
    const parsed = JSON.parse(raw) as PersonalHandState;
    if (!parsed || !Array.isArray(parsed.closedTiles)) return createInitialHandState();
    return parsed;
  } catch {
    return createInitialHandState();
  }
}

function takeHandSnapshot(s: PersonalHandState): HandSnapshot {
  return {
    closedTiles: [...s.closedTiles],
    calledMelds: s.calledMelds.map((m) => ({ ...m, tiles: [...m.tiles] })),
    discards: [...s.discards],
    lastDrawnTile: s.lastDrawnTile,
    timeline: [...s.timeline],
  };
}

export function useHandStore() {
  const [hand, setHand] = useState<PersonalHandState>(loadSavedHand);

  useEffect(() => {
    try {
      localStorage.setItem(HAND_STORAGE_KEY, JSON.stringify(hand));
    } catch {
      // Ignore storage errors
    }
  }, [hand]);

  const setSeatPlayerIndex = useCallback((idx: number) => {
    setHand((prev) => ({ ...prev, seatPlayerIndex: idx }));
  }, []);

  const toggleAutoSort = useCallback(() => {
    setHand((prev) => {
      const nextSort = !prev.autoSort;
      return {
        ...prev,
        autoSort: nextSort,
        closedTiles: nextSort ? sortTiles(prev.closedTiles) : prev.closedTiles,
      };
    });
  }, []);

  /** Adds a tile during initial setup OR as a live draw during play */
  const drawTile = useCallback((tile: TileId) => {
    setHand((prev) => {
      const expectedDrawn = (4 - prev.calledMelds.length) * 3 + 2;
      if (prev.closedTiles.length >= expectedDrawn) return prev;

      const snap = takeHandSnapshot(prev);
      const isSetupPhase = prev.discards.length === 0 && prev.closedTiles.length < expectedDrawn - 1;
      const nextClosed = isSetupPhase && prev.autoSort
        ? sortTiles([...prev.closedTiles, tile])
        : [...prev.closedTiles, tile];

      const turn = prev.discards.length + 1;
      const nextTimeline: HandLogEntry[] = isSetupPhase
        ? prev.timeline
        : [
            ...prev.timeline,
            {
              id: `hl_${Date.now()}_${prev.timeline.length}`,
              turn,
              action: 'draw',
              tiles: [tile],
              timestamp: Date.now(),
            },
          ];

      return {
        ...prev,
        closedTiles: nextClosed,
        lastDrawnTile: isSetupPhase ? null : tile,
        timeline: nextTimeline,
        undoStack: [...prev.undoStack.slice(-30), snap],
      };
    });
  }, []);

  /** Discards the tile at index `tileIndex` in `closedTiles` */
  const discardTileAt = useCallback((tileIndex: number) => {
    setHand((prev) => {
      if (tileIndex < 0 || tileIndex >= prev.closedTiles.length) return prev;
      const snap = takeHandSnapshot(prev);
      const tile = prev.closedTiles[tileIndex];
      const remaining = prev.closedTiles.filter((_, i) => i !== tileIndex);
      const nextClosed = prev.autoSort ? sortTiles(remaining) : remaining;
      const nextDiscards = [...prev.discards, tile];

      return {
        ...prev,
        closedTiles: nextClosed,
        discards: nextDiscards,
        lastDrawnTile: null,
        timeline: [
          ...prev.timeline,
          {
            id: `hl_${Date.now()}_${prev.timeline.length}`,
            turn: nextDiscards.length,
            action: 'discard',
            tiles: [tile],
            timestamp: Date.now(),
          },
        ],
        undoStack: [...prev.undoStack.slice(-30), snap],
      };
    });
  }, []);

  /** Removes a tile during setup without adding it to discard pile */
  const removeTileAt = useCallback((tileIndex: number) => {
    setHand((prev) => {
      if (tileIndex < 0 || tileIndex >= prev.closedTiles.length) return prev;
      const snap = takeHandSnapshot(prev);
      const remaining = prev.closedTiles.filter((_, i) => i !== tileIndex);
      return {
        ...prev,
        closedTiles: remaining,
        lastDrawnTile: null,
        undoStack: [...prev.undoStack.slice(-30), snap],
      };
    });
  }, []);

  /** Records a called meld (Chi / Pon / Open Kan / Closed Kan), removing matching tiles from closed hand */
  const addCalledMeld = useCallback((type: MeldType, tiles: TileId[], calledFromOther?: TileId) => {
    setHand((prev) => {
      if (prev.calledMelds.length >= 4) return prev;
      const snap = takeHandSnapshot(prev);
      const remaining = [...prev.closedTiles];

      // Determine which tiles came from our own closed hand vs called from opponent
      const tilesFromHand = [...tiles];
      const finalMeldTiles: TileId[] = [];
      if (calledFromOther && type !== 'kan_closed') {
        const dropIdx = tilesFromHand.indexOf(calledFromOther);
        if (dropIdx !== -1) {
          tilesFromHand.splice(dropIdx, 1);
          finalMeldTiles.push(calledFromOther);
        }
      }

      for (const t of tilesFromHand) {
        let foundIdx = remaining.indexOf(t);
        if (foundIdx === -1) {
          // Fall back to canonical tile match so Red 5s (0m/0p/0s) are properly pulled into 5m/5p/5s melds
          const targetIdx = tileToIndex(t);
          foundIdx = remaining.findIndex((r) => tileToIndex(r) === targetIdx);
        }
        if (foundIdx !== -1) {
          const [pulled] = remaining.splice(foundIdx, 1);
          finalMeldTiles.push(pulled);
        } else {
          finalMeldTiles.push(t);
        }
      }

      const nextMeld: CalledMeld = { type, tiles: sortTiles(finalMeldTiles) };
      const labelMap: Record<MeldType, string> = {
        chi: 'Chi',
        pon: 'Pon',
        kan_open: 'Open Kan',
        kan_closed: 'Closed Kan',
      };

      return {
        ...prev,
        closedTiles: prev.autoSort ? sortTiles(remaining) : remaining,
        calledMelds: [...prev.calledMelds, nextMeld],
        lastDrawnTile: null,
        timeline: [
          ...prev.timeline,
          {
            id: `hl_${Date.now()}_${prev.timeline.length}`,
            turn: prev.discards.length + 1,
            action: 'call',
            tiles: nextMeld.tiles,
            detail: labelMap[type],
            timestamp: Date.now(),
          },
        ],
        undoStack: [...prev.undoStack.slice(-30), snap],
      };
    });
  }, []);

  const removeCalledMeld = useCallback((meldIndex: number) => {
    setHand((prev) => {
      if (meldIndex < 0 || meldIndex >= prev.calledMelds.length) return prev;
      const snap = takeHandSnapshot(prev);
      return {
        ...prev,
        calledMelds: prev.calledMelds.filter((_, i) => i !== meldIndex),
        undoStack: [...prev.undoStack.slice(-30), snap],
      };
    });
  }, []);

  const loadSampleHand = useCallback((tiles: TileId[]) => {
    setHand((prev) => {
      const snap = takeHandSnapshot(prev);
      return {
        ...prev,
        closedTiles: prev.autoSort ? sortTiles(tiles) : tiles,
        calledMelds: [],
        discards: [],
        lastDrawnTile: null,
        timeline: [
          {
            id: `hl_${Date.now()}`,
            turn: 0,
            action: 'setup',
            tiles,
            detail: 'Loaded starting hand',
            timestamp: Date.now(),
          },
        ],
        undoStack: [...prev.undoStack.slice(-30), snap],
      };
    });
  }, []);

  const undoHandAction = useCallback(() => {
    setHand((prev) => {
      if (prev.undoStack.length === 0) return prev;
      const last = prev.undoStack[prev.undoStack.length - 1];
      return {
        ...prev,
        ...last,
        undoStack: prev.undoStack.slice(0, -1),
      };
    });
  }, []);

  const clearHand = useCallback((archiveRoundLabel?: string) => {
    setHand((prev) => {
      const hasContent = prev.closedTiles.length > 0 || prev.discards.length > 0 || prev.calledMelds.length > 0;
      const archived: ArchivedHand[] =
        archiveRoundLabel && hasContent
          ? [
              {
                id: `arch_${Date.now()}`,
                roundLabel: archiveRoundLabel,
                closedTiles: [...prev.closedTiles],
                calledMelds: prev.calledMelds.map((m) => ({ ...m, tiles: [...m.tiles] })),
                discards: [...prev.discards],
                turnCount: prev.discards.length,
                timestamp: Date.now(),
              },
              ...prev.pastHands.slice(0, 19),
            ]
          : prev.pastHands;

      return {
        ...prev,
        closedTiles: [],
        calledMelds: [],
        discards: [],
        lastDrawnTile: null,
        timeline: [],
        undoStack: [],
        pastHands: archived,
      };
    });
  }, []);

  return {
    hand,
    setSeatPlayerIndex,
    toggleAutoSort,
    drawTile,
    discardTileAt,
    removeTileAt,
    addCalledMeld,
    removeCalledMeld,
    loadSampleHand,
    undoHandAction,
    clearHand,
  };
}
