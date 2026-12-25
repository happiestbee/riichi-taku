import { useCallback, useEffect, useRef, useState } from 'react';
import {
  adjustScoresManual,
  createNewGame,
  finishGameManually,
  recordAbortiveDraw,
  recordChombo,
  recordExhaustiveDraw,
  recordWin,
  renamePlayer,
  setDoraIndicators,
  toggleRiichi,
  undoLastEvent,
  type AbortiveDrawReason,
  type GameState,
  type WinRecordPayload,
} from '../engine/gameState';
import { DEFAULT_RULES, type RuleSet } from '../engine/rules';
import type { TileId } from '../engine/tiles';
import { parseRoomCodeFromUrl } from '../sync/roomProtocol';
import { sharedRoomSync, type RoomStatusSnapshot } from '../sync/roomTransport';

const GAME_STORAGE_KEY = 'riichi_taku_game_v1';
const VIEW_STORAGE_KEY = 'riichi_taku_view_v1';
const NICKNAME_STORAGE_KEY = 'riichi_taku_nickname_v1';

export type TableViewMode = 'compass' | 'portrait' | 'seat';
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
    if (raw === 'compass' || raw === 'portrait' || raw === 'seat') return raw;
  } catch {
    // ignore
  }
  return 'compass';
}

function loadSavedNickname(): string {
  try {
    return (localStorage.getItem(NICKNAME_STORAGE_KEY) ?? '').trim().slice(0, 18);
  } catch {
    return '';
  }
}

export function useGameStore() {
  const [game, setGame] = useState<GameState>(
    () => loadSavedGame() ?? createNewGame(['East', 'South', 'West', 'North'], DEFAULT_RULES)
  );
  const gameRef = useRef<GameState>(game);
  gameRef.current = game;
  const [hasStartedGame, setHasStartedGame] = useState<boolean>(() => loadSavedGame() !== null);
  const [tableView, setTableView] = useState<TableViewMode>(loadSavedView);
  const lastFullTableViewRef = useRef<'compass' | 'portrait'>(
    tableView === 'portrait' ? 'portrait' : 'compass'
  );
  if (tableView === 'compass' || tableView === 'portrait') {
    lastFullTableViewRef.current = tableView;
  }
  const [nickname, setNicknameState] = useState<string>(loadSavedNickname);
  const nicknameRef = useRef<string>(nickname);
  nicknameRef.current = nickname;
  const [activeSection, setActiveSection] = useState<AppSection>('table');
  const [roomStatus, setRoomStatus] = useState<RoomStatusSnapshot>(() =>
    sharedRoomSync.getSnapshot()
  );

  // Subscribe to multi-phone Room Sync status & incoming remote game states,
  // and silently restore any active room session after locking/reopening the browser.
  useEffect(() => {
    const unsubStatus = sharedRoomSync.subscribeStatus(setRoomStatus);
    const unsubState = sharedRoomSync.subscribe((remoteState) => {
      gameRef.current = remoteState;
      setGame(remoteState);
      setHasStartedGame(true);
    });
    const urlInviteCode = parseRoomCodeFromUrl();
    void sharedRoomSync.restoreSession({ skipIfDifferentFromCode: urlInviteCode });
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

  useEffect(() => {
    try {
      localStorage.setItem(NICKNAME_STORAGE_KEY, nickname);
    } catch {
      // Ignore
    }
  }, [nickname]);

  const applyAndSync = useCallback((updater: (prev: GameState) => GameState) => {
    const prev = gameRef.current;
    const next = updater(prev);
    if (next !== prev) {
      gameRef.current = next;
      setGame(next);
      sharedRoomSync.publishState(next);
    }
  }, []);

  const startNewGame = useCallback(
    (names: [string, string, string, string], rules: RuleSet) => {
      const next = createNewGame(names, rules);
      gameRef.current = next;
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

  const onRenamePlayer = useCallback(
    (playerIndex: number, name: string) => {
      applyAndSync((prev) => renamePlayer(prev, playerIndex, name));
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
    setTableView((prev) => (prev === 'compass' ? 'portrait' : prev === 'portrait' ? 'seat' : 'compass'));
  }, []);

  const toggleSoloSeatView = useCallback(() => {
    setTableView((prev) => (prev === 'seat' ? lastFullTableViewRef.current : 'seat'));
  }, []);

  const saveNickname = useCallback((raw: string): string => {
    const trimmed = raw.trim().slice(0, 18);
    nicknameRef.current = trimmed;
    setNicknameState(trimmed);
    return trimmed;
  }, []);

  const hostRoom = useCallback(
    async (seatIndex: number | null, customNickname?: string) => {
      const current = gameRef.current;
      const effectiveNickname =
        customNickname !== undefined ? saveNickname(customNickname) : nicknameRef.current;
      const label =
        effectiveNickname || (seatIndex !== null ? current.players[seatIndex]?.name ?? 'Host' : 'Host');
      setHasStartedGame(true);
      return sharedRoomSync.hostRoom(current, { seatIndex, label, nickname: effectiveNickname });
    },
    [saveNickname]
  );

  const joinRoom = useCallback(
    async (roomCode: string, seatIndex: number | null, customNickname?: string) => {
      const current = gameRef.current;
      const effectiveNickname =
        customNickname !== undefined ? saveNickname(customNickname) : nicknameRef.current;
      const label =
        effectiveNickname ||
        (seatIndex !== null ? current.players[seatIndex]?.name ?? `Seat ${seatIndex + 1}` : 'Guest');
      await sharedRoomSync.joinRoom(roomCode, { seatIndex, label, nickname: effectiveNickname });
    },
    [saveNickname]
  );

  const claimRoomSeat = useCallback(
    (seatIndex: number | null, customNickname?: string) => {
      const current = gameRef.current;
      const effectiveNickname =
        customNickname !== undefined ? saveNickname(customNickname) : nicknameRef.current;
      const label =
        effectiveNickname ||
        (seatIndex !== null ? current.players[seatIndex]?.name ?? `Seat ${seatIndex + 1}` : 'Spectator');
      sharedRoomSync.claimSeat(seatIndex, label, effectiveNickname);
    },
    [saveNickname]
  );

  const updateMyNickname = useCallback(
    (rawNickname: string, fallbackSeatIndex: number) => {
      const trimmed = saveNickname(rawNickname);
      if (sharedRoomSync.mode === 'room') {
        sharedRoomSync.updateNickname(trimmed);
      } else if (trimmed) {
        onRenamePlayer(fallbackSeatIndex, trimmed);
      }
    },
    [saveNickname, onRenamePlayer]
  );

  const retryRoomConnection = useCallback(() => {
    sharedRoomSync.retryConnection();
  }, []);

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
    toggleSoloSeatView,
    nickname,
    setNickname: saveNickname,
    updateMyNickname,
    activeSection,
    setActiveSection,
    roomStatus,
    hostRoom,
    joinRoom,
    claimRoomSeat,
    retryRoomConnection,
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
    onRenamePlayer,
    onUndo,
    onFinishManually,
  };
}
