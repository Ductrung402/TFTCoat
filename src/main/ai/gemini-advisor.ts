import { createHash } from 'crypto';
import { z } from 'zod';
import type { AppConfig, CompTemplate, LiveMatchState } from '@core/schemas';
import { MatchFeatureVectorSchema } from '@strategy/ai-features';
import { LocalGameplanOutputSchema } from '@strategy/local-ai';
import type { StrategyOutput } from '@strategy/strategy-facade';

export const VerifiedAiContextSchema = z.object({
  stage: z.string(),
  phase: z.string(),
  level: z.number().int(),
  gold: z.number().int(),
  hp: z.number().int(),
  streak: z.number().int(),
  pinnedCompName: z.string().nullable(),
  boardSummary: z.string(),
  features: MatchFeatureVectorSchema,
  localGameplan: LocalGameplanOutputSchema,
  prompt: z.string().min(1).max(1000),
});
export type VerifiedAiContext = z.infer<typeof VerifiedAiContextSchema>;

export interface GeminiAdvisorResult {
  text: string;
  source: 'gemini-api' | 'placeholder-gemini' | 'local-fallback';
  cached: boolean;
  fallbackReason?: 'not_configured' | 'rate_limited' | 'timeout' | 'provider_error';
}

export interface IGeminiAdvisorProvider {
  readonly name: string;
  isConfigured(config: AppConfig): boolean;
  advise(
    ctx: VerifiedAiContext,
    config: AppConfig,
    signal?: AbortSignal,
  ): Promise<{ text: string; source: 'gemini-api' | 'placeholder-gemini' }>;
}

/**
 * Placeholder Gemini Advisor Provider (leaves real HTTP/SDK network calls blank).
 * Generates structured tactical guidance directly from VerifiedAiContext so AiChatOverlay
 * and GeminiAdvisorCoordinator work cleanly offline until Gemini API is plugged in.
 */
export class PlaceholderGeminiProvider implements IGeminiAdvisorProvider {
  readonly name = 'placeholder-gemini';

  isConfigured(_config: AppConfig): boolean {
    return true;
  }

  async advise(
    ctx: VerifiedAiContext,
    config: AppConfig,
    _signal?: AbortSignal,
  ): Promise<{ text: string; source: 'gemini-api' | 'placeholder-gemini' }> {
    // TODO: Plug Gemini API client here
    const isEn = config.language === 'en';
    const topPivot = ctx.localGameplan.topPivotComps[0]?.compId ?? ctx.pinnedCompName ?? 'Flex';
    const lines: string[] = [];

    if (isEn) {
      lines.push(
        `[Local Policy: ${ctx.localGameplan.gameplan}] Floor ${ctx.localGameplan.targetGoldFloor}g · Risk ${Math.round(
          ctx.localGameplan.riskScore * 100,
        )}%`,
      );
      lines.push(
        `Stage ${ctx.stage} (${ctx.hp} HP, ${ctx.gold}g, Idle ${ctx.features.idleGold}g, ~${ctx.features.lossesRemaining.toFixed(
          1,
        )} losses left). Target: ${topPivot}.`,
      );
    } else {
      lines.push(
        `[Lối chơi: ${ctx.localGameplan.gameplan}] Sàn giữ vàng ${ctx.localGameplan.targetGoldFloor}g · Rủi ro ${Math.round(
          ctx.localGameplan.riskScore * 100,
        )}%`,
      );
      lines.push(
        `Vòng ${ctx.stage} (${ctx.hp} máu, ${ctx.gold}g, Idle Gold ${ctx.features.idleGold}g, chịu tối đa ~${ctx.features.lossesRemaining.toFixed(
          1,
        )} trận thua). Hướng bài: ${topPivot}.`,
      );
    }
    if (ctx.localGameplan.reasons.length > 0) {
      lines.push(ctx.localGameplan.reasons.slice(0, 3).join(' '));
    }
    return { text: lines.join('\n'), source: 'placeholder-gemini' };
  }
}

export function buildVerifiedAiContext(
  prompt: string,
  liveState: LiveMatchState,
  pinnedComp: CompTemplate | null,
  strategy: StrategyOutput,
): VerifiedAiContext {
  const streak =
    liveState.player.winStreak > 0
      ? liveState.player.winStreak
      : liveState.player.lossStreak > 0
        ? -liveState.player.lossStreak
        : 0;
  const boardSummary =
    liveState.board.length > 0
      ? liveState.board
          .map((u) => `${u.championId.replace(/^DA_(?:19_)?|^TFT\d*_Unit_/i, '')}(${u.stars}★)`)
          .join(', ')
      : 'Chưa có dữ liệu bàn cờ';

  return VerifiedAiContextSchema.parse({
    stage: liveState.stage,
    phase: liveState.phase,
    level: liveState.player.level,
    gold: liveState.player.gold,
    hp: liveState.player.hp,
    streak,
    pinnedCompName: pinnedComp?.name ?? null,
    boardSummary,
    features: strategy.features,
    localGameplan: strategy.localGameplan,
    prompt: prompt.trim(),
  });
}

export function buildLocalFallbackSummary(ctx: VerifiedAiContext, lang: 'vi' | 'en' = 'vi'): string {
  const { features, localGameplan } = ctx;
  const pivot = localGameplan.topPivotComps[0]?.compId ?? ctx.pinnedCompName ?? 'Flex';
  if (lang === 'en') {
    return (
      `[Offline Strategy Fallback] ${localGameplan.gameplan} (Floor ${localGameplan.targetGoldFloor}g) · ` +
      `HP ${features.hp}, Idle ${features.idleGold}g, ~${features.lossesRemaining.toFixed(1)} losses left · Pivot: ${pivot}.`
    );
  }
  return (
    `[Dự phòng Tầng 1+2] ${localGameplan.gameplan} (Giữ tối thiểu ${localGameplan.targetGoldFloor}g) · ` +
    `${features.hp} HP, Idle Gold ${features.idleGold}g, còn ~${features.lossesRemaining.toFixed(1)} trận thua · Bài ưu tiên: ${pivot}. ` +
    (localGameplan.reasons[0] ?? '')
  ).trim();
}

export function computeContextHash(ctx: VerifiedAiContext): string {
  const normalized = JSON.stringify({
    stage: ctx.stage,
    phase: ctx.phase,
    level: ctx.level,
    gold: ctx.gold,
    hp: ctx.hp,
    streak: ctx.streak,
    pinnedCompName: ctx.pinnedCompName,
    gameplan: ctx.localGameplan.gameplan,
    prompt: ctx.prompt.trim().toLowerCase(),
  });
  return createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

export interface GeminiCoordinatorOptions {
  provider?: IGeminiAdvisorProvider;
  debounceMs?: number;
  maxRequestsPerMinute?: number;
  timeoutMs?: number;
  nowFn?: () => number;
}

export class GeminiAdvisorCoordinator {
  private readonly provider: IGeminiAdvisorProvider;
  private readonly debounceMs: number;
  private readonly maxRequestsPerMinute: number;
  private readonly timeoutMs: number;
  private readonly nowFn: () => number;

  private lastHash = '';
  private lastRequestedAt = 0;
  private readonly cache = new Map<string, { text: string; source: GeminiAdvisorResult['source'] }>();
  private readonly requestTimestamps: number[] = [];

  constructor(opts: GeminiCoordinatorOptions = {}) {
    this.provider = opts.provider ?? new PlaceholderGeminiProvider();
    this.debounceMs = Math.max(0, opts.debounceMs ?? 1500);
    this.maxRequestsPerMinute = Math.max(1, opts.maxRequestsPerMinute ?? 12);
    this.timeoutMs = Math.max(200, opts.timeoutMs ?? 8000);
    this.nowFn = opts.nowFn ?? (() => Date.now());
  }

  private pruneRateWindow(now: number): void {
    const cutoff = now - 60_000;
    while (this.requestTimestamps.length > 0 && this.requestTimestamps[0] <= cutoff) {
      this.requestTimestamps.shift();
    }
  }

  async ask(
    ctx: VerifiedAiContext,
    config: AppConfig,
    onDelta?: (chunk: string, done: boolean) => void,
  ): Promise<GeminiAdvisorResult> {
    const now = this.nowFn();
    const hash = computeContextHash(ctx);

    // 1. State+Prompt hash deduplication within debounce window (or cached identical state)
    const cachedHit = this.cache.get(hash);
    if (cachedHit && (hash === this.lastHash && now - this.lastRequestedAt <= this.debounceMs || this.cache.has(hash))) {
      this.streamChunks(cachedHit.text, onDelta);
      return { text: cachedHit.text, source: cachedHit.source, cached: true };
    }

    // 2. Check provider configuration
    if (!this.provider.isConfigured(config)) {
      const fb = buildLocalFallbackSummary(ctx, config.language);
      this.streamChunks(fb, onDelta);
      return { text: fb, source: 'local-fallback', cached: false, fallbackReason: 'not_configured' };
    }

    // 3. Sliding 60s Rate-Guard (prevents 429 RESOURCE_EXHAUSTED)
    this.pruneRateWindow(now);
    if (this.requestTimestamps.length >= this.maxRequestsPerMinute) {
      const fb = buildLocalFallbackSummary(ctx, config.language);
      this.streamChunks(fb, onDelta);
      return { text: fb, source: 'local-fallback', cached: false, fallbackReason: 'rate_limited' };
    }

    this.lastHash = hash;
    this.lastRequestedAt = now;
    this.requestTimestamps.push(now);

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    try {
      const timeoutRace = new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(new Error('timeout')), { once: true });
      });
      const res = await Promise.race([
        this.provider.advise(ctx, config, controller.signal),
        timeoutRace,
      ]);
      clearTimeout(timer);
      this.cache.set(hash, { text: res.text, source: res.source });
      if (this.cache.size > 40) {
        const firstKey = this.cache.keys().next().value;
        if (firstKey) this.cache.delete(firstKey);
      }
      this.streamChunks(res.text, onDelta);
      return { text: res.text, source: res.source, cached: false };
    } catch (err) {
      clearTimeout(timer);
      const msg = err instanceof Error ? err.message : String(err);
      const is429 = /\b429\b|RESOURCE_EXHAUSTED|rate/i.test(msg);
      const fallbackReason: GeminiAdvisorResult['fallbackReason'] = timedOut
        ? 'timeout'
        : is429
          ? 'rate_limited'
          : 'provider_error';
      const fb = buildLocalFallbackSummary(ctx, config.language);
      this.streamChunks(fb, onDelta);
      return { text: fb, source: 'local-fallback', cached: false, fallbackReason };
    }
  }

  private streamChunks(text: string, onDelta?: (chunk: string, done: boolean) => void): void {
    if (!onDelta) return;
    const chunks = text.match(/.{1,48}/gs) ?? [text];
    for (const c of chunks) {
      onDelta(c, false);
    }
    onDelta('', true);
  }
}
