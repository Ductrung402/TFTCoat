import React, { useMemo, useState } from 'react';
import {
  Copy,
  Download,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { CompTemplate, CompUnitSlot, TierRank } from '@core/schemas';
import {
  AugmentBadge,
  ChampionCard,
  HexBoard,
  ItemBadge,
  TierBadge,
  TraitPill,
  resolveTraitStyleTier,
} from '@renderer/components/ui';
import { loc, t } from '@renderer/i18n/ui-i18n';
import { useAppStore } from '@renderer/store/app-store';

export const CompsPage: React.FC = () => {
  const comps = useAppStore((s) => s.comps);
  const catalogData = useAppStore((s) => s.catalogData);
  const snapshot = useAppStore((s) => s.snapshot);
  const config = useAppStore((s) => s.config);
  const syncingMeta = useAppStore((s) => s.syncingMeta);
  const syncMeta = useAppStore((s) => s.syncMeta);
  const pinComp = useAppStore((s) => s.pinComp);
  const saveCustomComp = useAppStore((s) => s.saveCustomComp);
  const deleteCustomComp = useAppStore((s) => s.deleteCustomComp);
  const importTeamPlannerCode = useAppStore((s) => s.importTeamPlannerCode);
  const exportTeamPlannerCode = useAppStore((s) => s.exportTeamPlannerCode);

  const [tierFilter, setTierFilter] = useState<'ALL' | TierRank>('ALL');
  const [playstyleFilter, setPlaystyleFilter] = useState<string>('ALL');
  const [searchText, setSearchText] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailStage, setDetailStage] = useState<'early' | 'mid' | 'final'>('final');
  const [plannerInput, setPlannerInput] = useState('');
  const [showBuilder, setShowBuilder] = useState(false);

  const [builderName, setBuilderName] = useState('Custom Comp 4×7');
  const [builderTier, setBuilderTier] = useState<TierRank>('A');
  const [builderChampId, setBuilderChampId] = useState<string>(
    catalogData?.champions[0]?.id ?? '',
  );
  const [builderSlots, setBuilderSlots] = useState<CompUnitSlot[]>([]);

  const lang = config.language;
  const pinnedId = snapshot?.pinnedComp?.id ?? null;

  const champions = catalogData?.champions ?? [];
  const items = catalogData?.items ?? [];
  const traits = catalogData?.traits ?? [];
  const augments = catalogData?.augments ?? [];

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

  const filteredComps = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return comps.filter((c) => {
      if (tierFilter !== 'ALL' && c.tier !== tierFilter) return false;
      if (playstyleFilter !== 'ALL' && c.playstyle !== playstyleFilter) return false;
      if (!q) return true;
      const inName = c.name.toLowerCase().includes(q);
      const inUnits = c.stages.final.units.some((u) => {
        const ch = champMap.get(u.championId);
        const label = ch ? loc(ch.name, lang) : u.championId;
        return label.toLowerCase().includes(q);
      });
      return inName || inUnits;
    });
  }, [comps, tierFilter, playstyleFilter, searchText, champMap, lang]);

  const activeComp =
    filteredComps.find((c) => c.id === (selectedId ?? pinnedId)) ??
    filteredComps[0] ??
    null;

  const activeBoardUnits: CompUnitSlot[] = activeComp
    ? activeComp.stages[detailStage]?.units ?? activeComp.stages.final.units
    : [];

  const activeTraits = useMemo(() => {
    const counts = new Map<string, number>();
    const seen = new Set<string>();
    for (const slot of activeBoardUnits) {
      if (seen.has(slot.championId)) continue;
      seen.add(slot.championId);
      const ch = champMap.get(slot.championId);
      if (!ch) continue;
      for (const tr of ch.traits) counts.set(tr, (counts.get(tr) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([traitKey, count]) => {
        const trObj = traits.find(
          (tr) => tr.id === traitKey || tr.name.en === traitKey || tr.name.vi === traitKey,
        );
        const breakpoints = trObj?.breakpoints ?? [];
        const { activeMin, styleTier } = resolveTraitStyleTier(count, breakpoints);
        return {
          key: traitKey,
          name: trObj ? loc(trObj.name, lang) : traitKey.replace(/^Trait_/, ''),
          count,
          points: breakpoints.map((b) => b.min),
          activeMin,
          styleTier,
          desc: trObj ? loc(trObj.description, lang) : '',
        };
      })
      .sort((a, b) => (b.activeMin > 0 ? 1 : 0) - (a.activeMin > 0 ? 1 : 0) || b.count - a.count);
  }, [activeBoardUnits, champMap, traits, lang]);

  const toggleBuilderHex = (row: number, col: number) => {
    const existing = builderSlots.find((u) => u.row === row && u.col === col);
    if (existing) {
      setBuilderSlots(builderSlots.filter((u) => !(u.row === row && u.col === col)));
      return;
    }
    const targetChamp = builderChampId || champions[0]?.id;
    if (!targetChamp || builderSlots.length >= 10) return;
    setBuilderSlots([
      ...builderSlots,
      {
        championId: targetChamp,
        row,
        col,
        role: row <= 1 ? 'tank' : 'carry',
        targetStars: 2,
        items: [],
        altItems: [],
      },
    ]);
  };

  const handleSaveCustom = async () => {
    if (!builderName.trim() || builderSlots.length === 0) return;
    const comp: CompTemplate = {
      id: `custom_${Date.now()}`,
      name: builderName.trim(),
      isCustom: true,
      tier: builderTier,
      playstyle: 'standard',
      difficulty: 'medium',
      stages: {
        final: {
          targetLevel: Math.max(7, Math.min(9, builderSlots.length)),
          units: builderSlots,
        },
      },
      coreItems: [],
      recommendedAugments: [],
      neededEmblems: [],
      positioningNotes: 'Custom 4×7 board',
      levelingGuide: 'Standard Leveling',
    };
    await saveCustomComp(comp);
    setSelectedId(comp.id);
    setShowBuilder(false);
    setBuilderSlots([]);
  };

  return (
    <div className="space-y-4">
      {/* Filterbar */}
      <div className="filterbar">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-[#738096] absolute left-3 top-2.5" />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={t('Tìm bài meta hoặc tên tướng...', lang)}
              className="w-full h-[38px] pl-9 pr-3 rounded-[10px] bg-[#171c25] border border-[#29313e] text-xs text-[#e8edf5] outline-none focus:border-[#f1be2f]"
            />
          </div>

          <select
            value={playstyleFilter}
            onChange={(e) => setPlaystyleFilter(e.target.value)}
            className="h-[38px] px-3 rounded-[10px] bg-[#171c25] border border-[#29313e] text-xs font-semibold text-[#e8edf5] outline-none"
          >
            <option value="ALL">Playstyle: {t('Tất cả', lang)}</option>
            <option value="fast-8">Fast 8</option>
            <option value="fast-9">Fast 9</option>
            <option value="reroll-1">Reroll 1g</option>
            <option value="reroll-2">Reroll 2g</option>
            <option value="reroll-3">Reroll 3g</option>
            <option value="standard">Standard</option>
            <option value="flex">Flex</option>
          </select>

          <div className="flex items-center gap-1">
            {(['ALL', 'S', 'A', 'B', 'C'] as const).map((tier) => (
              <button
                key={tier}
                onClick={() => setTierFilter(tier)}
                className={`h-[38px] px-3 rounded-[10px] text-xs font-extrabold border transition ${
                  tierFilter === tier
                    ? 'bg-[#f1be2f] border-[#f1be2f] text-[#11151c]'
                    : 'bg-[#171c25] border-[#29313e] text-[#9da8b9] hover:text-[#eef2f8]'
                }`}
              >
                {tier === 'ALL' ? t('Tất cả', lang) : tier}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            value={plannerInput}
            onChange={(e) => setPlannerInput(e.target.value)}
            placeholder="02...TFTSet..."
            className="h-[38px] px-3 rounded-[10px] bg-[#171c25] border border-[#29313e] text-xs text-[#e8edf5] w-48 outline-none focus:border-[#f1be2f]"
          />
          <button
            onClick={async () => {
              if (!plannerInput.trim()) return;
              const res = await importTeamPlannerCode(plannerInput);
              if (res.ok && res.comp) {
                setSelectedId(res.comp.id);
                setPlannerInput('');
              }
            }}
            className="h-[38px] px-3 rounded-[10px] bg-[#14371f] border border-[#1f6b35] hover:bg-[#184427] text-[#3ddc72] text-xs font-bold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> {t('Nhập mã', lang)}
          </button>

          <button
            onClick={() => setShowBuilder((v) => !v)}
            className="h-[38px] px-3 rounded-[10px] bg-[#171c25] border border-[#29313e] hover:border-[#f1be2f] text-[#f1be2f] text-xs font-bold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> {t('Tạo bài 4×7', lang)}
          </button>

          <button
            disabled={syncingMeta}
            onClick={() => void syncMeta(true)}
            className="h-[38px] px-3 rounded-[10px] bg-[#171c25] border border-[#29313e] hover:border-[#5ec8ff] text-[#7fd3ff] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingMeta ? 'animate-spin' : ''}`} />
            {filteredComps.length} bài
          </button>
        </div>
      </div>

      {/* Custom 4x7 Hex Builder */}
      {showBuilder && (
        <div className="p-4 rounded-[14px] border border-[#f1be2f]/50 bg-[#0e141c] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-extrabold text-[#f1be2f]">
              {t('Tạo bài 4×7', lang)} ({builderSlots.length}/10)
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={builderName}
                onChange={(e) => setBuilderName(e.target.value)}
                className="h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-xs text-[#e8edf5]"
                placeholder="Tên đội hình"
              />
              <select
                value={builderTier}
                onChange={(e) => setBuilderTier(e.target.value as TierRank)}
                className="h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-xs text-[#e8edf5]"
              >
                <option value="S">Tier S</option>
                <option value="A">Tier A</option>
                <option value="B">Tier B</option>
                <option value="C">Tier C</option>
              </select>
              <select
                value={builderChampId}
                onChange={(e) => setBuilderChampId(e.target.value)}
                className="h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-xs text-[#e8edf5]"
              >
                {champions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.cost}g · {loc(c.name, lang)}
                  </option>
                ))}
              </select>
              <button
                onClick={() => void handleSaveCustom()}
                className="h-[34px] px-3.5 rounded-[8px] bg-[#f1be2f] hover:bg-[#ffd451] text-[#11151c] text-xs font-black"
              >
                Lưu đội hình
              </button>
            </div>
          </div>

          <HexBoard
            units={builderSlots}
            champions={champions}
            items={items}
            language={lang}
            variant="compact"
            onCellClick={(row, col) => toggleBuilderHex(row, col)}
          />
        </div>
      )}

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Comps Card List */}
        <div className="xl:col-span-6 space-y-2.5 max-h-[720px] overflow-y-auto pr-1">
          {filteredComps.map((comp) => {
            const isPinned = pinnedId === comp.id;
            const isSelected = activeComp?.id === comp.id;
            const railCls = `tier-rail-${comp.tier.toLowerCase()}`;

            return (
              <div
                key={comp.id}
                onClick={() => {
                  setSelectedId(comp.id);
                  setDetailStage('final');
                }}
                className={`comp-card cursor-pointer ${isSelected ? 'active' : ''}`}
              >
                <span className={`comp-tier-rail ${railCls}`} />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <TierBadge tier={comp.isCustom ? 'Custom' : comp.tier} variant="pill" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="font-extrabold text-[15px] text-[#f7f9fc] truncate">
                          {comp.name}
                        </h4>
                        {isPinned && (
                          <span className="px-2 py-0.5 rounded-full bg-[#f1be2f]/20 border border-[#f1be2f]/60 text-[#f1be2f] text-[10px] font-extrabold">
                            PINNED
                          </span>
                        )}
                      </div>
                      <div className="text-[11.5px] text-[#9da8b9] mt-0.5">
                        {comp.playstyle} · {comp.difficulty}
                        {comp.stats
                          ? ` · Avg #${comp.stats.avgPlacement.toFixed(2)} · Top4 ${Math.round(comp.stats.top4Rate * 100)}%`
                          : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void exportTeamPlannerCode(comp.id);
                      }}
                      title={t('Copy mã Riot Team Planner', lang)}
                      className="p-2 rounded-[8px] border border-[#2a3442] bg-[#141922] text-[#9da8b9] hover:border-[#f1be2f] hover:text-[#f1be2f]"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void pinComp(isPinned ? null : comp.id);
                      }}
                      title={t('Ghim lên Overlay', lang)}
                      className={`p-2 rounded-[8px] border transition ${
                        isPinned
                          ? 'bg-[#f1be2f] border-[#f1be2f] text-[#11151c]'
                          : 'bg-[#141922] border-[#2a3442] text-[#9da8b9] hover:border-[#f1be2f] hover:text-[#f1be2f]'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    {comp.isCustom && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteCustomComp(comp.id);
                        }}
                        className="p-2 rounded-[8px] border border-[#2a3442] bg-[#141922] text-[#ff6b7d] hover:border-[#ef4056]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Strip of Champions + Tiny Items */}
                <div className="flex flex-wrap gap-2 mt-3">
                  {comp.stages.final.units.map((u, idx) => {
                    const ch = champMap.get(u.championId);
                    const cLabel = ch ? loc(ch.name, lang) : u.championId;
                    return (
                      <div key={`${u.championId}-${idx}`} className="flex flex-col items-center gap-1">
                        <ChampionCard
                          name={cLabel}
                          cost={ch?.cost ?? 1}
                          iconUrl={ch?.iconUrl}
                          size="card"
                          stars={u.targetStars}
                          isCarry={u.role === 'carry'}
                        />
                        {u.items.length > 0 && (
                          <div className="flex gap-0.5">
                            {u.items.slice(0, 3).map((itId, iIdx) => {
                              const it = itemMap.get(itId);
                              return (
                                <ItemBadge
                                  key={`${itId}-${iIdx}`}
                                  name={it ? loc(it.name, lang) : itId}
                                  iconUrl={it?.iconUrl}
                                  size="tiny"
                                />
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Detail Panel */}
        <div className="xl:col-span-6 p-5 rounded-[16px] border border-[#202632] bg-[#0e121a] space-y-4">
          {activeComp ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#202632] pb-3.5">
                <div className="flex items-center gap-3">
                  <TierBadge
                    tier={activeComp.isCustom ? 'Custom' : activeComp.tier}
                    variant="pill"
                  />
                  <div>
                    <h2 className="text-lg font-black text-[#f7f9fc]">{activeComp.name}</h2>
                    <p className="text-xs text-[#9da8b9] mt-0.5">
                      {activeComp.levelingGuide || 'Fast 8 · Roll ổn định giữ máu'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void exportTeamPlannerCode(activeComp.id)}
                    className="h-[34px] px-3 rounded-[9px] border border-[#2a3442] bg-[#171c25] hover:border-[#f1be2f] text-xs font-bold text-[#e8edf5] flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" /> Team Planner
                  </button>
                  <button
                    onClick={() =>
                      void pinComp(pinnedId === activeComp.id ? null : activeComp.id)
                    }
                    className={`h-[34px] px-3.5 rounded-[9px] text-xs font-extrabold flex items-center gap-1.5 ${
                      pinnedId === activeComp.id
                        ? 'bg-[#ffd451] text-[#11151c]'
                        : 'bg-[#f1be2f] hover:bg-[#ffd451] text-[#11151c]'
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" />
                    {pinnedId === activeComp.id
                      ? t('Đang ghim (Bấm để bỏ)', lang)
                      : t('Ghim lên Overlay', lang)}
                  </button>
                </div>
              </div>

              {/* Stage Selector */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  {(['early', 'mid', 'final'] as const).map((st) => {
                    const available = st === 'final' || Boolean(activeComp.stages[st]);
                    return (
                      <button
                        key={st}
                        disabled={!available}
                        onClick={() => setDetailStage(st)}
                        className={`px-3 py-1 rounded-full text-xs font-extrabold border transition ${
                          detailStage === st
                            ? 'bg-[#f1be2f] border-[#f1be2f] text-[#11151c]'
                            : !available
                              ? 'border-[#202632] text-[#4b5563] cursor-not-allowed'
                              : 'border-[#2a3442] text-[#9da8b9] hover:text-white'
                        }`}
                      >
                        {st === 'early'
                          ? t('Đầu trận', lang)
                          : st === 'mid'
                            ? t('Giữa trận', lang)
                            : t('Đủ bộ', lang)}
                      </button>
                    );
                  })}
                </div>
                <span className="text-xs font-bold text-[#9da8b9]">
                  Lv.{activeComp.stages[detailStage]?.targetLevel ?? activeComp.stages.final.targetLevel}
                </span>
              </div>

              {/* Board + Trait Rail */}
              <div className="grid grid-cols-1 md:grid-cols-[150px_minmax(0,1fr)] gap-3 items-start">
                <div className="space-y-1.5">
                  {activeTraits.map((tr) => (
                    <TraitPill
                      key={tr.key}
                      name={tr.name}
                      count={tr.count}
                      breakpoints={tr.points}
                      activeMin={tr.activeMin}
                      styleTier={tr.styleTier}
                      variant="card"
                      description={tr.desc}
                    />
                  ))}
                </div>

                <HexBoard
                  units={activeBoardUnits}
                  champions={champions}
                  items={items}
                  language={lang}
                  variant="compact"
                />
              </div>

              {/* Recommended Augments & Positioning */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#738096]">
                    {t('Trang bị & Lõi ưu tiên', lang)}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {activeComp.coreItems.map((id) => {
                      const it = itemMap.get(id);
                      return (
                        <ItemBadge
                          key={id}
                          name={it ? loc(it.name, lang) : id}
                          iconUrl={it?.iconUrl}
                          size="medium"
                          tier={it?.tier ?? null}
                        />
                      );
                    })}
                  </div>
                  <div className="space-y-1.5">
                    {activeComp.recommendedAugments.slice(0, 3).map((augId) => {
                      const aug = augments.find((a) => a.id === augId);
                      if (!aug) return null;
                      return (
                        <AugmentBadge
                          key={aug.id}
                          name={loc(aug.name, lang)}
                          rarity={aug.rarity}
                          tier={aug.compTiers[activeComp.id] ?? aug.globalTier}
                          stats={aug.stats}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="p-3.5 rounded-[12px] border border-[#202632] bg-[#12171f] space-y-2 text-xs">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#f1be2f]">
                    {t('Ghi chú xếp bài', lang)}
                  </div>
                  <p className="text-[#cbd5e1] leading-relaxed">
                    {activeComp.positioningNotes ||
                      'Đặt chống chịu hàng trên, kẹp bảo kê quanh Carry ở góc an toàn.'}
                  </p>
                  {activeComp.neededEmblems.length > 0 && (
                    <div className="text-[#7fd3ff] font-semibold">
                      Ấn ưu tiên: {activeComp.neededEmblems.join(', ')}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="text-sm text-[#8a9bb0]">Không có đội hình khớp bộ lọc.</div>
          )}
        </div>
      </div>
    </div>
  );
};
