import React from 'react';
import type { Language } from '@core/i18n/i18n';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import { TierBadge } from '@renderer/components/ui';
import { t } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';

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

        return (
          <div
            key={offer.augmentId}
            style={{
              backgroundColor: 'rgba(8, 12, 18, 0.88)',
              boxShadow: compMatch
                ? '0 0 0 1.5px #f1be2f, 0 3px 12px rgba(0, 0, 0, 0.6)'
                : '0 3px 12px rgba(0, 0, 0, 0.6)',
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] border border-[#2a3442]/80"
          >
            <TierBadge
              tier={rank}
              variant="overlay"
              className="w-[30px] h-[30px] rounded-[6px] text-[15px]"
            />
            <div className="min-w-0 flex-1 leading-[1.25]">
              <div className="text-[12.5px] font-bold text-[#eef3f9] truncate">{offer.name}</div>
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
        );
      })}
    </OverlayShell>
  );
}
