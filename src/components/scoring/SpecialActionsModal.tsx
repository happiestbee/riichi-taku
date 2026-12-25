import React, { useState } from 'react';
import { AlertOctagon, Flag, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  ABORTIVE_DRAW_LABELS,
  getPlayerSeatWind,
  type AbortiveDrawReason,
  type GameState,
} from '../../engine/gameState';
import { WIND_KANJI } from '../../engine/tiles';

interface SpecialActionsModalProps {
  game: GameState;
  onAbortiveDraw: (reason: AbortiveDrawReason) => void;
  onChombo: (offenderIndex: number) => void;
  onManualAdjust: (deltas: [number, number, number, number], note: string) => void;
  onFinishGame: () => void;
  onClose: () => void;
}

type SpecialTab = 'chombo' | 'abortive' | 'manual';

export const SpecialActionsModal: React.FC<SpecialActionsModalProps> = ({
  game,
  onAbortiveDraw,
  onChombo,
  onManualAdjust,
  onFinishGame,
  onClose,
}) => {
  const [tab, setTab] = useState<SpecialTab>('chombo');
  const [offender, setOffender] = useState<number>(0);
  const [deltas, setDeltas] = useState<[number, number, number, number]>([0, 0, 0, 0]);
  const [note, setNote] = useState('');

  const bumpDelta = (idx: number, amount: number) => {
    setDeltas((prev) => {
      const next = [...prev] as [number, number, number, number];
      next[idx] += amount;
      return next;
    });
  };

  const sumDeltas = deltas.reduce((a, b) => a + b, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-[#d4a84b]/40 bg-[#0c221a] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 bg-[#081913] px-5 py-3.5">
          <h2 className="text-base font-extrabold text-[#f7f3e8]">Special Round Actions</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-emerald-200/70 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {/* Tabs */}
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-white/10 bg-[#081913] p-1">
            {(
              [
                { id: 'chombo', label: 'Chombo', icon: AlertOctagon },
                { id: 'abortive', label: 'Abortive Draw', icon: RotateCcw },
                { id: 'manual', label: 'Adjust / End', icon: SlidersHorizontal },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold ${
                  tab === id
                    ? 'bg-[#1a4636] text-[#f7d98b] ring-1 ring-[#d4a84b]/50'
                    : 'text-emerald-200/65 hover:bg-white/5'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {/* CHOMBO TAB */}
          {tab === 'chombo' && (
            <div className="space-y-3">
              <p className="text-xs text-emerald-200/75">
                Select the player who committed a foul (false Ron/Tsumo, invalid Riichi, etc.). Any
                Riichi sticks placed this hand are refunded and the hand is replayed without rotating.
              </p>

              <div className="grid grid-cols-2 gap-2">
                {game.players.map((p, idx) => {
                  const wind = getPlayerSeatWind(game, idx);
                  const selected = offender === idx;
                  const isDealer = idx === game.dealerIndex;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setOffender(idx)}
                      className={`flex items-center gap-2.5 rounded-2xl border p-3 text-left ${
                        selected
                          ? 'border-rose-400 bg-rose-500/20 text-white'
                          : 'border-white/10 bg-[#081a14] text-emerald-100/80 hover:border-white/25'
                      }`}
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 font-jp font-bold">
                        {WIND_KANJI[wind]}
                      </span>
                      <div>
                        <div className="text-sm font-bold">{p.name}</div>
                        <div className="text-[10px] text-rose-200/80">
                          Pays{' '}
                          {game.rules.chomboRule === 'flat_12000'
                            ? '12,000 (4k all)'
                            : game.rules.chomboRule === 'flat_8000'
                              ? '8,000 (4k/2k)'
                              : isDealer
                                ? '12,000 (4k all)'
                                : '8,000 (4k/2k)'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  onChombo(offender);
                  onClose();
                }}
                className="w-full rounded-xl bg-rose-600 py-2.5 text-sm font-extrabold text-white hover:bg-rose-500"
              >
                Apply Chombo to {game.players[offender].name}
              </button>
            </div>
          )}

          {/* ABORTIVE DRAW TAB */}
          {tab === 'abortive' && (
            <div className="space-y-2">
              <p className="text-xs text-emerald-200/75">
                Dealer stays, Honba increases by +1, and any Riichi sticks on the table carry over.
              </p>
              {(Object.keys(ABORTIVE_DRAW_LABELS) as AbortiveDrawReason[]).map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => {
                    onAbortiveDraw(reason);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between rounded-xl border border-white/12 bg-[#081a14] px-4 py-3 text-left text-xs sm:text-sm font-semibold text-[#f5f1e6] hover:border-[#d4a84b]/50 hover:bg-white/5"
                >
                  <span>{ABORTIVE_DRAW_LABELS[reason]}</span>
                  <span className="text-xs text-[#f3c969]">Apply →</span>
                </button>
              ))}
            </div>
          )}

          {/* MANUAL ADJUST / END GAME TAB */}
          {tab === 'manual' && (
            <div className="space-y-4">
              <div className="space-y-2">
                {game.players.map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#081a14] p-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-[#f7f3e8]">{p.name}</div>
                      <div className="font-mono text-[11px] text-emerald-200/65">
                        {p.score.toLocaleString()} → {(p.score + deltas[idx]).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {[-1000, -100, 100, 1000].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => bumpDelta(idx, amt)}
                          className="rounded-lg border border-white/12 bg-white/5 px-2 py-1 text-[11px] font-bold hover:bg-white/15"
                        >
                          {amt > 0 ? `+${amt}` : amt}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between text-xs">
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional note (e.g. Late Riichi fix)"
                  className="flex-1 rounded-xl border border-white/12 bg-[#081a14] px-3 py-2 text-xs text-white outline-none focus:border-[#d4a84b]"
                />
                <span
                  className={`ml-3 font-mono font-bold ${
                    sumDeltas === 0 ? 'text-emerald-300' : 'text-amber-300'
                  }`}
                >
                  Net: {sumDeltas >= 0 ? `+${sumDeltas}` : sumDeltas}
                </span>
              </div>

              <button
                type="button"
                disabled={deltas.every((d) => d === 0)}
                onClick={() => {
                  onManualAdjust(deltas, note);
                  onClose();
                }}
                className="w-full rounded-xl bg-[#d4a84b] py-2.5 text-sm font-extrabold text-[#091c15] hover:bg-[#e1ba62] disabled:opacity-35"
              >
                Save Score Adjustment
              </button>

              <div className="border-t border-white/10 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    onFinishGame();
                    onClose();
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/15 py-2.5 text-xs font-bold text-rose-200 hover:bg-rose-500/25"
                >
                  <Flag className="h-4 w-4" />
                  End Match Now & Show Final Standings
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
