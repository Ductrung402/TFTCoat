import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { Champion } from '@core/schemas';

export type FlexTargetLevel = 7 | 8 | 9 | 10;

export interface LevelCostBudget {
  level: FlexTargetLevel;
  maxUnowned5Cost: number;
  maxUnowned4Cost: number;
  ideal4CostRange: [number, number];
  lowCostBotPenalty: number;
  secondUnowned4CostPenalty: number;
  summaryVi: string;
  summaryEn: string;
}

export interface LevelBudgetStats {
  unowned5Cost: number;
  unowned4Cost: number;
  owned5Cost: number;
}

export const LEVEL_COST_BUDGET: Record<FlexTargetLevel, LevelCostBudget> = {
  7: {
    level: 7,
    maxUnowned5Cost: 0,
    maxUnowned4Cost: 2,
    ideal4CostRange: [0, 1],
    lowCostBotPenalty: 0,
    secondUnowned4CostPenalty: 24,
    summaryVi: 'Lv 7: 0 tướng 5v · ≤2 tướng 4v',
    summaryEn: 'Lv 7: 0 5-cost · ≤2 4-cost',
  },
  8: {
    level: 8,
    maxUnowned5Cost: 1,
    maxUnowned4Cost: 4,
    ideal4CostRange: [2, 4],
    lowCostBotPenalty: 8,
    secondUnowned4CostPenalty: 0,
    summaryVi: 'Lv 8: ≤1 tướng 5v · 2–4 tướng 4v',
    summaryEn: 'Lv 8: ≤1 5-cost · 2–4 4-cost',
  },
  9: {
    level: 9,
    maxUnowned5Cost: Infinity,
    maxUnowned4Cost: Infinity,
    ideal4CostRange: [2, 5],
    lowCostBotPenalty: 15,
    secondUnowned4CostPenalty: 0,
    summaryVi: 'Lv 9: Mở trần 5v · Cắt bot 1–2v',
    summaryEn: 'Lv 9: Uncapped 5-cost · Trim 1–2g bots',
  },
  10: {
    level: 10,
    maxUnowned5Cost: Infinity,
    maxUnowned4Cost: Infinity,
    ideal4CostRange: [2, 6],
    lowCostBotPenalty: 22,
    secondUnowned4CostPenalty: 0,
    summaryVi: 'Lv 10: Mở trần 5v/7v · Tối ưu trần bài',
    summaryEn: 'Lv 10: Uncapped 5/7-cost · Max cap',
  },
};

export function normalizeFlexTargetLevel(level: number): FlexTargetLevel {
  if (level <= 7) return 7;
  if (level === 8) return 8;
  if (level === 9) return 9;
  return 10;
}

/**
 * Checks whether a champion can be legally proposed at `targetLevel`.
 * Owned/locked units bypass unlock gates so players keep units already on their board.
 */
export function isChampionUnlockEligible(
  champ: Champion,
  targetLevel: FlexTargetLevel,
  ownedSet: Set<string>,
  unlockedSet: Set<string>,
): boolean {
  if (champ.unlockRule === null) return true;
  if (ownedSet.has(champ.id)) return true;
  if (!unlockedSet.has(champ.id)) return false;
  const reqLvl = champ.unlockRule.requiredLevel;
  if (typeof reqLvl === 'number' && reqLvl > 0 && targetLevel < reqLvl) {
    return false;
  }
  return true;
}

/**
 * Computes Hard Cap counts treating cost >= 5 (5-cost and 7-cost) as the 5-cost tier bucket.
 * Only unowned champions count against `maxUnowned5Cost` / `maxUnowned4Cost`.
 */
export function computeLevelBudgetStats(
  championIds: string[],
  ownedSet: Set<string>,
  resolveChamp: (id: string) => Champion | null,
): LevelBudgetStats {
  let unowned5Cost = 0;
  let unowned4Cost = 0;
  let owned5Cost = 0;
  for (const id of championIds) {
    const ch = resolveChamp(id);
    if (!ch) continue;
    const isOwned = ownedSet.has(ch.id);
    if (ch.cost >= 5) {
      if (isOwned) owned5Cost += 1;
      else unowned5Cost += 1;
    } else if (ch.cost === 4 && !isOwned) {
      unowned4Cost += 1;
    }
  }
  return { unowned5Cost, unowned4Cost, owned5Cost };
}

export function isWithinLevelHardCap(
  stats: Pick<LevelBudgetStats, 'unowned5Cost' | 'unowned4Cost'>,
  targetLevel: FlexTargetLevel,
): boolean {
  const budget = LEVEL_COST_BUDGET[targetLevel];
  return (
    stats.unowned5Cost <= budget.maxUnowned5Cost &&
    stats.unowned4Cost <= budget.maxUnowned4Cost
  );
}

/**
 * Unit cost power curve reflecting realistic roll odds & stage strength per level.
 */
export function scoreUnitQualityByLevel(cost: number, targetLevel: FlexTargetLevel): number {
  if (targetLevel === 7) {
    if (cost >= 5) return 10; // owned bypass bonus only
    if (cost === 4) return 7;
    if (cost === 3) return 8.5;
    if (cost === 2) return 6.5;
    return 3.5;
  }
  if (targetLevel === 8) {
    if (cost >= 7) return 15;
    if (cost === 5) return 12.5;
    if (cost === 4) return 10.5;
    if (cost === 3) return 6.5;
    if (cost === 2) return 3.0;
    return 1.0;
  }
  if (targetLevel === 9) {
    if (cost >= 7) return 18;
    if (cost === 5) return 15.5;
    if (cost === 4) return 11;
    if (cost === 3) return 5.5;
    if (cost === 2) return 1.5;
    return -0.5;
  }
  // Lv 10
  if (cost >= 7) return 21;
  if (cost === 5) return 17.5;
  if (cost === 4) return 11.5;
  if (cost === 3) return 5.0;
  if (cost === 2) return 1.0;
  return -1.5;
}

/**
 * Soft budget penalty applied during scoring (hard caps are enforced at generation time).
 */
export function computeTierBudgetPenalty(
  champions: Champion[],
  targetLevel: FlexTargetLevel,
  ownedSet: Set<string>,
  lockedSet: Set<string>,
  verticalTraitIds: Set<string>,
  catalog: StaticCatalog,
): number {
  const budget = LEVEL_COST_BUDGET[targetLevel];
  let penalty = 0;

  if (targetLevel === 7) {
    let unowned4 = 0;
    for (const c of champions) {
      if (c.cost === 4 && !ownedSet.has(c.id)) unowned4 += 1;
    }
    if (unowned4 > budget.ideal4CostRange[1]) {
      penalty += (unowned4 - budget.ideal4CostRange[1]) * budget.secondUnowned4CostPenalty;
    }
    return penalty;
  }

  let keptLowCostCount = 0;
  for (const c of champions) {
    if (c.cost > 2) continue;
    if (lockedSet.has(c.id)) continue;
    let helpsVertical = false;
    for (const rawT of c.traits) {
      const tr = catalog.resolveTrait(rawT);
      if (tr && verticalTraitIds.has(tr.id)) {
        helpsVertical = true;
        break;
      }
    }
    if (targetLevel === 8) {
      keptLowCostCount += 1;
      if (!helpsVertical) penalty += budget.lowCostBotPenalty;
      else if (keptLowCostCount > 2) penalty += budget.lowCostBotPenalty * 0.5;
    } else {
      // Lv 9 / Lv 10 strongly penalize unowned/unlocked 1-2 cost bots unless needed for vertical Gold/Chromatic
      const unownedFactor = ownedSet.has(c.id) ? 0.65 : 1.0;
      if (!helpsVertical) {
        penalty += budget.lowCostBotPenalty * unownedFactor;
      } else {
        penalty += budget.lowCostBotPenalty * 0.3 * unownedFactor;
      }
    }
  }

  return Number(penalty.toFixed(2));
}
