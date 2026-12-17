import React, { useState } from 'react';
import type { TierRank } from '@core/schemas';
import { initialsOf } from './ChampionCard';
import { TierBadge } from './TierBadge';

export interface ItemBadgeProps {
  name: string;
  iconUrl?: string | null;
  size?: 'tiny' | 'small' | 'tray' | 'medium' | 'tier';
  tier?: TierRank | null;
  done?: boolean;
  craftable?: boolean;
  duplicate?: boolean;
  ownedPart?: boolean;
  dimmed?: boolean;
  title?: string;
  onClick?: () => void;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<ItemBadgeProps['size']>, string> = {
  tiny: 'w-[17px] h-[17px] text-[7px] rounded-[3px]',
  small: 'w-[22px] h-[22px] text-[8px] rounded-[5px]',
  tray: 'w-[30px] h-[30px] text-[10px] rounded-[6px]',
  medium: 'w-[38px] h-[38px] text-[11px] rounded-[8px]',
  tier: 'w-[52px] h-[52px] text-[13px] rounded-[11px]',
};

export const ItemBadge: React.FC<ItemBadgeProps> = ({
  name,
  iconUrl,
  size = 'tray',
  tier = null,
  done = false,
  craftable = false,
  duplicate = false,
  ownedPart = false,
  dimmed = false,
  title,
  onClick,
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <span
      onClick={onClick}
      title={title ?? name}
      className={`relative inline-grid place-items-center shrink-0 bg-[#0d131a] text-[#dce4ee] font-extrabold select-none ${
        SIZE_MAP[size]
      } ${
        craftable
          ? 'ring-2 ring-[#ffd451] shadow-[0_0_8px_rgba(241,190,47,0.55)]'
          : ownedPart
            ? 'ring-1 ring-[#f1be2f]'
            : 'ring-1 ring-[#3b4757] ring-inset'
      } ${dimmed ? 'opacity-35 grayscale-[0.7]' : ''} ${
        onClick ? 'cursor-pointer hover:ring-[#e6edf5]' : ''
      } ${className}`}
    >
      {iconUrl && !imgFailed ? (
        <img
          src={iconUrl}
          alt={name}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className={`w-full h-full object-cover rounded-[inherit] block ${
            done ? 'opacity-45' : duplicate ? 'opacity-30 grayscale' : ''
          }`}
        />
      ) : (
        <span
          className={`tracking-tight leading-none ${
            done ? 'opacity-45' : duplicate ? 'opacity-35' : ''
          }`}
        >
          {initialsOf(name)}
        </span>
      )}

      {tier && (
        <TierBadge
          tier={tier}
          variant="mini"
          className="absolute -right-[4px] -top-[4px] z-10"
        />
      )}

      {done && (
        <span className="absolute -right-[4px] -bottom-[4px] z-10 w-[14px] h-[14px] rounded-full bg-[#3fb950] text-[#06140a] text-[9px] font-black leading-[14px] text-center shadow-[0_0_0_1.5px_#0b1016]">
          ✓
        </span>
      )}

      {duplicate && !done && (
        <span
          className="absolute left-1/2 top-1/2 w-[115%] h-[2px] bg-[#8a94a3] -translate-x-1/2 -translate-y-1/2 -rotate-45 pointer-events-none"
          aria-hidden="true"
        />
      )}
    </span>
  );
};
