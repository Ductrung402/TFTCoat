from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image

from capture import norm_to_pixel_rect

SHOP_CORE_SIZE = 24
SHOP_VECTOR_LEN = SHOP_CORE_SIZE * SHOP_CORE_SIZE * 3  # 1728


@dataclass
class ShopArtMatch:
    champion_id: str
    name: str
    cost: int
    similarity: float


def check_shop_strip_gutter_gate(
    frame_rgb: np.ndarray | None,
    game_rect: tuple[int, int, int, int],
    shop_slots: list[dict[str, float]],
) -> tuple[bool, dict[str, object]]:
    """
    Shop-Strip Gutter Gate (11 px):
    Verifies bright left card borders + dark ~11px gutters between the 5 shop slots.
    Rejects frames when Esc menu or modal dark overlays cover the bottom shop strip.
    """
    if frame_rgb is None or frame_rgb.size == 0 or len(shop_slots) < 5:
        return False, {"reason": "empty_frame"}

    fh, fw = frame_rgb.shape[:2]
    rects = [norm_to_pixel_rect(game_rect, roi) for roi in shop_slots[:5]]

    # 1. Check the 4 ~11px vertical gutters between slots
    dark_gutters = 0
    gutter_means: list[float] = []
    left_edge_means: list[float] = []

    for i in range(4):
        rx1, ry1, rw1, rh1 = rects[i]
        rx2, ry2, rw2, _rh2 = rects[i + 1]
        gx1 = max(0, min(fw - 1, rx1 + rw1))
        gx2 = max(gx1 + 1, min(fw, rx2))
        gy1 = max(0, min(fh - 1, ry1 + int(rh1 * 0.08)))
        gy2 = max(gy1 + 4, min(fh, ry1 + int(rh1 * 0.92)))

        gutter_crop = frame_rgb[gy1:gy2, gx1:gx2]
        g_mean = float(np.mean(gutter_crop)) if gutter_crop.size else 255.0
        gutter_means.append(round(g_mean, 2))

        # Left border / interior edge of card i & i+1
        ex1 = max(0, min(fw - 4, rx1 + 1))
        edge_crop = frame_rgb[gy1:gy2, ex1 : ex1 + 3]
        e_mean = float(np.mean(edge_crop)) if edge_crop.size else 0.0
        left_edge_means.append(round(e_mean, 2))

        # Also inspect card body to distinguish valid cards from Esc dimmed backdrop
        bx1 = max(0, min(fw - 8, rx1 + 4))
        bx2 = max(bx1 + 4, min(fw, rx1 + rw1 - 4))
        body_mean = float(np.mean(frame_rgb[gy1:gy2, bx1:bx2])) if bx2 > bx1 else 0.0
        border_or_body = max(e_mean, body_mean)

        if g_mean <= 48.0 and (border_or_body - g_mean) >= 12.0:
            dark_gutters += 1

    # Also check card #5 body luminance so fully dimmed Esc overlay cannot sneak through
    r4x, r4y, r4w, r4h = rects[4]
    c4_y1 = max(0, min(fh - 1, r4y + int(r4h * 0.08)))
    c4_y2 = max(c4_y1 + 4, min(fh, r4y + int(r4h * 0.92)))
    c4_x1 = max(0, min(fw - 8, r4x + 4))
    c4_x2 = max(c4_x1 + 4, min(fw, r4x + r4w - 4))
    last_body_mean = float(np.mean(frame_rgb[c4_y1:c4_y2, c4_x1:c4_x2])) if c4_x2 > c4_x1 else 0.0

    # Esc menu dims the HUD well below ~18 mean or floods everything dark; require active bright contrast
    passed = dark_gutters >= 3 and (max(left_edge_means + [last_body_mean]) >= 22.0)
    return passed, {
        "darkGutters": dark_gutters,
        "gutterMeans": gutter_means,
        "leftEdgeMeans": left_edge_means,
    }


def extract_shop_core_vector(rgb: np.ndarray, core_size: int = SHOP_CORE_SIZE) -> np.ndarray:
    if rgb.size == 0 or rgb.ndim != 3 or rgb.shape[2] < 3:
        return np.zeros((core_size * core_size * 3,), dtype=np.float32)
    pil = Image.fromarray(rgb[:, :, :3].astype(np.uint8))
    if pil.size != (core_size, core_size):
        pil = pil.resize((core_size, core_size), Image.Resampling.BILINEAR)
    patch = np.asarray(pil, dtype=np.float32) / 255.0
    vec = patch.reshape(-1)
    vec = vec - float(np.mean(vec))
    norm = float(np.linalg.norm(vec))
    if norm > 1e-8:
        vec = vec / norm
    else:
        vec = np.zeros_like(vec)
    return vec.astype(np.float32)


class ShopArtTemplateMatcher:
    """Matches right-aligned 113x110 shop art tiles without depending on client language OCR."""

    def __init__(self) -> None:
        self.tiles: list[dict[str, object]] = []
        self.vectors: np.ndarray = np.zeros((0, SHOP_VECTOR_LEN), dtype=np.float32)
        self.core_size: int = SHOP_CORE_SIZE
        self.costs: np.ndarray = np.zeros((0,), dtype=np.int32)

    def get_template_count(self) -> int:
        return len(self.tiles)

    def load_from_files(self, json_path: str | Path, bin_path: str | Path) -> bool:
        jp = Path(json_path)
        bp = Path(bin_path)
        if not jp.exists() or not bp.exists():
            return False
        try:
            manifest = json.loads(jp.read_text(encoding="utf-8"))
            tiles = manifest.get("tiles", [])
            core = int(manifest.get("coreSize", SHOP_CORE_SIZE))
            vec_len = int(manifest.get("vectorLength", core * core * 3))
            arr = np.frombuffer(bp.read_bytes(), dtype=np.float32)
            expected = len(tiles) * vec_len
            if not tiles or arr.size < expected:
                return False
            self.core_size = core
            self.tiles = tiles
            self.vectors = arr[:expected].reshape((len(tiles), vec_len)).copy()
            self.costs = np.array([int(t.get("cost") or 1) for t in tiles], dtype=np.int32)
            return True
        except Exception:
            return False

    def match_art_roi(
        self,
        rgb: np.ndarray,
        cost_hint: int | None = None,
        min_similarity: float = 0.72,
        min_margin: float = 0.02,
    ) -> ShopArtMatch | None:
        if self.vectors.shape[0] == 0:
            return None
        q = extract_shop_core_vector(rgb, core_size=self.core_size)
        if float(np.linalg.norm(q)) < 1e-6:
            return None

        sims = (self.vectors @ q).astype(np.float32)
        if cost_hint is not None and 1 <= cost_hint <= 5:
            # Boost templates matching observed shop card cost while avoiding false hard cutoffs
            sims = np.where(self.costs == cost_hint, sims + 0.04, sims - 0.05)

        best_idx = int(np.argmax(sims))
        best_sim = float(sims[best_idx])
        if best_sim < min_similarity:
            return None

        best_key = str(self.tiles[best_idx].get("key", ""))
        if min_margin > 0.0 and sims.size > 1:
            # Compare margin against best DIFFERENT champion key (since live variants share the same champ)
            diff_sims = np.array(
                [sims[i] for i, t in enumerate(self.tiles) if str(t.get("key", "")) != best_key],
                dtype=np.float32,
            )
            if diff_sims.size > 0 and (best_sim - float(np.max(diff_sims))) < min_margin:
                return None

        meta = self.tiles[best_idx]
        return ShopArtMatch(
            champion_id=best_key,
            name=str(meta.get("name", best_key)),
            cost=int(meta.get("cost") or 1),
            similarity=round(min(1.0, max(0.0, best_sim)), 4),
        )
