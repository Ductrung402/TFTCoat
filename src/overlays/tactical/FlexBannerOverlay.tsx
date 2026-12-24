import React from 'react';
import { ArrowRightLeft } from 'lucide-react';
import type { Language } from '@core/i18n/i18n';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import { TierBadge } from '@renderer/components/ui';
import { t } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';

export function FlexBannerOverlay({
  snapshot,
  style,
  lang = 'vi',
}: {
  snapshot: LiveSnapshotPayload | null;
  style: OverlayStyle;
  lang?: Language;
}) {
  const flex = snapshot?.strategy?.flex;
  if (!flex?.shouldPivot || !flex.recommendedComp) return null;

  const rec = flex.recommendedComp;

  return (
    <OverlayShell
      style={style}
      transparentContainer
      className="p-1 flex items-center"
    >
      <div
        style={{
          backgroundColor: `rgba(18, 16, 10, ${Math.min(0.94, style.bgAlpha + 0.2)})`,
        }}
        className="overlay-drag-handle w-full px-3 py-2 rounded-[10px] border border-dashed border-[#f1be2f]/75 flex items-center justify-between gap-2.5 shadow-[0_6px_18px_rgba(0,0,0,0.5)]"
      >
        <TierBadge
          tier={rec.tier}
          variant="overlay"
          className="w-[24px] h-[24px] text-[12px]"
        />
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-extrabold text-[#f1be2f] flex items-center gap-1">
            <ArrowRightLeft className="w-3 h-3" /> {t('Gợi ý xoay bài', lang)} (+8)
          </div>
          <div className="text-[12px] font-bold text-[#eef2f7] truncate">
            {rec.compName}{' '}
            <span className="text-[10.5px] font-semibold text-[#a9b6c6]">
              · {rec.totalScore.toFixed(0)}đ ({Math.round(rec.completedMatchRatio * 100)}% đồ)
            </span>
          </div>
        </div>
        <button
          onClick={() => void window.tftcoatApi?.acceptFlexPivot(rec.compId)}
          className="overlay-no-drag px-2.5 py-1 rounded-[6px] border border-[#f1be2f]/80 bg-[#2a2313] hover:bg-[#f1be2f] hover:text-[#11151c] text-[#ffd35a] text-[11px] font-extrabold shrink-0 transition"
        >
          {t('Chốt', lang)}
        </button>
      </div>
    </OverlayShell>
  );
}
