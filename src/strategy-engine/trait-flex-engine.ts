import type { StaticCatalog } from '@core/catalog/static-catalog';
import { encodeTeamPlannerCode } from '@core/codec/team-planner';
import type { Champion, CompTemplate, TierRank, Trait } from '@core/schemas';
import {
  isChampionUnlockEligible,
  isWithinLevelHardCap,
  LEVEL_COST_BUDGET,
  normalizeFlexTargetLevel,
  scoreUnitQualityByLevel,
  type FlexTargetLevel,
  type LevelBudgetStats,
} from './level-cost-budget';
import { evaluateTraitActivation, type TraitActivationSummary } from './smeech-unlock-solver';
import { evaluateBoardBalance } from './team-balance-engine';

export interface IgnoredEmblemInfo {
  emblemId: string;
  traitId: string;
  traitName: string;
  reason: string;
}

export interface EmblemSubsetEvaluation {
  usedEmblems: string[];
  ignoredEmblems: IgnoredEmblemInfo[];
  roleTags: Array<'slot_saver' | 'vertical_booster' | 'splash'>;
  compatibilityScore: number;
}

export interface TraitFlexInput {
  targetLevel: FlexTargetLevel;
  /** Optional target count of active non-unique traits (0 = auto-optimize, 1..13). */
  targetTraits?: number;
  coreUnits: string[];
  lockedUnits?: string[];
  currentBoard?: string[];
  benchUnits?: string[];
  emblems?: string[];
  items?: string[];
  collabRoster?: string[];
  unlockedChampionIds?: string[];
  requireCollabCount?: 0 | 3 | 5;
  metaComps?: CompTemplate[];
  currentLevel?: number;
  maxSwaps?: number;
}

export interface TraitFlexBoardSuggestion {
  rank: number;
  targetLevel: FlexTargetLevel;
  championIds: string[];
  addedChampionIds: string[];
  activeTraits: TraitActivationSummary[];
  activeNonUniqueCount: number;
  collabCount: number;
  orphanTraitCount: number;
  tankShare: number;
  balanceStatus: 'balanced' | 'low-tank' | 'low-dame';
  synergyScore: number;
  score: number;
  sourceType: 'meta_anchored' | 'pure_flex';
  anchorCompId?: string;
  anchorCompName?: string;
  anchorTier?: TierRank;
  usedEmblems: string[];
  ignoredEmblems: IgnoredEmblemInfo[];
  modificationsFromMeta?: {
    droppedFromMeta: string[];
    addedOverMeta: string[];
  };
  levelBudgetStats: LevelBudgetStats;
  teamPlannerCode: string;
}

export type TraitFlexSolution = TraitFlexBoardSuggestion;

const STYLE_WEIGHT: Record<TraitActivationSummary['activeStyle'], number> = {
  off: 0,
  unique: 6,
  bronze: 10,
  silver: 20,
  gold: 34,
  chromatic: 48,
};

const TIER_BASE_POWER: Record<TierRank, number> = {
  S: 44,
  A: 34,
  B: 23,
  C: 14,
};

interface IndexedChampEntry {
  idx: number;
  id: string;
  champ: Champion;
  cost: number;
  tankW: number;
  isCollabIntrinsic: boolean;
  traitIdxs: number[];
  nonUniqueLowCount: number;
}

interface FlexCatalogIndex {
  T: number;
  traits: Trait[];
  traitIdxById: Map<string, number>;
  traitIsUnique: Uint8Array;
  traitIsStars: Uint8Array;
  traitMinReq: Int16Array;
  traitBps: Array<Array<{ min: number; weight: number; style: TraitActivationSummary['activeStyle'] }>>;
  collabTraitIdx: number;
  champs: IndexedChampEntry[];
  champById: Map<string, IndexedChampEntry>;
  emblemTraitIdxById: Map<string, { traitIdx: number; traitId: string; traitName: string }>;
}

const catalogIndexCache = new WeakMap<StaticCatalog, FlexCatalogIndex>();

function tankWeight(c: Champion): number {
  if (c.role === 'Tank') return 1.0;
  if (c.role === 'Fighter') return 0.5;
  return 0.0;
}

function getCatalogIndex(catalog: StaticCatalog): FlexCatalogIndex {
  const cached = catalogIndexCache.get(catalog);
  if (cached && cached.champs.length === catalog.champions.length && cached.T === catalog.traits.length) {
    return cached;
  }

  const traits = catalog.traits;
  const T = traits.length;
  const traitIdxById = new Map<string, number>();
  const traitIsUnique = new Uint8Array(T);
  const traitIsStars = new Uint8Array(T);
  const traitMinReq = new Int16Array(T);
  const traitBps: FlexCatalogIndex['traitBps'] = [];
  let collabTraitIdx = -1;

  for (let i = 0; i < T; i += 1) {
    const tr = traits[i];
    traitIdxById.set(tr.id, i);
    const validBps = tr.breakpoints
      .filter((b) => b.min >= 1)
      .sort((a, b) => a.min - b.min)
      .map((b) => ({ min: b.min, weight: STYLE_WEIGHT[b.style] ?? 0, style: b.style }));
    const minReq = validBps[0]?.min ?? 0;
    traitMinReq[i] = minReq;
    traitIsUnique[i] = tr.type === 'unique' || validBps.length === 0 ? 1 : 0;
    traitIsStars[i] = tr.countMode === 'stars' ? 1 : 0;
    traitBps.push(validBps);
    if (collabTraitIdx === -1 && /collab/i.test(`${tr.id} ${tr.name.en} ${tr.name.vi}`)) {
      collabTraitIdx = i;
    }
  }

  const champs: IndexedChampEntry[] = [];
  const champById = new Map<string, IndexedChampEntry>();
  for (let i = 0; i < catalog.champions.length; i += 1) {
    const ch = catalog.champions[i];
    const traitIdxs: number[] = [];
    let isCollabIntrinsic = false;
    let nonUniqueLowCount = 0;
    for (const rawT of ch.traits) {
      const tr = catalog.resolveTrait(rawT);
      if (!tr) continue;
      const ti = traitIdxById.get(tr.id);
      if (ti === undefined || traitIdxs.includes(ti)) continue;
      traitIdxs.push(ti);
      if (ti === collabTraitIdx) isCollabIntrinsic = true;
      if (!traitIsUnique[ti] && traitMinReq[ti] >= 1 && traitMinReq[ti] <= 3) {
        nonUniqueLowCount += 1;
      }
    }
    const entry: IndexedChampEntry = {
      idx: i,
      id: ch.id,
      champ: ch,
      cost: ch.cost,
      tankW: tankWeight(ch),
      isCollabIntrinsic,
      traitIdxs,
      nonUniqueLowCount,
    };
    champs.push(entry);
    champById.set(ch.id, entry);
  }

  const emblemTraitIdxById = new Map<string, { traitIdx: number; traitId: string; traitName: string }>();
  for (const item of catalog.items) {
    if (item.category !== 'emblem') continue;
    const tr = catalog.getTraitForEmblem(item.id);
    if (!tr) continue;
    const ti = traitIdxById.get(tr.id);
    if (ti === undefined) continue;
    emblemTraitIdxById.set(item.id, {
      traitIdx: ti,
      traitId: tr.id,
      traitName: tr.name.vi || tr.name.en,
    });
  }

  const index: FlexCatalogIndex = {
    T,
    traits,
    traitIdxById,
    traitIsUnique,
    traitIsStars,
    traitMinReq,
    traitBps,
    collabTraitIdx,
    champs,
    champById,
    emblemTraitIdxById,
  };
  catalogIndexCache.set(catalog, index);
  return index;
}

function resolveEmblemInfo(
  emblemRaw: string,
  catalog: StaticCatalog,
  idx: FlexCatalogIndex,
): { emblemId: string; traitIdx: number; traitId: string; traitName: string } | null {
  const direct = idx.emblemTraitIdxById.get(emblemRaw);
  if (direct) return { emblemId: emblemRaw, ...direct };
  const resolvedItem = catalog.resolveItem(emblemRaw);
  if (resolvedItem) {
    const byId = idx.emblemTraitIdxById.get(resolvedItem.id);
    if (byId) return { emblemId: resolvedItem.id, ...byId };
  }
  const tr = catalog.getTraitForEmblem(emblemRaw) ?? catalog.resolveTrait(emblemRaw);
  if (!tr) return null;
  const ti = idx.traitIdxById.get(tr.id);
  if (ti === undefined) return null;
  return {
    emblemId: resolvedItem?.id ?? emblemRaw,
    traitIdx: ti,
    traitId: tr.id,
    traitName: tr.name.vi || tr.name.en,
  };
}

function resolveUniqueChampsIndexed(
  ids: string[],
  catalog: StaticCatalog,
  idx: FlexCatalogIndex,
): IndexedChampEntry[] {
  const seen = new Set<string>();
  const out: IndexedChampEntry[] = [];
  for (const raw of ids) {
    const direct = idx.champById.get(raw);
    const entry =
      direct ??
      (() => {
        const ch = catalog.resolveChampion(raw);
        return ch ? idx.champById.get(ch.id) : undefined;
      })();
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(entry);
  }
  return out;
}

function isLegalWithCap(
  entry: IndexedChampEntry,
  ownedSet: Set<string>,
  curUnowned5: number,
  curUnowned4: number,
  budgetMax5: number,
  budgetMax4: number,
): boolean {
  if (ownedSet.has(entry.id)) return true;
  if (entry.cost >= 5) return curUnowned5 + 1 <= budgetMax5;
  if (entry.cost === 4) return curUnowned4 + 1 <= budgetMax4;
  return true;
}

/**
 * Generates and scores flexible emblem subsets for a given meta comp.
 * Supports duplicate emblems (multiset dedup) and never penalizes dropping dead emblems.
 */
export function evaluateEmblemSubsetsForComp(
  comp: CompTemplate,
  emblems: string[],
  targetLevel: FlexTargetLevel,
  catalog: StaticCatalog,
): EmblemSubsetEvaluation[] {
  const idx = getCatalogIndex(catalog);
  const resolvedEmblems = emblems
    .map((e) => resolveEmblemInfo(e, catalog, idx))
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (resolvedEmblems.length === 0) {
    return [{ usedEmblems: [], ignoredEmblems: [], roleTags: [], compatibilityScore: 0 }];
  }

  // Count trait presence in comp's final board
  const compTraitCounts = new Int16Array(idx.T);
  const compChamps = resolveUniqueChampsIndexed(
    comp.stages.final.units.map((u) => u.championId),
    catalog,
    idx,
  );
  for (const ch of compChamps) {
    for (const ti of ch.traitIdxs) {
      compTraitCounts[ti] += 1;
    }
  }

  // Classify each emblem individually against comp C
  const classifyOne = (
    em: NonNullable<ReturnType<typeof resolveEmblemInfo>>,
  ): { tag: 'slot_saver' | 'vertical_booster' | 'splash' | 'dead'; score: number; reason: string } => {
    const cnt = compTraitCounts[em.traitIdx];
    const bps = idx.traitBps[em.traitIdx];
    const minReq = idx.traitMinReq[em.traitIdx];

    if (idx.traitIsUnique[em.traitIdx] || bps.length === 0) {
      return {
        tag: 'dead',
        score: -4,
        reason: 'Tộc/hệ duy nhất không thể tối ưu bằng Ấn',
      };
    }

    // Check if adding +1 hits a higher breakpoint immediately
    let curStyleIdx = -1;
    let nextStyleIdx = -1;
    for (let i = 0; i < bps.length; i += 1) {
      if (cnt >= bps[i].min) curStyleIdx = i;
      if (cnt + 1 >= bps[i].min) nextStyleIdx = i;
    }

    if (nextStyleIdx > curStyleIdx) {
      const hitStyle = bps[nextStyleIdx].style;
      const isHigh = hitStyle === 'gold' || hitStyle === 'chromatic';
      if (cnt >= 2) {
        return {
          tag: 'vertical_booster',
          score: isHigh ? 36 : 24,
          reason: '',
        };
      }
      if (cnt === 1) {
        return {
          tag: 'splash',
          score: 18,
          reason: '',
        };
      }
    }

    if (cnt >= 2) {
      // Slot-saver: lets us cut a weak 1-2 cost unit of the same trait while keeping breakpoint
      return {
        tag: 'slot_saver',
        score: targetLevel >= 8 ? 16 : 12,
        reason: '',
      };
    }

    if (cnt === 1) {
      // One away from next breakpoint?
      const neededForNext = bps.find((b) => b.min > cnt)?.min ?? minReq;
      if (neededForNext - (cnt + 1) <= 1) {
        return {
          tag: 'splash',
          score: 10,
          reason: '',
        };
      }
      return {
        tag: 'dead',
        score: -1,
        reason: 'Không đủ mốc kích hoạt nhanh, giữ lại dễ phá khung meta',
      };
    }

    return {
      tag: 'dead',
      score: -6,
      reason: 'Cần thay ≥2 ô ngoài khung meta, giảm sức mạnh giao tranh',
    };
  };

  // Pre-score & cap to top 4 emblems before generating subsets (max 15 non-empty + 1 empty)
  const annotated = resolvedEmblems
    .map((em, origIdx) => ({ em, origIdx, info: classifyOne(em) }))
    .sort((a, b) => b.info.score - a.info.score || a.origIdx - b.origIdx);

  const considered = annotated.slice(0, 4);
  const autoDropped = annotated.slice(4);

  const seenKeys = new Set<string>();
  const subsets: EmblemSubsetEvaluation[] = [];

  // Always include 0-emblem baseline
  subsets.push({
    usedEmblems: [],
    ignoredEmblems: annotated.map((a) => ({
      emblemId: a.em.emblemId,
      traitId: a.em.traitId,
      traitName: a.em.traitName,
      reason: a.info.reason || 'Giữ nguyên khung bài meta tối ưu nhất mà không cần ép Ấn',
    })),
    roleTags: [],
    compatibilityScore: 0,
  });

  const n = considered.length;
  const maxMask = 1 << n;
  for (let mask = 1; mask < maxMask; mask += 1) {
    const used: typeof considered = [];
    const ignored: typeof considered = [...autoDropped];
    for (let i = 0; i < n; i += 1) {
      if ((mask & (1 << i)) !== 0) used.push(considered[i]);
      else ignored.push(considered[i]);
    }
    const multisetKey = used
      .map((u) => u.em.traitId)
      .sort()
      .join('|');
    if (seenKeys.has(multisetKey)) continue;
    seenKeys.add(multisetKey);

    // Evaluate combined trait-count effect for this multiset
    const simCounts = compTraitCounts.slice();
    let compat = 0;
    const roleSet = new Set<'slot_saver' | 'vertical_booster' | 'splash'>();
    for (const u of used) {
      const ti = u.em.traitIdx;
      const before = simCounts[ti];
      simCounts[ti] += 1;
      const bps = idx.traitBps[ti];
      let beforeBp = -1;
      let afterBp = -1;
      for (let bi = 0; bi < bps.length; bi += 1) {
        if (before >= bps[bi].min) beforeBp = bi;
        if (simCounts[ti] >= bps[bi].min) afterBp = bi;
      }
      if (afterBp > beforeBp) {
        compat += before >= 2 ? 26 : 16;
        const st = bps[afterBp].style;
        if (st === 'gold' || st === 'chromatic') compat += 14;
        roleSet.add(before >= 2 ? 'vertical_booster' : 'splash');
      } else if (before >= 2) {
        compat += 10;
        roleSet.add('slot_saver');
      } else if (u.info.tag === 'dead') {
        compat -= 10;
      } else {
        compat += 2;
        roleSet.add('splash');
      }
    }

    subsets.push({
      usedEmblems: used.map((u) => u.em.emblemId),
      ignoredEmblems: ignored.map((ig) => ({
        emblemId: ig.em.emblemId,
        traitId: ig.em.traitId,
        traitName: ig.em.traitName,
        reason: ig.info.reason || 'Bỏ qua Ấn lạc quẻ để giữ khung meta mạnh hơn',
      })),
      roleTags: [...roleSet],
      compatibilityScore: compat,
    });
  }

  return subsets.sort((a, b) => b.compatibilityScore - a.compatibilityScore);
}

export function solveTraitFlexBoard(
  input: TraitFlexInput,
  catalog: StaticCatalog,
): TraitFlexBoardSuggestion[] {
  const idx = getCatalogIndex(catalog);
  const targetLevel = normalizeFlexTargetLevel(input.targetLevel);
  const budget = LEVEL_COST_BUDGET[targetLevel];
  const targetTraits = Math.max(0, Math.min(13, Math.floor(input.targetTraits ?? 0)));
  const maxEditsAllowed = Math.max(0, Math.min(3, Math.floor(input.maxSwaps ?? 3)));
  const metaComps = input.metaComps ?? catalog.comps;
  const currentLevel = input.currentLevel ?? targetLevel;

  const emblems = input.emblems ?? [];
  const resolvedEmblemsAll = emblems
    .map((e) => resolveEmblemInfo(e, catalog, idx))
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const collabIdSet = new Set(
    resolveUniqueChampsIndexed(input.collabRoster ?? [], catalog, idx).map((c) => c.id),
  );
  const unlockedSet = new Set(
    (input.unlockedChampionIds ?? []).map((id) => catalog.resolveChampion(id)?.id ?? id),
  );
  const lockedEntries = resolveUniqueChampsIndexed(
    input.lockedUnits ?? input.coreUnits,
    catalog,
    idx,
  ).slice(0, targetLevel);
  const lockedSet = new Set(lockedEntries.map((e) => e.id));

  const ownedEntries = resolveUniqueChampsIndexed(
    [
      ...(input.currentBoard ?? []),
      ...(input.benchUnits ?? []),
      ...(input.lockedUnits ?? []),
      ...input.coreUnits,
    ],
    catalog,
    idx,
  );
  const ownedSet = new Set(ownedEntries.map((e) => e.id));
  const currentBoardSet = new Set(
    resolveUniqueChampsIndexed(input.currentBoard ?? input.coreUnits, catalog, idx).map((e) => e.id),
  );

  const heldItemSet = new Set(
    (input.items ?? []).map((raw) => catalog.resolveItem(raw)?.id ?? raw).filter(Boolean),
  );

  const requireCollabCount: 0 | 3 | 5 =
    input.requireCollabCount !== undefined
      ? input.requireCollabCount
      : collabIdSet.size >= 3
        ? targetLevel >= 9 && collabIdSet.size >= 5
          ? 5
          : 3
        : 0;

  const isCollabEntry = (entry: IndexedChampEntry): boolean =>
    entry.isCollabIntrinsic || collabIdSet.has(entry.id);

  // Legal candidate pool respecting unlock rules & requiredLevel
  const legalChamps = idx.champs.filter((entry) => {
    if (/baronnashor/i.test(entry.id)) return false;
    return isChampionUnlockEligible(entry.champ, targetLevel, ownedSet, unlockedSet);
  });

  // Precompute integer flag arrays for zero-hashing checks in hot loops
  const numChamps = idx.champs.length;
  const ownedFlags = new Uint8Array(numChamps);
  const lockedFlags = new Uint8Array(numChamps);
  const boardFlags = new Uint8Array(numChamps);
  for (const e of ownedEntries) ownedFlags[e.idx] = 1;
  for (const e of lockedEntries) lockedFlags[e.idx] = 1;
  for (const e of resolveUniqueChampsIndexed(input.currentBoard ?? input.coreUnits, catalog, idx)) {
    boardFlags[e.idx] = 1;
  }

  // Precompute reusable typed arrays (zero allocations per candidate eval)
  const scratch = new Uint8Array(idx.T);
  const verticalFlags = new Uint8Array(idx.T);
  const activeFlags = new Uint8Array(idx.T);

  const unitQualityTable = (cost: number): number => {
    if (cost >= 7) return scoreUnitQualityByLevel(7, targetLevel);
    if (cost >= 5) return scoreUnitQualityByLevel(5, targetLevel);
    return scoreUnitQualityByLevel(cost, targetLevel);
  };

  const evalBoardUnified = (
    entries: IndexedChampEntry[],
    usedEmblemInfos: Array<NonNullable<ReturnType<typeof resolveEmblemInfo>>>,
    metaAnchorPower: number,
    editDistanceFromMeta: number,
  ): {
    totalScore: number;
    synergyScore: number;
    activeNonUnique: number;
    collabCount: number;
    orphanCount: number;
    oneAwayCount: number;
    tankShare: number;
    balanceStatus: 'balanced' | 'low-tank' | 'low-dame';
    activeFlagsCopy?: Uint8Array;
  } => {
    scratch.fill(0);
    verticalFlags.fill(0);
    activeFlags.fill(0);
    let collabCount = 0;
    let unitQuality = 0;
    let transitionCost = 0;
    let tankSum = 0;
    let offenseSum = 0;

    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i];
      const isOwned = ownedFlags[e.idx] === 1;
      const starScale = isOwned ? 1.2 : 1.0;
      const tIdxs = e.traitIdxs;
      for (let k = 0; k < tIdxs.length; k += 1) {
        const ti = tIdxs[k];
        scratch[ti] += idx.traitIsStars[ti] && isOwned ? 2 : 1;
      }
      if (isCollabEntry(e)) {
        if (idx.collabTraitIdx >= 0 && !tIdxs.includes(idx.collabTraitIdx)) {
          scratch[idx.collabTraitIdx] += 1;
        }
        collabCount += 1;
      }
      tankSum += e.tankW * starScale;
      offenseSum += (1 - e.tankW) * starScale;
      unitQuality += unitQualityTable(e.cost);
      if (!isOwned) {
        const oddsPenalty =
          e.cost >= 5 && currentLevel <= 8 ? 2.4 : e.cost === 4 && currentLevel <= 7 ? 1.8 : 1.0;
        transitionCost += e.cost * oddsPenalty * 0.55;
      } else if (boardFlags[e.idx] === 0) {
        transitionCost += 0.4;
      }
    }

    for (let i = 0; i < usedEmblemInfos.length; i += 1) {
      const ti = usedEmblemInfos[i].traitIdx;
      scratch[ti] += 1;
      if (ti === idx.collabTraitIdx) collabCount += 1;
    }

    let synergyScore = 0;
    let activeNonUnique = 0;
    let orphanCount = 0;
    let oneAwayCount = 0;
    let overCapWaste = 0;

    for (let i = 0; i < idx.T; i += 1) {
      const cnt = scratch[i];
      if (cnt === 0) continue;
      const bps = idx.traitBps[i];
      if (bps.length === 0) continue;
      let hitIdx = -1;
      for (let j = 0; j < bps.length; j += 1) {
        if (cnt >= bps[j].min) hitIdx = j;
      }
      if (hitIdx >= 0) {
        const hitBp = bps[hitIdx];
        synergyScore += hitBp.weight;
        activeFlags[i] = 1;
        if (!idx.traitIsUnique[i]) {
          activeNonUnique += 1;
          if (hitBp.style === 'gold' || hitBp.style === 'chromatic') {
            verticalFlags[i] = 1;
          }
          const nextBp = bps[hitIdx + 1];
          if (nextBp && cnt > hitBp.min && nextBp.min - cnt >= 2) {
            overCapWaste += 1;
          } else if (!nextBp && cnt > hitBp.min) {
            overCapWaste += 1;
          }
        }
      } else if (!idx.traitIsUnique[i]) {
        orphanCount += 1;
        if (bps[0] && bps[0].min - cnt === 1) oneAwayCount += 1;
      }
    }

    const totBal = Math.max(0.001, tankSum + offenseSum);
    const tankShare = tankSum / totBal;
    const balanceStatus: 'balanced' | 'low-tank' | 'low-dame' =
      tankShare < 0.35 ? 'low-tank' : tankShare > 0.65 ? 'low-dame' : 'balanced';
    const balanceScore =
      balanceStatus === 'balanced' ? 14 : -Math.abs(tankShare - 0.5) * 32;

    let collabBonus = 0;
    if (requireCollabCount > 0) {
      collabBonus = Math.min(collabCount, requireCollabCount) * 12;
      if (collabCount >= requireCollabCount) collabBonus += 42;
    }

    let targetTraitBonus = 0;
    if (targetTraits > 0) {
      targetTraitBonus =
        (activeNonUnique >= targetTraits ? 260 : 0) +
        Math.min(activeNonUnique, targetTraits) * 34 +
        (activeNonUnique < targetTraits ? oneAwayCount * 8 : 0);
    }

    // Inline fast tier budget penalty (zero string lookups)
    let tierPenalty = 0;
    if (targetLevel === 7) {
      let unowned4 = 0;
      for (let i = 0; i < entries.length; i += 1) {
        if (entries[i].cost === 4 && ownedFlags[entries[i].idx] === 0) unowned4 += 1;
      }
      if (unowned4 > budget.ideal4CostRange[1]) {
        tierPenalty = (unowned4 - budget.ideal4CostRange[1]) * budget.secondUnowned4CostPenalty;
      }
    } else {
      let keptLowCostCount = 0;
      for (let i = 0; i < entries.length; i += 1) {
        const e = entries[i];
        if (e.cost > 2 || lockedFlags[e.idx] === 1) continue;
        let helpsVertical = false;
        const tIdxs = e.traitIdxs;
        for (let k = 0; k < tIdxs.length; k += 1) {
          if (verticalFlags[tIdxs[k]]) {
            helpsVertical = true;
            break;
          }
        }
        if (targetLevel === 8) {
          keptLowCostCount += 1;
          if (!helpsVertical) tierPenalty += budget.lowCostBotPenalty;
          else if (keptLowCostCount > 2) tierPenalty += budget.lowCostBotPenalty * 0.5;
        } else {
          const unownedFactor = ownedFlags[e.idx] === 1 ? 0.65 : 1.0;
          tierPenalty += budget.lowCostBotPenalty * (helpsVertical ? 0.3 : 1.0) * unownedFactor;
        }
      }
    }

    const effectiveMeta = Math.max(0, metaAnchorPower - editDistanceFromMeta * 4.5);
    const totalScore =
      effectiveMeta +
      synergyScore -
      orphanCount * 3.0 -
      overCapWaste * 1.8 +
      unitQuality +
      balanceScore +
      collabBonus +
      targetTraitBonus -
      transitionCost * 0.45 -
      tierPenalty;

    return {
      totalScore,
      synergyScore,
      activeNonUnique,
      collabCount,
      orphanCount,
      oneAwayCount,
      tankShare: Number(tankShare.toFixed(3)),
      balanceStatus,
    };
  };

  interface RawCandidate {
    entries: IndexedChampEntry[];
    sourceType: 'meta_anchored' | 'pure_flex';
    anchorComp?: CompTemplate;
    anchorUnitsSet?: Set<string>;
    usedEmblems: Array<NonNullable<ReturnType<typeof resolveEmblemInfo>>>;
    baseIgnoredEmblems: IgnoredEmblemInfo[];
    score: number;
    synergyScore: number;
    activeNonUnique: number;
    collabCount: number;
    orphanCount: number;
    tankShare: number;
    balanceStatus: 'balanced' | 'low-tank' | 'low-dame';
    levelBudgetStats: LevelBudgetStats;
    key: string;
  }

  const allCandidates: RawCandidate[] = [];
  const sortBufIdx: number[] = [];
  const sortBufTr: number[] = [];

  const registerCandidate = (
    entries: IndexedChampEntry[],
    sourceType: 'meta_anchored' | 'pure_flex',
    usedEmblemInfos: Array<NonNullable<ReturnType<typeof resolveEmblemInfo>>>,
    baseIgnoredEmblems: IgnoredEmblemInfo[],
    metaAnchorPower: number,
    anchorComp?: CompTemplate,
    anchorUnitsSet?: Set<string>,
    anchorUnitFlags?: Uint8Array,
    anchorTraitPresent?: Uint8Array,
  ) => {
    let unowned5Cost = 0;
    let unowned4Cost = 0;
    let owned5Cost = 0;
    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i];
      const isOwn = ownedFlags[e.idx] === 1;
      if (e.cost >= 5) {
        if (isOwn) owned5Cost += 1;
        else unowned5Cost += 1;
      } else if (e.cost === 4 && !isOwn) {
        unowned4Cost += 1;
      }
    }
    const stats: LevelBudgetStats = { unowned5Cost, unowned4Cost, owned5Cost };
    if (!isWithinLevelHardCap(stats, targetLevel)) return;

    // Post-check emblems: drop any emblem whose trait is NOT active on the final board
    const prelimEval = evalBoardUnified(entries, usedEmblemInfos, metaAnchorPower, 0);
    const activeUsed: typeof usedEmblemInfos = [];
    const finalIgnored: IgnoredEmblemInfo[] = [...baseIgnoredEmblems];
    for (let i = 0; i < usedEmblemInfos.length; i += 1) {
      const em = usedEmblemInfos[i];
      if (activeFlags[em.traitIdx]) {
        activeUsed.push(em);
      } else {
        finalIgnored.push({
          emblemId: em.emblemId,
          traitId: em.traitId,
          traitName: em.traitName,
          reason: 'Không đủ mốc kích hoạt trên đội hình cuối, bỏ qua để tránh lãng phí ô',
        });
      }
    }

    let editDist = 0;
    if (anchorUnitFlags) {
      let keptAnchorCount = 0;
      for (let i = 0; i < entries.length; i += 1) {
        if (anchorUnitFlags[entries[i].idx] === 1) keptAnchorCount += 1;
      }
      editDist = (anchorUnitsSet?.size ?? 0) - keptAnchorCount;
      if (editDist < 0) editDist = 0;
    }

    const finalEval =
      activeUsed.length === usedEmblemInfos.length
        ? prelimEval
        : evalBoardUnified(entries, activeUsed, metaAnchorPower, editDist);

    // Penalize forcing an off-meta dead emblem just for a bare Bronze trait
    let forcedDeadEmblemPenalty = 0;
    if (sourceType === 'meta_anchored' && anchorTraitPresent && activeUsed.length > 0) {
      for (let i = 0; i < activeUsed.length; i += 1) {
        const em = activeUsed[i];
        if (anchorTraitPresent[em.traitIdx] === 0) {
          const bps = idx.traitBps[em.traitIdx];
          let hitStyle: TraitActivationSummary['activeStyle'] = 'off';
          const cnt = scratch[em.traitIdx];
          for (let j = 0; j < bps.length; j += 1) {
            if (cnt >= bps[j].min) hitStyle = bps[j].style;
          }
          if (hitStyle === 'bronze') forcedDeadEmblemPenalty += 12;
        }
      }
    }

    const scoreWithEdit =
      (activeUsed.length === usedEmblemInfos.length && editDist > 0
        ? finalEval.totalScore - editDist * 4.5
        : finalEval.totalScore) - forcedDeadEmblemPenalty;

    sortBufIdx.length = entries.length;
    for (let i = 0; i < entries.length; i += 1) sortBufIdx[i] = entries[i].idx;
    sortBufIdx.sort((a, b) => a - b);
    sortBufTr.length = activeUsed.length;
    for (let i = 0; i < activeUsed.length; i += 1) sortBufTr[i] = activeUsed[i].traitIdx;
    sortBufTr.sort((a, b) => a - b);
    const key = `${sortBufIdx.join(',')}:${sortBufTr.join(',')}`;

    allCandidates.push({
      entries,
      sourceType,
      anchorComp,
      anchorUnitsSet,
      usedEmblems: activeUsed,
      baseIgnoredEmblems: finalIgnored,
      score: scoreWithEdit,
      synergyScore: finalEval.synergyScore,
      activeNonUnique: finalEval.activeNonUnique,
      collabCount: finalEval.collabCount,
      orphanCount: finalEval.orphanCount,
      tankShare: finalEval.tankShare,
      balanceStatus: finalEval.balanceStatus,
      levelBudgetStats: stats,
      key,
    });
  };

  // --- STEP 1: META SEEDING (fast inline emblem overlap -> Top K = 5 comps -> subset eval only on Top 5) ---
  const prelimSeeds = metaComps
    .map((comp) => {
      const metaBase = TIER_BASE_POWER[comp.tier] ?? 20;
      const statsBonus = comp.stats
        ? Math.max(0, (4.8 - comp.stats.avgPlacement) * 14) + comp.stats.winRate * 35
        : 0;
      const finalUnits = comp.stages.final.units;
      let ownedOverlap = 0;
      let collabOverlap = 0;
      let itemOverlap = 0;
      scratch.fill(0);
      for (let i = 0; i < finalUnits.length; i += 1) {
        const u = finalUnits[i];
        const entry = idx.champById.get(u.championId);
        if (!entry) continue;
        if (ownedFlags[entry.idx] === 1) ownedOverlap += 1;
        if (isCollabEntry(entry)) collabOverlap += 1;
        const tIdxs = entry.traitIdxs;
        for (let k = 0; k < tIdxs.length; k += 1) scratch[tIdxs[k]] += 1;
        if (heldItemSet.size > 0) {
          for (let j = 0; j < u.items.length; j += 1) {
            if (heldItemSet.has(u.items[j])) itemOverlap += 1;
          }
        }
      }
      if (heldItemSet.size > 0) {
        for (let j = 0; j < comp.coreItems.length; j += 1) {
          if (heldItemSet.has(comp.coreItems[j])) itemOverlap += 1;
        }
      }

      let emblemOverlap = 0;
      for (let i = 0; i < resolvedEmblemsAll.length; i += 1) {
        const ti = resolvedEmblemsAll[i].traitIdx;
        if (!idx.traitIsUnique[ti]) {
          emblemOverlap += scratch[ti] >= 2 ? 18 : scratch[ti] === 1 ? 10 : -3;
        }
      }

      let levelFit = 0;
      if (targetLevel === 7) {
        levelFit = /reroll/i.test(comp.playstyle) ? 16 : comp.stages.final.targetLevel <= 8 ? 6 : -10;
      } else if (targetLevel === 8) {
        levelFit = /fast-8|standard|flex/i.test(comp.playstyle) ? 12 : /reroll-3/i.test(comp.playstyle) ? 6 : 0;
      } else {
        levelFit = /fast-9|fast-8/i.test(comp.playstyle) ? 14 : /reroll-1/i.test(comp.playstyle) ? -8 : 2;
      }
      const collabSeedBonus = requireCollabCount > 0 ? collabOverlap * 10 : 0;
      const seedScore =
        metaBase + statsBonus + ownedOverlap * 9 + itemOverlap * 4 + emblemOverlap + levelFit + collabSeedBonus;

      return { comp, metaBasePower: metaBase + statsBonus, seedScore };
    })
    .sort((a, b) => b.seedScore - a.seedScore)
    .slice(0, 5);

  const scoredSeeds = prelimSeeds.map((s) => ({
    ...s,
    emblemSubsets:
      emblems.length > 0
        ? evaluateEmblemSubsetsForComp(s.comp, emblems, targetLevel, catalog)
        : [{ usedEmblems: [], ignoredEmblems: [], roleTags: [], compatibilityScore: 0 }],
  }));

  const countCapUsage = (entries: IndexedChampEntry[]): { u5: number; u4: number } => {
    let u5 = 0;
    let u4 = 0;
    for (const e of entries) {
      if (ownedSet.has(e.id)) continue;
      if (e.cost >= 5) u5 += 1;
      else if (e.cost === 4) u4 += 1;
    }
    return { u5, u4 };
  };

  // --- STEP 2 & 3: LEVEL ADAPTATION + CONTROLLED MUTATION PER SEED ---
  for (const seed of scoredSeeds) {
    const comp = seed.comp;
    const rawCompSlots = comp.stages.final.units;
    const metaUnitEntries = resolveUniqueChampsIndexed(
      rawCompSlots.map((u) => u.championId),
      catalog,
      idx,
    );
    const metaUnitSet = new Set(metaUnitEntries.map((e) => e.id));
    const anchorUnitFlags = new Uint8Array(numChamps);
    const anchorTraitPresent = new Uint8Array(idx.T);
    for (const me of metaUnitEntries) {
      anchorUnitFlags[me.idx] = 1;
      for (let k = 0; k < me.traitIdxs.length; k += 1) anchorTraitPresent[me.traitIdxs[k]] = 1;
    }

    // Mark core carries/tanks from meta comp
    const coreRoleIds = new Set<string>();
    for (const sl of rawCompSlots) {
      if (sl.role === 'carry' || sl.role === 'tank' || sl.items.length >= 2) {
        const found = resolveUniqueChampsIndexed([sl.championId], catalog, idx)[0];
        if (found) coreRoleIds.add(found.id);
      }
    }

    // Step 2: Adapt meta comp to targetLevel & LEVEL_COST_BUDGET Hard Cap
    const adapted: IndexedChampEntry[] = [];
    const adaptedSet = new Set<string>();
    const pushIfLegal = (entry: IndexedChampEntry): boolean => {
      if (adaptedSet.has(entry.id) || adapted.length >= targetLevel) return false;
      if (!isChampionUnlockEligible(entry.champ, targetLevel, ownedSet, unlockedSet)) return false;
      const cap = countCapUsage(adapted);
      if (!isLegalWithCap(entry, ownedSet, cap.u5, cap.u4, budget.maxUnowned5Cost, budget.maxUnowned4Cost)) {
        return false;
      }
      adapted.push(entry);
      adaptedSet.add(entry.id);
      return true;
    };

    // 2a. Always keep lockedUnits first (owned bypass applies automatically)
    for (const le of lockedEntries) {
      pushIfLegal(le);
    }

    // 2b. Add meta units sorted by importance: owned > core carry/tank > lower cost fit at Lv 7 / higher cost at Lv 8+
    const orderedMeta = [...metaUnitEntries].sort((a, b) => {
      const aOwn = ownedSet.has(a.id) ? 1 : 0;
      const bOwn = ownedSet.has(b.id) ? 1 : 0;
      if (aOwn !== bOwn) return bOwn - aOwn;
      const aCore = coreRoleIds.has(a.id) ? 1 : 0;
      const bCore = coreRoleIds.has(b.id) ? 1 : 0;
      if (aCore !== bCore) return bCore - aCore;
      return scoreUnitQualityByLevel(b.cost, targetLevel) - scoreUnitQualityByLevel(a.cost, targetLevel);
    });
    for (const me of orderedMeta) {
      pushIfLegal(me);
    }

    // Pick top 2 distinct emblem subsets to test (best compat + full/0-emblem baseline for comparison)
    const subsetsToTest: EmblemSubsetEvaluation[] = [];
    const seenSubKey = new Set<string>();
    const addSub = (sub?: EmblemSubsetEvaluation) => {
      if (!sub) return;
      const k = [...sub.usedEmblems].sort().join(',');
      if (seenSubKey.has(k)) return;
      seenSubKey.add(k);
      subsetsToTest.push(sub);
    };
    addSub(seed.emblemSubsets[0]);
    if (resolvedEmblemsAll.length <= 3) {
      addSub(seed.emblemSubsets.find((s) => s.usedEmblems.length === resolvedEmblemsAll.length));
    }
    addSub(seed.emblemSubsets.find((s) => s.usedEmblems.length === 0));

    // Determine anchor set (locked units + up to 3 core meta units already in adapted)
    const anchorSet = new Set<string>(lockedSet);
    let extraAnchors = 0;
    for (const e of adapted) {
      if (anchorSet.has(e.id)) continue;
      if (coreRoleIds.has(e.id) && extraAnchors < 3) {
        anchorSet.add(e.id);
        extraAnchors += 1;
      }
    }

    // Pre-rank legal replacement pool for this seed (top 2 distinct emblem subsets)
    for (const subset of subsetsToTest.slice(0, 2)) {
      const usedInfos = subset.usedEmblems
        .map((id) => resolveEmblemInfo(id, catalog, idx))
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const compTraitSet = new Set<number>();
      for (const e of adapted) for (const ti of e.traitIdxs) if (!idx.traitIsUnique[ti]) compTraitSet.add(ti);
      for (const em of usedInfos) if (!idx.traitIsUnique[em.traitIdx]) compTraitSet.add(em.traitIdx);

      const rankedFill = legalChamps
        .filter((c) => !adaptedSet.has(c.id))
        .map((c) => {
          let match = 0;
          for (const ti of c.traitIdxs) {
            if (compTraitSet.has(ti)) match += 1;
          }
          const ownBoost = ownedSet.has(c.id) ? 6 : 0;
          const collabBoost = requireCollabCount > 0 && isCollabEntry(c) ? 14 : 0;
          const targetBoost = targetTraits > 0 ? c.nonUniqueLowCount * 5 : 0;
          return {
            entry: c,
            prio: match * 8 + ownBoost + collabBoost + targetBoost + scoreUnitQualityByLevel(c.cost, targetLevel),
          };
        })
        .sort((a, b) => b.prio - a.prio)
        .slice(0, 14)
        .map((x) => x.entry);

      // Refill downscaled/upscaled slots to targetLevel
      const working = [...adapted];
      const workingSet = new Set(working.map((e) => e.id));
      for (const cand of rankedFill) {
        if (working.length >= targetLevel) break;
        if (workingSet.has(cand.id)) continue;
        const cap = countCapUsage(working);
        if (!isLegalWithCap(cand, ownedSet, cap.u5, cap.u4, budget.maxUnowned5Cost, budget.maxUnowned4Cost)) {
          continue;
        }
        working.push(cand);
        workingSet.add(cand.id);
      }

      if (working.length === 0) continue;

      // Baseline (0 edits)
      registerCandidate(
        working,
        'meta_anchored',
        usedInfos,
        subset.ignoredEmblems,
        seed.metaBasePower,
        comp,
        metaUnitSet,
        anchorUnitFlags,
        anchorTraitPresent,
      );

      // Step 3: Controlled Mutation (1..maxEdits non-anchor swaps)
      if (maxEditsAllowed >= 1) {
        const swappableIndices = working
          .map((e, i) => ({ e, i }))
          .filter(({ e }) => !anchorSet.has(e.id))
          .sort((a, b) => a.e.cost - b.e.cost)
          .slice(0, 2)
          .map((x) => x.i);

        let best1: { entries: IndexedChampEntry[]; score: number; dropIdx: number } | null = null;
        for (const dropIdx of swappableIndices) {
          const without = working.filter((_, i) => i !== dropIdx);
          const withoutSet = new Set(without.map((e) => e.id));
          const cap = countCapUsage(without);
          for (let ri = 0; ri < Math.min(6, rankedFill.length); ri += 1) {
            const rep = rankedFill[ri];
            if (withoutSet.has(rep.id)) continue;
            if (!isLegalWithCap(rep, ownedSet, cap.u5, cap.u4, budget.maxUnowned5Cost, budget.maxUnowned4Cost)) {
              continue;
            }
            const nextEntries = [...without, rep];
            registerCandidate(
              nextEntries,
              'meta_anchored',
              usedInfos,
              subset.ignoredEmblems,
              seed.metaBasePower,
              comp,
              metaUnitSet,
              anchorUnitFlags,
              anchorTraitPresent,
            );
            const last = allCandidates[allCandidates.length - 1];
            if (last && (!best1 || last.score > best1.score)) {
              best1 = { entries: nextEntries, score: last.score, dropIdx };
            }
          }
        }

        // Optional 2nd edit around best 1-edit mutation ONLY on primary subset
        if (maxEditsAllowed >= 2 && best1 && subset === subsetsToTest[0]) {
          const secondSwappable = best1.entries
            .map((e, i) => ({ e, i }))
            .filter(({ e }) => !anchorSet.has(e.id) && !metaUnitSet.has(e.id) ? false : !anchorSet.has(e.id))
            .sort((a, b) => a.e.cost - b.e.cost)
            .slice(0, 2)
            .map((x) => x.i);
          for (const d2 of secondSwappable) {
            const without = best1.entries.filter((_, i) => i !== d2);
            const withoutSet = new Set(without.map((e) => e.id));
            const cap = countCapUsage(without);
            for (let ri = 0; ri < Math.min(6, rankedFill.length); ri += 1) {
              const rep = rankedFill[ri];
              if (withoutSet.has(rep.id)) continue;
              if (!isLegalWithCap(rep, ownedSet, cap.u5, cap.u4, budget.maxUnowned5Cost, budget.maxUnowned4Cost)) {
                continue;
              }
              registerCandidate(
                [...without, rep],
                'meta_anchored',
                usedInfos,
                subset.ignoredEmblems,
                seed.metaBasePower,
                comp,
                metaUnitSet,
                anchorUnitFlags,
                anchorTraitPresent,
              );
            }
          }
        }
      }
    }
  }

  // --- STEP 4: PURE-FLEX FALLBACK BRANCH (neutral metaAnchorPower = 0) ---
  {
    const baseEmblemInfos = resolvedEmblemsAll.slice(0, 4);
    const baseIgnored = resolvedEmblemsAll.slice(4).map((em) => ({
      emblemId: em.emblemId,
      traitId: em.traitId,
      traitName: em.traitName,
      reason: 'Vượt quá 4 Ấn đồng thời trong nhánh Pure-Flex',
    }));

    const coreTraitSet = new Set<number>();
    for (const le of lockedEntries) for (const ti of le.traitIdxs) if (!idx.traitIsUnique[ti]) coreTraitSet.add(ti);
    for (const em of baseEmblemInfos) if (!idx.traitIsUnique[em.traitIdx]) coreTraitSet.add(em.traitIdx);

    const purePool = legalChamps
      .filter((c) => !lockedSet.has(c.id))
      .map((c) => {
        let shared = 0;
        for (const ti of c.traitIdxs) if (coreTraitSet.has(ti)) shared += 1;
        const collabBoost = requireCollabCount > 0 && isCollabEntry(c) ? 14 : 0;
        const targetBoost = targetTraits > 0 ? c.nonUniqueLowCount * 6 : 0;
        const ownBoost = ownedFlags[c.idx] === 1 ? 5 : 0;
        return {
          entry: c,
          prio: shared * 6 + collabBoost + targetBoost + ownBoost + unitQualityTable(c.cost),
        };
      })
      .sort((a, b) => b.prio - a.prio)
      .slice(0, targetTraits > 0 ? 24 : 14)
      .map((x) => x.entry);

    interface PureState {
      added: number[];
      u5: number;
      u4: number;
      score: number;
      activeNonUnique: number;
    }

    const startCap = countCapUsage(lockedEntries);
    const startEval = evalBoardUnified(lockedEntries, baseEmblemInfos, 0, 0);
    let beam: PureState[] = [
      {
        added: [],
        u5: startCap.u5,
        u4: startCap.u4,
        score: startEval.totalScore,
        activeNonUnique: startEval.activeNonUnique,
      },
    ];
    const beamWidth = targetTraits > 0 ? 14 : 6;
    const steps = Math.max(0, targetLevel - lockedEntries.length);
    const trialEntries: IndexedChampEntry[] = [...lockedEntries];

    for (let s = 0; s < steps; s += 1) {
      const next: PureState[] = [];
      for (let bi = 0; bi < beam.length; bi += 1) {
        const st = beam[bi];
        const lastIdx = st.added.length > 0 ? st.added[st.added.length - 1] : -1;
        trialEntries.length = lockedEntries.length;
        for (let ai = 0; ai < st.added.length; ai += 1) {
          trialEntries.push(purePool[st.added[ai]]);
        }
        for (let pi = lastIdx + 1; pi < purePool.length; pi += 1) {
          const cand = purePool[pi];
          if (!isLegalWithCap(cand, ownedSet, st.u5, st.u4, budget.maxUnowned5Cost, budget.maxUnowned4Cost)) {
            continue;
          }
          trialEntries.push(cand);
          const ev = evalBoardUnified(trialEntries, baseEmblemInfos, 0, 0);
          trialEntries.pop();
          next.push({
            added: [...st.added, pi],
            u5: st.u5 + (ownedFlags[cand.idx] === 0 && cand.cost >= 5 ? 1 : 0),
            u4: st.u4 + (ownedFlags[cand.idx] === 0 && cand.cost === 4 ? 1 : 0),
            score: ev.totalScore,
            activeNonUnique: ev.activeNonUnique,
          });
        }
      }
      if (next.length === 0) break;
      beam = next.sort((a, b) => b.score - a.score).slice(0, beamWidth);
    }

    for (const st of beam.slice(0, 4)) {
      const entries = [...lockedEntries, ...st.added.map((pi) => purePool[pi])];
      registerCandidate(entries, 'pure_flex', baseEmblemInfos, baseIgnored, 0);
    }
  }

  // --- STEP 5: UNIFIED RANKING & DIVERSITY TOP 3 ---
  // Deduplicate by key first
  const dedup = new Map<string, RawCandidate>();
  for (const c of allCandidates) {
    const prev = dedup.get(c.key);
    if (!prev || c.score > prev.score) dedup.set(c.key, c);
  }

  const ranked = [...dedup.values()].sort((a, b) => {
    if (targetTraits > 0) {
      const aHit = a.activeNonUnique >= targetTraits ? 1 : 0;
      const bHit = b.activeNonUnique >= targetTraits ? 1 : 0;
      if (aHit !== bHit) return bHit - aHit;
      if (aHit === 0 && a.activeNonUnique !== b.activeNonUnique) {
        return b.activeNonUnique - a.activeNonUnique;
      }
    }
    if (requireCollabCount > 0) {
      const aHit = a.collabCount >= requireCollabCount ? 1 : 0;
      const bHit = b.collabCount >= requireCollabCount ? 1 : 0;
      if (aHit !== bHit) return bHit - aHit;
    }
    return b.score - a.score;
  });

  const picked: RawCandidate[] = [];
  const usedAnchors = new Set<string>();
  for (const cand of ranked) {
    if (picked.length >= 3) break;
    if (picked.length === 0) {
      picked.push(cand);
      if (cand.anchorComp) usedAnchors.add(cand.anchorComp.id);
      continue;
    }
    // Enforce diversity: prefer distinct anchor comp (or distinct emblem subset if same anchor)
    const sameAnchor = cand.anchorComp && usedAnchors.has(cand.anchorComp.id);
    if (sameAnchor) continue;
    const candIds = new Set(cand.entries.map((e) => e.id));
    const distinctUnits = picked.every((p) => {
      let diff = 0;
      for (const e of p.entries) if (!candIds.has(e.id)) diff += 1;
      return diff >= 2;
    });
    if (distinctUnits) {
      picked.push(cand);
      if (cand.anchorComp) usedAnchors.add(cand.anchorComp.id);
    }
  }

  // Fill remaining slots up to 3 if fewer than 3 distinct anchors existed
  for (const cand of ranked) {
    if (picked.length >= 3) break;
    if (picked.some((p) => p.key === cand.key)) continue;
    picked.push(cand);
  }

  const unitStars: Record<string, number> = {};
  for (const id of ownedSet) unitStars[id] = 2;

  return picked.map((cand, i) => {
    const championIds = cand.entries.map((e) => e.id);
    const usedEmblemIds = cand.usedEmblems.map((e) => e.emblemId);
    const act = evaluateTraitActivation(championIds, usedEmblemIds, catalog, {
      collabRoster: input.collabRoster,
      unitStars,
    });
    const finalBal = evaluateBoardBalance(
      championIds.map((id) => ({ championId: id, stars: ownedSet.has(id) ? 2 : 1, items: [] })),
      catalog,
    );
    const addedChampionIds = championIds.filter((id) => !lockedSet.has(id));

    let modificationsFromMeta: TraitFlexBoardSuggestion['modificationsFromMeta'];
    if (cand.sourceType === 'meta_anchored' && cand.anchorUnitsSet) {
      const curSet = new Set(championIds);
      const droppedFromMeta = [...cand.anchorUnitsSet].filter((id) => !curSet.has(id));
      const addedOverMeta = championIds.filter((id) => !cand.anchorUnitsSet!.has(id));
      modificationsFromMeta = { droppedFromMeta, addedOverMeta };
    }

    return {
      rank: i + 1,
      targetLevel,
      championIds,
      addedChampionIds,
      activeTraits: act.summaries.filter((s) => s.active),
      activeNonUniqueCount: act.activeNonUniqueCount,
      collabCount: act.collabCount,
      orphanTraitCount: act.orphanTraitCount,
      tankShare: finalBal.tankShare,
      balanceStatus: finalBal.status,
      synergyScore: Number(cand.synergyScore.toFixed(2)),
      score: Number(cand.score.toFixed(2)),
      sourceType: cand.sourceType,
      anchorCompId: cand.anchorComp?.id,
      anchorCompName: cand.anchorComp?.name,
      anchorTier: cand.anchorComp?.tier,
      usedEmblems: usedEmblemIds,
      ignoredEmblems: cand.baseIgnoredEmblems,
      modificationsFromMeta,
      levelBudgetStats: cand.levelBudgetStats,
      teamPlannerCode: encodeTeamPlannerCode(championIds, catalog, 'TFTSet19'),
    };
  });
}
