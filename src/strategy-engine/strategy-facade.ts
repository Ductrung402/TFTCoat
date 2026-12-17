import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { AppConfig, CompTemplate, LiveMatchState, TierRank } from '@core/schemas';
import {
  evaluateArmoryChoices,
  evaluateCarouselOffers,
  type ArmoryChoiceRank,
  type CarouselPriority,
} from './armory-carousel-engine';
import { evaluateCraftSuggestions, type CraftEvaluation } from './craft-engine';
import { evaluateEarlyGuide, type EarlyFormationMatch } from './early-guide-engine';
import { evaluateFlexPivot, type FlexPivotRecommendation } from './flex-engine';
import { evaluateSetMechanics, type SetMechanicsStatus } from './set-mechanics-engine';
import { evaluateShopSuggestions, type ShopSlotMark } from './shop-suggest-engine';
import { selectCompStageTab, type CompStageTab } from './stage-tabs';
import { evaluateStreakAlert, type StreakAlertResult } from './streak-engine';
import { evaluateTeamBalance, type TeamBalanceResult } from './team-balance-engine';

export interface AugmentOfferSuggestion {
  augmentId: string;
  name: string;
  tier: TierRank;
  isCompSpecific: boolean;
  confidence: number;
  source: 'onnx' | 'ocr' | 'simulator';
}

export interface StrategyOutput {
  stageTab: CompStageTab;
  shopMarks: ShopSlotMark[];
  craft: CraftEvaluation;
  augmentOffers: AugmentOfferSuggestion[];
  armoryRanks: ArmoryChoiceRank[];
  carousel: CarouselPriority;
  balance: TeamBalanceResult;
  streak: StreakAlertResult;
  flex: FlexPivotRecommendation;
  earlyGuide: EarlyFormationMatch[];
  setMechanics: SetMechanicsStatus;
}

export function evaluateAllStrategies(
  state: LiveMatchState,
  pinnedComp: CompTemplate | null,
  catalog: StaticCatalog,
  config: Pick<AppConfig, 'features'>,
): StrategyOutput {
  const stageTab = selectCompStageTab(state.stage, state.player.level, pinnedComp);
  const shopMarks = evaluateShopSuggestions(state, pinnedComp, catalog, {
    skipTwoStar: config.features.shopSkipTwoStar,
    earlyStageLock: true,
  });
  const craft = evaluateCraftSuggestions(state, pinnedComp, catalog);

  const augmentOffers: AugmentOfferSuggestion[] = state.augments.offered.map((offer) => {
    const aug = catalog.resolveAugment(offer.augmentId);
    if (!aug) {
      return {
        augmentId: offer.augmentId,
        name: offer.augmentId,
        tier: 'B',
        isCompSpecific: false,
        confidence: offer.confidence,
        source: offer.source,
      };
    }
    const compRank = pinnedComp ? aug.compTiers[pinnedComp.id] : undefined;
    return {
      augmentId: aug.id,
      name: aug.name.vi,
      tier: compRank ?? aug.globalTier,
      isCompSpecific: Boolean(compRank),
      confidence: offer.confidence,
      source: offer.source,
    };
  });

  const armoryRanks = evaluateArmoryChoices(state.armoryChoices, state, pinnedComp, catalog);
  const carousel = evaluateCarouselOffers(state, pinnedComp, catalog);
  const balance = evaluateTeamBalance(state, catalog);
  const streak = evaluateStreakAlert(state);
  const flex = evaluateFlexPivot(state, pinnedComp, catalog);
  const earlyGuide = evaluateEarlyGuide(state, catalog);
  const setMechanics = evaluateSetMechanics(state, catalog);

  return {
    stageTab,
    shopMarks,
    craft,
    augmentOffers,
    armoryRanks,
    carousel,
    balance,
    streak,
    flex,
    earlyGuide,
    setMechanics,
  };
}
