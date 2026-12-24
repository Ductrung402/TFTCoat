import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  GripVertical,
  Layers,
  Lock,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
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
import { LEVEL_COST_BUDGET } from '@strategy/level-cost-budget';
import type { SmeechUnlockResult } from '@strategy/smeech-unlock-solver';
import type { TraitFlexBoardSuggestion } from '@strategy/trait-flex-engine';
import {
  ChampionCard,
  HexBoard,
  ItemBadge,
  TierBadge,
  TraitPill,
  resolveTraitStyleTier,
} from '@renderer/components/ui';
import { loc, t } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';

type PanelMode = 'expanded' | 'picker' | 'unitPicker';
type PanelView = 'comp' | 'smeech' | 'flex';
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
  const [view, setView] = useState<PanelView>('comp');
  const [moreOpen, setMoreOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [swapSlotIndex, setSwapSlotIndex] = useState<number | null>(null);
  const [feedback, setFeedback] = useState('');

  // Inline Smeech & Flex states
  const [plannerInput, setPlannerInput] = useState('');
  const [smeechBoardIds, setSmeechBoardIds] = useState<string[]>([]);
  const [smeechMaxSlots, setSmeechMaxSlots] = useState<8 | 9 | 10>(9);
  const [smeechResult, setSmeechResult] = useState<SmeechUnlockResult | null>(null);

  const [flexCoreIds, setFlexCoreIds] = useState<string[]>([]);
  const [flexLevel, setFlexLevel] = useState<7 | 8 | 9 | 10>(8);
  const [flexTargetTraits, setFlexTargetTraits] = useState<number>(0);
  const [flexEmblems, setFlexEmblems] = useState<string[]>([]);
  const [flexResults, setFlexResults] = useState<TraitFlexBoardSuggestion[]>([]);

  const [showInlineChampPicker, setShowInlineChampPicker] = useState(false);
  const [inlineChampSearch, setInlineChampSearch] = useState('');
  const [collabSearch, setCollabSearch] = useState('');

  const live = snapshot?.liveState ?? null;
  const comp = snapshot?.pinnedComp ?? null;
  const catalog = snapshot?.catalog;
  const sm = snapshot?.strategy?.setMechanics;
  const collabRoster = sm?.collabRoster ?? [];

  const notify = (text: string) => {
    setFeedback(text);
    setTimeout(() => setFeedback(''), 2500);
  };

  const activeUnits: CompUnitSlot[] = comp ? comp.stages.final.units : [];

  const champions = catalog?.champions ?? [];
  const items = catalog?.items ?? [];
  const traits = catalog?.traits ?? [];
  const emblemsList = useMemo(
    () => items.filter((i) => i.category === 'emblem'),
    [items],
  );

  useEffect(() => {
    let alive = true;
    const api = window.tftcoatApi;
    if (!api || champions.length === 0) return;

    if (view === 'smeech') {
      void api
        .solveSmeech({
          boardUnits: smeechBoardIds,
          emblems: flexEmblems,
          maxSlots: smeechMaxSlots,
          targetTraits: 9,
          mode: 'optimal_swap',
          collabRoster,
        })
        .then((res) => {
          if (alive) setSmeechResult(res);
        });
    } else if (view === 'flex') {
      void api
        .solveTraitFlex({
          targetLevel: flexLevel,
          targetTraits: flexTargetTraits,
          coreUnits: flexCoreIds,
          emblems: flexEmblems,
          collabRoster,
        })
        .then((res) => {
          if (alive) setFlexResults(res);
        });
    }

    return () => {
      alive = false;
    };
  }, [
    view,
    champions.length,
    smeechBoardIds,
    smeechMaxSlots,
    flexCoreIds,
    flexLevel,
    flexTargetTraits,
    flexEmblems,
    collabRoster.join(','),
  ]);

  const handleDecodeInline = async (rawCode: string, target: 'smeech' | 'flex') => {
    const api = window.tftcoatApi;
    const code = rawCode.trim();
    if (!api || !code) return;
    const res = await api.decodeTeamPlannerCode(code);
    if (!res.ok || res.championIds.length === 0) {
      notify(res.error ?? t('Không khớp tướng nào', lang));
      return;
    }
    setPlannerInput('');
    if (target === 'smeech') {
      const next = res.championIds.slice(0, 10);
      setSmeechBoardIds(next);
      notify(`${t('Khớp tướng', lang)}: ${next.length} (Smeech)`);
    } else {
      const next = res.championIds.slice(0, 8);
      setFlexCoreIds(next);
      notify(`${t('Khớp tướng', lang)}: ${next.length} (Flex)`);
    }
  };

  const handlePasteInline = async (target: 'smeech' | 'flex') => {
    const api = window.tftcoatApi;
    if (!api) return;
    const clip = await api.readClipboard();
    const text = clip.text?.trim() ?? '';
    if (!text) {
      notify('Clipboard đang trống');
      return;
    }
    setPlannerInput(text);
    await handleDecodeInline(text, target);
  };

  const toggleEmblem = (id: string) => {
    setFlexEmblems((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 6 ? prev : [...prev, id],
    );
  };

  const toggleCollab = (id: string) => {
    const next = collabRoster.includes(id)
      ? collabRoster.filter((x) => x !== id)
      : collabRoster.length >= 6
        ? collabRoster
        : [...collabRoster, id];
    const collabLvl: 7 | 8 | 9 = flexLevel >= 9 ? 9 : flexLevel === 7 ? 7 : 8;
    void window.tftcoatApi?.setTacticalState({ collabRoster: next, collabTargetLevel: collabLvl });
  };

  const filteredInlineChamps = useMemo(() => {
    const q = inlineChampSearch.trim().toLowerCase();
    return champions
      .filter(
        (c) =>
          !q ||
          c.name.vi.toLowerCase().includes(q) ||
          c.name.en.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q),
      )
      .slice(0, 28);
  }, [champions, inlineChampSearch]);

  const filteredCollabPool = useMemo(() => {
    const q = collabSearch.trim().toLowerCase();
    return champions
      .filter(
        (c) =>
          !q ||
          c.name.vi.toLowerCase().includes(q) ||
          c.name.en.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q),
      )
      .slice(0, 22);
  }, [champions, collabSearch]);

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
    if (!comp || !comp.isCustom || swapSlotIndex === null || !window.tftcoatApi) return;
    const updated = structuredClone(comp);
    if (updated.stages.final.units[swapSlotIndex]) {
      updated.stages.final.units[swapSlotIndex].championId = newChampionId;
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
      {/* Header Row (drag anywhere on header to move) */}
      <div className="overlay-drag-handle flex items-center gap-1.5 px-2.5 py-1.5 border-b border-[#2a3442]">
        <GripVertical className="w-3.5 h-3.5 text-[#8a9bb0] shrink-0" />
        <TierBadge
          tier={comp ? (comp.isCustom ? 'Custom' : comp.tier) : '?'}
          variant="overlay"
          className="w-[18px] h-[18px] text-[10px]"
        />
        <span className="flex-1 min-w-0 font-bold text-[12px] text-[#e6edf5] truncate">
          {comp?.name ?? t('Chưa chốt bài', lang)}
        </span>

        <div className="overlay-no-drag flex items-center gap-1 shrink-0">
          {comp && (
            <button
              onClick={() => void window.tftcoatApi?.pinComp(null, 'panel')}
              title={t('Bỏ chốt', lang)}
              className="grid place-items-center w-[24px] h-[22px] rounded-[6px] border border-[#2a3442] text-[#ff8a98] hover:border-[#ef4056]"
            >
              <PinOff className="w-3 h-3" />
            </button>
          )}

          {comp?.isCustom && (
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
        </div>
      )}

      {feedback && (
        <div className="mx-2 mt-1 px-2 py-1 rounded-[6px] bg-[#5ec8ff]/15 text-[#cfeeff] text-[11px]">
          {feedback}
        </div>
      )}

      <>
          {/* Prominent Balanced 3-Tab Bar: Đội hình / Mở Smeech / Flex Hệ */}
          {mode !== 'picker' && mode !== 'unitPicker' && (
            <div className="flex items-center gap-1 px-2.5 pt-1.5 pb-1 border-b border-[#2a3442]/60">
              <button
                onClick={() => setView('comp')}
                className={`overlay-no-drag flex-1 h-[24px] px-2 rounded-[7px] border text-[10.5px] font-extrabold transition flex items-center justify-center gap-1 ${
                  view === 'comp'
                    ? 'bg-[#2a2313] border-[#f1be2f] text-[#ffd54f]'
                    : 'bg-[#12171f] border-[#252d39] text-[#9da8b9] hover:border-[#394353]'
                }`}
              >
                <span>{t('Đội hình', lang)}</span>
              </button>
              <button
                onClick={() => {
                  setView('smeech');
                  setMode('expanded');
                }}
                className={`overlay-no-drag flex-1 h-[24px] px-2 rounded-[7px] border text-[10.5px] font-extrabold transition flex items-center justify-center gap-1 ${
                  view === 'smeech'
                    ? 'bg-[#0f291c] border-[#39d98a] text-[#86efac]'
                    : 'bg-[#12171f] border-[#252d39] text-[#9da8b9] hover:border-[#39d98a]/60'
                }`}
              >
                <Lock className="w-3 h-3" />
                <span>Mở Smeech</span>
              </button>
              <button
                onClick={() => {
                  setView('flex');
                  setMode('expanded');
                }}
                className={`overlay-no-drag flex-1 h-[24px] px-2 rounded-[7px] border text-[10.5px] font-extrabold transition flex items-center justify-center gap-1 ${
                  view === 'flex'
                    ? 'bg-[#211a3a] border-[#a78bfa] text-[#ddd6fe]'
                    : 'bg-[#12171f] border-[#252d39] text-[#9da8b9] hover:border-[#a78bfa]/60'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>Flex Hệ</span>
              </button>
            </div>
          )}

          {/* View: Mở Smeech (Optimal Swap) inline inside Pinned Panel */}
          {mode !== 'picker' && mode !== 'unitPicker' && view === 'smeech' && (
            <div className="flex-1 min-h-0 overflow-y-auto overlay-scroll p-2.5 space-y-2">
              <div className="p-2 rounded-[8px] border border-[#39d98a]/45 bg-[#0d1a14]/90 space-y-1.5">
                <div className="flex items-center gap-1">
                  <input
                    value={plannerInput}
                    onChange={(e) => setPlannerInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleDecodeInline(plannerInput, 'smeech');
                    }}
                    placeholder="02...TFTSet19"
                    className="overlay-no-drag flex-1 min-w-0 h-[26px] px-2 rounded-[6px] bg-[#151b24] border border-[#2a3442] text-[10.5px] text-[#e6edf5] outline-none focus:border-[#39d98a]"
                  />
                  <button
                    onClick={() => void handlePasteInline('smeech')}
                    className="overlay-no-drag h-[26px] px-2 rounded-[6px] bg-[#14371f] border border-[#1f6b35] hover:bg-[#184427] text-[#3ddc72] text-[10px] font-extrabold flex items-center gap-1 shrink-0"
                  >
                    <ClipboardPaste className="w-3 h-3" /> {t('Dán bảng sân', lang)}
                  </button>
                  <button
                    onClick={() => setSmeechBoardIds([])}
                    className="overlay-no-drag h-[26px] px-1.5 rounded-[6px] border border-[#2a3442] text-[#8a9bb0] hover:text-[#ef4056] text-[10px] font-bold"
                  >
                    {t('Xoá', lang)}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <span className="font-bold text-[#ffd54f]">
                    Thay ít nhất · 4g → 3g → 1–2g
                  </span>
                  <div className="flex items-center gap-1">
                    {([8, 9, 10] as const).map((sl) => (
                      <button
                        key={sl}
                        onClick={() => setSmeechMaxSlots(sl)}
                        className={`overlay-no-drag px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${
                          smeechMaxSlots === sl
                            ? 'border-[#39d98a] bg-[#0f291c] text-[#86efac]'
                            : 'border-[#252d39] bg-[#12171f] text-[#9da8b9]'
                        }`}
                      >
                        {sl} ô
                      </button>
                    ))}
                    <button
                      onClick={() =>
                        void window.tftcoatApi?.setTacticalState({
                          smeechTargetActive: !(sm?.smeechTargetActive ?? false),
                          smeechMode: 'optimal_swap',
                        })
                      }
                      className={`overlay-no-drag px-1.5 py-0.5 rounded border text-[9.5px] font-extrabold ${
                        sm?.smeechTargetActive
                          ? 'bg-[#7c5cff] border-[#ddd6fe] text-white'
                          : 'bg-[#1a1530] border-[#7c5cff]/70 text-[#c4b5fd]'
                      }`}
                    >
                      {sm?.smeechTargetActive ? t('Đang soi Shop', lang) : t('Soi Shop', lang)}
                    </button>
                  </div>
                </div>

                {/* Current Board Chips */}
                <div className="flex flex-wrap items-center gap-1">
                  {smeechBoardIds.map((cid) => {
                    const ch = champMap.get(cid);
                    return (
                      <button
                        key={cid}
                        onClick={() => setSmeechBoardIds((prev) => prev.filter((x) => x !== cid))}
                        className="overlay-no-drag flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[#3fb950]/70 bg-[#0f291c] text-[9.5px] font-bold text-[#86efac]"
                      >
                        <span>{ch ? loc(ch.name, lang) : cid}</span>
                        <span className="opacity-70">({ch?.cost ?? '?'}g)</span>
                        <X className="w-2.5 h-2.5" />
                      </button>
                    );
                  })}
                  <button
                    onClick={() => setShowInlineChampPicker((v) => !v)}
                    className="overlay-no-drag flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-dashed border-[#475569] text-[9.5px] font-bold text-[#cbd5e1]"
                  >
                    <Plus className="w-2.5 h-2.5" /> Thêm tướng sân ({smeechBoardIds.length}/10)
                  </button>
                </div>

                {showInlineChampPicker && (
                  <div className="p-1.5 rounded-[6px] border border-[#2a3442] bg-[#0b1017] space-y-1">
                    <input
                      value={inlineChampSearch}
                      onChange={(e) => setInlineChampSearch(e.target.value)}
                      placeholder="Tìm tướng..."
                      className="overlay-no-drag w-full px-2 py-0.5 rounded bg-[#151b24] border border-[#2a3442] text-[10px] text-[#e6edf5] outline-none"
                    />
                    <div className="flex flex-wrap gap-1 max-h-[68px] overflow-y-auto overlay-scroll">
                      {filteredInlineChamps.map((c) => {
                        const active = smeechBoardIds.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            onClick={() =>
                              setSmeechBoardIds((prev) =>
                                prev.includes(c.id)
                                  ? prev.filter((x) => x !== c.id)
                                  : prev.length >= 10
                                    ? prev
                                    : [...prev, c.id],
                              )
                            }
                            className={`overlay-no-drag px-1.5 py-0.5 rounded border text-[9.5px] ${
                              active
                                ? 'border-[#3fb950] bg-[#0f291c] text-[#86efac] font-bold'
                                : 'border-[#252d39] bg-[#141a23] text-[#cbd5e1]'
                            }`}
                          >
                            {loc(c.name, lang)} ({c.cost}g)
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {emblemsList.length > 0 && (
                  <div className="flex flex-wrap gap-1 max-h-[42px] overflow-y-auto overlay-scroll pt-0.5">
                    {emblemsList.map((em) => {
                      const active = flexEmblems.includes(em.id);
                      return (
                        <button
                          key={em.id}
                          onClick={() => toggleEmblem(em.id)}
                          className={`overlay-no-drag flex items-center gap-1 px-1 py-0.5 rounded border text-[9px] ${
                            active
                              ? 'border-[#a78bfa] bg-[#211a3a] text-[#ddd6fe] font-bold'
                              : 'border-[#252d39] bg-[#12171f] text-[#9da8b9]'
                          }`}
                        >
                          <ItemBadge name={loc(em.name, lang)} iconUrl={em.iconUrl} size="tiny" />
                          <span className="max-w-[58px] truncate">
                            {loc(em.name, lang).replace(/^Ấn\s+/i, '')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Top 3 Optimal-Swap Results */}
              <div className="space-y-1.5">
                {(smeechResult?.topSolutions ?? []).slice(0, 3).map((sol) => (
                  <div
                    key={sol.rank}
                    className="p-2 rounded-[8px] border border-[#2a3442] bg-[#10151e] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span className="font-extrabold text-[#86efac]">
                        #{sol.rank} · {sol.activeNonUniqueCount}/9 {t('hệ', lang)} · {sol.swapsNeeded} đổi
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => {
                            void window.tftcoatApi?.writeClipboard(sol.teamPlannerCode);
                            notify(t('Đã sao chép mã Team Planner', lang));
                          }}
                          title="Copy Team Planner"
                          className="overlay-no-drag p-1 rounded border border-[#323d4e] hover:border-[#39d98a] text-[#cbd5e1]"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => {
                            void window.tftcoatApi?.pinCustomBoard({
                              name: `Mở Smeech #${sol.rank} (${sol.activeNonUniqueCount} hệ)`,
                              championIds: sol.championIds,
                              targetLevel: sol.championIds.length,
                              notes: `Thay ${sol.swapsNeeded} tướng`,
                            });
                            setView('comp');
                          }}
                          title={t('Ghim', lang)}
                          className="overlay-no-drag p-1 rounded border border-[#39d98a]/70 bg-[#0f291c] text-[#86efac]"
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {(sol.removedChampionIds.length > 0 || sol.addedChampionIds.length > 0) && (
                      <div className="flex flex-wrap gap-1 text-[9.5px]">
                        {sol.removedChampionIds.map((rid) => {
                          const rc = champMap.get(rid);
                          return (
                            <span
                              key={`rm-${rid}`}
                              className="px-1.5 py-0.5 rounded bg-[#2c1518] border border-[#ef4056]/60 text-[#ffb4be] font-bold"
                            >
                              − {rc ? loc(rc.name, lang) : rid} ({rc?.cost ?? '?'}g)
                            </span>
                          );
                        })}
                        {sol.addedChampionIds.map((aid) => {
                          const ac = champMap.get(aid);
                          return (
                            <span
                              key={`add-${aid}`}
                              className="px-1.5 py-0.5 rounded bg-[#0f291c] border border-[#39d98a]/60 text-[#86efac] font-bold"
                            >
                              + {ac ? loc(ac.name, lang) : aid} ({ac?.cost ?? '?'}g)
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1">
                      {sol.championIds.map((cid) => {
                        const ch = champMap.get(cid);
                        return (
                          <ChampionCard
                            key={cid}
                            name={ch ? loc(ch.name, lang) : cid}
                            cost={ch?.cost ?? 1}
                            iconUrl={ch?.iconUrl}
                            size="tiny"
                          />
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* View: Flex Hệ & Collab inline inside Pinned Panel */}
          {mode !== 'picker' && mode !== 'unitPicker' && view === 'flex' && (
            <div className="flex-1 min-h-0 overflow-y-auto overlay-scroll p-2.5 space-y-2">
              <div className="p-2 rounded-[8px] border border-[#a78bfa]/45 bg-[#181329]/90 space-y-1.5">
                <div className="flex items-center gap-1">
                  <input
                    value={plannerInput}
                    onChange={(e) => setPlannerInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleDecodeInline(plannerInput, 'flex');
                    }}
                    placeholder="02...TFTSet19"
                    className="overlay-no-drag flex-1 min-w-0 h-[26px] px-2 rounded-[6px] bg-[#151b24] border border-[#2a3442] text-[10.5px] text-[#e6edf5] outline-none focus:border-[#a78bfa]"
                  />
                  <button
                    onClick={() => void handlePasteInline('flex')}
                    className="overlay-no-drag h-[26px] px-2 rounded-[6px] bg-[#211a3a] border border-[#7c5cff]/70 hover:border-[#c4b5fd] text-[#ddd6fe] text-[10px] font-extrabold flex items-center gap-1 shrink-0"
                  >
                    <ClipboardPaste className="w-3 h-3" /> {t('Dán mã bảng tạm', lang)}
                  </button>
                  <button
                    onClick={() => setFlexCoreIds([])}
                    className="overlay-no-drag h-[26px] px-1.5 rounded-[6px] border border-[#2a3442] text-[#8a9bb0] hover:text-[#ef4056] text-[10px] font-bold"
                  >
                    {t('Xoá', lang)}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold text-[#c4b5fd]">
                    {t('Tướng khung cốt lõi', lang)} ({flexCoreIds.length}/8)
                  </span>
                  <div className="flex gap-1">
                    {([7, 8, 9, 10] as const).map((lv) => (
                      <button
                        key={lv}
                        onClick={() => setFlexLevel(lv)}
                        className={`overlay-no-drag px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${
                          flexLevel === lv
                            ? 'border-[#a78bfa] bg-[#2c2252] text-white'
                            : 'border-[#2f284a] bg-[#110e1f] text-[#9da8b9]'
                        }`}
                      >
                        Lv.{lv}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Target Trait Count (up to 13) */}
                <div className="flex items-center justify-between gap-1 flex-wrap">
                  <span className="text-[9.5px] font-bold text-[#c4b5fd]">
                    {t('Số hệ mục tiêu', lang)}:
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {[0, 6, 7, 8, 9, 10, 11, 12, 13].map((cnt) => (
                      <button
                        key={cnt}
                        onClick={() => setFlexTargetTraits(cnt)}
                        className={`overlay-no-drag px-1.5 py-0.5 rounded border text-[9px] font-bold ${
                          flexTargetTraits === cnt
                            ? 'border-[#f1be2f] bg-[#2a2313] text-[#ffd54f]'
                            : 'border-[#2f284a] bg-[#110e1f] text-[#9da8b9]'
                        }`}
                      >
                        {cnt === 0 ? t('Tự động', lang) : cnt}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Emblems Picker inside Flex Hệ */}
                {emblemsList.length > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[9.5px] text-[#a78bfa] font-bold">
                      <span>{t('Ấn tộc/hệ đang cầm', lang)} ({flexEmblems.length}/6)</span>
                      {flexEmblems.length > 0 && (
                        <button
                          onClick={() => setFlexEmblems([])}
                          className="overlay-no-drag text-[#ff8a98] hover:underline"
                        >
                          {t('Xoá', lang)}
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1 max-h-[46px] overflow-y-auto overlay-scroll">
                      {emblemsList.map((em) => {
                        const active = flexEmblems.includes(em.id);
                        return (
                          <button
                            key={em.id}
                            onClick={() => toggleEmblem(em.id)}
                            className={`overlay-no-drag flex items-center gap-1 px-1 py-0.5 rounded border text-[9px] ${
                              active
                                ? 'border-[#a78bfa] bg-[#2c2252] text-white font-bold'
                                : 'border-[#2f284a] bg-[#110e1f] text-[#9da8b9]'
                            }`}
                          >
                            <ItemBadge name={loc(em.name, lang)} iconUrl={em.iconUrl} size="tiny" />
                            <span className="max-w-[58px] truncate">
                              {loc(em.name, lang).replace(/^Ấn\s+/i, '')}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1">
                  {flexCoreIds.map((cid) => {
                    const ch = champMap.get(cid);
                    return (
                      <button
                        key={cid}
                        onClick={() => setFlexCoreIds((prev) => prev.filter((x) => x !== cid))}
                        className="overlay-no-drag flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[#a78bfa]/70 bg-[#2c2252] text-[9.5px] font-bold text-[#e9d5ff]"
                      >
                        <span>{ch ? loc(ch.name, lang) : cid}</span>
                        <X className="w-2.5 h-2.5" />
                      </button>
                    );
                  })}
                  <button
                    onClick={() => setShowInlineChampPicker((v) => !v)}
                    className="overlay-no-drag flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-dashed border-[#475569] text-[9.5px] font-bold text-[#cbd5e1]"
                  >
                    <Plus className="w-2.5 h-2.5" /> Thêm tướng giữ lại
                  </button>
                </div>

                {showInlineChampPicker && (
                  <div className="p-1.5 rounded-[6px] border border-[#2a3442] bg-[#0b1017] space-y-1">
                    <input
                      value={inlineChampSearch}
                      onChange={(e) => setInlineChampSearch(e.target.value)}
                      placeholder="Tìm tướng giữ lại..."
                      className="overlay-no-drag w-full px-2 py-0.5 rounded bg-[#151b24] border border-[#2a3442] text-[10px] text-[#e6edf5] outline-none"
                    />
                    <div className="flex flex-wrap gap-1 max-h-[68px] overflow-y-auto overlay-scroll">
                      {filteredInlineChamps.map((c) => {
                        const active = flexCoreIds.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            onClick={() =>
                              setFlexCoreIds((prev) =>
                                prev.includes(c.id)
                                  ? prev.filter((x) => x !== c.id)
                                  : prev.length >= 8
                                    ? prev
                                    : [...prev, c.id],
                              )
                            }
                            className={`overlay-no-drag px-1.5 py-0.5 rounded border text-[9.5px] ${
                              active
                                ? 'border-[#a78bfa] bg-[#2c2252] text-white font-bold'
                                : 'border-[#252d39] bg-[#141a23] text-[#cbd5e1]'
                            }`}
                          >
                            {loc(c.name, lang)} ({c.cost}g)
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="relative">
                  <Search className="w-3 h-3 text-[#738096] absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    value={collabSearch}
                    onChange={(e) => setCollabSearch(e.target.value)}
                    placeholder={t('Chọn nhóm Collab trận này...', lang)}
                    className="overlay-no-drag w-full pl-6 pr-2 py-0.5 rounded bg-[#110e1f] border border-[#2f284a] text-[10px] text-[#e6edf5] outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-1 max-h-[48px] overflow-y-auto overlay-scroll">
                  {filteredCollabPool.map((c) => {
                    const active = collabRoster.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        onClick={() => toggleCollab(c.id)}
                        className={`overlay-no-drag px-1.5 py-0.5 rounded border text-[9.5px] ${
                          active
                            ? 'border-[#a78bfa] bg-[#2c2252] text-white font-bold'
                            : 'border-[#2f284a] bg-[#110e1f] text-[#9da8b9]'
                        }`}
                      >
                        {loc(c.name, lang)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[9.5px] font-bold text-[#7fd3ff] px-1">
                  {lang === 'en'
                    ? LEVEL_COST_BUDGET[flexLevel].summaryEn
                    : LEVEL_COST_BUDGET[flexLevel].summaryVi}
                </div>
                {flexResults.slice(0, 3).map((sug) => {
                  const totalEmbs = sug.usedEmblems.length + sug.ignoredEmblems.length;
                  const edits = sug.modificationsFromMeta
                    ? Math.max(
                        sug.modificationsFromMeta.droppedFromMeta.length,
                        sug.modificationsFromMeta.addedOverMeta.length,
                      )
                    : 0;
                  return (
                    <div
                      key={sug.rank}
                      className="p-2 rounded-[8px] border border-[#2a2f4d] bg-[#111424] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px]">
                        <span className="font-extrabold text-[#c4b5fd] truncate">
                          #{sug.rank} · {sug.activeNonUniqueCount} {t('hệ', lang)}
                          {sug.collabCount > 0 ? ` · ${sug.collabCount} Collab` : ''} ·{' '}
                          {Math.round(sug.tankShare * 100)}% Tank
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => {
                              void window.tftcoatApi?.writeClipboard(sug.teamPlannerCode);
                              notify(t('Đã sao chép mã Team Planner', lang));
                            }}
                            title="Copy Team Planner"
                            className="overlay-no-drag p-1 rounded border border-[#323d4e] hover:border-[#a78bfa] text-[#cbd5e1]"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => {
                              void window.tftcoatApi?.pinCustomBoard({
                                name:
                                  sug.sourceType === 'meta_anchored' && sug.anchorCompName
                                    ? `${sug.anchorCompName} (Flex Lv.${sug.targetLevel})`
                                    : `Flex Hệ Lv.${sug.targetLevel} #${sug.rank}`,
                                championIds: sug.championIds,
                                targetLevel: sug.targetLevel,
                                notes: `${sug.activeNonUniqueCount} hệ · ${sug.collabCount} Collab`,
                              });
                              setView('comp');
                            }}
                            title={t('Ghim', lang)}
                            className="overlay-no-drag p-1 rounded border border-[#a78bfa]/70 bg-[#2c2252] text-[#e9d5ff]"
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1 text-[9px]">
                        {sug.sourceType === 'meta_anchored' ? (
                          <span className="px-1.5 py-0.5 rounded bg-[#2a2313] border border-[#f1be2f]/50 text-[#ffd54f] font-bold">
                            {t('Khung Meta', lang)}: {sug.anchorCompName} ({sug.anchorTier ?? 'B'}) ·{' '}
                            {edits > 0 ? `${t('Chỉnh', lang)} ${edits}` : t('Chuẩn khung', lang)}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-[#12263a] border border-[#5ec8ff]/50 text-[#7fd3ff] font-bold">
                            {t('Flex Tự Do', lang)}
                          </span>
                        )}
                        {totalEmbs > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#0f291c] border border-[#39d98a]/50 text-[#86efac] font-bold">
                            {t('Dùng', lang)} {sug.usedEmblems.length}/{totalEmbs} Ấn
                          </span>
                        )}
                        {sug.ignoredEmblems.map((ig, iIdx) => (
                          <span
                            key={`${ig.emblemId}-${iIdx}`}
                            title={ig.reason}
                            className="px-1.5 py-0.5 rounded bg-[#1f242e] border border-[#3b4454] text-[#94a3b8] line-through"
                          >
                            {t('Bỏ qua', lang)}: {ig.traitName}
                          </span>
                        ))}
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {sug.championIds.map((cid) => {
                          const ch = champMap.get(cid);
                          return (
                            <ChampionCard
                              key={cid}
                              name={ch ? loc(ch.name, lang) : cid}
                              cost={ch?.cost ?? 1}
                              iconUrl={ch?.iconUrl}
                              size="tiny"
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {mode !== 'picker' && view === 'comp' && (
            <div className="flex items-center justify-between gap-2 px-2.5 pt-1">
              <button
                onClick={() => setMode('picker')}
                className="overlay-no-drag h-[22px] px-2.5 rounded-[6px] border border-[#f1be2f]/60 bg-[#2a2313] hover:bg-[#3a3019] text-[10px] font-extrabold text-[#ffd54f]"
              >
                {t('Đổi đội hình', lang)}
              </button>
              <span className="text-[10px] text-[#8a9bb0] font-semibold">
                Stage {live?.stage ?? '1-1'} · Lv.{comp?.stages.final.targetLevel ?? 8}
              </span>
            </div>
          )}

          {/* Top Champion Strip (always visible in comp view) */}
          {mode !== 'picker' && mode !== 'unitPicker' && view === 'comp' && comp && (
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

          {mode !== 'picker' && mode !== 'unitPicker' && view === 'comp' && !comp && (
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
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-[#8a9bb0] absolute left-2.5 top-2" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t('Tìm đội hình, tướng…', lang)}
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-[7px] bg-[#0d131a] border border-[#2a3442] text-[11.5px] text-[#e6edf5] outline-none focus:border-[#f1be2f]"
                  />
                </div>
                <button
                  onClick={() => setMode('expanded')}
                  className="overlay-no-drag px-2.5 py-1.5 rounded-[7px] border border-[#2a3442] text-[11px] font-bold text-[#cdd7e3] hover:border-[#f1be2f]"
                >
                  {t('Đóng', lang)}
                </button>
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
          {mode === 'expanded' && view === 'comp' && comp && (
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
                  onCellClick={
                    comp.isCustom
                      ? (r, c, existing) => {
                          if (!existing) return;
                          const idx = activeUnits.findIndex((u) => u.row === r && u.col === c);
                          if (idx >= 0) {
                            setSwapSlotIndex(idx);
                            setMode('unitPicker');
                          }
                        }
                      : undefined
                  }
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
                {comp.levelingGuide ||
                  comp.positioningNotes ||
                  (comp.isCustom
                    ? 'Alt+Q ẩn/hiện · Click ô Hex để đổi tướng'
                    : 'Alt+Q ẩn/hiện · Đội hình Meta (chỉ đọc)')}
              </div>
            </div>
          )}
        </>
    </OverlayShell>
  );
}
