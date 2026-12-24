import type { CompTemplate, CompUnitSlot } from '../schemas';
import type { StaticCatalog } from '../catalog/static-catalog';

export const TEAM_PLANNER_REGEX = /02((?:[0-9a-f]{3}){1,12})(TFTSet\d+[A-Za-z0-9_]*)/i;

export interface DecodedTeamPlanner {
  rawCode: string;
  setTag: string;
  slotCodes: string[];
  championIds: string[];
  unknownCodes: string[];
}

export function isValidTeamPlannerCode(code: string): boolean {
  return TEAM_PLANNER_REGEX.test(code.trim());
}

export function decodeTeamPlannerCode(code: string, catalog: StaticCatalog): DecodedTeamPlanner | null {
  const match = TEAM_PLANNER_REGEX.exec(code.trim());
  if (!match) return null;
  const payload = match[1];
  const setTag = match[2];
  const slotCount = Math.floor(payload.length / 3);
  const slotCodes: string[] = [];
  const championIds: string[] = [];
  const unknownCodes: string[] = [];

  for (let i = 0; i < slotCount; i += 1) {
    const token = payload.slice(i * 3, i * 3 + 3).toLowerCase();
    slotCodes.push(token);
    if (token === '000') continue;
    const champ = catalog.resolveChampionByPlannerCode(token);
    if (champ) {
      if (!championIds.includes(champ.id)) {
        championIds.push(champ.id);
      }
    } else if (!unknownCodes.includes(token)) {
      unknownCodes.push(token);
    }
  }

  return {
    rawCode: `02${payload}${setTag}`,
    setTag,
    slotCodes,
    championIds,
    unknownCodes,
  };
}

export function encodeTeamPlannerCode(
  championIds: string[],
  catalog: StaticCatalog,
  setTag = 'TFTSet19',
): string {
  const codes: string[] = [];
  for (const id of championIds) {
    if (codes.length >= 10) break;
    const champ = catalog.resolveChampion(id);
    const token = champ?.plannerCode?.toLowerCase() ?? '000';
    if (/^[0-9a-f]{3}$/.test(token) && token !== '000' && !codes.includes(token)) {
      codes.push(token);
    }
  }
  while (codes.length < 10) {
    codes.push('000');
  }
  return `02${codes.join('')}${setTag}`;
}

export function compFromTeamPlannerCode(
  code: string,
  catalog: StaticCatalog,
  customName?: string,
): CompTemplate | null {
  const decoded = decodeTeamPlannerCode(code, catalog);
  if (!decoded || decoded.championIds.length === 0) return null;

  let frontCol = 1;
  let backCol = 0;
  const units: CompUnitSlot[] = decoded.championIds.map((champId) => {
    const champ = catalog.resolveChampion(champId);
    const isFront = champ ? champ.range <= 2 || champ.role === 'Tank' || champ.role === 'Fighter' : false;
    const row = isFront ? 0 : 3;
    const col = isFront ? Math.min(6, frontCol++) : Math.min(6, backCol++);
    const role: CompUnitSlot['role'] =
      champ?.role === 'Tank'
        ? 'tank'
        : champ?.role === 'Marksman' || champ?.role === 'Caster' || champ?.role === 'Assassin'
          ? 'carry'
          : 'support';
    return {
      championId: champId,
      row,
      col,
      role,
      targetStars: 2,
      items: champ?.recommendedItems.slice(0, 3) ?? [],
      altItems: [],
    };
  });

  const lead = catalog.resolveChampion(decoded.championIds[0]);
  return {
    id: `custom-code-${Date.now()}`,
    name: customName?.trim() || `Team Planner (${lead?.name.vi ?? decoded.setTag})`,
    isCustom: true,
    tier: 'A',
    playstyle: 'standard',
    difficulty: 'medium',
    stages: {
      final: {
        targetLevel: Math.max(4, Math.min(10, units.length)),
        units,
      },
    },
    coreItems: units.flatMap((u) => u.items).slice(0, 5),
    recommendedAugments: [],
    neededEmblems: [],
    positioningNotes: `Imported from Team Planner code (${decoded.setTag}).`,
    levelingGuide: '',
  };
}
