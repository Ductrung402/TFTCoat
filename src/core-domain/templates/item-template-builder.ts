import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname } from 'path';

export const TEMPLATE_SOURCE_SIZE = 32;
export const TEMPLATE_INSET = 4;
export const TEMPLATE_CORE_SIZE = 24;
export const TEMPLATE_VECTOR_LEN = TEMPLATE_CORE_SIZE * TEMPLATE_CORE_SIZE * 3; // 1728

export interface ItemTemplateManifestEntry {
  key: string;
  name: string;
  category: string;
  offset: number;
}

export interface ItemTemplateManifest {
  version: number;
  template: {
    size: number;
    inset: number;
    core: number;
    channels: 'rgb';
  };
  items: ItemTemplateManifestEntry[];
}

/**
 * Extracts and L2-normalizes a 24x24 RGB core vector from a 32x32 RGBA pixel buffer
 * (inset = 4 pixels on each side).
 */
export function extractNormalizedCoreVector(
  rgba32x32: Uint8Array | Uint8ClampedArray,
  width = TEMPLATE_SOURCE_SIZE,
  height = TEMPLATE_SOURCE_SIZE,
  inset = TEMPLATE_INSET,
  core = TEMPLATE_CORE_SIZE,
): Float32Array {
  const vec = new Float32Array(core * core * 3);
  if (rgba32x32.length < width * height * 4) return vec;

  let idx = 0;
  let sum = 0;
  for (let y = inset; y < inset + core; y += 1) {
    for (let x = inset; x < inset + core; x += 1) {
      const p = (y * width + x) * 4;
      const r = rgba32x32[p] / 255;
      const g = rgba32x32[p + 1] / 255;
      const b = rgba32x32[p + 2] / 255;
      vec[idx++] = r;
      vec[idx++] = g;
      vec[idx++] = b;
      sum += r + g + b;
    }
  }

  const mean = sum / vec.length;
  let normSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    vec[i] -= mean;
    normSq += vec[i] * vec[i];
  }

  const invNorm = normSq > 1e-8 ? 1 / Math.sqrt(normSq) : 0;
  if (invNorm > 0) {
    for (let i = 0; i < vec.length; i += 1) {
      vec[i] *= invNorm;
    }
  }
  return vec;
}

export function cosineSimilarity(a: Float32Array, b: Float32Array, bOffset = 0): number {
  const len = a.length;
  let dot = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[bOffset + i];
  }
  return dot;
}

export function packItemTemplates(
  entries: Array<{ key: string; name: string; category: string; vector: Float32Array }>,
): { manifest: ItemTemplateManifest; bin: Buffer } {
  const bin = Buffer.alloc(entries.length * TEMPLATE_VECTOR_LEN * 4);
  const manifestItems: ItemTemplateManifestEntry[] = [];

  entries.forEach((entry, index) => {
    const floatOffset = index * TEMPLATE_VECTOR_LEN;
    const byteOffset = floatOffset * 4;
    for (let i = 0; i < TEMPLATE_VECTOR_LEN; i += 1) {
      bin.writeFloatLE(entry.vector[i] ?? 0, byteOffset + i * 4);
    }
    manifestItems.push({
      key: entry.key,
      name: entry.name,
      category: entry.category,
      offset: floatOffset,
    });
  });

  return {
    manifest: {
      version: 1,
      template: {
        size: TEMPLATE_SOURCE_SIZE,
        inset: TEMPLATE_INSET,
        core: TEMPLATE_CORE_SIZE,
        channels: 'rgb',
      },
      items: manifestItems,
    },
    bin,
  };
}

export function saveItemTemplatePack(
  jsonPath: string,
  binPath: string,
  entries: Array<{ key: string; name: string; category: string; vector: Float32Array }>,
): ItemTemplateManifest {
  const { manifest, bin } = packItemTemplates(entries);
  mkdirSync(dirname(jsonPath), { recursive: true });
  mkdirSync(dirname(binPath), { recursive: true });
  writeFileSync(jsonPath, JSON.stringify(manifest, null, 2), 'utf8');
  writeFileSync(binPath, bin);
  return manifest;
}

export function loadItemTemplatePack(
  jsonPath: string,
  binPath: string,
): { manifest: ItemTemplateManifest; vectors: Float32Array } | null {
  if (!existsSync(jsonPath) || !existsSync(binPath)) return null;
  try {
    const manifest = JSON.parse(readFileSync(jsonPath, 'utf8')) as ItemTemplateManifest;
    const raw = readFileSync(binPath);
    const vectors = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
    return { manifest, vectors };
  } catch {
    return null;
  }
}
