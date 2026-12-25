import React, { useEffect, useState } from 'react';
import { Award, Scale, ShieldAlert, Sparkles } from 'lucide-react';
import {
  formatRoundLabel,
  getPlayerSeatWind,
  isAllLast,
  type GameState,
} from '../../engine/gameState';
import { doraTileFromIndicator, WIND_KANJI, WIND_LABEL } from '../../engine/tiles';
import { MahjongTile } from '../tiles/MahjongTile';
import { HonbaStickIcon, RiichiStickIcon } from '../tiles/TenbouStick';

interface CompassViewProps {
  game: GameState;
  mySeatIndex?: number | null;
  onToggleRiichi: (playerIndex: number) => void;
  onOpenWin: (preselectedWinner?: number) => void;
  onOpenDraw: () => void;
  onOpenSpecial: () => void;
  onOpenDora: () => void;
}

export const CompassView: React.FC<CompassViewProps> = ({
  game,
  mySeatIndex = null,
  onToggleRiichi,
  onOpenWin,
  onOpenDraw,
  onOpenSpecial,
  onOpenDora,
}) => {
  const [deltaAnchor, setDeltaAnchor] = useState<number | null>(null);

  useEffect(() => {
    if (deltaAnchor === null) return;
    const timer = window.setTimeout(() => setDeltaAnchor(null), 5000);
    return () => window.clearTimeout(timer);
  }, [deltaAnchor]);

  const roundLabel = formatRoundLabel(game.roundWind, game.roundNumber);
  const allLast = isAllLast(game);

  const renderSeatCard = (playerIndex: number, compact = false) => {
    const player = game.players[playerIndex];
    const seatWind = getPlayerSeatWind(game, playerIndex);
    const isDealer = playerIndex === game.dealerIndex;
    const isMe = mySeatIndex === playerIndex;
    const isAnchor = deltaAnchor === playerIndex;
    const delta =
      deltaAnchor !== null && deltaAnchor !== playerIndex
        ? player.score - game.players[deltaAnchor].score
        : null;

    return (
      <div
        className={`relative flex flex-col items-center rounded-2xl border transition-all select-none ${
          player.isRiichi
            ? 'border-[#e05257] bg-[#2a1216]/90 riichi-glow'
            : isDealer
              ? 'border-[#d4a84b]/75 bg-[#173a2c]/95 shadow-[0_0_24px_rgba(212,168,75,0.16)]'
              : 'border-white/15 bg-[#0d271e]/90'
        } ${
          compact
            ? 'w-[220px] px-2.5 py-1.5 sm:w-[264px] sm:px-3 sm:py-2 short-landscape:w-[196px] short-landscape:px-2 short-landscape:py-1'
            : 'w-full max-w-[290px] sm:max-w-[312px] px-3 py-2 sm:px-3.5 sm:py-2.5 short-landscape:max-w-[260px] short-landscape:px-2.5 short-landscape:py-1'
        }`}
      >
        {/* Active Riichi Stick along the inner table edge */}
        {player.isRiichi && (
          <div className="mb-1 short-landscape:mb-0.5 flex items-center gap-1.5">
            <RiichiStickIcon className="w-12 sm:w-14 h-2.5" />
            <span className="text-[9px] font-extrabold uppercase tracking-widest text-rose-300">
              Riichi
            </span>
          </div>
        )}

        <div className="flex w-full items-center justify-between gap-1.5 sm:gap-2">
          {/* Wind + Name */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <div
              className={`relative flex shrink-0 items-center justify-center rounded-xl font-jp font-extrabold shadow-inner ${
                compact
                  ? 'h-8 w-8 text-base sm:h-9 sm:w-9 sm:text-lg short-landscape:h-6 short-landscape:w-6 short-landscape:text-sm short-landscape:rounded-lg'
                  : 'h-8 w-8 sm:h-9 sm:w-9 text-base sm:text-lg short-landscape:h-7 short-landscape:w-7 short-landscape:text-sm short-landscape:rounded-lg'
              } ${
                isDealer
                  ? 'bg-gradient-to-br from-[#e2b95b] to-[#b58328] text-[#0c1d16]'
                  : 'bg-white/10 text-[#f3e8c8] border border-white/15'
              }`}
              title={`${WIND_LABEL[seatWind]}${isDealer ? ' (Dealer)' : ''}`}
            >
              {WIND_KANJI[seatWind]}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                <span className="truncate text-xs sm:text-sm short-landscape:text-xs font-bold text-[#f7f3e8] leading-tight">
                  {player.name}
                </span>
                {isMe && (
                  <span className="shrink-0 rounded bg-[#d4a84b]/25 px-1 py-px text-[8px] font-extrabold text-[#f3c969]">
                    You
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 text-[9px] sm:text-[10px] text-emerald-200/65 leading-tight mt-0.5 short-landscape:mt-0">
                {isDealer ? (
                  <span className="rounded bg-[#d64045] px-1 py-px text-[8px] font-extrabold uppercase tracking-wider text-white">
                    Oya
                  </span>
                ) : null}
                <span>{WIND_LABEL[seatWind]}</span>
              </div>
            </div>
          </div>

          {/* Score (tap for differentials) */}
          <button
            type="button"
            onClick={() => setDeltaAnchor(isAnchor ? null : playerIndex)}
            className={`shrink-0 rounded-xl px-1.5 sm:px-2 py-0.5 text-right transition-colors ${
              isAnchor ? 'bg-[#d4a84b]/25 ring-1 ring-[#d4a84b]' : 'hover:bg-white/5'
            }`}
            title="Tap to compare score differences"
          >
            <div
              className={`font-mono font-black tracking-tight leading-tight ${
                compact
                  ? 'text-lg sm:text-2xl short-landscape:text-base'
                  : 'text-xl sm:text-2xl short-landscape:text-lg'
              } ${player.score < 0 ? 'text-rose-400' : 'text-[#fffaf0]'}`}
            >
              {delta !== null
                ? `${delta >= 0 ? '+' : ''}${delta.toLocaleString()}`
                : player.score.toLocaleString()}
            </div>
            {(isAnchor || delta !== null) && (
              <div className="text-[8px] sm:text-[9px] uppercase tracking-wider text-[#f3c969]/85">
                {isAnchor ? 'Comparing' : `vs ${game.players[deltaAnchor!].name}`}
              </div>
            )}
          </button>
        </div>

        {/* Bottom quick actions on seat */}
        <div className="mt-1.5 sm:mt-2 short-landscape:mt-1 flex w-full items-center gap-1.5">
          <button
            type="button"
            onClick={() => onToggleRiichi(playerIndex)}
            disabled={game.isFinished}
            className={`flex-1 rounded-lg px-2 py-1 short-landscape:py-0.5 text-[11px] short-landscape:text-[10px] font-bold transition-all ${
              player.isRiichi
                ? 'bg-[#d64045] text-white hover:bg-[#e2555a]'
                : 'border border-white/15 bg-white/5 text-[#f5f1e6] hover:border-[#d64045]/70 hover:bg-[#d64045]/20'
            } disabled:opacity-40`}
          >
            {player.isRiichi ? 'Cancel 立直' : '立直 Riichi'}
          </button>
          <button
            type="button"
            onClick={() => onOpenWin(playerIndex)}
            disabled={game.isFinished}
            className="rounded-lg border border-[#d4a84b]/35 bg-[#d4a84b]/15 px-2.5 py-1 short-landscape:py-0.5 text-[11px] short-landscape:text-[10px] font-bold text-[#f3c969] hover:bg-[#d4a84b]/25 disabled:opacity-40"
          >
            Win
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="felt-surface relative flex h-full min-h-[520px] sm:min-h-[580px] short-landscape:min-h-0 short-landscape:flex-1 w-full flex-col justify-between overflow-hidden rounded-3xl short-landscape:rounded-2xl border border-[#d4a84b]/25 p-2 sm:p-4 short-landscape:p-1.5 shadow-2xl">
      {/* Decorative subtle table rail corners */}
      <div className="pointer-events-none absolute inset-2.5 sm:inset-3 short-landscape:hidden rounded-2xl border border-[#d4a84b]/12" />

      {/* 3-Row Compass Layout */}
      <div className="relative z-10 grid h-full flex-1 grid-cols-[84px_1fr_84px] sm:grid-cols-[minmax(120px,19%)_1fr_minmax(120px,19%)] short-landscape:grid-cols-[76px_1fr_76px] grid-rows-[auto_1fr_auto] items-center gap-1.5 sm:gap-2 short-landscape:gap-1">
        {/* TOP SEAT — Player 2 (Toimen, rotated 180°) */}
        <div className="col-span-3 flex justify-center">
          <div className="rotate-180">{renderSeatCard(2)}</div>
        </div>

        {/* LEFT SEAT — Player 3 (Kamicha, rotated +90°) */}
        <div className="flex h-full items-center justify-center overflow-visible">
          <div className="rotate-90">{renderSeatCard(3, true)}</div>
        </div>

        {/* CENTER HUB */}
        <div className="flex flex-col items-center justify-center px-0.5 sm:px-1">
          <div className="w-full max-w-[290px] short-landscape:max-w-[340px] rounded-2xl sm:rounded-3xl short-landscape:rounded-2xl border border-[#d4a84b]/45 bg-[#081b14]/92 p-2.5 sm:p-4 short-landscape:px-3 short-landscape:py-2 text-center shadow-[0_12px_40px_rgba(0,0,0,0.55)] backdrop-blur-md">
            {/* Round Wind & Number + inline sticks on short-landscape */}
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <span className="font-jp text-xl sm:text-3xl short-landscape:text-xl font-extrabold tracking-wide text-[#f3c969]">
                {roundLabel.kanji}
              </span>
              <span className="hidden short-landscape:inline text-[11px] font-bold text-emerald-100/80">
                {roundLabel.english}
              </span>
              {allLast && !game.isFinished && (
                <span className="rounded-full bg-rose-500/20 border border-rose-400/50 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wider text-rose-200">
                  All Last
                </span>
              )}
            </div>
            <div className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider sm:tracking-widest text-emerald-200/70 short-landscape:hidden">
              {roundLabel.english} • {game.rules.gameLength === 'hanchan' ? 'Hanchan' : 'East'}
            </div>

            {/* Honba & Riichi Sticks */}
            <div className="mt-2 sm:mt-3 short-landscape:mt-1.5 grid grid-cols-2 gap-1.5 sm:gap-2 rounded-xl border border-white/10 bg-white/[0.04] p-1.5 sm:p-2 short-landscape:py-1">
              <div className="flex flex-col short-landscape:flex-row short-landscape:justify-center items-center gap-0.5 sm:gap-1 short-landscape:gap-1.5">
                <HonbaStickIcon className="w-10 sm:w-12 short-landscape:w-8 h-2.5" />
                <div className="text-[11px] sm:text-xs font-bold text-[#f5f1e6]">
                  {game.honba} <span className="text-[9px] font-normal text-emerald-200/65 short-landscape:hidden">Honba</span>
                </div>
                <div className="text-[9px] text-emerald-200/50 short-landscape:hidden">+{game.honba * 300}</div>
              </div>
              <div className="flex flex-col short-landscape:flex-row short-landscape:justify-center items-center gap-0.5 sm:gap-1 short-landscape:gap-1.5 border-l border-white/10">
                <RiichiStickIcon className="w-10 sm:w-12 short-landscape:w-8 h-2.5" />
                <div className="text-[11px] sm:text-xs font-bold text-[#f5f1e6]">
                  {game.riichiSticks} <span className="text-[9px] font-normal text-emerald-200/65 short-landscape:hidden">Riichi</span>
                </div>
                <div className="text-[9px] text-rose-300/80 short-landscape:hidden">
                  {(game.riichiSticks * 1000).toLocaleString()}
                </div>
              </div>
            </div>

            {/* Live Dora Indicator strip */}
            <button
              type="button"
              onClick={onOpenDora}
              className="mt-2 sm:mt-2.5 short-landscape:mt-1.5 flex w-full items-center justify-between rounded-xl border border-white/10 bg-[#0d271e]/80 px-2 sm:px-2.5 py-1.5 short-landscape:py-1 hover:border-[#d4a84b]/50 transition-colors"
            >
              <span className="flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-[#e6c473]">
                <Sparkles className="h-3 w-3" />
                Dora
              </span>
              {game.doraIndicators.length === 0 ? (
                <span className="text-[10px] text-emerald-200/50">Tap to set</span>
              ) : (
                <div className="flex items-center gap-1">
                  {game.doraIndicators.map((ind, i) => (
                    <MahjongTile
                      key={`${ind}-${i}`}
                      tile={doraTileFromIndicator(ind)}
                      size="xs"
                      className="short-landscape:!h-6 short-landscape:!w-4.5"
                    />
                  ))}
                </div>
              )}
            </button>

            {/* Primary Round Actions */}
            <div className="mt-2 sm:mt-3 short-landscape:mt-1.5 grid grid-cols-2 short-landscape:grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onOpenWin()}
                disabled={game.isFinished}
                className="flex items-center justify-center gap-1 rounded-xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] px-2 py-1.5 sm:px-3 sm:py-2 short-landscape:py-1 text-xs sm:text-sm short-landscape:text-xs font-extrabold text-[#0b1f18] shadow-md hover:brightness-110 disabled:opacity-40 whitespace-nowrap"
              >
                <Award className="h-3.5 w-3.5" />
                Win
              </button>
              <button
                type="button"
                onClick={onOpenDraw}
                disabled={game.isFinished}
                className="flex items-center justify-center gap-1 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-2 py-1.5 sm:px-3 sm:py-2 short-landscape:py-1 text-xs sm:text-sm short-landscape:text-xs font-bold text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-40 whitespace-nowrap"
              >
                <Scale className="h-3.5 w-3.5" />
                Draw
              </button>
              <button
                type="button"
                onClick={onOpenSpecial}
                disabled={game.isFinished}
                className="hidden short-landscape:flex items-center justify-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2 py-1 text-xs font-semibold text-emerald-100/75 hover:bg-white/10 disabled:opacity-40 whitespace-nowrap"
              >
                <ShieldAlert className="h-3 w-3 shrink-0 text-amber-300" />
                More
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenSpecial}
              disabled={game.isFinished}
              className="mt-1.5 sm:mt-2 short-landscape:hidden flex w-full items-center justify-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2 py-1.5 text-[10px] sm:text-[11px] font-semibold text-emerald-100/75 hover:bg-white/10 disabled:opacity-40 whitespace-nowrap"
            >
              <ShieldAlert className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0 text-amber-300" />
              <span className="sm:hidden">Chombo / More</span>
              <span className="hidden sm:inline">Chombo / Abortive / Adjust</span>
            </button>
          </div>
        </div>

        {/* RIGHT SEAT — Player 1 (Shimocha, rotated -90°) */}
        <div className="flex h-full items-center justify-center overflow-visible">
          <div className="-rotate-90">{renderSeatCard(1, true)}</div>
        </div>

        {/* BOTTOM SEAT — Player 0 (Jicha, rotated 0°) */}
        <div className="col-span-3 flex justify-center">
          <div>{renderSeatCard(0)}</div>
        </div>
      </div>
    </div>
  );
};
