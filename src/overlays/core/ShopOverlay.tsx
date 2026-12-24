import React from 'react';
import { Star } from 'lucide-react';
import type { Language } from '@core/i18n/i18n';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import { t } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';

export function ShopOverlay({
  snapshot,
  style,
  lang = 'vi',
}: {
  snapshot: LiveSnapshotPayload | null;
  style: OverlayStyle;
  lang?: Language;
}) {
  const marks = snapshot?.strategy?.shopMarks ?? [];

  return (
    <OverlayShell
      style={style}
      transparentContainer
      className="grid grid-cols-5 gap-2 p-1 items-end pointer-events-none"
    >
      {Array.from({ length: 5 }, (_, idx) => {
        const mark = marks.find((m) => m.slotIndex === idx);
        const highlighted = Boolean(mark?.highlighted);
        const isSmeech = mark?.reason === 'smeech-unlock';
        const isSkipped = mark?.reason === 'skipped-two-star';

        return (
          <div
            key={idx}
            className={`relative h-full flex flex-col justify-between p-1.5 transition ${
              isSmeech
                ? 'border-2 border-[#a78bfa] rounded-[6px] bg-[#7c5cff]/12 shadow-[0_0_12px_rgba(124,92,255,0.55)]'
                : highlighted
                  ? 'ov-shop-frame bg-[#ffcf1a]/10'
                  : 'border-2 border-transparent bg-transparent'
            }`}
          >
            {highlighted && mark && (
              <div className="flex items-start justify-between gap-1">
                {isSmeech ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#7c5cff] border border-[#ddd6fe] text-[10px] font-black leading-none text-white">
                    <Star className="w-3 h-3 fill-white text-white" />
                    Smeech
                  </span>
                ) : (
                  <span className="ov-shop-mark inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-black leading-none">
                    <Star className="w-3 h-3 fill-[#1a1200] text-[#1a1200]" />
                    {mark.reason === 'three-star'
                      ? '3★'
                      : mark.reason === 'early-guide'
                        ? t('Đầu trận', lang)
                        : t('Chốt', lang)}
                  </span>
                )}
                <span
                  className={`px-1.5 py-0.5 rounded bg-[#090d13]/90 border text-[10px] font-bold truncate max-w-[82px] ${
                    isSmeech
                      ? 'border-[#a78bfa]/75 text-[#ddd6fe]'
                      : 'border-[#ffcf1a]/60 text-[#ffcf1a]'
                  }`}
                >
                  {mark.championName}
                </span>
              </div>
            )}

            {isSkipped && (
              <span className="self-end px-1.5 py-0.5 rounded bg-[#090d13]/85 border border-[#2a3442] text-[9px] font-semibold text-[#8fa0b4]">
                2★
              </span>
            )}
          </div>
        );
      })}
    </OverlayShell>
  );
}
