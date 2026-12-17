export interface ScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export class GameAreaScaler {
  private displayBounds: ScreenRect = { x: 0, y: 0, width: 1920, height: 1080 };
  private gameBounds: ScreenRect = { x: 0, y: 0, width: 1920, height: 1080 };
  private scaleFactor = 1;

  setBounds(bounds: ScreenRect, scaleFactor = 1): void {
    this.displayBounds = { ...bounds };
    this.scaleFactor = Math.max(0.5, scaleFactor);
    const ratio = bounds.width / Math.max(1, bounds.height);
    const target = 16 / 9;

    if (Math.abs(ratio - target) < 0.01) {
      this.gameBounds = { ...bounds };
    } else if (ratio > target) {
      // 21:9 ultrawide pillarbox
      const gameW = Math.round(bounds.height * target);
      this.gameBounds = {
        x: bounds.x + Math.round((bounds.width - gameW) / 2),
        y: bounds.y,
        width: gameW,
        height: bounds.height,
      };
    } else {
      // 16:10 letterbox
      const gameH = Math.round(bounds.width / target);
      this.gameBounds = {
        x: bounds.x,
        y: bounds.y + Math.round((bounds.height - gameH) / 2),
        width: bounds.width,
        height: gameH,
      };
    }
  }

  getBounds(): ScreenRect {
    return { ...this.gameBounds };
  }

  getDisplayBounds(): ScreenRect {
    return { ...this.displayBounds };
  }

  getScaleFactor(): number {
    return this.scaleFactor;
  }

  fromNormalized(box: NormalizedBox): ScreenRect {
    return {
      x: Math.round(this.gameBounds.x + box.x * this.gameBounds.width),
      y: Math.round(this.gameBounds.y + box.y * this.gameBounds.height),
      width: Math.max(40, Math.round(box.width * this.gameBounds.width)),
      height: Math.max(30, Math.round(box.height * this.gameBounds.height)),
    };
  }

  fromReference1080(rect: ScreenRect): ScreenRect {
    return this.fromNormalized({
      x: rect.x / 1920,
      y: rect.y / 1080,
      width: rect.width / 1920,
      height: rect.height / 1080,
    });
  }

  scaleDimension(pxAt1080: number): number {
    return Math.round(pxAt1080 * (this.gameBounds.height / 1080));
  }
}
