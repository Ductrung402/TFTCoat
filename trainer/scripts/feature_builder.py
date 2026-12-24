from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]

SCHEMA_VERSION = "v1.1"
BASE_STAGE_DMG: tuple[int, ...] = (2, 5, 8, 10, 12, 17)

LEVEL_XP_TABLE: dict[int, int] = {
    1: 2,
    2: 2,
    3: 6,
    4: 10,
    5: 20,
    6: 36,
    7: 48,
    8: 68,
    9: 84,
    10: 0,
}

FEATURE_NAMES_V1_1: list[str] = [
    "stage_major",
    "stage_minor",
    "hp_norm",
    "gold",
    "interest_tier",
    "idle_gold",
    "level",
    "xp_to_next",
    "streak_signed",
    "losses_remaining",
    "shop_avg_cost",
    "shop_high_cost_cnt",
    "shop_slots_open",
    "hp_trend_recent",
    "component_count",
    "completed_items_count",
    "emblem_count",
    "has_antiheal",
    "has_shred_sunder",
    "aug_econ_cnt",
    "aug_combat_cnt",
    "aug_item_cnt",
    "top_comp_fit",
    "comp_fit_gap",
]

GAMEPLAN_CLASSES: list[str] = [
    "TEMPO_PUSH",
    "FAST_8_ECON",
    "REROLL_CARRY",
    "STABILIZE_ROLL_DOWN",
    "LOSS_STREAK_OPEN",
    "FLEX_PIVOT",
]

_ANTI_HEAL_RE = re.compile(
    r"(Morellonomicon|Sunfire|RedBuff|Giáp Lửa|Quỷ Thư|Bùa Đỏ)",
    re.IGNORECASE,
)
_SHRED_RE = re.compile(
    r"(LastWhisper|Evenshroud|IonicSpark|StatikkShiv|VoidStaff|Cung Xanh|Giáp Vai|Nỏ Sét|Dao Điện|Trượng Hư Vô)",
    re.IGNORECASE,
)
_ECON_AUG_RE = re.compile(
    r"(Rich|Gold|Trade|Level|Patience|Spoils|Econ|Hustler|Slammin|Cluttered|Lợi Tức|Kinh Tế|Vàng|Thăng Cấp|Tài Phú)",
    re.IGNORECASE,
)
_ITEM_AUG_RE = re.compile(
    r"(GrabBag|Pandora|Artifact|Component|Anvil|Item|Forged|Buried|Túi Đồ|Rèn|Trang Bị|Kho Báu)",
    re.IGNORECASE,
)


@lru_cache(maxsize=1)
def load_catalog_and_meta() -> tuple[dict[str, dict[str, Any]], list[dict[str, Any]], dict[str, str]]:
    """
    Load local StaticCatalog (resources/meta-cache/static-catalog.json),
    MetaSnapshot comps (data/meta-snapshot.json), and augment Vietnamese/ID map.
    """
    item_meta: dict[str, dict[str, Any]] = {}
    comps_meta: list[dict[str, Any]] = []
    aug_names: dict[str, str] = {}

    cat_path = REPO_ROOT / "resources" / "meta-cache" / "static-catalog.json"
    if cat_path.exists():
        try:
            cat = json.loads(cat_path.read_text(encoding="utf-8"))
            for it in cat.get("items", []):
                iid = str(it.get("id") or "").strip()
                if not iid:
                    continue
                item_meta[iid] = {
                    "category": str(it.get("category") or "component"),
                    "components": list(it.get("components") or []),
                    "label": f"{iid} {(it.get('name') or {}).get('vi', '')} {(it.get('name') or {}).get('en', '')}",
                }
        except Exception:
            pass

    meta_path = REPO_ROOT / "data" / "meta-snapshot.json"
    if meta_path.exists():
        try:
            snap = json.loads(meta_path.read_text(encoding="utf-8"))
            for comp in snap.get("comps", []):
                target_items: set[str] = set(str(x) for x in (comp.get("coreItems") or []))
                core_champs: set[str] = set()
                for st_key in ("early", "mid", "final"):
                    st_obj = (comp.get("stages") or {}).get(st_key) or {}
                    for u in st_obj.get("units", []):
                        cid = str(u.get("championId") or "")
                        if cid:
                            core_champs.add(cid)
                        for x in u.get("items") or []:
                            target_items.add(str(x))
                comps_meta.append(
                    {
                        "id": str(comp.get("id") or ""),
                        "targetItems": target_items,
                        "coreChamps": core_champs,
                    }
                )
            for aug in snap.get("augments", []):
                aid = str(aug.get("id") or "")
                if aid:
                    names_obj = aug.get("name") or {}
                    aug_names[aid] = f"{aid} {names_obj.get('en', '')} {names_obj.get('vi', '')}"
        except Exception:
            pass

    aug_vi_path = REPO_ROOT / "models" / "augment_names_vi.json"
    if aug_vi_path.exists():
        try:
            raw_vi = json.loads(aug_vi_path.read_text(encoding="utf-8"))
            for aid, vname in raw_vi.items():
                aug_names[str(aid)] = f"{aid} {aug_names.get(str(aid), '')} {vname}".strip()
        except Exception:
            pass

    return item_meta, comps_meta, aug_names


def classify_item_category(item_id: str, item_meta: dict[str, dict[str, Any]] | None = None) -> str:
    meta = (item_meta if item_meta is not None else load_catalog_and_meta()[0]).get(item_id)
    if meta:
        cat = meta["category"]
        if cat == "component":
            return "component"
        if cat == "emblem":
            return "emblem"
        if cat in ("completed", "radiant", "artifact"):
            return "completed"
    if "Emblem" in item_id:
        return "emblem"
    return "completed" if ("_" in item_id and item_id.startswith("DA_")) else "component"


def classify_augment_group(aug_id: str, aug_names: dict[str, str] | None = None) -> str:
    lookup = aug_names if aug_names is not None else load_catalog_and_meta()[2]
    desc = f"{aug_id} {lookup.get(aug_id, '')}"
    if _ECON_AUG_RE.search(desc):
        return "econ"
    if _ITEM_AUG_RE.search(desc):
        return "item"
    return "combat"


def parse_stage(stage: str) -> tuple[int, int]:
    m = re.match(r"^\s*(\d+)-(\d+)\s*$", str(stage or ""))
    if not m:
        return (2, 1)
    return (max(1, int(m.group(1))), max(1, min(7, int(m.group(2)))))


def get_base_stage_damage(stage_major: int) -> int:
    if stage_major <= 2:
        return BASE_STAGE_DMG[0]
    if stage_major == 3:
        return BASE_STAGE_DMG[1]
    if stage_major == 4:
        return BASE_STAGE_DMG[2]
    if stage_major == 5:
        return BASE_STAGE_DMG[3]
    if stage_major == 6:
        return BASE_STAGE_DMG[4]
    return BASE_STAGE_DMG[5]


def estimate_approx_survivors(stage_major: int) -> int:
    if stage_major <= 2:
        return 2
    if stage_major == 3:
        return 3
    if stage_major == 4:
        return 4
    return 5


def compute_losses_remaining(hp: float, stage_major: int, approx_survivors: int | None = None) -> float:
    surv = estimate_approx_survivors(stage_major) if approx_survivors is None else max(0, int(approx_survivors))
    dmg = max(1, get_base_stage_damage(stage_major) + surv)
    return round(max(0.0, float(hp)) / float(dmg), 2)


def _compute_meta_fit_scores(
    observed_items: set[str],
    shop_champ_ids: set[str],
    comps_meta: list[dict[str, Any]],
) -> tuple[float, float]:
    if not comps_meta or (not observed_items and not shop_champ_ids):
        return (0.0, 0.0)
    scores: list[float] = []
    for comp in comps_meta:
        targets: set[str] = comp["targetItems"]
        champs: set[str] = comp["coreChamps"]
        item_hits = len(observed_items & targets)
        champ_hits = len(shop_champ_ids & champs)
        item_ratio = item_hits / max(1.0, float(min(6, len(targets))))
        champ_ratio = champ_hits / max(1.0, float(min(4, len(champs))))
        scores.append(min(1.0, 0.72 * item_ratio + 0.28 * champ_ratio))
    scores.sort(reverse=True)
    top1 = round(scores[0], 4)
    top2 = round(scores[1], 4) if len(scores) > 1 else 0.0
    return (top1, round(top1 - top2, 4))


def build_feature_dict(snapshot: dict[str, Any]) -> dict[str, float]:
    item_meta, comps_meta, aug_names = load_catalog_and_meta()
    stage_major, stage_minor = parse_stage(str(snapshot.get("stage", "2-1")))
    hp = max(0.0, min(100.0, float(snapshot.get("hp", 100.0) if snapshot.get("hp") is not None else 100.0)))
    gold = max(0.0, float(snapshot.get("gold", 0.0) or 0.0))
    level = max(1, min(10, int(snapshot.get("level", 1) or 1)))

    xp = snapshot.get("xp")
    if isinstance(xp, dict) and xp.get("max") is not None and xp.get("current") is not None:
        xp_to_next = max(0.0, float(xp["max"]) - float(xp["current"]))
    elif snapshot.get("xp_to_next") is not None:
        xp_to_next = max(0.0, float(snapshot["xp_to_next"]))
    else:
        xp_to_next = float(LEVEL_XP_TABLE.get(level, 0))

    if snapshot.get("streak_signed") is not None:
        streak_signed = float(snapshot["streak_signed"])
    else:
        streak_signed = float(snapshot.get("win_streak", 0) or 0) - float(snapshot.get("loss_streak", 0) or 0)

    interest_tier = min(5.0, float(int(gold) // 10))
    idle_gold = float(int(gold) % 10)
    losses_remaining = float(snapshot.get("losses_remaining") or compute_losses_remaining(hp, stage_major))

    # Observed shop signals (no hardcoded board constants)
    shop = snapshot.get("shop") or []
    valid_slots = [s for s in shop if isinstance(s, dict) and s.get("championId")]
    shop_costs = [float(s["cost"]) for s in valid_slots if s.get("cost") is not None]
    shop_avg_cost = round(sum(shop_costs) / len(shop_costs), 4) if shop_costs else 0.0
    shop_high_cost_cnt = float(sum(1 for c in shop_costs if c >= 4.0))
    shop_slots_open = float(len(valid_slots))
    shop_champ_ids = {str(s["championId"]) for s in valid_slots}

    hp_trend_recent = float(snapshot.get("hp_trend_recent", 0.0) or 0.0)

    # Item bench + accumulated match completed/emblem items via StaticCatalog
    item_bench = snapshot.get("item_bench") or snapshot.get("itemBench") or []
    component_count = 0.0
    completed_count = 0.0
    emblem_count = 0.0
    observed_items: set[str] = set()

    for entry in item_bench:
        if not isinstance(entry, dict):
            continue
        iid = str(entry.get("itemId") or "").strip()
        if not iid:
            continue
        cnt = float(max(1, int(entry.get("count", 1) or 1)))
        observed_items.add(iid)
        cat = classify_item_category(iid, item_meta)
        if cat == "component":
            component_count += cnt
        elif cat == "emblem":
            emblem_count += cnt
        else:
            completed_count += cnt

    # Also include match-accumulated crafted/equipped items carried from earlier rounds if provided
    for iid in snapshot.get("seen_match_items") or []:
        sid = str(iid).strip()
        if sid:
            observed_items.add(sid)

    all_labels = [
        str((item_meta.get(iid) or {}).get("label", iid))
        for iid in observed_items
    ]
    has_antiheal = 1.0 if (snapshot.get("has_antiheal") or any(_ANTI_HEAL_RE.search(lb) for lb in all_labels)) else 0.0
    has_shred = 1.0 if (snapshot.get("has_shred_sunder") or any(_SHRED_RE.search(lb) for lb in all_labels)) else 0.0

    # Augment tracking across rounds
    if any(snapshot.get(k) is not None for k in ("aug_econ_cnt", "aug_combat_cnt", "aug_item_cnt")):
        aug_econ_cnt = float(snapshot.get("aug_econ_cnt", 0) or 0)
        aug_combat_cnt = float(snapshot.get("aug_combat_cnt", 0) or 0)
        aug_item_cnt = float(snapshot.get("aug_item_cnt", 0) or 0)
    else:
        aug_econ_cnt = 0.0
        aug_combat_cnt = 0.0
        aug_item_cnt = 0.0
        for aid in snapshot.get("tracked_augments") or []:
            grp = classify_augment_group(str(aid), aug_names)
            if grp == "econ":
                aug_econ_cnt += 1.0
            elif grp == "item":
                aug_item_cnt += 1.0
            else:
                aug_combat_cnt += 1.0

    top_comp_fit, comp_fit_gap = _compute_meta_fit_scores(observed_items, shop_champ_ids, comps_meta)
    if snapshot.get("top_comp_fit") is not None:
        top_comp_fit = float(snapshot["top_comp_fit"])
    if snapshot.get("comp_fit_gap") is not None:
        comp_fit_gap = float(snapshot["comp_fit_gap"])

    return {
        "stage_major": float(stage_major),
        "stage_minor": float(stage_minor),
        "hp_norm": round(hp / 100.0, 4),
        "gold": gold,
        "interest_tier": interest_tier,
        "idle_gold": idle_gold,
        "level": float(level),
        "xp_to_next": xp_to_next,
        "streak_signed": streak_signed,
        "losses_remaining": losses_remaining,
        "shop_avg_cost": shop_avg_cost,
        "shop_high_cost_cnt": shop_high_cost_cnt,
        "shop_slots_open": shop_slots_open,
        "hp_trend_recent": round(hp_trend_recent, 2),
        "component_count": component_count,
        "completed_items_count": completed_count,
        "emblem_count": emblem_count,
        "has_antiheal": has_antiheal,
        "has_shred_sunder": has_shred,
        "aug_econ_cnt": aug_econ_cnt,
        "aug_combat_cnt": aug_combat_cnt,
        "aug_item_cnt": aug_item_cnt,
        "top_comp_fit": round(top_comp_fit, 4),
        "comp_fit_gap": round(comp_fit_gap, 4),
    }


def build_feature_vector(snapshot: dict[str, Any]) -> np.ndarray:
    """Return ordered float32[24] vector matching TFTCoat TypeScript FEATURE_NAMES_V1_1."""
    d = build_feature_dict(snapshot)
    vec = np.array([float(d[name]) for name in FEATURE_NAMES_V1_1], dtype=np.float32)
    return np.nan_to_num(vec, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)
