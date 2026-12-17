# TFTCoat — Engineering & Orchestration Rules (`agent.md`)

## 1. Mục tiêu & Nguồn chân lý
- **Tên ứng dụng**: `TFTCoat` — Bản Độc lập (**No-Overwolf, Event-Driven DXGI + CPU ONNX**).
- **Nguồn chân lý duy nhất**: [APP_SPEC_NO_OVERWOLF.md](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/APP_SPEC_NO_OVERWOLF.md).
- **Ranh giới dữ liệu**:
  - Tuyệt đối KHÔNG gọi API độc quyền của bên thứ ba (CoachingTFT).
  - Meta chỉ dùng `CommunityDragonStaticProvider` + `RemoteJsonMetaProvider` (+ `meta-seed.json` offline) + CLI `scripts/sync-riot-meta.ts` tùy chọn.
  - KHÔNG cài `@overwolf/ow-electron` hay bất kỳ SDK Overwolf nào.

## 2. Cấu trúc thư mục
```text
TFTCoat/
├── sidecar/                # (M2) Python 3.11+ DXGI ROI + Win32 WM_INPUT + CPU ONNX Sidecar
│   ├── src/                # priority.py, capture.py, raw_input.py, onnx_augment.py, digit_glyph.py, item_template.py, winrt_ocr.py, shop_tracker.py, ws_server.py
│   ├── tests/              # pytest test suites (synthetic fixtures + --mock checks)
│   ├── requirements.txt
│   └── pyproject.toml
├── src/
│   ├── core-domain/        # (M1) Pure TS: 8 Zod schemas + ROI schema, StaticCatalog, TeamPlanner codec, IMetaProvider (CDragon + Remote JSON + Seed), ItemTemplateBuilder, ConfigStore, i18n
│   ├── game-bridge/        # (M3) SidecarProcessManager, SidecarWsClient, ProcessMonitor, GameConfigManager (Auto-Borderless .bak), StageMemory, GamePhaseMachine, ReplaySimulatorProvider
│   ├── strategy-engine/    # (M4) Pure TS: Craft, Shop, Armory/Carousel, TeamBalance, EarlyGuide, Flex (75/25, margin=8), Streak, SetMechanics, StageTabs
│   ├── overlay-runtime/    # (M5) Electron transparent click-through OverlayWindowManager, GameAreaScaler, HudLayout, SecondScreenManager, GlobalHotkeyManager, OverlayStyleManager, CaptureGuard, IdleRelease, CompEchoGuard
│   ├── overlays/           # (M6 & M7) 6 Core Overlays + 6 Tactical Overlays (NO backdrop-filter: blur)
│   ├── match-analytics/    # (M7) Pure TS MatchReportEngine (S-D 5 trục), TimelineRecorder, MatchHistoryStore, RiotMatchSyncProvider, Mp4VideoRecorder (opt-in), tft-rec:// (HTTP 206), HealthLog
│   ├── main/               # (M8) Electron Main orchestration & Typed IPC
│   ├── preload/            # Typed IPC Bridge (`window.tftcoatApi`)
│   ├── renderer/           # (M8) Main Desktop SPA (React 19 + Tailwind CSS v4 + Zustand)
│   └── shared/
│       ├── ipc/            # Typed IPC Contract + Zod validation (`contract.ts`, `window-api.ts`)
│       └── ws/             # Sidecar <-> Main WebSocket JSON protocol (`sidecar-protocol.ts`)
├── resources/data/         # Offline bundled seed JSONs (`meta-seed.json`, `combat-stats.json`, `set-mechanics-seed.json`)
├── scripts/                # CLI tools (`sync-riot-meta.ts`, `build-item-templates.ts`, `ocr-windows.ps1`)
├── tests/                  # Vitest suites cho từng module & E2E
├── agent.md
├── IPC_CONTRACT.md
└── PROGRESS.md
```

## 3. Quy tắc kỷ luật kỹ thuật bắt buộc
1. **Bảo vệ cảm giác chuột (Zero Input Lag)**:
   - Python Sidecar chạy ở `BELOW_NORMAL_PRIORITY_CLASS` (`0x00004000`).
   - ONNX dùng duy nhất `CPUExecutionProvider` (`intra_op_num_threads=2`, `inter_op_num_threads=1`); TẮT hoàn toàn DirectML GPU trong trận.
   - Event-driven ROI capture qua `dxcam` (DXGI) + WGC/MSS fallback kích hoạt bởi Win32 `WM_INPUT` (`RIDEV_INPUTSINK`) + Heartbeat `2 Hz` vùng nhỏ.
   - **CẤM TUYỆT ĐỐI**: `WH_MOUSE_LL`, `WH_KEYBOARD_LL`, `desktopCapturer` 15 FPS liên tục, DirectML GPU trong trận, `backdrop-filter: blur()` trên mọi cửa sổ overlay.
2. **ONNX Contract (`modelsDir`)**:
   - Đọc `tft_augment_cls.meta.json`, `tft_augment_cls.onnx`, `classes_augment_visual.txt`, `augment_visual_aliases.json`.
   - Input `input`: `[1, 3, 224, 224]` RGB `NCHW` `[0.0, 1.0]` (KHÔNG trừ mean/std).
   - Output `probs` (Softmax): nhận nếu `conf >= 0.78` và `len(candidates) == 1`; ngược lại fallback sang `WinrtOcrWorker` trên dải tiêu đề thẻ lõi.
3. **Pure TypeScript Isolation**:
   - `src/core-domain`, `src/strategy-engine` và `src/match-analytics/match-report-engine.ts` TUYỆT ĐỐI KHÔNG import `electron`, `react`, hay DOM APIs.
4. **Zero Stubs / Zero TODO**:
   - Cấm hàm rỗng, `// TODO`, `throw new Error('Not implemented')`, hoặc nút bấm UI giả.
5. **100% Offline-First**:
   - Thiếu `.onnx`, thiếu `RIOT_API_KEY`, hoặc chưa mở game vẫn chạy & test đầy đủ qua `ReplaySimulatorProvider` và `meta-seed.json`.

## 4. Cổng kiểm chứng (Verification Gate)
Chạy trên PowerShell với `npm.cmd`:
- TypeScript typecheck: `npm.cmd run typecheck` (`tsc --noEmit` -> 0 lỗi)
- TypeScript unit/integration tests: `npm.cmd run test` (`vitest run` -> 100% PASS)
- Electron build: `npm.cmd run build` (`electron-vite build` -> thành công)
- Python sidecar tests (`M2`+): `python -m pytest sidecar/tests` (`100% PASS`)
