import { z } from 'zod';

export const NormalizedRectSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().gt(0).max(1),
  h: z.number().gt(0).max(1),
});
export type NormalizedRect = z.infer<typeof NormalizedRectSchema>;

export const AugmentCardRoiSchema = z.object({
  icon: NormalizedRectSchema,
  title: NormalizedRectSchema,
});
export type AugmentCardRoi = z.infer<typeof AugmentCardRoiSchema>;

export const RoiProfileSchema = z.object({
  version: z.number().int().default(2),
  baselineWidth: z.number().int().default(1920),
  baselineHeight: z.number().int().default(1080),
  stageText: NormalizedRectSchema,
  playerGold: NormalizedRectSchema,
  playerLevel: NormalizedRectSchema,
  playerXp: NormalizedRectSchema.optional(),
  playerStreak: NormalizedRectSchema,
  playerStreakIcon: NormalizedRectSchema.optional(),
  hpList: NormalizedRectSchema.optional(),
  shopRerollBtn: NormalizedRectSchema,
  shopSlots: z.array(NormalizedRectSchema).length(5),
  shopArtSlots: z.array(NormalizedRectSchema).length(5).optional(),
  shopCostSlots: z.array(NormalizedRectSchema).length(5).optional(),
  augmentCards: z.array(AugmentCardRoiSchema).length(3),
  itemBench: z.array(NormalizedRectSchema).length(10),
  boardScanArea: NormalizedRectSchema,
  armoryScanArea: NormalizedRectSchema,
  setMechanicCounter: NormalizedRectSchema,
});
export type RoiProfile = z.infer<typeof RoiProfileSchema>;

export const DEFAULT_ROI_PROFILE: RoiProfile = RoiProfileSchema.parse({
  version: 2,
  baselineWidth: 1920,
  baselineHeight: 1080,
  stageText: { x: 0.396354, y: 0.003704, w: 0.020833, h: 0.025926 },
  playerGold: { x: 0.530208, y: 0.818519, w: 0.022917, h: 0.025926 },
  playerLevel: { x: 0.200521, y: 0.816667, w: 0.017188, h: 0.024074 },
  playerXp: { x: 0.240625, y: 0.818519, w: 0.027083, h: 0.022222 },
  playerStreak: { x: 0.590104, y: 0.812963, w: 0.017188, h: 0.024074 },
  playerStreakIcon: { x: 0.567708, y: 0.812963, w: 0.025, h: 0.037037 },
  hpList: { x: 0.9, y: 0.160185, w: 0.090104, h: 0.62963 },
  shopRerollBtn: { x: 0.145, y: 0.908, w: 0.095, h: 0.048 },
  shopSlots: [0, 1, 2, 3, 4].map((i) => ({
    x: Number((0.286458 + i * 0.105208).toFixed(6)),
    y: 0.859259,
    w: 0.098958,
    h: 0.134259,
  })),
  shopArtSlots: [0, 1, 2, 3, 4].map((i) => ({
    x: Number((0.325 + i * 0.105208).toFixed(6)),
    y: 0.861111,
    w: 0.058854,
    h: 0.101852,
  })),
  shopCostSlots: [0, 1, 2, 3, 4].map((i) => ({
    x: Number((0.376042 + i * 0.105208).toFixed(6)),
    y: 0.968519,
    w: 0.009375,
    h: 0.022222,
  })),
  augmentCards: [0.2908, 0.5, 0.7092].map((cx) => ({
    icon: {
      x: Number((cx - 0.0425).toFixed(4)),
      y: 0.3005,
      w: 0.0849,
      h: 0.151,
    },
    title: {
      x: Number((cx - 0.095).toFixed(4)),
      y: 0.458,
      w: 0.19,
      h: 0.095,
    },
  })),
  itemBench: Array.from({ length: 10 }, (_, idx) => ({
    x: 0.00625,
    y: Number((0.243519 + idx * 0.05).toFixed(6)),
    w: 0.020833,
    h: 0.037037,
  })),
  boardScanArea: { x: 0.22, y: 0.28, w: 0.56, h: 0.48 },
  armoryScanArea: { x: 0.22, y: 0.38, w: 0.56, h: 0.2 },
  setMechanicCounter: { x: 0.04, y: 0.18, w: 0.11, h: 0.05 },
});
