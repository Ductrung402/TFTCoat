import { z } from 'zod';
import { NormalizedRectSchema } from '../../core-domain/schemas/roi-profile';

export const HotkeyIdSchema = z.enum(['main', 'panel', 'tray', 'chat', 'icons']);
export type HotkeyId = z.infer<typeof HotkeyIdSchema>;

export const OverlayWindowIdSchema = z.enum([
  'static-overlay',
  'pinned-panel',
  'shop',
  'augment',
  'item-tray',
  'carousel',
  'armory',
  'balance',
  'streak-alert',
  'set-mechanics',
  'smeech-flex-panel',
  'ai-chat',
  'hotkey-reminder',
  'flex-banner',
]);
export type OverlayWindowId = z.infer<typeof OverlayWindowIdSchema>;

export const OverlayStyleSchema = z.object({
  bgAlpha: z.number().min(0).max(1),
  opacity: z.number().min(0.3).max(1),
  size: z.number().min(0.7).max(1.5),
});
export type OverlayStyle = z.infer<typeof OverlayStyleSchema>;

export const HotkeyEntrySchema = z.object({
  id: HotkeyIdSchema,
  key: z.string(),
  defaultKey: z.string(),
  active: z.boolean(),
  registered: z.boolean(),
});
export type HotkeyEntry = z.infer<typeof HotkeyEntrySchema>;

export const SimulatorActionSchema = z.object({
  action: z.enum(['start', 'pause', 'stop', 'step', 'seek', 'setSpeed', 'reset']),
  speed: z.number().min(0.25).max(10).optional(),
  phase: z.enum(['idle', 'planning', 'combat', 'augment_pick', 'carousel', 'armory_pick', 'ended']).optional(),
  stepIndex: z.number().int().min(0).optional(),
});
export type SimulatorAction = z.infer<typeof SimulatorActionSchema>;

export const SimulatorStatusSchema = z.object({
  running: z.boolean(),
  paused: z.boolean(),
  speed: z.number(),
  stepIndex: z.number().int(),
  totalSteps: z.number().int(),
  currentStage: z.string(),
  currentPhase: z.string(),
});
export type SimulatorStatus = z.infer<typeof SimulatorStatusSchema>;

export const BridgeStatusSchema = z.object({
  activeSource: z.enum(['sidecar', 'simulator', 'none']),
  sidecarConnected: z.boolean(),
  captureBackend: z.enum(['dxcam', 'wgc', 'mss', 'mock', 'simulator', 'none']),
  gameDetected: z.boolean(),
  inMatch: z.boolean(),
  onnxAugmentReady: z.boolean(),
  onnxShopReady: z.boolean(),
  ocrReady: z.boolean(),
  ocrLanguages: z.array(z.string()),
  avgCaptureMs: z.number(),
  lastScanMs: z.number(),
  sidecarPid: z.number().int().nullable(),
});
export type BridgeStatus = z.infer<typeof BridgeStatusSchema>;

export const GameConfigStatusSchema = z.object({
  found: z.boolean(),
  path: z.string(),
  kind: z.enum(['tft', 'league', '']),
  mode: z.number().nullable(),
  label: z.string(),
  running: z.boolean(),
  processName: z.string(),
});
export type GameConfigStatus = z.infer<typeof GameConfigStatusSchema>;

export const SystemStatusSchema = z.object({
  appVersion: z.string(),
  isElevated: z.boolean(),
  vcRedistOk: z.boolean(),
  vcRedistMessage: z.string(),
  ungracefulLastExit: z.string(),
  gameConfig: GameConfigStatusSchema,
  bridge: BridgeStatusSchema,
});
export type SystemStatus = z.infer<typeof SystemStatusSchema>;

export const AiChatMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  createdAt: z.number(),
  contextStage: z.string().optional(),
});
export type AiChatMessage = z.infer<typeof AiChatMessageSchema>;

export const RecorderStatusSchema = z.object({
  recording: z.boolean(),
  activeMatchId: z.string().nullable(),
  outputDir: z.string(),
  fps: z.number().int(),
  recordings: z.array(
    z.object({
      matchId: z.string(),
      filePath: z.string(),
      protocolUrl: z.string(),
      startedAt: z.number(),
      durationSec: z.number(),
      sizeBytes: z.number(),
    }),
  ),
});
export type RecorderStatus = z.infer<typeof RecorderStatusSchema>;

export const MatchHistoryEntrySchema = z.object({
  matchId: z.string(),
  startedAt: z.number(),
  endedAt: z.number().nullable(),
  placement: z.number().int().min(1).max(8).nullable(),
  finalLevel: z.number().int(),
  finalStage: z.string(),
  wins: z.number().int(),
  losses: z.number().int(),
  compId: z.string().nullable(),
  compName: z.string().nullable(),
  carryName: z.string().nullable(),
  overallScore: z.number().nullable(),
  overallGrade: z.string().nullable(),
  augments: z.array(z.string()),
  videoProtocolUrl: z.string().nullable(),
  finalBoard: z.array(
    z.object({
      championId: z.string(),
      stars: z.number().int(),
      items: z.array(z.string()),
    }),
  ),
});
export type MatchHistoryEntry = z.infer<typeof MatchHistoryEntrySchema>;

export const MatchInsightsSchema = z.object({
  sampleSize: z.number().int(),
  matchCount: z.number().int(),
  avgPlacement: z.number(),
  top4Rate: z.number(),
  winRate: z.number(),
  topComps: z.array(
    z.object({
      compName: z.string(),
      games: z.number().int(),
      avgPlacement: z.number(),
      top4Rate: z.number(),
    }),
  ),
  topCarries: z.array(
    z.object({
      championId: z.string(),
      games: z.number().int(),
      avgPlacement: z.number(),
    }),
  ),
});
export type MatchInsights = z.infer<typeof MatchInsightsSchema>;

export const IPC_CHANNELS = {
  CONFIG_GET: 'tftcoat:config:get',
  CONFIG_UPDATE: 'tftcoat:config:update',
  HOTKEYS_LIST: 'tftcoat:hotkeys:list',
  HOTKEYS_SET: 'tftcoat:hotkeys:set',
  HOTKEYS_RESET: 'tftcoat:hotkeys:reset',
  OVERLAY_STYLE_SET: 'tftcoat:overlay-style:set',
  SYSTEM_STATUS: 'tftcoat:system:status',
  SYSTEM_SET_BORDERLESS: 'tftcoat:system:set-borderless',
  SYSTEM_SET_LOGIN_ITEM: 'tftcoat:system:set-login-item',
  SYSTEM_SET_DISCORD_RPC: 'tftcoat:system:set-discord-rpc',
  SYSTEM_EXPORT_DIAGNOSTICS: 'tftcoat:system:export-diagnostics',
  SYSTEM_CHECK_UPDATE: 'tftcoat:system:check-update',

  CATALOG_GET: 'tftcoat:catalog:get',
  META_SYNC: 'tftcoat:meta:sync',
  COMPS_LIST: 'tftcoat:comps:list',
  COMPS_SAVE_CUSTOM: 'tftcoat:comps:save-custom',
  COMPS_DELETE_CUSTOM: 'tftcoat:comps:delete-custom',
  COMPS_IMPORT_CODE: 'tftcoat:comps:import-code',
  COMPS_DECODE_CODE: 'tftcoat:comps:decode-code',
  COMPS_EXPORT_CODE: 'tftcoat:comps:export-code',
  COMPS_PIN_CUSTOM_BOARD: 'tftcoat:comps:pin-custom-board',
  FLEX_EVALUATE: 'tftcoat:flex:evaluate',
  SMEECH_SOLVE: 'tftcoat:smeech:solve',
  TRAIT_FLEX_SOLVE: 'tftcoat:trait-flex:solve',
  TACTICAL_STATE_SET: 'tftcoat:tactical:set',

  BRIDGE_STATUS: 'tftcoat:bridge:status',
  LIVE_GET: 'tftcoat:live:get',
  SIM_CONTROL: 'tftcoat:sim:control',
  SIDECAR_TRIGGER_SCAN: 'tftcoat:sidecar:trigger-scan',
  SIDECAR_OWNED_OVERRIDE: 'tftcoat:sidecar:owned-override',
  ROI_CALIBRATE: 'tftcoat:roi:calibrate',
  CLIPBOARD_READ: 'tftcoat:clipboard:read',
  CLIPBOARD_WRITE: 'tftcoat:clipboard:write',

  OVERLAY_PIN_COMP: 'tftcoat:overlay:pin-comp',
  OVERLAY_QUICK_EDIT: 'tftcoat:overlay:quick-edit',
  OVERLAY_TOGGLE_WINDOW: 'tftcoat:overlay:toggle-window',
  OVERLAY_SET_POSITION: 'tftcoat:overlay:set-position',
  OVERLAY_FLEX_ACCEPT: 'tftcoat:overlay:flex-accept',
  AI_CHAT_ASK: 'tftcoat:ai-chat:ask',
  AI_CHAT_HISTORY: 'tftcoat:ai-chat:history',
  AI_CHAT_CLEAR: 'tftcoat:ai-chat:clear',

  HISTORY_LIST: 'tftcoat:history:list',
  HISTORY_INSIGHTS: 'tftcoat:history:insights',
  HISTORY_REPORT: 'tftcoat:history:report',
  RECORDER_STATUS: 'tftcoat:recorder:status',
  RECORDER_START: 'tftcoat:recorder:start',
  RECORDER_STOP: 'tftcoat:recorder:stop',
  RECORDER_DELETE: 'tftcoat:recorder:delete',
  REVIEW_ASK: 'tftcoat:review:ask',
} as const;

export const IPC_EVENTS = {
  LIVE_SNAPSHOT: 'tftcoat:event:live-snapshot',
  CONFIG_CHANGED: 'tftcoat:event:config-changed',
  OVERLAY_STYLE: 'tftcoat:event:overlay-style',
  HOTKEY_NOTICE: 'tftcoat:event:hotkey-notice',
  AI_CHAT_DELTA: 'tftcoat:event:ai-chat-delta',
  AI_REVIEW_DELTA: 'tftcoat:event:ai-review-delta',
  HISTORY_UPDATED: 'tftcoat:event:history-updated',
  BRIDGE_STATUS: 'tftcoat:event:bridge-status',
} as const;

export const IpcSchemas = {
  HotkeysSetReq: z.object({ id: HotkeyIdSchema, key: z.string().max(40) }),
  OverlayStylePatchReq: OverlayStyleSchema.partial(),
  BooleanToggleReq: z.object({ enabled: z.boolean() }),
  MetaSyncReq: z.object({ force: z.boolean().optional() }),
  IdReq: z.object({ id: z.string().min(1) }),
  ImportCodeReq: z.object({ code: z.string().min(1).max(400) }),
  ExportCodeReq: z.object({ compId: z.string().min(1) }),
  FlexEvaluateReq: z.object({
    items: z.array(z.string()),
    championIds: z.array(z.string()),
    emblems: z.array(z.string()).optional(),
    augmentIds: z.array(z.string()),
    gold: z.number().min(0).optional(),
    stage: z.string().optional(),
  }),
  SmeechSolveReq: z.object({
    boardUnits: z.array(z.string()).optional(),
    lockedUnits: z.array(z.string()).optional(),
    emblems: z.array(z.string()).optional(),
    ownedUnits: z.array(z.string()).optional(),
    unlockedChampionIds: z.array(z.string()).optional(),
    collabRoster: z.array(z.string()).optional(),
    maxSlots: z.number().int().min(1).max(10).optional(),
    targetTraits: z.number().int().min(1).max(12).optional(),
    mode: z.enum(['optimal_swap', 'cheapest', 'min_swaps', 'combat_viable']).optional(),
  }),
  TraitFlexSolveReq: z.object({
    targetLevel: z.union([z.literal(7), z.literal(8), z.literal(9), z.literal(10)]),
    targetTraits: z.number().int().min(0).max(13).optional(),
    coreUnits: z.array(z.string()),
    lockedUnits: z.array(z.string()).optional(),
    currentBoard: z.array(z.string()).optional(),
    benchUnits: z.array(z.string()).optional(),
    emblems: z.array(z.string()).optional(),
    items: z.array(z.string()).optional(),
    collabRoster: z.array(z.string()).optional(),
    unlockedChampionIds: z.array(z.string()).optional(),
    requireCollabCount: z.union([z.literal(0), z.literal(3), z.literal(5)]).optional(),
    currentLevel: z.number().int().min(1).max(10).optional(),
    maxSwaps: z.number().int().min(0).max(3).optional(),
  }),
  TacticalStateSetReq: z.object({
    smeechMode: z.enum(['optimal_swap', 'cheapest', 'min_swaps', 'combat_viable']).optional(),
    smeechTargetActive: z.boolean().optional(),
    collabRoster: z.array(z.string()).optional(),
    collabTargetLevel: z.union([z.literal(7), z.literal(8), z.literal(9)]).optional(),
  }),
  PinCustomBoardReq: z.object({
    name: z.string().min(1).max(80),
    championIds: z.array(z.string().min(1)).min(1).max(10),
    targetLevel: z.number().int().min(4).max(10).optional(),
    notes: z.string().max(400).optional(),
  }),
  TriggerScanReq: z.object({
    target: z.enum(['all', 'augment_cards', 'shop', 'item_bench', 'armory']).default('all'),
  }),
  OwnedOverrideReq: z.object({
    championId: z.string().optional(),
    delta: z.number().int().optional(),
    resetAll: z.boolean().optional(),
  }),
  RoiCalibrateReq: z.object({
    roiKey: z.enum(['stageText', 'playerGold', 'playerLevel', 'playerStreak', 'shopRerollBtn', 'boardScanArea', 'armoryScanArea', 'setMechanicCounter']).optional(),
    action: z.enum(['reset', 'update']),
    rect: NormalizedRectSchema.optional(),
  }),
  PinCompReq: z.object({
    compId: z.string().nullable(),
    source: z.enum(['main', 'panel', 'flex', 'system']).optional(),
  }),
  ToggleOverlayReq: z.object({
    windowId: OverlayWindowIdSchema,
    visible: z.boolean().optional(),
  }),
  SetPositionReq: z.object({
    key: z.string().min(1),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
  }),
  AiChatAskReq: z.object({
    prompt: z.string().min(1).max(1000),
  }),
  ClipboardWriteReq: z.object({
    text: z.string().max(2000),
  }),
  HistoryListReq: z.object({
    limit: z.number().int().min(1).max(200).optional(),
  }),
  HistoryInsightsReq: z.object({
    size: z.union([z.literal(20), z.literal(50), z.literal(100)]),
  }),
  MatchIdReq: z.object({
    matchId: z.string().min(1),
  }),
  ReviewAskReq: z.object({
    matchId: z.string().min(1),
    question: z.string().max(600).optional(),
  }),
};
