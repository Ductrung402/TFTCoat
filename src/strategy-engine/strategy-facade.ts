import type { StaticCatalog } from '@core/catalog/static-catalog';
import type { AiInferenceMode, AppConfig, CompTemplate, LiveMatchState, TierRank } from '@core/schemas';
import { buildMatchFeatureVector, type MatchFeatureVector } from './ai-features';
import { LocalAiOrchestrator, type ILocalGameplanModel, type LocalGameplanOutput } from './local-ai';
import {
  evaluateArmoryChoices,
  evaluateCarouselOffers,
  type ArmoryChoiceRank,
  type CarouselPriority,
} from './armory-carousel-engine';
import { evaluateCraftSuggestions, type CraftEvaluation } from './craft-engine';
import { evaluateEarlyGuide, type EarlyFormationMatch } from './early-guide-engine';
import { evaluateFlexPivot, type FlexPivotRecommendation } from './flex-engine';
import {
  evaluateSetMechanics,
  type SetMechanicsOptions,
  type SetMechanicsStatus,
} from './set-mechanics-engine';
import { evaluateShopSuggestions, type ShopSlotMark } from './shop-suggest-engine';
import { selectCompStageTab, type CompStageTab } from './stage-tabs';
import { evaluateStreakAlert, type StreakAlertResult } from './streak-engine';
import { evaluateTeamBalance, type TeamBalanceResult } from './team-balance-engine';

export interface AugmentOfferSuggestion {
  augmentId: string;
  name: string;
  tier: TierRank;
  rarity: 'silver' | 'gold' | 'prismatic';
  isCompSpecific: boolean;
  confidence: number;
  source: 'onnx' | 'ocr' | 'simulator';
  stats: {
    avgPlacement: number;
    top4Rate: number;
    winRate: number;
    pickRate: number;
  };
}

const FALLBACK_AUGMENT_STATS: Record<
  TierRank,
  { avgPlacement: number; top4Rate: number; winRate: number; pickRate: number }
> = {
  S: { avgPlacement: 4.05, top4Rate: 0.58, winRate: 0.16, pickRate: 0.14 },
  A: { avgPlacement: 4.28, top4Rate: 0.54, winRate: 0.13, pickRate: 0.11 },
  B: { avgPlacement: 4.52, top4Rate: 0.49, winRate: 0.1, pickRate: 0.08 },
  C: { avgPlacement: 4.78, top4Rate: 0.44, winRate: 0.08, pickRate: 0.05 },
};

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
  features: MatchFeatureVector;
  localGameplan: LocalGameplanOutput;
}

export function evaluateAllStrategies(
  state: LiveMatchState,
  pinnedComp: CompTemplate | null,
  catalog: StaticCatalog,
  config: Pick<AppConfig, 'features'> & { aiMode?: AiInferenceMode },
  localModel?: ILocalGameplanModel,
  tacticalOpts?: SetMechanicsOptions,
): StrategyOutput {
  const stageTab = selectCompStageTab(state.stage, state.player.level, pinnedComp);
  const setMechanics = evaluateSetMechanics(state, catalog, pinnedComp, tacticalOpts);
  const shopMarks = evaluateShopSuggestions(state, pinnedComp, catalog, {
    skipTwoStar: config.features.shopSkipTwoStar,
    earlyStageLock: true,
    smeechWantedIds: tacticalOpts?.smeechTargetActive
      ? setMechanics.smeechUnlock.recommendedBuyIds
      : undefined,
  });
  const craft = evaluateCraftSuggestions(state, pinnedComp, catalog);

  const augmentOffers: AugmentOfferSuggestion[] = state.augments.offered.map((offer) => {
    const aug = catalog.resolveAugment(offer.augmentId);
    if (!aug) {
      return {
        augmentId: offer.augmentId,
        name: offer.augmentId,
        tier: 'B',
        rarity: 'gold',
        isCompSpecific: false,
        confidence: offer.confidence,
        source: offer.source,
        stats: FALLBACK_AUGMENT_STATS.B,
      };
    }
    const compRank = pinnedComp ? aug.compTiers[pinnedComp.id] : undefined;
    const tier = compRank ?? aug.globalTier;
    return {
      augmentId: aug.id,
      name: aug.name.vi,
      tier,
      rarity: aug.rarity,
      isCompSpecific: Boolean(compRank),
      confidence: offer.confidence,
      source: offer.source,
      stats: aug.stats ?? FALLBACK_AUGMENT_STATS[tier],
    };
  });

  const armoryRanks = evaluateArmoryChoices(state.armoryChoices, state, pinnedComp, catalog);
  const carousel = evaluateCarouselOffers(state, pinnedComp, catalog);
  const balance = evaluateTeamBalance(state, catalog, pinnedComp);
  const streak = evaluateStreakAlert(state);
  const flex = evaluateFlexPivot(state, pinnedComp, catalog);
  const earlyGuide = evaluateEarlyGuide(state, catalog);
  const features = buildMatchFeatureVector(state, pinnedComp, catalog);
  const orchestrator = new LocalAiOrchestrator(localModel);
  const localGameplan = orchestrator.evaluate(features, config.aiMode ?? 'heuristic-only');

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
    features,
    localGameplan,
  };
}
