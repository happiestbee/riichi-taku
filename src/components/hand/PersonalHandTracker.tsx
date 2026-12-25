import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Award,
  Camera,
  CheckCircle2,
  Eye,
  History,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  formatRoundLabel,
  getPlayerSeatWind,
  type GameState,
} from '../../engine/gameState';
import type { MeldType } from '../../engine/handDecomposer';
import { analyzePersonalHand } from '../../engine/shanten';
import {
  indexToTile,
  tileNumber,
  tileToIndex,
  WIND_KANJI,
  WIND_LABEL,
  type TileId,
} from '../../engine/tiles';
import type { PersonalHandState } from '../../store/useHandStore';
import type { WinAnalyzerDraft } from '../scoring/WinModal';
import { MahjongTile } from '../tiles/MahjongTile';
import { TilePicker } from '../tiles/TilePicker';
import { CameraScannerModal } from '../vision/CameraScannerModal';

interface PersonalHandTrackerProps {
  game: GameState;
  hand: PersonalHandState;
  onSetSeat: (idx: number) => void;
  onToggleAutoSort: () => void;
  onDrawTile: (tile: TileId) => void;
  onDiscardAt: (idx: number) => void;
  onRemoveAt: (idx: number) => void;
  onAddMeld: (type: MeldType, tiles: TileId[], calledTile?: TileId) => void;
  onRemoveMeld: (idx: number) => void;
  onLoadSample: (tiles: TileId[]) => void;
  onUndo: () => void;
  onClearHand: (archiveRoundLabel?: string) => void;
  onSendToWinScorer: (draft: WinAnalyzerDraft) => void;
}

const SAMPLE_HAND: TileId[] = [
  '2m', '3m', '4m', '4p', '5p', '6p', '3s', '4s', '6s', '7s', '8s', '5m', '5m',
];

export const PersonalHandTracker: React.FC<PersonalHandTrackerProps> = ({
  game,
  hand,
  onSetSeat,
  onToggleAutoSort,
  onDrawTile,
  onDiscardAt,
  onRemoveAt,
  onAddMeld,
  onRemoveMeld,
  onLoadSample,
  onUndo,
  onClearHand,
  onSendToWinScorer,
}) => {
  const [subTab, setSubTab] = useState<'play' | 'timeline' | 'archive'>('play');
  const [callMode, setCallMode] = useState<MeldType | null>(null);
  const [showTileLabels, setShowTileLabels] = useState(false);
  const [showCameraModal, setShowCameraModal] = useState(false);

  const expectedReady = (4 - hand.calledMelds.length) * 3 + 1;
  const expectedDrawn = expectedReady + 1;
  const isSetupMode = hand.discards.length === 0 && hand.closedTiles.length < expectedReady;
  const isDrawnState = hand.closedTiles.length === expectedDrawn;
  const isReadyState = hand.closedTiles.length === expectedReady;

  const visibleTiles: TileId[] = useMemo(
    () => [
      ...hand.closedTiles,
      ...hand.calledMelds.flatMap((m) => m.tiles),
      ...hand.discards,
      ...game.doraIndicators,
    ],
    [hand.closedTiles, hand.calledMelds, hand.discards, game.doraIndicators]
  );

  const analysis = useMemo(() => {
    if (hand.closedTiles.length !== expectedReady && hand.closedTiles.length !== expectedDrawn) {
      return null;
    }
    return analyzePersonalHand(
      hand.closedTiles,
      hand.calledMelds.length,
      hand.discards,
      visibleTiles
    );
  }, [hand.closedTiles, hand.calledMelds.length, hand.discards, visibleTiles, expectedReady, expectedDrawn]);

  const seatWind = getPlayerSeatWind(game, hand.seatPlayerIndex);
  const roundLabel = formatRoundLabel(game.roundWind, game.roundNumber);

  const handleTilePick = (tile: TileId) => {
    if (callMode) {
      const idx = tileToIndex(tile);
      let tiles: TileId[] = [];
      if (callMode === 'chi') {
        if (idx >= 27 || tileNumber(idx) > 7) return;
        tiles = [tile, indexToTile(idx + 1), indexToTile(idx + 2)];
      } else if (callMode === 'pon') {
        tiles = [tile, indexToTile(idx), indexToTile(idx)];
      } else {
        tiles = [tile, indexToTile(idx), indexToTile(idx), indexToTile(idx)];
      }
      onAddMeld(callMode, tiles, callMode === 'kan_closed' ? undefined : tile);
      setCallMode(null);
      return;
    }
    onDrawTile(tile);
  };

  const handleSendToScorer = (winTileOverride?: TileId, tsumo = true) => {
    let tilesToScore = [...hand.closedTiles];
    let winTile = winTileOverride ?? hand.lastDrawnTile ?? tilesToScore[tilesToScore.length - 1];
    if (winTileOverride && tilesToScore.length === expectedReady) {
      tilesToScore = [...tilesToScore, winTileOverride];
    }
    onSendToWinScorer({
      winnerIndex: hand.seatPlayerIndex,
      closedTiles: tilesToScore,
      calledMelds: hand.calledMelds,
      winTile,
      isTsumo: tsumo,
    });
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 pb-6">
      {/* Header / Seat Sync Bar */}
      <div className="felt-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#d4a84b]/35 p-4 shadow-xl">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-extrabold text-[#f7f3e8]">Personal Hand Tracker</h2>
            <span className="rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-200">
              {roundLabel.english}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-emerald-200/65">
            Track draws & discards privately for live Shanten, Tenpai waits, Furiten alerts, and instant scoring.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Seat selector */}
          <div className="flex items-center gap-1.5 rounded-xl border border-white/12 bg-[#081a14] px-2.5 py-1.5 text-xs">
            <span className="text-emerald-200/60">My Seat:</span>
            <select
              value={hand.seatPlayerIndex}
              onChange={(e) => onSetSeat(Number(e.target.value))}
              className="bg-transparent font-bold text-[#f3c969] outline-none"
            >
              {game.players.map((p, idx) => {
                const w = getPlayerSeatWind(game, idx);
                return (
                  <option key={p.id} value={idx} className="bg-[#0b2018] text-white">
                    {WIND_KANJI[w]} {p.name} ({WIND_LABEL[w]})
                  </option>
                );
              })}
            </select>
          </div>

          {/* Live Local Camera Scanner Trigger */}
          <button
            type="button"
            onClick={() => setShowCameraModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] px-3.5 py-1.5 text-xs font-extrabold text-[#091c15] shadow hover:brightness-110"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>Camera Scan</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-white/10 bg-[#081a14] p-1">
          {(
            [
              { id: 'play', label: 'Live Hand', icon: Sparkles },
              { id: 'timeline', label: `Turn Log (${hand.timeline.length})`, icon: History },
              { id: 'archive', label: `Saved Hands (${hand.pastHands.length})`, icon: Archive },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                subTab === id
                  ? 'bg-[#1a4636] text-[#f7d98b] ring-1 ring-[#d4a84b]/50'
                  : 'text-emerald-200/65 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTileLabels((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
              showTileLabels
                ? 'border-[#d4a84b]/60 bg-[#d4a84b]/20 text-[#f3c969]'
                : 'border-white/12 bg-white/5 text-emerald-100/75'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            Tile Labels
          </button>
          <button
            type="button"
            onClick={onUndo}
            disabled={hand.undoStack.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-emerald-100/85 hover:bg-white/10 disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
          <button
            type="button"
            onClick={() => onClearHand(`${roundLabel.english} (${WIND_LABEL[seatWind]})`)}
            disabled={hand.closedTiles.length === 0 && hand.discards.length === 0 && hand.calledMelds.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-35"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            New Hand
          </button>
        </div>
      </div>

      {/* SUBTAB: LIVE HAND */}
      {subTab === 'play' && (
        <div className="space-y-4">
          {/* LIVE INTELLIGENCE BANNER (Shanten / Waits / Furiten / Discard Suggestions) */}
          <div className="rounded-2xl border border-[#d4a84b]/30 bg-[#0a2018] p-4 shadow-lg">
            {!analysis ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-[#f7f3e8]">
                    Build Your Starting {expectedReady}-Tile Hand ({hand.closedTiles.length}/{expectedReady})
                  </div>
                  <p className="mt-0.5 text-xs text-emerald-200/65">
                    Tap tiles below to mirror your physical rack. Live Shanten, Waits, and Furiten alerts activate automatically at {expectedReady} tiles.
                  </p>
                </div>
                {hand.closedTiles.length === 0 && (
                  <button
                    type="button"
                    onClick={() => onLoadSample(SAMPLE_HAND)}
                    className="rounded-xl border border-[#d4a84b]/40 bg-[#d4a84b]/15 px-3 py-1.5 text-xs font-bold text-[#f3c969] hover:bg-[#d4a84b]/25"
                  >
                    Load Example Tenpai Hand
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {/* Status Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {analysis.isComplete ? (
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#e5bd5d] to-[#c78f28] px-3 py-1.5 text-sm font-black text-[#091c15]">
                        <CheckCircle2 className="h-4 w-4" />
                        COMPLETE HAND! (Tsumo Ready)
                      </span>
                    ) : analysis.isTenpai ? (
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-sm font-black text-[#061b12]">
                        <Sparkles className="h-4 w-4" />
                        TENPAI! ({analysis.totalUkeire} tiles left)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#d4a84b]/40 bg-[#d4a84b]/15 px-3 py-1 text-sm font-extrabold text-[#f7d98b]">
                        {analysis.shanten}-Shanten
                        {isReadyState && (
                          <span className="text-xs font-normal text-emerald-200/80">
                            • {analysis.totalUkeire} improving tiles
                          </span>
                        )}
                      </span>
                    )}

                    {analysis.isFuriten && (
                      <span className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400 bg-rose-600/30 px-3 py-1 text-xs font-extrabold text-rose-100">
                        <AlertTriangle className="h-4 w-4 text-rose-300" />
                        FURITEN (Cannot Ron — Tsumo Only)
                      </span>
                    )}
                  </div>

                  {/* Quick Send to Win Scorer */}
                  {analysis.isComplete && (
                    <button
                      type="button"
                      onClick={() => handleSendToScorer(undefined, true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] px-4 py-2 text-xs font-extrabold text-[#091c15] shadow hover:brightness-110"
                    >
                      <Award className="h-4 w-4" />
                      Score This Win →
                    </button>
                  )}
                </div>

                {/* Winning Waits (when 13 tiles & Tenpai) */}
                {isReadyState && analysis.isTenpai && analysis.waits.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                      Winning Waits (Tap a wait tile to score Ron immediately):
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {analysis.waits.map((w) => {
                        const isFuriTile = analysis.furitenTiles.includes(w.tile);
                        return (
                          <button
                            key={w.tile}
                            type="button"
                            onClick={() => handleSendToScorer(w.tile, false)}
                            className={`flex flex-col items-center rounded-xl border p-1.5 transition-all hover:scale-105 ${
                              isFuriTile
                                ? 'border-rose-400/70 bg-rose-950/50'
                                : 'border-emerald-400/45 bg-emerald-950/45'
                            }`}
                          >
                            <MahjongTile tile={w.tile} size="xs" showLabel={showTileLabels} />
                            <span
                              className={`mt-1 text-[10px] font-extrabold ${
                                w.remaining === 0
                                  ? 'text-rose-300'
                                  : isFuriTile
                                    ? 'text-rose-200'
                                    : 'text-emerald-200'
                              }`}
                            >
                              {w.remaining} left
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Improving Tiles (when 13 tiles & shanten >= 1) */}
                {isReadyState && !analysis.isTenpai && analysis.ukeire.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-emerald-200/70">
                      Helpful Draws (reduce Shanten to {analysis.shanten - 1}):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {analysis.ukeire.slice(0, 14).map((u) => (
                        <div key={u.tile} className="flex flex-col items-center">
                          <MahjongTile tile={u.tile} size="xs" showLabel={showTileLabels} />
                          <span className="mt-0.5 text-[9px] font-bold text-emerald-200/70">×{u.remaining}</span>
                        </div>
                      ))}
                      {analysis.ukeire.length > 14 && (
                        <span className="self-center text-xs text-emerald-200/55">
                          +{analysis.ukeire.length - 14} more
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Best Discard Suggestions (when 14 tiles / just drew) */}
                {isDrawnState && analysis.discardSuggestions.length > 0 && (
                  <div className="space-y-1.5 border-t border-white/10 pt-2.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#f3c969]">
                      Best Discards (Tap a tile in your rack below to discard):
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {analysis.discardSuggestions.slice(0, 3).map((sug) => (
                        <div
                          key={sug.discard}
                          className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#081a14] p-2"
                        >
                          <MahjongTile tile={sug.discard} size="xs" showLabel={showTileLabels} />
                          <div className="min-w-0 text-xs">
                            <div className="font-bold text-[#f7f3e8]">
                              {sug.resultingShanten === 0
                                ? '→ Tenpai!'
                                : `→ ${sug.resultingShanten}-Shanten`}
                            </div>
                            <div className="text-[11px] text-emerald-300 font-semibold">
                              {sug.totalUkeire} tiles ({sug.ukeireTiles.length} types)
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* MY TILE RACK (Closed Hand + Called Melds) */}
          <div className="felt-surface rounded-2xl border border-[#d4a84b]/30 p-4 shadow-xl">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#f3c969]">
                  My Rack ({hand.closedTiles.length} tiles)
                </span>
                <span className="rounded-md bg-black/30 px-2 py-0.5 text-[11px] font-semibold text-emerald-200/80">
                  {isSetupMode
                    ? 'Tap tile to remove'
                    : isDrawnState
                      ? 'Tap a tile to DISCARD'
                      : 'Tap a tile below to DRAW'}
                </span>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-emerald-200/75">
                <input
                  type="checkbox"
                  checked={hand.autoSort}
                  onChange={onToggleAutoSort}
                  className="accent-[#d4a84b]"
                />
                Auto-sort
              </label>
            </div>

            {/* Tiles Rack */}
            <div className="flex min-h-[74px] flex-wrap items-end gap-1.5 rounded-xl border border-white/10 bg-black/25 p-3">
              {hand.closedTiles.length === 0 ? (
                <span className="py-3 text-xs text-emerald-200/45">
                  Empty rack — select your starting 13 tiles from the tray below.
                </span>
              ) : (
                hand.closedTiles.map((tile, idx) => {
                  const isNewlyDrawn =
                    isDrawnState && idx === hand.closedTiles.length - 1 && hand.lastDrawnTile === tile;
                  const isTopDiscard =
                    isDrawnState &&
                    analysis?.discardSuggestions[0]?.discard === tile &&
                    !analysis.isComplete;

                  return (
                    <div
                      key={`${tile}-${idx}`}
                      className={`flex flex-col items-center ${isNewlyDrawn ? 'ml-3' : ''}`}
                    >
                      {isNewlyDrawn && (
                        <span className="mb-0.5 rounded bg-emerald-500 px-1 text-[8px] font-black uppercase text-[#061b12]">
                          Draw
                        </span>
                      )}
                      <MahjongTile
                        tile={tile}
                        size="md"
                        highlight={isTopDiscard ? 'gold' : isNewlyDrawn ? 'emerald' : 'none'}
                        showLabel={showTileLabels}
                        onClick={() => (isSetupMode ? onRemoveAt(idx) : onDiscardAt(idx))}
                      />
                    </div>
                  );
                })
              )}

              {/* Called Melds */}
              {hand.calledMelds.length > 0 && (
                <div className="ml-auto flex flex-wrap items-end gap-2 border-l border-white/15 pl-3">
                  {hand.calledMelds.map((meld, mIdx) => (
                    <div
                      key={mIdx}
                      className="flex flex-col items-center rounded-lg border border-white/15 bg-[#081a14]/80 p-1.5"
                    >
                      <div className="mb-1 flex w-full items-center justify-between gap-2 text-[9px] font-bold uppercase text-[#f3c969]">
                        <span>{meld.type.replace('_', ' ')}</span>
                        <button
                          type="button"
                          onClick={() => onRemoveMeld(mIdx)}
                          className="text-rose-300 hover:text-rose-200"
                          title="Remove meld"
                        >
                          <Trash2 className="h-3 w-3" />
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

            {/* Call Controls (Chi / Pon / Kan) */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-emerald-200/65">Call Meld:</span>
              {(
                [
                  ['chi', 'Chi (pick lowest)'],
                  ['pon', 'Pon'],
                  ['kan_open', 'Open Kan'],
                  ['kan_closed', 'Closed Kan'],
                ] as const
              ).map(([type, label]) => (
                <button
                  key={type}
                  type="button"
                  disabled={hand.calledMelds.length >= 4}
                  onClick={() => setCallMode(callMode === type ? null : type)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                    callMode === type
                      ? 'border-[#d4a84b] bg-[#d4a84b] text-[#091c15]'
                      : 'border-white/12 bg-white/5 text-emerald-100/80 hover:bg-white/10'
                  } disabled:opacity-35`}
                >
                  <Plus className="h-3 w-3" />
                  {label}
                </button>
              ))}
              {callMode && (
                <span className="text-xs font-bold text-[#f3c969]">
                  Tap tile below to declare {callMode.replace('_', ' ')}
                </span>
              )}
            </div>
          </div>

          {/* MY DISCARD RIVER (Kawa — 6 tiles per row like real Riichi!) */}
          <div className="rounded-2xl border border-white/12 bg-[#091c15] p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-200/70">
                My Discard River (Kawa • {hand.discards.length} discards)
              </span>
              {analysis?.isFuriten && (
                <span className="text-xs font-bold text-rose-300">
                  Highlighted tiles cause Furiten
                </span>
              )}
            </div>
            {hand.discards.length === 0 ? (
              <p className="text-xs text-emerald-200/45">No discards yet this hand.</p>
            ) : (
              <div className="grid max-w-md grid-cols-6 gap-1.5">
                {hand.discards.map((tile, idx) => {
                  const causesFuriten = analysis?.furitenTiles.includes(tile) ?? false;
                  return (
                    <MahjongTile
                      key={`${tile}-${idx}`}
                      tile={tile}
                      size="xs"
                      highlight={causesFuriten ? 'red' : 'none'}
                      showLabel={showTileLabels}
                    />
                  );
                })}
              </div>
            )}
          </div>

          {/* DRAW / INPUT TRAY */}
          <div className="rounded-2xl border border-white/12 bg-[#091c15] p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#f3c969]">
                {callMode
                  ? `Select Tile for ${callMode.replace('_', ' ')}`
                  : isSetupMode
                    ? `Tap Tiles to Add Starting Hand (${hand.closedTiles.length}/${expectedReady})`
                    : isDrawnState
                      ? 'Discard a tile from your rack above before drawing next'
                      : 'Tap Drawn Tile'}
              </span>
            </div>
            <div className={isDrawnState && !callMode ? 'opacity-45 pointer-events-none' : ''}>
              <TilePicker
                onSelect={handleTilePick}
                usedTiles={visibleTiles}
                allowAka={game.rules.akaDora}
                tileSize="sm"
                showLabels={showTileLabels}
              />
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB: TURN-BY-TURN TIMELINE */}
      {subTab === 'timeline' && (
        <div className="rounded-2xl border border-white/12 bg-[#091c15] p-4 space-y-2.5">
          {hand.timeline.length === 0 ? (
            <p className="py-6 text-center text-sm text-emerald-200/50">
              Your draw & discard timeline will appear here as you play the hand.
            </p>
          ) : (
            [...hand.timeline].reverse().map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2"
              >
                <div className="flex items-center gap-3">
                  <span className="rounded-md bg-white/10 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-200">
                    T{entry.turn}
                  </span>
                  <span
                    className={`text-xs font-extrabold uppercase ${
                      entry.action === 'draw'
                        ? 'text-emerald-300'
                        : entry.action === 'discard'
                          ? 'text-rose-300'
                          : 'text-[#f3c969]'
                    }`}
                  >
                    {entry.detail ?? entry.action}
                  </span>
                  <div className="flex gap-1">
                    {entry.tiles.map((t, i) => (
                      <MahjongTile key={i} tile={t} size="xs" />
                    ))}
                  </div>
                </div>
                <span className="text-[10px] text-emerald-200/45">
                  {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* SUBTAB: ARCHIVED PAST HANDS */}
      {subTab === 'archive' && (
        <div className="space-y-3">
          {hand.pastHands.length === 0 ? (
            <div className="rounded-2xl border border-white/12 bg-[#091c15] p-8 text-center text-sm text-emerald-200/50">
              Completed hands archived with "New Hand" will be saved here for post-game review.
            </div>
          ) : (
            hand.pastHands.map((arch) => (
              <div
                key={arch.id}
                className="rounded-2xl border border-white/12 bg-[#091c15] p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-[#f3c969]">{arch.roundLabel}</span>
                  <span className="text-xs text-emerald-200/60">{arch.turnCount} turns</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {arch.closedTiles.map((t, i) => (
                    <MahjongTile key={i} tile={t} size="xs" />
                  ))}
                </div>
                {arch.discards.length > 0 && (
                  <div className="border-t border-white/10 pt-2">
                    <div className="mb-1 text-[10px] uppercase text-emerald-200/50">Discards</div>
                    <div className="flex flex-wrap gap-1">
                      {arch.discards.map((t, i) => (
                        <MahjongTile key={i} tile={t} size="xs" />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
      {showCameraModal && (
        <CameraScannerModal
          closedTiles={hand.closedTiles}
          calledMeldCount={hand.calledMelds.length}
          visibleTiles={visibleTiles}
          allowAka={game.rules.akaDora}
          onDrawTile={onDrawTile}
          onDiscardTile={onDiscardAt}
          onReplaceHandFromRackScan={onLoadSample}
          onUndoHand={onUndo}
          onClose={() => setShowCameraModal(false)}
        />
      )}
    </div>
  );
};
