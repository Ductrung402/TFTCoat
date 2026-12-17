from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np


@dataclass
class OnnxAugmentDecision:
    augment_id: str | None
    canonical: str | None
    confidence: float
    source: str  # "onnx" | "ocr"
    needs_ocr: bool
    candidates: list[str]


def preprocess_rgb_nchw_unit_range(rgb: np.ndarray, size: int = 224) -> np.ndarray:
    """
    Preprocess ROI image to [1, 3, size, size] float32 RGB in [0.0, 1.0].
    NO ImageNet mean/std subtraction per APP_SPEC_NO_OVERWOLF section 2.2.
    """
    if rgb.shape[0] != size or rgb.shape[1] != size:
        try:
            import cv2  # type: ignore

            resized = cv2.resize(rgb, (size, size), interpolation=cv2.INTER_LINEAR)
        except Exception:
            y_idx = np.linspace(0, rgb.shape[0] - 1, size).astype(int)
            x_idx = np.linspace(0, rgb.shape[1] - 1, size).astype(int)
            resized = rgb[np.ix_(y_idx, x_idx)]
    else:
        resized = rgb

    arr = resized.astype(np.float32) / 255.0
    chw = np.transpose(arr, (2, 0, 1))
    return np.expand_dims(chw, axis=0)


class OnnxAugmentClassifier:
    """CPU-only (2 threads) ONNX classifier matching tft_augment_cls.onnx contract."""

    def __init__(self, models_dir: str | Path = "", conf_threshold: float = 0.78, threads: int = 2) -> None:
        self.models_dir = Path(models_dir) if models_dir else Path()
        self.conf_threshold = float(conf_threshold)
        self.threads = max(1, min(4, int(threads)))
        self.ready = False
        self.session_loaded = False
        self.num_classes = 0
        self.degraded_reason = ""
        self.input_name = "input"
        self.output_name = "probs"
        self.input_size = 224
        self.classes: list[str] = []
        self.aliases: dict[str, list[str]] = {}
        self.names_vi: dict[str, str] = {}
        self._session: Any = None
        if models_dir:
            self.load(models_dir)

    def load(self, models_dir: str | Path) -> bool:
        candidate = Path(models_dir)
        if not candidate.is_absolute() and not (candidate / "tft_augment_cls.onnx").exists():
            repo_root = Path(__file__).resolve().parents[2]
            if (repo_root / candidate / "tft_augment_cls.onnx").exists():
                candidate = repo_root / candidate
        self.models_dir = candidate
        self.ready = False
        self.session_loaded = False
        self.num_classes = 0
        self._session = None
        onnx_path = self.models_dir / "tft_augment_cls.onnx"
        meta_path = self.models_dir / "tft_augment_cls.meta.json"
        classes_filename = "classes_augment_visual.txt"
        aliases_path = self.models_dir / "augment_visual_aliases.json"
        names_vi_path = self.models_dir / "augment_names_vi.json"

        if not onnx_path.exists():
            self.degraded_reason = f"Missing model: {onnx_path}"
            return False

        try:
            if meta_path.exists():
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                self.input_name = str(meta.get("inputName", meta.get("input_name", "input")))
                self.output_name = str(meta.get("outputName", meta.get("output_name", "probs")))
                input_shape = meta.get("inputShape")
                if isinstance(input_shape, list) and len(input_shape) >= 4:
                    self.input_size = int(input_shape[-1])
                else:
                    self.input_size = int(meta.get("inputSize", meta.get("input_size", 224)))
                classes_filename = str(meta.get("classesFile", classes_filename))

            classes_path = self.models_dir / classes_filename
            if classes_path.exists():
                self.classes = [line.strip() for line in classes_path.read_text(encoding="utf-8").splitlines() if line.strip()]
            else:
                self.classes = []

            if aliases_path.exists():
                raw_aliases = json.loads(aliases_path.read_text(encoding="utf-8"))
                self.aliases = {
                    str(k): [str(x) for x in v] if isinstance(v, list) else [str(v)]
                    for k, v in raw_aliases.items()
                }
            else:
                self.aliases = {}

            if names_vi_path.exists():
                raw_names = json.loads(names_vi_path.read_text(encoding="utf-8"))
                self.names_vi = {str(k): str(v) for k, v in raw_names.items() if isinstance(v, str)}
            else:
                self.names_vi = {}

            import onnxruntime as ort  # type: ignore

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = self.threads
            opts.inter_op_num_threads = 1
            self._session = ort.InferenceSession(
                str(onnx_path),
                sess_options=opts,
                providers=["CPUExecutionProvider"],
            )
            self.session_loaded = True
            outputs = self._session.get_outputs()
            if outputs and len(outputs[0].shape) >= 2 and isinstance(outputs[0].shape[-1], int):
                self.num_classes = int(outputs[0].shape[-1])

            if not self.classes:
                self.ready = False
                self.degraded_reason = (
                    f"Model loaded ({self.num_classes} classes) but missing classes_augment_visual.txt"
                )
                return False

            if self.num_classes > 0 and len(self.classes) != self.num_classes:
                self.degraded_reason = (
                    f"Class label count ({len(self.classes)}) differs from ONNX output ({self.num_classes})"
                )
            else:
                self.degraded_reason = ""
            self.ready = True
            return True
        except Exception as err:
            self.degraded_reason = str(err)
            self.ready = False
            self.session_loaded = False
            self._session = None
            return False

    def set_mock_session(
        self,
        session: Any,
        classes: list[str],
        aliases: dict[str, list[str]] | None = None,
    ) -> None:
        self._session = session
        self.classes = list(classes)
        self.aliases = dict(aliases or {})
        self.session_loaded = True
        self.num_classes = len(self.classes)
        self.ready = True
        self.degraded_reason = ""

    def build_ocr_catalog(self) -> list[tuple[str, list[str]]]:
        """Build (augment_id, [vi_name, readable_en, raw_id]) tuples for WinRT OCR fallback."""
        all_ids: list[str] = []
        seen: set[str] = set()
        for candidate in [*self.classes, *self.names_vi.keys()]:
            if candidate and candidate not in seen:
                seen.add(candidate)
                all_ids.append(candidate)
        for vals in self.aliases.values():
            for v in vals:
                if v and v not in seen:
                    seen.add(v)
                    all_ids.append(v)

        catalog: list[tuple[str, list[str]]] = []
        for aug_id in all_ids:
            names: list[str] = []
            vi = self.names_vi.get(aug_id, "").strip()
            if vi:
                names.append(vi)
            cleaned = (
                aug_id.replace("DA_18_", "")
                .replace("DA_", "")
                .replace("TFT_Augment_", "")
                .replace("TFT9_Augment_", "")
                .replace("_", " ")
                .strip()
            )
            if cleaned and cleaned not in names:
                names.append(cleaned)
            if aug_id not in names:
                names.append(aug_id)
            catalog.append((aug_id, names))
        return catalog

    def classify_icon(self, rgb: np.ndarray) -> OnnxAugmentDecision:
        if not self.ready or self._session is None or not self.classes:
            return OnnxAugmentDecision(
                augment_id=None,
                canonical=None,
                confidence=0.0,
                source="ocr",
                needs_ocr=True,
                candidates=[],
            )

        tensor = preprocess_rgb_nchw_unit_range(rgb, self.input_size)
        outputs = self._session.run([self.output_name], {self.input_name: tensor})
        probs = np.asarray(outputs[0], dtype=np.float32).reshape(-1)
        if probs.size == 0:
            return OnnxAugmentDecision(None, None, 0.0, "ocr", True, [])

        idx = int(np.argmax(probs))
        conf = float(probs[idx])
        canonical = self.classes[idx] if idx < len(self.classes) else f"class_{idx}"
        candidates = self.aliases.get(canonical, [canonical])

        if conf >= self.conf_threshold and len(candidates) == 1:
            return OnnxAugmentDecision(
                augment_id=candidates[0],
                canonical=canonical,
                confidence=round(conf, 4),
                source="onnx",
                needs_ocr=False,
                candidates=candidates,
            )

        return OnnxAugmentDecision(
            augment_id=candidates[0] if candidates else None,
            canonical=canonical,
            confidence=round(conf, 4),
            source="ocr",
            needs_ocr=True,
            candidates=candidates,
        )


class OnnxShopClassifier:
    """Optional CPU-only ONNX classifier for 5 shop slots; gracefully disabled when absent."""

    def __init__(self, models_dir: str | Path = "", threads: int = 2) -> None:
        self.threads = max(1, min(4, int(threads)))
        self.ready = False
        self.classes: list[str] = []
        self.input_name = "input"
        self.output_name = "probs"
        self.input_size = 224
        self._session: Any = None
        if models_dir:
            self.load(models_dir)

    def load(self, models_dir: str | Path) -> bool:
        base = Path(models_dir)
        onnx_path = base / "tft_shop_cls.onnx"
        meta_path = base / "tft_shop_cls.meta.json"
        classes_path = base / "classes_shop.txt"
        self.ready = False
        if not onnx_path.exists():
            return False
        try:
            if meta_path.exists():
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                self.input_name = str(meta.get("inputName", "input"))
                self.output_name = str(meta.get("outputName", "probs"))
                self.input_size = int(meta.get("inputSize", 224))
            if classes_path.exists():
                self.classes = [l.strip() for l in classes_path.read_text(encoding="utf-8").splitlines() if l.strip()]

            import onnxruntime as ort  # type: ignore

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = self.threads
            opts.inter_op_num_threads = 1
            self._session = ort.InferenceSession(str(onnx_path), sess_options=opts, providers=["CPUExecutionProvider"])
            self.ready = bool(self.classes)
            return self.ready
        except Exception:
            self.ready = False
            self._session = None
            return False

    def classify_slot(self, rgb: np.ndarray, threshold: float = 0.78) -> tuple[str | None, float]:
        if not self.ready or self._session is None or not self.classes:
            return (None, 0.0)
        tensor = preprocess_rgb_nchw_unit_range(rgb, self.input_size)
        outputs = self._session.run([self.output_name], {self.input_name: tensor})
        probs = np.asarray(outputs[0], dtype=np.float32).reshape(-1)
        if probs.size == 0:
            return (None, 0.0)
        idx = int(np.argmax(probs))
        conf = float(probs[idx])
        if conf >= threshold and idx < len(self.classes):
            return (self.classes[idx], round(conf, 4))
        return (None, round(conf, 4))
