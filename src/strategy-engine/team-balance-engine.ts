import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { CompTemplate, LiveMatchState } from '@core/schemas';
import { selectCompStageTab } from './stage-tabs';

export interface TeamBalanceResult {
  ready: boolean;
  unitCount: number;
  tankShare: number;
  offenseShare: number;
  status: 'balanced' | 'low-tank' | 'low-damage' | 'insufficient-units';
  message: string;
}

function scoreUnits(
  units: Array<{ championId: string; stars: number; items: string[] }>,
  catalog: StaticCatalog,
): { tankShare: number; offenseShare: number } {
  let tankScore = 0;
  let offenseScore = 0;

  for (const unit of units) {
    const champ = catalog.resolveChampion(unit.championId);
    const starScale = unit.stars >= 3 ? 1.5 : unit.stars === 2 ? 1.2 : 1.0;

    let baseTankWeight = 0;
    if (champ?.role === 'Tank') baseTankWeight = 1.0;
    else if (champ?.role === 'Fighter') baseTankWeight = 0.5;
    else if (champ?.role === 'Specialist') baseTankWeight = 0.25;

    let itemTankMod = 0;
    let itemOffenseMod = 0;
    for (const rawItem of unit.items) {
      const item = catalog.resolveItem(rawItem);
      if (!item) continue;
      if (item.roleAffinity.includes('tank')) itemTankMod += 0.2;
      if (item.roleAffinity.some((r) => r === 'ad' || r === 'ap' || r === 'as')) itemOffenseMod += 0.2;
    }

    tankScore += (baseTankWeight + itemTankMod) * starScale;
    offenseScore += (1 - baseTankWeight + itemOffenseMod) * starScale;
  }

  const total = Math.max(0.001, tankScore + offenseScore);
  const tankShare = Number((tankScore / total).toFixed(3));
  const offenseShare = Number((1 - tankShare).toFixed(3));
  return { tankShare, offenseShare };
}

export function evaluateBoardBalance(
  units: Array<{ championId: string; stars?: number; items?: string[] }>,
  catalog: StaticCatalog,
): { tankShare: number; offenseShare: number; status: 'balanced' | 'low-tank' | 'low-dame' } {
  const { tankShare, offenseShare } = scoreUnits(
    units.map((u) => ({
      championId: u.championId,
      stars: u.stars ?? 1,
      items: u.items ?? [],
    })),
    catalog,
  );
  const status: 'balanced' | 'low-tank' | 'low-dame' =
    tankShare < 0.35 ? 'low-tank' : tankShare > 0.65 ? 'low-dame' : 'balanced';
  return { tankShare, offenseShare, status };
}

export function evaluateTeamBalance(
  state: LiveMatchState,
  catalog: StaticCatalog,
  pinnedComp: CompTemplate | null = null,
): TeamBalanceResult {
  let sourceUnits: Array<{ championId: string; stars: number; items: string[] }> = state.board;
  let modeSuffix = '';

  if (sourceUnits.length < 3) {
    const ownedEntries = Object.entries(state.ownedUnits);
    if (ownedEntries.length >= 3) {
      sourceUnits = ownedEntries
        .slice(0, Math.max(3, state.player.level))
        .map(([championId, info]) => ({ championId, stars: info.stars, items: [] }));
      modeSuffix = ' (tướng đã mua)';
    } else if (pinnedComp) {
      const tab = selectCompStageTab(state.stage, state.player.level, pinnedComp);
      const plan = pinnedComp.stages[tab] ?? pinnedComp.stages.final;
      if (plan.units.length >= 3) {
        sourceUnits = plan.units.map((u) => ({
          championId: u.championId,
          stars: u.targetStars,
          items: u.items,
        }));
        modeSuffix = ' (theo bài ghim)';
      }
    }
  }

  if (sourceUnits.length < 3) {
    return {
      ready: false,
      unitCount: sourceUnits.length,
      tankShare: 0.5,
      offenseShare: 0.5,
      status: 'insufficient-units',
      message: 'Cần tối thiểu 3 tướng trên sân',
    };
  }

  const { tankShare, offenseShare } = scoreUnits(sourceUnits, catalog);

  if (tankShare < 0.35) {
    return {
      ready: true,
      unitCount: sourceUnits.length,
      tankShare,
      offenseShare,
      status: 'low-tank',
      message: `Thiếu chống chịu${modeSuffix}`,
    };
  }

  if (tankShare > 0.65) {
    return {
      ready: true,
      unitCount: sourceUnits.length,
      tankShare,
      offenseShare,
      status: 'low-damage',
      message: `Thiếu sát thương${modeSuffix}`,
    };
  }

  return {
    ready: true,
    unitCount: sourceUnits.length,
    tankShare,
    offenseShare,
    status: 'balanced',
    message: `Đội hình cân bằng${modeSuffix}`,
  };
}
