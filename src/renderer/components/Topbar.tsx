import React from 'react';
import { Layers, RefreshCw } from 'lucide-react';
import { t } from '@renderer/i18n/ui-i18n';
import { useAppStore } from '@renderer/store/app-store';

export const Topbar: React.FC = () => {
  const activeTab = useAppStore((s) => s.activeTab);
  const snapshot = useAppStore((s) => s.snapshot);
  const config = useAppStore((s) => s.config);
  const syncingMeta = useAppStore((s) => s.syncingMeta);
  const syncMeta = useAppStore((s) => s.syncMeta);
  const toggleOverlay = useAppStore((s) => s.toggleOverlay);

  const lang = config.language;

  const titles: Record<typeof activeTab, { kicker: string; title: string }> = {
    comps: { kicker: 'META COMPOSITIONS', title: t('Đội hình Meta', lang) },
    flex: { kicker: 'ADAPTIVE STRATEGY', title: t('Gợi ý xoay bài (Flex)', lang) },
    early: { kicker: 'STAGE 2–3 HOLDERS', title: t('Giàn trận đầu game', lang) },
    library: { kicker: 'TIER LIST & DATABASE', title: t('Thư viện & Tier List', lang) },
    history: { kicker: 'MATCH ANALYTICS S–D', title: t('Lịch sử & Replay', lang) },
    settings: { kicker: 'ENGINE & OVERLAYS', title: t('Cài đặt', lang) },
  };

  const meta = titles[activeTab];

  return (
    <header className="topbar border-b border-[#202632]">
      <div className="min-w-0">
        <div className="page-kicker">{meta.kicker}</div>
        <h1>{meta.title}</h1>
        <p className="text-[12px] text-[#8a9bb0] mt-1 truncate">
          {snapshot?.pinnedComp
            ? `${t('Đang ghim', lang)}: ${snapshot.pinnedComp.name}`
            : t('Chưa ghim đội hình', lang)}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          disabled={syncingMeta}
          onClick={() => void syncMeta(true)}
          className="h-[38px] px-3.5 rounded-[10px] border border-[#2a3442] bg-[#151a23] hover:border-[#f1be2f] text-[#e6edf5] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#f1be2f] ${syncingMeta ? 'animate-spin' : ''}`} />
          {t('Đồng bộ Meta', lang)}
        </button>

        <button
          onClick={() => void toggleOverlay('pinned-panel')}
          className="h-[38px] px-4 rounded-[10px] bg-[#f1be2f] hover:bg-[#ffd451] text-[#11151c] text-xs font-extrabold flex items-center gap-1.5 transition"
        >
          <Layers className="w-3.5 h-3.5" />
          {t('Mở Pinned Panel', lang)} ({config.hotkeys.panel})
        </button>
      </div>
    </header>
  );
};
