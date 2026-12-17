import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  AugmentSchema,
  CompTemplateSchema,
  EarlyFormationSchema,
} from '../src/core-domain/schemas';

interface SnapshotRaw {
  patch?: unknown;
  updatedAt?: unknown;
  syncedAt?: unknown;
  comps?: unknown[];
  augments?: unknown[];
  earlyFormations?: unknown[];
}

async function loadSnapshot(target: string): Promise<{ source: string; raw: SnapshotRaw }> {
  if (/^https?:\/\//i.test(target)) {
    const res = await fetch(target, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${target}`);
    }
    const raw = (await res.json()) as SnapshotRaw;
    return { source: target, raw };
  }
  const resolved = resolve(process.cwd(), target);
  const raw = JSON.parse(readFileSync(resolved, 'utf8')) as SnapshotRaw;
  return { source: resolved, raw };
}

async function main() {
  const targetArg = process.argv[2] ?? 'data/meta-snapshot.json';
  const { source, raw } = await loadSnapshot(targetArg);

  if (typeof raw.patch !== 'string' || !raw.patch) {
    throw new Error('Invalid or missing patch string in meta-snapshot.json');
  }
  if (!Array.isArray(raw.comps) || raw.comps.length === 0) {
    throw new Error('meta-snapshot.json contains zero comps');
  }

  const comps = raw.comps.map((c, idx) => {
    try {
      return CompTemplateSchema.parse(c);
    } catch (err) {
      throw new Error(`Comp[${idx}] failed CompTemplateSchema: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  const augments = (raw.augments ?? []).map((a, idx) => {
    try {
      return AugmentSchema.parse(a);
    } catch (err) {
      throw new Error(`Augment[${idx}] failed AugmentSchema: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  const earlyFormations = (raw.earlyFormations ?? []).map((e, idx) => {
    try {
      return EarlyFormationSchema.parse(e);
    } catch (err) {
      throw new Error(
        `EarlyFormation[${idx}] failed EarlyFormationSchema: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });

  console.log(
    JSON.stringify(
      {
        verified: true,
        source,
        patch: raw.patch,
        updatedAt: raw.updatedAt ?? null,
        compsCount: comps.length,
        augmentsCount: augments.length,
        earlyFormationsCount: earlyFormations.length,
      },
      null,
      2,
    ),
  );
}

void main();
