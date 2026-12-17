import React, { useMemo } from 'react';
import { ArrowRight, Compass } from 'lucide-react';
import { ChampionCard, HexBoard, ItemBadge } from '@renderer/components/ui';
import { loc, t } from '@renderer/i18n/ui-i18n';
import { useAppStore } from '@renderer/store/app-store';

export const EarlyGuidePage: React.FC = () => {
  const catalogData = useAppStore((s) => s.catalogData);
  const lang = useAppStore((s) => s.config.language);

  const champions = catalogData?.champions ?? [];
  const items = catalogData?.items ?? [];

  const champMap = useMemo(() => {
    const m = new Map<string, (typeof champions)[number]>();
    for (const c of champions) m.set(c.id, c);
    return m;
  }, [champions]);

  const itemMap = useMemo(() => {
    const m = new Map<string, (typeof items)[number]>();
    for (const it of items) m.set(it.id, it);
    return m;
  }, [items]);

  const formations = catalogData?.earlyFormations ?? [];

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-[14px] border border-[#202632] bg-[#0e121a] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-[#f7f9fc] flex items-center gap-2">
            <Compass className="w-4 h-4 text-[#3fb950]" />
            {t('Hướng dẫn giữ máu đầu trận (Stage 2–3 Holder Boards)', lang)}
          </h2>
          <p className="text-xs text-[#9da8b9] mt-0.5">
            Đội hình tạm cầm đồ tối ưu ở cấp 4–6 trước khi xoay sang carry 4–5 vàng giai đoạn cuối trận.
          </p>
        </div>
        <span className="px-3 py-1 rounded-full bg-[#171c25] border border-[#29313e] text-xs font-bold text-[#f1be2f]">
          {formations.length} Form
        </span>
      </div>

      <div className="space-y-3">
        {formations.map((f) => {
          const holder = champMap.get(f.holderChampionId);
          const holderItems = f.units.find((u) => u.championId === f.holderChampionId)?.items ?? [];

          return (
            <div key={f.id} className="early-formation-row">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#f1be2f]/15 border border-[#f1be2f]/50 text-[#f1be2f] text-[10.5px] font-extrabold">
                    {f.targetStage}
                  </span>
                  <strong className="text-sm text-[#f7f9fc]">{f.name}</strong>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#3fb950] font-semibold">
                  <span>{holder ? loc(holder.name, lang) : f.holderChampionId}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span className="text-[#ffd54f]">
                    {f.targetCarryIds
                      .map((id) => {
                        const c = champMap.get(id);
                        return c ? loc(c.name, lang) : id;
                      })
                      .join(', ')}
                  </span>
                </div>

                {holderItems.length > 0 && (
                  <div className="flex items-center gap-1.5 pt-1">
                    {holderItems.map((itId) => {
                      const it = itemMap.get(itId);
                      return (
                        <ItemBadge
                          key={itId}
                          name={it ? loc(it.name, lang) : itId}
                          iconUrl={it?.iconUrl}
                          size="small"
                        />
                      );
                    })}
                  </div>
                )}

                <p className="text-xs text-[#9da8b9] leading-relaxed">{f.notes}</p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-4 items-center">
                <div className="flex flex-wrap gap-3">
                  {f.units.map((u, idx) => {
                    const ch = champMap.get(u.championId);
                    const cLabel = ch ? loc(ch.name, lang) : u.championId;
                    return (
                      <div key={`${u.championId}-${idx}`} className="flex flex-col items-center gap-1">
                        <ChampionCard
                          name={cLabel}
                          cost={ch?.cost ?? 1}
                          iconUrl={ch?.iconUrl}
                          size="card"
                          isCarry={u.championId === f.holderChampionId}
                          className="!shadow-[inset_0_0_0_2px_#22c55e]"
                        />
                        <span className="text-[11px] text-[#dce5f0] font-semibold max-w-[68px] truncate">
                          {cLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <HexBoard
                  units={f.units}
                  champions={champions}
                  items={items}
                  language={lang}
                  variant="overlay"
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
