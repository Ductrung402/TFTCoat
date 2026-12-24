from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image

TEMPLATE_SOURCE_SIZE = 32
TEMPLATE_INSET = 4
TEMPLATE_CORE_SIZE = 24
TEMPLATE_VECTOR_LEN = TEMPLATE_CORE_SIZE * TEMPLATE_CORE_SIZE * 3  # 1728


@dataclass
class ItemMatchResult:
    key: str
    name: str
    category: str
    similarity: float


def crop_with_inset_ratio(rgb: np.ndarray, inset_ratio: float = 0.12) -> np.ndarray:
    """Crop outer border (e.g. 12% gold item frame) before template matching."""
    if rgb.size == 0 or rgb.ndim != 3:
        return rgb
    h, w = rgb.shape[:2]
    if h < 12 or w < 12 or inset_ratio <= 0.0:
        return rgb
    dy = max(1, int(round(h * inset_ratio)))
    dx = max(1, int(round(w * inset_ratio)))
    if h - 2 * dy < 8 or w - 2 * dx < 8:
        return rgb
    return rgb[dy : h - dy, dx : w - dx, :3]


def extract_core_vector_from_cropped(rgb_inner: np.ndarray, core: int = TEMPLATE_CORE_SIZE) -> np.ndarray:
    """Resize an already-inset item crop directly to 24x24 RGB, mean-center and L2-normalize."""
    if rgb_inner.size == 0 or rgb_inner.ndim != 3 or rgb_inner.shape[2] < 3:
        return np.zeros((core * core * 3,), dtype=np.float32)
    pil = Image.fromarray(rgb_inner[:, :, :3].astype(np.uint8))
    if pil.size != (core, core):
        pil = pil.resize((core, core), Image.Resampling.BILINEAR)
    patch = np.asarray(pil, dtype=np.float32) / 255.0
    vec = patch.reshape(-1)
    vec = vec - float(np.mean(vec))
    norm = float(np.linalg.norm(vec))
    if norm > 1e-8:
        vec = vec / norm
    else:
        vec = np.zeros_like(vec)
    return vec.astype(np.float32)


def extract_normalized_core_vector(
    rgb32x32: np.ndarray,
    inset: int = TEMPLATE_INSET,
    core: int = TEMPLATE_CORE_SIZE,
) -> np.ndarray:
    """
    Matches M1 item-template-builder.ts: extracts 24x24 RGB core (inset 4) from 32x32 RGB,
    mean-centers across all 1728 components, and L2-normalizes.
    """
    if rgb32x32.shape[0] < inset + core or rgb32x32.shape[1] < inset + core:
        return np.zeros((core * core * 3,), dtype=np.float32)

    patch = rgb32x32[inset : inset + core, inset : inset + core, :3].astype(np.float32) / 255.0
    vec = patch.reshape(-1)
    vec = vec - float(np.mean(vec))
    norm = float(np.linalg.norm(vec))
    if norm > 1e-8:
        vec = vec / norm
    else:
        vec = np.zeros_like(vec)
    return vec.astype(np.float32)


class ItemTemplateMatcher:
    def __init__(self) -> None:
        self.items: list[dict[str, str | int]] = []
        self.vectors: np.ndarray = np.zeros((0, TEMPLATE_VECTOR_LEN), dtype=np.float32)

    def get_template_count(self) -> int:
        return len(self.items)

    def load_from_files(self, json_path: str | Path, bin_path: str | Path) -> bool:
        jp = Path(json_path)
        bp = Path(bin_path)
        if not jp.exists() or not bp.exists():
            return False
        try:
            manifest = json.loads(jp.read_text(encoding="utf-8"))
            items = manifest.get("items", [])
            raw = bp.read_bytes()
            expected_floats = len(items) * TEMPLATE_VECTOR_LEN
            arr = np.frombuffer(raw, dtype=np.float32)
            if arr.size < expected_floats or not items:
                return False
            self.items = items
            self.vectors = arr[:expected_floats].reshape((len(items), TEMPLATE_VECTOR_LEN)).copy()
            return True
        except Exception:
            return False

    def match_patch_32x32(
        self,
        rgb32x32: np.ndarray,
        min_similarity: float = 0.78,
        min_margin: float = 0.0,
    ) -> ItemMatchResult | None:
        if self.vectors.shape[0] == 0:
            return None
        q = extract_normalized_core_vector(rgb32x32)
        return self._match_vector(q, min_similarity=min_similarity, min_margin=min_margin)

    def match_slot_roi(
        self,
        rgb: np.ndarray,
        inset_ratio: float = 0.12,
        min_similarity: float = 0.78,
        min_margin: float = 0.04,
    ) -> ItemMatchResult | None:
        """Apply 12% border inset on the raw item bench ROI to skip yellow border frames."""
        if self.vectors.shape[0] == 0:
            return None
        inner = crop_with_inset_ratio(rgb, inset_ratio=inset_ratio)
        q = extract_core_vector_from_cropped(inner, core=TEMPLATE_CORE_SIZE)
        return self._match_vector(q, min_similarity=min_similarity, min_margin=min_margin)

    def _match_vector(
        self,
        q: np.ndarray,
        min_similarity: float = 0.78,
        min_margin: float = 0.0,
    ) -> ItemMatchResult | None:
        if float(np.linalg.norm(q)) < 1e-6:
            return None
        sims = self.vectors @ q
        best_idx = int(np.argmax(sims))
        best_sim = float(sims[best_idx])
        if best_sim < min_similarity:
            return None
        if min_margin > 0.0 and sims.size > 1:
            part = np.partition(sims, -2)
            second_best = float(part[-2])
            if (best_sim - second_best) < min_margin:
                return None
        meta = self.items[best_idx]
        return ItemMatchResult(
            key=str(meta.get("key", "")),
            name=str(meta.get("name", "")),
            category=str(meta.get("category", "")),
            similarity=round(best_sim, 4),
        )


def detect_green_health_bars(
    rgb: np.ndarray,
    min_green: int = 140,
    min_lead: int = 70,
    min_width: int = 24,
) -> list[dict[str, int]]:
    """
    Scan board ROI for bright green allied HP bars (minGreen=140, minLead=70)
    to anchor below-bar 3x item icon inspection.
    """
    if rgb.size == 0 or rgb.ndim != 3 or rgb.shape[2] < 3:
        return []
    r = rgb[:, :, 0].astype(np.int16)
    g = rgb[:, :, 1].astype(np.int16)
    b = rgb[:, :, 2].astype(np.int16)
    green_mask = (g >= min_green) & ((g - np.maximum(r, b)) >= min_lead)

    h, w = green_mask.shape
    bars: list[dict[str, int]] = []
    y = 0
    while y < h:
        row_mask = green_mask[y]
        xs = np.where(row_mask)[0]
        if xs.size >= min_width:
            # Find contiguous runs on row
            breaks = np.where(np.diff(xs) > 2)[0] + 1
            for group in np.split(xs, breaks):
                if group.size >= min_width:
                    x1, x2 = int(group[0]), int(group[-1]) + 1
                    bars.append({"x": x1, "y": y, "width": x2 - x1, "right": x2})
                    y += 4  # Skip bar thickness
                    break
        y += 1
    return bars
