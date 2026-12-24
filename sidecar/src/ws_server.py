from __future__ import annotations

import asyncio
from collections import Counter
import ctypes
from http import HTTPStatus
import json
import re
import ssl
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import numpy as np
import websockets
from websockets.asyncio.server import Request, Response, ServerConnection, serve

from capture import DxgiRoiCapture, compute_game_rect
from digit_glyph import DigitGlyphMatcher, classify_streak_color
from item_template import ItemTemplateMatcher, detect_green_health_bars
from onnx_augment import OnnxAugmentClassifier, OnnxShopClassifier
from priority import get_process_ram_mb, is_process_alive, set_below_normal_priority
from raw_input import RawInputListener
from shop_tracker import ShopPurchaseTracker
from shop_vision import ShopArtTemplateMatcher, check_shop_strip_gutter_gate
from temporal_fusion import TemporalPersistenceFilter, compute_board_confidence
from winrt_ocr import PersistentWinrtOcrWorker, fuzzy_match_text


CAROUSEL_STAGES = {"2-4", "3-4", "4-4", "5-4", "6-4"}
CAROUSEL_TIMEOUT_SEC = 45.0
HUD_LOSS_END_MATCH_SEC = 12.0
HUD_LOSS_MIN_TICKS = 10


def default_roi_profile() -> dict[str, Any]:
    return {
        "version": 2,
        "stageText": {"x": 0.396354, "y": 0.003704, "w": 0.020833, "h": 0.025926},
        "playerGold": {"x": 0.530208, "y": 0.818519, "w": 0.022917, "h": 0.025926},
        "playerLevel": {"x": 0.200521, "y": 0.816667, "w": 0.017188, "h": 0.024074},
        "playerXp": {"x": 0.240625, "y": 0.818519, "w": 0.027083, "h": 0.022222},
        "playerStreak": {"x": 0.590104, "y": 0.812963, "w": 0.017188, "h": 0.024074},
        "playerStreakIcon": {"x": 0.567708, "y": 0.812963, "w": 0.025, "h": 0.037037},
        "hpList": {"x": 0.9, "y": 0.160185, "w": 0.090104, "h": 0.62963},
        "shopSlots": [
            {"x": round(0.286458 + i * 0.105208, 6), "y": 0.859259, "w": 0.098958, "h": 0.134259}
            for i in range(5)
        ],
        "shopArtSlots": [
            {"x": round(0.325 + i * 0.105208, 6), "y": 0.861111, "w": 0.058854, "h": 0.101852}
            for i in range(5)
        ],
        "shopCostSlots": [
            {"x": round(0.376042 + i * 0.105208, 6), "y": 0.968519, "w": 0.009375, "h": 0.022222}
            for i in range(5)
        ],
        "augmentCards": [
            {
                "icon": {"x": round(cx - 0.0425, 4), "y": 0.3005, "w": 0.0849, "h": 0.151},
                "title": {"x": round(cx - 0.095, 4), "y": 0.458, "w": 0.19, "h": 0.095},
            }
            for cx in (0.2908, 0.5, 0.7092)
        ],
        "itemBench": [
            {"x": 0.00625, "y": round(0.243519 + i * 0.05, 6), "w": 0.020833, "h": 0.037037}
            for i in range(10)
        ],
        "armoryScanArea": {"x": 0.22, "y": 0.38, "w": 0.56, "h": 0.2},
        "boardScanArea": {"x": 0.22, "y": 0.28, "w": 0.56, "h": 0.48},
    }


def build_mock_live_state(owned_units: dict[str, dict[str, object]], trigger: str = "mock") -> dict[str, Any]:
    return {
        "inMatch": True,
        "matchId": "sidecar-mock-001",
        "gameMode": "standard",
        "phase": "augment_pick" if trigger == "augment_cards" else "planning",
        "stage": "2-1",
        "player": {"level": 4, "gold": 12, "hp": 96, "winStreak": 1, "lossStreak": 0},
        "board": [
            {"championId": "TFT_Unit_Lillia", "stars": 2, "row": 0, "col": 2, "items": [], "temporaryLootItems": []},
            {"championId": "TFT_Unit_Annie", "stars": 1, "row": 3, "col": 0, "items": ["TFT_Item_BlueBuff"], "temporaryLootItems": []},
        ],
        "bench": [],
        "ownedUnits": owned_units,
        "shop": [
            {"slotIndex": 0, "championId": "TFT_Unit_Ahri", "sold": False, "confidence": 0.94},
            {"slotIndex": 1, "championId": "TFT_Unit_Neeko", "sold": False, "confidence": 0.91},
            {"slotIndex": 2, "championId": "TFT_Unit_Annie", "sold": False, "confidence": 0.96},
            {"slotIndex": 3, "championId": "TFT_Unit_Lillia", "sold": False, "confidence": 0.95},
            {"slotIndex": 4, "championId": "TFT_Unit_Sona", "sold": False, "confidence": 0.89},
        ],
        "itemBench": [
            {"itemId": "TFT_Item_NeedlesslyLargeRod", "count": 1},
            {"itemId": "TFT_Item_TearOfTheGoddess", "count": 1},
        ],
        "augments": {
            "picked": [],
            "offered": [
                {"augmentId": "TFT_Augment_StarlightCrown", "confidence": 0.91, "source": "onnx"},
                {"augmentId": "TFT_Augment_BigGrabBag", "confidence": 0.86, "source": "ocr"},
                {"augmentId": "TFT_Augment_JeweledLotus", "confidence": 0.88, "source": "onnx"},
            ]
            if trigger == "augment_cards"
            else [],
        },
        "armoryChoices": [],
        "carouselOffers": [],
        "setMechanicCounters": {"bling": 35},
        "unlockedChampionIds": [],
        "recentOutcomes": ["win"],
        "visionMeta": {
            "connected": True,
            "captureBackend": "mock",
            "lastScanMs": 4.2,
            "lastTrigger": trigger,
        },
    }


def _resize_to_32x32(rgb: np.ndarray) -> np.ndarray:
    if rgb.shape[0] == TEMPLATE_SOURCE_SIZE and rgb.shape[1] == TEMPLATE_SOURCE_SIZE:
        return rgb
    try:
        import cv2  # type: ignore

        return cv2.resize(rgb, (TEMPLATE_SOURCE_SIZE, TEMPLATE_SOURCE_SIZE), interpolation=cv2.INTER_AREA)
    except Exception:
        from PIL import Image

        return np.asarray(
            Image.fromarray(rgb).resize((TEMPLATE_SOURCE_SIZE, TEMPLATE_SOURCE_SIZE), Image.Resampling.BILINEAR),
            dtype=np.uint8,
        )


def _resolve_repo_file(explicit_path: str | Path, fallback_rel: Path) -> Path:
    if explicit_path:
        p = Path(explicit_path)
        if p.exists():
            return p
    repo_root = Path(__file__).resolve().parents[2]
    if explicit_path and not Path(explicit_path).is_absolute():
        cand = repo_root / explicit_path
        if cand.exists():
            return cand
    return repo_root / fallback_rel


class VisionSidecarServer:
    def __init__(
        self,
        host: str = "127.0.0.1",
        port: int = 0,
        token: str = "dev-token",
        models_dir: str = "./models",
        catalog_path: str | Path = "",
        meta_snapshot_path: str | Path = "",
        templates_dir: str | Path = "",
        parent_pid: int = 0,
        mock_mode: bool = False,
        heartbeat_ms: int = 500,
        client_language: str = "vi",
        enable_ocr_fallback: bool = False,
    ) -> None:
        self.host = host
        self.port = port
        self.token = token
        self.models_dir = models_dir
        self.parent_pid = parent_pid
        self.mock_mode = mock_mode
        self.heartbeat_ms = max(250, min(2000, int(heartbeat_ms)))
        self.client_language = client_language
        self.enable_ocr_fallback = bool(enable_ocr_fallback)

        self.priority_class = set_below_normal_priority()
        self.capture = DxgiRoiCapture("mock" if mock_mode else "dxcam", mock_mode=mock_mode)
        self.aug_cls = OnnxAugmentClassifier(models_dir=models_dir, conf_threshold=0.78, threads=2)
        self.shop_cls = OnnxShopClassifier(models_dir=models_dir, threads=2)
        resolved_tpl_dir = _resolve_repo_file(templates_dir, Path("resources/meta-cache"))
        digit_dir = resolved_tpl_dir / "digit-templates"
        self.digits = DigitGlyphMatcher(digit_dir if digit_dir.exists() else None)
        self.item_matcher = ItemTemplateMatcher()
        self.shop_art_matcher = ShopArtTemplateMatcher()
        self.fusion = TemporalPersistenceFilter(max_hold_ticks=2)
        self.ocr = PersistentWinrtOcrWorker()
        self.shop_tracker = ShopPurchaseTracker()
        self.roi_profile = default_roi_profile()

        self.clients: set[ServerConnection] = set()
        self._stop_event: asyncio.Event | None = None
        self._server: Any = None
        self.actual_port: int = port
        self.last_scan_ms: float = 0.0
        self.raw_input = RawInputListener(
            on_trigger=self._on_raw_trigger_sync,
            shop_slots_norm=self.roi_profile["shopSlots"],
            screen_size_fn=self.capture.get_screen_size,
            post_click_delay_ms=100,
        )
        self._loop: asyncio.AbstractEventLoop | None = None

        # Catalog & real-template loading
        self.item_matcher.load_from_files(
            resolved_tpl_dir / "item-templates.json",
            resolved_tpl_dir / "item-templates.bin",
        )
        self.shop_art_matcher.load_from_files(
            resolved_tpl_dir / "shop-templates.json",
            resolved_tpl_dir / "shop-templates.bin",
        )
        self.champion_catalog: list[tuple[str, list[str]]] = []
        self.augment_catalog: list[tuple[str, list[str]]] = self.aug_cls.build_ocr_catalog()
        self.meta_augment_ids: set[str] = set()
        self._load_static_and_meta_catalogs(catalog_path, meta_snapshot_path)

        # Stateful live match tracking (used in real mode)
        self.game_detected: bool = False
        self.in_match: bool = False
        self.anchor_state: str = "lobby"
        self.hud_anchor_streak: int = 0
        self.hud_missing_streak: int = 0
        self.hud_missing_since: float = 0.0
        self.match_id: str = ""
        self.phase: str = "idle"
        self.stage: str = ""
        self.stage_verified: bool = False
        self.stage_candidate: str = ""
        self.stage_candidate_streak: int = 0
        self.carousel_entered_at: float = 0.0
        self.game_foreground: bool = True
        self._last_live_api_probe_at: float = 0.0
        self._last_live_api_active: bool = False
        self.level: int = 1
        self.gold: int = 0
        self.xp: dict[str, int] | None = None
        self.win_streak: int = 0
        self.loss_streak: int = 0
        self.last_gutter_passed: bool = False
        self.board_confidence: float = 0.0
        self.needs_sync: bool = False
        self.last_shop: list[dict[str, Any]] = []
        self.last_item_bench: list[dict[str, Any]] = []
        self.picked_augments: list[str] = []
        self.offered_augments: list[dict[str, Any]] = []
        self.last_augment_scan_stage: str = ""
        self.last_augment_scan_at: float = 0.0
        self.last_heavy_scan_at: float = 0.0

    def _load_static_and_meta_catalogs(
        self, catalog_path: str | Path, meta_snapshot_path: str | Path
    ) -> None:
        cat_file = _resolve_repo_file(catalog_path, Path("resources/meta-cache/static-catalog.json"))
        cost_lookup: dict[str, int] = {}
        if cat_file.exists():
            try:
                data = json.loads(cat_file.read_text(encoding="utf-8"))
                for ch in data.get("champions", []):
                    cid = str(ch.get("id") or "").strip()
                    if not cid:
                        continue
                    names_obj = ch.get("name") or {}
                    aliases: list[str] = []
                    for candidate in (
                        names_obj.get("vi"),
                        names_obj.get("en"),
                        *(ch.get("gameKeys") or []),
                        cid,
                    ):
                        if isinstance(candidate, str) and candidate.strip() and candidate.strip() not in aliases:
                            aliases.append(candidate.strip())
                    self.champion_catalog.append((cid, aliases))
                    cost_lookup[cid] = int(ch.get("cost") or 1)
            except Exception:
                pass
        if cost_lookup:
            self.shop_tracker.set_cost_lookup(cost_lookup)

        meta_file = _resolve_repo_file(meta_snapshot_path, Path("data/meta-snapshot.json"))
        if meta_file.exists():
            try:
                snap = json.loads(meta_file.read_text(encoding="utf-8"))
                aug_map: dict[str, list[str]] = {aid: list(names) for aid, names in self.augment_catalog}
                for aug in snap.get("augments", []):
                    aid = str(aug.get("id") or "").strip()
                    if not aid:
                        continue
                    self.meta_augment_ids.add(aid)
                    names_obj = aug.get("name") or {}
                    existing = aug_map.setdefault(aid, [])
                    for candidate in (names_obj.get("vi"), names_obj.get("en"), *(aug.get("aliases") or []), aid):
                        if isinstance(candidate, str) and candidate.strip() and candidate.strip() not in existing:
                            existing.append(candidate.strip())
                self.augment_catalog = list(aug_map.items())
            except Exception:
                pass

    def _pick_best_augment_candidate(self, candidates: list[str]) -> str | None:
        for cid in candidates:
            if cid in self.meta_augment_ids:
                return cid
        return candidates[0] if candidates else None

    def _is_tft_window_present(self) -> bool:
        if sys.platform != "win32":
            return False
        try:
            user32 = ctypes.windll.user32
            if user32.FindWindowW("RiotWindowClass", None):
                return True
            if user32.FindWindowW(None, "League of Legends (TM) Client"):
                return True
            hwnd = user32.FindWindowW("UnrealWindow", None)
            if hwnd:
                title_buf = ctypes.create_unicode_buffer(256)
                user32.GetWindowTextW(hwnd, title_buf, 256)
                title = title_buf.value.strip().upper()
                if title.startswith("TFT"):
                    return True
        except Exception:
            pass
        return False

    def _is_game_or_overlay_foreground(self) -> bool:
        if self.capture._mock_frame is not None or self.mock_mode or sys.platform != "win32":
            return True
        try:
            user32 = ctypes.windll.user32
            hwnd = user32.GetForegroundWindow()
            if not hwnd:
                return False
            cls_buf = ctypes.create_unicode_buffer(128)
            user32.GetClassNameW(hwnd, cls_buf, 128)
            if cls_buf.value in ("RiotWindowClass", "UnrealWindow"):
                return True
            title_buf = ctypes.create_unicode_buffer(256)
            user32.GetWindowTextW(hwnd, title_buf, 256)
            if title_buf.value == "League of Legends (TM) Client":
                return True
            if self.parent_pid > 0:
                pid = ctypes.c_ulong(0)
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
                if int(pid.value) == int(self.parent_pid):
                    return True
        except Exception:
            return True
        return False

    def _probe_live_client_api(self) -> bool:
        now = time.monotonic()
        if now - self._last_live_api_probe_at < 1.5:
            return self._last_live_api_active
        self._last_live_api_probe_at = now
        if self.capture._mock_frame is not None or sys.platform != "win32":
            self._last_live_api_active = False
            return False
        # Standalone TFTClient-Win64-Shipping (UnrealWindow) does not expose port 2999; skip timeout wait.
        try:
            if not ctypes.windll.user32.FindWindowW("RiotWindowClass", None):
                self._last_live_api_active = False
                return False
        except Exception:
            self._last_live_api_active = False
            return False
        try:
            ctx = ssl._create_unverified_context()
            req = urllib.request.Request("https://127.0.0.1:2999/liveclientdata/gamestats")
            with urllib.request.urlopen(req, timeout=0.3, context=ctx) as resp:
                if getattr(resp, "status", 200) != 200:
                    self._last_live_api_active = False
                    return False
                data = json.loads(resp.read().decode("utf-8", errors="ignore"))
                active = float(data.get("gameTime", 0) or 0) > 0.0
                self._last_live_api_active = active
                return active
        except Exception:
            self._last_live_api_active = False
            return False

    def _count_visible_shop_cards(self) -> int:
        count = 0
        for roi in self.roi_profile.get("shopSlots", []):
            slot_rgb = self.capture.grab_roi_rgb(roi)
            if slot_rgb is None or slot_rgb.size == 0:
                continue
            if float(np.mean(slot_rgb)) >= 22.0 or float(np.std(slot_rgb)) >= 14.0:
                count += 1
        return count

    def _on_raw_trigger_sync(self, trigger: str, _slot_idx: int | None) -> None:
        if self._loop and not self._loop.is_closed():
            asyncio.run_coroutine_threadsafe(self.broadcast_scan(trigger), self._loop)

    def _make_envelope(self, msg_type: str, payload: dict[str, Any]) -> str:
        return json.dumps(
            {"type": msg_type, "ts": int(time.time() * 1000), "payload": payload},
            ensure_ascii=False,
        )

    async def broadcast_raw(self, raw_json: str) -> None:
        dead: list[ServerConnection] = []
        for ws in list(self.clients):
            try:
                await ws.send(raw_json)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    def scan_augment_cards_smart(self, allow_retry: bool = False, on_augment_stage: bool = False) -> list[dict[str, Any]]:
        """
        Event-driven Smart Verification on 3 augment cards:
        - Try full-ROI ONNX icon classification + 0.72x center-crop safety scale.
        - If conf < threshold or multi-alias class, verify card title with WinRT OCR.
        - If ONNX reaches >= 0.68 (or >= 0.55 on augment stage / manual scan), keep best meta candidate
          when OCR misses accented Vietnamese characters.
        """
        offered: list[dict[str, Any]] = []
        attempts = 3 if allow_retry else 1
        onnx_fallback_floor = 0.55 if (allow_retry or on_augment_stage) else 0.68

        for card in self.roi_profile["augmentCards"]:
            best_decision = None
            for attempt in range(attempts):
                if attempt > 0:
                    time.sleep(0.1)
                    self.capture.refresh_frame()
                icon_rgb = self.capture.grab_roi_rgb(card["icon"])
                if icon_rgb is None or icon_rgb.size == 0:
                    continue
                dec = self.aug_cls.classify_icon(icon_rgb)
                if best_decision is None or dec.confidence > best_decision.confidence:
                    best_decision = dec
                if dec.needs_ocr and self.aug_cls.ready and dec.confidence < 0.72:
                    ih, iw = icon_rgb.shape[:2]
                    if ih >= 40 and iw >= 40:
                        my, mx = max(2, int(ih * 0.14)), max(2, int(iw * 0.14))
                        inner = icon_rgb[my : ih - my, mx : iw - mx]
                        dec_inner = self.aug_cls.classify_icon(inner)
                        if dec_inner.confidence > best_decision.confidence:
                            best_decision = dec_inner
                if best_decision and not best_decision.needs_ocr:
                    break

            if best_decision and not best_decision.needs_ocr and best_decision.augment_id:
                offered.append(
                    {
                        "augmentId": best_decision.augment_id,
                        "confidence": best_decision.confidence,
                        "source": "onnx",
                    }
                )
                continue

            confident_onnx = bool(
                best_decision
                and best_decision.confidence >= onnx_fallback_floor
                and best_decision.candidates
            )
            matched_ocr = False
            if self.ocr.ready and self.augment_catalog:
                title_rgb = self.capture.grab_roi_rgb(card["title"])
                if title_rgb is not None:
                    text = self.ocr.recognize_rgb(title_rgb)
                    candidates = best_decision.candidates if best_decision else None
                    min_sc = 0.42 if confident_onnx else 0.62
                    m = fuzzy_match_text(text, self.augment_catalog, min_score=min_sc, preferred_ids=candidates)
                    if m:
                        offered.append({"augmentId": m.item_id, "confidence": m.score, "source": "ocr"})
                        matched_ocr = True

            if not matched_ocr and confident_onnx and best_decision:
                chosen = self._pick_best_augment_candidate(best_decision.candidates)
                if chosen:
                    offered.append(
                        {
                            "augmentId": chosen,
                            "confidence": best_decision.confidence,
                            "source": "onnx",
                        }
                    )
        return offered

    def scan_shop_slots(self) -> list[dict[str, Any]]:
        """
        Scan 5 TFT Shop ROIs using 11px Gutter Gate + right-aligned Art Tile matching
        and bitmap digit cost matching (no WinRT OCR in hot loop unless fallback enabled).
        """
        frame = self.capture._cached_frame
        sw, sh = self.capture.get_screen_size()
        if frame is not None and frame.ndim >= 2:
            sh, sw = frame.shape[:2]
        g_rect = compute_game_rect(sw, sh)
        shop_slots_roi = self.roi_profile.get("shopSlots", [])
        gutter_ok, _meta = check_shop_strip_gutter_gate(frame, g_rect, shop_slots_roi)
        self.last_gutter_passed = gutter_ok

        # Fallback allow-scan if caller injected mock frame without full strip but shop_art/cost is explicitly populated
        if not gutter_ok:
            return []

        art_rois = self.roi_profile.get("shopArtSlots") or shop_slots_roi
        cost_rois = self.roi_profile.get("shopCostSlots") or []
        slots: list[dict[str, Any]] = []

        for idx, roi in enumerate(shop_slots_roi):
            slot_rgb = self.capture.grab_roi_rgb(roi)
            if slot_rgb is None or slot_rgb.size == 0:
                slots.append({"slotIndex": idx, "championId": None, "sold": True, "confidence": 0.0, "cost": None})
                continue

            if float(np.mean(slot_rgb)) < 20.0 and float(np.std(slot_rgb)) < 12.0:
                slots.append({"slotIndex": idx, "championId": None, "sold": True, "confidence": 0.99, "cost": None})
                continue

            cost_val: int | None = None
            if idx < len(cost_rois):
                cost_rgb = self.capture.grab_roi_rgb(cost_rois[idx])
                cost_val = self.digits.parse_shop_cost(cost_rgb)

            champ_id: str | None = None
            conf = 0.0

            # 1) Primary fast 2D Shop Art Tile matcher (language-independent)
            if idx < len(art_rois) and self.shop_art_matcher.get_template_count() > 0:
                art_rgb = self.capture.grab_roi_rgb(art_rois[idx])
                if art_rgb is not None and art_rgb.size > 0:
                    art_hit = self.shop_art_matcher.match_art_roi(art_rgb, cost_hint=cost_val)
                    if art_hit:
                        champ_id = art_hit.champion_id
                        conf = art_hit.similarity
                        if cost_val is None:
                            cost_val = art_hit.cost

            # 2) Optional ONNX shop slot model
            if not champ_id and self.shop_cls.ready:
                champ_id, conf = self.shop_cls.classify_slot(slot_rgb)

            # 3) Optional WinRT OCR fallback ONLY when explicitly enabled
            if not champ_id and self.enable_ocr_fallback and self.ocr.ready and self.champion_catalog:
                h, w = slot_rgb.shape[:2]
                y1 = max(0, int(h * 0.72))
                x1 = max(0, int(w * 0.02))
                x2 = max(x1 + 4, int(w * 0.78))
                name_strip = slot_rgb[y1:h, x1:x2]
                text = self.ocr.recognize_rgb(name_strip)
                m = fuzzy_match_text(text, self.champion_catalog, min_score=0.60)
                if not m and not text:
                    full_text = self.ocr.recognize_rgb(slot_rgb)
                    m = fuzzy_match_text(full_text, self.champion_catalog, min_score=0.60)
                if m:
                    champ_id = m.item_id
                    conf = m.score

            slots.append(
                {
                    "slotIndex": idx,
                    "championId": champ_id,
                    "sold": champ_id is None and conf == 0.0 and float(np.std(slot_rgb)) < 12.0,
                    "confidence": round(float(conf), 3),
                    "cost": cost_val,
                }
            )
        return slots

    def scan_item_bench(self) -> list[dict[str, Any]]:
        """Scan 10 Item Bench ROIs with 12% gold-border inset + 24x24 RGB cosine matching."""
        if self.item_matcher.get_template_count() == 0:
            return []
        counts: Counter[str] = Counter()
        for roi in self.roi_profile.get("itemBench", []):
            slot_rgb = self.capture.grab_roi_rgb(roi)
            if slot_rgb is None or slot_rgb.size == 0:
                continue
            if float(np.std(slot_rgb)) < 14.0:
                continue
            hit = self.item_matcher.match_slot_roi(
                slot_rgb,
                inset_ratio=0.12,
                min_similarity=0.78,
                min_margin=0.04,
            )
            if hit and hit.key:
                counts[hit.key] += 1
        return [{"itemId": key, "count": int(cnt)} for key, cnt in counts.items()]

    def _synthesize_board_from_owned(self) -> list[dict[str, Any]]:
        """Build estimated live board units (up to player level) from tracked ownedUnits."""
        owned = self.shop_tracker.to_dict()
        if not owned:
            return []
        cap = max(1, min(10, int(self.level or 1)))
        sorted_entries = sorted(
            owned.items(),
            key=lambda kv: (-int(kv[1].get("stars", 1)), -int(kv[1].get("count", 1)), kv[0]),
        )[:cap]
        units: list[dict[str, Any]] = []
        for idx, (cid, meta) in enumerate(sorted_entries):
            units.append(
                {
                    "championId": cid,
                    "stars": max(1, min(3, int(meta.get("stars", 1)))),
                    "row": 0 if idx < (cap + 1) // 2 else 3,
                    "col": idx % 7,
                    "items": [],
                    "temporaryLootItems": [],
                }
            )
        return units

    def _scan_hud_sync(self) -> dict[str, Any]:
        stage_rgb = self.capture.grab_roi_rgb(self.roi_profile["stageText"])
        gold_rgb = self.capture.grab_roi_rgb(self.roi_profile["playerGold"])
        level_rgb = self.capture.grab_roi_rgb(self.roi_profile["playerLevel"])
        xp_roi = self.roi_profile.get("playerXp")
        xp_rgb = self.capture.grab_roi_rgb(xp_roi) if xp_roi else None
        streak_icon_roi = self.roi_profile.get("playerStreakIcon") or self.roi_profile["playerStreak"]
        streak_icon_rgb = self.capture.grab_roi_rgb(streak_icon_roi)
        hp_list_roi = self.roi_profile.get("hpList")
        hp_list_rgb = self.capture.grab_roi_rgb(hp_list_roi) if hp_list_roi else None
        board_rgb = self.capture.grab_roi_rgb(self.roi_profile["boardScanArea"])

        # CPU/NumPy bitmap templates FIRST (zero WinRT OCR in match hot loop by default)
        stage_txt = self.digits.parse_stage(stage_rgb) or ""
        if not stage_txt and self.enable_ocr_fallback and self.ocr.ready and stage_rgb is not None:
            ocr_stage = self.ocr.recognize_rgb(stage_rgb)
            m_stage = re.search(r"([1-8]\s*[-:]\s*[1-7])", ocr_stage)
            if m_stage:
                stage_txt = m_stage.group(1).replace(" ", "").replace(":", "-")

        parsed_gold = self.digits.parse_int(gold_rgb, min_val=0, max_val=999, brightness_threshold=170)
        if parsed_gold is None and gold_rgb is not None and gold_rgb.shape[0] >= 18 and gold_rgb.shape[1] >= 20:
            gh, gw = gold_rgb.shape[:2]
            inner_gold = gold_rgb[int(gh * 0.15) : gh - 2, int(gw * 0.2) : gw - 2]
            parsed_gold = self.digits.parse_int(inner_gold, min_val=0, max_val=999, brightness_threshold=180)
        if parsed_gold is None and self.enable_ocr_fallback and self.ocr.ready and gold_rgb is not None:
            m_gold = re.search(r"\b(\d{1,3})\b", self.ocr.recognize_rgb(gold_rgb))
            if m_gold:
                parsed_gold = int(m_gold.group(1))

        parsed_lvl = self.digits.parse_int(level_rgb, min_val=1, max_val=10, brightness_threshold=160)
        if parsed_lvl is None and self.enable_ocr_fallback and self.ocr.ready and level_rgb is not None:
            m_lvl = re.search(r"\b(10|[1-9])\b", self.ocr.recognize_rgb(level_rgb))
            if m_lvl:
                parsed_lvl = int(m_lvl.group(1))

        parsed_xp = self.digits.parse_xp(xp_rgb) if xp_rgb is not None else None
        streak_kind = classify_streak_color(streak_icon_rgb) if streak_icon_rgb is not None else "none"
        parsed_hp = self.digits.parse_player_hp_from_hp_list(hp_list_rgb) if hp_list_rgb is not None else None
        bars = detect_green_health_bars(board_rgb) if board_rgb is not None else []

        stage_raw_valid = bool(re.match(r"^[1-8]-[1-7]$", stage_txt))
        gold_raw_valid = parsed_gold is not None
        level_raw_valid = parsed_lvl is not None

        # Temporal Persistence 2-tick hold on brief None reads
        held_stage = self.fusion.update_scalar("stage", stage_txt if stage_raw_valid else None)
        held_gold = self.fusion.update_scalar("gold", parsed_gold)
        held_level = self.fusion.update_scalar("level", parsed_lvl)
        held_xp = self.fusion.update_scalar("xp", parsed_xp, context_changed=(held_level != self.level))

        return {
            "stage_raw": held_stage or "",
            "stage_raw_valid": bool(stage_raw_valid),
            "gold": max(0, min(999, int(held_gold))) if held_gold is not None else self.gold,
            "gold_raw_valid": gold_raw_valid,
            "level": max(1, min(10, int(held_level))) if held_level is not None else self.level,
            "level_raw_valid": level_raw_valid,
            "xp": {"current": held_xp[0], "max": held_xp[1]} if held_xp is not None else None,
            "hp": parsed_hp,
            "streak_kind": streak_kind,
            "bars_count": len(bars),
        }

    async def broadcast_scan(self, trigger: str = "heartbeat") -> None:
        t0 = time.perf_counter()

        if self.mock_mode:
            state = build_mock_live_state(self.shop_tracker.to_dict(), trigger=trigger)
            self.last_scan_ms = round((time.perf_counter() - t0) * 1000, 2)
            await self.broadcast_raw(self._make_envelope("state_full", {"state": state}))
            return

        manual_trigger = trigger in (
            "all",
            "augment_cards",
            "shop",
            "item_bench",
            "armory",
            "key_d",
            "key_f",
            "shop_click",
            "manual_owned_override",
        )
        active_game = self.game_detected or self._is_tft_window_present()

        # State A: LOBBY / NO ACTIVE GAME ENGINE
        if not active_game:
            self.hud_anchor_streak = 0
            self.stage_candidate = ""
            self.stage_candidate_streak = 0
            self._last_live_api_active = False
            if self.in_match:
                self.in_match = False
                self.anchor_state = "ended"
                self.phase = "ended"
                self.stage_verified = False
                self.carousel_entered_at = 0.0
                patch = {
                    "inMatch": False,
                    "phase": "ended",
                    "stage": self.stage or "1-1",
                    "player": {
                        "level": self.level,
                        "gold": self.gold,
                        "hp": 100,
                        "winStreak": self.win_streak,
                        "lossStreak": self.loss_streak,
                    },
                    "ownedUnits": self.shop_tracker.to_dict(),
                    "visionMeta": {
                        "connected": True,
                        "captureBackend": self.capture.backend_name,
                        "lastScanMs": self.last_scan_ms,
                        "lastTrigger": "game_exited",
                        "gameForeground": False,
                        "anchorState": self.anchor_state,
                    },
                }
                await self.broadcast_raw(self._make_envelope("state_patch", {"patch": patch, "trigger": "ended"}))
            else:
                self.anchor_state = "lobby"
            return

        game_fg = self._is_game_or_overlay_foreground()
        self.game_foreground = game_fg

        # Alt+Tab Auto-Hide guard when already in match (skip heavy OCR/template scans)
        if self.in_match and not game_fg and trigger == "heartbeat":
            self.last_scan_ms = round((time.perf_counter() - t0) * 1000, 2)
            patch = {
                "inMatch": True,
                "matchId": self.match_id or "tft-live-session",
                "gameMode": "standard",
                "phase": self.phase if self.phase != "idle" else "planning",
                "stage": self.stage or "1-1",
                "visionMeta": {
                    "connected": True,
                    "captureBackend": self.capture.backend_name,
                    "lastScanMs": self.last_scan_ms,
                    "lastTrigger": f"{trigger}:alt_tab_hidden",
                    "gameForeground": False,
                    "anchorState": self.anchor_state,
                },
            }
            await self.broadcast_raw(self._make_envelope("state_patch", {"patch": patch, "trigger": trigger}))
            return

        # Capture ONE fresh full-screen RGB frame for all ROI slices in this cycle
        await asyncio.to_thread(self.capture.refresh_frame)

        hud = await asyncio.to_thread(self._scan_hud_sync)
        bright_shop_slots = self._count_visible_shop_cards()

        # State B: LOADING SCREEN (game engine running, waiting for real board HUD or Live API)
        if not self.in_match:
            self.anchor_state = "loading"
            live_api_ok = await asyncio.to_thread(self._probe_live_client_api)
            hud_valid = bool(
                hud["stage_raw_valid"]
                and (hud["gold_raw_valid"] or hud["level_raw_valid"] or bright_shop_slots >= 2)
            )
            if hud_valid:
                self.hud_anchor_streak += 1
            else:
                self.hud_anchor_streak = 0

            anchor_ready = (
                live_api_ok
                or self.hud_anchor_streak >= 2
                or (manual_trigger and (hud_valid or bright_shop_slots >= 2))
            )
            if not anchor_ready:
                return

            self.in_match = True
            self.anchor_state = "in_match"
            self.match_id = f"tft-live-{int(time.time())}"
            self.phase = "planning"
            self.stage = hud["stage_raw"] if hud["stage_raw_valid"] else "1-1"
            self.stage_verified = bool(hud["stage_raw_valid"])
            self.stage_candidate = ""
            self.stage_candidate_streak = 0
            self.carousel_entered_at = 0.0
            self.hud_missing_streak = 0
            self.hud_missing_since = 0.0
            self.level = max(1, int(hud["level"]))
            self.gold = int(hud["gold"])
            self.xp = hud.get("xp")
            self.last_shop = []
            self.last_item_bench = []
            self.offered_augments = []
            self.last_augment_scan_stage = ""
            self.last_augment_scan_at = 0.0

        # State C: IN_MATCH
        self.anchor_state = "in_match"
        prev_stage = self.stage
        if hud["stage_raw_valid"] or hud["stage_raw"]:
            raw_s = str(hud["stage_raw"])
            if raw_s and raw_s in CAROUSEL_STAGES and raw_s != self.stage and trigger == "heartbeat":
                if raw_s == self.stage_candidate:
                    self.stage_candidate_streak += 1
                else:
                    self.stage_candidate = raw_s
                    self.stage_candidate_streak = 1
                if self.stage_candidate_streak >= 2:
                    self.stage = raw_s
                    self.stage_verified = True
                    self.stage_candidate = ""
                    self.stage_candidate_streak = 0
            elif raw_s:
                self.stage = raw_s
                self.stage_verified = bool(hud["stage_raw_valid"]) or self.stage_verified
                self.stage_candidate = ""
                self.stage_candidate_streak = 0

        self.gold = int(hud["gold"])
        self.level = int(hud["level"])
        self.xp = hud.get("xp")
        streak_kind = str(hud["streak_kind"])
        bars_count = int(hud["bars_count"])
        if streak_kind == "win":
            self.win_streak = max(1, self.win_streak)
            self.loss_streak = 0
        elif streak_kind == "loss":
            self.loss_streak = max(1, self.loss_streak)
            self.win_streak = 0

        now = time.monotonic()
        stage_changed = self.stage != prev_stage

        should_scan_shop = (
            trigger in ("all", "shop", "key_d", "shop_click")
            or stage_changed
            or not self.last_shop
            or (now - self.last_heavy_scan_at >= 2.0)
        )
        should_scan_items = (
            trigger in ("all", "item_bench", "shop_click")
            or stage_changed
            or (now - self.last_heavy_scan_at >= 2.0)
        )

        if should_scan_shop:
            raw_shop = await asyncio.to_thread(self.scan_shop_slots)
            self.last_shop = self.fusion.update_shop(
                raw_shop,
                context_changed=(stage_changed or trigger == "key_d"),
                gate_passed=self.last_gutter_passed,
            )
            if self.last_gutter_passed:
                self.shop_tracker.feed_shop_snapshot(self.stage or "1-1", self.gold, self.last_shop, trigger=trigger)
            self.last_heavy_scan_at = now

        if should_scan_items:
            scanned_items = await asyncio.to_thread(self.scan_item_bench)
            if scanned_items or trigger in ("all", "item_bench"):
                self.last_item_bench = scanned_items
            self.last_heavy_scan_at = now

        open_shop_slots = sum(1 for s in self.last_shop if not s.get("sold") and s.get("championId"))

        # Strict Tier 3 Carousel Anchor: check recognized open_shop_slots (NOT raw pixel brightness,
        # which stays high over the 3D carousel arena floor!).
        if (
            self.stage_verified
            and self.stage in CAROUSEL_STAGES
            and self.phase not in ("augment_pick", "carousel")
            and open_shop_slots < 3
        ):
            self.phase = "carousel"
            self.carousel_entered_at = now
        elif self.phase == "carousel":
            timed_out = self.carousel_entered_at > 0.0 and (now - self.carousel_entered_at) >= CAROUSEL_TIMEOUT_SEC
            shop_reopened = open_shop_slots >= 3
            if (self.stage not in CAROUSEL_STAGES) or shop_reopened or timed_out:
                self.phase = "planning"
                self.carousel_entered_at = 0.0

        is_augment_stage = self.stage in ("2-1", "3-2", "4-2")
        should_scan_augments = (
            trigger in ("augment_cards", "all")
            or (is_augment_stage and self.stage != self.last_augment_scan_stage)
            or (now - self.last_augment_scan_at >= 2.0)
        )
        if should_scan_augments:
            self.last_augment_scan_at = now
            if is_augment_stage:
                self.last_augment_scan_stage = self.stage
            needs_guard = trigger in ("augment_cards", "all") or is_augment_stage
            req_id = f"req-{int(time.time() * 1000)}"
            if needs_guard:
                await self.broadcast_raw(self._make_envelope("capture_prepare", {"zone": "augment_cards", "requestId": req_id}))
                await asyncio.sleep(0.04)
                await asyncio.to_thread(self.capture.refresh_frame)
            aug_t0 = time.perf_counter()
            offered = await asyncio.to_thread(
                self.scan_augment_cards_smart,
                trigger in ("augment_cards", "all"),
                is_augment_stage,
            )
            if needs_guard:
                await self.broadcast_raw(
                    self._make_envelope(
                        "capture_done",
                        {
                            "zone": "augment_cards",
                            "requestId": req_id,
                            "durationMs": round((time.perf_counter() - aug_t0) * 1000, 2),
                        },
                    )
                )
            min_cards = 1 if (trigger in ("augment_cards", "all") or is_augment_stage) else 2
            if len(offered) >= min_cards:
                self.phase = "augment_pick"
                self.offered_augments = offered
            elif self.phase == "augment_pick":
                can_carousel = self.stage_verified and self.stage in CAROUSEL_STAGES and open_shop_slots < 3
                self.phase = "carousel" if can_carousel else "planning"
                self.offered_augments = []

        live_board = self._synthesize_board_from_owned()

        # Symmetric Match-End anchor for standalone TFTClient-Win64-Shipping.exe:
        # When returning to Home/Lobby after a match ends, the process stays open without HUD.
        any_match_hud = bool(
            hud["stage_raw_valid"]
            or hud["gold_raw_valid"]
            or hud["level_raw_valid"]
            or open_shop_slots >= 1
            or bars_count >= 1
            or self.phase == "augment_pick"
        )
        if any_match_hud:
            self.hud_missing_streak = 0
            self.hud_missing_since = 0.0
        elif trigger == "heartbeat" and game_fg:
            if self.hud_missing_streak == 0:
                self.hud_missing_since = now
            self.hud_missing_streak += 1
            if (
                self.hud_missing_streak >= HUD_LOSS_MIN_TICKS
                and (now - self.hud_missing_since) >= HUD_LOSS_END_MATCH_SEC
            ):
                self.in_match = False
                self.anchor_state = "ended"
                self.phase = "ended"
                self.stage_verified = False
                self.carousel_entered_at = 0.0
                self.hud_missing_streak = 0
                self.hud_missing_since = 0.0
                self.hud_anchor_streak = 0
                self.last_scan_ms = round((time.perf_counter() - t0) * 1000, 2)
                end_patch = {
                    "inMatch": False,
                    "phase": "ended",
                    "stage": self.stage or "1-1",
                    "player": {
                        "level": self.level,
                        "gold": self.gold,
                        "hp": 100,
                        "winStreak": self.win_streak,
                        "lossStreak": self.loss_streak,
                    },
                    "ownedUnits": self.shop_tracker.to_dict(),
                    "visionMeta": {
                        "connected": True,
                        "captureBackend": self.capture.backend_name,
                        "lastScanMs": self.last_scan_ms,
                        "lastTrigger": "hud_lost_return_to_lobby",
                        "gameForeground": True,
                        "anchorState": "ended",
                    },
                }
                await self.broadcast_raw(self._make_envelope("state_patch", {"patch": end_patch, "trigger": "ended"}))
                return

        self.board_confidence, self.needs_sync = compute_board_confidence(
            stage_valid=bool(hud["stage_raw_valid"]),
            gold_valid=bool(hud["gold_raw_valid"]),
            level_valid=bool(hud["level_raw_valid"]),
            gutter_passed=self.last_gutter_passed,
            shop_slots=self.last_shop,
        )

        self.last_scan_ms = round((time.perf_counter() - t0) * 1000, 2)
        patch: dict[str, Any] = {
            "inMatch": self.in_match,
            "matchId": self.match_id or "tft-live-session",
            "gameMode": "standard",
            "phase": self.phase if self.phase != "idle" else "planning",
            "stage": self.stage or "1-1",
            "player": {
                "level": self.level,
                "gold": self.gold,
                "hp": 100,
                "xp": self.xp,
                "winStreak": self.win_streak,
                "lossStreak": self.loss_streak,
            },
            "board": live_board,
            "shop": self.last_shop,
            "itemBench": self.last_item_bench,
            "ownedUnits": self.shop_tracker.to_dict(),
            "augments": {
                "picked": self.picked_augments,
                "offered": self.offered_augments,
            },
            "boardConfidence": self.board_confidence,
            "needsSync": self.needs_sync,
            "visionMeta": {
                "connected": True,
                "captureBackend": self.capture.backend_name,
                "lastScanMs": self.last_scan_ms,
                "lastTrigger": f"{trigger}:bars={bars_count}",
                "gameForeground": self.game_foreground,
                "anchorState": self.anchor_state,
                "ocrEnabled": self.enable_ocr_fallback and self.ocr.ready,
                "gutterGatePassed": self.last_gutter_passed,
            },
        }
        await self.broadcast_raw(self._make_envelope("state_patch", {"patch": patch, "trigger": trigger}))

    async def _handle_connection(self, ws: ServerConnection) -> None:
        parsed = urllib.parse.urlparse(ws.request.path if ws.request else "/")
        qs = urllib.parse.parse_qs(parsed.query)
        req_token = (qs.get("token") or [""])[0]
        if self.token and req_token != self.token:
            await ws.close(code=4001, reason="Invalid token")
            return

        self.clients.add(ws)
        try:
            await ws.send(
                self._make_envelope(
                    "hello",
                    {
                        "version": "2.0.0",
                        "pid": __import__("os").getpid(),
                        "priorityClass": self.priority_class,
                        "captureBackend": self.capture.backend_name,
                        "onnxAugmentReady": self.aug_cls.ready,
                        "onnxShopReady": self.shop_cls.ready,
                        "ocrLanguages": self.ocr.available_languages,
                    },
                )
            )
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except Exception:
                    await ws.send(self._make_envelope("error", {"code": "BAD_JSON", "message": "Invalid JSON"}))
                    continue
                mtype = msg.get("type")
                payload = msg.get("payload") or {}

                if mtype == "trigger_scan":
                    await self.broadcast_scan(str(payload.get("target", "all")))
                elif mtype == "manual_owned_override":
                    if payload.get("resetAll"):
                        self.shop_tracker.reset_all()
                    elif payload.get("championId"):
                        self.shop_tracker.manual_override(str(payload["championId"]), int(payload.get("delta", 1)))
                    await self.broadcast_scan("manual_owned_override")
                elif mtype == "config_update":
                    if "gameDetected" in payload:
                        self.game_detected = bool(payload["gameDetected"])
                    models_dir = payload.get("modelsDir")
                    if models_dir:
                        self.aug_cls.load(str(models_dir))
                        self.shop_cls.load(str(models_dir))
                        extra_aug_catalog = list(self.augment_catalog)
                        onnx_catalog = self.aug_cls.build_ocr_catalog()
                        merged: dict[str, list[str]] = {aid: list(names) for aid, names in extra_aug_catalog}
                        for aid, names in onnx_catalog:
                            cur = merged.setdefault(aid, [])
                            for n in names:
                                if n not in cur:
                                    cur.append(n)
                        self.augment_catalog = list(merged.items())
                    vis = payload.get("vision") or {}
                    if "clientLanguage" in vis:
                        self.client_language = str(vis["clientLanguage"])
                    if "enableOcrFallback" in vis:
                        want_ocr = bool(vis["enableOcrFallback"])
                        if want_ocr != self.enable_ocr_fallback:
                            self.enable_ocr_fallback = want_ocr
                            if want_ocr and not self.mock_mode:
                                self.ocr.start()
                            elif not want_ocr:
                                self.ocr.stop()
                    if "heartbeatMs" in vis:
                        self.heartbeat_ms = max(250, min(2000, int(vis["heartbeatMs"])))
                    if "postClickDelayMs" in vis:
                        self.raw_input.set_post_click_delay(int(vis["postClickDelayMs"]))
                    if "augmentConfThreshold" in vis:
                        self.aug_cls.conf_threshold = float(vis["augmentConfThreshold"])
                    await ws.send(
                        self._make_envelope(
                            "health_stats",
                            {
                                "captureBackend": self.capture.backend_name,
                                "avgCaptureMs": self.capture.avg_capture_ms,
                                "lastScanMs": self.last_scan_ms,
                                "ramMb": get_process_ram_mb(),
                                "onnxAugmentReady": self.aug_cls.ready,
                                "ocrReady": self.ocr.ready,
                                "queueDepth": 0,
                            },
                        )
                    )
                elif mtype == "roi_calibrate":
                    if payload.get("action") == "reset":
                        self.roi_profile = default_roi_profile()
                    elif isinstance(payload.get("roiProfile"), dict):
                        self.roi_profile.update(payload["roiProfile"])
                elif mtype == "shutdown":
                    if self._stop_event:
                        self._stop_event.set()
                    break
        finally:
            self.clients.discard(ws)

    async def _watchdog_loop(self) -> None:
        assert self._stop_event is not None
        while not self._stop_event.is_set():
            if self.parent_pid > 0 and not is_process_alive(self.parent_pid):
                self._stop_event.set()
                break
            await self.broadcast_raw(
                self._make_envelope(
                    "health_stats",
                    {
                        "captureBackend": self.capture.backend_name,
                        "avgCaptureMs": self.capture.avg_capture_ms,
                        "lastScanMs": self.last_scan_ms,
                        "ramMb": get_process_ram_mb(),
                        "onnxAugmentReady": self.aug_cls.ready,
                        "ocrReady": self.ocr.ready,
                        "queueDepth": 0,
                    },
                )
            )
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=5.0)
            except asyncio.TimeoutError:
                pass

    async def _heartbeat_loop(self) -> None:
        assert self._stop_event is not None
        while not self._stop_event.is_set():
            if self.clients and not self.mock_mode:
                await self.broadcast_scan("heartbeat")
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=self.heartbeat_ms / 1000.0)
            except asyncio.TimeoutError:
                pass

    def _check_handshake_token(self, connection: ServerConnection, request: Request) -> Response | None:
        if not self.token:
            return None
        parsed = urllib.parse.urlparse(request.path)
        qs = urllib.parse.parse_qs(parsed.query)
        req_token = (qs.get("token") or [""])[0]
        if req_token != self.token:
            return connection.respond(HTTPStatus.UNAUTHORIZED, "Invalid token\n")
        return None

    async def start(self) -> int:
        self._loop = asyncio.get_running_loop()
        self._stop_event = asyncio.Event()
        if not self.mock_mode and self.enable_ocr_fallback:
            self.ocr.start()
        if not self.mock_mode:
            self.raw_input.start()
        self._server = await serve(
            self._handle_connection,
            self.host,
            self.port,
            process_request=self._check_handshake_token,
        )
        sock = self._server.sockets[0]
        self.actual_port = int(sock.getsockname()[1])
        return self.actual_port

    async def run_forever(self) -> None:
        await self.start()
        assert self._stop_event is not None
        wd = asyncio.create_task(self._watchdog_loop())
        hb = asyncio.create_task(self._heartbeat_loop())
        await self._stop_event.wait()
        wd.cancel()
        hb.cancel()
        await self.stop()

    async def stop(self) -> None:
        if self._stop_event:
            self._stop_event.set()
        self.raw_input.stop()
        self.ocr.stop()
        self.capture.close()
        if self._server is not None:
            self._server.close()
            await self._server.wait_closed()
            self._server = None
