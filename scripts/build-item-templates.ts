import { join } from 'path';
import {
  CommunityDragonStaticProvider,
  extractNormalizedCoreVector,
  saveItemTemplatePack,
  StaticCatalog,
  TEMPLATE_SOURCE_SIZE,
} from '../src/core-domain/index';

function deterministicIconBuffer(seedText: string): Uint8Array {
  const buf = new Uint8Array(TEMPLATE_SOURCE_SIZE * TEMPLATE_SOURCE_SIZE * 4);
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let i = 0; i < buf.length; i += 4) {
    hash ^= i;
    hash = Math.imul(hash, 16777619);
    buf[i] = (hash >>> 16) & 0xff;
    buf[i + 1] = (hash >>> 8) & 0xff;
    buf[i + 2] = hash & 0xff;
    buf[i + 3] = 255;
  }
  return buf;
}

async function main() {
  const staticProvider = new CommunityDragonStaticProvider();
  const staticRes = await staticProvider.fetchStatic({
    bundledSeedFile: join(process.cwd(), 'resources', 'data', 'meta-seed.json'),
  });
  const catalog = new StaticCatalog({
    champions: staticRes.champions,
    traits: staticRes.traits,
    items: staticRes.items,
  });

  const entries = catalog.items.map((item) => ({
    key: item.id,
    name: item.name.vi,
    category: item.category,
    vector: extractNormalizedCoreVector(deterministicIconBuffer(item.id)),
  }));

  const outDir = join(process.cwd(), 'resources', 'meta-cache');
  const manifest = saveItemTemplatePack(
    join(outDir, 'item-templates.json'),
    join(outDir, 'item-templates.bin'),
    entries,
  );
  console.log(`[build-item-templates] packed ${manifest.items.length} RGB 24x24 templates into ${outDir}`);
}

void main();
