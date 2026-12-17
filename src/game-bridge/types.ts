import type { LiveMatchState } from '@core/schemas';
import type { BridgeStatus } from '@shared/ipc/contract';

export type BridgeSourceKind = 'sidecar' | 'simulator' | 'none';
export type StateUpdateListener = (state: LiveMatchState, source: BridgeSourceKind) => void;
export type StatusUpdateListener = (patch: Partial<BridgeStatus>) => void;

export interface IGameStateProvider {
  readonly kind: BridgeSourceKind;
  start(): void;
  stop(): void;
  getState(): LiveMatchState | null;
  onStateChange(listener: StateUpdateListener): () => void;
  onStatusChange(listener: StatusUpdateListener): () => void;
}
