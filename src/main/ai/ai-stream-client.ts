import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { AppConfig, CompTemplate, LiveMatchState } from '@core/schemas';
import type { StrategyOutput } from '@strategy/strategy-facade';
import type { AiChatMessage } from '@shared/ipc/contract';

export function parseSseBlock(block: string): { event: string; data: string } | null {
  let event = 'message';
  const dataLines: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
  }
  if (dataLines.length === 0) return null;
  return { event, data: dataLines.join('\n') };
}

export function extractTextDeltaFromSseData(raw: string): { delta: string; done: boolean } {
  if (raw === '[DONE]') return { delta: '', done: true };
  try {
    const json = JSON.parse(raw) as {
      choices?: Array<{ delta?: { content?: string }; text?: string }>;
      delta?: string;
      text?: string;
    };
    const delta =
      json.choices?.[0]?.delta?.content ??
      json.choices?.[0]?.text ??
      json.delta ??
      json.text ??
      '';
    return { delta, done: false };
  } catch {
    return { delta: raw, done: false };
  }
}

export class AiChatStore {
  private readonly filePath: string;
  private messages: AiChatMessage[] = [];

  constructor(userDataDir: string) {
    this.filePath = join(userDataDir, 'ai-chat.json');
    if (existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as AiChatMessage[];
        if (Array.isArray(parsed)) this.messages = parsed;
      } catch {
        this.messages = [];
      }
    }
  }

  list(): AiChatMessage[] {
    return [...this.messages];
  }

  append(msg: AiChatMessage): void {
    this.messages.push(msg);
    if (this.messages.length > 100) this.messages = this.messages.slice(-100);
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(this.messages, null, 2), 'utf8');
  }

  clear(): void {
    this.messages = [];
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, '[]', 'utf8');
  }
}

export interface IAiProvider {
  streamAsk(
    ctx: {
      prompt: string;
      config: AppConfig;
      liveState: LiveMatchState | null;
      pinnedComp: CompTemplate | null;
      strategy: StrategyOutput | null;
      catalog: StaticCatalog;
    },
    onDelta: (chunk: string, done: boolean) => void,
    fetchFn?: typeof fetch,
  ): Promise<string>;
}

export class AiStreamClient implements IAiProvider {
  async streamAsk(
    ctx: {
      prompt: string;
      config: AppConfig;
      liveState: LiveMatchState | null;
      pinnedComp: CompTemplate | null;
      strategy: StrategyOutput | null;
      catalog: StaticCatalog;
    },
    onDelta: (chunk: string, done: boolean) => void,
    fetchFn = globalThis.fetch,
  ): Promise<string> {
    const endpoint = ctx.config.aiProvider.endpointUrl.trim();
    const apiKey = ctx.config.aiProvider.apiKey.trim();
    if (!endpoint) {
      const reply = this.buildOfflineReply(ctx.prompt, ctx.liveState, ctx.pinnedComp, ctx.strategy);
      const chunks = reply.match(/.{1,32}/g) ?? [reply];
      for (const c of chunks) onDelta(c, false);
      onDelta('', true);
      return reply;
    }

    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: ctx.config.aiProvider.model || 'gpt-4o-mini',
        stream: true,
        messages: [
          {
            role: 'system',
            content: 'Bạn là huấn luyện viên Đấu Trường Chân Lý (TFT). Trả lời ngắn gọn, thực chiến.',
          },
          {
            role: 'user',
            content: `Ngữ cảnh: Stage=${ctx.liveState?.stage ?? 'lobby'}, Lv=${ctx.liveState?.player.level ?? 1}, Gold=${ctx.liveState?.player.gold ?? 0}, Comp=${ctx.pinnedComp?.name ?? 'Chưa chọn'}. Câu hỏi: ${ctx.prompt}`,
          },
        ],
      }),
    });

    if (!res.ok || !res.body) {
      throw new Error(`AI endpoint HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const parsed = parseSseBlock(block);
        if (!parsed) continue;
        const { delta, done: sseDone } = extractTextDeltaFromSseData(parsed.data);
        if (delta) {
          full += delta;
          onDelta(delta, false);
        }
        if (sseDone) {
          onDelta('', true);
          return full;
        }
      }
    }

    onDelta('', true);
    return full;
  }

  private buildOfflineReply(
    prompt: string,
    state: LiveMatchState | null,
    comp: CompTemplate | null,
    strategy: StrategyOutput | null,
  ): string {
    const parts: string[] = [];
    if (comp) {
      parts.push(`Đội hình mục tiêu: ${comp.name} (${comp.playstyle}).`);
    }
    if (strategy?.craft.craftableNow[0]) {
      parts.push(`Đồ ưu tiên ghép ngay: ${strategy.craft.craftableNow[0].itemName}.`);
    }
    if (strategy?.balance.ready) {
      parts.push(`Cân bằng đội hình: ${strategy.balance.message} (Thủ ${Math.round(strategy.balance.tankShare * 100)}%).`);
    }
    if (strategy?.flex.shouldPivot && strategy.flex.recommendedComp) {
      parts.push(`Cơ hội Flex: chuyển sang ${strategy.flex.recommendedComp.compName}.`);
    }
    if (parts.length === 0) {
      parts.push(
        `Stage ${state?.stage ?? 'hiện tại'}: giữ mốc lợi tức 50 vàng và theo khung ${comp?.name ?? 'đội hình đã ghim'}. (Gợi ý offline cho: "${prompt.slice(0, 60)}")`,
      );
    }
    return parts.join(' ');
  }
}
