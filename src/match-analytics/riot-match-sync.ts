export interface OfficialRiotParticipantMatch {
  matchId: string;
  placement: number;
  level: number;
  augments: string[];
  units: Array<{ championId: string; stars: number; items: string[] }>;
  dataSource: 'riot_match_v1';
}

export class RiotMatchSyncProvider {
  async fetchRecentMatches(
    puuid: string,
    riotApiKey: string,
    region = 'vn2',
    fetchFn: typeof fetch = globalThis.fetch,
  ): Promise<OfficialRiotParticipantMatch[]> {
    if (!riotApiKey || !puuid) return [];
    const regional = region === 'vn2' || region === 'kr' ? 'asia' : region === 'na1' ? 'americas' : 'europe';
    const idsRes = await fetchFn(
      `https://${regional}.api.riotgames.com/tft/match/v1/matches/by-puuid/${encodeURIComponent(puuid)}/ids?count=5`,
      { headers: { 'X-Riot-Token': riotApiKey }, signal: AbortSignal.timeout(5000) },
    );
    if (!idsRes.ok) return [];
    const ids = (await idsRes.json()) as string[];
    const out: OfficialRiotParticipantMatch[] = [];

    for (const id of ids.slice(0, 5)) {
      const mRes = await fetchFn(`https://${regional}.api.riotgames.com/tft/match/v1/matches/${id}`, {
        headers: { 'X-Riot-Token': riotApiKey },
        signal: AbortSignal.timeout(5000),
      });
      if (!mRes.ok) continue;
      const mJson = (await mRes.json()) as {
        info?: {
          participants?: Array<{
            puuid?: string;
            placement?: number;
            level?: number;
            augments?: string[];
            units?: Array<{ character_id: string; tier?: number; itemNames?: string[] }>;
          }>;
        };
      };
      const local = mJson.info?.participants?.find((p) => p.puuid === puuid);
      if (!local) continue;
      out.push({
        matchId: id,
        placement: Number(local.placement ?? 8),
        level: Number(local.level ?? 8),
        augments: local.augments ?? [],
        units: (local.units ?? []).map((u) => ({
          championId: u.character_id,
          stars: Number(u.tier ?? 1),
          items: u.itemNames ?? [],
        })),
        dataSource: 'riot_match_v1',
      });
    }
    return out;
  }
}
