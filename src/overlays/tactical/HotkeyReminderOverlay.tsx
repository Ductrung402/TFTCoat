import React, { useEffect, useState } from 'react';
import type { Language } from '@core/i18n/i18n';
import type { AppConfig } from '@core/schemas';
import type { OverlayStyle } from '@shared/ipc/contract';
import { TftCoatMark } from '@renderer/components/ui';
import { t } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';
import type { HotkeyNotice } from '../useOverlayState';

export function HotkeyReminderOverlay({
  config,
  notice,
  style,
  lang = 'vi',
}: {
  config: AppConfig | null;
  notice: HotkeyNotice | null;
  style: OverlayStyle;
  lang?: Language;
}) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), 8500);
    return () => clearTimeout(timer);
  }, [notice?.text]);

  if (!visible) return null;
  const hk = config?.hotkeys;

  const keyList = [
    { key: hk?.panel ?? 'Alt+Q', label: 'Panel' },
    { key: hk?.tray ?? 'Alt+W', label: t('Khay đồ', lang) },
    { key: hk?.chat ?? 'Alt+A', label: 'AI Chat' },
    { key: hk?.icons ?? 'Alt+E', label: t('Cơ chế mùa', lang) },
    { key: hk?.main ?? 'Alt+C', label: t('Mở app', lang) },
  ];

  return (
    <OverlayShell style={style} transparentContainer className="grid place-items-center p-1 pointer-events-none">
      <div
        style={{
          backgroundColor: 'rgba(9, 13, 19, 0.88)',
          boxShadow: '0 0 0 1.5px rgba(241, 190, 47, 0.75), 0 4px 16px rgba(0, 0, 0, 0.6)',
        }}
        className="flex items-center gap-3 max-w-full px-3.5 py-1.5 rounded-full text-[#e6edf5]"
      >
        <div className="flex items-center gap-1.5 shrink-0">
          <TftCoatMark size={18} />
          <span className="text-[#f1be2f] font-extrabold text-[11.5px] whitespace-nowrap">
            TFTCoat
          </span>
        </div>

        {notice ? (
          <span className="text-[11px] font-bold text-[#3fb950] truncate">{notice.text}</span>
        ) : (
          <div className="flex items-center gap-2.5 flex-wrap overflow-hidden">
            {keyList.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap">
                <kbd className="ov-kbd">{item.key}</kbd>
                <span>{item.label}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </OverlayShell>
  );
}
