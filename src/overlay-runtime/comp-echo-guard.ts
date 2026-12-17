import type { CompTemplate } from '@core/schemas';

export const COMP_ECHO_GUARD_MS = 3000;

export function buildCompFingerprint(comp: Pick<CompTemplate, 'id' | 'name' | 'stages'>): string {
  const units = comp.stages.final.units
    .map((u) => `${u.championId}@${u.row},${u.col}`)
    .sort()
    .join('|');
  return `${comp.id}::${comp.name}::${units}`;
}

export class CompEchoGuard {
  private lastUnpinAt = 0;
  private lastFingerprint = '';

  noteUnpin(comp: Pick<CompTemplate, 'id' | 'name' | 'stages'> | null, now = Date.now()): void {
    this.lastUnpinAt = now;
    this.lastFingerprint = comp ? buildCompFingerprint(comp) : '';
  }

  shouldDropSync(comp: Pick<CompTemplate, 'id' | 'name' | 'stages'> | null, now = Date.now()): boolean {
    if (!comp) return false;
    if (now - this.lastUnpinAt > COMP_ECHO_GUARD_MS) return false;
    return buildCompFingerprint(comp) === this.lastFingerprint;
  }

  reset(): void {
    this.lastUnpinAt = 0;
    this.lastFingerprint = '';
  }
}
