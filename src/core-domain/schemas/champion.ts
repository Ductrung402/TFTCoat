import { z } from 'zod';

export const LocalizedTextSchema = z.object({
  vi: z.string(),
  en: z.string(),
});
export type LocalizedText = z.infer<typeof LocalizedTextSchema>;

export const TierRankSchema = z.enum(['S', 'A', 'B', 'C']);
export type TierRank = z.infer<typeof TierRankSchema>;

export const ChampionRoleSchema = z.enum([
  'Tank',
  'Fighter',
  'Caster',
  'Marksman',
  'Assassin',
  'Specialist',
]);
export type ChampionRole = z.infer<typeof ChampionRoleSchema>;

export const ChampionSchema = z.object({
  id: z.string().min(1),
  plannerCode: z.string().regex(/^[0-9a-f]{3}$/i).optional(),
  gameKeys: z.array(z.string()).default([]),
  formGroup: z.string().optional(),
  name: LocalizedTextSchema,
  cost: z.number().int().min(1).max(7),
  traits: z.array(z.string()),
  role: ChampionRoleSchema,
  damageType: z.enum(['physical', 'magic', 'hybrid']).default('physical'),
  range: z.number().int().min(1),
  iconUrl: z.string().nullable().default(null),
  stats: z.object({
    hp: z.number(),
    armor: z.number(),
    mr: z.number(),
    ad: z.number(),
    as: z.number(),
    crit: z.number().default(0.25),
    mana: z.number(),
    initialMana: z.number().default(0),
  }),
  recommendedItems: z.array(z.string()).default([]),
  unlockRule: z
    .object({
      description: LocalizedTextSchema,
      requiredTrait: z.string().optional(),
      requiredStars: z.number().int().optional(),
      requiredLevel: z.number().int().optional(),
      tokens: z.array(z.record(z.string(), z.unknown())).default([]),
    })
    .nullable()
    .default(null),
  tier: TierRankSchema.default('B'),
});
export type Champion = z.infer<typeof ChampionSchema>;
