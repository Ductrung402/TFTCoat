import React, { useMemo, useState } from 'react';
import { Minus, Plus, RotateCcw, SunDim, X } from 'lucide-react';
import type { Language } from '@core/i18n/i18n';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import { ChampionCard, ItemBadge } from '@renderer/components/ui';
import { loc, t } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';

const BG_STEPS = [1, 0.85, 0.7, 0.55, 0.4, 0.25];

export function ItemTrayOverlay({
  snapshot,
  style,
  lang = 'vi',
}: {
  snapshot: LiveSnapshotPayload | null;
  style: OverlayStyle;
  lang?: Language;
}) {
  const [zoom, setZoom] = useState(1);
  const [markedDone, setMarkedDone] = useState<Set<string>>(() => new Set());
  const [manualParts, setManualParts] = useState<Record<string, number>>({});
  const [pickerOpen, setPickerOpen] = useState(false);

  const craft = snapshot?.strategy?.craft;
  const comp = snapshot?.pinnedComp ?? null;
  const items = snapshot?.catalog.items ?? [];
  const champions = snapshot?.catalog.champions ?? [];

  const itemById = useMemo(() => {
    const m = new Map<string, (typeof items)[number]>();
    for (const it of items) m.set(it.id, it);
    return m;
  }, [items]);

  const champById = useMemo(() => {
    const m = new Map<string, (typeof champions)[number]>();
    for (const c of champions) m.set(c.id, c);
    return m;
  }, [champions]);

  const itemLabel = (id: string) => {
    const found = itemById.get(id);
    return found ? loc(found.name, lang) : id;
  };
  const champLabel = (id: string) => {
    const found = champById.get(id);
    return found ? loc(found.name, lang) : id.replace(/^TFT_Unit_|^DA_(?:19_)?/i, '');
  };

  const toggleMarked = (key: string) => {
    setMarkedDone((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const stepBgAlpha = () => {
    const idx = BG_STEPS.findIndex((v) => v < style.bgAlpha - 0.01);
    const next = idx >= 0 ? BG_STEPS[idx] : BG_STEPS[0];
    void window.tftcoatApi?.setOverlayStyle({ bgAlpha: next });
  };

  const carries = useMemo(() => {
    if (!comp) return [];
    const seen = new Set<string>();
    return comp.stages.final.units
      .filter((u) => u.items.length > 0 || u.role === 'carry' || u.role === 'tank')
      .filter((u) => {
        if (seen.has(u.championId)) return false;
        seen.add(u.championId);
        return true;
      })
      .slice(0, 4);
  }, [comp]);

  const equippedSet = useMemo(() => new Set(craft?.equippedItems ?? []), [craft]);
  const baseComponents = useMemo(
    () => items.filter((i) => i.category === 'component').slice(0, 10),
    [items],
  );
  const ownedComponents = useMemo(() => {
    const merged: Record<string, number> = { ...(craft?.ownedComponents ?? {}) };
    for (const [id, delta] of Object.entries(manualParts)) {
      const next = (merged[id] ?? 0) + delta;
      if (next > 0) merged[id] = next;
      else delete merged[id];
    }
    return merged;
  }, [craft?.ownedComponents, manualParts]);

  const { activeCraftable, activeOneAway } = useMemo(() => {
    if (Object.keys(manualParts).length === 0) {
      return {
        activeCraftable: craft?.craftableNow ?? [],
        activeOneAway: craft?.oneAway ?? [],
      };
    }
    const desiredHolders = new Map<string, string[]>();
    for (const u of comp?.stages.final.units ?? []) {
      for (const iid of [...u.items, ...u.altItems]) {
        const cur = desiredHolders.get(iid) ?? [];
        if (!cur.includes(u.championId)) cur.push(u.championId);
        desiredHolders.set(iid, cur);
      }
    }
    const craftableNow: NonNullable<typeof craft>['craftableNow'] = [];
    const oneAway: NonNullable<typeof craft>['oneAway'] = [];
    for (const it of items) {
      if (!it.composition || it.composition.length !== 2) continue;
      const [a, b] = it.composition;
      const countA = ownedComponents[a] ?? 0;
      const countB = ownedComponents[b] ?? 0;
      const canCraft = a === b ? countA >= 2 : countA >= 1 && countB >= 1;
      const holders = desiredHolders.get(it.id) ?? [];
      if (canCraft) {
        craftableNow.push({
          itemId: it.id,
          itemName: loc(it.name, lang),
          components: [a, b],
          priority: holders.length > 0 ? 'core' : 'general',
          targetChampions: holders,
          alreadyOwned: equippedSet.has(it.id),
        });
      } else if (countA >= 1 || countB >= 1) {
        const have = countA >= 1 ? a : b;
        const missing = countA >= 1 ? b : a;
        if (holders.length > 0) {
          oneAway.push({
            itemId: it.id,
            itemName: loc(it.name, lang),
            haveComponent: have,
            missingComponent: missing,
            targetChampions: holders,
          });
        }
      }
    }
    craftableNow.sort((x, y) => (x.priority === 'core' ? -1 : 1) - (y.priority === 'core' ? -1 : 1));
    return { activeCraftable: craftableNow, activeOneAway: oneAway };
  }, [manualParts, craft, ownedComponents, items, comp, equippedSet, lang]);

  const totalBenchParts = Object.values(ownedComponents).reduce((a, b) => a + b, 0);

  return (
    <OverlayShell
      style={style}
      className="flex flex-col text-xs overflow-hidden select-none"
      inlineStyle={{ fontSize: `${Math.round(12 * zoom)}px` }}
    >
      {/* Header (drag anywhere on header to move) */}
      <div className="overlay-drag-handle flex items-center gap-1.5 px-2.5 py-1.5 border-b border-[#2a3442]">
        <span className="text-[#f1be2f] text-[10.5px] font-black tracking-wider shrink-0">
          {t('KHAY ĐỒ', lang)}
        </span>
        <span className="flex-1 min-w-0 truncate text-[11px] font-semibold text-[#e6edf5]">
          {comp ? comp.name : t('Chưa chốt bài', lang)}
        </span>
        <div className="overlay-no-drag flex items-center gap-1 shrink-0">
          <button
            onClick={() => setPickerOpen((v) => !v)}
            title={t('Thêm/bớt mảnh đồ thủ công', lang)}
            className={`px-1.5 h-[19px] rounded-[5px] border text-[9.5px] font-bold ${
              pickerOpen || Object.keys(manualParts).length > 0
                ? 'border-[#f1be2f] text-[#f1be2f]'
                : 'border-[#2a3442] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f]'
            }`}
          >
            +Mảnh
          </button>
          <button
            onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.1).toFixed(1))))}
            title={t('Thu nhỏ khay', lang)}
            className="grid place-items-center w-[20px] h-[19px] rounded-[5px] border border-[#2a3442] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f]"
          >
            <Minus className="w-3 h-3" />
          </button>
          <button
            onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(1))))}
            title={t('Phóng to khay', lang)}
            className="grid place-items-center w-[20px] h-[19px] rounded-[5px] border border-[#2a3442] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f]"
          >
            <Plus className="w-3 h-3" />
          </button>
          <button
            onClick={stepBgAlpha}
            title={`${t('Độ đậm', lang)}: ${Math.round(style.bgAlpha * 100)}%`}
            className="grid place-items-center w-[20px] h-[19px] rounded-[5px] border border-[#2a3442] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f]"
          >
            <SunDim className="w-3 h-3" />
          </button>
          <button
            onClick={() => void window.tftcoatApi?.toggleOverlayWindow('item-tray', false)}
            title={t('Ẩn', lang)}
            className="grid place-items-center w-[20px] h-[19px] rounded-[5px] border border-[#2a3442] text-[#8a9bb0] hover:border-[#ef4056] hover:text-[#ef4056]"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Optional Manual Component Picker Row */}
      {pickerOpen && baseComponents.length > 0 && (
        <div className="px-2.5 py-1.5 border-b border-[#2a3442] bg-[#0e141e]/95 flex flex-wrap items-center gap-1">
          {baseComponents.map((part) => {
            const qty = ownedComponents[part.id] ?? 0;
            return (
              <button
                key={part.id}
                onClick={() => setManualParts((prev) => ({ ...prev, [part.id]: (prev[part.id] ?? 0) + 1 }))}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setManualParts((prev) => ({ ...prev, [part.id]: Math.max(-5, (prev[part.id] ?? 0) - 1) }));
                }}
                title={`${loc(part.name, lang)}: bấm +1 · chuột phải -1`}
                className="relative rounded-[4px] hover:ring-1 hover:ring-[#f1be2f]"
              >
                <ItemBadge name={loc(part.name, lang)} iconUrl={part.iconUrl} size="tiny" dimmed={qty === 0} />
                {qty > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[12px] h-[12px] px-0.5 rounded-full bg-[#f1be2f] text-[#11151c] text-[8px] font-black leading-[12px] text-center">
                    {qty}
                  </span>
                )}
              </button>
            );
          })}
          {Object.keys(manualParts).length > 0 && (
            <button
              onClick={() => setManualParts({})}
              title="Reset mảnh đồ thủ công"
              className="ml-auto px-1.5 h-[20px] rounded border border-[#2a3442] text-[9px] text-[#8a9bb0] hover:border-[#ef4056] hover:text-[#ef4056] flex items-center gap-0.5"
            >
              <RotateCcw className="w-2.5 h-2.5" /> Reset
            </button>
          )}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overlay-scroll px-2.5 py-2 space-y-2">
        {/* Craftable Now (max 4 rows) */}
        {activeCraftable.length > 0 && (
          <div className="space-y-1">
            <div className="text-[9.5px] font-extrabold tracking-wider text-[#8a9bb0] uppercase">
              {t('MẢNH ĐANG CÓ GHÉP RA', lang)}
            </div>
            {activeCraftable.slice(0, 4).map((c) => {
              const outItem = itemById.get(c.itemId);
              const partA = itemById.get(c.components[0]);
              const partB = itemById.get(c.components[1]);
              const holder = c.targetChampions[0] ? champById.get(c.targetChampions[0]) : undefined;

              return (
                <div
                  key={c.itemId}
                  className={`flex items-center gap-1.5 px-1.5 py-1 rounded-[8px] border ${
                    c.priority === 'core'
                      ? 'border-[#f1be2f]/60 bg-[#f1be2f]/10'
                      : 'border-[#5db0ff]/55 bg-[#5db0ff]/10'
                  }`}
                >
                  <ItemBadge name={itemLabel(c.components[0])} iconUrl={partA?.iconUrl} size="small" />
                  <span className="text-[#8a9bb0] text-[10px]">+</span>
                  <ItemBadge name={itemLabel(c.components[1])} iconUrl={partB?.iconUrl} size="small" />
                  <span className="text-[#8a9bb0] text-[10px]">=</span>
                  <ItemBadge
                    name={c.itemName}
                    iconUrl={outItem?.iconUrl}
                    size="small"
                    tier={outItem?.tier ?? (c.priority === 'core' ? 'S' : 'A')}
                    className="ring-[#f1be2f]"
                  />
                  <div className="min-w-0 flex-1 text-[10.5px] truncate">
                    <span className="font-bold text-[#e6edf5]">{c.itemName}</span>
                    {c.targetChampions[0] && (
                      <span className="text-[#f1be2f]"> · {champLabel(c.targetChampions[0])}</span>
                    )}
                  </div>
                  {holder && (
                    <ChampionCard
                      name={loc(holder.name, lang)}
                      cost={holder.cost}
                      iconUrl={holder.iconUrl}
                      size="tiny"
                      className="!w-[20px] !h-[20px] !text-[8px]"
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* One Away */}
        {activeOneAway.length > 0 && (
          <div className="space-y-1">
            <div className="text-[9.5px] font-extrabold tracking-wider text-[#8a9bb0] uppercase">
              {t('THIẾU 1 MẢNH', lang)}
            </div>
            {activeOneAway.slice(0, 3).map((o) => {
              const haveIt = itemById.get(o.haveComponent);
              const missIt = itemById.get(o.missingComponent);
              return (
                <div
                  key={o.itemId}
                  className="flex items-center gap-1.5 text-[10.5px] text-[#8a9bb0]"
                >
                  <ItemBadge name={itemLabel(o.haveComponent)} iconUrl={haveIt?.iconUrl} size="tiny" />
                  <span>+</span>
                  <ItemBadge
                    name={itemLabel(o.missingComponent)}
                    iconUrl={missIt?.iconUrl}
                    size="tiny"
                    className="ring-1 ring-[#ef4056]"
                  />
                  <span className="truncate flex-1">
                    <strong className="text-[#e6edf5] font-semibold">{o.itemName}</strong>
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Carry Priority Builds */}
        {carries.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[9.5px] font-extrabold tracking-wider text-[#8a9bb0] uppercase">
              {t('ƯU TIÊN TRANG BỊ', lang)}
            </div>
            {carries.map((slot) => {
              const champ = champById.get(slot.championId);
              const cName = champLabel(slot.championId);
              const doneCount = slot.items.filter(
                (id) => equippedSet.has(id) || markedDone.has(`${slot.championId}:${id}`),
              ).length;

              return (
                <div
                  key={slot.championId}
                  className="grid grid-cols-[26px_minmax(0,1fr)] gap-2 pt-1.5 border-t border-[#2a3442]"
                >
                  <ChampionCard
                    name={cName}
                    cost={champ?.cost ?? 1}
                    iconUrl={champ?.iconUrl}
                    size="tiny"
                  />
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-1.5 mb-1">
                      <span className="font-bold text-[11px] text-[#e6edf5] truncate">{cName}</span>
                      <span className="text-[9.5px] text-[#8a9bb0] uppercase">{slot.role}</span>
                      <span
                        className={`ml-auto text-[10px] font-bold ${
                          doneCount >= slot.items.length ? 'text-[#3fb950]' : 'text-[#8a9bb0]'
                        }`}
                      >
                        {doneCount}/{slot.items.length}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-start gap-1.5">
                      {slot.items.map((itemId) => {
                        const it = itemById.get(itemId);
                        const parts = it?.composition ?? [];
                        const isDone =
                          equippedSet.has(itemId) || markedDone.has(`${slot.championId}:${itemId}`);
                        const isCraftable = Boolean(
                          activeCraftable.some((c) => c.itemId === itemId),
                        );

                        return (
                          <div
                            key={itemId}
                            onClick={() => toggleMarked(`${slot.championId}:${itemId}`)}
                            className="flex flex-col items-center gap-0.5 cursor-pointer"
                            title={`${itemLabel(itemId)} — bấm để ✓`}
                          >
                            <ItemBadge
                              name={itemLabel(itemId)}
                              iconUrl={it?.iconUrl}
                              size="tray"
                              tier={it?.tier ?? null}
                              done={isDone}
                              craftable={isCraftable && !isDone}
                            />
                            {parts.length === 2 && !isDone && (
                              <div className="flex gap-[1px]">
                                {parts.map((pid, pIdx) => {
                                  const pIt = itemById.get(pid);
                                  const haveCount = ownedComponents[pid] ?? 0;
                                  const owned = haveCount > 0;
                                  return (
                                    <ItemBadge
                                      key={`${pid}-${pIdx}`}
                                      name={itemLabel(pid)}
                                      iconUrl={pIt?.iconUrl}
                                      size="tiny"
                                      ownedPart={owned}
                                      dimmed={!owned}
                                      className="!w-[12px] !h-[12px] !text-[6px] !rounded-[2px]"
                                    />
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {slot.altItems.length > 0 && (
                        <>
                          <span className="h-[30px] flex items-center text-[#f1be2f] font-black text-[12px]">
                            &gt;
                          </span>
                          {slot.altItems.slice(0, 2).map((altId) => {
                            const it = itemById.get(altId);
                            return (
                              <ItemBadge
                                key={altId}
                                name={itemLabel(altId)}
                                iconUrl={it?.iconUrl}
                                size="small"
                                tier={it?.tier ?? null}
                                className="mt-1"
                              />
                            );
                          })}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Bench & Equipped footer */}
        <div className="pt-1.5 border-t border-[#2a3442] space-y-1">
          <div className="flex items-center flex-wrap gap-1">
            <span className="text-[9.5px] font-extrabold text-[#8a9bb0] mr-1">
              {t('KHAY', lang)} ({totalBenchParts})
            </span>
            {Object.entries(ownedComponents).map(([id, count]) => (
              <span key={id} className="inline-flex items-center gap-0.5">
                <ItemBadge name={itemLabel(id)} iconUrl={itemById.get(id)?.iconUrl} size="tiny" />
                {count > 1 && <span className="text-[9px] font-bold text-[#f1be2f]">×{count}</span>}
              </span>
            ))}
          </div>

          {(craft?.equippedItems.length ?? 0) > 0 && (
            <div className="flex items-center flex-wrap gap-1">
              <span className="text-[9.5px] font-extrabold text-[#8a9bb0] mr-1">
                {t('TRÊN TƯỚNG', lang)}
              </span>
              {craft!.equippedItems.slice(0, 8).map((id, idx) => (
                <ItemBadge
                  key={`${id}-${idx}`}
                  name={itemLabel(id)}
                  iconUrl={itemById.get(id)?.iconUrl}
                  size="tiny"
                />
              ))}
            </div>
          )}

          {(craft?.ignoredLootItems.length ?? 0) > 0 && (
            <div className="text-[9.5px] text-[#8a9bb0]">
              {t('Đã loại trừ đồ tạm Găng Đạo Tặc', lang)} ({craft!.ignoredLootItems.length})
            </div>
          )}
        </div>
      </div>

      <div className="px-2.5 py-1 border-t border-[#2a3442]/70 text-center text-[9.5px] text-[#55657a]">
        {t('Bấm vào món để ✓ đã ghép · Alt+W ẩn/hiện', lang)}
      </div>
    </OverlayShell>
  );
}
