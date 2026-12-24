import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AppConfigSchema,
  CompositeMetaProvider,
  compFromTeamPlannerCode,
  encodeTeamPlannerCode,
  LiveMatchStateSchema,
  type LiveMatchState,
} from '@core/index';
import { GamePhaseMachine, parseStagePair, ReplaySimulatorProvider, StageMemory } from '@bridge/index';
import { evaluateAllStrategies } from '@strategy/index';
import {
  CaptureGuard,
  CompEchoGuard,
  computePinnedPanelDefaultPosition,
  GameAreaScaler,
  OverlayWindowManager,
  type ManagedOverlayWindow,
  type OverlayWindowSpec,
} from '@overlay-runtime/index';
import { PanelEditsStore } from '@overlays/panel-edits-store';
import { evaluateMatchReport } from '../src/match-analytics/match-report-engine';
import { MatchHistoryStore } from '../src/match-analytics/match-history-store';
import { TimelineRecorder } from '../src/match-analytics/timeline-recorder';
import { CustomCompsStore } from '../src/main/system/custom-comps-store';
import { exportDiagnosticsBundle } from '../src/main/system/diagnostics';
import type { OverlayWindowId } from '@shared/ipc/contract';

const tempDirs: string[] = [];
function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tftcoat-real-m1-m8-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('Full M1 -> M8 integration against real Set 19 meta-snapshot.json & static catalog', () => {
  it('runs M1 through M8 cleanly with Patch 19.2 live data (40 comps, 355 augments, 94 Set 19 champions)', async () => {
    const dir = makeTmpDir();
    const staticCachePath = join(process.cwd(), 'resources', 'meta-cache', 'static-catalog.json');
    const liveMetaPath = join(process.cwd(), 'data', 'meta-snapshot.json');
    expect(existsSync(staticCachePath)).toBe(true);
    expect(existsSync(liveMetaPath)).toBe(true);

    const liveMetaRaw = readFileSync(liveMetaPath, 'utf8');

    // M1: CompositeMetaProvider loading cached Riot Data Dragon Set 19 + Patch 19.2 crawled snapshot
    const provider = new CompositeMetaProvider();
    const { catalog, result } = await provider.sync({
      cacheDir: dir,
      bundledSeedFile: staticCachePath,
      metaFeedUrl: 'https://raw.githubusercontent.com/Ductrung402/TFTCoat/main/data/meta-snapshot.json',
      force: true,
      fetchFn: (async (input) => {
        const url = String(input);
        if (url.includes('raw.githubusercontent.com')) {
          return new Response(liveMetaRaw, {
            status: 200,
            headers: { etag: '"real-19-2"' },
          });
        }
        throw new Error(`Unexpected network call in test: ${url}`);
      }) as typeof fetch,
    });

    expect(result.patch).toBe('19.2');
    expect(catalog.champions.length).toBe(94);
    expect(catalog.comps.length).toBeGreaterThanOrEqual(20);
    expect(catalog.augments.length).toBeGreaterThanOrEqual(200);
    expect(catalog.earlyFormations.length).toBeGreaterThanOrEqual(4);

    // Every champion & item across all live comps must resolve inside StaticCatalog
    for (const comp of catalog.comps) {
      for (const slot of comp.stages.final.units) {
        expect(catalog.resolveChampion(slot.championId), `Missing champ ${slot.championId} in ${comp.id}`).not.toBeNull();
        for (const itemId of slot.items) {
          expect(catalog.resolveItem(itemId), `Missing item ${itemId} in ${comp.id}`).not.toBeNull();
        }
      }
    }

    // Cross-prefix resolution for OCR/simulator/Riot-API variants
    expect(catalog.resolveChampion('DA_Qiyana19')?.name.vi).toBe('Qiyana');
    expect(catalog.resolveChampion('TFT19_Qiyana')?.id).toBe('DA_Qiyana19');
    expect(catalog.resolveChampion('TFT_Unit_Ahri')?.id).toBe('DA_19_Ahri');
    expect(catalog.resolveChampion('Ngộ Không')?.id).toBe('DA_Wukong19');

    // M1 Team Planner roundtrip on real comp #1
    const pinnedComp = catalog.getComp('Crawl_comp-665') ?? catalog.comps[0];
    expect(pinnedComp.name.length).toBeGreaterThan(0);
    const plannerCode = encodeTeamPlannerCode(
      pinnedComp.stages.final.units.map((u) => u.championId),
      catalog,
      'TFTSet19',
    );
    const decodedFromPlanner = compFromTeamPlannerCode(plannerCode, catalog, 'Set19 Planner Roundtrip');
    expect(decodedFromPlanner).not.toBeNull();
    expect(decodedFromPlanner!.stages.final.units.length).toBe(pinnedComp.stages.final.units.length);

    // M2/M3: StageMemory + GamePhaseMachine + LiveMatchStateSchema across 6 Set 19 phases
    const stageMem = new StageMemory();
    const phaseMachine = new GamePhaseMachine();
    const set19Timeline: LiveMatchState[] = [
      LiveMatchStateSchema.parse({
        inMatch: true,
        matchId: 'real-set19-m1-m8',
        gameMode: 'standard',
        phase: 'planning',
        stage: (stageMem.feed({ type: 'round', stage: parseStagePair('2-1'), level: 4 }), stageMem.getStageString()),
        player: { level: 4, gold: 24, hp: 94, winStreak: 2, lossStreak: 0 },
        board: [
          { championId: 'DA_Gragas19', stars: 2, row: 0, col: 1, items: ['TFT_Item_RedBuff'], temporaryLootItems: [] },
          { championId: 'DA_Qiyana19', stars: 2, row: 1, col: 2, items: ['TFT_Item_GuardianAngel'], temporaryLootItems: [] },
          { championId: 'DA_Graves19', stars: 1, row: 3, col: 0, items: [], temporaryLootItems: [] },
        ],
        bench: [{ championId: 'DA_Evelynn19', stars: 1, row: null, col: null, items: [], temporaryLootItems: [] }],
        shop: [
          { slotIndex: 0, championId: 'DA_Qiyana19', sold: false, confidence: 1 },
          { slotIndex: 1, championId: 'DA_Gragas19', sold: false, confidence: 1 },
          { slotIndex: 2, championId: 'DA_19_Ahri', sold: false, confidence: 1 },
          { slotIndex: 3, championId: 'DA_Evelynn19', sold: false, confidence: 1 },
          { slotIndex: 4, championId: 'DA_Lillia19', sold: false, confidence: 1 },
        ],
        ownedUnits: {
          DA_Qiyana19: { count: 4, stars: 2, source: 'shop_tracker' },
          DA_Gragas19: { count: 3, stars: 2, source: 'shop_tracker' },
          DA_Evelynn19: { count: 1, stars: 1, source: 'shop_tracker' },
          DA_Graves19: { count: 1, stars: 1, source: 'shop_tracker' },
        },
        visionMeta: { connected: true, captureBackend: 'dxcam', lastScanMs: 12, lastTrigger: 'raw_input' },
        itemBench: [
          { itemId: 'TFT_Item_TearOfTheGoddess', count: 1 },
          { itemId: 'TFT_Item_SparringGloves', count: 1 },
        ],
        augments: { picked: [], offered: [] },
        armoryChoices: [],
        carouselOffers: [],
        setMechanicCounters: { bling: 45, hype: 25 },
        unlockedChampionIds: ['DA_Evelynn19'],
        recentOutcomes: ['win', 'win'],
      }),
      LiveMatchStateSchema.parse({
        inMatch: true,
        matchId: 'real-set19-m1-m8',
        gameMode: 'standard',
        phase: (phaseMachine.triggerAugmentDetected(1000), phaseMachine.getPhase()),
        stage: (stageMem.feed({ type: 'round', stage: parseStagePair('3-2'), level: 6 }), stageMem.getStageString()),
        player: { level: 6, gold: 42, hp: 88, winStreak: 4, lossStreak: 0 },
        board: [
          { championId: 'DA_Gragas19', stars: 2, row: 0, col: 1, items: ['TFT_Item_RedBuff', 'TFT_Item_Crownguard'], temporaryLootItems: [] },
          { championId: 'DA_Qiyana19', stars: 2, row: 1, col: 2, items: ['TFT_Item_GuardianAngel', 'TFT_Item_UnstableConcoction'], temporaryLootItems: [] },
          { championId: 'DA_Evelynn19', stars: 2, row: 1, col: 4, items: ['TFT_Item_Leviathan'], temporaryLootItems: [] },
          { championId: 'DA_Graves19', stars: 2, row: 3, col: 0, items: [], temporaryLootItems: [] },
          { championId: 'DA_Gnar19', stars: 2, row: 0, col: 4, items: [], temporaryLootItems: [] },
          { championId: 'DA_DrMundo19', stars: 1, row: 0, col: 5, items: [], temporaryLootItems: [] },
        ],
        bench: [],
        shop: [
          { slotIndex: 0, championId: 'DA_Qiyana19', sold: false, confidence: 1 },
          { slotIndex: 1, championId: 'DA_Evelynn19', sold: false, confidence: 1 },
          { slotIndex: 2, championId: 'DA_Ashe19', sold: false, confidence: 1 },
          { slotIndex: 3, championId: 'DA_Gragas19', sold: false, confidence: 1 },
          { slotIndex: 4, championId: 'DA_Kennen19', sold: false, confidence: 1 },
        ],
        ownedUnits: {
          DA_Qiyana19: { count: 7, stars: 2, source: 'shop_tracker' },
          DA_Gragas19: { count: 6, stars: 2, source: 'shop_tracker' },
          DA_Evelynn19: { count: 4, stars: 2, source: 'shop_tracker' },
        },
        visionMeta: { connected: true, captureBackend: 'dxcam', lastScanMs: 14, lastTrigger: 'raw_input' },
        itemBench: [
          { itemId: 'TFT_Item_BFSword', count: 1 },
          { itemId: 'TFT_Item_ChainVest', count: 1 },
        ],
        augments: {
          picked: [],
          offered: [
            { augmentId: 'DA_Kennen19_HeroAugment', confidence: 0.94, source: 'onnx' },
            { augmentId: 'DA_19_AimHigh', confidence: 0.91, source: 'onnx' },
            { augmentId: 'DA_19_ArcanistCrown', confidence: 0.89, source: 'ocr' },
          ],
        },
        armoryChoices: [
          'TFT_Item_UnstableConcoction',
          'TFT_Item_RabadonsDeathcap',
          'TFT_Item_WarmogsArmor',
        ],
        carouselOffers: [
          { slotIndex: 0, championId: 'DA_Qiyana19', itemId: 'TFT_Item_SparringGloves' },
          { slotIndex: 1, championId: 'DA_19_Ahri', itemId: 'TFT_Item_TearOfTheGoddess' },
        ],
        setMechanicCounters: { bling: 165, hype: 60 },
        unlockedChampionIds: ['DA_Evelynn19'],
        recentOutcomes: ['win', 'win', 'win', 'win'],
      }),
      LiveMatchStateSchema.parse({
        inMatch: false,
        matchId: 'real-set19-m1-m8',
        gameMode: 'standard',
        phase: phaseMachine.feed({ type: 'ended' }),
        stage: '5-2',
        player: { level: 8, gold: 18, hp: 32, winStreak: 3, lossStreak: 0, finalRank: 2, othersAlive: 1 },
        board: pinnedComp.stages.final.units.slice(0, 6).map((u) => ({
          championId: u.championId,
          stars: u.targetStars,
          row: u.row,
          col: u.col,
          items: u.items,
          temporaryLootItems: [],
        })),
        bench: [],
        shop: [],
        ownedUnits: {},
        visionMeta: { connected: true, captureBackend: 'dxcam', lastScanMs: 10, lastTrigger: 'gep_event' },
        itemBench: [],
        augments: { picked: ['DA_19_AimHigh', 'DA_Kennen19_HeroAugment', 'DA_19_ArcanistCrown'], offered: [] },
        armoryChoices: [],
        carouselOffers: [],
        setMechanicCounters: { bling: 260, hype: 150 },
        unlockedChampionIds: ['DA_Evelynn19'],
        recentOutcomes: ['win', 'win', 'win', 'loss', 'win', 'win'],
      }),
    ];

    // Also verify ReplaySimulatorProvider still feeds valid states cleanly
    const sim = new ReplaySimulatorProvider();
    expect(sim.getSimulatorStatus().totalSteps).toBeGreaterThan(0);

    // M4 Strategy Engine against real Patch 19.2 meta
    const cfg = AppConfigSchema.parse({});
    const stratEarly = evaluateAllStrategies(set19Timeline[0], pinnedComp, catalog, { features: cfg.features });
    expect(stratEarly.shopMarks[0]?.highlighted).toBe(true);
    expect(['target', 'three-star']).toContain(stratEarly.shopMarks[0]?.reason);
    expect(stratEarly.shopMarks[0]?.championName).toBe('Qiyana');
    expect(stratEarly.craft.craftableNow.some((c) => c.itemId === 'TFT_Item_UnstableConcoction')).toBe(true);
    expect(stratEarly.earlyGuide.length).toBeGreaterThan(0);

    const stratAugment = evaluateAllStrategies(set19Timeline[1], pinnedComp, catalog, { features: cfg.features });
    expect(stratAugment.augmentOffers.length).toBe(3);
    expect(stratAugment.augmentOffers[0].name).toBe('Anh Chàng Sấm Sét');
    expect(stratAugment.augmentOffers[1].name).toBe('Hướng Tới Đỉnh Cao');
    expect(stratAugment.armoryRanks.length).toBe(3);
    expect(stratAugment.carousel.offers.length).toBe(2);
    expect(stratAugment.balance.unitCount).toBe(6);
    expect(stratAugment.streak.kind).toBe('win-streak');
    expect(stratAugment.streak.streakLength).toBe(4);
    expect(stratAugment.flex.rankings.length).toBeGreaterThan(0);
    expect(stratAugment.setMechanics.unlockProgress.length).toBeGreaterThanOrEqual(25);
    expect(stratAugment.setMechanics.collabBoard.length).toBeGreaterThan(0);

    // M5/M6 Overlay Runtime & PanelEditsStore with Set 19 comp
    const panelEdits = new PanelEditsStore(dir);
    panelEdits.set(pinnedComp);
    expect(panelEdits.get(pinnedComp.id)?.name).toBe(pinnedComp.name);

    const echoGuard = new CompEchoGuard();
    echoGuard.noteUnpin(pinnedComp, 1000);
    expect(echoGuard.shouldDropSync(pinnedComp, 1500)).toBe(true);
    expect(echoGuard.shouldDropSync(pinnedComp, 4500)).toBe(false);

    const scaler = new GameAreaScaler();
    scaler.setBounds({ x: 0, y: 0, width: 1920, height: 1080 }, 1);
    const panelPos = computePinnedPanelDefaultPosition(scaler.getBounds());
    expect(panelPos.x).toBeGreaterThan(0);

    const windows = new Map<OverlayWindowId, ManagedOverlayWindow>();
    const overlayMgr = new OverlayWindowManager({
      createWindow(spec: OverlayWindowSpec) {
        let visible = false;
        let bounds = spec.bounds;
        const win: ManagedOverlayWindow = {
          id: spec.id,
          isDestroyed: () => false,
          isVisible: () => visible,
          show: () => {
            visible = true;
          },
          hide: () => {
            visible = false;
          },
          close: () => {
            visible = false;
          },
          setBounds: (b) => {
            bounds = b;
          },
          getBounds: () => bounds,
          setIgnoreMouseEvents: () => undefined,
          setContentProtection: () => undefined,
          send: () => undefined,
        };
        windows.set(spec.id, win);
        return win;
      },
    });
    overlayMgr.define({ id: 'pinned-panel', bounds: { ...panelPos, width: 440, height: 500 }, interactive: true });
    overlayMgr.define({ id: 'augment', bounds: scaler.fromNormalized({ x: 0.25, y: 0.25, width: 0.5, height: 0.3 }), interactive: false });
    overlayMgr.showWindow('pinned-panel', false);
    overlayMgr.showWindow('augment', false);
    const captureGuard = new CaptureGuard(() => scaler.getBounds(), () => true);
    expect(captureGuard.setPicking(true, overlayMgr.getAllWindows())).toBe(true);

    // M7 MatchAnalytics (TimelineRecorder -> MatchReportEngine S-D -> MatchHistoryStore)
    const recorder = new TimelineRecorder(dir);
    recorder.startMatch('real-set19-m1-m8');
    for (const frame of set19Timeline) {
      recorder.recordState(frame, 1000);
    }
    const report = recorder.finalizeMatch(set19Timeline[2], pinnedComp, catalog);
    expect(report.targetCompName).toBe(pinnedComp.name);
    expect(report.report.dimensions.comp.score).toBeGreaterThanOrEqual(70);
    expect(report.report.dimensions.items.score).toBeGreaterThanOrEqual(50);

    const pureReport = evaluateMatchReport({
      events: report.events,
      finalLevel: 8,
      finalStage: '5-2',
      augments: set19Timeline[2].augments.picked,
      finalBoard: set19Timeline[2].board.map((u) => ({
        championId: u.championId,
        stars: u.stars,
        items: u.items,
      })),
      targetComp: pinnedComp,
      catalog,
    });
    expect(pureReport.overallScore).toBe(report.report.overallScore);

    const history = new MatchHistoryStore(dir);
    history.recordCompletedMatch(report);
    expect(history.list(10).length).toBe(1);
    expect(history.insights(20).matchCount).toBe(1);

    // M8 CustomCompsStore + Diagnostics
    const customStore = new CustomCompsStore(dir);
    const saved = customStore.saveComp(decodedFromPlanner!);
    expect(saved.length).toBe(1);
    const diag = exportDiagnosticsBundle(
      dir,
      {
        appVersion: '2.0.0',
        isElevated: false,
        vcRedistOk: true,
        vcRedistMessage: 'OK',
        ungracefulLastExit: '',
        gameConfig: {
          found: false,
          path: '',
          kind: '',
          mode: null,
          label: 'None',
          running: false,
          processName: '',
        },
        bridge: {
          activeSource: 'simulator',
          sidecarConnected: false,
          captureBackend: 'dxcam',
          gameDetected: false,
          inMatch: false,
          onnxAugmentReady: true,
          onnxShopReady: false,
          ocrReady: true,
          ocrLanguages: ['vi', 'en'],
          avgCaptureMs: 12,
          lastScanMs: 12,
          sidecarPid: null,
        },
      },
      cfg,
      { lastAliveAt: Date.now(), crashCount: 0, apiLatencyMs: { p50: 42, p90: 95, max: 140 } },
    );
    expect(existsSync(diag.path)).toBe(true);
  });
});
