import { z } from 'zod';
import type { MatchFeatureVector } from '../ai-features';

export const GameplanTypeSchema = z.enum([
  'TEMPO_PUSH',
  'FAST_8_ECON',
  'REROLL_CARRY',
  'STABILIZE_ROLL_DOWN',
  'LOSS_STREAK_OPEN',
  'FLEX_PIVOT',
]);
export type GameplanType = z.infer<typeof GameplanTypeSchema>;

export const LocalGameplanOutputSchema = z.object({
  gameplan: GameplanTypeSchema,
  probabilities: z.record(GameplanTypeSchema, z.number().min(0).max(1)),
  targetGoldFloor: z.number().min(0).max(50),
  riskScore: z.number().min(0).max(1),
  topPivotComps: z.array(
    z.object({
      compId: z.string(),
      score: z.number(),
    }),
  ),
  source: z.enum(['onnx-local', 'heuristic-fallback']),
  reasons: z.array(z.string()).default([]),
  shadowComparison: z
    .object({
      onnxGameplan: GameplanTypeSchema,
      heuristicGameplan: GameplanTypeSchema,
      agreed: z.boolean(),
    })
    .optional(),
});
export type LocalGameplanOutput = z.infer<typeof LocalGameplanOutputSchema>;

export interface LocalModelReadiness {
  ready: boolean;
  reason?: 'model_not_loaded' | 'disabled' | 'inference_error';
  schemaVersion: 'v1.1';
  featureCount: 24;
  modelPaths: {
    gameplan: string;
    pivot: string;
  };
}

export interface ILocalGameplanModel {
  getStatus(): LocalModelReadiness;
  predict(features: MatchFeatureVector): LocalGameplanOutput | null;
}
