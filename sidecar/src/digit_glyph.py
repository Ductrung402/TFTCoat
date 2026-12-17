from __future__ import annotations

import numpy as np

# 5x7 normalized bitmap templates for digits 0-9 and '-'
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
}


def _compile_templates() -> dict[str, np.ndarray]:
    out: dict[str, np.ndarray] = {}
    for ch, rows in _GLYPH_PATTERNS.items():
        mat = np.array([[1.0 if c == "1" else 0.0 for c in row] for row in rows], dtype=np.float32)
        out[ch] = mat
    return out


_TEMPLATES = _compile_templates()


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


class DigitGlyphMatcher:
    """Lightweight connected-component glyph matcher for TFT HUD digits & Stage ('2-1', gold, level)."""

    def recognize(self, rgb: np.ndarray, brightness_threshold: int = 160) -> str:
        if rgb.size == 0:
            return ""
        gray = rgb.mean(axis=2)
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

        chars: list[str] = []
        for x1, x2 in segments:
            sub = mask[:, x1:x2]
            ys = np.where(sub.sum(axis=1) > 0)[0]
            if ys.size == 0:
                continue
            y1, y2 = int(ys[0]), int(ys[-1]) + 1
            box = sub[y1:y2, :].astype(np.float32)
            bh, bw = box.shape
            if bh <= 3 and bw >= 2:
                chars.append("-")
                continue
            # Narrow vertical bar is usually '1'
            if bw <= max(2, bh // 4):
                chars.append("1")
                continue

            # Nearest-neighbor resize to 7x5
            ry = np.linspace(0, bh - 1, 7).astype(int)
            rx = np.linspace(0, bw - 1, 5).astype(int)
            norm_box = box[np.ix_(ry, rx)]

            best_ch = ""
            best_score = -1e9
            for ch, tpl in _TEMPLATES.items():
                score = float(np.sum(norm_box == tpl))
                if score > best_score:
                    best_score = score
                    best_ch = ch
            if best_ch:
                chars.append(best_ch)

        return "".join(chars)


def classify_streak_color(rgb: np.ndarray) -> str:
    """Classify HUD streak icon region into 'win' (warm gold/orange), 'loss' (cool blue), or 'none'."""
    if rgb.size == 0:
        return "none"
    r = float(rgb[:, :, 0].mean())
    b = float(rgb[:, :, 2].mean())
    if r - b > 35:
        return "win"
    if b - r > 35:
        return "loss"
    return "none"
