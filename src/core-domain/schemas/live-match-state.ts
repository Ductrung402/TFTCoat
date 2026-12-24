import { z } from 'zod';

export const GameModeSchema = z.enum(['standard', 'hyperroll', 'doubleup', 'pbe', 'unknown']);
export type GameMode = z.infer<typeof GameModeSchema>;

export const GamePhaseSchema = z.enum([
  'idle',
  'planning',
  'combat',
  'augment_pick',
  'carousel',
  'armory_pick',
  'ended',
]);
export type GamePhase = z.infer<typeof GamePhaseSchema>;

export const LiveUnitSchema = z.object({
  championId: z.string().min(1),
  stars: z.number().int().min(1).max(4),
  row: z.number().int().nullable().default(null),
  col: z.number().int().nullable().default(null),
  items: z.array(z.string()).default([]),
  temporaryLootItems: z.array(z.string()).default([]),
});
export type LiveUnit = z.infer<typeof LiveUnitSchema>;

export const OwnedUnitEntrySchema = z.object({
  count: z.number().int().min(0),
  stars: z.number().int().min(0).max(3),
  source: z.enum(['shop_tracker', 'manual', 'simulator']),
});
export type OwnedUnitEntry = z.infer<typeof OwnedUnitEntrySchema>;

export const LiveShopSlotSchema = z.object({
  slotIndex: z.number().int().min(0).max(4),
  championId: z.string().nullable(),
  sold: z.boolean().default(false),
  confidence: z.number().min(0).max(1).default(1),
  cost: z.number().int().min(1).max(5).nullable().optional(),
});
export type LiveShopSlot = z.infer<typeof LiveShopSlotSchema>;

export const LiveItemBenchEntrySchema = z.object({
  itemId: z.string().min(1),
  count: z.number().int().min(1),
});
export type LiveItemBenchEntry = z.infer<typeof LiveItemBenchEntrySchema>;

export const LiveOfferedAugmentSchema = z.object({
  augmentId: z.string().min(1),
  confidence: z.number().min(0).max(1).default(1),
  source: z.enum(['onnx', 'ocr', 'simulator']).default('simulator'),
});
export type LiveOfferedAugment = z.infer<typeof LiveOfferedAugmentSchema>;

export const VisionMetaSchema = z.object({
  connected: z.boolean(),
  captureBackend: z.enum(['dxcam', 'wgc', 'mss', 'mock', 'simulator']),
  lastScanMs: z.number().nonnegative(),
  lastTrigger: z.string(),
  gameForeground: z.boolean().optional(),
  anchorState: z.enum(['lobby', 'loading', 'in_match', 'ended']).optional(),
  ocrEnabled: z.boolean().optional(),
  gutterGatePassed: z.boolean().optional(),
});
export type VisionMeta = z.infer<typeof VisionMetaSchema>;

export const LiveMatchStateSchema = z.object({
  inMatch: z.boolean(),
  matchId: z.string().optional(),
  gameMode: GameModeSchema.default('standard'),
  phase: GamePhaseSchema,
  stage: z.string().regex(/^\d+-\d+$/),
  player: z.object({
    level: z.number().int().min(1).max(10),
    gold: z.number().int().min(0),
    hp: z.number().int().min(0).max(100),
    xp: z
      .object({
        current: z.number().int().min(0),
        max: z.number().int().min(1),
      })
      .nullable()
      .optional(),
    winStreak: z.number().int().min(0).default(0),
    lossStreak: z.number().int().min(0).default(0),
    finalRank: z.number().int().min(1).max(8).nullable().optional(),
    othersAlive: z.number().int().min(0).max(7).nullable().optional(),
  }),
  board: z.array(LiveUnitSchema),
  bench: z.array(LiveUnitSchema),
  ownedUnits: z.record(z.string(), OwnedUnitEntrySchema).default({}),
  shop: z.array(LiveShopSlotSchema).max(5),
  itemBench: z.array(LiveItemBenchEntrySchema),
  augments: z.object({
    picked: z.array(z.string()),
    offered: z.array(LiveOfferedAugmentSchema).max(3),
  }),
  armoryChoices: z.array(z.string()).max(8).default([]),
  carouselOffers: z
    .array(
      z.object({
        itemId: z.string().nullable(),
        championId: z.string().nullable(),
      }),
    )
    .default([]),
  setMechanicCounters: z.record(z.string(), z.number()).default({}),
  unlockedChampionIds: z.array(z.string()).default([]),
  recentOutcomes: z.array(z.enum(['win', 'loss'])).default([]),
  boardConfidence: z.number().min(0).max(1).optional(),
  needsSync: z.boolean().optional(),
  visionMeta: VisionMetaSchema.optional(),
  updatedAt: z.number().optional(),
});
export type LiveMatchState = z.infer<typeof LiveMatchStateSchema>;
