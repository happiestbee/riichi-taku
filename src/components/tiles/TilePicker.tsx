import React from 'react';
import { tileToIndex, tilesToCounts, type TileId } from '../../engine/tiles';
import { MahjongTile, type TileSize } from './MahjongTile';

interface TilePickerProps {
  onSelect: (tile: TileId) => void;
  /** Tiles already used (enforces max 4 per tile type, max 1 per red 5) */
  usedTiles?: readonly TileId[];
  allowAka?: boolean;
  tileSize?: TileSize;
  showLabels?: boolean;
}

const ROWS: { label: string; tiles: TileId[]; akaTile?: TileId; insertAfter?: number }[] = [
  { label: 'Man (萬)', tiles: ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m'], akaTile: '0m', insertAfter: 4 },
  { label: 'Pin (筒)', tiles: ['1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p'], akaTile: '0p', insertAfter: 4 },
  { label: 'Sou (索)', tiles: ['1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s'], akaTile: '0s', insertAfter: 4 },
  { label: 'Honors (字)', tiles: ['1z', '2z', '3z', '4z', '5z', '6z', '7z'] },
];

export const TilePicker: React.FC<TilePickerProps> = ({
  onSelect,
  usedTiles = [],
  allowAka = true,
  tileSize = 'sm',
  showLabels = false,
}) => {
  const counts = tilesToCounts(usedTiles);
  const usedAka = new Set(usedTiles.filter((t) => t === '0m' || t === '0p' || t === '0s'));

  return (
    <div className="space-y-2">
      {ROWS.map((row) => {
        const displayTiles: TileId[] = [...row.tiles];
        if (allowAka && row.akaTile && row.insertAfter !== undefined) {
          displayTiles.splice(row.insertAfter + 1, 0, row.akaTile);
        }

        return (
          <div key={row.label} className="space-y-1">
            <div className="text-[11px] font-medium uppercase tracking-wider text-emerald-200/60">
              {row.label}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {displayTiles.map((tile) => {
                const idx = tileToIndex(tile);
                const isRed = tile === '0m' || tile === '0p' || tile === '0s';
                const remaining = Math.max(0, 4 - counts[idx]);
                const disabled = remaining === 0 || (isRed && usedAka.has(tile));

                return (
                  <div key={tile} className="relative">
                    <MahjongTile
                      tile={tile}
                      size={tileSize}
                      dimmed={disabled}
                      showLabel={showLabels}
                      onClick={disabled ? undefined : () => onSelect(tile)}
                    />
                    {usedTiles.length > 0 && !disabled && remaining < 4 && (
                      <span className="pointer-events-none absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0d261e] border border-[#d4a84b]/60 px-1 text-[9px] font-bold text-[#f3c969]">
                        {remaining}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};
