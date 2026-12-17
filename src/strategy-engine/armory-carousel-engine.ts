import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { CompTemplate, LiveMatchState, TierRank } from '@core/schemas';
import { evaluateCraftSuggestions } from './craft-engine';
import { evaluateTeamBalance } from './team-balance-engine';

export const BALANCE_BONUS = 15;

export interface ArmoryChoiceRank {
  itemId: string;
  itemName: string;
  score: number;
  grade: TierRank;
  reasons: string[];
  holderChampions: string[];
}

export interface CarouselPriority {
  topComponents: Array<{ itemId: string; itemName: string; needCount: number; unlocksNow: string[] }>;
  offers: Array<{ itemId: string; itemName: string; championId: string | null; score: number }>;
}

function gradeFromScore(score: number): TierRank {
  if (score >= 80) return 'S';
  if (score >= 60) return 'A';
  if (score >= 40) return 'B';
  return 'C';
}

export function evaluateArmoryChoices(
  choices: string[],
  state: LiveMatchState,
  pinnedComp: CompTemplate | null,
  catalog: StaticCatalog,
): ArmoryChoiceRank[] {
  const craft = evaluateCraftSuggestions(state, pinnedComp, catalog);
  const balance = evaluateTeamBalance(state, catalog);
  const ownedUniqueIds = new Set(
    craft.equippedItems.filter((id) => catalog.resolveItem(id)?.isUnique),
  );

  const compUnitSlots = pinnedComp?.stages.final.units ?? [];
  const neededItemHolders = new Map<string, string[]>();
  for (const slot of compUnitSlots) {
    for (const rawItem of [...slot.items, ...slot.altItems]) {
      const item = catalog.resolveItem(rawItem);
      if (!item) continue;
      const list = neededItemHolders.get(item.id) ?? [];
      if (!list.includes(slot.championId)) list.push(slot.championId);
      neededItemHolders.set(item.id, list);
    }
  }

  return choices
    .slice(0, 8)
    .map((rawId) => {
      const item = catalog.resolveItem(rawId);
      if (!item) {
        return {
          itemId: rawId,
          itemName: rawId,
          score: 30,
          grade: 'C' as TierRank,
          reasons: ['Unknown item'],
          holderChampions: [],
        };
      }

      let score = item.tier === 'S' ? 52 : item.tier === 'A' ? 44 : 36;
      const reasons: string[] = [];
      let holderChampions = [...(neededItemHolders.get(item.id) ?? [])];

      if (holderChampions.length > 0) {
        score += 30;
        reasons.push('Khớp đồ chuẩn đội hình');
      }

      if (pinnedComp?.coreItems.some((c) => catalog.resolveItem(c)?.id === item.id)) {
        score += 12;
        reasons.push('Trang bị lõi');
      }

      if (item.category === 'emblem' && pinnedComp?.neededEmblems.some((e) => catalog.resolveItem(e)?.id === item.id)) {
        score += 32;
        reasons.push('Bù Ấn còn thiếu');
      }

      if (item.category === 'component') {
        const completes = craft.oneAway.filter((o) => o.missingComponent === item.id);
        if (completes.length > 0) {
          score += 24;
          reasons.push(`Ghép ngay: ${completes[0].itemName}`);
          holderChampions = [...new Set([...holderChampions, ...completes[0].targetChampions])];
        }
      }

      if (balance.ready && balance.status === 'low-tank' && item.roleAffinity.includes('tank')) {
        score += BALANCE_BONUS;
        reasons.push('Bù chống chịu (+Balance)');
      } else if (
        balance.ready &&
        balance.status === 'low-damage' &&
        item.roleAffinity.some((r) => r === 'ad' || r === 'ap' || r === 'as')
      ) {
        score += BALANCE_BONUS;
        reasons.push('Bù sát thương (+Balance)');
      }

      if (item.isUnique && ownedUniqueIds.has(item.id)) {
        score -= 25;
        reasons.push('Trùng đồ Duy nhất đang có');
      }

      if (holderChampions.length === 0) {
        holderChampions = compUnitSlots
          .filter((u) => {
            const c = catalog.resolveChampion(u.championId);
            if (!c) return false;
            if (item.roleAffinity.includes('tank')) return c.role === 'Tank' || c.role === 'Fighter';
            if (item.roleAffinity.includes('ap')) return c.role === 'Caster';
            return c.role === 'Marksman' || c.role === 'Fighter' || c.role === 'Assassin';
          })
          .map((u) => u.championId);
      }

      const clamped = Math.max(0, Math.min(100, score));
      return {
        itemId: item.id,
        itemName: item.name.vi,
        score: clamped,
        grade: gradeFromScore(clamped),
        reasons,
        holderChampions: holderChampions.slice(0, 3),
      };
    })
    .sort((a, b) => b.score - a.score);
}

export function evaluateCarouselOffers(
  state: LiveMatchState,
  pinnedComp: CompTemplate | null,
  catalog: StaticCatalog,
): CarouselPriority {
  const craft = evaluateCraftSuggestions(state, pinnedComp, catalog);
  const componentDemand = new Map<string, { needCount: number; unlocksNow: string[] }>();

  const targetItemIds = new Set<string>(pinnedComp?.coreItems ?? []);
  for (const slot of pinnedComp?.stages.final.units ?? []) {
    for (const id of slot.items) targetItemIds.add(id);
  }

  for (const itemId of targetItemIds) {
    const parts = catalog.getComponents(itemId);
    if (!parts) continue;
    for (const p of parts) {
      const cur = componentDemand.get(p) ?? { needCount: 0, unlocksNow: [] };
      cur.needCount += 1;
      componentDemand.set(p, cur);
    }
  }

  for (const one of craft.oneAway) {
    const cur = componentDemand.get(one.missingComponent) ?? { needCount: 1, unlocksNow: [] };
    cur.needCount += 2;
    if (!cur.unlocksNow.includes(one.itemName)) cur.unlocksNow.push(one.itemName);
    componentDemand.set(one.missingComponent, cur);
  }

  const topComponents = [...componentDemand.entries()]
    .map(([itemId, meta]) => ({
      itemId,
      itemName: catalog.resolveItem(itemId)?.name.vi ?? itemId,
      needCount: meta.needCount,
      unlocksNow: meta.unlocksNow,
    }))
    .sort((a, b) => b.needCount - a.needCount)
    .slice(0, 4);

  const compUnitsSet = new Set(pinnedComp?.stages.final.units.map((u) => u.championId) ?? []);
  const offers = state.carouselOffers
    .map((offer) => {
      const item = offer.itemId ? catalog.resolveItem(offer.itemId) : null;
      const demand = item ? componentDemand.get(item.id) : undefined;
      let score = (demand?.needCount ?? 0) * 18 + (demand?.unlocksNow.length ? 25 : 0);
      if (offer.championId && compUnitsSet.has(offer.championId)) score += 15;
      return {
        itemId: item?.id ?? offer.itemId ?? '',
        itemName: item?.name.vi ?? offer.itemId ?? '',
        championId: offer.championId,
        score,
      };
    })
    .sort((a, b) => b.score - a.score);

  return { topComponents, offers };
}
