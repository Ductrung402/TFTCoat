from __future__ import annotations

import ast
import json
import re
import sys
from pathlib import Path

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
TRAINER_SCRIPTS = REPO_ROOT / "trainer" / "scripts"
if str(TRAINER_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(TRAINER_SCRIPTS))

from extract_vod_snapshots import (  # noqa: E402
    DualFrameGate,
    MultiFrameVoter,
    VodMatchSplitter,
    build_ffmpeg_cmd,
    extract_youtube_video_id,
    is_pvp_round,
    mark_url_done,
    pair_pvp_rounds,
    parse_url_queue,
)
from feature_builder import (  # noqa: E402
    FEATURE_NAMES_V1_1,
    SCHEMA_VERSION,
    build_feature_vector,
    classify_item_category,
    compute_losses_remaining,
    load_catalog_and_meta,
)
from label_with_gemini import (  # noqa: E402
    compute_risk_score,
    label_dataset,
    split_train_and_golden,
    validate_labeled_sample,
)
from verify_onnx_local import (  # noqa: E402
    check_fatal_error_rate,
    compute_latency_percentiles,
    evaluate_stability_perturbations,
)


def test_url_md_queue_parsing_and_mark_done(tmp_path: Path) -> None:
    url_file = tmp_path / "url.md"
    url_file.write_text(
        "# Header comment\n\n"
        "- [x] https://www.youtube.com/watch?v=ALREADY_DONE <!-- 12 rounds -->\n"
        "- [ ] https://www.youtube.com/watch?v=FIRST_VOD\n"
        "https://www.youtube.com/watch?v=SECOND_VOD&t=1753s\n",
        encoding="utf-8",
    )
    pending = parse_url_queue(url_file)
    assert pending == [
        "https://www.youtube.com/watch?v=FIRST_VOD",
        "https://www.youtube.com/watch?v=SECOND_VOD&t=1753s",
    ]
    assert extract_youtube_video_id(pending[1]) == "SECOND_VOD"

    assert mark_url_done(url_file, "https://www.youtube.com/watch?v=FIRST_VOD", 18) is True
    updated_text = url_file.read_text(encoding="utf-8")
    assert "- [x] https://www.youtube.com/watch?v=FIRST_VOD <!-- 18 rounds -->" in updated_text
    assert parse_url_queue(url_file) == ["https://www.youtube.com/watch?v=SECOND_VOD&t=1753s"]

    # Also test real trainer/url.md exists with 8 total YouTube links (some may be [x])
    url_md_text = (REPO_ROOT / "trainer" / "url.md").read_text(encoding="utf-8")
    all_yt_links = re.findall(r"https?://(?:www\.)?youtube\.com/watch\?v=[^\s]+", url_md_text)
    assert len(all_yt_links) == 8
    real_queue = parse_url_queue(REPO_ROOT / "trainer" / "url.md")
    assert 0 <= len(real_queue) <= 8

    # Verify FFmpeg vod vs live commands match spec (including passthrough + http headers)
    vod_cmd = build_ffmpeg_cmd(
        "http://stream",
        mode="vod",
        http_headers={"User-Agent": "TestUA", "Referer": "https://www.youtube.com/"},
    )
    live_cmd = build_ffmpeg_cmd("http://stream", mode="live")
    i_idx = vod_cmd.index("-i")
    assert vod_cmd.index("-skip_frame") < i_idx
    assert vod_cmd.index("-user_agent") < i_idx and vod_cmd[vod_cmd.index("-user_agent") + 1] == "TestUA"
    assert vod_cmd.index("-headers") < i_idx
    assert "-fps_mode" in vod_cmd and vod_cmd[vod_cmd.index("-fps_mode") + 1] == "passthrough"
    assert vod_cmd.index("-fps_mode") > i_idx
    assert "-reconnect" in live_cmd and "-reconnect" in vod_cmd


def test_vod_match_splitter_alt_tab_45s_vs_100s_and_2frame_stage_rewind() -> None:
    splitter = VodMatchSplitter("vid01", hud_loss_split_sec=100.0, rewind_confirm_ticks=2)

    mid, ok = splitter.observe(10.0, "2-1", True)
    assert ok and mid == "vid01_m1"
    mid, ok = splitter.observe(100.0, "5-1", True)
    assert ok and mid == "vid01_m1"

    # Streamer Alt+Tabs to browser for 45s -> MUST NOT start a new match_id
    mid, ok = splitter.observe(105.0, None, False)
    assert not ok
    mid, ok = splitter.observe(150.0, "5-2", True)
    assert ok and mid == "vid01_m1"

    # Single-frame misread 5-2 -> 2-1 glitch MUST drop the bad frame AND NOT split the match!
    mid, ok = splitter.observe(160.0, "2-1", True)
    assert (not ok) and mid == "vid01_m1"
    mid, ok = splitter.observe(164.0, "5-2", True)
    assert ok and mid == "vid01_m1"

    # Long lobby gap >= 100s -> MUST split to match _m2
    splitter.observe(170.0, None, False)
    mid, ok = splitter.observe(290.0, "2-2", True)
    assert ok and mid == "vid01_m2"

    # True new match: Stage >= 3 followed by 2 consecutive 2-1 observations -> MUST split to _m3
    splitter.observe(340.0, "4-5", True)
    mid, ok = splitter.observe(380.0, "2-1", True)
    assert (not ok) and mid == "vid01_m2"  # waiting for confirmation
    mid, ok = splitter.observe(384.0, "2-1", True)
    assert ok and mid == "vid01_m3"


def test_dual_frame_gate_and_multiframe_voting_against_scouting() -> None:
    # DualFrameGate rejects frames failing gutter gate, except augment_pick at 2-1/3-2/4-2 (even when gold/level are dimmed)
    assert DualFrameGate.should_accept("2-2", 20, 4, gutter_passed=False, is_augment_pick=False) is False
    assert DualFrameGate.should_accept("2-1", 10, 4, gutter_passed=False, is_augment_pick=True) is True
    assert DualFrameGate.should_accept("2-1", None, None, gutter_passed=False, is_augment_pick=True) is True
    assert DualFrameGate.should_accept("3-1", 30, 6, gutter_passed=True, is_augment_pick=False) is True

    # 3-frame mode cancels 1-frame scouting anomaly in gold/hp/item_bench
    voter = MultiFrameVoter(window_size=3)
    assert voter.push(
        {
            "match_id": "m1",
            "stage": "3-2",
            "phase": "planning",
            "gold": 42,
            "hp": 76,
            "level": 6,
            "item_bench": [{"itemId": "TFT_Item_BFSword", "count": 1}],
        }
    ) is None
    res2 = voter.push(
        {
            "match_id": "m1",
            "stage": "3-2",
            "phase": "planning",
            "gold": 12,  # scouting enemy board anomaly
            "hp": 20,
            "level": 6,
            "item_bench": [{"itemId": "TFT_Item_ChainVest", "count": 2}],
        }
    )
    assert res2 is not None
    res3 = voter.push(
        {
            "match_id": "m1",
            "stage": "3-2",
            "phase": "planning",
            "gold": 42,
            "hp": 76,
            "level": 6,
            "item_bench": [{"itemId": "TFT_Item_BFSword", "count": 1}],
        }
    )
    assert res3 is not None
    assert res3["gold"] == 42
    assert res3["hp"] == 76
    assert res3["item_bench"] == [{"itemId": "TFT_Item_BFSword", "count": 1}]


def test_pvp_round_pairing_v1_1_24_feature_parity_and_fix6_hygiene() -> None:
    # Verify exact 1-1 parity with FEATURE_NAMES_V1_1 in src/strategy-engine/ai-features.ts
    ts_src = (REPO_ROOT / "src" / "strategy-engine" / "ai-features.ts").read_text(encoding="utf-8")
    m = re.search(r"export const FEATURE_NAMES_V1_1 = \[(.*?)\] as const;", ts_src, flags=re.DOTALL)
    assert m is not None
    ts_names = re.findall(r"'([^']+)'", m.group(1))
    assert ts_names == FEATURE_NAMES_V1_1
    assert len(FEATURE_NAMES_V1_1) == 24
    assert SCHEMA_VERSION == "v1.1"

    # Check PvE/Carousel filtering
    assert is_pvp_round("1-3") is False
    assert is_pvp_round("2-4") is False
    assert is_pvp_round("2-7") is False
    assert is_pvp_round("3-1") is True

    # 6+ PvP rounds plus a stray backward glitch ("1-2") and short match ("tiny") < 6 rounds
    raw_obs = [
        {"match_id": "m1", "ts_sec": 40.0, "stage": "1-4", "gold": 10, "hp": 100, "level": 3},
        {"match_id": "m1", "ts_sec": 60.0, "stage": "2-1", "gold": 14, "hp": 100, "level": 4, "shop": [{"slot": 0, "championId": None, "cost": None, "confidence": 0.0, "bought": True}, {"slot": 1, "championId": "TFT19_Ahri", "cost": 4, "confidence": 0.96, "bought": False}]},
        {"match_id": "m1", "ts_sec": 82.0, "stage": "2-1", "gold": 6, "hp": 100, "level": 4, "shop": [{"slot": 0, "championId": None, "cost": None, "confidence": 0.0, "bought": True}]},
        {"match_id": "m1", "ts_sec": 105.0, "stage": "2-2", "gold": 12, "hp": 96, "level": 4},
        {"match_id": "m1", "ts_sec": 127.0, "stage": "2-2", "gold": 10, "hp": 96, "level": 4},
        {"match_id": "m1", "ts_sec": 150.0, "stage": "2-3", "gold": 18, "hp": 90, "level": 4},
        {"match_id": "m1", "ts_sec": 172.0, "stage": "2-3", "gold": 18, "hp": 90, "level": 4},
        {"match_id": "m1", "ts_sec": 195.0, "stage": "2-4", "gold": 20, "hp": 86, "level": 4},
        {"match_id": "m1", "ts_sec": 220.0, "stage": "2-5", "gold": 28, "hp": 84, "level": 5},
        {"match_id": "m1", "ts_sec": 244.0, "stage": "2-5", "gold": 20, "hp": 84, "level": 6},
        {"match_id": "m1", "ts_sec": 265.0, "stage": "1-2", "gold": 99, "hp": 10, "level": 1},  # backward glitch MUST drop
        {"match_id": "m1", "ts_sec": 270.0, "stage": "2-6", "gold": 32, "hp": 78, "level": 6},
        {"match_id": "m1", "ts_sec": 292.0, "stage": "2-6", "gold": 32, "hp": 78, "level": 6},
        {"match_id": "m1", "ts_sec": 320.0, "stage": "3-1", "gold": 40, "hp": 72, "level": 6},
        {"match_id": "m1", "ts_sec": 345.0, "stage": "3-1", "gold": 30, "hp": 72, "level": 6},
        # tiny match with only 2 PvP rounds -> dropped by min_pvp_rounds=6
        {"match_id": "tiny", "ts_sec": 500.0, "stage": "2-1", "gold": 10, "hp": 100, "level": 4},
        {"match_id": "tiny", "ts_sec": 522.0, "stage": "2-1", "gold": 6, "hp": 100, "level": 4},
    ]
    paired = pair_pvp_rounds(raw_obs, min_pvp_rounds=6)
    assert all(r["match_id"] == "m1" for r in paired)
    assert [r["stage"] for r in paired] == ["2-1", "2-2", "2-3", "2-5", "2-6", "3-1"]
    assert paired[0]["gold_spent"] == 8 and paired[0]["gold_after"] == 6
    assert paired[3]["delta_level"] == 1
    # Fix 4: hp_delta_next_3 = hp_pre[i+k] - hp_pre[i] (negative = HP loss), final round = None
    assert paired[0]["hp_delta_next_3"] == 84.0 - 100.0 == -16.0
    assert paired[-1]["hp_delta_next_3"] is None
    assert paired[0]["incomplete_post"] is False
    # Fix 6: no inner match_id in state_pre/state_post and cost is None when championId is None
    assert "match_id" not in paired[0]["state_pre"]
    assert "match_id" not in paired[0]["state_post"]
    assert paired[0]["state_pre"]["shop"][0]["cost"] is None

    vec = build_feature_vector(raw_obs[1])
    assert vec.shape == (24,) and vec.dtype == np.float32
    assert compute_losses_remaining(30, 5, approx_survivors=5) == 2.0
    # Verify negative loss increases risk_score
    assert compute_risk_score(40, 4, -30.0) > compute_risk_score(40, 4, 0.0)

    # Single-frame HP truncation glitch (63 -> 6 within 14s at 5-1) must not lock out 47 -> 33 -> 21,
    # and single-keyframe augment_pick (gold=None, level=None) populates aug_econ_cnt without creating a null-gold row.
    aug_and_hp_obs = [
        {"match_id": "m2", "ts_sec": 100.0, "stage": "2-1", "phase": "augment_pick", "is_augment_pick": True, "offered_augments": ["Rich Get Richer"], "gold": None, "level": None, "hp": 100},
        {"match_id": "m2", "ts_sec": 115.0, "stage": "2-1", "gold": 12, "hp": 100, "level": 4},
        {"match_id": "m2", "ts_sec": 137.0, "stage": "2-1", "gold": 8, "hp": 100, "level": 4},
        {"match_id": "m2", "ts_sec": 200.0, "stage": "3-1", "gold": 30, "hp": 89, "level": 6},
        {"match_id": "m2", "ts_sec": 222.0, "stage": "3-1", "gold": 30, "hp": 89, "level": 6},
        {"match_id": "m2", "ts_sec": 300.0, "stage": "4-1", "gold": 50, "hp": 77, "level": 8},
        {"match_id": "m2", "ts_sec": 322.0, "stage": "4-1", "gold": 50, "hp": 77, "level": 8},
        {"match_id": "m2", "ts_sec": 400.0, "stage": "5-1", "gold": 55, "hp": 63, "level": 9},
        {"match_id": "m2", "ts_sec": 414.0, "stage": "5-1", "gold": 52, "hp": 6, "level": 9},
        {"match_id": "m2", "ts_sec": 450.0, "stage": "5-2", "gold": 39, "hp": 47, "level": 10},
        {"match_id": "m2", "ts_sec": 472.0, "stage": "5-2", "gold": 31, "hp": 47, "level": 10},
        {"match_id": "m2", "ts_sec": 510.0, "stage": "5-3", "gold": 10, "hp": 33, "level": 10},
        {"match_id": "m2", "ts_sec": 532.0, "stage": "5-3", "gold": 6, "hp": 33, "level": 10},
        {"match_id": "m2", "ts_sec": 580.0, "stage": "6-1", "gold": 29, "hp": 21, "level": 10},
        {"match_id": "m2", "ts_sec": 602.0, "stage": "6-1", "gold": 2, "hp": 21, "level": 10},
    ]
    paired_hp = pair_pvp_rounds(aug_and_hp_obs, min_pvp_rounds=6)
    assert [r["stage"] for r in paired_hp] == ["2-1", "3-1", "4-1", "5-1", "5-2", "5-3", "6-1"]
    assert [r["hp_pre"] for r in paired_hp] == [100, 89, 77, 63, 47, 33, 21]
    assert paired_hp[0]["features"][19] >= 1.0  # aug_econ_cnt carried on PvP rounds without null-gold row
    assert all(r["state_pre"].get("gold") is not None for r in paired_hp)


def test_static_catalog_item_categories_and_real_debug_crops() -> None:
    item_meta, _comps_meta, _aug_names = load_catalog_and_meta()
    assert len(item_meta) > 0
    assert classify_item_category("TFT_Item_BFSword", item_meta) == "component"
    assert classify_item_category("TFT_Item_GuinsoosRageblade", item_meta) == "completed"
    assert classify_item_category("TFT_Item_RedBuff", item_meta) == "completed"
    # Verify emblems from static catalog are categorized as emblem, not component
    emblem_ids = [k for k, v in item_meta.items() if v.get("category") == "emblem"]
    assert len(emblem_ids) > 0
    assert classify_item_category(emblem_ids[0], item_meta) == "emblem"

    feats = build_feature_vector(
        {
            "stage": "4-2",
            "hp": 60,
            "gold": 30,
            "level": 8,
            "item_bench": [
                {"itemId": "TFT_Item_BFSword", "count": 1},
                {"itemId": "TFT_Item_Morellonomicon", "count": 1},
                {"itemId": "TFT_Item_IonicSpark", "count": 1},
                {"itemId": emblem_ids[0], "count": 1},
            ],
            "tracked_augments": ["Rich Get Richer", "Pandora's Items", "Jeweled Lotus"],
        }
    )
    assert feats[14] == 1.0  # component_count
    assert feats[15] == 2.0  # completed_items_count
    assert feats[16] == 1.0  # emblem_count
    assert feats[17] == 1.0  # has_antiheal
    assert feats[18] == 1.0  # has_shred_sunder
    assert feats[19] >= 1.0  # aug_econ_cnt
    assert feats[20] >= 1.0  # aug_combat_cnt
    assert feats[21] >= 1.0  # aug_item_cnt

    # Verify DigitGlyphMatcher against real diagnostic debug_crops + synthetic tricky digit pairs
    sidecar_src = REPO_ROOT / "sidecar" / "src"
    if str(sidecar_src) not in sys.path:
        sys.path.insert(0, str(sidecar_src))
    from PIL import Image  # noqa: E402
    from capture import norm_to_pixel_rect  # noqa: E402
    from digit_glyph import DigitGlyphMatcher, classify_streak_color, render_synthetic_text  # noqa: E402
    from ws_server import default_roi_profile  # noqa: E402

    matcher = DigitGlyphMatcher(REPO_ROOT / "resources" / "meta-cache" / "digit-templates")
    for ch_expected in ("6", "5", "9", "4", "3", "1", "7", "8"):
        synth = render_synthetic_text(ch_expected)
        assert matcher.parse_int(synth, min_val=0, max_val=9, brightness_threshold=140) == int(ch_expected)

    crops_dir = REPO_ROOT / "trainer" / "debug_crops"
    if (crops_dir / "summary.json").exists():
        expected_cases = [
            ("f1_t600", 100, "2-2", 5, (4, 20), ("win", 1)),
            ("f2_t960", 96, "3-1", 22, (6, 36), ("win", 1)),
            ("f3_t1500", 89, "4-2", 48, (2, 68), ("loss", 1)),
            ("f4_t1860", 47, "5-2", 41, None, ("loss", 1)),
            ("f5_t2220", 21, "6-1", None, None, ("none", None)),
        ]
        for tag, exp_hp, exp_stage, exp_gold, exp_xp, (exp_sk, exp_sv) in expected_cases:
            hp_path = crops_dir / f"{tag}_hpList.png"
            if not hp_path.exists():
                continue

            def _rgb(suffix: str) -> np.ndarray:
                return np.asarray(Image.open(crops_dir / f"{tag}_{suffix}.png").convert("RGB"))

            assert matcher.parse_player_hp_from_hp_list(_rgb("hpList")) == exp_hp
            assert matcher.parse_stage(_rgb("stageText")) == exp_stage
            assert matcher.parse_int(_rgb("playerGold"), min_val=0, max_val=999, brightness_threshold=170) == exp_gold
            assert matcher.parse_xp(_rgb("playerXp")) == exp_xp
            assert classify_streak_color(_rgb("playerStreakIcon")) == exp_sk
            assert matcher.parse_int(_rgb("playerStreak"), min_val=0, max_val=20, brightness_threshold=160) == exp_sv


def test_anti_hallucination_label_filter_golden_split_and_verify_helpers() -> None:
    bad_feats = build_feature_vector({"stage": "5-2", "hp": 18, "gold": 40, "level": 8, "losses_remaining": 1.1}).tolist()
    ok, reason = validate_labeled_sample(
        {
            "match_id": "m99",
            "stage": "5-2",
            "features": bad_feats,
            "gameplan": "FAST_8_ECON",
            "target_gold_floor": 40.0,
            "risk_score": 0.85,
        }
    )
    assert ok is False and reason == "critical_hp_contradiction"

    # Offline labeling + match_id-grouped golden split
    raw_rows = []
    for m_idx in range(1, 5):
        for st_idx, st in enumerate(("2-1", "2-2", "3-1", "3-2")):
            pre = {"stage": st, "gold": 10 + st_idx * 10, "hp": 90 - m_idx * 5, "level": 4 + st_idx}
            raw_rows.append(
                {
                    "match_id": f"m_{m_idx}",
                    "stage": st,
                    "state_pre": pre,
                    "state_post": {**pre, "gold": 8 + st_idx * 10},
                    "delta_level": 1 if st == "3-2" else 0,
                    "gold_spent": 4,
                    "gold_after": 8 + st_idx * 10,
                    "hp_pre": pre["hp"],
                    "hp_delta_next_3": -10.0,
                    "features": build_feature_vector(pre).tolist(),
                }
            )
    labeled, rejected = label_dataset(raw_rows, offline_heuristic=True)
    assert rejected == 0 and len(labeled) == len(raw_rows)
    train_r, golden_r = split_train_and_golden(labeled, golden_target=4, golden_ratio=0.25)
    assert len(train_r) > 0 and len(golden_r) > 0
    assert ({r["match_id"] for r in train_r} & {r["match_id"] for r in golden_r}) == set()

    # Verify ONNX helper math
    lat = compute_latency_percentiles([0.4, 0.8, 1.2, 1.5])
    assert lat["p99"] < 3.0
    stab = evaluate_stability_perturbations(
        lambda x: np.tile(np.array([[0.7, 0.1, 0.05, 0.05, 0.05, 0.05]], dtype=np.float32), (x.shape[0], 1)),
        np.ones((5, 24), dtype=np.float32),
    )
    assert stab["flipRate"] == 0.0
    fatal = check_fatal_error_rate(np.asarray([bad_feats], dtype=np.float32), ["FAST_8_ECON"])
    assert fatal["fatalErrors"] == 1


def test_colab_a100_notebook_valid_json_and_ast_clean() -> None:
    nb_path = REPO_ROOT / "trainer" / "notebooks" / "train_tft_macro_policy_a100.ipynb"
    nb = json.loads(nb_path.read_text(encoding="utf-8"))
    assert nb["nbformat"] == 4
    code_cells = [c for c in nb["cells"] if c.get("cell_type") == "code"]
    assert len(code_cells) == 7
    for idx, cell in enumerate(code_cells, start=1):
        src = "".join(cell["source"])
        ast.parse(src, filename=f"cell_{idx}.py")
