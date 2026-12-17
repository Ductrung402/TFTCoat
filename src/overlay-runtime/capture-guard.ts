import { release } from 'os';
import type { ScreenRect } from './game-area-scaler';
import { rectsIntersect } from './hud-layout';

export interface ProtectableWindow {
  isDestroyed(): boolean;
  isVisible(): boolean;
  getBounds(): ScreenRect;
  setContentProtection(enable: boolean): void;
}

export function isWin10Build19041OrHigher(osRelease = release(), platform = process.platform): boolean {
  if (platform !== 'win32') return false;
  const parts = osRelease.split('.').map((n) => Number(n));
  const major = parts[0] ?? 0;
  const build = parts[2] ?? 0;
  return major > 10 || (major === 10 && build >= 19041);
}

export class CaptureGuard {
  private active = false;
  private readonly protectedSet = new WeakSet<ProtectableWindow>();

  constructor(
    private readonly getGameBounds: () => ScreenRect,
    private readonly platformCheck: () => boolean = isWin10Build19041OrHigher,
  ) {}

  getAugmentCaptureZone(): ScreenRect {
    const g = this.getGameBounds();
    const halfWidth = 0.56;
    const width = Math.round(g.width * halfWidth);
    const x = g.x + Math.round((g.width - width) / 2);
    const y = g.y + Math.round(g.height * 0.18);
    const height = Math.round(g.height * (0.8 - 0.18));
    return { x, y, width, height };
  }

  setPicking(picking: boolean, windows: ProtectableWindow[]): boolean {
    if (!this.platformCheck()) return false;
    this.active = picking;
    if (picking) {
      const zone = this.getAugmentCaptureZone();
      for (const win of windows) {
        if (win.isDestroyed() || !win.isVisible()) continue;
        if (rectsIntersect(win.getBounds(), zone)) {
          win.setContentProtection(true);
          this.protectedSet.add(win);
        }
      }
      return true;
    }

    for (const win of windows) {
      if (!win.isDestroyed() && this.protectedSet.has(win)) {
        win.setContentProtection(false);
        this.protectedSet.delete(win);
      }
    }
    return false;
  }

  isPicking(): boolean {
    return this.active;
  }
}
