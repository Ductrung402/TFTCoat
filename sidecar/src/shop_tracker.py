from __future__ import annotations

from dataclasses import dataclass


@dataclass
class OwnedUnitEntry:
    count: int
    stars: int
    source: str  # "shop_tracker" | "manual" | "simulator"


def _stars_for_count(count: int) -> int:
    if count >= 9:
        return 3
    if count >= 3:
        return 2
    if count >= 1:
        return 1
    return 0


class ShopPurchaseTracker:
    """
    Infers player's ownedUnits strictly from Shop ROI slot changes + player gold delta.
    Allows direct manual overrides (+/-) and resets when board state shifts from carousel/loot orbs.
    """

    def __init__(self, cost_lookup: dict[str, int] | None = None) -> None:
        self.cost_lookup: dict[str, int] = dict(cost_lookup or {})
        self.owned_units: dict[str, OwnedUnitEntry] = {}
        self.prev_shop: list[dict[str, object]] = []
        self.prev_gold: int | None = None
        self.prev_stage: str = ""

    def set_cost_lookup(self, cost_lookup: dict[str, int]) -> None:
        self.cost_lookup = dict(cost_lookup)

    def reset_all(self) -> None:
        self.owned_units.clear()

    def manual_override(self, champion_id: str, delta: int) -> dict[str, dict[str, object]]:
        cur = self.owned_units.get(champion_id)
        new_count = max(0, (cur.count if cur else 0) + int(delta))
        if new_count == 0:
            self.owned_units.pop(champion_id, None)
        else:
            self.owned_units[champion_id] = OwnedUnitEntry(
                count=new_count,
                stars=_stars_for_count(new_count),
                source="manual",
            )
        return self.to_dict()

    def feed_shop_snapshot(
        self,
        stage: str,
        gold: int,
        shop_slots: list[dict[str, object]],
        trigger: str = "heartbeat",
    ) -> list[str]:
        purchased_ids: list[str] = []
        same_stage = (self.prev_stage == "" or self.prev_stage == stage)
        gold_delta = (self.prev_gold - gold) if (self.prev_gold is not None and same_stage) else 0

        # Ignore pure reroll ('key_d', gold_delta==2 with all new slots) or XP buy ('key_f', gold_delta==4)
        if (
            self.prev_shop
            and len(self.prev_shop) == len(shop_slots)
            and trigger not in ("key_d", "key_f")
            and gold_delta >= 1
        ):
            # Look for slots that went from occupied (sold=False) to empty/sold (sold=True)
            candidates: list[tuple[int, str, int]] = []
            for prev_slot, cur_slot in zip(self.prev_shop, shop_slots):
                prev_champ = prev_slot.get("championId")
                prev_sold = bool(prev_slot.get("sold", False))
                cur_sold = bool(cur_slot.get("sold", False))
                cur_champ = cur_slot.get("championId")
                if prev_champ and not prev_sold and (cur_sold or not cur_champ):
                    cid = str(prev_champ)
                    cost = self.cost_lookup.get(cid, 1)
                    candidates.append((int(cur_slot.get("slotIndex", 0)), cid, cost))

            remaining_gold = gold_delta
            for _idx, cid, cost in candidates:
                if remaining_gold >= cost:
                    remaining_gold -= cost
                    cur = self.owned_units.get(cid)
                    next_count = (cur.count if cur else 0) + 1
                    self.owned_units[cid] = OwnedUnitEntry(
                        count=next_count,
                        stars=_stars_for_count(next_count),
                        source="shop_tracker",
                    )
                    purchased_ids.append(cid)

        self.prev_shop = [dict(s) for s in shop_slots]
        self.prev_gold = int(gold)
        self.prev_stage = stage
        return purchased_ids

    def to_dict(self) -> dict[str, dict[str, object]]:
        return {
            cid: {"count": entry.count, "stars": entry.stars, "source": entry.source}
            for cid, entry in self.owned_units.items()
        }
