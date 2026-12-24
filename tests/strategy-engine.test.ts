import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { AppConfigSchema, SAMPLE_MATCH_TIMELINE_FRAMES, StaticCatalog } from '@core/index';
import {
  evaluateAllStrategies,
  evaluateArmoryChoices,
  evaluateCraftSuggestions,
  evaluateFlexComps,
  evaluateFlexPivot,
  evaluateShopSuggestions,
  evaluateStreakAlert,
  evaluateTeamBalance,
  FlexStabilityTracker,
  selectCompStageTab,
  SWITCH_MARGIN,
  withoutGlovesLoot,
} from '@strategy/index';

describe('Module M4 strategy-engine (Pure TS)', () => {
  it('excludes ThiefsGloves loot items and computes Craftable / OneAway items', () => {
    const catalog = new StaticCatalog();
    const ahriComp = catalog.getComp('Comp_Starlight_Ahri')!;
    const frame = structuredClone(SAMPLE_MATCH_TIMELINE_FRAMES[5].state); // 4-2 frame with TG Akali

    const tgUnit = frame.board.find((u) => u.championId === 'TFT_Unit_Akali')!;
    expect(withoutGlovesLoot(tgUnit).loot.length).toBe(2);

    const craftFrame = structuredClone(SAMPLE_MATCH_TIMELINE_FRAMES[0].state); // Rod + Gloves + Belt
    const craft = evaluateCraftSuggestions(craftFrame, ahriComp, catalog);
    expect(craft.craftableNow.some((c) => c.itemId === 'TFT_Item_JeweledGauntlet' && c.priority === 'core')).toBe(true);
    expect(craft.oneAway.some((o) => o.missingComponent === 'TFT_Item_TearOfTheGoddess')).toBe(true);
  });

  it('highlights shop targets, skips 2-star unless targetStars===3, and checks ShopTracker ownedUnits', () => {
    const catalog = new StaticCatalog();
    const sennaReroll = catalog.getComp('Comp_Reroll_Senna')!;
    const ahriComp = catalog.getComp('Comp_Starlight_Ahri')!;

    const state = structuredClone(SAMPLE_MATCH_TIMELINE_FRAMES[1].state);
    // Annie is 2-star on board, Seraphine has 2-star in ownedUnits
    state.ownedUnits = {
      TFT_Unit_Seraphine: { count: 3, stars: 2, source: 'shop_tracker' },
      TFT_Unit_Lulu: { count: 3, stars: 2, source: 'shop_tracker' },
    };
    const marksSkip = evaluateShopSuggestions(state, ahriComp, catalog, { skipTwoStar: true });
    expect(marksSkip[0].reason).toBe('skipped-two-star'); // Seraphine 2-star skipped for fast-8 targetStars=2
    expect(marksSkip[4].championId).toBe('TFT_Unit_Senna');

    // Reroll Senna wants Senna 3-star, so 2-star Senna is STILL highlighted!
    state.board = [{ championId: 'TFT_Unit_Senna', stars: 2, row: 3, col: 6, items: [], temporaryLootItems: [] }];
    state.ownedUnits = {};
    const marksReroll = evaluateShopSuggestions(state, sennaReroll, catalog, { skipTwoStar: true });
    expect(marksReroll[4].highlighted).toBe(true);
    expect(marksReroll[4].reason).toBe('three-star');
  });

  it('evaluates Team Balance (50% ± 15%), Armory choices, Streak 2-6, Set Mechanics & Flex 75/25', () => {
    const catalog = new StaticCatalog();
    const frame26 = structuredClone(SAMPLE_MATCH_TIMELINE_FRAMES[3].state); // 2-6 with 4 loss streak
    const streak = evaluateStreakAlert(frame26);
    expect(streak.active).toBe(true);
    expect(streak.kind).toBe('loss-2-6');

    const bal = evaluateTeamBalance(frame26, catalog);
    expect(bal.ready).toBe(true);
    expect(bal.tankShare).toBeGreaterThan(0);

    // Low-tank state gives BALANCE_BONUS to tank armory items
    const lowTankState = structuredClone(frame26);
    lowTankState.board = [
      { championId: 'TFT_Unit_Ahri', stars: 2, row: 3, col: 0, items: ['TFT_Item_BlueBuff'], temporaryLootItems: [] },
      { championId: 'TFT_Unit_Jinx', stars: 2, row: 3, col: 1, items: [], temporaryLootItems: [] },
      { championId: 'TFT_Unit_Caitlyn', stars: 2, row: 3, col: 2, items: [], temporaryLootItems: [] },
    ];
    expect(evaluateTeamBalance(lowTankState, catalog).status).toBe('low-tank');
    const armory = evaluateArmoryChoices(['TFT_Item_WarmogsArmor', 'TFT_Item_Deathblade'], lowTankState, null, catalog);
    expect(armory[0].itemId).toBe('TFT_Item_WarmogsArmor');

    // Flex 75/25 & SWITCH_MARGIN = 8
    expect(SWITCH_MARGIN).toBe(8);
    const adFlex = evaluateFlexComps(
      {
        equippedItems: ['TFT_Item_InfinityEdge', 'TFT_Item_LastWhisper', 'TFT_Item_SpearOfShojin'],
        componentIds: ['TFT_Item_BFSword'],
        championIds: ['TFT_Unit_Caitlyn'],
        augmentIds: ['TFT_Augment_RichGetRicher'],
        stage: '3-2',
      },
      catalog,
    );
    expect(adFlex[0].compId).toBe('Comp_Neon_Caitlyn');

    // Flex pivot checks >= 3-2
    const stab = new FlexStabilityTracker(2);
    expect(stab.observe('Comp_Neon_Caitlyn')).toBe(false);
    expect(stab.observe('Comp_Neon_Caitlyn')).toBe(true);

    const cfg = AppConfigSchema.parse({});
    const strat = evaluateAllStrategies(SAMPLE_MATCH_TIMELINE_FRAMES[4].state, catalog.comps[0], catalog, cfg);
    expect(selectCompStageTab('2-1', 4, catalog.comps[0])).toBe('early');
    expect(strat.setMechanics.collabBoard.length).toBeGreaterThanOrEqual(4);
    expect(evaluateFlexPivot(SAMPLE_MATCH_TIMELINE_FRAMES[4].state, catalog.comps[0], catalog).eligibleByStage).toBe(true);

    // Augment offer includes rarity & fallback/real stats
    const augStrat = evaluateAllStrategies(SAMPLE_MATCH_TIMELINE_FRAMES[1].state, catalog.comps[0], catalog, cfg);
    expect(augStrat.augmentOffers.length).toBe(3);
    expect(augStrat.augmentOffers[0].stats.avgPlacement).toBeGreaterThan(0);
    expect(augStrat.augmentOffers[0].stats.top4Rate).toBeGreaterThan(0);

    // Team balance falls back cleanly to ownedUnits and pinnedComp when board has < 3 units
    const emptyBoard = structuredClone(frame26);
    emptyBoard.board = [];
    emptyBoard.ownedUnits = {};
    const byPinned = evaluateTeamBalance(emptyBoard, catalog, catalog.comps[0]);
    expect(byPinned.ready).toBe(true);
    expect(byPinned.message).toContain('theo bài ghim');

    emptyBoard.ownedUnits = {
      TFT_Unit_Lillia: { count: 3, stars: 2, source: 'shop_tracker' },
      TFT_Unit_Kennen: { count: 1, stars: 1, source: 'shop_tracker' },
      TFT_Unit_Ahri: { count: 1, stars: 1, source: 'shop_tracker' },
    };
    const byOwned = evaluateTeamBalance(emptyBoard, catalog, catalog.comps[0]);
    expect(byOwned.ready).toBe(true);
    expect(byOwned.unitCount).toBe(3);
  });

  it('keeps strategy-engine 100% pure TypeScript with no Electron/React/DOM imports', () => {
    const dir = join(process.cwd(), 'src', 'strategy-engine');
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.ts')) continue;
      const content = readFileSync(join(dir, file), 'utf8');
      expect(content).not.toMatch(/from\s+['"](?:electron|react|react-dom)['"]/);
      expect(content).not.toMatch(/\bwindow\.|\bdocument\./);
    }
  });
});
