import React from 'react';
import { getTileName, getTileShortName, isAkaDora, type TileId } from '../../engine/tiles';

export type TileSize = 'xs' | 'sm' | 'md' | 'lg';

interface MahjongTileProps {
  tile: TileId | 'back';
  size?: TileSize;
  selected?: boolean;
  highlight?: 'gold' | 'red' | 'emerald' | 'none';
  dimmed?: boolean;
  showLabel?: boolean;
  onClick?: () => void;
  className?: string;
}

const SIZE_CLASSES: Record<TileSize, string> = {
  xs: 'w-7 h-10',
  sm: 'w-9 h-12',
  md: 'w-11 h-15',
  lg: 'w-13 h-18',
};

const MAN_KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const WIND_CHARS = ['東', '南', '西', '北'];

const INK_DARK = '#16202a';
const INK_BLUE = '#16457a';
const INK_RED = '#c92a2a';
const INK_GREEN = '#176b3b';

function PinCircle({ cx, cy, r, color }: { cx: number; cy: number; r: number; color: string }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill={color} />
      <circle cx={cx} cy={cy} r={r * 0.56} fill="none" stroke="#fbf8ef" strokeWidth={Math.max(1.2, r * 0.16)} />
      <circle cx={cx} cy={cy} r={r * 0.22} fill="#fbf8ef" />
    </g>
  );
}

function renderPinzu(num: number, isRed: boolean) {
  const red = INK_RED;
  const blue = isRed ? INK_RED : INK_BLUE;
  const green = isRed ? INK_RED : INK_GREEN;

  switch (num) {
    case 1:
      return (
        <g>
          <circle cx="30" cy="40" r="17" fill={INK_RED} />
          <circle cx="30" cy="40" r="12.5" fill="none" stroke="#fbf8ef" strokeWidth="2.2" strokeDasharray="3.5 2.4" />
          <circle cx="30" cy="40" r="7.5" fill={INK_GREEN} />
          <circle cx="30" cy="40" r="3.2" fill="#fbf8ef" />
        </g>
      );
    case 2:
      return (
        <g>
          <PinCircle cx={30} cy={23} r={9.5} color={green} />
          <PinCircle cx={30} cy={57} r={9.5} color={blue} />
        </g>
      );
    case 3:
      return (
        <g>
          <PinCircle cx={17} cy={20} r={8.2} color={blue} />
          <PinCircle cx={30} cy={40} r={8.2} color={red} />
          <PinCircle cx={43} cy={60} r={8.2} color={green} />
        </g>
      );
    case 4:
      return (
        <g>
          <PinCircle cx={19} cy={23} r={8.5} color={blue} />
          <PinCircle cx={41} cy={23} r={8.5} color={green} />
          <PinCircle cx={19} cy={57} r={8.5} color={green} />
          <PinCircle cx={41} cy={57} r={8.5} color={blue} />
        </g>
      );
    case 5:
      return (
        <g>
          <PinCircle cx={17} cy={21} r={7.6} color={blue} />
          <PinCircle cx={43} cy={21} r={7.6} color={green} />
          <PinCircle cx={30} cy={40} r={7.6} color={red} />
          <PinCircle cx={17} cy={59} r={7.6} color={green} />
          <PinCircle cx={43} cy={59} r={7.6} color={blue} />
        </g>
      );
    case 6:
      return (
        <g>
          <PinCircle cx={19} cy={18} r={7.4} color={green} />
          <PinCircle cx={41} cy={18} r={7.4} color={green} />
          <PinCircle cx={19} cy={44} r={7.4} color={red} />
          <PinCircle cx={41} cy={44} r={7.4} color={red} />
          <PinCircle cx={19} cy={63} r={7.4} color={red} />
          <PinCircle cx={41} cy={63} r={7.4} color={red} />
        </g>
      );
    case 7:
      return (
        <g>
          <PinCircle cx={16} cy={16} r={6.4} color={green} />
          <PinCircle cx={30} cy={23} r={6.4} color={green} />
          <PinCircle cx={44} cy={30} r={6.4} color={green} />
          <PinCircle cx={19} cy={48} r={6.8} color={red} />
          <PinCircle cx={41} cy={48} r={6.8} color={red} />
          <PinCircle cx={19} cy={65} r={6.8} color={red} />
          <PinCircle cx={41} cy={65} r={6.8} color={red} />
        </g>
      );
    case 8:
      return (
        <g>
          {[16, 32, 48, 64].map((cy) => (
            <React.Fragment key={cy}>
              <PinCircle cx={19} cy={cy} r={6.6} color={blue} />
              <PinCircle cx={41} cy={cy} r={6.6} color={blue} />
            </React.Fragment>
          ))}
        </g>
      );
    case 9:
      return (
        <g>
          {[18, 40, 62].map((cy, rowIdx) => {
            const c = rowIdx === 0 ? green : rowIdx === 1 ? red : blue;
            return (
              <React.Fragment key={cy}>
                <PinCircle cx={15} cy={cy} r={6.3} color={c} />
                <PinCircle cx={30} cy={cy} r={6.3} color={c} />
                <PinCircle cx={45} cy={cy} r={6.3} color={c} />
              </React.Fragment>
            );
          })}
        </g>
      );
    default:
      return null;
  }
}

function BambooStick({ x, y, h, color, rotate }: { x: number; y: number; h: number; color: string; rotate?: number }) {
  const transform = rotate ? `rotate(${rotate} ${x} ${y + h / 2})` : undefined;
  return (
    <g transform={transform}>
      <rect x={x - 3.6} y={y} width={7.2} height={h} rx={3.2} fill={color} />
      <line x1={x} y1={y + 3} x2={x} y2={y + h - 3} stroke="#fbf8ef" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
      <line x1={x - 3.6} y1={y + h / 2} x2={x + 3.6} y2={y + h / 2} stroke="#fbf8ef" strokeWidth="1.5" />
    </g>
  );
}

function renderSouzu(num: number, isRed: boolean) {
  const g = isRed ? INK_RED : INK_GREEN;
  const b = isRed ? INK_RED : INK_BLUE;
  const r = INK_RED;

  switch (num) {
    case 1:
      // Stylized Mahjong 1-Sou bird emblem
      return (
        <g>
          <ellipse cx="30" cy="45" rx="13" ry="16" fill={INK_GREEN} />
          <path d="M22 33 Q30 14 39 24 Q33 26 32 33 Z" fill={INK_GREEN} />
          <circle cx="33" cy="22" r="2.2" fill="#fbf8ef" />
          <circle cx="33.5" cy="22" r="1" fill={INK_DARK} />
          <path d="M38 22 L44 24 L37 26 Z" fill={INK_RED} />
          <path d="M21 44 Q30 37 39 44 Q30 53 21 44 Z" fill={INK_RED} opacity="0.92" />
          <path d="M22 57 L17 67 M30 59 L30 69 M38 57 L43 67" stroke={INK_GREEN} strokeWidth="3.2" strokeLinecap="round" />
        </g>
      );
    case 2:
      return (
        <g>
          <BambooStick x={30} y={13} h={24} color={b} />
          <BambooStick x={30} y={43} h={24} color={g} />
        </g>
      );
    case 3:
      return (
        <g>
          <BambooStick x={30} y={13} h={23} color={b} />
          <BambooStick x={19} y={43} h={23} color={g} />
          <BambooStick x={41} y={43} h={23} color={g} />
        </g>
      );
    case 4:
      return (
        <g>
          <BambooStick x={19} y={14} h={23} color={b} />
          <BambooStick x={41} y={14} h={23} color={g} />
          <BambooStick x={19} y={43} h={23} color={g} />
          <BambooStick x={41} y={43} h={23} color={b} />
        </g>
      );
    case 5:
      return (
        <g>
          <BambooStick x={16} y={14} h={23} color={g} />
          <BambooStick x={44} y={14} h={23} color={b} />
          <BambooStick x={30} y={29} h={22} color={r} />
          <BambooStick x={16} y={43} h={23} color={b} />
          <BambooStick x={44} y={43} h={23} color={g} />
        </g>
      );
    case 6:
      return (
        <g>
          {[16, 30, 44].map((x) => (
            <React.Fragment key={x}>
              <BambooStick x={x} y={14} h={23} color={g} />
              <BambooStick x={x} y={43} h={23} color={b} />
            </React.Fragment>
          ))}
        </g>
      );
    case 7:
      return (
        <g>
          <BambooStick x={30} y={9} h={17} color={r} />
          {[16, 30, 44].map((x) => (
            <React.Fragment key={x}>
              <BambooStick x={x} y={29} h={17} color={g} />
              <BambooStick x={x} y={50} h={18} color={b} />
            </React.Fragment>
          ))}
        </g>
      );
    case 8:
      return (
        <g>
          <BambooStick x={15} y={12} h={23} color={g} />
          <BambooStick x={30} y={12} h={23} color={g} rotate={-22} />
          <BambooStick x={30} y={12} h={23} color={g} rotate={22} />
          <BambooStick x={45} y={12} h={23} color={g} />
          <BambooStick x={15} y={44} h={23} color={b} />
          <BambooStick x={30} y={44} h={23} color={b} rotate={-22} />
          <BambooStick x={30} y={44} h={23} color={b} rotate={22} />
          <BambooStick x={45} y={44} h={23} color={b} />
        </g>
      );
    case 9:
      return (
        <g>
          {[10, 31, 52].map((y) => (
            <React.Fragment key={y}>
              <BambooStick x={16} y={y} h={17} color={g} />
              <BambooStick x={30} y={y} h={17} color={r} />
              <BambooStick x={44} y={y} h={17} color={b} />
            </React.Fragment>
          ))}
        </g>
      );
    default:
      return null;
  }
}

function renderTileArt(tile: TileId) {
  const red = isAkaDora(tile);
  const suit = tile[1];
  const rawNum = Number(tile[0]);
  const num = rawNum === 0 ? 5 : rawNum;

  if (suit === 'm') {
    return (
      <g>
        <text
          x="30"
          y="34"
          textAnchor="middle"
          fontSize="26"
          fontWeight="800"
          fill={red ? INK_RED : INK_DARK}
          fontFamily="'Hiragino Mincho ProN', 'Yu Mincho', serif"
        >
          {MAN_KANJI[num - 1]}
        </text>
        <text
          x="30"
          y="66"
          textAnchor="middle"
          fontSize="28"
          fontWeight="800"
          fill={INK_RED}
          fontFamily="'Hiragino Mincho ProN', 'Yu Mincho', serif"
        >
          萬
        </text>
        {red && <circle cx="48" cy="14" r="3.4" fill={INK_RED} />}
      </g>
    );
  }

  if (suit === 'p') {
    return (
      <g>
        {renderPinzu(num, red)}
        {red && <circle cx="49" cy="13" r="3" fill={INK_RED} />}
      </g>
    );
  }

  if (suit === 's') {
    return (
      <g>
        {renderSouzu(num, red)}
        {red && <circle cx="49" cy="13" r="3" fill={INK_RED} />}
      </g>
    );
  }

  // Honors (1z..4z winds, 5z Haku, 6z Hatsu, 7z Chun)
  if (num <= 4) {
    return (
      <text
        x="30"
        y="53"
        textAnchor="middle"
        fontSize="38"
        fontWeight="800"
        fill={INK_DARK}
        fontFamily="'Hiragino Mincho ProN', 'Yu Mincho', serif"
      >
        {WIND_CHARS[num - 1]}
      </text>
    );
  }

  if (num === 5) {
    // Haku (White Dragon) — classic clean subtle border
    return (
      <rect
        x="11"
        y="12"
        width="38"
        height="56"
        rx="5"
        fill="none"
        stroke="#b8c4cf"
        strokeWidth="2.4"
      />
    );
  }

  if (num === 6) {
    // Hatsu (Green Dragon)
    return (
      <text
        x="30"
        y="54"
        textAnchor="middle"
        fontSize="38"
        fontWeight="800"
        fill={INK_GREEN}
        fontFamily="'Hiragino Mincho ProN', 'Yu Mincho', serif"
      >
        發
      </text>
    );
  }

  // Chun (Red Dragon)
  return (
    <text
      x="30"
      y="54"
      textAnchor="middle"
      fontSize="39"
      fontWeight="800"
      fill={INK_RED}
      fontFamily="'Hiragino Mincho ProN', 'Yu Mincho', serif"
    >
      中
    </text>
  );
}

export const MahjongTile: React.FC<MahjongTileProps> = ({
  tile,
  size = 'md',
  selected = false,
  highlight = 'none',
  dimmed = false,
  showLabel = false,
  onClick,
  className = '',
}) => {
  const ringClass = selected
    ? 'ring-2 ring-[#f3c969] -translate-y-1 shadow-[0_6px_14px_rgba(0,0,0,0.55)]'
    : highlight === 'gold'
      ? 'ring-2 ring-[#d4a84b]'
      : highlight === 'red'
        ? 'ring-2 ring-[#e05257]'
        : highlight === 'emerald'
          ? 'ring-2 ring-emerald-400'
          : '';

  const interactiveClass = onClick
    ? 'cursor-pointer hover:-translate-y-0.5 active:translate-y-0 transition-transform'
    : '';

  const Comp = onClick ? 'button' : 'div';

  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={tile === 'back' ? 'Tile Back' : getTileName(tile)}
      className={`relative inline-flex flex-col items-center justify-center rounded-[7px] select-none shrink-0 ${SIZE_CLASSES[size]} ${ringClass} ${interactiveClass} ${dimmed ? 'opacity-35' : ''} ${className}`}
    >
      <svg viewBox="0 0 60 84" className="w-full h-full drop-shadow-[0_2px_3px_rgba(0,0,0,0.45)]">
        {tile === 'back' ? (
          <g>
            <rect x="2" y="4" width="56" height="78" rx="7" fill="#a87924" />
            <rect x="2" y="2" width="56" height="74" rx="7" fill="#d49e38" stroke="#e9c16c" strokeWidth="1.5" />
            <rect x="9" y="9" width="42" height="60" rx="4" fill="none" stroke="#8a5f15" strokeWidth="1.5" opacity="0.55" />
          </g>
        ) : (
          <g>
            {/* 3D Amber/Jade tile back lip */}
            <rect x="2" y="5" width="56" height="77" rx="7" fill="#c79e4f" />
            {/* Ivory tile face */}
            <rect x="2" y="1.5" width="56" height="75.5" rx="7" fill="#fbf7ec" stroke="#d9cfb9" strokeWidth="1.4" />
            {/* Inner subtle bevel */}
            <rect x="4.5" y="4" width="51" height="70.5" rx="5.5" fill="none" stroke="#ffffff" strokeWidth="1" opacity="0.8" />
            {renderTileArt(tile)}
          </g>
        )}
      </svg>
      {showLabel && tile !== 'back' && (
        <span className="absolute -bottom-1 right-0.5 px-1 rounded bg-[#0c221a]/90 text-[9px] font-bold text-[#e7d6a8] leading-tight pointer-events-none">
          {getTileShortName(tile)}
        </span>
      )}
    </Comp>
  );
};
