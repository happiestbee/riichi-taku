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
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-between gap-2.5 short-landscape:max-w-none short-landscape:gap-2">
      {/* Compact Single-Row Round, Sticks & Dora Bar */}
      <div className="felt-surface flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#d4a84b]/35 px-3.5 py-2.5 short-landscape:px-3 short-landscape:py-1.5 shadow-lg">
        <div className="flex items-center gap-2">
          <span className="font-jp text-2xl short-landscape:text-xl font-extrabold text-[#f3c969]">
            {roundLabel.kanji}
          </span>
          <span className="text-sm short-landscape:text-xs font-bold text-[#f5f1e6]">
            {roundLabel.english}
          </span>
          {allLast && !game.isFinished && (
            <span className="rounded-full border border-rose-400/50 bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-rose-200">
              All Last
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#081a14]/80 px-2 py-1 text-xs short-landscape:text-[11px] font-bold text-[#f5f1e6]"
            title={`${game.honba} Honba (+${game.honba * 300})`}
          >
            <HonbaStickIcon className="h-2 w-8" />
            <span className="font-mono">{game.honba}</span>
          </span>
          <span
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#081a14]/80 px-2 py-1 text-xs short-landscape:text-[11px] font-bold text-rose-200"
            title={`${game.riichiSticks} Riichi sticks (${(game.riichiSticks * 1000).toLocaleString()} pot)`}
          >
            <RiichiStickIcon className="h-2 w-8" />
            <span className="font-mono">{game.riichiSticks}</span>
          </span>

          <button
            type="button"
            onClick={onOpenDora}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d4a84b]/35 bg-[#081a14]/80 px-2.5 py-1 text-xs short-landscape:text-[11px] font-bold text-[#f3c969] hover:border-[#d4a84b]/65"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            {game.doraIndicators.length === 0 ? (
              <span>Dora</span>
            ) : (
              <div className="flex items-center gap-0.5">
                {game.doraIndicators.map((ind, idx) => (
                  <MahjongTile
                    key={`${ind}-${idx}`}
                    tile={doraTileFromIndicator(ind)}
                    size="xs"
                    className="!h-6 !w-4.5"
                  />
                ))}
              </div>
            )}
          </button>
        </div>
      </div>

      {/* 4 Player Score Cards — 2x2 grid on horizontal phones & tablets so all 4 are visible at once */}
      <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-2 short-landscape:grid-cols-2 short-landscape:gap-2">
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
              className={`flex flex-col justify-between rounded-2xl border p-3 short-landscape:p-2.5 transition-all ${
                player.isRiichi
                  ? 'border-[#e05257] bg-[#2a1216]/90 riichi-glow'
                  : isDealer
                    ? 'border-[#d4a84b]/65 bg-[#133327]/95 shadow-[0_6px_20px_rgba(0,0,0,0.28)]'
                    : 'border-white/12 bg-[#0d251c]/90'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                {/* Left: Wind + Name */}
                <div className="flex min-w-0 items-center gap-2.5">
                  <div
                    className={`flex h-10 w-10 short-landscape:h-9 short-landscape:w-9 shrink-0 flex-col items-center justify-center rounded-xl font-jp shadow-inner ${
                      isDealer
                        ? 'bg-gradient-to-br from-[#e7c167] to-[#b58328] text-[#0b1f18]'
                        : 'border border-white/15 bg-white/10 text-[#f3e8c8]'
                    }`}
                  >
                    <span className="text-lg short-landscape:text-base font-black leading-none">
                      {WIND_KANJI[seatWind]}
                    </span>
                    <span className="mt-0.5 font-sans text-[8px] font-bold uppercase leading-none opacity-80">
                      {WIND_LABEL[seatWind]}
                    </span>
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="truncate text-sm sm:text-base short-landscape:text-sm font-bold text-[#f7f3e8]">
                        {player.name}
                      </span>
                      {mySeatIndex === idx && (
                        <span className="shrink-0 rounded bg-[#d4a84b]/25 px-1 py-px text-[9px] font-extrabold text-[#f3c969]">
                          You
                        </span>
                      )}
                      <span className={`shrink-0 rounded border px-1 py-px text-[9px] font-bold ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {isDealer && (
                        <span className="shrink-0 rounded bg-[#d64045] px-1 py-px text-[9px] font-extrabold uppercase text-white">
                          Oya
                        </span>
                      )}
                    </div>

                    <div className="mt-0.5 text-[11px]">
                      {player.isRiichi ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-rose-300">
                          <RiichiStickIcon className="h-2 w-10" /> Riichi
                        </span>
                      ) : (
                        <span className="text-emerald-200/55">
                          {deltaAnchor !== null && !isAnchor
                            ? `vs ${game.players[deltaAnchor].name}: `
                            : ''}
                          <span className={diff >= 0 ? 'font-semibold text-emerald-300' : 'font-semibold text-rose-300'}>
                            {diff >= 0 ? `+${diff.toLocaleString()}` : diff.toLocaleString()}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Score (tap to compare diffs) */}
                <button
                  type="button"
                  onClick={() => setDeltaAnchor(isAnchor ? null : idx)}
                  className={`shrink-0 rounded-xl px-2.5 py-1 text-right transition-colors ${
                    isAnchor ? 'bg-[#d4a84b]/20 ring-1 ring-[#d4a84b]' : 'hover:bg-white/5'
                  }`}
                  title="Tap to compare point differences"
                >
                  <div
                    className={`font-mono text-2xl short-landscape:text-xl font-black tracking-tight leading-tight ${
                      player.score < 0 ? 'text-rose-400' : 'text-[#fffaf0]'
                    }`}
                  >
                    {player.score.toLocaleString()}
                  </div>
                  {isAnchor && (
                    <div className="text-[9px] font-bold uppercase text-[#f3c969]">Comparing</div>
                  )}
                </button>
              </div>

              {/* Compact Action Strip */}
              <div className="mt-2.5 short-landscape:mt-1.5 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onToggleRiichi(idx)}
                  disabled={game.isFinished}
                  className={`flex-1 rounded-xl py-1.5 short-landscape:py-1 text-xs short-landscape:text-[11px] font-bold transition-all ${
                    player.isRiichi
                      ? 'bg-[#d64045] text-white hover:bg-[#e1555a]'
                      : 'border border-white/15 bg-white/5 text-[#f5f1e6] hover:border-[#d64045]/70 hover:bg-[#d64045]/20'
                  } disabled:opacity-40`}
                >
                  {player.isRiichi ? 'Cancel 立直' : '立直 Riichi'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenWin(idx)}
                  disabled={game.isFinished}
                  className="rounded-xl border border-[#d4a84b]/40 bg-[#d4a84b]/15 px-3.5 py-1.5 short-landscape:py-1 text-xs short-landscape:text-[11px] font-bold text-[#f3c969] hover:bg-[#d4a84b]/25 disabled:opacity-40"
                >
                  Win
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Primary Action Bar — single horizontal row on landscape & wide screens */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 short-landscape:grid-cols-4 short-landscape:gap-1.5">
        <button
          type="button"
          onClick={() => onOpenWin()}
          disabled={game.isFinished}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] py-2.5 short-landscape:py-1.5 text-xs sm:text-sm font-extrabold text-[#0b1f18] shadow hover:brightness-110 disabled:opacity-40"
        >
          <Award className="h-4 w-4" />
          Win
        </button>
        <button
          type="button"
          onClick={onOpenDraw}
          disabled={game.isFinished}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 py-2.5 short-landscape:py-1.5 text-xs sm:text-sm font-bold text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-40"
        >
          <Scale className="h-4 w-4" />
          Draw
        </button>
        <button
          type="button"
          onClick={onOpenSpecial}
          disabled={game.isFinished}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/5 py-2.5 short-landscape:py-1.5 text-xs font-semibold text-emerald-100/85 hover:bg-white/10 disabled:opacity-40"
        >
          <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
          More
        </button>
        <button
          type="button"
          onClick={onUndo}
          disabled={game.undoStack.length === 0}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/5 py-2.5 short-landscape:py-1.5 text-xs font-semibold text-emerald-100/85 hover:bg-white/10 disabled:opacity-35"
        >
          <Undo2 className="h-3.5 w-3.5 text-[#f3c969]" />
          Undo{game.undoStack.length > 0 ? ` (${game.undoStack.length})` : ''}
        </button>
      </div>
    </div>
  );
};
