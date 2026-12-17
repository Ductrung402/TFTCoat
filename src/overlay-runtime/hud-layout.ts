import type { ScreenRect } from './game-area-scaler';

export const HUD_ZONES = {
  scoreboardRight: { x: 0.82, y: 0.08, width: 0.18, height: 0.72 },
  systemTopRight: { x: 0.85, y: 0.0, width: 0.15, height: 0.08 },
  stageBarTop: { x: 0.34, y: 0.0, width: 0.32, height: 0.08 },
  traitsLeft: { x: 0.0, y: 0.22, width: 0.13, height: 0.52 },
  shopBottom: { x: 0.18, y: 0.79, width: 0.64, height: 0.21 },
} as const;

export function rectsIntersect(a: ScreenRect, b: ScreenRect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

export function computePinnedPanelDefaultPosition(
  gameBounds: ScreenRect,
  panelSize: { width: number; height: number } = { width: 440, height: 500 },
): { x: number; y: number } {
  const safeTop = gameBounds.y + Math.round(gameBounds.height * 0.09);
  const maxRightX = gameBounds.x + Math.round(gameBounds.width * 0.81) - panelSize.width;
  const minLeftX = gameBounds.x + Math.round(gameBounds.width * 0.14);
  const x = Math.max(minLeftX, maxRightX);
  const maxBottomY = gameBounds.y + Math.round(gameBounds.height * 0.78) - panelSize.height;
  const y = Math.max(safeTop, Math.min(safeTop + 20, maxBottomY));
  return { x, y };
}
