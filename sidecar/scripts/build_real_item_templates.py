"""Build real 24x24 RGB cosine templates from official Riot Data Dragon TFT item PNG icons."""

from __future__ import annotations

import io
import json
import sys
import time
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[2]
SIDECAR_SRC = REPO_ROOT / "sidecar" / "src"
if str(SIDECAR_SRC) not in sys.path:
    sys.path.insert(0, str(SIDECAR_SRC))

from item_template import (  # noqa: E402
    TEMPLATE_CORE_SIZE,
    TEMPLATE_INSET,
    TEMPLATE_SOURCE_SIZE,
    TEMPLATE_VECTOR_LEN,
    extract_normalized_core_vector,
)


def download_bytes(url: str, retries: int = 3, timeout: float = 10.0) -> bytes:
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "TFTCoat-TemplateBuilder/1.0"})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(0.5 * (attempt + 1))
    raise RuntimeError(f"Failed downloading {url}: {last_err}")


def main() -> int:
    catalog_path = REPO_ROOT / "resources" / "meta-cache" / "static-catalog.json"
    if not catalog_path.exists():
        raise FileNotFoundError(f"Missing catalog at {catalog_path}")

    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    items = catalog.get("items", [])
    target_categories = {"component", "completed", "emblem", "artifact"}

    candidates = [
        it
        for it in items
        if it.get("category") in target_categories and isinstance(it.get("iconUrl"), str) and it["iconUrl"].startswith("http")
    ]

    entries: list[dict[str, object]] = []
    vectors: list[np.ndarray] = []
    skipped = 0

    for idx, it in enumerate(candidates):
        url = str(it["iconUrl"])
        try:
            raw = download_bytes(url)
            with Image.open(io.BytesIO(raw)) as img:
                rgb_img = img.convert("RGB").resize(
                    (TEMPLATE_SOURCE_SIZE, TEMPLATE_SOURCE_SIZE),
                    Image.Resampling.LANCZOS,
                )
            arr = np.asarray(rgb_img, dtype=np.uint8)
            vec = extract_normalized_core_vector(arr)
            if float(np.linalg.norm(vec)) < 1e-6:
                skipped += 1
                continue

            offset = len(vectors) * TEMPLATE_VECTOR_LEN
            vectors.append(vec)
            entries.append(
                {
                    "key": str(it["id"]),
                    "name": str((it.get("name") or {}).get("vi") or it["id"]),
                    "category": str(it.get("category", "completed")),
                    "offset": offset,
                }
            )
        except Exception as exc:  # noqa: BLE001
            skipped += 1
            print(f"[build_real_item_templates] warn {it.get('id')}: {exc}", file=sys.stderr)

    if not vectors:
        raise RuntimeError("No real item templates could be downloaded")

    out_dir = REPO_ROOT / "resources" / "meta-cache"
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest = {
        "version": 1,
        "sourceSize": TEMPLATE_SOURCE_SIZE,
        "inset": TEMPLATE_INSET,
        "coreSize": TEMPLATE_CORE_SIZE,
        "vectorLength": TEMPLATE_VECTOR_LEN,
        "generatedAt": int(time.time() * 1000),
        "items": entries,
    }
    (out_dir / "item-templates.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    packed = np.concatenate(vectors).astype("<f4")
    (out_dir / "item-templates.bin").write_bytes(packed.tobytes())

    print(
        json.dumps(
            {
                "packed": len(entries),
                "skipped": skipped,
                "binBytes": packed.nbytes,
                "outDir": str(out_dir),
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
