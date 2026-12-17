import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import type { MatchTimelineAndReport } from '@core/schemas';
import type { MatchHistoryEntry, MatchInsights } from '@shared/ipc/contract';

export class MatchHistoryStore {
  private readonly filePath: string;
  private entries: MatchHistoryEntry[] = [];

  constructor(userDataDir: string) {
    this.filePath = join(userDataDir, 'match-history.json');
    if (existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as MatchHistoryEntry[];
        if (Array.isArray(parsed)) this.entries = parsed;
      } catch {
        this.entries = [];
      }
    }
  }

  private save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(this.entries, null, 2), 'utf8');
  }

  recordCompletedMatch(record: MatchTimelineAndReport): MatchHistoryEntry {
    const carry = [...record.summary.finalBoard].sort(
      (a, b) => b.items.length - a.items.length || b.stars - a.stars,
    )[0];

    const entry: MatchHistoryEntry = {
      matchId: record.matchId,
      startedAt: record.startedAt,
      endedAt: record.endedAt,
      placement: record.summary.placement,
      finalLevel: record.summary.finalLevel,
      finalStage: record.summary.finalStage,
      wins: record.summary.wins,
      losses: record.summary.losses,
      compId: record.targetCompId,
      compName: record.targetCompName,
      carryName: carry?.championId ?? null,
      overallScore: record.report.overallScore,
      overallGrade: record.report.overallGrade,
      augments: record.summary.augments,
      videoProtocolUrl: record.videoPath ? `tft-rec://video/${record.matchId}` : null,
      finalBoard: record.summary.finalBoard,
    };

    const existingIdx = this.entries.findIndex((e) => e.matchId === entry.matchId);
    if (existingIdx >= 0) this.entries[existingIdx] = entry;
    else this.entries.unshift(entry);
    if (this.entries.length > 200) this.entries = this.entries.slice(0, 200);
    this.save();
    return entry;
  }

  list(limit = 50): MatchHistoryEntry[] {
    return this.entries.slice(0, Math.max(1, limit));
  }

  insights(sampleSize: 20 | 50 | 100): MatchInsights {
    const subset = this.entries.slice(0, sampleSize);
    const placed = subset.filter((e) => typeof e.placement === 'number');
    const count = placed.length;
    if (count === 0) {
      return {
        sampleSize,
        matchCount: 0,
        avgPlacement: 0,
        top4Rate: 0,
        winRate: 0,
        topComps: [],
        topCarries: [],
      };
    }

    const avgPlacement = Number((placed.reduce((s, e) => s + (e.placement ?? 4), 0) / count).toFixed(2));
    const top4Rate = Number((placed.filter((e) => (e.placement ?? 8) <= 4).length / count).toFixed(2));
    const winRate = Number((placed.filter((e) => e.placement === 1).length / count).toFixed(2));

    const compBuckets = new Map<string, number[]>();
    const carryBuckets = new Map<string, number[]>();
    for (const e of placed) {
      const cname = e.compName ?? 'Tự do';
      const arr = compBuckets.get(cname) ?? [];
      arr.push(e.placement ?? 4);
      compBuckets.set(cname, arr);

      if (e.carryName) {
        const carr = carryBuckets.get(e.carryName) ?? [];
        carr.push(e.placement ?? 4);
        carryBuckets.set(e.carryName, carr);
      }
    }

    const topComps = [...compBuckets.entries()]
      .map(([compName, pls]) => ({
        compName,
        games: pls.length,
        avgPlacement: Number((pls.reduce((s, n) => s + n, 0) / pls.length).toFixed(2)),
        top4Rate: Number((pls.filter((n) => n <= 4).length / pls.length).toFixed(2)),
      }))
      .sort((a, b) => b.games - a.games || a.avgPlacement - b.avgPlacement)
      .slice(0, 5);

    const topCarries = [...carryBuckets.entries()]
      .map(([championId, pls]) => ({
        championId,
        games: pls.length,
        avgPlacement: Number((pls.reduce((s, n) => s + n, 0) / pls.length).toFixed(2)),
      }))
      .sort((a, b) => b.games - a.games)
      .slice(0, 5);

    return {
      sampleSize,
      matchCount: subset.length,
      avgPlacement,
      top4Rate,
      winRate,
      topComps,
      topCarries,
    };
  }
}
