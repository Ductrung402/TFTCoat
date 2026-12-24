import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  GripVertical,
  Layers,
  Lock,
  Pin,
  Plus,
  Search,
  SunDim,
  X,
} from 'lucide-react';
import type { Language } from '@core/i18n/i18n';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import type { SmeechSolveMode, SmeechUnlockResult } from '@strategy/smeech-unlock-solver';
import type { TraitFlexBoardSuggestion } from '@strategy/trait-flex-engine';
import { ChampionCard, ItemBadge } from '@renderer/components/ui';
import { loc, t } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';

type PanelTab = 'smeech' | 'trait';
const BG_STEPS = [1, 0.85, 0.7, 0.55, 0.4, 0.25];

export function SmeechFlexPanelOverlay({
  snapshot,
  style,
  lang = 'vi',
}: {
  snapshot: LiveSnapshotPayload | null;
  style: OverlayStyle;
  lang?: Language;
}) {
  const [tab, setTab] = useState<PanelTab>('smeech');
  const [collapsed, setCollapsed] = useState(false);
  const [showChampPicker, setShowChampPicker] = useState(false);
  const [champSearch, setChampSearch] = useState('');
  const [collabSearch, setCollabSearch] = useState('');

  // Shared imported / picked units & emblems across both tabs
  const [plannerInput, setPlannerInput] = useState('');
  const [selectedChamps, setSelectedChamps] = useState<string[]>([]);
  const [selectedEmblems, setSelectedEmblems] = useState<string[]>([]);

  // Smeech options
  const [smeechMode, setSmeechMode] = useState<SmeechSolveMode>('cheapest');
  const [smeechMaxSlots, setSmeechMaxSlots] = useState<8 | 9 | 10>(9);
  const [smeechResult, setSmeechResult] = useState<SmeechUnlockResult | null>(null);

  // Trait Flex & Collab options
  const [targetLevel, setTargetLevel] = useState<7 | 8 | 9>(8);
  const [traitResults, setTraitResults] = useState<TraitFlexBoardSuggestion[]>([]);

  const [feedback, setFeedback] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const catalog = snapshot?.catalog;
  const champions = catalog?.champions ?? [];
  const emblemsList = useMemo(
    () => (catalog?.items ?? []).filter((i) => i.category === 'emblem'),
    [catalog?.items],
  );
  const sm = snapshot?.strategy?.setMechanics;
  const collabRoster = sm?.collabRoster ?? [];

  const champMap = useMemo(() => {
    const m = new Map<string, (typeof champions)[number]>();
    for (const c of champions) m.set(c.id, c);
    return m;
  }, [champions]);

  const notify = (text: string, kind: 'ok' | 'err' = 'ok') => {
    setFeedback({ text, kind });
    setTimeout(() => setFeedback((cur) => (cur?.text === text ? null : cur)), 2800);
  };

  useEffect(() => {
    let alive = true;
    const api = window.tftcoatApi;
    if (!api || champions.length === 0) return;

    void api
      .solveSmeech({
        lockedUnits: selectedChamps,
        emblems: selectedEmblems,
        maxSlots: smeechMaxSlots,
        targetTraits: 9,
        mode: smeechMode,
        collabRoster,
      })
      .then((res) => {
        if (alive) setSmeechResult(res);
      });

    void api
      .solveTraitFlex({
        targetLevel,
        coreUnits: selectedChamps,
        emblems: selectedEmblems,
        collabRoster,
      })
      .then((res) => {
        if (alive) setTraitResults(res);
      });

    return () => {
      alive = false;
    };
  }, [
    champions.length,
    selectedChamps,
    selectedEmblems,
    smeechMode,
    smeechMaxSlots,
    targetLevel,
    collabRoster.join(','),
  ]);

  const importCode = async (rawCode: string) => {
    const code = rawCode.trim();
    const api = window.tftcoatApi;
    if (!api || !code) return;
    const res = await api.decodeTeamPlannerCode(code);
    if (!res.ok || res.championIds.length === 0) {
      notify(res.error ?? t('Không khớp tướng nào', lang), 'err');
      return;
    }
    const nextUnits = res.championIds.slice(0, 8);
    setSelectedChamps(nextUnits);
    setPlannerInput('');
    notify(
      `${t('Khớp tướng', lang)}: ${nextUnits.length}${res.setTag ? ` (${res.setTag})` : ''}`,
      'ok',
    );
  };

  const pasteFromClipboard = async () => {
    const api = window.tftcoatApi;
    if (!api) return;
    const clip = await api.readClipboard();
    const text = clip.text?.trim() ?? '';
    if (!text) {
      notify('Clipboard đang trống', 'err');
      return;
    }
    setPlannerInput(text);
    await importCode(text);
  };

  const toggleChamp = (id: string) => {
    setSelectedChamps((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 8 ? prev : [...prev, id],
    );
  };

  const toggleEmblem = (id: string) => {
    setSelectedEmblems((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 4 ? prev : [...prev, id],
    );
  };

  const toggleCollab = (id: string) => {
    const next = collabRoster.includes(id)
      ? collabRoster.filter((x) => x !== id)
      : collabRoster.length >= 6
        ? collabRoster
        : [...collabRoster, id];
    void window.tftcoatApi?.setTacticalState({ collabRoster: next, collabTargetLevel: targetLevel });
  };

  const copyCode = async (key: string, code: string) => {
    await window.tftcoatApi?.writeClipboard(code);
    setCopiedKey(key);
    notify(t('Đã sao chép mã Team Planner', lang), 'ok');
    setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  };

  const stepBgAlpha = () => {
    const idx = BG_STEPS.findIndex((v) => v < style.bgAlpha - 0.01);
    const next = idx >= 0 ? BG_STEPS[idx] : BG_STEPS[0];
    void window.tftcoatApi?.setOverlayStyle({ bgAlpha: next });
  };

  const filteredChamps = useMemo(() => {
    const q = champSearch.trim().toLowerCase();
    return champions
      .filter(
        (c) =>
          !q ||
          c.name.vi.toLowerCase().includes(q) ||
          c.name.en.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q),
      )
      .slice(0, 30);
  }, [champions, champSearch]);

  const filteredCollab = useMemo(() => {
    const q = collabSearch.trim().toLowerCase();
    return champions
      .filter(
        (c) =>
          !q ||
          c.name.vi.toLowerCase().includes(q) ||
          c.name.en.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q),
      )
      .slice(0, 24);
  }, [champions, collabSearch]);

  const currentTraits = smeechResult?.currentActiveNonUnique ?? sm?.smeechUnlock?.currentActiveNonUnique ?? 0;
  const targetTraits = smeechResult?.targetTraits ?? 9;

  return (
    <OverlayShell style={style} className="flex flex-col text-xs select-none overflow-hidden">
      {/* Draggable Header */}
      <div className="overlay-drag-handle flex items-center gap-1.5 px-2.5 py-1.5 border-b border-[#2a3442]">
        <GripVertical className="w-3.5 h-3.5 text-[#a78bfa] shrink-0" />
        <span className="flex-1 min-w-0 font-extrabold text-[12px] text-[#e6edf5] truncate">
          {t('Mở Smeech & Flex Hệ', lang)}
        </span>

        <div className="overlay-no-drag flex items-center gap-1 shrink-0">
          <button
            onClick={stepBgAlpha}
            title={`${t('Độ đậm', lang)} (${Math.round(style.bgAlpha * 100)}%)`}
            className="grid place-items-center w-[22px] h-[22px] rounded-[6px] border border-[#2a3442] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f]"
          >
            <SunDim className="w-3 h-3" />
          </button>
          <button
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? t('Mở rộng', lang) : t('Thu gọn', lang)}
            className="grid place-items-center w-[22px] h-[22px] rounded-[6px] border border-[#2a3442] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f]"
          >
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={() => void window.tftcoatApi?.toggleOverlayWindow('smeech-flex-panel', false)}
            title={t('Đóng', lang)}
            className="grid place-items-center w-[22px] h-[22px] rounded-[6px] border border-[#2a3442] text-[#8a9bb0] hover:border-[#ef4056] hover:text-[#ef4056]"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 p-2 overflow-y-auto overlay-scroll">
          {/* 2-Tab Bar */}
          <div className="grid grid-cols-2 gap-1">
            <button
              onClick={() => setTab('smeech')}
              className={`overlay-no-drag py-1.5 px-2 rounded-[7px] border text-[11px] font-extrabold flex items-center justify-center gap-1 transition ${
                tab === 'smeech'
                  ? 'border-[#39d98a] bg-[#0f291c] text-[#86efac]'
                  : 'border-[#252d39] bg-[#12171f] text-[#9da8b9] hover:border-[#394353]'
              }`}
            >
              <Lock className="w-3 h-3" /> {t('Mở Smeech (9 Hệ)', lang)}
            </button>
            <button
              onClick={() => setTab('trait')}
              className={`overlay-no-drag py-1.5 px-2 rounded-[7px] border text-[11px] font-extrabold flex items-center justify-center gap-1 transition ${
                tab === 'trait'
                  ? 'border-[#a78bfa] bg-[#211a3a] text-[#ddd6fe]'
                  : 'border-[#252d39] bg-[#12171f] text-[#9da8b9] hover:border-[#394353]'
              }`}
            >
              <Layers className="w-3 h-3" /> {t('Flex Hệ & Collab', lang)}
            </button>
          </div>

          {/* Clipboard Team Planner Import Bar (shared for both tabs) */}
          <div className="p-2 rounded-[8px] border border-[#2a3442] bg-[#0d131a]/90 space-y-1.5">
            <div className="flex items-center gap-1">
              <input
                value={plannerInput}
                onChange={(e) => setPlannerInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void importCode(plannerInput);
                }}
                placeholder="02...TFTSet19"
                className="overlay-no-drag flex-1 min-w-0 h-[26px] px-2 rounded-[6px] bg-[#151b24] border border-[#2a3442] text-[10.5px] text-[#e6edf5] outline-none focus:border-[#39d98a]"
              />
              <button
                onClick={() => void pasteFromClipboard()}
                title={t('Dán từ bảng tạm', lang)}
                className="overlay-no-drag h-[26px] px-2 rounded-[6px] bg-[#14371f] border border-[#1f6b35] hover:bg-[#184427] text-[#3ddc72] text-[10px] font-extrabold flex items-center gap-1 shrink-0"
              >
                <ClipboardPaste className="w-3 h-3" /> {t('Dán mã bảng tạm', lang)}
              </button>
              <button
                onClick={() => {
                  setSelectedChamps([]);
                  setSelectedEmblems([]);
                  setPlannerInput('');
                }}
                className="overlay-no-drag h-[26px] px-1.5 rounded-[6px] border border-[#2a3442] text-[#8a9bb0] hover:text-[#ef4056] text-[10px] font-bold shrink-0"
              >
                {t('Xoá', lang)}
              </button>
            </div>

            {feedback && (
              <div
                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  feedback.kind === 'ok'
                    ? 'bg-[#0f291c] text-[#7ff0b5] border border-[#39d98a]/40'
                    : 'bg-[#2c1518] text-[#ff8a98] border border-[#ef4056]/40'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {/* Locked / Core Champion Chips */}
            <div className="flex flex-wrap items-center gap-1">
              {selectedChamps.map((cid) => {
                const ch = champMap.get(cid);
                return (
                  <button
                    key={cid}
                    onClick={() => toggleChamp(cid)}
                    title="Click để bỏ"
                    className="overlay-no-drag flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#3fb950]/70 bg-[#0f291c] text-[9.5px] font-bold text-[#86efac]"
                  >
                    <span>{ch ? loc(ch.name, lang) : cid}</span>
                    <X className="w-2.5 h-2.5" />
                  </button>
                );
              })}
              <button
                onClick={() => setShowChampPicker((v) => !v)}
                className="overlay-no-drag flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-dashed border-[#475569] text-[9.5px] font-bold text-[#cbd5e1] hover:border-[#f1be2f] hover:text-[#f1be2f]"
              >
                <Plus className="w-2.5 h-2.5" />
                <span>
                  {tab === 'smeech' ? t('Tướng core giữ lại', lang) : t('Tướng khung cốt lõi', lang)} (
                  {selectedChamps.length}/8)
                </span>
              </button>
            </div>

            {showChampPicker && (
              <div className="p-1.5 rounded-[7px] border border-[#2a3442] bg-[#0b1017] space-y-1">
                <div className="relative">
                  <Search className="w-3 h-3 text-[#738096] absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    value={champSearch}
                    onChange={(e) => setChampSearch(e.target.value)}
                    placeholder="Tìm tướng..."
                    className="overlay-no-drag w-full pl-6 pr-2 py-0.5 rounded bg-[#151b24] border border-[#2a3442] text-[10px] text-[#e6edf5] outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-1 max-h-[76px] overflow-y-auto overlay-scroll">
                  {filteredChamps.map((c) => {
                    const active = selectedChamps.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        onClick={() => toggleChamp(c.id)}
                        className={`overlay-no-drag px-1.5 py-0.5 rounded border text-[9.5px] ${
                          active
                            ? 'border-[#3fb950] bg-[#0f291c] text-[#86efac] font-bold'
                            : 'border-[#252d39] bg-[#141a23] text-[#cbd5e1]'
                        }`}
                      >
                        {loc(c.name, lang)} ({c.cost})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Emblems quick-toggle strip */}
            {emblemsList.length > 0 && (
              <div className="flex flex-wrap gap-1 max-h-[50px] overflow-y-auto overlay-scroll pt-0.5">
                {emblemsList.map((em) => {
                  const active = selectedEmblems.includes(em.id);
                  return (
                    <button
                      key={em.id}
                      onClick={() => toggleEmblem(em.id)}
                      title={loc(em.name, lang)}
                      className={`overlay-no-drag flex items-center gap-1 px-1 py-0.5 rounded border text-[9px] ${
                        active
                          ? 'border-[#a78bfa] bg-[#211a3a] text-[#ddd6fe] font-bold'
                          : 'border-[#252d39] bg-[#12171f] text-[#9da8b9]'
                      }`}
                    >
                      <ItemBadge name={loc(em.name, lang)} iconUrl={em.iconUrl} size="tiny" />
                      <span className="max-w-[66px] truncate">{loc(em.name, lang).replace(/^Ấn\s+/i, '')}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Tab 1: Mở Smeech (9 Hệ) */}
          {tab === 'smeech' && (
            <div className="space-y-2">
              <div className="p-2 rounded-[8px] border border-[#39d98a]/50 bg-[#0d1f17]/90 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11.5px] font-black text-[#86efac]">
                      {currentTraits}/{targetTraits} {t('hệ', lang)}
                    </div>
                    <div className="text-[9.5px] text-[#a9b6c6]">
                      {t('Không tính tộc/hệ duy nhất', lang)}
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      void window.tftcoatApi?.setTacticalState({
                        smeechTargetActive: !(sm?.smeechTargetActive ?? false),
                      })
                    }
                    className={`overlay-no-drag px-2 py-1 rounded-[6px] border text-[10px] font-extrabold ${
                      sm?.smeechTargetActive
                        ? 'bg-[#7c5cff] border-[#ddd6fe] text-white'
                        : 'bg-[#1a1530] border-[#7c5cff]/70 text-[#c4b5fd]'
                    }`}
                  >
                    {sm?.smeechTargetActive ? t('Đang soi Shop', lang) : t('Soi Shop', lang)}
                  </button>
                </div>

                <div className="h-1.5 rounded-full bg-[#1a3327] overflow-hidden">
                  <div
                    style={{
                      width: `${Math.min(100, (currentTraits / targetTraits) * 100)}%`,
                    }}
                    className="h-full bg-[#39d98a] transition-all"
                  />
                </div>

                <div className="flex items-center gap-1 flex-wrap">
                  {(
                    [
                      ['cheapest', t('Rẻ nhất', lang)],
                      ['min_swaps', t('Ít đổi', lang)],
                      ['combat_viable', t('Đánh được', lang)],
                    ] as Array<[SmeechSolveMode, string]>
                  ).map(([mKey, mLabel]) => (
                    <button
                      key={mKey}
                      onClick={() => {
                        setSmeechMode(mKey);
                        void window.tftcoatApi?.setTacticalState({ smeechMode: mKey });
                      }}
                      className={`overlay-no-drag px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${
                        smeechMode === mKey
                          ? 'border-[#f1be2f] bg-[#2a2313] text-[#ffd54f]'
                          : 'border-[#26352e] bg-[#0b1510] text-[#9da8b9]'
                      }`}
                    >
                      {mLabel}
                    </button>
                  ))}
                  <div className="ml-auto flex gap-0.5">
                    {([8, 9, 10] as const).map((lv) => (
                      <button
                        key={lv}
                        onClick={() => setSmeechMaxSlots(lv)}
                        className={`overlay-no-drag px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${
                          smeechMaxSlots === lv
                            ? 'border-[#39d98a] bg-[#0f291c] text-[#86efac]'
                            : 'border-[#26352e] bg-[#0b1510] text-[#9da8b9]'
                        }`}
                      >
                        {lv}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Top 3 Smeech Solutions */}
              <div className="space-y-1.5">
                {(smeechResult?.topSolutions ?? []).slice(0, 3).map((sol) => (
                  <div
                    key={sol.rank}
                    className="p-2 rounded-[8px] border border-[#2a3442] bg-[#10151e] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span className="font-extrabold text-[#f1be2f]">
                        #{sol.rank} · {sol.activeNonUniqueCount} {t('hệ', lang)} · +{sol.extraGoldNeeded}g · {sol.swapsNeeded} đổi
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => void copyCode(`sm-${sol.rank}`, sol.teamPlannerCode)}
                          title="Copy Team Planner"
                          className="overlay-no-drag p-1 rounded border border-[#323d4e] hover:border-[#f1be2f] text-[#cbd5e1]"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() =>
                            void window.tftcoatApi?.pinCustomBoard({
                              name: `Mở Smeech #${sol.rank} (${sol.activeNonUniqueCount} hệ)`,
                              championIds: sol.championIds,
                              targetLevel: sol.championIds.length,
                              notes: `Mode: ${smeechMode} · +${sol.extraGoldNeeded}g`,
                            })
                          }
                          title={t('Ghim', lang)}
                          className="overlay-no-drag p-1 rounded border border-[#f1be2f]/70 bg-[#2a2313] text-[#ffd54f]"
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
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
                    {copiedKey === `sm-${sol.rank}` && (
                      <div className="text-[9.5px] font-bold text-[#39d98a]">
                        {t('Đã sao chép mã Team Planner', lang)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tab 2: Flex Hệ & Collab */}
          {tab === 'trait' && (
            <div className="space-y-2">
              <div className="p-2 rounded-[8px] border border-[#a78bfa]/50 bg-[#181329]/90 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-[#ddd6fe]">
                    Collab Roster ({collabRoster.length}/6)
                  </span>
                  <div className="flex gap-1">
                    {([7, 8, 9] as const).map((lv) => (
                      <button
                        key={lv}
                        onClick={() => {
                          setTargetLevel(lv);
                          void window.tftcoatApi?.setTacticalState({ collabTargetLevel: lv });
                        }}
                        className={`overlay-no-drag px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${
                          targetLevel === lv
                            ? 'border-[#a78bfa] bg-[#2c2252] text-white'
                            : 'border-[#2f284a] bg-[#110e1f] text-[#9da8b9]'
                        }`}
                      >
                        Lv.{lv}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3 h-3 text-[#738096] absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    value={collabSearch}
                    onChange={(e) => setCollabSearch(e.target.value)}
                    placeholder={t('Chọn nhóm Collab trận này...', lang)}
                    className="overlay-no-drag w-full pl-6 pr-2 py-0.5 rounded bg-[#110e1f] border border-[#2f284a] text-[10px] text-[#e6edf5] outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-1 max-h-[60px] overflow-y-auto overlay-scroll">
                  {filteredCollab.map((c) => {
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

              {/* Top 3 Trait Flex Boards */}
              <div className="space-y-1.5">
                {traitResults.slice(0, 3).map((sug) => {
                  const totalEmbs = sug.usedEmblems.length + sug.ignoredEmblems.length;
                  return (
                    <div
                      key={sug.rank}
                      className="p-2 rounded-[8px] border border-[#2a2f4d] bg-[#111424] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px]">
                        <span className="font-extrabold text-[#c4b5fd]">
                          #{sug.rank} · {sug.activeNonUniqueCount} {t('hệ', lang)} · {sug.collabCount} Collab ·{' '}
                          {Math.round(sug.tankShare * 100)}% Tank
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => void copyCode(`tf-${sug.rank}`, sug.teamPlannerCode)}
                            title="Copy Team Planner"
                            className="overlay-no-drag p-1 rounded border border-[#323d4e] hover:border-[#a78bfa] text-[#cbd5e1]"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() =>
                              void window.tftcoatApi?.pinCustomBoard({
                                name:
                                  sug.sourceType === 'meta_anchored' && sug.anchorCompName
                                    ? `${sug.anchorCompName} (Flex Lv.${sug.targetLevel})`
                                    : `Flex Hệ Lv.${sug.targetLevel} #${sug.rank}`,
                                championIds: sug.championIds,
                                targetLevel: sug.targetLevel,
                                notes: `${sug.activeNonUniqueCount} hệ · ${sug.collabCount} Collab`,
                              })
                            }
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
                            {t('Khung Meta', lang)}: {sug.anchorCompName} ({sug.anchorTier ?? 'B'})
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
                        {sug.ignoredEmblems.map((ig, idx) => (
                          <span
                            key={`${ig.emblemId}-${idx}`}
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
                      {copiedKey === `tf-${sug.rank}` && (
                        <div className="text-[9.5px] font-bold text-[#39d98a]">
                          {t('Đã sao chép mã Team Planner', lang)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </OverlayShell>
  );
}
