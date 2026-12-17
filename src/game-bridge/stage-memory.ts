export type StagePair = [number, number];

export function parseStagePair(raw: unknown): StagePair | null {
  if (typeof raw !== 'string') return null;
  const m = /(\d+)\s*[-:]\s*(\d+)/.exec(raw.trim());
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 1 || b < 1) return null;
  return [a, b];
}

export function inferStageFloorFromLevel(level: number): number {
  if (level >= 8) return 4;
  if (level >= 6) return 3;
  if (level >= 5) return 2;
  return 1;
}

export class StageMemory {
  private lastStage: StagePair | null = null;
  private maxLevelSeen = 0;

  feed(ev: { type: string; stage?: StagePair | null; level?: number }): StagePair {
    if (ev.type === 'exit') {
      this.lastStage = null;
      this.maxLevelSeen = 0;
      return [1, 1];
    }
    if (typeof ev.level === 'number' && Number.isFinite(ev.level) && ev.level > this.maxLevelSeen) {
      this.maxLevelSeen = ev.level;
    }
    if (ev.stage) {
      this.lastStage = [ev.stage[0], ev.stage[1]];
    }
    return this.getEffectiveStage();
  }

  getEffectiveStage(): StagePair {
    const floorStage = inferStageFloorFromLevel(this.maxLevelSeen);
    if (!this.lastStage) return [Math.max(1, floorStage), 1];
    return [Math.max(this.lastStage[0], floorStage), this.lastStage[1]];
  }

  getStageString(): string {
    const [a, b] = this.getEffectiveStage();
    return `${a}-${b}`;
  }

  reset(): void {
    this.lastStage = null;
    this.maxLevelSeen = 0;
  }
}
