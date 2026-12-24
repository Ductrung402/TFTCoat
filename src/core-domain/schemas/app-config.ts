import { z } from 'zod';

export const DEFAULT_META_FEED_URL =
  'https://raw.githubusercontent.com/Ductrung402/TFTCoat/main/data/meta-snapshot.json';

export const DEFAULT_HOTKEYS = {
  main: 'Alt+C',
  panel: 'Alt+Q',
  tray: 'Alt+W',
  chat: 'Alt+A',
  icons: 'Alt+E',
} as const;

export const VisionConfigSchema = z.object({
  enabled: z.boolean().default(true),
  captureBackend: z.enum(['dxcam', 'wgc', 'mss']).default('dxcam'),
  clientLanguage: z.enum(['vi', 'en']).default('vi'),
  enableOcrFallback: z.boolean().default(false),
  heartbeatMs: z.number().int().min(250).max(2000).default(500),
  postClickDelayMs: z.number().int().min(50).max(300).default(100),
  augmentConfThreshold: z.number().min(0.5).max(0.99).default(0.78),
  onnxThreads: z.number().int().min(1).max(4).default(2),
});
export type VisionConfig = z.infer<typeof VisionConfigSchema>;

export const AiInferenceModeSchema = z.enum([
  'heuristic-only',
  'shadow-compare',
  'hybrid-dual-ai',
  'onnx-primary',
]);
export type AiInferenceMode = z.infer<typeof AiInferenceModeSchema>;

export const AiProviderConfigSchema = z.object({
  endpointUrl: z.string().default(''),
  model: z.string().default('gpt-4o-mini'),
  apiKey: z.string().default(''),
});
export type AiProviderConfig = z.infer<typeof AiProviderConfigSchema>;

export const AppConfigSchema = z.object({
  language: z.enum(['vi', 'en']).default('vi'),
  launchAtLogin: z.boolean().default(false),
  hideMainInGame: z.boolean().default(true),
  discordRpcEnabled: z.boolean().default(true),
  autoMatchReport: z.boolean().default(true),
  modelsDir: z.string().default('./models'),
  metaFeedUrl: z
    .string()
    .default(DEFAULT_META_FEED_URL)
    .transform((v) => (v.trim() ? v.trim() : DEFAULT_META_FEED_URL)),
  riotApiKey: z.string().default(''),
  riotRegion: z.enum(['vn2', 'na1', 'kr', 'euw1', 'sea']).default('vn2'),
  aiProvider: AiProviderConfigSchema.default({
    endpointUrl: '',
    model: 'gpt-4o-mini',
    apiKey: '',
  }),
  aiMode: AiInferenceModeSchema.default('heuristic-only'),
  vision: VisionConfigSchema.default({
    enabled: true,
    captureBackend: 'dxcam',
    clientLanguage: 'vi',
    enableOcrFallback: false,
    heartbeatMs: 500,
    postClickDelayMs: 100,
    augmentConfThreshold: 0.78,
    onnxThreads: 2,
  }),
  hotkeys: z
    .object({
      main: z.string().default(DEFAULT_HOTKEYS.main),
      panel: z.string().default(DEFAULT_HOTKEYS.panel),
      tray: z.string().default(DEFAULT_HOTKEYS.tray),
      chat: z.string().default(DEFAULT_HOTKEYS.chat),
      icons: z.string().default(DEFAULT_HOTKEYS.icons),
    })
    .default({
      main: DEFAULT_HOTKEYS.main,
      panel: DEFAULT_HOTKEYS.panel,
      tray: DEFAULT_HOTKEYS.tray,
      chat: DEFAULT_HOTKEYS.chat,
      icons: DEFAULT_HOTKEYS.icons,
    }),
  overlayStyle: z
    .object({
      bgAlpha: z.number().min(0).max(1).default(0.7),
      opacity: z.number().min(0.3).max(1).default(1.0),
      size: z.number().min(0.7).max(1.5).default(1.0),
    })
    .default({ bgAlpha: 0.7, opacity: 1.0, size: 1.0 }),
  features: z
    .object({
      pinnedPanel: z.boolean().default(true),
      shopSuggest: z.boolean().default(true),
      shopSkipTwoStar: z.boolean().default(true),
      augmentSuggest: z.boolean().default(true),
      itemTray: z.boolean().default(false),
      carouselSuggest: z.boolean().default(false),
      itemSelectSuggest: z.boolean().default(true),
      balanceBar: z.boolean().default(false),
      streakAlert: z.boolean().default(true),
      setMechanics: z.boolean().default(false),
      autoFlexMode: z.boolean().default(false),
      hotkeyReminder: z.boolean().default(true),
      aiChat: z.boolean().default(false),
      videoRecorder: z.boolean().default(false),
    })
    .default({
      pinnedPanel: true,
      shopSuggest: true,
      shopSkipTwoStar: true,
      augmentSuggest: true,
      itemTray: false,
      carouselSuggest: false,
      itemSelectSuggest: true,
      balanceBar: false,
      streakAlert: true,
      setMechanics: false,
      autoFlexMode: false,
      hotkeyReminder: true,
      aiChat: false,
      videoRecorder: false,
    }),
  recorder: z
    .object({
      autoRecord: z.boolean().default(false),
      outputDir: z.string().default(''),
      fps: z.number().int().min(8).max(60).default(24),
      maxStorageGb: z.number().min(1).max(200).default(15),
    })
    .default({
      autoRecord: false,
      outputDir: '',
      fps: 24,
      maxStorageGb: 15,
    }),
  windowPositions: z
    .record(
      z.string(),
      z.object({
        x: z.number(),
        y: z.number(),
      }),
    )
    .default({}),
});
export type AppConfig = z.infer<typeof AppConfigSchema>;
