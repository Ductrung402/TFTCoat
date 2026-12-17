import type { GamePhase, LiveMatchState } from '@core/schemas';
import { SAMPLE_MATCH_TIMELINE_FRAMES } from '@core/fixtures/seed-data';
import type { SimulatorStatus } from '@shared/ipc/contract';
import type { IGameStateProvider, StateUpdateListener, StatusUpdateListener } from './types';

export class ReplaySimulatorProvider implements IGameStateProvider {
  readonly kind = 'simulator' as const;

  private stepIndex = 0;
  private running = false;
  private paused = false;
  private speed = 1;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly stateListeners = new Set<StateUpdateListener>();
  private readonly statusListeners = new Set<StatusUpdateListener>();

  getSimulatorStatus(): SimulatorStatus {
    const frame = SAMPLE_MATCH_TIMELINE_FRAMES[this.stepIndex];
    return {
      running: this.running,
      paused: this.paused,
      speed: this.speed,
      stepIndex: this.stepIndex,
      totalSteps: SAMPLE_MATCH_TIMELINE_FRAMES.length,
      currentStage: this.running ? frame.state.stage : '1-1',
      currentPhase: this.running ? frame.state.phase : 'idle',
    };
  }

  start(): void {
    this.running = true;
    this.paused = false;
    this.stepIndex = 0;
    this.emitCurrent();
    this.scheduleNext();
  }

  pause(): void {
    this.paused = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.emitStatus();
  }

  stop(): void {
    this.running = false;
    this.paused = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.stepIndex = 0;
    this.emitStatus({ activeSource: 'none', inMatch: false });
  }

  reset(): void {
    this.stepIndex = 0;
    if (this.running) this.emitCurrent();
    else this.emitStatus();
  }

  step(): void {
    if (!this.running) {
      this.running = true;
      this.paused = true;
      this.stepIndex = 0;
      this.emitCurrent();
      return;
    }
    if (this.stepIndex < SAMPLE_MATCH_TIMELINE_FRAMES.length - 1) {
      this.stepIndex += 1;
      this.emitCurrent();
    }
  }

  seek(index: number): void {
    const clamped = Math.max(0, Math.min(SAMPLE_MATCH_TIMELINE_FRAMES.length - 1, Math.round(index)));
    this.stepIndex = clamped;
    this.running = true;
    this.emitCurrent();
  }

  seekToPhase(phase: GamePhase): boolean {
    const idx = SAMPLE_MATCH_TIMELINE_FRAMES.findIndex((f) => f.state.phase === phase);
    if (idx < 0) return false;
    this.seek(idx);
    return true;
  }

  setSpeed(speed: number): void {
    this.speed = Math.max(0.25, Math.min(10, speed));
    if (this.running && !this.paused) {
      this.scheduleNext();
    } else {
      this.emitStatus();
    }
  }

  getState(): LiveMatchState | null {
    if (!this.running) return null;
    return structuredClone(SAMPLE_MATCH_TIMELINE_FRAMES[this.stepIndex].state);
  }

  onStateChange(listener: StateUpdateListener): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  onStatusChange(listener: StatusUpdateListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private scheduleNext(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const intervalMs = Math.max(300, Math.round(2000 / this.speed));
    this.timer = setInterval(() => {
      if (!this.running || this.paused) return;
      if (this.stepIndex >= SAMPLE_MATCH_TIMELINE_FRAMES.length - 1) {
        this.pause();
        return;
      }
      this.stepIndex += 1;
      this.emitCurrent();
    }, intervalMs);
  }

  private emitCurrent(): void {
    const frame = SAMPLE_MATCH_TIMELINE_FRAMES[this.stepIndex];
    const cloned = structuredClone(frame.state);
    this.emitStatus({
      activeSource: cloned.inMatch ? 'simulator' : 'none',
      inMatch: cloned.inMatch,
    });
    for (const fn of this.stateListeners) fn(cloned, 'simulator');
  }

  private emitStatus(extra: Partial<Parameters<StatusUpdateListener>[0]> = {}): void {
    for (const fn of this.statusListeners) fn(extra);
  }
}
