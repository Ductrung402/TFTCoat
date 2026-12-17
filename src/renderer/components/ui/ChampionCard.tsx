import React, { useState } from 'react';
import { Lock } from 'lucide-react';

export function initialsOf(name: string): string {
  const parts = String(name || '?')
    .trim()
    .split(/[\s_]+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function costBorderColor(cost: number): string {
  switch (cost) {
    case 1:
      return '#6b7280';
    case 2:
      return '#16a34a';
    case 3:
      return '#2563eb';
    case 4:
      return '#a855f7';
    default:
      return cost >= 5 ? '#ffca05' : '#6b7280';
  }
}

export interface ChampionCardProps {
  name: string;
  cost?: number;
  iconUrl?: string | null;
  size?: 'tiny' | 'small' | 'panel' | 'panelCompact' | 'card' | 'tier';
  shape?: 'rounded' | 'circle';
  stars?: number;
  isCarry?: boolean;
  isLocked?: boolean;
  owned?: boolean;
  isNew?: boolean;
  isLocalEdited?: boolean;
  title?: string;
  onClick?: () => void;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ChampionCardProps['size']>, string> = {
  tiny: 'w-[26px] h-[26px] text-[9px] rounded-[6px]',
  small: 'w-[31px] h-[31px] text-[10px] rounded-[7px]',
  panelCompact: 'w-[39px] h-[39px] text-[11px] rounded-[7px]',
  panel: 'w-[44px] h-[44px] text-[12px] rounded-[7px]',
  card: 'w-[48px] h-[48px] text-[13px] rounded-[7px]',
  tier: 'w-[58px] h-[58px] text-[14px] rounded-[12px]',
};

export const ChampionCard: React.FC<ChampionCardProps> = ({
  name,
  cost = 1,
  iconUrl,
  size = 'card',
  shape = 'rounded',
  stars = 1,
  isCarry = false,
  isLocked = false,
  owned = false,
  isNew = false,
  isLocalEdited = false,
  title,
  onClick,
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const border = costBorderColor(cost);
  const shapeCls = shape === 'circle' ? '!rounded-full' : '';
  const sizeCls = SIZE_CLASSES[size];

  return (
    <span
      onClick={onClick}
      title={title ?? name}
      style={{ boxShadow: `inset 0 0 0 2px ${border}` }}
      className={`relative inline-grid place-items-center shrink-0 overflow-hidden bg-[#131a23] text-[#dfe7f1] font-extrabold select-none ${sizeCls} ${shapeCls} ${
        owned ? 'opacity-35 grayscale-[0.7]' : ''
      } ${onClick ? 'cursor-pointer hover:brightness-110' : ''} ${className}`}
    >
      {iconUrl && !imgFailed ? (
        <img
          src={iconUrl}
          alt={name}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover object-[center_18%] block"
        />
      ) : (
        <span className="tracking-tight">{initialsOf(name)}</span>
      )}

      {isCarry && (
        <span
          className="absolute top-[1px] right-[1px] z-10 w-[7px] h-[7px] rounded-full bg-[#f1be2f] shadow-[0_0_0_1.5px_#0b1016]"
          aria-hidden="true"
        />
      )}

      {isLocalEdited && !isNew && (
        <span
          className="absolute top-[1px] left-[1px] z-10 w-[7px] h-[7px] rounded-full bg-[#5ec8ff] shadow-[0_0_0_1.5px_#0b1016]"
          aria-hidden="true"
        />
      )}

      {isNew && (
        <span
          className="absolute top-[1px] left-[1px] z-10 w-[12px] h-[12px] rounded-full bg-[#3fb950] text-[#06140a] text-[9px] font-black leading-[12px] text-center shadow-[0_0_0_1px_#0b1016]"
          aria-hidden="true"
        >
          +
        </span>
      )}

      {isLocked && (
        <span
          className="absolute top-[2px] left-[2px] z-10 w-[14px] h-[14px] rounded-full bg-[#0a0e14]/90 grid place-items-center text-[#f1be2f] border border-[#f1be2f]/60"
          aria-hidden="true"
        >
          <Lock className="w-[9px] h-[9px]" />
        </span>
      )}

      {stars > 1 && (
        <span className="absolute bottom-0 inset-x-0 z-10 text-center text-[#ffda55] text-[8px] leading-none tracking-[-1px] drop-shadow-[0_1px_2px_#000]">
          {'★'.repeat(Math.min(3, stars))}
        </span>
      )}
    </span>
  );
};
