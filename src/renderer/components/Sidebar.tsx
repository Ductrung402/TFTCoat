import React, { useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  Compass,
  History,
  Layers,
  Settings,
  Sparkles,
} from 'lucide-react';
import { TftCoatMark } from '@renderer/components/ui';
import { t } from '@renderer/i18n/ui-i18n';
import { type LibrarySubTabId, useAppStore } from '@renderer/store/app-store';

export const Sidebar: React.FC = () => {
  const activeTab = useAppStore((s) => s.activeTab);
  const librarySubTab = useAppStore((s) => s.librarySubTab);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const setLibrarySubTab = useAppStore((s) => s.setLibrarySubTab);
  const catalogData = useAppStore((s) => s.catalogData);
  const bridgeStatus = useAppStore((s) => s.bridgeStatus);
  const config = useAppStore((s) => s.config);

  const [libOpen, setLibOpen] = useState(true);
  const lang = config.language;

  const libraryChildren: Array<{ id: LibrarySubTabId; label: string }> = [
    { id: 'champions', label: t('Tướng', lang) },
    { id: 'items', label: t('Trang bị & Ma trận ghép', lang) },
    { id: 'augments', label: t('Lõi nâng cấp', lang) },
    { id: 'traits', label: t('Tộc / Hệ & Ấn', lang) },
    { id: 'mechanics', label: t('Cơ chế mùa & Balance', lang) },
  ];

  const isSim = bridgeStatus?.activeSource === 'simulator';

  return (
    <aside className="app-sidebar">
      <div className="flex items-center gap-2.5 px-2 pb-4 border-b border-[#202632]">
        <TftCoatMark size={34} />
        <div className="min-w-0">
          <div className="text-[1.05rem] font-black tracking-tight text-[#f7f9fc] leading-none">
            TFTCoat
          </div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#f1be2f] mt-1">
            No-Overwolf Assistant
          </div>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label="Primary Navigation">
        <button
          onClick={() => setActiveTab('comps')}
          className={`nav-item ${activeTab === 'comps' ? 'active' : ''}`}
        >
          <Layers className="w-[18px] h-[18px] shrink-0" />
          <span>{t('Đội hình', lang)}</span>
        </button>

        <button
          onClick={() => setActiveTab('flex')}
          className={`nav-item ${activeTab === 'flex' ? 'active' : ''}`}
        >
          <Sparkles className="w-[18px] h-[18px] shrink-0" />
          <span>{t('Gợi ý xoay bài (Flex)', lang)}</span>
        </button>

        <button
          onClick={() => setActiveTab('early')}
          className={`nav-item ${activeTab === 'early' ? 'active' : ''}`}
        >
          <Compass className="w-[18px] h-[18px] shrink-0" />
          <span>{t('Giàn trận đầu game', lang)}</span>
        </button>

        <div>
          <button
            onClick={() => {
              setLibOpen((v) => !v);
              setActiveTab('library');
            }}
            className={`nav-item ${activeTab === 'library' ? 'has-active' : ''}`}
          >
            <BookOpen className="w-[18px] h-[18px] shrink-0" />
            <span className="flex-1">{t('Thư viện & Tier List', lang)}</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform ${libOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {libOpen && (
            <div className="nav-children">
              {libraryChildren.map((child) => (
                <button
                  key={child.id}
                  onClick={() => setLibrarySubTab(child.id)}
                  className={`nav-child ${
                    activeTab === 'library' && librarySubTab === child.id ? 'active' : ''
                  }`}
                >
                  {child.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={() => setActiveTab('history')}
          className={`nav-item ${activeTab === 'history' ? 'active' : ''}`}
        >
          <History className="w-[18px] h-[18px] shrink-0" />
          <span>{t('Lịch sử & Replay', lang)}</span>
        </button>

        <button
          onClick={() => setActiveTab('settings')}
          className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
        >
          <Settings className="w-[18px] h-[18px] shrink-0" />
          <span>{t('Cài đặt', lang)}</span>
        </button>
      </nav>

      <div className="p-3 mb-2 rounded-[12px] border border-[#202632] bg-[#11161f] text-[11px] space-y-1">
        <div className="flex items-center justify-between text-[#e6edf5] font-bold">
          <span>Patch {catalogData?.patch ?? '19.1c'}</span>
          <span className="uppercase text-[#f1be2f]">{config.riotRegion}</span>
        </div>
        <div className="text-[#7f8b9d] truncate">
          {bridgeStatus?.sidecarConnected
            ? `Sidecar (${bridgeStatus.captureBackend}) · ${bridgeStatus.avgCaptureMs.toFixed(1)}ms`
            : isSim
              ? 'Replay Simulator Active'
              : 'Offline Seed & Cache Ready'}
        </div>
      </div>

      <div className="sidebar-footer">
        <span className={`live-dot ${isSim ? 'sim' : ''}`} />
        <span className="truncate">
          {bridgeStatus?.inMatch
            ? `In Match · ${bridgeStatus.activeSource}`
            : `Local · ${config.vision.captureBackend.toUpperCase()} CPU`}
        </span>
      </div>
    </aside>
  );
};
