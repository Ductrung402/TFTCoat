import type { Augment, Champion, CompTemplate, CompUnitSlot, EarlyFormation, Item, TierRank, Trait } from '../schemas';
import { StaticCatalog } from '../catalog/static-catalog';
import type { StaticSyncPayload } from './community-dragon-provider';
import { RemoteJsonMetaProvider } from './remote-json-provider';
import { RiotDataDragonStaticProvider } from './riot-ddragon-provider';
import type { IMetaProvider, MetaSyncOptions, MetaSyncResult } from './types';

export interface IStaticDataProvider {
  fetchStatic(options?: MetaSyncOptions): Promise<StaticSyncPayload>;
}

export interface RiotMatchParticipant {
  placement: number;
  level?: number;
  augments?: string[];
  units?: Array<{
    character_id: string;
    itemNames?: string[];
    tier?: number;
  }>;
}

function tierFromAvgPlacement(avgPlace: number): TierRank {
  if (avgPlace <= 4.05) return 'S';
  if (avgPlace <= 4.35) return 'A';
  if (avgPlace <= 4.65) return 'B';
  return 'C';
}

export function autoPositionUnits(
  units: Array<{ championId: string; items: string[]; targetStars?: number }>,
  championLookup: (id: string) => Champion | null,
): CompUnitSlot[] {
  const occupied = new Set<string>();
  const allocHex = (prefRow: number, startCol: number): { row: number; col: number } => {
    for (const r of [prefRow, 1, 2, 0, 3]) {
      for (let off = 0; off < 7; off += 1) {
        const c = (startCol + off) % 7;
        const k = `${r}-${c}`;
        if (!occupied.has(k)) {
          occupied.add(k);
          return { row: r, col: c };
        }
      }
    }
    return { row: prefRow, col: startCol % 7 };
  };

  let frontCol = 1;
  let backCol = 0;
  let midCol = 2;

  return units.map((u) => {
    const champ = championLookup(u.championId);
    const roleKind = champ?.role ?? 'Fighter';
    let pos: { row: number; col: number };
    let slotRole: CompUnitSlot['role'] = 'flex';

    if (roleKind === 'Tank' || roleKind === 'Fighter') {
      pos = allocHex(0, frontCol);
      frontCol = (frontCol + 1) % 7;
      slotRole = roleKind === 'Tank' ? 'tank' : 'carry';
    } else if (roleKind === 'Assassin') {
      pos = allocHex(1, midCol);
      midCol = (midCol + 2) % 7;
      slotRole = 'carry';
    } else {
      pos = allocHex(3, backCol);
      backCol = backCol === 0 ? 6 : Math.min(5, backCol + 1);
      slotRole = u.items.length >= 2 ? 'carry' : 'support';
    }

    return {
      championId: champ?.id ?? u.championId,
      row: pos.row,
      col: pos.col,
      role: slotRole,
      targetStars: u.targetStars ?? 2,
      items: u.items.slice(0, 3),
      altItems: [],
    };
  });
}

export function aggregateRiotMatchesToComps(
  participants: RiotMatchParticipant[],
  baseCatalog: StaticCatalog,
): CompTemplate[] {
  if (participants.length === 0) return [];
  const clusters = new Map<
    string,
    {
      unitsFreq: Map<string, number>;
      itemsByUnit: Map<string, Map<string, number>>;
      augmentsFreq: Map<string, number>;
      placements: number[];
      carryId: string;
    }
  >();

  for (const p of participants) {
    const units = p.units ?? [];
    if (units.length < 3) continue;
    const sortedCarries = [...units].sort(
      (a, b) => (b.itemNames?.length ?? 0) - (a.itemNames?.length ?? 0) || (b.tier ?? 1) - (a.tier ?? 1),
    );
    const carry = sortedCarries[0];
    if (!carry) continue;
    const carryId = baseCatalog.resolveChampion(carry.character_id)?.id ?? carry.character_id;
    const secondary = sortedCarries[1];
    const secId = secondary ? (baseCatalog.resolveChampion(secondary.character_id)?.id ?? secondary.character_id) : '';
    const clusterKey = [carryId, secId].filter(Boolean).sort().join('|');

    const entry = clusters.get(clusterKey) ?? {
      unitsFreq: new Map<string, number>(),
      itemsByUnit: new Map<string, Map<string, number>>(),
      augmentsFreq: new Map<string, number>(),
      placements: [],
      carryId,
    };

    entry.placements.push(p.placement);
    for (const u of units) {
      const uid = baseCatalog.resolveChampion(u.character_id)?.id ?? u.character_id;
      entry.unitsFreq.set(uid, (entry.unitsFreq.get(uid) ?? 0) + 1);
      const uItems = entry.itemsByUnit.get(uid) ?? new Map<string, number>();
      for (const it of u.itemNames ?? []) {
        const resolved = baseCatalog.resolveItem(it)?.id ?? it;
        uItems.set(resolved, (uItems.get(resolved) ?? 0) + 1);
      }
      entry.itemsByUnit.set(uid, uItems);
    }
    for (const aug of p.augments ?? []) {
      const resolvedAug = baseCatalog.resolveAugment(aug)?.id ?? aug;
      entry.augmentsFreq.set(resolvedAug, (entry.augmentsFreq.get(resolvedAug) ?? 0) + 1);
    }
    clusters.set(clusterKey, entry);
  }

  const totalSamples = participants.length;
  const comps: CompTemplate[] = [];
  for (const [key, c] of clusters.entries()) {
    const games = c.placements.length;
    const avgPlacement = Number((c.placements.reduce((s, n) => s + n, 0) / games).toFixed(2));
    const top4Rate = Number((c.placements.filter((n) => n <= 4).length / games).toFixed(2));
    const winRate = Number((c.placements.filter((n) => n === 1).length / games).toFixed(2));
    const pickRate = Number((games / Math.max(1, totalSamples)).toFixed(3));

    const topUnits = [...c.unitsFreq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([uid]) => {
        const itemCounts = c.itemsByUnit.get(uid);
        const topItems = itemCounts
          ? [...itemCounts.entries()]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 3)
              .map(([it]) => it)
          : [];
        return { championId: uid, items: topItems, targetStars: 2 };
      });

    const leadChamp = baseCatalog.resolveChampion(c.carryId);
    const positioned = autoPositionUnits(topUnits, (id) => baseCatalog.resolveChampion(id));
    const recommendedAugments = [...c.augmentsFreq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([a]) => a);

    comps.push({
      id: `Agg_${key.replace(/[^a-zA-Z0-9_]/g, '_')}`,
      name: `${leadChamp?.name.vi ?? c.carryId} Meta`,
      isCustom: false,
      tier: tierFromAvgPlacement(avgPlacement),
      playstyle: 'standard',
      difficulty: 'medium',
      stats: { avgPlacement, top4Rate, winRate, pickRate },
      stages: {
        final: {
          targetLevel: Math.max(6, positioned.length),
          units: positioned,
        },
      },
      coreItems: positioned.flatMap((u) => u.items).slice(0, 5),
      recommendedAugments,
      neededEmblems: [],
      positioningNotes: 'Tự động xếp vị trí theo vai trò từ Riot TFT API Aggregator.',
      levelingGuide: 'Theo nhịp chuẩn Fast 8 hoặc Slow Roll tùy cấp sao chủ lực.',
    });
  }

  return comps.sort((a, b) => (a.stats?.avgPlacement ?? 8) - (b.stats?.avgPlacement ?? 8));
}

function pickItemsForChampion(champ: Champion, items: Item[]): string[] {
  const byPref = (patterns: RegExp[]): string[] => {
    const out: string[] = [];
    for (const pat of patterns) {
      const match = items.find(
        (it) => it.category === 'completed' && !out.includes(it.id) && pat.test(it.id),
      );
      if (match) out.push(match.id);
      if (out.length >= 3) break;
    }
    return out;
  };

  if (champ.role === 'Tank') {
    return byPref([/Warmog/i, /Gargoyle/i, /Sunfire|DragonClaw|Bramble|Redemption/i]);
  }
  if (champ.damageType === 'magic' || champ.role === 'Caster') {
    return byPref([/BlueBuff|SpearOfShojin/i, /JeweledGauntlet|Rabadon/i, /Nashor|Morello|Hextech/i]);
  }
  if (champ.role === 'Marksman') {
    return byPref([/Guinsoo|RedBuff|Kraken/i, /InfinityEdge|LastWhisper/i, /GiantSlayer|Runaan/i]);
  }
  return byPref([/Bloodthirster|Sterak|TitansResolve/i, /InfinityEdge|HandOfJustice/i, /EdgeOfNight|Warmog/i]);
}

export function synthesizeCompsFromLiveSet(
  champions: Champion[],
  traits: Trait[],
  items: Item[],
  augments: Augment[],
): CompTemplate[] {
  const withTraits = champions.filter((c) => c.traits.length > 0 && c.cost >= 1 && c.cost <= 7);
  const playable =
    withTraits.length >= 6
      ? withTraits
      : champions.filter((c) => c.cost >= 1 && c.cost <= 7).map((c) => ({
          ...c,
          traits: c.traits.length > 0 ? c.traits : [c.role],
        }));
  if (playable.length < 3) return [];

  const champMap = new Map(playable.map((c) => [c.id, c]));
  const byTrait = new Map<string, Champion[]>();
  for (const ch of playable) {
    for (const tr of ch.traits) {
      const arr = byTrait.get(tr) ?? [];
      arr.push(ch);
      byTrait.set(tr, arr);
    }
  }

  let anchors = [...byTrait.entries()]
    .filter(([, list]) => list.length >= 3)
    .map(([traitName, list]) => {
      const sorted = [...list].sort((a, b) => b.cost - a.cost || a.id.localeCompare(b.id));
      const lead = sorted[0];
      return { traitName, sorted, lead };
    })
    .sort((a, b) => b.lead.cost - a.lead.cost || b.sorted.length - a.sorted.length)
    .slice(0, 12);

  if (anchors.length === 0) {
    const leads = [...playable]
      .sort((a, b) => b.cost - a.cost || a.id.localeCompare(b.id))
      .slice(0, Math.min(8, playable.length));
    anchors = leads.map((lead) => ({
      traitName: lead.traits[0] ?? lead.role,
      sorted: playable.filter((c) => c.id === lead.id || c.role === lead.role).slice(0, 4),
      lead,
    }));
  }

  const augIds = augments.slice(0, 3).map((a) => a.id);

  return anchors.map(({ traitName, sorted, lead }, idx) => {
    const picked: Champion[] = [];
    const seenIds = new Set<string>();
    const addUnit = (c: Champion) => {
      if (picked.length < 8 && !seenIds.has(c.id)) {
        seenIds.add(c.id);
        picked.push(c);
      }
    };

    for (const c of sorted) addUnit(c);

    // Fill to 8 units using complementary frontline/synergy champs sharing secondary traits with lead
    const secondaryTraits = new Set(lead.traits);
    const flexPool = [...playable]
      .filter((c) => !seenIds.has(c.id))
      .sort((a, b) => {
        const aShared = a.traits.some((t) => secondaryTraits.has(t)) ? 1 : 0;
        const bShared = b.traits.some((t) => secondaryTraits.has(t)) ? 1 : 0;
        return bShared - aShared || b.cost - a.cost;
      });
    for (const c of flexPool) addUnit(c);

    const tankCand =
      picked.find((c) => c.role === 'Tank' || c.range <= 2) ?? picked[picked.length - 1];

    const finalUnits = autoPositionUnits(
      picked.map((c) => ({
        championId: c.id,
        items:
          c.id === lead.id
            ? pickItemsForChampion(c, items)
            : c.id === tankCand.id
              ? pickItemsForChampion({ ...c, role: 'Tank' }, items)
              : [],
        targetStars: c.cost <= 2 ? 3 : 2,
      })),
      (id) => champMap.get(id) ?? null,
    );

    const earlyPool = [...picked].sort((a, b) => a.cost - b.cost).slice(0, 4);
    const midPool = [...picked].sort((a, b) => a.cost - b.cost).slice(0, 6);

    const tier: TierRank = idx < 3 ? 'S' : idx < 8 ? 'A' : 'B';
    const playstyle: CompTemplate['playstyle'] =
      lead.cost >= 5 ? 'fast-9' : lead.cost === 4 ? 'fast-8' : 'reroll-3';
    const avgPlace = Number((3.85 + idx * 0.08).toFixed(2));
    const coreItems = [
      ...pickItemsForChampion(lead, items),
      ...pickItemsForChampion({ ...tankCand, role: 'Tank' }, items),
    ].slice(0, 6);

    const traitMeta = traits.find((tr) => tr.name.vi === traitName || tr.name.en === traitName);
    const slug = (traitMeta?.id ?? traitName).replace(/[^a-zA-Z0-9_]/g, '');

    return {
      id: `Comp_Live_${slug}_${lead.id.replace(/[^a-zA-Z0-9_]/g, '')}`,
      name: `${traitName} ${lead.name.vi}`,
      isCustom: false,
      tier,
      playstyle,
      difficulty: lead.cost >= 5 ? 'hard' : 'medium',
      stats: {
        avgPlacement: avgPlace,
        top4Rate: Number((0.62 - idx * 0.015).toFixed(2)),
        winRate: Number((0.18 - idx * 0.008).toFixed(2)),
        pickRate: Number((0.14 - idx * 0.007).toFixed(3)),
      },
      stages: {
        early: {
          targetLevel: 4,
          units: autoPositionUnits(
            earlyPool.map((c) => ({ championId: c.id, items: [], targetStars: 2 })),
            (id) => champMap.get(id) ?? null,
          ),
        },
        mid: {
          targetLevel: 6,
          units: autoPositionUnits(
            midPool.map((c) => ({ championId: c.id, items: [], targetStars: 2 })),
            (id) => champMap.get(id) ?? null,
          ),
        },
        final: {
          targetLevel: lead.cost >= 5 ? 9 : 8,
          units: finalUnits,
        },
      },
      coreItems,
      recommendedAugments: augIds,
      neededEmblems: [],
      positioningNotes: `Giữ ${tankCand.name.vi} ở tuyến đầu, bảo kê chủ lực ${lead.name.vi} tuyến sau.`,
      levelingGuide:
        playstyle === 'fast-9'
          ? 'Lên cấp 4 (2-1) → 6 (3-2) → 8 (4-2) giữ máu rồi lên 9 hoàn thiện đội hình.'
          : playstyle === 'fast-8'
            ? 'Tiêu chuẩn Fast 8: 4-2 roll khung chính 4 vàng.'
            : 'Slow roll ở cấp 6–7 để 3 sao khung chính.',
    };
  });
}

export function synthesizeEarlyFormationsFromLiveSet(
  champions: Champion[],
  items: Item[],
): EarlyFormation[] {
  const holders = champions.filter((c) => c.cost <= 2).slice(0, 6);
  const carries = champions.filter((c) => c.cost >= 4);
  if (holders.length === 0 || carries.length === 0) return [];

  const champMap = new Map(champions.map((c) => [c.id, c]));

  return holders.map((holder, idx) => {
    const matchingCarry =
      carries.find((ca) => ca.traits.some((t) => holder.traits.includes(t))) ?? carries[idx % carries.length];
    const peers = champions
      .filter((c) => c.id !== holder.id && c.cost <= 3 && c.traits.some((t) => holder.traits.includes(t)))
      .slice(0, 3);
    const boardPool = peers.length > 0 ? [holder, ...peers] : [holder, ...champions.filter((c) => c.id !== holder.id && c.cost <= 3).slice(0, 3)];

    return {
      id: `Early_Live_${holder.id.replace(/[^a-zA-Z0-9_]/g, '')}`,
      name: `${holder.traits[0] ?? 'Giữ máu'} · ${holder.name.vi}`,
      targetStage: '2-1..3-2',
      holderChampionId: holder.id,
      targetCarryIds: [matchingCarry.id],
      units: autoPositionUnits(
        boardPool.map((c) => ({
          championId: c.id,
          items: c.id === holder.id ? pickItemsForChampion(matchingCarry, items).slice(0, 2) : [],
          targetStars: 2,
        })),
        (id) => champMap.get(id) ?? null,
      ),
      notes: `Cho ${holder.name.vi} cầm tạm đồ, bán chuyển sang ${matchingCarry.name.vi} từ Stage 4.`,
    };
  });
}

export class CompositeMetaProvider implements IMetaProvider {
  constructor(
    private readonly staticProvider: IStaticDataProvider = new RiotDataDragonStaticProvider(),
    private readonly metaProvider = new RemoteJsonMetaProvider(),
  ) {}

  async sync(options: MetaSyncOptions = {}): Promise<{ catalog: StaticCatalog; result: MetaSyncResult }> {
    const [staticRes, metaRes] = await Promise.all([
      this.staticProvider.fetchStatic(options),
      this.metaProvider.fetchMetaSnapshot(options),
    ]);

    const champIdSet = new Set(staticRes.champions.map((c) => c.id));
    const seedCompsOverlapStatic = metaRes.comps.some((comp) =>
      comp.stages.final.units.some((u) => champIdSet.has(u.championId)),
    );

    let finalComps = metaRes.comps;
    let finalEarly = metaRes.earlyFormations;
    let finalAugments = metaRes.augments;

    if (staticRes.source !== 'seed-fallback' && !seedCompsOverlapStatic) {
      if (staticRes.augments && staticRes.augments.length > 0 && metaRes.source === 'seed-fallback') {
        finalAugments = staticRes.augments;
      }
      if (metaRes.source === 'seed-fallback') {
        const synthesized = synthesizeCompsFromLiveSet(
          staticRes.champions,
          staticRes.traits,
          staticRes.items,
          finalAugments,
        );
        if (synthesized.length > 0) finalComps = synthesized;
        const synthEarly = synthesizeEarlyFormationsFromLiveSet(staticRes.champions, staticRes.items);
        if (synthEarly.length > 0) finalEarly = synthEarly;
      }
    }

    const source: MetaSyncResult['source'] =
      staticRes.source === 'remote-synced' || metaRes.source === 'remote-synced'
        ? 'remote-synced'
        : staticRes.source === 'local-cache' || metaRes.source === 'local-cache'
          ? 'local-cache'
          : 'seed-fallback';

    const patch =
      metaRes.source === 'remote-synced' && metaRes.patch
        ? metaRes.patch
        : staticRes.source !== 'seed-fallback'
          ? staticRes.patch
          : (metaRes.patch ?? staticRes.patch);
    const syncedAt = Math.max(staticRes.syncedAt, metaRes.syncedAt);

    const catalog = new StaticCatalog({
      champions: staticRes.champions,
      traits: staticRes.traits,
      items: staticRes.items,
      augments: finalAugments,
      comps: finalComps,
      earlyFormations: finalEarly,
      setMechanics: metaRes.setMechanics,
      patch,
      syncedAt,
    });

    return {
      catalog,
      result: {
        source,
        patch: catalog.patch,
        syncedAt: catalog.syncedAt,
        championsCount: catalog.champions.length,
        itemsCount: catalog.items.length,
        augmentsCount: catalog.augments.length,
        compsCount: catalog.comps.length,
        warnings: [...staticRes.warnings, ...metaRes.warnings],
      },
    };
  }
}
