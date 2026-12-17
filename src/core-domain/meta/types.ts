import type { StaticCatalog } from '../catalog/static-catalog';

export interface MetaSyncOptions {
  cacheDir?: string;
  bundledSeedFile?: string;
  metaFeedUrl?: string;
  maxAgeMs?: number;
  fetchFn?: typeof fetch;
  force?: boolean;
  overridesPath?: string;
}

export interface MetaSyncResult {
  source: 'remote-synced' | 'local-cache' | 'seed-fallback';
  patch: string;
  syncedAt: number;
  championsCount: number;
  itemsCount: number;
  augmentsCount: number;
  compsCount: number;
  warnings: string[];
}

export interface IMetaProvider {
  sync(options?: MetaSyncOptions): Promise<{ catalog: StaticCatalog; result: MetaSyncResult }>;
}
