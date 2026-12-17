from __future__ import annotations

from pathlib import Path

from capture import compute_game_rect, norm_to_pixel_rect
from priority import BELOW_NORMAL_PRIORITY_CLASS, is_process_alive, set_below_normal_priority


def test_no_forbidden_hooks_or_gpu_providers() -> None:
    src_dir = Path(__file__).resolve().parents[1] / "src"
    banned = [
        "WH_MOUSE_LL",
        "WH_KEYBOARD_LL",
        "SetWindowsHookEx",
        "DmlExecutionProvider",
        "desktopCapturer",
    ]
    for py_file in src_dir.glob("*.py"):
        text = py_file.read_text(encoding="utf-8")
        for token in banned:
            assert token not in text, f"Forbidden token {token} found in {py_file.name}"

    ocr_text = (src_dir / "winrt_ocr.py").read_text(encoding="utf-8")
    assert "InMemoryRandomAccessStream" in ocr_text
    assert "tempfile" not in ocr_text


def test_priority_and_aspect_ratio_math() -> None:
    prio = set_below_normal_priority()
    assert prio == "BELOW_NORMAL_PRIORITY_CLASS"
    assert BELOW_NORMAL_PRIORITY_CLASS == 0x00004000
    assert is_process_alive(0) is True

    # 16:9 native
    assert compute_game_rect(1920, 1080) == (0, 0, 1920, 1080)
    # 21:9 ultrawide pillarbox
    gx, gy, gw, gh = compute_game_rect(3440, 1440)
    assert gy == 0 and gh == 1440 and gw == 2560 and gx == 440
    # 16:10 letterbox
    lx, ly, lw, lh = compute_game_rect(1920, 1200)
    assert lx == 0 and lw == 1920 and lh == 1080 and ly == 60

    px, py, pw, ph = norm_to_pixel_rect((0, 0, 1920, 1080), {"x": 0.5, "y": 0.5, "w": 0.1, "h": 0.1})
    assert (px, py, pw, ph) == (960, 540, 192, 108)
