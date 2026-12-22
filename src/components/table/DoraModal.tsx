import React from 'react';
import { X, Trash2 } from 'lucide-react';
import { doraTileFromIndicator, type TileId } from '../../engine/tiles';
import { MahjongTile } from '../tiles/MahjongTile';
import { TilePicker } from '../tiles/TilePicker';

interface DoraModalProps {
  indicators: TileId[];
  allowAka: boolean;
  onChange: (indicators: TileId[]) => void;
  onClose: () => void;
}

export const DoraModal: React.FC<DoraModalProps> = ({
  indicators,
  allowAka,
  onChange,
  onClose,
}) => {
  const addIndicator = (tile: TileId) => {
    if (indicators.length >= 5) return;
    onChange([...indicators, tile]);
  };

  const removeAt = (idx: number) => {
    onChange(indicators.filter((_, i) => i !== idx));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-[#d4a84b]/35 bg-[#0e261d] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div>
            <h3 className="text-base font-bold text-[#f5f1e6]">Live Dora Indicators</h3>
            <p className="text-xs text-emerald-200/65">Tap flipped dead-wall indicators (up to 5). Syncs with Win Analyzer.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-emerald-200/70 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5 max-h-[80vh] overflow-y-auto">
          <div className="rounded-xl border border-white/10 bg-[#091a14] p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#d4a84b]">
                Indicators ({indicators.length}/5)
              </span>
              {indicators.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="inline-flex items-center gap-1 text-xs text-rose-300 hover:text-rose-200"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </button>
              )}
            </div>

            {indicators.length === 0 ? (
              <div className="flex items-center gap-2 py-2 text-xs text-emerald-200/50">
                <MahjongTile tile="back" size="sm" />
                <span>Select the revealed Dora indicator tile below (e.g., 4m reveals 5m as Dora).</span>
              </div>
            ) : (
              <div className="flex flex-wrap gap-3">
                {indicators.map((ind, idx) => (
                  <div
                    key={`${ind}-${idx}`}
                    className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 p-1.5"
                  >
                    <div className="flex flex-col items-center">
                      <span className="text-[9px] uppercase text-emerald-200/60">Ind</span>
                      <MahjongTile tile={ind} size="xs" onClick={() => removeAt(idx)} />
                    </div>
                    <span className="text-xs text-[#d4a84b]">→</span>
                    <div className="flex flex-col items-center">
                      <span className="text-[9px] uppercase text-[#f3c969]">Dora</span>
                      <MahjongTile tile={doraTileFromIndicator(ind)} size="xs" highlight="gold" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <TilePicker
            onSelect={addIndicator}
            usedTiles={indicators}
            allowAka={allowAka}
            tileSize="sm"
          />
        </div>

        <div className="flex justify-end border-t border-white/10 bg-[#0a1d16] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#d4a84b] px-5 py-2 text-sm font-bold text-[#0b1f18] hover:bg-[#e1ba62]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
