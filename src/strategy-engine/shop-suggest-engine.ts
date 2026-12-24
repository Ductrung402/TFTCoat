import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { CompTemplate, LiveMatchState } from '@core/schemas';

export interface ShopSlotMark {
  slotIndex: number;
  championId: string | null;
  championName: string;
  highlighted: boolean;
  reason: 'target' | 'three-star' | 'early-guide' | 'smeech-unlock' | 'skipped-two-star' | 'none';
  targetStars: number;
  currentStars: number;
}

export interface ShopSuggestOptions {
  skipTwoStar?: boolean;
  earlyStageLock?: boolean;
  smeechWantedIds?: string[];
}

export function evaluateShopSuggestions(
  state: LiveMatchState,
  pinnedComp: CompTemplate | null,
  catalog: StaticCatalog,
  opts: ShopSuggestOptions = {},
): ShopSlotMark[] {
  const skipTwoStar = opts.skipTwoStar ?? true;
  const activePlan = pinnedComp?.stages.final ?? null;

  const targetUnits = new Map<string, { targetStars: number; reason: 'target' | 'early-guide' }>();

  if (activePlan) {
    for (const slot of activePlan.units) {
      const prev = targetUnits.get(slot.championId);
      targetUnits.set(slot.championId, {
        targetStars: Math.max(prev?.targetStars ?? 0, slot.targetStars),
        reason: 'target',
      });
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

  const smeechWantedSet = new Set(
    (opts.smeechWantedIds ?? [])
      .map((id) => catalog.resolveChampion(id)?.id ?? id)
      .filter(Boolean),
  );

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
      const currentStars = findOwnedStars(canonicalId);
      const isSmeechBait =
        currentStars === 0 &&
        smeechWantedSet.size > 0 &&
        [...smeechWantedSet].some(
          (wId) => wId === canonicalId || catalog.sameChampionGroup(wId, canonicalId),
        );
      if (isSmeechBait) {
        return {
          slotIndex: slot.slotIndex,
          championId: canonicalId,
          championName: champName,
          highlighted: true,
          reason: 'smeech-unlock',
          targetStars: 1,
          currentStars: 0,
        };
      }
      return {
        slotIndex: slot.slotIndex,
        championId: canonicalId,
        championName: champName,
        highlighted: false,
        reason: 'none',
        targetStars: 0,
        currentStars,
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
