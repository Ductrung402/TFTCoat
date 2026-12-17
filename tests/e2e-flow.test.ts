import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { compFromTeamPlannerCode, encodeTeamPlannerCode } from '@core/codec/team-planner';
import { SAMPLE_MATCH_TIMELINE_FRAMES } from '@core/fixtures/seed-data';
import { CompositeMetaProvider } from '@core/meta/composite-meta-provider';
import { AppConfigSchema, type LiveMatchState } from '@core/schemas';
import { ReplaySimulatorProvider } from '../src/game-bridge/replay-simulator-provider';
import { CustomCompsStore } from '../src/main/system/custom-comps-store';
import { exportDiagnosticsBundle } from '../src/main/system/diagnostics';
import { DiscordPresenceManager } from '../src/main/system/discord-presence';
import { evaluateMatchReport } from '../src/match-analytics/match-report-engine';
import { MatchHistoryStore } from '../src/match-analytics/match-history-store';
import { TimelineRecorder } from '../src/match-analytics/timeline-recorder';
import { evaluateAllStrategies } from '@strategy/strategy-facade';

function collectFiles(dir: string, exts: string[], out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.venv' || entry === 'out' || entry === 'dist') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) collectFiles(full, exts, out);
    else if (exts.some((ext) => entry.endsWith(ext))) out.push(full);
  }
  return out;
}

describe('M8 E2E offline flow & clean architecture audit', () => {
  it('runs complete offline flow: MetaSync -> TeamPlanner -> Simulator all phases -> Strategy -> Report -> History -> Diagnostics', async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'tftcoat-e2e-'));
    try {
      // 1. Offline MetaSync (falls back cleanly to seed/cache without external proprietary calls)
      const provider = new CompositeMetaProvider();
      const { catalog, result } = await provider.sync({
        cacheDir: tmpDir,
        fetchFn: (async () => {
          throw new Error('offline');
        }) as typeof fetch,
      });
      expect(catalog.champions.length).toBeGreaterThanOrEqual(10);
      expect(catalog.comps.length).toBeGreaterThanOrEqual(4);
      expect(result.patch.length).toBeGreaterThan(0);

      // 2. Team Planner codec + CustomCompsStore
      const seedComp = catalog.comps[0];
      const plannerCode = encodeTeamPlannerCode(
        seedComp.stages.final.units.map((u) => u.championId),
        catalog,
        'TFTSet19',
      );
      const decodedComp = compFromTeamPlannerCode(plannerCode, catalog, 'E2E Custom');
      expect(decodedComp).not.toBeNull();
      const customStore = new CustomCompsStore(tmpDir);
      const savedList = customStore.saveComp(decodedComp!);
      expect(savedList).toHaveLength(1);
      expect(savedList[0].isCustom).toBe(true);

      // 3. ReplaySimulatorProvider across all phases + Strategy evaluation + TimelineRecorder
      const sim = new ReplaySimulatorProvider();
      const recorder = new TimelineRecorder(tmpDir);
      const config = AppConfigSchema.parse({});
      const seenPhases = new Set<string>();
      const states: LiveMatchState[] = [];

      recorder.startMatch('e2e-match-1');
      sim.onStateChange((state: LiveMatchState) => {
        seenPhases.add(state.phase);
        states.push(state);
        recorder.recordState(state);
        const strategy = evaluateAllStrategies(state, seedComp, catalog, {
          features: config.features,
        });
        expect(strategy.stageTab).toBeDefined();
        expect(strategy.shopMarks.length).toBe(state.shop.length);
        if (state.shop.length > 0) expect(strategy.shopMarks.length).toBe(5);
      });

      for (let i = 0; i < SAMPLE_MATCH_TIMELINE_FRAMES.length; i += 1) {
        sim.seek(i);
      }
      sim.stop();

      expect(seenPhases.has('planning')).toBe(true);
      expect(seenPhases.has('augment_pick')).toBe(true);
      expect(seenPhases.has('carousel')).toBe(true);
      expect(seenPhases.has('armory_pick')).toBe(true);
      expect(seenPhases.has('combat')).toBe(true);
      expect(seenPhases.has('ended')).toBe(true);

      // 4. MatchReportEngine + MatchHistoryStore (20/50/100 Insights)
      const finalState = states[states.length - 1];
      const timelineReport = recorder.finalizeMatch(finalState, seedComp, catalog);
      expect(['S', 'A', 'B', 'C', 'D']).toContain(timelineReport.report.overallGrade);

      const pureReport = evaluateMatchReport({
        events: timelineReport.events,
        finalLevel: finalState.player.level,
        finalStage: finalState.stage,
        augments: finalState.augments.picked,
        finalBoard: finalState.board.map((u) => ({
          championId: u.championId,
          stars: u.stars,
          items: u.items,
        })),
        targetComp: seedComp,
        catalog,
      });
      expect(pureReport.overallScore).toBe(timelineReport.report.overallScore);

      const historyStore = new MatchHistoryStore(tmpDir);
      historyStore.recordCompletedMatch(timelineReport);
      const insights20 = historyStore.insights(20);
      const insights50 = historyStore.insights(50);
      const insights100 = historyStore.insights(100);
      expect(insights20.matchCount).toBe(1);
      expect(insights50.matchCount).toBe(1);
      expect(insights100.matchCount).toBe(1);

      // 5. Discord RPC safe update & Diagnostics export
      const rpc = new DiscordPresenceManager();
      rpc.setEnabled(false);
      rpc.updateActivity({ inMatch: true, stage: finalState.stage, compName: seedComp.name });
      expect(rpc.isEnabled()).toBe(false);

      const diag = exportDiagnosticsBundle(
        tmpDir,
        {
          appVersion: '1.0.0',
          isElevated: false,
          vcRedistOk: true,
          vcRedistMessage: 'OK',
          ungracefulLastExit: '',
          gameConfig: {
            found: false,
            path: '',
            kind: '',
            mode: null,
            label: 'Not found',
            running: false,
            processName: '',
          },
          bridge: {
            activeSource: 'simulator',
            sidecarConnected: false,
            captureBackend: 'simulator',
            gameDetected: false,
            inMatch: true,
            onnxAugmentReady: false,
            onnxShopReady: false,
            ocrReady: true,
            ocrLanguages: ['vi', 'en'],
            avgCaptureMs: 0,
            lastScanMs: 0,
            sidecarPid: null,
          },
        },
        config,
        { historyCount: historyStore.list(100).length },
      );
      expect(diag.summary).toContain('Exported diagnostics');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('passes static No-Overwolf, No-WH_MOUSE_LL, No-DML, No-backdrop-blur, and Clean-Data audit', () => {
    const root = resolve(__dirname, '..');
    const pkgText = readFileSync(join(root, 'package.json'), 'utf8');
    expect(pkgText).not.toMatch(/@overwolf/i);

    const srcFiles = collectFiles(join(root, 'src'), ['.ts', '.tsx', '.css']);
    const sidecarFiles = collectFiles(join(root, 'sidecar', 'src'), ['.py']);

    for (const file of [...srcFiles, ...sidecarFiles]) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toMatch(/coachingtft/i);
      expect(content).not.toMatch(/\b(WH_MOUSE_LL|WH_KEYBOARD_LL|SetWindowsHookEx|DmlExecutionProvider)\b/);
    }

    const overlayFiles = collectFiles(join(root, 'src', 'overlays'), ['.ts', '.tsx', '.css']);
    for (const file of overlayFiles) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toMatch(/backdrop-filter|backdropBlur/i);
    }
  });
});
