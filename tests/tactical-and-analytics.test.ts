import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { AppConfigSchema, SAMPLE_MATCH_TIMELINE_FRAMES, StaticCatalog } from '@core/index';
import { ReplaySimulatorProvider } from '@bridge/index';
import { evaluateAllStrategies } from '@strategy/index';
import { AiChatStore, AiStreamClient, extractTextDeltaFromSseData, parseSseBlock } from '../src/main/ai/ai-stream-client';
import {
  evaluateMatchReport,
  gradeFromScore,
  HealthLogger,
  MatchHistoryStore,
  MatchReviewClient,
  Mp4VideoRecorder,
  serveVideoRangeRequest,
  TimelineRecorder,
} from '@analytics/index';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tftcoat-m7-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('Module M7 tactical-overlays & match-analytics', () => {
  it('parses SSE streams, streams AI chat replies, and works offline', async () => {
    const dir = makeTempDir();
    const chatStore = new AiChatStore(dir);
    chatStore.append({ id: '1', role: 'user', content: 'Nên ghép đồ gì?', createdAt: 1000 });
    expect(new AiChatStore(dir).list().length).toBe(1);

    const parsed = parseSseBlock('event: message\ndata: {"choices":[{"delta":{"content":"Ghép Bùa Xanh"}}]}');
    expect(extractTextDeltaFromSseData(parsed!.data).delta).toBe('Ghép Bùa Xanh');

    const catalog = new StaticCatalog();
    const cfg = AppConfigSchema.parse({});
    const sim = new ReplaySimulatorProvider();
    sim.start();
    sim.pause();
    const state = sim.getState()!;
    const strategy = evaluateAllStrategies(state, catalog.comps[0], catalog, cfg);

    const client = new AiStreamClient();
    const chunks: string[] = [];
    const reply = await client.streamAsk(
      { prompt: 'Nên ghép đồ gì?', config: cfg, liveState: state, pinnedComp: catalog.comps[0], strategy, catalog },
      (delta) => {
        if (delta) chunks.push(delta);
      },
    );
    expect(reply).toContain('Đội hình mục tiêu');
    expect(chunks.join('')).toBe(reply);
    sim.stop();
  });

  it('keeps match-report-engine 100% pure TS and grades S-D across 5 axes', () => {
    const code = readFileSync(join(process.cwd(), 'src', 'match-analytics', 'match-report-engine.ts'), 'utf8');
    expect(code).not.toMatch(/from\s+['"](?:electron|react|react-dom)['"]/);
    expect(gradeFromScore(92)).toBe('S');
    expect(gradeFromScore(55)).toBe('D');

    const catalog = new StaticCatalog();
    const comp = catalog.getComp('Comp_Starlight_Ahri')!;
    const report = evaluateMatchReport({
      events: [
        { ts: 1, videoSec: 0, stage: '2-1', type: 'level', payload: { level: 4 } },
        { ts: 2, videoSec: 1, stage: '3-2', type: 'gold_snapshot', payload: { gold: 50 } },
        { ts: 3, videoSec: 2, stage: '4-2', type: 'level', payload: { level: 8 } },
        { ts: 4, videoSec: 3, stage: '5-5', type: 'gold_snapshot', payload: { gold: 8 } },
      ],
      finalLevel: 8,
      finalStage: '5-5',
      augments: ['TFT_Augment_StarlightCrown', 'TFT_Augment_JeweledLotus'],
      finalBoard: comp.stages.final.units.map((u) => ({ championId: u.championId, stars: 2, items: u.items })),
      targetComp: comp,
      catalog,
    });
    expect(['S', 'A']).toContain(report.overallGrade);
    expect(report.dimensions.comp.verdictCode).toBe('on-plan');
  });

  it('records timelines, computes 20/50/100 MatchHistory insights, caches AI review & serves HTTP 206', async () => {
    const dir = makeTempDir();
    const catalog = new StaticCatalog();
    const comp = catalog.getComp('Comp_Starlight_Ahri')!;
    const recorder = new TimelineRecorder(dir);
    const history = new MatchHistoryStore(dir);
    const videoRec = new Mp4VideoRecorder(dir);

    videoRec.startRecording('m-100');
    recorder.startMatch('m-100', 1000);
    for (const frame of SAMPLE_MATCH_TIMELINE_FRAMES.slice(0, -1)) {
      recorder.recordState(frame.state, 1000, 1000 + frame.delayMs);
    }
    const vid = videoRec.stopRecording().recordings[0].filePath;
    const finalFrame = SAMPLE_MATCH_TIMELINE_FRAMES[SAMPLE_MATCH_TIMELINE_FRAMES.length - 1].state;
    const record = recorder.finalizeMatch(finalFrame, comp, catalog, vid, 'timeline', 20_000);

    expect(record.summary.dataSource).toBe('timeline');
    expect(recorder.loadTimeline('m-100')?.matchId).toBe('m-100');

    history.recordCompletedMatch(record);
    const insights = history.insights(20);
    expect(insights.matchCount).toBe(1);
    expect(insights.avgPlacement).toBe(2);
    expect(history.list()[0].videoProtocolUrl).toBe('tft-rec://video/m-100');

    // Review caching
    const revClient = new MatchReviewClient(dir);
    const cfg = AppConfigSchema.parse({});
    const review = await revClient.streamReview(record, cfg, '', () => undefined);
    expect(review).toContain('m-100');
    expect(revClient.getCachedReview('m-100')).toBe(review);

    // tft-rec:// HTTP 206 Partial Content & 416
    const mp4Path = join(dir, 'sample.mp4');
    writeFileSync(mp4Path, Buffer.from('0123456789ABCDEF0123456789', 'ascii'));
    const partial = serveVideoRangeRequest(mp4Path, 'bytes=4-11');
    expect(partial.status).toBe(206);
    expect(partial.headers['Content-Range']).toBe('bytes 4-11/26');
    expect(serveVideoRangeRequest(mp4Path, 'bytes=999-1005').status).toBe(416);

    // HealthLogger crash detection + latency percentiles
    const h1 = new HealthLogger(dir, '2.0.0');
    h1.start();
    const h2 = new HealthLogger(dir, '2.0.0');
    expect(h2.start()).toContain('tắt đột ngột');
    h2.recordLatency(20);
    h2.recordLatency(80);
    h2.recordLatency(40);
    const lat = h2.getLatencyPercentiles();
    expect(lat.max).toBe(80);
    expect(lat.p50).toBe(40);
    h2.markClean();
    expect(new HealthLogger(dir, '2.0.0').start()).toBe('');
  });
});
