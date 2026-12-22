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
  const [game, setGame] = useState<GameState>(() => loadSavedGame() ?? createNewGame(['East', 'South', 'West', 'North'], DEFAULT_RULES));
  const [hasStartedGame, setHasStartedGame] = useState<boolean>(() => loadSavedGame() !== null);
  const [tableView, setTableView] = useState<TableViewMode>(loadSavedView);
  const [activeSection, setActiveSection] = useState<AppSection>('table');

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

  const startNewGame = useCallback(
    (names: [string, string, string, string], rules: RuleSet) => {
      const next = createNewGame(names, rules);
      setGame(next);
      setHasStartedGame(true);
      setActiveSection('table');
    },
    []
  );

  const rematch = useCallback(() => {
    const names = game.players.map((p) => p.name) as [string, string, string, string];
    const next = createNewGame(names, game.rules);
    setGame(next);
    setHasStartedGame(true);
    setActiveSection('table');
  }, [game.players, game.rules]);

  const onToggleRiichi = useCallback((playerIndex: number) => {
    setGame((prev) => toggleRiichi(prev, playerIndex));
  }, []);

  const onRecordWin = useCallback((payload: WinRecordPayload) => {
    setGame((prev) => recordWin(prev, payload));
  }, []);

  const onRecordExhaustiveDraw = useCallback((tenpaiFlags: [boolean, boolean, boolean, boolean]) => {
    setGame((prev) => recordExhaustiveDraw(prev, tenpaiFlags));
  }, []);

  const onRecordAbortiveDraw = useCallback((reason: AbortiveDrawReason) => {
    setGame((prev) => recordAbortiveDraw(prev, reason));
  }, []);

  const onRecordChombo = useCallback((offenderIndex: number) => {
    setGame((prev) => recordChombo(prev, offenderIndex));
  }, []);

  const onManualAdjust = useCallback((deltas: [number, number, number, number], note: string) => {
    setGame((prev) => adjustScoresManual(prev, deltas, note));
  }, []);

  const onSetDoraIndicators = useCallback((indicators: TileId[]) => {
    setGame((prev) => setDoraIndicators(prev, indicators));
  }, []);

  const onUndo = useCallback(() => {
    setGame((prev) => undoLastEvent(prev));
  }, []);

  const onFinishManually = useCallback(() => {
    setGame((prev) => finishGameManually(prev));
  }, []);

  const toggleTableView = useCallback(() => {
    setTableView((prev) => (prev === 'compass' ? 'portrait' : 'compass'));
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
