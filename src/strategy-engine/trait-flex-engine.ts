import type { StaticCatalog } from '@core/catalog/static-catalog';
import { encodeTeamPlannerCode } from '@core/codec/team-planner';
import type { Champion } from '@core/schemas';
import { evaluateTraitActivation, type TraitActivationSummary } from './smeech-unlock-solver';

export interface TraitFlexInput {
  targetLevel: 7 | 8 | 9 | 10;
  /** Optional target count of active non-unique traits (0 = auto-optimize, 1..13). */
  targetTraits?: number;
  coreUnits: string[];
  emblems?: string[];
  collabRoster?: string[];
  unlockedChampionIds?: string[];
  requireCollabCount?: 0 | 3 | 5;
}

export interface TraitFlexBoardSuggestion {
  rank: number;
  targetLevel: 7 | 8 | 9 | 10;
  championIds: string[];
  addedChampionIds: string[];
  activeTraits: TraitActivationSummary[];
  activeNonUniqueCount: number;
  collabCount: number;
  orphanTraitCount: number;
  tankShare: number;
  balanceStatus: 'balanced' | 'low-tank' | 'low-dame';
  synergyScore: number;
  teamPlannerCode: string;
}

const STYLE_WEIGHT: Record<TraitActivationSummary['activeStyle'], number> = {
  off: 0,
  unique: 6,
  bronze: 10,
  silver: 18,
  gold: 28,
  chromatic: 40,
};

function tankWeight(c: Champion): number {
  if (c.role === 'Tank') return 1.0;
  if (c.role === 'Fighter') return 0.5;
  return 0.0;
}

function calcTankShare(champs: Champion[]): number {
  if (champs.length === 0) return 0;
  return Number((champs.reduce((s, c) => s + tankWeight(c), 0) / champs.length).toFixed(3));
}

function balanceStatusFromShare(share: number): 'balanced' | 'low-tank' | 'low-dame' {
  if (share < 0.35) return 'low-tank';
  if (share > 0.65) return 'low-dame';
  return 'balanced';
}

function resolveUniqueChamps(ids: string[], catalog: StaticCatalog): Champion[] {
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

export function solveTraitFlexBoard(
  input: TraitFlexInput,
  catalog: StaticCatalog,
): TraitFlexBoardSuggestion[] {
  const targetLevel: 7 | 8 | 9 | 10 =
    input.targetLevel === 7
      ? 7
      : input.targetLevel === 10
        ? 10
        : input.targetLevel === 9
          ? 9
          : 8;
  const targetTraits = Math.max(0, Math.min(13, Math.floor(input.targetTraits ?? 0)));
  const emblems = input.emblems ?? [];
  const collabRoster = input.collabRoster ?? [];
  const collabIdSet = new Set(
    resolveUniqueChamps(collabRoster, catalog).map((c) => c.id),
  );
  const unlockedSet = new Set(
    (input.unlockedChampionIds ?? []).map((id) => catalog.resolveChampion(id)?.id ?? id),
  );

  const requireCollabCount: 0 | 3 | 5 =
    input.requireCollabCount !== undefined
      ? input.requireCollabCount
      : collabIdSet.size >= 3
        ? targetLevel >= 9 && collabIdSet.size >= 5
          ? 5
          : 3
        : 0;

  const coreChamps = resolveUniqueChamps(input.coreUnits, catalog).slice(0, targetLevel);
  const coreSet = new Set(coreChamps.map((c) => c.id));
  const coreTraits = new Set<string>();
  for (const c of coreChamps) {
    for (const rawT of c.traits) {
      const tr = catalog.resolveTrait(rawT);
      if (tr && tr.type !== 'unique') coreTraits.add(tr.id);
    }
  }
  for (const emb of emblems) {
    const tr = catalog.getTraitForEmblem(emb) ?? catalog.resolveTrait(emb);
    if (tr && tr.type !== 'unique') coreTraits.add(tr.id);
  }

  const unitStars: Record<string, number> = {};
  for (const c of coreChamps) unitStars[c.id] = 2;

  // Pre-index all traits into integer arrays for fast zero-allocation beam expansion
  const traitList = catalog.traits;
  const T = traitList.length;
  const traitIdxById = new Map<string, number>();
  const traitIsUnique = new Uint8Array(T);
  const traitIsStars = new Uint8Array(T);
  const traitBps: Array<Array<{ min: number; weight: number }>> = [];
  let collabTraitIdx = -1;

  for (let i = 0; i < T; i += 1) {
    const tr = traitList[i];
    traitIdxById.set(tr.id, i);
    const validBps = tr.breakpoints
      .filter((b) => b.min >= 1)
      .sort((a, b) => a.min - b.min)
      .map((b) => ({ min: b.min, weight: STYLE_WEIGHT[b.style] ?? 0 }));
    traitIsUnique[i] = tr.type === 'unique' || validBps.length === 0 ? 1 : 0;
    traitIsStars[i] = tr.countMode === 'stars' ? 1 : 0;
    traitBps.push(validBps);
    if (collabTraitIdx === -1 && /collab/i.test(`${tr.id} ${tr.name.en} ${tr.name.vi}`)) {
      collabTraitIdx = i;
    }
  }

  const precomputeTraitIdxs = (c: Champion): { idxs: number[]; isCollab: boolean } => {
    const idxs: number[] = [];
    let isCollab = collabIdSet.has(c.id);
    for (const rawT of c.traits) {
      const tr = catalog.resolveTrait(rawT);
      if (!tr) continue;
      const ti = traitIdxById.get(tr.id);
      if (ti !== undefined && !idxs.includes(ti)) {
        idxs.push(ti);
        if (ti === collabTraitIdx) isCollab = true;
      }
    }
    if (isCollab && collabTraitIdx >= 0 && !idxs.includes(collabTraitIdx)) {
      idxs.push(collabTraitIdx);
    }
    return { idxs, isCollab };
  };

  const baseCounts = new Uint8Array(T);
  let baseCollab = 0;
  let baseQuality = 0;
  let baseTankSum = 0;
  for (const c of coreChamps) {
    const pre = precomputeTraitIdxs(c);
    const stars = unitStars[c.id] ?? 2;
    for (const ti of pre.idxs) baseCounts[ti] += traitIsStars[ti] ? stars : 1;
    if (pre.isCollab) baseCollab += 1;
    baseQuality += c.cost * 1.5;
    baseTankSum += tankWeight(c);
  }
  for (const emb of emblems) {
    const tr = catalog.getTraitForEmblem(emb) ?? catalog.resolveTrait(emb);
    if (!tr) continue;
    const ti = traitIdxById.get(tr.id);
    if (ti !== undefined) {
      baseCounts[ti] += 1;
      if (ti === collabTraitIdx) baseCollab += 1;
    }
  }

  const rawPool = catalog.champions.filter((c) => {
    if (coreSet.has(c.id)) return false;
    if (/baronnashor/i.test(c.id)) return false;
    if (c.unlockRule !== null && !unlockedSet.has(c.id)) return false;
    return true;
  });

  const rankedPool = rawPool
    .map((c) => {
      let shared = 0;
      let lowThreshNonUnique = 0;
      for (const rawT of c.traits) {
        const tr = catalog.resolveTrait(rawT);
        if (!tr || tr.type === 'unique') continue;
        if (coreTraits.has(tr.id)) shared += 1;
        const minReq = tr.breakpoints.filter((b) => b.min >= 1).sort((a, b) => a.min - b.min)[0]?.min ?? 0;
        if (minReq >= 1 && minReq <= 3) lowThreshNonUnique += 1;
      }
      const inCollab = collabIdSet.has(c.id) || c.traits.some((t) => /collab/i.test(t));
      const collabBoost = requireCollabCount > 0 && inCollab ? 14 : 0;
      const traitTargetBoost = targetTraits > 0 ? lowThreshNonUnique * 5 : 0;
      return { champ: c, prio: shared * 6 + collabBoost + traitTargetBoost + c.cost * 1.4 };
    })
    .sort((a, b) => b.prio - a.prio)
    .slice(0, targetTraits > 0 ? 45 : 36)
    .map((x) => {
      const pre = precomputeTraitIdxs(x.champ);
      return {
        champ: x.champ,
        traitIdxs: pre.idxs,
        isCollab: pre.isCollab,
        costScore: x.champ.cost * 1.5,
        tankW: tankWeight(x.champ),
      };
    });

  const evalCounts = (
    counts: Uint8Array,
    champLen: number,
    qualityScore: number,
    tankSum: number,
    collabCount: number,
  ): { score: number; activeNonUnique: number } => {
    let traitScore = 0;
    let activeNonUnique = 0;
    let oneAway = 0;
    let orphanCount = 0;
    for (let i = 0; i < T; i += 1) {
      const cnt = counts[i];
      if (cnt === 0) continue;
      const bps = traitBps[i];
      if (bps.length === 0) continue;
      let bestW = 0;
      let hit = false;
      for (let j = 0; j < bps.length; j += 1) {
        if (cnt >= bps[j].min) {
          bestW = bps[j].weight;
          hit = true;
        }
      }
      if (hit) {
        traitScore += bestW;
        if (!traitIsUnique[i]) activeNonUnique += 1;
      } else if (!traitIsUnique[i]) {
        orphanCount += 1;
        if (bps[0] && bps[0].min - cnt === 1) oneAway += 1;
      }
    }
    const tankShare = champLen > 0 ? tankSum / champLen : 0;
    const balanceScore =
      tankShare >= 0.35 && tankShare <= 0.65 ? 12 : -Math.abs(tankShare - 0.5) * 28;
    let collabBonus = 0;
    if (requireCollabCount > 0) {
      collabBonus = Math.min(collabCount, requireCollabCount) * 10;
      if (collabCount >= requireCollabCount) collabBonus += 35;
    }
    let targetTraitBonus = 0;
    if (targetTraits > 0) {
      targetTraitBonus =
        (activeNonUnique >= targetTraits ? 240 : 0) +
        Math.min(activeNonUnique, targetTraits) * 32 +
        (activeNonUnique < targetTraits ? oneAway * 8 : 0);
    }
    return {
      score: traitScore + qualityScore + balanceScore + collabBonus + targetTraitBonus - orphanCount * 2.5,
      activeNonUnique,
    };
  };

  interface FlexState {
    addedIdxs: number[];
    key: string;
    counts: Uint8Array;
    score: number;
    activeNonUnique: number;
    qualityScore: number;
    tankSum: number;
    collabCount: number;
  }

  const baseEval = evalCounts(baseCounts, coreChamps.length, baseQuality, baseTankSum, baseCollab);
  let beam: FlexState[] = [
    {
      addedIdxs: [],
      key: '',
      counts: baseCounts,
      score: baseEval.score,
      activeNonUnique: baseEval.activeNonUnique,
      qualityScore: baseQuality,
      tankSum: baseTankSum,
      collabCount: baseCollab,
    },
  ];

  const beamWidth = targetTraits > 0 ? 48 : 40;
  const steps = Math.max(0, targetLevel - coreChamps.length);
  const coreLen = coreChamps.length;
  const scratch = new Uint8Array(T);
  for (let s = 0; s < steps; s += 1) {
    const next = new Map<string, FlexState>();
    for (let b = 0; b < beam.length; b += 1) {
      const st = beam[b];
      const lastIdx = st.addedIdxs.length > 0 ? st.addedIdxs[st.addedIdxs.length - 1] : -1;
      for (let ci = lastIdx + 1; ci < rankedPool.length; ci += 1) {
        const cand = rankedPool[ci];
        scratch.set(st.counts);
        for (let k = 0; k < cand.traitIdxs.length; k += 1) {
          scratch[cand.traitIdxs[k]] += 1;
        }
        const qualityScore = st.qualityScore + cand.costScore;
        const tankSum = st.tankSum + cand.tankW;
        const collabCount = st.collabCount + (cand.isCollab ? 1 : 0);
        const ev = evalCounts(scratch, coreLen + st.addedIdxs.length + 1, qualityScore, tankSum, collabCount);
        const nextAdded = [...st.addedIdxs, ci];
        const key = nextAdded.join(',');
        if (next.has(key)) continue;
        next.set(key, {
          addedIdxs: nextAdded,
          key,
          counts: scratch.slice(),
          score: ev.score,
          activeNonUnique: ev.activeNonUnique,
          qualityScore,
          tankSum,
          collabCount,
        });
      }
    }
    if (next.size === 0) break;
    beam = [...next.values()].sort((a, b) => b.score - a.score).slice(0, beamWidth);
  }

  beam.sort((a, b) => {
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

  const picked: FlexState[] = [];
  for (const st of beam) {
    if (picked.length >= 3) break;
    if (picked.length === 0) {
      picked.push(st);
      continue;
    }
    const curSet = new Set(st.addedIdxs);
    const diverse = picked.every((p) => {
      let diff = 0;
      for (const idx of p.addedIdxs) if (!curSet.has(idx)) diff += 1;
      return diff >= 2;
    });
    if (diverse) picked.push(st);
  }
  for (const st of beam) {
    if (picked.length >= 3) break;
    if (!picked.some((p) => p.key === st.key)) picked.push(st);
  }

  return picked.map((st, idx) => {
    const addedChampionIds = st.addedIdxs.map((ci) => rankedPool[ci].champ.id);
    const championIds = [...coreChamps.map((c) => c.id), ...addedChampionIds];
    const act = evaluateTraitActivation(championIds, emblems, catalog, { collabRoster, unitStars });
    const tankShare = championIds.length > 0 ? Number((st.tankSum / championIds.length).toFixed(3)) : 0;
    return {
      rank: idx + 1,
      targetLevel,
      championIds,
      addedChampionIds,
      activeTraits: act.summaries.filter((s) => s.active),
      activeNonUniqueCount: act.activeNonUniqueCount,
      collabCount: act.collabCount,
      orphanTraitCount: act.orphanTraitCount,
      tankShare,
      balanceStatus: balanceStatusFromShare(tankShare),
      synergyScore: Number(st.score.toFixed(2)),
      teamPlannerCode: encodeTeamPlannerCode(championIds, catalog, 'TFTSet19'),
    };
  });
}
