from __future__ import annotations

import ctypes
import sys
import threading
import time
from typing import Callable

from capture import compute_game_rect, norm_to_pixel_rect

RIDEV_INPUTSINK = 0x00000100
WM_INPUT = 0x00FF
RIM_TYPEMOUSE = 0
RIM_TYPEKEYBOARD = 1
RID_INPUT = 0x10000003
RI_MOUSE_LEFT_BUTTON_DOWN = 0x0001
RI_KEY_BREAK = 0x0001
VK_D = 0x44
VK_F = 0x46
HWND_MESSAGE = -3


class RawInputListener:
    """
    Passive Win32 Raw Input listener using WM_INPUT + RIDEV_INPUTSINK.
    Never blocks or filters OS input queues, preserving 1000Hz mouse feel.
    """

    def __init__(
        self,
        on_trigger: Callable[[str, int | None], None],
        shop_slots_norm: list[dict[str, float]],
        screen_size_fn: Callable[[], tuple[int, int]],
        post_click_delay_ms: int = 100,
    ) -> None:
        self._on_trigger = on_trigger
        self._shop_slots_norm = shop_slots_norm
        self._screen_size_fn = screen_size_fn
        self._post_click_delay_ms = max(50, min(300, int(post_click_delay_ms)))
        self._running = False
        self._thread: threading.Thread | None = None
        self._hwnd: int | None = None
        self._debounce_timer: threading.Timer | None = None
        self._lock = threading.Lock()

    def set_post_click_delay(self, delay_ms: int) -> None:
        self._post_click_delay_ms = max(50, min(300, int(delay_ms)))

    def find_shop_slot_at(self, cursor_x: int, cursor_y: int) -> int | None:
        sw, sh = self._screen_size_fn()
        game_rect = compute_game_rect(sw, sh)
        for idx, roi in enumerate(self._shop_slots_norm):
            rx, ry, rw, rh = norm_to_pixel_rect(game_rect, roi)
            if rx <= cursor_x <= rx + rw and ry <= cursor_y <= ry + rh:
                return idx
        return None

    def _schedule_trigger(self, trigger: str, slot_idx: int | None = None) -> None:
        with self._lock:
            if self._debounce_timer is not None:
                self._debounce_timer.cancel()
            delay_sec = self._post_click_delay_ms / 1000.0
            timer = threading.Timer(delay_sec, self._on_trigger, args=(trigger, slot_idx))
            timer.daemon = True
            self._debounce_timer = timer
            timer.start()

    def simulate_key(self, vk_code: int) -> str | None:
        if vk_code == VK_D:
            self._schedule_trigger("key_d", None)
            return "key_d"
        if vk_code == VK_F:
            self._schedule_trigger("key_f", None)
            return "key_f"
        return None

    def simulate_left_click(self, cursor_x: int, cursor_y: int) -> int | None:
        slot = self.find_shop_slot_at(cursor_x, cursor_y)
        if slot is not None:
            self._schedule_trigger("shop_click", slot)
        return slot

    def start(self) -> bool:
        if self._running or sys.platform != "win32":
            return False
        self._running = True
        self._thread = threading.Thread(target=self._run_message_loop, name="tftcoat-rawinput", daemon=True)
        self._thread.start()
        return True

    def stop(self) -> None:
        self._running = False
        with self._lock:
            if self._debounce_timer is not None:
                self._debounce_timer.cancel()
                self._debounce_timer = None
        if sys.platform == "win32" and self._hwnd:
            try:
                ctypes.windll.user32.PostMessageW(self._hwnd, 0x0012, 0, 0)  # WM_QUIT
            except Exception:
                pass
        if self._thread is not None:
            self._thread.join(timeout=1.5)
            self._thread = None

    def _run_message_loop(self) -> None:
        if sys.platform != "win32":
            return
        try:
            import win32api  # type: ignore
            import win32con  # type: ignore
            import win32gui  # type: ignore
        except Exception:
            return

        class RAWINPUTDEVICE(ctypes.Structure):
            _fields_ = [
                ("usUsagePage", ctypes.c_ushort),
                ("usUsage", ctypes.c_ushort),
                ("dwFlags", ctypes.c_ulong),
                ("hwndTarget", ctypes.c_void_p),
            ]

        class RAWINPUTHEADER(ctypes.Structure):
            _fields_ = [
                ("dwType", ctypes.c_ulong),
                ("dwSize", ctypes.c_ulong),
                ("hDevice", ctypes.c_void_p),
                ("wParam", ctypes.c_size_t),
            ]

        class RAWMOUSE(ctypes.Structure):
            _fields_ = [
                ("usFlags", ctypes.c_ushort),
                ("usButtonFlags", ctypes.c_ushort),
                ("usButtonData", ctypes.c_ushort),
                ("ulPadding", ctypes.c_ushort),
                ("ulRawButtons", ctypes.c_ulong),
                ("lLastX", ctypes.c_long),
                ("lLastY", ctypes.c_long),
                ("ulExtraInformation", ctypes.c_ulong),
            ]

        class RAWKEYBOARD(ctypes.Structure):
            _fields_ = [
                ("MakeCode", ctypes.c_ushort),
                ("Flags", ctypes.c_ushort),
                ("Reserved", ctypes.c_ushort),
                ("VKey", ctypes.c_ushort),
                ("Message", ctypes.c_uint),
                ("ExtraInformation", ctypes.c_ulong),
            ]

        def wnd_proc(hwnd: int, msg: int, wparam: int, lparam: int) -> int:
            if msg == WM_INPUT:
                size = ctypes.c_uint(0)
                ctypes.windll.user32.GetRawInputData(
                    lparam, RID_INPUT, None, ctypes.byref(size), ctypes.sizeof(RAWINPUTHEADER)
                )
                if size.value > 0:
                    buf = ctypes.create_string_buffer(size.value)
                    read_len = ctypes.windll.user32.GetRawInputData(
                        lparam, RID_INPUT, buf, ctypes.byref(size), ctypes.sizeof(RAWINPUTHEADER)
                    )
                    if read_len == size.value:
                        hdr = RAWINPUTHEADER.from_buffer_copy(buf[: ctypes.sizeof(RAWINPUTHEADER)])
                        offset = ctypes.sizeof(RAWINPUTHEADER)
                        if hdr.dwType == RIM_TYPEKEYBOARD and len(buf) >= offset + ctypes.sizeof(RAWKEYBOARD):
                            kb = RAWKEYBOARD.from_buffer_copy(buf[offset : offset + ctypes.sizeof(RAWKEYBOARD)])
                            if not (kb.Flags & RI_KEY_BREAK):
                                self.simulate_key(kb.VKey)
                        elif hdr.dwType == RIM_TYPEMOUSE and len(buf) >= offset + ctypes.sizeof(RAWMOUSE):
                            ms = RAWMOUSE.from_buffer_copy(buf[offset : offset + ctypes.sizeof(RAWMOUSE)])
                            if ms.usButtonFlags & RI_MOUSE_LEFT_BUTTON_DOWN:
                                cx, cy = win32api.GetCursorPos()
                                self.simulate_left_click(int(cx), int(cy))
                return 0
            return win32gui.DefWindowProc(hwnd, msg, wparam, lparam)

        wc = win32gui.WNDCLASS()
        wc.lpfnWndProc = wnd_proc
        wc.lpszClassName = f"TFTCoatRawSink_{int(time.time() * 1000)}"
        try:
            atom = win32gui.RegisterClass(wc)
            hwnd = win32gui.CreateWindow(atom, "", 0, 0, 0, 0, 0, HWND_MESSAGE, 0, 0, None)
            self._hwnd = hwnd
            devices = (RAWINPUTDEVICE * 2)(
                RAWINPUTDEVICE(1, 6, RIDEV_INPUTSINK, hwnd),  # Keyboard
                RAWINPUTDEVICE(1, 2, RIDEV_INPUTSINK, hwnd),  # Mouse
            )
            ctypes.windll.user32.RegisterRawInputDevices(devices, 2, ctypes.sizeof(RAWINPUTDEVICE))
            while self._running:
                win32gui.PumpWaitingMessages()
                time.sleep(0.01)
            win32gui.DestroyWindow(hwnd)
        except Exception:
            pass
        finally:
            self._hwnd = None
