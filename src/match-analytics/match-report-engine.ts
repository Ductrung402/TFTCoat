import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { CompTemplate, MatchGrade, MatchReport, TimelineEvent } from '@core/schemas';
import { evaluateTeamBalance } from '@strategy/team-balance-engine';

export function gradeFromScore(score: number): MatchGrade {
  if (score >= 90) return 'S';
  if (score >= 80) return 'A';
  if (score >= 70) return 'B';
  if (score >= 60) return 'C';
  return 'D';
}

const EXPECTED_LEVEL_BY_STAGE: Array<{ stage: string; level: number }> = [
  { stage: '2-1', level: 4 },
  { stage: '3-2', level: 6 },
  { stage: '4-1', level: 7 },
  { stage: '4-2', level: 8 },
  { stage: '5-5', level: 9 },
];

export interface MatchEvaluationInput {
  events: TimelineEvent[];
  finalLevel: number;
  finalStage: string;
  augments: string[];
  finalBoard: Array<{ championId: string; stars: number; items: string[] }>;
  targetComp: CompTemplate | null;
  catalog: StaticCatalog;
}

export function evaluateMatchReport(input: MatchEvaluationInput): MatchReport {
  // 1. Economy axis
  const goldSnaps = input.events
    .filter((e) => e.type === 'gold_snapshot')
    .map((e) => Number(e.payload.gold ?? 0));
  const keptInterestCount = goldSnaps.filter((g) => g >= 40).length;
  const interestRatio = goldSnaps.length > 0 ? keptInterestCount / goldSnaps.length : 0.7;

  const levelEvents = input.events.filter((e) => e.type === 'level');
  let paceBonus = 20;
  for (const exp of EXPECTED_LEVEL_BY_STAGE) {
    const reached = levelEvents.some(
      (ev) => ev.stage >= exp.stage && Number(ev.payload.level ?? 0) >= exp.level,
    );
    if (!reached && input.finalLevel < exp.level) {
      paceBonus -= 4;
    }
  }
  const lastGold = goldSnaps[goldSnaps.length - 1] ?? 0;
  const deadGoldPenalty = lastGold >= 30 ? Math.min(20, Math.round((lastGold - 20) / 2)) : 0;
  const economyScore = Math.max(25, Math.min(100, Math.round(55 + interestRatio * 25 + paceBonus - deadGoldPenalty)));

  // 2. Comp axis
  let compScore = 72;
  let compVerdict = 'no-target-comp';
  if (input.targetComp) {
    const targetIds = new Set(input.targetComp.stages.final.units.map((u) => u.championId));
    const boardIds = input.finalBoard.map((b) => input.catalog.resolveChampion(b.championId)?.id ?? b.championId);
    const matched = boardIds.filter((id) => targetIds.has(id)).length;
    const hitRate = targetIds.size > 0 ? matched / Math.min(targetIds.size, Math.max(1, boardIds.length)) : 0.5;
    const carrySlots = input.targetComp.stages.final.units.filter((u) => u.role === 'carry');
    const carryHit = carrySlots.filter((cs) =>
      input.finalBoard.some((b) => b.championId === cs.championId && b.stars >= 2),
    ).length;
    compScore = Math.max(30, Math.min(100, Math.round(45 + hitRate * 40 + (carryHit > 0 ? 15 : 0))));
    compVerdict = hitRate >= 0.75 ? 'on-plan' : hitRate >= 0.5 ? 'partial-pivot' : 'off-plan';
  }

  // 3. Items axis
  let itemsScore = 75;
  let itemsVerdict = 'items-ok';
  const equipped = input.finalBoard.flatMap((u) => u.items);
  if (input.targetComp && equipped.length > 0) {
    const targetItems = new Set<string>([
      ...input.targetComp.coreItems,
      ...input.targetComp.stages.final.units.flatMap((u) => u.items),
    ]);
    const bisMatched = equipped.filter((id) => targetItems.has(id)).length;
    const ratio = bisMatched / Math.max(1, equipped.length);
    itemsScore = Math.max(35, Math.min(100, Math.round(50 + ratio * 50)));
    itemsVerdict = ratio >= 0.6 ? 'bis-complete' : 'slam-flex';
  }

  // 4. Augments axis
  const tierMap = { S: 95, A: 84, B: 72, C: 58 } as const;
  let augmentsScore = 74;
  if (input.augments.length > 0) {
    const sum = input.augments.reduce((acc, id) => {
      const aug = input.catalog.resolveAugment(id);
      if (!aug) return acc + 70;
      const tier = input.targetComp ? (aug.compTiers[input.targetComp.id] ?? aug.globalTier) : aug.globalTier;
      return acc + tierMap[tier];
    }, 0);
    augmentsScore = Math.round(sum / input.augments.length);
  }
  const augmentsVerdict = augmentsScore >= 85 ? 'augments-synergy' : 'augments-average';

  // 5. Balance axis
  const syntheticBalance = evaluateTeamBalance(
    {
      inMatch: false,
      gameMode: 'standard',
      phase: 'ended',
      stage: input.finalStage,
      player: { level: input.finalLevel, gold: lastGold, hp: 0, winStreak: 0, lossStreak: 0 },
      board: input.finalBoard.map((u) => ({
        championId: u.championId,
        stars: u.stars,
        row: null,
        col: null,
        items: u.items,
        temporaryLootItems: [],
      })),
      bench: [],
      ownedUnits: {},
      shop: [],
      itemBench: [],
      augments: { picked: input.augments, offered: [] },
      armoryChoices: [],
      carouselOffers: [],
      setMechanicCounters: {},
      unlockedChampionIds: [],
      recentOutcomes: [],
    },
    input.catalog,
  );
  const devFromHalf = Math.abs(syntheticBalance.tankShare - 0.5);
  const balanceScore = syntheticBalance.ready
    ? Math.max(40, Math.min(100, Math.round(98 - devFromHalf * 110)))
    : 68;

  const overallScore = Number(
    (
      economyScore * 0.22 +
      compScore * 0.28 +
      itemsScore * 0.2 +
      augmentsScore * 0.15 +
      balanceScore * 0.15
    ).toFixed(1),
  );

  return {
    overallScore,
    overallGrade: gradeFromScore(overallScore),
    dimensions: {
      economy: {
        score: economyScore,
        grade: gradeFromScore(economyScore),
        verdictCode: deadGoldPenalty >= 10 ? 'dead-gold' : interestRatio >= 0.6 ? 'kept-interest' : 'level-late',
        details: { interestRatio: Number(interestRatio.toFixed(2)), deadGoldPenalty, lastGold },
      },
      comp: {
        score: compScore,
        grade: gradeFromScore(compScore),
        verdictCode: compVerdict,
        details: { targetCompId: input.targetComp?.id ?? null },
      },
      items: {
        score: itemsScore,
        grade: gradeFromScore(itemsScore),
        verdictCode: itemsVerdict,
        details: { equippedCount: equipped.length },
      },
      augments: {
        score: augmentsScore,
        grade: gradeFromScore(augmentsScore),
        verdictCode: augmentsVerdict,
        details: { pickedCount: input.augments.length },
      },
      balance: {
        score: balanceScore,
        grade: gradeFromScore(balanceScore),
        verdictCode: syntheticBalance.status,
        details: { tankShare: syntheticBalance.tankShare },
      },
    },
  };
}
