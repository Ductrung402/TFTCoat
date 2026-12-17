import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import type { Augment, CompTemplate, EarlyFormation } from '../schemas';
import { AugmentSchema, CompTemplateSchema, EarlyFormationSchema } from '../schemas';
import {
  SEED_AUGMENTS,
  SEED_COMPS,
  SEED_EARLY_FORMATIONS,
  SEED_SET_MECHANICS,
  type SetMechanicsDataset,
} from '../fixtures/seed-data';
import type { MetaSyncOptions } from './types';

export interface RemoteMetaSnapshotPayload {
  source: 'remote-synced' | 'local-cache' | 'seed-fallback';
  patch?: string;
  updatedAt?: string;
  etag?: string;
  syncedAt: number;
  augments: Augment[];
  comps: CompTemplate[];
  earlyFormations: EarlyFormation[];
  setMechanics: SetMechanicsDataset;
  warnings: string[];
}

export class RemoteJsonMetaProvider {
  private mergeOverrides(comps: CompTemplate[], overridesPath?: string): CompTemplate[] {
    if (!overridesPath || !existsSync(overridesPath)) return comps;
    try {
      const raw = JSON.parse(readFileSync(overridesPath, 'utf8')) as unknown;
      if (!Array.isArray(raw)) return comps;
      const byId = new Map(comps.map((c) => [c.id, c]));
      for (const candidate of raw) {
        const parsed = CompTemplateSchema.safeParse(candidate);
        if (parsed.success) {
          byId.set(parsed.data.id, parsed.data);
        }
      }
      return [...byId.values()];
    } catch {
      return comps;
    }
  }

  async fetchMetaSnapshot(options: MetaSyncOptions = {}): Promise<RemoteMetaSnapshotPayload> {
    const warnings: string[] = [];
    const fetchFn = options.fetchFn ?? globalThis.fetch;
    const cacheFile = options.cacheDir ? join(options.cacheDir, 'meta-snapshot.json') : '';

    let augments: Augment[] = SEED_AUGMENTS;
    let comps: CompTemplate[] = SEED_COMPS;
    let earlyFormations: EarlyFormation[] = SEED_EARLY_FORMATIONS;
    let setMechanics: SetMechanicsDataset = SEED_SET_MECHANICS;
    let patch: string | undefined;
    let updatedAt: string | undefined;
    let etag: string | undefined;
    let syncedAt = Date.now();
    let source: RemoteMetaSnapshotPayload['source'] = 'seed-fallback';

    if (options.bundledSeedFile && existsSync(options.bundledSeedFile)) {
      try {
        const seedJson = JSON.parse(readFileSync(options.bundledSeedFile, 'utf8')) as Partial<RemoteMetaSnapshotPayload>;
        if (Array.isArray(seedJson.augments) && seedJson.augments.length > 0) augments = seedJson.augments;
        if (Array.isArray(seedJson.comps) && seedJson.comps.length > 0) comps = seedJson.comps;
        if (Array.isArray(seedJson.earlyFormations) && seedJson.earlyFormations.length > 0) {
          earlyFormations = seedJson.earlyFormations;
        }
        if (seedJson.setMechanics) setMechanics = seedJson.setMechanics;
        if (seedJson.patch) patch = seedJson.patch;
      } catch (err) {
        warnings.push(`Seed meta snapshot read failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    let cachedValid = false;
    if (cacheFile && existsSync(cacheFile)) {
      try {
        const cached = JSON.parse(readFileSync(cacheFile, 'utf8')) as Partial<RemoteMetaSnapshotPayload>;
        if (Array.isArray(cached.comps) && cached.comps.length > 0) {
          comps = cached.comps;
          if (Array.isArray(cached.augments) && cached.augments.length > 0) augments = cached.augments;
          if (Array.isArray(cached.earlyFormations) && cached.earlyFormations.length > 0) {
            earlyFormations = cached.earlyFormations;
          }
          if (cached.setMechanics) setMechanics = cached.setMechanics;
          if (cached.patch) patch = cached.patch;
          if (cached.updatedAt) updatedAt = cached.updatedAt;
          if (cached.etag) etag = cached.etag;
          syncedAt = Number(cached.syncedAt ?? Date.now());
          cachedValid = true;
          source = 'local-cache';
        }
      } catch (err) {
        warnings.push(`Meta cache read failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const feedUrl = options.metaFeedUrl?.trim() ?? '';
    if (feedUrl && (options.force || !cachedValid) && typeof fetchFn === 'function') {
      try {
        const headers: Record<string, string> = {};
        if (etag && cachedValid) {
          headers['If-None-Match'] = etag;
        }
        const res = await fetchFn(feedUrl, {
          headers,
          signal: AbortSignal.timeout(8000),
        });
        if (res.status === 304 && cachedValid) {
          source = 'local-cache';
        } else if (res.ok) {
          const feed = (await res.json()) as {
            patch?: string;
            updatedAt?: string;
            comps?: unknown[];
            earlyFormations?: unknown[];
            augments?: unknown[];
            setMechanics?: SetMechanicsDataset;
          };
          const nextEtag = res.headers.get('etag') ?? etag;

          if (cachedValid && feed.updatedAt && updatedAt && feed.updatedAt === updatedAt) {
            source = 'local-cache';
            etag = nextEtag;
          } else {
            const validComps = (feed.comps ?? [])
              .map((c) => CompTemplateSchema.safeParse(c))
              .filter((r): r is { success: true; data: CompTemplate } => r.success)
              .map((r) => r.data);

            const validEarly = (feed.earlyFormations ?? [])
              .map((e) => EarlyFormationSchema.safeParse(e))
              .filter((r): r is { success: true; data: EarlyFormation } => r.success)
              .map((r) => r.data);

            const validAugs = (feed.augments ?? [])
              .map((a) => AugmentSchema.safeParse(a))
              .filter((r): r is { success: true; data: Augment } => r.success)
              .map((r) => r.data);

            if (validComps.length > 0) {
              comps = validComps;
              if (validEarly.length > 0) earlyFormations = validEarly;
              if (validAugs.length > 0) augments = validAugs;
              if (feed.setMechanics) setMechanics = feed.setMechanics;
              if (feed.patch) patch = feed.patch;
              if (feed.updatedAt) updatedAt = feed.updatedAt;
              etag = nextEtag;
              syncedAt = Date.now();
              source = 'remote-synced';

              if (cacheFile) {
                try {
                  mkdirSync(dirname(cacheFile), { recursive: true });
                  writeFileSync(
                    cacheFile,
                    JSON.stringify(
                      { patch, updatedAt, etag, syncedAt, augments, comps, earlyFormations, setMechanics },
                      null,
                      2,
                    ),
                    'utf8',
                  );
                } catch (err) {
                  warnings.push(
                    `Failed writing meta snapshot cache: ${err instanceof Error ? err.message : String(err)}`,
                  );
                }
              }
            } else {
              warnings.push('Remote meta feed returned 0 valid comps, keeping local/seed comps.');
            }
          }
        } else {
          warnings.push(`Remote meta feed HTTP ${res.status}, using local/seed comps.`);
        }
      } catch (err) {
        warnings.push(`Remote meta feed offline fallback: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    comps = this.mergeOverrides(comps, options.overridesPath);

    return {
      source,
      patch,
      updatedAt,
      etag,
      syncedAt,
      augments,
      comps,
      earlyFormations,
      setMechanics,
      warnings,
    };
  }
}
