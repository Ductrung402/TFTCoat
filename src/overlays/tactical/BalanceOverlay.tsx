import React from 'react';
import type { Language } from '@core/i18n/i18n';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import { t } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';

export function BalanceOverlay({
  snapshot,
  style,
  lang = 'vi',
}: {
  snapshot: LiveSnapshotPayload | null;
  style: OverlayStyle;
  lang?: Language;
}) {
  const bal = snapshot?.strategy?.balance;
  const tankPct = Math.round((bal?.tankShare ?? 0.5) * 100);
  const offPct = 100 - tankPct;
  const targetPct = 50;
  const tolerance = 15;
  const offTarget = bal?.status === 'low-tank' || bal?.status === 'low-damage';

  return (
    <OverlayShell style={style} transparentContainer className="overlay-drag-handle flex flex-col justify-end px-1 pb-0.5 select-none">
      <div className="w-full">
        <div
          className="relative flex h-[20px] rounded-full overflow-hidden bg-[#0b1017]"
          style={{
            boxShadow: offTarget
              ? '0 0 0 2px rgba(245, 197, 24, 0.95), 0 2px 8px rgba(0, 0, 0, 0.55)'
              : '0 0 0 1.5px rgba(0, 0, 0, 0.65), 0 2px 8px rgba(0, 0, 0, 0.45)',
          }}
        >
          <span
            className="flex items-center justify-start px-2 text-white text-[10px] font-black whitespace-nowrap transition-all duration-300"
            style={{
              width: `${tankPct}%`,
              background: 'linear-gradient(180deg, #5db0ff, #2d79c7)',
              textShadow: '0 1px 2px rgba(0,0,0,0.8)',
            }}
          >
            {tankPct >= 28 ? `${t('Tank', lang)} ` : ''}
            {tankPct}%
          </span>

          <span
            className="flex items-center justify-end px-2 text-white text-[10px] font-black whitespace-nowrap transition-all duration-300"
            style={{
              width: `${offPct}%`,
              background: 'linear-gradient(180deg, #ff5a70, #c4283d)',
              textShadow: '0 1px 2px rgba(0,0,0,0.8)',
            }}
          >
            {offPct >= 28 ? `${t('Dame', lang)} ` : ''}
            {offPct}%
          </span>

          <i
            className="absolute top-0 bottom-0 w-[3px] -ml-[1.5px] bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.65),0_0_6px_rgba(255,255,255,0.6)]"
            style={{ left: `${targetPct}%` }}
          />
        </div>

        <div className="relative h-[16px] mt-0.5">
          <i
            className="absolute top-[1px] h-[4px] rounded-full bg-[#4ade80]/75 shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"
            style={{ left: `${targetPct - tolerance}%`, width: `${tolerance * 2}%` }}
          />
          <span
            className="absolute top-0 -translate-x-1/2 flex flex-col items-center text-white text-[9px] font-black leading-none whitespace-nowrap"
            style={{
              left: `${targetPct}%`,
              textShadow: '0 0 3px #000, 0 1px 2px #000',
            }}
          >
            <span className="text-[7px] leading-[0.8]">▲</span>
            <span>
              {bal?.status === 'balanced'
                ? `${targetPct}%`
                : bal?.message ?? `${targetPct}% ± ${tolerance}%`}
            </span>
          </span>
        </div>
      </div>
    </OverlayShell>
  );
}
