import { create } from 'zustand';
import type { CatalogDataset } from '@core/catalog/static-catalog';
import { StaticCatalog } from '@core/catalog/static-catalog';
import type {
  AppConfig,
  CompTemplate,
  MatchTimelineAndReport,
} from '@core/schemas';
import { AppConfigSchema } from '@core/schemas';
import type {
  BridgeStatus,
  HotkeyEntry,
  HotkeyId,
  MatchHistoryEntry,
  MatchInsights,
  OverlayStyle,
  OverlayWindowId,
  RecorderStatus,
  SimulatorAction,
  SystemStatus,
} from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import type { FlexEvaluation } from '@strategy/flex-engine';
import type { SetMechanicsOptions } from '@strategy/set-mechanics-engine';
import type { SmeechUnlockInput, SmeechUnlockResult } from '@strategy/smeech-unlock-solver';
import type { TraitFlexBoardSuggestion, TraitFlexInput } from '@strategy/trait-flex-engine';

export type DesktopTabId =
  | 'comps'
  | 'flex'
  | 'library'
  | 'history'
  | 'settings';

export type LibrarySubTabId =
  | 'champions'
  | 'items'
  | 'augments'
  | 'traits'
  | 'mechanics';

export interface AppStoreState {
  initialized: boolean;
  activeTab: DesktopTabId;
  librarySubTab: LibrarySubTabId;
  config: AppConfig;
  hotkeys: HotkeyEntry[];
  systemStatus: SystemStatus | null;
  bridgeStatus: BridgeStatus | null;
  snapshot: LiveSnapshotPayload | null;
  catalogData: CatalogDataset | null;
  comps: CompTemplate[];
  history: MatchHistoryEntry[];
  insights: MatchInsights | null;
  insightsSize: 20 | 50 | 100;
  selectedMatchId: string | null;
  selectedReport: MatchTimelineAndReport | null;
  recorderStatus: RecorderStatus | null;
  aiReviewStreaming: Record<string, { text: string; done: boolean; error?: string }>;
  toast: { text: string; kind: 'info' | 'success' | 'error' } | null;
  syncingMeta: boolean;

  setActiveTab: (tab: DesktopTabId) => void;
  setLibrarySubTab: (sub: LibrarySubTabId) => void;
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
  clearToast: () => void;

  init: () => Promise<() => void>;
  refreshSystemStatus: () => Promise<void>;
  updateConfig: (patch: Partial<AppConfig>) => Promise<void>;
  setHotkey: (id: HotkeyId, key: string) => Promise<{ ok: boolean; error?: string }>;
  resetHotkeys: () => Promise<void>;
  setOverlayStyle: (patch: Partial<OverlayStyle>) => Promise<void>;
  setBorderless: () => Promise<void>;
  setLoginItem: (enabled: boolean) => Promise<void>;
  setDiscordRpc: (enabled: boolean) => Promise<void>;
  exportDiagnostics: () => Promise<{ path: string; summary: string } | null>;
  checkUpdate: () => Promise<{ available: boolean; currentVersion: string; latestVersion?: string } | null>;

  syncMeta: (force?: boolean) => Promise<void>;
  pinComp: (compId: string | null) => Promise<void>;
  saveCustomComp: (comp: CompTemplate) => Promise<void>;
  deleteCustomComp: (id: string) => Promise<void>;
  importTeamPlannerCode: (code: string) => Promise<{ ok: boolean; comp?: CompTemplate; error?: string }>;
  decodeTeamPlannerCode: (code: string) => Promise<{
    ok: boolean;
    championIds: string[];
    setTag?: string;
    unknownCodes: string[];
    error?: string;
  }>;
  exportTeamPlannerCode: (compId: string) => Promise<string | null>;
  evaluateFlex: (input: {
    items: string[];
    championIds: string[];
    emblems?: string[];
    augmentIds: string[];
    gold?: number;
    stage?: string;
  }) => Promise<FlexEvaluation[]>;
  solveSmeech: (input: SmeechUnlockInput) => Promise<SmeechUnlockResult | null>;
  solveTraitFlex: (input: TraitFlexInput) => Promise<TraitFlexBoardSuggestion[]>;
  setTacticalState: (patch: SetMechanicsOptions) => Promise<void>;
  pinCustomBoard: (input: {
    name: string;
    championIds: string[];
    targetLevel?: number;
    notes?: string;
  }) => Promise<void>;

  controlSimulator: (action: SimulatorAction) => Promise<void>;
  triggerSidecarScan: (target?: 'all' | 'augment_cards' | 'shop' | 'item_bench' | 'armory') => Promise<void>;
  toggleOverlay: (windowId: OverlayWindowId, visible?: boolean) => Promise<void>;
  resetRoi: () => Promise<void>;

  setInsightsSize: (size: 20 | 50 | 100) => Promise<void>;
  refreshHistory: () => Promise<void>;
  selectMatchReport: (matchId: string) => Promise<void>;
  startRecorder: () => Promise<void>;
  stopRecorder: () => Promise<void>;
  deleteRecording: (matchId: string) => Promise<void>;
  askMatchReview: (matchId: string, question?: string) => Promise<void>;
}

const DEFAULT_CONFIG = AppConfigSchema.parse({});

export const useAppStore = create<AppStoreState>((set, get) => ({
  initialized: false,
  activeTab: 'comps',
  librarySubTab: 'champions',
  config: DEFAULT_CONFIG,
  hotkeys: [],
  systemStatus: null,
  bridgeStatus: null,
  snapshot: null,
  catalogData: null,
  comps: [],
  history: [],
  insights: null,
  insightsSize: 20,
  selectedMatchId: null,
  selectedReport: null,
  recorderStatus: null,
  aiReviewStreaming: {},
  toast: null,
  syncingMeta: false,

  setActiveTab: (activeTab) => set({ activeTab }),
  setLibrarySubTab: (librarySubTab) => set({ librarySubTab, activeTab: 'library' }),

  showToast: (text, kind = 'info') => {
    set({ toast: { text, kind } });
    setTimeout(() => {
      const current = get().toast;
      if (current && current.text === text) {
        set({ toast: null });
      }
    }, 4500);
  },

  clearToast: () => set({ toast: null }),

  init: async () => {
    const api = window.tftcoatApi;
    if (!api) {
      const fallback = new StaticCatalog();
      set({
        initialized: true,
        catalogData: {
          champions: fallback.champions,
          traits: fallback.traits,
          items: fallback.items,
          augments: fallback.augments,
          comps: fallback.comps,
          earlyFormations: fallback.earlyFormations,
          setMechanics: fallback.setMechanics,
          patch: fallback.patch,
          syncedAt: fallback.syncedAt,
        },
        comps: fallback.comps,
      });
      return () => {};
    }

    const [cfg, hotkeys, sys, bridge, snap, catalog, comps, history, insights, recorder] =
      await Promise.all([
        api.getConfig(),
        api.listHotkeys(),
        api.getSystemStatus(),
        api.getBridgeStatus(),
        api.getLiveSnapshot(),
        api.getCatalog(),
        api.listComps(),
        api.listHistory(100),
        api.getHistoryInsights(get().insightsSize),
        api.getRecorderStatus(),
      ]);

    const firstMatchId = history[0]?.matchId ?? null;
    const firstReport = firstMatchId ? await api.getHistoryReport(firstMatchId) : null;

    set({
      initialized: true,
      config: cfg,
      hotkeys,
      systemStatus: sys,
      bridgeStatus: bridge,
      snapshot: snap,
      catalogData: catalog,
      comps,
      history,
      insights,
      recorderStatus: recorder,
      selectedMatchId: firstMatchId,
      selectedReport: firstReport,
    });

    const offs = [
      api.onLiveSnapshot((nextSnap) => {
        set((prev) => ({
          snapshot: nextSnap,
          catalogData: nextSnap.catalog ?? prev.catalogData,
          comps: nextSnap.catalog?.comps ?? prev.comps,
        }));
      }),
      api.onConfigChanged((nextCfg) => {
        set({ config: nextCfg });
      }),
      api.onBridgeStatus((nextBridge) => {
        set((prev) => ({
          bridgeStatus: nextBridge,
          systemStatus: prev.systemStatus ? { ...prev.systemStatus, bridge: nextBridge } : prev.systemStatus,
        }));
      }),
      api.onHotkeyNotice((notice) => {
        get().showToast(notice.text, notice.kind === 'error' ? 'error' : 'info');
      }),
      api.onHistoryUpdated(async ({ latestMatchId }) => {
        await get().refreshHistory();
        if (latestMatchId) {
          await get().selectMatchReport(latestMatchId);
        }
      }),
      api.onAiReviewDelta((ev) => {
        set((prev) => {
          const cur = prev.aiReviewStreaming[ev.matchId]?.text ?? '';
          return {
            aiReviewStreaming: {
              ...prev.aiReviewStreaming,
              [ev.matchId]: {
                text: cur + ev.delta,
                done: ev.done,
                error: ev.error,
              },
            },
          };
        });
      }),
    ];

    return () => {
      for (const off of offs) off();
    };
  },

  refreshSystemStatus: async () => {
    const api = window.tftcoatApi;
    if (!api) return;
    const [systemStatus, bridgeStatus, hotkeys] = await Promise.all([
      api.getSystemStatus(),
      api.getBridgeStatus(),
      api.listHotkeys(),
    ]);
    set({ systemStatus, bridgeStatus, hotkeys });
  },

  updateConfig: async (patch) => {
    const api = window.tftcoatApi;
    if (!api) return;
    const next = await api.updateConfig(patch);
    set({ config: next });
  },

  setHotkey: async (id, key) => {
    const api = window.tftcoatApi;
    if (!api) return { ok: false, error: 'Bridge unavailable' };
    const res = await api.setHotkey(id, key);
    set({ hotkeys: res.list });
    if (res.ok) {
      get().showToast(`Đã cập nhật phím tắt ${id}: ${key}`, 'success');
    } else if (res.error) {
      get().showToast(res.error, 'error');
    }
    return { ok: res.ok, error: res.error };
  },

  resetHotkeys: async () => {
    const api = window.tftcoatApi;
    if (!api) return;
    const list = await api.resetHotkeys();
    set({ hotkeys: list });
    get().showToast('Đã khôi phục phím tắt mặc định', 'success');
  },

  setOverlayStyle: async (patch) => {
    const api = window.tftcoatApi;
    if (!api) return;
    const style = await api.setOverlayStyle(patch);
    set((prev) => ({
      config: { ...prev.config, overlayStyle: style },
    }));
  },

  setBorderless: async () => {
    const api = window.tftcoatApi;
    if (!api) return;
    const res = await api.setBorderless();
    set((prev) => ({
      systemStatus: prev.systemStatus ? { ...prev.systemStatus, gameConfig: res.gameConfig } : prev.systemStatus,
    }));
    get().showToast(
      res.ok ? 'Đã chuyển game TFT sang chế độ Không viền (Borderless)' : res.error ?? 'Không thể đặt Borderless',
      res.ok ? 'success' : 'error',
    );
  },

  setLoginItem: async (enabled) => {
    const api = window.tftcoatApi;
    if (!api) return;
    const res = await api.setLoginItem(enabled);
    set((prev) => ({ config: { ...prev.config, launchAtLogin: res.enabled } }));
  },

  setDiscordRpc: async (enabled) => {
    const api = window.tftcoatApi;
    if (!api) return;
    const res = await api.setDiscordRpc(enabled);
    set((prev) => ({ config: { ...prev.config, discordRpcEnabled: res.enabled } }));
  },

  exportDiagnostics: async () => {
    const api = window.tftcoatApi;
    if (!api) return null;
    const res = await api.exportDiagnostics();
    get().showToast(`Đã xuất gói chẩn đoán: ${res.path}`, 'success');
    return res;
  },

  checkUpdate: async () => {
    const api = window.tftcoatApi;
    if (!api) return null;
    const res = await api.checkUpdate();
    get().showToast(
      res.available
        ? `Có bản mới ${res.latestVersion} (hiện tại ${res.currentVersion})`
        : `Bạn đang ở bản mới nhất (${res.currentVersion})`,
      'info',
    );
    return res;
  },

  syncMeta: async (force = true) => {
    const api = window.tftcoatApi;
    if (!api) return;
    set({ syncingMeta: true });
    try {
      const res = await api.syncMeta(force);
      const [catalog, comps] = await Promise.all([api.getCatalog(), api.listComps()]);
      set({ catalogData: catalog, comps });
      get().showToast(
        `Đã đồng bộ Meta (${res.source}, patch ${res.patch}, ${res.championsCount} tướng, ${res.compsCount} bài)`,
        'success',
      );
    } finally {
      set({ syncingMeta: false });
    }
  },

  pinComp: async (compId) => {
    const api = window.tftcoatApi;
    if (!api) return;
    const res = await api.pinComp(compId, 'main');
    const snap = await api.getLiveSnapshot();
    set({ snapshot: snap });
    get().showToast(
      res.comp ? `Đã ghim đội hình: ${res.comp.name}` : 'Đã bỏ ghim đội hình',
      'success',
    );
  },

  saveCustomComp: async (comp) => {
    const api = window.tftcoatApi;
    if (!api) return;
    const comps = await api.saveCustomComp(comp);
    const snap = await api.getLiveSnapshot();
    set({ comps, snapshot: snap });
    get().showToast(`Đã lưu đội hình tùy chỉnh: ${comp.name}`, 'success');
  },

  deleteCustomComp: async (id) => {
    const api = window.tftcoatApi;
    if (!api) return;
    const comps = await api.deleteCustomComp(id);
    const snap = await api.getLiveSnapshot();
    set({ comps, snapshot: snap });
    get().showToast('Đã xóa đội hình tùy chỉnh', 'info');
  },

  importTeamPlannerCode: async (code) => {
    const api = window.tftcoatApi;
    if (!api) return { ok: false, error: 'Bridge unavailable' };
    const res = await api.importTeamPlannerCode(code);
    if (res.ok) {
      const [comps, snap] = await Promise.all([api.listComps(), api.getLiveSnapshot()]);
      set({ comps, snapshot: snap });
      get().showToast(`Đã nhập đội hình: ${res.comp?.name ?? ''}`, 'success');
    } else {
      get().showToast(res.error ?? 'Mã Team Planner không hợp lệ', 'error');
    }
    return res;
  },

  decodeTeamPlannerCode: async (code) => {
    const api = window.tftcoatApi;
    if (!api) {
      return { ok: false, championIds: [], unknownCodes: [], error: 'Bridge unavailable' };
    }
    return api.decodeTeamPlannerCode(code);
  },

  exportTeamPlannerCode: async (compId) => {
    const api = window.tftcoatApi;
    if (!api) return null;
    const res = await api.exportTeamPlannerCode(compId);
    if (res.ok && res.code) {
      await api.writeClipboard(res.code);
      get().showToast('Đã sao chép mã Team Planner vào clipboard', 'success');
      return res.code;
    }
    get().showToast(res.error ?? 'Không thể xuất mã Team Planner', 'error');
    return null;
  },

  evaluateFlex: async (input) => {
    const api = window.tftcoatApi;
    if (!api) return [];
    return api.evaluateFlex(input);
  },

  solveSmeech: async (input) => {
    const api = window.tftcoatApi;
    if (!api) return null;
    return api.solveSmeech(input);
  },

  solveTraitFlex: async (input) => {
    const api = window.tftcoatApi;
    if (!api) return [];
    return api.solveTraitFlex(input);
  },

  setTacticalState: async (patch) => {
    const api = window.tftcoatApi;
    if (!api) return;
    await api.setTacticalState(patch);
    const snap = await api.getLiveSnapshot();
    set({ snapshot: snap });
  },

  pinCustomBoard: async (input) => {
    const api = window.tftcoatApi;
    if (!api) return;
    const res = await api.pinCustomBoard(input);
    const [comps, snap] = await Promise.all([api.listComps(), api.getLiveSnapshot()]);
    set({ comps, snapshot: snap });
    if (res.comp) {
      get().showToast(`Đã ghim đội hình: ${res.comp.name}`, 'success');
    }
  },

  controlSimulator: async (action) => {
    const api = window.tftcoatApi;
    if (!api) return;
    await api.controlSimulator(action);
    const [snap, bridge] = await Promise.all([api.getLiveSnapshot(), api.getBridgeStatus()]);
    set({ snapshot: snap, bridgeStatus: bridge });
  },

  triggerSidecarScan: async (target = 'all') => {
    const api = window.tftcoatApi;
    if (!api) return;
    const res = await api.triggerSidecarScan(target);
    get().showToast(
      res.ok ? `Đã gửi lệnh quét ROI (${target})` : 'Python Sidecar chưa kết nối',
      res.ok ? 'success' : 'error',
    );
  },

  toggleOverlay: async (windowId, visible) => {
    const api = window.tftcoatApi;
    if (!api) return;
    const res = await api.toggleOverlayWindow(windowId, visible);
    get().showToast(`${windowId}: ${res.visible ? 'Đang bật' : 'Đã ẩn'}`, 'info');
  },

  resetRoi: async () => {
    const api = window.tftcoatApi;
    if (!api) return;
    await api.calibrateRoi({ action: 'reset' });
    get().showToast('Đã khôi phục tọa độ ROI mặc định (1920x1080)', 'success');
  },

  setInsightsSize: async (size) => {
    set({ insightsSize: size });
    const api = window.tftcoatApi;
    if (!api) return;
    const insights = await api.getHistoryInsights(size);
    set({ insights });
  },

  refreshHistory: async () => {
    const api = window.tftcoatApi;
    if (!api) return;
    const [history, insights, recorderStatus] = await Promise.all([
      api.listHistory(100),
      api.getHistoryInsights(get().insightsSize),
      api.getRecorderStatus(),
    ]);
    set({ history, insights, recorderStatus });
  },

  selectMatchReport: async (matchId) => {
    set({ selectedMatchId: matchId });
    const api = window.tftcoatApi;
    if (!api) return;
    const report = await api.getHistoryReport(matchId);
    set({ selectedReport: report });
  },

  startRecorder: async () => {
    const api = window.tftcoatApi;
    if (!api) return;
    const recorderStatus = await api.startRecorder();
    set({ recorderStatus });
    get().showToast('Đã bắt đầu ghi hình trận đấu (MP4)', 'success');
  },

  stopRecorder: async () => {
    const api = window.tftcoatApi;
    if (!api) return;
    const recorderStatus = await api.stopRecorder();
    set({ recorderStatus });
    get().showToast('Đã dừng ghi hình trận đấu', 'info');
  },

  deleteRecording: async (matchId) => {
    const api = window.tftcoatApi;
    if (!api) return;
    await api.deleteRecording(matchId);
    const recorderStatus = await api.getRecorderStatus();
    set({ recorderStatus });
    await get().refreshHistory();
    get().showToast('Đã xóa video replay của trận', 'info');
  },

  askMatchReview: async (matchId, question) => {
    const api = window.tftcoatApi;
    if (!api) return;
    set((prev) => ({
      aiReviewStreaming: {
        ...prev.aiReviewStreaming,
        [matchId]: { text: '', done: false },
      },
    }));
    await api.askMatchReview(matchId, question);
  },
}));
