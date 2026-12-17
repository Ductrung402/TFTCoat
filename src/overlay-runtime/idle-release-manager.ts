export const OUT_OF_MATCH_RELEASE_MS = 120_000;
export const IN_MATCH_HIDDEN_RELEASE_MS = 30_000;

export interface ReleasableOverlayTarget {
  name: string;
  isVisible(): boolean;
  release(): void;
}

export class IdleReleaseManager {
  private readonly targets = new Map<string, ReleasableOverlayTarget>();
  private readonly hiddenSince = new Map<string, number>();
  private outOfMatchSince: number | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  configure(targets: ReleasableOverlayTarget[]): void {
    this.targets.clear();
    for (const t of targets) this.targets.set(t.name, t);
  }

  tick(inMatch: boolean, now = Date.now()): string[] {
    const released: string[] = [];

    if (!inMatch) {
      if (this.outOfMatchSince === null) this.outOfMatchSince = now;
      if (now - this.outOfMatchSince >= OUT_OF_MATCH_RELEASE_MS) {
        for (const t of this.targets.values()) {
          if (!t.isVisible()) {
            t.release();
            released.push(t.name);
          }
        }
      }
      this.hiddenSince.clear();
      return released;
    }

    this.outOfMatchSince = null;
    for (const t of this.targets.values()) {
      if (t.isVisible()) {
        this.hiddenSince.delete(t.name);
      } else {
        const since = this.hiddenSince.get(t.name) ?? now;
        this.hiddenSince.set(t.name, since);
        if (now - since >= IN_MATCH_HIDDEN_RELEASE_MS) {
          t.release();
          this.hiddenSince.delete(t.name);
          released.push(t.name);
        }
      }
    }
    return released;
  }

  startPolling(isInMatch: () => boolean, intervalMs = 5000): void {
    this.stop();
    this.pollTimer = setInterval(() => {
      this.tick(isInMatch());
    }, intervalMs);
  }

  stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
