import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AppConfigSchema,
  AugmentSchema,
  ChampionSchema,
  CommunityDragonStaticProvider,
  CompTemplateSchema,
  CompositeMetaProvider,
  ConfigStore,
  DEFAULT_META_FEED_URL,
  DEFAULT_ROI_PROFILE,
  EarlyFormationSchema,
  ItemSchema,
  LiveMatchStateSchema,
  MatchTimelineAndReportSchema,
  RemoteJsonMetaProvider,
  RiotDataDragonStaticProvider,
  RoiProfileSchema,
  SAMPLE_MATCH_TIMELINE_FRAMES,
  SEED_AUGMENTS,
  SEED_CHAMPIONS,
  SEED_COMPS,
  SEED_ITEMS,
  SEED_TRAITS,
  StaticCatalog,
  TraitSchema,
  aggregateRiotMatchesToComps,
  compFromTeamPlannerCode,
  cosineSimilarity,
  decodeTeamPlannerCode,
  encodeTeamPlannerCode,
  extractNormalizedCoreVector,
  isValidTeamPlannerCode,
  loadItemTemplatePack,
  saveItemTemplatePack,
  translate,
} from '@core/index';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tftcoat-m1-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (/\.(ts|tsx|css|html)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('Module M1 core-domain (No-Overwolf)', () => {
  it('validates all 8 clean-room Zod schemas and RoiProfileSchema against seed fixtures', () => {
    for (const c of SEED_CHAMPIONS) expect(ChampionSchema.parse(c).id).toBe(c.id);
    for (const t of SEED_TRAITS) expect(TraitSchema.parse(t).id).toBe(t.id);
    for (const i of SEED_ITEMS) expect(ItemSchema.parse(i).id).toBe(i.id);
    for (const a of SEED_AUGMENTS) expect(AugmentSchema.parse(a).id).toBe(a.id);
    for (const comp of SEED_COMPS) expect(CompTemplateSchema.parse(comp).id).toBe(comp.id);
    for (const frame of SAMPLE_MATCH_TIMELINE_FRAMES) {
      const parsed = LiveMatchStateSchema.parse(frame.state);
      expect(parsed.stage).toBe(frame.state.stage);
      expect(parsed.visionMeta?.captureBackend).toBe('simulator');
    }

    const reportSample = MatchTimelineAndReportSchema.parse({
      matchId: 'm-1',
      startedAt: 1000,
      endedAt: 2000,
      videoPath: null,
      targetCompId: SEED_COMPS[0].id,
      targetCompName: SEED_COMPS[0].name,
      events: [{ ts: 1100, videoSec: 1, stage: '2-1', type: 'round', payload: {} }],
      summary: {
        placement: 2,
        finalLevel: 8,
        finalStage: '5-5',
        wins: 10,
        losses: 4,
        augments: ['TFT_Augment_StarlightCrown'],
        finalBoard: [{ championId: 'TFT_Unit_Ahri', stars: 2, items: ['TFT_Item_BlueBuff'] }],
        dataSource: 'timeline',
      },
      report: {
        overallScore: 88,
        overallGrade: 'A',
        dimensions: {
          economy: { score: 90, grade: 'S', verdictCode: 'kept-interest', details: {} },
          comp: { score: 92, grade: 'S', verdictCode: 'on-plan', details: {} },
          items: { score: 85, grade: 'A', verdictCode: 'items-good', details: {} },
          augments: { score: 90, grade: 'S', verdictCode: 'augments-good', details: {} },
          balance: { score: 82, grade: 'A', verdictCode: 'balanced', details: {} },
        },
      },
    });
    expect(reportSample.report.overallGrade).toBe('A');

    const cfg = AppConfigSchema.parse({});
    expect(cfg.modelsDir).toBe('./models');
    expect(cfg.vision.captureBackend).toBe('dxcam');
    expect(cfg.vision.heartbeatMs).toBe(500);
    expect(cfg.vision.augmentConfThreshold).toBe(0.78);
    expect(cfg.vision.onnxThreads).toBe(2);
    expect(cfg.recorder.autoRecord).toBe(false);
    expect(cfg.recorder.fps).toBe(24);
    expect(cfg.features.aiChat).toBe(false);

    const roi = RoiProfileSchema.parse(DEFAULT_ROI_PROFILE);
    expect(roi.shopSlots.length).toBe(5);
    expect(roi.augmentCards.length).toBe(3);
    expect(roi.itemBench.length).toBe(10);
  });

  it('resolves aliases, multi-form champion groups, 2-component item recipes, and Team Planner codes', () => {
    const catalog = new StaticCatalog();
    expect(catalog.resolveChampion('TFT_Lillia')?.id).toBe('TFT_Unit_Lillia');
    expect(catalog.sameChampionGroup('TFT_Sona_Kinetic', 'TFT_Sona_Ethereal')).toBe(true);
    expect(catalog.sameChampionGroup('Ahri', 'Sona')).toBe(false);

    expect(catalog.resolveItem('Guinsoo')?.id).toBe('TFT_Item_GuinsoosRageblade');
    expect(catalog.findRecipe('Bow', 'Rod')?.id).toBe('TFT_Item_GuinsoosRageblade');
    expect(catalog.getComponents('Blue Buff')?.sort()).toEqual([
      'TFT_Item_TearOfTheGoddess',
      'TFT_Item_TearOfTheGoddess',
    ]);
    expect(catalog.resolveAugment('Liên Hoa Bảo Thạch')?.id).toBe('TFT_Augment_JeweledLotus');
    expect(catalog.resolveTrait('Ánh Sao')?.id).toBe('Trait_Starlight');

    const code = encodeTeamPlannerCode(
      ['TFT_Unit_Ahri', 'TFT_Unit_Neeko', 'TFT_Unit_Sona', 'TFT_Unit_Lillia'],
      catalog,
      'TFTSet19',
    );
    expect(isValidTeamPlannerCode(code)).toBe(true);
    expect(decodeTeamPlannerCode(code, catalog)?.championIds).toEqual([
      'TFT_Unit_Ahri',
      'TFT_Unit_Neeko',
      'TFT_Unit_Sona',
      'TFT_Unit_Lillia',
    ]);
    expect(compFromTeamPlannerCode(code, catalog, 'Ahri Code')?.stages.final.units.length).toBe(4);
    expect(isValidTeamPlannerCode('invalid')).toBe(false);
  });

  it('runs CommunityDragonStaticProvider + RemoteJsonMetaProvider + CompositeMetaProvider offline and mocked remote', async () => {
    const dir = makeTempDir();
    const offlineProvider = new CompositeMetaProvider(
      new CommunityDragonStaticProvider(),
      new RemoteJsonMetaProvider(),
    );

    const offline = await offlineProvider.sync({
      cacheDir: join(dir, 'cache'),
      bundledSeedFile: join(process.cwd(), 'resources', 'data', 'meta-seed.json'),
      metaFeedUrl: 'https://example.invalid/feed.json',
      fetchFn: (async () => {
        throw new Error('offline');
      }) as typeof fetch,
      force: true,
    });
    expect(offline.result.source).toBe('seed-fallback');
    expect(offline.catalog.champions.length).toBe(SEED_CHAMPIONS.length);
    expect(offline.catalog.comps.length).toBe(SEED_COMPS.length);

    const overridesPath = join(dir, 'meta-overrides.json');
    writeFileSync(
      overridesPath,
      JSON.stringify([{ ...SEED_COMPS[0], id: 'Override_Comp', name: 'Override Meta' }]),
      'utf8',
    );

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('communitydragon.org')) {
        return new Response(
          JSON.stringify({
            setData: [
              {
                number: 19,
                mutator: 'TFTSet19',
                champions: [
                  {
                    apiName: 'TFT_Unit_Ahri',
                    name: 'Ahri',
                    cost: 4,
                    traits: ['Starlight'],
                    tileIcon: '/lol-game-data/assets/ASSETS/Characters/Ahri/HUD/Ahri_Square.tex',
                    stats: { hp: 850 },
                  },
                  { apiName: 'TFT_Unit_Neeko', name: 'Neeko', cost: 3, traits: ['Vanguard'], stats: { hp: 900 } },
                  { apiName: 'TFT_Unit_Lillia', name: 'Lillia', cost: 1, traits: ['Vanguard'], stats: { hp: 700 } },
                ],
                traits: [{ apiName: 'Starlight', name: 'Ánh Sao', effects: [{ minUnits: 3 }] }],
              },
            ],
            items: [
              {
                apiName: 'TFT_Item_BlueBuff',
                name: 'Bùa Xanh',
                composition: ['TFT_Item_TearOfTheGoddess', 'TFT_Item_TearOfTheGoddess'],
                unique: true,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('feed.example/meta.json')) {
        return new Response(
          JSON.stringify({
            patch: '19.2',
            comps: [{ ...SEED_COMPS[0], id: 'Remote_Feed_Comp', name: 'Remote Feed Starlight' }],
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    };

    const synced = await offlineProvider.sync({
      cacheDir: join(dir, 'cache'),
      metaFeedUrl: 'https://feed.example/meta.json',
      fetchFn: mockFetch,
      overridesPath,
      force: true,
    });
    expect(synced.result.source).toBe('remote-synced');
    expect(synced.result.patch).toBe('19.2');
    expect(synced.catalog.resolveChampion('Ahri')?.iconUrl).toContain('communitydragon.org');
    expect(synced.catalog.getComp('Remote_Feed_Comp')?.name).toBe('Remote Feed Starlight');
    expect(synced.catalog.getComp('Override_Comp')?.name).toBe('Override Meta');
    expect(existsSync(join(dir, 'cache', 'static-catalog.json'))).toBe(true);
    expect(existsSync(join(dir, 'cache', 'meta-snapshot.json'))).toBe(true);

    // Verify optional Riot match aggregation helper
    const agg = aggregateRiotMatchesToComps(
      [
        {
          placement: 1,
          units: [
            { character_id: 'TFT_Unit_Ahri', tier: 2, itemNames: ['TFT_Item_BlueBuff'] },
            { character_id: 'TFT_Unit_Neeko', tier: 2, itemNames: [] },
            { character_id: 'TFT_Unit_Lillia', tier: 2, itemNames: [] },
          ],
        },
      ],
      synced.catalog,
    );
    expect(agg.length).toBe(1);
    expect(agg[0].stats?.avgPlacement).toBe(1);
  });

  it('syncs Set 19 from RiotDataDragonStaticProvider by default without smart version skip and falls back offline', async () => {
    const dir = makeTempDir();
    const provider = new CompositeMetaProvider(); // defaults to RiotDataDragonStaticProvider
    let versionsFetchCount = 0;
    let champsFetchCount = 0;

    const mockDDragonFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/api/versions.json')) {
        versionsFetchCount += 1;
        return new Response(JSON.stringify(['16.24.1', '16.23.1']), { status: 200 });
      }
      if (url.includes('/cdn/16.24.1/data/vi_VN/tft-champion.json')) {
        champsFetchCount += 1;
        return new Response(
          JSON.stringify({
            data: {
              DA_19_Ahri: { id: 'DA_19_Ahri', name: 'Ahri', tier: 4, cost: 4, image: { icon: 'DA_19_Ahri.png', full: 'DA_19_Ahri_Splash.png' } },
              DA_AkaliKDA19: { id: 'DA_AkaliKDA19', name: 'Akali', tier: 5, cost: 5, image: { icon: 'DA_AkaliKDA19.png' } },
              DA_Akali_TrueDamage19: { id: 'DA_Akali_TrueDamage19', name: 'Akali', tier: 5, cost: 5, image: { icon: 'DA_Akali_TrueDamage19.png' } },
              DA_Lillia19: { id: 'DA_Lillia19', name: 'Lillia', tier: 1, cost: 1, image: { icon: 'DA_Lillia19.png' } },
              DA_Kennen19: { id: 'DA_Kennen19', name: 'Kennen', tier: 1, cost: 1, image: { icon: 'DA_Kennen19.png' } },
              DA_Neeko19: { id: 'DA_Neeko19', name: 'Neeko', tier: 1, cost: 1, image: { icon: 'DA_Neeko19.png' } },
              DA_Annie19: { id: 'DA_Annie19', name: 'Annie', tier: 2, cost: 2, image: { icon: 'DA_Annie19.png' } },
              DA_Alistar19: { id: 'DA_Alistar19', name: 'Alistar', tier: 4, cost: 4, image: { icon: 'DA_Alistar19.png' } },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/cdn/16.24.1/data/vi_VN/tft-trait.json')) {
        return new Response(
          JSON.stringify({
            data: {
              DA_Arcanist19: { id: 'DA_Arcanist19', name: 'Pháp Sư' },
              DA_Bodyguard19: { id: 'DA_Bodyguard19', name: 'Vệ Sĩ' },
              DA_KDA19: { id: 'DA_KDA19', name: 'K/DA' },
              DA_TrueDamage19: { id: 'DA_TrueDamage19', name: 'True Damage' },
              DA_Alistar19_UniqueTrait: { id: 'DA_Alistar19_UniqueTrait', name: 'Đồng Quê' },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/cdn/16.24.1/data/vi_VN/tft-item.json')) {
        return new Response(
          JSON.stringify({
            data: {
              DA_Component_BFSword: { id: 'DA_Component_BFSword', name: 'Kiếm B.F.', image: { full: 'DA_Component_BFSword.png' } },
              DA_Component_SparringGloves: { id: 'DA_Component_SparringGloves', name: 'Găng Đấu Tập', image: { full: 'DA_Component_SparringGloves.png' } },
              DA_InfinityEdge: { id: 'DA_InfinityEdge', name: 'Vô Cực Kiếm', image: { full: 'DA_InfinityEdge.png' } },
              DA_KDA19_Emblem: { id: 'DA_KDA19_Emblem', name: 'Ấn K/DA', image: { full: 'DA_KDA19_Emblem.png' } },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/cdn/16.24.1/data/vi_VN/tft-augments.json')) {
        return new Response(
          JSON.stringify({
            data: {
              DA_19_AimHigh: { id: 'DA_19_AimHigh', name: 'Hướng Tới Đỉnh Cao' },
              DA_19_ArcanistCrown: { id: 'DA_19_ArcanistCrown', name: 'Vương Miện Pháp Sư' },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/cdn/16.24.1/data/vi_VN/tft-unlockable.json')) {
        return new Response(
          JSON.stringify({
            data: {
              DA_Alistar19: {
                requiredPlayerLevel: 7,
                conditions: [{ description: '1 Giáp Lưới cho <img id="Icon.Arcanist"/> Pháp Sư.' }],
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    };

    const cacheDir = join(dir, 'cache');
    const first = await provider.sync({ cacheDir, fetchFn: mockDDragonFetch, force: false });
    expect(first.result.source).toBe('remote-synced');
    expect(first.result.patch).toContain('Set 19');
    expect(first.result.patch).toContain('16.24.1');
    expect(first.catalog.resolveChampion('DA_19_Ahri')?.iconUrl).toBe(
      'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/tft-champion/DA_19_Ahri.png',
    );
    expect(first.catalog.resolveChampion('DA_Alistar19')?.unlockRule?.requiredLevel).toBe(7);
    expect(first.catalog.sameChampionGroup('DA_AkaliKDA19', 'DA_Akali_TrueDamage19')).toBe(true);
    expect(first.catalog.findRecipe('BFSword', 'SparringGloves')?.id).toBe('TFT_Item_InfinityEdge');
    expect(first.catalog.resolveItem('DA_InfinityEdge')?.iconUrl).toContain('ddragon.leagueoflegends.com/cdn/16.24.1/img/tft-item/DA_InfinityEdge.png');
    expect(first.catalog.comps.length).toBeGreaterThan(0);

    // Second sync with force:false & identical version must still fetch (no smart version skip)
    const second = await provider.sync({ cacheDir, fetchFn: mockDDragonFetch, force: false });
    expect(second.result.source).toBe('remote-synced');
    expect(versionsFetchCount).toBe(2);
    expect(champsFetchCount).toBe(2);

    // Offline fallback uses cached catalog written above
    const offline = await new RiotDataDragonStaticProvider().fetchStatic({
      cacheDir,
      fetchFn: (async () => {
        throw new Error('offline');
      }) as typeof fetch,
    });
    expect(offline.source).toBe('local-cache');
    expect(offline.patch).toContain('Set 19');
  });

  it('supports ETag 304 caching in RemoteJsonMetaProvider and validates data/meta-snapshot.json with Zod', async () => {
    const cfg = AppConfigSchema.parse({});
    expect(cfg.metaFeedUrl).toBe(
      'https://raw.githubusercontent.com/Ductrung402/TFTCoat/main/data/meta-snapshot.json',
    );
    expect(cfg.metaFeedUrl).toBe(DEFAULT_META_FEED_URL);
    expect(AppConfigSchema.parse({ metaFeedUrl: '' }).metaFeedUrl).toBe(DEFAULT_META_FEED_URL);
    expect(AppConfigSchema.parse({ metaFeedUrl: '   ' }).metaFeedUrl).toBe(DEFAULT_META_FEED_URL);

    const dir = makeTempDir();
    const cacheDir = join(dir, 'meta-cache');
    const seenIfNoneMatch: Array<string | null> = [];
    let callNum = 0;

    const provider = new RemoteJsonMetaProvider();
    const mockFetch: typeof fetch = async (_input, init) => {
      callNum += 1;
      const hdrs = new Headers(init?.headers);
      seenIfNoneMatch.push(hdrs.get('If-None-Match'));
      if (callNum === 1) {
        return new Response(
          JSON.stringify({
            patch: '19.2',
            updatedAt: '2026-12-17T06:00:00Z',
            comps: [SEED_COMPS[0]],
            augments: [SEED_AUGMENTS[0]],
          }),
          { status: 200, headers: { etag: '"v1-meta"' } },
        );
      }
      return new Response(null, { status: 304 });
    };

    const first = await provider.fetchMetaSnapshot({
      cacheDir,
      metaFeedUrl: DEFAULT_META_FEED_URL,
      fetchFn: mockFetch,
      force: true,
    });
    expect(first.source).toBe('remote-synced');
    expect(first.etag).toBe('"v1-meta"');

    const second = await provider.fetchMetaSnapshot({
      cacheDir,
      metaFeedUrl: DEFAULT_META_FEED_URL,
      fetchFn: mockFetch,
      force: true,
    });
    expect(second.source).toBe('local-cache');
    expect(seenIfNoneMatch).toEqual([null, '"v1-meta"']);
    expect(second.comps[0].id).toBe(SEED_COMPS[0].id);

    const snapshotPath = join(process.cwd(), 'data', 'meta-snapshot.json');
    if (existsSync(snapshotPath)) {
      const snap = JSON.parse(readFileSync(snapshotPath, 'utf8')) as {
        comps?: unknown[];
        augments?: unknown[];
        earlyFormations?: unknown[];
      };
      expect((snap.comps ?? []).length).toBeGreaterThanOrEqual(5);
      for (const c of snap.comps ?? []) CompTemplateSchema.parse(c);
      for (const a of snap.augments ?? []) AugmentSchema.parse(a);
      for (const e of snap.earlyFormations ?? []) EarlyFormationSchema.parse(e);
    }
  });

  it('packs 24x24 item templates, persists ConfigStore cleanly, and translates vi/en', () => {
    const dir = makeTempDir();
    const makeRgba = (r: number, g: number, b: number) => {
      const buf = new Uint8Array(32 * 32 * 4);
      for (let y = 0; y < 32; y += 1) {
        for (let x = 0; x < 32; x += 1) {
          const i = (y * 32 + x) * 4;
          buf[i] = (r + x * 3) & 0xff;
          buf[i + 1] = (g + y * 5) & 0xff;
          buf[i + 2] = (b + x + y) & 0xff;
          buf[i + 3] = 255;
        }
      }
      return buf;
    };

    const vecA = extractNormalizedCoreVector(makeRgba(10, 40, 90));
    const vecB = extractNormalizedCoreVector(makeRgba(180, 20, 10));
    saveItemTemplatePack(join(dir, 't.json'), join(dir, 't.bin'), [
      { key: 'TFT_Item_BlueBuff', name: 'Bùa Xanh', category: 'completed', vector: vecA },
      { key: 'TFT_Item_WarmogsArmor', name: 'Giáp Máu', category: 'completed', vector: vecB },
    ]);

    const loaded = loadItemTemplatePack(join(dir, 't.json'), join(dir, 't.bin'));
    expect(loaded?.manifest.items.length).toBe(2);
    expect(cosineSimilarity(vecA, loaded!.vectors, 0)).toBeGreaterThan(0.999);
    expect(cosineSimilarity(vecA, loaded!.vectors, 24 * 24 * 3)).toBeLessThan(0.95);

    const store = new ConfigStore(dir);
    const updated = store.update({
      language: 'en',
      vision: {
        enabled: true,
        captureBackend: 'wgc',
        clientLanguage: 'vi',
        enableOcrFallback: false,
        heartbeatMs: 750,
        postClickDelayMs: 120,
        augmentConfThreshold: 0.8,
        onnxThreads: 2,
      },
    });
    expect(updated.language).toBe('en');
    expect(updated.vision.captureBackend).toBe('wgc');
    expect(new ConfigStore(dir).get().vision.heartbeatMs).toBe(750);
    expect(translate('Thiếu chống chịu', 'en')).toBe('Needs frontline');
  });

  it('enforces architecture rules: pure core-domain, zero Overwolf/CoachingTFT, zero overlay blur', () => {
    const root = process.cwd();
    const coreFiles = walkFiles(join(root, 'src', 'core-domain'));
    for (const file of coreFiles) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toMatch(/from\s+['"](?:electron|react|react-dom)['"]/);
      expect(content.toLowerCase()).not.toContain('coachingtft');
      expect(content).not.toContain('@overwolf');
    }

    const overlayFiles = walkFiles(join(root, 'src', 'overlays'));
    for (const file of overlayFiles) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toContain('backdrop-filter');
      expect(content).not.toContain('backdropBlur');
    }
  });
});
