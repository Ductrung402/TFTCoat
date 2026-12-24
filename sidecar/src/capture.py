from __future__ import annotations

import time
from typing import Any

import numpy as np


def compute_game_rect(screen_w: int, screen_h: int) -> tuple[int, int, int, int]:
    """Compute centered 16:9 play area inside ultrawide (21:9) or 16:10 displays."""
    if screen_w <= 0 or screen_h <= 0:
        return (0, 0, 1920, 1080)
    target_ratio = 16.0 / 9.0
    cur_ratio = screen_w / screen_h
    if abs(cur_ratio - target_ratio) < 0.01:
        return (0, 0, screen_w, screen_h)
    if cur_ratio > target_ratio:
        game_w = round(screen_h * target_ratio)
        left = round((screen_w - game_w) / 2.0)
        return (left, 0, game_w, screen_h)
    game_h = round(screen_w / target_ratio)
    top = round((screen_h - game_h) / 2.0)
    return (0, top, screen_w, game_h)


def norm_to_pixel_rect(
    game_rect: tuple[int, int, int, int], roi: dict[str, float]
) -> tuple[int, int, int, int]:
    gx, gy, gw, gh = game_rect
    x = gx + max(0, round(float(roi.get("x", 0.0)) * gw))
    y = gy + max(0, round(float(roi.get("y", 0.0)) * gh))
    w = max(4, round(float(roi.get("w", 0.05)) * gw))
    h = max(4, round(float(roi.get("h", 0.05)) * gh))
    return (x, y, w, h)


class DxgiRoiCapture:
    """
    Event-driven single-frame ROI screen capture supporting DXGI (dxcam) with
    automatic mss fallback when DXGI returns None on static frames, plus mock frames.
    """

    def __init__(self, preferred_backend: str = "dxcam", mock_mode: bool = False) -> None:
        self.preferred_backend = preferred_backend
        self.mock_mode = mock_mode
        self.backend_name: str = "mock" if mock_mode else "mss"
        self._dxcam_cam: Any = None
        self._mss_sct: Any = None
        self._mock_frame: np.ndarray | None = None
        self._cached_frame: np.ndarray | None = None
        self._cached_frame_at: float = 0.0
        self.last_capture_ms: float = 0.0
        self.avg_capture_ms: float = 0.0
        self._samples = 0
        self._init_backend()

    def _init_backend(self) -> None:
        if self.mock_mode:
            self.backend_name = "mock"
            return

        # Always keep mss ready as fallback when dxcam returns None on static frames
        try:
            import mss  # type: ignore

            mss_factory = getattr(mss, "MSS", None) or mss.mss
            self._mss_sct = mss_factory()
        except Exception:
            self._mss_sct = None

        if self.preferred_backend == "dxcam":
            try:
                import dxcam  # type: ignore

                cam = dxcam.create(output_color="RGB")
                if cam is not None:
                    self._dxcam_cam = cam
                    self.backend_name = "dxcam"
                    return
            except Exception:
                pass

        if self._mss_sct is not None:
            self.backend_name = "wgc" if self.preferred_backend == "wgc" else "mss"
        else:
            self.backend_name = "mock"

    def set_mock_frame(self, rgb_frame: np.ndarray) -> None:
        self._mock_frame = rgb_frame
        self._cached_frame = rgb_frame
        self._cached_frame_at = time.monotonic()

    def get_screen_size(self) -> tuple[int, int]:
        if self._mock_frame is not None:
            h, w = self._mock_frame.shape[:2]
            return (w, h)
        if self._cached_frame is not None and self._cached_frame.ndim >= 2:
            h, w = self._cached_frame.shape[:2]
            if w > 0 and h > 0:
                return (w, h)
        if self._mss_sct is not None and len(self._mss_sct.monitors) > 1:
            mon = self._mss_sct.monitors[1]
            return (int(mon["width"]), int(mon["height"]))
        if self._dxcam_cam is not None:
            w = getattr(self._dxcam_cam, "width", 1920)
            h = getattr(self._dxcam_cam, "height", 1080)
            return (int(w), int(h))
        return (1920, 1080)

    def refresh_frame(self) -> np.ndarray | None:
        """Grab ONE full-screen RGB frame per scan cycle so all 25+ ROI slices succeed consistently."""
        t0 = time.perf_counter()
        if self._mock_frame is not None:
            self._cached_frame = self._mock_frame
            self._cached_frame_at = time.monotonic()
            return self._cached_frame

        frame: np.ndarray | None = None
        if self._dxcam_cam is not None:
            try:
                grabbed = self._dxcam_cam.grab()
                if grabbed is not None:
                    frame = np.asarray(grabbed, dtype=np.uint8)
            except Exception:
                frame = None

        # On Windows DXGI, dxcam.grab() returns None when desktop pixels haven't changed.
        # Reuse recent cached frame (<0.35s) or fall back to mss primary monitor grab.
        now = time.monotonic()
        if frame is None and self._cached_frame is not None and (now - self._cached_frame_at) < 0.35:
            frame = self._cached_frame

        if frame is None and self._mss_sct is not None:
            try:
                mon = self._mss_sct.monitors[1] if len(self._mss_sct.monitors) > 1 else self._mss_sct.monitors[0]
                shot = self._mss_sct.grab(mon)
                bgra = np.asarray(shot, dtype=np.uint8)
                frame = bgra[:, :, 2::-1].copy()
            except Exception:
                frame = None

        if frame is not None:
            self._cached_frame = frame
            self._cached_frame_at = now
            elapsed = (time.perf_counter() - t0) * 1000.0
            self.last_capture_ms = round(elapsed, 2)
            self._samples += 1
            self.avg_capture_ms = round(
                ((self.avg_capture_ms * (self._samples - 1)) + elapsed) / self._samples, 2
            )
        return frame

    def grab_roi_rgb(self, roi_norm: dict[str, float]) -> np.ndarray | None:
        t0 = time.perf_counter()
        src_frame = self._mock_frame
        if src_frame is None:
            if self._cached_frame is not None and (time.monotonic() - self._cached_frame_at) < 1.8:
                src_frame = self._cached_frame
            else:
                src_frame = self.refresh_frame()

        sw, sh = self.get_screen_size()
        game_rect = compute_game_rect(sw, sh)
        x, y, w, h = norm_to_pixel_rect(game_rect, roi_norm)

        img: np.ndarray | None = None
        if src_frame is not None and src_frame.size > 0:
            fh, fw = src_frame.shape[:2]
            x1 = min(fw, max(0, x))
            y1 = min(fh, max(0, y))
            x2 = min(fw, max(x1 + 1, x + w))
            y2 = min(fh, max(y1 + 1, y + h))
            img = src_frame[y1:y2, x1:x2].copy()

        elapsed = (time.perf_counter() - t0) * 1000.0
        self.last_capture_ms = round(elapsed, 2)
        self._samples += 1
        self.avg_capture_ms = round(
            ((self.avg_capture_ms * (self._samples - 1)) + elapsed) / self._samples, 2
        )
        return img

    def close(self) -> None:
        self._cached_frame = None
        if self._dxcam_cam is not None:
            try:
                release = getattr(self._dxcam_cam, "release", None)
                if callable(release):
                    release()
            except Exception:
                pass
            self._dxcam_cam = None
        if self._mss_sct is not None:
            try:
                self._mss_sct.close()
            except Exception:
                pass
            self._mss_sct = None
