from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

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
    resolve_ffmpeg_exe,
    resolve_stream_info,
)

STREAK_ICON_ROI = {"x": 0.567708, "y": 0.812963, "w": 0.025, "h": 0.037037}


def grab_frame_from_stream_bgr(
    stream_url: str,
    http_headers: dict[str, str],
    seek_sec: int,
    fallback_url: str | None = None,
    cookies: str | None = None,
) -> tuple[np.ndarray | None, str, dict[str, str]]:
    def _try_grab(s_url: str, hdrs: dict[str, str]) -> tuple[np.ndarray | None, str]:
        cmd = [
            resolve_ffmpeg_exe(),
            "-loglevel",
            "error",
            *build_ffmpeg_header_args(hdrs),
            "-ss",
            str(max(0, int(seek_sec))),
            "-i",
            s_url,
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
        proc = subprocess.run(cmd, capture_output=True, timeout=45)
        expected = 1920 * 1080 * 3
        if proc.returncode == 0 and len(proc.stdout) >= expected:
            return np.frombuffer(proc.stdout[:expected], dtype=np.uint8).reshape((1080, 1920, 3)).copy(), ""
        err = proc.stderr.decode("utf-8", "ignore").strip()
        return None, err

    bgr, err = _try_grab(stream_url, http_headers)
    if bgr is None and fallback_url:
        print(f"[debug_vod_crops] retry resolve_stream_info at t={seek_sec}s (err={err[:140]})", flush=True)
        new_url, new_hdrs = resolve_stream_info(fallback_url, cookies_from_browser=cookies)
        bgr, err = _try_grab(new_url, new_hdrs)
        if bgr is None:
            print(f"[debug_vod_crops] failed at t={seek_sec}s: {err[:160]}", flush=True)
        return bgr, new_url, new_hdrs
    if bgr is None and err:
        print(f"[debug_vod_crops] failed at t={seek_sec}s: {err[:160]}", flush=True)
    return bgr, stream_url, http_headers


def draw_annotated_full(bgr: np.ndarray, roi_profile: dict[str, Any]) -> np.ndarray:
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
    _box(STREAK_ICON_ROI, "streakIcon", (0, 100, 255))

    for i, r in enumerate(roi_profile.get("shopSlots", [])):
        _box(r, f"shop_{i}", (255, 255, 0))
    for i, r in enumerate(roi_profile.get("itemBench", [])):
        _box(r, f"it_{i}" if i in (0, 9) else "", (255, 0, 255))
    return canvas


def build_contact_sheet(
    bgr: np.ndarray,
    roi_profile: dict[str, Any],
    extractor: VodVisionExtractor,
    obs: dict[str, Any],
    prefix: str,
    out_dir: Path,
) -> dict[str, str]:
    g_rect = compute_game_rect(bgr.shape[1], bgr.shape[0])
    roi_entries: list[tuple[str, dict[str, float], str]] = [
        ("stageText", roi_profile["stageText"], f"stage={obs.get('stage')}"),
        ("playerGold", roi_profile["playerGold"], f"gold={obs.get('gold')}"),
        ("playerLevel", roi_profile["playerLevel"], f"lvl={obs.get('level')}"),
        ("playerXp", roi_profile["playerXp"], f"xp={obs.get('xp')}"),
        ("playerStreak", roi_profile["playerStreak"], f"streak_raw={extractor.digits.recognize(bgr[norm_to_pixel_rect(g_rect, roi_profile['playerStreak'])[1]:norm_to_pixel_rect(g_rect, roi_profile['playerStreak'])[1]+norm_to_pixel_rect(g_rect, roi_profile['playerStreak'])[3], norm_to_pixel_rect(g_rect, roi_profile['playerStreak'])[0]:norm_to_pixel_rect(g_rect, roi_profile['playerStreak'])[0]+norm_to_pixel_rect(g_rect, roi_profile['playerStreak'])[2], ::-1])}"),
        ("playerStreakIcon", STREAK_ICON_ROI, f"kind={obs.get('win_streak')}/{obs.get('loss_streak')}"),
    ]

    saved_crops: dict[str, str] = {}
    rows_img: list[np.ndarray] = []
    sheet_w = 880

    for name, rect, text_info in roi_entries:
        x, y, w, h = norm_to_pixel_rect(g_rect, rect)
        crop_bgr = bgr[y : y + h, x : x + w].copy()
        crop_rgb = crop_bgr[:, :, ::-1]
        crop_file = out_dir / f"{prefix}_{name}.png"
        cv2.imwrite(str(crop_file), crop_bgr)
        saved_crops[name] = str(crop_file)

        gray = crop_rgb.mean(axis=2)
        mask = ((gray >= 160).astype(np.uint8)) * 255
        mask_bgr = cv2.cvtColor(mask, cv2.COLOR_GRAY2BGR)

        scale = 4
        up_raw = cv2.resize(crop_bgr, (max(1, w * scale), max(1, h * scale)), interpolation=cv2.INTER_NEAREST)
        up_mask = cv2.resize(mask_bgr, (max(1, w * scale), max(1, h * scale)), interpolation=cv2.INTER_NEAREST)

        row_h = max(48, up_raw.shape[0] + 16)
        row_canvas = np.full((row_h, sheet_w, 3), (20, 24, 32), dtype=np.uint8)
        row_canvas[8 : 8 + up_raw.shape[0], 12 : 12 + up_raw.shape[1]] = up_raw
        x_mask = 12 + up_raw.shape[1] + 20
        row_canvas[8 : 8 + up_mask.shape[0], x_mask : x_mask + up_mask.shape[1]] = up_mask
        cv2.putText(
            row_canvas,
            f"{name} ({w}x{h}): {text_info}",
            (x_mask + up_mask.shape[1] + 20, row_h // 2 + 5),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.55,
            (240, 240, 240),
            1,
            cv2.LINE_AA,
        )
        rows_img.append(row_canvas)

    # Save hpList raw & binary crop separately + add bottom panel on sheet
    hx, hy, hw, hh = norm_to_pixel_rect(g_rect, roi_profile["hpList"])
    hp_bgr = bgr[hy : hy + hh, hx : hx + hw].copy()
    hp_file = out_dir / f"{prefix}_hpList.png"
    cv2.imwrite(str(hp_file), hp_bgr)
    saved_crops["hpList"] = str(hp_file)

    hp_gray = hp_bgr[:, :, ::-1].mean(axis=2)
    hp_mask = cv2.cvtColor(((hp_gray >= 165).astype(np.uint8)) * 255, cv2.COLOR_GRAY2BGR)
    hp_pair = np.hstack([hp_bgr, np.full((hh, 12, 3), (60, 70, 85), dtype=np.uint8), hp_mask])
    hp_band = np.full((hh + 28, sheet_w, 3), (16, 20, 28), dtype=np.uint8)
    hp_band[24 : 24 + hh, 12 : 12 + hp_pair.shape[1]] = hp_pair
    hp_candidates = extractor.digits.parse_hp_list(bgr[hy : hy + hh, hx : hx + hw, ::-1])
    cv2.putText(
        hp_band,
        f"hpList ({hw}x{hh}) -> parsed={obs.get('hp')} all={hp_candidates}",
        (12, 17),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.55,
        (120, 255, 140),
        1,
        cv2.LINE_AA,
    )

    sheet = np.vstack([*rows_img, hp_band])
    sheet_path = out_dir / f"{prefix}_sheet.png"
    cv2.imwrite(str(sheet_path), sheet)
    saved_crops["sheet"] = str(sheet_path)
    return saved_crops


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Extract diagnostic crops across stages 2-x..6-x from a TFT VOD")
    parser.add_argument("--url", type=str, default="https://www.youtube.com/watch?v=LfDd8SVeCD8")
    parser.add_argument("--out-dir", type=str, default=str(REPO_ROOT / "trainer" / "debug_crops"))
    parser.add_argument("--cookies-from-browser", type=str, default="")
    parser.add_argument(
        "--seeks",
        type=str,
        default="240,420,600,780,960,1140,1320,1500,1680,1860,2040,2220",
    )
    args = parser.parse_args(argv)

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    cookies = args.cookies_from_browser.strip() or None
    extractor = VodVisionExtractor()
    seeks = [int(s.strip()) for s in args.seeks.split(",") if s.strip()]
    candidates: list[dict[str, Any]] = []

    def _scan_url(target_url: str) -> None:
        stream_url, http_headers = resolve_stream_info(target_url, cookies_from_browser=cookies)
        for sec in seeks:
            bgr, stream_url, http_headers = grab_frame_from_stream_bgr(
                stream_url, http_headers, sec, fallback_url=target_url, cookies=cookies
            )
            if bgr is None:
                continue
            obs = extractor.inspect_frame_bgr(bgr, ts_sec=float(sec))
            print(
                f"[debug_vod_crops] ({target_url[-11:]}) t={sec}s stage={obs['stage']} gold={obs['gold']} "
                f"lvl={obs['level']} xp={obs['xp']} hp={obs['hp']} gutter={obs['gutter_passed']}",
                flush=True,
            )
            if obs.get("stage") or obs.get("gold") is not None or obs.get("level") is not None:
                candidates.append({"sec": sec, "bgr": bgr, "obs": obs})

    _scan_url(args.url)
    if len(candidates) < 5 and "KNh2NAgdNYY" not in args.url:
        print("[debug_vod_crops] <5 HUD frames on primary URL, filling from KNh2NAgdNYY...", flush=True)
        _scan_url("https://www.youtube.com/watch?v=KNh2NAgdNYY")

    # Select up to 1 frame per stage_major in {2,3,4,5,6}, then fill remaining up to >=5 distinct frames
    selected: list[dict[str, Any]] = []
    seen_majors: set[str] = set()
    for cand in candidates:
        st = str(cand["obs"].get("stage") or "")
        maj = st.split("-")[0] if "-" in st else ""
        if maj in {"2", "3", "4", "5", "6"} and maj not in seen_majors:
            seen_majors.add(maj)
            selected.append(cand)
    for cand in candidates:
        if len(selected) >= 6:
            break
        if cand not in selected:
            selected.append(cand)

    summary_rows: list[dict[str, Any]] = []
    for idx, item in enumerate(selected, start=1):
        sec = int(item["sec"])
        bgr = item["bgr"]
        obs = item["obs"]
        prefix = f"f{idx}_t{sec}"
        full_path = out_dir / f"{prefix}_full.png"
        cv2.imwrite(str(full_path), draw_annotated_full(bgr, extractor.roi))
        crops = build_contact_sheet(bgr, extractor.roi, extractor, obs, prefix, out_dir)
        summary_rows.append(
            {
                "prefix": prefix,
                "seek_sec": sec,
                "stage": obs.get("stage"),
                "gold": obs.get("gold"),
                "level": obs.get("level"),
                "xp": obs.get("xp"),
                "hp": obs.get("hp"),
                "win_streak": obs.get("win_streak"),
                "loss_streak": obs.get("loss_streak"),
                "gutter_passed": obs.get("gutter_passed"),
                "shop_count": sum(1 for s in obs.get("shop", []) if s.get("championId")),
                "full": str(full_path),
                **crops,
            }
        )

    summary_path = out_dir / "summary.json"
    summary_path.write_text(json.dumps(summary_rows, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"captured": len(summary_rows), "summaryPath": str(summary_path)}))
    return 0 if len(summary_rows) >= 5 else 2


if __name__ == "__main__":
    raise SystemExit(main())
