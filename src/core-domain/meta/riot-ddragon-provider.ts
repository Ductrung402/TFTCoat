import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import {
  AugmentSchema,
  ChampionSchema,
  ItemSchema,
  TraitSchema,
  type Augment,
  type Champion,
  type Item,
  type Trait,
} from '../schemas';
import {
  SEED_CHAMPIONS,
  SEED_ITEMS,
  SEED_TRAITS,
} from '../fixtures/seed-data';
import type { StaticSyncPayload } from './community-dragon-provider';
import type { MetaSyncOptions } from './types';

interface Set19TraitsMapFile {
  setCode?: string;
  traits: Record<
    string,
    {
      nameEn: string;
      type: Trait['type'];
      countMode: Trait['countMode'];
      breakpoints: Array<{ min: number; max: number | null; style: Trait['breakpoints'][number]['style'] }>;
    }
  >;
  champions: Record<string, string[]>;
  plannerCodes?: Record<string, string>;
}

function loadSet19TraitsMap(): Set19TraitsMapFile | null {
  const candidates = [
    join(process.cwd(), 'resources', 'data', 'set19-traits-map.json'),
    join(__dirname, '..', '..', '..', 'resources', 'data', 'set19-traits-map.json'),
  ];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      const parsed = JSON.parse(readFileSync(p, 'utf8')) as Set19TraitsMapFile;
      if (parsed && parsed.traits && parsed.champions) return parsed;
    } catch {
      continue;
    }
  }
  return null;
}

export function applySet19TraitsOverlay(
  champions: Champion[],
  traits: Trait[],
): { champions: Champion[]; traits: Trait[] } {
  const mapData = loadSet19TraitsMap();
  if (!mapData) return { champions, traits };

  const traitViById = new Map<string, string>();
  const enrichedTraits = traits.map((t) => {
    const meta = mapData.traits[t.id];
    traitViById.set(t.id, t.name.vi);
    if (!meta) return t;
    return TraitSchema.parse({
      ...t,
      name: { vi: t.name.vi, en: meta.nameEn || t.name.en },
      type: meta.type,
      countMode: meta.countMode,
      breakpoints: meta.breakpoints.map((bp) => ({
        min: bp.min,
        max: bp.max,
        style: bp.style,
        effectSummary: bp.style === 'unique' ? t.name.vi : '',
      })),
    });
  });

  const enrichedChampions = champions.map((c) => {
    const tids = mapData.champions[c.id];
    const mappedNames = tids
      ? tids.map((tid) => traitViById.get(tid)).filter((v): v is string => Boolean(v))
      : [];
    const realCode = mapData.plannerCodes?.[c.id]?.trim().toLowerCase() ?? c.plannerCode;
    const nextTraits = mappedNames.length > 0 ? mappedNames : c.traits;
    if (mappedNames.length === 0 && realCode === c.plannerCode) return c;
    return ChampionSchema.parse({
      ...c,
      traits: nextTraits,
      plannerCode: realCode,
    });
  });

  return { champions: enrichedChampions, traits: enrichedTraits };
}

const DDRAGON_BASE_URL = 'https://ddragon.leagueoflegends.com';
const REQUEST_TIMEOUT_MS = 10000;

interface DDragonImage {
  full?: string;
  icon?: string;
  group?: string;
}

interface DDragonChampionRaw {
  id: string;
  name: string;
  tier?: number;
  cost?: number;
  image?: DDragonImage;
}

interface DDragonTraitRaw {
  id: string;
  name: string;
  image?: DDragonImage;
}

interface DDragonItemRaw {
  id: string;
  name: string;
  image?: DDragonImage;
}

interface DDragonAugmentRaw {
  id: string;
  name: string;
  description?: string;
  image?: DDragonImage;
}

interface DDragonUnlockableCondition {
  name?: string;
  description?: string;
  requiredValue?: number;
}

interface DDragonUnlockableRaw {
  requiredPlayerLevel?: number;
  requiresPostCombatUnlock?: boolean;
  fieldInCombat?: boolean;
  conditions?: DDragonUnlockableCondition[];
}

interface DDragonDictionary<T> {
  data?: Record<string, T>;
}

const TANK_NAMES = new Set([
  'Alistar', 'Amumu', 'Braum', 'DrMundo', 'Galio', 'Garen', 'Gnar', 'Gragas',
  'Illaoi', 'KSante', 'Kennen', 'Kobuko', 'Leona', 'Lillia', 'Mordekaiser',
  'Nasus', 'Neeko', 'Nunu', 'Olaf', 'Rakan', 'Rell', 'Renekton', 'Sett',
  'Shyvana', 'Swain', 'Taric', 'Thresh', 'Tibbers', 'Vi', 'Wukong', 'Yorick',
  'Zac', 'BaronNashor', 'Blitzcrank',
]);

const MARKSMAN_NAMES = new Set([
  'Aphelios', 'Ashe', 'Caitlyn', 'Draven', 'Ezreal', 'Graves', 'Jhin', 'Jinx',
  'Kaisa', 'Lucian', 'MissFortune', 'Samira', 'Senna', 'Tristana', 'Varus',
  'Vayne', 'Xayah', 'Yunara', 'Zeri',
]);

const CASTER_NAMES = new Set([
  'Ahri', 'Alune', 'Annie', 'Aurora', 'Bard', 'Elise', 'Janna', 'Karthus',
  'Lulu', 'Lux', 'Malzahar', 'Mel', 'RenataGlasc', 'Seraphine', 'Sona',
  'Syndra', 'Taliyah', 'Teemo', 'TwistedFate', 'Vladimir', 'Yuumi', 'Ziggs',
  'Zoe',
]);

const ASSASSIN_NAMES = new Set([
  'Akali', 'Evelynn', 'Katarina', 'Kayn', 'Pyke', 'Qiyana', 'Smeech',
]);

const CLASS_TRAIT_RE =
  /(Arcanist|Bodyguard|Choreographer|Frontman|Hitmaker|Juggernaut|Manager|Mosher|Prodigy|Renegade|Swiftstriker|Trickshot|Virtuosos)/i;
const UNIQUE_TRAIT_RE = /UniqueTrait|IndieTrait|RisingStarTrait|SuperstarTrait/i;

function extractChampionBaseKey(rawId: string): string {
  return rawId
    .replace(/^DA_/i, '')
    .replace(/^TFT\d*_(?:Unit_)?/i, '')
    .replace(/^\d+_/, '')
    .replace(/_(?:Indie|TrueDamage|KDA|Alt|Small).*$/i, '')
    .replace(/KDA\d*$/i, '')
    .replace(/\d+$/, '');
}

function inferChampionRole(baseKey: string, cost: number): {
  role: Champion['role'];
  damageType: Champion['damageType'];
  range: number;
  stats: Champion['stats'];
  recommendedItems: string[];
} {
  const hpBase = 520 + cost * 110;
  if (TANK_NAMES.has(baseKey)) {
    return {
      role: 'Tank',
      damageType: 'magic',
      range: 1,
      stats: {
        hp: hpBase + 160,
        armor: 35 + cost * 5,
        mr: 35 + cost * 5,
        ad: 45 + cost * 4,
        as: 0.62,
        crit: 0.25,
        mana: 90,
        initialMana: 30,
      },
      recommendedItems: ['TFT_Item_WarmogsArmor', 'TFT_Item_GargoyleStoneplate', 'TFT_Item_IonicSpark'],
    };
  }
  if (MARKSMAN_NAMES.has(baseKey)) {
    return {
      role: 'Marksman',
      damageType: 'physical',
      range: 4,
      stats: {
        hp: hpBase - 40,
        armor: 20 + cost * 3,
        mr: 20 + cost * 3,
        ad: 52 + cost * 7,
        as: 0.78,
        crit: 0.25,
        mana: 70,
        initialMana: 15,
      },
      recommendedItems: ['TFT_Item_GuinsoosRageblade', 'TFT_Item_InfinityEdge', 'TFT_Item_LastWhisper'],
    };
  }
  if (CASTER_NAMES.has(baseKey)) {
    return {
      role: 'Caster',
      damageType: 'magic',
      range: 4,
      stats: {
        hp: hpBase - 30,
        armor: 20 + cost * 3,
        mr: 20 + cost * 3,
        ad: 42 + cost * 3,
        as: 0.72,
        crit: 0.25,
        mana: 60,
        initialMana: 15,
      },
      recommendedItems: ['TFT_Item_SpearOfShojin', 'TFT_Item_JeweledGauntlet', 'TFT_Item_HextechGunblade'],
    };
  }
  if (ASSASSIN_NAMES.has(baseKey)) {
    return {
      role: 'Assassin',
      damageType: 'physical',
      range: 1,
      stats: {
        hp: hpBase + 30,
        armor: 28 + cost * 4,
        mr: 28 + cost * 4,
        ad: 56 + cost * 6,
        as: 0.82,
        crit: 0.25,
        mana: 55,
        initialMana: 15,
      },
      recommendedItems: ['TFT_Item_Bloodthirster', 'TFT_Item_UnstableConcoction', 'TFT_Item_GuardianAngel'],
    };
  }
  return {
    role: 'Fighter',
    damageType: 'physical',
    range: 1,
    stats: {
      hp: hpBase + 70,
      armor: 32 + cost * 4,
      mr: 32 + cost * 4,
      ad: 55 + cost * 6,
      as: 0.75,
      crit: 0.25,
      mana: 70,
      initialMana: 20,
    },
    recommendedItems: ['TFT_Item_Bloodthirster', 'TFT_Item_TitansResolve', 'TFT_Item_SteraksGage'],
  };
}

function inferItemRoleAffinity(itemId: string, compParts: string[]): Item['roleAffinity'] {
  const joined = `${itemId} ${compParts.join(' ')}`;
  const aff = new Set<Item['roleAffinity'][number]>();
  if (/BFSword|InfinityEdge|Deathblade|Bloodthirster|LastWhisper|GiantSlayer|Madreds|Sterak|Krakens|Runaans/i.test(joined)) {
    aff.add('ad');
  }
  if (/NeedlesslyLargeRod|TearOfTheGoddess|BlueBuff|Rabadon|JeweledGauntlet|Archangel|Morello|SpearOfShojin|Nashor|Leviathan|VoidStaff|Statikk/i.test(joined)) {
    aff.add('ap');
  }
  if (/RecurveBow|Guinsoo|RapidFire|RedBuff|Kraken|LastWhisper|Leviathan|Nashor/i.test(joined)) {
    aff.add('as');
  }
  if (/ChainVest|NegatronCloak|GiantsBelt|Warmog|Gargoyle|Bramble|DragonsClaw|Sunfire|Redemption|SpiritVisage|FrozenHeart|ProtectorsVow|Crownguard|Steadfast|NightHarvester|Evenshroud/i.test(joined)) {
    aff.add('tank');
  }
  if (aff.size === 0) aff.add('utility');
  return [...aff];
}

function inferAugmentRarity(id: string): Augment['rarity'] {
  if (/III\b|PlusPlus\b|Prismatic|Crown|Destiny|Masterwork/i.test(id)) return 'prismatic';
  if (/IIMinus|IIPlus|\bII\b|Gold|Plus\b|TraitTree|LivingForge|PortableForge/i.test(id)) return 'gold';
  if (/(?:_|\b)I\b|Silver/i.test(id)) return 'silver';
  return 'gold';
}

function detectDominantSetNumber(ids: string[]): number {
  const counts = new Map<number, number>();
  for (const id of ids) {
    const match = id.match(/(?:DA_|TFT)(?:(\d+)_|[A-Za-z_]+?(\d+)(?:_|$))/);
    const numStr = match?.[1] ?? match?.[2];
    if (!numStr) continue;
    const n = Number(numStr);
    if (Number.isFinite(n) && n >= 10 && n <= 99) {
      counts.set(n, (counts.get(n) ?? 0) + 1);
    }
  }
  let bestNum = 19;
  let bestCount = 0;
  for (const [num, cnt] of counts.entries()) {
    if (cnt > bestCount || (cnt === bestCount && num > bestNum)) {
      bestNum = num;
      bestCount = cnt;
    }
  }
  return bestNum;
}

function stripUnlockHtml(raw: string): { text: string; traitHints: string[] } {
  const traitHints: string[] = [];
  const iconRe = /<img[^>]*id=["']Icon\.([^"']+)["'][^>]*\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = iconRe.exec(raw)) !== null) {
    if (m[1]) traitHints.push(m[1]);
  }
  const text = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { text, traitHints };
}

function normalizeToken(val: string): string {
  return val.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export class RiotDataDragonStaticProvider {
  async fetchStatic(options: MetaSyncOptions = {}): Promise<StaticSyncPayload> {
    const warnings: string[] = [];
    const fetchFn = options.fetchFn ?? globalThis.fetch;
    const cacheFile = options.cacheDir ? join(options.cacheDir, 'static-catalog.json') : '';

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
        }
      } catch (err) {
        warnings.push(`Static cache read failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Always fetch fresh from Riot Data Dragon when fetchFn is available (no smart version-check skip)
    if (typeof fetchFn === 'function') {
      try {
        const verRes = await fetchFn(`${DDRAGON_BASE_URL}/api/versions.json`, {
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!verRes.ok) {
          throw new Error(`versions.json HTTP ${verRes.status}`);
        }
        const versions = (await verRes.json()) as string[];
        const latestVer = Array.isArray(versions) && versions[0] ? String(versions[0]) : '';
        if (!latestVer) {
          throw new Error('versions.json returned empty array');
        }

        const dataBase = `${DDRAGON_BASE_URL}/cdn/${latestVer}/data/vi_VN`;
        const imgBase = `${DDRAGON_BASE_URL}/cdn/${latestVer}/img`;

        const [champRes, traitRes, itemRes, augRes, unlockRes] = await Promise.all([
          fetchFn(`${dataBase}/tft-champion.json`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
          fetchFn(`${dataBase}/tft-trait.json`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
          fetchFn(`${dataBase}/tft-item.json`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
          fetchFn(`${dataBase}/tft-augments.json`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
          fetchFn(`${dataBase}/tft-unlockable.json`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }).catch(
            () => null,
          ),
        ]);

        if (!champRes.ok || !traitRes.ok || !itemRes.ok || !augRes.ok) {
          throw new Error(
            `Riot Data Dragon HTTP status: champ=${champRes.status}, trait=${traitRes.status}, item=${itemRes.status}, aug=${augRes.status}`,
          );
        }

        const [champJson, traitJson, itemJson, augJson] = (await Promise.all([
          champRes.json(),
          traitRes.json(),
          itemRes.json(),
          augRes.json(),
        ])) as [
          DDragonDictionary<DDragonChampionRaw>,
          DDragonDictionary<DDragonTraitRaw>,
          DDragonDictionary<DDragonItemRaw>,
          DDragonDictionary<DDragonAugmentRaw>,
        ];

        let unlockRawMap: Record<string, DDragonUnlockableRaw> = {};
        if (unlockRes && unlockRes.ok) {
          try {
            const unlockJson = (await unlockRes.json()) as DDragonDictionary<DDragonUnlockableRaw>;
            unlockRawMap = unlockJson.data ?? {};
          } catch {
            unlockRawMap = {};
          }
        }

        const rawChamps = Object.values(champJson.data ?? {});
        const rawTraits = Object.values(traitJson.data ?? {});
        const rawItems = Object.values(itemJson.data ?? {});
        const rawAugs = Object.values(augJson.data ?? {});

        const setNum = detectDominantSetNumber(rawChamps.map((c) => c.id));

        // 1. Parse Items (preserve canonical TFT_Item_* IDs + enrich names & icons from DDragon)
        const ddragonItemsByNorm = new Map<string, DDragonItemRaw>();
        for (const ri of rawItems) {
          if (!ri?.id || !ri?.name) continue;
          ddragonItemsByNorm.set(normalizeToken(ri.id), ri);
          ddragonItemsByNorm.set(normalizeToken(ri.id.replace(/^DA_/, '')), ri);
        }

        const emblemByTraitNorm = new Map<string, string>();
        for (const ri of rawItems) {
          if (!ri?.id || !/Emblem/i.test(ri.id)) continue;
          const traitPart = ri.id
            .replace(/^DA_/, '')
            .replace(/_?Emblem.*$/i, '')
            .replace(/\d+$/, '');
          if (traitPart) {
            emblemByTraitNorm.set(normalizeToken(traitPart), ri.id);
          }
        }

        const parsedItems: Item[] = [];
        const coveredRawItemIds = new Set<string>();

        for (const seedItem of SEED_ITEMS) {
          if (seedItem.category === 'emblem' || seedItem.category === 'artifact') {
            continue;
          }
          let matchedRaw: DDragonItemRaw | undefined;
          for (const candidate of [seedItem.id, ...seedItem.aliases]) {
            const hit =
              ddragonItemsByNorm.get(normalizeToken(candidate)) ??
              ddragonItemsByNorm.get(normalizeToken(candidate.replace(/^TFT_Item_/, '')));
            if (hit) {
              matchedRaw = hit;
              break;
            }
          }

          if (matchedRaw) {
            coveredRawItemIds.add(matchedRaw.id);
          }
          const aliases = Array.from(
            new Set([
              ...seedItem.aliases,
              ...(matchedRaw ? [matchedRaw.id, matchedRaw.name] : []),
            ]),
          );
          const iconFull = matchedRaw?.image?.full;
          parsedItems.push(
            ItemSchema.parse({
              ...seedItem,
              aliases,
              name: {
                vi: matchedRaw?.name ?? seedItem.name.vi,
                en: seedItem.name.en,
              },
              iconUrl: iconFull ? `${imgBase}/tft-item/${iconFull}` : seedItem.iconUrl,
            }),
          );
        }

        // Extra Tactician's Cape / Shield if present
        const extraCraftableRecipes: Array<{
          idMatch: RegExp;
          comp: [string, string];
        }> = [
          {
            idMatch: /^DA_TacticiansCape$/i,
            comp: ['TFT_Item_Spatula', 'TFT_Item_FryingPan'],
          },
          {
            idMatch: /^DA_TacticiansShield$/i,
            comp: ['TFT_Item_FryingPan', 'TFT_Item_FryingPan'],
          },
        ];
        for (const ri of rawItems) {
          if (!ri?.id || !ri?.name || coveredRawItemIds.has(ri.id)) continue;

          const extraRecipe = extraCraftableRecipes.find((e) => e.idMatch.test(ri.id));
          if (extraRecipe) {
            coveredRawItemIds.add(ri.id);
            parsedItems.push(
              ItemSchema.parse({
                id: ri.id,
                aliases: [ri.id, ri.name],
                name: { vi: ri.name, en: ri.name },
                category: 'emblem',
                composition: extraRecipe.comp,
                isUnique: false,
                traitGranted: null,
                iconUrl: ri.image?.full ? `${imgBase}/tft-item/${ri.image.full}` : null,
                stats: {},
                roleAffinity: ['utility'],
                tier: 'S',
              }),
            );
            continue;
          }

          if (/Emblem/i.test(ri.id)) {
            coveredRawItemIds.add(ri.id);
            const traitSlug = ri.id.replace(/^DA_/, '').replace(/_?Emblem.*$/i, '');
            parsedItems.push(
              ItemSchema.parse({
                id: ri.id,
                aliases: [ri.id, ri.name],
                name: { vi: ri.name, en: ri.name },
                category: 'emblem',
                isUnique: false,
                traitGranted: traitSlug || null,
                iconUrl: ri.image?.full ? `${imgBase}/tft-item/${ri.image.full}` : null,
                stats: {},
                roleAffinity: inferItemRoleAffinity(ri.id, []),
                tier: 'A',
              }),
            );
            continue;
          }

          if (/^DA_Artifact_/i.test(ri.id)) {
            coveredRawItemIds.add(ri.id);
            parsedItems.push(
              ItemSchema.parse({
                id: ri.id,
                aliases: [ri.id, ri.name],
                name: { vi: ri.name, en: ri.name },
                category: 'artifact',
                isUnique: true,
                traitGranted: null,
                iconUrl: ri.image?.full ? `${imgBase}/tft-item/${ri.image.full}` : null,
                stats: {},
                roleAffinity: inferItemRoleAffinity(ri.id, []),
                tier: 'S',
              }),
            );
            continue;
          }

          if (/Radiant$/i.test(ri.id)) {
            coveredRawItemIds.add(ri.id);
            parsedItems.push(
              ItemSchema.parse({
                id: ri.id,
                aliases: [ri.id, ri.name],
                name: { vi: ri.name, en: ri.name },
                category: 'radiant',
                isUnique: false,
                traitGranted: null,
                iconUrl: ri.image?.full ? `${imgBase}/tft-item/${ri.image.full}` : null,
                stats: {},
                roleAffinity: inferItemRoleAffinity(ri.id, []),
                tier: 'S',
              }),
            );
          }
        }

        // 2. Parse Traits
        const traitByToken = new Map<string, Trait>();
        const parsedTraits: Trait[] = rawTraits
          .filter((t) => Boolean(t?.id) && Boolean(t?.name))
          .map((rt) => {
            const isUnique = UNIQUE_TRAIT_RE.test(rt.id);
            const isClass = !isUnique && CLASS_TRAIT_RE.test(rt.id);
            const type: Trait['type'] = isUnique ? 'unique' : isClass ? 'class' : 'origin';
            const cleanSlug = rt.id
              .replace(/^DA_/i, '')
              .replace(/(?:UniqueTrait|IndieTrait|RisingStarTrait|SuperstarTrait)$/i, '')
              .replace(/\d+$/, '');
            const emblemId = emblemByTraitNorm.get(normalizeToken(cleanSlug)) ?? null;

            const traitObj = TraitSchema.parse({
              id: rt.id,
              name: { vi: rt.name, en: rt.name },
              type,
              countMode: 'units',
              description: { vi: rt.name, en: rt.name },
              breakpoints: isUnique
                ? [{ min: 1, max: 1, style: 'unique', effectSummary: rt.name }]
                : [
                    { min: 2, max: 3, style: 'bronze', effectSummary: '' },
                    { min: 4, max: 5, style: 'silver', effectSummary: '' },
                    { min: 6, max: null, style: 'gold', effectSummary: '' },
                  ],
              emblemItemId: emblemId,
            });
            traitByToken.set(normalizeToken(cleanSlug), traitObj);
            traitByToken.set(normalizeToken(rt.name), traitObj);
            return traitObj;
          });

        // 3. Parse Unlockables
        const unlockByChampId = new Map<string, { rule: NonNullable<Champion['unlockRule']>; hints: string[] }>();
        for (const [champId, rawUnlock] of Object.entries(unlockRawMap)) {
          const cond = rawUnlock?.conditions?.[0];
          const parsedDesc = stripUnlockHtml(cond?.description ?? '');
          const descText =
            parsedDesc.text ||
            (rawUnlock?.requiredPlayerLevel
              ? `Đạt cấp ${rawUnlock.requiredPlayerLevel} để mở khóa`
              : '');
          if (!descText) continue;
          unlockByChampId.set(champId, {
            hints: parsedDesc.traitHints,
            rule: {
              description: { vi: descText, en: descText },
              requiredTrait: parsedDesc.traitHints[0],
              requiredLevel:
                rawUnlock.requiredPlayerLevel && rawUnlock.requiredPlayerLevel > 0
                  ? rawUnlock.requiredPlayerLevel
                  : undefined,
              tokens: [],
            },
          });
        }

        // 4. Parse Champions
        const nameCounts = new Map<string, number>();
        for (const rc of rawChamps) {
          if (!rc?.name) continue;
          const k = rc.name.trim().toLowerCase();
          nameCounts.set(k, (nameCounts.get(k) ?? 0) + 1);
        }

        const roleClassLookup = (role: Champion['role']): string | undefined => {
          const candidates =
            role === 'Tank'
              ? ['Bodyguard', 'Juggernaut']
              : role === 'Caster'
                ? ['Arcanist', 'Prodigy']
                : role === 'Marksman'
                  ? ['Trickshot', 'Hitmaker']
                  : role === 'Assassin'
                    ? ['Swiftstriker', 'Renegade']
                    : ['Mosher', 'Renegade'];
          for (const tok of candidates) {
            const tr = traitByToken.get(normalizeToken(tok));
            if (tr) return tr.name.vi;
          }
          return parsedTraits.find((tr) => tr.type === 'class')?.name.vi;
        };

        const parsedChampions: Champion[] = rawChamps
          .filter((c) => Boolean(c?.id) && Boolean(c?.name))
          .map((rc) => {
            const cost = Math.min(7, Math.max(1, Number(rc.cost ?? rc.tier ?? 1)));
            const baseKey = extractChampionBaseKey(rc.id);
            const archetype = inferChampionRole(baseKey, cost);

            const champTraits = new Set<string>();
            for (const tr of parsedTraits) {
              if (tr.id.startsWith(`${rc.id}_`) || tr.id.toLowerCase().includes(`${baseKey.toLowerCase()}${setNum}_`)) {
                champTraits.add(tr.name.vi);
              }
            }
            const idTokens = rc.id.replace(/\d+$/, '').split('_');
            for (const part of idTokens) {
              if (part.length < 3 || part === 'DA') continue;
              const matched = traitByToken.get(normalizeToken(part));
              if (matched) champTraits.add(matched.name.vi);
            }
            if (/KDA/i.test(rc.id)) {
              const kda = traitByToken.get('kda');
              if (kda) champTraits.add(kda.name.vi);
            }
            if (/TrueDamage/i.test(rc.id)) {
              const td = traitByToken.get('truedamage');
              if (td) champTraits.add(td.name.vi);
            }
            const unlockEntry = unlockByChampId.get(rc.id);
            if (unlockEntry) {
              for (const hint of unlockEntry.hints) {
                const matched = traitByToken.get(normalizeToken(hint));
                if (matched) champTraits.add(matched.name.vi);
              }
            }
            const fallbackClassTrait = roleClassLookup(archetype.role);
            if (fallbackClassTrait && champTraits.size < 2) {
              champTraits.add(fallbackClassTrait);
            }
            if (champTraits.size === 0 && parsedTraits[0]) {
              champTraits.add(parsedTraits[0].name.vi);
            }

            const lowerName = rc.name.trim().toLowerCase();
            const isMultiForm = (nameCounts.get(lowerName) ?? 0) > 1;
            const iconFile = rc.image?.icon || rc.image?.full;
            const gameKeys = Array.from(
              new Set(
                [
                  rc.id,
                  rc.name,
                  baseKey,
                  baseKey ? `TFT_Unit_${baseKey}` : '',
                  baseKey ? `TFT${setNum}_${baseKey}` : '',
                ].filter(Boolean),
              ),
            );

            return ChampionSchema.parse({
              id: rc.id,
              gameKeys,
              formGroup: isMultiForm ? lowerName : undefined,
              name: { vi: rc.name, en: rc.name },
              cost,
              traits: [...champTraits],
              role: archetype.role,
              damageType: archetype.damageType,
              range: archetype.range,
              iconUrl: iconFile ? `${imgBase}/tft-champion/${iconFile}` : null,
              stats: archetype.stats,
              recommendedItems: archetype.recommendedItems,
              unlockRule: unlockEntry?.rule ?? null,
              tier: cost >= 5 ? 'S' : cost === 4 ? 'A' : 'B',
            });
          });

        // 5. Parse Augments
        const parsedAugments: Augment[] = rawAugs
          .filter((a) => Boolean(a?.id) && Boolean(a?.name))
          .map((ra) => {
            const rarity = inferAugmentRarity(ra.id);
            return AugmentSchema.parse({
              id: ra.id,
              aliases: [ra.id, ra.name],
              name: { vi: ra.name, en: ra.name },
              rarity,
              globalTier: rarity === 'prismatic' ? 'A' : 'B',
              compTiers: {},
            });
          });

        if (parsedChampions.length > 0) {
          const overlaid = applySet19TraitsOverlay(
            parsedChampions,
            parsedTraits.length > 0 ? parsedTraits : traits,
          );
          champions = overlaid.champions;
          traits = overlaid.traits;
          if (parsedItems.length > 0) items = parsedItems;
          if (parsedAugments.length > 0) augments = parsedAugments;
          patch = `Set ${setNum} · ${latestVer} (Riot Data Dragon)`;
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
      } catch (err) {
        warnings.push(`Riot Data Dragon offline fallback: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (source !== 'remote-synced' && /set\s*19|da_.*19/i.test(`${patch} ${champions[0]?.id ?? ''}`)) {
      const overlaid = applySet19TraitsOverlay(champions, traits);
      champions = overlaid.champions;
      traits = overlaid.traits;
    }

    return { source, patch, syncedAt, champions, traits, items, augments, warnings };
  }
}
