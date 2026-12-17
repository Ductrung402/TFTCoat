import React from 'react';
import type { TierRank } from '@core/schemas';

export interface TierBadgeProps {
  tier?: TierRank | '?' | 'Custom' | null;
  variant?: 'pill' | 'overlay' | 'mini';
  className?: string;
}

const OVERLAY_BG: Record<string, string> = {
  S: 'bg-[#ef4056] text-white',
  A: 'bg-[#f5c518] text-[#0d1117]',
  B: 'bg-[#4b9fea] text-white',
  C: 'bg-[#6b7280] text-white',
  Custom: 'bg-[#12324a] text-[#7fd3ff] border border-[#5ec8ff]/60',
  '?': 'bg-[#2a323d] text-[#8b98a8]',
};

const PILL_CLASS: Record<string, string> = {
  S: 'tier-s',
  A: 'tier-a',
  B: 'tier-b',
  C: 'tier-c',
  Custom: 'tier-custom',
};

export const TierBadge: React.FC<TierBadgeProps> = ({
  tier,
  variant = 'pill',
  className = '',
}) => {
  const label = tier ?? '?';

  if (variant === 'mini') {
    const colorCls = OVERLAY_BG[label] ?? OVERLAY_BG['?'];
    return (
      <span
        className={`inline-grid place-items-center w-[15px] h-[15px] rounded-[4px] text-[9px] font-black leading-none shadow-[0_0_0_1.5px_#0b1016] ${colorCls} ${className}`}
      >
        {label === 'Custom' ? '★' : label}
      </span>
    );
  }

  if (variant === 'overlay') {
    const colorCls = OVERLAY_BG[label] ?? OVERLAY_BG['?'];
    return (
      <span
        className={`inline-grid place-items-center rounded-[5px] font-black leading-none shrink-0 ${colorCls} ${className}`}
      >
        {label === 'Custom' ? '★' : label}
      </span>
    );
  }

  const pillCls = PILL_CLASS[label] ?? 'tier-c';
  return (
    <span className={`tier-pill ${pillCls} ${className}`}>
      {label === 'Custom' ? '★' : label}
    </span>
  );
};
