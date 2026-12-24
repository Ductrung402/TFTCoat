from __future__ import annotations

import argparse
from collections import Counter, deque
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import urllib.parse
from pathlib import Path
from typing import Any

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
SIDECAR_SRC = REPO_ROOT / "sidecar" / "src"
TRAINER_SCRIPTS = Path(__file__).resolve().parent
for p in (str(SIDECAR_SRC), str(TRAINER_SCRIPTS)):
    if p not in sys.path:
        sys.path.insert(0, p)

from capture import compute_game_rect, norm_to_pixel_rect  # noqa: E402
from digit_glyph import DigitGlyphMatcher, classify_streak_color  # noqa: E402
from feature_builder import SCHEMA_VERSION, build_feature_vector, parse_stage  # noqa: E402
from item_template import ItemTemplateMatcher  # noqa: E402
from onnx_augment import OnnxAugmentClassifier  # noqa: E402
from shop_vision import ShopArtTemplateMatcher, check_shop_strip_gutter_gate  # noqa: E402
from ws_server import CAROUSEL_STAGES, default_roi_profile  # noqa: E402

PVE_STAGES = {"1-1", "1-2", "1-3", "1-4", "2-7", "3-7", "4-7", "5-7"}
AUGMENT_STAGES = {"2-1", "3-2", "4-2"}
REWIND_STAGES = {"1-1", "1-2", "1-3", "1-4", "2-1", "2-2"}
_CHECKLIST_UNCHECKED_RE = re.compile(r"^\s*-\s*\[\s\]\s+(https?://\S+)")
_CHECKLIST_CHECKED_RE = re.compile(r"^\s*-\s*\[[xX]\]\s+")
_BARE_URL_RE = re.compile(r"^\s*(https?://\S+)")
_PTS_RE = re.compile(r"pts_time:\s*([0-9]+(?:\.[0-9]+)?)")


def parse_url_queue(path: Path) -> list[str]:
    """Read unfinished YouTube URLs from checklist/plain lines sequentially."""
    if not path.exists():
        return []
    urls: list[str] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or _CHECKLIST_CHECKED_RE.match(stripped):
            continue
        m_todo = _CHECKLIST_UNCHECKED_RE.match(stripped)
        if m_todo:
            urls.append(m_todo.group(1).strip())
            continue
        m_bare = _BARE_URL_RE.match(stripped)
        if m_bare:
            urls.append(m_bare.group(1).strip())
    return urls


def extract_youtube_video_id(url: str) -> str:
    parsed = urllib.parse.urlparse(url)
    qs = urllib.parse.parse_qs(parsed.query)
    if "v" in qs and qs["v"]:
        return re.sub(r"[^a-zA-Z0-9_-]", "", qs["v"][0])
    parts = [p for p in parsed.path.split("/") if p]
    if parts:
        return re.sub(r"[^a-zA-Z0-9_-]", "", parts[-1])
    return "vod"


def mark_url_done(path: Path, url: str, rounds_count: int) -> bool:
    """Atomically mark a completed checklist or bare URL line as `- [x] <url> <!-- N rounds -->`."""
    if not path.exists():
        return False
    lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
    updated = False
    new_lines: list[str] = []
    for raw in lines:
        nl = "\r\n" if raw.endswith("\r\n") else ("\n" if raw.endswith("\n") else "")
        body = raw.rstrip("\r\n")
        if not updated:
            m_todo = _CHECKLIST_UNCHECKED_RE.match(body)
            m_bare = _BARE_URL_RE.match(body)
            matched_url = m_todo.group(1).strip() if m_todo else (m_bare.group(1).strip() if m_bare else "")
            if matched_url == url:
                new_lines.append(f"- [x] {url} <!-- {rounds_count} rounds -->{nl}")
                updated = True
                continue
        new_lines.append(raw)

    if not updated:
        return False
    tmp = path.with_suffix(".md.tmp")
    tmp.write_text("".join(new_lines), encoding="utf-8")
    tmp.replace(path)
    return True


def is_pvp_round(stage: str) -> bool:
    if not re.match(r"^[1-8]-[1-7]$", stage):
        return False
    if stage in CAROUSEL_STAGES or stage in PVE_STAGES or stage.startswith("1-"):
        return False
    return True


def _stage_rank(stage: str) -> int:
    maj, min_s = parse_stage(stage)
    return maj * 10 + min_s


class VodMatchSplitter:
    """
    Long VOD/Livestream match splitter:
    - Never terminates match_id on short Alt+Tab gaps (only splits on continuous HUD loss >= 100s).
    - Requires 2 consecutive valid rewind observations (1-x/2-1/2-2 after stage >= 3) so a single
      glitched 5-1 -> 3-1 or 5-1 -> 2-1 frame cannot fracture a match into fake segments.
    """

    def __init__(
        self,
        video_id: str,
        hud_loss_split_sec: float = 100.0,
        rewind_confirm_ticks: int = 2,
    ) -> None:
        self.video_id = video_id
        self.hud_loss_split_sec = max(90.0, float(hud_loss_split_sec))
        self.rewind_confirm_ticks = max(2, int(rewind_confirm_ticks))
        self.match_index = 0
        self.prev_stage_major = 0
        self.hud_lost_since: float | None = None
        self.rewind_streak = 0

    @property
    def current_match_id(self) -> str:
        return f"{self.video_id}_m{max(1, self.match_index)}"

    def observe(self, timestamp_sec: float, stage: str | None, valid_hud: bool) -> tuple[str | None, bool]:
        if not valid_hud or not stage:
            self.rewind_streak = 0
            if self.match_index > 0 and self.hud_lost_since is None:
                self.hud_lost_since = float(timestamp_sec)
            return (self.current_match_id if self.match_index > 0 else None), False

        stage_major, _ = parse_stage(stage)
        long_lobby_gap = (
            self.match_index > 0
            and self.hud_lost_since is not None
            and (float(timestamp_sec) - self.hud_lost_since) >= self.hud_loss_split_sec
        )

        is_rewind_candidate = self.match_index > 0 and self.prev_stage_major >= 3 and stage in REWIND_STAGES
        if is_rewind_candidate:
            self.rewind_streak += 1
        else:
            self.rewind_streak = 0

        confirmed_rewind = self.rewind_streak >= self.rewind_confirm_ticks

        if self.match_index == 0 or long_lobby_gap or confirmed_rewind:
            self.match_index += 1
            self.rewind_streak = 0
            self.prev_stage_major = stage_major
            self.hud_lost_since = None
            return self.current_match_id, True

        # Reject transient 1-frame rewind or backward jump (e.g. 5-1 -> 3-1 or 2-1 single glitch)
        if self.prev_stage_major >= 3 and stage_major < self.prev_stage_major:
            self.hud_lost_since = None
            return self.current_match_id, False

        self.hud_lost_since = None
        self.prev_stage_major = max(self.prev_stage_major, stage_major)
        return self.current_match_id, True


class DualFrameGate:
    """
    Accepts frames only when stage, gold, and level are valid AND
    Shop-Strip Gutter Gate passes (exempting augment_pick on 2-1/3-2/4-2).
    """

    @staticmethod
    def should_accept(
        stage: str | None,
        gold: int | None,
        level: int | None,
        gutter_passed: bool,
        is_augment_pick: bool = False,
    ) -> bool:
        if not stage:
            return False
        if is_augment_pick and stage in AUGMENT_STAGES:
            return True
        if gold is None or level is None:
            return False
        return bool(gutter_passed)


class MultiFrameVoter:
    """
    Collects 2-3 consecutive valid frames within the same (match_id, stage, phase)
    and outputs mode consensus for gold, hp, level, and item_bench.
    """

    def __init__(self, window_size: int = 3) -> None:
        self.window_size = max(2, int(window_size))
        self._key: tuple[str, str, str] | None = None
        self._buffer: list[dict[str, Any]] = []

    def push(self, obs: dict[str, Any]) -> dict[str, Any] | None:
        key = (str(obs.get("match_id", "")), str(obs.get("stage", "")), str(obs.get("phase", "planning")))
        if self._key != key:
            self._key = key
            self._buffer = []
        self._buffer.append(obs)
        if len(self._buffer) > self.window_size:
            self._buffer = self._buffer[-self.window_size :]
        if len(self._buffer) < 2:
            return None
        return self.consensus()

    def consensus(self) -> dict[str, Any] | None:
        if not self._buffer:
            return None
        golds = Counter(int(r.get("gold", 0)) for r in self._buffer)
        hp_vals = [int(r["hp"]) for r in self._buffer if r.get("hp") is not None]
        hps = Counter(hp_vals)
        levels = Counter(int(r.get("level", 1)) for r in self._buffer)

        def _bench_sig(r: dict[str, Any]) -> tuple[tuple[str, int], ...]:
            items = r.get("item_bench") or []
            pairs = sorted((str(it["itemId"]), int(it["count"])) for it in items if isinstance(it, dict))
            return tuple(pairs)

        benches = Counter(_bench_sig(r) for r in self._buffer)
        mode_bench_sig = benches.most_common(1)[0][0]
        latest = dict(self._buffer[-1])
        latest["gold"] = golds.most_common(1)[0][0]
        latest["hp"] = hps.most_common(1)[0][0] if hps else None
        latest["level"] = levels.most_common(1)[0][0]
        latest["item_bench"] = [{"itemId": k, "count": c} for k, c in mode_bench_sig]
        return latest


def _sanitize_state_copy(obs: dict[str, Any]) -> dict[str, Any]:
    clean = dict(obs)
    clean.pop("match_id", None)
    clean_shop: list[dict[str, Any]] = []
    for slot in clean.get("shop") or []:
        if not isinstance(slot, dict):
            continue
        sc = dict(slot)
        if sc.get("championId") is None or float(sc.get("confidence", 0.0) or 0.0) <= 0.0:
            sc["cost"] = None
        clean_shop.append(sc)
    clean["shop"] = clean_shop
    return clean


def pair_pvp_rounds(observations: list[dict[str, Any]], min_pvp_rounds: int = 6) -> list[dict[str, Any]]:
    """
    Chronologically pair (state_pre, state_post) per PvP round per match_id:
    - Enforces strictly monotonic stage rank & ts_sec, non-decreasing level, HP temporal sanity (<= +15),
      max 75s round merge guard, and minimum PvP round threshold per match (>= min_pvp_rounds).
    - Tracks match-wide augments & seen items across rounds.
    - Standardizes hp_delta_next_3 = hp_pre[i+k] - hp_pre[i] (losing HP <= 0, None on final round).
    """
    by_match: dict[str, list[dict[str, Any]]] = {}
    for row in observations:
        mid = str(row.get("match_id", "")).strip()
        if mid:
            by_match.setdefault(mid, []).append(row)

    paired: list[dict[str, Any]] = []
    for mid, raw_seq in by_match.items():
        seq = sorted(raw_seq, key=lambda r: float(r.get("ts_sec", 0.0) or 0.0))

        # Match-level temporal accumulators
        last_valid_hp: int | None = None
        last_hp_ts: float | None = None
        pending_hp_override: int | None = None
        max_level_seen = 1
        last_stage_rank = -1
        last_stage_major = 0
        tracked_augments: list[str] = []
        seen_match_items: set[str] = set()

        # Group strictly monotonically into PvP round buckets (max 75s window per round)
        round_buckets: list[list[dict[str, Any]]] = []
        cur_bucket: list[dict[str, Any]] = []

        for obs in seq:
            st = str(obs.get("stage", ""))
            ts = float(obs.get("ts_sec", 0.0) or 0.0)

            for aid in obs.get("offered_augments") or []:
                sa = str(aid).strip()
                if sa and sa not in tracked_augments:
                    tracked_augments.append(sa)
            for it in obs.get("item_bench") or []:
                if isinstance(it, dict) and it.get("itemId"):
                    seen_match_items.add(str(it["itemId"]))

            if obs.get("phase") == "augment_pick" and (obs.get("gold") is None or obs.get("level") is None):
                continue

            if not is_pvp_round(st):
                continue

            rank = _stage_rank(st)
            maj, _ = parse_stage(st)
            if rank < last_stage_rank:
                continue
            if last_stage_major > 0 and (maj - last_stage_major) > 1:
                continue
            last_stage_rank = rank
            last_stage_major = maj

            # Level monotonicity
            lvl = obs.get("level")
            if lvl is None or int(lvl) < max_level_seen:
                lvl_fixed = max_level_seen
            else:
                lvl_fixed = max(1, min(10, int(lvl)))
                max_level_seen = lvl_fixed

            # Two-sided HP temporal sanity with anti-lockout confirmation:
            # - Allow healing up to +15; reject sudden upward corruption spikes.
            # - Reject sudden single-round downward cliffs (> max_drop) such as truncated 47->6 reads.
            # - If two consecutive rejected readings agree within <=5 HP, release lockout.
            raw_hp = obs.get("hp")
            if raw_hp is None:
                hp_fixed = last_valid_hp if last_valid_hp is not None else 100
            else:
                cand_hp = max(0, min(100, int(raw_hp)))
                if last_valid_hp is not None:
                    dt = max(0.0, ts - last_hp_ts) if last_hp_ts is not None else 0.0
                    max_drop = 30 + int(dt // 45.0) * 25
                    too_high = cand_hp > (last_valid_hp + 15)
                    too_low = (last_valid_hp - cand_hp) > max_drop
                    if too_high or too_low:
                        if pending_hp_override is not None and abs(cand_hp - pending_hp_override) <= 5:
                            hp_fixed = cand_hp
                            last_valid_hp = cand_hp
                            last_hp_ts = ts
                            pending_hp_override = None
                        else:
                            pending_hp_override = cand_hp
                            hp_fixed = last_valid_hp
                    else:
                        hp_fixed = cand_hp
                        last_valid_hp = cand_hp
                        last_hp_ts = ts
                        pending_hp_override = None
                else:
                    hp_fixed = cand_hp
                    last_valid_hp = cand_hp
                    last_hp_ts = ts
                    pending_hp_override = None

            enriched = dict(obs)
            enriched["level"] = lvl_fixed
            enriched["hp"] = hp_fixed
            enriched["tracked_augments"] = list(tracked_augments)
            enriched["seen_match_items"] = sorted(seen_match_items)

            if not cur_bucket:
                cur_bucket = [enriched]
            else:
                same_stage = cur_bucket[0]["stage"] == st
                within_window = (ts - float(cur_bucket[0].get("ts_sec", 0.0) or 0.0)) <= 75.0
                if same_stage and within_window:
                    cur_bucket.append(enriched)
                else:
                    round_buckets.append(cur_bucket)
                    cur_bucket = [enriched]

        if cur_bucket:
            round_buckets.append(cur_bucket)

        if len(round_buckets) < min_pvp_rounds:
            continue

        match_rounds: list[dict[str, Any]] = []
        for idx, bucket in enumerate(round_buckets):
            pre_raw = bucket[0]
            post_raw = bucket[-1]
            state_pre = _sanitize_state_copy(pre_raw)
            state_post = _sanitize_state_copy(post_raw)

            pre_ts = float(state_pre.get("ts_sec", 0.0) or 0.0)
            post_ts = float(state_post.get("ts_sec", pre_ts) or pre_ts)
            round_dur = round(max(0.0, post_ts - pre_ts), 2)
            incomplete_post = len(bucket) < 2 or round_dur < 12.0

            pre_lvl = int(state_pre.get("level", 1))
            post_lvl = max(pre_lvl, int(state_post.get("level", pre_lvl)))
            pre_gold = int(state_pre.get("gold", 0))
            post_gold = int(state_post.get("gold", pre_gold))
            hp_pre = int(state_pre.get("hp", 100))

            # Recent HP trend over last 2 PvP rounds
            if idx >= 1:
                prev_hp = int(match_rounds[idx - 1]["hp_pre"])
                state_pre["hp_trend_recent"] = float(hp_pre - prev_hp)
            else:
                state_pre["hp_trend_recent"] = 0.0

            match_rounds.append(
                {
                    "schema_version": SCHEMA_VERSION,
                    "match_id": mid,
                    "stage": str(state_pre["stage"]),
                    "state_pre": state_pre,
                    "state_post": state_post,
                    "round_duration_sec": round_dur,
                    "incomplete_post": incomplete_post,
                    "delta_level": max(0, post_lvl - pre_lvl),
                    "gold_spent": max(0, pre_gold - post_gold),
                    "gold_after": post_gold,
                    "hp_pre": hp_pre,
                    "hp_delta_next_3": None,
                    "features": build_feature_vector(state_pre).tolist(),
                }
            )

        n_rounds = len(match_rounds)
        for i in range(n_rounds):
            if i == n_rounds - 1:
                match_rounds[i]["hp_delta_next_3"] = None
            else:
                k = min(3, (n_rounds - 1) - i)
                future_hp = float(match_rounds[i + k]["hp_pre"])
                now_hp = float(match_rounds[i]["hp_pre"])
                match_rounds[i]["hp_delta_next_3"] = round(future_hp - now_hp, 2)

        paired.extend(match_rounds)

    return paired


def resolve_ffmpeg_exe() -> str:
    env_ff = os.environ.get("FFMPEG_EXE", "").strip()
    if env_ff and Path(env_ff).exists():
        return env_ff
    found = shutil.which("ffmpeg")
    if found:
        return found
    local_app = Path(os.environ.get("LOCALAPPDATA", ""))
    winget_root = local_app / "Microsoft" / "WinGet" / "Links" / "ffmpeg.exe"
    if winget_root.exists():
        return str(winget_root)
    try:
        import imageio_ffmpeg  # type: ignore

        return str(imageio_ffmpeg.get_ffmpeg_exe())
    except Exception:
        return "ffmpeg"


def resolve_stream_info(
    url: str,
    cookies_from_browser: str | None = None,
) -> tuple[str, dict[str, str]]:
    cmd = [
        sys.executable,
        "-m",
        "yt_dlp",
        "-j",
        "-f",
        "bestvideo[height=1080][vcodec^=avc1]/bestvideo[height=1080]",
    ]
    if cookies_from_browser:
        cmd.extend(["--cookies-from-browser", cookies_from_browser])
    cmd.append(url)
    proc = subprocess.run(cmd, capture_output=True, text=True, check=True, timeout=60)
    lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
    if not lines:
        raise RuntimeError(f"yt-dlp returned no metadata for {url}")
    info = json.loads(lines[0])
    stream_url = str(info.get("url") or "").strip()
    if not stream_url:
        raise RuntimeError(f"yt-dlp returned no 1080p stream URL for {url}")
    raw_headers = info.get("http_headers") or {}
    headers = {str(k): str(v) for k, v in raw_headers.items() if k and v is not None}
    return stream_url, headers


def resolve_stream_url(url: str, cookies_from_browser: str | None = None) -> str:
    stream_url, _headers = resolve_stream_info(url, cookies_from_browser=cookies_from_browser)
    return stream_url


def build_ffmpeg_header_args(http_headers: dict[str, str] | None = None) -> list[str]:
    if not http_headers:
        return []
    args: list[str] = []
    ua = ""
    extra_lines: list[str] = []
    for k, v in http_headers.items():
        if k.lower() == "user-agent":
            ua = v
        else:
            extra_lines.append(f"{k}: {v}\r\n")
    if ua:
        args.extend(["-user_agent", ua])
    if extra_lines:
        args.extend(["-headers", "".join(extra_lines)])
    return args


def build_ffmpeg_cmd(
    stream_url: str,
    mode: str = "vod",
    http_headers: dict[str, str] | None = None,
    with_showinfo: bool = True,
) -> list[str]:
    ffmpeg_exe = resolve_ffmpeg_exe()
    loglevel = "info" if with_showinfo else "error"
    pre_input = [
        ffmpeg_exe,
        "-loglevel",
        loglevel,
        "-reconnect",
        "1",
        "-reconnect_streamed",
        "1",
        "-reconnect_delay_max",
        "5",
        *build_ffmpeg_header_args(http_headers),
    ]
    vf_suffix = ",showinfo" if with_showinfo else ""
    if mode == "live":
        return [
            *pre_input,
            "-i",
            stream_url,
            "-vf",
            f"fps=0.5,scale=1920:1080{vf_suffix}",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "bgr24",
            "pipe:1",
        ]
    return [
        *pre_input,
        "-skip_frame",
        "nokey",
        "-i",
        stream_url,
        "-fps_mode",
        "passthrough",
        "-vf",
        f"scale=1920:1080{vf_suffix}",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "bgr24",
        "pipe:1",
    ]


class VodVisionExtractor:
    def __init__(self) -> None:
        self.roi = default_roi_profile()
        cache_dir = REPO_ROOT / "resources" / "meta-cache"
        digit_dir = cache_dir / "digit-templates"
        self.digits = DigitGlyphMatcher(digit_dir if digit_dir.exists() else None)
        self.items = ItemTemplateMatcher()
        self.items.load_from_files(cache_dir / "item-templates.json", cache_dir / "item-templates.bin")
        self.shop_art = ShopArtTemplateMatcher()
        self.shop_art.load_from_files(cache_dir / "shop-templates.json", cache_dir / "shop-templates.bin")
        self.aug_cls = OnnxAugmentClassifier(models_dir=str(REPO_ROOT / "models"), conf_threshold=0.78, threads=2)

    def inspect_frame_bgr(self, bgr: np.ndarray, ts_sec: float) -> dict[str, Any]:
        rgb = bgr[:, :, ::-1]
        g_rect = compute_game_rect(rgb.shape[1], rgb.shape[0])

        def grab(r: dict[str, float]) -> np.ndarray:
            x, y, w, h = norm_to_pixel_rect(g_rect, r)
            return rgb[y : y + h, x : x + w]

        stage = self.digits.parse_stage(grab(self.roi["stageText"]))
        gold = self.digits.parse_int(grab(self.roi["playerGold"]), min_val=0, max_val=999, brightness_threshold=170)
        level = self.digits.parse_int(grab(self.roi["playerLevel"]), min_val=1, max_val=10, brightness_threshold=160)
        xp = self.digits.parse_xp(grab(self.roi["playerXp"]))
        hp = self.digits.parse_player_hp_from_hp_list(grab(self.roi["hpList"]))

        streak_icon_roi = self.roi.get("playerStreakIcon") or self.roi["playerStreak"]
        streak_kind = classify_streak_color(grab(streak_icon_roi))
        streak_val = self.digits.parse_int(grab(self.roi["playerStreak"]), min_val=0, max_val=20, brightness_threshold=160) or 0

        gutter_ok, _meta = check_shop_strip_gutter_gate(rgb, g_rect, self.roi["shopSlots"])

        offered_augments: list[str] = []
        aug_hits = 0
        if stage in AUGMENT_STAGES and not gutter_ok:
            for card in self.roi["augmentCards"]:
                dec = self.aug_cls.classify_icon(grab(card["icon"]))
                if dec.confidence >= 0.60:
                    aug_hits += 1
                    aid = dec.augment_id or (dec.candidates[0] if dec.candidates else dec.canonical)
                    if aid:
                        offered_augments.append(aid)

        shop: list[dict[str, Any]] = []
        has_five_cost_in_shop = False
        if gutter_ok and self.shop_art.get_template_count() > 0:
            for idx in range(5):
                cost_val = self.digits.parse_shop_cost(grab(self.roi["shopCostSlots"][idx]))
                hit = self.shop_art.match_art_roi(grab(self.roi["shopArtSlots"][idx]), cost_hint=cost_val)
                if hit is not None and hit.similarity > 0.0:
                    slot_cost = cost_val if cost_val is not None else hit.cost
                    if slot_cost == 5:
                        has_five_cost_in_shop = True
                    shop.append(
                        {
                            "slotIndex": idx,
                            "championId": hit.champion_id,
                            "cost": slot_cost,
                            "confidence": hit.similarity,
                        }
                    )
                else:
                    shop.append(
                        {
                            "slotIndex": idx,
                            "championId": None,
                            "cost": None,
                            "confidence": 0.0,
                        }
                    )

        # Shop cross-check: Stage >= 5 with a 5-cost shop unit cannot be level 4 (blocks 9 -> 4 misreads)
        if stage and parse_stage(stage)[0] >= 5 and has_five_cost_in_shop and level is not None and level < 7:
            level = None

        item_counts: Counter[str] = Counter()
        for roi_item in self.roi["itemBench"]:
            patch = grab(roi_item)
            if float(np.std(patch)) < 14.0:
                continue
            hit_item = self.items.match_slot_roi(patch, inset_ratio=0.12)
            if hit_item and hit_item.key:
                item_counts[hit_item.key] += 1

        is_aug_pick = aug_hits >= 2
        valid_hud = (stage is not None and gold is not None and level is not None) or (
            stage in AUGMENT_STAGES and is_aug_pick
        )
        return {
            "ts_sec": round(float(ts_sec), 2),
            "stage": stage,
            "gold": gold,
            "level": level,
            "xp": {"current": xp[0], "max": xp[1]} if xp else None,
            "hp": hp,
            "win_streak": streak_val if streak_kind == "win" else 0,
            "loss_streak": streak_val if streak_kind == "loss" else 0,
            "gutter_passed": gutter_ok,
            "is_augment_pick": is_aug_pick,
            "offered_augments": offered_augments if is_aug_pick else [],
            "phase": "augment_pick" if is_aug_pick else "planning",
            "valid_hud": valid_hud,
            "shop": shop,
            "item_bench": [{"itemId": k, "count": int(c)} for k, c in item_counts.items()],
        }


def process_vod_stream(
    url: str,
    mode: str = "vod",
    cookies_from_browser: str | None = None,
    max_frames: int = 0,
    max_duration_sec: float = 0.0,
    min_pvp_rounds: int = 6,
) -> list[dict[str, Any]]:
    stream_url, http_headers = resolve_stream_info(url, cookies_from_browser=cookies_from_browser)
    cmd = build_ffmpeg_cmd(stream_url, mode=mode, http_headers=http_headers, with_showinfo=True)
    frame_bytes = 1920 * 1080 * 3
    extractor = VodVisionExtractor()
    splitter = VodMatchSplitter(extract_youtube_video_id(url))
    voter = MultiFrameVoter(window_size=3)

    pts_queue: deque[float] = deque()
    pts_lock = threading.Lock()

    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdout is not None
    assert proc.stderr is not None

    def _stderr_reader() -> None:
        try:
            for raw_line in iter(proc.stderr.readline, b""):
                line = raw_line.decode("utf-8", "ignore")
                m = _PTS_RE.search(line)
                if m:
                    with pts_lock:
                        pts_queue.append(float(m.group(1)))
        except Exception:
            pass

    reader_thread = threading.Thread(target=_stderr_reader, daemon=True)
    reader_thread.start()

    observations: list[dict[str, Any]] = []
    idx = 0
    dt = 2.0 if mode == "live" else 4.0
    last_pts = 0.0
    try:
        while True:
            raw = proc.stdout.read(frame_bytes)
            if len(raw) < frame_bytes:
                break
            idx += 1
            with pts_lock:
                ts_sec = pts_queue.popleft() if pts_queue else (last_pts + dt)
            last_pts = ts_sec

            if max_duration_sec > 0 and ts_sec > max_duration_sec:
                break

            if idx % 20 == 0:
                print(
                    f"[extract_vod_snapshots]   t={ts_sec:.0f}s ({idx} keyframes, {len(observations)} voted obs)...",
                    flush=True,
                )

            bgr = np.frombuffer(raw, dtype=np.uint8).reshape((1080, 1920, 3))
            obs = extractor.inspect_frame_bgr(bgr, ts_sec=ts_sec)
            match_id, is_valid = splitter.observe(obs["ts_sec"], obs["stage"], obs["valid_hud"])
            if not is_valid or not match_id:
                continue
            if not DualFrameGate.should_accept(
                obs["stage"],
                obs["gold"],
                obs["level"],
                obs["gutter_passed"],
                obs["is_augment_pick"],
            ):
                continue
            obs["match_id"] = match_id
            if obs["is_augment_pick"] and obs["offered_augments"]:
                observations.append(obs)
            else:
                voted = voter.push(obs)
                if voted is not None:
                    observations.append(voted)
            if max_frames > 0 and idx >= max_frames:
                break
    finally:
        for pipe in (proc.stdout, proc.stderr):
            try:
                pipe.close()
            except Exception:
                pass
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()

    return pair_pvp_rounds(observations, min_pvp_rounds=min_pvp_rounds)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Stream YouTube VOD/Live into RAM & extract TFT Set 19 snapshots")
    parser.add_argument("--urls", type=str, default=str(REPO_ROOT / "trainer" / "url.md"))
    parser.add_argument("--url", type=str, default="")
    parser.add_argument("--output", type=str, default=str(REPO_ROOT / "trainer" / "data" / "raw_snapshots.jsonl"))
    parser.add_argument("--mode", choices=["vod", "live"], default="vod")
    parser.add_argument("--cookies-from-browser", type=str, default="")
    parser.add_argument("--max-frames", type=int, default=0)
    parser.add_argument("--max-duration-sec", type=float, default=0.0)
    parser.add_argument("--min-pvp-rounds", type=int, default=6)
    args = parser.parse_args(argv)

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    cookies = args.cookies_from_browser.strip() or None

    if args.url.strip():
        rounds = process_vod_stream(
            args.url.strip(),
            mode=args.mode,
            cookies_from_browser=cookies,
            max_frames=args.max_frames,
            max_duration_sec=args.max_duration_sec,
            min_pvp_rounds=args.min_pvp_rounds,
        )
        with out_path.open("w", encoding="utf-8") as fh:
            for row in rounds:
                fh.write(json.dumps(row, ensure_ascii=False) + "\n")
        print(f"[extract_vod_snapshots] Single URL finished -> {len(rounds)} PvP rounds saved to {out_path}")
        return 0

    urls_path = Path(args.urls)
    queue = parse_url_queue(urls_path)
    if not queue:
        print(f"[extract_vod_snapshots] No pending URLs in {urls_path}")
        return 0

    for url in queue:
        print(f"[extract_vod_snapshots] Processing: {url}")
        try:
            rounds = process_vod_stream(
                url,
                mode=args.mode,
                cookies_from_browser=cookies,
                max_frames=args.max_frames,
                max_duration_sec=args.max_duration_sec,
                min_pvp_rounds=args.min_pvp_rounds,
            )
            with out_path.open("a", encoding="utf-8") as fh:
                for row in rounds:
                    fh.write(json.dumps(row, ensure_ascii=False) + "\n")
            mark_url_done(urls_path, url, len(rounds))
            print(f"[extract_vod_snapshots] Done {url} -> {len(rounds)} PvP rounds saved.")
        except Exception as exc:  # noqa: BLE001
            print(f"[extract_vod_snapshots] ERROR on {url}: {exc} (continuing next link)", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
