import React, { useMemo, useState } from 'react';
import type { Champion, CompUnitSlot, Item } from '@core/schemas';
import { initialsOf } from './ChampionCard';

export interface HexBoardProps {
  units: CompUnitSlot[];
  champions: Champion[];
  items?: Item[];
  heldItemIds?: Set<string>;
  language?: 'vi' | 'en';
  variant?: 'main' | 'compact' | 'overlay';
  onCellClick?: (row: number, col: number, existing?: CompUnitSlot) => void;
  className?: string;
}

const HexTileImage: React.FC<{ champ: Champion | undefined; label: string }> = ({
  champ,
  label,
}) => {
  const [failed, setFailed] = useState(false);
  if (champ?.iconUrl && !failed) {
    return (
      <img
        src={champ.iconUrl}
        alt={label}
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover object-[center_18%] block"
      />
    );
  }
  return (
    <span className="grid place-items-center w-full h-full bg-[#16202b] text-[#e2e8f0] font-black text-[11px]">
      {initialsOf(label)}
    </span>
  );
};

const HexItemTiny: React.FC<{ item: Item | undefined; rawId: string; held: boolean; label: string }> = ({
  item,
  rawId,
  held,
  label,
}) => {
  const [failed, setFailed] = useState(false);
  return (
    <span
      title={held ? `${label} ✓` : label}
      className={`relative inline-grid place-items-center w-[13px] h-[13px] rounded-[3px] bg-[#0b1016] text-[6px] font-black text-white overflow-hidden ${
        held ? 'ring-1 ring-[#22c55e]' : 'ring-1 ring-[#334155]'
      }`}
    >
      {item?.iconUrl && !failed ? (
        <img
          src={item.iconUrl}
          alt={label}
          onError={() => setFailed(true)}
          className="w-full h-full object-cover block"
        />
      ) : (
        <span>{initialsOf(label || rawId)}</span>
      )}
    </span>
  );
};

export const HexBoard: React.FC<HexBoardProps> = ({
  units,
  champions,
  items = [],
  heldItemIds,
  language = 'vi',
  variant = 'main',
  onCellClick,
  className = '',
}) => {
  const champById = useMemo(() => {
    const map = new Map<string, Champion>();
    for (const c of champions) map.set(c.id, c);
    return map;
  }, [champions]);

  const itemById = useMemo(() => {
    const map = new Map<string, Item>();
    for (const i of items) map.set(i.id, i);
    return map;
  }, [items]);

  const slotByCoord = useMemo(() => {
    const map = new Map<string, CompUnitSlot>();
    for (const u of units) {
      map.set(`${u.row}-${u.col}`, u);
    }
    return map;
  }, [units]);

  const isOverlay = variant === 'overlay';
  const boardCls = isOverlay
    ? 'ov-hex-board'
    : variant === 'compact'
      ? 'hex-board compact'
      : 'hex-board';
  const cellBaseCls = isOverlay ? 'ov-hex-cell' : 'hex-cell';
  const tileBaseCls = isOverlay ? 'ov-hex-tile' : 'hex-tile';

  const cells: React.ReactNode[] = [];
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 7; col += 1) {
      const slot = slotByCoord.get(`${row}-${col}`);
      const champ = slot ? champById.get(slot.championId) : undefined;
      const cost = champ?.cost ?? 1;
      const label = champ ? (language === 'en' ? champ.name.en : champ.name.vi) : slot?.championId ?? '';

      const cellClasses = [
        cellBaseCls,
        row % 2 === 1 ? 'offset-cell' : '',
        slot ? `filled cost-${Math.min(5, Math.max(1, cost))}` : '',
        onCellClick ? 'cursor-pointer hover:brightness-125 transition' : '',
      ]
        .filter(Boolean)
        .join(' ');

      cells.push(
        <div
          key={`${row}-${col}`}
          onClick={onCellClick ? () => onCellClick(row, col, slot) : undefined}
          title={slot ? label : onCellClick ? `${row},${col}` : undefined}
          className={cellClasses}
        >
          {slot && (
            <>
              <div className={tileBaseCls}>
                <HexTileImage champ={champ} label={label} />
              </div>

              {slot.targetStars > 1 && (
                <span className="absolute top-[10%] inset-x-0 z-10 text-center text-[#ffda55] text-[8px] leading-none tracking-[-1px] pointer-events-none drop-shadow-[0_1px_2px_#000]">
                  {'★'.repeat(Math.min(3, slot.targetStars))}
                </span>
              )}

              {slot.items.length > 0 && (
                <span
                  className={`absolute left-[8%] right-[8%] z-10 flex justify-center gap-[2px] px-[2px] py-[1px] rounded-[4px] bg-black/65 pointer-events-none ${
                    isOverlay ? 'bottom-[18%]' : 'bottom-[24%]'
                  }`}
                >
                  {slot.items.slice(0, 3).map((rawId, idx) => {
                    const it = itemById.get(rawId);
                    const itemLabel = it ? (language === 'en' ? it.name.en : it.name.vi) : rawId;
                    return (
                      <HexItemTiny
                        key={`${rawId}-${idx}`}
                        item={it}
                        rawId={rawId}
                        held={Boolean(heldItemIds?.has(rawId))}
                        label={itemLabel}
                      />
                    );
                  })}
                </span>
              )}

              {!isOverlay && (
                <span className="absolute bottom-[9%] left-[10%] right-[10%] z-10 truncate text-center text-white text-[9px] font-bold leading-tight drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)] pointer-events-none">
                  {label}
                </span>
              )}
            </>
          )}
        </div>,
      );
    }
  }

  return <div className={`${boardCls} ${className}`}>{cells}</div>;
};
