"""Pydantic v2 models matching TFTCoat Zod schemas 1-to-1."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

TierRank = Literal["S", "A", "B", "C"]
UnitRole = Literal["carry", "tank", "support", "flex"]
PlaystyleType = Literal[
    "fast-8",
    "fast-9",
    "reroll-1",
    "reroll-2",
    "reroll-3",
    "standard",
    "flex",
]
DifficultyType = Literal["easy", "medium", "hard"]
AugmentRarity = Literal["silver", "gold", "prismatic"]


class LocalizedText(BaseModel):
    model_config = ConfigDict(extra="forbid")

    vi: str
    en: str


class UnitPlacement(BaseModel):
    model_config = ConfigDict(extra="forbid")

    championId: str = Field(min_length=1)
    row: int = Field(ge=0, le=3)
    col: int = Field(ge=0, le=6)
    role: UnitRole = "flex"
    targetStars: int = Field(default=2, ge=1, le=3)
    items: list[str] = Field(default_factory=list, max_length=3)
    altItems: list[str] = Field(default_factory=list)


class BoardPlan(BaseModel):
    model_config = ConfigDict(extra="forbid")

    targetLevel: int = Field(ge=3, le=10)
    units: list[UnitPlacement] = Field(default_factory=list)


class CompStats(BaseModel):
    model_config = ConfigDict(extra="forbid")

    avgPlacement: float
    top4Rate: float
    winRate: float
    pickRate: float


class CompStages(BaseModel):
    model_config = ConfigDict(extra="forbid")

    early: Optional[BoardPlan] = None
    mid: Optional[BoardPlan] = None
    final: BoardPlan


class CompTemplate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    isCustom: bool = False
    tier: TierRank
    playstyle: PlaystyleType
    difficulty: DifficultyType = "medium"
    stats: Optional[CompStats] = None
    stages: CompStages
    coreItems: list[str] = Field(default_factory=list)
    recommendedAugments: list[str] = Field(default_factory=list)
    neededEmblems: list[str] = Field(default_factory=list)
    positioningNotes: str = ""
    levelingGuide: str = ""


class AugmentStats(BaseModel):
    model_config = ConfigDict(extra="forbid")

    avgPlacement: float
    pickRate: float
    top4Rate: float
    winRate: float


class AugmentTierEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1)
    aliases: list[str] = Field(default_factory=list)
    name: LocalizedText
    rarity: AugmentRarity
    globalTier: TierRank
    compTiers: dict[str, TierRank] = Field(default_factory=dict)
    stats: Optional[AugmentStats] = None


class ItemTierEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1)
    name: LocalizedText
    tier: TierRank
    category: str = "completed"
    usageCount: int = Field(default=0, ge=0)


class EarlyFormation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    targetStage: str = "2-1..3-2"
    holderChampionId: str = Field(min_length=1)
    targetCarryIds: list[str] = Field(default_factory=list)
    units: list[UnitPlacement] = Field(default_factory=list)
    notes: str = ""


class MetaSnapshot(BaseModel):
    model_config = ConfigDict(extra="ignore")

    patch: str = Field(min_length=1)
    updatedAt: str = Field(min_length=1)
    syncedAt: int = Field(ge=0)
    source: str = "coachingtft-public"
    comps: list[CompTemplate] = Field(default_factory=list)
    augments: list[AugmentTierEntry] = Field(default_factory=list)
    itemTiers: list[ItemTierEntry] = Field(default_factory=list)
    earlyFormations: list[EarlyFormation] = Field(default_factory=list)
