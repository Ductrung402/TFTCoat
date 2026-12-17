import React from 'react';

export type TraitStyleTier = 'off' | 'bronze' | 'silver' | 'gold' | 'prismatic';

export interface TraitPillProps {
  name: string;
  count: number;
  breakpoints: number[];
  activeMin?: number;
  styleTier?: TraitStyleTier;
  variant?: 'compact' | 'card';
  description?: string;
  className?: string;
}

const HEX_BG: Record<TraitStyleTier, string> = {
  off: 'bg-[#3a4451] text-[#e7edf3]',
  bronze: 'bg-gradient-to-br from-[#b3743f] to-[#7a4a24] text-white',
  silver: 'bg-gradient-to-br from-[#c9d2dc] to-[#7d8896] text-[#11161c]',
  gold: 'bg-gradient-to-br from-[#ffd66b] to-[#c58a12] text-[#1d1404]',
  prismatic: 'bg-gradient-to-br from-[#6ee7f9] via-[#c084fc] to-[#f9a8d4] text-[#160c1f]',
};

export function resolveTraitStyleTier(
  count: number,
  breakpoints: Array<{ min: number; style: string }>,
): { activeMin: number; styleTier: TraitStyleTier } {
  let activeMin = 0;
  let styleTier: TraitStyleTier = 'off';
  for (const bp of breakpoints) {
    if (count >= bp.min && bp.min >= activeMin) {
      activeMin = bp.min;
      if (bp.style === 'chromatic' || bp.style === 'prismatic') styleTier = 'prismatic';
      else if (bp.style === 'gold' || bp.style === 'unique') styleTier = 'gold';
      else if (bp.style === 'silver') styleTier = 'silver';
      else if (bp.style === 'bronze') styleTier = 'bronze';
    }
  }
  return { activeMin, styleTier };
}

export const TraitPill: React.FC<TraitPillProps> = ({
  name,
  count,
  breakpoints,
  activeMin = 0,
  styleTier = 'off',
  variant = 'compact',
  description,
  className = '',
}) => {
  const isOff = styleTier === 'off' || activeMin <= 0;

  if (variant === 'card') {
    return (
      <div
        title={description ?? name}
        className={`flex items-center gap-2 min-w-0 px-2 py-1 rounded-[7px] border border-[#222d3b] bg-[#121a24] ${
          isOff ? 'opacity-55' : ''
        } ${className}`}
      >
        <span
          className={`trait-hex-clip grid place-items-center shrink-0 w-[26px] h-[28px] text-[12px] font-black ${HEX_BG[styleTier]}`}
        >
          {count}
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-[11.5px] font-bold text-[#e6edf5] truncate">{name}</div>
          <div className="flex items-center gap-1 text-[10px] font-bold text-[#6f7d8e]">
            {breakpoints.map((pt, idx) => (
              <React.Fragment key={pt}>
                {idx > 0 && <span className="opacity-50">/</span>}
                <span className={count >= pt ? 'text-[#ffd66b]' : ''}>{pt}</span>
              </React.Fragment>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      title={description ?? name}
      className={`grid grid-cols-[18px_minmax(0,1fr)] items-center gap-1 px-1 py-0.5 rounded-[4px] bg-[#0a1016]/85 ${
        isOff ? 'opacity-60' : ''
      } ${className}`}
    >
      <span
        className={`trait-hex-clip w-[18px] h-[20px] grid place-items-center text-[10px] font-extrabold ${HEX_BG[styleTier]}`}
      >
        {count}
      </span>
      <div className="min-w-0 leading-[1.05]">
        <div
          className={`text-[10.5px] font-bold truncate ${
            isOff ? 'text-[#8a9bb0]' : 'text-[#e6edf5]'
          }`}
        >
          {name}
        </div>
        <div className="text-[9px] text-[#8a9bb0] truncate">
          {breakpoints.length > 0
            ? breakpoints.map((pt, idx) => (
                <React.Fragment key={pt}>
                  {idx > 0 && ' › '}
                  <span className={activeMin === pt ? 'text-[#ffd76a] font-extrabold' : ''}>
                    {pt}
                  </span>
                </React.Fragment>
              ))
            : `${count}`}
        </div>
      </div>
    </div>
  );
};
