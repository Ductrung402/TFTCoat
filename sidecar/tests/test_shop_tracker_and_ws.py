from __future__ import annotations

import asyncio
import json

import pytest
import websockets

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
