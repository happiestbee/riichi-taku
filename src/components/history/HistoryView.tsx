import React from 'react';
import { Award, RotateCcw, Trophy, Undo2 } from 'lucide-react';
import { formatRoundLabel, type GameState } from '../../engine/gameState';
import { calculateFinalStandings } from '../../engine/scoring';

interface HistoryViewProps {
  game: GameState;
  onUndo: () => void;
  onRematch: () => void;
  onNewGame: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  game,
  onUndo,
  onRematch,
  onNewGame,
}) => {
  const standings = calculateFinalStandings(game.players, game.riichiSticks, game.rules);
  const topHandPlayer = [...game.players].sort((a, b) => b.stats.highestWin - a.stats.highestWin)[0];
  const mostWinsPlayer = [...game.players].sort((a, b) => b.stats.wins - a.stats.wins)[0];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 pb-6">
      {/* Final Standings / Live Uma+Oka Projection Card */}
      <div className="felt-surface rounded-3xl border border-[#d4a84b]/45 p-5 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#e7c167] to-[#b58328] text-[#091c15]">
              <Trophy className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-[#f7f3e8]">
                {game.isFinished ? 'Final Match Standings' : 'Live Standings (Uma + Oka)'}
              </h2>
              <p className="text-xs text-emerald-200/70">
                {game.isFinished
                  ? game.finishReason ?? 'Match complete'
                  : `${game.rules.name} • Return ${game.rules.returnPoints.toLocaleString()} • Uma ${game.rules.uma.map((u) => (u > 0 ? `+${u}` : u)).join('/')}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {game.undoStack.length > 0 && (
              <button
                type="button"
                onClick={onUndo}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-emerald-100 hover:bg-white/10"
              >
                <Undo2 className="h-3.5 w-3.5 text-[#f3c969]" />
                Undo Last
              </button>
            )}
            {game.isFinished && (
              <>
                <button
                  type="button"
                  onClick={onRematch}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] px-4 py-2 text-xs font-extrabold text-[#091c15] hover:brightness-110"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Rematch
                </button>
                <button
                  type="button"
                  onClick={onNewGame}
                  className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-white hover:bg-white/10"
                >
                  New Setup
                </button>
              </>
            )}
          </div>
        </div>

        {/* Standings Table */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-emerald-200/60">
                <th className="py-2 pr-3">Rank</th>
                <th className="py-2 pr-3">Player</th>
                <th className="py-2 pr-3 text-right">Raw Score</th>
                <th className="py-2 pr-3 text-right">Uma / Oka</th>
                <th className="py-2 text-right">Final</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {standings.map((s) => {
                const stats = game.players[s.playerIndex].stats;
                return (
                  <tr key={s.playerIndex} className="hover:bg-white/[0.03]">
                    <td className="py-3 pr-3">
                      <span
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-lg font-extrabold ${
                          s.rank === 1
                            ? 'bg-[#d4a84b] text-[#091c15]'
                            : s.rank === 2
                              ? 'bg-slate-200/20 text-slate-100'
                              : s.rank === 3
                                ? 'bg-amber-700/30 text-amber-200'
                                : 'bg-rose-500/20 text-rose-200'
                        }`}
                      >
                        {s.rank}
                      </span>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="font-bold text-[#f7f3e8]">{s.name}</div>
                      <div className="text-[11px] text-emerald-200/55">
                        {stats.wins}W ({stats.tsumoWins}T/{stats.ronWins}R) • {stats.dealIns} Deal-ins • {stats.riichiCount} Riichi
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-right font-mono font-bold text-[#f5f1e6]">
                      {s.adjustedPoints.toLocaleString()}
                      {s.rank === 1 && game.riichiSticks > 0 && (
                        <div className="text-[10px] font-normal text-rose-300">
                          (+{(game.riichiSticks * 1000).toLocaleString()} sticks)
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono text-xs text-emerald-200/75">
                      {s.uma >= 0 ? `+${s.uma}` : s.uma}
                      {s.oka > 0 ? ` / +${s.oka}` : ''}
                    </td>
                    <td
                      className={`py-3 text-right font-mono text-base font-black ${
                        s.finalScore >= 0 ? 'text-emerald-300' : 'text-rose-400'
                      }`}
                    >
                      {s.finalScore >= 0 ? `+${s.finalScore.toFixed(1)}` : s.finalScore.toFixed(1)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Highlights Strip */}
        {game.history.length > 0 && (
          <div className="mt-4 grid grid-cols-1 gap-2 border-t border-white/10 pt-3 sm:grid-cols-3 text-xs">
            <div className="rounded-xl border border-white/10 bg-[#081a14] px-3 py-2">
              <div className="text-[10px] uppercase text-emerald-200/55">Hands Logged</div>
              <div className="mt-0.5 font-mono text-base font-extrabold text-[#f3c969]">
                {game.history.length}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#081a14] px-3 py-2">
              <div className="text-[10px] uppercase text-emerald-200/55">Highest Hand</div>
              <div className="mt-0.5 font-bold text-[#f7f3e8]">
                {topHandPlayer.stats.highestWin > 0
                  ? `${topHandPlayer.name} (${topHandPlayer.stats.highestWin.toLocaleString()})`
                  : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#081a14] px-3 py-2">
              <div className="text-[10px] uppercase text-emerald-200/55">Most Wins</div>
              <div className="mt-0.5 font-bold text-[#f7f3e8]">
                {mostWinsPlayer.stats.wins > 0
                  ? `${mostWinsPlayer.name} (${mostWinsPlayer.stats.wins} wins)`
                  : '—'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Round-by-Round Log */}
      <div className="rounded-3xl border border-white/12 bg-[#091c15] p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-[#f3c969]">
            <Award className="h-4 w-4" />
            Round Log ({game.history.length})
          </h3>
        </div>

        {game.history.length === 0 ? (
          <p className="py-8 text-center text-sm text-emerald-200/50">
            No hands recorded yet. Play a hand and tap Win or Draw on the table!
          </p>
        ) : (
          <div className="space-y-2.5">
            {[...game.history].reverse().map((ev, revIdx) => {
              const round = formatRoundLabel(ev.roundWind, ev.roundNumber);
              return (
                <div
                  key={ev.id}
                  className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-[#d4a84b]/20 px-2 py-0.5 font-jp text-xs font-extrabold text-[#f3c969]">
                        {round.kanji}
                        {ev.honba > 0 ? ` ${ev.honba}本` : ''}
                      </span>
                      <span className="text-sm font-bold text-[#f7f3e8]">{ev.summary}</span>
                    </div>
                    <span className="text-[11px] text-emerald-200/45">
                      Hand #{game.history.length - revIdx}
                    </span>
                  </div>

                  {ev.details.length > 0 && (
                    <div className="mt-1.5 space-y-0.5 text-xs text-emerald-200/75">
                      {ev.details.map((d, i) => (
                        <div key={i}>{d}</div>
                      ))}
                    </div>
                  )}

                  <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {game.players.map((p, idx) => {
                      const delta = ev.deltas[idx];
                      return (
                        <div
                          key={p.id}
                          className="flex items-center justify-between rounded-lg bg-black/25 px-2.5 py-1 text-[11px]"
                        >
                          <span className="truncate text-emerald-100/75">{p.name}</span>
                          <span
                            className={`font-mono font-bold ${
                              delta > 0
                                ? 'text-emerald-300'
                                : delta < 0
                                  ? 'text-rose-400'
                                  : 'text-white/40'
                            }`}
                          >
                            {delta > 0 ? `+${delta.toLocaleString()}` : delta.toLocaleString()}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
