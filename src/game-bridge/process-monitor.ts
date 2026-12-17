import { execFile } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';

export const GAME_PROCESS_NAMES = ['TFTClient-Win64-Shipping.exe', 'League of Legends.exe'] as const;

export interface ProcessScanResult {
  running: boolean;
  processName: string;
  riotProcesses: string[];
  error?: string;
}

export interface VcRedistStatus {
  ok: boolean;
  message: string;
}

export function scanRunningGameProcesses(): Promise<ProcessScanResult> {
  if (process.env.TFTCOAT_ASSUME_GAME === '1') {
    return Promise.resolve({ running: true, processName: '(simulated)', riotProcesses: [] });
  }
  return new Promise((resolve) => {
    execFile('tasklist', ['/NH', '/FO', 'CSV'], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      if (err) {
        resolve({ running: false, processName: '', riotProcesses: [], error: err.message });
        return;
      }
      const names = String(stdout ?? '')
        .split(/\r?\n/)
        .map((line) => (line.match(/^"([^"]+)"/) ?? [])[1])
        .filter((v): v is string => Boolean(v));
      const lower = names.map((n) => n.toLowerCase());
      const found = GAME_PROCESS_NAMES.find((p) => lower.includes(p.toLowerCase())) ?? '';
      const riot = [...new Set(names.filter((n) => /riot|league|tft|teamfight/i.test(n) && !/tftcoat/i.test(n)))].sort();
      resolve({ running: Boolean(found), processName: found, riotProcesses: riot });
    });
  });
}

export function checkVcRedistX64(platform = process.platform): VcRedistStatus {
  if (platform !== 'win32') {
    return { ok: true, message: 'Non-Windows environment' };
  }
  const sysRoot = process.env.SystemRoot ?? 'C:\\Windows';
  const dllPath = join(sysRoot, 'System32', 'vcruntime140_1.dll');
  if (existsSync(dllPath)) {
    return { ok: true, message: 'Visual C++ Redistributable x64 available' };
  }
  return {
    ok: false,
    message: 'Thiếu vcruntime140_1.dll (Visual C++ 2015–2022 Redistributable x64 cho ONNX Runtime CPU).',
  };
}
