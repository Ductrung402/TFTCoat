# TFTCoat — Đặc tả Kỹ thuật & Kiến trúc Toàn diện (`APP_INF.md`)

> Tài liệu mô tả toàn bộ cấu trúc, kiến trúc, luồng dữ liệu, hợp đồng giao tiếp, bộ tài nguyên, trạng thái kiểm chứng và hướng phát triển của ứng dụng **TFTCoat (`tftcoat@2.0.0`)** tại `C:\Users\ADMIN\Desktop\Tool\TFTCoat`.

---

## 1. Tổng quan & Bất biến Kiến trúc

**TFTCoat** là ứng dụng trợ lý **Teamfight Tactics (TFT)** chạy desktop trên Windows theo kiến trúc **Electron + Python Vision Sidecar (No-Overwolf)**, vận hành độc lập 100% offline/local-first và không phụ thuộc vào Overwolf GEP.

### 1.1. Tech Stack chính (`package.json`)

| Thành phần | Phiên bản / Công nghệ | Vai trò |
|---|---|---|
| Runtime Desktop | `electron ^35.0.0`, `electron-vite ^6.0.0` | Main process, Preload, quản lý 12 cửa sổ Overlay + Main SPA |
| Ngôn ngữ & Build | `typescript ~5.9.3` (`strict: true`), `vite ^8.4.4`, `tsx ^4.19.3` | Biên dịch Main, Preload, Renderer, Overlays & scripts CLI |
| Giao diện UI | `react ^19.3.1`, `react-dom ^19.3.1`, `tailwindcss ^4.3.5`, `@tailwindcss/vite ^4.3.5`, `lucide-react ^1.93.0` | Main Desktop SPA & 12 Overlay Windows |
| State & Validation | `zustand ^5.1.0`, `zod ^4.6.7` | Store UI & kiểm định schema toàn cục (Domain / IPC / WS) |
| IPC Sidecar | `ws ^8.18.0` (Node) + Python 3.11+ WebSocket Server | Truyền `LiveMatchState` và sự kiện tầm nhìn cục bộ |
| Testing | `vitest ^5.1.2` (TS), `pytest` (Python Sidecar & Meta Crawler) | Kiểm định logic thuần, tích hợp và pipeline dữ liệu |

### 1.2. Các Bất biến Kiến trúc (Architectural Invariants)

1. **Zero Overwolf**: Tuyệt đối không dùng `@overwolf/ow-electron` hay Overwolf GEP SDK; dùng Electron thuần kết hợp chế độ Auto-Borderless của game và lớp phủ trong suốt `BrowserWindow`.
2. **Zero Input Lag (Bảo vệ cảm giác chuột)**:
   - Python Sidecar (`sidecar/`) chạy ở mức ưu tiên thấp `BELOW_NORMAL_PRIORITY_CLASS`.
   - Suy luận ONNX dùng `CPUExecutionProvider` với `intra_op_num_threads=2` (tránh tranh chấp GPU/VRAM với game).
   - Chụp màn hình **Event-Driven ROI** qua DXGI (`dxcam` single-frame refresh + `mss.MSS()` fallback) kích hoạt theo `WM_INPUT` (`RIDEV_INPUTSINK`) kết hợp heartbeat vùng nhỏ; **cấm** dùng `WH_MOUSE_LL`, `WH_KEYBOARD_LL`, `desktopCapturer` 15 FPS liên tục hoặc DirectML trong trận.
3. **Zero Overlay Blur**: Tuyệt đối không sử dụng `backdrop-filter: blur()` trên 12 cửa sổ overlay trong suốt; thay bằng nền bán trong suốt tĩnh (`rgba(...)`) điều chỉnh qua `--overlay-bg-alpha`, `--overlay-opacity`, `--overlay-scale`.
4. **Phân lớp nghiêm ngặt (Pure TS Core)**: `src/core-domain/`, `src/strategy-engine/` và `MatchReportEngine` (`src/match-analytics/match-report-engine.ts`) là TypeScript thuần, không import `electron`, `react` hoặc DOM.
5. **Typed Contract với Zod**: Mọi kênh IPC Main ↔ Renderer/Overlay (`src/shared/ipc/contract.ts`) và gói tin WebSocket Sidecar ↔ Main (`src/shared/ws/sidecar-protocol.ts`) đều xác thực qua Zod.
6. **Offline-First & Graceful Degradation**:
   - Thiếu `.onnx` → bỏ qua ONNX và vận hành bằng `ItemTemplateMatcher` + `PersistentWinrtOcrWorker`.
   - Mất mạng / thiếu API → `CompositeMetaProvider` rơi mượt về cache cục bộ `%APPDATA%\TFTCoat\meta-cache\meta-snapshot.json` hoặc `resources/data/meta-seed.json`.
   - Chưa mở game → toàn bộ 12 overlay và luồng trận kiểm thử đầy đủ qua `ReplaySimulatorProvider`.
7. **Single-Instance & Anti-Capture**: Main process khóa đơn thể bằng `app.requestSingleInstanceLock()` (`src/main/index.ts`); mọi cửa sổ overlay bật vĩnh viễn `win.setContentProtection(true)` trên Windows 10 2004+ (`src/overlay-runtime/capture-guard.ts`).

---

## 2. Kiến trúc Tổng thể & Cấu trúc Thư mục

### 2.1. Sơ đồ luồng dữ liệu End-to-End

```mermaid
flowchart LR
    subgraph Game["TFT Game Process (TFTClient-Win64-Shipping.exe)"]
        WIN["Cửa sổ Game (Auto-Borderless)"]
        RAW["WM_INPUT (RIDEV_INPUTSINK)"]
    end

    subgraph Sidecar["M2: Python Vision Sidecar (BELOW_NORMAL_PRIORITY_CLASS)"]
        CAP["DxgiRoiCapture (dxcam + mss fallback, 1.8s frame cache)"]
        OCR["PersistentWinrtOcrWorker (WinRT Windows.Media.Ocr)"]
        ONNX["OnnxAugmentClassifier (CPUExecutionProvider, 2 threads)"]
        ITEM["ItemTemplateMatcher (24x24 RGB cosine, 99 templates)"]
        DIGIT["DigitGlyphRecognizer + ShopTracker"]
        WSS["Local WS Server (127.0.0.1:<port>?token=...)"]
    end

    subgraph Main["Electron Main Process"]
        GB["M3: GameBridge (Aggregator + StageMemory + PhaseMachine + Simulator)"]
        SE["M4: StrategyEngine (10 Pure TS Engines)"]
        OR["M5/M6: OverlayRuntime (WindowManager + CaptureGuard + IdleRelease + Hotkeys)"]
        MA["M7: MatchAnalytics (Timeline + Report S-D + tft-rec:// + HealthLog)"]
        META["M1: StaticCatalog + CompositeMetaProvider"]
    end

    subgraph UI["Renderer & Overlays (React 19 + Zustand + Tailwind v4)"]
        OV["M5/M6: 12 Cửa sổ Overlay (6 Core + 6 Tactical)"]
        SPA["M8: Main Desktop SPA (6 Trang chức năng)"]
    end

    RAW --> CAP
    WIN --> CAP
    CAP --> OCR & ONNX & ITEM & DIGIT & SHOP[ShopTracker]
    OCR & ONNX & ITEM & DIGIT & SHOP --> WSS
    WSS -->|"WebSocket JSON (12 types)"| GB
    META --> SE
    GB -->|"LiveMatchState"| SE
    GB --> MA
    SE -->|"StrategyOutput"| OR
    OR -->|"Typed IPC (tftcoat:event:*)"| OV
    Main <-->|"Typed IPC (tftcoat:*)"| SPA
```

### 2.2. Cấu trúc thư mục thực tế (`C:\Users\ADMIN\Desktop\Tool\TFTCoat`)

```text
TFTCoat/
├── .github/workflows/
│   └── sync-meta.yml                  # GitHub Actions crawl meta định kỳ 2 ngày/lần
├── Docs/
│   ├── agent.md                       # Quy tắc điều phối & lệnh kiểm chứng
│   ├── APP_INF.md                     # Tài liệu kỹ thuật toàn diện hiện tại
│   ├── APP_SPEC.md                    # Đặc tả tham chiếu ban đầu
│   ├── APP_SPEC_NO_OVERWOLF.md        # Đặc tả kiến trúc No-Overwolf chuẩn M1->M8
│   ├── Bugreport.md                   # Nhật ký 14 bug thực chiến đã xử lý
│   ├── PROGRESS.md                    # Bảng theo dõi hoàn thành P0 & M1->M8
│   ├── TFTSENCE_SPEC.md               # Tài liệu đối chiếu kiến trúc TFTSense v2.3.0
│   └── UI_DESIGN_SPEC.md              # Đặc tả Design System & Layout 12 Overlays + SPA
├── data/
│   └── meta-snapshot.json             # Meta snapshot Set 19 (patch 19.2: 40 comps, 355 augments)
├── meta-crawler/                      # Pipeline Crawl4AI + Pydantic v2 + CommunityDragon mapper
│   ├── crawl_meta.py
│   ├── cdragon_mapper.py
│   ├── models.py
│   ├── manual_aliases.json
│   ├── unmapped_report.json
│   ├── requirements.txt
│   ├── schemas/                       # comps_schema.json, comp_detail_schema.json, augments_schema.json, items_schema.json
│   └── tests/test_pipeline.py
├── models/
│   ├── tft_augment_cls.onnx           # Model nhận diện lõi ONNX (7,402,645 bytes, 320 classes)
│   ├── tft_augment_cls.meta.json      # Metadata tensor input/output & opset
│   ├── classes_augment_visual.txt     # Danh sách 320 lớp visual của model
│   ├── augment_visual_aliases.json    # Bảng alias nhóm lõi trùng icon
│   └── augment_names_vi.json          # Ánh xạ tên lõi tiếng Việt
├── resources/
│   ├── data/
│   │   ├── combat-stats.json
│   │   ├── meta-seed.json             # Dữ liệu fallback offline chuẩn schema
│   │   └── set-mechanics-seed.json
│   └── meta-cache/
│       ├── item-templates.bin         # Vector 24x24 RGB float32 cho 99 trang bị (684,288 bytes)
│       ├── item-templates.json        # Metadata ánh xạ template trang bị (99 items)
│       ├── meta-snapshot.json         # Bản cache snapshot cục bộ
│       └── static-catalog.json        # Dữ liệu tĩnh Set 19 · 16.24.1 (94 champs, 136 items, 50 traits)
├── scripts/
│   ├── build-item-templates.ts        # Sinh bộ template trang bị
│   ├── ocr-windows.ps1                # Script hỗ trợ OCR Windows
│   ├── sync-riot-meta.ts              # CLI đồng bộ Riot Data Dragon Set 19
│   └── verify-meta-snapshot.ts        # Kiểm định chéo data/meta-snapshot.json bằng Zod
├── sidecar/                           # M2: Python Vision Sidecar
│   ├── scripts/build_real_item_templates.py
│   ├── src/
│   │   ├── main.py                    # Entrypoint, vòng lặp heartbeat/raw-input, --mock
│   │   ├── ws_server.py               # Local WS server, anchor 3 tầng, hợp nhất vision
│   │   ├── capture.py                 # DxgiRoiCapture (dxcam + mss fallback, 1.8s cache)
│   │   ├── winrt_ocr.py               # PersistentWinrtOcrWorker (PowerShell WinRT RAM-only)
│   │   ├── onnx_augment.py            # OnnxAugmentClassifier (CPUExecutionProvider, 2-scale crop)
│   │   ├── item_template.py           # ItemTemplateMatcher (24x24 RGB cosine similarity)
│   │   ├── digit_glyph.py             # Nhận diện số vàng / cấp độ / streak
│   │   ├── shop_tracker.py            # Phát hiện thay đổi 5 ô shop
│   │   ├── raw_input.py               # Win32 WM_INPUT (RIDEV_INPUTSINK)
│   │   └── priority.py                # BELOW_NORMAL_PRIORITY_CLASS
│   └── tests/                         # 4 file test (12 test cases)
├── src/
│   ├── shared/
│   │   ├── ipc/                       # contract.ts, window-api.ts
│   │   └── ws/sidecar-protocol.ts     # Schema gói tin WS Sidecar <-> Main
│   ├── core-domain/                   # M1: Pure TS schemas, StaticCatalog, Meta providers, Codec, i18n
│   ├── game-bridge/                   # M3: GameBridgeAggregator, StageMemory, Simulator, Sidecar manager
│   ├── strategy-engine/               # M4: StrategyFacade + 10 module tính toán chiến thuật
│   ├── overlay-runtime/               # M5/M6: Quản lý cửa sổ overlay, HUD layout, capture guard, idle release, hotkey
│   ├── overlays/                      # M5/M6: 6 Core Overlays + 6 Tactical Overlays (React 19)
│   ├── match-analytics/               # M7: MatchReportEngine, TimelineRecorder, tft-rec://, HealthLog
│   ├── main/                          # Electron Main process + AI SSE + System helpers
│   ├── preload/index.ts               # ContextBridge expose window.tftcoat API
│   └── renderer/                      # M8: Main Desktop SPA (6 trang + Zustand store + HexBoard + UI kit)
├── tests/                             # 9 file Vitest (30 test cases)
├── Dev-TFTCoat.bat                    # Khởi chạy chế độ dev (tự xóa ELECTRON_RUN_AS_NODE)
├── Run-TFTCoat.bat                    # Build và chạy electron.exe . (tự xóa ELECTRON_RUN_AS_NODE)
├── IPC_CONTRACT.md                    # Tài liệu đặc tả WS & Typed IPC Contract
├── electron.vite.config.ts
├── package.json
├── tsconfig.json
└── vitest.config.mts
```

---

## 3. Chi tiết từng Phân hệ (`M1` -> `M8` & `Meta Crawler`)

### 3.1. `M1` — Core Domain (`src/core-domain/`)

Module nền tảng **pure TypeScript**, cung cấp toàn bộ dữ liệu tĩnh, schema kiểm định, giải mã đội hình và nạp meta:

- **Schemas (`src/core-domain/schemas/`)**:
  - `live-match-state.ts`: `GameModeSchema`, `GamePhaseSchema` (`idle`, `planning`, `combat`, `augment_pick`, `carousel`, `armory_pick`, `ended`), `LiveUnitSchema`, `OwnedUnitEntrySchema`, `LiveShopSlotSchema`, `LiveItemBenchEntrySchema`, `LiveOfferedAugmentSchema`, `VisionMetaSchema` (gồm `gameForeground?: boolean`, `anchorState?: 'lobby' | 'loading' | 'in_match' | 'ended'`), `LiveMatchStateSchema`.
  - `roi-profile.ts`: định nghĩa `DEFAULT_ROI_PROFILE` theo tọa độ chuẩn hóa `[0..1]` trên màn hình 1920×1080.
  - Các schema domain và cấu hình: `champion.ts`, `item.ts`, `trait.ts`, `augment.ts`, `comp-template.ts`, `match-timeline-report.ts`, `app-config.ts`.
- **StaticCatalog (`src/core-domain/catalog/static-catalog.ts`)**:
  - Lập chỉ mục tướng, trang bị, lõi nâng cấp, tộc/hệ và đội hình mẫu.
  - Phương thức tra cứu: `resolveChampion`, `resolveItem`, `findRecipe`, `getComponents`, `resolveAugment` (khớp ID chuẩn, tên tiếng Việt/Anh và biến thể fuzzy), `resolveTrait`, `sameChampionGroup`.
- **Team Planner Codec (`src/core-domain/codec/team-planner.ts`)**:
  - Giải mã và tạo mã Riot Team Planner dạng `02(?:[0-9a-f]{3}){10}TFTSet\d+` để Import / Copy trực tiếp từ Main SPA và Pinned Panel.
- **Meta Providers (`src/core-domain/meta/`)**:
  - `community-dragon-provider.ts`, `riot-ddragon-provider.ts`, `remote-json-provider.ts`, `composite-meta-provider.ts`.
  - Tự động hợp nhất nguồn từ `metaFeedUrl` (cache + fallback offline `resources/data/meta-seed.json`).
- **Tiện ích khác**: `config-store.ts` (lưu cấu hình người dùng tại `%APPDATA%\TFTCoat\`), `i18n.ts` (song ngữ `vi` / `en`), `item-template-builder.ts`.

### 3.2. `M2` — Python Vision Sidecar (`sidecar/src/`)

Chịu trách nhiệm chụp ROI chọn lọc theo sự kiện, OCR, nhận diện trang bị và phân loại lõi nâng cấp mà không làm lag chuột.

#### Bảng tọa độ chuẩn hóa `DEFAULT_ROI_PROFILE` (1920×1080, `src/core-domain/schemas/roi-profile.ts`)

| Vùng ROI | `x` | `y` | `w` | `h` | Ghi chú |
|---|---|---|---|---|---|
| `stageText` | `0.398` | `0.006` | `0.045` | `0.028` | Nhận diện Stage (VD: `1-4`, `2-1`, `3-4`) |
| `playerGold` | `0.482` | `0.808` | `0.048` | `0.036` | Vàng hiện có |
| `playerLevel` | `0.14` | `0.812` | `0.045` | `0.034` | Cấp độ linh thú |
| `playerStreak` | `0.535` | `0.808` | `0.05` | `0.036` | Chuỗi thắng / thua |
| `shopRerollBtn` | `0.145` | `0.908` | `0.095` | `0.048` | Nút Roll cửa hàng |
| `shopSlots[0..4]` | `0.249 + i*0.1055` | `0.858` | `0.101` | `0.132` | 5 ô cửa hàng tướng |
| `augmentCards[0..2].icon` | `cx - 0.0425` | `0.3005` | `0.0849` | `0.151` | `cx ∈ [0.2908, 0.5, 0.7092]` |
| `augmentCards[0..2].title` | `cx - 0.095` | `0.458` | `0.19` | `0.095` | Dải tiêu đề OCR lõi |
| `itemBench[0..9]` | `0.0068` | `0.2463 + idx*0.0491` | `0.0198` | `0.0352` | 10 ô hàng trang bị dọc mép trái |
| `boardScanArea` | `0.22` | `0.28` | `0.56` | `0.48` | Vùng quét bàn cờ |
| `armoryScanArea` | `0.22` | `0.38` | `0.56` | `0.2` | Vùng kho vũ khí / chọn đồ |
| `setMechanicCounter` | `0.04` | `0.18` | `0.11` | `0.05` | Bộ đếm cơ chế mùa giải |

#### Các cơ chế lõi trong Sidecar (`sidecar/src/ws_server.py` & các module con)

1. **Chụp màn hình tối ưu (`capture.py` — `DxgiRoiCapture`)**:
   - Dùng `dxcam` gọi `refresh_frame()` theo từng frame cần thiết; fallback sang `mss.MSS()` khi DXGI không khả dụng; tái sử dụng `_cached_frame` trong cửa sổ **`1.8s`** giữa các vùng ROI cùng chu kỳ.
2. **Neo trận 3 tầng & Tự ẩn khi out trận / Alt+Tab (`ws_server.py`)**:
   - Chỉ kích hoạt `anchorState = 'in_match'` khi `stageText` hợp lệ (`\d-\d`) **hoặc** phát hiện đồng thời bộ HUD trận (vàng + cấp độ + shop) **hoặc** người chơi bấm phím tắt quét thủ công.
   - Khi mất tín hiệu HUD liên tục `HUD_LOSS_END_MATCH_SEC = 12.0s` và `HUD_LOSS_MIN_TICKS = 10` (chắc chắn đã rời trận về sảnh), phát tín hiệu chuyển về `lobby`/`ended`.
   - Phát cờ `gameForeground` theo trạng thái cửa sổ foreground Win32 để Main tự động ẩn toàn bộ overlay khi người chơi Alt+Tab ra ngoài game.
   - Xác định vòng đi chợ qua `CAROUSEL_STAGES = {"2-4", "3-4", "4-4", "5-4", "6-4"}` với ngưỡng `CAROUSEL_TIMEOUT_SEC = 45.0s` để hiển thị Carousel Overlay đúng pha và tự đóng khi hết vòng.
3. **Nhận diện trang bị (`item_template.py` — `ItemTemplateMatcher`)**:
   - Chuẩn hóa từ ảnh `TEMPLATE_SOURCE_SIZE = 32`, cắt biên `TEMPLATE_INSET = 4` còn lõi `TEMPLATE_CORE_SIZE = 24` (`24×24×3` = `TEMPLATE_VECTOR_LEN = 1728` float32), so khớp cosine similarity với `min_similarity = 0.78`, `min_margin = 0.04` (có đối chiếu 99 mẫu ảnh thật từ `resources/meta-cache/item-templates.bin`).
4. **Nhận diện lõi nâng cấp (`onnx_augment.py` — `OnnxAugmentClassifier` + `winrt_ocr.py`)**:
   - Chạy `tft_augment_cls.onnx` (`CPUExecutionProvider`, `intra_op_num_threads=2`, đầu vào `input` `[1, 3, 224, 224]` RGB chuẩn `[0.0, 1.0]`, đầu ra `probs` 320 lớp softmax).
   - Nếu crop chuẩn đạt `conf < 0.72`, tự động thử crop scale `0.72x` tâm thẻ icon; ngưỡng chấp nhận chuẩn `conf_threshold = 0.78`.
   - Hỗ trợ **shimmer fallback** (khi hiệu ứng lấp lánh làm tụt confidence): hạ ngưỡng xuống `0.55` tại vòng lõi (`2-1`, `3-2`, `4-2` hoặc quét tay) hoặc `0.68` ở nền, kết hợp `meta_augment_ids` để phân giải **179/320** lớp trùng icon trong `augment_visual_aliases.json`.
   - Khi vẫn chưa chắc chắn, dùng `PersistentWinrtOcrWorker` (1 tiến trình PowerShell ẩn giữ sẵn engine `Windows.Media.Ocr`, xử lý ảnh PNG base64 thuần RAM phóng đại `2x + 8px` viền, tự dọn `$bmp.Dispose()`/`$mem.Dispose()`, tự khởi động lại sau `3s` nếu thoát) đọc tiêu đề thẻ lõi.

### 3.3. `M3` — Game Bridge (`src/game-bridge/`)

Đóng vai trò cầu nối giữa Sidecar / Giả lập trận đấu với Main process và Strategy Engine:

- **`process-monitor.ts`**: giám sát tiến trình game (`GAME_PROCESS_NAMES = ['TFTClient-Win64-Shipping.exe', 'League of Legends.exe']`), kiểm tra runtime VC++ x64 (`checkVcRedistX64`).
- **`game-config-manager.ts`**: quản lý cấu hình cửa sổ game chế độ Auto-Borderless (có sao lưu `.bak`).
- **`sidecar-process-manager.ts` & `sidecar-ws-client.ts`**: khởi chạy Python sidecar, cấp phát ephemeral port + `session_token`, tự động kết nối lại WS và gửi `roi.calibrate` / `scan.trigger` / `mode.set`.
- **`stage-memory.ts`**: lưu ký ức giai đoạn trận (`StageMemory`) và tự reset sạch khi chuyển sang trận mới hoặc kết thúc trận.
- **`game-phase-machine.ts` & `game-bridge-aggregator.ts`**: hợp nhất `LiveMatchState`, điều phối chuyển đổi nguồn giữa Sidecar thực tế và `ReplaySimulatorProvider` (`replay-simulator-provider.ts`).

### 3.4. `M4` — Strategy Engine (`src/strategy-engine/`)

Toàn bộ là **pure TypeScript**, tiếp nhận `LiveMatchState` + `StaticCatalog` + `MetaSnapshot` qua `strategy-facade.ts` để xuất `StrategyOutput`:

| Engine | File | Chức năng & Công thức cốt lõi |
|---|---|---|
| Stage Tabs | `stage-tabs.ts` | Chọn tab giai đoạn `Early` / `Mid` / `Late` theo Stage & Level |
| Shop Suggest | `shop-suggest-engine.ts` | Đánh dấu 5 ô shop cần mua/giữ theo đội hình ghim hoặc đề xuất Flex |
| Craft Engine | `craft-engine.ts` | Tính từ mảnh đồ trên hàng trang bị: đồ **ghép ngay** & đồ **thiếu 1 mảnh** ưu tiên theo Carry |
| Flex Engine | `flex-engine.ts` | Chấm điểm xoay bài Flex theo trọng số khớp bàn cờ/đồ/lõi (`75% / 25%`, ngưỡng đổi bài `SWITCH_MARGIN = 8`) |
| Team Balance | `team-balance-engine.ts` | Tính tỷ lệ **Chống chịu / Sát thương** của bàn cờ mục tiêu (`50% ± 15%`) |
| Streak Engine | `streak-engine.ts` | Theo dõi chuỗi thắng/thua & cảnh báo giữ chuỗi ở các mốc kinh tế |
| Armory / Carousel | `armory-carousel-engine.ts` | Xếp hạng mảnh/đồ ở vòng Đi chợ & Armory theo nhu cầu đội hình (kèm tối đa 3 tướng cầm đề xuất) |
| Early Guide | `early-guide-engine.ts` | Đề xuất form giữ máu & dàn bài đầu trận theo các đội hình sớm |
| Set Mechanics | `set-mechanics-engine.ts` | Theo dõi điều kiện mở khóa / thưởng / cơ chế đặc thù mùa giải |
| Strategy Facade | `strategy-facade.ts` | Tổng hợp toàn bộ kết quả vào `StrategyOutput` (gồm cả `augmentOffers` với fallback `rarity` & `stats`) |

### 3.5. `M5` & `M6` — Overlay Runtime & 12 Cửa sổ Overlay (`src/overlay-runtime/`, `src/overlays/`)

- **Quản lý cửa sổ (`src/overlay-runtime/`)**:
  - `overlay-window-manager.ts`: tạo cửa sổ Electron trong suốt không viền (`backgroundColor: '#00000000'`, `roundedCorners: false`, `title: ''`), hỗ trợ `movable: true` + lưu vị trí kéo thả (`onMoved`), bật/tắt xuyên chuột `setIgnoreMouseEvents(true, { forward: true })`, đồng bộ ẩn/hiện idempotent (`showWindow` / `hideWindow`).
  - `capture-guard.ts`: bật `win.setContentProtection(true)` chống lộ overlay trong ảnh chụp màn hình của chính Sidecar hoặc phần mềm quay.
  - `global-hotkey-manager.ts`: phím tắt toàn cục mặc định (`main: Alt+C`, `panel: Alt+Q`, `tray: Alt+W`, `chat: Alt+A`, `icons: Alt+E`, quét thủ công `Alt+S`).
  - `idle-release-manager.ts`: tự giải phóng tài nguyên khi nhàn rỗi (`30s` trong trận / `120s` ngoài trận).
  - `comp-echo-guard.ts`: chống dội chọn đội hình trong `3s`.
  - `hud-layout.ts`, `game-area-scaler.ts`, `overlay-style-manager.ts`, `second-screen-manager.ts`.
- **Logic hiển thị trong `src/main/index.ts` (`syncOverlayVisibility`)**: tôn trọng trạng thái `gameForeground` (ẩn khi Alt+Tab), `anchorState` (chỉ hiện khi vào trận thực sự hoặc bật Simulator), `userHiddenOverlays` và `userPinnedVisibleOverlays`.

#### Danh sách 12 Overlay (`src/main/index.ts` L241–253 & `src/overlays/`)

| Nhóm | ID Overlay | Vị trí / Kích thước mặc định | Tương tác chuột | Chức năng |
|---|---|---|---|---|
| **Core (1)** | `pinned-panel` | `440×500` (collapsed/expanded/picker) | Interactive (kéo thả, tab, chọn bài) | Bảng đội hình ghim, HexBoard 4×7, tab `Early/Mid/Late`, copy/import Team Planner |
| **Core (2)** | `shop` | `x:0.24, y:0.84, w:0.52, h:0.14` | Click-through | Khung viền & huy hiệu gợi ý mua trên 5 ô shop |
| **Core (3)** | `augment` | `x:0.18, y:0.13, w:0.64, h:0.16` | Click-through | Nhãn hạng `S/A/B/C`, điểm & tỷ lệ Top4/Win phía trên 3 thẻ lõi |
| **Core (4)** | `item-tray` | `x:290, y:110, w:290, h:340` (@1080p) | Interactive | Khay mảnh đồ, công thức ghép ngay & thiếu 1 mảnh |
| **Core (5)** | `carousel` | `x:0.34, y:0.12, w:0.32, h:0.25` | Interactive | Ưu tiên nhặt mảnh ở vòng đi chợ (hiển thị tại stage đi chợ) |
| **Core (6)** | `armory` | `x:0.2, y:0.78, w:0.6, h:0.16` | Click-through | Xếp hạng lựa chọn Armory / Hộp đồ & tướng cầm đề xuất |
| **Tactical (7)** | `balance` | `x:0.38, y:0.79, w:0.24, h:0.06` | Interactive | Thanh cân bằng **Chống chịu / Sát thương** của đội hình |
| **Tactical (8)** | `streak-alert` | `x:0.25, y:0.12, w:0.5, h:0.07` | Click-through | Cảnh báo giữ chuỗi thắng / thua & mốc lợi tức |
| **Tactical (9)** | `set-mechanics` | `x:600, y:380, w:320, h:320` (@1080p) | Interactive | Nhóm icon/chỉ dẫn cơ chế mùa giải (Unlock/Reward/Hyperpop/Collab) |
| **Tactical (10)** | `ai-chat` | `x:40, y:180, w:340, h:400` (@1080p) | Interactive | Trợ lý hỏi đáp chiến thuật AI stream SSE ngay trong trận |
| **Tactical (11)** | `hotkey-reminder` | `x:0.22, y:0.03, w:0.56, h:0.05` | Click-through | Thanh nhắc phím tắt nhanh trên mép trên |
| **Tactical (12)** | `flex-banner` | `x:0.34, y:0.1, w:0.32, h:0.08` | Interactive | Banner đề xuất xoay bài khi điểm Flex vượt ngưỡng `SWITCH_MARGIN=8` |

### 3.6. `M7` — Match Analytics (`src/match-analytics/`)

- **`match-report-engine.ts`**: Chấm điểm hậu trận 5 trục xếp hạng **S – D** (pure TypeScript).
- **`timeline-recorder.ts` & `match-history-store.ts`**: Ghi lại diễn biến từng round và lưu lịch sử tại `%APPDATA%\TFTCoat\match-history.json` & `timelines/`.
- **`mp4-video-recorder.ts`, `replay-protocol.ts` & `match-review-client.ts`**: Đăng ký giao thức tùy chỉnh `tft-rec://video/<id>` hỗ trợ HTTP `Range` (`206 Partial Content`) để tua timeline video mượt trên UI.
- **`riot-match-sync.ts`**: Đối chiếu kết quả trận từ Riot API (nếu cấu hình key).
- **`health-log.ts`**: Ghi nhận sức khỏe tiến trình (`alive.json` định kỳ `20s`, sự kiện `powerMonitor`, thống kê độ trễ API `p50`/`p90`/`max`).

### 3.7. `M8` — Main Desktop SPA (`src/renderer/`)

Giao diện desktop đầy đủ dùng React 19 + Tailwind CSS v4 + Zustand (`src/renderer/store/app-store.ts`), gồm 6 trang chức năng (`src/renderer/pages/`) kèm `Sidebar.tsx`, `Topbar.tsx` và `SimulatorBar.tsx`:

1. **`CompsPage.tsx`**: Duyệt meta đội hình Set 19, lọc, xem bàn cờ 4×7 (`HexBoard.tsx`), ghim đội hình sang Overlay, Import/Copy mã Riot Team Planner, tạo bài tùy chỉnh (`custom-comps-store.ts`).
2. **`FlexBuilderPage.tsx`**: Chọn tướng/đồ đang có để tính điểm xoay bài Flex theo thời gian thực.
3. **`EarlyGuidePage.tsx`**: Xem dàn trận giữ máu đầu game theo các mốc cấp độ sớm.
4. **`MetaLibraryPage.tsx`**: Tra cứu Tier List lõi nâng cấp, trang bị, tướng và công thức ghép.
5. **`HistoryReviewPage.tsx`**: Danh sách trận đã đấu, phiếu điểm Match Report 5 trục S–D và trình phát video đồng bộ timeline (`tft-rec://`).
6. **`SettingsPage.tsx`**: Cài đặt hiển thị 4 tab (ngôn ngữ `vi`/`en`, phong cách overlay opacity/scale, phím tắt, kết nối Riot/AI API, nguồn `metaFeedUrl`, hiệu chuẩn ROI & chẩn đoán Sidecar).

### 3.8. Meta Crawler Pipeline (`meta-crawler/` & `.github/workflows/sync-meta.yml`)

- **`meta-crawler/crawl_meta.py` + `models.py` + `cdragon_mapper.py`**:
  - Cào công khai không dùng LLM bằng `Crawl4AI` + `JsonCssExtractionStrategy` (`meta-crawler/schemas/*.json`).
  - Ánh xạ tên tiếng Việt/Anh về chuẩn `apiName` CommunityDragon kết hợp `rapidfuzz` + `manual_aliases.json` và xuất danh sách chưa khớp ra `meta-crawler/unmapped_report.json`.
  - Validate toàn bộ bằng **Pydantic v2** khớp 1-1 với Zod schema, kiểm tra anti-regression (`>= 5` đội hình, không giảm quá `30%` nếu không `--force`) rồi ghi nguyên tử sang `data/meta-snapshot.json`.
- **GitHub Actions (`.github/workflows/sync-meta.yml`)**: chạy định kỳ 2 ngày/lần (`cron: "0 20 */2 * *"`), tự kiểm tra `pytest meta-crawler/tests`, chạy crawler và commit khi `data/meta-snapshot.json` thay đổi.

---

## 4. Hợp đồng Giao tiếp (`IPC_CONTRACT.md`, `src/shared/`)

### 4.1. Python Sidecar ↔ Electron Main (WebSocket Localhost)

- **Endpoint**: `ws://127.0.0.1:<ephemeral_port>?token=<session_token>`
- **12 loại gói tin (`type`)**:
  - Sidecar → Main: `sidecar.ready`, `sidecar.heartbeat`, `vision.snapshot`, `vision.shop`, `vision.augment`, `vision.items`, `vision.board`, `vision.armory`, `sidecar.error`.
  - Main → Sidecar: `roi.calibrate`, `scan.trigger`, `mode.set`.

### 4.2. Typed IPC Contract (Main ↔ Preload ↔ Renderer/Overlay)

- **Expose qua `window.tftcoat`** (`src/preload/index.ts`, `src/shared/ipc/window-api.ts`).
- **Kênh Request/Response (`tftcoat:*` qua `ipcMain.handle`)**:
  - Nhóm App & Config: `tftcoat:app:get-state`, `tftcoat:config:update`, `tftcoat:config:reset-roi`.
  - Nhóm Meta & Custom Comps: `tftcoat:meta:refresh`, `tftcoat:meta:get-catalog`, `tftcoat:comps:save-custom`, `tftcoat:comps:delete-custom`, `tftcoat:team-planner:import`, `tftcoat:team-planner:export`.
  - Nhóm Strategy & Pin: `tftcoat:comp:pin`, `tftcoat:comp:unpin`, `tftcoat:flex:evaluate`.
  - Nhóm Overlay & Hotkey: `tftcoat:overlay:toggle`, `tftcoat:overlay:set-mode`, `tftcoat:overlay:set-position`, `tftcoat:overlay:set-mouse-ignore`, `tftcoat:overlay:reset-positions`, `tftcoat:hotkey:trigger-scan`.
  - Nhóm GameBridge & Simulator: `tftcoat:simulator:load`, `tftcoat:simulator:step`, `tftcoat:simulator:stop`, `tftcoat:bridge:restart-sidecar`, `tftcoat:game-config:auto-borderless`.
  - Nhóm Analytics, AI & System: `tftcoat:history:list`, `tftcoat:history:get-detail`, `tftcoat:ai:send-chat`, `tftcoat:ai:abort-chat`, `tftcoat:system:open-logs`, `tftcoat:system:get-diagnostics`.
- **8 Event Streams (`tftcoat:event:*` push Main → UI)**:
  - `tftcoat:event:match-state`
  - `tftcoat:event:strategy-update`
  - `tftcoat:event:overlay-visibility`
  - `tftcoat:event:meta-updated`
  - `tftcoat:event:sidecar-status`
  - `tftcoat:event:ai-stream`
  - `tftcoat:event:hotkey-pressed`
  - `tftcoat:event:health-alert`

---

## 5. Dữ liệu, Model AI & Tài nguyên cục bộ

| Đường dẫn | Kích thước / Số lượng | Mô tả xác thực |
|---|---|---|
| `models/tft_augment_cls.onnx` | `7,402,645` bytes | ONNX opset `17`, input `[1, 3, 224, 224]` RGB `[0..1]`, output `probs` `320` lớp softmax |
| `models/tft_augment_cls.meta.json` | `331` bytes | Khai báo tensor `input`/`probs`, thứ tự màu và số lớp |
| `models/classes_augment_visual.txt` | `6,663` bytes | `320` tên lớp visual |
| `models/augment_visual_aliases.json` | `28,041` bytes | Bảng alias xử lý `179/320` lớp trùng biểu tượng |
| `models/augment_names_vi.json` | `15,885` bytes | Ánh xạ tên lõi nâng cấp tiếng Việt |
| `data/meta-snapshot.json` | `patch: "19.2"` (`2026-12-17`) | **`40`** comps, **`355`** augments, **`38`** itemTiers, **`8`** earlyFormations |
| `resources/meta-cache/static-catalog.json` | `315,758` bytes | Patch `'Set 19 · 16.24.1 (Riot Data Dragon)'` — **`94`** champions, **`136`** items, **`50`** traits |
| `resources/meta-cache/item-templates.bin` & `.json` | `684,288` B / `14,576` B | **`99`** vector template trang bị chuẩn `24×24` RGB (`1728` chiều) |
| `resources/meta-cache/meta-snapshot.json` | `412,215` bytes | Cache snapshot đồng bộ cục bộ |
| `resources/data/meta-seed.json` | `83,099` bytes | Seed fallback offline chuẩn 8 schema |
| `resources/data/combat-stats.json` & `set-mechanics-seed.json` | `698` B / `849` B | Dữ liệu nền chỉ số giao tranh & cơ chế mùa |
| `%APPDATA%\TFTCoat\` *(runtime user data)* | — | `config.json`, `alive.json`, `match-history.json`, `timelines/`, `custom-comps.json` |

---

## 6. Vận hành, Nhật ký Sửa lỗi & Kết quả Kiểm chứng

### 6.1. Lệnh chạy & Kiểm chứng (`package.json`, `.bat`)

- **Chạy thử phát triển**: `.\Dev-TFTCoat.bat` hoặc `npm run dev` (script `.bat` tự xóa biến môi trường `ELECTRON_RUN_AS_NODE=` để tránh xung đột).
- **Chạy bản build**: `.\Run-TFTCoat.bat` hoặc `npm run build` rồi mở Electron từ `out/main/index.js`.
- **Các script tiện ích**: `npm run sync:riot-meta` (`scripts/sync-riot-meta.ts`), `npm run build:templates` (`scripts/build-item-templates.ts`), `npm run typecheck`, `npm run test`, `npm run sidecar:test`.

### 6.2. Tóm tắt 14 Bug đã khắc phục (`Docs/Bugreport.md`)

Toàn bộ **14/14** bug thực chiến được ghi nhận trong `Docs/Bugreport.md` đều đã đánh dấu `[x] Đã sửa`:
- **Bug #1–#7**: Hiển thị sai & nhấp nháy khay đồ (hiệu chuẩn ROI 10 ô hàng trang bị + sinh 99 template ảnh PNG thật + giữ ổn định trạng thái); không quét/hiển thị thông số lõi (thêm shimmer fallback + alias nhóm lõi + `resolveAugment` + fallback `rarity`/`stats`); các khay overlay cố định không kéo được bằng chuột (`movable: true`, `onMoved`, phân tách click-through với khay interactive); chức năng đi chợ & thanh Balance không chạy (ROI + `team-balance-engine` + fallback).
- **Bug #8**: Menu đi chợ hiện cả khi ở sảnh/vòng thường — khắc phục bằng neo trận 3 tầng (`anchorState`), lọc đúng `CAROUSEL_STAGES` + timeout `45s`, ẩn khi Alt+Tab (`gameForeground`) và tự về lobby khi mất HUD `12s / 10 ticks`.
- **Bug #9–#14**: Tinh chỉnh nhận diện Round `1-4`, quét lõi 2-scale crop (`0.72x`) + WinRT OCR RAM-only (`$bmp.Dispose()`/`$mem.Dispose()`), tự ẩn khi rời trận, đồng bộ `syncOverlayVisibility()` với thao tác đóng/mở bằng tay và giữ ổn định vòng lặp sidecar.

### 6.3. Kết quả Kiểm chứng gần nhất

| Hạng mục kiểm chứng | Lệnh thực thi | Kết quả quan sát |
|---|---|---|
| Python Sidecar Unit & Vision Tests | `.\sidecar\.venv\Scripts\pytest.exe sidecar/tests -v` | **12/12 passed** (`8.11s`) |
| Meta Crawler Tests | `pytest meta-crawler/tests -v` | **4/4 passed** (`3.01s`) |
| TypeScript Static Typecheck | `npm.cmd run typecheck` (`tsc --noEmit`) | **0 lỗi** |
| Vitest Suite (Core, Strategy, Bridge, Overlay, E2E) | `npm.cmd run test` (`vitest run`) | **9 files, 30 tests passed** (`3.74s`) |
| Production Electron Build | `npm.cmd run build` (`electron-vite build`) | Thành công (`out/main/index.js 449.21 kB`, `out/preload/index.js 183.44 kB`, Renderer + Overlays `1.65s`) |

### 6.4. Hạn chế hiện tại & Hướng nâng cấp (từ `Docs/TFTSENCE_SPEC.md`)

1. **Độ lệch ROI theo độ phân giải / tỉ lệ màn hình khác 16:9**: `DEFAULT_ROI_PROFILE` hiệu chuẩn cho 1920×1080; các màn 21:9 hoặc scale lạ cần tinh chỉnh trong `SettingsPage` hoặc bổ sung tự neo theo khung cửa hàng động.
2. **Mở rộng tự động hóa theo hướng `TFTSENCE_SPEC.md`**:
   - **Shop art-tile + 11px gutter gate**: cắt đúng vùng ảnh thẻ tướng shop + khe hở `11px` để nhận diện chính xác trạng thái shop không phụ thuộc chữ.
   - **`Losses Remaining` / Tempo Advisor**: tính số trận thua an toàn còn lại theo máu hiện tại & stage để gợi ý ép cấp / all-in chính xác hơn.
   - **Temporal Persistence**: lọc nhiễu nhất thời đa khung hình (voting nhiều tick liên tiếp) cho bàn cờ và hàng chờ để loại bỏ false positive khi hiệu ứng chiêu thức che HUD.
   - **Single-Canvas Static Overlay**: hợp nhất các overlay chỉ đọc (`click-through`) lên một lớp canvas chung để giảm số lượng `BrowserWindow` chạy nền.
