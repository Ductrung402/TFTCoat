import React from 'react';
import type { Language } from '@core/i18n/i18n';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import { ChampionCard, TierBadge } from '@renderer/components/ui';
import { loc } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';

export function ArmoryOverlay({
  snapshot,
  style,
  lang = 'vi',
}: {
  snapshot: LiveSnapshotPayload | null;
  style: OverlayStyle;
  lang?: Language;
}) {
  const ranks = snapshot?.strategy?.armoryRanks ?? [];
  const champions = snapshot?.catalog.champions ?? [];

  return (
    <OverlayShell
      style={style}
      transparentContainer
      className="grid grid-cols-4 gap-3 p-2 items-center pointer-events-none"
    >
      {ranks.slice(0, 8).map((choice) => (
        <div
          key={choice.itemId}
          style={{
            backgroundColor: `rgba(8, 12, 18, ${Math.min(0.95, 0.75 * style.bgAlpha + 0.15)})`,
          }}
          className="relative flex flex-col items-center gap-1.5 px-2.5 pt-3 pb-2 rounded-[10px] border border-[#2a3442] shadow-[0_4px_14px_rgba(0,0,0,0.6)]"
        >
          <TierBadge
            tier={choice.grade}
            variant="overlay"
            className="w-[28px] h-[28px] !rounded-full text-[13px] shadow-[0_0_0_2px_rgba(6,9,14,0.85)]"
          />

          <div className="text-[11.5px] font-bold text-[#eef3f9] text-center truncate w-full">
            {choice.itemName}
          </div>

          {choice.holderChampions.length > 0 && (
            <div className="flex items-center justify-center gap-1 px-1.5 py-0.5 rounded-full bg-[#080c12]/80">
              {choice.holderChampions.slice(0, 3).map((cid) => {
                const champ = champions.find((c) => c.id === cid);
                const label = champ
                  ? loc(champ.name, lang)
                  : cid.replace(/^TFT_Unit_|^DA_(?:19_)?/i, '');
                return (
                  <ChampionCard
                    key={cid}
                    name={label}
                    cost={champ?.cost ?? 1}
                    iconUrl={champ?.iconUrl}
                    size="tiny"
                    shape="circle"
                  />
                );
              })}
            </div>
          )}

          {choice.reasons[0] && (
            <div className="text-[9.5px] text-[#ffda65] font-semibold truncate max-w-full">
              {choice.reasons[0]}
            </div>
          )}
        </div>
      ))}
    </OverlayShell>
  );
}
