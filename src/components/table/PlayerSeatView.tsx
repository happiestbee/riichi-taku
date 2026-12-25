import React, { useEffect, useState } from 'react';
import {
  Award,
  Check,
  Eye,
  EyeOff,
  Pencil,
  RotateCw,
  Scale,
  ShieldAlert,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import {
  formatRoundLabel,
  getPlayerSeatWind,
  isAllLast,
  type GameState,
} from '../../engine/gameState';
import { doraTileFromIndicator, WIND_KANJI, WIND_LABEL } from '../../engine/tiles';
import { MahjongTile } from '../tiles/MahjongTile';
import { HonbaStickIcon, RiichiStickIcon } from '../tiles/TenbouStick';

interface PlayerSeatViewProps {
  game: GameState;
  mySeatIndex: number;
  myNickname: string;
  isRoomSynced: boolean;
  onSelectSeat: (seatIndex: number) => void;
  onUpdateNickname: (nickname: string) => void;
  onToggleRiichi: (playerIndex: number) => void;
  onOpenWin: (preselectedWinner?: number) => void;
  onOpenDraw: () => void;
  onOpenSpecial: () => void;
  onOpenDora: () => void;
  onUndo: () => void;
}

export const PlayerSeatView: React.FC<PlayerSeatViewProps> = ({
  game,
  mySeatIndex,
  myNickname,
  isRoomSynced,
  onSelectSeat,
  onUpdateNickname,
  onToggleRiichi,
  onOpenWin,
  onOpenDraw,
  onOpenSpecial,
  onOpenDora,
  onUndo,
}) => {
  const safeSeatIndex = mySeatIndex >= 0 && mySeatIndex < game.players.length ? mySeatIndex : 0;
  const player = game.players[safeSeatIndex];
  const seatWind = getPlayerSeatWind(game, safeSeatIndex);
  const isDealer = safeSeatIndex === game.dealerIndex;
  const roundLabel = formatRoundLabel(game.roundWind, game.roundNumber);
  const allLast = isAllLast(game);

  const [isFlipped, setIsFlipped] = useState(false);
  const [diffMode, setDiffMode] = useState<'start' | 'leader'>('start');
  const [showOtherScores, setShowOtherScores] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(myNickname || player.name);

  useEffect(() => {
    if (!editingName) {
      setDraftName(myNickname || player.name);
    }
  }, [myNickname, player.name, editingName]);

  const sortedPlayers = [...game.players].sort((a, b) =>
    b.score !== a.score ? b.score - a.score : a.id - b.id
  );
  const rank = sortedPlayers.findIndex((p) => p.id === player.id) + 1;
  const rankBadge =
    rank === 1
      ? { label: '1st', cls: 'bg-[#d4a84b]/25 text-[#f7d478] border-[#d4a84b]/55' }
      : rank === 2
        ? { label: '2nd', cls: 'bg-slate-300/15 text-slate-200 border-slate-300/35' }
        : rank === 3
          ? { label: '3rd', cls: 'bg-amber-700/25 text-amber-200 border-amber-500/35' }
          : { label: '4th', cls: 'bg-rose-500/20 text-rose-200 border-rose-400/35' };

  const diffVsStart = player.score - game.rules.startingPoints;
  const leaderDiff =
    rank === 1
      ? player.score - (sortedPlayers[1]?.score ?? player.score)
      : player.score - sortedPlayers[0].score;
  const activeDiff = diffMode === 'start' ? diffVsStart : leaderDiff;
  const activeDiffLabel =
    diffMode === 'start'
      ? 'vs start'
      : rank === 1
        ? `over ${sortedPlayers[1]?.name ?? '2nd'}`
        : `to ${sortedPlayers[0].name}`;

  const handleSaveNickname = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftName.trim().slice(0, 18);
    if (trimmed) {
      onUpdateNickname(trimmed);
    }
    setEditingName(false);
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center short-landscape:max-w-none">
      {/* Unified Solo Tabletop Placard — fits 100% on horizontal phones with zero scroll */}
      <div
        className={`felt-surface relative flex flex-1 flex-col justify-between gap-3 rounded-3xl border p-4 sm:p-5 short-landscape:gap-2.5 short-landscape:rounded-2xl short-landscape:p-3 shadow-2xl transition-all ${
          player.isRiichi
            ? 'border-[#e05257] bg-[#2a1216]/90 riichi-glow'
            : isDealer
              ? 'border-[#d4a84b]/80 shadow-[0_0_28px_rgba(212,168,75,0.18)]'
              : 'border-[#d4a84b]/35'
        } ${isFlipped ? 'rotate-180' : ''}`}
      >
        {/* Top Slim Context Bar: Round • Honba • Riichi Pot • Dora • Peek • Flip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5 short-landscape:pb-2">
          <div className="flex items-center gap-2.5">
            <div className="flex items-baseline gap-1.5">
              <span className="font-jp text-xl sm:text-2xl short-landscape:text-lg font-black text-[#f3c969]">
                {roundLabel.kanji}
              </span>
              <span className="text-xs font-bold text-emerald-100/80">{roundLabel.english}</span>
              {allLast && !game.isFinished && (
                <span className="rounded-full border border-rose-400/50 bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-rose-200">
                  All Last
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <span
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#081a14]/80 px-2 py-1 text-[11px] font-bold text-[#f5f1e6]"
                title={`${game.honba} Honba (+${game.honba * 300})`}
              >
                <HonbaStickIcon className="h-2 w-7" />
                <span className="font-mono">{game.honba}</span>
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#081a14]/80 px-2 py-1 text-[11px] font-bold text-rose-200"
                title={`${game.riichiSticks} Riichi sticks (${(game.riichiSticks * 1000).toLocaleString()} pot)`}
              >
                <RiichiStickIcon className="h-2 w-7" />
                <span className="font-mono">{game.riichiSticks}</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Inline Compact Dora Button */}
            <button
              type="button"
              onClick={onOpenDora}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#081a14]/80 px-2 py-1 text-[11px] font-bold text-[#e6c473] hover:border-[#d4a84b]/50"
              title="Set active Dora indicators"
            >
              <Sparkles className="h-3 w-3 shrink-0" />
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

            <button
              type="button"
              onClick={() => setShowOtherScores((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition-colors ${
                showOtherScores
                  ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/12 bg-white/5 text-emerald-100/70 hover:bg-white/10'
              }`}
              title="Peek at all 4 players' scores"
            >
              {showOtherScores ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">Peek</span>
            </button>

            <button
              type="button"
              onClick={() => setIsFlipped((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition-colors ${
                isFlipped
                  ? 'border-[#d4a84b] bg-[#d4a84b]/25 text-[#f7d98b]'
                  : 'border-white/12 bg-white/5 text-emerald-100/70 hover:bg-white/10'
              }`}
              title="Rotate placard 180° to face outward"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Flip</span>
            </button>
          </div>
        </div>

        {/* Main 2-Column Cockpit (side-by-side in landscape/tablet, clean stack in portrait) */}
        <div className="grid flex-1 grid-cols-1 items-center gap-4 md:grid-cols-[1fr_248px] short-landscape:grid-cols-[1fr_236px] short-landscape:gap-3">
          {/* LEFT: Giant Wind + Nickname + Oversized Score */}
          <div className="flex flex-col justify-center gap-3 short-landscape:gap-2">
            {/* Identity Row */}
            <div className="flex items-center gap-3.5 short-landscape:gap-3">
              <div
                className={`flex h-20 w-20 sm:h-24 sm:w-24 short-landscape:h-[76px] short-landscape:w-[76px] shrink-0 flex-col items-center justify-center rounded-2xl font-jp shadow-xl ${
                  isDealer
                    ? 'bg-gradient-to-br from-[#eed07f] via-[#d9ac4c] to-[#a97820] text-[#091c15] ring-2 ring-[#f7dfa0]/60'
                    : 'border-2 border-[#d4a84b]/40 bg-[#081a14]/90 text-[#f7ebd0]'
                }`}
              >
                <span className="text-4xl sm:text-5xl short-landscape:text-4xl font-black leading-none">
                  {WIND_KANJI[seatWind]}
                </span>
                <span className="mt-1 font-sans text-[10px] font-black uppercase tracking-[0.16em] opacity-85">
                  {WIND_LABEL[seatWind]}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold ${rankBadge.cls}`}>
                    {rankBadge.label}
                  </span>
                  {isDealer && (
                    <span className="rounded-md bg-[#d64045] px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
                      親 Oya
                    </span>
                  )}
                  {player.isRiichi && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-rose-400/60 bg-rose-600/35 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-rose-100">
                      <RiichiStickIcon className="h-2 w-8" />
                      立直
                    </span>
                  )}
                  {isRoomSynced && (
                    <span className="text-[10px] font-semibold text-emerald-300/75">• Synced</span>
                  )}
                </div>

                {editingName ? (
                  <form onSubmit={handleSaveNickname} className="mt-1.5 flex items-center gap-1.5">
                    <input
                      type="text"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      placeholder="Your nickname"
                      maxLength={18}
                      autoFocus
                      className="w-36 sm:w-44 rounded-lg border border-[#d4a84b] bg-[#081a14] px-2.5 py-1 text-sm font-bold text-[#f7f3e8] outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-emerald-500 p-1.5 text-[#071c14] hover:bg-emerald-400"
                      title="Save nickname"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingName(false)}
                      className="rounded-lg bg-white/10 p-1.5 text-emerald-100 hover:bg-white/20"
                      title="Cancel"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </form>
                ) : (
                  <div className="mt-1 flex items-center gap-1.5">
                    <span className="truncate text-2xl sm:text-3xl short-landscape:text-2xl font-black tracking-tight text-[#fffaf0]">
                      {player.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftName(myNickname || player.name);
                        setEditingName(true);
                      }}
                      className="shrink-0 rounded-lg p-1 text-emerald-200/55 hover:bg-white/10 hover:text-[#f3c969]"
                      title="Edit nickname"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Oversized Score Readout */}
            <button
              type="button"
              onClick={() => setDiffMode((m) => (m === 'start' ? 'leader' : 'start'))}
              className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-2xl border border-white/10 bg-[#081a14]/75 px-4 py-3.5 short-landscape:px-3.5 short-landscape:py-2.5 text-left transition-colors hover:border-[#d4a84b]/45"
              title="Tap to switch score differential"
            >
              <span
                className={`font-mono text-5xl sm:text-6xl short-landscape:text-5xl font-black tracking-tight leading-none ${
                  player.score < 0 ? 'text-rose-400' : 'text-[#fffaf0]'
                }`}
              >
                {player.score.toLocaleString()}
              </span>
              <span className="text-xs sm:text-sm font-bold">
                <span className={activeDiff >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                  {activeDiff >= 0 ? `+${activeDiff.toLocaleString()}` : activeDiff.toLocaleString()}
                </span>
                <span className="ml-1 font-medium text-emerald-200/55">{activeDiffLabel}</span>
              </span>
            </button>
          </div>

          {/* RIGHT: Clean Action Controls + Inline Seat Selector */}
          <div className="flex flex-col gap-2 short-landscape:gap-1.5">
            <button
              type="button"
              onClick={() => onToggleRiichi(safeSeatIndex)}
              disabled={game.isFinished}
              className={`w-full rounded-xl py-3 short-landscape:py-2 text-sm font-extrabold transition-all shadow ${
                player.isRiichi
                  ? 'bg-[#d64045] text-white hover:bg-[#e1555a]'
                  : 'border border-rose-400/35 bg-rose-500/15 text-[#f7f3e8] hover:border-[#d64045] hover:bg-[#d64045]/30'
              } disabled:opacity-40`}
            >
              {player.isRiichi ? 'Cancel 立直 (+1,000)' : '立直 Riichi (-1,000)'}
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onOpenWin(safeSeatIndex)}
                disabled={game.isFinished}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] py-2.5 short-landscape:py-2 text-xs sm:text-sm font-extrabold text-[#0b1f18] shadow hover:brightness-110 disabled:opacity-40"
              >
                <Award className="h-3.5 w-3.5" />
                Win
              </button>
              <button
                type="button"
                onClick={onOpenDraw}
                disabled={game.isFinished}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 py-2.5 short-landscape:py-2 text-xs sm:text-sm font-bold text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-40"
              >
                <Scale className="h-3.5 w-3.5" />
                Draw
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onOpenSpecial}
                disabled={game.isFinished}
                className="flex items-center justify-center gap-1 rounded-xl border border-white/12 bg-white/5 py-2 short-landscape:py-1.5 text-[11px] font-semibold text-emerald-100/80 hover:bg-white/10 disabled:opacity-40"
              >
                <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
                More
              </button>
              <button
                type="button"
                onClick={onUndo}
                disabled={game.undoStack.length === 0}
                className="flex items-center justify-center gap-1 rounded-xl border border-white/12 bg-white/5 py-2 short-landscape:py-1.5 text-[11px] font-semibold text-emerald-100/80 hover:bg-white/10 disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5 text-[#f3c969]" />
                Undo{game.undoStack.length > 0 ? ` (${game.undoStack.length})` : ''}
              </button>
            </div>

            {/* Compact Seat Switcher Pills */}
            <div className="grid grid-cols-4 gap-1 pt-0.5">
              {game.players.map((p, idx) => {
                const w = getPlayerSeatWind(game, idx);
                const active = idx === safeSeatIndex;
                const isSeatDealer = idx === game.dealerIndex;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectSeat(idx)}
                    title={`Switch to ${p.name} (${WIND_LABEL[w]})`}
                    className={`rounded-lg border py-1 px-1 text-center transition-all ${
                      active
                        ? 'border-[#d4a84b] bg-[#d4a84b]/25 text-[#f7d98b]'
                        : 'border-white/10 bg-[#081a14]/70 text-emerald-100/65 hover:bg-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-0.5 font-jp text-xs font-black">
                      <span>{WIND_KANJI[w]}</span>
                      {isSeatDealer && <span className="h-1.5 w-1.5 rounded-full bg-[#d64045]" />}
                    </div>
                    <div className="truncate text-[9px] font-semibold">{p.name}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Optional Peek Strip (only visible when user taps Peek) */}
        {showOtherScores && (
          <div className="grid grid-cols-4 gap-1.5 border-t border-white/10 pt-2">
            {game.players.map((p, idx) => {
              const w = getPlayerSeatWind(game, idx);
              const isMe = idx === safeSeatIndex;
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1 text-[11px] ${
                    isMe
                      ? 'border-[#d4a84b]/50 bg-[#d4a84b]/15 text-[#f7d98b]'
                      : 'border-white/10 bg-[#081a14]/75 text-emerald-100/80'
                  }`}
                >
                  <span className="truncate font-bold">
                    <span className="font-jp mr-1">{WIND_KANJI[w]}</span>
                    {p.name}
                  </span>
                  <span className="font-mono font-extrabold shrink-0">
                    {p.score.toLocaleString()}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
