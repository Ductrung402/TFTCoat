import type { CompTemplate } from '@core/schemas';

export type CompStageTab = 'early' | 'mid' | 'final';

export function selectCompStageTab(
  stageStr: string,
  playerLevel: number,
  comp: CompTemplate | null,
): CompStageTab {
  const major = Number(stageStr.split('-')[0] ?? 1);
  if (major <= 2 && playerLevel <= 5 && comp?.stages.early) {
    return 'early';
  }
  if (major === 3 && playerLevel <= 7 && comp?.stages.mid) {
    return 'mid';
  }
  return 'final';
}
