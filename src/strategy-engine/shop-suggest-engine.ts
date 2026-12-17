import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { CompTemplate, LiveMatchState } from '@core/schemas';
import { selectCompStageTab } from './stage-tabs';

export interface ShopSlotMark {
  slotIndex: number;
  championId: string | null;
  championName: string;
  highlighted: boolean;
  reason: 'target' | 'three-star' | 'early-guide' | 'skipped-two-star' | 'none';
  targetStars: number;
  currentStars: number;
}

export interface ShopSuggestOptions {
  skipTwoStar?: boolean;
  earlyStageLock?: boolean;
}

export function evaluateShopSuggestions(
  state: LiveMatchState,
  pinnedComp: CompTemplate | null,
  catalog: StaticCatalog,
  opts: ShopSuggestOptions = {},
): ShopSlotMark[] {
  const skipTwoStar = opts.skipTwoStar ?? true;
  const tab = selectCompStageTab(state.stage, state.player.level, pinnedComp);
  const activePlan =
    pinnedComp?.stages[tab] ?? pinnedComp?.stages.final ?? null;

  const targetUnits = new Map<string, { targetStars: number; reason: 'target' | 'early-guide' }>();

  if (activePlan) {
    for (const slot of activePlan.units) {
      const prev = targetUnits.get(slot.championId);
      targetUnits.set(slot.championId, {
        targetStars: Math.max(prev?.targetStars ?? 0, slot.targetStars),
        reason: 'target',
      });
    }
    if (pinnedComp && tab !== 'final') {
      for (const slot of pinnedComp.stages.final.units) {
        const prev = targetUnits.get(slot.championId);
        targetUnits.set(slot.championId, {
          targetStars: Math.max(prev?.targetStars ?? 0, slot.targetStars),
          reason: 'target',
        });
      }
    }
  } else if (opts.earlyStageLock !== false) {
    for (const early of catalog.earlyFormations.slice(0, 2)) {
      for (const u of early.units) {
        if (!targetUnits.has(u.championId)) {
          targetUnits.set(u.championId, { targetStars: u.targetStars, reason: 'early-guide' });
        }
      }
    }
  }

  // Merge board+bench live stars AND Sidecar ShopPurchaseTracker ownedUnits stars
  const maxStarsByChamp = new Map<string, number>();
  for (const owned of [...state.board, ...state.bench]) {
    const resolved = catalog.resolveChampion(owned.championId)?.id ?? owned.championId;
    const prev = maxStarsByChamp.get(resolved) ?? 0;
    if (owned.stars > prev) maxStarsByChamp.set(resolved, owned.stars);
  }
  for (const [cid, entry] of Object.entries(state.ownedUnits ?? {})) {
    const resolved = catalog.resolveChampion(cid)?.id ?? cid;
    const prev = maxStarsByChamp.get(resolved) ?? 0;
    if (entry.stars > prev) maxStarsByChamp.set(resolved, entry.stars);
  }

  const findOwnedStars = (champId: string): number => {
    let best = 0;
    for (const [ownedId, stars] of maxStarsByChamp.entries()) {
      if (ownedId === champId || catalog.sameChampionGroup(ownedId, champId)) {
        if (stars > best) best = stars;
      }
    }
    return best;
  };

  return state.shop.map((slot) => {
    if (slot.sold || !slot.championId) {
      return {
        slotIndex: slot.slotIndex,
        championId: null,
        championName: '',
        highlighted: false,
        reason: 'none',
        targetStars: 0,
        currentStars: 0,
      };
    }

    const champ = catalog.resolveChampion(slot.championId);
    const canonicalId = champ?.id ?? slot.championId;
    const champName = champ?.name.vi ?? canonicalId;

    let matchTarget: { targetStars: number; reason: 'target' | 'early-guide' } | null = null;
    for (const [tId, meta] of targetUnits.entries()) {
      if (tId === canonicalId || catalog.sameChampionGroup(tId, canonicalId)) {
        matchTarget = meta;
        break;
      }
    }

    if (!matchTarget) {
      return {
        slotIndex: slot.slotIndex,
        championId: canonicalId,
        championName: champName,
        highlighted: false,
        reason: 'none',
        targetStars: 0,
        currentStars: findOwnedStars(canonicalId),
      };
    }

    const currentStars = findOwnedStars(canonicalId);
    if (skipTwoStar && currentStars >= 2 && matchTarget.targetStars < 3) {
      return {
        slotIndex: slot.slotIndex,
        championId: canonicalId,
        championName: champName,
        highlighted: false,
        reason: 'skipped-two-star',
        targetStars: matchTarget.targetStars,
        currentStars,
      };
    }

    return {
      slotIndex: slot.slotIndex,
      championId: canonicalId,
      championName: champName,
      highlighted: true,
      reason: matchTarget.targetStars >= 3 ? 'three-star' : matchTarget.reason,
      targetStars: matchTarget.targetStars,
      currentStars,
    };
  });
}
