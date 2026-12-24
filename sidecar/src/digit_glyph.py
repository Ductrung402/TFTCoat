from __future__ import annotations

import re
from pathlib import Path

import numpy as np
from PIL import Image

VALID_SET19_MAX_XP: set[int] = {2, 6, 10, 20, 36, 48, 56, 60, 68, 76, 80, 84}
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

# 7x5 normalized bitmap templates for digits 0-9, '-', and '/'
_GLYPH_PATTERNS: dict[str, list[str]] = {
    "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
}


def _compile_templates() -> dict[str, np.ndarray]:
    out: dict[str, np.ndarray] = {}
    for ch, rows in _GLYPH_PATTERNS.items():
        mat = np.array([[1.0 if c == "1" else 0.0 for c in row] for row in rows], dtype=np.float32)
        out[ch] = mat
    return out


_TEMPLATES = _compile_templates()


def _resize_mask_7x5(mask: np.ndarray) -> np.ndarray:
    bh, bw = mask.shape
    ry = np.linspace(0, bh - 1, 7).astype(int)
    rx = np.linspace(0, bw - 1, 5).astype(int)
    return mask[np.ix_(ry, rx)].astype(np.float32)


def _norm_16x12_vec(mask: np.ndarray) -> np.ndarray:
    arr = (
        np.asarray(
            Image.fromarray((mask * 255.0).astype(np.uint8)).resize((12, 16), Image.Resampling.BILINEAR),
            dtype=np.float32,
        )
        / 255.0
    )
    vec = arr.reshape(-1)
    vec = vec - float(np.mean(vec))
    norm = float(np.linalg.norm(vec))
    return (vec / norm).astype(np.float32) if norm > 1e-6 else np.zeros_like(vec, dtype=np.float32)


def render_synthetic_text(text: str, scale: int = 3) -> np.ndarray:
    """Utility to render crisp white glyphs on black RGB background (also used in tests)."""
    glyphs: list[np.ndarray] = []
    for ch in text:
        tpl = _TEMPLATES.get(ch)
        if tpl is None:
            continue
        up = np.kron(tpl, np.ones((scale, scale), dtype=np.float32))
        glyphs.append(up)
        glyphs.append(np.zeros((7 * scale, scale), dtype=np.float32))
    if not glyphs:
        return np.zeros((7 * scale, 5 * scale, 3), dtype=np.uint8)
    canvas = np.hstack([np.zeros((7 * scale, scale), dtype=np.float32)] + glyphs)
    pad = np.zeros((scale * 2, canvas.shape[1]), dtype=np.float32)
    full = np.vstack([pad, canvas, pad])
    rgb = np.stack([full, full, full], axis=-1) * 255.0
    return rgb.astype(np.uint8)


def _disambiguate_digit(box: np.ndarray, top_ch: str, scores: dict[str, float]) -> str:
    """Apply geometric stroke rules on tight glyph mask to separate 6/5, 9/4, 5/3, and 1/7."""
    bh, bw = box.shape
    if bh < 7 or bw < 4:
        return top_ch

    # Helper quadrant densities on normalized 7x5 projection
    m = _resize_mask_7x5(box)
    upper_left = float(m[1:3, 0:2].mean())
    lower_left = float(m[4:6, 0:2].mean())
    upper_right = float(m[1:3, 3:5].mean())
    mid_bar = float(m[3:5, 1:4].mean())
    top_row = float(m[0, :].mean())
    bot_left = float(m[5:7, 0:2].mean())

    if top_ch in ("5", "6") and "5" in scores and "6" in scores:
        if abs(scores["5"] - scores["6"]) < 0.25:
            # '6' has solid closed lower-left wall + open upper-right; '5' has open lower-left + solid upper-left
            score_6 = lower_left - 0.5 * upper_right
            score_5 = upper_left - 0.6 * lower_left
            return "6" if score_6 > score_5 else "5"

    if top_ch in ("5", "3") and "5" in scores and "3" in scores:
        if abs(scores["5"] - scores["3"]) < 0.25:
            # '5' has upper-left stem; '3' is open in upper-left
            return "5" if upper_left >= 0.45 else "3"

    if top_ch in ("9", "4") and "9" in scores and "4" in scores:
        if abs(scores["9"] - scores["4"]) < 0.25:
            # '9' has rounded top & curved bottom tail; '4' has empty bottom-left + lower crossbar
            score_9 = top_row * 0.8 + bot_left * 0.5
            score_4 = mid_bar * 0.4 + (1.0 - top_row) * 0.5
            return "4" if (bot_left < 0.15 and upper_left < 0.35) or score_4 > score_9 + 0.1 else "9"

    if top_ch in ("1", "7") and "1" in scores and "7" in scores:
        if abs(scores["1"] - scores["7"]) < 0.25:
            ar = bw / max(1.0, float(bh))
            if ar < 0.56 or float(m[0, 0:3].mean()) < 0.45:
                return "1"
            if float(m[0, :].mean()) >= 0.75 and float(m[5:7, 0:2].mean()) < 0.2:
                return "7"

    return top_ch


class DigitGlyphMatcher:
    """Lightweight CPU/NumPy connected-component bitmap matcher for TFT HUD digits, Stage, XP, HP & Shop Cost."""

    def __init__(self, digit_templates_dir: str | Path | None = None) -> None:
        self.external_templates: dict[str, tuple[np.ndarray, float]] = {}
        if digit_templates_dir is not None:
            self.load_png_templates(digit_templates_dir)

    def load_png_templates(self, template_dir: str | Path) -> int:
        p = Path(template_dir)
        if not p.exists():
            return 0
        loaded: dict[str, tuple[np.ndarray, float]] = {}
        name_map = {str(d): str(d) for d in range(10)}
        name_map["dash"] = "-"
        name_map["slash"] = "/"
        for png in sorted(p.glob("*.png")):
            ch = name_map.get(png.stem.lower())
            if not ch:
                continue
            try:
                with Image.open(png) as img:
                    gray = np.asarray(img.convert("L"), dtype=np.float32)
                mask = (gray >= 120.0).astype(np.float32)
                ys = np.where(mask.sum(axis=1) > 0)[0]
                xs = np.where(mask.sum(axis=0) > 0)[0]
                if ys.size == 0 or xs.size == 0:
                    continue
                crop = mask[int(ys[0]) : int(ys[-1]) + 1, int(xs[0]) : int(xs[-1]) + 1]
                ar = crop.shape[1] / max(1.0, float(crop.shape[0]))
                loaded[ch] = (_norm_16x12_vec(crop), ar)
            except Exception:
                continue
        self.external_templates = loaded
        return len(loaded)

    def _is_slash_box(self, box: np.ndarray) -> bool:
        bh, bw = box.shape
        if bh < 8 or bw < 3 or bw > bh:
            return False
        m = _resize_mask_7x5(box)
        anti_diag = float(np.mean([m[0, 4], m[1, 3], m[2, 2], m[3, 2], m[4, 1], m[5, 1], m[6, 0]]))
        corners = float(np.mean([m[0, 0], m[6, 4]]))
        return anti_diag >= 0.55 and corners <= 0.25

    def _match_box(self, box: np.ndarray, allow_slash: bool = False) -> tuple[str, float]:
        bh, bw = box.shape
        if bh <= 3 and bw >= 2:
            return "-", 0.95
        if allow_slash and self._is_slash_box(box):
            return "/", 0.92

        norm_box = _resize_mask_7x5(box)
        syn_scores: dict[str, float] = {}
        syn_ch = ""
        syn_score = -1e9
        for ch, tpl in _TEMPLATES.items():
            score = float(np.sum(norm_box == tpl)) / 35.0
            syn_scores[ch] = score
            if score > syn_score:
                syn_score = score
                syn_ch = ch

        # Exact synthetic 7x5 bitmap fast-path (used by unit tests & synthetic HUD)
        if syn_score >= 0.94:
            return syn_ch, syn_score

        # Prefer real Beaufort PNG 16x12 cosine templates + aspect-ratio guard + stroke tie-breakers
        if self.external_templates:
            q = _norm_16x12_vec(box)
            if float(np.linalg.norm(q)) > 1e-6:
                ar = bw / max(1.0, float(bh))
                ext_scores: dict[str, float] = {}
                ext_ch = ""
                ext_score = -1e9
                for ch, (tpl_vec, tpl_ar) in self.external_templates.items():
                    if ch == "-":
                        continue
                    sim = float(np.dot(q, tpl_vec)) - abs(ar - tpl_ar) * 0.22
                    ext_scores[ch] = sim
                    if sim > ext_score:
                        ext_score = sim
                        ext_ch = ch
                if ext_ch and ext_score >= 0.38:
                    refined = _disambiguate_digit(box, ext_ch, ext_scores)
                    return refined, min(1.0, max(0.0, ext_scores.get(refined, ext_score)))

        if bw <= max(2, bh // 4):
            return "1", 0.90

        refined_syn = _disambiguate_digit(box, syn_ch, syn_scores)
        return refined_syn, syn_scores.get(refined_syn, syn_score)

    def recognize(
        self,
        rgb: np.ndarray,
        brightness_threshold: int = 160,
        allowed_chars: set[str] | None = None,
        min_glyph_score: float = 0.0,
    ) -> str:
        if rgb.size == 0:
            return ""
        gray = rgb.mean(axis=2) if rgb.ndim == 3 else rgb.astype(np.float32)
        mask = (gray >= brightness_threshold).astype(np.uint8)
        col_active = mask.sum(axis=0) > 0

        # Segment horizontal runs
        segments: list[tuple[int, int]] = []
        in_seg = False
        start = 0
        for x, active in enumerate(col_active):
            if active and not in_seg:
                in_seg = True
                start = x
            elif not active and in_seg:
                in_seg = False
                if x - start >= 1:
                    segments.append((start, x))
        if in_seg:
            segments.append((start, len(col_active)))

        allow_slash = bool(allowed_chars and "/" in allowed_chars)
        chars: list[str] = []
        for x1, x2 in segments:
            sub = mask[:, x1:x2]
            ys = np.where(sub.sum(axis=1) > 0)[0]
            if ys.size == 0:
                continue
            y1, y2 = int(ys[0]), int(ys[-1]) + 1
            box = sub[y1:y2, :].astype(np.float32)
            bh, bw = box.shape
            is_dash_cand = bh <= 3 and bw >= 2
            if not is_dash_cand and (bh < 5 or int(box.sum()) < 5):
                continue

            ch, score = self._match_box(box, allow_slash=allow_slash)
            if not ch or score < min_glyph_score:
                continue
            if allowed_chars is not None and ch not in allowed_chars:
                continue
            chars.append(ch)

        return "".join(chars)

    def parse_stage(self, rgb: np.ndarray | None) -> str | None:
        if rgb is None or rgb.size == 0:
            return None
        # Light-beige stage text ('3-1', '5-2') is cleanest around threshold 125-145; keep 160 for synthetic
        for thresh in (135, 125, 150, 165):
            raw = self.recognize(rgb, brightness_threshold=thresh, allowed_chars=set("0123456789-"))
            m = re.search(r"([1-8]-[1-7])", raw)
            if m:
                return m.group(1)
        return None

    def parse_int(
        self,
        rgb: np.ndarray | None,
        min_val: int = 0,
        max_val: int = 999,
        brightness_threshold: int = 160,
    ) -> int | None:
        if rgb is None or rgb.size == 0:
            return None
        raw = self.recognize(rgb, brightness_threshold=brightness_threshold, allowed_chars=set("0123456789"))
        if not raw.isdigit():
            return None
        val = int(raw)
        if min_val <= val <= max_val:
            return val
        return None

    def parse_xp(self, rgb: np.ndarray | None) -> tuple[int, int] | None:
        """Strictly parse 'cur/max' XP text where max is a valid Set 19 XP cap and 0 <= cur < max."""
        if rgb is None or rgb.size == 0:
            return None
        gray = rgb.mean(axis=2) if rgb.ndim == 3 else rgb.astype(np.float32)
        if float(np.std(gray)) < 10.0:
            return None
        for thresh in (130, 120, 145, 160):
            raw = self.recognize(
                rgb,
                brightness_threshold=thresh,
                allowed_chars=set("0123456789/"),
                min_glyph_score=0.36,
            )
            m = re.fullmatch(r"(\d{1,2})/(\d{1,2})", raw)
            if m:
                cur = int(m.group(1))
                total = int(m.group(2))
                if total in VALID_SET19_MAX_XP and 0 <= cur < total:
                    return (cur, total)
        return None

    def parse_shop_cost(self, rgb: np.ndarray | None) -> int | None:
        if rgb is None or rgb.size == 0:
            return None
        for thresh in (175, 150, 200):
            val = self.parse_int(rgb, min_val=1, max_val=5, brightness_threshold=thresh)
            if val is not None:
                return val
        return None

    def parse_player_hp_from_hp_list(self, rgb: np.ndarray | None) -> int | None:
        """
        Locate the local player's protruding gold portrait ring + dark HP badge inside
        the right-side 8-player column (robust across ranks #1-#8) and read sharp white HP digits (0..100).
        """
        if rgb is None or rgb.size == 0 or rgb.ndim != 3 or rgb.shape[0] < 120 or rgb.shape[1] < 80:
            return None

        h, w = rgb.shape[:2]
        r = rgb[:, :, 0].astype(np.int16)
        g = rgb[:, :, 1].astype(np.int16)
        b = rgb[:, :, 2].astype(np.int16)

        # Only the local player has a large portrait ring extending left into x_rel = 57.8%..71.7% (100..124px @173w)
        gold_mask = (r >= 135) & (g >= 105) & (b <= 105) & ((r - b) >= 30)
        ring_x1 = int(round(w * 0.578))
        ring_x2 = min(w, int(round(w * 0.717)))
        ring_col = gold_mask[:, ring_x1:ring_x2].mean(axis=1)
        win_len = max(16, int(round(h * 0.071)))  # ~48px @680h
        win = np.convolve(ring_col, np.ones(win_len, dtype=np.float32) / win_len, mode="same")

        # Require protruding portrait ring peak; search local maxima and verify dark pill + white digits
        pill_x1 = int(round(w * 0.300))  # 52px @173w
        pill_x2 = int(round(w * 0.590))  # 102px @173w
        half_h = max(10, int(round(h * 0.022)))  # ~15px @680h

        best_cy = -1
        best_score = -1e9
        for cy in range(half_h, h - half_h, 2):
            ring_s = float(win[cy])
            if ring_s < 0.075:
                continue
            pill = rgb[cy - half_h : cy + half_h, pill_x1:pill_x2]
            pr = pill[:, :, 0].astype(np.int16)
            pg = pill[:, :, 1].astype(np.int16)
            pb = pill[:, :, 2].astype(np.int16)
            pgray = (pr + pg + pb) / 3.0
            pchr = np.maximum(np.maximum(pr, pg), pb) - np.minimum(np.minimum(pr, pg), pb)
            dark_r = float((pgray < 65).mean())
            white_r = float(((pgray >= 165) & (pchr <= 60)).mean())
            if dark_r < 0.35 or white_r < 0.02:
                continue
            sc = ring_s * 2.0 + dark_r * 0.6 + min(0.20, white_r)
            if sc > best_score:
                best_score = sc
                best_cy = cy

        if best_cy < 0:
            return None

        # Trim top/bottom 2px border rows from the detected pill so gold rim lines never touch digit mask
        y1 = max(0, best_cy - max(8, half_h - 3))
        y2 = min(h, best_cy + max(8, half_h - 3))
        crop = rgb[y1:y2, pill_x1 + 2 : pill_x2 - 2]
        if crop.size == 0:
            return None

        cr = crop[:, :, 0].astype(np.int16)
        cg = crop[:, :, 1].astype(np.int16)
        cb = crop[:, :, 2].astype(np.int16)
        c_gray = (cr + cg + cb) / 3.0
        c_chroma = np.maximum(np.maximum(cr, cg), cb) - np.minimum(np.minimum(cr, cg), cb)

        parsed: list[int] = []
        for thresh in (155, 140, 175):
            clean_mask = ((c_gray >= thresh) & (c_chroma <= 65)).astype(np.uint8) * 255
            clean_rgb = np.stack([clean_mask, clean_mask, clean_mask], axis=-1)
            val = self.parse_int(clean_rgb, min_val=0, max_val=100, brightness_threshold=150)
            if val is not None:
                parsed.append(val)
        if not parsed:
            return None
        for val in parsed:
            if val >= 10:
                return val
        return parsed[0]

    def parse_hp_list(self, rgb: np.ndarray | None) -> list[int]:
        """Return detected local player HP as a 1-element list (or empty list if undetected)."""
        hp = self.parse_player_hp_from_hp_list(rgb)
        return [hp] if hp is not None else []


def classify_streak_color(rgb: np.ndarray | None) -> str:
    """
    Classify HUD streak icon region into 'win' (warm orange/gold flame),
    'loss' (cool blue ice), or 'none'. Compatible with both cropped icon & solid-color patches.
    """
    if rgb is None or rgb.size == 0 or rgb.ndim != 3:
        return "none"
    h, w = rgb.shape[:2]
    y1, y2 = (int(h * 0.18), int(h * 0.82)) if h >= 20 else (0, h)
    x1, x2 = (int(w * 0.18), int(w * 0.82)) if w >= 20 else (0, w)
    patch = rgb[y1:y2, x1:x2] if (y2 > y1 and x2 > x1) else rgb

    r = patch[:, :, 0].astype(np.int16)
    g = patch[:, :, 1].astype(np.int16)
    b = patch[:, :, 2].astype(np.int16)

    warm_px = int(np.sum((r >= 115) & ((r - b) >= 40) & ((r - g) >= 10)))
    cool_px = int(np.sum((b >= 95) & ((b - r) >= 35)))
    if warm_px >= 10 and warm_px > cool_px * 1.5:
        return "win"
    if cool_px >= 10 and cool_px > warm_px * 1.5:
        return "loss"

    rm = float(patch[:, :, 0].mean())
    bm = float(patch[:, :, 2].mean())
    if rm - bm > 35:
        return "win"
    if bm - rm > 35:
        return "loss"
    return "none"
