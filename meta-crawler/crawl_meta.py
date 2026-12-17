"""Polite Crawl4AI + Pydantic v2 pipeline for TFTCoat meta-snapshot.json."""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import random
import re
import sys

os.environ.setdefault("CRAWL4AI_NO_CLOUD_NOTICE", "1")
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from crawl4ai import AsyncWebCrawler, BrowserConfig, CacheMode, CrawlerRunConfig
from crawl4ai.extraction_strategy import JsonCssExtractionStrategy

from cdragon_mapper import CDragonMapper, normalize_compact
from models import (
    AugmentRarity,
    AugmentTierEntry,
    BoardPlan,
    CompStages,
    CompStats,
    CompTemplate,
    DifficultyType,
    EarlyFormation,
    ItemTierEntry,
    LocalizedText,
    MetaSnapshot,
    PlaystyleType,
    TierRank,
    UnitPlacement,
    UnitRole,
)

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

CRAWLER_DIR = Path(__file__).resolve().parent
SCHEMAS_DIR = CRAWLER_DIR / "schemas"
PUBLIC_COMPS_URL = "https://coachingtft.vn/doi-hinh"
PUBLIC_AUGMENTS_URL = "https://coachingtft.vn/loi-tft"

TANK_HINTS = {
    "alistar", "amumu", "braum", "drmundo", "galio", "garen", "gnar", "gragas",
    "illaoi", "ksante", "kennen", "kobuko", "leona", "lillia", "mordekaiser",
    "nasus", "neeko", "nunu", "olaf", "rakan", "rell", "renekton", "sett",
    "shyvana", "swain", "taric", "thresh", "tibbers", "vi", "wukong", "yorick",
    "zac", "baronnashor", "blitzcrank",
}
ASSASSIN_HINTS = {"akali", "evelynn", "katarina", "kayn", "pyke", "qiyana", "smeech"}


def hex_index_to_row_col(index: int) -> tuple[int, int]:
    """Convert flat 0..27 Hex index to (row 0..3, col 0..6)."""
    clamped = max(0, min(27, int(index)))
    return clamped // 7, clamped % 7


def _infer_unit_archetype(name: str, item_count: int) -> str:
    key = normalize_compact(name)
    if key in TANK_HINTS:
        return "tank"
    if key in ASSASSIN_HINTS:
        return "assassin"
    if item_count >= 2:
        return "carry"
    return "ranged"


def auto_position_hex(raw_units: list[dict[str, Any]]) -> list[UnitPlacement]:
    """Place units collision-free onto a 4x7 Hex grid respecting explicit coords when present."""
    occupied: set[tuple[int, int]] = set()

    def alloc_hex(pref_rows: list[int], start_col: int) -> tuple[int, int]:
        for r in pref_rows:
            for offset in range(7):
                c = (start_col + offset) % 7
                if (r, c) not in occupied:
                    occupied.add((r, c))
                    return r, c
        for r in range(4):
            for c in range(7):
                if (r, c) not in occupied:
                    occupied.add((r, c))
                    return r, c
        return 0, 0

    placed: list[UnitPlacement] = []
    front_col = 1
    back_col = 0
    mid_col = 2

    for idx, u in enumerate(raw_units):
        row_val = u.get("row")
        col_val = u.get("col")
        hex_idx = u.get("hex_index")
        if row_val is not None and col_val is not None:
            r = max(0, min(3, int(row_val)))
            c = max(0, min(6, int(col_val)))
            occupied.add((r, c))
            pos = (r, c)
        elif hex_idx is not None:
            pos = hex_index_to_row_col(int(hex_idx))
            occupied.add(pos)
        else:
            arch = _infer_unit_archetype(u.get("name", ""), len(u.get("items", [])))
            if arch == "tank":
                pos = alloc_hex([0, 1, 2, 3], front_col)
                front_col = (front_col + 1) % 7
            elif arch == "assassin":
                pos = alloc_hex([1, 0, 2, 3], mid_col)
                mid_col = (mid_col + 2) % 7
            else:
                pos = alloc_hex([3, 2, 1, 0], back_col)
                back_col = 6 if back_col == 0 else (back_col + 1) % 7

        items = list(u.get("items", []))[:3]
        arch = _infer_unit_archetype(u.get("name", ""), len(items))
        role: UnitRole = (
            "tank"
            if arch == "tank" and len(items) < 2
            else "carry"
            if len(items) >= 2
            else "support"
            if idx >= len(raw_units) - 2
            else "flex"
        )
        stars = max(1, min(3, int(u.get("targetStars", 2))))
        placed.append(
            UnitPlacement(
                championId=u["championId"],
                row=pos[0],
                col=pos[1],
                role=role,
                targetStars=stars,
                items=items,
                altItems=[],
            )
        )
    return placed


def extract_patch_from_html(html: str) -> str:
    m = re.search(r"PATCH\s+(\d+\.\d+[a-z]?)", html, flags=re.IGNORECASE)
    if m:
        return m.group(1)
    m2 = re.search(r"Mùa\s+(\d+)|Set\s+(\d+)", html, flags=re.IGNORECASE)
    if m2:
        num = m2.group(1) or m2.group(2)
        return f"{num}.2"
    return "19.2"


def _as_str(val: Any) -> str:
    if isinstance(val, list):
        return " ".join(str(x) for x in val if x is not None)
    return str(val or "")


def _parse_tier(raw_tier: str, class_name: Any) -> TierRank:
    text = _as_str(raw_tier).strip().upper()
    if text in ("S", "A", "B", "C"):
        return text  # type: ignore[return-value]
    cls_str = _as_str(class_name).lower()
    for t in ("S", "A", "B", "C"):
        if f"tier-{t.lower()}" in cls_str:
            return t  # type: ignore[return-value]
    return "B"


def _parse_playstyle_and_level(tags: list[dict[str, str]], units: list[dict[str, Any]]) -> tuple[PlaystyleType, int, DifficultyType]:
    joined = " ".join((t.get("text") or "").strip().lower() for t in tags if isinstance(t, dict))
    level = 8
    m_lvl = re.search(r"(?:cấp|level|lvl)\s*(\d+)", joined)
    if m_lvl:
        level = max(5, min(10, int(m_lvl.group(1))))
    elif units:
        level = max(6, min(9, len(units)))

    max_stars = max((int(u.get("stars", 2)) for u in units), default=2)
    cost3_reroll = any(u.get("cost") == 3 and u.get("stars") == 3 for u in units)
    cost1_reroll = any(u.get("cost") == 1 and u.get("stars") == 3 for u in units)
    if "fast 9" in joined or level >= 9:
        playstyle: PlaystyleType = "fast-9"
    elif "fast 8" in joined or (level == 8 and max_stars <= 2):
        playstyle = "fast-8"
    elif cost1_reroll:
        playstyle = "reroll-1"
    elif level <= 6 or (max_stars == 3 and not cost3_reroll):
        playstyle = "reroll-2"
    elif cost3_reroll or level == 7:
        playstyle = "reroll-3"
    else:
        playstyle = "standard"

    difficulty: DifficultyType = "easy" if "dễ" in joined else "hard" if "khó" in joined else "medium"
    return playstyle, level, difficulty


def _stats_from_tier(tier: TierRank, idx: int) -> CompStats:
    base = {"S": 3.92, "A": 4.18, "B": 4.44, "C": 4.72}[tier]
    avg = round(min(5.2, base + (idx % 6) * 0.03), 2)
    top4 = round(max(0.42, min(0.70, 1.0 - (avg - 2.5) * 0.26)), 2)
    win = round(max(0.08, min(0.24, (top4 - 0.30) * 0.55)), 2)
    pick = round(max(0.03, 0.14 - idx * 0.002), 3)
    return CompStats(avgPlacement=avg, top4Rate=top4, winRate=win, pickRate=pick)


def transform_comps(
    raw_comps: list[dict[str, Any]],
    mapper: CDragonMapper,
    max_comps: Optional[int] = None,
) -> tuple[list[CompTemplate], Counter[str]]:
    item_usage: Counter[str] = Counter()
    comps: list[CompTemplate] = []
    slice_list = raw_comps[:max_comps] if max_comps else raw_comps

    for idx, rc in enumerate(slice_list):
        name = (rc.get("name") or "").strip()
        if not name:
            continue
        comp_id_raw = (rc.get("comp_id") or f"crawl-{idx + 1}").strip()
        comp_id = f"Crawl_{re.sub(r'[^a-zA-Z0-9_-]', '_', comp_id_raw)}"
        tier = _parse_tier(rc.get("tier", ""), rc.get("class_name", ""))

        # Resolve traits for emblem hints
        for tr in rc.get("traits", []) or []:
            label = (tr.get("aria_label") or "").split(":")[0].strip() if isinstance(tr, dict) else ""
            if label:
                mapper.resolve("trait", label, img_src=tr.get("icon_src", ""))

        parsed_raw_units: list[dict[str, Any]] = []
        for ru in rc.get("units", []) or []:
            if not isinstance(ru, dict):
                continue
            u_name = (ru.get("name") or ru.get("label") or "").strip()
            if not u_name:
                continue
            champ_id = mapper.resolve("champion", u_name, img_src=ru.get("img_src", ""))
            if not champ_id:
                champ_id = f"DA_{re.sub(r'[^a-zA-Z0-9]', '', u_name)}19"

            stars_txt = f"{ru.get('stars_label', '')} {ru.get('stars_text', '')}"
            if "★★★" in stars_txt or "3 sao" in stars_txt:
                stars = 3
            elif "★" in stars_txt and stars_txt.count("★") == 1:
                stars = 1
            else:
                stars = 2

            cost = 2
            m_cost = re.search(r"cost-(\d+)", _as_str(ru.get("cost_class", "")))
            if m_cost:
                cost = int(m_cost.group(1))

            mapped_items: list[str] = []
            for ri in ru.get("items", []) or []:
                if not isinstance(ri, dict):
                    continue
                it_title = (ri.get("title") or "").strip()
                it_img = ri.get("img_src", "")
                if not it_title and not it_img:
                    continue
                it_id = mapper.resolve("item", it_title, img_src=it_img)
                if it_id:
                    mapped_items.append(it_id)
                    item_usage[it_id] += 1

            parsed_raw_units.append(
                {
                    "name": u_name,
                    "championId": champ_id,
                    "cost": cost,
                    "stars": stars,
                    "targetStars": stars,
                    "items": mapped_items[:3],
                    "row": ru.get("row"),
                    "col": ru.get("col"),
                    "hex_index": ru.get("hex_index"),
                }
            )

        if not parsed_raw_units:
            continue

        playstyle, target_level, difficulty = _parse_playstyle_and_level(
            rc.get("tags", []) or [], parsed_raw_units
        )
        final_units = auto_position_hex(parsed_raw_units)
        carries = [u for u in final_units if u.items]
        lead_carry = carries[0].championId if carries else final_units[0].championId
        core_items = list(dict.fromkeys(it for u in final_units for it in u.items))[:6]
        emblems = [it for it in core_items if "emblem" in it.lower()]

        early_pool = parsed_raw_units[: min(4, len(parsed_raw_units))]
        mid_pool = parsed_raw_units[: min(6, len(parsed_raw_units))]

        leveling_guide = (
            "Slow roll 3★ tại cấp 5–6."
            if playstyle in ("reroll-1", "reroll-2")
            else "Slow roll 3★ tại cấp 7."
            if playstyle == "reroll-3"
            else f"Lên cấp tiêu chuẩn và hoàn thiện đội hình ở cấp {target_level}."
        )
        positioning_notes = (
            f"Ưu tiên trang bị chuẩn cho {lead_carry} ở tuyến phù hợp, dàn chống chịu hàng đầu."
        )

        comps.append(
            CompTemplate(
                id=comp_id,
                name=name,
                isCustom=False,
                tier=tier,
                playstyle=playstyle,
                difficulty=difficulty,
                stats=_stats_from_tier(tier, idx),
                stages=CompStages(
                    early=BoardPlan(
                        targetLevel=min(4, max(3, len(early_pool))),
                        units=auto_position_hex(early_pool),
                    ),
                    mid=BoardPlan(
                        targetLevel=min(6, max(4, len(mid_pool))),
                        units=auto_position_hex(mid_pool),
                    ),
                    final=BoardPlan(targetLevel=target_level, units=final_units),
                ),
                coreItems=core_items,
                recommendedAugments=[],
                neededEmblems=emblems,
                positioningNotes=positioning_notes,
                levelingGuide=leveling_guide,
            )
        )

    return comps, item_usage


def transform_augments(
    raw_augments: list[dict[str, Any]],
    mapper: CDragonMapper,
) -> list[AugmentTierEntry]:
    augments: list[AugmentTierEntry] = []
    seen: set[str] = set()
    for ra in raw_augments:
        name_vi = (ra.get("name_vi") or "").strip()
        name_en = (ra.get("name_en") or name_vi).strip()
        dom_id = (ra.get("dom_id") or "").strip()
        if not name_vi and not dom_id:
            continue

        resolved = mapper.resolve(
            "augment",
            name_vi,
            alt_name=name_en,
            img_src=ra.get("img_src", ""),
            dom_id=dom_id,
        )
        aug_id = resolved or (dom_id[4:] if dom_id.startswith("loi-") else dom_id) or name_vi
        if aug_id in seen:
            continue
        seen.add(aug_id)

        cls_low = _as_str(ra.get("class_name", "")).lower()
        lbl_low = _as_str(ra.get("rarity_label", "")).lower()
        if "prismatic" in cls_low or "kim cương" in lbl_low:
            rarity: AugmentRarity = "prismatic"
            tier: TierRank = "A"
        elif "silver" in cls_low or "bạc" in lbl_low:
            rarity = "silver"
            tier = "B"
        else:
            rarity = "gold"
            tier = "A"

        augments.append(
            AugmentTierEntry(
                id=aug_id,
                aliases=list(dict.fromkeys(x for x in (aug_id, name_vi, name_en) if x)),
                name=LocalizedText(vi=name_vi or aug_id, en=name_en or name_vi or aug_id),
                rarity=rarity,
                globalTier=tier,
                compTiers={},
            )
        )
    return augments


def derive_item_tiers(item_usage: Counter[str], mapper: CDragonMapper) -> list[ItemTierEntry]:
    entries: list[ItemTierEntry] = []
    for item_id, count in item_usage.most_common():
        tier: TierRank = "S" if count >= 8 else "A" if count >= 4 else "B" if count >= 2 else "C"
        loc = mapper.get_localized_name(item_id, item_id)
        cat = "emblem" if "emblem" in item_id.lower() else "artifact" if "artifact" in item_id.lower() else "completed"
        entries.append(
            ItemTierEntry(
                id=item_id,
                name=LocalizedText(vi=loc["vi"], en=loc["en"]),
                tier=tier,
                category=cat,
                usageCount=count,
            )
        )
    return entries


def derive_early_formations(comps: list[CompTemplate]) -> list[EarlyFormation]:
    formations: list[EarlyFormation] = []
    for idx, comp in enumerate(comps[:8]):
        early_board = comp.stages.early
        if not early_board or not early_board.units:
            continue
        carries = [u.championId for u in comp.stages.final.units if u.items] or [
            comp.stages.final.units[0].championId
        ]
        holder = early_board.units[0].championId
        formations.append(
            EarlyFormation(
                id=f"Early_{comp.id}_{idx + 1}",
                name=f"Đầu game · {comp.name}",
                targetStage="2-1..3-2",
                holderChampionId=holder,
                targetCarryIds=carries[:2],
                units=early_board.units,
                notes=f"Giữ máu đầu trận với khung {comp.name} trước khi xoay sang {', '.join(carries[:2])}.",
            )
        )
    return formations


def check_anti_regression(new_count: int, existing_path: Path, force: bool = False) -> None:
    if force:
        return
    if new_count < 5:
        raise ValueError(
            f"Anti-regression blocked: only {new_count} valid comps extracted (minimum 5 required)."
        )
    if existing_path.exists():
        try:
            old_data = json.loads(existing_path.read_text(encoding="utf-8"))
            old_count = len(old_data.get("comps", []) or [])
        except Exception:  # noqa: BLE001
            old_count = 0
        if old_count > 0:
            drop_ratio = (old_count - new_count) / old_count
            if drop_ratio > 0.30:
                raise ValueError(
                    f"Anti-regression blocked: new comps count ({new_count}) dropped "
                    f"{drop_ratio * 100:.1f}% vs existing {old_count} (> 30% limit). Use --force to override."
                )


def atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_name(f".{path.name}.tmp")
    tmp_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp_path, path)


async def _fetch_with_extraction(
    crawler: AsyncWebCrawler,
    url: str,
    schema_path: Path,
    wait_for_selector: str,
    semaphore: asyncio.Semaphore,
    retries: int = 3,
) -> tuple[list[dict[str, Any]], str]:
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    strategy = JsonCssExtractionStrategy(schema, verbose=False)
    cfg = CrawlerRunConfig(
        extraction_strategy=strategy,
        cache_mode=CacheMode.BYPASS,
        wait_until="networkidle",
        wait_for=f"css:{wait_for_selector}",
        scan_full_page=True,
        scroll_delay=0.25,
        page_timeout=60000,
        delay_before_return_html=2.5,
        verbose=False,
    )

    last_err: Optional[Exception] = None
    async with semaphore:
        for attempt in range(retries):
            try:
                result = await crawler.arun(url=url, config=cfg)
                if not result.success:
                    raise RuntimeError(result.error_message or f"Crawl failed for {url}")
                extracted = json.loads(result.extracted_content or "[]")
                if not isinstance(extracted, list):
                    extracted = []
                return extracted, (result.html or "")
            except Exception as exc:  # noqa: BLE001
                last_err = exc
                if attempt + 1 < retries:
                    await asyncio.sleep(2.0 * (2**attempt))
    raise RuntimeError(f"Exhausted retries crawling {url}: {last_err}")


async def run_pipeline(args: argparse.Namespace) -> int:
    mapper = CDragonMapper(manual_aliases_path=CRAWLER_DIR / "manual_aliases.json")
    print("[meta-crawler] Loading CommunityDragon & Data Dragon index...")
    mapper.load_remote()

    browser_cfg = BrowserConfig(headless=True, verbose=False)
    semaphore = asyncio.Semaphore(2)

    async with AsyncWebCrawler(config=browser_cfg) as crawler:
        print(f"[meta-crawler] Crawling {PUBLIC_COMPS_URL} ...")
        raw_comps, comps_html = await _fetch_with_extraction(
            crawler,
            PUBLIC_COMPS_URL,
            SCHEMAS_DIR / "comps_schema.json",
            "article.meta-comp",
            semaphore,
        )
        polite_delay = random.uniform(2.5, 4.0)
        print(f"[meta-crawler] Polite pause {polite_delay:.2f}s before next route...")
        await asyncio.sleep(polite_delay)

        print(f"[meta-crawler] Crawling {PUBLIC_AUGMENTS_URL} ...")
        raw_augments, _ = await _fetch_with_extraction(
            crawler,
            PUBLIC_AUGMENTS_URL,
            SCHEMAS_DIR / "augments_schema.json",
            "article.loi-the",
            semaphore,
        )

    patch = extract_patch_from_html(comps_html)
    comps, item_usage = transform_comps(raw_comps, mapper, max_comps=args.max_comps)
    augments = transform_augments(raw_augments, mapper)
    item_tiers = derive_item_tiers(item_usage, mapper)
    early_formations = derive_early_formations(comps)

    # Link top global augments to each comp cleanly
    top_aug_ids = [a.id for a in augments[:3]]
    for comp in comps:
        if not comp.recommendedAugments and top_aug_ids:
            comp.recommendedAugments = top_aug_ids

    now_utc = datetime.now(timezone.utc)
    snapshot = MetaSnapshot(
        patch=patch,
        updatedAt=now_utc.isoformat(),
        syncedAt=int(now_utc.timestamp() * 1000),
        source="coachingtft-public",
        comps=comps,
        augments=augments,
        itemTiers=item_tiers,
        earlyFormations=early_formations,
    )

    output_path = Path(args.output)
    check_anti_regression(len(snapshot.comps), output_path, force=args.force)

    report = mapper.write_unmapped_report(Path(args.unmapped_report))
    print(
        "[meta-crawler] Stats:",
        json.dumps(
            {
                "patch": snapshot.patch,
                "comps": len(snapshot.comps),
                "augments": len(snapshot.augments),
                "itemTiers": len(snapshot.itemTiers),
                "earlyFormations": len(snapshot.earlyFormations),
                "mappingSummary": report["summary"],
            },
            ensure_ascii=False,
            indent=2,
        ),
    )

    if args.dry_run:
        print("[meta-crawler] --dry-run set: skipped writing output file.")
        return 0

    atomic_write_json(output_path, snapshot.model_dump(mode="json", exclude_none=True))
    print(f"[meta-crawler] Atomically wrote {output_path}")
    return 0


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="TFTCoat Meta Snapshot Crawler")
    parser.add_argument(
        "--output",
        default="data/meta-snapshot.json",
        help="Target output JSON file path.",
    )
    parser.add_argument(
        "--unmapped-report",
        default=str(CRAWLER_DIR / "unmapped_report.json"),
        help="Where to write unmapped ID diagnostics.",
    )
    parser.add_argument(
        "--max-comps",
        type=int,
        default=None,
        help="Limit number of extracted comps (useful for quick dry runs).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate and print stats without writing --output.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Bypass anti-regression checks (e.g., on new TFT set transitions).",
    )
    return parser.parse_args(argv)


def main() -> int:
    args = parse_args()
    try:
        return asyncio.run(run_pipeline(args))
    except Exception as exc:  # noqa: BLE001
        print(f"[meta-crawler] ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
