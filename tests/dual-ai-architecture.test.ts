import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AppConfigSchema,
  DEFAULT_ROI_PROFILE,
  SAMPLE_MATCH_TIMELINE_FRAMES,
  StaticCatalog,
} from '@core/index';
import {
  BASE_STAGE_DMG,
  buildMatchFeatureVector,
  evaluateAllStrategies,
  evaluateTempoAdvisor,
  FEATURE_NAMES_V1_1,
  FEATURE_SCHEMA_VERSION,
  LocalAiOrchestrator,
  MatchFeatureVectorSchema,
  PlaceholderLocalOnnxProvider,
  type ILocalGameplanModel,
  type LocalGameplanOutput,
} from '@strategy/index';
import {
  buildVerifiedAiContext,
  GeminiAdvisorCoordinator,
  PlaceholderGeminiProvider,
  type IGeminiAdvisorProvider,
} from '../src/main/ai/gemini-advisor';
import { TimelineRecorder } from '@analytics/index';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tftcoat-dual-ai-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('TFTCoat 3-Layer Dual AI Architecture & Set 19 ROI', () => {
  it('defines calibrated Set 19 ROI profile and keeps Augment Cards ROI intact', () => {
    expect(DEFAULT_ROI_PROFILE.version).toBe(2);
    expect(DEFAULT_ROI_PROFILE.stageText).toEqual({ x: 0.396354, y: 0.003704, w: 0.020833, h: 0.025926 });
    expect(DEFAULT_ROI_PROFILE.playerLevel).toEqual({ x: 0.200521, y: 0.816667, w: 0.017188, h: 0.024074 });
    expect(DEFAULT_ROI_PROFILE.playerXp).toEqual({ x: 0.240625, y: 0.818519, w: 0.027083, h: 0.022222 });
    expect(DEFAULT_ROI_PROFILE.shopArtSlots?.[0]).toEqual({
      x: 0.325,
      y: 0.861111,
      w: 0.058854,
      h: 0.101852,
    });
    expect(DEFAULT_ROI_PROFILE.augmentCards[0].icon).toEqual({
      x: 0.2483,
      y: 0.3005,
      w: 0.0849,
      h: 0.151,
    });
  });

  it('builds 24 v1.1 meta-invariant features and evaluates Losses Remaining, Idle Gold & Stage 5 cliff in pure TS', () => {
    const catalog = new StaticCatalog();
    const state = structuredClone(SAMPLE_MATCH_TIMELINE_FRAMES[5].state); // 4-2 frame
    state.stage = '5-1';
    state.player.hp = 24;
    state.player.gold = 37;
    state.player.level = 8;

    const features = buildMatchFeatureVector(state, catalog.comps[0], catalog);
    expect(FEATURE_SCHEMA_VERSION).toBe('v1.1');
    expect(FEATURE_NAMES_V1_1).toHaveLength(24);
    expect(features.schemaVersion).toBe('v1.1');
    expect(features.vector24).toHaveLength(24);
    expect(features.vector24.every((v) => Number.isFinite(v))).toBe(true);

    // idleGold = 37 % 10 = 7
    expect(features.idleGold).toBe(7);
    // Stage 5 base damage = BASE_STAGE_DMG[3] = 10; approxSurvivors = 5 -> 15
    expect(features.damagePerLoss).toBe(BASE_STAGE_DMG[3] + features.approxSurvivors);
    expect(features.lossesRemaining).toBeCloseTo(24 / features.damagePerLoss, 1);
    expect(features.isHpCritical).toBe(true);
    expect(features.isStage5Cliff).toBe(true);

    const tempo = evaluateTempoAdvisor(features);
    expect(tempo.gameplan).toBe('STABILIZE_ROLL_DOWN');
    expect(tempo.targetGoldFloor).toBeLessThanOrEqual(10);

    // Verify pure TS (zero electron/react/DOM imports) in ai-features.ts & local-ai/*
    const pureFiles = [
      join(process.cwd(), 'src', 'strategy-engine', 'ai-features.ts'),
      join(process.cwd(), 'src', 'strategy-engine', 'local-ai', 'types.ts'),
      join(process.cwd(), 'src', 'strategy-engine', 'local-ai', 'placeholder-onnx-provider.ts'),
      join(process.cwd(), 'src', 'strategy-engine', 'local-ai', 'local-ai-orchestrator.ts'),
    ];
    for (const f of pureFiles) {
      const src = readFileSync(f, 'utf8');
      expect(src).not.toMatch(/from\s+['"](?:electron|react|react-dom|fs)['"]/);
      expect(src).not.toMatch(/\bwindow\.|\bdocument\./);
    }
  });

  it('falls back cleanly to heuristic when ONNX model files are absent, and supports shadow/onnx-primary modes', () => {
    const catalog = new StaticCatalog();
    const state = structuredClone(SAMPLE_MATCH_TIMELINE_FRAMES[3].state);
    const placeholder = new PlaceholderLocalOnnxProvider();
    expect(placeholder.getStatus().ready).toBe(false);
    expect(placeholder.getStatus().reason).toBe('model_not_loaded');
    expect(placeholder.getStatus().schemaVersion).toBe('v1.1');
    expect(placeholder.getStatus().featureCount).toBe(24);

    const orchFallback = new LocalAiOrchestrator(placeholder);
    const features = buildMatchFeatureVector(state, catalog.comps[0], catalog);
    const outFallback = orchFallback.evaluate(features, 'onnx-primary');
    expect(outFallback.source).toBe('heuristic-fallback');

    const fakeOnnxOut: LocalGameplanOutput = {
      gameplan: 'TEMPO_PUSH',
      probabilities: {
        TEMPO_PUSH: 0.72,
        FAST_8_ECON: 0.1,
        REROLL_CARRY: 0.05,
        STABILIZE_ROLL_DOWN: 0.05,
        LOSS_STREAK_OPEN: 0.03,
        FLEX_PIVOT: 0.05,
      },
      targetGoldFloor: 32,
      riskScore: 0.25,
      topPivotComps: [{ compId: catalog.comps[0].id, score: 88 }],
      source: 'onnx-local',
      reasons: ['ONNX prediction'],
    };
    const mockModel: ILocalGameplanModel = {
      getStatus: () => ({
        ready: true,
        schemaVersion: 'v1.1',
        featureCount: 24,
        modelPaths: { gameplan: 'models/tft_gameplan.onnx', pivot: 'models/tft_pivot.onnx' },
      }),
      predict: () => fakeOnnxOut,
    };
    const orchReal = new LocalAiOrchestrator(mockModel);
    expect(orchReal.evaluate(features, 'onnx-primary').source).toBe('onnx-local');
    const shadow = orchReal.evaluate(features, 'shadow-compare');
    expect(shadow.source).toBe('heuristic-fallback');
    expect(shadow.shadowComparison?.onnxGameplan).toBe('TEMPO_PUSH');
  });

  it('enforces GeminiAdvisorCoordinator debounce/hash dedupe, rate-guard, and 429/network fallback + JSONL export', async () => {
    const catalog = new StaticCatalog();
    const cfg = AppConfigSchema.parse({});
    const state = structuredClone(SAMPLE_MATCH_TIMELINE_FRAMES[1].state);
    const strat = evaluateAllStrategies(state, catalog.comps[0], catalog, cfg);
    const ctx = buildVerifiedAiContext('Vòng này nên lên cấp hay giữ vàng?', state, catalog.comps[0], strat);

    // 1. Offline PlaceholderGeminiProvider works out of the box
    let nowMs = 10_000;
    const offlineCoord = new GeminiAdvisorCoordinator({
      provider: new PlaceholderGeminiProvider(),
      nowFn: () => nowMs,
    });
    const first = await offlineCoord.ask(ctx, cfg);
    expect(first.source).toBe('placeholder-gemini');
    expect(first.cached).toBe(false);

    // Duplicate same state+prompt hash returns cached result immediately
    const second = await offlineCoord.ask(ctx, cfg);
    expect(second.cached).toBe(true);

    // 2. Rate-guard blocks excessive requests cleanly with local fallback
    let calls = 0;
    const countedProvider: IGeminiAdvisorProvider = {
      name: 'counted',
      isConfigured: () => true,
      advise: async () => {
        calls += 1;
        return { text: `ok-${calls}`, source: 'gemini-api' };
      },
    };
    const rateCoord = new GeminiAdvisorCoordinator({
      provider: countedProvider,
      maxRequestsPerMinute: 2,
      nowFn: () => nowMs,
    });
    await rateCoord.ask({ ...ctx, prompt: 'q1' }, cfg);
    await rateCoord.ask({ ...ctx, prompt: 'q2' }, cfg);
    const rateBlocked = await rateCoord.ask({ ...ctx, prompt: 'q3' }, cfg);
    expect(calls).toBe(2);
    expect(rateBlocked.source).toBe('local-fallback');
    expect(rateBlocked.fallbackReason).toBe('rate_limited');

    // 3. 429 RESOURCE_EXHAUSTED error triggers local fallback from Layer 1 + Layer 2
    const err429Provider: IGeminiAdvisorProvider = {
      name: 'err429',
      isConfigured: () => true,
      advise: async () => {
        throw new Error('HTTP 429 RESOURCE_EXHAUSTED');
      },
    };
    const errCoord = new GeminiAdvisorCoordinator({ provider: err429Provider });
    const fb = await errCoord.ask(ctx, cfg);
    expect(fb.source).toBe('local-fallback');
    expect(fb.fallbackReason).toBe('rate_limited');
    expect(fb.text).toContain(strat.localGameplan.gameplan);

    // 4. TimelineRecorder exports 24-feature v1.1 JSONL cleanly
    const dir = makeTempDir();
    const rec = new TimelineRecorder(dir);
    rec.startMatch('m-jsonl-1', 1000);
    rec.recordFeatureSnapshot(state, strat.features, strat.localGameplan, 1500);
    const jsonl = rec.exportFeaturesJsonl('m-jsonl-1');
    const firstRow = JSON.parse(jsonl.trim().split('\n')[0]) as { features: unknown };
    expect(MatchFeatureVectorSchema.parse(firstRow.features).vector24).toHaveLength(24);
  });
});
