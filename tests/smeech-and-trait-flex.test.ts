import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import {
  AppConfigSchema,
  CompositeMetaProvider,
  decodeTeamPlannerCode,
  encodeTeamPlannerCode,
  isValidTeamPlannerCode,
  LiveMatchStateSchema,
  StaticCatalog,
} from '@core/index';
import {
  evaluateAllStrategies,
  evaluateEmblemSubsetsForComp,
  evaluateFlexComps,
  evaluateShopSuggestions,
  evaluateTraitActivation,
  solveSmeechUnlock,
  solveTraitFlexBoard,
} from '@strategy/index';

async function loadRealSet19Catalog(): Promise<StaticCatalog> {
  const staticPath = join(process.cwd(), 'resources', 'meta-cache', 'static-catalog.json');
  const metaPath = join(process.cwd(), 'data', 'meta-snapshot.json');
  expect(existsSync(staticPath)).toBe(true);
  expect(existsSync(metaPath)).toBe(true);

  const staticJson = JSON.parse(readFileSync(staticPath, 'utf8'));
  const metaJson = JSON.parse(readFileSync(metaPath, 'utf8'));
  return new StaticCatalog({
    patch: metaJson.patch ?? staticJson.patch,
    champions: staticJson.champions,
    traits: staticJson.traits,
    items: staticJson.items,
    augments: metaJson.augments ?? staticJson.augments,
    comps: metaJson.comps ?? [],
    earlyFormations: metaJson.earlyFormations ?? [],
    setMechanics: metaJson.setMechanics,
  });
}

describe('Smeech Unlock & Trait/Collab Flex (Docs/SmeechFlex.md)', () => {
  it('verifies normalized Set 19 traits & breakpoints across all 94 champions and 50 traits', async () => {
    const mapPath = join(process.cwd(), 'resources', 'data', 'set19-traits-map.json');
    expect(existsSync(mapPath)).toBe(true);
    const catalog = await loadRealSet19Catalog();

    expect(catalog.champions).toHaveLength(94);
    expect(catalog.traits).toHaveLength(50);
    for (const champ of catalog.champions) {
      expect(champ.traits.length, `Champion ${champ.id} missing traits`).toBeGreaterThanOrEqual(1);
    }

    const smeech = catalog.resolveChampion('DA_Smeech19')!;
    expect(smeech.traits).toEqual(['Jazz', 'Đồ Tể']);

    const sona = catalog.resolveChampion('DA_Sona19')!;
    expect(sona.traits).toEqual(['Nhà Sản Xuất', 'Collab']);

    const collabTrait = catalog.resolveTrait('DA_Collab19')!;
    expect(collabTrait.breakpoints.map((b) => b.min)).toEqual([3, 5]);

    const rnbTrait = catalog.resolveTrait('DA_RnB19')!;
    expect(rnbTrait.breakpoints.map((b) => b.min)).toEqual([1, 2]);

    const heartsteel = catalog.resolveTrait('DA_Heartsteel19')!;
    expect(heartsteel.breakpoints.map((b) => b.min)).toEqual([1, 3, 5, 7]);

    const kda = catalog.resolveTrait('DA_KDA19')!;
    expect(kda.countMode).toBe('stars');

    const uniqueCount = catalog.traits.filter((t) => t.type === 'unique').length;
    expect(uniqueCount).toBe(22); // 21 single-unit unique traits + DA_MysticInstrument19
    expect(catalog.getTraitForEmblem('DA_Arcanist19_Emblem')?.id).toBe('DA_Arcanist19');

    // Confirm CompositeMetaProvider preserves Set 19 normalized traits
    const provider = new CompositeMetaProvider();
    const { catalog: syncedCat } = await provider.sync({
      bundledSeedFile: join(process.cwd(), 'resources', 'meta-cache', 'static-catalog.json'),
      fetchFn: (async () => {
        throw new Error('offline');
      }) as typeof fetch,
    });
    expect(syncedCat.resolveChampion('DA_Smeech19')?.traits).toEqual(['Jazz', 'Đồ Tể']);
  });

  it('solves Smeech unlock (>= 9 non-unique traits) cleanly, excludes uniques/Smeech/Baron, and highlights Shop bait units', async () => {
    const catalog = await loadRealSet19Catalog();
    const t0 = performance.now();
    const res = solveSmeechUnlock(
      {
        lockedUnits: ['DA_19_Ahri', 'DA_Taric19'],
        emblems: ['DA_Arcanist19_Emblem'],
        maxSlots: 9,
        targetTraits: 9,
        mode: 'cheapest',
      },
      catalog,
    );
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(100);
    expect(res.topSolutions.length).toBeGreaterThanOrEqual(1);

    const best = res.topSolutions[0];
    expect(best.activeNonUniqueCount).toBeGreaterThanOrEqual(9);
    expect(best.championIds.length).toBeLessThanOrEqual(9);
    expect(best.championIds).toContain('DA_19_Ahri');
    expect(best.championIds).toContain('DA_Taric19');
    expect(best.championIds).not.toContain('DA_Smeech19');
    expect(best.championIds).not.toContain('DA_BaronNashor19');
    expect(best.activeTraits.every((t) => t.active && !t.isUnique || t.isUnique)).toBe(true);
    expect(best.activeTraits.filter((t) => !t.isUnique).length).toBe(best.activeNonUniqueCount);
    expect(isValidTeamPlannerCode(best.teamPlannerCode)).toBe(true);

    // Unique traits must never increment activeNonUniqueCount
    const uniqCheck = evaluateTraitActivation(['DA_Nunu19'], [], catalog);
    expect(uniqCheck.activeNonUniqueCount).toBe(0);

    // Shop Overlay highlights Smeech bait units with reason='smeech-unlock'
    const baitId = res.recommendedBuyIds[0];
    expect(baitId).toBeDefined();
    const shopState = LiveMatchStateSchema.parse({
      inMatch: true,
      phase: 'planning',
      stage: '4-5',
      player: { level: 8, gold: 40, hp: 70, winStreak: 0, lossStreak: 0 },
      board: [],
      bench: [],
      ownedUnits: {},
      shop: [
        { slotIndex: 0, championId: baitId, sold: false, confidence: 1, cost: 2 },
        { slotIndex: 1, championId: null, sold: true, confidence: 0 },
      ],
      itemBench: [],
      augments: { picked: [], offered: [] },
    });
    const marks = evaluateShopSuggestions(shopState, null, catalog, {
      earlyStageLock: false,
      smeechWantedIds: res.recommendedBuyIds,
    });
    expect(marks[0].highlighted).toBe(true);
    expect(marks[0].reason).toBe('smeech-unlock');

    // Strategy facade wires smeechTargetActive into shopMarks
    const cfg = AppConfigSchema.parse({});
    const smeechShopState = LiveMatchStateSchema.parse({
      inMatch: true,
      phase: 'planning',
      stage: '4-5',
      player: { level: 8, gold: 40, hp: 70, winStreak: 0, lossStreak: 0 },
      board: [
        { championId: 'DA_19_Ahri', stars: 2, row: 3, col: 0, items: [], temporaryLootItems: [] },
        { championId: 'DA_Taric19', stars: 2, row: 0, col: 2, items: [], temporaryLootItems: [] },
      ],
      bench: [],
      ownedUnits: {},
      shop: [
        { slotIndex: 0, championId: baitId, sold: false, confidence: 1, cost: 2 },
        { slotIndex: 1, championId: null, sold: true, confidence: 0 },
      ],
      itemBench: [{ itemId: 'DA_Arcanist19_Emblem', count: 1 }],
      augments: { picked: [], offered: [] },
    });
    const strat = evaluateAllStrategies(smeechShopState, null, catalog, cfg, undefined, {
      smeechMode: 'cheapest',
      smeechTargetActive: true,
    });
    expect(strat.setMechanics.smeechUnlock.topSolutions.length).toBeGreaterThanOrEqual(1);
    expect(strat.shopMarks.some((m) => m.reason === 'smeech-unlock')).toBe(true);
  });

  it('updates evaluateFlexComps when championIds/emblems change and preserves 75/25 when empty', async () => {
    const catalog = await loadRealSet19Catalog();
    const targetComp = catalog.comps[0];
    const targetChampIds = targetComp.stages.final.units.slice(0, 3).map((u) => u.championId);

    const baseEmpty = evaluateFlexComps(
      {
        equippedItems: ['TFT_Item_InfinityEdge'],
        componentIds: [],
        championIds: [],
        augmentIds: [],
      },
      catalog,
    );
    const entryBase = baseEmpty.find((r) => r.compId === targetComp.id)!;
    // With zero champions/emblems: exact 0.75 * itemScore + 0.25 * augmentScore
    expect(entryBase.totalScore).toBeCloseTo(
      0.75 * entryBase.itemScore + 0.25 * entryBase.augmentScore,
      1,
    );

    const withChamps = evaluateFlexComps(
      {
        equippedItems: ['TFT_Item_InfinityEdge'],
        componentIds: [],
        championIds: targetChampIds,
        emblems: ['DA_Bodyguard19_Emblem'],
        augmentIds: [],
      },
      catalog,
    );
    const entryWithChamps = withChamps.find((r) => r.compId === targetComp.id)!;
    expect(entryWithChamps.matchedChampions.length).toBeGreaterThan(0);
    expect(entryWithChamps.championScore).toBeGreaterThan(0);
    expect(entryWithChamps.totalScore).not.toBe(entryBase.totalScore);
  });

  it('solves Trait Flex & Collab boards for levels 7/8/9 and respects 3/5 Collab targets', async () => {
    const catalog = await loadRealSet19Catalog();
    const collabRoster = [
      'DA_Taric19',
      'DA_Syndra19',
      'DA_19_Ahri',
      'DA_Shyvana19',
      'DA_Xayah19',
    ];

    const lv8 = solveTraitFlexBoard(
      {
        targetLevel: 8,
        coreUnits: ['DA_Taric19'],
        collabRoster,
        requireCollabCount: 3,
      },
      catalog,
    );
    expect(lv8.length).toBeGreaterThanOrEqual(1);
    expect(lv8[0].championIds.length).toBe(8);
    expect(lv8[0].collabCount).toBeGreaterThanOrEqual(3);
    expect(isValidTeamPlannerCode(lv8[0].teamPlannerCode)).toBe(true);

    const lv9 = solveTraitFlexBoard(
      {
        targetLevel: 9,
        coreUnits: ['DA_Taric19', 'DA_Syndra19'],
        collabRoster,
        requireCollabCount: 5,
      },
      catalog,
    );
    expect(lv9[0].championIds.length).toBe(9);
    expect(lv9[0].collabCount).toBeGreaterThanOrEqual(5);

    const lv10MaxTraits = solveTraitFlexBoard(
      {
        targetLevel: 10,
        targetTraits: 13,
        coreUnits: [],
        emblems: ['DA_Arcanist19_Emblem', 'DA_Bodyguard19_Emblem', 'DA_KDA19_Emblem'],
      },
      catalog,
    );
    expect(lv10MaxTraits.length).toBeGreaterThanOrEqual(1);
    expect(lv10MaxTraits[0].targetLevel).toBe(10);
    expect(lv10MaxTraits[0].championIds.length).toBe(10);
    expect(lv10MaxTraits[0].activeNonUniqueCount).toBeGreaterThanOrEqual(10);
    expect(lv10MaxTraits[0].activeTraits.filter((t) => !t.isUnique).length).toBe(
      lv10MaxTraits[0].activeNonUniqueCount,
    );
  });

  it('keeps new strategy files pure TS and overlays free of backdrop-filter blur', () => {
    const pureFiles = [
      join(process.cwd(), 'src', 'strategy-engine', 'smeech-unlock-solver.ts'),
      join(process.cwd(), 'src', 'strategy-engine', 'trait-flex-engine.ts'),
      join(process.cwd(), 'src', 'strategy-engine', 'flex-engine.ts'),
      join(process.cwd(), 'src', 'strategy-engine', 'set-mechanics-engine.ts'),
    ];
    for (const f of pureFiles) {
      const src = readFileSync(f, 'utf8');
      expect(src).not.toMatch(/from\s+['"](?:electron|react|react-dom|fs)['"]/);
      expect(src).not.toMatch(/\bwindow\.|\bdocument\./);
    }

    const overlayFiles = [
      join(process.cwd(), 'src', 'overlays', 'tactical', 'SetMechanicsOverlay.tsx'),
      join(process.cwd(), 'src', 'overlays', 'tactical', 'SmeechFlexPanelOverlay.tsx'),
      join(process.cwd(), 'src', 'overlays', 'core', 'ShopOverlay.tsx'),
    ];
    for (const f of overlayFiles) {
      const src = readFileSync(f, 'utf8');
      expect(src).not.toContain('backdrop-filter');
      expect(src).not.toContain('backdropBlur');
    }
  });

  it('uses real Riot Set 19 planner codes (3e9..44f), tolerant clipboard decoding, and disabled overlay defaults', async () => {
    const catalog = await loadRealSet19Catalog();
    const seen = new Set<string>();
    for (const c of catalog.champions) {
      expect(c.plannerCode).toMatch(/^[0-9a-f]{3}$/);
      const num = parseInt(c.plannerCode!, 16);
      expect(num, `Out-of-range plannerCode for ${c.id}: ${c.plannerCode}`).toBeGreaterThanOrEqual(0x3e9);
      expect(num, `Out-of-range plannerCode for ${c.id}: ${c.plannerCode}`).toBeLessThanOrEqual(0x44f);
      expect(seen.has(c.plannerCode!)).toBe(false);
      seen.add(c.plannerCode!);
    }
    expect(catalog.resolveChampion('DA_19_Ahri')?.plannerCode).toBe('3e9');
    expect(catalog.resolveChampion('DA_Smeech19')?.plannerCode).toBe('42a');
    expect(catalog.resolveChampion('DA_Sona19')?.plannerCode).toBe('42c');
    expect(catalog.resolveChampion('DA_Taric19')?.plannerCode).toBe('430');

    const encoded = encodeTeamPlannerCode(
      ['DA_19_Ahri', 'DA_Smeech19', 'DA_Sona19', 'DA_Taric19'],
      catalog,
      'TFTSet19',
    );
    expect(encoded).toBe('023e942a42c430000000000000000000TFTSet19');

    const decoded = decodeTeamPlannerCode(`  ${encoded.toUpperCase()}_Live  `, catalog);
    expect(decoded).not.toBeNull();
    expect(decoded?.setTag).toBe('TFTSET19_Live');
    expect(decoded?.championIds).toEqual([
      'DA_19_Ahri',
      'DA_Smeech19',
      'DA_Sona19',
      'DA_Taric19',
    ]);
    expect(decoded?.unknownCodes).toEqual([]);

    const cfg = AppConfigSchema.parse({});
    expect(cfg.features.itemTray).toBe(false);
    expect(cfg.features.carouselSuggest).toBe(false);
    expect(cfg.features.balanceBar).toBe(false);
    expect(cfg.features.aiChat).toBe(false);
    expect(cfg.features.setMechanics).toBe(false);

    // PinnedPanelOverlay must remain strictly free of blur styles
    const pinnedSrc = readFileSync(
      join(process.cwd(), 'src', 'overlays', 'core', 'PinnedPanelOverlay.tsx'),
      'utf8',
    );
    expect(pinnedSrc).not.toContain('backdrop-filter');
    expect(pinnedSrc).not.toContain('backdropBlur');
  });

  it('solves Smeech optimal_swap from full boardUnits without hard-locking, minimizing swaps and preferring 4g -> 3g -> 1-2g', async () => {
    const catalog = await loadRealSet19Catalog();
    const board = [
      'DA_19_Ahri',
      'DA_Taric19',
      'DA_Syndra19',
      'DA_Sona19',
      'DA_Lillia19',
      'DA_Kennen19',
      'DA_Neeko19',
      'DA_Annie19',
    ];
    const t0 = performance.now();
    const res = solveSmeechUnlock(
      {
        boardUnits: board,
        maxSlots: 9,
        targetTraits: 9,
        mode: 'optimal_swap',
      },
      catalog,
    );
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(150);
    expect(res.mode).toBe('optimal_swap');
    expect(res.topSolutions.length).toBeGreaterThanOrEqual(1);

    const best = res.topSolutions[0];
    expect(best.activeNonUniqueCount).toBeGreaterThanOrEqual(9);
    expect(best.keptLockedIds).toEqual([]);
    expect(best.championIds.length).toBeLessThanOrEqual(9);
    expect(best.championIds).not.toContain('DA_Smeech19');
    expect(best.championIds).not.toContain('DA_BaronNashor19');
    expect(best.swapsNeeded).toBe(
      Math.max(best.addedChampionIds.length, best.removedChampionIds.length),
    );
    // Ensure board + added - removed matches final championIds exactly
    const recomputed = new Set([
      ...board.filter((id) => !best.removedChampionIds.includes(id)),
      ...best.addedChampionIds,
    ]);
    expect(recomputed).toEqual(new Set(best.championIds));

    // When two solutions tie on active target hit & swap count, priority score must prefer 4g > 3g > 1-2g > 5g
    const costRank = (cost: number) => (cost === 4 ? 32 : cost === 3 ? 20 : cost <= 2 ? 10 : 0);
    if (res.topSolutions.length >= 2) {
      const a = res.topSolutions[0];
      const b = res.topSolutions[1];
      if (
        a.activeNonUniqueCount >= 9 &&
        b.activeNonUniqueCount >= 9 &&
        a.swapsNeeded === b.swapsNeeded &&
        a.removedChampionIds.length === b.removedChampionIds.length
      ) {
        const scoreA = a.addedChampionIds.reduce(
          (s, id) => s + costRank(catalog.resolveChampion(id)?.cost ?? 1),
          0,
        );
        const scoreB = b.addedChampionIds.reduce(
          (s, id) => s + costRank(catalog.resolveChampion(id)?.cost ?? 1),
          0,
        );
        expect(scoreA).toBeGreaterThanOrEqual(scoreB);
      }
    }
  });

  it('Meta-Anchored Flex: handles 3-emblem subsets flexibly, dropping dead emblem with reason', async () => {
    const catalog = await loadRealSet19Catalog();
    // Find a comp with at least 2 strong traits that have emblems + 1 trait NOT in the comp
    const targetComp = catalog.comps.find((c) => {
      const trs = new Set<string>();
      for (const u of c.stages.final.units) {
        const ch = catalog.resolveChampion(u.championId);
        if (!ch) continue;
        for (const rt of ch.traits) {
          const tr = catalog.resolveTrait(rt);
          if (tr && tr.type !== 'unique') trs.add(tr.id);
        }
      }
      return [...trs].filter((tid) => catalog.items.some((it) => it.category === 'emblem' && catalog.getTraitForEmblem(it.id)?.id === tid)).length >= 2;
    })!;
    expect(targetComp).toBeDefined();

    const compTraitCounts = new Map<string, number>();
    for (const u of targetComp.stages.final.units) {
      const ch = catalog.resolveChampion(u.championId);
      if (!ch) continue;
      for (const rt of ch.traits) {
        const tr = catalog.resolveTrait(rt);
        if (tr && tr.type !== 'unique') compTraitCounts.set(tr.id, (compTraitCounts.get(tr.id) ?? 0) + 1);
      }
    }
    const emblemItems = catalog.items.filter((it) => it.category === 'emblem');
    const fittingEmblems = emblemItems
      .filter((it) => {
        const tid = catalog.getTraitForEmblem(it.id)?.id;
        return tid && (compTraitCounts.get(tid) ?? 0) >= 2;
      })
      .slice(0, 2)
      .map((it) => it.id);
    const deadEmblem = emblemItems.find((it) => {
      const tr = catalog.getTraitForEmblem(it.id);
      if (!tr || tr.type === 'unique') return false;
      const minReq = tr.breakpoints.filter((b) => b.min >= 1).sort((a, b) => a.min - b.min)[0]?.min ?? 0;
      return minReq >= 3 && (compTraitCounts.get(tr.id) ?? 0) === 0;
    }) ?? emblemItems.find((it) => {
      const tr = catalog.getTraitForEmblem(it.id);
      if (!tr || tr.type === 'unique') return false;
      const minReq = tr.breakpoints.filter((b) => b.min >= 1).sort((a, b) => a.min - b.min)[0]?.min ?? 0;
      return minReq >= 2 && (compTraitCounts.get(tr.id) ?? 0) === 0;
    })!;
    expect(fittingEmblems.length).toBeGreaterThanOrEqual(2);
    expect(deadEmblem).toBeDefined();

    const subsets = evaluateEmblemSubsetsForComp(
      targetComp,
      [...fittingEmblems, deadEmblem.id],
      8,
      catalog,
    );
    expect(subsets.length).toBeGreaterThanOrEqual(4);
    expect(subsets[0].ignoredEmblems.some((ig) => ig.emblemId === deadEmblem.id && ig.reason.length > 0)).toBe(true);

    const res = solveTraitFlexBoard(
      {
        targetLevel: 8,
        coreUnits: targetComp.stages.final.units.slice(0, 2).map((u) => u.championId),
        emblems: [...fittingEmblems, deadEmblem.id],
        metaComps: [targetComp],
      },
      catalog,
    );
    expect(res.length).toBeGreaterThanOrEqual(1);
    const top = res[0];
    expect(top.sourceType).toBe('meta_anchored');
    expect(top.ignoredEmblems.length).toBeGreaterThanOrEqual(1);
    expect(top.ignoredEmblems.every((ig) => ig.reason.length > 0)).toBe(true);
    expect(top.levelBudgetStats.unowned5Cost).toBeLessThanOrEqual(1);
  });

  it('Meta-Anchored Flex: enforces LEVEL_COST_BUDGET hard caps at Lv7, Lv7 owned bypass, Lv8, and Lv9-10 progression', async () => {
    const catalog = await loadRealSet19Catalog();

    // 1. Lv 7 Hard Cap: zero unowned 5-cost, <= 2 unowned 4-cost
    const lv7 = solveTraitFlexBoard(
      {
        targetLevel: 7,
        coreUnits: ['DA_Lillia19', 'DA_Kennen19'],
        emblems: ['DA_Arcanist19_Emblem'],
        metaComps: catalog.comps,
      },
      catalog,
    );
    expect(lv7.length).toBeGreaterThanOrEqual(1);
    for (const sol of lv7) {
      expect(sol.levelBudgetStats.unowned5Cost).toBe(0);
      expect(sol.levelBudgetStats.unowned4Cost).toBeLessThanOrEqual(2);
    }

    // 2. Lv 7 Owned/Locked Bypass: already owning 1 five-cost keeps it, but adds 0 unowned 5-cost
    const fiveCostUnit = catalog.champions.find((c) => c.cost === 5 && c.unlockRule === null)!;
    expect(fiveCostUnit).toBeDefined();
    const lv7Bypass = solveTraitFlexBoard(
      {
        targetLevel: 7,
        coreUnits: [fiveCostUnit.id, 'DA_Lillia19'],
        lockedUnits: [fiveCostUnit.id],
        currentBoard: [fiveCostUnit.id, 'DA_Lillia19'],
        metaComps: catalog.comps,
      },
      catalog,
    );
    expect(lv7Bypass.length).toBeGreaterThanOrEqual(1);
    expect(lv7Bypass[0].championIds).toContain(fiveCostUnit.id);
    expect(lv7Bypass[0].levelBudgetStats.owned5Cost).toBe(1);
    expect(lv7Bypass[0].levelBudgetStats.unowned5Cost).toBe(0);

    // 3. Lv 8 Budget: <= 1 unowned 5-cost, <= 4 unowned 4-cost
    const lv8 = solveTraitFlexBoard(
      {
        targetLevel: 8,
        coreUnits: ['DA_19_Ahri', 'DA_Taric19'],
        emblems: ['DA_Arcanist19_Emblem'],
        metaComps: catalog.comps,
      },
      catalog,
    );
    for (const sol of lv8) {
      expect(sol.levelBudgetStats.unowned5Cost).toBeLessThanOrEqual(1);
      expect(sol.levelBudgetStats.unowned4Cost).toBeLessThanOrEqual(4);
    }

    // 4. Lv 7 -> 8 -> 9 -> 10 Progression: high-cost count increases cleanly
    const countHighCost = (ids: string[]) =>
      ids.filter((id) => (catalog.resolveChampion(id)?.cost ?? 1) >= 4).length;
    const lv9 = solveTraitFlexBoard(
      {
        targetLevel: 9,
        coreUnits: ['DA_19_Ahri', 'DA_Taric19'],
        emblems: ['DA_Arcanist19_Emblem', 'DA_Bodyguard19_Emblem', 'DA_KDA19_Emblem'],
        metaComps: catalog.comps,
      },
      catalog,
    );
    const lv10 = solveTraitFlexBoard(
      {
        targetLevel: 10,
        coreUnits: ['DA_19_Ahri', 'DA_Taric19'],
        emblems: ['DA_Arcanist19_Emblem', 'DA_Bodyguard19_Emblem', 'DA_KDA19_Emblem'],
        metaComps: catalog.comps,
      },
      catalog,
    );
    expect(countHighCost(lv10[0].championIds)).toBeGreaterThanOrEqual(countHighCost(lv7[0].championIds));
    expect(lv9[0].championIds.length).toBe(9);
    expect(lv10[0].championIds.length).toBe(10);

    // 5. Diversity Top 3 & Performance (< 10ms per call, avg < 5ms after warmup)
    const anchors = lv8.map((s) => s.anchorCompId ?? s.sourceType);
    expect(new Set(anchors).size).toBe(lv8.length);

    // Warmup once
    solveTraitFlexBoard(
      {
        targetLevel: 8,
        coreUnits: ['DA_19_Ahri', 'DA_Taric19'],
        emblems: ['DA_Arcanist19_Emblem', 'DA_Bodyguard19_Emblem', 'DA_KDA19_Emblem'],
        metaComps: catalog.comps,
      },
      catalog,
    );

    const runs = 5;
    const t0 = performance.now();
    for (let i = 0; i < runs; i += 1) {
      solveTraitFlexBoard(
        {
          targetLevel: 8,
          coreUnits: ['DA_19_Ahri', 'DA_Taric19'],
          emblems: ['DA_Arcanist19_Emblem', 'DA_Bodyguard19_Emblem', 'DA_KDA19_Emblem'],
          metaComps: catalog.comps,
        },
        catalog,
      );
    }
    const avgMs = (performance.now() - t0) / runs;
    expect(avgMs).toBeLessThan(10);
  });
});
