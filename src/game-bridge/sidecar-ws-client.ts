import WebSocket from 'ws';
import { LiveMatchStateSchema, type LiveMatchState } from '@core/schemas';
import {
  SidecarCaptureDonePayloadSchema,
  SidecarCapturePreparePayloadSchema,
  SidecarHealthStatsPayloadSchema,
  SidecarHelloPayloadSchema,
  SidecarStateFullPayloadSchema,
  SidecarStatePatchPayloadSchema,
  SidecarWsMessageSchema,
  type CaptureZone,
  type SidecarWsMessageType,
} from '@shared/ws/sidecar-protocol';
import type { BridgeStatus } from '@shared/ipc/contract';
import { StageMemory, parseStagePair } from './stage-memory';
import { GamePhaseMachine } from './game-phase-machine';

export interface SidecarWsClientEvents {
  onHello?: (patch: Partial<BridgeStatus>) => void;
  onState?: (state: LiveMatchState) => void;
  onCapturePrepare?: (zone: CaptureZone, requestId: string) => void;
  onCaptureDone?: (zone: CaptureZone, requestId: string, durationMs: number) => void;
  onHealth?: (patch: Partial<BridgeStatus>) => void;
  onDisconnect?: () => void;
  onError?: (message: string) => void;
}

export class SidecarWsClient {
  private ws: WebSocket | null = null;
  private connected = false;
  private readonly stageMemory = new StageMemory();
  private readonly phaseMachine = new GamePhaseMachine();

  private currentState: LiveMatchState = {
    inMatch: false,
    gameMode: 'unknown',
    phase: 'idle',
    stage: '1-1',
    player: { level: 1, gold: 0, hp: 100, winStreak: 0, lossStreak: 0 },
    board: [],
    bench: [],
    ownedUnits: {},
    shop: [],
    itemBench: [],
    augments: { picked: [], offered: [] },
    armoryChoices: [],
    carouselOffers: [],
    setMechanicCounters: {},
    unlockedChampionIds: [],
    recentOutcomes: [],
  };

  constructor(private readonly events: SidecarWsClientEvents = {}) {}

  isConnected(): boolean {
    return this.connected;
  }

  getState(): LiveMatchState | null {
    return this.currentState.inMatch || this.currentState.phase === 'ended'
      ? structuredClone(this.currentState)
      : null;
  }

  connect(port: number, token: string): Promise<void> {
    this.disconnect();
    return new Promise((resolve, reject) => {
      const url = `ws://127.0.0.1:${port}?token=${encodeURIComponent(token)}`;
      const ws = new WebSocket(url);
      this.ws = ws;
      let settled = false;

      ws.once('open', () => {
        this.connected = true;
        settled = true;
        resolve();
      });

      ws.once('error', (err) => {
        this.connected = false;
        this.events.onError?.(err.message);
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      ws.on('close', () => {
        this.connected = false;
        this.ws = null;
        this.events.onDisconnect?.();
      });

      ws.on('message', (data) => {
        this.handleRawMessage(String(data));
      });
    });
  }

  handleRawMessage(raw: string): void {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      this.events.onError?.('Malformed JSON from Sidecar');
      return;
    }

    const envRes = SidecarWsMessageSchema.safeParse(parsedJson);
    if (!envRes.success) {
      this.events.onError?.(`Invalid Sidecar envelope: ${envRes.error.message}`);
      return;
    }

    const msg = envRes.data;
    if (msg.type === 'hello') {
      const hello = SidecarHelloPayloadSchema.safeParse(msg.payload);
      if (hello.success) {
        this.events.onHello?.({
          sidecarConnected: true,
          captureBackend: hello.data.captureBackend,
          onnxAugmentReady: hello.data.onnxAugmentReady,
          onnxShopReady: hello.data.onnxShopReady,
          ocrLanguages: hello.data.ocrLanguages,
          ocrReady: hello.data.ocrLanguages.length > 0,
          sidecarPid: hello.data.pid,
        });
      }
      return;
    }

    if (msg.type === 'capture_prepare') {
      const prep = SidecarCapturePreparePayloadSchema.safeParse(msg.payload);
      if (prep.success) {
        this.events.onCapturePrepare?.(prep.data.zone, prep.data.requestId);
      }
      return;
    }

    if (msg.type === 'capture_done') {
      const done = SidecarCaptureDonePayloadSchema.safeParse(msg.payload);
      if (done.success) {
        this.events.onCaptureDone?.(done.data.zone, done.data.requestId, done.data.durationMs);
      }
      return;
    }

    if (msg.type === 'health_stats') {
      const health = SidecarHealthStatsPayloadSchema.safeParse(msg.payload);
      if (health.success) {
        this.events.onHealth?.({
          captureBackend: health.data.captureBackend,
          avgCaptureMs: health.data.avgCaptureMs,
          lastScanMs: health.data.lastScanMs,
          onnxAugmentReady: health.data.onnxAugmentReady,
          ocrReady: health.data.ocrReady,
        });
      }
      return;
    }

    if (msg.type === 'state_full') {
      const full = SidecarStateFullPayloadSchema.safeParse(msg.payload);
      if (full.success) {
        this.currentState = full.data.state;
        const pair = parseStagePair(this.currentState.stage);
        this.stageMemory.feed({
          type: 'round',
          stage: pair,
          level: this.currentState.player.level,
        });
        this.currentState.stage = this.stageMemory.getStageString();
        this.events.onState?.(structuredClone(this.currentState));
      }
      return;
    }

    if (msg.type === 'state_patch') {
      const patchRes = SidecarStatePatchPayloadSchema.safeParse(msg.payload);
      if (patchRes.success) {
        const p = patchRes.data.patch;
        const merged: LiveMatchState = {
          ...this.currentState,
          ...p,
          player: { ...this.currentState.player, ...(p.player ?? {}) },
          augments: { ...this.currentState.augments, ...(p.augments ?? {}) },
          visionMeta: p.visionMeta
            ? ({ ...(this.currentState.visionMeta ?? {}), ...p.visionMeta } as LiveMatchState['visionMeta'])
            : this.currentState.visionMeta,
        };
        if (!merged.inMatch || merged.phase === 'ended') {
          this.stageMemory.reset();
        } else {
          const pair = parseStagePair(merged.stage);
          this.stageMemory.feed({
            type: 'round',
            stage: pair,
            level: merged.player.level,
          });
          merged.stage = this.stageMemory.getStageString();
        }
        const validated = LiveMatchStateSchema.safeParse(merged);
        if (validated.success) {
          this.currentState = validated.data;
          this.events.onState?.(structuredClone(this.currentState));
        }
      }
      return;
    }

    if (msg.type === 'error') {
      this.events.onError?.(String(msg.payload.message ?? 'Sidecar error'));
    }
  }

  send(type: SidecarWsMessageType, payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type, ts: Date.now(), payload }));
    return true;
  }

  disconnect(): void {
    this.connected = false;
    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.phaseMachine.dispose();
  }
}
