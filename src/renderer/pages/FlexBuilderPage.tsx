import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardPaste, Copy, Lock, Layers, Pin, Sparkles, Wand2 } from 'lucide-react';
import type { Champion, CompUnitSlot } from '@core/schemas';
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
import { LEVEL_COST_BUDGET } from '@strategy/level-cost-budget';
import type { SmeechUnlockResult } from '@strategy/smeech-unlock-solver';
import type { TraitFlexBoardSuggestion } from '@strategy/trait-flex-engine';

type FlexModeTab = 'comp' | 'trait' | 'smeech';

function toPreviewSlots(championIds: string[], champions: Champion[]): CompUnitSlot[] {
  let frontCol = 1;
  let backCol = 0;
  return championIds.slice(0, 10).map((cid) => {
    const ch = champions.find((c) => c.id === cid);
    const isFront = ch ? ch.role === 'Tank' || ch.role === 'Fighter' || ch.range <= 2 : false;
    const row = isFront ? (frontCol <= 6 ? 0 : 1) : 3;
    const col = isFront ? frontCol++ % 7 : backCol++ % 7;
    const role: CompUnitSlot['role'] =
      ch?.role === 'Tank'
        ? 'tank'
        : ch?.role === 'Marksman' || ch?.role === 'Caster' || ch?.role === 'Assassin'
          ? 'carry'
          : 'support';
    return {
      championId: cid,
      row,
      col,
      role,
      targetStars: 1,
      items: [],
      altItems: [],
    };
  });
}

export const FlexBuilderPage: React.FC = () => {
  const catalogData = useAppStore((s) => s.catalogData);
  const comps = useAppStore((s) => s.comps);
  const config = useAppStore((s) => s.config);
  const evaluateFlex = useAppStore((s) => s.evaluateFlex);
  const decodeTeamPlannerCode = useAppStore((s) => s.decodeTeamPlannerCode);
  const solveSmeech = useAppStore((s) => s.solveSmeech);
  const solveTraitFlex = useAppStore((s) => s.solveTraitFlex);
  const pinComp = useAppStore((s) => s.pinComp);
  const pinCustomBoard = useAppStore((s) => s.pinCustomBoard);
  const setTacticalState = useAppStore((s) => s.setTacticalState);
  const toggleOverlay = useAppStore((s) => s.toggleOverlay);
  const showToast = useAppStore((s) => s.showToast);
  const lang = config.language;

  const [modeTab, setModeTab] = useState<FlexModeTab>('comp');
  const [plannerInput, setPlannerInput] = useState('');

  // Shared pickers
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [selectedEmblems, setSelectedEmblems] = useState<string[]>([]);
  const [selectedChamps, setSelectedChamps] = useState<string[]>([]);
  const [selectedAugments, setSelectedAugments] = useState<string[]>([]);
  const [costTab, setCostTab] = useState<number>(0);

  // Comp Flex state
  const [results, setResults] = useState<FlexEvaluation[]>([]);
  const [previewCompId, setPreviewCompId] = useState<string | null>(null);

  // Trait Flex & Collab state
  const [targetLevel, setTargetLevel] = useState<7 | 8 | 9 | 10>(8);
  const [traitTargetCount, setTraitTargetCount] = useState<number>(0);
  const [collabRoster, setCollabRoster] = useState<string[]>([]);
  const [traitResults, setTraitResults] = useState<TraitFlexBoardSuggestion[]>([]);
  const [selectedTraitIdx, setSelectedTraitIdx] = useState(0);

  // Smeech Unlock state (current board units — NONE are hard-locked!)
  const [smeechBoardChamps, setSmeechBoardChamps] = useState<string[]>([]);
  const [smeechMaxSlots, setSmeechMaxSlots] = useState<8 | 9 | 10>(9);
  const [smeechResult, setSmeechResult] = useState<SmeechUnlockResult | null>(null);
  const [selectedSmeechIdx, setSelectedSmeechIdx] = useState(0);

  const champions = catalogData?.champions ?? [];
  const itemsList = useMemo(
    () =>
      (catalogData?.items ?? []).filter(
        (i) => i.category === 'component' || i.category === 'completed',
      ),
    [catalogData],
  );
  const emblemsList = useMemo(
    () => (catalogData?.items ?? []).filter((i) => i.category === 'emblem'),
    [catalogData],
  );
  const augmentsList = catalogData?.augments ?? [];

  const runCompEval = async (
    items = selectedItems,
    championIds = selectedChamps,
    emblems = selectedEmblems,
    augmentIds = selectedAugments,
  ) => {
    const res = await evaluateFlex({
      items,
      championIds,
      emblems,
      augmentIds,
      stage: '3-2',
      gold: 30,
    });
    setResults(res);
    if (res[0] && !previewCompId) setPreviewCompId(res[0].compId);
  };

  const runTraitEval = async (
    lvl = targetLevel,
    coreUnits = selectedChamps,
    emblems = selectedEmblems,
    collab = collabRoster,
    targetTraits = traitTargetCount,
  ) => {
    const res = await solveTraitFlex({
      targetLevel: lvl,
      targetTraits,
      coreUnits,
      lockedUnits: coreUnits,
      currentBoard: coreUnits,
      emblems,
      items: selectedItems,
      collabRoster: collab,
    });
    setTraitResults(res);
    setSelectedTraitIdx(0);
  };

  const runSmeechEval = async (
    boardUnits = smeechBoardChamps,
    emblems = selectedEmblems,
    slots = smeechMaxSlots,
    collab = collabRoster,
  ) => {
    const res = await solveSmeech({
      boardUnits,
      emblems,
      maxSlots: slots,
      targetTraits: 9,
      mode: 'optimal_swap',
      collabRoster: collab,
    });
    setSmeechResult(res);
    setSelectedSmeechIdx(0);
  };

  useEffect(() => {
    void runCompEval(selectedItems, selectedChamps, selectedEmblems, selectedAugments);
    void runTraitEval(targetLevel, selectedChamps, selectedEmblems, collabRoster);
    void runSmeechEval(smeechBoardChamps, selectedEmblems, smeechMaxSlots, collabRoster);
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

  const copyPlannerCode = async (code: string) => {
    await window.tftcoatApi?.writeClipboard(code);
    showToast(t('Đã sao chép mã Team Planner', lang), 'success');
  };

  const applyPlannerCodeToSelection = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    const res = await decodeTeamPlannerCode(code);
    if (!res.ok || res.championIds.length === 0) {
      showToast(res.error ?? t('Không khớp tướng nào', lang), 'error');
      return;
    }
    setPlannerInput('');
    if (modeTab === 'smeech') {
      const next = res.championIds.slice(0, 10);
      setSmeechBoardChamps(next);
      void runSmeechEval(next, selectedEmblems, smeechMaxSlots, collabRoster);
      showToast(
        `Đã dán ${next.length} tướng trên sân — đang tính thay tối ưu${res.setTag ? ` (${res.setTag})` : ''}`,
        'success',
      );
      return;
    }
    const next = res.championIds.slice(0, 8);
    setSelectedChamps(next);
    void runCompEval(selectedItems, next, selectedEmblems, selectedAugments);
    void runTraitEval(targetLevel, next, selectedEmblems, collabRoster);
    showToast(
      `Đã nạp ${next.length} tướng giữ lại từ Team Planner${res.setTag ? ` (${res.setTag})` : ''}`,
      'success',
    );
  };

  const previewComp =
    comps.find((c) => c.id === (previewCompId ?? results[0]?.compId)) ?? comps[0] ?? null;
  const activeTraitBoard = traitResults[selectedTraitIdx] ?? traitResults[0] ?? null;
  const activeSmeechBoard =
    smeechResult?.topSolutions[selectedSmeechIdx] ?? smeechResult?.topSolutions[0] ?? null;

  return (
    <div className="space-y-4">
      {/* Mode Switcher Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#202632] pb-2.5">
        <button
          onClick={() => setModeTab('comp')}
          className={`px-3.5 py-2 rounded-[9px] border text-xs font-extrabold flex items-center gap-1.5 transition ${
            modeTab === 'comp'
              ? 'border-[#f1be2f] bg-[#2a2313] text-[#ffd54f]'
              : 'border-[#252d39] bg-[#12171f] text-[#9da8b9] hover:border-[#394353]'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" /> {t('Xoay bài Meta (Comp Flex)', lang)}
        </button>
        <button
          onClick={() => {
            setModeTab('trait');
            void runTraitEval();
          }}
          className={`px-3.5 py-2 rounded-[9px] border text-xs font-extrabold flex items-center gap-1.5 transition ${
            modeTab === 'trait'
              ? 'border-[#a78bfa] bg-[#211a3a] text-[#ddd6fe]'
              : 'border-[#252d39] bg-[#12171f] text-[#9da8b9] hover:border-[#394353]'
          }`}
        >
          <Layers className="w-3.5 h-3.5" /> {t('Flex Hệ & Collab', lang)}
        </button>
        <button
          onClick={() => {
            setModeTab('smeech');
            void runSmeechEval();
          }}
          className={`px-3.5 py-2 rounded-[9px] border text-xs font-extrabold flex items-center gap-1.5 transition ${
            modeTab === 'smeech'
              ? 'border-[#39d98a] bg-[#0f291c] text-[#86efac]'
              : 'border-[#252d39] bg-[#12171f] text-[#9da8b9] hover:border-[#394353]'
          }`}
        >
          <Lock className="w-3.5 h-3.5" /> {t('Mở Smeech (9 Hệ)', lang)}
        </button>

        <button
          onClick={() => void toggleOverlay('pinned-panel', true)}
          className="ml-auto px-3.5 py-2 rounded-[9px] border border-[#7c5cff]/70 bg-[#1a1530] hover:border-[#c4b5fd] text-[#ddd6fe] text-xs font-extrabold flex items-center gap-1.5 transition"
        >
          <Pin className="w-3.5 h-3.5 text-[#a78bfa]" /> {t('Mở Pinned Panel', lang)}
        </button>
      </div>

      <div className="suggest-grid items-start">
        {/* Column 1: Resource Picker */}
        <div className="space-y-4">
          {modeTab === 'comp' && (
            <div className="p-4 rounded-[12px] border border-[#202632] bg-[#0e121a] space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#f1be2f] flex items-center gap-1.5">
                  <Wand2 className="w-3.5 h-3.5" /> {t('Chọn Trang bị / Mảnh', lang)} ({selectedItems.length}/8)
                </h3>
                <button
                  onClick={() => {
                    setSelectedItems([]);
                    setSelectedEmblems([]);
                    setSelectedChamps([]);
                    setSelectedAugments([]);
                    setCollabRoster([]);
                    void runCompEval([], [], [], []);
                    void runTraitEval(targetLevel, [], [], []);
                    void runSmeechEval([], [], smeechMaxSlots, []);
                  }}
                  className="text-[11px] text-[#8a9bb0] hover:text-[#f1be2f]"
                >
                  {t('Xoá lựa chọn', lang)}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1">
                {itemsList.map((it) => {
                  const active = selectedItems.includes(it.id);
                  return (
                    <button
                      key={it.id}
                      onClick={() => {
                        const next = toggle(selectedItems, setSelectedItems, it.id, 8);
                        void runCompEval(next, selectedChamps, selectedEmblems, selectedAugments);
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
          )}

          {/* Emblems Picker (all 3 tabs) */}
          <div className="p-4 rounded-[12px] border border-[#202632] bg-[#0e121a] space-y-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#a78bfa]">
              {t('Ấn tộc/hệ đang cầm', lang)} ({selectedEmblems.length}/6)
            </h3>
            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-1">
              {emblemsList.map((em) => {
                const active = selectedEmblems.includes(em.id);
                return (
                  <button
                    key={em.id}
                    onClick={() => {
                      const next = toggle(selectedEmblems, setSelectedEmblems, em.id, 6);
                      void runCompEval(selectedItems, selectedChamps, next, selectedAugments);
                      void runTraitEval(targetLevel, selectedChamps, next, collabRoster);
                      void runSmeechEval(smeechBoardChamps, next, smeechMaxSlots, collabRoster);
                    }}
                    className={`p-1 rounded-[8px] border transition flex items-center gap-1.5 text-[10.5px] ${
                      active
                        ? 'border-[#a78bfa] bg-[#211a3a] text-[#ddd6fe] font-bold'
                        : 'border-[#252d39] bg-[#151b24] text-[#cbd5e1] hover:border-[#394353]'
                    }`}
                  >
                    <ItemBadge name={loc(em.name, lang)} iconUrl={em.iconUrl} size="tiny" />
                    <span className="max-w-[96px] truncate">{loc(em.name, lang)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Champions Picker (Held / Core / Locked) */}
          <div className="p-4 rounded-[12px] border border-[#202632] bg-[#0e121a] space-y-2.5">
            <div className="space-y-1.5 pb-2 border-b border-[#202632]">
              <div className="text-[10.5px] font-bold text-[#86efac]">
                {modeTab === 'smeech'
                  ? t('Dán bảng tướng trên sân từ bảng tạm game', lang)
                  : t('Nhập tướng từ mã Team Planner (Bảng tạm game)', lang)}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  value={plannerInput}
                  onChange={(e) => setPlannerInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void applyPlannerCodeToSelection(plannerInput);
                  }}
                  placeholder="02...TFTSet19"
                  className="flex-1 min-w-0 h-[32px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[11px] text-[#e8edf5] outline-none focus:border-[#39d98a]"
                />
                <button
                  onClick={() => void applyPlannerCodeToSelection(plannerInput)}
                  className="h-[32px] px-2.5 rounded-[8px] bg-[#14371f] border border-[#1f6b35] hover:bg-[#184427] text-[#3ddc72] text-[11px] font-bold shrink-0"
                >
                  {t('Nhập mã', lang)}
                </button>
                <button
                  onClick={async () => {
                    const clip = await window.tftcoatApi?.readClipboard();
                    const text = clip?.text?.trim() ?? '';
                    if (!text) {
                      showToast('Clipboard đang trống', 'error');
                      return;
                    }
                    setPlannerInput(text);
                    await applyPlannerCodeToSelection(text);
                  }}
                  className="h-[32px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] hover:border-[#39d98a] text-[#86efac] text-[11px] font-bold flex items-center gap-1 shrink-0"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" /> {t('Dán từ bảng tạm', lang)}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#e6edf5]">
                {modeTab === 'smeech'
                  ? `${t('Bảng tướng trên sân hiện tại (tự động thay tối ưu)', lang)} (${smeechBoardChamps.length}/10)`
                  : modeTab === 'trait'
                    ? `${t('Tướng khung cốt lõi', lang)} (${selectedChamps.length}/8)`
                    : `${t('Tướng đang giữ', lang)} (${selectedChamps.length}/8)`}
              </h3>
              <div className="flex items-center gap-1">
                {modeTab === 'smeech' && smeechBoardChamps.length > 0 && (
                  <button
                    onClick={() => {
                      setSmeechBoardChamps([]);
                      void runSmeechEval([], selectedEmblems, smeechMaxSlots, collabRoster);
                    }}
                    className="px-2 py-0.5 rounded text-[10px] font-bold text-[#ff8a98] hover:underline mr-1"
                  >
                    {t('Xoá', lang)}
                  </button>
                )}
                {[0, 1, 2, 3, 4, 5].map((c) => (
                  <button
                    key={c}
                    onClick={() => setCostTab(c)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      costTab === c ? 'bg-[#f1be2f] text-[#11151c]' : 'bg-[#171c25] text-[#8a9bb0]'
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
                  const active =
                    modeTab === 'smeech'
                      ? smeechBoardChamps.includes(c.id)
                      : selectedChamps.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      onClick={() => {
                        if (modeTab === 'smeech') {
                          const next = toggle(smeechBoardChamps, setSmeechBoardChamps, c.id, 10);
                          void runSmeechEval(next, selectedEmblems, smeechMaxSlots, collabRoster);
                        } else {
                          const next = toggle(selectedChamps, setSelectedChamps, c.id, 8);
                          void runCompEval(selectedItems, next, selectedEmblems, selectedAugments);
                          void runTraitEval(targetLevel, next, selectedEmblems, collabRoster);
                        }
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

          {/* Collab Roster Picker for Trait Flex / Smeech */}
          {modeTab === 'trait' && (
            <div className="p-4 rounded-[12px] border border-[#202632] bg-[#0e121a] space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#a78bfa]">
                  {t('Nhóm tướng Collab trận này', lang)} ({collabRoster.length}/6)
                </h3>
                <button
                  onClick={() => {
                    setCollabRoster([]);
                    void setTacticalState({ collabRoster: [] });
                    void runTraitEval(targetLevel, selectedChamps, selectedEmblems, []);
                  }}
                  className="text-[10.5px] text-[#8a9bb0] hover:text-[#a78bfa]"
                >
                  {t('Xoá', lang)}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                {champions.map((c) => {
                  const active = collabRoster.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      onClick={() => {
                        const next = toggle(collabRoster, setCollabRoster, c.id, 6);
                        const collabLvl: 7 | 8 | 9 = targetLevel >= 9 ? 9 : targetLevel === 7 ? 7 : 8;
                        void setTacticalState({ collabRoster: next, collabTargetLevel: collabLvl });
                        void runTraitEval(targetLevel, selectedChamps, selectedEmblems, next);
                      }}
                      className={`px-2 py-0.5 rounded border text-[10.5px] ${
                        active
                          ? 'border-[#a78bfa] bg-[#211a3a] text-[#e9d5ff] font-bold'
                          : 'border-[#252d39] bg-[#151b24] text-[#9da8b9]'
                      }`}
                    >
                      {loc(c.name, lang)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {modeTab === 'comp' && (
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
                        void runCompEval(selectedItems, selectedChamps, selectedEmblems, next);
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
          )}
        </div>

        {/* Column 2: Ranked Results */}
        <div className="p-4 rounded-[12px] border border-[#202632] bg-[#0e121a] space-y-3">
          {modeTab === 'comp' && (
            <>
              <div className="border-b border-[#202632] pb-2.5">
                <h3 className="text-sm font-extrabold text-[#f1be2f] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" /> {t('Xếp hạng Flex Engine', lang)}
                </h3>
                <p className="text-[11px] text-[#8a9bb0] mt-0.5">
                  {selectedChamps.length > 0 || selectedEmblems.length > 0
                    ? '55% Đồ + 20% Lõi + 25% Tướng/Hệ/Ấn · SWITCH_MARGIN = +8'
                    : '75% Đồ + 25% Lõi · SWITCH_MARGIN = +8'}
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
                      <div className="grid grid-cols-4 gap-2 text-[11px] text-[#9da8b9] mt-2">
                        <div>Đồ: <strong className="text-[#e6edf5]">{r.itemScore.toFixed(1)}</strong></div>
                        <div>Lõi: <strong className="text-[#e6edf5]">{r.augmentScore.toFixed(1)}</strong></div>
                        <div>Tướng: <strong className="text-[#3fb950]">{r.championScore.toFixed(0)}</strong></div>
                        <div>Hệ/Ấn: <strong className="text-[#a78bfa]">{r.traitEmblemScore.toFixed(0)}</strong></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {modeTab === 'trait' && (
            <>
              <div className="border-b border-[#202632] pb-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-[#c4b5fd] flex items-center gap-1.5">
                      <Layers className="w-4 h-4" /> {t('Khung Flex Hệ & Collab tối ưu', lang)}
                    </h3>
                    <p className="text-[11px] text-[#8a9bb0] mt-0.5">
                      {traitTargetCount > 0
                        ? `Mục tiêu: ${traitTargetCount} hệ kích hoạt (đã tính ${selectedEmblems.length} Ấn)`
                        : collabRoster.length > 0
                          ? `Ưu tiên kích mốc Collab (${targetLevel >= 9 && collabRoster.length >= 5 ? 5 : 3} Collab)`
                          : 'Tối ưu mốc tộc/hệ kích hoạt + cân bằng Tank/Dame 50% ± 15%'}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    {([7, 8, 9, 10] as const).map((lv) => (
                      <button
                        key={lv}
                        onClick={() => {
                          setTargetLevel(lv);
                          void runTraitEval(lv, selectedChamps, selectedEmblems, collabRoster, traitTargetCount);
                        }}
                        className={`px-2.5 py-1 rounded-[7px] text-xs font-extrabold border ${
                          targetLevel === lv
                            ? 'border-[#a78bfa] bg-[#211a3a] text-white'
                            : 'border-[#252d39] bg-[#141922] text-[#9da8b9]'
                        }`}
                      >
                        Lv.{lv}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Target Trait Count (up to 13) + Level Budget Hint */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-[#c4b5fd]">
                      {t('Số hệ mục tiêu', lang)} (≤ 13):
                    </span>
                    {[0, 6, 7, 8, 9, 10, 11, 12, 13].map((cnt) => (
                      <button
                        key={cnt}
                        onClick={() => {
                          setTraitTargetCount(cnt);
                          void runTraitEval(targetLevel, selectedChamps, selectedEmblems, collabRoster, cnt);
                        }}
                        className={`px-2 py-0.5 rounded-[6px] text-[11px] font-bold border ${
                          traitTargetCount === cnt
                            ? 'border-[#f1be2f] bg-[#2a2313] text-[#ffd54f]'
                            : 'border-[#252d39] bg-[#141922] text-[#9da8b9] hover:border-[#394353]'
                        }`}
                      >
                        {cnt === 0 ? t('Tự động', lang) : `${cnt}`}
                      </button>
                    ))}
                  </div>
                  <span className="px-2 py-0.5 rounded bg-[#181f2c] border border-[#354258] text-[10.5px] font-bold text-[#7fd3ff]">
                    {lang === 'en'
                      ? LEVEL_COST_BUDGET[targetLevel].summaryEn
                      : LEVEL_COST_BUDGET[targetLevel].summaryVi}
                  </span>
                </div>
              </div>
              <div className="space-y-2.5">
                {traitResults.map((sug, idx) => {
                  const edits = sug.modificationsFromMeta
                    ? Math.max(
                        sug.modificationsFromMeta.droppedFromMeta.length,
                        sug.modificationsFromMeta.addedOverMeta.length,
                      )
                    : 0;
                  const totalSelectedEmbs = sug.usedEmblems.length + sug.ignoredEmblems.length;
                  return (
                    <div
                      key={sug.rank}
                      onClick={() => setSelectedTraitIdx(idx)}
                      className={`p-3 rounded-[10px] border cursor-pointer space-y-2 transition ${
                        selectedTraitIdx === idx
                          ? 'border-[#a78bfa] bg-[#211a3a]/40'
                          : 'border-[#252d39] bg-[#141922] hover:border-[#394353]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="font-extrabold text-sm text-[#e9d5ff]">
                            #{sug.rank} · {sug.activeNonUniqueCount} {t('hệ', lang)}
                            {sug.collabCount > 0 ? ` · ${sug.collabCount} Collab` : ''}
                          </span>
                          {sug.sourceType === 'meta_anchored' ? (
                            <span className="px-2 py-0.5 rounded bg-[#2a2313] border border-[#f1be2f]/60 text-[10px] font-bold text-[#ffd54f]">
                              {t('Khung Meta', lang)}: {sug.anchorCompName} ({sug.anchorTier ?? 'B'}) ·{' '}
                              {edits > 0 ? `${t('Chỉnh', lang)} ${edits} ô` : t('Chuẩn khung', lang)}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-[#12263a] border border-[#5ec8ff]/50 text-[10px] font-bold text-[#7fd3ff]">
                              {t('Flex Tự Do', lang)}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] font-bold text-[#9da8b9]">
                            {Math.round(sug.tankShare * 100)}% Tank · {sug.score.toFixed(0)}đ
                          </span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void copyPlannerCode(sug.teamPlannerCode);
                            }}
                            className="p-1.5 rounded border border-[#323d4e] hover:border-[#a78bfa] text-[#cbd5e1]"
                            title="Copy Team Planner"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void pinCustomBoard({
                                name:
                                  sug.sourceType === 'meta_anchored' && sug.anchorCompName
                                    ? `${sug.anchorCompName} (Flex Lv.${sug.targetLevel})`
                                    : `Flex Hệ Lv.${sug.targetLevel} #${sug.rank}`,
                                championIds: sug.championIds,
                                targetLevel: sug.targetLevel,
                                notes: `${sug.activeNonUniqueCount} hệ kích hoạt`,
                              });
                            }}
                            className="px-2.5 py-1 rounded-[7px] bg-[#a78bfa] hover:bg-[#c4b5fd] text-[#11151c] text-xs font-extrabold flex items-center gap-1"
                          >
                            <Pin className="w-3 h-3" /> {t('Ghim', lang)}
                          </button>
                        </div>
                      </div>

                      {/* Emblem Usage Status */}
                      {totalSelectedEmbs > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                          <span className="px-2 py-0.5 rounded bg-[#0f291c] border border-[#39d98a]/60 text-[#86efac] font-bold">
                            {t('Dùng', lang)} {sug.usedEmblems.length}/{totalSelectedEmbs} Ấn
                          </span>
                          {sug.ignoredEmblems.map((ig, igIdx) => (
                            <span
                              key={`${ig.emblemId}-${igIdx}`}
                              title={ig.reason}
                              className="px-2 py-0.5 rounded bg-[#1f242e] border border-[#3b4454] text-[#94a3b8] line-through"
                            >
                              {t('Bỏ qua', lang)}: {ig.traitName}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        {sug.activeTraits.map((tr) => (
                          <span
                            key={tr.traitId}
                            className="px-2 py-0.5 rounded bg-[#181f2c] border border-[#354258] text-[10.5px] font-bold text-[#e6edf5]"
                          >
                            {tr.nameVi} ({tr.count})
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {modeTab === 'smeech' && (
            <>
              <div className="border-b border-[#202632] pb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-[#39d98a] flex items-center gap-1.5">
                    <Lock className="w-4 h-4" /> {t('Mở Smeech (9 Hệ không độc nhất)', lang)}
                  </h3>
                  <p className="text-[11px] text-[#8a9bb0] mt-0.5">
                    {t('Hiện tại', lang)}: {smeechResult?.currentActiveNonUnique ?? 0} / 9 ·{' '}
                    {t('Độ rộng tối đa', lang)}: {smeechMaxSlots} ô
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {([8, 9, 10] as const).map((sl) => (
                    <button
                      key={sl}
                      onClick={() => {
                        setSmeechMaxSlots(sl);
                        void runSmeechEval(smeechBoardChamps, selectedEmblems, sl, collabRoster);
                      }}
                      className={`px-2 py-1 rounded text-[11px] font-bold border ${
                        smeechMaxSlots === sl
                          ? 'border-[#39d98a] bg-[#0f291c] text-[#86efac]'
                          : 'border-[#252d39] bg-[#141922] text-[#9da8b9]'
                      }`}
                    >
                      {sl} ô
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-1 rounded-[7px] border border-[#f1be2f]/50 bg-[#2a2313] text-[11px] font-bold text-[#ffd54f]">
                  {t('Tối ưu: Thay ít tướng nhất · Ưu tiên thay 4g → 3g → 1–2g', lang)}
                </span>
                <button
                  onClick={() =>
                    void setTacticalState({ smeechTargetActive: true, smeechMode: 'optimal_swap' }).then(() =>
                      showToast(t('Đã bật soi tướng mồi Mở Smeech trên Shop Overlay', lang), 'success'),
                    )
                  }
                  className="ml-auto px-3 py-1 rounded-[7px] bg-[#7c5cff] hover:bg-[#8b5cf6] text-white text-xs font-extrabold"
                >
                  {t('Soi Shop Overlay', lang)}
                </button>
              </div>

              <div className="space-y-2.5">
                {(smeechResult?.topSolutions ?? []).map((sol, idx) => (
                  <div
                    key={sol.rank}
                    onClick={() => setSelectedSmeechIdx(idx)}
                    className={`p-3 rounded-[10px] border cursor-pointer space-y-2 transition ${
                      selectedSmeechIdx === idx
                        ? 'border-[#39d98a] bg-[#0f291c]/45'
                        : 'border-[#252d39] bg-[#141922] hover:border-[#394353]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-sm text-[#86efac]">
                        #{sol.rank} · {sol.activeNonUniqueCount}/9 {t('hệ', lang)} · {sol.swapsNeeded} đổi
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            void copyPlannerCode(sol.teamPlannerCode);
                          }}
                          className="p-1.5 rounded border border-[#323d4e] hover:border-[#39d98a] text-[#cbd5e1]"
                          title="Copy Team Planner"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            void pinCustomBoard({
                              name: `Mở Smeech #${sol.rank} (${sol.activeNonUniqueCount} hệ)`,
                              championIds: sol.championIds,
                              targetLevel: sol.championIds.length,
                              notes: `Thay ${sol.swapsNeeded} tướng · tổng ${sol.totalCost}g`,
                            });
                          }}
                          className="px-2.5 py-1 rounded-[7px] bg-[#39d98a] hover:bg-[#4ade80] text-[#0b1610] text-xs font-extrabold flex items-center gap-1"
                        >
                          <Pin className="w-3 h-3" /> {t('Ghim', lang)}
                        </button>
                      </div>
                    </div>

                    {(sol.removedChampionIds.length > 0 || sol.addedChampionIds.length > 0) && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                        {sol.removedChampionIds.map((rid) => {
                          const rc = champions.find((x) => x.id === rid);
                          return (
                            <span
                              key={`rm-${rid}`}
                              className="px-2 py-0.5 rounded bg-[#2c1518] border border-[#ef4056]/60 text-[#ffb4be] font-bold"
                            >
                              − {t('Bỏ', lang)}: {rc ? loc(rc.name, lang) : rid} ({rc?.cost ?? '?'}g)
                            </span>
                          );
                        })}
                        {sol.addedChampionIds.map((aid) => {
                          const ac = champions.find((x) => x.id === aid);
                          return (
                            <span
                              key={`add-${aid}`}
                              className="px-2 py-0.5 rounded bg-[#0f291c] border border-[#39d98a]/60 text-[#86efac] font-bold"
                            >
                              + {t('Thêm', lang)}: {ac ? loc(ac.name, lang) : aid} ({ac?.cost ?? '?'}g)
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1">
                      {sol.activeTraits.map((tr) => (
                        <span
                          key={tr.traitId}
                          className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                            tr.isUnique
                              ? 'bg-[#1a1f28] border-[#334155] text-[#94a3b8]'
                              : 'bg-[#132920] border-[#39d98a]/50 text-[#bbf7d0]'
                          }`}
                        >
                          {tr.nameVi} ({tr.count})
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Column 3: HexBoard Preview */}
        <div className="p-4 rounded-[12px] border border-[#202632] bg-[#0e121a] space-y-3">
          {modeTab === 'comp' && previewComp && (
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
          )}

          {modeTab === 'trait' && activeTraitBoard && (
            <>
              <div className="flex items-center justify-between border-b border-[#202632] pb-2.5">
                <div>
                  <div className="text-[10.5px] font-bold uppercase text-[#a78bfa]">
                    Flex Hệ Lv.{activeTraitBoard.targetLevel}
                  </div>
                  <h4 className="font-extrabold text-sm text-white">
                    {activeTraitBoard.activeNonUniqueCount} {t('hệ', lang)} · {activeTraitBoard.synergyScore.toFixed(0)}đ
                  </h4>
                </div>
                <button
                  onClick={() => void copyPlannerCode(activeTraitBoard.teamPlannerCode)}
                  className="px-2.5 py-1.5 rounded-[8px] border border-[#a78bfa] text-[#e9d5ff] text-xs font-extrabold flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy
                </button>
              </div>
              <HexBoard
                units={toPreviewSlots(activeTraitBoard.championIds, champions)}
                champions={champions}
                items={catalogData?.items ?? []}
                language={lang}
                variant="compact"
              />
            </>
          )}

          {modeTab === 'smeech' && activeSmeechBoard && (
            <>
              <div className="flex items-center justify-between border-b border-[#202632] pb-2.5">
                <div>
                  <div className="text-[10.5px] font-bold uppercase text-[#39d98a]">
                    Mở Smeech #{activeSmeechBoard.rank}
                  </div>
                  <h4 className="font-extrabold text-sm text-white">
                    {activeSmeechBoard.activeNonUniqueCount}/9 {t('hệ', lang)} · {activeSmeechBoard.totalCost}g
                  </h4>
                </div>
                <button
                  onClick={() => void copyPlannerCode(activeSmeechBoard.teamPlannerCode)}
                  className="px-2.5 py-1.5 rounded-[8px] border border-[#39d98a] text-[#86efac] text-xs font-extrabold flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy
                </button>
              </div>
              <HexBoard
                units={toPreviewSlots(activeSmeechBoard.championIds, champions)}
                champions={champions}
                items={catalogData?.items ?? []}
                language={lang}
                variant="compact"
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
};
