from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

_SRC_DIR = str(Path(__file__).resolve().parent)
if _SRC_DIR not in sys.path:
    sys.path.insert(0, _SRC_DIR)

from ws_server import VisionSidecarServer, build_mock_live_state


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="TFTCoat Python DXGI + CPU ONNX Vision Sidecar")
    parser.add_argument("--port", type=int, default=0, help="Localhost WebSocket port (0 for ephemeral)")
    parser.add_argument("--token", type=str, default="dev-token", help="WebSocket handshake token")
    parser.add_argument("--models-dir", type=str, default="./models", help="Directory containing .onnx models")
    parser.add_argument("--catalog-path", type=str, default="", help="Path to static-catalog.json")
    parser.add_argument("--meta-snapshot-path", type=str, default="", help="Path to meta-snapshot.json")
    parser.add_argument("--templates-dir", type=str, default="", help="Directory containing item/shop/digit templates")
    parser.add_argument("--config", type=str, default="", help="Path to config.json")
    parser.add_argument("--client-lang", type=str, default="vi", help="Client UI language ('vi' or 'en')")
    parser.add_argument("--enable-ocr-fallback", action="store_true", help="Enable WinRT OCR fallback in match loop")
    parser.add_argument("--parent-pid", type=int, default=0, help="Electron Main PID for zombie watchdog")
    parser.add_argument("--mock", action="store_true", help="Run in offline deterministic mock mode")
    parser.add_argument("--print-mock-json", action="store_true", help="Print sample LiveMatchState JSON and exit")
    return parser.parse_args(argv)


async def _run_server(args: argparse.Namespace) -> None:
    server = VisionSidecarServer(
        port=args.port,
        token=args.token,
        models_dir=args.models_dir,
        catalog_path=args.catalog_path,
        meta_snapshot_path=args.meta_snapshot_path,
        templates_dir=args.templates_dir,
        parent_pid=args.parent_pid,
        mock_mode=bool(args.mock),
        client_language=args.client_lang,
        enable_ocr_fallback=bool(args.enable_ocr_fallback),
    )
    port = await server.start()
    print(f"SIDECAR_LISTENING port={port} priority={server.priority_class} backend={server.capture.backend_name}", flush=True)
    assert server._stop_event is not None
    wd = asyncio.create_task(server._watchdog_loop())
    hb = asyncio.create_task(server._heartbeat_loop())
    await server._stop_event.wait()
    wd.cancel()
    hb.cancel()
    await server.stop()


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if args.print_mock_json:
        state = build_mock_live_state({}, trigger="mock")
        print(json.dumps(state, ensure_ascii=False))
        return 0

    src_dir = str(Path(__file__).resolve().parent)
    if src_dir not in sys.path:
        sys.path.insert(0, src_dir)

    try:
        asyncio.run(_run_server(args))
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
