import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { CompTemplate, LiveMatchState, TierRank } from '@core/schemas';

export const SWITCH_MARGIN = 8;

const AUGMENT_TIER_WEIGHT: Record<TierRank, number> = {
  S: 1.0,
  A: 0.75,
  B: 0.5,
  C: 0.25,
};

export interface FlexEvaluation {
  compId: string;
  compName: string;
  tier: TierRank;
  totalScore: number;
  itemScore: number;
  augmentScore: number;
  completedMatchRatio: number;
  craftableMatchRatio: number;
  componentMatchRatio: number;
  matchedAugments: string[];
}

export interface FlexPivotRecommendation {
  eligibleByStage: boolean;
  shouldPivot: boolean;
  currentCompScore: number;
  recommendedComp: FlexEvaluation | null;
  rankings: FlexEvaluation[];
}

export interface FlexInputContext {
  equippedItems: string[];
  componentIds: string[];
  championIds: string[];
  augmentIds: string[];
  gold?: number;
  stage?: string;
}

export function evaluateFlexComps(
  ctx: FlexInputContext,
  catalog: StaticCatalog,
  compsOverride?: CompTemplate[],
): FlexEvaluation[] {
  const equippedSet = new Set(ctx.equippedItems.map((id) => catalog.resolveItem(id)?.id ?? id));
  const compCounts = new Map<string, number>();
  for (const raw of ctx.componentIds) {
    const id = catalog.resolveItem(raw)?.id ?? raw;
    compCounts.set(id, (compCounts.get(id) ?? 0) + 1);
  }

  const comps = compsOverride ?? catalog.comps;
  return comps
    .map((comp) => {
      const targetItems = new Set<string>(comp.coreItems.map((id) => catalog.resolveItem(id)?.id ?? id));
      for (const slot of comp.stages.final.units) {
        for (const id of slot.items) targetItems.add(catalog.resolveItem(id)?.id ?? id);
      }

      const targets = [...targetItems];
      let completedMatches = 0;
      let craftableMatches = 0;
      let componentMatches = 0;

      for (const itemId of targets) {
        if (equippedSet.has(itemId)) {
          completedMatches += 1;
          continue;
        }
        const parts = catalog.getComponents(itemId);
        if (!parts) continue;
        const [p1, p2] = parts;
        const canCraft =
          p1 === p2 ? (compCounts.get(p1) ?? 0) >= 2 : (compCounts.get(p1) ?? 0) >= 1 && (compCounts.get(p2) ?? 0) >= 1;
        if (canCraft) {
          craftableMatches += 1;
        } else if ((compCounts.get(p1) ?? 0) >= 1 || (compCounts.get(p2) ?? 0) >= 1) {
          componentMatches += 1;
        }
      }

      const denom = Math.max(1, Math.min(6, targets.length));
      const completedMatchRatio = Math.min(1, completedMatches / denom);
      const craftableMatchRatio = Math.min(1, craftableMatches / denom);
      const componentMatchRatio = Math.min(1, componentMatches / denom);

      // 75% Item compatibility: 55% completed + 30% craftable + 15% partial components
      const itemScore =
        100 * (0.55 * completedMatchRatio + 0.3 * craftableMatchRatio + 0.15 * componentMatchRatio);

      // 25% Augment compatibility
      const matchedAugments: string[] = [];
      let augTotal = 0;
      for (const rawAug of ctx.augmentIds) {
        const aug = catalog.resolveAugment(rawAug);
        if (!aug) continue;
        const tier = aug.compTiers[comp.id] ?? (comp.recommendedAugments.includes(aug.id) ? 'S' : aug.globalTier);
        if (aug.compTiers[comp.id] || comp.recommendedAugments.includes(aug.id)) {
          matchedAugments.push(aug.id);
        }
        augTotal += AUGMENT_TIER_WEIGHT[tier];
      }
      const augmentScore =
        ctx.augmentIds.length > 0 ? 100 * (augTotal / ctx.augmentIds.length) : 50;

      const totalScore = Number((0.75 * itemScore + 0.25 * augmentScore).toFixed(2));
      return {
        compId: comp.id,
        compName: comp.name,
        tier: comp.tier,
        totalScore,
        itemScore: Number(itemScore.toFixed(2)),
        augmentScore: Number(augmentScore.toFixed(2)),
        completedMatchRatio: Number(completedMatchRatio.toFixed(2)),
        craftableMatchRatio: Number(craftableMatchRatio.toFixed(2)),
        componentMatchRatio: Number(componentMatchRatio.toFixed(2)),
        matchedAugments,
      };
    })
    .sort((a, b) => b.totalScore - a.totalScore);
}

export function isStageAtLeast32(stage: string): boolean {
  const [majorStr, minorStr] = stage.split('-');
  const major = Number(majorStr ?? 1);
  const minor = Number(minorStr ?? 1);
  return major > 3 || (major === 3 && minor >= 2);
}

export class FlexStabilityTracker {
  private lastCandidateId: string | null = null;
  private consecutiveHits = 0;

  constructor(private readonly requiredCycles = 2) {}

  observe(candidateId: string | null): boolean {
    if (!candidateId) {
      this.lastCandidateId = null;
      this.consecutiveHits = 0;
      return false;
    }
    if (this.lastCandidateId === candidateId) {
      this.consecutiveHits += 1;
    } else {
      this.lastCandidateId = candidateId;
      this.consecutiveHits = 1;
    }
    return this.consecutiveHits >= this.requiredCycles;
  }

  reset(): void {
    this.lastCandidateId = null;
    this.consecutiveHits = 0;
  }
}

export function evaluateFlexPivot(
  state: LiveMatchState,
  pinnedComp: CompTemplate | null,
  catalog: StaticCatalog,
): FlexPivotRecommendation {
  const equippedItems = [...state.board, ...state.bench].flatMap((u) => u.items);
  const componentIds: string[] = [];
  for (const entry of state.itemBench) {
    for (let k = 0; k < entry.count; k += 1) componentIds.push(entry.itemId);
  }
  const championIds = [...state.board, ...state.bench].map((u) => u.championId);

  const rankings = evaluateFlexComps(
    {
      equippedItems,
      componentIds,
      championIds,
      augmentIds: state.augments.picked,
      gold: state.player.gold,
      stage: state.stage,
    },
    catalog,
  );

  const eligibleByStage = isStageAtLeast32(state.stage);
  const best = rankings[0] ?? null;
  const currentEntry = pinnedComp ? rankings.find((r) => r.compId === pinnedComp.id) : null;
  const currentCompScore = currentEntry?.totalScore ?? 0;

  const shouldPivot = Boolean(
    eligibleByStage &&
      best &&
      (!pinnedComp || (best.compId !== pinnedComp.id && best.totalScore >= currentCompScore + SWITCH_MARGIN)),
  );

  return {
    eligibleByStage,
    shouldPivot,
    currentCompScore,
    recommendedComp: best,
    rankings,
  };
}
