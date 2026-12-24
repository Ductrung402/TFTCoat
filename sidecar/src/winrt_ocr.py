from __future__ import annotations

import base64
import subprocess
import sys
import threading
import time
import unicodedata
from dataclasses import dataclass

import numpy as np

_PERSISTENT_PS_SCRIPT = r"""
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataWriter, Windows.Storage.Streams, ContentType = WindowsRuntime]

$asTaskOp = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq "IAsyncOperation``1"
})[0]

function AwaitOp($op, [Type]$type) {
  $t = $asTaskOp.MakeGenericMethod($type).Invoke($null, @($op))
  $t.Wait(-1) | Out-Null
  $t.Result
}

$avail = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag })
$engine = $null
foreach ($tag in @("vi", "vi-VN", "en-US")) {
  try {
    $l = [Windows.Globalization.Language]::new($tag)
    if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($l)) {
      $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($l)
      if ($null -ne $engine) { break }
    }
  } catch {}
}
if ($null -eq $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if ($null -eq $engine) {
  [Console]::Out.WriteLine("ERR no-ocr-engine LANGS:" + ($avail -join ","))
  exit 1
}
[Console]::Out.WriteLine("READY " + ($avail -join ","))

while ($true) {
  $b64 = [Console]::In.ReadLine()
  if ($null -eq $b64) { break }
  $b64 = $b64.Trim()
  if (-not $b64) { continue }
  $mem = $null
  $bmp = $null
  try {
    $bytes = [System.Convert]::FromBase64String($b64)
    $mem = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
    $writer = [Windows.Storage.Streams.DataWriter]::new($mem)
    $writer.WriteBytes($bytes)
    $storeOp = $writer.StoreAsync()
    while ($storeOp.Status -eq [Windows.Foundation.AsyncStatus]::Started) { Start-Sleep -Milliseconds 1 }
    $writer.DetachStream() | Out-Null
    $mem.Seek(0)
    $decoder = AwaitOp ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($mem)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bmp = AwaitOp ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = AwaitOp ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    [Console]::Out.WriteLine("OK " + ($res.Text -replace "\s+", " "))
  } catch {
    [Console]::Out.WriteLine("ERR " + ($_.Exception.Message -replace "\s+", " "))
  } finally {
    if ($null -ne $bmp) { try { $bmp.Dispose() } catch {} }
    if ($null -ne $mem) { try { $mem.Dispose() } catch {} }
  }
}
"""


def normalize_text(raw: str) -> str:
    nfd = unicodedata.normalize("NFD", raw.lower())
    no_marks = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    no_marks = no_marks.replace("đ", "d")
    cleaned = "".join(ch if ch.isalnum() or ch.isspace() else " " for ch in no_marks)
    return " ".join(cleaned.split())


def levenshtein_distance(a: str, b: str) -> int:
    m, n = len(a), len(b)
    if m == 0:
        return n
    if n == 0:
        return m
    prev = list(range(n + 1))
    for i in range(1, m + 1):
        curr = [i] + [0] * n
        for j in range(1, n + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            curr[j] = min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
        prev = curr
    return prev[n]


@dataclass
class FuzzyMatch:
    item_id: str
    score: float


def fuzzy_match_text(
    ocr_text: str,
    catalog_entries: list[tuple[str, list[str]]],
    min_score: float = 0.65,
    preferred_ids: list[str] | None = None,
) -> FuzzyMatch | None:
    query = normalize_text(ocr_text)
    if not query:
        return None
    pref_set = set(preferred_ids or [])

    best_id: str | None = None
    best_score = 0.0
    for item_id, names in catalog_entries:
        for cand in names:
            norm = normalize_text(cand)
            if not norm:
                continue
            if norm == query:
                score = 1.0
            else:
                dist = levenshtein_distance(query, norm)
                score = 1.0 - dist / max(len(norm), len(query))
                if len(norm) >= 4 and (norm in query or query in norm):
                    score = max(score, 0.85)
            if item_id in pref_set:
                score = min(1.0, score + 0.08)
            if score > best_score:
                best_score = score
                best_id = item_id
    if best_id is not None and best_score >= min_score:
        return FuzzyMatch(item_id=best_id, score=round(best_score, 3))
    return None


def _encode_gray_png_bytes(rgb: np.ndarray) -> bytes:
    """Enhance title contrast in RAM and encode PNG bytes (never touching disk)."""
    import cv2  # type: ignore

    if rgb.ndim == 3:
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    else:
        gray = rgb
    # Upscale 2x + 8px border so Windows.Media.Ocr cleanly reads small TFT stage, level & shop names.
    h, w = gray.shape[:2]
    if w > 0 and h > 0:
        if w < 400:
            gray = cv2.resize(gray, (w * 2, h * 2), interpolation=cv2.INTER_CUBIC)
        gray = cv2.copyMakeBorder(gray, 8, 8, 8, 8, cv2.BORDER_CONSTANT, value=0)
    ok, enc = cv2.imencode(".png", gray)
    return enc.tobytes() if ok else b""


class PersistentWinrtOcrWorker:
    """
    Single hidden background PowerShell process calling Windows.Media.Ocr via base64 RAM stream.
    Never writes temporary PNG files to disk and never spawns per-round processes.
    """

    def __init__(self) -> None:
        self._proc: subprocess.Popen[str] | None = None
        self.ready = False
        self.available_languages: list[str] = []
        self._lock = threading.Lock()
        self._last_restart_at: float = 0.0

    def start(self, timeout_sec: float = 6.0) -> bool:
        if self.ready and self._proc is not None:
            return True
        if sys.platform != "win32":
            return False

        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        try:
            self._proc = subprocess.Popen(
                [
                    "powershell.exe",
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    _PERSISTENT_PS_SCRIPT,
                ],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                encoding="utf-8",
                creationflags=creationflags,
            )
            assert self._proc.stdout is not None
            # Wait for READY line
            line = self._proc.stdout.readline().strip()
            if line.startswith("READY"):
                langs_raw = line[5:].strip()
                self.available_languages = [x for x in langs_raw.split(",") if x]
                self.ready = True
                return True
            if "LANGS:" in line:
                langs_raw = line.split("LANGS:", 1)[1].strip()
                self.available_languages = [x for x in langs_raw.split(",") if x]
            self.stop()
            return False
        except Exception:
            self.stop()
            return False

    def recognize_rgb(self, rgb: np.ndarray) -> str:
        if not self.ready:
            return ""
        if self._proc is None or self._proc.poll() is not None:
            now = time.monotonic()
            if now - self._last_restart_at >= 3.0:
                self._last_restart_at = now
                self.stop()
                self.start()
            if not self.ready or self._proc is None:
                return ""
        if self._proc.stdin is None or self._proc.stdout is None:
            return ""
        png_bytes = _encode_gray_png_bytes(rgb)
        if not png_bytes:
            return ""
        b64 = base64.b64encode(png_bytes).decode("ascii")
        with self._lock:
            try:
                self._proc.stdin.write(b64 + "\n")
                self._proc.stdin.flush()
                line = self._proc.stdout.readline().strip()
                if line.startswith("OK "):
                    return line[3:].strip()
                if not line and self._proc.poll() is not None:
                    self._proc = None
                return ""
            except Exception:
                if self._proc is not None and self._proc.poll() is not None:
                    self._proc = None
                return ""

    def stop(self) -> None:
        self.ready = False
        if self._proc is not None:
            try:
                self._proc.kill()
            except Exception:
                pass
            self._proc = None
