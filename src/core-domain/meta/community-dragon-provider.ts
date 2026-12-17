import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import type { Augment, Champion, Item, Trait } from '../schemas';
import {
  SEED_CHAMPIONS,
  SEED_ITEMS,
  SEED_TRAITS,
} from '../fixtures/seed-data';
import type { MetaSyncOptions } from './types';

const CDRAGON_VI_URL = 'https://raw.communitydragon.org/latest/cdragon/tft/vi_vn.json';
const CDRAGON_RAW_ASSET_BASE = 'https://raw.communitydragon.org/latest/game/';
const DEFAULT_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const STD_COMPONENT_RE =
  /^TFT_Item_(BFSword|RecurveBow|NeedlesslyLargeRod|TearOfTheGoddess|ChainVest|NegatronCloak|GiantsBelt|SparringGloves|Spatula|FryingPan)$/i;

interface CDragonBundle {
  setData?: Array<{
    number?: number;
    mutator?: string;
    augments?: string[];
    champions?: Array<{
      apiName?: string;
      name?: string;
      cost?: number;
      traits?: string[];
      role?: string | null;
      tileIcon?: string;
      icon?: string;
      stats?: Record<string, number>;
    }>;
    traits?: Array<{
      apiName?: string;
      name?: string;
      desc?: string;
      effects?: Array<{ minUnits?: number; maxUnits?: number; style?: number }>;
    }>;
  }>;
  items?: Array<{
    apiName?: string;
    name?: string;
    icon?: string;
    composition?: string[];
    unique?: boolean;
  }>;
}

export interface StaticSyncPayload {
  source: 'remote-synced' | 'local-cache' | 'seed-fallback';
  patch: string;
  syncedAt: number;
  champions: Champion[];
  traits: Trait[];
  items: Item[];
  augments?: Augment[];
  warnings: string[];
}

function toCDragonAssetUrl(rawPath?: string): string | null {
  if (!rawPath) return null;
  const cleaned = rawPath
    .toLowerCase()
    .replace(/^\/?lol-game-data\/assets\//, '')
    .replace(/\.tex$|\.dds$/i, '.png')
    .replace(/^\/+/, '');
  return `${CDRAGON_RAW_ASSET_BASE}${cleaned}`;
}

function stripTagsAndTokens(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/@[^@]+@/g, '?')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapCDragonRole(
  role: string | null | undefined,
  apiName: string,
  range: number,
): Champion['role'] {
  if (role) {
    if (/Tank/i.test(role)) return 'Tank';
    if (/Marksman|Carry/i.test(role)) return 'Marksman';
    if (/Caster|Mage/i.test(role)) return 'Caster';
    if (/Assassin/i.test(role)) return 'Assassin';
    if (/Specialist/i.test(role)) return 'Specialist';
    if (/Fighter/i.test(role)) return 'Fighter';
  }
  if (range >= 3) {
    return /_AP\b/i.test(apiName) ? 'Caster' : 'Marksman';
  }
  return /Tank/i.test(apiName) ? 'Tank' : 'Fighter';
}

function inferItemRoleAffinity(apiName: string, compParts: string[]): Item['roleAffinity'] {
  const joined = `${apiName} ${compParts.join(' ')}`;
  const aff = new Set<Item['roleAffinity'][number]>();
  if (/BFSword|InfinityEdge|Deathblade|Bloodthirster|LastWhisper|GiantSlayer|Runaans|Sterak/i.test(joined)) {
    aff.add('ad');
  }
  if (/NeedlesslyLargeRod|TearOfTheGoddess|BlueBuff|Rabadon|JeweledGauntlet|Archangel|Morello|SpearOfShojin|Nashor/i.test(joined)) {
    aff.add('ap');
  }
  if (/RecurveBow|Guinsoo|RapidFire|Statikk|RedBuff|Kraken|LastWhisper/i.test(joined)) {
    aff.add('as');
  }
  if (/ChainVest|NegatronCloak|GiantsBelt|Warmog|Gargoyle|Bramble|DragonClaw|Sunfire|Redemption|FrozenHeart|Crownguard|Steadfast/i.test(joined)) {
    aff.add('tank');
  }
  if (aff.size === 0) aff.add('utility');
  return [...aff];
}

function inferAugmentRarity(id: string, iconPath?: string): Augment['rarity'] {
  const s = `${id} ${iconPath ?? ''}`;
  if (/_iii\b|III\b|Prismatic|Crown|Masterwork/i.test(s)) return 'prismatic';
  if (/_i\b(?!i)|_Silver\b|Silver/i.test(s)) return 'silver';
  return 'gold';
}

export class CommunityDragonStaticProvider {
  async fetchStatic(options: MetaSyncOptions = {}): Promise<StaticSyncPayload> {
    const warnings: string[] = [];
    const fetchFn = options.fetchFn ?? globalThis.fetch;
    const cacheFile = options.cacheDir ? join(options.cacheDir, 'static-catalog.json') : '';
    const maxAgeMs = options.maxAgeMs ?? DEFAULT_MAX_AGE_MS;

    let champions: Champion[] = SEED_CHAMPIONS;
    let traits: Trait[] = SEED_TRAITS;
    let items: Item[] = SEED_ITEMS;
    let augments: Augment[] | undefined;
    let patch = '19.1c';
    let syncedAt = Date.now();
    let source: StaticSyncPayload['source'] = 'seed-fallback';

    if (options.bundledSeedFile && existsSync(options.bundledSeedFile)) {
      try {
        const seedJson = JSON.parse(readFileSync(options.bundledSeedFile, 'utf8')) as Partial<StaticSyncPayload>;
        if (Array.isArray(seedJson.champions) && seedJson.champions.length > 0) champions = seedJson.champions;
        if (Array.isArray(seedJson.traits) && seedJson.traits.length > 0) traits = seedJson.traits;
        if (Array.isArray(seedJson.items) && seedJson.items.length > 0) items = seedJson.items;
        if (Array.isArray(seedJson.augments) && seedJson.augments.length > 0) augments = seedJson.augments;
        if (seedJson.patch) patch = seedJson.patch;
      } catch (err) {
        warnings.push(`Bundled seed read failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    let cacheIsFresh = false;
    if (cacheFile && existsSync(cacheFile)) {
      try {
        const cached = JSON.parse(readFileSync(cacheFile, 'utf8')) as Partial<StaticSyncPayload>;
        if (Array.isArray(cached.champions) && cached.champions.length > 0) {
          champions = cached.champions;
          if (Array.isArray(cached.traits) && cached.traits.length > 0) traits = cached.traits;
          if (Array.isArray(cached.items) && cached.items.length > 0) items = cached.items;
          if (Array.isArray(cached.augments) && cached.augments.length > 0) augments = cached.augments;
          if (cached.patch) patch = cached.patch;
          syncedAt = Number(cached.syncedAt ?? Date.now());
          source = 'local-cache';
          const ageMs = Date.now() - syncedAt;
          cacheIsFresh = Number.isFinite(ageMs) && ageMs >= 0 && ageMs < maxAgeMs;
        }
      } catch (err) {
        warnings.push(`Static cache read failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (options.force || source === 'seed-fallback' || !cacheIsFresh) {
      if (typeof fetchFn === 'function') {
        try {
          const res = await fetchFn(CDRAGON_VI_URL, { signal: AbortSignal.timeout(20000) });
          if (res.ok) {
            const bundle = (await res.json()) as CDragonBundle;
            const standardSets = (bundle.setData ?? []).filter(
              (s) => !s.mutator || /^TFTSet\d+$/i.test(s.mutator),
            );
            const pool = standardSets.length > 0 ? standardSets : (bundle.setData ?? []);
            const latestSet = [...pool].sort((a, b) => Number(b.number ?? 0) - Number(a.number ?? 0))[0];

            const parsedChamps: Champion[] = (latestSet?.champions ?? [])
              .filter(
                (c) =>
                  Boolean(c.apiName) &&
                  Boolean(c.name) &&
                  Array.isArray(c.traits) &&
                  c.traits.length > 0 &&
                  (c.cost ?? 0) >= 1 &&
                  (c.cost ?? 0) <= 7,
              )
              .slice(0, 120)
              .map((c) => {
                const apiName = String(c.apiName);
                const cost = Math.min(7, Math.max(1, Number(c.cost ?? 1)));
                const range = Math.max(1, Math.round(Number(c.stats?.range ?? 1)));
                const mappedRole = mapCDragonRole(c.role, apiName, range);
                const damageType: Champion['damageType'] =
                  /_AP\b/i.test(apiName) || mappedRole === 'Caster' ? 'magic' : 'physical';

                return {
                  id: apiName,
                  gameKeys: [apiName, String(c.name)],
                  name: { vi: String(c.name), en: String(c.name) },
                  cost,
                  traits: c.traits ?? [],
                  role: mappedRole,
                  damageType,
                  range,
                  iconUrl: toCDragonAssetUrl(c.tileIcon ?? c.icon),
                  stats: {
                    hp: Number(c.stats?.hp ?? 700),
                    armor: Number(c.stats?.armor ?? 30),
                    mr: Number(c.stats?.magicResist ?? 30),
                    ad: Number(c.stats?.damage ?? 50),
                    as: Number(c.stats?.attackSpeed ?? 0.7),
                    crit: Number(c.stats?.critChance ?? 0.25),
                    mana: Number(c.stats?.mana ?? 80),
                    initialMana: Number(c.stats?.initialMana ?? 20),
                  },
                  recommendedItems: [],
                  unlockRule: null,
                  tier: cost >= 5 ? 'S' : cost === 4 ? 'A' : 'B',
                };
              });

            const parsedTraits: Trait[] = (latestSet?.traits ?? [])
              .filter((t) => t.apiName && t.name)
              .map((t) => {
                const descClean = stripTagsAndTokens(String(t.desc ?? t.name));
                return {
                  id: String(t.apiName),
                  name: { vi: String(t.name), en: String(t.name) },
                  type: 'origin',
                  countMode: 'units',
                  description: { vi: descClean, en: descClean },
                  breakpoints: (t.effects ?? [])
                    .filter((e) => Number(e.minUnits ?? 0) >= 1)
                    .map((e) => ({
                      min: Math.max(1, Number(e.minUnits ?? 2)),
                      max: e.maxUnits && e.maxUnits < 100 ? e.maxUnits : null,
                      style:
                        e.style === 6
                          ? 'unique'
                          : e.style === 4
                            ? 'chromatic'
                            : e.style === 3
                              ? 'gold'
                              : e.style === 2
                                ? 'silver'
                                : 'bronze',
                      effectSummary: '',
                    })),
                  emblemItemId: null,
                };
              });

            const bundleItemsById = new Map<string, NonNullable<CDragonBundle['items']>[number]>();
            for (const bi of bundle.items ?? []) {
              if (bi.apiName) bundleItemsById.set(bi.apiName, bi);
            }

            // Standard base components (prefer CDragon Vietnamese labels + icons, keep seed fallback for any missing)
            const seedComponents = SEED_ITEMS.filter((i) => i.category === 'component');
            const parsedComponents = new Map<string, Item>(seedComponents.map((s) => [s.id, s]));
            for (const it of bundle.items ?? []) {
              if (!it.apiName || !it.name || !STD_COMPONENT_RE.test(it.apiName)) continue;
              const existing = parsedComponents.get(it.apiName);
              parsedComponents.set(it.apiName, {
                id: it.apiName,
                aliases: existing ? existing.aliases : [it.name],
                name: { vi: it.name, en: existing?.name.en ?? it.name },
                category: 'component',
                isUnique: false,
                traitGranted: null,
                iconUrl: toCDragonAssetUrl(it.icon) ?? existing?.iconUrl ?? null,
                stats: existing?.stats ?? {},
                roleAffinity: existing?.roleAffinity ?? [],
                tier: existing?.tier ?? 'A',
              });
            }

            // Standard completed items & emblems (prioritize TFT_Item_ first)
            const setNum = latestSet?.number ?? 18;
            const completedCandidates = (bundle.items ?? [])
              .filter(
                (it) =>
                  Boolean(it.apiName) &&
                  Boolean(it.name) &&
                  Array.isArray(it.composition) &&
                  it.composition.length === 2 &&
                  (new RegExp(`^TFT_Item_|^TFT${setNum}_Item_|^DA_(?:${setNum}_)?.*Emblem`, 'i').test(
                    String(it.apiName),
                  )),
              )
              .sort((a, b) => {
                const aStd = /^TFT_Item_/i.test(String(a.apiName)) ? 0 : 1;
                const bStd = /^TFT_Item_/i.test(String(b.apiName)) ? 0 : 1;
                return aStd - bStd;
              });

            const seenItemIds = new Set<string>();
            const parsedCompleted: Item[] = [];
            for (const it of completedCandidates) {
              const id = String(it.apiName);
              if (seenItemIds.has(id)) continue;
              seenItemIds.add(id);
              const comp = [String(it.composition![0]), String(it.composition![1])];
              parsedCompleted.push({
                id,
                aliases: [String(it.name)],
                name: { vi: String(it.name), en: String(it.name) },
                category: /Emblem/i.test(id) ? 'emblem' : 'completed',
                composition: comp,
                isUnique: Boolean(it.unique),
                traitGranted: null,
                iconUrl: toCDragonAssetUrl(it.icon),
                stats: {},
                roleAffinity: inferItemRoleAffinity(id, comp),
                tier: 'A',
              });
              if (parsedCompleted.length >= 90) break;
            }

            // Current-set Augments from latestSet.augments matched in bundle.items
            const parsedAugments: Augment[] = [];
            const seenAugIds = new Set<string>();
            for (const augId of (latestSet?.augments ?? []).slice(0, 260)) {
              if (!augId || seenAugIds.has(augId)) continue;
              seenAugIds.add(augId);
              const rawAug = bundleItemsById.get(augId);
              const augName = rawAug?.name ? String(rawAug.name) : augId.replace(/^DA_(?:\d+_)?|^TFT\d*_Augment_/i, '');
              const rarity = inferAugmentRarity(augId, rawAug?.icon);
              parsedAugments.push({
                id: augId,
                aliases: [augId, augName],
                name: { vi: augName, en: augName },
                rarity,
                globalTier: rarity === 'prismatic' ? 'A' : 'B',
                compTiers: {},
              });
            }

            if (parsedChamps.length > 0) {
              champions = parsedChamps;
              if (parsedTraits.length > 0) traits = parsedTraits;
              if (parsedCompleted.length > 0) {
                items = [...parsedComponents.values(), ...parsedCompleted];
              }
              if (parsedAugments.length > 0) {
                augments = parsedAugments;
              }
              if (latestSet?.number) patch = `Set ${latestSet.number} (CDragon Live)`;
              syncedAt = Date.now();
              source = 'remote-synced';

              if (cacheFile) {
                try {
                  mkdirSync(dirname(cacheFile), { recursive: true });
                  writeFileSync(
                    cacheFile,
                    JSON.stringify({ patch, syncedAt, champions, traits, items, augments }, null, 2),
                    'utf8',
                  );
                } catch (err) {
                  warnings.push(`Failed writing static cache: ${err instanceof Error ? err.message : String(err)}`);
                }
              }
            }
          } else {
            warnings.push(`CommunityDragon HTTP ${res.status}, using local/seed static data.`);
          }
        } catch (err) {
          warnings.push(`CommunityDragon offline fallback: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    return { source, patch, syncedAt, champions, traits, items, augments, warnings };
  }
}
