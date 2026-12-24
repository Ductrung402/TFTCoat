from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from digit_glyph import DigitGlyphMatcher, classify_streak_color, render_synthetic_text
from item_template import ItemTemplateMatcher, detect_green_health_bars, extract_normalized_core_vector
from onnx_augment import OnnxAugmentClassifier, preprocess_rgb_nchw_unit_range
from winrt_ocr import PersistentWinrtOcrWorker, fuzzy_match_text


class _FakeOrtSession:
    def __init__(self, probs: list[float]) -> None:
        self.probs = np.array([probs], dtype=np.float32)
        self.last_input: np.ndarray | None = None

    def run(self, _outputs: list[str], feed: dict[str, np.ndarray]) -> list[np.ndarray]:
        self.last_input = feed["input"]
        return [self.probs]


def test_onnx_preprocess_and_decision_rules(tmp_path: Path) -> None:
    # Missing model directory degrades gracefully without crashing
    clf = OnnxAugmentClassifier(models_dir=tmp_path)
    assert clf.ready is False
    degraded = clf.classify_icon(np.zeros((64, 64, 3), dtype=np.uint8))
    assert degraded.needs_ocr is True and degraded.source == "ocr"

    # Exact [1, 3, 224, 224] RGB [0.0, 1.0] without mean/std subtraction
    sample = np.full((64, 64, 3), 255, dtype=np.uint8)
    tensor = preprocess_rgb_nchw_unit_range(sample, 224)
    assert tensor.shape == (1, 3, 224, 224)
    assert tensor.dtype == np.float32
    assert float(tensor.min()) == 1.0 and float(tensor.max()) == 1.0

    # Confidence >= 0.78 + single alias -> accepted directly as source="onnx"
    sess_ok = _FakeOrtSession([0.85, 0.15])
    clf.set_mock_session(
        sess_ok,
        classes=["starlight_crown", "grab_bag"],
        aliases={
            "starlight_crown": ["TFT_Augment_StarlightCrown"],
            "grab_bag": ["TFT_Augment_BigGrabBag", "TFT_Augment_HeroicGrabBag"],
        },
    )
    dec_ok = clf.classify_icon(sample)
    assert dec_ok.needs_ocr is False
    assert dec_ok.source == "onnx"
    assert dec_ok.augment_id == "TFT_Augment_StarlightCrown"

    # Confidence >= 0.78 + multiple shared-icon aliases -> falls back to OCR with preferred candidates
    sess_shared = _FakeOrtSession([0.10, 0.90])
    clf.set_mock_session(
        sess_shared,
        classes=["starlight_crown", "grab_bag"],
        aliases={
            "starlight_crown": ["TFT_Augment_StarlightCrown"],
            "grab_bag": ["TFT_Augment_BigGrabBag", "TFT_Augment_HeroicGrabBag"],
        },
    )
    dec_alias = clf.classify_icon(sample)
    assert dec_alias.needs_ocr is True
    assert dec_alias.source == "ocr"
    assert dec_alias.candidates == ["TFT_Augment_BigGrabBag", "TFT_Augment_HeroicGrabBag"]

    # Confidence < 0.78 -> falls back to OCR
    sess_low = _FakeOrtSession([0.60, 0.40])
    clf.set_mock_session(sess_low, classes=["starlight_crown", "grab_bag"], aliases={"starlight_crown": ["TFT_Augment_StarlightCrown"]})
    assert clf.classify_icon(sample).needs_ocr is True


def test_digit_glyph_item_templates_and_ocr_fuzzy() -> None:
    matcher = DigitGlyphMatcher()
    assert matcher.recognize(render_synthetic_text("2-1", scale=3)) == "2-1"
    assert matcher.recognize(render_synthetic_text("48", scale=3)) == "48"

    win_roi = np.zeros((16, 16, 3), dtype=np.uint8)
    win_roi[:, :, 0] = 220
    win_roi[:, :, 1] = 150
    loss_roi = np.zeros((16, 16, 3), dtype=np.uint8)
    loss_roi[:, :, 2] = 220
    assert classify_streak_color(win_roi) == "win"
    assert classify_streak_color(loss_roi) == "loss"

    # Item templates pack generated in M1 loads cleanly
    repo_root = Path(__file__).resolve().parents[2]
    itm = ItemTemplateMatcher()
    assert itm.load_from_files(
        repo_root / "resources" / "meta-cache" / "item-templates.json",
        repo_root / "resources" / "meta-cache" / "item-templates.bin",
    )
    assert itm.get_template_count() >= 50

    patch = np.zeros((32, 32, 3), dtype=np.uint8)
    for y in range(32):
        for x in range(32):
            patch[y, x] = [(x * 11) & 0xFF, (y * 17) & 0xFF, (x + y * 5) & 0xFF]
    vec = extract_normalized_core_vector(patch)
    assert vec.shape == (1728,)

    # Green health bars
    board = np.zeros((40, 120, 3), dtype=np.uint8)
    board[10:14, 20:70] = [20, 210, 30]
    bars = detect_green_health_bars(board, min_green=140, min_lead=70)
    assert len(bars) == 1 and bars[0]["width"] == 50

    # Fuzzy match preferring ONNX alias candidates
    catalog = [
        ("TFT_Augment_BigGrabBag", ["Túi Đồ Cỡ Lớn", "Big Grab Bag"]),
        ("TFT_Augment_HeroicGrabBag", ["Túi Đồ Anh Hùng", "Heroic Grab Bag"]),
    ]
    m = fuzzy_match_text("Tui Do Co Lon", catalog, preferred_ids=["TFT_Augment_BigGrabBag"])
    assert m is not None and m.item_id == "TFT_Augment_BigGrabBag"


def test_real_trained_augment_onnx_loads_on_cpu() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    models_dir = repo_root / "models"
    clf = OnnxAugmentClassifier(models_dir=models_dir, conf_threshold=0.78, threads=2)
    assert clf.session_loaded is True
    assert clf.ready is True
    assert clf.degraded_reason == ""
    assert clf.num_classes == 320
    assert len(clf.classes) == 320
    assert len(clf.aliases) > 0
    assert len(clf.names_vi) >= 300
    assert len(clf.build_ocr_catalog()) >= 320
    assert clf._session is not None

    # Verify raw CPU inference matches [1, 3, 224, 224] -> [1, 320] softmax probabilities
    sample = np.full((64, 64, 3), 128, dtype=np.uint8)
    tensor = preprocess_rgb_nchw_unit_range(sample, clf.input_size)
    probs = np.asarray(clf._session.run([clf.output_name], {clf.input_name: tensor})[0], dtype=np.float32)
    assert probs.shape == (1, 320)
    assert abs(float(probs.sum()) - 1.0) < 1e-3

    # Verify end-to-end decision classification runs cleanly with 320 labels + aliases
    dec = clf.classify_icon(sample)
    assert dec.canonical in clf.classes
    assert 0.0 <= dec.confidence <= 1.0


def test_real_item_templates_and_winrt_ocr_on_windows() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    itm = ItemTemplateMatcher()
    assert itm.load_from_files(
        repo_root / "resources" / "meta-cache" / "item-templates.json",
        repo_root / "resources" / "meta-cache" / "item-templates.bin",
    )
    keys = {str(x["key"]) for x in itm.items}
    assert itm.get_template_count() >= 80
    assert "TFT_Item_BFSword" in keys
    assert "TFT_Item_InfinityEdge" in keys

    if sys.platform == "win32":
        ocr = PersistentWinrtOcrWorker()
        assert ocr.start() is True
        try:
            assert ocr.ready is True
            assert len(ocr.available_languages) >= 1
            img = Image.new("RGB", (320, 64), (16, 20, 30))
            draw = ImageDraw.Draw(img)
            try:
                font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 28)
            except Exception:
                font = ImageFont.load_default()
            draw.text((14, 14), "Qiyana 3-2", fill=(255, 255, 255), font=font)
            recognized = ocr.recognize_rgb(np.asarray(img, dtype=np.uint8))
            assert "qiyana" in recognized.lower()
            assert "3-2" in recognized
        finally:
            ocr.stop()


def test_item_margin_filter_and_single_frame_capture_cache() -> None:
    from capture import DxgiRoiCapture

    repo_root = Path(__file__).resolve().parents[2]
    itm = ItemTemplateMatcher()
    assert itm.load_from_files(
        repo_root / "resources" / "meta-cache" / "item-templates.json",
        repo_root / "resources" / "meta-cache" / "item-templates.bin",
    )
    # Random / terrain noise must be rejected by min_similarity + min_margin
    rng = np.random.default_rng(42)
    noise = rng.integers(30, 140, size=(32, 32, 3), dtype=np.uint8)
    assert itm.match_patch_32x32(noise, min_similarity=0.78, min_margin=0.04) is None

    # Single refresh_frame caches full screen and slices multiple ROIs cleanly
    cap = DxgiRoiCapture("mock", mock_mode=True)
    mock = np.full((1080, 1920, 3), 80, dtype=np.uint8)
    cap.set_mock_frame(mock)
    assert cap.refresh_frame() is mock
    roi_a = cap.grab_roi_rgb({"x": 0.012, "y": 0.28, "w": 0.024, "h": 0.04})
    roi_b = cap.grab_roi_rgb({"x": 0.25, "y": 0.85, "w": 0.1, "h": 0.13})
    assert roi_a is not None and roi_a.shape[0] > 0
    assert roi_b is not None and roi_b.shape[0] > 0
    cap.close()
