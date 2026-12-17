import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import type { OverlayStyle } from '@shared/ipc/contract';

export const DEFAULT_OVERLAY_STYLE: OverlayStyle = {
  bgAlpha: 0.7,
  opacity: 1.0,
  size: 1.0,
};

export function clampOverlayStyle(input: Partial<OverlayStyle>): OverlayStyle {
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  return {
    bgAlpha: Number(clamp(input.bgAlpha ?? DEFAULT_OVERLAY_STYLE.bgAlpha, 0, 1).toFixed(2)),
    opacity: Number(clamp(input.opacity ?? DEFAULT_OVERLAY_STYLE.opacity, 0.3, 1).toFixed(2)),
    size: Number(clamp(input.size ?? DEFAULT_OVERLAY_STYLE.size, 0.7, 1.5).toFixed(2)),
  };
}

export class OverlayStyleManager {
  private readonly filePath: string;
  private style: OverlayStyle = { ...DEFAULT_OVERLAY_STYLE };

  constructor(userDataDir: string) {
    this.filePath = join(userDataDir, 'overlay-style.json');
    if (existsSync(this.filePath)) {
      try {
        const raw = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<OverlayStyle>;
        this.style = clampOverlayStyle(raw);
      } catch {
        this.style = { ...DEFAULT_OVERLAY_STYLE };
      }
    }
  }

  get(): OverlayStyle {
    return { ...this.style };
  }

  set(patch: Partial<OverlayStyle>): OverlayStyle {
    this.style = clampOverlayStyle({ ...this.style, ...patch });
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(this.style, null, 2), 'utf8');
    return this.get();
  }
}
