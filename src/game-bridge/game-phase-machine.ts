import type { GamePhase } from '@core/schemas';

export const AUGMENT_OVERLAY_HIDE_TIMEOUT_MS = 60_000;
export const CAROUSEL_OVERLAY_TIMEOUT_MS = 90_000;

export class GamePhaseMachine {
  private phase: GamePhase = 'idle';
  private hideOverlaysUntil = 0;
  private phaseExpiresAt = 0;
  private readonly timers: Set<ReturnType<typeof setTimeout>> = new Set();

  getPhase(): GamePhase {
    return this.phase;
  }

  shouldHideOverlays(now = Date.now()): boolean {
    return this.hideOverlaysUntil > now;
  }

  triggerAugmentDetected(now = Date.now()): void {
    this.phase = 'augment_pick';
    this.hideOverlaysUntil = now + AUGMENT_OVERLAY_HIDE_TIMEOUT_MS;
    this.phaseExpiresAt = now + AUGMENT_OVERLAY_HIDE_TIMEOUT_MS;
  }

  triggerCarouselDetected(now = Date.now()): void {
    this.phase = 'carousel';
    this.phaseExpiresAt = now + CAROUSEL_OVERLAY_TIMEOUT_MS;
  }

  tickTimeouts(now = Date.now()): boolean {
    let changed = false;
    if (this.hideOverlaysUntil > 0 && now >= this.hideOverlaysUntil) {
      this.hideOverlaysUntil = 0;
      changed = true;
    }
    if (this.phaseExpiresAt > 0 && now >= this.phaseExpiresAt) {
      if (this.phase === 'augment_pick' || this.phase === 'carousel') {
        this.phase = 'planning';
        changed = true;
      }
      this.phaseExpiresAt = 0;
    }
    return changed;
  }

  feed(ev: { type: 'round' | 'augment_picked' | 'armory' | 'combat' | 'ended' | 'exit'; now?: number }): GamePhase {
    const now = ev.now ?? Date.now();
    if (ev.type === 'exit') {
      this.phase = 'idle';
      this.hideOverlaysUntil = 0;
      this.phaseExpiresAt = 0;
    } else if (ev.type === 'ended') {
      this.phase = 'ended';
      this.hideOverlaysUntil = 0;
      this.phaseExpiresAt = 0;
    } else if (ev.type === 'augment_picked') {
      this.hideOverlaysUntil = 0;
      this.phaseExpiresAt = 0;
      if (this.phase === 'augment_pick') this.phase = 'planning';
    } else if (ev.type === 'armory') {
      this.phase = 'armory_pick';
    } else if (ev.type === 'combat') {
      this.phase = 'combat';
      this.hideOverlaysUntil = 0;
    } else if (ev.type === 'round') {
      this.phase = 'planning';
      this.hideOverlaysUntil = 0;
      this.phaseExpiresAt = 0;
    }
    this.tickTimeouts(now);
    return this.phase;
  }

  dispose(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }
}
