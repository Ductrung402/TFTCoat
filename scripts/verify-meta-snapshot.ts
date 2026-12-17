import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  AugmentSchema,
  CompTemplateSchema,
  EarlyFormationSchema,
} from '../src/core-domain/schemas';

const targetPath = resolve(process.cwd(), process.argv[2] ?? 'data/meta-snapshot.json');
const raw = JSON.parse(readFileSync(targetPath, 'utf8')) as {
  patch?: unknown;
  updatedAt?: unknown;
  syncedAt?: unknown;
  comps?: unknown[];
  augments?: unknown[];
  earlyFormations?: unknown[];
};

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
      file: targetPath,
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
