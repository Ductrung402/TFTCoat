import type { CatalogDataset } from '@core/catalog/static-catalog';
import type { MetaSyncResult } from '@core/meta/types';
import type {
  AppConfig,
  CompTemplate,
  LiveMatchState,
  MatchTimelineAndReport,
  NormalizedRect,
  RoiProfile,
} from '@core/schemas';
import type { FlexEvaluation } from '@strategy/flex-engine';
import type { SetMechanicsOptions } from '@strategy/set-mechanics-engine';
import type { SmeechUnlockInput, SmeechUnlockResult } from '@strategy/smeech-unlock-solver';
import type { StrategyOutput } from '@strategy/strategy-facade';
import type { TraitFlexBoardSuggestion, TraitFlexInput } from '@strategy/trait-flex-engine';
import type {
  AiChatMessage,
  BridgeStatus,
  HotkeyEntry,
  HotkeyId,
  MatchHistoryEntry,
  MatchInsights,
  OverlayStyle,
  OverlayWindowId,
  RecorderStatus,
  SimulatorAction,
  SimulatorStatus,
  SystemStatus,
} from './contract';

export interface LiveSnapshotPayload {
  liveState: LiveMatchState | null;
  strategy: StrategyOutput | null;
  pinnedComp: CompTemplate | null;
  catalog: CatalogDataset;
  simulator: SimulatorStatus;
}

export interface TftCoatBridgeApi {
  getConfig(): Promise<AppConfig>;
  updateConfig(patch: Partial<AppConfig>): Promise<AppConfig>;
  listHotkeys(): Promise<HotkeyEntry[]>;
  setHotkey(id: HotkeyId, key: string): Promise<{ ok: boolean; error?: string; list: HotkeyEntry[] }>;
  resetHotkeys(): Promise<HotkeyEntry[]>;
  setOverlayStyle(patch: Partial<OverlayStyle>): Promise<OverlayStyle>;
  getSystemStatus(): Promise<SystemStatus>;
  setBorderless(): Promise<{ ok: boolean; error?: string; gameConfig: SystemStatus['gameConfig'] }>;
  setLoginItem(enabled: boolean): Promise<{ enabled: boolean }>;
  setDiscordRpc(enabled: boolean): Promise<{ enabled: boolean }>;
  exportDiagnostics(): Promise<{ path: string; summary: string }>;
  checkUpdate(): Promise<{ available: boolean; currentVersion: string; latestVersion?: string }>;

  getCatalog(): Promise<CatalogDataset>;
  syncMeta(force?: boolean): Promise<MetaSyncResult>;
  listComps(): Promise<CompTemplate[]>;
  saveCustomComp(comp: CompTemplate): Promise<CompTemplate[]>;
  deleteCustomComp(id: string): Promise<CompTemplate[]>;
  importTeamPlannerCode(code: string): Promise<{ ok: boolean; comp?: CompTemplate; error?: string }>;
  decodeTeamPlannerCode(code: string): Promise<{
    ok: boolean;
    championIds: string[];
    setTag?: string;
    unknownCodes: string[];
    error?: string;
  }>;
  exportTeamPlannerCode(compId: string): Promise<{ ok: boolean; code?: string; error?: string }>;
  evaluateFlex(input: {
    items: string[];
    championIds: string[];
    emblems?: string[];
    augmentIds: string[];
    gold?: number;
    stage?: string;
  }): Promise<FlexEvaluation[]>;
  solveSmeech(input: SmeechUnlockInput): Promise<SmeechUnlockResult>;
  solveTraitFlex(input: TraitFlexInput): Promise<TraitFlexBoardSuggestion[]>;
  setTacticalState(patch: SetMechanicsOptions): Promise<SetMechanicsOptions>;
  pinCustomBoard(input: {
    name: string;
    championIds: string[];
    targetLevel?: number;
    notes?: string;
  }): Promise<{ comp: CompTemplate | null }>;

  getBridgeStatus(): Promise<BridgeStatus>;
  getLiveSnapshot(): Promise<LiveSnapshotPayload>;
  controlSimulator(action: SimulatorAction): Promise<SimulatorStatus>;
  triggerSidecarScan(target?: 'all' | 'augment_cards' | 'shop' | 'item_bench' | 'armory'): Promise<{ ok: boolean }>;
  overrideOwnedUnit(req: { championId?: string; delta?: number; resetAll?: boolean }): Promise<{ ok: boolean }>;
  calibrateRoi(req: {
    roiKey?: 'stageText' | 'playerGold' | 'playerLevel' | 'playerStreak' | 'shopRerollBtn' | 'boardScanArea' | 'armoryScanArea' | 'setMechanicCounter';
    action: 'reset' | 'update';
    rect?: NormalizedRect;
  }): Promise<RoiProfile>;
  readClipboard(): Promise<{ text: string }>;
  writeClipboard(text: string): Promise<{ ok: boolean }>;

  pinComp(compId: string | null, source?: 'main' | 'panel' | 'flex' | 'system'): Promise<{ comp: CompTemplate | null }>;
  quickEditComp(comp: CompTemplate): Promise<{ comp: CompTemplate }>;
  toggleOverlayWindow(windowId: OverlayWindowId, visible?: boolean): Promise<{ visible: boolean }>;
  setOverlayPosition(key: string, x: number, y: number): Promise<{ ok: boolean }>;
  acceptFlexPivot(compId: string): Promise<{ comp: CompTemplate | null }>;
  askAiChat(prompt: string): Promise<{ ok: boolean; messageId: string }>;
  getAiChatHistory(): Promise<AiChatMessage[]>;
  clearAiChat(): Promise<{ ok: boolean }>;

  listHistory(limit?: number): Promise<MatchHistoryEntry[]>;
  getHistoryInsights(size: 20 | 50 | 100): Promise<MatchInsights>;
  getHistoryReport(matchId: string): Promise<MatchTimelineAndReport | null>;
  getRecorderStatus(): Promise<RecorderStatus>;
  startRecorder(): Promise<RecorderStatus>;
  stopRecorder(): Promise<RecorderStatus>;
  deleteRecording(matchId: string): Promise<{ ok: boolean }>;
  askMatchReview(matchId: string, question?: string): Promise<{ ok: boolean; reviewId: string }>;

  onLiveSnapshot(cb: (payload: LiveSnapshotPayload) => void): () => void;
  onConfigChanged(cb: (cfg: AppConfig) => void): () => void;
  onOverlayStyle(cb: (style: OverlayStyle) => void): () => void;
  onHotkeyNotice(cb: (payload: { text: string; kind: string }) => void): () => void;
  onAiChatDelta(cb: (payload: { messageId: string; delta: string; done: boolean; error?: string }) => void): () => void;
  onAiReviewDelta(cb: (payload: { reviewId: string; matchId: string; delta: string; done: boolean; error?: string }) => void): () => void;
  onHistoryUpdated(cb: (payload: { latestMatchId?: string }) => void): () => void;
  onBridgeStatus(cb: (status: BridgeStatus) => void): () => void;
}

declare global {
  interface Window {
    tftcoatApi?: TftCoatBridgeApi;
  }
}
