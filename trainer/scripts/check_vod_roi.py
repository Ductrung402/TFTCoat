from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
SIDECAR_SRC = REPO_ROOT / "sidecar" / "src"
TRAINER_SCRIPTS = Path(__file__).resolve().parent
for p in (str(SIDECAR_SRC), str(TRAINER_SCRIPTS)):
    if p not in sys.path:
        sys.path.insert(0, p)

from capture import compute_game_rect, norm_to_pixel_rect  # noqa: E402
from extract_vod_snapshots import (  # noqa: E402
    VodVisionExtractor,
    build_ffmpeg_header_args,
    parse_url_queue,
    resolve_ffmpeg_exe,
    resolve_stream_info,
)


def grab_single_frame_bgr(url: str, seek_sec: int = 900, cookies_from_browser: str | None = None) -> np.ndarray:
    stream_url, http_headers = resolve_stream_info(url, cookies_from_browser=cookies_from_browser)
    cmd = [
        resolve_ffmpeg_exe(),
        "-loglevel",
        "error",
        *build_ffmpeg_header_args(http_headers),
        "-ss",
        str(max(0, int(seek_sec))),
        "-i",
        stream_url,
        "-frames:v",
        "1",
        "-vf",
        "scale=1920:1080",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "bgr24",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, capture_output=True, check=True, timeout=60)
    expected = 1920 * 1080 * 3
    if len(proc.stdout) < expected:
        raise RuntimeError(f"Expected {expected} bytes from ffmpeg, got {len(proc.stdout)}")
    return np.frombuffer(proc.stdout[:expected], dtype=np.uint8).reshape((1080, 1920, 3)).copy()


def draw_roi_overlay(bgr: np.ndarray, roi_profile: dict) -> np.ndarray:
    canvas = bgr.copy()
    g_rect = compute_game_rect(canvas.shape[1], canvas.shape[0])

    def _box(r: dict[str, float], label: str, color: tuple[int, int, int]) -> None:
        x, y, w, h = norm_to_pixel_rect(g_rect, r)
        cv2.rectangle(canvas, (x, y), (x + w, y + h), color, 2)
        if label:
            cv2.putText(canvas, label, (x, max(14, y - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.45, color, 1, cv2.LINE_AA)

    for key, col in (
        ("stageText", (0, 255, 255)),
        ("playerGold", (0, 215, 255)),
        ("playerLevel", (255, 200, 0)),
        ("playerXp", (255, 160, 0)),
        ("playerStreak", (0, 140, 255)),
        ("hpList", (80, 255, 80)),
    ):
        if key in roi_profile:
            _box(roi_profile[key], key, col)

    for i, r in enumerate(roi_profile.get("shopSlots", [])):
        _box(r, f"shop_{i}", (255, 255, 0))
    for i, r in enumerate(roi_profile.get("shopArtSlots", [])):
        _box(r, f"art_{i}", (0, 255, 0))
    for i, r in enumerate(roi_profile.get("shopCostSlots", [])):
        _box(r, "", (0, 180, 255))
    for i, r in enumerate(roi_profile.get("itemBench", [])):
        _box(r, f"it_{i}" if i in (0, 9) else "", (255, 0, 255))
    for i, card in enumerate(roi_profile.get("augmentCards", [])):
        _box(card["icon"], f"aug_{i}", (180, 120, 255))
    return canvas


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Grab 1 1080p frame from first pending VOD and draw Set 19 ROI overlay")
    parser.add_argument("--urls", type=str, default=str(REPO_ROOT / "trainer" / "url.md"))
    parser.add_argument("--url", type=str, default="")
    parser.add_argument("--image", type=str, default="")
    parser.add_argument("--seek-sec", type=int, default=900)
    parser.add_argument("--cookies-from-browser", type=str, default="")
    parser.add_argument("--output", type=str, default=str(REPO_ROOT / "trainer" / "data" / "roi_check.png"))
    args = parser.parse_args(argv)

    if args.image:
        img = cv2.imread(args.image)
        if img is None:
            raise FileNotFoundError(f"Cannot read image: {args.image}")
        bgr = cv2.resize(img, (1920, 1080))
    else:
        target_url = args.url.strip()
        if not target_url:
            queue = parse_url_queue(Path(args.urls))
            if not queue:
                print(f"No pending URLs in {args.urls}")
                return 1
            target_url = queue[0]
        cookies = args.cookies_from_browser.strip() or None
        bgr = grab_single_frame_bgr(target_url, seek_sec=args.seek_sec, cookies_from_browser=cookies)

    extractor = VodVisionExtractor()
    obs = extractor.inspect_frame_bgr(bgr, ts_sec=float(args.seek_sec))
    annotated = draw_roi_overlay(bgr, extractor.roi)

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out_path), annotated)

    print(
        json.dumps(
            {
                "savedPng": str(out_path),
                "stage": obs["stage"],
                "gold": obs["gold"],
                "level": obs["level"],
                "xp": obs["xp"],
                "gutterPassed": obs["gutter_passed"],
                "shopHits": [s["championId"] for s in obs["shop"] if s.get("championId")],
                "itemBenchCount": len(obs["item_bench"]),
            },
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
