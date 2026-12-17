import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { GameConfigStatus } from '@shared/ipc/contract';
import { scanRunningGameProcesses, type ProcessScanResult } from './process-monitor';

export interface GameConfigTarget {
  file: string;
  kind: 'tft' | 'league';
}

export function locateGameConfigTargets(env = process.env): GameConfigTarget[] {
  const targets: GameConfigTarget[] = [];
  const localAppData = env.LOCALAPPDATA ?? '';
  if (localAppData) {
    const tftIni = join(localAppData, 'TFT', 'Saved', 'Config', 'WindowsClient', 'GameUserSettings.ini');
    if (existsSync(tftIni)) targets.push({ file: tftIni, kind: 'tft' });
  }

  for (const cand of [
    'C:\\Riot Games\\League of Legends\\Config\\game.cfg',
    'D:\\Riot Games\\League of Legends\\Config\\game.cfg',
    'C:\\Program Files\\Riot Games\\League of Legends\\Config\\game.cfg',
  ]) {
    if (existsSync(cand)) targets.push({ file: cand, kind: 'league' });
  }
  return targets;
}

export function parseGameConfigMode(target: GameConfigTarget): { mode: number | null; label: string } {
  if (!existsSync(target.file)) return { mode: null, label: '' };
  const text = readFileSync(target.file, 'utf8');
  if (target.kind === 'tft') {
    const m = /^\s*FullscreenMode=(\d+)/m.exec(text);
    if (!m) return { mode: null, label: 'Auto' };
    const code = Number(m[1]);
    return { mode: code === 1 ? 2 : code, label: code === 0 ? 'Fullscreen' : code === 1 ? 'Borderless' : 'Windowed' };
  }
  const m = /^\s*WindowMode=(\d+)/m.exec(text);
  if (!m) return { mode: null, label: 'Auto' };
  const code = Number(m[1]);
  return { mode: code, label: code === 0 ? 'Fullscreen' : code === 2 ? 'Borderless' : 'Windowed' };
}

export async function getGameConfigStatus(overrideTarget?: GameConfigTarget | null): Promise<GameConfigStatus> {
  const scan = await scanRunningGameProcesses();
  const target = overrideTarget === undefined ? locateGameConfigTargets()[0] ?? null : overrideTarget;
  if (!target || !existsSync(target.file)) {
    return {
      found: false,
      path: '',
      kind: '',
      mode: null,
      label: '',
      running: scan.running,
      processName: scan.processName,
    };
  }
  const parsed = parseGameConfigMode(target);
  return {
    found: true,
    path: target.file,
    kind: target.kind,
    mode: parsed.mode,
    label: parsed.label,
    running: scan.running,
    processName: scan.processName,
  };
}

export async function setGameBorderless(
  overrideTarget?: GameConfigTarget | null,
  overrideScan?: Pick<ProcessScanResult, 'running' | 'processName'>,
): Promise<{ ok: boolean; error?: string; gameConfig: GameConfigStatus }> {
  const scan = overrideScan ?? (await scanRunningGameProcesses());
  const target = overrideTarget === undefined ? locateGameConfigTargets()[0] ?? null : overrideTarget;

  if (!target || !existsSync(target.file)) {
    return {
      ok: false,
      error: 'Không tìm thấy file cấu hình game',
      gameConfig: await getGameConfigStatus(target),
    };
  }

  if (scan.running) {
    return {
      ok: false,
      error: 'Thoát game trước rồi bấm lại. Game đang chạy sẽ ghi đè cấu hình lúc thoát.',
      gameConfig: {
        found: true,
        path: target.file,
        kind: target.kind,
        ...parseGameConfigMode(target),
        running: true,
        processName: scan.processName,
      },
    };
  }

  const bakPath = `${target.file}.bak`;
  if (!existsSync(bakPath)) {
    copyFileSync(target.file, bakPath);
  }

  let text = readFileSync(target.file, 'utf8');
  if (target.kind === 'tft') {
    for (const key of ['FullscreenMode', 'LastConfirmedFullscreenMode', 'PreferredFullscreenMode']) {
      const rx = new RegExp(`^(\\s*${key}=)\\d+`, 'm');
      if (rx.test(text)) {
        text = text.replace(rx, '$11');
      } else {
        text += `${text.endsWith('\n') ? '' : '\n'}${key}=1\n`;
      }
    }
  } else if (/^\s*WindowMode=\d+/m.test(text)) {
    text = text.replace(/^(\s*WindowMode=)\d+/m, '$12');
  } else {
    text += `${text.endsWith('\n') ? '' : '\n'}WindowMode=2\n`;
  }

  writeFileSync(target.file, text, 'utf8');
  return {
    ok: true,
    gameConfig: {
      found: true,
      path: target.file,
      kind: target.kind,
      ...parseGameConfigMode(target),
      running: false,
      processName: scan.processName,
    },
  };
}
