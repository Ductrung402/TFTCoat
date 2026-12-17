import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { EarlyFormation, LiveMatchState } from '@core/schemas';

export interface EarlyFormationMatch {
  formation: EarlyFormation;
  matchScore: number;
  ownedUnitCount: number;
  matchedItemsCount: number;
}

export function evaluateEarlyGuide(state: LiveMatchState, catalog: StaticCatalog): EarlyFormationMatch[] {
  const ownedChamps = new Set(
    [...state.board, ...state.bench].map((u) => catalog.resolveChampion(u.championId)?.id ?? u.championId),
  );
  for (const [cid, entry] of Object.entries(state.ownedUnits ?? {})) {
    if (entry.count > 0) ownedChamps.add(catalog.resolveChampion(cid)?.id ?? cid);
  }

  const equippedIds = new Set(
    [...state.board, ...state.bench]
      .flatMap((u) => u.items)
      .map((i) => catalog.resolveItem(i)?.id ?? i),
  );

  return catalog.earlyFormations
    .map((formation) => {
      const ownedUnitCount = formation.units.filter((u) => ownedChamps.has(u.championId)).length;
      const holderItems = formation.units.flatMap((u) => u.items);
      const matchedItemsCount = holderItems.filter((i) => equippedIds.has(i)).length;
      const matchScore = ownedUnitCount * 22 + matchedItemsCount * 20;
      return { formation, matchScore, ownedUnitCount, matchedItemsCount };
    })
    .sort((a, b) => b.matchScore - a.matchScore);
}
