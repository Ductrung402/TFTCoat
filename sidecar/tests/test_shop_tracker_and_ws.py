from __future__ import annotations

import asyncio
import json
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont
import pytest
import websockets

from capture import compute_game_rect, norm_to_pixel_rect
from digit_glyph import render_synthetic_text
from raw_input import RawInputListener, VK_D, VK_F
from shop_tracker import ShopPurchaseTracker
from ws_server import VisionSidecarServer, default_roi_profile


def test_shop_purchase_tracker_and_raw_input() -> None:
    tracker = ShopPurchaseTracker({"TFT_Unit_Ahri": 4, "TFT_Unit_Annie": 1})
    shop_before = [
        {"slotIndex": 0, "championId": "TFT_Unit_Ahri", "sold": False},
        {"slotIndex": 1, "championId": "TFT_Unit_Annie", "sold": False},
        {"slotIndex": 2, "championId": None, "sold": True},
        {"slotIndex": 3, "championId": None, "sold": True},
        {"slotIndex": 4, "championId": None, "sold": True},
    ]
    tracker.feed_shop_snapshot("2-1", 12, shop_before, trigger="heartbeat")

    # Purchase Ahri (cost 4): gold 12 -> 8, slot 0 becomes sold
    shop_after = [dict(s) for s in shop_before]
    shop_after[0] = {"slotIndex": 0, "championId": None, "sold": True}
    bought = tracker.feed_shop_snapshot("2-1", 8, shop_after, trigger="shop_click")
    assert bought == ["TFT_Unit_Ahri"]
    assert tracker.to_dict()["TFT_Unit_Ahri"]["count"] == 1

    # Reroll (D) should NOT count remaining slots as bought
    shop_reroll = [
        {"slotIndex": 0, "championId": None, "sold": True},
        {"slotIndex": 1, "championId": "TFT_Unit_Neeko", "sold": False},
        {"slotIndex": 2, "championId": None, "sold": True},
        {"slotIndex": 3, "championId": None, "sold": True},
        {"slotIndex": 4, "championId": None, "sold": True},
    ]
    assert tracker.feed_shop_snapshot("2-1", 6, shop_reroll, trigger="key_d") == []

    # Manual +/- & reset
    tracker.manual_override("TFT_Unit_Ahri", 2)
    assert tracker.to_dict()["TFT_Unit_Ahri"]["stars"] == 2
    tracker.reset_all()
    assert tracker.to_dict() == {}

    # RawInput coordinate mapping
    triggers: list[tuple[str, int | None]] = []
    ri = RawInputListener(
        on_trigger=lambda t, s: triggers.append((t, s)),
        shop_slots_norm=default_roi_profile()["shopSlots"],
        screen_size_fn=lambda: (1920, 1080),
        post_click_delay_ms=50,
    )
    assert ri.find_shop_slot_at(550, 980) == 0
    assert ri.simulate_key(VK_D) == "key_d"
    assert ri.simulate_key(VK_F) == "key_f"
    ri.stop()


def test_ws_server_mock_protocol_roundtrip() -> None:
    async def run() -> None:
        srv = VisionSidecarServer(port=0, token="secret123", mock_mode=True)
        port = await srv.start()
        try:
            # Invalid token rejected
            with pytest.raises(Exception):
                async with websockets.connect(f"ws://127.0.0.1:{port}?token=wrong"):
                    pass

            # Valid client handshake + state_full + manual_owned_override + shutdown
            async with websockets.connect(f"ws://127.0.0.1:{port}?token=secret123") as ws:
                hello = json.loads(await ws.recv())
                assert hello["type"] == "hello"
                assert hello["payload"]["captureBackend"] == "mock"

                await ws.send(json.dumps({"type": "trigger_scan", "ts": 1000, "payload": {"target": "augment_cards"}}))
                state_msg = json.loads(await ws.recv())
                assert state_msg["type"] == "state_full"
                state = state_msg["payload"]["state"]
                assert state["phase"] == "augment_pick"
                assert len(state["augments"]["offered"]) == 3

                await ws.send(
                    json.dumps(
                        {
                            "type": "manual_owned_override",
                            "ts": 1001,
                            "payload": {"championId": "TFT_Unit_Ahri", "delta": 3},
                        }
                    )
                )
                updated_msg = json.loads(await ws.recv())
                assert updated_msg["payload"]["state"]["ownedUnits"]["TFT_Unit_Ahri"]["stars"] == 2
        finally:
            await srv.stop()

    asyncio.run(run())


def _paste_shop_art_from_matcher(
    frame_arr: np.ndarray,
    g_rect: tuple[int, int, int, int],
    roi: dict[str, float],
    matcher_obj,
    index: int,
) -> tuple[str, int]:
    vec = matcher_obj.vectors[index].reshape(matcher_obj.core_size, matcher_obj.core_size, 3)
    scale = 75.0 / max(1e-4, float(np.max(np.abs(vec))))
    patch = np.clip(vec * scale + 128.0, 0, 255).astype(np.uint8)
    ax, ay, aw, ah = norm_to_pixel_rect(g_rect, roi)
    resized = np.asarray(Image.fromarray(patch).resize((aw, ah), Image.Resampling.BILINEAR), dtype=np.uint8)
    frame_arr[ay : ay + ah, ax : ax + aw] = resized
    tile = matcher_obj.tiles[index]
    return str(tile["key"]), int(tile.get("cost") or 1)


def test_ws_server_live_vision_scan_shop_and_items() -> None:
    if sys.platform != "win32":
        return

    async def run() -> None:
        srv = VisionSidecarServer(port=0, token="live123", mock_mode=False)
        srv.game_detected = True
        assert srv.enable_ocr_fallback is False
        assert srv.ocr.ready is False
        assert srv.item_matcher.get_template_count() >= 80
        assert srv.shop_art_matcher.get_template_count() >= 90
        assert len(srv.champion_catalog) >= 90

        # Build synthetic 1920x1080 RGB game frame with Set 19 11px dark gutters + bright shop borders + art tiles
        frame_img = Image.new("RGB", (1920, 1080), (10, 12, 16))
        draw = ImageDraw.Draw(frame_img)

        g_rect = compute_game_rect(1920, 1080)
        shop_rois = srv.roi_profile["shopSlots"]
        art_rois = srv.roi_profile["shopArtSlots"]
        cost_rois = srv.roi_profile["shopCostSlots"]
        for s_roi in shop_rois:
            rx, ry, rw, rh = norm_to_pixel_rect(g_rect, s_roi)
            draw.rectangle((rx, ry, rx + rw - 1, ry + rh - 1), fill=(48, 56, 72), outline=(145, 160, 185), width=2)

        frame_arr = np.array(frame_img, dtype=np.uint8, copy=True)
        unique_tiles: list[int] = []
        seen_keys: set[str] = set()
        for i, tile in enumerate(srv.shop_art_matcher.tiles):
            k = str(tile["key"])
            if k not in seen_keys:
                seen_keys.add(k)
                unique_tiles.append(i)
            if len(unique_tiles) >= 3:
                break

        c0_id, c0_cost = _paste_shop_art_from_matcher(frame_arr, g_rect, art_rois[0], srv.shop_art_matcher, unique_tiles[0])
        c1_id, c1_cost = _paste_shop_art_from_matcher(frame_arr, g_rect, art_rois[1], srv.shop_art_matcher, unique_tiles[1])
        # Paste synthetic crisp bitmap costs on shopCostSlots
        cx0, cy0, cw0, ch0 = norm_to_pixel_rect(g_rect, cost_rois[0])
        c0_img = np.asarray(Image.fromarray(render_synthetic_text(str(c0_cost), scale=2)).resize((cw0, ch0), Image.Resampling.NEAREST), dtype=np.uint8)
        frame_arr[cy0 : cy0 + ch0, cx0 : cx0 + cw0] = c0_img
        cx1, cy1, cw1, ch1 = norm_to_pixel_rect(g_rect, cost_rois[1])
        c1_img = np.asarray(Image.fromarray(render_synthetic_text(str(c1_cost), scale=2)).resize((cw1, ch1), Image.Resampling.NEAREST), dtype=np.uint8)
        frame_arr[cy1 : cy1 + ch1, cx1 : cx1 + cw1] = c1_img

        # Render valid Stage + Gold HUD bitmap digits (tier 2 HUD anchor, zero OCR)
        sx, sy, sw, sh = norm_to_pixel_rect(g_rect, srv.roi_profile["stageText"])
        frame_arr[sy : sy + sh, sx : sx + sw] = np.asarray(
            Image.fromarray(render_synthetic_text("2-1", scale=3)).resize((sw, sh), Image.Resampling.NEAREST),
            dtype=np.uint8,
        )
        gx, gy, gw, gh = norm_to_pixel_rect(g_rect, srv.roi_profile["playerGold"])
        frame_arr[gy : gy + gh, gx : gx + gw] = np.asarray(
            Image.fromarray(render_synthetic_text("14", scale=3)).resize((gw, gh), Image.Resampling.NEAREST),
            dtype=np.uint8,
        )

        # Paste reconstructed Infinity Edge icon inside 12%-inset interior with gold border frame on itemBench[0]
        ie_idx = next(i for i, it in enumerate(srv.item_matcher.items) if it["key"] == "TFT_Item_InfinityEdge")
        vec24 = srv.item_matcher.vectors[ie_idx].reshape(24, 24, 3)
        scale = 80.0 / max(1e-4, float(np.max(np.abs(vec24))))
        patch24 = np.clip(vec24 * scale + 128.0, 0, 255).astype(np.uint8)
        ix, iy, iw, ih = norm_to_pixel_rect(g_rect, srv.roi_profile["itemBench"][0])
        dx, dy = max(1, int(round(iw * 0.12))), max(1, int(round(ih * 0.12)))
        item_slot = np.full((ih, iw, 3), (220, 185, 45), dtype=np.uint8)
        resized_item = np.asarray(
            Image.fromarray(patch24).resize((iw - 2 * dx, ih - 2 * dy), Image.Resampling.BILINEAR),
            dtype=np.uint8,
        )
        item_slot[dy : ih - dy, dx : iw - dx] = resized_item
        frame_arr[iy : iy + ih, ix : ix + iw] = item_slot
        srv.capture.set_mock_frame(frame_arr)

        port = await srv.start()
        try:
            async with websockets.connect(f"ws://127.0.0.1:{port}?token=live123") as ws:
                hello = json.loads(await ws.recv())
                assert hello["type"] == "hello"
                assert hello["payload"]["captureBackend"] != "mock"
                assert srv.ocr.ready is False  # WinRT OCR stays off in normal match loop

                await ws.send(json.dumps({"type": "trigger_scan", "ts": 2000, "payload": {"target": "all"}}))
                msgs: list[dict] = []
                for _ in range(6):
                    m = json.loads(await ws.recv())
                    msgs.append(m)
                    if m["type"] == "state_patch":
                        break

                patch_msg = next(m for m in msgs if m["type"] == "state_patch")
                patch = patch_msg["payload"]["patch"]
                assert patch["inMatch"] is True
                assert patch["visionMeta"]["ocrEnabled"] is False
                assert patch["visionMeta"]["gutterGatePassed"] is True
                assert patch["shop"][0]["championId"] == c0_id
                assert patch["shop"][1]["championId"] == c1_id
                assert {"itemId": "TFT_Item_InfinityEdge", "count": 1} in patch["itemBench"]

                # Carousel stage detection + live board synthesis from ownedUnits
                srv.shop_tracker.manual_override(c0_id, 3)
                srv.shop_tracker.manual_override(c1_id, 3)
                srv.level = 5
                # Mark slots 0..1 as sold/empty on frame so open_shop_slots < 3 on carousel 2-4
                for empty_idx in (0, 1):
                    ex, ey, ew, eh = norm_to_pixel_rect(g_rect, shop_rois[empty_idx])
                    frame_arr[ey : ey + eh, ex : ex + ew] = (12, 14, 18)
                frame_arr[sy : sy + sh, sx : sx + sw] = np.asarray(
                    Image.fromarray(render_synthetic_text("2-4", scale=3)).resize((sw, sh), Image.Resampling.NEAREST),
                    dtype=np.uint8,
                )
                srv.capture.set_mock_frame(frame_arr)

                await ws.send(json.dumps({"type": "trigger_scan", "ts": 2001, "payload": {"target": "shop"}}))
                c_msg = json.loads(await ws.recv())
                c_patch = c_msg["payload"]["patch"]
                assert c_patch["stage"] == "2-4"
                assert c_patch["phase"] == "carousel"
                board_ids = {u["championId"] for u in c_patch["board"]}
                assert {c0_id, c1_id}.issubset(board_ids)

                # Carousel auto-exits when >= 3 recognized shop cards reopen
                for slot_pos, tile_pos in enumerate(unique_tiles[:3]):
                    sx_p, sy_p, sw_p, sh_p = norm_to_pixel_rect(g_rect, shop_rois[slot_pos])
                    frame_arr[sy_p : sy_p + sh_p, sx_p : sx_p + sw_p] = (48, 56, 72)
                    _paste_shop_art_from_matcher(frame_arr, g_rect, art_rois[slot_pos], srv.shop_art_matcher, tile_pos)
                srv.capture.set_mock_frame(frame_arr)
                await ws.send(json.dumps({"type": "trigger_scan", "ts": 2002, "payload": {"target": "shop"}}))
                exit_msg = json.loads(await ws.recv())
                assert exit_msg["payload"]["patch"]["phase"] == "planning"
        finally:
            await srv.stop()

    asyncio.run(run())


def _paste_roi(frame_arr: np.ndarray, g_rect: tuple[int, int, int, int], roi: dict[str, float], patch: np.ndarray) -> None:
    rx, ry, rw, rh = norm_to_pixel_rect(g_rect, roi)
    resized = np.asarray(
        Image.fromarray(patch).resize((rw, rh), Image.Resampling.NEAREST),
        dtype=np.uint8,
    )
    frame_arr[ry : ry + rh, rx : rx + rw] = resized


def test_match_anchor_lobby_loading_in_match_and_carousel_guards() -> None:
    if sys.platform != "win32":
        return

    async def run() -> None:
        srv = VisionSidecarServer(port=0, token="anchor123", mock_mode=False)
        srv.game_detected = False
        g_rect = (0, 0, 1920, 1080)
        blank = np.full((1080, 1920, 3), 10, dtype=np.uint8)
        srv.capture.set_mock_frame(blank)
        srv._is_tft_window_present = lambda: False  # ensure deterministic even if LoL is open on dev PC

        port = await srv.start()
        try:
            async with websockets.connect(f"ws://127.0.0.1:{port}?token=anchor123") as ws:
                await ws.recv()  # hello

                # 1) LOBBY: no game process/window -> Alt+S (all) and heartbeat MUST NOT enter inMatch
                await srv.broadcast_scan("all")
                await srv.broadcast_scan("heartbeat")
                assert srv.in_match is False
                assert srv.anchor_state == "lobby"

                # 2) LOADING: game_detected=True, blank loading screen -> stays in_match=False
                srv.game_detected = True
                await srv.broadcast_scan("heartbeat")
                await srv.broadcast_scan("heartbeat")
                assert srv.in_match is False
                assert srv.anchor_state == "loading"

                # 3) TIER 2 HUD ANCHOR: valid stage "1-2" + gold "10" requires 2 consecutive heartbeat ticks
                hud_frame = blank.copy()
                _paste_roi(hud_frame, g_rect, srv.roi_profile["stageText"], render_synthetic_text("1-2", scale=3))
                _paste_roi(hud_frame, g_rect, srv.roi_profile["playerGold"], render_synthetic_text("10", scale=3))
                srv.capture.set_mock_frame(hud_frame)

                await srv.broadcast_scan("heartbeat")
                assert srv.hud_anchor_streak == 1
                assert srv.in_match is False  # tick 1 alone must not trigger overlays

                await srv.broadcast_scan("heartbeat")
                assert srv.in_match is True
                assert srv.anchor_state == "in_match"
                assert srv.stage == "1-2"
                assert srv.phase == "planning"
                msg_in = json.loads(await ws.recv())
                assert msg_in["payload"]["patch"]["inMatch"] is True
                assert msg_in["payload"]["patch"]["phase"] == "planning"

                # 4) Strict Carousel 2-tick debounce on "2-4" even over BRIGHT 3D arena floor + 3 auto-exit locks
                carousel_frame = blank.copy()
                # Simulate bright 3D carousel floor under shop slots (open_shop_slots == 0)
                for sroi in srv.roi_profile["shopSlots"]:
                    sx_r, sy_r, sw_r, sh_r = norm_to_pixel_rect(g_rect, sroi)
                    carousel_frame[sy_r : sy_r + sh_r, sx_r : sx_r + sw_r] = (95, 110, 125)
                _paste_roi(carousel_frame, g_rect, srv.roi_profile["stageText"], render_synthetic_text("2-4", scale=3))
                _paste_roi(carousel_frame, g_rect, srv.roi_profile["playerGold"], render_synthetic_text("20", scale=3))
                srv.capture.set_mock_frame(carousel_frame)

                # Tick 1 of 2-4: debounced, stays planning
                await srv.broadcast_scan("heartbeat")
                msg_c1 = json.loads(await ws.recv())
                assert msg_c1["payload"]["patch"]["phase"] == "planning"

                # Tick 2 of 2-4 over bright arena floor: enters carousel (no longer blocked by bright pixels!)
                await srv.broadcast_scan("heartbeat")
                msg_c2 = json.loads(await ws.recv())
                assert msg_c2["payload"]["patch"]["stage"] == "2-4"
                assert msg_c2["payload"]["patch"]["phase"] == "carousel"

                # Timeout safety lock (46s elapsed -> exits carousel back to planning)
                srv.carousel_entered_at -= 46.0
                await srv.broadcast_scan("heartbeat")
                msg_to = json.loads(await ws.recv())
                assert msg_to["payload"]["patch"]["phase"] == "planning"

                # 4b) Augment ROI geometry + Multi-alias 2-scale ONNX fallback + noise floor rejection
                aug_card0 = srv.roi_profile["augmentCards"][0]
                assert aug_card0["icon"]["h"] == 0.151
                assert aug_card0["icon"]["w"] == 0.0849
                assert aug_card0["icon"]["y"] == 0.3005
                assert aug_card0["title"]["y"] == 0.458

                from onnx_augment import OnnxAugmentDecision

                def classify_two_scale(rgb: np.ndarray) -> OnnxAugmentDecision:
                    # Full ROI (~163x163) returns shimmer-degraded 0.45; inner 0.72x crop (~117x117) returns 0.70
                    if rgb.shape[0] < 140:
                        return OnnxAugmentDecision(
                            augment_id="TFT9_Augment_OldId",
                            canonical="DA_Ascension",
                            confidence=0.70,
                            source="ocr",
                            needs_ocr=True,
                            candidates=["TFT9_Augment_Ascension", "DA_Ascension"],
                        )
                    return OnnxAugmentDecision(
                        augment_id="TFT_Augment_BoosterPackPlusPlus",
                        canonical="TFT_Augment_BoosterPackPlusPlus",
                        confidence=0.45,
                        source="ocr",
                        needs_ocr=True,
                        candidates=["TFT_Augment_BoosterPackPlusPlus"],
                    )

                srv.aug_cls.classify_icon = classify_two_scale
                srv.meta_augment_ids.add("DA_Ascension")
                srv.ocr.ready = False  # OCR misses/disabled
                offered_fb = srv.scan_augment_cards_smart(allow_retry=False)
                assert len(offered_fb) == 3
                assert offered_fb[0]["augmentId"] == "DA_Ascension"
                assert offered_fb[0]["confidence"] == 0.70

                # Background board noise (~0.04 conf) must NOT produce false augment cards
                srv.aug_cls.classify_icon = lambda _rgb: OnnxAugmentDecision(
                    augment_id="TFT_Augment_BoosterPackPlusPlus",
                    canonical="TFT_Augment_BoosterPackPlusPlus",
                    confidence=0.04,
                    source="ocr",
                    needs_ocr=True,
                    candidates=["TFT_Augment_BoosterPackPlusPlus"],
                )
                assert srv.scan_augment_cards_smart(allow_retry=False) == []
                srv.ocr.ready = True

                # 5) Alt+Tab Foreground Auto-Hide keeps in_match=True & emits gameForeground=False
                srv._is_game_or_overlay_foreground = lambda: False
                await srv.broadcast_scan("heartbeat")
                msg_alt = json.loads(await ws.recv())
                assert msg_alt["payload"]["patch"]["inMatch"] is True
                assert msg_alt["payload"]["patch"]["visionMeta"]["gameForeground"] is False
                assert srv.in_match is True

                # Restores focus cleanly when gameFocused returns
                srv._is_game_or_overlay_foreground = lambda: True
                await srv.broadcast_scan("heartbeat")
                msg_fg = json.loads(await ws.recv())
                assert msg_fg["payload"]["patch"]["visionMeta"]["gameForeground"] is True

                # 6) Symmetric Match-End when returning to Home/Lobby while TFTClient process stays open
                srv.capture.set_mock_frame(blank)
                for tick in range(9):
                    await srv.broadcast_scan("heartbeat")
                    _ = json.loads(await ws.recv())
                    assert srv.in_match is True
                srv.hud_missing_since -= 13.0
                await srv.broadcast_scan("heartbeat")
                msg_end = json.loads(await ws.recv())
                assert msg_end["payload"]["patch"]["inMatch"] is False
                assert msg_end["payload"]["patch"]["phase"] == "ended"
                assert msg_end["payload"]["patch"]["visionMeta"]["anchorState"] == "ended"
                assert msg_end["payload"]["patch"]["visionMeta"]["lastTrigger"] == "hud_lost_return_to_lobby"

                # 7) Match also ends immediately when game closes from an active match
                srv.capture.set_mock_frame(hud_frame)
                await srv.broadcast_scan("heartbeat")
                await srv.broadcast_scan("heartbeat")
                _ = json.loads(await ws.recv())
                assert srv.in_match is True
                srv.game_detected = False
                await srv.broadcast_scan("heartbeat")
                msg_close = json.loads(await ws.recv())
                assert msg_close["payload"]["patch"]["inMatch"] is False
                assert msg_close["payload"]["patch"]["phase"] == "ended"
        finally:
            await srv.stop()

    asyncio.run(run())
