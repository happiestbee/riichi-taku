import React, { useState } from 'react';
import { Scale, X } from 'lucide-react';
import { getPlayerSeatWind, type GameState } from '../../engine/gameState';
import { calculateRyuukyokuDeltas } from '../../engine/scoring';
import { WIND_KANJI } from '../../engine/tiles';

interface DrawModalProps {
  game: GameState;
  onConfirm: (tenpaiFlags: [boolean, boolean, boolean, boolean]) => void;
  onClose: () => void;
}

export const DrawModal: React.FC<DrawModalProps> = ({ game, onConfirm, onClose }) => {
  // Players who declared Riichi are automatically Tenpai
  const [tenpai, setTenpai] = useState<[boolean, boolean, boolean, boolean]>(
    game.players.map((p) => p.isRiichi) as [boolean, boolean, boolean, boolean]
  );

  const deltas = calculateRyuukyokuDeltas(tenpai);
  const dealerTenpai = tenpai[game.dealerIndex];

  const toggle = (idx: number) => {
    setTenpai((prev) => {
      const next = [...prev] as [boolean, boolean, boolean, boolean];
      next[idx] = !next[idx];
      return next;
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-[#d4a84b]/40 bg-[#0c221a] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 bg-[#081913] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-emerald-300" />
            <div>
              <h2 className="text-base font-extrabold text-[#f7f3e8]">Exhaustive Draw (Ryuukyoku)</h2>
              <p className="text-[11px] text-emerald-200/65">Tap every player who is Tenpai (ready).</p>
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

        <div className="space-y-3 p-5">
          <div className="grid grid-cols-1 gap-2">
            {game.players.map((p, idx) => {
              const isTenpai = tenpai[idx];
              const isDealer = idx === game.dealerIndex;
              const wind = getPlayerSeatWind(game, idx);
              const delta = deltas[idx];

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => toggle(idx)}
                  className={`flex items-center justify-between rounded-2xl border p-3.5 text-left transition-all ${
                    isTenpai
                      ? 'border-emerald-400 bg-emerald-500/20 shadow'
                      : 'border-white/12 bg-[#081a14] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`flex h-9 w-9 items-center justify-center rounded-xl font-jp text-lg font-black ${
                        isDealer ? 'bg-[#d4a84b] text-[#091c15]' : 'bg-white/10 text-[#f3e8c8]'
                      }`}
                    >
                      {WIND_KANJI[wind]}
                    </span>
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-bold text-[#f7f3e8]">
                        <span>{p.name}</span>
                        {isDealer && (
                          <span className="rounded bg-[#d64045] px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-white">
                            Dealer
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-emerald-200/65">
                        {isTenpai ? 'Tenpai (Ready)' : 'Noten'}
                        {p.isRiichi && ' • Riichi'}
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div
                      className={`font-mono text-base font-black ${
                        delta > 0 ? 'text-emerald-300' : delta < 0 ? 'text-rose-400' : 'text-white/45'
                      }`}
                    >
                      {delta > 0 ? `+${delta.toLocaleString()}` : delta.toLocaleString()}
                    </div>
                    <div
                      className={`mt-0.5 text-[10px] font-bold uppercase ${
                        isTenpai ? 'text-emerald-300' : 'text-white/40'
                      }`}
                    >
                      {isTenpai ? 'TENPAI' : 'NOTEN'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl border border-white/10 bg-[#081a14] p-3 text-xs text-emerald-200/80">
            {dealerTenpai ? (
              <span>
                <strong className="text-[#f3c969]">Dealer Tenpai:</strong> {game.players[game.dealerIndex].name}{' '}
                keeps dealership • Honba increases to <strong>{game.honba + 1}</strong>.
              </span>
            ) : (
              <span>
                <strong className="text-emerald-300">Dealer Noten:</strong> Dealership passes to next seat •
                Honba increases to <strong>{game.honba + 1}</strong>.
              </span>
            )}
            {game.riichiSticks > 0 && (
              <div className="mt-1 text-rose-300/85">
                {game.riichiSticks} Riichi stick{game.riichiSticks > 1 ? 's' : ''} remain in the center pot.
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-white/10 bg-[#081913] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-emerald-100/80 hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(tenpai)}
            className="rounded-xl bg-emerald-500 px-5 py-2 text-sm font-extrabold text-[#071c14] hover:bg-emerald-400"
          >
            Confirm Draw
          </button>
        </div>
      </div>
    </div>
  );
};
