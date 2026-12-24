import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { Champion, CompTemplate, LiveMatchState } from '@core/schemas';
import {
  solveSmeechUnlock,
  type SmeechSolveMode,
  type SmeechUnlockResult,
} from './smeech-unlock-solver';
import {
  solveTraitFlexBoard,
  type TraitFlexBoardSuggestion,
} from './trait-flex-engine';

export interface SetMechanicsOptions {
  smeechMode?: SmeechSolveMode;
  smeechTargetActive?: boolean;
  collabRoster?: string[];
  collabTargetLevel?: 7 | 8 | 9;
}

export interface SetMechanicsStatus {
  unlockProgress: Array<{
    championId: string;
    championName: string;
    unlocked: boolean;
    ruleText: string;
  }>;
  smeechUnlock: SmeechUnlockResult;
  smeechTargetActive: boolean;
  smeechMode: SmeechSolveMode;
  collabRoster: string[];
  collabTargetLevel: 7 | 8 | 9;
  collabSuggestions: TraitFlexBoardSuggestion[];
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
  const targetLvl: 7 | 8 | 9 = level >= 9 ? 9 : level >= 8 ? 8 : 7;
  const suggestions = solveTraitFlexBoard({ targetLevel: targetLvl, coreUnits: [] }, catalog);
  if (suggestions[0]?.championIds.length) {
    return suggestions[0].championIds
      .map((id) => catalog.resolveChampion(id))
      .filter((c): c is Champion => c !== null);
  }
  const cap = Math.max(4, Math.min(9, level));
  return [...catalog.champions].sort((a, b) => b.cost - a.cost).slice(0, cap);
}

export function evaluateSetMechanics(
  state: LiveMatchState,
  catalog: StaticCatalog,
  pinnedComp: CompTemplate | null = null,
  opts: SetMechanicsOptions = {},
): SetMechanicsStatus {
  const unlockedSet = new Set(state.unlockedChampionIds);
  const ownedIds = Array.from(
    new Set([
      ...state.board.map((u) => u.championId),
      ...state.bench.map((u) => u.championId),
      ...Object.keys(state.ownedUnits ?? {}),
    ]),
  );
  const emblemIds: string[] = [];
  for (const entry of state.itemBench) {
    if (catalog.resolveItem(entry.itemId)?.category === 'emblem') {
      for (let k = 0; k < entry.count; k += 1) emblemIds.push(entry.itemId);
    }
  }
  for (const unit of [...state.board, ...state.bench]) {
    for (const itemId of unit.items) {
      if (catalog.resolveItem(itemId)?.category === 'emblem') emblemIds.push(itemId);
    }
  }

  const smeechMode: SmeechSolveMode = opts.smeechMode ?? 'optimal_swap';
  const smeechTargetActive = Boolean(opts.smeechTargetActive);
  const collabRoster = opts.collabRoster ?? [];
  const defaultLevel: 7 | 8 | 9 =
    state.player.level >= 9 ? 9 : state.player.level >= 8 ? 8 : 7;
  const collabTargetLevel: 7 | 8 | 9 = opts.collabTargetLevel ?? defaultLevel;

  const coreSeedIds =
    state.board.length > 0
      ? state.board.map((u) => u.championId)
      : ownedIds.length > 0
        ? ownedIds
        : (pinnedComp?.stages.final.units.map((u) => u.championId) ?? []);

  const smeechUnlock = solveSmeechUnlock(
    {
      boardUnits: coreSeedIds,
      emblems: emblemIds,
      ownedUnits: ownedIds,
      unlockedChampionIds: state.unlockedChampionIds,
      collabRoster,
      maxSlots: state.player.level >= 10 ? 10 : 9,
      targetTraits: 9,
      mode: smeechMode,
    },
    catalog,
  );

  const liveItemIds = Array.from(
    new Set([
      ...state.itemBench.map((e) => e.itemId),
      ...state.board.flatMap((u) => u.items),
      ...state.bench.flatMap((u) => u.items),
    ]),
  );

  const collabSuggestions = solveTraitFlexBoard(
    {
      targetLevel: collabTargetLevel,
      coreUnits:
        collabRoster.length > 0
          ? collabRoster.slice(0, Math.min(3, collabRoster.length))
          : coreSeedIds.slice(0, 3),
      lockedUnits: collabRoster.length > 0 ? collabRoster.slice(0, Math.min(3, collabRoster.length)) : [],
      currentBoard: state.board.map((u) => u.championId),
      benchUnits: state.bench.map((u) => u.championId),
      emblems: emblemIds,
      items: liveItemIds,
      collabRoster,
      unlockedChampionIds: state.unlockedChampionIds,
      metaComps: catalog.comps,
      currentLevel: state.player.level,
    },
    catalog,
  );

  const unlockProgress = catalog.champions
    .filter((c) => c.unlockRule !== null)
    .map((c) => {
      const baseText = c.unlockRule?.description.vi ?? '';
      const isSmeech = /smeech/i.test(`${c.id} ${c.name.en}`);
      return {
        championId: c.id,
        championName: c.name.vi,
        unlocked: unlockedSet.has(c.id),
        ruleText: isSmeech
          ? `${baseText} (${smeechUnlock.currentActiveNonUnique}/${smeechUnlock.targetTraits} hệ)`
          : baseText,
      };
    });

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

  const primaryCollabUnits =
    collabSuggestions[0]?.championIds
      .map((id) => catalog.resolveChampion(id))
      .filter((c): c is Champion => c !== null) ?? [];
  const collabBoard = primaryCollabUnits.map((c) => ({
    championId: c.id,
    name: c.name.vi,
    cost: c.cost,
    traits: c.traits,
  }));

  return {
    unlockProgress,
    smeechUnlock,
    smeechTargetActive,
    smeechMode,
    collabRoster,
    collabTargetLevel,
    collabSuggestions,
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
