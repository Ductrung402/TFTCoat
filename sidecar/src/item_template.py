from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np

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

    def match_patch_32x32(self, rgb32x32: np.ndarray, min_similarity: float = 0.78) -> ItemMatchResult | None:
        if self.vectors.shape[0] == 0:
            return None
        q = extract_normalized_core_vector(rgb32x32)
        if float(np.linalg.norm(q)) < 1e-6:
            return None
        sims = self.vectors @ q
        best_idx = int(np.argmax(sims))
        best_sim = float(sims[best_idx])
        if best_sim < min_similarity:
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
