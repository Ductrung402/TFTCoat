import React from 'react';
import type { Language } from '@core/i18n/i18n';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import { ChampionCard, ItemBadge, TierBadge } from '@renderer/components/ui';
import { loc, t } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';

export function CarouselOverlay({
  snapshot,
  style,
  lang = 'vi',
}: {
  snapshot: LiveSnapshotPayload | null;
  style: OverlayStyle;
  lang?: Language;
}) {
  const carousel = snapshot?.strategy?.carousel;
  const compName = snapshot?.pinnedComp?.name ?? '';
  const items = snapshot?.catalog.items ?? [];
  const champions = snapshot?.catalog.champions ?? [];

  const rows = carousel?.topComponents ?? [];

  return (
    <OverlayShell
      style={style}
      transparentContainer
      className="p-2 flex flex-col items-stretch text-[13px]"
    >
      <div
        style={{
          backgroundColor: `rgba(11, 16, 22, ${0.92 * style.bgAlpha + 0.08})`,
          boxShadow: '0 0 0 1.5px rgba(255, 218, 101, 0.7), 0 6px 18px rgba(0, 0, 0, 0.5)',
        }}
        className="rounded-[12px] p-2.5 text-[#e5ebf3]"
      >
        <div className="overlay-drag-handle flex items-baseline gap-2 mb-2">
          <span className="text-[#ffda65] font-black tracking-wide text-[12.5px]">
            TFTCoat · {t('ĐI CHỢ', lang)}
          </span>
          {compName && (
            <span className="text-[#cbd5e1] text-[11px] truncate flex-1">{compName}</span>
          )}
          <button
            onClick={() => void window.tftcoatApi?.toggleOverlayWindow('carousel', false)}
            title={t('Ẩn', lang)}
            className="overlay-no-drag px-1.5 py-0.5 rounded border border-[#2a3442] text-[10px] text-[#8a9bb0] hover:border-[#ef4056] hover:text-[#ef4056]"
          >
            ✕
          </button>
        </div>

        <div className="space-y-1">
          {rows.length === 0 ? (
            <div className="text-[11px] text-[#8a9bb0] py-2">
              {t('Ưu tiên mảnh ghép đồ chuẩn cho Carry chính.', lang)}
            </div>
          ) : (
            rows.map((comp, idx) => {
              const it = items.find((i) => i.id === comp.itemId);
              const offer = carousel?.offers.find((o) => o.itemId === comp.itemId);
              const champ = offer?.championId
                ? champions.find((c) => c.id === offer.championId)
                : undefined;
              const tier = idx === 0 ? 'S' : idx === 1 ? 'A' : idx === 2 ? 'B' : 'C';

              return (
                <div
                  key={comp.itemId}
                  className="grid grid-cols-[auto_auto_1fr_auto] items-center gap-2 px-2 py-1.5 rounded-[9px] bg-[#131b26]/85 border border-[#253040]"
                >
                  <TierBadge
                    tier={tier}
                    variant="overlay"
                    className="w-[22px] h-[22px] !rounded-full text-[11px] shadow-[0_0_0_2px_rgba(6,9,14,0.85)]"
                  />
                  <ItemBadge
                    name={it ? loc(it.name, lang) : comp.itemName}
                    iconUrl={it?.iconUrl}
                    size="tray"
                    className="ring-[#c8a24a]"
                  />
                  <div className="min-w-0">
                    <div className="font-bold text-[12px] truncate text-[#eef3f9]">
                      {it ? loc(it.name, lang) : comp.itemName}
                    </div>
                    <div className="text-[10px] text-[#94a3b8] truncate">
                      {comp.unlocksNow.length > 0
                        ? `${t('Ghép ngay', lang)}: ${comp.unlocksNow[0]}`
                        : `${t('Cần', lang)} ×${comp.needCount}`}
                    </div>
                  </div>
                  <div className="grid justify-items-center gap-0.5">
                    {champ ? (
                      <ChampionCard
                        name={loc(champ.name, lang)}
                        cost={champ.cost}
                        iconUrl={champ.iconUrl}
                        size="tiny"
                        shape="circle"
                      />
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-[#ffda65] text-[#1b1300] text-[9.5px] font-black whitespace-nowrap">
                        {comp.unlocksNow.length > 0 ? t('Ưu tiên', lang) : t('Trong bài', lang)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="mt-2 text-[10px] text-[#94a3b8]">
          {t('Xếp theo tier trang bị + khay đồ của đội hình đang chốt', lang)}
        </div>
      </div>
    </OverlayShell>
  );
}
