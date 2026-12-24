from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class _ScalarSlot:
    value: Any = None
    miss_streak: int = 0


@dataclass
class TemporalPersistenceFilter:
    """
    2-tick hold persistence layer (inspired by TFTSense crates/fusion):
    Preserves valid HUD & Shop readings across 1-2 transient None/blur ticks
    when match context has not changed, preventing overlay flicker.
    """

    max_hold_ticks: int = 2
    scalars: dict[str, _ScalarSlot] = field(default_factory=dict)
    shop_slots: dict[int, _ScalarSlot] = field(default_factory=dict)

    def reset(self) -> None:
        self.scalars.clear()
        self.shop_slots.clear()

    def update_scalar(self, key: str, value: Any, context_changed: bool = False) -> Any:
        slot = self.scalars.setdefault(key, _ScalarSlot())
        if context_changed:
            slot.value = value
            slot.miss_streak = 0 if value is not None else self.max_hold_ticks + 1
            return value

        if value is not None:
            slot.value = value
            slot.miss_streak = 0
            return value

        slot.miss_streak += 1
        if slot.miss_streak <= self.max_hold_ticks and slot.value is not None:
            return slot.value
        slot.value = None
        return None

    def update_shop(
        self,
        slots: list[dict[str, Any]],
        context_changed: bool = False,
        gate_passed: bool = True,
    ) -> list[dict[str, Any]]:
        if not gate_passed:
            # Gutter Gate rejected frame (e.g. Esc menu): hold briefly up to max_hold_ticks, then preserve empty
            held: list[dict[str, Any]] = []
            for idx in range(5):
                state = self.shop_slots.setdefault(idx, _ScalarSlot())
                state.miss_streak += 1
                if not context_changed and state.miss_streak <= self.max_hold_ticks and state.value is not None:
                    held.append(dict(state.value))
                else:
                    state.value = None
                    held.append({"slotIndex": idx, "championId": None, "sold": True, "confidence": 0.0, "cost": None})
            return held

        out: list[dict[str, Any]] = []
        for s in slots:
            idx = int(s.get("slotIndex", len(out)))
            state = self.shop_slots.setdefault(idx, _ScalarSlot())
            sold = bool(s.get("sold", False))
            champ_id = s.get("championId")

            if context_changed:
                state.value = dict(s) if (champ_id or sold) else None
                state.miss_streak = 0
                out.append(dict(s))
                continue

            if champ_id or sold:
                state.value = dict(s)
                state.miss_streak = 0
                out.append(dict(s))
            else:
                state.miss_streak += 1
                if state.miss_streak <= self.max_hold_ticks and state.value is not None:
                    out.append(dict(state.value))
                else:
                    state.value = None
                    out.append(dict(s))
        return out


def compute_board_confidence(
    stage_valid: bool,
    gold_valid: bool,
    level_valid: bool,
    gutter_passed: bool,
    shop_slots: list[dict[str, Any]],
) -> tuple[float, bool]:
    """Compute overall frame reliability (0..1) and needsSync flag for Trainer logging."""
    score = 0.0
    if stage_valid:
        score += 0.30
    if gold_valid:
        score += 0.25
    if level_valid:
        score += 0.15
    if gutter_passed:
        score += 0.15
    recognized_or_sold = sum(1 for s in shop_slots if s.get("championId") or s.get("sold"))
    if shop_slots:
        score += 0.15 * (recognized_or_sold / max(1, len(shop_slots)))
    score = round(min(1.0, max(0.0, score)), 3)
    needs_sync = (not stage_valid) or (not gold_valid) or score < 0.65
    return score, needs_sync
