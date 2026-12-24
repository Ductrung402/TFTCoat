import React from 'react';
import type { Language } from '@core/i18n/i18n';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import { TierBadge } from '@renderer/components/ui';
import { t } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';

const RARITY_LABELS = {
  silver: { vi: 'Bạc', en: 'Silver', cls: 'bg-[#94a3b8]/20 text-[#cbd5e1] border-[#94a3b8]/50' },
  gold: { vi: 'Vàng', en: 'Gold', cls: 'bg-[#f1be2f]/20 text-[#ffd35a] border-[#f1be2f]/50' },
  prismatic: { vi: 'Kim Cương', en: 'Prismatic', cls: 'bg-[#a855f7]/25 text-[#e9d5ff] border-[#c084fc]/60' },
} as const;

export function AugmentOverlay({
  snapshot,
  style,
  lang = 'vi',
}: {
  snapshot: LiveSnapshotPayload | null;
  style: OverlayStyle;
  lang?: Language;
}) {
  const offers = snapshot?.strategy?.augmentOffers ?? [];

  return (
    <OverlayShell
      style={style}
      transparentContainer
      className="grid grid-cols-3 gap-4 p-2 items-start pointer-events-none"
    >
      {offers.map((offer) => {
        const compMatch = offer.isCompSpecific;
        const weak = offer.confidence > 0 && offer.confidence < 0.78 && offer.source === 'onnx';
        const rank = weak ? '?' : offer.tier;
        const rar = RARITY_LABELS[offer.rarity ?? 'gold'];
        const avgPlace = offer.stats?.avgPlacement ?? 4.5;
        const top4Pct = Math.round((offer.stats?.top4Rate ?? 0.5) * 100);
        const winPct = Math.round((offer.stats?.winRate ?? 0.1) * 100);

        return (
          <div
            key={offer.augmentId}
            style={{
              backgroundColor: 'rgba(8, 12, 18, 0.92)',
              boxShadow: compMatch
                ? '0 0 0 1.5px #f1be2f, 0 3px 12px rgba(0, 0, 0, 0.65)'
                : '0 3px 12px rgba(0, 0, 0, 0.65)',
            }}
            className="flex flex-col gap-1.5 px-2.5 py-2 rounded-[9px] border border-[#2a3442]/80"
          >
            <div className="flex items-center gap-2">
              <TierBadge
                tier={rank}
                variant="overlay"
                className="w-[30px] h-[30px] rounded-[6px] text-[15px] shrink-0"
              />
              <div className="min-w-0 flex-1 leading-[1.25]">
                <div className="flex items-center gap-1.5">
                  <span className="text-[12.5px] font-bold text-[#eef3f9] truncate">{offer.name}</span>
                  <span className={`px-1 py-0.2 rounded text-[8.5px] font-bold border shrink-0 ${rar.cls}`}>
                    {rar[lang]}
                  </span>
                </div>
                <div
                  className={`text-[10.5px] truncate ${
                    compMatch ? 'text-[#f1be2f] font-bold' : 'text-[#8fa0b4]'
                  }`}
                >
                  {weak
                    ? t('Chưa chắc chắn', lang)
                    : compMatch
                      ? t('Hợp bài ghim', lang)
                      : t('Tier list chung', lang)}{' '}
                  · {offer.source.toUpperCase()} {Math.round(offer.confidence * 100)}%
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1 pt-1 border-t border-[#202938] text-center text-[10px]">
              <div className="rounded bg-[#111824] py-0.5">
                <span className="text-[#8a9bb0]">Avg </span>
                <strong className={avgPlace <= 4.2 ? 'text-[#3fb950]' : 'text-[#e6edf5]'}>
                  {avgPlace.toFixed(2)}
                </strong>
              </div>
              <div className="rounded bg-[#111824] py-0.5">
                <span className="text-[#8a9bb0]">Top4 </span>
                <strong className="text-[#f1be2f]">{top4Pct}%</strong>
              </div>
              <div className="rounded bg-[#111824] py-0.5">
                <span className="text-[#8a9bb0]">Win </span>
                <strong className="text-[#5ec8ff]">{winPct}%</strong>
              </div>
            </div>
          </div>
        );
      })}
    </OverlayShell>
  );
}
