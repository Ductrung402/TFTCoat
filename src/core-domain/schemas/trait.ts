import { z } from 'zod';
import { LocalizedTextSchema } from './champion';

export const TraitBreakpointSchema = z.object({
  min: z.number().int().min(1),
  max: z.number().int().nullable().default(null),
  style: z.enum(['bronze', 'silver', 'gold', 'chromatic', 'unique']),
  effectSummary: z.string().default(''),
});
export type TraitBreakpoint = z.infer<typeof TraitBreakpointSchema>;

export const TraitSchema = z.object({
  id: z.string().min(1),
  name: LocalizedTextSchema,
  type: z.enum(['origin', 'class', 'unique']),
  countMode: z.enum(['units', 'stars']).default('units'),
  description: LocalizedTextSchema,
  breakpoints: z.array(TraitBreakpointSchema),
  emblemItemId: z.string().nullable().default(null),
});
export type Trait = z.infer<typeof TraitSchema>;
