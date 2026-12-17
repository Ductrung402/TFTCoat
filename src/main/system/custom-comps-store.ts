import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { CompTemplateSchema, type CompTemplate } from '@core/schemas';

export class CustomCompsStore {
  private readonly filePath: string;
  private comps: CompTemplate[] = [];

  constructor(userDataDir: string) {
    this.filePath = join(userDataDir, 'custom-comps.json');
    if (existsSync(this.filePath)) {
      try {
        const raw = JSON.parse(readFileSync(this.filePath, 'utf8')) as unknown[];
        if (Array.isArray(raw)) {
          for (const item of raw) {
            const parsed = CompTemplateSchema.safeParse(item);
            if (parsed.success) this.comps.push({ ...parsed.data, isCustom: true });
          }
        }
      } catch {
        this.comps = [];
      }
    }
  }

  private save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(this.comps, null, 2), 'utf8');
  }

  list(): CompTemplate[] {
    return [...this.comps];
  }

  saveComp(comp: CompTemplate): CompTemplate[] {
    const clean: CompTemplate = { ...comp, isCustom: true };
    const idx = this.comps.findIndex((c) => c.id === clean.id);
    if (idx >= 0) this.comps[idx] = clean;
    else this.comps.unshift(clean);
    this.save();
    return this.list();
  }

  deleteComp(id: string): CompTemplate[] {
    this.comps = this.comps.filter((c) => c.id !== id);
    this.save();
    return this.list();
  }
}
