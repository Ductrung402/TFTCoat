"""Offline unit tests for meta-crawler pipeline (no network access required)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
from crawl4ai.extraction_strategy import JsonCssExtractionStrategy

CRAWLER_DIR = Path(__file__).resolve().parents[1]
if str(CRAWLER_DIR) not in sys.path:
    sys.path.insert(0, str(CRAWLER_DIR))

from cdragon_mapper import CDragonMapper  # noqa: E402
from crawl_meta import (  # noqa: E402
    atomic_write_json,
    auto_position_hex,
    check_anti_regression,
    derive_early_formations,
    derive_item_tiers,
    hex_index_to_row_col,
    transform_augments,
    transform_comps,
)
from models import MetaSnapshot  # noqa: E402


def _make_offline_mapper() -> CDragonMapper:
    return CDragonMapper.from_local_data(
        champions=[
            {"id": "DA_Qiyana19", "vi": "Qiyana", "en": "Qiyana"},
            {"id": "DA_Gragas19", "vi": "Gragas", "en": "Gragas"},
            {"id": "DA_Evelynn19", "vi": "Evelynn", "en": "Evelynn"},
            {"id": "DA_19_Ahri", "vi": "Ahri", "en": "Ahri"},
            {"id": "DA_Lillia19", "vi": "Lillia", "en": "Lillia"},
            {"id": "DA_Jax19", "vi": "Jax", "en": "Jax"},
        ],
        items=[
            {"id": "DA_GuinsoosRageblade", "vi": "Cuồng Đao Guinsoo", "en": "Guinsoo's Rageblade"},
            {"id": "DA_WarmogsArmor", "vi": "Giáp Máu Warmog", "en": "Warmog's Armor"},
            {"id": "DA_GuardianAngel", "vi": "Áo Choàng Bóng Tối", "en": "Edge of Night"},
            {"id": "DA_HandOfJustice", "vi": "Bàn Tay Công Lý", "en": "Hand of Justice"},
        ],
        traits=[
            {"id": "DA_Renegade19", "vi": "Ngoại Đạo", "en": "Renegade"},
            {"id": "DA_Bodyguard19", "vi": "Vệ Sĩ", "en": "Bodyguard"},
        ],
        augments=[
            {"id": "DA_Kennen19_HeroAugment", "vi": "Anh Chàng Sấm Sét", "en": "He's Electric"},
            {"id": "DA_19_AimHigh", "vi": "Hướng Tới Đỉnh Cao", "en": "Aim High"},
        ],
        manual_aliases_path=CRAWLER_DIR / "manual_aliases.json",
    )


def test_vietnamese_alias_fuzzy_and_unmapped_report(tmp_path: Path) -> None:
    mapper = _make_offline_mapper()

    assert mapper.resolve("item", "Cuồng Đao") == "TFT_Item_GuinsoosRageblade"
    assert mapper.resolve("item", "Giáp Máu") == "TFT_Item_WarmogsArmor"
    # Unicode NFD/NFC + rapidfuzz partial/close spelling
    assert mapper.resolve("champion", "Qiyanna") == "DA_Qiyana19"
    assert mapper.resolve("augment", "Hướng Tới Đinh Cao") == "DA_19_AimHigh"
    assert mapper.resolve("item", "Món Đồ Hoàn Toàn Lạ") is None

    report_path = tmp_path / "unmapped_report.json"
    report = mapper.write_unmapped_report(report_path)
    assert report_path.exists()
    assert "Món Đồ Hoàn Toàn Lạ" in report["unmapped"]["items"]
    assert report["summary"]["item"]["mapped"] == 2
    assert report["summary"]["item"]["unmapped"] == 1


def test_hex_4x7_coordinates_and_collision_free_placement() -> None:
    assert hex_index_to_row_col(0) == (0, 0)
    assert hex_index_to_row_col(10) == (1, 3)
    assert hex_index_to_row_col(27) == (3, 6)

    units = auto_position_hex(
        [
            {"name": "Gragas", "championId": "DA_Gragas19", "items": ["TFT_Item_WarmogsArmor"], "row": 0, "col": 3},
            {"name": "Qiyana", "championId": "DA_Qiyana19", "items": ["TFT_Item_GuardianAngel", "TFT_Item_UnstableConcoction"], "hex_index": 12},
            {"name": "Ahri", "championId": "DA_19_Ahri", "items": ["TFT_Item_BlueBuff", "TFT_Item_JeweledGauntlet"]},
            {"name": "Lillia", "championId": "DA_Lillia19", "items": []},
        ]
    )
    coords = [(u.row, u.col) for u in units]
    assert coords[0] == (0, 3)
    assert coords[1] == (1, 5)
    assert len(coords) == len(set(coords))
    for r, c in coords:
        assert 0 <= r <= 3
        assert 0 <= c <= 6


def test_json_css_extraction_and_pydantic_validation(tmp_path: Path) -> None:
    comps_html = """
    <section class="comps-page">
      <div class="comps-hero">PATCH 19.2</div>
      <article id="comp-665" class="meta-comp tier-s">
        <div class="comp-summary">
          <div class="comp-rank-stack"><div class="tier-badge">S</div></div>
          <div class="comp-title"><h2>Qiyana Ngoại Đạo</h2><div class="comp-tags"><span>Cấp 6</span><span>Trung bình</span></div></div>
          <div class="comp-champion-column">
            <div class="comp-traits">
              <span class="comp-trait-chip" aria-label="Ngoại Đạo: 4"><img src="/images/traits/renegade.png"><b>4</b></span>
            </div>
            <div class="champion-strip">
              <div class="champion-tile compact cost-2" title="Qiyana">
                <div class="star-row" aria-label="3 sao">★★★</div>
                <div class="champion-icon"><img src="/champions/set19/o/tft19_qiyana.webp"></div>
                <div class="tile-items">
                  <span class="tile-item" title="Áo Choàng Bóng Tối"><img src="/items/ga.webp"></span>
                  <span class="tile-item" title="Bàn Tay Công Lý"><img src="/items/hoj.webp"></span>
                </div>
                <span>Qiyana</span>
              </div>
              <div class="champion-tile compact cost-2" title="Gragas">
                <div class="star-row" aria-label="3 sao">★★★</div>
                <div class="champion-icon"><img src="/champions/set19/o/tft19_gragas.webp"></div>
                <div class="tile-items">
                  <span class="tile-item" title="Giáp Máu"><img src="/items/warmog.webp"></span>
                </div>
                <span>Gragas</span>
              </div>
            </div>
          </div>
        </div>
      </article>
    </section>
    """
    augs_html = """
    <article class="loi-the bac-silver" id="loi-DA_Kennen19_HeroAugment">
      <div class="loi-the-dau">
        <img class="loi-anh" src="/tft/set19/augments/da_kennen19_heroaugment1.webp">
        <div class="loi-the-ten">
          <h3>Anh Chàng Sấm Sét</h3>
          <small lang="en">He's Electric</small>
          <div class="loi-the-nhan"><span class="loi-chip loi-chip-bac">Bạc</span></div>
        </div>
      </div>
      <p class="loi-the-mota">Nhận 1 Kennen.</p>
    </article>
    """

    comps_schema = json.loads((CRAWLER_DIR / "schemas" / "comps_schema.json").read_text(encoding="utf-8"))
    augs_schema = json.loads((CRAWLER_DIR / "schemas" / "augments_schema.json").read_text(encoding="utf-8"))

    raw_comps = JsonCssExtractionStrategy(comps_schema).extract("mock://comps", comps_html)
    raw_augs = JsonCssExtractionStrategy(augs_schema).extract("mock://augs", augs_html)
    if isinstance(raw_comps, str):
        raw_comps = json.loads(raw_comps)
    if isinstance(raw_augs, str):
        raw_augs = json.loads(raw_augs)

    mapper = _make_offline_mapper()
    comps, item_usage = transform_comps(raw_comps, mapper)
    augments = transform_augments(raw_augs, mapper)
    item_tiers = derive_item_tiers(item_usage, mapper)
    early_formations = derive_early_formations(comps)

    snapshot = MetaSnapshot(
        patch="19.2",
        updatedAt="2026-12-17T05:40:00+00:00",
        syncedAt=1797486000000,
        source="fixture-test",
        comps=comps,
        augments=augments,
        itemTiers=item_tiers,
        earlyFormations=early_formations,
    )
    assert len(snapshot.comps) == 1
    assert snapshot.comps[0].id == "Crawl_comp-665"
    assert snapshot.comps[0].tier == "S"
    assert snapshot.comps[0].stages.final.targetLevel == 6
    assert snapshot.comps[0].stages.final.units[0].championId == "DA_Qiyana19"
    assert snapshot.comps[0].stages.final.units[0].items == [
        "TFT_Item_GuardianAngel",
        "TFT_Item_UnstableConcoction",
    ]
    assert snapshot.augments[0].id == "DA_Kennen19_HeroAugment"
    assert snapshot.augments[0].rarity == "silver"
    dumped = snapshot.model_dump(mode="json", exclude_none=True)
    assert "stats" not in dumped["augments"][0]


def test_anti_regression_blocks_drop_and_preserves_old_file(tmp_path: Path) -> None:
    target = tmp_path / "meta-snapshot.json"
    atomic_write_json(target, {"patch": "19.2", "comps": [{"id": f"c{i}"} for i in range(20)]})

    # < 5 comps blocked
    with pytest.raises(ValueError, match="minimum 5"):
        check_anti_regression(3, target, force=False)

    # > 30% drop blocked (10 vs 20 = 50% drop)
    with pytest.raises(ValueError, match="dropped 50.0%"):
        check_anti_regression(10, target, force=False)

    # Allowed when drop <= 30% (15 vs 20 = 25% drop) or force=True
    check_anti_regression(15, target, force=False)
    check_anti_regression(3, target, force=True)

    # Existing file content stayed completely untouched
    preserved = json.loads(target.read_text(encoding="utf-8"))
    assert len(preserved["comps"]) == 20
