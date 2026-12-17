from __future__ import annotations

import asyncio
from http import HTTPStatus
import json
import time
import urllib.parse
from pathlib import Path
from typing import Any

import websockets
from websockets.asyncio.server import Request, Response, ServerConnection, serve

from capture import DxgiRoiCapture
from digit_glyph import DigitGlyphMatcher, classify_streak_color
from item_template import ItemTemplateMatcher, detect_green_health_bars
from onnx_augment import OnnxAugmentClassifier, OnnxShopClassifier
from priority import get_process_ram_mb, is_process_alive, set_below_normal_priority
from raw_input import RawInputListener
from shop_tracker import ShopPurchaseTracker
from winrt_ocr import PersistentWinrtOcrWorker, fuzzy_match_text


def default_roi_profile() -> dict[str, Any]:
    return {
        "stageText": {"x": 0.398, "y": 0.006, "w": 0.045, "h": 0.028},
        "playerGold": {"x": 0.448, "y": 0.816, "w": 0.036, "h": 0.03},
        "playerLevel": {"x": 0.138, "y": 0.818, "w": 0.032, "h": 0.028},
        "playerStreak": {"x": 0.486, "y": 0.816, "w": 0.028, "h": 0.03},
        "shopSlots": [
            {"x": round(0.249 + i * 0.1055, 4), "y": 0.858, "w": 0.101, "h": 0.132}
            for i in range(5)
        ],
        "augmentCards": [
            {
                "icon": {"x": round(cx - 0.02475, 4), "y": 0.291, "w": 0.0495, "h": 0.088},
                "title": {"x": round(cx - 0.0875, 4), "y": 0.455, "w": 0.175, "h": 0.055},
            }
            for cx in (0.295, 0.5, 0.705)
        ],
        "itemBench": [
            {"x": 0.145 if i < 5 else 0.172, "y": round(0.585 + (i % 5) * 0.042, 4), "w": 0.022, "h": 0.038}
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


class VisionSidecarServer:
    def __init__(
        self,
        host: str = "127.0.0.1",
        port: int = 0,
        token: str = "dev-token",
        models_dir: str = "./models",
        parent_pid: int = 0,
        mock_mode: bool = False,
        heartbeat_ms: int = 500,
    ) -> None:
        self.host = host
        self.port = port
        self.token = token
        self.models_dir = models_dir
        self.parent_pid = parent_pid
        self.mock_mode = mock_mode
        self.heartbeat_ms = max(250, min(2000, int(heartbeat_ms)))

        self.priority_class = set_below_normal_priority()
        self.capture = DxgiRoiCapture("mock" if mock_mode else "dxcam", mock_mode=mock_mode)
        self.aug_cls = OnnxAugmentClassifier(models_dir=models_dir, conf_threshold=0.78, threads=2)
        self.shop_cls = OnnxShopClassifier(models_dir=models_dir, threads=2)
        self.digits = DigitGlyphMatcher()
        self.item_matcher = ItemTemplateMatcher()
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
        self.augment_catalog: list[tuple[str, list[str]]] = self.aug_cls.build_ocr_catalog()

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

    def scan_augment_cards_smart(self) -> list[dict[str, Any]]:
        """
        Event-driven Smart Verification on 3 augment cards:
        - Try ONNX icon classification; if conf < 0.78, retry up to 2 frames spaced 100ms.
        - Fallback to WinRT OCR on card title strip if conf < 0.78 or multi-alias candidate.
        """
        offered: list[dict[str, Any]] = []
        for card in self.roi_profile["augmentCards"]:
            best_decision = None
            for attempt in range(3):
                icon_rgb = self.capture.grab_roi_rgb(card["icon"])
                if icon_rgb is not None:
                    dec = self.aug_cls.classify_icon(icon_rgb)
                    best_decision = dec
                    if not dec.needs_ocr:
                        break
                if attempt < 2:
                    time.sleep(0.1)

            if best_decision and not best_decision.needs_ocr and best_decision.augment_id:
                offered.append(
                    {
                        "augmentId": best_decision.augment_id,
                        "confidence": best_decision.confidence,
                        "source": "onnx",
                    }
                )
            elif self.ocr.ready and self.augment_catalog:
                title_rgb = self.capture.grab_roi_rgb(card["title"])
                if title_rgb is not None:
                    text = self.ocr.recognize_rgb(title_rgb)
                    candidates = best_decision.candidates if best_decision else None
                    m = fuzzy_match_text(text, self.augment_catalog, min_score=0.65, preferred_ids=candidates)
                    if m:
                        offered.append({"augmentId": m.item_id, "confidence": m.score, "source": "ocr"})
        return offered

    async def broadcast_scan(self, trigger: str = "heartbeat") -> None:
        t0 = time.perf_counter()
        if trigger == "augment_cards" and not self.mock_mode:
            req_id = f"req-{int(time.time() * 1000)}"
            await self.broadcast_raw(self._make_envelope("capture_prepare", {"zone": "augment_cards", "requestId": req_id}))
            await asyncio.sleep(0.03)
            offered = self.scan_augment_cards_smart()
            await self.broadcast_raw(
                self._make_envelope(
                    "capture_done",
                    {"zone": "augment_cards", "requestId": req_id, "durationMs": round((time.perf_counter() - t0) * 1000, 2)},
                )
            )
            state = build_mock_live_state(self.shop_tracker.to_dict(), trigger=trigger)
            if offered:
                state["augments"]["offered"] = offered
            state["visionMeta"]["captureBackend"] = self.capture.backend_name
            self.last_scan_ms = round((time.perf_counter() - t0) * 1000, 2)
            state["visionMeta"]["lastScanMs"] = self.last_scan_ms
            await self.broadcast_raw(self._make_envelope("state_full", {"state": state}))
            return

        if self.mock_mode:
            state = build_mock_live_state(self.shop_tracker.to_dict(), trigger=trigger)
            self.last_scan_ms = round((time.perf_counter() - t0) * 1000, 2)
            await self.broadcast_raw(self._make_envelope("state_full", {"state": state}))
            return

        # Real ROI lightweight heartbeat scan
        stage_rgb = self.capture.grab_roi_rgb(self.roi_profile["stageText"])
        gold_rgb = self.capture.grab_roi_rgb(self.roi_profile["playerGold"])
        level_rgb = self.capture.grab_roi_rgb(self.roi_profile["playerLevel"])
        streak_rgb = self.capture.grab_roi_rgb(self.roi_profile["playerStreak"])
        board_rgb = self.capture.grab_roi_rgb(self.roi_profile["boardScanArea"])

        stage_txt = self.digits.recognize(stage_rgb) if stage_rgb is not None else ""
        gold_txt = self.digits.recognize(gold_rgb) if gold_rgb is not None else ""
        lvl_txt = self.digits.recognize(level_rgb) if level_rgb is not None else ""
        streak_kind = classify_streak_color(streak_rgb) if streak_rgb is not None else "none"
        bars = detect_green_health_bars(board_rgb) if board_rgb is not None else []

        self.last_scan_ms = round((time.perf_counter() - t0) * 1000, 2)
        stage = stage_txt if "-" in stage_txt else "1-1"
        gold = int(gold_txt) if gold_txt.isdigit() else 0
        level = max(1, min(10, int(lvl_txt))) if lvl_txt.isdigit() else 1

        patch = {
            "stage": stage,
            "player": {
                "level": level,
                "gold": gold,
                "hp": 100,
                "winStreak": 1 if streak_kind == "win" else 0,
                "lossStreak": 1 if streak_kind == "loss" else 0,
            },
            "ownedUnits": self.shop_tracker.to_dict(),
            "visionMeta": {
                "connected": True,
                "captureBackend": self.capture.backend_name,
                "lastScanMs": self.last_scan_ms,
                "lastTrigger": f"{trigger}:bars={len(bars)}",
            },
        }
        if trigger == "all":
            offered = self.scan_augment_cards_smart()
            if offered:
                patch["augments"] = {"picked": [], "offered": offered}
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
                    models_dir = payload.get("modelsDir")
                    if models_dir:
                        self.aug_cls.load(str(models_dir))
                        self.shop_cls.load(str(models_dir))
                        self.augment_catalog = self.aug_cls.build_ocr_catalog()
                    vis = payload.get("vision") or {}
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
        if not self.mock_mode:
            self.ocr.start()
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
