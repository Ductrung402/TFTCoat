import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { AppConfig } from '@core/schemas';
import type { SystemStatus } from '@shared/ipc/contract';

export function exportDiagnosticsBundle(
  userDataDir: string,
  status: SystemStatus,
  config: AppConfig,
  healthSummary: Record<string, unknown>,
): { path: string; summary: string } {
  const logsDir = join(userDataDir, 'logs');
  mkdirSync(logsDir, { recursive: true });
  const filePath = join(logsDir, `diagnostics-${Date.now()}.json`);

  const sanitizedConfig = {
    ...config,
    riotApiKey: config.riotApiKey ? '***' : '',
    aiProvider: { ...config.aiProvider, apiKey: config.aiProvider.apiKey ? '***' : '' },
  };

  const payload = {
    exportedAt: new Date().toISOString(),
    status,
    config: sanitizedConfig,
    health: healthSummary,
  };
  writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');

  return {
    path: filePath,
    summary: `Exported diagnostics (${status.bridge.captureBackend}, OCR=${status.bridge.ocrLanguages.join(',') || 'none'})`,
  };
}
