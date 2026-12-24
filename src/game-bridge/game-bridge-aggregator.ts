import { join } from 'path';
import type { AppConfig, LiveMatchState, RoiProfile } from '@core/schemas';
import { DEFAULT_ROI_PROFILE } from '@core/schemas';
import type { BridgeStatus } from '@shared/ipc/contract';
import type { CaptureZone } from '@shared/ws/sidecar-protocol';
import { scanRunningGameProcesses } from './process-monitor';
import { ReplaySimulatorProvider } from './replay-simulator-provider';
import { SidecarProcessManager } from './sidecar-process-manager';
import { SidecarWsClient } from './sidecar-ws-client';
import type { BridgeSourceKind, StateUpdateListener } from './types';

export interface GameBridgeOptions {
  userDataDir: string;
  config: AppConfig;
  spawnSidecar?: boolean;
  onCapturePrepare?: (zone: CaptureZone, requestId: string) => void;
  onCaptureDone?: (zone: CaptureZone, requestId: string, durationMs: number) => void;
}

export class GameBridgeAggregator {
  readonly simulator = new ReplaySimulatorProvider();
  readonly sidecarProc = new SidecarProcessManager();
  readonly sidecarWs: SidecarWsClient;

  private processTimer: ReturnType<typeof setInterval> | null = null;
  private roiProfile: RoiProfile = structuredClone(DEFAULT_ROI_PROFILE);
  private activeSource: BridgeSourceKind = 'none';
  private status: BridgeStatus = {
    activeSource: 'none',
    sidecarConnected: false,
    captureBackend: 'none',
    gameDetected: false,
    inMatch: false,
    onnxAugmentReady: false,
    onnxShopReady: false,
    ocrReady: false,
    ocrLanguages: [],
    avgCaptureMs: 0,
    lastScanMs: 0,
    sidecarPid: null,
  };
  private currentState: LiveMatchState | null = null;
  private readonly stateListeners = new Set<StateUpdateListener>();
  private readonly statusListeners = new Set<(status: BridgeStatus) => void>();

  constructor(private readonly opts: GameBridgeOptions) {
    this.sidecarWs = new SidecarWsClient({
      onHello: (patch) => {
        this.patchStatus(patch);
        this.pushSidecarConfig(this.opts.config);
      },
      onHealth: (patch) => this.patchStatus(patch),
      onCapturePrepare: (zone, reqId) => this.opts.onCapturePrepare?.(zone, reqId),
      onCaptureDone: (zone, reqId, ms) => this.opts.onCaptureDone?.(zone, reqId, ms),
      onState: (state) => {
        if (this.simulator.getSimulatorStatus().running) return;
        this.activeSource = 'sidecar';
        this.currentState = state;
        this.patchStatus({ activeSource: 'sidecar', inMatch: state.inMatch });
        this.emitState(state, 'sidecar');
      },
      onDisconnect: () => {
        this.patchStatus({ sidecarConnected: false, captureBackend: 'none' });
      },
    });

    this.simulator.onStateChange((state) => {
      this.activeSource = 'simulator';
      this.currentState = state;
      this.patchStatus({
        activeSource: 'simulator',
        captureBackend: 'simulator',
        inMatch: state.inMatch,
      });
      this.emitState(state, 'simulator');
    });

    this.simulator.onStatusChange((patch) => {
      this.patchStatus(patch);
    });
  }

  start(): void {
    if (this.opts.spawnSidecar !== false && this.opts.config.vision.enabled) {
      const repoRoot = process.cwd();
      this.sidecarProc.start({
        modelsDir: this.opts.config.modelsDir,
        catalogPath: join(repoRoot, 'resources', 'meta-cache', 'static-catalog.json'),
        metaSnapshotPath: join(repoRoot, 'data', 'meta-snapshot.json'),
        templatesDir: join(repoRoot, 'resources', 'meta-cache'),
        configPath: join(this.opts.userDataDir, 'config.json'),
        clientLanguage: this.opts.config.vision.clientLanguage,
        enableOcrFallback: this.opts.config.vision.enableOcrFallback,
        onListening: (port, token) => {
          void this.sidecarWs.connect(port, token).catch(() => undefined);
        },
      });
    }

    if (!this.processTimer) {
      void this.pollGamePresence();
      this.processTimer = setInterval(() => {
        void this.pollGamePresence();
      }, 3000);
    }
  }

  private async pollGamePresence(): Promise<void> {
    const scan = await scanRunningGameProcesses().catch(() => ({ running: false, processName: '', riotProcesses: [] }));
    if (scan.running !== this.status.gameDetected) {
      this.patchStatus({ gameDetected: scan.running });
      this.pushSidecarConfig(this.opts.config);
    }
  }

  pushSidecarConfig(cfg: AppConfig): void {
    this.sidecarWs.send('config_update', {
      modelsDir: cfg.modelsDir,
      vision: cfg.vision,
      roiProfile: this.roiProfile,
      gameDetected: this.status.gameDetected,
    });
  }

  triggerScan(target: 'all' | 'augment_cards' | 'shop' | 'item_bench' | 'armory' = 'all'): boolean {
    return this.sidecarWs.send('trigger_scan', { target });
  }

  overrideOwnedUnit(req: { championId?: string; delta?: number; resetAll?: boolean }): boolean {
    return this.sidecarWs.send('manual_owned_override', req);
  }

  getRoiProfile(): RoiProfile {
    return structuredClone(this.roiProfile);
  }

  updateRoiProfile(action: 'reset' | 'update', patch?: Partial<RoiProfile>): RoiProfile {
    if (action === 'reset') {
      this.roiProfile = structuredClone(DEFAULT_ROI_PROFILE);
    } else if (patch) {
      this.roiProfile = { ...this.roiProfile, ...patch };
    }
    this.sidecarWs.send('roi_calibrate', { action, roiProfile: this.roiProfile });
    return this.getRoiProfile();
  }

  getState(): LiveMatchState | null {
    return this.currentState ? structuredClone(this.currentState) : null;
  }

  getStatus(): BridgeStatus {
    return { ...this.status, activeSource: this.activeSource };
  }

  onStateChange(listener: StateUpdateListener): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  onStatusChange(listener: (status: BridgeStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  stop(): void {
    if (this.processTimer) {
      clearInterval(this.processTimer);
      this.processTimer = null;
    }
    this.simulator.stop();
    this.sidecarWs.send('shutdown', { reason: 'app_exit' });
    this.sidecarWs.disconnect();
    this.sidecarProc.stop();
  }

  private patchStatus(patch: Partial<BridgeStatus>): void {
    this.status = { ...this.status, ...patch };
    const snap = this.getStatus();
    for (const fn of this.statusListeners) fn(snap);
  }

  private emitState(state: LiveMatchState, source: BridgeSourceKind): void {
    const cloned = structuredClone(state);
    for (const fn of this.stateListeners) fn(cloned, source);
  }
}
