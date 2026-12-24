from __future__ import annotations

import asyncio
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

from capture import norm_to_pixel_rect
from digit_glyph import DigitGlyphMatcher, render_synthetic_text
from item_template import ItemTemplateMatcher, crop_with_inset_ratio
from shop_vision import ShopArtTemplateMatcher, check_shop_strip_gutter_gate
from temporal_fusion import TemporalPersistenceFilter, compute_board_confidence
from ws_server import VisionSidecarServer, default_roi_profile


def test_set19_roi_coordinates_and_preserved_augment_roi() -> None:
    roi = default_roi_profile()
    assert roi["stageText"] == {"x": 0.396354, "y": 0.003704, "w": 0.020833, "h": 0.025926}
    assert roi["playerGold"] == {"x": 0.530208, "y": 0.818519, "w": 0.022917, "h": 0.025926}
    assert roi["playerLevel"] == {"x": 0.200521, "y": 0.816667, "w": 0.017188, "h": 0.024074}
    assert roi["playerXp"] == {"x": 0.240625, "y": 0.818519, "w": 0.027083, "h": 0.022222}
    assert roi["playerStreak"] == {"x": 0.590104, "y": 0.812963, "w": 0.017188, "h": 0.024074}
    assert roi["playerStreakIcon"] == {"x": 0.567708, "y": 0.812963, "w": 0.025, "h": 0.037037}
    assert roi["hpList"] == {"x": 0.9, "y": 0.160185, "w": 0.090104, "h": 0.62963}
    assert roi["shopArtSlots"][0] == {"x": 0.325, "y": 0.861111, "w": 0.058854, "h": 0.101852}
    assert roi["shopCostSlots"][0] == {"x": 0.376042, "y": 0.968519, "w": 0.009375, "h": 0.022222}
    assert roi["itemBench"][0] == {"x": 0.00625, "y": 0.243519, "w": 0.020833, "h": 0.037037}
    # Preserve TFTCoat calibrated Augment ROI (do not overwrite with older draft)
    assert roi["augmentCards"][0]["icon"] == {"x": 0.2483, "y": 0.3005, "w": 0.0849, "h": 0.151}
    assert roi["augmentCards"][1]["title"]["y"] == 0.458


def test_shop_gutter_gate_blocks_esc_menu_and_uniform_backdrop() -> None:
    roi = default_roi_profile()
    g_rect = (0, 0, 1920, 1080)

    # 1. Valid 5-card shop strip separated by 11px dark gutters
    valid_frame = np.full((1080, 1920, 3), 10, dtype=np.uint8)
    for slot in roi["shopSlots"]:
        rx, ry, rw, rh = norm_to_pixel_rect(g_rect, slot)
        valid_frame[ry : ry + rh, rx : rx + rw] = (46, 54, 70)
        valid_frame[ry : ry + rh, rx : rx + 3] = (145, 165, 190)

    passed, meta = check_shop_strip_gutter_gate(valid_frame, g_rect, roi["shopSlots"])
    assert passed is True
    assert int(meta["darkGutters"]) >= 4

    # 2. Simulate Esc menu / modal dark overlay covering shop + gutters uniformly
    esc_frame = valid_frame.copy()
    esc_frame[900:1080, :] = (16, 18, 22)
    passed_esc, _ = check_shop_strip_gutter_gate(esc_frame, g_rect, roi["shopSlots"])
    assert passed_esc is False

    # 3. Simulate flat bright arena / loading banner flooding across both cards and 11px gutters
    flood_frame = valid_frame.copy()
    flood_frame[920:1075, 540:1560] = (90, 95, 105)
    passed_flood, _ = check_shop_strip_gutter_gate(flood_frame, g_rect, roi["shopSlots"])
    assert passed_flood is False


def test_xp_parser_returns_none_when_blurry_or_missing_slash() -> None:
    matcher = DigitGlyphMatcher()

    # Valid XP "4/10"
    valid_xp = render_synthetic_text("4/10", scale=3)
    assert matcher.parse_xp(valid_xp) == (4, 10)

    # Missing slash ("410") MUST return None instead of garbage numbers
    no_slash = render_synthetic_text("410", scale=3)
    assert matcher.parse_xp(no_slash) is None

    # Heavily blurred / smeared low-contrast ROI MUST return None
    blur_img = Image.fromarray(valid_xp).filter(ImageFilter.GaussianBlur(radius=4.5))
    blur_arr = (np.asarray(blur_img, dtype=np.float32) * 0.25).astype(np.uint8)
    assert matcher.parse_xp(blur_arr) is None


def test_item_bench_12_percent_inset_removes_gold_border() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    itm = ItemTemplateMatcher()
    assert itm.load_from_files(
        repo_root / "resources" / "meta-cache" / "item-templates.json",
        repo_root / "resources" / "meta-cache" / "item-templates.bin",
    )

    ie_idx = next(i for i, item in enumerate(itm.items) if item["key"] == "TFT_Item_InfinityEdge")
    vec24 = itm.vectors[ie_idx].reshape(24, 24, 3)
    scale = 75.0 / max(1e-4, float(np.max(np.abs(vec24))))
    patch24 = np.clip(vec24 * scale + 128.0, 0, 255).astype(np.uint8)

    # Construct 40x40 slot ROI with bright yellow outer border occupying outer 12%
    slot_roi = np.full((40, 40, 3), (245, 200, 30), dtype=np.uint8)
    dx, dy = 5, 5
    slot_roi[dy : 40 - dy, dx : 40 - dx] = np.asarray(
        Image.fromarray(patch24).resize((40 - 2 * dx, 40 - 2 * dy), Image.Resampling.BILINEAR),
        dtype=np.uint8,
    )

    cropped = crop_with_inset_ratio(slot_roi, inset_ratio=0.12)
    assert cropped.shape[0] <= 32 and cropped.shape[1] <= 32
    hit = itm.match_slot_roi(slot_roi, inset_ratio=0.12, min_similarity=0.78, min_margin=0.04)
    assert hit is not None
    assert hit.key == "TFT_Item_InfinityEdge"


def test_temporal_persistence_2_tick_hold_and_zero_ocr_default() -> None:
    fusion = TemporalPersistenceFilter(max_hold_ticks=2)
    assert fusion.update_scalar("gold", 34) == 34
    # 1st and 2nd transient None flickers MUST hold 34
    assert fusion.update_scalar("gold", None) == 34
    assert fusion.update_scalar("gold", None) == 34
    # 3rd consecutive miss clears
    assert fusion.update_scalar("gold", None) is None

    # Context change (e.g. reroll / level-up) must not hold stale shop slot
    s0 = [{"slotIndex": idx, "championId": f"Unit_{idx}", "sold": False, "confidence": 0.9, "cost": 2} for idx in range(5)]
    fusion.update_shop(s0, context_changed=False, gate_passed=True)
    dropped = [{"slotIndex": idx, "championId": None, "sold": False, "confidence": 0.0, "cost": None} for idx in range(5)]
    held_once = fusion.update_shop(dropped, context_changed=False, gate_passed=True)
    assert held_once[0]["championId"] == "Unit_0"

    reset_on_reroll = fusion.update_shop(dropped, context_changed=True, gate_passed=True)
    assert reset_on_reroll[0]["championId"] is None

    conf, needs_sync = compute_board_confidence(True, True, True, True, s0)
    assert conf == 1.0 and needs_sync is False
    low_conf, low_sync = compute_board_confidence(False, False, True, False, [])
    assert low_conf < 0.65 and low_sync is True

    # Verify Set 19 shop art matcher & default zero-OCR server startup
    repo_root = Path(__file__).resolve().parents[2]
    shop_matcher = ShopArtTemplateMatcher()
    assert shop_matcher.load_from_files(
        repo_root / "resources" / "meta-cache" / "shop-templates.json",
        repo_root / "resources" / "meta-cache" / "shop-templates.bin",
    )
    assert shop_matcher.get_template_count() >= 90

    async def verify_no_ocr_spawn() -> None:
        srv = VisionSidecarServer(port=0, token="t-no-ocr", mock_mode=False)
        try:
            await srv.start()
            assert srv.enable_ocr_fallback is False
            assert srv.ocr.ready is False
        finally:
            await srv.stop()

    asyncio.run(verify_no_ocr_spawn())
