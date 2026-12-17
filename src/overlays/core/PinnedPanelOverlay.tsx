import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  GripVertical,
  Minus,
  MoreHorizontal,
  Pencil,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SunDim,
  Upload,
  X,
} from 'lucide-react';
import type { Language } from '@core/i18n/i18n';
import type { CompUnitSlot } from '@core/schemas';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import {
  ChampionCard,
  HexBoard,
  ItemBadge,
  TierBadge,
  TraitPill,
  resolveTraitStyleTier,
} from '@renderer/components/ui';
import { loc, t } from '@renderer/i18n/ui-i18n';
import { selectCompStageTab, type CompStageTab } from '@strategy/stage-tabs';
import { OverlayShell } from '../OverlayShell';

type PanelMode = 'collapsed' | 'expanded' | 'picker' | 'unitPicker';
const BG_STEPS = [1, 0.85, 0.7, 0.55, 0.4, 0.25];

export function PinnedPanelOverlay({
  snapshot,
  style,
  lang = 'vi',
}: {
  snapshot: LiveSnapshotPayload | null;
  style: OverlayStyle;
  lang?: Language;
}) {
  const [mode, setMode] = useState<PanelMode>('expanded');
  const [mini, setMini] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [manualTab, setManualTab] = useState<CompStageTab | null>(null);
  const [search, setSearch] = useState('');
  const [swapSlotIndex, setSwapSlotIndex] = useState<number | null>(null);
  const [feedback, setFeedback] = useState('');

  const live = snapshot?.liveState ?? null;
  const comp = snapshot?.pinnedComp ?? null;
  const catalog = snapshot?.catalog;
  const activeTab: CompStageTab =
    manualTab ?? selectCompStageTab(live?.stage ?? '1-1', live?.player.level ?? 1, comp);

  useEffect(() => {
    setManualTab(null);
  }, [live?.stage]);

  const notify = (text: string) => {
    setFeedback(text);
    setTimeout(() => setFeedback(''), 2500);
  };

  const activeUnits: CompUnitSlot[] = comp
    ? comp.stages[activeTab]?.units ?? comp.stages.final.units
    : [];

  const champions = catalog?.champions ?? [];
  const items = catalog?.items ?? [];
  const traits = catalog?.traits ?? [];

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

  const activeTraitsSummary = useMemo(() => {
    const counts = new Map<string, number>();
    const seenUnits = new Set<string>();
    for (const slot of activeUnits) {
      if (seenUnits.has(slot.championId)) continue;
      seenUnits.add(slot.championId);
      const ch = champMap.get(slot.championId);
      if (!ch) continue;
      for (const tr of ch.traits) {
        counts.set(tr, (counts.get(tr) ?? 0) + 1);
      }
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
      .sort((a, b) => (b.activeMin > 0 ? 1 : 0) - (a.activeMin > 0 ? 1 : 0) || b.count - a.count)
      .slice(0, 7);
  }, [activeUnits, champMap, traits, lang]);

  const getOwnedEntry = (champId: string): { count: number; stars: number } => {
    const trackerEntry = live?.ownedUnits?.[champId];
    const fromUnits = [...(live?.board ?? []), ...(live?.bench ?? [])].filter(
      (u) => u.championId === champId,
    );
    const maxUnitStars = fromUnits.reduce((m, u) => Math.max(m, u.stars), 0);
    const count = Math.max(trackerEntry?.count ?? 0, fromUnits.length);
    const stars = Math.max(trackerEntry?.stars ?? 0, maxUnitStars);
    return { count, stars };
  };

  const champName = (id: string) => {
    const found = champMap.get(id);
    return found ? loc(found.name, lang) : id.replace(/^TFT_Unit_|^DA_(?:19_)?/i, '').replace(/19$/i, '');
  };

  const handleImportClipboard = async () => {
    const api = window.tftcoatApi;
    if (!api) return;
    const { text } = await api.readClipboard();
    const res = await api.importTeamPlannerCode(text);
    notify(
      res.ok
        ? t('Đã nhập đội hình từ mã Riot Team Planner', lang)
        : (res.error ?? t('Chưa có mã đội hình Riot Team Planner hợp lệ trong clipboard', lang)),
    );
    setMoreOpen(false);
  };

  const handleCopyCode = async () => {
    const api = window.tftcoatApi;
    if (!api || !comp) return;
    const res = await api.exportTeamPlannerCode(comp.id);
    if (res.ok && res.code) {
      await api.writeClipboard(res.code);
      notify(t('Đã sao chép mã đội hình vào clipboard', lang));
    }
    setMoreOpen(false);
  };

  const handleSwapUnit = async (newChampionId: string) => {
    if (!comp || swapSlotIndex === null || !window.tftcoatApi) return;
    const updated = structuredClone(comp);
    const targetPlan = updated.stages[activeTab] ?? updated.stages.final;
    if (targetPlan.units[swapSlotIndex]) {
      targetPlan.units[swapSlotIndex].championId = newChampionId;
      await window.tftcoatApi.quickEditComp(updated);
    }
    setSwapSlotIndex(null);
    setMode('expanded');
  };

  const handleOwnedClick = async (champId: string, delta: number) => {
    await window.tftcoatApi?.overrideOwnedUnit({ championId: champId, delta });
  };

  const handleResetOwned = async () => {
    await window.tftcoatApi?.overrideOwnedUnit({ resetAll: true });
    notify(t('Đã reset sở hữu tướng', lang));
    setMoreOpen(false);
  };

  const stepBgAlpha = () => {
    const idx = BG_STEPS.findIndex((v) => v < style.bgAlpha - 0.01);
    const next = idx >= 0 ? BG_STEPS[idx] : BG_STEPS[0];
    void window.tftcoatApi?.setOverlayStyle({ bgAlpha: next });
  };

  const heldItemSet = useMemo(
    () => new Set(snapshot?.strategy?.craft.equippedItems ?? []),
    [snapshot?.strategy?.craft.equippedItems],
  );

  const unlockedSet = useMemo(
    () => new Set(live?.unlockedChampionIds ?? []),
    [live?.unlockedChampionIds],
  );

  const carryUnits = activeUnits.filter((u) => u.items.length > 0 || u.role === 'carry').slice(0, 3);

  return (
    <OverlayShell style={style} className="relative flex flex-col text-xs select-none overflow-hidden">
      {/* Header Row */}
      <div className="flex items-center gap-1.5 px-2.5 py-1.5 border-b border-[#2a3442]">
        <GripVertical className="w-3.5 h-3.5 text-[#8a9bb0] shrink-0" />
        <TierBadge
          tier={comp ? (comp.isCustom ? 'Custom' : comp.tier) : '?'}
          variant="overlay"
          className="w-[18px] h-[18px] text-[10px]"
        />
        <span className="flex-1 min-w-0 font-bold text-[12px] text-[#e6edf5] truncate">
          {comp?.name ?? t('Chưa chốt bài', lang)}
        </span>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => setMode(mode === 'picker' ? 'expanded' : 'picker')}
            className="h-[22px] px-2 rounded-[6px] border border-[#2a3442] text-[10.5px] font-bold text-[#cdd7e3] hover:border-[#f1be2f] hover:text-[#f1be2f]"
          >
            {mode === 'picker' ? t('Đóng', lang) : t('Đổi', lang)}
          </button>

          {comp && (
            <button
              onClick={() => void window.tftcoatApi?.pinComp(null, 'panel')}
              title={t('Bỏ chốt', lang)}
              className="grid place-items-center w-[24px] h-[22px] rounded-[6px] border border-[#2a3442] text-[#ff8a98] hover:border-[#ef4056]"
            >
              <PinOff className="w-3 h-3" />
            </button>
          )}

          {comp && (
            <button
              onClick={() => {
                setSwapSlotIndex(0);
                setMode(mode === 'unitPicker' ? 'expanded' : 'unitPicker');
              }}
              title={t('Sửa nhanh tướng (4h TTL)', lang)}
              className={`grid place-items-center w-[24px] h-[22px] rounded-[6px] border ${
                mode === 'unitPicker'
                  ? 'border-[#f1be2f] text-[#f1be2f]'
                  : 'border-[#2a3442] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f]'
              }`}
            >
              <Pencil className="w-3 h-3" />
            </button>
          )}

          <button
            onClick={() => {
              setMini(false);
              setMode(mode === 'collapsed' ? 'expanded' : 'collapsed');
            }}
            title={mode === 'collapsed' ? t('Mở rộng', lang) : t('Thu gọn', lang)}
            className="grid place-items-center w-[24px] h-[22px] rounded-[6px] border border-[#2a3442] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f]"
          >
            {mode === 'collapsed' ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            onClick={() => setMini((v) => !v)}
            title={t('Thu gọn còn 1 dòng', lang)}
            className={`grid place-items-center w-[24px] h-[22px] rounded-[6px] border ${
              mini
                ? 'border-[#f1be2f] text-[#f1be2f]'
                : 'border-[#2a3442] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f]'
            }`}
          >
            {mini ? <Plus className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
          </button>

          <button
            onClick={() => setMoreOpen((v) => !v)}
            title={t('Thêm tuỳ chọn', lang)}
            className={`grid place-items-center w-[24px] h-[22px] rounded-[6px] border ${
              moreOpen
                ? 'border-[#f1be2f] text-[#f1be2f]'
                : 'border-[#2a3442] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f]'
            }`}
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => void window.tftcoatApi?.toggleOverlayWindow('pinned-panel', false)}
            title="Alt+Q"
            className="grid place-items-center w-[24px] h-[22px] rounded-[6px] border border-[#2a3442] text-[#8a9bb0] hover:border-[#ef4056] hover:text-[#ef4056]"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* More Menu Dropdown */}
      {moreOpen && (
        <div
          style={{ backgroundColor: 'rgba(9, 13, 19, 0.96)' }}
          className="absolute z-30 left-2 right-2 top-[38px] flex flex-wrap gap-1.5 p-2 rounded-[9px] border border-[#2a3442] shadow-[0_8px_20px_rgba(0,0,0,0.6)]"
        >
          <button
            onClick={() => void handleCopyCode()}
            disabled={!comp}
            className="h-[26px] px-2.5 rounded-[7px] border border-[#2a3442] bg-white/5 text-[11px] font-bold hover:border-[#f1be2f] hover:text-[#f1be2f] disabled:opacity-40 flex items-center gap-1"
          >
            <Copy className="w-3 h-3" /> {t('Mã', lang)}
          </button>
          <button
            onClick={() => void handleImportClipboard()}
            className="h-[26px] px-2.5 rounded-[7px] border border-[#2a3442] bg-white/5 text-[11px] font-bold hover:border-[#f1be2f] hover:text-[#f1be2f] flex items-center gap-1"
          >
            <Upload className="w-3 h-3" /> {t('Nhập mã', lang)}
          </button>
          <button
            onClick={stepBgAlpha}
            className="h-[26px] px-2.5 rounded-[7px] border border-[#2a3442] bg-white/5 text-[11px] font-bold hover:border-[#f1be2f] hover:text-[#f1be2f] flex items-center gap-1"
          >
            <SunDim className="w-3 h-3" /> {t('Độ đậm', lang)} ({Math.round(style.bgAlpha * 100)}%)
          </button>
          <button
            onClick={() => void handleResetOwned()}
            className="h-[26px] px-2.5 rounded-[7px] border border-[#2a3442] bg-white/5 text-[11px] font-bold hover:border-[#f1be2f] hover:text-[#f1be2f] flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" /> Reset ★
          </button>
          <button
            onClick={() => {
              void window.tftcoatApi?.triggerSidecarScan('all');
              setMoreOpen(false);
            }}
            className="h-[26px] px-2.5 rounded-[7px] border border-[#2a3442] bg-white/5 text-[11px] font-bold hover:border-[#5ec8ff] hover:text-[#5ec8ff] flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" /> ROI
          </button>
        </div>
      )}

      {feedback && (
        <div className="mx-2 mt-1 px-2 py-1 rounded-[6px] bg-[#5ec8ff]/15 text-[#cfeeff] text-[11px]">
          {feedback}
        </div>
      )}

      {!mini && (
        <>
          {/* Stage Tabs */}
          {mode !== 'picker' && (
            <div className="flex items-center gap-1 px-2.5 pt-1.5">
              {(['early', 'mid', 'final'] as const).map((tab) => {
                const disabled = tab !== 'final' && !comp?.stages[tab];
                const label =
                  tab === 'early'
                    ? t('Đầu trận', lang)
                    : tab === 'mid'
                      ? t('Giữa trận', lang)
                      : t('Đủ bộ', lang);
                return (
                  <button
                    key={tab}
                    disabled={disabled}
                    onClick={() => setManualTab(tab)}
                    className={`h-[18px] px-2 rounded-full border text-[10px] font-bold transition ${
                      activeTab === tab
                        ? 'bg-[#f1be2f] border-[#f1be2f] text-[#0d1117]'
                        : disabled
                          ? 'border-[#2a3442]/40 text-[#55657a] cursor-not-allowed'
                          : 'border-[#2a3442] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
              <span className="ml-auto text-[10px] text-[#8a9bb0] font-semibold">
                Stage {live?.stage ?? '1-1'} · Lv.{comp?.stages[activeTab]?.targetLevel ?? comp?.stages.final.targetLevel ?? 8}
              </span>
            </div>
          )}

          {/* Top Champion Strip (always visible in collapsed & expanded) */}
          {mode !== 'picker' && mode !== 'unitPicker' && comp && (
            <div className="flex items-center gap-1 px-2.5 py-1.5 overflow-x-auto overlay-scroll">
              {activeUnits.map((slot, idx) => {
                const champ = champMap.get(slot.championId);
                const owned = getOwnedEntry(slot.championId);
                const isLocked = Boolean(champ?.unlockRule && !unlockedSet.has(slot.championId));
                return (
                  <ChampionCard
                    key={`${slot.championId}-${idx}`}
                    name={champName(slot.championId)}
                    cost={champ?.cost ?? 1}
                    iconUrl={champ?.iconUrl}
                    size={activeUnits.length > 9 ? 'panelCompact' : 'panel'}
                    stars={owned.stars > 0 ? owned.stars : slot.targetStars}
                    isCarry={slot.role === 'carry' || slot.items.length > 0}
                    isLocked={isLocked}
                    owned={owned.stars > 0}
                    title={`${champName(slot.championId)} (${owned.count}x, ${owned.stars || slot.targetStars}★) — Click +1`}
                    onClick={() => void handleOwnedClick(slot.championId, 1)}
                  />
                );
              })}
            </div>
          )}

          {mode !== 'picker' && mode !== 'unitPicker' && !comp && (
            <div className="p-3 flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#8a9bb0]">
                {t('Chọn đội hình để chốt ngay trong trận · Alt+Q ẩn/hiện', lang)}
              </span>
              <button
                onClick={() => setMode('picker')}
                className="px-3 py-1.5 rounded-[8px] bg-[#f1be2f] text-[#0d1117] font-extrabold text-[11px] shrink-0"
              >
                {t('Đổi', lang)}
              </button>
            </div>
          )}

          {/* Quick Comp Picker */}
          {mode === 'picker' && (
            <div className="flex-1 min-h-0 flex flex-col gap-1.5 p-2.5 overflow-y-auto overlay-scroll">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8a9bb0] absolute left-2.5 top-2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('Tìm đội hình, tướng…', lang)}
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-[7px] bg-[#0d131a] border border-[#2a3442] text-[11.5px] text-[#e6edf5] outline-none focus:border-[#f1be2f]"
                />
              </div>
              {(catalog?.comps ?? [])
                .filter((c) => c.name.toLowerCase().includes(search.toLowerCase()))
                .map((c) => {
                  const isCurrent = comp?.id === c.id;
                  return (
                    <button
                      key={c.id}
                      onClick={() => {
                        void window.tftcoatApi?.pinComp(c.id, 'panel');
                        setMode('expanded');
                      }}
                      className={`p-2 rounded-[8px] border text-left transition ${
                        isCurrent
                          ? 'border-[#3fb950] bg-[#3fb950]/10'
                          : 'border-[#2a3442] bg-white/[0.02] hover:border-[#f1be2f] hover:bg-[#f1be2f]/10'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <TierBadge
                          tier={c.isCustom ? 'Custom' : c.tier}
                          variant="overlay"
                          className="w-[18px] h-[18px] text-[10px]"
                        />
                        <span className="flex-1 font-bold text-[11.5px] truncate">{c.name}</span>
                        <span className="text-[10px] text-[#8a9bb0]">{c.playstyle}</span>
                      </div>
                      <div className="flex gap-1 mt-1.5 overflow-hidden">
                        {c.stages.final.units.slice(0, 8).map((u, idx) => {
                          const ch = champMap.get(u.championId);
                          return (
                            <ChampionCard
                              key={`${u.championId}-${idx}`}
                              name={champName(u.championId)}
                              cost={ch?.cost ?? 1}
                              iconUrl={ch?.iconUrl}
                              size="tiny"
                            />
                          );
                        })}
                      </div>
                    </button>
                  );
                })}
            </div>
          )}

          {/* Unit Swap Picker */}
          {mode === 'unitPicker' && (
            <div className="flex-1 min-h-0 flex flex-col gap-1.5 p-2.5 overflow-y-auto overlay-scroll">
              <div className="flex items-center justify-between border-b border-[#2a3442] pb-1.5">
                <span className="font-bold text-[#e6edf5]">
                  {t('Chọn tướng thay thế ô', lang)} #{(swapSlotIndex ?? 0) + 1}
                </span>
                <button
                  onClick={() => setMode('expanded')}
                  className="px-2 py-0.5 rounded border border-[#2a3442] text-[#cdd7e3] hover:border-[#f1be2f]"
                >
                  {t('Đóng', lang)}
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {champions.map((ch) => (
                  <button
                    key={ch.id}
                    onClick={() => void handleSwapUnit(ch.id)}
                    className="flex items-center gap-1.5 p-1 rounded-[7px] bg-[#131a23] border border-[#2a3442] hover:border-[#f1be2f] text-left"
                  >
                    <ChampionCard
                      name={loc(ch.name, lang)}
                      cost={ch.cost}
                      iconUrl={ch.iconUrl}
                      size="tiny"
                    />
                    <span className="truncate text-[10.5px] font-semibold">
                      {loc(ch.name, lang)} ({ch.cost}g)
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Expanded Board + Traits + Carries */}
          {mode === 'expanded' && comp && (
            <div className="flex-1 min-h-0 overflow-y-auto overlay-scroll px-2.5 pb-2 space-y-2 border-t border-[#2a3442] pt-2">
              <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-1.5 items-start">
                <div className="flex flex-col gap-0.5 min-w-0">
                  {activeTraitsSummary.map((tr) => (
                    <TraitPill
                      key={tr.key}
                      name={tr.name}
                      count={tr.count}
                      breakpoints={tr.points}
                      activeMin={tr.activeMin}
                      styleTier={tr.styleTier}
                      variant="compact"
                      description={tr.desc}
                    />
                  ))}
                </div>

                <HexBoard
                  units={activeUnits}
                  champions={champions}
                  items={items}
                  heldItemIds={heldItemSet}
                  language={lang}
                  variant="overlay"
                  onCellClick={(r, c, existing) => {
                    if (!existing) return;
                    const idx = activeUnits.findIndex((u) => u.row === r && u.col === c);
                    if (idx >= 0) {
                      setSwapSlotIndex(idx);
                      setMode('unitPicker');
                    }
                  }}
                />
              </div>

              {carryUnits.length > 0 && (
                <div className="space-y-1">
                  {carryUnits.map((u) => {
                    const ch = champMap.get(u.championId);
                    return (
                      <div
                        key={u.championId}
                        className="flex items-center gap-2 px-2 py-1 rounded-[8px] border border-[#2a3442] bg-white/[0.02]"
                      >
                        <ChampionCard
                          name={champName(u.championId)}
                          cost={ch?.cost ?? 1}
                          iconUrl={ch?.iconUrl}
                          size="tiny"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-bold truncate">{champName(u.championId)}</div>
                        </div>
                        <div className="flex items-center gap-1">
                          {u.items.slice(0, 3).map((itId, idx) => {
                            const it = itemMap.get(itId);
                            return (
                              <ItemBadge
                                key={`${itId}-${idx}`}
                                name={it ? loc(it.name, lang) : itId}
                                iconUrl={it?.iconUrl}
                                size="small"
                                done={heldItemSet.has(itId)}
                              />
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="text-[10px] text-[#8a9bb0] bg-[#0d131a]/80 px-2 py-1.5 rounded-[7px] border border-[#2a3442]/70">
                {comp.levelingGuide || comp.positioningNotes || 'Alt+Q ẩn/hiện · Click ô Hex để đổi tướng'}
              </div>
            </div>
          )}
        </>
      )}
    </OverlayShell>
  );
}
