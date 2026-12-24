from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field

REPO_ROOT = Path(__file__).resolve().parents[2]
TRAINER_SCRIPTS = Path(__file__).resolve().parent
if str(TRAINER_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(TRAINER_SCRIPTS))

from feature_builder import FEATURE_NAMES_V1_1, GAMEPLAN_CLASSES, SCHEMA_VERSION, build_feature_vector, parse_stage  # noqa: E402

GameplanLiteral = Literal[
    "TEMPO_PUSH",
    "FAST_8_ECON",
    "REROLL_CARRY",
    "STABILIZE_ROLL_DOWN",
    "LOSS_STREAK_OPEN",
    "FLEX_PIVOT",
]


class GeminiLabelResponse(BaseModel):
    gameplan: GameplanLiteral
    confidence: float = Field(ge=0.0, le=1.0)
    rationale: str = Field(default="")


def compute_target_gold_floor(gold_after: float) -> float:
    clamped = max(0.0, min(50.0, float(gold_after)))
    return float((int(round(clamped)) // 10) * 10) if clamped >= 10 else round(clamped, 1)


def compute_risk_score(hp: float, stage_major: int, hp_delta_next_3: float | None) -> float:
    hp_risk = max(0.0, (60.0 - float(hp)) / 60.0)
    # Fix 4 convention: hp_delta_next_3 = future_hp - current_hp (negative means HP loss).
    hp_loss = max(0.0, -float(hp_delta_next_3)) if hp_delta_next_3 is not None else max(0.0, (50.0 - float(hp)) / 2.0)
    drop_risk = max(0.0, min(1.0, hp_loss / 45.0))
    stage_factor = min(1.0, max(0.0, (stage_major - 2) * 0.12))
    score = 0.50 * hp_risk + 0.35 * drop_risk + 0.15 * stage_factor
    return round(max(0.0, min(1.0, score)), 4)


def validate_labeled_sample(sample: dict[str, Any]) -> tuple[bool, str]:
    """Anti-hallucination filter rejecting contradictory Stage/HP vs Gameplan labels."""
    gameplan = str(sample.get("gameplan", ""))
    if gameplan not in GAMEPLAN_CLASSES:
        return False, "invalid_gameplan"

    gold_floor = float(sample.get("target_gold_floor", -1.0))
    risk_score = float(sample.get("risk_score", -1.0))
    if not (0.0 <= gold_floor <= 50.0):
        return False, "gold_floor_out_of_range"
    if not (0.0 <= risk_score <= 1.0):
        return False, "risk_score_out_of_range"

    feats = sample.get("features") or []
    if len(feats) != len(FEATURE_NAMES_V1_1):
        return False, "invalid_feature_length"

    stage_major = float(feats[0])
    hp_norm = float(feats[2])
    losses_remaining = float(feats[9])
    hp = hp_norm * 100.0

    # Contradiction rule: HP < 25 at Stage >= 5 or <= 1.5 losses remaining cannot econ/open-fort
    if (stage_major >= 5.0 and hp < 25.0) or losses_remaining <= 1.5:
        if gameplan in ("LOSS_STREAK_OPEN", "FAST_8_ECON"):
            return False, "critical_hp_contradiction"

    return True, "ok"


def heuristic_gameplan_from_round(row: dict[str, Any]) -> GeminiLabelResponse:
    pre = row.get("state_pre") or {}
    post = row.get("state_post") or {}
    stage = str(row.get("stage", pre.get("stage", "2-1")))
    stage_major, _ = parse_stage(stage)
    hp = float(row.get("hp_pre", pre.get("hp", 100)))
    gold_after = float(row.get("gold_after", post.get("gold", 0)))
    delta_lvl = int(row.get("delta_level", 0))
    gold_spent = float(row.get("gold_spent", 0))
    feats = row.get("features") or build_feature_vector(pre).tolist()
    losses_remaining = float(feats[9])
    streak_signed = float(feats[8])
    shop_high_cost_cnt = float(feats[11])

    if (stage_major >= 5 and hp < 30) or losses_remaining <= 2.0:
        gp: GameplanLiteral = "STABILIZE_ROLL_DOWN"
    elif delta_lvl >= 1 or (streak_signed >= 3 and gold_after >= 20):
        gp = "TEMPO_PUSH"
    elif streak_signed <= -3 and stage_major <= 3 and hp >= 48:
        gp = "LOSS_STREAK_OPEN"
    elif int(pre.get("level", 1)) <= 6 and gold_after >= 30 and (gold_spent >= 6 or shop_high_cost_cnt == 0):
        gp = "REROLL_CARRY"
    elif gold_spent >= 16 and delta_lvl == 0:
        gp = "FLEX_PIVOT"
    else:
        gp = "FAST_8_ECON"

    return GeminiLabelResponse(gameplan=gp, confidence=0.82, rationale="offline_heuristic")


def split_train_and_golden(
    rows: list[dict[str, Any]],
    golden_target: int = 180,
    golden_ratio: float = 0.15,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Group split strictly by match_id so zero matches overlap between train & golden_test."""
    by_match: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        mid = str(row.get("match_id", "unknown"))
        by_match.setdefault(mid, []).append(row)

    total = len(rows)
    want_golden = min(golden_target, max(1, int(round(total * golden_ratio)))) if total > 1 else 0
    golden_rows: list[dict[str, Any]] = []
    train_rows: list[dict[str, Any]] = []

    # Assign smallest-suffix or alternating matches to golden until target count reached, never splitting a match
    match_ids = sorted(by_match.keys())
    for idx, mid in enumerate(match_ids):
        group = by_match[mid]
        if len(golden_rows) < want_golden and len(match_ids) > 1 and (idx == len(match_ids) - 1 or len(golden_rows) + len(group) <= want_golden + 20):
            golden_rows.extend(group)
        else:
            train_rows.extend(group)

    if not train_rows and golden_rows and len(match_ids) > 1:
        # Ensure train is never empty if single match overflowed target
        move_mid = match_ids[0]
        train_rows = by_match[move_mid]
        golden_rows = [r for r in golden_rows if str(r.get("match_id")) != move_mid]

    return train_rows, golden_rows


def _call_gemini_structured(row: dict[str, Any], api_key: str, model: str = "gemini-2.5-flash") -> GeminiLabelResponse:
    from google import genai  # type: ignore

    client = genai.Client(vertexai=True, api_key=api_key) if api_key.startswith("AQ.") else genai.Client(api_key=api_key)
    prompt = (
        "Bạn là huấn luyện viên Đấu Trường Chân Lý (TFT). Dựa vào trạng thái trước (state_pre) và hành động thực tế "
        "của Cao Thủ ở state_post, phân loại 1 trong 6 gameplan sau.\n"
        f"Stage: {row.get('stage')}, Pre: {json.dumps(row.get('state_pre'), ensure_ascii=False)}, "
        f"DeltaLevel: {row.get('delta_level')}, GoldSpent: {row.get('gold_spent')}, GoldAfter: {row.get('gold_after')}, "
        f"HpDeltaNext3: {row.get('hp_delta_next_3')}."
    )
    resp = client.models.generate_content(
        model=model,
        contents=prompt,
        config={
            "response_mime_type": "application/json",
            "response_schema": GeminiLabelResponse,
        },
    )
    return GeminiLabelResponse.model_validate_json(resp.text)


def label_dataset(
    raw_rows: list[dict[str, Any]],
    offline_heuristic: bool = False,
    model: str = "gemini-2.5-flash",
    rate_sleep_sec: float = 0.5,
    max_retries: int = 3,
    checkpoint_path: Path | None = None,
    stats_out: dict[str, int] | None = None,
) -> tuple[list[dict[str, Any]], int]:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    use_api = bool(api_key) and not offline_heuristic

    done_keys: set[str] = set()
    labeled: list[dict[str, Any]] = []
    rejected = 0
    api_calls = 0
    fallback_calls = 0

    if checkpoint_path and checkpoint_path.exists():
        for ln in checkpoint_path.read_text(encoding="utf-8").splitlines():
            if not ln.strip():
                continue
            item = json.loads(ln)
            labeled.append(item)
            done_keys.add(f"{item['match_id']}|{item['stage']}")

    for idx, row in enumerate(raw_rows):
        key = f"{row.get('match_id')}|{row.get('stage')}"
        if key in done_keys:
            continue

        pre = row.get("state_pre") or {}
        feats = row.get("features") or build_feature_vector(pre).tolist()
        stage_major, _ = parse_stage(str(row.get("stage", "2-1")))
        hp = float(row.get("hp_pre", pre.get("hp", 100)))
        gold_after = float(row.get("gold_after", 0))
        raw_delta_3 = row.get("hp_delta_next_3")
        hp_delta_3 = float(raw_delta_3) if raw_delta_3 is not None else None

        if use_api:
            parsed: GeminiLabelResponse | None = None
            last_err: Exception | None = None
            for attempt in range(max_retries):
                try:
                    parsed = _call_gemini_structured(row, api_key=api_key, model=model)
                    api_calls += 1
                    break
                except Exception as exc:  # noqa: BLE001
                    last_err = exc
                    time.sleep(min(8.0, (2 ** attempt) * 1.0))
            if parsed is None:
                fallback_calls += 1
                print(f"[label_with_gemini] API error on {key}, fallback to heuristic: {last_err}", file=sys.stderr)
                parsed = heuristic_gameplan_from_round(row)
            if rate_sleep_sec > 0 and idx + 1 < len(raw_rows):
                time.sleep(rate_sleep_sec)
        else:
            fallback_calls += 1
            parsed = heuristic_gameplan_from_round(row)

        sample = {
            "schema_version": SCHEMA_VERSION,
            "match_id": str(row.get("match_id", "unknown")),
            "stage": str(row.get("stage", "2-1")),
            "features": [float(x) for x in feats],
            "gameplan": parsed.gameplan,
            "target_gold_floor": compute_target_gold_floor(gold_after),
            "risk_score": compute_risk_score(hp, stage_major, hp_delta_3),
            "confidence": float(parsed.confidence),
            "rationale": parsed.rationale,
        }

        ok, _reason = validate_labeled_sample(sample)
        if not ok:
            rejected += 1
            continue

        labeled.append(sample)
        done_keys.add(key)
        if checkpoint_path:
            checkpoint_path.parent.mkdir(parents=True, exist_ok=True)
            with checkpoint_path.open("a", encoding="utf-8") as cf:
                cf.write(json.dumps(sample, ensure_ascii=False) + "\n")

    if stats_out is not None:
        stats_out["apiCalls"] = api_calls
        stats_out["fallbackCalls"] = fallback_calls
    return labeled, rejected


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Hybrid labeler (gameplay targets + Gemini Structured Output)")
    parser.add_argument("--input", type=str, default=str(REPO_ROOT / "trainer" / "data" / "raw_snapshots.jsonl"))
    parser.add_argument("--output", type=str, default=str(REPO_ROOT / "trainer" / "data" / "labeled_dataset.jsonl"))
    parser.add_argument("--golden", type=str, default=str(REPO_ROOT / "trainer" / "data" / "golden_test.jsonl"))
    parser.add_argument("--checkpoint", type=str, default=str(REPO_ROOT / "trainer" / "data" / "label_checkpoint.jsonl"))
    parser.add_argument("--model", type=str, default="gemini-2.5-flash")
    parser.add_argument("--offline-heuristic", action="store_true")
    args = parser.parse_args(argv)

    in_path = Path(args.input)
    if not in_path.exists():
        raise FileNotFoundError(f"Missing raw snapshots: {in_path}")
    raw_rows = [json.loads(ln) for ln in in_path.read_text(encoding="utf-8").splitlines() if ln.strip()]

    stats_out: dict[str, int] = {}
    labeled, rejected = label_dataset(
        raw_rows,
        offline_heuristic=bool(args.offline_heuristic),
        model=args.model,
        checkpoint_path=Path(args.checkpoint) if args.checkpoint else None,
        stats_out=stats_out,
    )
    train_rows, golden_rows = split_train_and_golden(labeled)

    out_path = Path(args.output)
    golden_path = Path(args.golden)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in train_rows) + ("\n" if train_rows else ""), encoding="utf-8")
    golden_path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in golden_rows) + ("\n" if golden_rows else ""), encoding="utf-8")

    print(
        json.dumps(
            {
                "inputRows": len(raw_rows),
                "accepted": len(labeled),
                "rejected": rejected,
                "trainRows": len(train_rows),
                "goldenRows": len(golden_rows),
                **stats_out,
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
