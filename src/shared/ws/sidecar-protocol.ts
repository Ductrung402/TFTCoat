import { z } from 'zod';
import { LiveMatchStateSchema } from '../../core-domain/schemas/live-match-state';
import { RoiProfileSchema } from '../../core-domain/schemas/roi-profile';
import { VisionConfigSchema } from '../../core-domain/schemas/app-config';

export const SidecarWsMessageTypeSchema = z.enum([
  'hello',
  'state_full',
  'state_patch',
  'capture_prepare',
  'capture_done',
  'health_stats',
  'config_update',
  'roi_calibrate',
  'trigger_scan',
  'manual_owned_override',
  'shutdown',
  'error',
]);
export type SidecarWsMessageType = z.infer<typeof SidecarWsMessageTypeSchema>;

export const CaptureZoneSchema = z.enum(['augment_cards', 'shop', 'armory', 'board', 'item_bench', 'hud']);
export type CaptureZone = z.infer<typeof CaptureZoneSchema>;

export const SidecarHelloPayloadSchema = z.object({
  version: z.string(),
  pid: z.number().int(),
  priorityClass: z.string(),
  captureBackend: z.enum(['dxcam', 'wgc', 'mss', 'mock']),
  onnxAugmentReady: z.boolean(),
  onnxShopReady: z.boolean(),
  ocrLanguages: z.array(z.string()),
});
export type SidecarHelloPayload = z.infer<typeof SidecarHelloPayloadSchema>;

export const SidecarStateFullPayloadSchema = z.object({
  state: LiveMatchStateSchema,
});

export const SidecarStatePatchPayloadSchema = z.object({
  patch: LiveMatchStateSchema.partial(),
  trigger: z.string(),
});

export const SidecarCapturePreparePayloadSchema = z.object({
  zone: CaptureZoneSchema,
  requestId: z.string().min(1),
});

export const SidecarCaptureDonePayloadSchema = z.object({
  zone: CaptureZoneSchema,
  requestId: z.string().min(1),
  durationMs: z.number().nonnegative(),
});

export const SidecarHealthStatsPayloadSchema = z.object({
  captureBackend: z.enum(['dxcam', 'wgc', 'mss', 'mock']),
  avgCaptureMs: z.number().nonnegative(),
  lastScanMs: z.number().nonnegative(),
  ramMb: z.number().nonnegative(),
  onnxAugmentReady: z.boolean(),
  ocrReady: z.boolean(),
  queueDepth: z.number().int().nonnegative(),
});

export const SidecarConfigUpdatePayloadSchema = z.object({
  modelsDir: z.string(),
  vision: VisionConfigSchema,
  roiProfile: RoiProfileSchema.optional(),
  gameDetected: z.boolean().optional(),
});

export const SidecarRoiCalibratePayloadSchema = z.object({
  roiKey: z.string().optional(),
  action: z.enum(['reset', 'update']),
  roiProfile: RoiProfileSchema.optional(),
});

export const SidecarTriggerScanPayloadSchema = z.object({
  target: z.enum(['all', 'augment_cards', 'shop', 'item_bench', 'armory']).default('all'),
});

export const SidecarManualOwnedOverridePayloadSchema = z.object({
  championId: z.string().optional(),
  delta: z.number().int().optional(),
  resetAll: z.boolean().optional(),
});

export const SidecarShutdownPayloadSchema = z.object({
  reason: z.string().default('normal'),
});

export const SidecarErrorPayloadSchema = z.object({
  code: z.string(),
  message: z.string(),
  fatal: z.boolean().optional(),
});

export const SidecarWsMessageSchema = z.object({
  type: SidecarWsMessageTypeSchema,
  ts: z.number().int().nonnegative(),
  payload: z.record(z.string(), z.unknown()),
});
export type SidecarWsMessage = z.infer<typeof SidecarWsMessageSchema>;
