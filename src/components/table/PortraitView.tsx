import React, { useState } from 'react';
import { Award, Scale, ShieldAlert, Sparkles, Undo2 } from 'lucide-react';
import {
  formatRoundLabel,
  getPlayerSeatWind,
  isAllLast,
  type GameState,
} from '../../engine/gameState';
import { doraTileFromIndicator, WIND_KANJI, WIND_LABEL } from '../../engine/tiles';
import { MahjongTile } from '../tiles/MahjongTile';
import { HonbaStickIcon, RiichiStickIcon } from '../tiles/TenbouStick';

interface PortraitViewProps {
  game: GameState;
  mySeatIndex?: number | null;
  onToggleRiichi: (playerIndex: number) => void;
  onOpenWin: (preselectedWinner?: number) => void;
  onOpenDraw: () => void;
  onOpenSpecial: () => void;
  onOpenDora: () => void;
  onUndo: () => void;
}

export const PortraitView: React.FC<PortraitViewProps> = ({
  game,
  mySeatIndex = null,
  onToggleRiichi,
  onOpenWin,
  onOpenDraw,
  onOpenSpecial,
  onOpenDora,
  onUndo,
}) => {
  const [deltaAnchor, setDeltaAnchor] = useState<number | null>(null);
  const roundLabel = formatRoundLabel(game.roundWind, game.roundNumber);
  const allLast = isAllLast(game);

  // Compute live rank (1..4) for each player
  const rankMap = new Map<number, number>();
  [...game.players]
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.id - b.id))
    .forEach((p, idx) => rankMap.set(p.id, idx + 1));

  const rankBadge = (rank: number) => {
    if (rank === 1) return { label: '1st', cls: 'bg-[#d4a84b]/25 text-[#f7d478] border-[#d4a84b]/50' };
    if (rank === 2) return { label: '2nd', cls: 'bg-slate-300/15 text-slate-200 border-slate-300/30' };
    if (rank === 3) return { label: '3rd', cls: 'bg-amber-700/20 text-amber-200/90 border-amber-500/30' };
    return { label: '4th', cls: 'bg-rose-500/15 text-rose-200 border-rose-400/30' };
  };

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-3.5 pb-4">
      {/* Round Status Banner */}
      <div className="felt-surface rounded-2xl border border-[#d4a84b]/35 p-4 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-jp text-3xl font-extrabold text-[#f3c969]">
                {roundLabel.kanji}
              </span>
              <span className="text-lg font-bold text-[#f5f1e6]">{roundLabel.english}</span>
              {allLast && !game.isFinished && (
                <span className="rounded-full border border-rose-400/50 bg-rose-500/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-rose-200">
                  All Last
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-emerald-200/65">
              {game.rules.name} • Dealer: <strong className="text-[#f3c969]">{game.players[game.dealerIndex].name}</strong>
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex flex-col items-center rounded-xl border border-white/10 bg-[#081a14]/80 px-3 py-1.5">
              <HonbaStickIcon className="w-11 h-2.5" />
              <span className="mt-0.5 text-xs font-bold text-[#f5f1e6]">{game.honba} Honba</span>
            </div>
            <div className="flex flex-col items-center rounded-xl border border-white/10 bg-[#081a14]/80 px-3 py-1.5">
              <RiichiStickIcon className="w-11 h-2.5" />
              <span className="mt-0.5 text-xs font-bold text-rose-200">
                {game.riichiSticks} ({(game.riichiSticks * 1000).toLocaleString()})
              </span>
            </div>
          </div>
        </div>

        {/* Dora Strip */}
        <div className="mt-3 flex items-center justify-between rounded-xl border border-white/10 bg-[#091c15]/80 px-3 py-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#f3c969]" />
            <span className="text-xs font-semibold text-[#e6c473]">Active Dora</span>
            {game.doraIndicators.length > 0 ? (
              <div className="flex items-center gap-1.5">
                {game.doraIndicators.map((ind, idx) => (
                  <MahjongTile key={`${ind}-${idx}`} tile={doraTileFromIndicator(ind)} size="xs" />
                ))}
              </div>
            ) : (
              <span className="text-xs text-emerald-200/45">None set</span>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenDora}
            className="rounded-lg border border-[#d4a84b]/35 bg-[#d4a84b]/10 px-2.5 py-1 text-xs font-semibold text-[#f3c969] hover:bg-[#d4a84b]/20"
          >
            {game.doraIndicators.length > 0 ? 'Edit' : 'Set Dora'}
          </button>
        </div>
      </div>

      {/* 4 Player Score Cards */}
      <div className="space-y-2.5">
        {game.players.map((player, idx) => {
          const seatWind = getPlayerSeatWind(game, idx);
          const isDealer = idx === game.dealerIndex;
          const rank = rankMap.get(player.id) ?? 1;
          const badge = rankBadge(rank);
          const isAnchor = deltaAnchor === idx;
          const diff =
            deltaAnchor !== null && deltaAnchor !== idx
              ? player.score - game.players[deltaAnchor].score
              : player.score - game.rules.startingPoints;

          return (
            <div
              key={player.id}
              className={`rounded-2xl border p-3.5 transition-all ${
                player.isRiichi
                  ? 'border-[#e05257] bg-[#2a1216]/90 riichi-glow'
                  : isDealer
                    ? 'border-[#d4a84b]/65 bg-[#133327]/95 shadow-[0_6px_24px_rgba(0,0,0,0.3)]'
                    : 'border-white/12 bg-[#0d251c]/90'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                {/* Left: Seat Wind & Info */}
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl font-jp shadow-inner ${
                      isDealer
                        ? 'bg-gradient-to-br from-[#e7c167] to-[#b58328] text-[#0b1f18]'
                        : 'border border-white/15 bg-white/10 text-[#f3e8c8]'
                    }`}
                  >
                    <span className="text-xl font-black leading-none">{WIND_KANJI[seatWind]}</span>
                    <span className="mt-0.5 font-sans text-[9px] font-bold uppercase leading-none opacity-80">
                      {WIND_LABEL[seatWind]}
                    </span>
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-base font-bold text-[#f7f3e8]">{player.name}</span>
                      {mySeatIndex === idx && (
                        <span className="rounded-md bg-[#d4a84b]/25 border border-[#d4a84b]/45 px-1.5 py-0.5 text-[10px] font-extrabold text-[#f3c969]">
                          You
                        </span>
                      )}
                      <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {isDealer && (
                        <span className="rounded-md bg-[#d64045] px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-white">
                          Dealer
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex items-center gap-2 text-xs">
                      {player.isRiichi ? (
                        <span className="inline-flex items-center gap-1.5 text-rose-300 font-semibold">
                          <RiichiStickIcon className="w-12 h-2.5" /> Riichi active
                        </span>
                      ) : (
                        <span className="text-emerald-200/55">
                          {deltaAnchor !== null && !isAnchor
                            ? `Diff vs ${game.players[deltaAnchor].name}: `
                            : 'vs start: '}
                          <span className={diff >= 0 ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                            {diff >= 0 ? '+' : ''}
                            {diff.toLocaleString()}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Score */}
                <button
                  type="button"
                  onClick={() => setDeltaAnchor(isAnchor ? null : idx)}
                  className={`rounded-xl px-3 py-1.5 text-right transition-colors ${
                    isAnchor ? 'bg-[#d4a84b]/20 ring-1 ring-[#d4a84b]' : 'hover:bg-white/5'
                  }`}
                >
                  <div
                    className={`font-mono text-2xl font-black tracking-tight ${
                      player.score < 0 ? 'text-rose-400' : 'text-[#fffaf0]'
                    }`}
                  >
                    {player.score.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-emerald-200/50">
                    {isAnchor ? 'Comparing' : 'Tap diff'}
                  </div>
                </button>
              </div>

              {/* Action Strip */}
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onToggleRiichi(idx)}
                  disabled={game.isFinished}
                  className={`flex-1 rounded-xl py-2 text-xs font-bold transition-all ${
                    player.isRiichi
                      ? 'bg-[#d64045] text-white hover:bg-[#e1555a]'
                      : 'border border-white/15 bg-white/5 text-[#f5f1e6] hover:border-[#d64045]/70 hover:bg-[#d64045]/20'
                  } disabled:opacity-40`}
                >
                  {player.isRiichi ? 'Cancel 立直 Riichi (+1,000)' : 'Declare 立直 Riichi (-1,000)'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenWin(idx)}
                  disabled={game.isFinished}
                  className="rounded-xl border border-[#d4a84b]/40 bg-[#d4a84b]/15 px-4 py-2 text-xs font-bold text-[#f3c969] hover:bg-[#d4a84b]/25 disabled:opacity-40"
                >
                  Win Hand
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Primary Action Bar */}
      <div className="grid grid-cols-2 gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => onOpenWin()}
          disabled={game.isFinished}
          className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] py-3.5 text-sm font-extrabold text-[#0b1f18] shadow-lg hover:brightness-110 disabled:opacity-40"
        >
          <Award className="h-4 w-4" />
          Record Win
        </button>
        <button
          type="button"
          onClick={onOpenDraw}
          disabled={game.isFinished}
          className="flex items-center justify-center gap-2 rounded-2xl border border-emerald-400/35 bg-emerald-500/15 py-3.5 text-sm font-bold text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-40"
        >
          <Scale className="h-4 w-4" />
          Exhaustive Draw
        </button>
        <button
          type="button"
          onClick={onOpenSpecial}
          disabled={game.isFinished}
          className="flex items-center justify-center gap-2 rounded-2xl border border-white/12 bg-white/5 py-3 text-xs font-semibold text-emerald-100/85 hover:bg-white/10 disabled:opacity-40"
        >
          <ShieldAlert className="h-4 w-4 text-amber-300" />
          Chombo / Abortive / Edit
        </button>
        <button
          type="button"
          onClick={onUndo}
          disabled={game.undoStack.length === 0}
          className="flex items-center justify-center gap-2 rounded-2xl border border-white/12 bg-white/5 py-3 text-xs font-semibold text-emerald-100/85 hover:bg-white/10 disabled:opacity-35"
        >
          <Undo2 className="h-4 w-4 text-[#f3c969]" />
          Undo Last ({game.undoStack.length})
        </button>
      </div>
    </div>
  );
};
