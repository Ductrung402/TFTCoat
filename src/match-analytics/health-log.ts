import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';

export interface AliveState {
  pid: number;
  version: string;
  ts: number;
  inMatch: boolean;
  cleanExit: boolean;
  lastPowerEvent?: string;
}

export class HealthLogger {
  private readonly alivePath: string;
  private timer: ReturnType<typeof setInterval> | null = null;
  private latenciesMs: number[] = [];

  constructor(
    userDataDir: string,
    private readonly version: string,
    private readonly isInMatchFn: () => boolean = () => false,
  ) {
    this.alivePath = join(userDataDir, 'alive.json');
  }

  start(): string {
    let ungracefulReason = '';
    if (existsSync(this.alivePath)) {
      try {
        const prev = JSON.parse(readFileSync(this.alivePath, 'utf8')) as Partial<AliveState>;
        if (prev.cleanExit === false) {
          ungracefulReason = `Phiên trước (${prev.version ?? '?'}) tắt đột ngột lúc ${new Date(prev.ts ?? Date.now()).toLocaleString()}`;
        }
      } catch {
        // ignore
      }
    }

    this.writeAlive(false);
    this.timer = setInterval(() => this.writeAlive(false), 20_000);

    if (process.versions.electron) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { powerMonitor } = require('electron') as typeof import('electron');
        powerMonitor.on('suspend', () => this.writeAlive(false, 'suspend'));
        powerMonitor.on('resume', () => this.writeAlive(false, 'resume'));
        powerMonitor.on('shutdown', () => this.markClean());
      } catch {
        // ignore outside Electron
      }
    }
    return ungracefulReason;
  }

  recordLatency(ms: number): void {
    this.latenciesMs.push(Math.max(0, ms));
    if (this.latenciesMs.length > 200) this.latenciesMs.shift();
  }

  getLatencyPercentiles(): { p50: number; p90: number; max: number; count: number } {
    if (this.latenciesMs.length === 0) return { p50: 0, p90: 0, max: 0, count: 0 };
    const sorted = [...this.latenciesMs].sort((a, b) => a - b);
    const pick = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
    return {
      p50: Number(pick(0.5).toFixed(1)),
      p90: Number(pick(0.9).toFixed(1)),
      max: Number(sorted[sorted.length - 1].toFixed(1)),
      count: sorted.length,
    };
  }

  markClean(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.writeAlive(true, 'clean-exit');
  }

  getSummary(): Record<string, unknown> {
    return {
      aliveFile: this.alivePath,
      latency: this.getLatencyPercentiles(),
    };
  }

  private writeAlive(cleanExit: boolean, powerEvent?: string): void {
    const payload: AliveState = {
      pid: process.pid,
      version: this.version,
      ts: Date.now(),
      inMatch: this.isInMatchFn(),
      cleanExit,
      ...(powerEvent ? { lastPowerEvent: powerEvent } : {}),
    };
    mkdirSync(dirname(this.alivePath), { recursive: true });
    writeFileSync(this.alivePath, JSON.stringify(payload, null, 2), 'utf8');
  }
}
