import type { ScreenRect } from './game-area-scaler';

export interface DisplayDescriptor {
  id: number;
  workArea: ScreenRect;
}

export interface MainWindowAdapter {
  isDestroyed(): boolean;
  getBounds(): ScreenRect;
  setBounds(rect: ScreenRect): void;
  minimize(): void;
  restore(): void;
  show(): void;
  isMinimized(): boolean;
}

export function applyWorkAreaCap(workArea: ScreenRect, factor = 0.96): ScreenRect {
  const w = Math.round(workArea.width * factor);
  const h = Math.round(workArea.height * factor);
  const x = workArea.x + Math.round((workArea.width - w) / 2);
  const y = workArea.y + Math.round((workArea.height - h) / 2);
  return { x, y, width: w, height: h };
}

export class SecondScreenManager {
  private savedBounds: ScreenRect | null = null;
  private wasMovedToSecondScreen = false;
  private wasMinimized = false;

  onMatchStateChange(
    inMatch: boolean,
    hideMainInGame: boolean,
    win: MainWindowAdapter | null,
    displays: DisplayDescriptor[],
    primaryDisplayId: number,
  ): void {
    if (!win || win.isDestroyed() || !hideMainInGame) return;

    if (inMatch) {
      if (!this.savedBounds) this.savedBounds = win.getBounds();
      const secondary = displays.find((d) => d.id !== primaryDisplayId);
      if (secondary) {
        win.setBounds(applyWorkAreaCap(secondary.workArea, 0.96));
        this.wasMovedToSecondScreen = true;
        this.wasMinimized = false;
      } else if (!win.isMinimized()) {
        win.minimize();
        this.wasMinimized = true;
        this.wasMovedToSecondScreen = false;
      }
      return;
    }

    if (this.wasMovedToSecondScreen && this.savedBounds) {
      win.setBounds(this.savedBounds);
    } else if (this.wasMinimized) {
      win.restore();
      win.show();
    }
    this.savedBounds = null;
    this.wasMovedToSecondScreen = false;
    this.wasMinimized = false;
  }
}
