import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { Sidebar } from '@renderer/components/Sidebar';
import { SimulatorBar } from '@renderer/components/SimulatorBar';
import { Topbar } from '@renderer/components/Topbar';
import { CompsPage } from '@renderer/pages/CompsPage';
import { EarlyGuidePage } from '@renderer/pages/EarlyGuidePage';
import { FlexBuilderPage } from '@renderer/pages/FlexBuilderPage';
import { HistoryReviewPage } from '@renderer/pages/HistoryReviewPage';
import { MetaLibraryPage } from '@renderer/pages/MetaLibraryPage';
import { SettingsPage } from '@renderer/pages/SettingsPage';
import { useAppStore } from '@renderer/store/app-store';

export const App: React.FC = () => {
  const initialized = useAppStore((s) => s.initialized);
  const activeTab = useAppStore((s) => s.activeTab);
  const init = useAppStore((s) => s.init);
  const toast = useAppStore((s) => s.toast);
  const clearToast = useAppStore((s) => s.clearToast);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void init().then((off) => {
      cleanup = off;
    });
    return () => {
      cleanup?.();
    };
  }, [init]);

  return (
    <div className="app-shell">
      <Sidebar />

      <div className="app-main">
        <Topbar />
        <SimulatorBar />

        {toast && (
          <div
            className={`mx-7 mt-3 px-4 py-2 rounded-[10px] border text-xs font-semibold flex items-center justify-between ${
              toast.kind === 'error'
                ? 'bg-[#2a1218] border-[#ef4056]/60 text-[#ffb4be]'
                : toast.kind === 'success'
                  ? 'bg-[#0f291c] border-[#3fb950]/60 text-[#86efac]'
                  : 'bg-[#221c0e] border-[#f1be2f]/60 text-[#ffd54f]'
            }`}
          >
            <span>{toast.text}</span>
            <button onClick={clearToast} className="opacity-70 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 px-7 py-5 max-w-[1460px] w-full">
          {!initialized ? (
            <div className="p-12 text-center text-sm text-[#8a9bb0]">
              Đang nạp dữ liệu Meta & kết nối Game Bridge...
            </div>
          ) : (
            <>
              {activeTab === 'comps' && <CompsPage />}
              {activeTab === 'flex' && <FlexBuilderPage />}
              {activeTab === 'early' && <EarlyGuidePage />}
              {activeTab === 'library' && <MetaLibraryPage />}
              {activeTab === 'history' && <HistoryReviewPage />}
              {activeTab === 'settings' && <SettingsPage />}
            </>
          )}
        </main>
      </div>
    </div>
  );
};
