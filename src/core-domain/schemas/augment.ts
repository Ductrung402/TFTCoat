import { z } from 'zod';
import { LocalizedTextSchema, TierRankSchema } from './champion';

export const AugmentSchema = z.object({
  id: z.string().min(1),
  aliases: z.array(z.string()).default([]),
  name: LocalizedTextSchema,
  rarity: z.enum(['silver', 'gold', 'prismatic']),
  globalTier: TierRankSchema,
  compTiers: z.record(z.string(), TierRankSchema).default({}),
  stats: z
    .object({
      avgPlacement: z.number(),
      pickRate: z.number(),
      top4Rate: z.number(),
      winRate: z.number(),
    })
    .optional(),
});
export type Augment = z.infer<typeof AugmentSchema>;
