import React from 'react';
import { Sparkles } from 'lucide-react';
import type { TierRank } from '@core/schemas';
import { TierBadge } from './TierBadge';

export interface AugmentBadgeProps {
  name: string;
  rarity: 'silver' | 'gold' | 'prismatic';
  tier: TierRank;
  stats?: {
    avgPlacement: number;
    top4Rate: number;
    pickRate: number;
  };
  subtitle?: string;
  className?: string;
}

const RARITY_LABEL: Record<AugmentBadgeProps['rarity'], string> = {
  silver: 'Bạc',
  gold: 'Vàng',
  prismatic: 'Kim Cương',
};

export const AugmentBadge: React.FC<AugmentBadgeProps> = ({
  name,
  rarity,
  tier,
  stats,
  subtitle,
  className = '',
}) => {
  const cardRarity =
    rarity === 'silver'
      ? 'augment-silver'
      : rarity === 'prismatic'
        ? 'augment-prismatic'
        : '';
  const iconRarity =
    rarity === 'silver'
      ? 'augment-icon-silver'
      : rarity === 'prismatic'
        ? 'augment-icon-prismatic'
        : 'augment-icon-gold';

  return (
    <div className={`augment-card ${cardRarity} ${className}`}>
      <div className={`augment-icon ${iconRarity}`}>
        <Sparkles
          className={`w-5 h-5 ${
            rarity === 'prismatic'
              ? 'text-[#8de8ff]'
              : rarity === 'gold'
                ? 'text-[#f1be2f]'
                : 'text-[#cbd5e1]'
          }`}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <strong className="truncate text-[12px] text-[#e9eef5]">{name}</strong>
          <TierBadge tier={tier} variant="overlay" className="w-[20px] h-[20px] text-[10px]" />
        </div>
        <span className="block truncate text-[10.5px] text-[#8a9bb0]">
          {subtitle ?? RARITY_LABEL[rarity]}
          {stats
            ? ` • Avg #${stats.avgPlacement.toFixed(2)} • Top4 ${Math.round(stats.top4Rate * 100)}%`
            : ''}
        </span>
      </div>
    </div>
  );
};
