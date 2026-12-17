import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import type { CompTemplate } from '@core/schemas';
import { CompTemplateSchema } from '@core/schemas';

export const PANEL_EDITS_TTL_MS = 4 * 60 * 60 * 1000;

export class PanelEditsStore {
  private readonly filePath: string;
  private edits = new Map<string, CompTemplate>();

  constructor(userDataDir: string, now = Date.now()) {
    this.filePath = join(userDataDir, 'panel-edits.json');
    this.load(now);
  }

  private load(now: number): void {
    if (!existsSync(this.filePath)) return;
    try {
      const mtime = statSync(this.filePath).mtimeMs;
      if (now - mtime > PANEL_EDITS_TTL_MS) {
        this.edits.clear();
        return;
      }
      const raw = JSON.parse(readFileSync(this.filePath, 'utf8')) as Record<string, unknown>;
      for (const [k, v] of Object.entries(raw)) {
        const parsed = CompTemplateSchema.safeParse(v);
        if (parsed.success) {
          this.edits.set(k, parsed.data);
        }
      }
    } catch {
      this.edits.clear();
    }
  }

  private save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const obj: Record<string, CompTemplate> = {};
    for (const [k, v] of this.edits.entries()) obj[k] = v;
    writeFileSync(this.filePath, JSON.stringify(obj, null, 2), 'utf8');
  }

  get(compId: string): CompTemplate | null {
    return this.edits.get(compId) ?? null;
  }

  set(comp: CompTemplate): void {
    this.edits.set(comp.id, comp);
    this.save();
  }

  delete(compId: string): void {
    this.edits.delete(compId);
    this.save();
  }
}
