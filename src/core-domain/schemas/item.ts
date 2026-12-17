import { z } from 'zod';
import { LocalizedTextSchema, TierRankSchema } from './champion';

export const ItemCategorySchema = z.enum([
  'component',
  'completed',
  'emblem',
  'radiant',
  'artifact',
  'consumable',
  'support',
]);
export type ItemCategory = z.infer<typeof ItemCategorySchema>;

export const ItemRoleAffinitySchema = z.enum(['ad', 'ap', 'as', 'tank', 'utility']);
export type ItemRoleAffinity = z.infer<typeof ItemRoleAffinitySchema>;

export const ItemSchema = z.object({
  id: z.string().min(1),
  aliases: z.array(z.string()).default([]),
  name: LocalizedTextSchema,
  category: ItemCategorySchema,
  composition: z.array(z.string()).min(2).max(2).optional(),
  isUnique: z.boolean().default(false),
  traitGranted: z.string().nullable().default(null),
  iconUrl: z.string().nullable().default(null),
  stats: z
    .object({
      ad: z.number().optional(),
      ap: z.number().optional(),
      as: z.number().optional(),
      hp: z.number().optional(),
      armor: z.number().optional(),
      mr: z.number().optional(),
      mana: z.number().optional(),
      manaRegen: z.number().optional(),
      crit: z.number().optional(),
    })
    .default({}),
  roleAffinity: z.array(ItemRoleAffinitySchema).default([]),
  tier: TierRankSchema.default('B'),
});
export type Item = z.infer<typeof ItemSchema>;
