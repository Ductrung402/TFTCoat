import { spawn, type ChildProcess } from 'child_process';
import { randomBytes } from 'crypto';
import { existsSync } from 'fs';
import { join } from 'path';

export interface SidecarSpawnOptions {
  pythonPath?: string;
  scriptPath?: string;
  modelsDir: string;
  catalogPath?: string;
  metaSnapshotPath?: string;
  templatesDir?: string;
  configPath?: string;
  clientLanguage?: 'vi' | 'en';
  enableOcrFallback?: boolean;
  mockMode?: boolean;
  onListening?: (port: number, token: string) => void;
  onExit?: (code: number | null) => void;
  onError?: (err: string) => void;
}

export function resolveSidecarPaths(baseDir = process.cwd()): {
  pythonPath: string;
  scriptPath: string;
} {
  const venvPy = join(baseDir, 'sidecar', '.venv', 'Scripts', 'python.exe');
  const pythonPath = existsSync(venvPy) ? venvPy : 'python';
  const scriptPath = join(baseDir, 'sidecar', 'src', 'main.py');
  return { pythonPath, scriptPath };
}

export class SidecarProcessManager {
  private proc: ChildProcess | null = null;
  private desiredRunning = false;
  private restartCount = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private currentPort = 0;
  private currentToken = '';
  private lastOpts: SidecarSpawnOptions | null = null;

  getConnectionInfo(): { port: number; token: string; pid: number | null } {
    return {
      port: this.currentPort,
      token: this.currentToken,
      pid: this.proc?.pid ?? null,
    };
  }

  start(opts: SidecarSpawnOptions): boolean {
    this.lastOpts = opts;
    this.desiredRunning = true;
    return this.spawnProcess(opts);
  }

  private spawnProcess(opts: SidecarSpawnOptions): boolean {
    const resolved = resolveSidecarPaths();
    const pythonPath = opts.pythonPath ?? resolved.pythonPath;
    const scriptPath = opts.scriptPath ?? resolved.scriptPath;

    if (!existsSync(scriptPath)) {
      opts.onError?.(`Missing sidecar entry script: ${scriptPath}`);
      return false;
    }

    this.currentToken = randomBytes(16).toString('hex');
    const args = [
      scriptPath,
      '--port',
      '0',
      '--token',
      this.currentToken,
      '--models-dir',
      opts.modelsDir,
      '--parent-pid',
      String(process.pid),
    ];
    if (opts.catalogPath) {
      args.push('--catalog-path', opts.catalogPath);
    }
    if (opts.metaSnapshotPath) {
      args.push('--meta-snapshot-path', opts.metaSnapshotPath);
    }
    if (opts.templatesDir) {
      args.push('--templates-dir', opts.templatesDir);
    }
    if (opts.configPath) {
      args.push('--config', opts.configPath);
    }
    if (opts.clientLanguage) {
      args.push('--client-lang', opts.clientLanguage);
    }
    if (opts.enableOcrFallback) {
      args.push('--enable-ocr-fallback');
    }
    if (opts.mockMode) {
      args.push('--mock');
    }

    try {
      const child = spawn(pythonPath, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.proc = child;
      let stdoutBuf = '';

      child.stdout?.on('data', (chunk: Buffer) => {
        stdoutBuf += chunk.toString('utf8');
        const lines = stdoutBuf.split(/\r?\n/);
        stdoutBuf = lines.pop() ?? '';
        for (const line of lines) {
          const m = /SIDECAR_LISTENING\s+port=(\d+)/.exec(line);
          if (m) {
            this.currentPort = Number(m[1]);
            this.restartCount = 0;
            opts.onListening?.(this.currentPort, this.currentToken);
          }
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        const msg = chunk.toString('utf8').trim();
        if (msg) opts.onError?.(msg);
      });

      child.on('exit', (code) => {
        this.proc = null;
        this.currentPort = 0;
        opts.onExit?.(code);
        if (this.desiredRunning && this.restartCount < 3 && this.lastOpts) {
          this.restartCount += 1;
          const backoffMs = Math.min(8000, 1000 * 2 ** (this.restartCount - 1));
          this.restartTimer = setTimeout(() => {
            if (this.desiredRunning && this.lastOpts) {
              this.spawnProcess(this.lastOpts);
            }
          }, backoffMs);
        }
      });

      return true;
    } catch (err) {
      opts.onError?.(err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  stop(): void {
    this.desiredRunning = false;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
    this.currentPort = 0;
  }
}
