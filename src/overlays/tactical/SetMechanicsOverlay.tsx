import React, { useState } from 'react';
import { Gift, Lock, Sparkles, Unlock, Zap } from 'lucide-react';
import type { Language } from '@core/i18n/i18n';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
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
  const sm = snapshot?.strategy?.setMechanics;
  const champions = snapshot?.catalog.champions ?? [];

  const unlockedLeft = (sm?.unlockProgress ?? []).filter((u) => !u.unlocked).length;
  const rewardTrackTiers = snapshot?.catalog.setMechanics.rewardTiers ?? [];

  return (
    <OverlayShell style={style} transparentContainer className="flex flex-col gap-1.5 p-1 select-none">
      {/* Floating Circular Icon Strip */}
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => setTab('unlock')}
          title={t('Mở khoá tướng', lang)}
          className={`relative w-[34px] h-[34px] rounded-full grid place-items-center border-[1.5px] transition ${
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
          className={`relative w-[34px] h-[34px] rounded-full grid place-items-center border-[1.5px] transition ${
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
          className={`relative w-[34px] h-[34px] rounded-full grid place-items-center border-[1.5px] transition ${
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
          className={`relative w-[34px] h-[34px] rounded-full grid place-items-center border-[1.5px] transition ${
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
          <div className="space-y-1.5">
            <div className="text-[12.5px] font-extrabold text-[#f1be2f] mb-1">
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
            <div className="text-[11.5px] font-extrabold text-[#a78bfa]">
              Collab Suggested Board (Lv.{snapshot?.liveState?.player.level ?? 6})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {sm.collabBoard.map((c) => {
                const ch = champions.find((x) => x.id === c.championId);
                return (
                  <div
                    key={c.championId}
                    className="flex items-center gap-1.5 px-2 py-1 rounded-[7px] bg-[#111821] border border-[#263140]"
                  >
                    <ChampionCard
                      name={ch ? loc(ch.name, lang) : c.name}
                      cost={c.cost}
                      iconUrl={ch?.iconUrl}
                      size="tiny"
                    />
                    <span className="text-[11px] font-semibold">
                      {ch ? loc(ch.name, lang) : c.name}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </OverlayShell>
  );
}
