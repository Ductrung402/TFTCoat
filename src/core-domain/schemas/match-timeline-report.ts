import { z } from 'zod';

export const MatchGradeSchema = z.enum(['S', 'A', 'B', 'C', 'D']);
export type MatchGrade = z.infer<typeof MatchGradeSchema>;

export const TimelineEventTypeSchema = z.enum([
  'round',
  'level',
  'gold_snapshot',
  'augment_offer',
  'augment_pick',
  'combat_result',
  'board_snapshot',
  'item_craft',
]);
export type TimelineEventType = z.infer<typeof TimelineEventTypeSchema>;

export const TimelineEventSchema = z.object({
  ts: z.number(),
  videoSec: z.number().nullable().default(null),
  stage: z.string(),
  type: TimelineEventTypeSchema,
  payload: z.record(z.string(), z.unknown()).default({}),
});
export type TimelineEvent = z.infer<typeof TimelineEventSchema>;

export const DimensionScoreSchema = z.object({
  score: z.number().min(0).max(100).nullable(),
  grade: MatchGradeSchema.nullable(),
  verdictCode: z.string(),
  details: z.record(z.string(), z.unknown()).default({}),
});
export type DimensionScore = z.infer<typeof DimensionScoreSchema>;

export const MatchReportSchema = z.object({
  overallScore: z.number().min(0).max(100).nullable(),
  overallGrade: MatchGradeSchema.nullable(),
  dimensions: z.object({
    economy: DimensionScoreSchema,
    comp: DimensionScoreSchema,
    items: DimensionScoreSchema,
    augments: DimensionScoreSchema,
    balance: DimensionScoreSchema,
  }),
});
export type MatchReport = z.infer<typeof MatchReportSchema>;

export const MatchTimelineAndReportSchema = z.object({
  matchId: z.string().min(1),
  startedAt: z.number(),
  endedAt: z.number().nullable().default(null),
  videoPath: z.string().nullable().default(null),
  targetCompId: z.string().nullable().default(null),
  targetCompName: z.string().nullable().default(null),
  events: z.array(TimelineEventSchema),
  summary: z.object({
    placement: z.number().int().min(1).max(8).nullable().default(null),
    finalLevel: z.number().int().min(1).max(10),
    finalStage: z.string(),
    wins: z.number().int().min(0),
    losses: z.number().int().min(0),
    augments: z.array(z.string()),
    finalBoard: z.array(
      z.object({
        championId: z.string(),
        stars: z.number().int().min(1).max(4),
        items: z.array(z.string()),
      }),
    ),
    dataSource: z.enum(['timeline', 'riot_match_v1']).default('timeline'),
  }),
  report: MatchReportSchema,
});
export type MatchTimelineAndReport = z.infer<typeof MatchTimelineAndReportSchema>;
