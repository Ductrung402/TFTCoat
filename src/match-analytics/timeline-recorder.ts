import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { CompTemplate, LiveMatchState, MatchTimelineAndReport, TimelineEvent } from '@core/schemas';
import { MatchTimelineAndReportSchema } from '@core/schemas';
import type { MatchFeatureVector } from '@strategy/ai-features';
import type { LocalGameplanOutput } from '@strategy/local-ai';
import { evaluateMatchReport } from './match-report-engine';

export interface RecordedFeatureRow {
  ts: number;
  matchId: string;
  stage: string;
  phase: string;
  boardConfidence: number;
  needsSync: boolean;
  features: MatchFeatureVector;
  localGameplan?: LocalGameplanOutput;
}

export class TimelineRecorder {
  private readonly timelinesDir: string;
  private activeMatchId: string | null = null;
  private startedAt = 0;
  private lastStage = '';
  private lastLevel = 0;
  private lastOutcomeCount = 0;
  private lastFeatureKey = '';
  private events: TimelineEvent[] = [];
  private featureRows: RecordedFeatureRow[] = [];

  constructor(userDataDir: string) {
    this.timelinesDir = join(userDataDir, 'timelines');
  }

  startMatch(matchId: string, now = Date.now()): void {
    this.activeMatchId = matchId;
    this.startedAt = now;
    this.lastStage = '';
    this.lastLevel = 0;
    this.lastOutcomeCount = 0;
    this.lastFeatureKey = '';
    this.events = [];
    this.featureRows = [];
  }

  recordFeatureSnapshot(
    state: LiveMatchState,
    features: MatchFeatureVector,
    localGameplan?: LocalGameplanOutput,
    now = Date.now(),
  ): void {
    const matchId = this.activeMatchId ?? state.matchId ?? `match-${now}`;
    if (!this.activeMatchId) this.startMatch(matchId, now);
    const dedupKey = `${state.stage}|${state.phase}|${features.gold}|${features.hp}|${features.level}|${features.pairCount}`;
    if (dedupKey === this.lastFeatureKey) return;
    this.lastFeatureKey = dedupKey;
    this.featureRows.push({
      ts: now,
      matchId,
      stage: state.stage,
      phase: state.phase,
      boardConfidence: state.boardConfidence ?? 1.0,
      needsSync: state.needsSync ?? false,
      features,
      localGameplan,
    });
  }

  exportFeaturesJsonl(matchId?: string): string {
    const lines = this.featureRows.map((row) => JSON.stringify(row)).join('\n');
    if (matchId && lines.length > 0) {
      const jsonlPath = join(this.timelinesDir, `${matchId}.features.jsonl`);
      mkdirSync(dirname(jsonlPath), { recursive: true });
      writeFileSync(jsonlPath, `${lines}\n`, 'utf8');
    }
    return lines ? `${lines}\n` : '';
  }

  recordState(state: LiveMatchState, videoStartedAt: number | null = null, now = Date.now()): void {
    if (!this.activeMatchId) {
      this.startMatch(state.matchId ?? `match-${now}`, now);
    }
    const videoSec = videoStartedAt ? Number(((now - videoStartedAt) / 1000).toFixed(1)) : null;

    if (state.stage !== this.lastStage) {
      this.lastStage = state.stage;
      this.events.push({
        ts: now,
        videoSec,
        stage: state.stage,
        type: 'round',
        payload: { phase: state.phase, hp: state.player.hp },
      });
      this.events.push({
        ts: now,
        videoSec,
        stage: state.stage,
        type: 'gold_snapshot',
        payload: { gold: state.player.gold },
      });
    }

    if (state.player.level > this.lastLevel) {
      this.lastLevel = state.player.level;
      this.events.push({
        ts: now,
        videoSec,
        stage: state.stage,
        type: 'level',
        payload: { level: state.player.level },
      });
    }

    if (state.recentOutcomes.length > this.lastOutcomeCount) {
      const latest = state.recentOutcomes[state.recentOutcomes.length - 1];
      this.lastOutcomeCount = state.recentOutcomes.length;
      this.events.push({
        ts: now,
        videoSec,
        stage: state.stage,
        type: 'combat_result',
        payload: { outcome: latest },
      });
    }
  }

  finalizeMatch(
    finalState: LiveMatchState,
    targetComp: CompTemplate | null,
    catalog: StaticCatalog,
    videoPath: string | null = null,
    dataSource: 'timeline' | 'riot_match_v1' = 'timeline',
    now = Date.now(),
  ): MatchTimelineAndReport {
    const matchId = this.activeMatchId ?? finalState.matchId ?? `match-${now}`;
    const finalBoard = finalState.board.map((u) => ({
      championId: u.championId,
      stars: u.stars,
      items: u.items,
    }));

    const wins = finalState.recentOutcomes.filter((o) => o === 'win').length;
    const losses = finalState.recentOutcomes.filter((o) => o === 'loss').length;

    const report = evaluateMatchReport({
      events: this.events,
      finalLevel: finalState.player.level,
      finalStage: finalState.stage,
      augments: finalState.augments.picked,
      finalBoard,
      targetComp,
      catalog,
    });

    const record: MatchTimelineAndReport = MatchTimelineAndReportSchema.parse({
      matchId,
      startedAt: this.startedAt || now - 60_000,
      endedAt: now,
      videoPath,
      targetCompId: targetComp?.id ?? null,
      targetCompName: targetComp?.name ?? null,
      events: this.events,
      summary: {
        placement: finalState.player.finalRank ?? (finalState.player.hp > 0 ? 2 : 5),
        finalLevel: finalState.player.level,
        finalStage: finalState.stage,
        wins,
        losses,
        augments: finalState.augments.picked,
        finalBoard,
        dataSource,
      },
      report,
    });

    const filePath = join(this.timelinesDir, `${matchId}.json`);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, JSON.stringify(record, null, 2), 'utf8');
    this.exportFeaturesJsonl(matchId);

    this.activeMatchId = null;
    this.events = [];
    this.featureRows = [];
    return record;
  }

  loadTimeline(matchId: string): MatchTimelineAndReport | null {
    const filePath = join(this.timelinesDir, `${matchId}.json`);
    if (!existsSync(filePath)) return null;
    try {
      return MatchTimelineAndReportSchema.parse(JSON.parse(readFileSync(filePath, 'utf8')));
    } catch {
      return null;
    }
  }
}
