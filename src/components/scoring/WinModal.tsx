import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ListChecks,
  Plus,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  getPlayerSeatWind,
  previewWin,
  type GameState,
  type SingleWinEntry,
  type WinRecordPayload,
} from '../../engine/gameState';
import type { CalledMeld, MeldType } from '../../engine/handDecomposer';
import { calculateScore } from '../../engine/scoring';
import {
  getTileShortName,
  indexToTile,
  sortTiles,
  tileNumber,
  tileToIndex,
  WIND_KANJI,
  type TileId,
} from '../../engine/tiles';
import {
  evaluateWinningHand,
  YAKU_CATALOG,
  type SituationalFlags,
} from '../../engine/yakuDetector';
import { MahjongTile } from '../tiles/MahjongTile';
import { TilePicker } from '../tiles/TilePicker';

export interface WinAnalyzerDraft {
  winnerIndex: number;
  closedTiles: TileId[];
  calledMelds: CalledMeld[];
  winTile?: TileId;
  isTsumo?: boolean;
}

interface WinModalProps {
  game: GameState;
  preselectedWinner?: number;
  initialDraft?: WinAnalyzerDraft | null;
  onConfirm: (payload: WinRecordPayload) => void;
  onClose: () => void;
}

type ScoringTab = 'quick' | 'checklist' | 'analyzer';

interface WinnerHandState {
  tab: ScoringTab;
  // Quick mode
  quickHan: number;
  quickFu: number;
  quickYakuman: number;
  // Checklist mode
  checklistOpen: boolean;
  selectedYakuIds: string[];
  checklistDora: number;
  checklistAka: number;
  checklistUra: number;
  checklistFu: number;
  // Guided Fu helper state
  fuWait: 'ryanmen' | 'shanpon' | 'kanchan' | 'penchan' | 'tanki';
  fuPair: 'none' | 'single' | 'double';
  fuOpenSimplePon: number;
  fuClosedSimplePon: number;
  fuOpenTermPon: number;
  fuClosedTermPon: number;
  // 14-Tile Analyzer mode
  closedTiles: TileId[];
  calledMelds: CalledMeld[];
  winTileIndexInClosed: number; // index into closedTiles
  flags: SituationalFlags;
  extraDora: number;
  uraDoraIndicators: TileId[];
}

function createInitialWinnerHand(
  game: GameState,
  winnerIndex: number,
  draft?: WinAnalyzerDraft | null
): WinnerHandState {
  const isRiichi = game.players[winnerIndex]?.isRiichi ?? false;
  const hasDraft = draft && draft.winnerIndex === winnerIndex;
  const closedTiles = hasDraft ? [...draft.closedTiles] : [];
  let winIdx = closedTiles.length > 0 ? closedTiles.length - 1 : -1;
  if (hasDraft && draft.winTile) {
    const found = closedTiles.lastIndexOf(draft.winTile);
    if (found !== -1) winIdx = found;
  }

  return {
    tab: hasDraft ? 'analyzer' : 'checklist',
    quickHan: isRiichi ? 2 : 1,
    quickFu: 30,
    quickYakuman: 0,
    checklistOpen: false,
    selectedYakuIds: isRiichi ? ['riichi'] : [],
    checklistDora: 0,
    checklistAka: 0,
    checklistUra: 0,
    checklistFu: 30,
    fuWait: 'ryanmen',
    fuPair: 'none',
    fuOpenSimplePon: 0,
    fuClosedSimplePon: 0,
    fuOpenTermPon: 0,
    fuClosedTermPon: 0,
    closedTiles,
    calledMelds: hasDraft ? draft.calledMelds.map((m) => ({ ...m, tiles: [...m.tiles] })) : [],
    winTileIndexInClosed: winIdx,
    flags: { riichi: isRiichi },
    extraDora: 0,
    uraDoraIndicators: [],
  };
}

const FU_OPTIONS = [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110];

export const WinModal: React.FC<WinModalProps> = ({
  game,
  preselectedWinner,
  initialDraft,
  onConfirm,
  onClose,
}) => {
  const defaultWinner = initialDraft?.winnerIndex ?? preselectedWinner ?? game.dealerIndex;
  const [isTsumo, setIsTsumo] = useState<boolean>(initialDraft?.isTsumo ?? false);
  const [loserIndex, setLoserIndex] = useState<number>((defaultWinner + 1) % 4);
  const [winnerIndices, setWinnerIndices] = useState<number[]>([defaultWinner]);
  const [activeWinnerIdx, setActiveWinnerIdx] = useState<number>(defaultWinner);

  const [handsByPlayer, setHandsByPlayer] = useState<Record<number, WinnerHandState>>(() => ({
    0: createInitialWinnerHand(game, 0, initialDraft),
    1: createInitialWinnerHand(game, 1, initialDraft),
    2: createInitialWinnerHand(game, 2, initialDraft),
    3: createInitialWinnerHand(game, 3, initialDraft),
  }));

  const [showFuHelper, setShowFuHelper] = useState(false);
  const [meldBuilderMode, setMeldBuilderMode] = useState<MeldType | null>(null);

  const activeHand = handsByPlayer[activeWinnerIdx];

  const updateActiveHand = (updater: (prev: WinnerHandState) => WinnerHandState) => {
    setHandsByPlayer((prev) => ({
      ...prev,
      [activeWinnerIdx]: updater(prev[activeWinnerIdx]),
    }));
  };

  const handleSelectMode = (tsumo: boolean) => {
    setIsTsumo(tsumo);
    if (tsumo && winnerIndices.length > 1) {
      setWinnerIndices([activeWinnerIdx]);
    } else if (!tsumo && winnerIndices.includes(loserIndex)) {
      const nextLoser = [0, 1, 2, 3].find((i) => !winnerIndices.includes(i)) ?? 0;
      setLoserIndex(nextLoser);
    }
  };

  const handleToggleWinner = (idx: number) => {
    if (isTsumo) {
      setWinnerIndices([idx]);
      setActiveWinnerIdx(idx);
      return;
    }
    if (idx === loserIndex) return;
    if (winnerIndices.includes(idx)) {
      if (winnerIndices.length === 1) return;
      const next = winnerIndices.filter((w) => w !== idx);
      setWinnerIndices(next);
      if (activeWinnerIdx === idx) setActiveWinnerIdx(next[0]);
    } else {
      setWinnerIndices([...winnerIndices, idx]);
      setActiveWinnerIdx(idx);
    }
  };

  const handleSelectLoser = (idx: number) => {
    setLoserIndex(idx);
    if (winnerIndices.includes(idx)) {
      const remaining = winnerIndices.filter((w) => w !== idx);
      const fallback = remaining.length > 0 ? remaining : [(idx + 1) % 4];
      setWinnerIndices(fallback);
      if (!fallback.includes(activeWinnerIdx)) {
        setActiveWinnerIdx(fallback[0]);
      }
    }
  };

  // Compute resolved SingleWinEntry for each winner
  const evaluatedEntries = useMemo(() => {
    return winnerIndices.map((wIdx) => {
      const h = handsByPlayer[wIdx];
      const isDealer = wIdx === game.dealerIndex;
      const seatWind = getPlayerSeatWind(game, wIdx);

      if (h.tab === 'quick') {
        const isYak = h.quickYakuman > 0;
        const entry: SingleWinEntry = {
          winnerIndex: wIdx,
          han: isYak ? h.quickYakuman * 13 : h.quickHan,
          fu: h.quickFu,
          yakumanCount: h.quickYakuman,
          yakuNames: isYak
            ? [h.quickYakuman > 1 ? `${h.quickYakuman}× Yakuman` : 'Yakuman']
            : [`${h.quickHan} Han ${h.quickFu} Fu`],
        };
        return { winnerIndex: wIdx, valid: true, reason: '', entry, analyzerResult: null };
      }

      if (h.tab === 'checklist') {
        const chosen = YAKU_CATALOG.filter((y) => h.selectedYakuIds.includes(y.id));
        const yakumanChosen = chosen.filter((y) => y.isYakuman);
        const totalDora = h.checklistDora + h.checklistAka + h.checklistUra;

        if (yakumanChosen.length > 0) {
          const mult = yakumanChosen.reduce((sum, y) => sum + (y.yakumanMultiplier ?? 1), 0);
          const effective = game.rules.doubleYakuman ? mult : 1;
          return {
            winnerIndex: wIdx,
            valid: true,
            reason: '',
            entry: {
              winnerIndex: wIdx,
              han: effective * 13,
              fu: 30,
              yakumanCount: effective,
              yakuNames: yakumanChosen.map((y) => y.name),
            },
            analyzerResult: null,
          };
        }

        const validYaku = chosen.filter((y) => {
          if (h.checklistOpen && y.hanOpen === 0) return false;
          if (y.id === 'tanyao' && h.checklistOpen && !game.rules.kuitan) return false;
          return true;
        });

        if (validYaku.length === 0) {
          return {
            winnerIndex: wIdx,
            valid: false,
            reason: 'Select at least one valid Yaku (Dora alone cannot win).',
            entry: { winnerIndex: wIdx, han: 1, fu: h.checklistFu, yakuNames: [] },
            analyzerResult: null,
          };
        }

        const yakuHan = validYaku.reduce(
          (sum, y) => sum + (h.checklistOpen ? y.hanOpen : y.hanClosed),
          0
        );
        const totalHan = yakuHan + totalDora;
        const effectiveFu = validYaku.some((y) => y.id === 'chiitoitsu')
          ? 25
          : validYaku.some((y) => y.id === 'pinfu') && isTsumo && !h.checklistOpen
            ? 20
            : h.checklistFu;

        const yakuNames = validYaku.map((y) => y.name);
        if (totalDora > 0) yakuNames.push(`Dora ${totalDora}`);

        return {
          winnerIndex: wIdx,
          valid: true,
          reason: '',
          entry: {
            winnerIndex: wIdx,
            han: totalHan,
            fu: effectiveFu,
            yakumanCount: 0,
            yakuNames,
            doraCount: totalDora,
          },
          analyzerResult: null,
        };
      }

      // Analyzer mode
      const winTile =
        h.winTileIndexInClosed >= 0 && h.winTileIndexInClosed < h.closedTiles.length
          ? h.closedTiles[h.winTileIndexInClosed]
          : h.closedTiles[h.closedTiles.length - 1];

      const evalRes = winTile
        ? evaluateWinningHand({
            closedTiles: h.closedTiles,
            calledMelds: h.calledMelds,
            winTile,
            isTsumo,
            seatWind,
            roundWind: game.roundWind === 'west' ? 'west' : game.roundWind,
            isDealer,
            honba: game.honba,
            riichiSticks: game.riichiSticks,
            doraIndicators: game.doraIndicators,
            uraDoraIndicators: h.uraDoraIndicators,
            extraDora: h.extraDora,
            flags: h.flags,
            rules: game.rules,
          })
        : null;

      if (!evalRes || !evalRes.valid) {
        return {
          winnerIndex: wIdx,
          valid: false,
          reason: evalRes?.error ?? 'Add tiles to form a complete 14-tile hand.',
          entry: { winnerIndex: wIdx, han: 1, fu: 30, yakuNames: [] },
          analyzerResult: evalRes,
        };
      }

      if (!evalRes.hasValidYaku) {
        return {
          winnerIndex: wIdx,
          valid: false,
          reason: 'Complete shape, but NO valid Yaku! (Dora alone cannot win.)',
          entry: { winnerIndex: wIdx, han: 0, fu: evalRes.fu, yakuNames: [] },
          analyzerResult: evalRes,
        };
      }

      const yakuNames = evalRes.yaku.map((y) => y.name);
      if (evalRes.totalDora > 0 && evalRes.yakumanCount === 0) {
        yakuNames.push(`Dora ${evalRes.totalDora}`);
      }

      return {
        winnerIndex: wIdx,
        valid: true,
        reason: '',
        entry: {
          winnerIndex: wIdx,
          han: evalRes.han,
          fu: evalRes.fu,
          yakumanCount: evalRes.yakumanCount,
          yakuNames,
          doraCount: evalRes.totalDora,
        },
        analyzerResult: evalRes,
      };
    });
  }, [winnerIndices, handsByPlayer, game, isTsumo]);

  const allValid = evaluatedEntries.every((e) => e.valid);
  const activeEval = evaluatedEntries.find((e) => e.winnerIndex === activeWinnerIdx) ?? evaluatedEntries[0];

  const payload: WinRecordPayload = {
    isTsumo,
    loserIndex: isTsumo ? undefined : loserIndex,
    winners: evaluatedEntries.map((e) => e.entry),
  };

  const preview = useMemo(() => previewWin(game, payload), [game, payload]);

  // Helper to compute guided Fu for checklist tab
  const applyGuidedFu = () => {
    const h = activeHand;
    if (h.selectedYakuIds.includes('chiitoitsu')) {
      updateActiveHand((p) => ({ ...p, checklistFu: 25 }));
      return;
    }
    const isPinfu = h.selectedYakuIds.includes('pinfu') && !h.checklistOpen;
    if (isPinfu && isTsumo) {
      updateActiveHand((p) => ({ ...p, checklistFu: 20 }));
      return;
    }
    let raw = 20;
    if (!h.checklistOpen && !isTsumo) raw += 10;
    if (isTsumo && !isPinfu) raw += 2;
    if (h.fuWait === 'kanchan' || h.fuWait === 'penchan' || h.fuWait === 'tanki') raw += 2;
    if (h.fuPair === 'single') raw += 2;
    if (h.fuPair === 'double') raw += 4;
    raw += h.fuOpenSimplePon * 2 + h.fuClosedSimplePon * 4 + h.fuOpenTermPon * 4 + h.fuClosedTermPon * 8;
    if (h.checklistOpen && raw === 20) raw = 22;
    const rounded = Math.min(110, Math.ceil(raw / 10) * 10);
    updateActiveHand((p) => ({ ...p, checklistFu: rounded }));
  };

  const expectedClosedCount = (4 - activeHand.calledMelds.length) * 3 + 2;
  const analyzerUsedTiles: TileId[] = [
    ...activeHand.closedTiles,
    ...activeHand.calledMelds.flatMap((m) => m.tiles),
  ];

  const handleAnalyzerPickTile = (tile: TileId) => {
    if (meldBuilderMode) {
      const idx = tileToIndex(tile);
      let meldTiles: TileId[] = [];
      if (meldBuilderMode === 'chi') {
        if (idx >= 27 || tileNumber(idx) > 7) return;
        meldTiles = [tile, indexToTile(idx + 1), indexToTile(idx + 2)];
      } else if (meldBuilderMode === 'pon') {
        meldTiles = [tile, indexToTile(idx), indexToTile(idx)];
      } else {
        meldTiles = [tile, indexToTile(idx), indexToTile(idx), indexToTile(idx)];
      }
      updateActiveHand((p) => {
        if (p.calledMelds.length >= 4) return p;
        const nextMelds = [...p.calledMelds, { type: meldBuilderMode, tiles: meldTiles }];
        const maxClosed = (4 - nextMelds.length) * 3 + 2;
        const trimmed = p.closedTiles.slice(0, maxClosed);
        return {
          ...p,
          calledMelds: nextMelds,
          closedTiles: trimmed,
          winTileIndexInClosed: trimmed.length - 1,
        };
      });
      setMeldBuilderMode(null);
      return;
    }

    updateActiveHand((p) => {
      const maxClosed = (4 - p.calledMelds.length) * 3 + 2;
      if (p.closedTiles.length >= maxClosed) return p;
      const next = [...p.closedTiles, tile];
      return {
        ...p,
        closedTiles: next,
        winTileIndexInClosed: next.length - 1,
      };
    });
  };

  const quickScorePreview = calculateScore({
    han: activeHand.quickYakuman > 0 ? activeHand.quickYakuman * 13 : activeHand.quickHan,
    fu: activeHand.quickFu,
    yakumanCount: activeHand.quickYakuman,
    isDealer: activeWinnerIdx === game.dealerIndex,
    isTsumo,
    honba: game.honba,
    riichiSticks: game.riichiSticks,
    rules: game.rules,
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[#d4a84b]/45 bg-[#0c221a] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 bg-[#081913] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Award className="h-5 w-5 text-[#f3c969]" />
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-[#f7f3e8]">Record Winning Hand</h2>
              <p className="text-[11px] text-emerald-200/60">
                Choose Tsumo or Ron, then score with Quick Han/Fu, Yaku Checklist, or 14-Tile Analyzer.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-emerald-200/70 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Win Type + Winner / Loser Selectors */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-white/10 bg-[#081a14] p-3.5 sm:grid-cols-3">
            {/* Win Type */}
            <div>
              <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-200/60">
                Win Method
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelectMode(false)}
                  className={`rounded-xl py-2 text-xs font-extrabold transition-all ${
                    !isTsumo
                      ? 'bg-[#d64045] text-white shadow'
                      : 'border border-white/10 bg-white/5 text-emerald-100/70 hover:bg-white/10'
                  }`}
                >
                  Ron (栄和)
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMode(true)}
                  className={`rounded-xl py-2 text-xs font-extrabold transition-all ${
                    isTsumo
                      ? 'bg-emerald-500 text-[#071a13] shadow'
                      : 'border border-white/10 bg-white/5 text-emerald-100/70 hover:bg-white/10'
                  }`}
                >
                  Tsumo (自摸)
                </button>
              </div>
            </div>

            {/* Winner(s) */}
            <div className={isTsumo ? 'sm:col-span-2' : ''}>
              <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#f3c969]">
                Winner {!isTsumo && '(Multi-Ron supported)'}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {game.players.map((p, idx) => {
                  const selected = winnerIndices.includes(idx);
                  const isLoser = !isTsumo && idx === loserIndex;
                  const wind = getPlayerSeatWind(game, idx);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={isLoser}
                      onClick={() => handleToggleWinner(idx)}
                      className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-left text-xs font-bold transition-all ${
                        selected
                          ? 'border-[#d4a84b] bg-[#d4a84b]/20 text-[#f7d98b]'
                          : 'border-white/10 bg-white/[0.04] text-emerald-100/75 hover:bg-white/10'
                      } disabled:opacity-30`}
                    >
                      <span className="font-jp text-sm">{WIND_KANJI[wind]}</span>
                      <span className="truncate">{p.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Loser (Ron only) */}
            {!isTsumo && (
              <div>
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-rose-300">
                  Dealt In (Loser)
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {game.players.map((p, idx) => {
                    const selected = loserIndex === idx;
                    const wind = getPlayerSeatWind(game, idx);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectLoser(idx)}
                        className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-left text-xs font-bold transition-all ${
                          selected
                            ? 'border-rose-400 bg-rose-500/25 text-rose-100'
                            : 'border-white/10 bg-white/[0.04] text-emerald-100/75 hover:bg-white/10'
                        }`}
                      >
                        <span className="font-jp text-sm">{WIND_KANJI[wind]}</span>
                        <span className="truncate">{p.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Multi-Ron winner switcher */}
          {winnerIndices.length > 1 && (
            <div className="flex items-center gap-2 rounded-xl border border-[#d4a84b]/35 bg-[#d4a84b]/10 p-2">
              <span className="px-2 text-xs font-bold text-[#f3c969]">Editing Hand For:</span>
              {winnerIndices.map((wIdx) => {
                const ev = evaluatedEntries.find((e) => e.winnerIndex === wIdx);
                return (
                  <button
                    key={wIdx}
                    type="button"
                    onClick={() => setActiveWinnerIdx(wIdx)}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold ${
                      activeWinnerIdx === wIdx
                        ? 'bg-[#d4a84b] text-[#091c15]'
                        : 'bg-white/10 text-white hover:bg-white/15'
                    }`}
                  >
                    {game.players[wIdx].name}
                    {ev?.valid ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* 3 Scoring Method Tabs */}
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-white/10 bg-[#081913] p-1.5">
            {(
              [
                { id: 'analyzer', label: '14-Tile Analyzer', icon: Sparkles },
                { id: 'checklist', label: 'Yaku Checklist', icon: ListChecks },
                { id: 'quick', label: 'Quick Han / Fu', icon: Zap },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => updateActiveHand((p) => ({ ...p, tab: id }))}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs sm:text-sm font-bold transition-all ${
                  activeHand.tab === id
                    ? 'bg-[#1a4636] text-[#f7d98b] ring-1 ring-[#d4a84b]/60 shadow'
                    : 'text-emerald-200/65 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* TAB 1: QUICK HAN / FU */}
          {activeHand.tab === 'quick' && (
            <div className="space-y-4 rounded-2xl border border-white/10 bg-[#081a14] p-4">
              {/* Limit Shortcuts */}
              <div>
                <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#f3c969]">
                  Limit Hands
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    { label: 'Mangan (5h)', han: 5, yak: 0 },
                    { label: 'Haneman (6h)', han: 6, yak: 0 },
                    { label: 'Baiman (8h)', han: 8, yak: 0 },
                    { label: 'Sanbaiman (11h)', han: 11, yak: 0 },
                    { label: 'Yakuman', han: 13, yak: 1 },
                    ...(game.rules.doubleYakuman ? [{ label: '2× Yakuman', han: 26, yak: 2 }] : []),
                  ].map((item) => {
                    const active =
                      (item.yak > 0 && activeHand.quickYakuman === item.yak) ||
                      (item.yak === 0 && activeHand.quickYakuman === 0 && activeHand.quickHan === item.han);
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() =>
                          updateActiveHand((p) => ({
                            ...p,
                            quickHan: item.han,
                            quickYakuman: item.yak,
                          }))
                        }
                        className={`rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                          active
                            ? 'border-[#d4a84b] bg-[#d4a84b] text-[#091c15]'
                            : 'border-white/12 bg-white/5 text-[#f5f1e6] hover:bg-white/10'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Han Grid */}
              <div>
                <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-emerald-200/65">
                  Han (翻)
                </div>
                <div className="grid grid-cols-5 sm:grid-cols-7 gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((han) => {
                    const active = activeHand.quickYakuman === 0 && activeHand.quickHan === han;
                    return (
                      <button
                        key={han}
                        type="button"
                        onClick={() =>
                          updateActiveHand((p) => ({ ...p, quickHan: han, quickYakuman: 0 }))
                        }
                        className={`rounded-xl border py-2 text-sm font-extrabold transition-all ${
                          active
                            ? 'border-[#d4a84b] bg-[#d4a84b]/25 text-[#f7d98b]'
                            : 'border-white/10 bg-white/[0.04] text-emerald-100/80 hover:bg-white/10'
                        }`}
                      >
                        {han === 13 ? '13+' : han}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Fu Grid (relevant for 1-4 han) */}
              {activeHand.quickYakuman === 0 && activeHand.quickHan <= 4 && (
                <div>
                  <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-emerald-200/65">
                    Fu (符)
                  </div>
                  <div className="grid grid-cols-6 sm:grid-cols-11 gap-1.5">
                    {FU_OPTIONS.map((fu) => {
                      const active = activeHand.quickFu === fu;
                      return (
                        <button
                          key={fu}
                          type="button"
                          onClick={() => updateActiveHand((p) => ({ ...p, quickFu: fu }))}
                          className={`rounded-xl border py-2 text-xs font-bold transition-all ${
                            active
                              ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                              : 'border-white/10 bg-white/[0.04] text-emerald-100/75 hover:bg-white/10'
                          }`}
                        >
                          {fu}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between rounded-xl border border-[#d4a84b]/30 bg-[#102e23] px-4 py-2.5 text-sm">
                <span className="font-semibold text-emerald-200/80">
                  {quickScorePreview.limitLabel || `${activeHand.quickHan} Han ${activeHand.quickFu} Fu`}
                </span>
                <span className="font-mono text-base font-black text-[#f3c969]">
                  {quickScorePreview.paymentSummary}
                </span>
              </div>
            </div>
          )}

          {/* TAB 2: YAKU CHECKLIST + FU HELPER */}
          {activeHand.tab === 'checklist' && (
            <div className="space-y-4 rounded-2xl border border-white/10 bg-[#081a14] p-4">
              {/* Hand Closed/Open + Dora Counters */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateActiveHand((p) => ({ ...p, checklistOpen: false }))}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                      !activeHand.checklistOpen
                        ? 'bg-[#d4a84b] text-[#091c15]'
                        : 'bg-white/5 text-emerald-100/75 hover:bg-white/10'
                    }`}
                  >
                    Closed (Menzen)
                  </button>
                  <button
                    type="button"
                    onClick={() => updateActiveHand((p) => ({ ...p, checklistOpen: true }))}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                      activeHand.checklistOpen
                        ? 'bg-[#d4a84b] text-[#091c15]'
                        : 'bg-white/5 text-emerald-100/75 hover:bg-white/10'
                    }`}
                  >
                    Open (Called)
                  </button>
                </div>

                {/* Dora steppers */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {(
                    [
                      ['Dora', 'checklistDora'],
                      ...(game.rules.akaDora ? [['Aka', 'checklistAka'] as const] : []),
                      ['Ura', 'checklistUra'],
                    ] as const
                  ).map(([label, key]) => (
                    <div
                      key={key}
                      className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0c241b] px-2 py-1"
                    >
                      <span className="font-semibold text-emerald-200/75">{label}</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveHand((p) => ({ ...p, [key]: Math.max(0, p[key] - 1) }))
                        }
                        className="h-5 w-5 rounded bg-white/10 font-bold hover:bg-white/20"
                      >
                        -
                      </button>
                      <span className="w-4 text-center font-mono font-bold text-[#f3c969]">
                        {activeHand[key]}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveHand((p) => ({ ...p, [key]: Math.min(12, p[key] + 1) }))
                        }
                        className="h-5 w-5 rounded bg-white/10 font-bold hover:bg-white/20"
                      >
                        +
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Yaku Groups */}
              {(
                [
                  ['Situational & 1 Han', ['situational', '1han']],
                  ['2 Han', ['2han']],
                  ['3–6 Han', ['3han', '6han']],
                  ['Yakuman', ['yakuman']],
                ] as const
              ).map(([groupTitle, cats]) => (
                <div key={groupTitle}>
                  <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-200/60">
                    {groupTitle}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {YAKU_CATALOG.filter((y) => (cats as readonly string[]).includes(y.category)).map(
                      (y) => {
                        const disabledByOpen =
                          (activeHand.checklistOpen && y.hanOpen === 0) ||
                          (y.id === 'tanyao' && activeHand.checklistOpen && !game.rules.kuitan);
                        const selected = activeHand.selectedYakuIds.includes(y.id) && !disabledByOpen;
                        const hanVal = activeHand.checklistOpen ? y.hanOpen : y.hanClosed;

                        return (
                          <button
                            key={y.id}
                            type="button"
                            disabled={disabledByOpen}
                            onClick={() =>
                              updateActiveHand((p) => {
                                const exists = p.selectedYakuIds.includes(y.id);
                                return {
                                  ...p,
                                  selectedYakuIds: exists
                                    ? p.selectedYakuIds.filter((id) => id !== y.id)
                                    : [...p.selectedYakuIds, y.id],
                                };
                              })
                            }
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-all ${
                              selected
                                ? y.isYakuman
                                  ? 'border-amber-300 bg-gradient-to-r from-[#d4a84b] to-[#c78624] text-[#091c15] font-extrabold'
                                  : 'border-[#d4a84b] bg-[#d4a84b]/20 text-[#f7d98b]'
                                : 'border-white/10 bg-white/[0.04] text-emerald-100/80 hover:bg-white/10'
                            } disabled:opacity-25 disabled:cursor-not-allowed`}
                          >
                            <span>{y.name}</span>
                            <span className="rounded bg-black/25 px-1 py-0.5 text-[10px] font-bold">
                              {y.isYakuman ? (y.yakumanMultiplier === 2 ? '2×Y' : 'YM') : `${hanVal}h`}
                            </span>
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>
              ))}

              {/* Fu Selector + Guided Helper */}
              <div className="rounded-xl border border-white/10 bg-[#0b2018] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#e6c473]">
                    Fu: <span className="font-mono text-sm text-white">{activeHand.checklistFu}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowFuHelper((v) => !v)}
                    className="text-xs font-semibold text-emerald-300 hover:underline"
                  >
                    {showFuHelper ? 'Hide Fu Helper' : 'Need help calculating Fu?'}
                  </button>
                </div>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {FU_OPTIONS.map((fu) => (
                    <button
                      key={fu}
                      type="button"
                      onClick={() => updateActiveHand((p) => ({ ...p, checklistFu: fu }))}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                        activeHand.checklistFu === fu
                          ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                          : 'border-white/10 bg-white/5 text-emerald-100/70'
                      }`}
                    >
                      {fu}
                    </button>
                  ))}
                </div>

                {showFuHelper && (
                  <div className="mt-3 space-y-2.5 border-t border-white/10 pt-3 text-xs">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-emerald-200/65">Wait Shape</label>
                        <select
                          value={activeHand.fuWait}
                          onChange={(e) =>
                            updateActiveHand((p) => ({
                              ...p,
                              fuWait: e.target.value as WinnerHandState['fuWait'],
                            }))
                          }
                          className="w-full rounded-lg border border-white/15 bg-[#081a14] px-2.5 py-1.5 text-white"
                        >
                          <option value="ryanmen">Two-sided / Ryanmen (+0)</option>
                          <option value="shanpon">Dual Pair / Shanpon (+0)</option>
                          <option value="kanchan">Middle / Kanchan (+2)</option>
                          <option value="penchan">Edge / Penchan (+2)</option>
                          <option value="tanki">Single Pair / Tanki (+2)</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-emerald-200/65">Value Pair</label>
                        <select
                          value={activeHand.fuPair}
                          onChange={(e) =>
                            updateActiveHand((p) => ({
                              ...p,
                              fuPair: e.target.value as WinnerHandState['fuPair'],
                            }))
                          }
                          className="w-full rounded-lg border border-white/15 bg-[#081a14] px-2.5 py-1.5 text-white"
                        >
                          <option value="none">Non-value pair (+0)</option>
                          <option value="single">Dragon / Seat / Round Wind (+2)</option>
                          <option value="double">Double Wind pair (+4)</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(
                        [
                          ['Open 2–8 Pon (+2)', 'fuOpenSimplePon'],
                          ['Closed 2–8 Pon (+4)', 'fuClosedSimplePon'],
                          ['Open 1/9/Z Pon (+4)', 'fuOpenTermPon'],
                          ['Closed 1/9/Z Pon (+8)', 'fuClosedTermPon'],
                        ] as const
                      ).map(([lbl, k]) => (
                        <div key={k} className="rounded-lg border border-white/10 bg-[#081a14] p-2">
                          <div className="text-[10px] text-emerald-200/65">{lbl}</div>
                          <div className="mt-1 flex items-center justify-between">
                            <button
                              type="button"
                              onClick={() =>
                                updateActiveHand((p) => ({ ...p, [k]: Math.max(0, p[k] - 1) }))
                              }
                              className="h-6 w-6 rounded bg-white/10 font-bold"
                            >
                              -
                            </button>
                            <span className="font-mono font-bold text-[#f3c969]">{activeHand[k]}</span>
                            <button
                              type="button"
                              onClick={() =>
                                updateActiveHand((p) => ({ ...p, [k]: Math.min(4, p[k] + 1) }))
                              }
                              className="h-6 w-6 rounded bg-white/10 font-bold"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={applyGuidedFu}
                      className="rounded-xl bg-emerald-500/25 border border-emerald-400/50 px-3 py-1.5 font-bold text-emerald-100 hover:bg-emerald-500/35"
                    >
                      Calculate & Apply Fu
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: 14-TILE HAND ANALYZER */}
          {activeHand.tab === 'analyzer' && (
            <div className="space-y-4 rounded-2xl border border-white/10 bg-[#081a14] p-4">
              {/* Current Hand Rack */}
              <div className="rounded-xl border border-[#d4a84b]/25 bg-[#0c241b] p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#f3c969]">
                    Closed Tiles ({activeHand.closedTiles.length}/{expectedClosedCount})
                    <span className="ml-2 font-normal text-emerald-200/65">
                      Tap a tile to mark Winning Tile • Double-click or use × to remove
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveHand((p) => {
                          const winT = p.closedTiles[p.winTileIndexInClosed];
                          const sorted = sortTiles(p.closedTiles);
                          return {
                            ...p,
                            closedTiles: sorted,
                            winTileIndexInClosed: winT ? sorted.lastIndexOf(winT) : sorted.length - 1,
                          };
                        })
                      }
                      className="rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-semibold text-emerald-100 hover:bg-white/10"
                    >
                      Sort
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveHand((p) => ({
                          ...p,
                          closedTiles: [],
                          calledMelds: [],
                          winTileIndexInClosed: -1,
                        }))
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3 w-3" /> Clear
                    </button>
                  </div>
                </div>

                {/* Tiles display */}
                <div className="flex min-h-[64px] flex-wrap items-end gap-1.5 py-1">
                  {activeHand.closedTiles.length === 0 && activeHand.calledMelds.length === 0 && (
                    <span className="text-xs text-emerald-200/45 py-3">
                      Tap tiles below to build your winning hand (or send directly from Personal Hand Tracker).
                    </span>
                  )}

                  {activeHand.closedTiles.map((tile, idx) => {
                    const isWin = idx === activeHand.winTileIndexInClosed;
                    return (
                      <div key={`${tile}-${idx}`} className="relative flex flex-col items-center">
                        {isWin && (
                          <span className="mb-0.5 rounded bg-[#d64045] px-1 text-[8px] font-extrabold uppercase text-white">
                            Win
                          </span>
                        )}
                        <MahjongTile
                          tile={tile}
                          size="sm"
                          selected={isWin}
                          onClick={() =>
                            updateActiveHand((p) => ({ ...p, winTileIndexInClosed: idx }))
                          }
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveHand((p) => {
                              const next = p.closedTiles.filter((_, i) => i !== idx);
                              const nextWinIdx =
                                idx < p.winTileIndexInClosed
                                  ? p.winTileIndexInClosed - 1
                                  : Math.min(p.winTileIndexInClosed, next.length - 1);
                              return {
                                ...p,
                                closedTiles: next,
                                winTileIndexInClosed: nextWinIdx,
                              };
                            })
                          }
                          className="mt-0.5 text-[10px] text-emerald-200/45 hover:text-rose-300"
                          title="Remove tile"
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}

                  {/* Called Melds */}
                  {activeHand.calledMelds.length > 0 && (
                    <div className="ml-2 flex flex-wrap items-end gap-2 border-l border-white/15 pl-2">
                      {activeHand.calledMelds.map((meld, mIdx) => (
                        <div
                          key={mIdx}
                          className="flex flex-col items-center rounded-lg border border-white/15 bg-black/25 p-1"
                        >
                          <div className="mb-0.5 flex w-full items-center justify-between gap-1 px-0.5 text-[9px] font-bold uppercase text-[#f3c969]">
                            <span>{meld.type.replace('_', ' ')}</span>
                            <button
                              type="button"
                              onClick={() =>
                                updateActiveHand((p) => ({
                                  ...p,
                                  calledMelds: p.calledMelds.filter((_, i) => i !== mIdx),
                                }))
                              }
                              className="text-rose-300 hover:text-rose-200"
                            >
                              ×
                            </button>
                          </div>
                          <div className="flex gap-0.5">
                            {meld.tiles.map((t, ti) => (
                              <MahjongTile
                                key={ti}
                                tile={meld.type === 'kan_closed' && (ti === 0 || ti === 3) ? 'back' : t}
                                size="xs"
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Add Called Meld Controls */}
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2.5">
                  <span className="text-[11px] font-semibold text-emerald-200/65">Add Called Meld:</span>
                  {(
                    [
                      ['chi', '+ Chi (pick lowest)'],
                      ['pon', '+ Pon'],
                      ['kan_open', '+ Open Kan'],
                      ['kan_closed', '+ Closed Kan'],
                    ] as const
                  ).map(([type, label]) => (
                    <button
                      key={type}
                      type="button"
                      disabled={activeHand.calledMelds.length >= 4}
                      onClick={() => setMeldBuilderMode(meldBuilderMode === type ? null : type)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold ${
                        meldBuilderMode === type
                          ? 'border-[#d4a84b] bg-[#d4a84b] text-[#091c15]'
                          : 'border-white/15 bg-white/5 text-emerald-100/80 hover:bg-white/10'
                      } disabled:opacity-35`}
                    >
                      <Plus className="h-3 w-3" />
                      {label.replace('+ ', '')}
                    </button>
                  ))}
                  {meldBuilderMode && (
                    <span className="text-[11px] font-bold text-[#f3c969]">
                      Tap a tile below to add {meldBuilderMode.replace('_', ' ')}
                    </span>
                  )}
                </div>
              </div>

              {/* Situational Flags & Extra Dora */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['riichi', 'Riichi'],
                      ['doubleRiichi', 'Double Riichi'],
                      ['ippatsu', 'Ippatsu'],
                      ...(isTsumo
                        ? ([
                            ['haitei', 'Haitei'],
                            ['rinshan', 'Rinshan'],
                            ['tenhou', 'Tenhou'],
                            ['chiihou', 'Chiihou'],
                          ] as const)
                        : ([
                            ['houtei', 'Houtei'],
                            ['chankan', 'Chankan'],
                          ] as const)),
                    ] as const
                  ).map(([key, label]) => {
                    const active = Boolean(activeHand.flags[key]);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() =>
                          updateActiveHand((p) => ({
                            ...p,
                            flags: { ...p.flags, [key]: !p.flags[key] },
                          }))
                        }
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                          active
                            ? 'border-[#d4a84b] bg-[#d4a84b]/25 text-[#f7d98b]'
                            : 'border-white/10 bg-white/5 text-emerald-100/70 hover:bg-white/10'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                {/* Extra Dora Stepper */}
                <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0b2119] px-2.5 py-1 text-xs">
                  <span className="text-emerald-200/75 font-semibold">Extra / Ura Dora</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveHand((p) => ({ ...p, extraDora: Math.max(0, p.extraDora - 1) }))
                    }
                    className="h-5 w-5 rounded bg-white/10 font-bold"
                  >
                    -
                  </button>
                  <span className="w-4 text-center font-mono font-bold text-[#f3c969]">
                    {activeHand.extraDora}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveHand((p) => ({ ...p, extraDora: Math.min(12, p.extraDora + 1) }))
                    }
                    className="h-5 w-5 rounded bg-white/10 font-bold"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Tile Picker */}
              <TilePicker
                onSelect={handleAnalyzerPickTile}
                usedTiles={analyzerUsedTiles}
                allowAka={game.rules.akaDora}
                tileSize="xs"
              />

              {/* Live Analyzer Output */}
              {activeEval.analyzerResult && (
                <div
                  className={`rounded-xl border p-3.5 ${
                    activeEval.valid
                      ? 'border-emerald-400/40 bg-emerald-950/50'
                      : 'border-amber-400/40 bg-amber-950/35'
                  }`}
                >
                  {!activeEval.valid ? (
                    <div className="flex items-start gap-2 text-xs text-amber-200">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                      <div>
                        <div className="font-bold">{activeEval.reason}</div>
                        {activeEval.analyzerResult.totalDora > 0 && (
                          <div className="mt-0.5 text-amber-200/75">
                            Dora detected: {activeEval.analyzerResult.totalDora} (Dora does not count as a Yaku).
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                          <span className="text-sm font-extrabold text-white">
                            {activeEval.analyzerResult.score.limitLabel
                              ? `${activeEval.analyzerResult.score.limitLabel} (${activeEval.analyzerResult.han} Han)`
                              : `${activeEval.analyzerResult.han} Han • ${activeEval.analyzerResult.fu} Fu`}
                          </span>
                        </div>
                        <span className="font-mono text-base font-black text-[#f3c969]">
                          {activeEval.analyzerResult.score.paymentSummary}
                        </span>
                      </div>

                      {/* Detected Yaku pills */}
                      <div className="flex flex-wrap gap-1.5">
                        {activeEval.analyzerResult.yaku.map((y, i) => (
                          <span
                            key={`${y.id}-${i}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#d4a84b]/40 bg-[#d4a84b]/15 px-2 py-0.5 text-xs font-bold text-[#f7d98b]"
                          >
                            <span className="font-jp">{y.kanji}</span>
                            <span>{y.name}</span>
                            <span className="opacity-75">
                              {y.isYakuman ? `${y.yakumanMultiplier}×YM` : `${y.han}h`}
                            </span>
                          </span>
                        ))}
                        {activeEval.analyzerResult.totalDora > 0 &&
                          activeEval.analyzerResult.yakumanCount === 0 && (
                            <span className="rounded-lg border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 text-xs font-bold text-rose-200">
                              Dora +{activeEval.analyzerResult.totalDora}
                              {activeEval.analyzerResult.akaDoraCount > 0 &&
                                ` (${activeEval.analyzerResult.akaDoraCount} Aka)`}
                            </span>
                          )}
                      </div>

                      {/* Itemized Fu Breakdown */}
                      {activeEval.analyzerResult.yakumanCount === 0 && (
                        <div className="rounded-lg bg-black/25 px-3 py-2 text-[11px] text-emerald-100/80">
                          <span className="font-bold text-emerald-300">Fu Breakdown: </span>
                          {activeEval.analyzerResult.fuBreakdown.items
                            .map((it) => `${it.label} (${it.fu})`)
                            .join(' + ')}
                          {' = '}
                          <strong>
                            {activeEval.analyzerResult.fuBreakdown.rawFu} → {activeEval.analyzerResult.fu} Fu
                          </strong>
                          {activeHand.closedTiles[activeHand.winTileIndexInClosed] && (
                            <span className="ml-2 text-emerald-200/60">
                              (Win tile: {getTileShortName(activeHand.closedTiles[activeHand.winTileIndexInClosed])})
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Validation error if checklist invalid */}
          {activeHand.tab === 'checklist' && !activeEval.valid && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-950/35 px-3.5 py-2.5 text-xs font-semibold text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              {activeEval.reason}
            </div>
          )}
        </div>

        {/* Live Payment Preview & Confirm Footer */}
        <div className="border-t border-white/10 bg-[#081913] px-4 py-3.5 sm:px-5">
          <div className="mb-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {game.players.map((p, idx) => {
              const d = preview.deltas[idx];
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs"
                >
                  <span className="truncate font-semibold text-emerald-100/80">{p.name}</span>
                  <span
                    className={`font-mono font-extrabold ${
                      d > 0 ? 'text-emerald-300' : d < 0 ? 'text-rose-400' : 'text-white/40'
                    }`}
                  >
                    {d > 0 ? `+${d.toLocaleString()}` : d.toLocaleString()}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] text-emerald-200/70">
              {preview.dealerRetains ? (
                <span>
                  <strong className="text-[#f3c969]">Renchan:</strong> Dealer stays • Honba →{' '}
                  {preview.nextHonba}
                </span>
              ) : (
                <span>
                  <strong className="text-emerald-300">Rotation:</strong> Dealership passes • Honba → 0
                </span>
              )}
              {game.riichiSticks > 0 && (
                <span className="ml-2 text-rose-300">
                  • {(game.riichiSticks * 1000).toLocaleString()} Riichi pot →{' '}
                  {game.players[preview.riichiWinnerIndex].name}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-white/15 px-4 py-2 text-xs sm:text-sm font-semibold text-emerald-100/80 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!allValid}
                onClick={() => onConfirm(payload)}
                className="rounded-xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] px-5 py-2 text-xs sm:text-sm font-extrabold text-[#091c15] shadow-lg hover:brightness-110 disabled:opacity-35 disabled:cursor-not-allowed"
              >
                Confirm Win
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
