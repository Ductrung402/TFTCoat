from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
import onnxruntime as ort

REPO_ROOT = Path(__file__).resolve().parents[2]
TRAINER_SCRIPTS = Path(__file__).resolve().parent
if str(TRAINER_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(TRAINER_SCRIPTS))

from feature_builder import FEATURE_NAMES_V1_1, GAMEPLAN_CLASSES, SCHEMA_VERSION  # noqa: E402


def compute_latency_percentiles(latencies_ms: list[float]) -> dict[str, float]:
    arr = np.asarray(latencies_ms, dtype=np.float64)
    if arr.size == 0:
        return {"p50": 0.0, "p95": 0.0, "p99": 0.0, "max": 0.0}
    return {
        "p50": round(float(np.percentile(arr, 50)), 4),
        "p95": round(float(np.percentile(arr, 95)), 4),
        "p99": round(float(np.percentile(arr, 99)), 4),
        "max": round(float(np.max(arr)), 4),
    }


def evaluate_stability_perturbations(
    predict_fn,
    base_samples: np.ndarray,
    gold_idx: int = 3,
    hp_idx: int = 2,
) -> dict[str, float]:
    """Check prediction label flip rate when gold +/- 2 and hp +/- 3 are perturbed."""
    if base_samples.shape[0] == 0:
        return {"tested": 0.0, "flipRate": 0.0}
    base_preds = np.argmax(predict_fn(base_samples), axis=1)
    flips = 0
    checks = 0
    for d_gold, d_hp in ((-2.0, 0.0), (2.0, 0.0), (0.0, -0.03), (0.0, 0.03)):
        pert = base_samples.copy()
        pert[:, gold_idx] = np.clip(pert[:, gold_idx] + d_gold, 0.0, 999.0)
        pert[:, hp_idx] = np.clip(pert[:, hp_idx] + d_hp, 0.0, 1.0)
        pert_preds = np.argmax(predict_fn(pert), axis=1)
        flips += int(np.sum(pert_preds != base_preds))
        checks += int(base_samples.shape[0])
    return {"tested": float(checks), "flipRate": round(flips / max(1, checks), 4)}


def check_fatal_error_rate(raw_features: np.ndarray, pred_classes: list[str]) -> dict[str, Any]:
    """Critical HP (<25 HP or <=1.5 losses remaining) must NEVER predict FAST_8_ECON / LOSS_STREAK_OPEN."""
    critical_total = 0
    fatal_errors = 0
    for idx in range(raw_features.shape[0]):
        hp = float(raw_features[idx, 2]) * 100.0
        losses_rem = float(raw_features[idx, 9])
        if hp < 25.0 or losses_rem <= 1.5:
            critical_total += 1
            if pred_classes[idx] in ("FAST_8_ECON", "LOSS_STREAK_OPEN"):
                fatal_errors += 1
    rate = (fatal_errors / critical_total) if critical_total > 0 else 0.0
    return {"criticalSamples": critical_total, "fatalErrors": fatal_errors, "fatalRate": round(rate, 4)}


def create_cpu_session(onnx_path: Path) -> ort.InferenceSession:
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.inter_op_num_threads = 1
    return ort.InferenceSession(str(onnx_path), sess_options=opts, providers=["CPUExecutionProvider"])


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify exported tft_macro_policy.onnx locally on CPUExecutionProvider")
    parser.add_argument("--onnx", type=str, default=str(REPO_ROOT / "models" / "tft_macro_policy.onnx"))
    parser.add_argument("--meta", type=str, default=str(REPO_ROOT / "models" / "tft_macro_policy.meta.json"))
    parser.add_argument("--golden-test", type=str, default="")
    parser.add_argument("--iters", type=int, default=1000)
    args = parser.parse_args(argv)

    onnx_path = Path(args.onnx)
    meta_path = Path(args.meta)
    if not onnx_path.exists() or not meta_path.exists():
        raise FileNotFoundError(f"Missing ONNX or meta.json: {onnx_path}, {meta_path}")

    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    if meta.get("schema_version") not in (None, SCHEMA_VERSION, "v1.1"):
        raise ValueError(f"Unsupported schema_version: {meta.get('schema_version')}")
    if meta.get("feature_names") != FEATURE_NAMES_V1_1:
        raise ValueError("feature_names mismatch vs FEATURE_NAMES_V1_1")
    mean = np.asarray(meta["scaler_mean"], dtype=np.float32)
    std = np.where(np.asarray(meta["scaler_std"], dtype=np.float32) < 1e-6, 1.0, np.asarray(meta["scaler_std"], dtype=np.float32))

    sess = create_cpu_session(onnx_path)
    input_name = sess.get_inputs()[0].name

    rng = np.random.default_rng(42)
    sample_raw = rng.uniform(0.0, 10.0, size=(32, len(FEATURE_NAMES_V1_1))).astype(np.float32)
    sample_raw[:, 2] = rng.uniform(0.15, 0.95, size=32)

    def _predict_probs(raw_x: np.ndarray) -> np.ndarray:
        norm_x = ((raw_x - mean) / std).astype(np.float32)
        outs = sess.run(None, {input_name: norm_x})
        return np.asarray(outs[0], dtype=np.float32)

    # Warmup
    single_norm = ((sample_raw[:1] - mean) / std).astype(np.float32)
    for _ in range(20):
        sess.run(None, {input_name: single_norm})

    latencies: list[float] = []
    for _ in range(args.iters):
        t0 = time.perf_counter()
        sess.run(None, {input_name: single_norm})
        latencies.append((time.perf_counter() - t0) * 1000.0)

    lat_stats = compute_latency_percentiles(latencies)
    stability = evaluate_stability_perturbations(_predict_probs, sample_raw)
    report: dict[str, Any] = {
        "providers": sess.get_providers(),
        "latencyMs": lat_stats,
        "latencyGatePass": lat_stats["p99"] < 3.0,
        "stability": stability,
    }

    if args.golden_test and Path(args.golden_test).exists():
        rows = [json.loads(ln) for ln in Path(args.golden_test).read_text(encoding="utf-8").splitlines() if ln.strip()]
        if rows:
            gx = np.asarray([r["features"] for r in rows], dtype=np.float32)
            norm_gx = ((gx - mean) / std).astype(np.float32)
            probs, pred_floor, _pred_risk = sess.run(None, {input_name: norm_gx})
            cls_names = meta.get("class_names", GAMEPLAN_CLASSES)
            pred_cls = [cls_names[int(i)] for i in np.argmax(probs, axis=1)]
            true_floor = np.asarray([float(r["target_gold_floor"]) for r in rows], dtype=np.float32)
            mae_floor = float(np.mean(np.abs(pred_floor.reshape(-1) - true_floor)))
            fatal = check_fatal_error_rate(gx, pred_cls)
            acc = sum(1 for p, r in zip(pred_cls, rows) if p == r["gameplan"]) / len(rows)
            report["golden"] = {"samples": len(rows), "accuracy": round(acc, 4), "maeGoldFloor": round(mae_floor, 3), **fatal}

    print(json.dumps(report, indent=2))
    return 0 if lat_stats["p99"] < 3.0 else 2


if __name__ == "__main__":
    raise SystemExit(main())
