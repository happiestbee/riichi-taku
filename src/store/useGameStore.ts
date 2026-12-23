import { useCallback, useEffect, useState } from 'react';
import {
  adjustScoresManual,
  createNewGame,
  finishGameManually,
  recordAbortiveDraw,
  recordChombo,
  recordExhaustiveDraw,
  recordWin,
  setDoraIndicators,
  toggleRiichi,
  undoLastEvent,
  type AbortiveDrawReason,
  type GameState,
  type WinRecordPayload,
} from '../engine/gameState';
import { DEFAULT_RULES, type RuleSet } from '../engine/rules';
import type { TileId } from '../engine/tiles';
import { sharedRoomSync, type RoomStatusSnapshot } from '../sync/roomTransport';

const GAME_STORAGE_KEY = 'riichi_taku_game_v1';
const VIEW_STORAGE_KEY = 'riichi_taku_view_v1';

export type TableViewMode = 'compass' | 'portrait';
export type AppSection = 'table' | 'hand' | 'history' | 'reference';

function loadSavedGame(): GameState | null {
  try {
    const raw = localStorage.getItem(GAME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GameState;
    if (!parsed || !Array.isArray(parsed.players) || parsed.players.length !== 4) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function loadSavedView(): TableViewMode {
  try {
    const raw = localStorage.getItem(VIEW_STORAGE_KEY);
    if (raw === 'compass' || raw === 'portrait') return raw;
  } catch {
    // ignore
  }
  return 'compass';
}

export function useGameStore() {
  const [game, setGame] = useState<GameState>(
    () => loadSavedGame() ?? createNewGame(['East', 'South', 'West', 'North'], DEFAULT_RULES)
  );
  const [hasStartedGame, setHasStartedGame] = useState<boolean>(() => loadSavedGame() !== null);
  const [tableView, setTableView] = useState<TableViewMode>(loadSavedView);
  const [activeSection, setActiveSection] = useState<AppSection>('table');
  const [roomStatus, setRoomStatus] = useState<RoomStatusSnapshot>(() =>
    sharedRoomSync.getSnapshot()
  );

  // Subscribe to multi-phone Room Sync status & incoming remote game states
  useEffect(() => {
    const unsubStatus = sharedRoomSync.subscribeStatus(setRoomStatus);
    const unsubState = sharedRoomSync.subscribe((remoteState) => {
      setGame(remoteState);
      setHasStartedGame(true);
    });
    return () => {
      unsubStatus();
      unsubState();
    };
  }, []);

  useEffect(() => {
    if (!hasStartedGame) return;
    try {
      localStorage.setItem(GAME_STORAGE_KEY, JSON.stringify(game));
    } catch {
      // Ignore storage quota errors
    }
  }, [game, hasStartedGame]);

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, tableView);
    } catch {
      // Ignore
    }
  }, [tableView]);

  const applyAndSync = useCallback((updater: (prev: GameState) => GameState) => {
    setGame((prev) => {
      const next = updater(prev);
      if (next !== prev) {
        sharedRoomSync.publishState(next);
      }
      return next;
    });
  }, []);

  const startNewGame = useCallback(
    (names: [string, string, string, string], rules: RuleSet) => {
      const next = createNewGame(names, rules);
      setGame(next);
      setHasStartedGame(true);
      setActiveSection('table');
      sharedRoomSync.publishState(next);
    },
    []
  );

  const rematch = useCallback(() => {
    applyAndSync((prev) => {
      const names = prev.players.map((p) => p.name) as [string, string, string, string];
      return createNewGame(names, prev.rules);
    });
    setHasStartedGame(true);
    setActiveSection('table');
  }, [applyAndSync]);

  const onToggleRiichi = useCallback(
    (playerIndex: number) => {
      applyAndSync((prev) => toggleRiichi(prev, playerIndex));
    },
    [applyAndSync]
  );

  const onRecordWin = useCallback(
    (payload: WinRecordPayload) => {
      applyAndSync((prev) => recordWin(prev, payload));
    },
    [applyAndSync]
  );

  const onRecordExhaustiveDraw = useCallback(
    (tenpaiFlags: [boolean, boolean, boolean, boolean]) => {
      applyAndSync((prev) => recordExhaustiveDraw(prev, tenpaiFlags));
    },
    [applyAndSync]
  );

  const onRecordAbortiveDraw = useCallback(
    (reason: AbortiveDrawReason) => {
      applyAndSync((prev) => recordAbortiveDraw(prev, reason));
    },
    [applyAndSync]
  );

  const onRecordChombo = useCallback(
    (offenderIndex: number) => {
      applyAndSync((prev) => recordChombo(prev, offenderIndex));
    },
    [applyAndSync]
  );

  const onManualAdjust = useCallback(
    (deltas: [number, number, number, number], note: string) => {
      applyAndSync((prev) => adjustScoresManual(prev, deltas, note));
    },
    [applyAndSync]
  );

  const onSetDoraIndicators = useCallback(
    (indicators: TileId[]) => {
      applyAndSync((prev) => setDoraIndicators(prev, indicators));
    },
    [applyAndSync]
  );

  const onUndo = useCallback(() => {
    applyAndSync((prev) => undoLastEvent(prev));
  }, [applyAndSync]);

  const onFinishManually = useCallback(() => {
    applyAndSync((prev) => finishGameManually(prev));
  }, [applyAndSync]);

  const toggleTableView = useCallback(() => {
    setTableView((prev) => (prev === 'compass' ? 'portrait' : 'compass'));
  }, []);

  const hostRoom = useCallback(
    async (seatIndex: number | null) => {
      const label = seatIndex !== null ? game.players[seatIndex]?.name ?? 'Host' : 'Host';
      return sharedRoomSync.hostRoom(game, { seatIndex, label });
    },
    [game]
  );

  const joinRoom = useCallback(
    async (roomCode: string, seatIndex: number | null) => {
      const label = seatIndex !== null ? game.players[seatIndex]?.name ?? `Seat ${seatIndex + 1}` : 'Guest';
      await sharedRoomSync.joinRoom(roomCode, { seatIndex, label });
    },
    [game.players]
  );

  const claimRoomSeat = useCallback(
    (seatIndex: number | null) => {
      const label = seatIndex !== null ? game.players[seatIndex]?.name ?? `Seat ${seatIndex + 1}` : 'Spectator';
      sharedRoomSync.claimSeat(seatIndex, label);
    },
    [game.players]
  );

  const leaveRoom = useCallback(() => {
    sharedRoomSync.leaveRoom();
  }, []);

  return {
    game,
    hasStartedGame,
    setHasStartedGame,
    tableView,
    setTableView,
    toggleTableView,
    activeSection,
    setActiveSection,
    roomStatus,
    hostRoom,
    joinRoom,
    claimRoomSeat,
    leaveRoom,
    startNewGame,
    rematch,
    onToggleRiichi,
    onRecordWin,
    onRecordExhaustiveDraw,
    onRecordAbortiveDraw,
    onRecordChombo,
    onManualAdjust,
    onSetDoraIndicators,
    onUndo,
    onFinishManually,
  };
}
