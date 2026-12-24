"""Pack Set 19 right-aligned Shop Art Tiles (113x110 -> 24x24 RGB normalized vectors) & Digit PNG templates."""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[2]
SIDECAR_SRC = REPO_ROOT / "sidecar" / "src"
if str(SIDECAR_SRC) not in sys.path:
    sys.path.insert(0, str(SIDECAR_SRC))

SHOP_CORE_SIZE = 24
SHOP_VECTOR_LEN = SHOP_CORE_SIZE * SHOP_CORE_SIZE * 3  # 1728


def extract_shop_art_vector(rgb: np.ndarray, core_size: int = SHOP_CORE_SIZE) -> np.ndarray:
    """Resize arbitrary shop-art crop (e.g. 113x110) to 24x24 RGB, mean-center and L2-normalize."""
    if rgb.size == 0 or rgb.ndim != 3 or rgb.shape[2] < 3:
        return np.zeros((core_size * core_size * 3,), dtype=np.float32)
    pil = Image.fromarray(rgb[:, :, :3].astype(np.uint8))
    if pil.size != (core_size, core_size):
        pil = pil.resize((core_size, core_size), Image.Resampling.LANCZOS)
    patch = np.asarray(pil, dtype=np.float32) / 255.0
    vec = patch.reshape(-1)
    vec = vec - float(np.mean(vec))
    norm = float(np.linalg.norm(vec))
    if norm > 1e-8:
        vec = vec / norm
    else:
        vec = np.zeros_like(vec)
    return vec.astype(np.float32)


_SUFFIX_RE = re.compile(r"(?:truedamage|kda|pentakill|heartsteel|empyrean|indie)$")


def _norm_key(raw: str) -> str:
    s = re.sub(r"^(?:DA_(?:19_)?|TFT\d*_Unit_|TFT\d*_)", "", raw, flags=re.IGNORECASE)
    s = re.sub(r"__live\d+$", "", s, flags=re.IGNORECASE)
    s = re.sub(r"(?:19|_TrueDamage|KDA|_Indie)$", lambda m: "" if m.group(0) == "19" else m.group(0), s)
    return re.sub(r"[^a-z0-9]", "", s.lower())


def _build_catalog_lookup(catalog_path: Path) -> dict[str, tuple[str, str, int]]:
    lookup: dict[str, tuple[str, str, int]] = {}
    if not catalog_path.exists():
        return lookup
    data = json.loads(catalog_path.read_text(encoding="utf-8"))
    for ch in data.get("champions", []):
        cid = str(ch.get("id") or "").strip()
        if not cid:
            continue
        cost = max(1, min(5, int(ch.get("cost") or 1)))
        name_vi = str((ch.get("name") or {}).get("vi") or cid)
        candidates = [cid, name_vi, str((ch.get("name") or {}).get("en") or ""), *(ch.get("gameKeys") or [])]
        for cand in candidates:
            nk = _norm_key(cand)
            if nk and nk not in lookup:
                lookup[nk] = (cid, name_vi, cost)
            # Also index bare stripped stem for skins like AkaliKDA / Akali_TrueDamage
            bare = re.sub(r"(?:truedamage|kda|pentakill|heartsteel|empyrean)$", "", nk)
            if bare and bare not in lookup:
                lookup[bare] = (cid, name_vi, cost)
    return lookup


def build_from_directory(tftsense_dir: Path, out_dir: Path, catalog_path: Path) -> dict[str, object]:
    shop_dir = tftsense_dir / "data" / "bundles" / "assets" / "set19" / "shop"
    digits_src_dir = tftsense_dir / "data" / "templates" / "digits"
    out_dir.mkdir(parents=True, exist_ok=True)

    digits_copied = 0
    if digits_src_dir.exists():
        digits_out = out_dir / "digit-templates"
        digits_out.mkdir(parents=True, exist_ok=True)
        for png in sorted(digits_src_dir.glob("*.png")):
            shutil.copy2(png, digits_out / png.name)
            digits_copied += 1

    lookup = _build_catalog_lookup(catalog_path)
    entries: list[dict[str, object]] = []
    vectors: list[np.ndarray] = []
    unmatched: list[str] = []

    if shop_dir.exists():
        for png in sorted(shop_dir.glob("*.png")):
            stem = png.stem
            if stem.startswith("_ignore_"):
                continue
            nk = _norm_key(stem)
            matched = lookup.get(nk)
            if not matched:
                bare = _SUFFIX_RE.sub("", nk)
                matched = lookup.get(bare)
            if not matched:
                unmatched.append(stem)
                # Still pack under normalized TFT19 stem so shop recognition works cleanly
                cid = re.sub(r"__live\d+$", "", stem)
                cname = re.sub(r"^TFT19_", "", cid)
                cost = 1
            else:
                cid, cname, cost = matched

            with Image.open(png) as img:
                rgb = np.asarray(img.convert("RGB"), dtype=np.uint8)
            vec = extract_shop_art_vector(rgb, core_size=SHOP_CORE_SIZE)
            if float(np.linalg.norm(vec)) < 1e-6:
                continue

            entries.append(
                {
                    "key": cid,
                    "name": cname,
                    "cost": cost,
                    "variant": stem,
                    "offset": len(vectors) * SHOP_VECTOR_LEN,
                }
            )
            vectors.append(vec)

    if vectors:
        manifest = {
            "version": 1,
            "coreSize": SHOP_CORE_SIZE,
            "vectorLength": SHOP_VECTOR_LEN,
            "generatedAt": int(time.time() * 1000),
            "tiles": entries,
        }
        (out_dir / "shop-templates.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        packed = np.concatenate(vectors).astype("<f4")
        (out_dir / "shop-templates.bin").write_bytes(packed.tobytes())
        bin_bytes = int(packed.nbytes)
    else:
        bin_bytes = 0

    return {
        "packedTiles": len(entries),
        "uniqueChampions": len({str(e["key"]) for e in entries}),
        "unmatchedCatalogStems": unmatched,
        "digitsCopied": digits_copied,
        "binBytes": bin_bytes,
        "outDir": str(out_dir),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build Set 19 shop art templates & digit templates")
    parser.add_argument("--tftsense-dir", type=str, default=r"C:\Users\ADMIN\AppData\Local\TFTSense")
    parser.add_argument("--out-dir", type=str, default=str(REPO_ROOT / "resources" / "meta-cache"))
    parser.add_argument(
        "--catalog-path",
        type=str,
        default=str(REPO_ROOT / "resources" / "meta-cache" / "static-catalog.json"),
    )
    args = parser.parse_args(argv)
    summary = build_from_directory(Path(args.tftsense_dir), Path(args.out_dir), Path(args.catalog_path))
    print(json.dumps(summary, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
