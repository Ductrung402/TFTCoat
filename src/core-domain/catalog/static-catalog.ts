import type { Augment, Champion, CompTemplate, EarlyFormation, Item, Trait } from '../schemas';
import {
  SEED_AUGMENTS,
  SEED_CHAMPIONS,
  SEED_COMPS,
  SEED_EARLY_FORMATIONS,
  SEED_ITEMS,
  SEED_SET_MECHANICS,
  SEED_TRAITS,
  type SetMechanicsDataset,
} from '../fixtures/seed-data';

function normKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9_]/g, '');
}

function normCompact(value: string): string {
  return normKey(value).replace(/_/g, '');
}

export interface CatalogDataset {
  champions: Champion[];
  traits: Trait[];
  items: Item[];
  augments: Augment[];
  comps: CompTemplate[];
  earlyFormations: EarlyFormation[];
  setMechanics: SetMechanicsDataset;
  patch?: string;
  syncedAt?: number;
}

export class StaticCatalog {
  readonly champions: Champion[];
  readonly traits: Trait[];
  readonly items: Item[];
  readonly augments: Augment[];
  readonly comps: CompTemplate[];
  readonly earlyFormations: EarlyFormation[];
  readonly setMechanics: SetMechanicsDataset;
  readonly patch: string;
  readonly syncedAt: number;

  private readonly championByKey = new Map<string, Champion>();
  private readonly championByPlanner = new Map<string, Champion>();
  private readonly itemByKey = new Map<string, Item>();
  private readonly recipeMap = new Map<string, Item>();
  private readonly augmentByKey = new Map<string, Augment>();
  private readonly traitByKey = new Map<string, Trait>();
  private readonly compById = new Map<string, CompTemplate>();

  constructor(data?: Partial<CatalogDataset>) {
    this.champions = data?.champions ?? SEED_CHAMPIONS;
    this.traits = data?.traits ?? SEED_TRAITS;
    this.items = data?.items ?? SEED_ITEMS;
    this.augments = data?.augments ?? SEED_AUGMENTS;
    this.comps = data?.comps ?? SEED_COMPS;
    this.earlyFormations = data?.earlyFormations ?? SEED_EARLY_FORMATIONS;
    this.setMechanics = data?.setMechanics ?? SEED_SET_MECHANICS;
    this.patch = data?.patch ?? '19.1c';
    this.syncedAt = data?.syncedAt ?? Date.now();

    this.champions.forEach((champ, idx) => {
      const keys = [champ.id, champ.name.vi, champ.name.en, ...champ.gameKeys];
      for (const k of keys) {
        if (!k) continue;
        this.championByKey.set(normKey(k), champ);
        this.championByKey.set(normCompact(k), champ);
      }
      const pCode = (champ.plannerCode || (idx + 1).toString(16).padStart(3, '0')).toLowerCase();
      if (!champ.plannerCode) {
        champ.plannerCode = pCode;
      }
      this.championByPlanner.set(pCode, champ);
    });

    for (const item of this.items) {
      const keys = [item.id, item.name.vi, item.name.en, ...item.aliases];
      for (const k of keys) {
        if (!k) continue;
        this.itemByKey.set(normKey(k), item);
        this.itemByKey.set(normCompact(k), item);
      }
      if (item.composition && item.composition.length === 2) {
        const pair = [item.composition[0], item.composition[1]].sort().join('+');
        this.recipeMap.set(pair, item);
      }
    }

    for (const aug of this.augments) {
      const strippedId = aug.id.replace(/^(?:tft\d*_augment_|tft_augment_|da_(?:\d+_)?)/i, '');
      const keys = [aug.id, strippedId, aug.name.vi, aug.name.en, ...aug.aliases];
      for (const k of keys) {
        if (!k) continue;
        this.augmentByKey.set(normKey(k), aug);
        this.augmentByKey.set(normCompact(k), aug);
      }
    }

    for (const trait of this.traits) {
      const keys = [trait.id, trait.name.vi, trait.name.en];
      for (const k of keys) {
        if (!k) continue;
        this.traitByKey.set(normKey(k), trait);
        this.traitByKey.set(normCompact(k), trait);
      }
    }

    for (const comp of this.comps) {
      this.compById.set(comp.id, comp);
    }
  }

  resolveChampion(raw: string): Champion | null {
    if (!raw) return null;
    const direct = this.championByKey.get(normKey(raw)) ?? this.championByKey.get(normCompact(raw));
    if (direct) return direct;
    const stripped = raw
      .trim()
      .replace(/^(?:tft(?:_unit|\d+)?_|da_(?:\d+_)?)/i, '')
      .replace(/\d+$/, '');
    if (!stripped) return null;
    return this.championByKey.get(normKey(stripped)) ?? this.championByKey.get(normCompact(stripped)) ?? null;
  }

  resolveChampionByPlannerCode(code: string): Champion | null {
    const normalized = code.trim().toLowerCase().padStart(3, '0');
    return this.championByPlanner.get(normalized) ?? null;
  }

  sameChampionGroup(aRaw: string, bRaw: string): boolean {
    const a = this.resolveChampion(aRaw);
    const b = this.resolveChampion(bRaw);
    if (!a || !b) return false;
    if (a.id === b.id) return true;
    return Boolean(a.formGroup && b.formGroup && a.formGroup === b.formGroup);
  }

  resolveItem(raw: string): Item | null {
    if (!raw) return null;
    return this.itemByKey.get(normKey(raw)) ?? this.itemByKey.get(normCompact(raw)) ?? null;
  }

  findRecipe(partARaw: string, partBRaw: string): Item | null {
    const a = this.resolveItem(partARaw);
    const b = this.resolveItem(partBRaw);
    if (!a || !b) return null;
    const key = [a.id, b.id].sort().join('+');
    return this.recipeMap.get(key) ?? null;
  }

  getComponents(itemRaw: string): [string, string] | null {
    const item = this.resolveItem(itemRaw);
    if (!item?.composition || item.composition.length !== 2) return null;
    return [item.composition[0], item.composition[1]];
  }

  resolveAugment(raw: string): Augment | null {
    if (!raw) return null;
    const direct = this.augmentByKey.get(normKey(raw)) ?? this.augmentByKey.get(normCompact(raw));
    if (direct) return direct;
    const stripped = raw.trim().replace(/^(?:tft\d*_augment_|tft_augment_|da_(?:\d+_)?)/i, '');
    if (!stripped) return null;
    return this.augmentByKey.get(normKey(stripped)) ?? this.augmentByKey.get(normCompact(stripped)) ?? null;
  }

  resolveTrait(raw: string): Trait | null {
    if (!raw) return null;
    return this.traitByKey.get(normKey(raw)) ?? this.traitByKey.get(normCompact(raw)) ?? null;
  }

  getTraitForEmblem(itemRaw: string): Trait | null {
    if (!itemRaw) return null;
    const item = this.resolveItem(itemRaw);
    if (item?.traitGranted) {
      const byGranted = this.resolveTrait(item.traitGranted);
      if (byGranted) return byGranted;
      const stripped = item.traitGranted.replace(/^DA_/i, '').replace(/\d+$/, '');
      const bySlug =
        this.resolveTrait(`DA_${stripped}19`) ??
        this.traits.find((t) => normCompact(t.id).includes(normCompact(stripped)));
      if (bySlug) return bySlug;
    }
    if (item) {
      const byEmblemId = this.traits.find(
        (t) => t.emblemItemId && normCompact(t.emblemItemId) === normCompact(item.id),
      );
      if (byEmblemId) return byEmblemId;
    }
    const slug = itemRaw
      .trim()
      .replace(/^DA_/i, '')
      .replace(/^TFT\d*_Item_/i, '')
      .replace(/_?Emblem.*$/i, '')
      .replace(/^An\s+/i, '');
    if (!slug) return null;
    return (
      this.resolveTrait(slug) ??
      this.traits.find((t) => normCompact(t.id).includes(normCompact(slug))) ??
      null
    );
  }

  getComp(id: string): CompTemplate | null {
    return this.compById.get(id) ?? null;
  }

  toSnapshot() {
    return {
      patch: this.patch,
      syncedAt: this.syncedAt,
      champions: this.champions,
      traits: this.traits,
      items: this.items,
      augments: this.augments,
      comps: this.comps,
      earlyFormations: this.earlyFormations,
      setMechanics: this.setMechanics,
    };
  }
}
