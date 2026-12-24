# Đặc tả Tái thiết kế Ứng dụng Trợ lý TFT (`APP_SPEC.md`)

> **Phạm vi & Phương pháp**: Tài liệu này mô tả đặc tả chức năng, kiến trúc dữ liệu chuẩn và lộ trình tái thiết kế cho ứng dụng trợ lý Đấu Trường Chân Lý (TFT) được khảo sát từ bản cài đặt tại `D:\CoachingTFT` (`CoachingTFT` v`1.2.59`, gói `coachingtft-desktop`).
>
> Mọi phát hiện kỹ thuật ở Giai đoạn 1–2 được rút ra bằng phân tích tĩnh REA (`inspect_electron_fuses`, `inspect_artifact`, `analyze_javascript_application`, `inspect_analysis_view`) trên file thực thi, `app.asar`, tài nguyên giải nén và model ONNX đi kèm.
>
> **Định hướng triển khai**: Tái tạo đầy đủ kiến trúc **Overwolf Electron (`@overwolf/ow-electron`)** sử dụng trực tiếp **Overwolf GEP (`gep`)** và **Overwolf Overlay (`overlay`)** như bản gốc (kèm fallback Electron tiêu chuẩn cho dev/test offline), tổ chức mã nguồn TypeScript module hóa sạch sẽ và **loại bỏ** tài nguyên thương hiệu độc quyền, quảng cáo, cổng thanh toán/checkout và cơ chế xác thực/bản quyền của bản gốc.

---

## Giai đoạn 1: Khảo sát cấu trúc & Công nghệ nền tảng

### 1.1. Cấu trúc thư mục cài đặt & Thành phần đóng gói

Thư mục cài đặt `D:\CoachingTFT` sử dụng kiến trúc **Overwolf Electron** (`electronVersion: 44.10.1`, đóng gói với `overwolf.packages: ["gep", "overlay"]`):

| Thành phần / Đường dẫn | Kích thước / Số lượng | Vai trò kỹ thuật (đã kiểm chứng) |
| :--- | :--- | :--- |
| `CoachingTFT.exe` | `248,441,944` bytes (PE32+ x86_64, v`1.2.59.0`) | File thực thi chính (SHA-256: `22f6f9d74c321970d201edace67a38eed9ed934419dd831266226d9c824216cf`). |
| `owutility.dll` | `3,189,904` bytes (v`0.0.0.66`) | Overwolf Electron Utility hỗ trợ tiêm overlay và GEP runtime. |
| `integrity.dll`, `ow-first-launch` | `13,840` bytes / `24` bytes | Kiểm tra toàn vẹn & đánh dấu khởi chạy Overwolf lần đầu. |
| Chromium / ANGLE / Vulkan / V8 | `d3dcompiler_47.dll`, `dxcompiler.dll`, `dxil.dll`, `ffmpeg.dll`, `vk_swiftshader.dll`, `vulkan-1.dll`, `icudtl.dat`, `resources.pak`, `chrome_*.pak`, `snapshot_blob.bin`, `v8_context_snapshot.bin`, `locales/` | Runtime đồ họa, đa phương tiện và engine V8/Chromium nhúng của Electron. |
| `Uninstall CoachingTFT.exe` | `328,712` bytes | Trình gỡ cài đặt. |
| `resources/app.asar` | `14,323,126` bytes (805 files, 101 thư mục, 0 lỗi toàn vẹn) | Mã nguồn ứng dụng chính (SHA-256: `f51474f37914ada62f3383e39421419ec35f01235f86bc2ab89e210edac00d29`). |
| `resources/app.asar.unpacked/` | `onnxruntime-node` + `electron/ocr-windows.ps1` | Binary native ONNX Runtime (DirectML/CPU) và script PowerShell WinRT OCR (`Windows.Media.Ocr`). |
| `resources/models/` | 12 file (`.onnx.bin`, `.bin`, `.json`, `.txt`) | Các mô hình AI thị giác máy tính, vector mẫu trang bị và từ điển chuẩn hóa lõi/tên. |
| `resources/app-update.yml`, `elevate.exe` | `148` bytes / `117,848` bytes | Cấu hình `electron-updater` (generic provider) và tiện ích nâng quyền Admin khi game chạy elevated. |

#### Kiểm tra Electron Fuses (`inspect_electron_fuses`, offset `200939976`)
- **Tắt (`disabled`)**: `RunAsNode`, `EnableCookieEncryption`, `EnableNodeOptionsEnvironmentVariable`, `EnableNodeCliInspectArguments`, `LoadBrowserProcessSpecificV8Snapshot`.
- **Bật (`enabled`)**: `EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, `GrantFileProtocolExtraPrivileges`, `WasmTrapHandlers`.

#### Bên trong `resources/app.asar`
- **`package.json`**: Entrypoint `electron/boot.js`; dependencies gồm `react` (`^19.1.1`), `react-dom` (`^19.1.1`), `onnxruntime-node` (`^1.30.0`), `onnxruntime-common` (`1.30.0`), `electron-updater` (`^6.6.2`).
- **`electron/`** (~80 module CommonJS + 14 trang HTML overlay + dữ liệu JSON theo mùa):
  - Điều phối lõi: `boot.js`, `main.js`, `preload.js`, `i18n.js`, `i18n-en.json`, `updater.js`, `admin-relaunch.js`, `app-log.js`, `ram-log.js`, `health-log.js`, `perf-mode.js`, `idle-release.js`, `login-item.js`.
  - Overlay & cửa sổ: `ow-overlay.js`, `overlay-style.js`, `game-area.js`, `game-focus.js`, `screen-scale.js`, `hud-layout.js`, `icon-drag.js`, `second-screen.js`, `hotkeys.js`, `hotkey-reminder.js`, `capture-guard.js`.
  - Các cửa sổ overlay chức năng: `pinned-panel.js`, `shop-overlay.js`, `augment-overlay.js`, `item-tray.js`, `carousel-overlay.js`, `item-select-overlay.js`, `balance-overlay.js`, `streak-alert.js`, `unlock-overlay.js`, `reward-overlay.js`, `hyperpop-overlay.js`, `ai-chat-overlay.js`.
  - Nhận diện & xử lý dữ liệu trận: `overwolf.js`, `game-config.js`, `game-phase.js`, `live-board.js`, `screen-stream.js`, `capture-reader.js`, `onnx-detector.js`, `ort-process.js`, `board-items.js`, `bench-items.js`, `bench-suggest.js`, `shop-locator.js`, `bling-reader.js`, `bling-glyphs.js`, `early-guide.js`, `flex-mode.js`, `team-balance.js`, `champion-unlock.js`, `reward-data.js`, `collab-comp.js`, `stage-memory.js`, `stage-tabs.js`, `unit-names.js`, `tft-season.js`.
  - Lịch sử, quay video & báo cáo: `match-recorder.js`, `mp4-append.js`, `mp4-finalize.js`, `match-timeline.js`, `match-milestones.js`, `match-history.js`, `match-report.js`, `match-review.js`, `ai-stream.js`, `discord-presence.js`, `replay-protocol.js`.
  - Dữ liệu JSON tĩnh theo mùa đóng gói kèm: `combat-stats.json`, `set19-mo-khoa.json`, `set19-phan-thuong.json`, `set19-trait-info.json`, `set19-emblems.json`, `set19-ma-pbe.json`, `tft18-units.json`, `tft18-names-en.json`, `shop-locator.json`, `bling-glyphs-seed.json`.
- **`dist/`**: React 19 + Vite SPA (`index.html`, `dist/assets/index-0yPuMOaR.js` ~1.39 MB, `dist/assets/WebSuggestPage-DVKykkDC.js` ~410 KB, CSS bundles).
- **Bề mặt IPC (`analyze_javascript_application`)**: `electron/preload.js` expose `window.desktopApi` với **126 members**, thực hiện **272 IPC operations** qua **175 literal channels** và sử dụng **1 `utilityProcess`** (`electron/ort-process.js`).

#### Tài nguyên AI & Mẫu nhận diện trong `resources/models/`
- `tft_augment_det.onnx.bin` (10.6 MB): phát hiện bounding box thẻ lõi nâng cấp trên màn hình.
- `tft_augment_cls.onnx.bin` (8.58 MB): phân loại 472 lõi nâng cấp trong `classes_augment_visual.txt`.
- `tft_board_yolo.onnx.bin` (10.64 MB): YOLO phát hiện 46 loại trang bị cơ bản/hoàn chỉnh (`classes_board.txt`).
- `bench_items.bin` (442 KB) + `bench_items.json` + `bench_ignore.json`: tập vector RGB chuẩn hóa (template 32×32, inset 4 → core 24×24) để đối chiếu trang bị hàng chờ và trên tướng.
- `augment_names.json`, `augment_aliases.json`, `augment_old_season.json`, `augment_rename.json`: ánh xạ tên/alias lõi nâng cấp đa mùa & đa ngôn ngữ.

---

### 1.2. Cơ chế cốt lõi theo 3 trụ cột

#### A. Giao diện người dùng (UI) & Cửa sổ lớp phủ (In-game Overlay)
1. **Cửa sổ chính (Main Window)**: React 19 SPA chạy trong `BrowserWindow`, hỗ trợ song ngữ `vi`/`en` (`i18n.js`). Khi phát hiện vào trận (`second-screen.js`), cửa sổ chính tự động chuyển sang màn hình phụ (nếu có nhiều màn hình, căn tối đa 96% workArea) hoặc thu nhỏ xuống thanh tác vụ (nếu chỉ có 1 màn hình), và tự khôi phục vị trí cũ khi kết thúc trận.
2. **Hệ thống Overlay 2 chế độ (`ow-overlay.js`)**:
   - **Chế độ Overwolf Native Overlay**: tiêm trực tiếp vào tiến trình đồ họa DirectX/Vulkan của game (hiển thị được cả ở Fullscreen độc quyền), theo dõi trạng thái crash qua `ow-overlay.json` và tự động hạ cấp/tắt inject nếu gặp lỗi lặp lại.
   - **Chế độ Electron Fallback Overlay**: tạo các `BrowserWindow` trong suốt (`transparent: true`), không viền (`frameless`), `alwaysOnTop`, hỗ trợ xuyên chuột (`setIgnoreMouseEvents`) và kéo thả vị trí icon (`icon-drag.js`).
3. **Tự động chuyển Borderless (`game-config.js`)**:
   - Quét tiến trình `TFTClient-Win64-Shipping.exe` và `League of Legends.exe` qua `tasklist`.
   - Hỗ trợ đọc/chuyển cấu hình game sang chế độ Không viền (có sao lưu `.bak` trước khi sửa và chặn ghi khi game đang chạy):
     - Client LoL/TFT cũ: `Config\game.cfg` → sửa `WindowMode=2`.
     - Client TFT mới: `%LOCALAPPDATA%\TFT\Saved\Config\WindowsClient\GameUserSettings.ini` → sửa `FullscreenMode=1` (cùng `LastConfirmedFullscreenMode=1`, `PreferredFullscreenMode=1`).
4. **Tính toán tọa độ & Phím tắt**:
   - `game-area.js`, `game-focus.js`, `screen-scale.js`, `hud-layout.js`: chuẩn hóa tọa độ phần trăm theo khung 1920×1080, xử lý đa màn hình, DPI `scaleFactor` và tránh vùng che khuất khi chụp màn hình (`capture-guard.js`).
   - `hotkeys.js` (dùng `globalShortcut`, lưu `hotkeys.json`): 5 phím tắt mặc định `Alt+C` (cửa sổ chính), `Alt+Q` (bảng ghim đội hình), `Alt+W` (khay trang bị), `Alt+A` (AI Chat), `Alt+E` (ẩn/hiện nhóm icon cơ chế mùa); kiểm tra trùng phím và hỗ trợ tạm ngưng (`suspend`) khi cần.
   - `overlay-style.js` (lưu `overlay-style.json`): điều chỉnh độ mờ nền `bgAlpha` (`0..1`, mặc định `0.7`), độ trong suốt cửa sổ `opacity` (`0.3..1`, mặc định `1`), và kích thước `size` (`0.7..1.5`, mặc định `1`).
   - `game-phase.js`: tự động ẩn các overlay che khuất khi đang chọn lõi nâng cấp (timeout 60s) hoặc vòng đi chợ (timeout 90s), hiện lại ngay khi phát hiện đã chọn xong hoặc hết thời gian chờ.

#### B. Nhận diện trạng thái trận đấu TFT
> **Xác nhận kiểm chứng**: Ứng dụng gốc **KHÔNG** gọi Riot Live Client Data API (`127.0.0.1:2999`) và **KHÔNG** đọc LCU `lockfile`.

Ứng dụng sử dụng **Pipeline lai 4 lớp** để đọc trạng thái trận đấu theo thời gian thực:

1. **Overwolf Game Events Provider — GEP (`overwolf.js`)**:
   - Theo dõi các Game ID `28164` (TFT Standalone), `21570` (LoL/TFT Live), `28162` (TFT PBE).
   - Đăng ký 5 nhóm feature: `match_info`, `bench`, `board`, `store`, `carousel`.
   - Lắng nghe các khóa dữ liệu: `round_type`, `board_pieces`, `bench_pieces`, `item_bench`, `shop_pieces`, `me` (vàng, máu, cấp, lõi đã chọn), `item_select`, `player_status`.
2. **Luồng chụp màn hình dùng chung (`screen-stream.js` + `capture-reader.js`)**:
   - Một `BrowserWindow` ẩn dùng `desktopCapturer` + `getUserMedia` đưa stream màn hình vào `<video>` và `<canvas>` (`willReadFrequently: true`).
   - Cung cấp API crop vùng quan tâm (`grab`, `grabBand`, `cropsFromBand`, `grabPng`) cho các bộ nhận diện và chia sẻ trực tiếp cùng luồng với `match-recorder.js` khi đang quay video để giảm tải GPU/CPU (FPS điều chỉnh qua `perf-mode.js`).
3. **Suy luận AI ONNX cục bộ (`onnx-detector.js` + `ort-process.js`)**:
   - Chạy trong Electron `utilityProcess` tách biệt để không làm đơ UI main process.
   - Ưu tiên Execution Provider **DirectML GPU (`dml`)**; ghi nhận trạng thái vào `gpu-guard.json` — nếu tạo session quá 90s, chạy frame quá 10s hoặc crash thì tự động hạ cấp vĩnh viễn cho phiên đó xuống **CPU** (`intraOpNumThreads = clamp(cpus/4, 2, 4)`).
   - Vận hành 3 model: phát hiện thẻ lõi (`tft_augment_det`), phân loại lõi (`tft_augment_cls`), YOLO trang bị trên sân (`tft_board_yolo`).
4. **Template Matching & OCR Windows cục bộ**:
   - **Trang bị hàng chờ & trên tướng (`bench-items.js`, `board-items.js`)**: dò pixel thanh máu xanh lá trên bàn cờ (`minGreen=140, minLead=70`) để tìm tọa độ 3 ô trang bị bên dưới thanh máu, cắt vùng 24×24 chuẩn hóa vector RGB và tính điểm tương đồng với `bench_items.bin`.
   - **Cửa hàng (`shop-locator.js`)**: đối chiếu mẫu nút "Đổi lại" (`shop-locator.json`) để hiệu chỉnh vị trí 5 thẻ tướng trong cửa hàng ở nhiều độ phân giải/HUD khác nhau.
   - **Bộ đếm cơ chế mùa (`bling-reader.js`, `bling-glyphs.js`, `ocr-windows.ps1`)**: duy trì tiến trình PowerShell nền gọi WinRT `Windows.Media.Ocr.OcrEngine` offline kết hợp nhận diện glyph số (`bling-glyphs-seed.json` / `bling-glyphs-v2.json`) để đọc các chỉ số như điểm Bling (`"103 / 150"`) hoặc Hype.

#### C. Quản lý dữ liệu
1. **Cấu hình & dữ liệu cục bộ (`app.getPath("userData")`)**:
   - Cấu hình UI/hệ thống: `desktop-prefs.json`, `hotkeys.json`, `overlay-style.json`, `ow-overlay.json`, `gpu-guard.json`, `alive.json`.
   - Trạng thái overlay & chỉnh sửa trong trận: `pinned-panel.json`, `panel-edits.json` (tự hết hạn sau 4 giờ), `item-tray.json`, `augment-slots.json`, `carousel-card.json`, `icon-positions.json`, `ai-chat.json`, `bling-glyphs-v2.json`.
   - Dữ liệu trận đấu & quay phim: `match-history.json`, `timelines/`, `ai-reviews/`, `recorder.json`, `recordings.json`, `Videos/`, `logs/`.
2. **Dữ liệu tĩnh theo mùa đóng gói trong app**: `combat-stats.json`, `set19-trait-info.json`, `set19-mo-khoa.json`, `set19-phan-thuong.json`, `set19-emblems.json`, `set19-ma-pbe.json`, `tft18-units.json`, `tft18-names-en.json`, `bench_items.json`, `augment_*.json`.
3. **Dữ liệu Meta & Khuyến nghị từ API từ xa (HTTPS REST + SSE)**:
   - Tải đội hình meta, danh sách tướng/trang bị/lõi, tier list (tướng, trang bị, lõi, ấn, lõi theo đội hình, đồ phù hợp tướng), dàn trận đầu game, cập nhật cân bằng và snapshot dữ liệu qua các endpoint `/api/public/tft/*`, `/api/public/tft/recommend*`, `/api/public/ai/match-review/stream`.
4. **Cơ chế cập nhật**: `updater.js` dùng `electron-updater` kiểm tra bản mới qua `app-update.yml`.

---

## Giai đoạn 2: Lập bản đồ tính năng & Luồng nghiệp vụ

### 2.1. Danh sách toàn bộ tính năng phía người dùng (19 tính năng)

#### Nhóm A — Cửa sổ chính (Main Desktop App)

| STT | Tên tính năng | Đầu vào | Logic xử lý | Kết quả hiển thị |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Duyệt & Tùy chỉnh Đội hình (Comps Explorer & Builder)** | Danh sách đội hình meta từ kho dữ liệu, bộ lọc (tier, tên, tộc/hệ, tướng, lõi), thao tác kéo thả tướng/đồ vào bàn cờ 4×7. | Lọc/xếp hạng đội hình theo tier & tỷ lệ thắng/chọn; hợp nhất thay đổi của người dùng vào các giai đoạn đầu/giữa/cuối trận; hỗ trợ lưu đội hình tùy chỉnh cục bộ và ghim lên Overlay. | Danh sách thẻ đội hình trực quan, chi tiết bàn cờ hex 4×7, mốc tộc/hệ kích hoạt, trang bị chuẩn & thay thế, nút "Ghim vào trận". |
| 2 | **Công cụ Gợi ý Xoay bài (Flex Builder)** | Mảnh trang bị đang có, tướng đang cầm, lõi nâng cấp hoặc bộ lọc giai đoạn. | Tính điểm tương thích từng đội hình theo mảnh đồ có sẵn, đồ ghép được và lõi phù hợp; tính tỷ lệ hoàn thành trang bị chủ lực/chống chịu. | Danh sách đội hình gợi ý sắp theo độ phù hợp, kèm bảng đồ gợi ý theo từng giai đoạn (`recommend/stage-items`). |
| 3 | **Dàn trận Đầu game (Early-Game Formations)** | Dữ liệu `early-game-formations` và các tướng 1–3 vàng đầu trận. | Nhóm các khung đội hình giữ máu tốt giai đoạn Stage 2–3, ánh xạ người cầm đồ hộ cho chủ lực cuối trận. | Các mẫu khung giữ máu (bàn cờ mẫu + tướng cầm đồ hộ + điều kiện chuyển bài). |
| 4 | **Thư viện Meta & Tier Lists** | Dữ liệu meta mùa hiện tại (tướng, trang bị, lõi, ấn, bản vá cân bằng, cơ chế mùa). | Phân loại theo hạng `S/A/B/C`, thống kê tướng cầm đồ, bảng ghép trang bị chuẩn, điều kiện mở khóa tướng, bảng thưởng cơ chế mùa và lịch sử chỉnh sửa đội hình. | Các trang tra cứu riêng biệt: Tướng, Trang bị, Lõi TFT, Ấn, Tướng phù hợp trang bị, Cơ chế mùa, Cập nhật cân bằng. |
| 5 | **Lịch sử đấu, Thống kê & Match Report (S–D)** | Dữ liệu `match-timeline` đã ghi lại mỗi trận + lịch sử `match-history.json`. | **Match History & Insights**: gom tối đa 20/50/100 trận gần nhất, tính avg placement, top 4 rate, win rate, đội hình/chủ lực hay dùng.<br>**Match Report (`match-report.js`)**: chấm điểm 0–100 và quy đổi hạng `S` ($\ge 90$) đến `D` trên các trục: *Kinh tế* (tỷ lệ giữ mốc lợi tức 40/50 vàng + tiến độ lên cấp theo mốc chuẩn `2-1` lv4 → `5-5` lv10 − phạt tiền chết), *Đội hình* (đủ khung + sao chủ lực), *Trang bị* (khớp đồ chuẩn), *Lõi* (hạng S/A/B/C), *Cân bằng công/thủ*. | Bảng lịch sử đấu, biểu đồ xu hướng 20/50/100 trận, phiếu điểm tổng kết trận đấu (chấm hạng S–D + mã nhận xét cụ thể như `dead-gold`, `level-late`, `on-plan`). |
| 6 | **Ghi hình MP4 & AI Match Review** | Luồng video màn hình (`match-recorder.js` + `mp4-append/finalize`), timeline sự kiện theo vòng, câu hỏi người dùng. | Quay video MP4 cục bộ chia sẻ luồng chụp với CV; đăng ký custom privileged protocol (`tft-rec://video/<id>`) hỗ trợ HTTP `Range: bytes=...` (`206 Partial Content`) để tua mượt theo mốc timeline (`videoSeconds`); gửi tóm tắt timeline + đội hình đích qua SSE stream và lưu cache `ai-reviews/`. | Trình phát lại trận đấu có thanh tua mượt theo từng Round (`2-1`, `3-2`...), các mốc quan trọng và khung nhận xét/hỏi đáp AI theo ngữ cảnh trận. |
| 7 | **Trung tâm Cài đặt & Tiện ích hệ thống** | Tùy chọn bật/tắt 12 overlay, tổ hợp phím tắt, thanh trượt style/FPS, vị trí game, Discord toggle, auto-start. | Lưu cấu hình vào `userData`; tự đổi Borderless (`game-config.js`); quản lý đa màn hình (`second-screen.js`); cấu hình hiệu năng 2 mức `normal`/`low` (`perf-mode`); giải phóng RAM khi rảnh (`idle-release`); kiểm tra quyền Admin (`whoami /groups` + `RunAs`) & VC++ x64; ghi heartbeat `alive.json` mỗi 20s + `powerMonitor` (`health-log`); phát Discord RPC; kiểm tra cập nhật. | Trang Cài đặt 4 tab (*Công cụ trong trận*, *Phím tắt*, *Hiển thị & hiệu năng*, *Chung*) cùng trạng thái detector GPU/CPU và nút xuất báo cáo chẩn đoán. |

#### Nhóm B — Cửa sổ lớp phủ trong trận (In-game Overlays)

| STT | Tên tính năng | Đầu vào | Logic xử lý | Kết quả hiển thị |
| :-: | :--- | :--- | :--- | :--- |
| 8 | **Bảng ghim đội hình (`Alt+Q` — `pinned-panel.js`)** | Đội hình đang ghim (meta hoặc tự tạo), mã Riot Team Planner từ clipboard, trạng thái bàn cờ/hàng chờ/vàng/cấp live, thao tác tìm/chuyển/sửa bài của người chơi. | Đồng bộ bàn cờ 4×7 và tự chuyển tab `Early/Mid/Late` theo `StageMemory`/`StageTabs`; đánh dấu tướng đã sở hữu trên sân/hàng chờ (và mức sao); hỗ trợ nhập/copy mã Riot Team Planner (`02(?:[0-9a-f]{3}){10}TFTSet\d+`); sửa nhanh đội hình trong trận (`panel-edits.json` TTL 4h); né 5 vùng HUD cố định (`HudLayout`) và chặn echo 3s khi bỏ ghim (`CompEchoGuard`). | Cửa sổ ghim gọn/mở rộng (`collapsed` 440×106, `expanded` 440×500, `picker`, `unitPicker` 1180×640) hiển thị khung bài, vị trí hex, đồ ưu tiên và tiến độ hoàn thiện. |
| 9 | **Gợi ý mua tướng Cửa hàng (`shop-overlay.js`)** | 5 ô cửa hàng (`shop_pieces` + căn vị trí bằng `shop-locator`), danh sách tướng trên sân & hàng chờ, đội hình đang ghim (hoặc đội hình đầu game), tùy chọn "bỏ qua tướng đã 2★". | Khớp mã tướng cửa hàng (gồm các dạng biến thể như Lux/Nidalee/Sona) với tướng trong đội hình đích và/hoặc bản thể đã có trên sân/hàng chờ để ưu tiên lên 2★/3★; tự kiểm tra điều kiện khóa đầu game (`earlyStageLock`). | Viền sáng / huy hiệu gợi ý nổi trực tiếp trên các ô thẻ tướng nên mua ở 5 vị trí cửa hàng dưới màn hình. |
| 10 | **Gợi ý chọn Lõi nâng cấp (`augment-overlay.js`)** | Khung hình màn hình khi hiện 3 thẻ lõi; bảng xếp hạng lõi chung & theo đội hình đang ghim (`/api/public/tft/augment-tier-list`). | Chụp màn hình theo chu kỳ xác nhận đa frame → `tft_augment_det` tìm vùng 3 thẻ → `tft_augment_cls` phân loại tên lõi (hợp nhất alias đa mùa) → tra cứu hạng `S/A/B/C` (ưu tiên hạng riêng của đội hình đang ghim, fallback về hạng chung) và hiển thị độ tin cậy. | Nhãn hạng (`S`, `A`, `B`, `C`) gắn trực tiếp phía trên mỗi thẻ lõi ngay trên màn hình chọn lõi; tự ẩn khi đã chọn xong. |
| 11 | **Khay ghép trang bị thông minh (`Alt+W` — `item-tray.js`, `bench-suggest.js`)** | Mảnh trang bị ở hàng chờ (`item_bench` hoặc template matching `bench-items.js`) + đồ đã lắp trên tướng (`board-items.js` / GEP `board_pieces`/`bench_pieces`) + công thức đồ đội hình đích. | Loại bỏ các trang bị tạm do *Găng Đạo Tặc* sinh ra (`withoutGlovesLoot`); so sánh toàn bộ mảnh đang có với các món hoàn chỉnh còn thiếu của chủ lực/chống chịu trong đội hình; phân loại rõ món **ghép được ngay** và món **thiếu 1 mảnh**. | Khay nổi hiển thị mảnh đồ hiện có, danh sách trang bị ghép được ngay kèm tướng cầm đề xuất và chỉ báo tiến độ đồ đội hình. |
| 12 | **Gợi ý Vòng đi chợ (`carousel-overlay.js`)** | Trạng thái pha đi chợ (`game-phase.js`), mảnh đồ/tướng đang xuất hiện trên vòng đi chợ, nhu cầu trang bị & ấn của đội hình đang ghim. | Tính toán mảnh đồ ưu tiên nhất giúp hoàn thiện đồ chuẩn cho chủ lực/tank hoặc ghép Ấn cần thiết; đối chiếu thứ hạng trang bị & mảnh tạo tác/xẻng/chảo. | Thẻ tóm tắt ưu tiên nhặt ở vòng đi chợ (top mảnh đồ + tướng giá trị cao cần lấy) hiển thị ở vị trí cấu hình (`carousel-card.json`), tự ẩn khi hết vòng. |
| 13 | **Gợi ý Đe / Rương chọn trang bị (`item-select-overlay.js`)** | Danh sách tối đa 8 lựa chọn trong rương/đe (`item_select`), đồ đang có trên sân/hàng chờ, vai trò đội hình & cân bằng công/thủ (`team-balance.js`). | Chuẩn hóa alias ID món đồ → chấm điểm & xếp hạng `S/A/B/C` dựa trên: (1) khớp đồ chuẩn chủ lực/tank, (2) bù mảnh để ghép được món lớn ngay, (3) bù Ấn tộc/hệ còn thiếu, (4) thưởng điểm cân bằng công/thủ (`BALANCE_BONUS`), tránh gợi ý trùng hiệu ứng duy nhất đang có trên sân. | Huy hiệu hạng `S/A/B/C` kèm tối đa 3 icon tướng cầm phù hợp nhất dưới mỗi lựa chọn trong rương/đe trang bị. |
| 14 | **Chế độ Xoay bài tự động trong trận (`flex-mode.js`)** | Từ Stage `3-2` trở đi: toàn bộ trang bị đã ghép + mảnh đang có + các lõi nâng cấp đã chọn + kho đội hình meta. | Chấm điểm tất cả đội hình meta theo công thức trọng số **75% tương thích Trang bị** (55% đồ hoàn chỉnh + 30% đồ ghép được ngay + 15% mảnh lẻ) + **25% tương thích Lõi nâng cấp** (`S=1, A=0.75, B=0.5, C=0.25`); chỉ đề xuất chuyển bài khi điểm đội hình mới vượt ngưỡng `SWITCH_MARGIN` (8 điểm) và ổn định qua nhiều lần quét. | Gửi thông báo đề xuất xoay bài sang đội hình tối ưu hơn (hoặc tự cập nhật gợi ý trên bảng ghim khi bật Flex Mode). |
| 15 | **Thanh Cân bằng Công / Thủ (`balance-overlay.js`, `team-balance.js`)** | Tướng trên sân (số sao, chỉ số gốc `combat-stats.json`, vai trò `Tank/Fighter/Caster/...`) + trang bị đang cầm. | Tính trọng số chống chịu thực tế (`tankShare`: Tank = 1.0, Fighter = 0.5, còn lại = 0; kết hợp chỉ số HP/Giáp/Kháng phép và món đồ thủ/công); so sánh với mục tiêu lý tưởng `50% ± 15%` (yêu cầu tối thiểu 3 tướng trên sân). | Thanh đo cân bằng nằm gọn phía trên khu vực cửa hàng hiển thị tỷ lệ Thủ vs Công và lời khuyên ngắn ("Thiếu tank", "Thiếu sát thương", "Cân bằng"). |
| 16 | **Cảnh báo Chuỗi thắng/thua (`streak-alert.js`)** | Lịch sử thắng/thua các vòng gần nhất + vòng đấu hiện tại (`round_type`, `outcomeOf`). | Kiểm tra quy tắc chuỗi (ví dụ: ở vòng `2-6` nếu đang có chuỗi thua 4 trận liên tiếp trước vòng người đá/vòng sau). | Thanh thông báo nổi phía trên màn hình nhắc người chơi giữ chuỗi thua/thắng hoặc điều chỉnh bàn cờ đúng thời điểm. |
| 17 | **Bộ trợ lý Cơ chế mùa (`unlock-overlay.js`, `reward-overlay.js`, `hyperpop-overlay.js`, `collab-comp.js`)** | Bàn cờ/hàng chờ/lõi hiện tại, bộ đếm OCR (`bling-reader.js`) và bảng dữ liệu mùa (`set19-mo-khoa.json`, `set19-phan-thuong.json`). | • **Unlock (`unlock-overlay`)**: theo dõi tiến độ mở khóa tướng đặc biệt (VD: đủ 12★ K/DA) và hiển thị công thức dạng hình.<br>• **Reward (`reward-overlay`)**: đọc điểm Bling/8-Bit qua OCR/glyph và đối chiếu bảng phần thưởng từng mốc.<br>• **Hyperpop (`hyperpop-overlay`)**: tính cấp độ Phấn Khích theo ngưỡng `hyperpopThresholds`.<br>• **Collab (`collab-comp`)**: tự động sinh đội hình Collab hợp lệ theo cấp `7/8/9` tối ưu mốc tộc/hệ kích hoạt. | Các nút icon nổi có thể kéo thả vị trí (`Alt+E` ẩn/hiện) mở popup chi tiết tiến độ mở khóa, mốc quà và đội hình Collab gợi ý. |
| 18 | **Trợ lý AI Chat trong trận (`Alt+A` — `ai-chat-overlay.js`, `ai-stream.js`)** | Câu hỏi người dùng nhập vào ô chat hoặc gửi từ app chính + ngữ cảnh trận đấu hiện tại (đội hình ghim, lõi đã chọn, mảnh đồ đang có). | Đóng gói ngữ cảnh trận (tối đa 1000 ký tự prompt) gửi tới endpoint AI stream qua SSE, nhận từng chunk phản hồi theo thời gian thực và lưu lịch sử hội thoại cục bộ (`ai-chat.json`). | Cửa sổ chat nổi gọn trong game trả lời trực tiếp câu hỏi chiến thuật ("nên ghép đồ gì?", "xoay bài nào?") ngay giữa trận. |
| 19 | **Thanh nhắc phím tắt & thông báo nổi (`hotkey-reminder.js`)** | Danh sách phím tắt đang kích hoạt (`hotkeys.js`) và các thông báo trạng thái hệ thống. | Hiển thị thanh nhắc nhẹ ở mép trên màn hình khi vào trận hoặc khi kích hoạt thay đổi nhanh (trong 8–9 giây rồi tự ẩn). | Dải pill nhắc phím tắt (`Alt+Q`, `Alt+W`, `Alt+A`, `Alt+E`, `Alt+C`) và thông báo trạng thái ngắn. |

---

### 2.2. Cấu trúc dữ liệu sạch (Clean-room JSON Schemas)

Tất cả schema dưới đây được chuẩn hóa sạch, dùng mã định danh chuẩn (không chứa URL, asset hay metadata thương hiệu độc quyền):

#### 1. `ChampionSchema` (`champions.json`)
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Champion",
  "type": "object",
  "required": ["id", "name", "cost", "traits", "role", "stats"],
  "properties": {
    "id": { "type": "string", "description": "Mã chuẩn hóa, VD: TFT19_Ahri" },
    "gameKeys": { "type": "array", "items": { "type": "string" }, "description": "Các mã/alias nhận từ game hoặc CV" },
    "name": { "type": "object", "properties": { "vi": { "type": "string" }, "en": { "type": "string" } } },
    "cost": { "type": "integer", "minimum": 1, "maximum": 7 },
    "traits": { "type": "array", "items": { "type": "string" } },
    "role": { "type": "string", "enum": ["Tank", "Fighter", "Caster", "Marksman", "Assassin", "Specialist"] },
    "damageType": { "type": "string", "enum": ["physical", "magic", "hybrid"] },
    "range": { "type": "integer", "minimum": 1 },
    "stats": {
      "type": "object",
      "properties": {
        "hp": { "type": "number" },
        "armor": { "type": "number" },
        "mr": { "type": "number" },
        "ad": { "type": "number" },
        "as": { "type": "number" },
        "crit": { "type": "number" },
        "mana": { "type": "number" },
        "initialMana": { "type": "number" }
      }
    },
    "recommendedItems": { "type": "array", "items": { "type": "string" } },
    "unlockRule": {
      "type": ["object", "null"],
      "properties": {
        "description": { "type": "object", "properties": { "vi": { "type": "string" }, "en": { "type": "string" } } },
        "tokens": { "type": "array", "items": { "type": "object" } }
      }
    },
    "tier": { "type": "string", "enum": ["S", "A", "B", "C"] }
  }
}
```

#### 2. `TraitSchema` (`traits.json`)
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Trait",
  "type": "object",
  "required": ["id", "name", "type", "breakpoints"],
  "properties": {
    "id": { "type": "string" },
    "name": { "type": "object", "properties": { "vi": { "type": "string" }, "en": { "type": "string" } } },
    "type": { "type": "string", "enum": ["origin", "class", "unique"] },
    "countMode": { "type": "string", "enum": ["units", "stars"], "default": "units" },
    "description": { "type": "object", "properties": { "vi": { "type": "string" }, "en": { "type": "string" } } },
    "breakpoints": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["min", "style"],
        "properties": {
          "min": { "type": "integer", "minimum": 1 },
          "max": { "type": ["integer", "null"] },
          "style": { "type": "string", "enum": ["bronze", "silver", "gold", "chromatic", "unique"] },
          "effectSummary": { "type": "string" }
        }
      }
    },
    "emblemItemId": { "type": ["string", "null"] }
  }
}
```

#### 3. `ItemSchema` (`items.json`)
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Item",
  "type": "object",
  "required": ["id", "name", "category"],
  "properties": {
    "id": { "type": "string", "description": "VD: TFT_Item_GuinsoosRageblade" },
    "aliases": { "type": "array", "items": { "type": "string" } },
    "name": { "type": "object", "properties": { "vi": { "type": "string" }, "en": { "type": "string" } } },
    "category": { "type": "string", "enum": ["component", "completed", "emblem", "radiant", "artifact", "consumable", "support"] },
    "composition": {
      "type": "array",
      "minItems": 2,
      "maxItems": 2,
      "items": { "type": "string" },
      "description": "Hai ID mảnh thành phần ghép thành món này"
    },
    "isUnique": { "type": "boolean", "default": false },
    "traitGranted": { "type": ["string", "null"] },
    "stats": {
      "type": "object",
      "properties": {
        "ad": { "type": "number" },
        "ap": { "type": "number" },
        "as": { "type": "number" },
        "hp": { "type": "number" },
        "armor": { "type": "number" },
        "mr": { "type": "number" },
        "mana": { "type": "number" },
        "manaRegen": { "type": "number" },
        "crit": { "type": "number" }
      }
    },
    "roleAffinity": { "type": "array", "items": { "type": "string", "enum": ["ad", "ap", "as", "tank", "utility"] } },
    "tier": { "type": "string", "enum": ["S", "A", "B", "C"] }
  }
}
```

#### 4. `AugmentSchema` (`augments.json`)
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Augment",
  "type": "object",
  "required": ["id", "name", "rarity", "globalTier"],
  "properties": {
    "id": { "type": "string", "description": "VD: TFT_Augment_BigGrabBag" },
    "aliases": { "type": "array", "items": { "type": "string" } },
    "name": { "type": "object", "properties": { "vi": { "type": "string" }, "en": { "type": "string" } } },
    "rarity": { "type": "string", "enum": ["silver", "gold", "prismatic"] },
    "globalTier": { "type": "string", "enum": ["S", "A", "B", "C"] },
    "compTiers": {
      "type": "object",
      "additionalProperties": { "type": "string", "enum": ["S", "A", "B", "C"] },
      "description": "Map compId -> hạng riêng của lõi trong đội hình đó"
    },
    "stats": {
      "type": "object",
      "properties": {
        "avgPlacement": { "type": "number" },
        "pickRate": { "type": "number" },
        "top4Rate": { "type": "number" },
        "winRate": { "type": "number" }
      }
    }
  }
}
```

#### 5. `CompTemplateSchema` (`comps.json`)
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "CompTemplate",
  "type": "object",
  "required": ["id", "name", "tier", "playstyle", "stages"],
  "properties": {
    "id": { "type": "string" },
    "name": { "type": "string" },
    "isCustom": { "type": "boolean", "default": false },
    "tier": { "type": "string", "enum": ["S", "A", "B", "C"] },
    "playstyle": { "type": "string", "enum": ["fast-8", "fast-9", "reroll-1", "reroll-2", "reroll-3", "standard", "flex"] },
    "difficulty": { "type": "string", "enum": ["easy", "medium", "hard"] },
    "stats": {
      "type": "object",
      "properties": {
        "avgPlacement": { "type": "number" },
        "top4Rate": { "type": "number" },
        "winRate": { "type": "number" },
        "pickRate": { "type": "number" }
      }
    },
    "stages": {
      "type": "object",
      "required": ["final"],
      "properties": {
        "early": { "$ref": "#/$defs/boardPlan" },
        "mid": { "$ref": "#/$defs/boardPlan" },
        "final": { "$ref": "#/$defs/boardPlan" }
      }
    },
    "coreItems": { "type": "array", "items": { "type": "string" } },
    "recommendedAugments": { "type": "array", "items": { "type": "string" } },
    "neededEmblems": { "type": "array", "items": { "type": "string" } },
    "positioningNotes": { "type": "string" },
    "levelingGuide": { "type": "string" }
  },
  "$defs": {
    "boardPlan": {
      "type": "object",
      "properties": {
        "targetLevel": { "type": "integer", "minimum": 3, "maximum": 10 },
        "units": {
          "type": "array",
          "items": {
            "type": "object",
            "required": ["championId", "row", "col"],
            "properties": {
              "championId": { "type": "string" },
              "row": { "type": "integer", "minimum": 0, "maximum": 3 },
              "col": { "type": "integer", "minimum": 0, "maximum": 6 },
              "role": { "type": "string", "enum": ["carry", "tank", "support", "flex"] },
              "targetStars": { "type": "integer", "minimum": 1, "maximum": 3 },
              "items": { "type": "array", "items": { "type": "string" }, "maxItems": 3 },
              "altItems": { "type": "array", "items": { "type": "string" } }
            }
          }
        }
      }
    }
  }
}
```

#### 6. `LiveMatchStateSchema` (Trạng thái trận đấu thời gian thực chuẩn hóa)
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "LiveMatchState",
  "type": "object",
  "required": ["inMatch", "phase", "stage", "player", "board", "bench", "shop", "itemBench", "augments"],
  "properties": {
    "inMatch": { "type": "boolean" },
    "gameMode": { "type": "string", "enum": ["standard", "hyperroll", "doubleup", "pbe", "unknown"] },
    "phase": { "type": "string", "enum": ["idle", "planning", "combat", "augment_pick", "carousel", "armory_pick", "ended"] },
    "stage": { "type": "string", "pattern": "^\\d+-\\d+$", "description": "VD: 3-2" },
    "player": {
      "type": "object",
      "properties": {
        "level": { "type": "integer", "minimum": 1, "maximum": 10 },
        "gold": { "type": "integer", "minimum": 0 },
        "hp": { "type": "integer", "minimum": 0, "maximum": 100 },
        "winStreak": { "type": "integer" },
        "lossStreak": { "type": "integer" }
      }
    },
    "board": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["championId", "stars", "items"],
        "properties": {
          "championId": { "type": "string" },
          "stars": { "type": "integer", "minimum": 1, "maximum": 4 },
          "row": { "type": ["integer", "null"] },
          "col": { "type": ["integer", "null"] },
          "items": { "type": "array", "items": { "type": "string" } },
          "temporaryLootItems": { "type": "array", "items": { "type": "string" } }
        }
      }
    },
    "bench": { "type": "array", "items": { "type": "object" } },
    "shop": {
      "type": "array",
      "maxItems": 5,
      "items": {
        "type": "object",
        "properties": {
          "slotIndex": { "type": "integer", "minimum": 0, "maximum": 4 },
          "championId": { "type": ["string", "null"] },
          "sold": { "type": "boolean" }
        }
      }
    },
    "itemBench": {
      "type": "array",
      "items": { "type": "object", "properties": { "itemId": { "type": "string" }, "count": { "type": "integer" } } }
    },
    "augments": {
      "type": "object",
      "properties": {
        "picked": { "type": "array", "items": { "type": "string" } },
        "offered": { "type": "array", "maxItems": 3, "items": { "type": "string" } }
      }
    },
    "armoryChoices": { "type": "array", "items": { "type": "string" } },
    "setMechanicCounters": {
      "type": "object",
      "additionalProperties": { "type": "number" },
      "description": "Bộ đếm cơ chế mùa đọc qua OCR/CV (VD: bling, hype, recordScore)"
    }
  }
}
```

#### 7. `MatchTimelineAndReportSchema` (Lịch sử, Timeline & Phiếu điểm S–D)
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "MatchTimelineAndReport",
  "type": "object",
  "required": ["matchId", "startedAt", "events", "summary", "report"],
  "properties": {
    "matchId": { "type": "string" },
    "startedAt": { "type": "integer" },
    "endedAt": { "type": ["integer", "null"] },
    "videoPath": { "type": ["string", "null"] },
    "targetCompId": { "type": ["string", "null"] },
    "events": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["ts", "stage", "type"],
        "properties": {
          "ts": { "type": "integer" },
          "videoSec": { "type": ["number", "null"] },
          "stage": { "type": "string" },
          "type": { "type": "string", "enum": ["round", "level", "gold_snapshot", "augment_offer", "augment_pick", "combat_result", "board_snapshot", "item_craft"] },
          "payload": { "type": "object" }
        }
      }
    },
    "summary": {
      "type": "object",
      "properties": {
        "placement": { "type": ["integer", "null"], "minimum": 1, "maximum": 8 },
        "finalLevel": { "type": "integer" },
        "finalStage": { "type": "string" },
        "wins": { "type": "integer" },
        "losses": { "type": "integer" },
        "augments": { "type": "array", "items": { "type": "string" } },
        "finalBoard": { "type": "array", "items": { "type": "object" } }
      }
    },
    "report": {
      "type": "object",
      "properties": {
        "overallScore": { "type": "number", "minimum": 0, "maximum": 100 },
        "overallGrade": { "type": "string" },
        "dimensions": {
          "type": "object",
          "properties": {
            "economy": { "$ref": "#/$defs/dimensionScore" },
            "comp": { "$ref": "#/$defs/dimensionScore" },
            "items": { "$ref": "#/$defs/dimensionScore" },
            "augments": { "$ref": "#/$defs/dimensionScore" },
            "balance": { "$ref": "#/$defs/dimensionScore" }
          }
        }
      }
    }
  },
  "$defs": {
    "dimensionScore": {
      "type": "object",
      "properties": {
        "score": { "type": ["number", "null"] },
        "grade": { "type": ["string", "null"] },
        "verdictCode": { "type": "string" },
        "details": { "type": "object" }
      }
    }
  }
}
```

#### 8. `AppConfigSchema` (`config.json`)
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "AppConfig",
  "type": "object",
  "properties": {
    "language": { "type": "string", "enum": ["vi", "en"], "default": "vi" },
    "launchAtLogin": { "type": "boolean", "default": false },
    "hideMainInGame": { "type": "boolean", "default": true },
    "discordRpcEnabled": { "type": "boolean", "default": true },
    "autoMatchReport": { "type": "boolean", "default": true },
    "performanceProfile": { "type": "string", "enum": ["eco", "balanced", "high"], "default": "balanced" },
    "hotkeys": {
      "type": "object",
      "properties": {
        "main": { "type": "string", "default": "Alt+C" },
        "panel": { "type": "string", "default": "Alt+Q" },
        "tray": { "type": "string", "default": "Alt+W" },
        "chat": { "type": "string", "default": "Alt+A" },
        "icons": { "type": "string", "default": "Alt+E" }
      }
    },
    "overlayStyle": {
      "type": "object",
      "properties": {
        "bgAlpha": { "type": "number", "minimum": 0, "maximum": 1, "default": 0.7 },
        "opacity": { "type": "number", "minimum": 0.3, "maximum": 1, "default": 1.0 },
        "size": { "type": "number", "minimum": 0.7, "maximum": 1.5, "default": 1.0 }
      }
    },
    "features": {
      "type": "object",
      "properties": {
        "pinnedPanel": { "type": "boolean", "default": true },
        "shopSuggest": { "type": "boolean", "default": true },
        "shopSkipTwoStar": { "type": "boolean", "default": true },
        "augmentSuggest": { "type": "boolean", "default": true },
        "itemTray": { "type": "boolean", "default": true },
        "carouselSuggest": { "type": "boolean", "default": true },
        "itemSelectSuggest": { "type": "boolean", "default": true },
        "balanceBar": { "type": "boolean", "default": true },
        "streakAlert": { "type": "boolean", "default": true },
        "setMechanics": { "type": "boolean", "default": true },
        "autoFlexMode": { "type": "boolean", "default": false },
        "hotkeyReminder": { "type": "boolean", "default": true },
        "aiChat": { "type": "boolean", "default": false }
      }
    },
    "recorder": {
      "type": "object",
      "properties": {
        "autoRecord": { "type": "boolean", "default": false },
        "outputDir": { "type": "string" },
        "fps": { "type": "integer", "default": 30 },
        "maxStorageGb": { "type": "number", "default": 15 }
      }
    },
    "windowPositions": {
      "type": "object",
      "additionalProperties": {
        "type": "object",
        "properties": { "x": { "type": "number" }, "y": { "type": "number" } }
      }
    }
  }
}
```

---

## Giai đoạn 3: Lập đặc tả dựng lại ứng dụng (Overwolf GEP + Modular Blueprint)

### 3.1. Kiến trúc tổng thể & Tech Stack đề xuất

Để tái tạo **100% tính năng và độ chính xác dữ liệu trận đấu như bản gốc**, ứng dụng giữ nguyên nền tảng **Overwolf Electron (`@overwolf/ow-electron`)** với **Overwolf GEP (`gep`)** và **Overwolf Overlay (`overlay`)**, đồng thời tái cấu trúc mã nguồn theo TypeScript phân lớp sạch sẽ và dễ bảo trì:

| Lớp hệ thống | Tech Stack đề xuất | Vai trò & Cơ chế hoạt động |
| :--- | :--- | :--- |
| **Desktop Shell & Overlay Host** | **`@overwolf/ow-electron` (Overwolf Electron) + `@overwolf/ow-electron-packages-types` + TypeScript + Vite (`electron-vite`)** | Khai báo `"overwolf": { "packages": ["gep", "overlay"], "uid": "<YOUR_OVERWOLF_APP_UID>" }` trong `package.json`. Hỗ trợ chế độ kép: **Overwolf Native Overlay** (`app.overwolf.packages.overlay`, hiển thị được cả Exclusive Fullscreen, kèm crash-guard `ow-overlay.json`) và tự động fallback sang Electron transparent click-through `BrowserWindow` + Auto-Borderless khi chạy dev hoặc tắt inject. |
| **UI Framework & State** | **React 19 + TypeScript + Tailwind CSS v4 + Zustand** | Đồng bộ trạng thái giữa Main process và nhiều cửa sổ Overlay qua Typed IPC Contract (`zod`-validated), dùng bộ icon SVG/vector chuẩn sạch thay thế tài nguyên thương hiệu độc quyền. |
| **Game Ingestion (`IGameStateProvider`)** | **Kiến trúc 3 nguồn kết hợp**:<br>1. **`OverwolfGepProvider` (chính, giống bản gốc)**<br>2. **`VisionOcrSupplement` (bổ trợ)**<br>3. **`ReplaySimulatorProvider` (dev/test offline)** | • **`OverwolfGepProvider`**: lắng nghe `app.overwolf.packages.gep` cho Game IDs `28164` (TFT Standalone), `21570` (LoL/TFT Live), `28162` (TFT PBE); đăng ký 5 feature `["match_info", "bench", "board", "store", "carousel"]`; xử lý `game-detected`, `game-exit`, `new-info-update`, `new-game-event`, `elevated-privileges-required`; polling `getInfo()` mỗi `2s` (`shop_pieces`, `me`) và post-match polling `[300, 1500, 4000, 9000, 16000, 30000]ms` để bắt chắc `final_rank` / `others_alive`.<br>• **`VisionOcrSupplement`**: bổ trợ các phần GEP không trả về trực tiếp (nhận diện 3 thẻ lõi nâng cấp bằng ONNX, bổ sung template matching trang bị hàng chờ/bàn cờ và WinRT OCR cho bộ đếm cơ chế mùa).<br>• **`ReplaySimulatorProvider`**: phát lại timeline JSON để kiểm thử toàn bộ 12 overlay offline không cần vào trận thật. |
| **Computer Vision & OCR** | **`utilityProcess` + `onnxruntime-node` (DirectML/CPU fallback) + `build-item-templates` + WinRT `Windows.Media.Ocr`** | • **`OnnxWorker`**: chạy trong `utilityProcess` cách ly, ưu tiên DirectML GPU + `gpu-guard` tự hạ cấp CPU; hỗ trợ nạp file **`.onnx` tiêu chuẩn** (YOLO detector & classifier kèm `classes.txt`) từ thư mục `modelsDir` do người dùng cấu hình.<br>• **Cơ chế mặc định chạy ngay không cần model ngoài**: script `build-item-templates` tự sinh bộ template RGB 24×24 từ icon công khai CommunityDragon, kết hợp **WinRT OCR (`Windows.Media.Ocr`) + fuzzy matching** đọc tiêu đề 3 thẻ lõi nâng cấp và bộ đếm cơ chế mùa; chia sẻ duy nhất 1 luồng `desktopCapturer` với quay video MP4. |
| **Persistence & Meta Data** | **Local JSON/SQLite + Meta Sync Pipeline 2 tầng** | Lưu cấu hình, lịch sử đấu & timeline trong `userData`; **Meta Sync Pipeline 2 tầng**:<br>1. Đồng bộ dữ liệu tĩnh theo bản vá từ **CommunityDragon (`vi_vn.json` / `en_us.json`)** (tướng, chỉ số, tộc/hệ, công thức ghép trang bị, lõi, icon).<br>2. **Riot Official TFT API Meta Aggregator** (`tft-league-v1` Challenger/GM/Master $\rightarrow$ `tft-match-v1` gom cụm đội hình, tính Avg Place / Top 4 / Win Rate / Pick Rate / Tier List S–C, xuất JSON feed chuẩn theo schema và cache offline cục bộ). Tách lớp `IMetaProvider` & `IAiProvider`. |

#### Sơ đồ kiến trúc tổng thể

```mermaid
flowchart TB
    subgraph Ingestion ["1. Game Ingestion & Vision Layer"]
        GEP["Overwolf GEP (28164 / 21570 / 28162)"]
        PM["Process Monitor, AdminRelaunch & Auto-Borderless"]
        SS["Shared Screen Stream (PerfMode 15/8 FPS)"]
        ORT["ONNX UtilityProcess (.onnx + DirectML / CPU Guard)"]
        TM["Template Matcher (24x24) & WinRT OCR"]
        SIM["ReplaySimulatorProvider (Offline Test)"]
        PM --> SS
        SS --> ORT
        SS --> TM
    end

    subgraph Core ["2. Core State & Strategy Layer (Main Process)"]
        META["Meta Sync (CommunityDragon + Riot TFT API Aggregator)"]
        GSP["IGameStateProvider Aggregator + StageMemory / GamePhase"]
        STORE["In-Memory LiveMatchState + Static Catalog"]
        SE["Pure Strategy Engines (Shop / Craft / Augment / Carousel / Armory / Flex / Balance / Streak / SetMechanics)"]
        GEP --> GSP
        ORT --> GSP
        TM --> GSP
        SIM --> GSP
        META --> STORE
        GSP --> STORE
        STORE --> SE
    end

    subgraph Analytics ["3. Match Analytics, Stability & Persistence"]
        REC["Timeline & MP4 Recorder (tft-rec:// HTTP 206)"]
        HIST["Match History & Report S-D Engine"]
        CFG["Config Store + HealthLog (alive.json / powerMonitor)"]
        GSP --> REC
        REC --> HIST
    end

    subgraph UI ["4. Presentation Layer (Typed IPC Bridge)"]
        MAIN["Main Desktop SPA (Comps, Flex, Tier Lists, History, Settings)"]
        OVM["Overlay Window Manager (Overwolf Native + Electron Fallback, CaptureGuard, HudLayout, IdleRelease, CompEchoGuard)"]
        OV1["Core Overlays (Pinned Panel, Shop, Augment, Item Tray, Carousel, Armory)"]
        OV2["Tactical Overlays (Balance, Streak, Set Mechanics, AI Chat, Hotkey Reminder)"]
        STORE <--> MAIN
        SE --> OVM
        OVM --> OV1
        OVM --> OV2
        HIST --> MAIN
        CFG <--> MAIN
        CFG --> OVM
    end
```

### 3.1.1. Các cơ chế ổn định vận hành & tối ưu hiệu năng (Runtime Stability Mechanics)

1. **Import / Copy mã Riot Team Planner (`Pinned Panel`)**: đọc clipboard kiểm tra định dạng mã chuẩn của Riot (`02(?:[0-9a-f]{3}){10}TFTSet\d+`) để nhập tức thì đội hình vào bảng ghim, và hỗ trợ copy ngược mã/nội dung ra clipboard.
2. **Custom Replay Protocol (`tft-rec://video/<id>`)**: đăng ký privileged scheme hỗ trợ HTTP `Range: bytes=...` trả `206 Partial Content` khi phát lại video MP4 cục bộ, đảm bảo thanh tua theo từng Round trong Match Review hoạt động chính xác.
3. **`StageMemory` & `StageTabs`**: khi Overwolf GEP gửi sót sự kiện `round_type`, tự suy luận Stage tối thiểu từ cấp độ hiện tại (`lv5 → Stage 2`, `lv6 → Stage 3`, `lv8 → Stage 4`) để chuyển tab `Early / Mid / Late` chính xác trên bảng ghim và gợi ý cửa hàng.
4. **`IdleRelease` (Giải phóng RAM khi rảnh)**: tự động hủy các `BrowserWindow` ẩn và giải phóng bộ nhớ đệm nặng khi thoát trận quá **120 giây** hoặc overlay bị ẩn trong trận quá **30 giây**, dựng lại tức thì khi người chơi mở lại.
5. **`PerfMode` (Hiệu năng 2 mức)**: tách rõ cấu hình `normal` (`15 FPS` capture, `benchScan 500ms`, `augmentPoll 300ms`) và `low` (`8 FPS` capture, `benchScan 900ms`, `augmentPoll 500ms`, `recorderMaxFps 20`), hỗ trợ tự động hạ xuống `autoLow` trên máy cấu hình yếu.
6. **`CaptureGuard` & `HudLayout`**:
   - `CaptureGuard`: tính vùng giao nhau giữa cửa sổ overlay với khu vực 3 thẻ lõi (`halfWidth: 0.56, top: 0.18..0.8`) và chỉ ẩn tạm phần đè lên bằng `setContentProtection` (Windows 10 build $\ge 19041$) hoặc `ow-overlay.setCaptureHidden` lúc chụp nhận diện.
   - `HudLayout`: định nghĩa sẵn 5 vùng HUD cố định của game (bảng điểm, nút hệ thống, thanh vòng đấu, tộc/hệ, cửa hàng) để đặt vị trí mặc định cho overlay không che mất giao diện TFT.
7. **`CompEchoGuard` (Chống echo 3 giây)**: sau khi người chơi bỏ ghim đội hình trực tiếp trên Pinned Panel, kích hoạt cửa sổ chặn 3 giây để bỏ qua gói đồng bộ cũ gửi lại từ cửa sổ chính.
8. **`AdminRelaunch`, Kiểm tra VC++ x64 & `HealthLog`**:
   - Kiểm tra quyền elevated qua `whoami /groups` (SID `S-1-16-12288` / `S-1-16-16384`) và đề xuất/thực thi relaunch `RunAs` khi GEP báo `elevated-privileges-required`.
   - Bắt lỗi nạp `onnxruntime-node` do thiếu **Microsoft Visual C++ Redistributable x64** và hướng dẫn cài đặt thay vì lỗi ngầm.
   - Ghi heartbeat `alive.json` mỗi 20 giây + lắng nghe `powerMonitor` (`suspend`/`resume`/`shutdown`) + thống kê độ trễ mạng (`p50`/`p90`/`max`) để phát hiện app bị tắt ngang ở phiên trước.

---

### 3.2. Phân rã thành 8 Module độc lập & Thứ tự triển khai (Giai đoạn 4)

Thứ tự triển khai đi từ **lõi dữ liệu $\rightarrow$ kết nối Overwolf GEP & nhận diện $\rightarrow$ thuật toán gợi ý $\rightarrow$ hạ tầng cửa sổ $\rightarrow$ các overlay $\rightarrow$ thống kê/AI $\rightarrow$ giao diện chính**:

| Thứ tự | Tên Module | Trách nhiệm cốt lõi | Đầu ra & Tiêu chí nghiệm thu (Verification) |
| :-: | :--- | :--- | :--- |
| **4.1** | **`core-domain`** | Định nghĩa toàn bộ TypeScript types & Zod schemas (8 schema ở Mục 2.2), bộ nạp `StaticCatalog`, **`MetaSyncPipeline`** (CommunityDragon static sync + Riot Official TFT API Meta Aggregator + offline JSON cache), script **`build-item-templates`**, `ConfigStore` đọc/ghi an toàn vào `userData`, hệ thống i18n `vi`/`en`. | Pass unit test validate 8 JSON schema, resolve alias trang bị/lõi/tướng, ghép công thức 2 mảnh, đồng bộ CommunityDragon JSON và chạy Meta Aggregator xuất feed chuẩn. |
| **4.2** | **`game-ingestion`** | Xây dựng `OverwolfGepProvider` (`app.overwolf.packages.gep`, 5 features, polling `getInfo` 2s, post-match rank polling, `elevated-privileges-required`), **`AdminRelaunch`** (`whoami /groups` + `RunAs`) & kiểm tra VC++ x64, `ProcessMonitor` & Auto-Borderless (`game.cfg` / `GameUserSettings.ini` có `.bak`), `SharedScreenStream` với **`PerfMode`** (`normal`/`low`), `OnnxWorker` nạp **`.onnx` tiêu chuẩn** (`modelsDir`, DirectML + `gpu-guard` CPU fallback), `ItemTemplateMatcher`, `WinrtOcrWorker` (+ fuzzy augment reader), **`StageMemory`**, `GamePhaseMachine` và `ReplaySimulatorProvider`. | Chạy `ReplaySimulatorProvider` phát lại 1 trận mẫu đầy đủ pha; verify GEP adapter parse đúng payload; verify `StageMemory` suy luận stage khi thiếu `round_type`; verify `OnnxWorker` fallback CPU khi mock lỗi GPU và `WinrtOcrWorker` đọc đúng tên lõi. |
| **4.3** | **`strategy-engine`** | Hiện thực toàn bộ thuật toán thuần (pure functions, không phụ thuộc UI/Electron): `craftEngine` (tính đồ ghép được & loại đồ tạm Găng Đạo Tặc), `shopSuggestEngine` (gợi ý mua + bỏ qua 2★ + lock đầu game), `armoryCarouselEngine` (chấm điểm S–C + cân bằng), `teamBalanceEngine` (tính `tankShare` mục tiêu 50%±15%), `earlyGuideEngine`, `flexEngine` (75% item + 25% augment, `SWITCH_MARGIN=8`), `streakEngine`, `setMechanicsEngine`. | 100% logic có unit test deterministic: kiểm tra chính xác kết quả gợi ý shop, công thức ghép đồ, điểm xoay bài flex và lời khuyên cân bằng công/thủ. |
| **4.4** | **`overlay-runtime`** | Xây dựng `OverlayWindowManager` chế độ kép: **Overwolf Native Overlay** (`app.overwolf.packages.overlay` + crash-guard `ow-overlay.json`) và fallback Electron transparent click-through `BrowserWindow`; `GameAreaScaler` (chuẩn 1920×1080 theo DPI), **`HudLayout`** (né 5 vùng HUD game), `SecondScreenManager`, `GlobalHotkeyManager` (5 phím tắt + kiểm tra trùng + suspend), `OverlayStyleManager`, **`CaptureGuard`** (ẩn phần giao nhau khi chụp thẻ lõi), **`IdleRelease`** (giải phóng RAM sau 120s/30s) và **`CompEchoGuard`** (chặn echo 3s). | Mở đồng thời nhiều overlay thử nghiệm ở cả 2 chế độ trên màn hình 1080p/1440p/2 màn hình; verify phím tắt tức thì, click-through không cướp focus, `IdleRelease` thu hồi cửa sổ ẩn và `CompEchoGuard` chặn đúng echo bỏ ghim. |
| **4.5** | **`core-overlays`** | Triển khai 6 overlay cốt lõi kết nối với `strategy-engine` & `overlay-runtime`: **Pinned Comp Panel (`Alt+Q`)** (kèm **import/copy mã Riot Team Planner** & tự chuyển **`StageTabs`**), **Shop Overlay**, **Augment Overlay**, **Item Tray (`Alt+W`)**, **Carousel Overlay**, **Item Select / Armory Overlay**. | Chạy với `ReplaySimulatorProvider` và/hoặc Overwolf GEP: nhập mã Riot Team Planner vào bảng ghim, tự đổi tab Early/Mid/Late; 5 ô shop sáng đúng thẻ; 3 thẻ lõi hiện đúng hạng S–C; khay trang bị tính đúng đồ ghép được ngay; đi chợ & đe chọn đồ hiện đúng gợi ý. |
| **4.6** | **`tactical-overlays`** | Triển khai 6 overlay bổ trợ: **Team Balance Bar**, **Streak Alert**, **Set Mechanics (Unlock / Reward / Hyperpop / Collab — `Alt+E`)**, **AI Chat Overlay (`Alt+A`)**, **Hotkey Reminder**. | Kiểm tra thanh công/thủ đổi màu & lời khuyên theo đội hình; cảnh báo chuỗi thua ở 2-6; mở popup tiến độ mở khóa/phần thưởng; chat stream hoạt động mượt qua adapter AI cấu hình được. |
| **4.7** | **`match-analytics`** | Triển khai `TimelineRecorder`, `Mp4VideoRecorder` (dùng chung `SharedScreenStream`), **`ReplayProtocol`** (`tft-rec://` HTTP 206 Range streaming), `MatchHistoryStore`, `MatchReportEngine` (chấm điểm S–D theo 5 trục: Kinh tế, Đội hình, Trang bị, Lõi, Cân bằng), `MatchReviewClient` (SSE streaming theo timeline), **`HealthLog`** (`alive.json` + `powerMonitor` + API latency stats) và `RiotMatchSyncProvider` (tùy chọn). | Kết thúc trận giả lập tạo ra timeline + entry trong `match-history.json` + phiếu điểm S–D đầy đủ; video MP4 tua mượt qua `tft-rec://` khớp từng mốc timeline; `alive.json` phát hiện đúng trạng thái tắt ngang. |
| **4.8** | **`main-desktop-ui`** | Xây dựng giao diện chính React 19 + Tailwind CSS v4: Khám phá & Tự tạo đội hình (lưới hex 4×7), Flex Builder, Dàn trận đầu game, Thư viện Meta & Tier Lists, Lịch sử đấu & Báo cáo trận / Video Review, Trung tâm Cài đặt (4 tab + chọn `PerfMode` & `modelsDir`), Discord Rich Presence, Auto-updater & Diagnostics log export. | Kiểm thử E2E toàn bộ luồng từ đồng bộ Meta Sync → chọn/nhập mã đội hình ở app chính → ghim vào trận → nhận đủ gợi ý từ 12 overlay → kết thúc trận xem báo cáo S–D & phát lại MP4. |

---

## Xác nhận trước khi sang Giai đoạn 4

- Tài liệu đặc tả `APP_SPEC.md` hiện đã bao phủ đầy đủ **19 nhóm tính năng**, **8 schema dữ liệu chuẩn**, **Overwolf Electron + GEP + Overlay**, **Meta Sync (CommunityDragon + Riot TFT API Aggregator)**, **OnnxWorker (`.onnx` chuẩn) + Template tự sinh + WinRT OCR**, cùng toàn bộ **8 cơ chế ổn định vận hành & tối ưu hiệu năng**.
- **Lưu ý vận hành thực tế với Overwolf**: Để Overwolf GEP và Overwolf Native Overlay nạp gói (`gep`, `overlay`) khi chạy trực tiếp với client game thật, bạn cần điền **Overwolf Developer App UID** hợp lệ vào `package.json` (`overwolf.uid`).
- Bạn vui lòng cho biết **đường dẫn thư mục bạn muốn khởi tạo dự án mã nguồn mới** (ví dụ `D:\CoachingTFT-App` để tách riêng khỏi thư mục cài đặt gốc `D:\CoachingTFT`) để mình bắt đầu lập trình ngay **Module 4.1 (`core-domain`)**.
