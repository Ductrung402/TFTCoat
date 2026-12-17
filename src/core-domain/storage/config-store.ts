import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { AppConfigSchema, type AppConfig } from '../schemas';

export type ConfigListener = (config: AppConfig) => void;

export class ConfigStore {
  private readonly filePath: string;
  private current: AppConfig;
  private readonly listeners = new Set<ConfigListener>();

  constructor(userDataDir: string, fileName = 'config.json') {
    this.filePath = join(userDataDir, fileName);
    this.current = this.loadFromDisk();
  }

  private loadFromDisk(): AppConfig {
    if (!existsSync(this.filePath)) {
      return AppConfigSchema.parse({});
    }
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as unknown;
      return AppConfigSchema.parse(parsed);
    } catch {
      return AppConfigSchema.parse({});
    }
  }

  get(): AppConfig {
    return structuredClone(this.current);
  }

  update(patch: Partial<AppConfig>): AppConfig {
    const merged: Record<string, unknown> = {
      ...this.current,
      ...patch,
      aiProvider: { ...this.current.aiProvider, ...(patch.aiProvider ?? {}) },
      vision: { ...this.current.vision, ...(patch.vision ?? {}) },
      hotkeys: { ...this.current.hotkeys, ...(patch.hotkeys ?? {}) },
      overlayStyle: { ...this.current.overlayStyle, ...(patch.overlayStyle ?? {}) },
      features: { ...this.current.features, ...(patch.features ?? {}) },
      recorder: { ...this.current.recorder, ...(patch.recorder ?? {}) },
      windowPositions: { ...this.current.windowPositions, ...(patch.windowPositions ?? {}) },
    };
    const validated = AppConfigSchema.parse(merged);
    this.current = validated;
    this.persistAtomic();
    for (const listener of this.listeners) {
      try {
        listener(this.get());
      } catch {
        // ignore listener errors
      }
    }
    return this.get();
  }

  private persistAtomic(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(this.current, null, 2), 'utf8');
    renameSync(tmpPath, this.filePath);
  }

  onChange(listener: ConfigListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
