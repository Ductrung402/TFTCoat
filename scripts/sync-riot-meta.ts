import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import {
  aggregateRiotMatchesToComps,
  CompositeMetaProvider,
  DEFAULT_META_FEED_URL,
  type RiotMatchParticipant,
} from '../src/core-domain/index';

async function fetchRiotMatches(riotApiKey: string, region: string): Promise<RiotMatchParticipant[]> {
  const regional = region === 'vn2' || region === 'kr' ? 'asia' : region === 'na1' ? 'americas' : 'europe';
  const leagueRes = await fetch(`https://${region}.api.riotgames.com/tft/league/v1/challenger`, {
    headers: { 'X-Riot-Token': riotApiKey },
    signal: AbortSignal.timeout(6000),
  });
  if (!leagueRes.ok) {
    throw new Error(`Riot challenger HTTP ${leagueRes.status}`);
  }
  const leagueJson = (await leagueRes.json()) as { entries?: Array<{ puuid?: string }> };
  const puuids = (leagueJson.entries ?? []).map((e) => e.puuid).filter((v): v is string => Boolean(v)).slice(0, 5);

  const matchIds = new Set<string>();
  for (const puuid of puuids) {
    const idsRes = await fetch(
      `https://${regional}.api.riotgames.com/tft/match/v1/matches/by-puuid/${puuid}/ids?count=6`,
      { headers: { 'X-Riot-Token': riotApiKey }, signal: AbortSignal.timeout(6000) },
    );
    if (!idsRes.ok) continue;
    const ids = (await idsRes.json()) as string[];
    for (const id of ids) matchIds.add(id);
  }

  const participants: RiotMatchParticipant[] = [];
  for (const mId of [...matchIds].slice(0, 12)) {
    const mRes = await fetch(`https://${regional}.api.riotgames.com/tft/match/v1/matches/${mId}`, {
      headers: { 'X-Riot-Token': riotApiKey },
      signal: AbortSignal.timeout(6000),
    });
    if (!mRes.ok) continue;
    const mJson = (await mRes.json()) as { info?: { participants?: RiotMatchParticipant[] } };
    for (const p of mJson.info?.participants ?? []) {
      participants.push(p);
    }
  }
  return participants;
}

async function main() {
  const cacheDir = join(process.cwd(), 'resources', 'meta-cache');
  const seedFile = join(process.cwd(), 'resources', 'data', 'meta-seed.json');
  const provider = new CompositeMetaProvider();
  const { catalog, result } = await provider.sync({
    cacheDir,
    bundledSeedFile: seedFile,
    metaFeedUrl: process.env.META_FEED_URL?.trim() || DEFAULT_META_FEED_URL,
    force: true,
  });

  const riotApiKey = (process.env.RIOT_API_KEY ?? '').trim();
  const riotRegion = (process.env.RIOT_REGION ?? 'vn2').trim();

  if (riotApiKey) {
    try {
      const participants = await fetchRiotMatches(riotApiKey, riotRegion);
      const aggComps = aggregateRiotMatchesToComps(participants, catalog);
      if (aggComps.length > 0) {
        mkdirSync(cacheDir, { recursive: true });
        writeFileSync(
          join(cacheDir, 'meta-snapshot.json'),
          JSON.stringify(
            {
              patch: catalog.patch,
              syncedAt: Date.now(),
              augments: catalog.augments,
              comps: aggComps,
              earlyFormations: catalog.earlyFormations,
              setMechanics: catalog.setMechanics,
            },
            null,
            2,
          ),
          'utf8',
        );
        console.log(`[sync-riot-meta] aggregated ${aggComps.length} comps from ${participants.length} Riot entries`);
        return;
      }
    } catch (err) {
      console.warn('[sync-riot-meta] Riot API fallback:', err instanceof Error ? err.message : String(err));
    }
  } else {
    console.log('[sync-riot-meta] RIOT_API_KEY not set, synced static Riot Data Dragon + seed fallback.');
  }

  console.log('[sync-riot-meta]', JSON.stringify(result, null, 2));
}

void main();
