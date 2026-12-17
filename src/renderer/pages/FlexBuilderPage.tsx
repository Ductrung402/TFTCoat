import React, { useEffect, useMemo, useState } from 'react';
import { Pin, Sparkles, Wand2 } from 'lucide-react';
import {
  AugmentBadge,
  ChampionCard,
  HexBoard,
  ItemBadge,
  TierBadge,
} from '@renderer/components/ui';
import { loc, t } from '@renderer/i18n/ui-i18n';
import { useAppStore } from '@renderer/store/app-store';
import type { FlexEvaluation } from '@strategy/flex-engine';

export const FlexBuilderPage: React.FC = () => {
  const catalogData = useAppStore((s) => s.catalogData);
  const comps = useAppStore((s) => s.comps);
  const config = useAppStore((s) => s.config);
  const evaluateFlex = useAppStore((s) => s.evaluateFlex);
  const pinComp = useAppStore((s) => s.pinComp);
  const lang = config.language;

  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [selectedChamps, setSelectedChamps] = useState<string[]>([]);
  const [selectedAugments, setSelectedAugments] = useState<string[]>([]);
  const [costTab, setCostTab] = useState<number>(0);
  const [results, setResults] = useState<FlexEvaluation[]>([]);
  const [previewCompId, setPreviewCompId] = useState<string | null>(null);

  const champions = catalogData?.champions ?? [];
  const itemsList = useMemo(
    () =>
      (catalogData?.items ?? []).filter(
        (i) => i.category === 'component' || i.category === 'completed',
      ),
    [catalogData],
  );
  const augmentsList = catalogData?.augments ?? [];

  const runEval = async (
    items = selectedItems,
    championIds = selectedChamps,
    augmentIds = selectedAugments,
  ) => {
    const res = await evaluateFlex({
      items,
      championIds,
      augmentIds,
      stage: '3-2',
      gold: 30,
    });
    setResults(res);
    if (res[0] && !previewCompId) setPreviewCompId(res[0].compId);
  };

  useEffect(() => {
    void runEval(selectedItems, selectedChamps, selectedAugments);
  }, [catalogData]);

  const toggle = (list: string[], setter: (next: string[]) => void, id: string, max: number) => {
    const next = list.includes(id)
      ? list.filter((x) => x !== id)
      : list.length >= max
        ? list
        : [...list, id];
    setter(next);
    return next;
  };

  const previewComp =
    comps.find((c) => c.id === (previewCompId ?? results[0]?.compId)) ?? comps[0] ?? null;

  return (
    <div className="suggest-grid items-start">
      {/* Column 1: Resource Picker */}
      <div className="space-y-4">
        <div className="p-4 rounded-[12px] border border-[#202632] bg-[#0e121a] space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#f1be2f] flex items-center gap-1.5">
              <Wand2 className="w-3.5 h-3.5" /> {t('Chọn Trang bị / Mảnh', lang)} ({selectedItems.length}/8)
            </h3>
            <button
              onClick={() => {
                setSelectedItems([]);
                setSelectedChamps([]);
                setSelectedAugments([]);
                void runEval([], [], []);
              }}
              className="text-[11px] text-[#8a9bb0] hover:text-[#f1be2f]"
            >
              {t('Xoá lựa chọn', lang)}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto pr-1">
            {itemsList.map((it) => {
              const active = selectedItems.includes(it.id);
              return (
                <button
                  key={it.id}
                  onClick={() => {
                    const next = toggle(selectedItems, setSelectedItems, it.id, 8);
                    void runEval(next, selectedChamps, selectedAugments);
                  }}
                  title={loc(it.name, lang)}
                  className={`p-1 rounded-[8px] border transition flex items-center gap-1.5 text-[11px] ${
                    active
                      ? 'border-[#f1be2f] bg-[#2a2313] text-[#ffd54f] font-bold'
                      : 'border-[#252d39] bg-[#151b24] text-[#cbd5e1] hover:border-[#394353]'
                  }`}
                >
                  <ItemBadge name={loc(it.name, lang)} iconUrl={it.iconUrl} size="small" />
                  <span className="max-w-[96px] truncate">{loc(it.name, lang)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-4 rounded-[12px] border border-[#202632] bg-[#0e121a] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#e6edf5]">
              {t('Tướng đang giữ', lang)} ({selectedChamps.length}/8)
            </h3>
            <div className="flex gap-1">
              {[0, 1, 2, 3, 4, 5].map((c) => (
                <button
                  key={c}
                  onClick={() => setCostTab(c)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    costTab === c
                      ? 'bg-[#f1be2f] text-[#11151c]'
                      : 'bg-[#171c25] text-[#8a9bb0]'
                  }`}
                >
                  {c === 0 ? t('Tất cả', lang) : `${c}g`}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto pr-1">
            {champions
              .filter((c) => costTab === 0 || c.cost === costTab)
              .map((c) => {
                const active = selectedChamps.includes(c.id);
                return (
                  <button
                    key={c.id}
                    onClick={() => {
                      const next = toggle(selectedChamps, setSelectedChamps, c.id, 8);
                      void runEval(selectedItems, next, selectedAugments);
                    }}
                    className={`p-1 rounded-[8px] border transition flex items-center gap-1.5 text-[11px] ${
                      active
                        ? 'border-[#3fb950] bg-[#0f291c] text-[#86efac] font-bold'
                        : 'border-[#252d39] bg-[#151b24] text-[#cbd5e1] hover:border-[#394353]'
                    }`}
                  >
                    <ChampionCard name={loc(c.name, lang)} cost={c.cost} iconUrl={c.iconUrl} size="tiny" />
                    <span className="truncate max-w-[80px]">{loc(c.name, lang)}</span>
                  </button>
                );
              })}
          </div>
        </div>

        <div className="p-4 rounded-[12px] border border-[#202632] bg-[#0e121a] space-y-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#e6edf5]">
            {t('Lõi công nghệ đã chọn', lang)} ({selectedAugments.length}/3)
          </h3>
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {augmentsList.map((a) => {
              const active = selectedAugments.includes(a.id);
              return (
                <button
                  key={a.id}
                  onClick={() => {
                    const next = toggle(selectedAugments, setSelectedAugments, a.id, 3);
                    void runEval(selectedItems, selectedChamps, next);
                  }}
                  className={`w-full text-left rounded-[11px] transition ${
                    active ? 'ring-2 ring-[#f1be2f]' : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  <AugmentBadge name={loc(a.name, lang)} rarity={a.rarity} tier={a.globalTier} />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Column 2: Ranked Flex Results */}
      <div className="p-4 rounded-[12px] border border-[#202632] bg-[#0e121a] space-y-3">
        <div className="border-b border-[#202632] pb-2.5">
          <h3 className="text-sm font-extrabold text-[#f1be2f] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4" /> {t('Xếp hạng Flex Engine (75% Đồ / 25% Lõi)', lang)}
          </h3>
          <p className="text-[11px] text-[#8a9bb0] mt-0.5">
            0.75 × ItemScore + 0.25 × AugmentScore · SWITCH_MARGIN = +8
          </p>
        </div>

        <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
          {results.map((r, idx) => {
            const isSelected = (previewCompId ?? results[0]?.compId) === r.compId;
            return (
              <div
                key={r.compId}
                onClick={() => setPreviewCompId(r.compId)}
                className={`p-3 rounded-[10px] border cursor-pointer transition ${
                  isSelected
                    ? 'border-[#f1be2f] bg-[#2a2313]/50'
                    : 'border-[#252d39] bg-[#141922] hover:border-[#394353]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <TierBadge tier={r.tier} variant="overlay" className="w-[24px] h-[24px] text-[12px]" />
                    <span className="text-xs font-black text-[#f1be2f]">#{idx + 1}</span>
                    <span className="font-bold text-sm text-[#f7f9fc] truncate">{r.compName}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2 py-0.5 rounded bg-[#f1be2f]/15 border border-[#f1be2f]/50 text-xs font-black text-[#ffd54f]">
                      {r.totalScore.toFixed(1)}đ
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void pinComp(r.compId);
                      }}
                      className="px-2.5 py-1 rounded-[7px] bg-[#f1be2f] hover:bg-[#ffd451] text-[#11151c] text-xs font-extrabold flex items-center gap-1"
                    >
                      <Pin className="w-3 h-3" /> {t('Ghim', lang)}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-[11px] text-[#9da8b9] mt-2">
                  <div>Đồ: <strong className="text-[#e6edf5]">{r.itemScore.toFixed(1)}</strong></div>
                  <div>Lõi: <strong className="text-[#e6edf5]">{r.augmentScore.toFixed(1)}</strong></div>
                  <div>Khớp: <strong className="text-[#3fb950]">{Math.round(r.completedMatchRatio * 100)}%</strong></div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Column 3: Comp Preview with HexBoard */}
      <div className="p-4 rounded-[12px] border border-[#202632] bg-[#0e121a] space-y-3">
        {previewComp ? (
          <>
            <div className="flex items-center justify-between border-b border-[#202632] pb-2.5">
              <div>
                <div className="text-[10.5px] font-bold uppercase text-[#f1be2f]">Preview Board</div>
                <h4 className="font-extrabold text-sm text-white">{previewComp.name}</h4>
              </div>
              <button
                onClick={() => void pinComp(previewComp.id)}
                className="px-3 py-1.5 rounded-[8px] bg-[#f1be2f] hover:bg-[#ffd451] text-[#11151c] text-xs font-extrabold flex items-center gap-1"
              >
                <Pin className="w-3.5 h-3.5" /> {t('Ghim lên Overlay', lang)}
              </button>
            </div>
            <HexBoard
              units={previewComp.stages.final.units}
              champions={champions}
              items={catalogData?.items ?? []}
              language={lang}
              variant="compact"
            />
            <p className="text-xs text-[#9da8b9] leading-relaxed">
              {previewComp.levelingGuide || previewComp.positioningNotes}
            </p>
          </>
        ) : (
          <div className="text-xs text-[#8a9bb0]">Chọn 1 bài ở danh sách giữa để xem bàn cờ.</div>
        )}
      </div>
    </div>
  );
};
