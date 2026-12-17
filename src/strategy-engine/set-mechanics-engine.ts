import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { Champion, LiveMatchState } from '@core/schemas';

export interface SetMechanicsStatus {
  unlockProgress: Array<{
    championId: string;
    championName: string;
    unlocked: boolean;
    ruleText: string;
  }>;
  rewardTrack: {
    name: string;
    points: number;
    currentLevel: number;
    nextThreshold: number | null;
    nextValueLabel: string;
  };
  hyperpop: {
    points: number;
    level: number;
    nextThreshold: number | null;
  };
  collabBoard: Array<{
    championId: string;
    name: string;
    cost: number;
    traits: string[];
  }>;
}

export function buildCollabCompForLevel(level: number, catalog: StaticCatalog): Champion[] {
  const cap = Math.max(4, Math.min(9, level));
  const pool = [...catalog.champions].sort((a, b) => b.cost - a.cost);
  const picked: Champion[] = [];
  const activeTraits = new Set<string>();

  for (const cand of pool) {
    if (picked.length >= cap) break;
    if (picked.some((p) => p.id === cand.id)) continue;
    const isCollab = cand.traits.some((t) => /collab/i.test(t));
    const newTraitCount = cand.traits.filter((t) => !activeTraits.has(t)).length;
    if (isCollab || newTraitCount > 0 || picked.length < 3) {
      picked.push(cand);
      for (const t of cand.traits) activeTraits.add(t);
    }
  }
  return picked;
}

export function evaluateSetMechanics(state: LiveMatchState, catalog: StaticCatalog): SetMechanicsStatus {
  const unlockedSet = new Set(state.unlockedChampionIds);
  const unlockProgress = catalog.champions
    .filter((c) => c.unlockRule !== null)
    .map((c) => ({
      championId: c.id,
      championName: c.name.vi,
      unlocked: unlockedSet.has(c.id),
      ruleText: c.unlockRule?.description.vi ?? '',
    }));

  const blingPoints = state.setMechanicCounters.bling ?? 0;
  const tiers = catalog.setMechanics.rewardTiers;
  let currentLevel = 0;
  let nextThreshold: number | null = null;
  let nextValueLabel = 'Đã đạt mốc tối đa';
  for (const tier of tiers) {
    if (blingPoints >= tier.threshold) {
      currentLevel = tier.level;
    } else if (nextThreshold === null) {
      nextThreshold = tier.threshold;
      nextValueLabel = tier.valueLabel;
    }
  }

  const hypePoints = state.setMechanicCounters.hype ?? 0;
  const hpThresholds = catalog.setMechanics.hyperpopThresholds;
  let hypeLevel = 0;
  let nextHype: number | null = null;
  for (const th of hpThresholds) {
    if (hypePoints >= th) hypeLevel += 1;
    else if (nextHype === null) nextHype = th;
  }

  const targetCollabLevel = state.player.level >= 9 ? 9 : state.player.level >= 8 ? 8 : 7;
  const collabBoard = buildCollabCompForLevel(targetCollabLevel, catalog).map((c) => ({
    championId: c.id,
    name: c.name.vi,
    cost: c.cost,
    traits: c.traits,
  }));

  return {
    unlockProgress,
    rewardTrack: {
      name: catalog.setMechanics.rewardTrackName,
      points: blingPoints,
      currentLevel,
      nextThreshold,
      nextValueLabel,
    },
    hyperpop: {
      points: hypePoints,
      level: hypeLevel,
      nextThreshold: nextHype,
    },
    collabBoard,
  };
}
