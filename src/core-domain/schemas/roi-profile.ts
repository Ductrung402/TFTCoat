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
  version: z.number().int().default(1),
  baselineWidth: z.number().int().default(1920),
  baselineHeight: z.number().int().default(1080),
  stageText: NormalizedRectSchema,
  playerGold: NormalizedRectSchema,
  playerLevel: NormalizedRectSchema,
  playerStreak: NormalizedRectSchema,
  shopRerollBtn: NormalizedRectSchema,
  shopSlots: z.array(NormalizedRectSchema).length(5),
  augmentCards: z.array(AugmentCardRoiSchema).length(3),
  itemBench: z.array(NormalizedRectSchema).length(10),
  boardScanArea: NormalizedRectSchema,
  armoryScanArea: NormalizedRectSchema,
  setMechanicCounter: NormalizedRectSchema,
});
export type RoiProfile = z.infer<typeof RoiProfileSchema>;

export const DEFAULT_ROI_PROFILE: RoiProfile = RoiProfileSchema.parse({
  version: 1,
  baselineWidth: 1920,
  baselineHeight: 1080,
  stageText: { x: 0.398, y: 0.006, w: 0.045, h: 0.028 },
  playerGold: { x: 0.448, y: 0.816, w: 0.036, h: 0.03 },
  playerLevel: { x: 0.138, y: 0.818, w: 0.032, h: 0.028 },
  playerStreak: { x: 0.486, y: 0.816, w: 0.028, h: 0.03 },
  shopRerollBtn: { x: 0.145, y: 0.908, w: 0.095, h: 0.048 },
  shopSlots: [0, 1, 2, 3, 4].map((i) => ({
    x: Number((0.249 + i * 0.1055).toFixed(4)),
    y: 0.858,
    w: 0.101,
    h: 0.132,
  })),
  augmentCards: [0.295, 0.5, 0.705].map((cx) => ({
    icon: {
      x: Number((cx - 0.02475).toFixed(4)),
      y: 0.291,
      w: 0.0495,
      h: 0.088,
    },
    title: {
      x: Number((cx - 0.0875).toFixed(4)),
      y: 0.455,
      w: 0.175,
      h: 0.055,
    },
  })),
  itemBench: Array.from({ length: 10 }, (_, idx) => ({
    x: idx < 5 ? 0.145 : 0.172,
    y: Number((0.585 + (idx % 5) * 0.042).toFixed(4)),
    w: 0.022,
    h: 0.038,
  })),
  boardScanArea: { x: 0.22, y: 0.28, w: 0.56, h: 0.48 },
  armoryScanArea: { x: 0.22, y: 0.38, w: 0.56, h: 0.2 },
  setMechanicCounter: { x: 0.04, y: 0.18, w: 0.11, h: 0.05 },
});
