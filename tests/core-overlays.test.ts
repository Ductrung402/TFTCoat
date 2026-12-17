import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { AppConfigSchema, StaticCatalog } from '@core/index';
import { ReplaySimulatorProvider } from '@bridge/index';
import { evaluateAllStrategies } from '@strategy/index';
import { PanelEditsStore } from '@overlays/panel-edits-store';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tftcoat-m6-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('Module M6 core-overlays', () => {
  it('persists quick edits with 4-hour TTL expiration in PanelEditsStore', () => {
    const dir = makeTempDir();
    const catalog = new StaticCatalog();
    const comp = catalog.comps[0];

    const store = new PanelEditsStore(dir);
    store.set({ ...comp, name: 'Edited In-Match' });
    expect(store.get(comp.id)?.name).toBe('Edited In-Match');

    const reloadedFresh = new PanelEditsStore(dir);
    expect(reloadedFresh.get(comp.id)?.name).toBe('Edited In-Match');

    const filePath = join(dir, 'panel-edits.json');
    const oldTime = new Date(Date.now() - 5 * 60 * 60 * 1000);
    utimesSync(filePath, oldTime, oldTime);
    const reloadedExpired = new PanelEditsStore(dir);
    expect(reloadedExpired.get(comp.id)).toBeNull();
  });

  it('produces complete view-model data for all 6 Core Overlays across ReplaySimulator phases', () => {
    const catalog = new StaticCatalog();
    const cfg = AppConfigSchema.parse({});
    const comp = catalog.getComp('Comp_Starlight_Ahri')!;
    const sim = new ReplaySimulatorProvider();
    sim.start();
    sim.pause();

    // Planning (2-1): Shop + Item Tray + StageTab
    const p1 = evaluateAllStrategies(sim.getState()!, comp, catalog, cfg);
    expect(p1.stageTab).toBe('early');
    expect(p1.shopMarks.length).toBe(5);
    expect(p1.craft.craftableNow.length).toBeGreaterThan(0);

    // Augment Pick
    sim.seekToPhase('augment_pick');
    const p2 = evaluateAllStrategies(sim.getState()!, comp, catalog, cfg);
    expect(p2.augmentOffers.length).toBe(3);
    expect(p2.augmentOffers[0].source).toBe('simulator');

    // Carousel
    sim.seekToPhase('carousel');
    const p3 = evaluateAllStrategies(sim.getState()!, comp, catalog, cfg);
    expect(p3.carousel.topComponents.length).toBeGreaterThan(0);

    // Armory Pick (3-2)
    sim.seekToPhase('armory_pick');
    const p4 = evaluateAllStrategies(sim.getState()!, comp, catalog, cfg);
    expect(p4.stageTab).toBe('mid');
    expect(p4.armoryRanks.length).toBe(4);
    sim.stop();
  });

  it('keeps all core-overlays strictly free of backdrop-filter blur', () => {
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, e.name);
        if (e.isDirectory()) out.push(...walk(full));
        else if (/\.(ts|tsx|css|html)$/.test(e.name)) out.push(full);
      }
      return out;
    };
    for (const file of walk(join(process.cwd(), 'src', 'overlays'))) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toContain('backdrop-filter');
      expect(content).not.toContain('backdropBlur');
    }
  });
});
