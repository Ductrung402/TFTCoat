import type { StaticCatalog } from '@core/catalog/static-catalog';
import { encodeTeamPlannerCode } from '@core/codec/team-planner';
import type { Champion, Trait } from '@core/schemas';

export type SmeechSolveMode = 'optimal_swap' | 'cheapest' | 'min_swaps' | 'combat_viable';

export interface TraitActivationSummary {
  traitId: string;
  nameVi: string;
  nameEn: string;
  type: Trait['type'];
  countMode: Trait['countMode'];
  count: number;
  minRequired: number;
  nextThreshold: number | null;
  active: boolean;
  activeStyle: 'off' | 'bronze' | 'silver' | 'gold' | 'chromatic' | 'unique';
  isUnique: boolean;
}

export interface TraitActivationEvaluation {
  summaries: TraitActivationSummary[];
  activeNonUniqueCount: number;
  oneAwayTraits: TraitActivationSummary[];
  orphanTraitCount: number;
  collabCount: number;
}

export interface SmeechUnlockInput {
  /** Current board units pasted from game/clipboard; solver may swap any of them (nothing is hard-locked). */
  boardUnits?: string[];
  /** Legacy hard-locked units kept strictly if provided (e.g. non-board-swap callers). */
  lockedUnits?: string[];
  emblems?: string[];
  ownedUnits?: string[];
  unlockedChampionIds?: string[];
  collabRoster?: string[];
  maxSlots?: number;
  targetTraits?: number;
  mode?: SmeechSolveMode;
}

export interface SmeechUnlockSolution {
  rank: number;
  championIds: string[];
  addedChampionIds: string[];
  removedChampionIds: string[];
  keptBoardIds: string[];
  keptLockedIds: string[];
  activeNonUniqueCount: number;
  activeTraits: TraitActivationSummary[];
  oneAwayTraits: TraitActivationSummary[];
  totalCost: number;
  extraGoldNeeded: number;
  swapsNeeded: number;
  tankShare: number;
  teamPlannerCode: string;
  score: number;
}

export interface SmeechUnlockResult {
  targetTraits: number;
  maxSlots: number;
  mode: SmeechSolveMode;
  currentActiveNonUnique: number;
  currentTraits: TraitActivationSummary[];
  oneAwayTraits: TraitActivationSummary[];
  alreadyUnlocked: boolean;
  topSolutions: SmeechUnlockSolution[];
  recommendedBuyIds: string[];
}

function getTankWeight(champ: Champion): number {
  if (champ.role === 'Tank') return 1.0;
  if (champ.role === 'Fighter') return 0.5;
  return 0.0;
}

function resolveUniqueChampions(ids: string[], catalog: StaticCatalog): Champion[] {
  const seen = new Set<string>();
  const out: Champion[] = [];
  for (const raw of ids) {
    const c = catalog.resolveChampion(raw);
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
  }
  return out;
}

function resolveTraitForChamp(rawTrait: string, catalog: StaticCatalog): Trait | null {
  return catalog.resolveTrait(rawTrait);
}

function isCollabTrait(t: Trait): boolean {
  return /collab/i.test(`${t.id} ${t.name.en} ${t.name.vi}`);
}

export function evaluateTraitActivation(
  championIds: string[],
  emblems: string[],
  catalog: StaticCatalog,
  opts?: { collabRoster?: string[]; unitStars?: Record<string, number> },
): TraitActivationEvaluation {
  const champs = resolveUniqueChampions(championIds, catalog);
  const collabSet = new Set<string>(
    (opts?.collabRoster ?? [])
      .map((id) => catalog.resolveChampion(id)?.id ?? '')
      .filter(Boolean),
  );
  const collabTraitObj = catalog.traits.find((t) => isCollabTrait(t)) ?? null;

  const counts = new Map<string, { trait: Trait; count: number }>();
  const bumpTrait = (trait: Trait, amount: number) => {
    const prev = counts.get(trait.id);
    if (prev) prev.count += amount;
    else counts.set(trait.id, { trait, count: amount });
  };

  let collabCount = 0;
  for (const champ of champs) {
    const stars = Math.max(1, opts?.unitStars?.[champ.id] ?? 1);
    const seenForChamp = new Set<string>();

    for (const rawTrait of champ.traits) {
      const trait = resolveTraitForChamp(rawTrait, catalog);
      if (!trait || seenForChamp.has(trait.id)) continue;
      seenForChamp.add(trait.id);
      bumpTrait(trait, trait.countMode === 'stars' ? stars : 1);
      if (isCollabTrait(trait)) collabCount += 1;
    }

    if (collabTraitObj && collabSet.has(champ.id) && !seenForChamp.has(collabTraitObj.id)) {
      seenForChamp.add(collabTraitObj.id);
      bumpTrait(collabTraitObj, 1);
      collabCount += 1;
    }
  }

  for (const emb of emblems) {
    const trait = catalog.getTraitForEmblem(emb) ?? catalog.resolveTrait(emb);
    if (!trait) continue;
    bumpTrait(trait, 1);
    if (isCollabTrait(trait)) collabCount += 1;
  }

  const summaries: TraitActivationSummary[] = [];
  let activeNonUniqueCount = 0;
  let orphanTraitCount = 0;
  const oneAwayTraits: TraitActivationSummary[] = [];

  for (const { trait, count } of counts.values()) {
    const validBps = trait.breakpoints
      .filter((bp) => bp.min >= 1)
      .sort((a, b) => a.min - b.min);
    const minRequired = validBps[0]?.min ?? 0;
    const isUnique = trait.type === 'unique' || minRequired === 0;

    let activeStyle: TraitActivationSummary['activeStyle'] = 'off';
    let nextThreshold: number | null = null;
    for (const bp of validBps) {
      if (count >= bp.min) activeStyle = bp.style;
      else if (nextThreshold === null) nextThreshold = bp.min;
    }
    const active = minRequired >= 1 && count >= minRequired;
    const summary: TraitActivationSummary = {
      traitId: trait.id,
      nameVi: trait.name.vi,
      nameEn: trait.name.en,
      type: trait.type,
      countMode: trait.countMode,
      count,
      minRequired,
      nextThreshold,
      active,
      activeStyle: active ? activeStyle : 'off',
      isUnique,
    };
    summaries.push(summary);

    if (active && !isUnique) {
      activeNonUniqueCount += 1;
    } else if (!active && !isUnique && minRequired >= 1) {
      orphanTraitCount += 1;
      if (minRequired - count === 1) {
        oneAwayTraits.push(summary);
      }
    }
  }

  summaries.sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (a.isUnique !== b.isUnique) return a.isUnique ? 1 : -1;
    return b.count - a.count || a.nameVi.localeCompare(b.nameVi);
  });

  oneAwayTraits.sort((a, b) => a.minRequired - b.minRequired || a.nameVi.localeCompare(b.nameVi));

  return {
    summaries,
    activeNonUniqueCount,
    oneAwayTraits,
    orphanTraitCount,
    collabCount,
  };
}

function computeTankShare(champs: Champion[]): number {
  if (champs.length === 0) return 0;
  const total = champs.reduce((sum, c) => sum + getTankWeight(c), 0);
  return Number((total / champs.length).toFixed(3));
}

function countNonUniqueLowThresholdTraits(champ: Champion, catalog: StaticCatalog): number {
  let n = 0;
  for (const raw of champ.traits) {
    const tr = catalog.resolveTrait(raw);
    if (!tr || tr.type === 'unique') continue;
    const minReq = tr.breakpoints.filter((b) => b.min >= 1).sort((a, b) => a.min - b.min)[0]?.min ?? 0;
    if (minReq >= 1 && minReq <= 3) n += 1;
  }
  return n;
}

function scoreSmeechState(
  evalRes: TraitActivationEvaluation,
  champs: Champion[],
  lockedSet: Set<string>,
  ownedSet: Set<string>,
  targetTraits: number,
  mode: SmeechSolveMode,
): { score: number; extraGoldNeeded: number; swapsNeeded: number; totalCost: number; tankShare: number } {
  const totalCost = champs.reduce((s, c) => s + c.cost, 0);
  let extraGoldNeeded = 0;
  let swapsNeeded = 0;
  for (const c of champs) {
    if (!ownedSet.has(c.id)) {
      extraGoldNeeded += c.cost;
    }
    if (!lockedSet.has(c.id)) {
      swapsNeeded += 1;
    }
  }
  const tankShare = computeTankShare(champs);
  const reachedBonus = evalRes.activeNonUniqueCount >= targetTraits ? 160 : 0;
  const progress = Math.min(evalRes.activeNonUniqueCount, targetTraits) * 26 + Math.max(0, evalRes.activeNonUniqueCount - targetTraits) * 4;
  const oneAwayBonus = evalRes.activeNonUniqueCount < targetTraits ? evalRes.oneAwayTraits.length * 6 : 0;

  let modeAdj = 0;
  if (mode === 'cheapest') {
    modeAdj = -extraGoldNeeded * 1.4 - totalCost * 0.45 - swapsNeeded * 0.5;
  } else if (mode === 'min_swaps') {
    modeAdj = -swapsNeeded * 5.0 - extraGoldNeeded * 0.8 + (ownedSet.size > 0 ? champs.filter((c) => ownedSet.has(c.id)).length * 3.5 : 0);
  } else {
    // combat_viable
    const balanceBonus = tankShare >= 0.35 && tankShare <= 0.65 ? 14 : -Math.abs(tankShare - 0.5) * 26;
    modeAdj = totalCost * 0.8 + balanceBonus - extraGoldNeeded * 0.25;
  }

  const score = Number((reachedBonus + progress + oneAwayBonus + modeAdj).toFixed(2));
  return { score, extraGoldNeeded, swapsNeeded, totalCost, tankShare };
}

function isDistinctEnough(candidate: string[], chosen: string[][], minDiff = 2): boolean {
  const candSet = new Set(candidate);
  for (const prev of chosen) {
    let diff = 0;
    for (const id of prev) {
      if (!candSet.has(id)) diff += 1;
    }
    if (diff < minDiff) return false;
  }
  return true;
}

function replacementCostTierScore(cost: number): number {
  if (cost === 4) return 32;
  if (cost === 3) return 20;
  if (cost === 1 || cost === 2) return 10;
  return 0;
}

function solveSmeechOptimalSwap(
  input: SmeechUnlockInput,
  catalog: StaticCatalog,
  boardChamps: Champion[],
  emblems: string[],
  collabRoster: string[],
  unlockedSet: Set<string>,
  targetTraits: number,
  maxSlots: number,
  alreadyUnlocked: boolean,
): SmeechUnlockResult {
  const boardIds = boardChamps.map((c) => c.id);
  const boardSet = new Set(boardIds);
  const ownedSet = new Set([
    ...boardIds,
    ...resolveUniqueChampions(input.ownedUnits ?? [], catalog).map((c) => c.id),
  ]);
  const unitStars: Record<string, number> = {};
  for (const id of ownedSet) unitStars[id] = 2;

  const currentEval = evaluateTraitActivation(boardIds, emblems, catalog, {
    collabRoster,
    unitStars,
  });

  // Pre-index traits into compact Uint8Array structures
  const traitList = catalog.traits;
  const T = traitList.length;
  const traitIdxById = new Map<string, number>();
  const traitMinReq = new Int16Array(T);
  const traitIsUnique = new Uint8Array(T);
  const traitIsStars = new Uint8Array(T);
  let collabTraitIdx = -1;

  for (let i = 0; i < T; i += 1) {
    const tr = traitList[i];
    traitIdxById.set(tr.id, i);
    const validBps = tr.breakpoints.filter((b) => b.min >= 1).sort((a, b) => a.min - b.min);
    const minReq = validBps[0]?.min ?? 0;
    traitMinReq[i] = minReq;
    traitIsUnique[i] = tr.type === 'unique' || minReq === 0 ? 1 : 0;
    traitIsStars[i] = tr.countMode === 'stars' ? 1 : 0;
    if (collabTraitIdx === -1 && isCollabTrait(tr)) collabTraitIdx = i;
  }

  const collabIdSet = new Set(
    collabRoster.map((id) => catalog.resolveChampion(id)?.id ?? '').filter(Boolean),
  );

  const champTraitCache = new Map<string, number[]>();
  const getChampTraitIdxs = (c: Champion): number[] => {
    const hit = champTraitCache.get(c.id);
    if (hit) return hit;
    const idxs: number[] = [];
    for (const rawT of c.traits) {
      const tr = catalog.resolveTrait(rawT);
      if (!tr) continue;
      const idx = traitIdxById.get(tr.id);
      if (idx !== undefined && !idxs.includes(idx)) idxs.push(idx);
    }
    if (collabTraitIdx >= 0 && collabIdSet.has(c.id) && !idxs.includes(collabTraitIdx)) {
      idxs.push(collabTraitIdx);
    }
    champTraitCache.set(c.id, idxs);
    return idxs;
  };

  const emblemCounts = new Uint8Array(T);
  for (const emb of emblems) {
    const tr = catalog.getTraitForEmblem(emb) ?? catalog.resolveTrait(emb);
    if (!tr) continue;
    const ti = traitIdxById.get(tr.id);
    if (ti !== undefined) emblemCounts[ti] += 1;
  }

  const boardTraitIds = new Set(currentEval.summaries.filter((s) => !s.isUnique).map((s) => s.traitId));
  const oneAwayTraitIds = new Set(currentEval.oneAwayTraits.map((s) => s.traitId));

  // Build candidate replacement pool (exclude Smeech, Baron, locked unlockables, and current board units)
  const rawPool = catalog.champions.filter((c) => {
    if (boardSet.has(c.id)) return false;
    if (/smeech|baronnashor/i.test(`${c.id} ${c.name.en}`)) return false;
    if (c.unlockRule !== null && !unlockedSet.has(c.id)) return false;
    return true;
  });

  const pool = rawPool
    .map((c) => {
      const nonUniqueLow = countNonUniqueLowThresholdTraits(c, catalog);
      let fillsOneAway = 0;
      let overlap = 0;
      for (const rawT of c.traits) {
        const tr = catalog.resolveTrait(rawT);
        if (!tr || tr.type === 'unique') continue;
        if (oneAwayTraitIds.has(tr.id)) fillsOneAway += 1;
        if (boardTraitIds.has(tr.id)) overlap += 1;
      }
      const tierScore = replacementCostTierScore(c.cost);
      const priority = fillsOneAway * 18 + nonUniqueLow * 10 + overlap * 5 + tierScore * 0.6;
      return { champ: c, traitIdxs: getChampTraitIdxs(c), tierScore, priority };
    })
    .sort((a, b) => b.priority - a.priority || b.tierScore - a.tierScore)
    .slice(0, 45);

  const countActiveAndOneAway = (counts: Uint8Array): { active: number; oneAway: number } => {
    let active = 0;
    let oneAway = 0;
    for (let i = 0; i < T; i += 1) {
      if (traitIsUnique[i]) continue;
      const minR = traitMinReq[i];
      if (minR < 1) continue;
      const cnt = counts[i];
      if (cnt >= minR) active += 1;
      else if (cnt === minR - 1) oneAway += 1;
    }
    return { active, oneAway };
  };

  interface SwapCandidate {
    keptIds: string[];
    keptIdxs: number[];
    addedIdxs: number[];
    removedCount: number;
    swapsNeeded: number;
    activeNonUnique: number;
    replacementPriorityScore: number;
    keptCostSum: number;
    totalCost: number;
    extraGoldNeeded: number;
    tankSum: number;
    key: string;
  }

  const buildCounts = (keptChamps: Champion[]): Uint8Array => {
    const counts = emblemCounts.slice();
    for (const c of keptChamps) {
      const stars = unitStars[c.id] ?? 2;
      for (const ti of getChampTraitIdxs(c)) {
        counts[ti] += traitIsStars[ti] ? stars : 1;
      }
    }
    return counts;
  };

  const boardChampMeta = boardChamps.map((c, idx) => ({
    idx,
    champ: c,
    traitIdxs: getChampTraitIdxs(c),
  }));

  // Compute each board unit's contribution to active/one-away non-unique traits for pair pruning
  const fullCounts = buildCounts(boardChamps);
  const fullStatus = countActiveAndOneAway(fullCounts);
  const removalImpact = boardChampMeta
    .map((m) => {
      const without = fullCounts.slice();
      for (const ti of m.traitIdxs) {
        without[ti] = Math.max(0, without[ti] - (traitIsStars[ti] ? 2 : 1));
      }
      const st = countActiveAndOneAway(without);
      const loss = (fullStatus.active - st.active) * 3 + (fullStatus.oneAway - st.oneAway);
      return { idx: m.idx, loss, cost: m.champ.cost };
    })
    .sort((a, b) => a.loss - b.loss || a.cost - b.cost);

  const compareSwapCandidates = (a: SwapCandidate, b: SwapCandidate): number => {
    const aHit = a.activeNonUnique >= targetTraits ? 1 : 0;
    const bHit = b.activeNonUnique >= targetTraits ? 1 : 0;
    if (aHit !== bHit) return bHit - aHit;
    if (aHit === 0 && a.activeNonUnique !== b.activeNonUnique) {
      return b.activeNonUnique - a.activeNonUnique;
    }
    if (a.swapsNeeded !== b.swapsNeeded) return a.swapsNeeded - b.swapsNeeded;
    if (a.removedCount !== b.removedCount) return a.removedCount - b.removedCount;
    if (a.replacementPriorityScore !== b.replacementPriorityScore) {
      return b.replacementPriorityScore - a.replacementPriorityScore;
    }
    if (a.activeNonUnique !== b.activeNonUnique) return b.activeNonUnique - a.activeNonUnique;
    return b.keptCostSum - a.keptCostSum;
  };

  const expandSubset = (keptIndices: number[], maxAddOverride?: number): SwapCandidate[] => {
    const keptChamps = keptIndices.map((i) => boardChamps[i]);
    const keptIds = keptChamps.map((c) => c.id);
    const removedCount = boardChamps.length - keptChamps.length;
    const keptCostSum = keptChamps.reduce((s, c) => s + c.cost, 0);
    const baseTankSum = keptChamps.reduce((s, c) => s + getTankWeight(c), 0);
    const baseCounts = buildCounts(keptChamps);
    const baseEval = countActiveAndOneAway(baseCounts);
    const maxAdd = maxAddOverride ?? Math.max(0, maxSlots - keptChamps.length);

    const results: SwapCandidate[] = [];
    const makeCand = (
      addedIdxs: number[],
      activeNonUnique: number,
      repScore: number,
      addCost: number,
      addExtraGold: number,
      addTank: number,
    ): SwapCandidate => {
      const fullKey = [...keptIds, ...addedIdxs.map((pi) => pool[pi].champ.id)].sort().join('|');
      return {
        keptIds,
        keptIdxs: keptIndices,
        addedIdxs,
        removedCount,
        swapsNeeded: Math.max(addedIdxs.length, removedCount),
        activeNonUnique,
        replacementPriorityScore: repScore,
        keptCostSum,
        totalCost: keptCostSum + addCost,
        extraGoldNeeded: addExtraGold,
        tankSum: baseTankSum + addTank,
        key: fullKey,
      };
    };

    if (baseEval.active >= targetTraits || maxAdd === 0) {
      results.push(makeCand([], baseEval.active, 0, 0, 0, 0));
      if (baseEval.active >= targetTraits) return results;
    }

    // Fast exact 1-addition check with zero array allocation per candidate
    if (maxAdd >= 1) {
      const deltaGain = (counts: Uint8Array, p: (typeof pool)[number]): number => {
        let gain = 0;
        const owned = ownedSet.has(p.champ.id);
        for (let k = 0; k < p.traitIdxs.length; k += 1) {
          const ti = p.traitIdxs[k];
          if (traitIsUnique[ti]) continue;
          const minR = traitMinReq[ti];
          if (minR < 1) continue;
          const before = counts[ti];
          if (before < minR && before + (traitIsStars[ti] && owned ? 2 : 1) >= minR) {
            gain += 1;
          }
        }
        return gain;
      };
      for (let pi = 0; pi < pool.length; pi += 1) {
        const p = pool[pi];
        const nextActive = baseEval.active + deltaGain(baseCounts, p);
        if (nextActive >= targetTraits || maxAdd === 1) {
          results.push(
            makeCand(
              [pi],
              nextActive,
              p.tierScore,
              p.champ.cost,
              ownedSet.has(p.champ.id) ? 0 : p.champ.cost,
              getTankWeight(p.champ),
            ),
          );
        }
      }
      if (results.some((r) => r.activeNonUnique >= targetTraits)) return results;
    }

    // Beam search for >= 2 additions
    if (maxAdd >= 2) {
      interface MiniState {
        addedIdxs: number[];
        counts: Uint8Array;
        active: number;
        oneAway: number;
        repScore: number;
        addCost: number;
        addExtraGold: number;
        addTank: number;
        beamScore: number;
      }
      const beamCap = removedCount >= 2 ? 12 : 20;
      const candCap = removedCount >= 2 ? 26 : 36;
      const scratch = new Uint8Array(T);
      let beam: MiniState[] = [
        {
          addedIdxs: [],
          counts: baseCounts,
          active: baseEval.active,
          oneAway: baseEval.oneAway,
          repScore: 0,
          addCost: 0,
          addExtraGold: 0,
          addTank: 0,
          beamScore: baseEval.active * 30 + baseEval.oneAway * 8,
        },
      ];

      for (let step = 0; step < maxAdd; step += 1) {
        const next: MiniState[] = [];
        for (let bi = 0; bi < beam.length; bi += 1) {
          const st = beam[bi];
          const startPi = st.addedIdxs.length > 0 ? st.addedIdxs[st.addedIdxs.length - 1] + 1 : 0;
          for (let pi = startPi; pi < Math.min(pool.length, candCap); pi += 1) {
            const p = pool[pi];
            scratch.set(st.counts);
            const owned = ownedSet.has(p.champ.id);
            for (let k = 0; k < p.traitIdxs.length; k += 1) {
              const ti = p.traitIdxs[k];
              scratch[ti] += traitIsStars[ti] && owned ? 2 : 1;
            }
            const ev = countActiveAndOneAway(scratch);
            const repScore = st.repScore + p.tierScore;
            const addCost = st.addCost + p.champ.cost;
            const addExtraGold = st.addExtraGold + (owned ? 0 : p.champ.cost);
            const addTank = st.addTank + getTankWeight(p.champ);
            const addedIdxs = [...st.addedIdxs, pi];
            if (ev.active >= targetTraits) {
              results.push(makeCand(addedIdxs, ev.active, repScore, addCost, addExtraGold, addTank));
              continue;
            }
            if (step + 1 < maxAdd || results.length < 3) {
              next.push({
                addedIdxs,
                counts: scratch.slice(),
                active: ev.active,
                oneAway: ev.oneAway,
                repScore,
                addCost,
                addExtraGold,
                addTank,
                beamScore: ev.active * 30 + ev.oneAway * 8 + repScore * 0.25,
              });
            }
          }
        }
        if (next.length === 0) break;
        beam = next.sort((a, b) => b.beamScore - a.beamScore).slice(0, beamCap);
      }

      for (const st of beam.slice(0, 4)) {
        results.push(
          makeCand(
            st.addedIdxs,
            st.active,
            st.repScore,
            st.addCost,
            st.addExtraGold,
            st.addTank,
          ),
        );
      }
    }

    return results;
  };

  const allCands = new Map<string, SwapCandidate>();
  const register = (list: SwapCandidate[]) => {
    for (const c of list) {
      const prev = allCands.get(c.key);
      if (!prev || compareSwapCandidates(c, prev) < 0) {
        allCands.set(c.key, c);
      }
    }
  };
  const countHits = () => {
    let n = 0;
    for (const c of allCands.values()) {
      if (c.activeNonUnique >= targetTraits) n += 1;
    }
    return n;
  };

  const B = boardChamps.length;
  const allIndices = Array.from({ length: B }, (_, i) => i);

  // k = 0: keep all board units, fill open slots up to maxSlots
  register(expandSubset(allIndices));

  // k = 1: drop 1 unit at a time
  if (B >= 1 && (countHits() < 3 || B >= maxSlots)) {
    for (let drop = 0; drop < B; drop += 1) {
      register(expandSubset(allIndices.filter((i) => i !== drop)));
    }
  }

  // k = 2: drop top 20 lowest-impact pairs when fewer than 3 target-hitting solutions found
  if (B >= 2 && countHits() < 3) {
    const ordered = removalImpact.map((r) => r.idx);
    let pairsChecked = 0;
    for (let i = 0; i < ordered.length && pairsChecked < 20; i += 1) {
      for (let j = i + 1; j < ordered.length && pairsChecked < 20; j += 1) {
        const d1 = ordered[i];
        const d2 = ordered[j];
        register(expandSubset(allIndices.filter((x) => x !== d1 && x !== d2)));
        pairsChecked += 1;
      }
    }
  }

  // k = 3: fallback if still 0 target-hitting solutions found
  if (B >= 3 && countHits() === 0) {
    const dropTop = removalImpact.slice(0, Math.min(B, 5)).map((r) => r.idx);
    let triplesChecked = 0;
    for (let i = 0; i < dropTop.length && triplesChecked < 10; i += 1) {
      for (let j = i + 1; j < dropTop.length && triplesChecked < 10; j += 1) {
        for (let k = j + 1; k < dropTop.length && triplesChecked < 10; k += 1) {
          const d1 = dropTop[i];
          const d2 = dropTop[j];
          const d3 = dropTop[k];
          register(expandSubset(allIndices.filter((x) => x !== d1 && x !== d2 && x !== d3)));
          triplesChecked += 1;
        }
      }
    }
  }

  // Ultimate fallback: unconstrained beam search if even k=3 couldn't hit target
  if (countHits() === 0) {
    register(expandSubset([], maxSlots));
  }

  const sorted = [...allCands.values()].sort(compareSwapCandidates);
  const picked: SwapCandidate[] = [];
  const pickedKeys: string[][] = [];
  for (const cand of sorted) {
    if (picked.length >= 3) break;
    const ids = [...cand.keptIds, ...cand.addedIdxs.map((pi) => pool[pi].champ.id)];
    if (picked.length === 0 || isDistinctEnough(ids, pickedKeys, 1)) {
      picked.push(cand);
      pickedKeys.push(ids);
    }
  }
  for (const cand of sorted) {
    if (picked.length >= 3) break;
    if (picked.some((p) => p.key === cand.key)) continue;
    picked.push(cand);
  }

  const topSolutions: SmeechUnlockSolution[] = picked.map((cand, idx) => {
    const addedChampionIds = cand.addedIdxs.map((pi) => pool[pi].champ.id);
    const keptSet = new Set(cand.keptIds);
    const removedChampionIds = boardIds.filter((id) => !keptSet.has(id));
    const championIds = [...cand.keptIds, ...addedChampionIds];
    const evalFull = evaluateTraitActivation(championIds, emblems, catalog, { collabRoster, unitStars });
    const tankShare = championIds.length > 0 ? Number((cand.tankSum / championIds.length).toFixed(3)) : 0;
    const score = Number(
      (
        (evalFull.activeNonUniqueCount >= targetTraits ? 1000 : 0) +
        evalFull.activeNonUniqueCount * 40 -
        cand.swapsNeeded * 120 +
        cand.replacementPriorityScore
      ).toFixed(2),
    );
    return {
      rank: idx + 1,
      championIds,
      addedChampionIds,
      removedChampionIds,
      keptBoardIds: cand.keptIds,
      keptLockedIds: [],
      activeNonUniqueCount: evalFull.activeNonUniqueCount,
      activeTraits: evalFull.summaries.filter((s) => s.active),
      oneAwayTraits: evalFull.oneAwayTraits,
      totalCost: cand.totalCost,
      extraGoldNeeded: cand.extraGoldNeeded,
      swapsNeeded: cand.swapsNeeded,
      tankShare,
      teamPlannerCode: encodeTeamPlannerCode(championIds, catalog, 'TFTSet19'),
      score,
    };
  });

  const recommendedBuyIds = (topSolutions[0]?.addedChampionIds ?? []).filter((id) => !ownedSet.has(id));
  return {
    targetTraits,
    maxSlots,
    mode: 'optimal_swap',
    currentActiveNonUnique: currentEval.activeNonUniqueCount,
    currentTraits: currentEval.summaries,
    oneAwayTraits: currentEval.oneAwayTraits,
    alreadyUnlocked,
    topSolutions,
    recommendedBuyIds:
      recommendedBuyIds.length > 0 ? recommendedBuyIds : (topSolutions[0]?.addedChampionIds ?? []),
  };
}

export function solveSmeechUnlock(input: SmeechUnlockInput, catalog: StaticCatalog): SmeechUnlockResult {
  const targetTraits = Math.max(1, input.targetTraits ?? 9);
  const maxSlots = Math.max(1, Math.min(10, input.maxSlots ?? 9));
  const emblems = input.emblems ?? [];
  const collabRoster = input.collabRoster ?? [];

  const unlockedSet = new Set(
    (input.unlockedChampionIds ?? []).map((id) => catalog.resolveChampion(id)?.id ?? id),
  );
  const smeechChamp = catalog.champions.find((c) => /smeech/i.test(`${c.id} ${c.name.en}`));
  const alreadyUnlocked = Boolean(smeechChamp && unlockedSet.has(smeechChamp.id));

  const hasBoardUnits = Array.isArray(input.boardUnits) && input.boardUnits.length > 0;
  const resolvedMode: SmeechSolveMode = input.mode ?? (hasBoardUnits ? 'optimal_swap' : 'cheapest');

  if (hasBoardUnits || (resolvedMode === 'optimal_swap' && !(input.lockedUnits?.length))) {
    const boardChamps = resolveUniqueChampions(input.boardUnits ?? input.lockedUnits ?? [], catalog).slice(
      0,
      maxSlots,
    );
    return solveSmeechOptimalSwap(
      input,
      catalog,
      boardChamps,
      emblems,
      collabRoster,
      unlockedSet,
      targetTraits,
      maxSlots,
      alreadyUnlocked,
    );
  }

  const mode: SmeechSolveMode = resolvedMode;
  const lockedChamps = resolveUniqueChampions(input.lockedUnits ?? [], catalog).slice(0, maxSlots);
  const lockedSet = new Set(lockedChamps.map((c) => c.id));
  const ownedSet = new Set([
    ...lockedChamps.map((c) => c.id),
    ...resolveUniqueChampions(input.ownedUnits ?? [], catalog).map((c) => c.id),
  ]);

  const unitStars: Record<string, number> = {};
  for (const id of ownedSet) unitStars[id] = 2;

  const currentEval = evaluateTraitActivation(
    lockedChamps.map((c) => c.id),
    emblems,
    catalog,
    { collabRoster, unitStars },
  );

  const lockedTraitIds = new Set(
    currentEval.summaries.filter((s) => !s.isUnique).map((s) => s.traitId),
  );
  const oneAwayTraitIds = new Set(currentEval.oneAwayTraits.map((s) => s.traitId));

  // Pre-index all traits into compact integer arrays for zero-allocation beam expansion
  const traitList = catalog.traits;
  const T = traitList.length;
  const traitIdxById = new Map<string, number>();
  const traitMinReq = new Int16Array(T);
  const traitIsUnique = new Uint8Array(T);
  const traitIsStars = new Uint8Array(T);
  let collabTraitIdx = -1;

  for (let i = 0; i < T; i += 1) {
    const tr = traitList[i];
    traitIdxById.set(tr.id, i);
    const validBps = tr.breakpoints.filter((b) => b.min >= 1).sort((a, b) => a.min - b.min);
    const minReq = validBps[0]?.min ?? 0;
    traitMinReq[i] = minReq;
    traitIsUnique[i] = tr.type === 'unique' || minReq === 0 ? 1 : 0;
    traitIsStars[i] = tr.countMode === 'stars' ? 1 : 0;
    if (collabTraitIdx === -1 && isCollabTrait(tr)) collabTraitIdx = i;
  }

  const collabIdSet = new Set(
    collabRoster.map((id) => catalog.resolveChampion(id)?.id ?? '').filter(Boolean),
  );

  const precomputeChampTraits = (c: Champion): number[] => {
    const idxs: number[] = [];
    for (const rawT of c.traits) {
      const tr = catalog.resolveTrait(rawT);
      if (!tr) continue;
      const idx = traitIdxById.get(tr.id);
      if (idx !== undefined && !idxs.includes(idx)) idxs.push(idx);
    }
    if (collabTraitIdx >= 0 && collabIdSet.has(c.id) && !idxs.includes(collabTraitIdx)) {
      idxs.push(collabTraitIdx);
    }
    return idxs;
  };

  interface IndexedChamp {
    poolIdx: number;
    champ: Champion;
    traitIdxs: number[];
    cost: number;
    tankW: number;
    isOwned: boolean;
    isLocked: boolean;
  }

  const baseCounts = new Uint8Array(T);
  for (const c of lockedChamps) {
    const stars = unitStars[c.id] ?? 2;
    for (const ti of precomputeChampTraits(c)) {
      baseCounts[ti] += traitIsStars[ti] ? stars : 1;
    }
  }
  for (const emb of emblems) {
    const tr = catalog.getTraitForEmblem(emb) ?? catalog.resolveTrait(emb);
    if (!tr) continue;
    const ti = traitIdxById.get(tr.id);
    if (ti !== undefined) baseCounts[ti] += 1;
  }

  const rawPool = catalog.champions.filter((c) => {
    if (lockedSet.has(c.id)) return false;
    if (/smeech|baronnashor/i.test(`${c.id} ${c.name.en}`)) return false;
    if (c.unlockRule !== null && !unlockedSet.has(c.id)) return false;
    return true;
  });

  const rankedPool: IndexedChamp[] = rawPool
    .map((c) => {
      const nonUniqueLow = countNonUniqueLowThresholdTraits(c, catalog);
      let overlap = 0;
      let fillsOneAway = 0;
      for (const rawT of c.traits) {
        const tr = catalog.resolveTrait(rawT);
        if (!tr || tr.type === 'unique') continue;
        if (oneAwayTraitIds.has(tr.id)) fillsOneAway += 1;
        if (lockedTraitIds.has(tr.id)) overlap += 1;
      }
      const ownedBonus = ownedSet.has(c.id) ? 3.5 : 0;
      const costFactor = mode === 'cheapest' ? -c.cost * 0.45 : mode === 'combat_viable' ? c.cost * 0.25 : -c.cost * 0.15;
      return {
        champ: c,
        priority: nonUniqueLow * 4 + fillsOneAway * 5 + overlap * 2 + ownedBonus + costFactor,
      };
    })
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 40)
    .map((x, poolIdx) => ({
      poolIdx,
      champ: x.champ,
      traitIdxs: precomputeChampTraits(x.champ),
      cost: x.champ.cost,
      tankW: getTankWeight(x.champ),
      isOwned: ownedSet.has(x.champ.id),
      isLocked: false,
    }));

  const scoreCounts = (
    counts: Uint8Array,
    champLen: number,
    totalCost: number,
    extraGoldNeeded: number,
    swapsNeeded: number,
    tankSum: number,
  ): { score: number; activeNonUnique: number } => {
    let activeNonUnique = 0;
    let oneAway = 0;
    for (let i = 0; i < T; i += 1) {
      if (traitIsUnique[i]) continue;
      const minR = traitMinReq[i];
      if (minR < 1) continue;
      const cnt = counts[i];
      if (cnt >= minR) activeNonUnique += 1;
      else if (cnt === minR - 1) oneAway += 1;
    }
    const tankShare = champLen > 0 ? tankSum / champLen : 0;
    const reachedBonus = activeNonUnique >= targetTraits ? 160 : 0;
    const progress =
      Math.min(activeNonUnique, targetTraits) * 26 + Math.max(0, activeNonUnique - targetTraits) * 4;
    const oneAwayBonus = activeNonUnique < targetTraits ? oneAway * 6 : 0;

    let modeAdj = 0;
    if (mode === 'cheapest') {
      modeAdj = -extraGoldNeeded * 1.4 - totalCost * 0.45 - swapsNeeded * 0.5;
    } else if (mode === 'min_swaps') {
      const ownedCount = champLen - swapsNeeded; // approx for locked + owned tracked via swaps
      modeAdj = -swapsNeeded * 5.0 - extraGoldNeeded * 0.8 + (ownedSet.size > 0 ? ownedCount * 1.5 : 0);
    } else {
      const balanceBonus = tankShare >= 0.35 && tankShare <= 0.65 ? 14 : -Math.abs(tankShare - 0.5) * 26;
      modeAdj = totalCost * 0.8 + balanceBonus - extraGoldNeeded * 0.25;
    }
    return {
      score: reachedBonus + progress + oneAwayBonus + modeAdj,
      activeNonUnique,
    };
  };

  const beamWidth = 48;
  interface BeamState {
    addedIdxs: number[];
    key: string;
    counts: Uint8Array;
    score: number;
    activeNonUnique: number;
    totalCost: number;
    extraGoldNeeded: number;
    swapsNeeded: number;
    tankSum: number;
    maskLo: number;
    maskHi: number;
  }

  const baseCost = lockedChamps.reduce((s, c) => s + c.cost, 0);
  const baseTankSum = lockedChamps.reduce((s, c) => s + getTankWeight(c), 0);
  const baseEval = scoreCounts(baseCounts, lockedChamps.length, baseCost, 0, 0, baseTankSum);

  let beam: BeamState[] = [
    {
      addedIdxs: [],
      key: '',
      counts: baseCounts,
      score: baseEval.score,
      activeNonUnique: baseEval.activeNonUnique,
      totalCost: baseCost,
      extraGoldNeeded: 0,
      swapsNeeded: 0,
      tankSum: baseTankSum,
      maskLo: 0,
      maskHi: 0,
    },
  ];

  const stepsNeeded = Math.max(0, maxSlots - lockedChamps.length);
  const completed: BeamState[] = [];
  const lockedLen = lockedChamps.length;

  for (let step = 0; step < stepsNeeded; step += 1) {
    const nextMap = new Map<string, BeamState>();
    for (let b = 0; b < beam.length; b += 1) {
      const st = beam[b];
      if (st.activeNonUnique >= targetTraits) {
        completed.push(st);
      }
      const lastIdx = st.addedIdxs.length > 0 ? st.addedIdxs[st.addedIdxs.length - 1] : -1;
      for (let ci = lastIdx + 1; ci < rankedPool.length; ci += 1) {
        const isHi = ci >= 30;
        const bit = isHi ? 1 << (ci - 30) : 1 << ci;
        if (isHi ? (st.maskHi & bit) !== 0 : (st.maskLo & bit) !== 0) continue;

        const cand = rankedPool[ci];
        const nextCounts = st.counts.slice();
        for (let k = 0; k < cand.traitIdxs.length; k += 1) {
          const ti = cand.traitIdxs[k];
          nextCounts[ti] += traitIsStars[ti] && cand.isOwned ? 2 : 1;
        }
        const totalCost = st.totalCost + cand.cost;
        const extraGoldNeeded = st.extraGoldNeeded + (cand.isOwned ? 0 : cand.cost);
        const swapsNeeded = st.swapsNeeded + 1;
        const tankSum = st.tankSum + cand.tankW;
        const scored = scoreCounts(nextCounts, lockedLen + swapsNeeded, totalCost, extraGoldNeeded, swapsNeeded, tankSum);

        const nextAdded = [...st.addedIdxs, ci];
        const key = nextAdded.join(',');
        if (nextMap.has(key)) continue;
        nextMap.set(key, {
          addedIdxs: nextAdded,
          key,
          counts: nextCounts,
          score: scored.score,
          activeNonUnique: scored.activeNonUnique,
          totalCost,
          extraGoldNeeded,
          swapsNeeded,
          tankSum,
          maskLo: isHi ? st.maskLo : st.maskLo | bit,
          maskHi: isHi ? st.maskHi | bit : st.maskHi,
        });
      }
    }
    if (nextMap.size === 0) break;
    beam = [...nextMap.values()].sort((a, b) => b.score - a.score).slice(0, beamWidth);
  }

  // Merge full-slot beam and early-completed solutions, deduplicating by canonical sorted combination
  const allCandidatesMap = new Map<string, BeamState>();
  for (const st of [...completed, ...beam]) {
    const prev = allCandidatesMap.get(st.key);
    if (!prev || st.score > prev.score) allCandidatesMap.set(st.key, st);
  }
  const sortedAll = [...allCandidatesMap.values()].sort((a, b) => {
    const aHit = a.activeNonUnique >= targetTraits ? 1 : 0;
    const bHit = b.activeNonUnique >= targetTraits ? 1 : 0;
    if (aHit !== bHit) return bHit - aHit;
    if (aHit === 0 && a.activeNonUnique !== b.activeNonUnique) {
      return b.activeNonUnique - a.activeNonUnique;
    }
    return b.score - a.score;
  });

  const toIds = (st: BeamState): string[] => [
    ...lockedChamps.map((c) => c.id),
    ...st.addedIdxs.map((ci) => rankedPool[ci].champ.id),
  ];

  const pickedStates: BeamState[] = [];
  const pickedIdLists: string[][] = [];
  for (const cand of sortedAll) {
    if (pickedStates.length >= 3) break;
    const ids = toIds(cand);
    if (pickedStates.length === 0 || isDistinctEnough(ids, pickedIdLists, 2)) {
      pickedStates.push(cand);
      pickedIdLists.push(ids);
    }
  }
  for (const cand of sortedAll) {
    if (pickedStates.length >= 3) break;
    if (pickedStates.some((p) => p.key === cand.key)) continue;
    pickedStates.push(cand);
  }

  const topSolutions: SmeechUnlockSolution[] = pickedStates.map((st, idx) => {
    const championIds = toIds(st);
    const addedChampionIds = st.addedIdxs.map((ci) => rankedPool[ci].champ.id);
    const keptLockedIds = lockedChamps.map((c) => c.id);
    const evalFull = evaluateTraitActivation(championIds, emblems, catalog, { collabRoster, unitStars });
    const tankShare = championIds.length > 0 ? Number((st.tankSum / championIds.length).toFixed(3)) : 0;
    return {
      rank: idx + 1,
      championIds,
      addedChampionIds,
      removedChampionIds: [],
      keptBoardIds: keptLockedIds,
      keptLockedIds,
      activeNonUniqueCount: evalFull.activeNonUniqueCount,
      activeTraits: evalFull.summaries.filter((s) => s.active),
      oneAwayTraits: evalFull.oneAwayTraits,
      totalCost: st.totalCost,
      extraGoldNeeded: st.extraGoldNeeded,
      swapsNeeded: st.swapsNeeded,
      tankShare,
      teamPlannerCode: encodeTeamPlannerCode(championIds, catalog, 'TFTSet19'),
      score: Number(st.score.toFixed(2)),
    };
  });

  const recommendedBuyIds = (topSolutions[0]?.addedChampionIds ?? []).filter((id) => !ownedSet.has(id));

  return {
    targetTraits,
    maxSlots,
    mode,
    currentActiveNonUnique: currentEval.activeNonUniqueCount,
    currentTraits: currentEval.summaries,
    oneAwayTraits: currentEval.oneAwayTraits,
    alreadyUnlocked,
    topSolutions,
    recommendedBuyIds: recommendedBuyIds.length > 0 ? recommendedBuyIds : (topSolutions[0]?.addedChampionIds ?? []),
  };
}
