import React from 'react';
import type { Language } from '@core/i18n/i18n';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import { t } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';

export function StreakAlertOverlay({
  snapshot,
  style,
  lang = 'vi',
}: {
  snapshot: LiveSnapshotPayload | null;
  style: OverlayStyle;
  lang?: Language;
}) {
  const streak = snapshot?.strategy?.streak;
  if (!streak?.active) return null;

  const stage = snapshot?.liveState?.stage ?? '2-6';

  return (
    <OverlayShell style={style} transparentContainer className="grid place-items-center p-1 pointer-events-none">
      <div
        style={{
          backgroundColor: 'rgba(12, 9, 4, 0.90)',
          boxShadow:
            '0 0 0 2px #ff9f1a, 0 0 18px rgba(255, 159, 26, 0.45), 0 4px 16px rgba(0, 0, 0, 0.6)',
        }}
        className="flex items-center gap-2.5 max-w-full px-4 py-1.5 rounded-full text-[#fff3df]"
      >
        <svg viewBox="0 0 24 24" className="w-6 h-6 shrink-0" aria-hidden="true">
          <path d="M12 2.8 22.4 20.6a1 1 0 0 1-.87 1.5H2.47a1 1 0 0 1-.87-1.5Z" fill="#ff9f1a" />
          <path d="M12 9v5.6" stroke="#1a1206" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="12" cy="18" r="1.4" fill="#1a1206" />
        </svg>
        <div className="min-w-0 leading-tight">
          <div className="text-[11.5px] font-extrabold text-[#ffb547] truncate">
            {streak.kind === 'loss-2-6'
              ? t('Cảnh báo chuỗi thua', lang)
              : streak.kind === 'win-streak'
                ? t('Giữ chuỗi thắng', lang)
                : t('Chuỗi thua', lang)}{' '}
            · <span className="text-[#c9b89c] font-semibold">Stage {stage}</span>
          </div>
          <div className="text-[11px] font-semibold truncate">{streak.message}</div>
        </div>
      </div>
    </OverlayShell>
  );
}
