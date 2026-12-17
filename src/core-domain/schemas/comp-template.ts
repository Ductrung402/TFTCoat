import { z } from 'zod';
import { TierRankSchema } from './champion';

export const CompUnitSlotSchema = z.object({
  championId: z.string().min(1),
  row: z.number().int().min(0).max(3),
  col: z.number().int().min(0).max(6),
  role: z.enum(['carry', 'tank', 'support', 'flex']).default('flex'),
  targetStars: z.number().int().min(1).max(3).default(2),
  items: z.array(z.string()).max(3).default([]),
  altItems: z.array(z.string()).default([]),
});
export type CompUnitSlot = z.infer<typeof CompUnitSlotSchema>;

export const BoardPlanSchema = z.object({
  targetLevel: z.number().int().min(3).max(10),
  units: z.array(CompUnitSlotSchema),
});
export type BoardPlan = z.infer<typeof BoardPlanSchema>;

export const CompTemplateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  isCustom: z.boolean().default(false),
  tier: TierRankSchema,
  playstyle: z.enum(['fast-8', 'fast-9', 'reroll-1', 'reroll-2', 'reroll-3', 'standard', 'flex']),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
  stats: z
    .object({
      avgPlacement: z.number(),
      top4Rate: z.number(),
      winRate: z.number(),
      pickRate: z.number(),
    })
    .optional(),
  stages: z.object({
    early: BoardPlanSchema.optional(),
    mid: BoardPlanSchema.optional(),
    final: BoardPlanSchema,
  }),
  coreItems: z.array(z.string()).default([]),
  recommendedAugments: z.array(z.string()).default([]),
  neededEmblems: z.array(z.string()).default([]),
  positioningNotes: z.string().default(''),
  levelingGuide: z.string().default(''),
});
export type CompTemplate = z.infer<typeof CompTemplateSchema>;

export const EarlyFormationSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  targetStage: z.string().default('2-1..3-2'),
  holderChampionId: z.string(),
  targetCarryIds: z.array(z.string()),
  units: z.array(CompUnitSlotSchema),
  notes: z.string().default(''),
});
export type EarlyFormation = z.infer<typeof EarlyFormationSchema>;
