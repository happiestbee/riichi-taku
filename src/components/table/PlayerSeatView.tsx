import React, { useEffect, useState } from 'react';
import {
  Award,
  Check,
  ChevronDown,
  ChevronUp,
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

  // Compute live placement (1..4) and gap to leader / 2nd place
  const sortedPlayers = [...game.players].sort((a, b) =>
    b.score !== a.score ? b.score - a.score : a.id - b.id
  );
  const rank = sortedPlayers.findIndex((p) => p.id === player.id) + 1;
  const rankBadge =
    rank === 1
      ? { label: '1st Place', cls: 'bg-[#d4a84b]/25 text-[#f7d478] border-[#d4a84b]/55' }
      : rank === 2
        ? { label: '2nd Place', cls: 'bg-slate-300/15 text-slate-200 border-slate-300/35' }
        : rank === 3
          ? { label: '3rd Place', cls: 'bg-amber-700/25 text-amber-200 border-amber-500/35' }
          : { label: '4th Place', cls: 'bg-rose-500/20 text-rose-200 border-rose-400/35' };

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
        ? `ahead of ${sortedPlayers[1]?.name ?? '2nd'}`
        : `behind ${sortedPlayers[0].name}`;

  const handleSaveNickname = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftName.trim().slice(0, 18);
    if (trimmed) {
      onUpdateNickname(trimmed);
    }
    setEditingName(false);
  };

  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3.5 pb-4">
      {/* Main Solo Player Placard (optional 180° flip for tabletop outward placement) */}
      <div
        className={`felt-surface relative flex flex-col justify-between rounded-3xl border p-5 sm:p-6 shadow-2xl transition-all ${
          player.isRiichi
            ? 'border-[#e05257] bg-[#2a1216]/90 riichi-glow'
            : isDealer
              ? 'border-[#d4a84b]/80 shadow-[0_0_32px_rgba(212,168,75,0.2)]'
              : 'border-[#d4a84b]/35'
        } ${isFlipped ? 'rotate-180' : ''}`}
      >
        {/* Top Context Strip: Round + Sticks + Flip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5">
          <div className="flex items-center gap-2">
            <span className="font-jp text-2xl font-black text-[#f3c969]">{roundLabel.kanji}</span>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#f7f3e8]">
                  {roundLabel.english}
                </span>
                {allLast && !game.isFinished && (
                  <span className="rounded-full border border-rose-400/50 bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-rose-200">
                    All Last
                  </span>
                )}
              </div>
              <div className="text-[10px] text-emerald-200/60">
                {game.rules.gameLength === 'hanchan' ? 'Hanchan' : 'East Only'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#081a14]/80 px-2.5 py-1.5">
              <HonbaStickIcon className="h-2.5 w-9" />
              <span className="font-mono text-xs font-extrabold text-[#f5f1e6]">{game.honba}</span>
            </div>
            <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#081a14]/80 px-2.5 py-1.5">
              <RiichiStickIcon className="h-2.5 w-9" />
              <span className="font-mono text-xs font-extrabold text-rose-200">
                {game.riichiSticks}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsFlipped((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                isFlipped
                  ? 'border-[#d4a84b] bg-[#d4a84b]/25 text-[#f7d98b]'
                  : 'border-white/12 bg-white/5 text-emerald-100/75 hover:bg-white/10'
              }`}
              title="Rotate placard 180° for tabletop display facing outward"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Flip</span>
            </button>
          </div>
        </div>

        {/* Active Riichi Banner (highly visible across the table) */}
        {player.isRiichi && (
          <div className="mt-4 flex items-center justify-center gap-2.5 rounded-2xl border border-rose-400/55 bg-rose-600/25 px-4 py-2">
            <RiichiStickIcon className="h-3.5 w-20" />
            <span className="text-xs sm:text-sm font-black uppercase tracking-[0.22em] text-rose-100">
              立直 Riichi Active
            </span>
          </div>
        )}

        {/* HERO: Large Wind Tile + Nickname + Score */}
        <div className="my-5 flex flex-col items-center text-center">
          {/* Giant Seat Wind Badge */}
          <div className="flex items-center gap-4">
            <div
              className={`flex h-24 w-24 sm:h-28 sm:w-28 flex-col items-center justify-center rounded-3xl font-jp shadow-xl ${
                isDealer
                  ? 'bg-gradient-to-br from-[#eed07f] via-[#d9ac4c] to-[#a97820] text-[#091c15] ring-2 ring-[#f7dfa0]/60'
                  : 'border-2 border-[#d4a84b]/40 bg-[#081a14]/90 text-[#f7ebd0]'
              }`}
            >
              <span className="text-5xl sm:text-6xl font-black leading-none">
                {WIND_KANJI[seatWind]}
              </span>
              <span className="mt-1 font-sans text-[11px] font-black uppercase tracking-[0.18em] opacity-85">
                {WIND_LABEL[seatWind]}
              </span>
            </div>

            <div className="flex flex-col items-start text-left">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`rounded-lg border px-2 py-0.5 text-[11px] font-extrabold ${rankBadge.cls}`}>
                  {rankBadge.label}
                </span>
                {isDealer && (
                  <span className="rounded-lg bg-[#d64045] px-2 py-0.5 text-[11px] font-black uppercase tracking-wider text-white shadow">
                    親 Oya • Dealer
                  </span>
                )}
              </div>

              {/* Editable Nickname / Player Name */}
              {editingName ? (
                <form onSubmit={handleSaveNickname} className="mt-2 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="Your nickname"
                    maxLength={18}
                    autoFocus
                    className="w-36 sm:w-44 rounded-xl border border-[#d4a84b] bg-[#081a14] px-2.5 py-1.5 text-sm font-bold text-[#f7f3e8] outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-emerald-500 p-1.5 text-[#071c14] hover:bg-emerald-400"
                    title="Save nickname"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingName(false)}
                    className="rounded-lg bg-white/10 p-1.5 text-emerald-100 hover:bg-white/20"
                    title="Cancel"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </form>
              ) : (
                <div className="mt-2 flex items-center gap-2">
                  <span className="max-w-[190px] sm:max-w-[260px] truncate text-2xl sm:text-3xl font-black tracking-tight text-[#fffaf0]">
                    {player.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftName(myNickname || player.name);
                      setEditingName(true);
                    }}
                    className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-emerald-200/75 hover:bg-white/10 hover:text-[#f3c969]"
                    title="Edit your nickname"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="mt-1 flex items-center gap-1.5 text-xs text-emerald-200/65">
                <span className="rounded bg-[#d4a84b]/25 px-1.5 py-0.5 text-[10px] font-extrabold text-[#f3c969]">
                  You
                </span>
                <span>{WIND_LABEL[seatWind]} Seat</span>
                {isRoomSynced && <span className="text-emerald-300/80">• Synced</span>}
              </div>
            </div>
          </div>

          {/* Massive Score Readout (tap to switch diff mode) */}
          <button
            type="button"
            onClick={() => setDiffMode((m) => (m === 'start' ? 'leader' : 'start'))}
            className="mt-5 w-full rounded-2xl border border-white/10 bg-[#081a14]/75 px-4 py-4 transition-colors hover:border-[#d4a84b]/45"
            title="Tap to toggle score differential view"
          >
            <div
              className={`font-mono text-6xl sm:text-7xl font-black tracking-tight leading-none ${
                player.score < 0 ? 'text-rose-400' : 'text-[#fffaf0]'
              }`}
            >
              {player.score.toLocaleString()}
            </div>
            <div className="mt-2 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold">
              <span className={activeDiff >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                {activeDiff >= 0 ? `+${activeDiff.toLocaleString()}` : activeDiff.toLocaleString()}
              </span>
              <span className="font-medium text-emerald-200/60">{activeDiffLabel} • tap to switch</span>
            </div>
          </button>

          {/* Compact Live Dora Strip */}
          <button
            type="button"
            onClick={onOpenDora}
            className="mt-3 flex w-full items-center justify-between rounded-xl border border-white/10 bg-[#091c15]/85 px-3.5 py-2 hover:border-[#d4a84b]/45 transition-colors"
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#e6c473]">
              <Sparkles className="h-3.5 w-3.5" />
              Active Dora
            </span>
            {game.doraIndicators.length === 0 ? (
              <span className="text-xs text-emerald-200/50">Tap to set indicator</span>
            ) : (
              <div className="flex items-center gap-1.5">
                {game.doraIndicators.map((ind, idx) => (
                  <MahjongTile key={`${ind}-${idx}`} tile={doraTileFromIndicator(ind)} size="xs" />
                ))}
              </div>
            )}
          </button>
        </div>

        {/* 1-Tap Personal Riichi + Round Controls */}
        <div className="space-y-2.5 border-t border-white/10 pt-4">
          <button
            type="button"
            onClick={() => onToggleRiichi(safeSeatIndex)}
            disabled={game.isFinished}
            className={`w-full rounded-2xl py-3.5 text-sm sm:text-base font-extrabold transition-all shadow ${
              player.isRiichi
                ? 'bg-[#d64045] text-white hover:bg-[#e1555a]'
                : 'border border-rose-400/35 bg-rose-500/15 text-[#f7f3e8] hover:border-[#d64045] hover:bg-[#d64045]/30'
            } disabled:opacity-40`}
          >
            {player.isRiichi ? 'Cancel 立直 Riichi (+1,000)' : 'Declare 立直 Riichi (-1,000)'}
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onOpenWin(safeSeatIndex)}
              disabled={game.isFinished}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] py-3 text-sm font-extrabold text-[#0b1f18] shadow hover:brightness-110 disabled:opacity-40"
            >
              <Award className="h-4 w-4" />
              Record Win
            </button>
            <button
              type="button"
              onClick={onOpenDraw}
              disabled={game.isFinished}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 py-3 text-sm font-bold text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-40"
            >
              <Scale className="h-4 w-4" />
              Draw
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenSpecial}
              disabled={game.isFinished}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/5 py-2.5 text-xs font-semibold text-emerald-100/85 hover:bg-white/10 disabled:opacity-40"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
              Chombo / More
            </button>
            <button
              type="button"
              onClick={onUndo}
              disabled={game.undoStack.length === 0}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/5 py-2.5 text-xs font-semibold text-emerald-100/85 hover:bg-white/10 disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5 text-[#f3c969]" />
              Undo ({game.undoStack.length})
            </button>
          </div>
        </div>
      </div>

      {/* Seat Selector & Optional Glance at Other Seats */}
      <div className="rounded-2xl border border-white/12 bg-[#091c15] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-200/65">
            Displaying My Seat
          </span>
          <button
            type="button"
            onClick={() => setShowOtherScores((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#f3c969] hover:underline"
          >
            {showOtherScores ? (
              <>
                Hide Other Seats <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Peek All Scores <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {game.players.map((p, idx) => {
            const w = getPlayerSeatWind(game, idx);
            const active = idx === safeSeatIndex;
            const isSeatDealer = idx === game.dealerIndex;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectSeat(idx)}
                className={`relative rounded-xl border py-2 px-1 text-center transition-all ${
                  active
                    ? 'border-[#d4a84b] bg-[#d4a84b]/25 text-[#f7d98b] shadow'
                    : 'border-white/10 bg-[#081a14] text-emerald-100/70 hover:bg-white/10'
                }`}
              >
                <div className="flex items-center justify-center gap-1 font-jp text-sm font-black">
                  <span>{WIND_KANJI[w]}</span>
                  {isSeatDealer && <span className="h-1.5 w-1.5 rounded-full bg-[#d64045]" />}
                </div>
                <div className="mt-0.5 truncate text-[10px] font-bold">{p.name}</div>
                {showOtherScores && (
                  <div className="mt-0.5 font-mono text-[10px] font-extrabold text-emerald-200/85">
                    {p.score.toLocaleString()}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
