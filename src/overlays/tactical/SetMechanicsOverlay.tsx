import React, { useMemo, useState } from 'react';
import { ClipboardPaste, Copy, Gift, Lock, Pin, Search, Sparkles, Unlock, Zap } from 'lucide-react';
import type { Language } from '@core/i18n/i18n';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import type { SmeechSolveMode } from '@strategy/smeech-unlock-solver';
import { ChampionCard } from '@renderer/components/ui';
import { loc, t } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';

export function SetMechanicsOverlay({
  snapshot,
  style,
  lang = 'vi',
}: {
  snapshot: LiveSnapshotPayload | null;
  style: OverlayStyle;
  lang?: Language;
}) {
  const [tab, setTab] = useState<'unlock' | 'reward' | 'hyperpop' | 'collab'>('unlock');
  const [collabQuery, setCollabQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const sm = snapshot?.strategy?.setMechanics;
  const champions = snapshot?.catalog.champions ?? [];

  const unlockedLeft = (sm?.unlockProgress ?? []).filter((u) => !u.unlocked).length;
  const rewardTrackTiers = snapshot?.catalog.setMechanics.rewardTiers ?? [];
  const smeech = sm?.smeechUnlock;
  const collabRoster = sm?.collabRoster ?? [];
  const collabLevel = sm?.collabTargetLevel ?? 8;

  const filteredCollabPool = useMemo(() => {
    const q = collabQuery.trim().toLowerCase();
    return champions
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.vi.toLowerCase().includes(q) ||
          c.name.en.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q)
        );
      })
      .slice(0, 24);
  }, [champions, collabQuery]);

  const copyCode = async (key: string, code: string) => {
    await window.tftcoatApi?.writeClipboard(code);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  };

  const pasteCollabFromClipboard = async () => {
    const api = window.tftcoatApi;
    if (!api) return;
    const clip = await api.readClipboard();
    const res = await api.decodeTeamPlannerCode(clip.text ?? '');
    if (res.ok && res.championIds.length > 0) {
      await api.setTacticalState({ collabRoster: res.championIds.slice(0, 6) });
      setCopiedKey('clip-ok');
      setTimeout(() => setCopiedKey((cur) => (cur === 'clip-ok' ? null : cur)), 1800);
    }
  };

  const toggleCollabChamp = (id: string) => {
    const next = collabRoster.includes(id)
      ? collabRoster.filter((x) => x !== id)
      : collabRoster.length >= 6
        ? collabRoster
        : [...collabRoster, id];
    void window.tftcoatApi?.setTacticalState({ collabRoster: next });
  };

  const setSmeechMode = (mode: SmeechSolveMode) => {
    void window.tftcoatApi?.setTacticalState({ smeechMode: mode });
  };

  return (
    <OverlayShell style={style} transparentContainer className="flex flex-col gap-1.5 p-1 select-none">
      {/* Floating Circular Icon Strip (drag gap to move) */}
      <div className="overlay-drag-handle flex items-center gap-1.5">
        <button
          onClick={() => setTab('unlock')}
          title={t('Mở khoá tướng', lang)}
          className={`overlay-no-drag relative w-[34px] h-[34px] rounded-full grid place-items-center border-[1.5px] transition ${
            tab === 'unlock'
              ? 'bg-[#2a2313] border-[#f1be2f] text-[#f1be2f] shadow-[0_0_10px_rgba(241,190,47,0.65)]'
              : 'bg-[#090d13]/85 border-[#f1be2f]/70 text-[#f1be2f]'
          }`}
        >
          {unlockedLeft === 0 ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
          <span
            className={`absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full border border-[#0b1017] text-[9.5px] font-black leading-[14px] text-center text-white ${
              unlockedLeft === 0 ? 'bg-[#1fa463]' : 'bg-[#ef4056]'
            }`}
          >
            {unlockedLeft === 0 ? '✓' : unlockedLeft}
          </span>
        </button>

        <button
          onClick={() => setTab('reward')}
          title={t('Mốc thưởng', lang)}
          className={`overlay-no-drag relative w-[34px] h-[34px] rounded-full grid place-items-center border-[1.5px] transition ${
            tab === 'reward'
              ? 'bg-[#2a2313] border-[#f1be2f] text-[#f1be2f] shadow-[0_0_10px_rgba(241,190,47,0.65)]'
              : 'bg-[#090d13]/85 border-[#2a3442] text-[#f1be2f]'
          }`}
        >
          <Gift className="w-4 h-4" />
          {sm && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-[14px] px-1 rounded-full bg-[#b07cff] text-white text-[9px] font-extrabold leading-[14px] text-center">
              L{sm.rewardTrack.currentLevel}
            </span>
          )}
        </button>

        <button
          onClick={() => setTab('hyperpop')}
          title="Hyperpop"
          className={`overlay-no-drag relative w-[34px] h-[34px] rounded-full grid place-items-center border-[1.5px] transition ${
            tab === 'hyperpop'
              ? 'bg-[#2a1524] border-[#ff8ad0] text-[#ff8ad0]'
              : 'bg-[#090d13]/85 border-[#2a3442] text-[#ff8ad0]'
          }`}
        >
          <Zap className="w-4 h-4" />
          {sm && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-[14px] px-1 rounded-full bg-[#ec4899] text-white text-[9px] font-extrabold leading-[14px] text-center">
              {sm.hyperpop.level}
            </span>
          )}
        </button>

        <button
          onClick={() => setTab('collab')}
          title="Collab"
          className={`overlay-no-drag relative w-[34px] h-[34px] rounded-full grid place-items-center border-[1.5px] transition ${
            tab === 'collab'
              ? 'bg-[#1a1530] border-[#7c5cff] text-[#a78bfa]'
              : 'bg-[#090d13]/85 border-[#2a3442] text-[#a78bfa]'
          }`}
        >
          <Sparkles className="w-4 h-4" />
        </button>
      </div>

      {/* Expanded Popup Panel */}
      <div
        style={{ backgroundColor: `rgba(9, 13, 19, ${Math.min(0.96, style.bgAlpha + 0.24)})` }}
        className={`flex-1 min-h-0 overflow-y-auto overlay-scroll rounded-[9px] border p-2.5 text-xs ${
          tab === 'hyperpop'
            ? 'border-[#ff78c8]/70'
            : tab === 'collab'
              ? 'border-[#7c5cff]/70'
              : 'border-[#f1be2f]/70'
        }`}
      >
        {tab === 'unlock' && (
          <div className="space-y-2">
            {/* Live Smeech 9-trait Unlock Card */}
            {smeech && sm && (
              <div className="p-2 rounded-[8px] border border-[#a78bfa]/75 bg-[#181329]/90 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[12px] font-black text-[#c4b5fd]">
                      {t('Mở Smeech (9 Hệ)', lang)} · {smeech.currentActiveNonUnique}/{smeech.targetTraits}
                    </div>
                    <div className="text-[10px] text-[#a9b6c6]">
                      {t('Không tính tộc/hệ duy nhất', lang)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => void window.tftcoatApi?.toggleOverlayWindow('smeech-flex-panel', true)}
                      className="overlay-no-drag px-1.5 py-1 rounded-[6px] border border-[#7c5cff]/70 bg-[#1f1936] text-[9.5px] font-bold text-[#c4b5fd]"
                    >
                      {t('Mở bảng Smeech/Flex', lang)}
                    </button>
                    <button
                      onClick={() =>
                        void window.tftcoatApi?.setTacticalState({
                          smeechTargetActive: !sm.smeechTargetActive,
                        })
                      }
                      className={`overlay-no-drag px-2 py-1 rounded-[6px] border text-[10px] font-extrabold transition ${
                        sm.smeechTargetActive
                          ? 'bg-[#7c5cff] border-[#ddd6fe] text-white'
                          : 'bg-[#1f1936] border-[#7c5cff]/70 text-[#c4b5fd]'
                      }`}
                    >
                      {sm.smeechTargetActive ? t('Đang soi Shop', lang) : t('Soi Shop', lang)}
                    </button>
                  </div>
                </div>

                <div className="h-1.5 rounded-full bg-[#2a2245] overflow-hidden">
                  <div
                    style={{
                      width: `${Math.min(100, (smeech.currentActiveNonUnique / smeech.targetTraits) * 100)}%`,
                    }}
                    className={`h-full transition-all ${
                      smeech.currentActiveNonUnique >= smeech.targetTraits
                        ? 'bg-[#39d98a]'
                        : 'bg-[#a78bfa]'
                    }`}
                  />
                </div>

                {/* 3 Mode Pills */}
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['cheapest', t('Rẻ nhất', lang)],
                      ['min_swaps', t('Ít đổi', lang)],
                      ['combat_viable', t('Đánh được', lang)],
                    ] as Array<[SmeechSolveMode, string]>
                  ).map(([mKey, mLabel]) => (
                    <button
                      key={mKey}
                      onClick={() => setSmeechMode(mKey)}
                      className={`overlay-no-drag py-0.5 px-1 rounded border text-[9.5px] font-bold ${
                        sm.smeechMode === mKey
                          ? 'border-[#f1be2f] bg-[#2a2313] text-[#ffd54f]'
                          : 'border-[#2f284a] bg-[#120e21] text-[#9da8b9]'
                      }`}
                    >
                      {mLabel}
                    </button>
                  ))}
                </div>

                {/* One-away trait chips */}
                {smeech.oneAwayTraits.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {smeech.oneAwayTraits.slice(0, 5).map((tr) => (
                      <span
                        key={tr.traitId}
                        className="px-1.5 py-0.5 rounded bg-[#2a2313] border border-[#f1be2f]/60 text-[9.5px] font-bold text-[#ffd54f]"
                      >
                        {tr.nameVi} {tr.count}/{tr.minRequired}
                      </span>
                    ))}
                  </div>
                )}

                {/* Top 3 Smeech Solutions */}
                <div className="space-y-1.5">
                  {smeech.topSolutions.slice(0, 3).map((sol) => (
                    <div
                      key={sol.rank}
                      className="p-1.5 rounded-[7px] border border-[#2f284a] bg-[#0e0b1a] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px]">
                        <span className="font-extrabold text-[#f1be2f]">
                          #{sol.rank} · {sol.activeNonUniqueCount} {t('hệ', lang)} · +{sol.extraGoldNeeded}g · {sol.swapsNeeded} đổi
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => void copyCode(`sm-${sol.rank}`, sol.teamPlannerCode)}
                            className="overlay-no-drag p-1 rounded border border-[#323d4e] hover:border-[#f1be2f] text-[#cbd5e1]"
                            title="Copy Team Planner"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() =>
                              void window.tftcoatApi?.pinCustomBoard({
                                name: `Mở Smeech #${sol.rank} (${sol.activeNonUniqueCount} hệ)`,
                                championIds: sol.championIds,
                                targetLevel: sol.championIds.length,
                                notes: `Mode: ${sm.smeechMode} · +${sol.extraGoldNeeded}g`,
                              })
                            }
                            className="overlay-no-drag p-1 rounded border border-[#f1be2f]/70 bg-[#2a2313] text-[#ffd54f]"
                            title={t('Ghim', lang)}
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {sol.championIds.map((cid) => {
                          const ch = champions.find((c) => c.id === cid);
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
                        <div className="text-[9.5px] text-[#39d98a] font-bold">
                          {t('Đã sao chép mã Team Planner', lang)}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="text-[12px] font-extrabold text-[#f1be2f] pt-1">
              🔓 {t('Mở khoá tướng', lang)}
            </div>
            {(sm?.unlockProgress ?? []).map((u) => {
              const ch = champions.find((c) => c.id === u.championId);
              return (
                <div
                  key={u.championId}
                  className="flex items-center gap-2.5 py-2 border-t border-[#2a3442]/80 first:border-t-0"
                >
                  <ChampionCard
                    name={ch ? loc(ch.name, lang) : u.championName}
                    cost={ch?.cost ?? 1}
                    iconUrl={ch?.iconUrl}
                    size="panelCompact"
                    className={u.unlocked ? 'ring-2 ring-[#39d98a]' : ''}
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-[12px] font-extrabold truncate ${
                        u.unlocked ? 'text-[#7ff0b5]' : 'text-[#e6edf5]'
                      }`}
                    >
                      {ch ? loc(ch.name, lang) : u.championName}{' '}
                      {ch ? <span className="text-[10px] text-[#a9b6c6]">· {ch.cost}g</span> : null}
                    </div>
                    <div className="text-[11px] text-[#d5dee8] line-clamp-2">{u.ruleText}</div>
                  </div>
                  <div
                    className={`w-[72px] shrink-0 py-1 px-1.5 rounded-[8px] border text-center ${
                      u.unlocked
                        ? 'border-[#39d98a] bg-[#0f3324] text-[#7ff0b5]'
                        : 'border-[#f1be2f]/75 bg-[#2b2210] text-[#ffd45e]'
                    }`}
                  >
                    <div className="text-[14px] font-black leading-none">{u.unlocked ? '✓' : '…'}</div>
                    <div className="text-[9.5px] font-bold mt-0.5">
                      {u.unlocked ? t('Đã mở', lang) : t('Chưa mở', lang)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'reward' && sm && (
          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <span className="text-[12px] font-extrabold text-[#f1be2f]">{sm.rewardTrack.name}</span>
              <span className="text-[11px] text-[#cdb8ff] font-bold">
                {sm.rewardTrack.points}
                {sm.rewardTrack.nextThreshold !== null ? ` / ${sm.rewardTrack.nextThreshold}` : ' (Max)'}
              </span>
            </div>
            {rewardTrackTiers.map((tier) => {
              const isNow = tier.level === sm.rewardTrack.currentLevel;
              const isNext = tier.level === sm.rewardTrack.currentLevel + 1;
              return (
                <div
                  key={tier.level}
                  className={`flex items-stretch gap-2 p-1.5 rounded-[7px] border ${
                    isNow
                      ? 'border-[#f1be2f]/80 bg-[#2a2313]/80'
                      : isNext
                        ? 'border-[#9ad0ff]/50 bg-[#111821]'
                        : 'border-[#263140] bg-[#111821]/70'
                  }`}
                >
                  <div className="w-[54px] shrink-0 rounded-[6px] bg-[#161b24] flex flex-col items-center justify-center p-1 text-center">
                    <span className="text-[12px] font-extrabold text-[#ffda65]">Lv.{tier.level}</span>
                    <span className="text-[9px] text-[#8fa3b8]">{tier.threshold}đ</span>
                  </div>
                  <div className="min-w-0 flex-1 grid grid-cols-2 gap-1.5">
                    {tier.options.slice(0, 4).map((opt, idx) => (
                      <div
                        key={idx}
                        className="px-2 py-1 rounded-[6px] border border-[#263140] bg-[#0e141c] text-[10px]"
                      >
                        <div className="font-bold text-[#ffda65]">{opt.odds}</div>
                        <div className="text-[#cdd7e3] truncate">
                          {opt.rewards.map((r) => `${r.count}× ${r.name}`).join(' + ')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'hyperpop' && sm && (
          <div className="space-y-1.5">
            <div className="text-[12px] font-extrabold text-[#ff8ad0]">
              Hyperpop Level {sm.hyperpop.level} · {sm.hyperpop.points}đ
            </div>
            {(snapshot?.catalog.setMechanics.hyperpopThresholds ?? []).map((thr, idx) => {
              const lvl = idx + 1;
              const isNow = lvl === sm.hyperpop.level;
              return (
                <div
                  key={thr}
                  className={`flex items-center justify-between px-2.5 py-1.5 rounded-[7px] border text-[11px] ${
                    isNow
                      ? 'border-[#f1be2f]/80 bg-[#2a2313]/70 text-[#ffd45e] font-bold'
                      : 'border-[#263140] bg-[#111821] text-[#cdd7e3]'
                  }`}
                >
                  <span>Mốc {lvl}</span>
                  <span>{thr} năng lượng</span>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'collab' && sm && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11.5px] font-extrabold text-[#a78bfa]">
                Collab Flex ({collabRoster.length}/6)
              </div>
              <div className="flex gap-1 items-center">
                <button
                  onClick={() => void pasteCollabFromClipboard()}
                  title={t('Dán từ bảng tạm', lang)}
                  className="overlay-no-drag px-1.5 py-0.5 rounded border border-[#1f6b35] bg-[#14371f] text-[9.5px] font-bold text-[#3ddc72] flex items-center gap-0.5"
                >
                  <ClipboardPaste className="w-2.5 h-2.5" /> {t('Dán mã bảng tạm', lang)}
                </button>
                {([7, 8, 9] as const).map((lv) => (
                  <button
                    key={lv}
                    onClick={() => void window.tftcoatApi?.setTacticalState({ collabTargetLevel: lv })}
                    className={`overlay-no-drag px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${
                      collabLevel === lv
                        ? 'border-[#a78bfa] bg-[#2c2252] text-white'
                        : 'border-[#263140] bg-[#111821] text-[#9da8b9]'
                    }`}
                  >
                    Lv.{lv}
                  </button>
                ))}
              </div>
            </div>

            {/* Compact Collab Roster Picker */}
            <div className="relative">
              <Search className="w-3 h-3 text-[#738096] absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                value={collabQuery}
                onChange={(e) => setCollabQuery(e.target.value)}
                placeholder={t('Chọn nhóm Collab trận này...', lang)}
                className="overlay-no-drag w-full pl-6 pr-2 py-1 rounded-[6px] bg-[#111821] border border-[#263140] text-[10.5px] text-[#e6edf5] outline-none focus:border-[#a78bfa]"
              />
            </div>

            <div className="flex flex-wrap gap-1 max-h-[82px] overflow-y-auto overlay-scroll">
              {filteredCollabPool.map((c) => {
                const active = collabRoster.includes(c.id);
                return (
                  <button
                    key={c.id}
                    onClick={() => toggleCollabChamp(c.id)}
                    className={`overlay-no-drag flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] ${
                      active
                        ? 'border-[#a78bfa] bg-[#2c2252] text-white font-bold'
                        : 'border-[#263140] bg-[#111821] text-[#a9b6c6]'
                    }`}
                  >
                    <span>{loc(c.name, lang)}</span>
                  </button>
                );
              })}
            </div>

            {/* Top 3 Collab Suggestions */}
            <div className="space-y-1.5 pt-1 border-t border-[#263140]">
              {(sm.collabSuggestions ?? []).map((sug) => (
                <div
                  key={sug.rank}
                  className="p-1.5 rounded-[7px] border border-[#2a2f4d] bg-[#111424] space-y-1"
                >
                  <div className="flex items-center justify-between gap-1 text-[10px]">
                    <span className="font-extrabold text-[#c4b5fd]">
                      #{sug.rank} · {sug.activeNonUniqueCount} {t('hệ', lang)} · {sug.collabCount} Collab · {Math.round(sug.tankShare * 100)}% Tank
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => void copyCode(`cl-${sug.rank}`, sug.teamPlannerCode)}
                        className="overlay-no-drag p-1 rounded border border-[#323d4e] hover:border-[#a78bfa] text-[#cbd5e1]"
                        title="Copy Team Planner"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() =>
                          void window.tftcoatApi?.pinCustomBoard({
                            name: `Collab Flex Lv.${sug.targetLevel} #${sug.rank}`,
                            championIds: sug.championIds,
                            targetLevel: sug.targetLevel,
                            notes: `Collab: ${sug.collabCount} · ${sug.activeNonUniqueCount} hệ`,
                          })
                        }
                        className="overlay-no-drag p-1 rounded border border-[#a78bfa]/70 bg-[#2c2252] text-[#e9d5ff]"
                        title={t('Ghim', lang)}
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
                      const ch = champions.find((x) => x.id === cid);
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
                  {copiedKey === `cl-${sug.rank}` && (
                    <div className="text-[9.5px] text-[#39d98a] font-bold">
                      {t('Đã sao chép mã Team Planner', lang)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </OverlayShell>
  );
}
