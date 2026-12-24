import { z } from 'zod';
import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { CompTemplate, LiveMatchState } from '@core/schemas';
import { evaluateCraftSuggestions, withoutGlovesLoot } from './craft-engine';
import { evaluateFlexComps } from './flex-engine';
import { evaluateTeamBalance } from './team-balance-engine';

export const FEATURE_SCHEMA_VERSION = 'v1.1' as const;

export const BASE_STAGE_DMG = [2, 5, 8, 10, 12, 17] as const;

export const LEVEL_XP_TABLE: Record<number, number> = {
  1: 2,
  2: 2,
  3: 6,
  4: 10,
  5: 20,
  6: 36,
  7: 48,
  8: 68,
  9: 84,
  10: 0,
};

export const FEATURE_NAMES_V1_1 = [
  'stage_major',
  'stage_minor',
  'hp_norm',
  'gold',
  'interest_tier',
  'idle_gold',
  'level',
  'xp_to_next',
  'streak_signed',
  'losses_remaining',
  'shop_avg_cost',
  'shop_high_cost_cnt',
  'shop_slots_open',
  'hp_trend_recent',
  'component_count',
  'completed_items_count',
  'emblem_count',
  'has_antiheal',
  'has_shred_sunder',
  'aug_econ_cnt',
  'aug_combat_cnt',
  'aug_item_cnt',
  'top_comp_fit',
  'comp_fit_gap',
] as const;

export const CompCandidateSummarySchema = z.object({
  compId: z.string(),
  compName: z.string(),
  score: z.number(),
});
export type CompCandidateSummary = z.infer<typeof CompCandidateSummarySchema>;

export const MatchFeatureVectorSchema = z.object({
  schemaVersion: z.literal(FEATURE_SCHEMA_VERSION).default(FEATURE_SCHEMA_VERSION),
  stageMajor: z.number().int().min(1).max(10),
  stageMinor: z.number().int().min(1).max(7),
  hp: z.number().min(0).max(100),
  gold: z.number().int().min(0),
  level: z.number().int().min(1).max(10),
  xpToNext: z.number().int().min(0),
  streak: z.number().int(),
  idleGold: z.number().int().min(0).max(9),
  approxSurvivors: z.number().min(0),
  damagePerLoss: z.number().positive(),
  lossesRemaining: z.number().nonnegative(),
  isHpCritical: z.boolean(),
  isStage5Cliff: z.boolean(),
  pairCount: z.number().int().min(0),
  tankShare: z.number().min(0).max(1),
  craftableCount: z.number().int().min(0),
  emblemCount: z.number().int().min(0),
  shopAvgCost: z.number().min(0),
  shopHighCostCount: z.number().int().min(0).max(5),
  shopSlotsOpen: z.number().int().min(0).max(5),
  hpTrendRecent: z.number().finite(),
  hasAntiHeal: z.boolean(),
  hasShredOrSunder: z.boolean(),
  missingAntiHealBeforeStage5: z.boolean(),
  missingShredBeforeStage5: z.boolean(),
  compCandidates: z.array(CompCandidateSummarySchema).max(5),
  vector24: z.array(z.number().finite()).length(24),
});
export type MatchFeatureVector = z.infer<typeof MatchFeatureVectorSchema>;

export type TempoGameplan =
  | 'TEMPO_PUSH'
  | 'FAST_8_ECON'
  | 'REROLL_CARRY'
  | 'STABILIZE_ROLL_DOWN'
  | 'LOSS_STREAK_OPEN'
  | 'FLEX_PIVOT';

export interface TempoAdvisorResult {
  gameplan: TempoGameplan;
  probabilities: Record<TempoGameplan, number>;
  targetGoldFloor: number;
  riskScore: number;
  reasons: string[];
}

const ANTI_HEAL_PATTERN = /(Morellonomicon|Sunfire|RedBuff|Giáp Lửa|Quỷ Thư|Bùa Đỏ)/i;
const SHRED_SUNDER_PATTERN = /(LastWhisper|Evenshroud|IonicSpark|StatikkShiv|Cung Xanh|Giáp Vai|Nỏ Sét|Dao Điện)/i;

function parseStageTuple(stage: string): [number, number] {
  const m = /^(\d+)-(\d+)$/.exec(stage.trim());
  if (!m) return [2, 1];
  return [Math.max(1, Number(m[1])), Math.max(1, Math.min(7, Number(m[2])))];
}

function getBaseStageDamage(stageMajor: number): number {
  if (stageMajor <= 2) return BASE_STAGE_DMG[0];
  if (stageMajor === 3) return BASE_STAGE_DMG[1];
  if (stageMajor === 4) return BASE_STAGE_DMG[2];
  if (stageMajor === 5) return BASE_STAGE_DMG[3];
  if (stageMajor === 6) return BASE_STAGE_DMG[4];
  return BASE_STAGE_DMG[5];
}

function estimateApproxSurvivors(stageMajor: number): number {
  if (stageMajor <= 2) return 2;
  if (stageMajor === 3) return 3;
  if (stageMajor === 4) return 4;
  return 5;
}

export function buildMatchFeatureVector(
  state: LiveMatchState,
  pinnedComp: CompTemplate | null,
  catalog: StaticCatalog,
  recentHpDelta = 0,
): MatchFeatureVector {
  const [stageMajor, stageMinor] = parseStageTuple(state.stage);
  const hp = Math.max(0, Math.min(100, state.player.hp));
  const gold = Math.max(0, state.player.gold);
  const level = Math.max(1, Math.min(10, state.player.level));
  const xpToNext =
    state.player.xp && state.player.xp.max > 0 && state.player.xp.max >= state.player.xp.current
      ? state.player.xp.max - state.player.xp.current
      : (LEVEL_XP_TABLE[level] ?? 0);

  const streak =
    state.player.winStreak > 0
      ? state.player.winStreak
      : state.player.lossStreak > 0
        ? -state.player.lossStreak
        : 0;
  const idleGold = gold % 10;
  const interestTier = Math.min(5, Math.floor(gold / 10));

  const approxSurvivors = estimateApproxSurvivors(stageMajor);
  const damagePerLoss = getBaseStageDamage(stageMajor) + approxSurvivors;
  const lossesRemaining = Number((hp / Math.max(1, damagePerLoss)).toFixed(2));
  const isHpCritical = hp < 30 || lossesRemaining <= 2;
  const isStage5Cliff = stageMajor >= 5;

  const balance = evaluateTeamBalance(state, catalog, pinnedComp);
  const craft = evaluateCraftSuggestions(state, pinnedComp, catalog);

  // Pair counting across ownedUnits + board/bench
  const unitCounts = new Map<string, number>();
  for (const [cid, entry] of Object.entries(state.ownedUnits)) {
    const baseId = catalog.resolveChampion(cid)?.id ?? cid;
    unitCounts.set(baseId, Math.max(unitCounts.get(baseId) ?? 0, entry.count));
  }
  for (const unit of [...state.board, ...state.bench]) {
    const baseId = catalog.resolveChampion(unit.championId)?.id ?? unit.championId;
    const add = unit.stars >= 2 ? 3 : 1;
    unitCounts.set(baseId, (unitCounts.get(baseId) ?? 0) + add);
  }
  let pairCount = 0;
  for (const cnt of unitCounts.values()) {
    if (cnt === 2 || (cnt > 3 && cnt < 9 && cnt % 3 === 2)) {
      pairCount += 1;
    }
  }

  const equippedIds: string[] = [];
  let emblemCount = 0;

  for (const unit of state.board) {
    const cleanItems = withoutGlovesLoot(unit).kept;
    for (const rawItem of cleanItems) {
      const resolved = catalog.resolveItem(rawItem);
      const itemId = resolved?.id ?? rawItem;
      if (resolved?.category === 'emblem' || /(Emblem|Ấn\b)/i.test(itemId)) {
        emblemCount += 1;
      } else {
        equippedIds.push(itemId);
      }
    }
  }

  const allCheckedItems = [
    ...equippedIds,
    ...state.itemBench.map((i) => i.itemId),
    ...craft.craftableNow.map((c) => c.itemId),
  ];
  const hasAntiHeal = allCheckedItems.some((id) => {
    const item = catalog.resolveItem(id);
    const label = `${id} ${item?.name.vi ?? ''} ${item?.name.en ?? ''}`;
    return ANTI_HEAL_PATTERN.test(label);
  });
  const hasShredOrSunder = allCheckedItems.some((id) => {
    const item = catalog.resolveItem(id);
    const label = `${id} ${item?.name.vi ?? ''} ${item?.name.en ?? ''}`;
    return SHRED_SUNDER_PATTERN.test(label);
  });
  const missingAntiHealBeforeStage5 = stageMajor >= 4 && !hasAntiHeal;
  const missingShredBeforeStage5 = stageMajor >= 4 && !hasShredOrSunder;

  const componentIds: string[] = [];
  let completedBenchCount = 0;
  for (const entry of state.itemBench) {
    const resolved = catalog.resolveItem(entry.itemId);
    const cat = resolved?.category;
    for (let k = 0; k < entry.count; k += 1) {
      if (cat === 'emblem' || /(Emblem|Ấn\b)/i.test(resolved?.id ?? entry.itemId)) {
        emblemCount += 1;
      } else if (cat === 'completed' || cat === 'artifact' || cat === 'radiant') {
        completedBenchCount += 1;
        equippedIds.push(resolved?.id ?? entry.itemId);
      } else if (cat === 'component' || !resolved) {
        componentIds.push(resolved?.id ?? entry.itemId);
      }
    }
  }

  const componentCount = componentIds.length;
  const completedItemsCount = equippedIds.length + completedBenchCount;

  // Augment category counts (economy / combat / item)
  let augEconCnt = 0;
  let augCombatCnt = 0;
  let augItemCnt = 0;
  for (const aid of state.augments.picked) {
    const aug = catalog.resolveAugment(aid);
    const desc = `${aid} ${aug?.name.en ?? ''} ${aug?.name.vi ?? ''}`;
    if (/(Rich|Gold|Trade|Level|Patience|Spoils|Econ|Lợi Tức|Kinh Tế|Vàng|Thăng Cấp)/i.test(desc)) {
      augEconCnt += 1;
    } else if (/(GrabBag|Pandora|Artifact|Component|Anvil|Item|Túi Đồ|Rèn|Trang Bị)/i.test(desc)) {
      augItemCnt += 1;
    } else {
      augCombatCnt += 1;
    }
  }

  const flexRankings = evaluateFlexComps(
    {
      equippedItems: equippedIds,
      componentIds,
      championIds: [...unitCounts.keys()],
      augmentIds: state.augments.picked,
      gold,
      stage: state.stage,
    },
    catalog,
  );
  const compCandidates = flexRankings.slice(0, 3).map((r) => ({
    compId: r.compId,
    compName: r.compName,
    score: r.totalScore,
  }));
  const topCompFit = Number(((flexRankings[0]?.totalScore ?? 0) / 100).toFixed(4));
  const secondCompFit = Number(((flexRankings[1]?.totalScore ?? 0) / 100).toFixed(4));
  const compFitGap = Number((topCompFit - secondCompFit).toFixed(4));

  const validShopCosts: number[] = [];
  let shopHighCostCount = 0;
  let shopSlotsOpen = 0;
  for (const slot of state.shop) {
    if (!slot.sold && slot.championId) {
      shopSlotsOpen += 1;
      if (typeof slot.cost === 'number' && slot.cost > 0) {
        validShopCosts.push(slot.cost);
        if (slot.cost >= 4) shopHighCostCount += 1;
      }
    }
  }
  const shopAvgCost =
    validShopCosts.length > 0
      ? Number((validShopCosts.reduce((a, b) => a + b, 0) / validShopCosts.length).toFixed(4))
      : 0;
  const hpTrendRecent = Number((Number.isFinite(recentHpDelta) ? recentHpDelta : 0).toFixed(4));

  const vector24: number[] = [
    stageMajor,
    stageMinor,
    Number((hp / 100).toFixed(4)),
    gold,
    interestTier,
    idleGold,
    level,
    xpToNext,
    streak,
    lossesRemaining,
    shopAvgCost,
    shopHighCostCount,
    shopSlotsOpen,
    hpTrendRecent,
    componentCount,
    completedItemsCount,
    emblemCount,
    hasAntiHeal ? 1 : 0,
    hasShredOrSunder ? 1 : 0,
    augEconCnt,
    augCombatCnt,
    augItemCnt,
    topCompFit,
    compFitGap,
  ];

  return MatchFeatureVectorSchema.parse({
    schemaVersion: FEATURE_SCHEMA_VERSION,
    stageMajor,
    stageMinor,
    hp,
    gold,
    level,
    xpToNext,
    streak,
    idleGold,
    approxSurvivors,
    damagePerLoss,
    lossesRemaining,
    isHpCritical,
    isStage5Cliff,
    pairCount,
    tankShare: balance.tankShare,
    craftableCount: craft.craftableNow.length,
    emblemCount,
    shopAvgCost,
    shopHighCostCount,
    shopSlotsOpen,
    hpTrendRecent,
    hasAntiHeal,
    hasShredOrSunder,
    missingAntiHealBeforeStage5,
    missingShredBeforeStage5,
    compCandidates,
    vector24,
  });
}

function normalizeProbs(scores: Record<TempoGameplan, number>): Record<TempoGameplan, number> {
  const keys = Object.keys(scores) as TempoGameplan[];
  const total = Math.max(1e-6, keys.reduce((acc, k) => acc + Math.max(0.01, scores[k]), 0));
  const out = {} as Record<TempoGameplan, number>;
  for (const k of keys) {
    out[k] = Number((Math.max(0.01, scores[k]) / total).toFixed(4));
  }
  return out;
}

export function evaluateTempoAdvisor(features: MatchFeatureVector): TempoAdvisorResult {
  const scores: Record<TempoGameplan, number> = {
    TEMPO_PUSH: 0.12,
    FAST_8_ECON: 0.25,
    REROLL_CARRY: 0.12,
    STABILIZE_ROLL_DOWN: 0.10,
    LOSS_STREAK_OPEN: 0.08,
    FLEX_PIVOT: 0.12,
  };
  const reasons: string[] = [];

  if (features.isHpCritical || features.lossesRemaining <= 2) {
    scores.STABILIZE_ROLL_DOWN += 0.72;
    scores.FAST_8_ECON = 0.02;
    scores.LOSS_STREAK_OPEN = 0.01;
    reasons.push(
      `Báo động máu (${features.hp} HP, còn ~${features.lossesRemaining.toFixed(1)} trận thua): dừng giữ tiền, roll ổn định bàn ngay.`,
    );
  } else if (features.isStage5Cliff && features.gold >= 35 && features.hp < 55) {
    scores.STABILIZE_ROLL_DOWN += 0.55;
    reasons.push('Vách đá Stage 5: xả tiền nâng cấp/roll ngay thay vì giữ 50g.');
  }

  if (!features.isHpCritical && features.streak <= -3 && features.stageMajor <= 3 && features.hp >= 48) {
    scores.LOSS_STREAK_OPEN += 0.58;
    reasons.push(`Đang chuỗi thua (${Math.abs(features.streak)}): giữ mốc 50g đánh Fast 8 / nổ hũ.`);
  }

  if (features.streak >= 3 && features.gold >= 20 && !features.isHpCritical) {
    scores.TEMPO_PUSH += 0.52;
    reasons.push(`Chuỗi thắng ${features.streak}: đẩy cấp giữ nhịp thắng & bảo vệ chuỗi.`);
  }

  if (features.pairCount >= 2 && features.level <= 6 && !features.isHpCritical) {
    scores.REROLL_CARRY += 0.48;
    reasons.push(`Có ${features.pairCount} đôi trên bàn/ghế: cân nhắc slow-roll 3★ tại mốc 50g.`);
  }

  const gap = features.vector24[23] ?? 0;
  if (gap < 0.06 && features.compCandidates.length >= 2 && !features.isHpCritical) {
    scores.FLEX_PIVOT += 0.42;
    reasons.push('Độ khớp 2 bài top xấp xỉ nhau: giữ thế Flex mở đường xoay bài.');
  }

  if (features.idleGold > 0) {
    reasons.push(`Idle Gold: ${features.idleGold}g có thể mua tướng/lẻ không mất lãi.`);
  }
  if (features.missingAntiHealBeforeStage5) {
    reasons.push('Cảnh báo: Thiếu trang bị Giảm hồi máu trước Stage 5.');
  }
  if (features.missingShredBeforeStage5) {
    reasons.push('Cảnh báo: Thiếu trang bị Xuyên giáp / Kháng phép trước Stage 5.');
  }

  const probs = normalizeProbs(scores);
  const gameplan = (Object.entries(probs) as Array<[TempoGameplan, number]>).sort((a, b) => b[1] - a[1])[0][0];

  let targetGoldFloor = 50;
  if (gameplan === 'STABILIZE_ROLL_DOWN') {
    targetGoldFloor = features.hp < 20 || features.lossesRemaining <= 1.5 ? 0 : 10;
  } else if (gameplan === 'TEMPO_PUSH' || gameplan === 'FLEX_PIVOT') {
    targetGoldFloor = 32;
  }

  const riskRaw = Math.max(0.05, Math.min(0.98, 1 - Math.min(1, features.lossesRemaining / 6)));
  const riskScore = Number(riskRaw.toFixed(3));

  return {
    gameplan,
    probabilities: probs,
    targetGoldFloor,
    riskScore,
    reasons,
  };
}
