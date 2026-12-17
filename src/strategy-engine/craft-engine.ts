import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { CompTemplate, LiveMatchState, LiveUnit } from '@core/schemas';

export interface CraftableItemSuggestion {
  itemId: string;
  itemName: string;
  components: [string, string];
  priority: 'core' | 'general';
  targetChampions: string[];
  alreadyOwned: boolean;
}

export interface OneAwayItemSuggestion {
  itemId: string;
  itemName: string;
  haveComponent: string;
  missingComponent: string;
  targetChampions: string[];
}

export interface CraftEvaluation {
  ownedComponents: Record<string, number>;
  equippedItems: string[];
  craftableNow: CraftableItemSuggestion[];
  oneAway: OneAwayItemSuggestion[];
  ignoredLootItems: string[];
}

export function withoutGlovesLoot(unit: LiveUnit): { kept: string[]; loot: string[] } {
  const hasTg = unit.items.some((id) => /ThiefsGloves/i.test(id));
  if (!hasTg) {
    return { kept: [...unit.items], loot: [...unit.temporaryLootItems] };
  }
  const tgOnly = unit.items.filter((id) => /ThiefsGloves/i.test(id));
  const extraLoot = [
    ...unit.items.filter((id) => !/ThiefsGloves/i.test(id)),
    ...unit.temporaryLootItems,
  ];
  return { kept: tgOnly, loot: extraLoot };
}

export function evaluateCraftSuggestions(
  state: LiveMatchState,
  pinnedComp: CompTemplate | null,
  catalog: StaticCatalog,
): CraftEvaluation {
  const ownedComponents: Record<string, number> = {};
  for (const entry of state.itemBench) {
    const resolved = catalog.resolveItem(entry.itemId);
    if (!resolved || resolved.category !== 'component') continue;
    ownedComponents[resolved.id] = (ownedComponents[resolved.id] ?? 0) + entry.count;
  }

  const equippedItems: string[] = [];
  const ignoredLootItems: string[] = [];
  for (const unit of [...state.board, ...state.bench]) {
    const { kept, loot } = withoutGlovesLoot(unit);
    for (const id of kept) {
      equippedItems.push(catalog.resolveItem(id)?.id ?? id);
    }
    for (const id of loot) {
      ignoredLootItems.push(catalog.resolveItem(id)?.id ?? id);
    }
  }

  const equippedSet = new Set(equippedItems);
  const targetHolders = new Map<string, string[]>();
  const targetItems = new Set<string>();

  if (pinnedComp) {
    for (const slot of pinnedComp.stages.final.units) {
      for (const rawItem of [...slot.items, ...slot.altItems]) {
        const resolved = catalog.resolveItem(rawItem);
        if (!resolved) continue;
        targetItems.add(resolved.id);
        const holders = targetHolders.get(resolved.id) ?? [];
        if (!holders.includes(slot.championId)) holders.push(slot.championId);
        targetHolders.set(resolved.id, holders);
      }
    }
    for (const rawCore of pinnedComp.coreItems) {
      const resolved = catalog.resolveItem(rawCore);
      if (resolved) targetItems.add(resolved.id);
    }
  }

  const craftableNow: CraftableItemSuggestion[] = [];
  const oneAway: OneAwayItemSuggestion[] = [];
  const seenPairs = new Set<string>();

  const componentIds = Object.keys(ownedComponents);
  for (let i = 0; i < componentIds.length; i += 1) {
    for (let j = i; j < componentIds.length; j += 1) {
      const a = componentIds[i];
      const b = componentIds[j];
      if (a === b && (ownedComponents[a] ?? 0) < 2) continue;
      const pairKey = [a, b].sort().join('+');
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const recipe = catalog.findRecipe(a, b);
      if (!recipe) continue;

      const isCore = targetItems.has(recipe.id);
      craftableNow.push({
        itemId: recipe.id,
        itemName: recipe.name.vi,
        components: [a, b],
        priority: isCore ? 'core' : 'general',
        targetChampions: targetHolders.get(recipe.id) ?? [],
        alreadyOwned: equippedSet.has(recipe.id),
      });
    }
  }

  craftableNow.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority === 'core' ? -1 : 1;
    if (a.alreadyOwned !== b.alreadyOwned) return a.alreadyOwned ? 1 : -1;
    return a.itemName.localeCompare(b.itemName);
  });

  const seenOneAway = new Set<string>();
  for (const itemId of targetItems) {
    const parts = catalog.getComponents(itemId);
    if (!parts) continue;
    const [p1, p2] = parts;
    const has1 = (ownedComponents[p1] ?? 0) > 0;
    const has2 = (ownedComponents[p2] ?? 0) > 0;
    const item = catalog.resolveItem(itemId);
    if (!item) continue;

    if (has1 && !has2 && !seenOneAway.has(item.id)) {
      seenOneAway.add(item.id);
      oneAway.push({
        itemId: item.id,
        itemName: item.name.vi,
        haveComponent: p1,
        missingComponent: p2,
        targetChampions: targetHolders.get(item.id) ?? [],
      });
    } else if (has2 && !has1 && !seenOneAway.has(item.id)) {
      seenOneAway.add(item.id);
      oneAway.push({
        itemId: item.id,
        itemName: item.name.vi,
        haveComponent: p2,
        missingComponent: p1,
        targetChampions: targetHolders.get(item.id) ?? [],
      });
    }
  }

  return {
    ownedComponents,
    equippedItems,
    craftableNow,
    oneAway,
    ignoredLootItems,
  };
}
