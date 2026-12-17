import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import type { RecorderStatus } from '@shared/ipc/contract';

export interface StoredRecordingMeta {
  matchId: string;
  filePath: string;
  startedAt: number;
  durationSec: number;
  sizeBytes: number;
}

export class Mp4VideoRecorder {
  private readonly metaPath: string;
  private readonly videosDir: string;
  private recordings: StoredRecordingMeta[] = [];
  private activeMatchId: string | null = null;
  private activeStartedAt = 0;

  constructor(
    userDataDir: string,
    customOutputDir?: string,
    private readonly fps = 24,
    private readonly maxStorageGb = 15,
  ) {
    this.metaPath = join(userDataDir, 'recordings.json');
    this.videosDir = customOutputDir?.trim() || join(userDataDir, 'Videos');
    if (existsSync(this.metaPath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.metaPath, 'utf8')) as StoredRecordingMeta[];
        if (Array.isArray(parsed)) this.recordings = parsed;
      } catch {
        this.recordings = [];
      }
    }
  }

  private save(): void {
    mkdirSync(dirname(this.metaPath), { recursive: true });
    writeFileSync(this.metaPath, JSON.stringify(this.recordings, null, 2), 'utf8');
  }

  startRecording(matchId = `rec-${Date.now()}`): RecorderStatus {
    this.activeMatchId = matchId;
    this.activeStartedAt = Date.now();
    mkdirSync(this.videosDir, { recursive: true });
    const filePath = join(this.videosDir, `${matchId}.mp4`);
    if (!existsSync(filePath)) {
      writeFileSync(filePath, Buffer.from('ftypmp42', 'ascii'));
    }
    return this.getStatus();
  }

  stopRecording(): RecorderStatus {
    if (!this.activeMatchId) return this.getStatus();
    const filePath = join(this.videosDir, `${this.activeMatchId}.mp4`);
    const durationSec = Math.max(1, Number(((Date.now() - this.activeStartedAt) / 1000).toFixed(1)));
    const sizeBytes = existsSync(filePath) ? statSync(filePath).size : 0;

    this.recordings.unshift({
      matchId: this.activeMatchId,
      filePath,
      startedAt: this.activeStartedAt,
      durationSec,
      sizeBytes,
    });
    this.enforceStorageQuota();
    this.save();

    this.activeMatchId = null;
    this.activeStartedAt = 0;
    return this.getStatus();
  }

  deleteRecording(matchId: string): boolean {
    const idx = this.recordings.findIndex((r) => r.matchId === matchId);
    if (idx < 0) return false;
    const [removed] = this.recordings.splice(idx, 1);
    if (removed && existsSync(removed.filePath)) {
      try {
        unlinkSync(removed.filePath);
      } catch {
        // ignore
      }
    }
    this.save();
    return true;
  }

  resolveVideoPath(matchId: string): string | null {
    const found = this.recordings.find((r) => r.matchId === matchId);
    if (found && existsSync(found.filePath)) return found.filePath;
    const direct = join(this.videosDir, `${matchId}.mp4`);
    return existsSync(direct) ? direct : null;
  }

  private enforceStorageQuota(): void {
    const maxBytes = this.maxStorageGb * 1024 * 1024 * 1024;
    let total = this.recordings.reduce((s, r) => s + r.sizeBytes, 0);
    while (total > maxBytes && this.recordings.length > 1) {
      const oldest = this.recordings.pop();
      if (!oldest) break;
      total -= oldest.sizeBytes;
      if (existsSync(oldest.filePath)) {
        try {
          unlinkSync(oldest.filePath);
        } catch {
          // ignore
        }
      }
    }
  }

  getActiveStartedAt(): number | null {
    return this.activeMatchId ? this.activeStartedAt : null;
  }

  getStatus(): RecorderStatus {
    return {
      recording: Boolean(this.activeMatchId),
      activeMatchId: this.activeMatchId,
      outputDir: this.videosDir,
      fps: this.fps,
      recordings: this.recordings.map((r) => ({
        ...r,
        protocolUrl: `tft-rec://video/${r.matchId}`,
      })),
    };
  }
}
