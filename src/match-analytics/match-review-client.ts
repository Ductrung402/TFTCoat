import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import type { AppConfig, MatchTimelineAndReport } from '@core/schemas';
import { extractTextDeltaFromSseData, parseSseBlock } from '../main/ai/ai-stream-client';

export class MatchReviewClient {
  private readonly cacheDir: string;

  constructor(userDataDir: string) {
    this.cacheDir = join(userDataDir, 'ai-reviews');
  }

  getCachedReview(matchId: string): string | null {
    const p = join(this.cacheDir, `${matchId}.json`);
    if (!existsSync(p)) return null;
    try {
      const parsed = JSON.parse(readFileSync(p, 'utf8')) as { review?: string };
      return parsed.review ?? null;
    } catch {
      return null;
    }
  }

  private saveCache(matchId: string, review: string): void {
    const p = join(this.cacheDir, `${matchId}.json`);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, JSON.stringify({ matchId, review, updatedAt: Date.now() }, null, 2), 'utf8');
  }

  async streamReview(
    record: MatchTimelineAndReport,
    config: AppConfig,
    question: string,
    onDelta: (chunk: string, done: boolean) => void,
    fetchFn = globalThis.fetch,
  ): Promise<string> {
    if (!question.trim()) {
      const cached = this.getCachedReview(record.matchId);
      if (cached) {
        onDelta(cached, true);
        return cached;
      }
    }

    const endpoint = config.aiProvider.endpointUrl.trim();
    if (!endpoint) {
      const review = this.buildOfflineReview(record, question);
      const chunks = review.match(/.{1,40}/g) ?? [review];
      for (const c of chunks) onDelta(c, false);
      onDelta('', true);
      if (!question.trim()) this.saveCache(record.matchId, review);
      return review;
    }

    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.aiProvider.apiKey ? { Authorization: `Bearer ${config.aiProvider.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: config.aiProvider.model || 'gpt-4o-mini',
        stream: true,
        messages: [
          { role: 'system', content: 'Phân tích hậu trận Đấu Trường Chân Lý ngắn gọn, rõ điểm mạnh và lỗi chính.' },
          { role: 'user', content: `Report: ${JSON.stringify(record.report)}. Câu hỏi: ${question || 'Tổng kết trận đấu'}` },
        ],
      }),
    });

    if (!res.ok || !res.body) {
      throw new Error(`MatchReview HTTP ${res.status}`);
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
          if (!question.trim()) this.saveCache(record.matchId, full);
          return full;
        }
      }
    }
    onDelta('', true);
    if (!question.trim()) this.saveCache(record.matchId, full);
    return full;
  }

  private buildOfflineReview(record: MatchTimelineAndReport, question: string): string {
    const d = record.report.dimensions;
    const lines = [
      `Tổng kết trận #${record.matchId}: Hạng ${record.summary.placement ?? '-'} · Điểm tổng ${record.report.overallScore} (${record.report.overallGrade}).`,
      `• Kinh tế (${d.economy.grade}): ${d.economy.score}đ (${d.economy.verdictCode}).`,
      `• Đội hình (${d.comp.grade}): ${d.comp.score}đ (${d.comp.verdictCode}).`,
      `• Trang bị (${d.items.grade}): ${d.items.score}đ (${d.items.verdictCode}).`,
      `• Cân bằng (${d.balance.grade}): ${d.balance.score}đ (${d.balance.verdictCode}).`,
    ];
    if (question.trim()) {
      lines.push(`• Gợi ý cho câu hỏi "${question.trim()}": ưu tiên giữ mốc lợi tức 50 vàng ở Stage 3 và ghép sớm đồ chuẩn cho chủ lực.`);
    }
    return lines.join('\n');
  }
}
