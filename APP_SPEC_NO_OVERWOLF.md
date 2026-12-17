# Đặc tả Kiến trúc & Nghiệp vụ Ứng dụng Trợ lý TFT (`APP_SPEC_NO_OVERWOLF.md`)

> **Phạm vi & Định hướng**: Tài liệu đặc tả đầy đủ cho ứng dụng trợ lý Đấu Trường Chân Lý (TFT) phiên bản **độc lập hoàn toàn (No-Overwolf)**, không cần Overwolf App UID, không phụ thuộc server/API độc quyền của bên thứ ba và an toàn tuyệt đối với Riot Vanguard (100% read-only từ màn hình và API công khai; tuyệt đối không inject DLL, không đọc bộ nhớ tiến trình game).
>
> **Trọng tâm kỹ thuật**: Tái tạo đầy đủ 19 nhóm tính năng cốt lõi với trải nghiệm chuột không độ trễ (**Zero Input Lag**) nhờ kiến trúc **Electron thuần + Python Vision Sidecar (Event-Driven DXGI ROI Capture + Win32 `WM_INPUT` thụ động + ONNX thuần CPU ưu tiên thấp)**.

---

## Phần 1: Kiến trúc tổng thể & Tech Stack

### 1.1. Phân lớp công nghệ

| Lớp hệ thống | Tech Stack | Vai trò & Ràng buộc kỹ thuật bắt buộc |
| :--- | :--- | :--- |
| **Desktop Shell & Overlay Host** | **Electron (tiêu chuẩn) + `electron-vite` + TypeScript (`strict: true`)** | Quản lý cửa sổ chính, 12 cửa sổ overlay trong suốt không viền, phím tắt toàn cục, Auto-Borderless, giao thức phát lại `tft-rec://` và vòng đời Python Sidecar. **KHÔNG** cài `@overwolf/ow-electron` hay SDK Overwolf. |
| **UI & State** | **React 19 + Tailwind CSS v4 + Zustand + Zod** | Hỗ trợ song ngữ `vi`/`en`; giao tiếp Main $\leftrightarrow$ Renderer/Overlay đi qua **Typed IPC Contract** có xác thực Zod. **Cấm `backdrop-filter: blur()`** trên mọi cửa sổ overlay trong suốt. |
| **Vision Sidecar (`sidecar/`)** | **Python 3.11+ (`dxcam` + WGC/MSS fallback + OpenCV + NumPy + `onnxruntime` CPU + `websockets`)** | Chạy ở độ ưu tiên **`BELOW_NORMAL_PRIORITY_CLASS` (`0x00004000`)**. Giao tiếp với Electron Main qua WebSocket cục bộ `ws://127.0.0.1:<port>` kèm token phiên. Đóng gói dev bằng `.venv`, production bằng PyInstaller (`onedir`). |
| **AI & Nhận diện** | **`onnxruntime` (`CPUExecutionProvider`, `intra_op_num_threads=2`, `inter_op_num_threads=1`) + Digit Glyph Matcher + 24×24 Template Matcher + WinRT OCR** | **Tắt hoàn toàn DirectML GPU trong trận** để nhường 100% GPU cho game. Nạp model `.onnx` từ `modelsDir`; tự động fallback sang WinRT OCR nếu thiếu model, điểm tự tin thấp hoặc trùng icon. |
| **Meta Data & Persistence** | **CommunityDragon Static Sync + `RemoteJsonMetaProvider` + Local JSON (`userData`) + CLI `sync-riot-meta`** | **KHÔNG** gọi API của bên thứ ba độc quyền (CoachingTFT). Offline-first hoàn toàn với `meta-seed.json` và cache cục bộ; tách lớp `IMetaProvider` và `IAiProvider`. |

### 1.2. Sơ đồ kiến trúc tổng thể

```mermaid
flowchart TB
    subgraph Sidecar ["1. Python Vision Sidecar (BELOW_NORMAL Priority)"]
        RAW["Win32 WM_INPUT (RIDEV_INPUTSINK: D / F / Shop Click)"]
        HB["2Hz Tiny-ROI Heartbeat (Stage / Augment / Armory)"]
        DXGI["DXGI ROI Capture (dxcam -> WGC fallback)"]
        ORT["ONNX CPU-Only (2 threads): Augment Cls & Optional Shop Cls"]
        CV["Digit Glyph Matcher + 24x24 Item Template + Persistent WinRT OCR"]
        SPT["ShopPurchaseTracker + Confidence Verifier"]
        RAW --> DXGI
        HB --> DXGI
        DXGI --> ORT --> SPT
        DXGI --> CV --> SPT
    end

    subgraph Main ["2. Electron Main Process (Core & Orchestration)"]
        PM["SidecarProcessManager + ProcessMonitor + AutoBorderless"]
        WS["SidecarWsClient + ReplaySimulatorProvider"]
        META["IMetaProvider (CommunityDragon + Remote JSON + Local Seed)"]
        STATE["LiveMatchState Store + StageMemory + GamePhaseMachine"]
        STRAT["Pure Strategy Engine (Shop / Craft / Augment / Carousel / Armory / Flex / Balance / Streak / SetMechanics)"]
        SPT <-->|ws://127.0.0.1:port| WS
        PM --> WS
        META --> STATE
        WS --> STATE
        STATE --> STRAT
    end

    subgraph Analytics ["3. Analytics, Stability & Persistence"]
        REC["TimelineRecorder + Opt-in MP4 Recorder (tft-rec:// HTTP 206)"]
        HIST["MatchHistoryStore + MatchReportEngine (S-D) + Optional Riot match-v1"]
        CFG["ConfigStore + HealthLog (alive.json / powerMonitor / latency)"]
        STATE --> REC --> HIST
    end

    subgraph Presentation ["4. Presentation Layer (Typed IPC Bridge)"]
        MAINUI["Main Desktop SPA (Comps, Flex, Early, Meta, History/Review, Settings)"]
        OVM["OverlayWindowManager (Click-Through, HudLayout, CaptureGuard, IdleRelease, CompEchoGuard, SecondScreen)"]
        OV1["6 Core Overlays (Pinned Panel, Shop, Augment, Item Tray, Carousel, Armory)"]
        OV2["6 Tactical Overlays (Balance, Streak, Set Mechanics, AI Chat, Hotkey Reminder)"]
        STATE <--> MAINUI
        STRAT --> OVM
        OVM --> OV1
        OVM --> OV2
        HIST --> MAINUI
        CFG <--> MAINUI
        CFG --> OVM
    end
```

---

## Phần 2: Tầng Vision Sidecar (Thay thế Overwolf GEP & Chống trễ chuột)

### 2.1. Quy tắc bảo vệ cảm giác chuột (Zero Input Lag)

1. **Event-Driven Capture (Không quay 15–30 FPS liên tục)**:
   - **Heartbeat chậm `2 Hz` (`500ms`)**: chỉ cắt và kiểm tra các vùng ROI tí hon (~1% diện tích màn hình): ô vòng đấu (`Stage`), vùng nhận diện trạng thái xuất hiện của 3 thẻ Lõi (`2-1`, `3-2`, `4-2`), vùng nhận diện khung Đe/Rương trang bị và thanh máu/vàng.
   - **Kích hoạt thụ động bằng Win32 `WM_INPUT` (`RIDEV_INPUTSINK`)**: đăng ký nhận thông điệp thô bất đồng bộ cho phím `D` (Roll), phím `F` (Lên cấp) và sự kiện click chuột trái trong vùng tọa độ 5 ô cửa hàng $\rightarrow$ chờ `postClickDelayMs` (mặc định `100ms`) để animation lật thẻ kết thúc $\rightarrow$ chụp đúng **1 frame ROI** vùng Shop $\rightarrow$ nhận diện rồi nghỉ.
   - **Cấm tuyệt đối** `WH_MOUSE_LL`, `WH_KEYBOARD_LL` (Low-Level Global Hooks gây khựng chuột 1000Hz) và `desktopCapturer` 15 FPS liên tục.
2. **Smart Verification (Chụp bù có điều kiện)**:
   - Nếu lần chụp đầu đạt độ tự tin `>= 0.78` (với ONNX) hoặc 2 mẫu liên tiếp khớp nhau $\rightarrow$ chốt dữ liệu và dừng ngay.
   - Nếu `< 0.78` (đang giữa hiệu ứng lật thẻ) $\rightarrow$ chụp bù **tối đa 2 frame** cách nhau `100ms` rồi dừng hoặc chuyển sang WinRT OCR.
3. **Cách ly GPU & CPU**:
   - Sidecar gọi `SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS)` ngay khi khởi động.
   - `onnxruntime.InferenceSession` dùng duy nhất `["CPUExecutionProvider"]` với `intra_op_num_threads=2`, `inter_op_num_threads=1`.
   - Giải phóng buffer NumPy ngay sau mỗi lượt xử lý ROI; giới hạn bộ nhớ đệm để tránh rò rỉ RAM qua nhiều trận liên tiếp.
4. **Cơ chế hoạt động của `WinrtOcrWorker` (Persistent Hidden PowerShell)**:
   - Duy trì duy nhất **1 tiến trình PowerShell nền ẩn** (`windowsHide: true`, `-WindowStyle Hidden`) gọi `Windows.Media.Ocr.OcrEngine` offline.
   - Nhận ảnh crop siêu nhỏ (VD: dải tiêu đề thẻ lõi ~240×40 px đã chuyển ảnh xám tăng tương phản) qua `stdin` (base64/raw) trong RAM — tuyệt đối không tạo tiến trình mới mỗi vòng và không ghi file PNG tạm xuống ổ cứng.
   - Kiểm tra sẵn `OcrEngine.AvailableRecognizerLanguages` khi khởi động và báo trạng thái thiếu gói ngôn ngữ (`vi-VN` / `en-US`) về màn hình Cài đặt.

### 2.2. Hợp đồng Model ONNX đã train (`modelsDir`)

Sidecar đọc cấu hình từ thư mục `modelsDir` do người dùng chỉ định:

* **`tft_augment_cls.onnx` + `classes_augment_visual.txt` + `augment_visual_aliases.json` + `tft_augment_cls.meta.json`**:
  * Input tensor tên `input`, Static Shape `[1, 3, 224, 224]`, kiểu `float32`, thứ tự màu **`RGB`**, layout **`NCHW`**, chia `255.0` về dải **`[0.0, 1.0]`** (**KHÔNG** trừ ImageNet mean/std vì đã nhúng trong đồ thị ONNX).
  * Output tensor tên `probs`, shape `[1, numClasses]` đã qua **Softmax**.
  * Quy tắc quyết định:
    1. Lấy `idx = argmax(probs)`, `conf = probs[idx]`, `canonical = classes[idx]`.
    2. Tra `candidates = augment_visual_aliases[canonical]`.
    3. Nếu `conf >= 0.78` **và** `len(candidates) == 1` $\rightarrow$ chấp nhận kết quả ngay (`source: "onnx"`).
    4. Nếu `conf < 0.78` **hoặc** `len(candidates) > 1` (nhiều lõi dùng chung 1 icon) $\rightarrow$ cắt dải tiêu đề tên thẻ lõi, gọi `WinrtOcrWorker` + fuzzy matching (ưu tiên so khớp trong tập `candidates` nếu `conf >= 0.78`) để chốt chính xác.
* **`tft_shop_cls.onnx` (Tùy chọn)**:
  * Nếu tồn tại kèm `tft_shop_cls.meta.json` và `classes_shop.txt` trong `modelsDir`, dùng để phân loại trực tiếp chân dung 5 ô cửa hàng.
  * Nếu chưa có file model này $\rightarrow$ tự động dùng `WinrtOcrWorker` trên dải tên tướng ở góc dưới trái từng thẻ trong 5 ô cửa hàng kết hợp fuzzy match theo `StaticCatalog` (`vi`/`en`).
* **Nếu `modelsDir` trống hoặc thiếu file `.onnx`**: Sidecar không được crash; log cảnh báo rõ ràng và tự vận hành bằng `WinrtOcrWorker` + `ItemTemplateMatcher` + `DigitGlyphMatcher`.

### 2.3. Bảng tọa độ ROI chuẩn hóa (Baseline `1920×1080`, tỷ lệ `0.0..1.0`)

Mọi vùng cắt ROI được lưu trong `roi-profile.json` theo tọa độ chuẩn hóa `(x, y, w, h)` so với vùng hiển thị chuẩn 16:9 của cửa sổ game (tự xử lý pillarbox cho màn hình 21:9, letterbox cho 16:10, và nhân hệ số DPI `scaleFactor`), đồng thời cho phép người dùng hiệu chỉnh trực tiếp trong tab Cài đặt:

| Mã vùng ROI | Nội dung nhận diện | Tọa độ chuẩn hóa mặc định `(x, y, w, h)` | Phương pháp nhận diện |
| :--- | :--- | :--- | :--- |
| `stage_text` | Vòng đấu (VD: `2-1`, `3-2`) | `(0.398, 0.006, 0.045, 0.028)` | Digit Glyph Matching (`0-9`, `-`) |
| `player_gold` | Số vàng hiện có | `(0.448, 0.816, 0.036, 0.030)` | Digit Glyph Matching |
| `player_level` | Cấp độ hiện tại | `(0.138, 0.818, 0.032, 0.028)` | Digit Glyph Matching |
| `player_streak` | Biểu tượng & số chuỗi thắng/thua | `(0.486, 0.816, 0.028, 0.030)` | Color classify (cam/xanh) + Digit Glyph |
| `shop_reroll_btn` | Nút "Đổi lại" để hiệu chỉnh shop (`shop-locator`) | `(0.145, 0.908, 0.095, 0.048)` | Template Match căn bù lệch trục X/Y |
| `shop_slots[0..4]` | 5 thẻ cửa hàng (phần chân dung + dải tên dưới) | `x = 0.249 + i*0.1055`, `y = 0.858`, `w = 0.101`, `h = 0.132` | `tft_shop_cls.onnx` (nếu có) hoặc WinRT OCR dải tên |
| `augment_cards[0..2]` | 3 thẻ lõi: cắt riêng **ô vuông icon** + **dải tiêu đề** | Tâm X `[0.295, 0.500, 0.705]`; Icon vuông `y=0.335, s=0.088*H`; Tiêu đề `y=0.455, w=0.175, h=0.055` | `tft_augment_cls.onnx` trên ô vuông icon + OCR fallback trên dải tiêu đề |
| `item_bench[0..9]` | 10 ô hàng chờ trang bị bên trái | Dọc mép trái `x=0.145..0.195, y=0.585..0.790` (10 tọa độ tâm cố định) | Vector RGB chuẩn hóa `24×24` (template 32×32 inset 4) |
| `board_scan_area` | Khu vực bàn cờ dò trang bị trên tướng | `(0.220, 0.280, 0.560, 0.480)` | Dò pixel thanh máu xanh lá (`minGreen=140, minLead=70`) $\rightarrow$ 3 ô 24×24 dưới thanh máu |
| `armory_slots[0..7]` | Rương / Đe chọn trang bị (tối đa 8 ô) | Quét khung giữa màn hình `x=0.22..0.78, y=0.38..0.58` | Phát hiện ô khung đe + `ItemTemplateMatcher` 24×24 |
| `set_mechanic_counter` | Bộ đếm cơ chế mùa (VD: Bling `"103 / 150"`) | Vùng góc trái/trên cấu hình theo mùa | WinRT OCR + Digit Glyph (`bling-glyphs-v2.json`) |

### 2.4. Máy trạng thái `ShopPurchaseTracker` (Suy luận tướng đang sở hữu)

Vì không đọc trực tiếp mô hình 3D trên bàn cờ, hệ thống duy trì `ownedUnits: Record<championId, { count, stars, source }>` bằng quy tắc sau:
1. Sau khi chụp lại Shop do sự kiện click chuột vào ô `i` (hoặc vàng giảm giữa 2 lượt quét liên tiếp trong cùng 1 vòng):
   - Kiểm tra ô `i` trước đó chứa `championId` (giá `C`) và hiện tại đã chuyển sang trạng thái đã mua/trống (`sold: true`).
   - Nếu `goldDelta >= C` (hoặc chênh lệch khớp giá tướng và không phải do bấm `D` đổi lại tốn 2 vàng / `F` lên cấp tốn 4 vàng) $\rightarrow$ tăng `ownedUnits[championId].count += 1`.
   - Quy đổi số sao tự động: `count >= 9 -> 3★`, `count >= 3 -> 2★`, `count >= 1 -> 1★`.
2. **Đọc cột Tộc/Hệ (bổ trợ)** và **Chỉnh tay trực tiếp trên Pinned Panel**: người chơi có thể click trái/phải lên icon tướng trên bảng ghim để cộng/trừ nhanh bản thể hoặc nhấn nút `Reset sở hữu` nếu bị lệch sau vòng đi chợ hoặc mở hộp thưởng.
3. Khi kết thúc trận, nếu có cấu hình `RIOT_API_KEY`, `RiotMatchSyncProvider` kéo bàn cờ cuối trận & thứ hạng chính xác 100% từ `tft-match-v1` để bổ sung vào `MatchHistory` và `MatchReport`.

### 2.5. Giao thức WebSocket Sidecar $\leftrightarrow$ Electron Main

* Electron Main khởi chạy Python Sidecar kèm tham số CLI: `--port <ephemeral_port> --token <random_hex> --models-dir <path> --config <path> --parent-pid <electron_pid>` (hỗ trợ thêm cờ `--mock` cho kiểm thử offline).
* Sidecar tự kiểm tra `parent-pid` mỗi 5 giây; nếu tiến trình Electron Main chết đột ngột, Sidecar tự thoát ngay để không tạo tiến trình zombie.
* Toàn bộ thông điệp JSON đi qua WebSocket `ws://127.0.0.1:<port>?token=<token>` tuân thủ schema:

```json
{
  "$schema": "[https://json-schema.org/draft/2020-12/schema](https://json-schema.org/draft/2020-12/schema)",
  "title": "SidecarWsMessage",
  "type": "object",
  "required": ["type", "ts", "payload"],
  "properties": {
    "type": {
      "type": "string",
      "enum": [
        "hello",
        "state_full",
        "state_patch",
        "capture_prepare",
        "capture_done",
        "health_stats",
        "config_update",
        "roi_calibrate",
        "trigger_scan",
        "manual_owned_override",
        "shutdown",
        "error"
      ]
    },
    "ts": { "type": "integer" },
    "payload": { "type": "object" }
  }
}
```

> **Đồng bộ `CaptureGuard`**: Trước khi quét 3 thẻ lõi nâng cấp, Sidecar gửi `capture_prepare` (`{ zone: "augment_cards" }`), Electron Main đảm bảo mọi cửa sổ overlay giao với vùng `halfWidth: 0.56, top: 0.18..0.8` đang bật `setContentProtection(true)` (Windows 10 build $\ge 19041$) rồi phản hồi, không gây nháy mắt người.

---

## Phần 3: Lập bản đồ đầy đủ 19 tính năng & Luồng nghiệp vụ

### 3.1. Nhóm A — Cửa sổ chính (Main Desktop App — 7 tính năng)

| STT | Tên tính năng | Đầu vào | Logic xử lý | Kết quả hiển thị |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Duyệt & Tùy chỉnh Đội hình (Comps Explorer & Builder)** | Danh sách đội hình từ `IMetaProvider`, bộ lọc (tier, tên, tộc/hệ, tướng, lõi), kéo thả tướng/đồ vào bàn cờ 4×7. | Lọc/xếp hạng theo tier & tỷ lệ thắng/chọn; hợp nhất thay đổi của người dùng vào các giai đoạn Early/Mid/Final; lưu đội hình tùy chỉnh cục bộ và ghim lên Overlay. | Danh sách thẻ đội hình, lưới hex 4×7 trực quan, mốc tộc/hệ kích hoạt, trang bị chuẩn & thay thế, nút "Ghim vào trận". |
| 2 | **Công cụ Gợi ý Xoay bài (Flex Builder)** | Mảnh trang bị đang có, tướng đang cầm, lõi nâng cấp hoặc bộ lọc giai đoạn. | Tính điểm tương thích từng đội hình theo mảnh đồ có sẵn, đồ ghép được ngay và lõi phù hợp; tính tỷ lệ hoàn thành trang bị chủ lực/chống chịu. | Danh sách đội hình gợi ý sắp theo độ phù hợp, kèm bảng trang bị đề xuất theo từng giai đoạn. |
| 3 | **Dàn trận Đầu game (Early-Game Formations)** | Dữ liệu `earlyFormations` và các tướng 1–3 vàng đầu trận. | Nhóm khung đội hình giữ máu tốt giai đoạn Stage 2–3, ánh xạ tướng cầm đồ hộ cho chủ lực cuối trận và điều kiện chuyển bài. | Danh sách khung giữ máu (bàn cờ mẫu + tướng cầm đồ hộ + hướng xoay bài). |
| 4 | **Thư viện Meta & Tier Lists** | Dữ liệu meta mùa hiện tại (tướng, trang bị, lõi, ấn, bản vá cân bằng, cơ chế mùa). | Phân loại hạng `S/A/B/C`, thống kê tướng cầm đồ tốt nhất, bảng ghép trang bị 2 mảnh, điều kiện mở khóa tướng, bảng thưởng cơ chế mùa và lịch sử thay đổi meta. | Các trang tra cứu: Tướng, Trang bị, Bảng ghép đồ, Lõi TFT, Ấn, Cơ chế mùa, Cập nhật cân bằng. |
| 5 | **Lịch sử đấu, Thống kê & Match Report (S–D)** | Dữ liệu `match-timeline` mỗi trận + `match-history.json` (+ tùy chọn đồng bộ `tft-match-v1`). | **Insights**: gom 20/50/100 trận gần nhất, tính avg placement, top 4 rate, win rate, đội hình/chủ lực hay chơi.<br>**Match Report**: chấm điểm `0–100` quy đổi hạng `S` ($\ge 90$), `A` ($\ge 80$), `B` ($\ge 70$), `C` ($\ge 60$), `D` ($< 60$) trên 5 trục: *Kinh tế* (tỷ lệ giữ mốc lợi tức 40/50 vàng + tiến độ lên cấp theo mốc chuẩn `2-1` lv4 $\rightarrow$ `5-5` lv10 trừ phạt tiền chết), *Đội hình* (độ khớp khung + sao chủ lực), *Trang bị* (khớp đồ chuẩn), *Lõi* (hạng S/A/B/C), *Cân bằng công/thủ*. | Bảng lịch sử đấu, biểu đồ xu hướng 20/50/100 trận, phiếu điểm tổng kết trận S–D kèm mã nhận xét cụ thể (`dead-gold`, `level-late`, `on-plan`, `low-tank`, `bis-complete`). |
| 6 | **Ghi hình MP4 (Opt-in) & AI Match Review** | Luồng quay video MP4 cục bộ (**mặc định TẮT** để đảm bảo 0% tải GPU/FPS; chỉ chạy khi người dùng bật thủ công), timeline theo vòng, câu hỏi người dùng. | Lưu video MP4 vào `Videos/`; đăng ký custom privileged protocol **`tft-rec://video/<id>`** hỗ trợ HTTP `Range: bytes=...` trả `206 Partial Content` để tua mượt theo `videoSec`; gửi tóm tắt timeline + đội hình đích qua SSE (`IAiProvider`) và lưu cache vào `ai-reviews/`. | Trình phát lại trận đấu tua chính xác theo từng Round (`2-1`, `3-2`...), mốc sự kiện và khung phân tích/hỏi đáp AI. |
| 7 | **Trung tâm Cài đặt & Chẩn đoán hệ thống** | Tùy chọn bật/tắt 13 tính năng, 5 phím tắt, thanh trượt `overlayStyle`, đường dẫn `modelsDir`, nguồn `metaFeedUrl`, hiệu chỉnh ROI, chế độ Replay Simulator, Discord RPC, Auto-start. | Lưu vào `config.json`; tự chuyển game sang Borderless (`GameConfigManager`); kiểm tra trạng thái Python Sidecar, gói ngôn ngữ WinRT OCR (`vi-VN`/`en-US`), VC++ x64; ghi `HealthLog` (`alive.json` mỗi 20s + `powerMonitor` + độ trễ API `p50/p90/max`); xuất gói diagnostics log. | Trang Cài đặt 4 tab (*Công cụ trong trận*, *Phím tắt*, *Hiển thị & Vision*, *Chung & Chẩn đoán*) kèm nút chạy test với Replay Simulator ngay lập tức. |

### 3.2. Nhóm B — 12 Cửa sổ lớp phủ trong trận (In-game Overlays)

| STT | Tên tính năng | Đầu vào | Logic xử lý | Kết quả hiển thị |
| :-: | :--- | :--- | :--- | :--- |
| 8 | **Bảng ghim đội hình (`Alt+Q` — Pinned Panel)** | Đội hình đang ghim (meta hoặc tự tạo), mã Riot Team Planner từ clipboard, `LiveMatchState` (`stage`, `ownedUnits`, `player`), thao tác tìm/sửa bài. | Đồng bộ lưới hex 4×7; tự chuyển tab `Early/Mid/Late` theo `StageMemory` & `StageTabs`; đánh dấu tướng đã sở hữu (từ `ShopPurchaseTracker` + cho phép click chỉnh nhanh); import/copy mã Riot Team Planner (`02(?:[0-9a-f]{3}){10}TFTSet\d+`); lưu chỉnh sửa tạm vào `panel-edits.json` (TTL 4 giờ); né 5 vùng HUD (`HudLayout`); chặn echo 3 giây khi bỏ ghim (`CompEchoGuard`). | Cửa sổ 4 chế độ kích thước: `collapsed` (440×106), `expanded` (440×500), `picker`, `unitPicker` (1180×640) hiển thị khung bài, vị trí hex, đồ ưu tiên và tiến độ sở hữu. |
| 9 | **Gợi ý mua tướng Cửa hàng (Shop Overlay)** | 5 ô cửa hàng từ Sidecar (`shop[0..4]` đã căn theo `shop-locator`), `ownedUnits`, đội hình đang ghim (hoặc đội hình đầu game), cờ `shopSkipTwoStar`. | Khớp mã tướng cửa hàng (gồm các dạng biến thể như Lux/Nidalee/Sona) với tướng đội hình đích và bản thể đã sở hữu để ưu tiên lên 2★/3★; tôn trọng `shopSkipTwoStar` và điều kiện khóa đầu game (`earlyStageLock`). | Viền sáng & huy hiệu gợi ý xuyên chuột (`WS_EX_TRANSPARENT`) đặt chính xác lên 5 ô thẻ cửa hàng. |
| 10 | **Gợi ý chọn Lõi nâng cấp (Augment Overlay)** | 3 lõi nhận diện từ `tft_augment_cls.onnx` (+ WinRT OCR fallback); bảng xếp hạng lõi chung & theo đội hình ghim. | Tra cứu hạng `S/A/B/C` (ưu tiên `compTiers[pinnedCompId]`, fallback `globalTier`), kèm chỉ số `avgPlacement` và độ tin cậy; tự ẩn các overlay che khuất trong lúc chọn lõi (timeout 60s) và tự tắt nhãn khi đã chọn xong. | Nhãn hạng `S/A/B/C` gắn phía trên từng thẻ lõi trên màn hình chọn lõi. |
| 11 | **Khay ghép trang bị thông minh (`Alt+W` — Item Tray)** | Mảnh đồ hàng chờ (`itemBench`) + đồ trên tướng (`board` từ quét thanh máu xanh lá) + danh sách đồ cần của đội hình đích. | Loại bỏ trang bị tạm do *Găng Đạo Tặc* sinh ra (`withoutGlovesLoot`); đối chiếu mảnh đang có với công thức 2 mảnh của đồ còn thiếu; phân nhóm **Ghép được ngay** và **Thiếu 1 mảnh**. | Khay nổi hiển thị mảnh đồ hiện có, danh sách món ghép được ngay kèm icon tướng cầm đề xuất. |
| 12 | **Gợi ý Vòng đi chợ (Carousel Overlay)** | Trạng thái pha đi chợ (`phase: "carousel"`, timeout 90s), nhu cầu trang bị & Ấn của đội hình ghim. | Tính điểm ưu tiên mảnh đồ giúp hoàn thiện đồ chủ lực/chống chịu hoặc ghép Ấn còn thiếu; xếp thứ hạng mảnh tạo tác/xẻng/chảo. | Thẻ tóm tắt ưu tiên nhặt đặt tại vị trí lưu trong `carousel-card.json`, tự ẩn khi hết pha đi chợ. |
| 13 | **Gợi ý Đe / Rương chọn trang bị (Armory Overlay)** | Danh sách tối đa 8 lựa chọn trong rương/đe (`armoryChoices`), đồ hiện có, vai trò đội hình & cân bằng công/thủ. | Chuẩn hóa alias ID $\rightarrow$ chấm hạng `S/A/B/C` dựa trên: (1) khớp đồ chuẩn chủ lực/tank, (2) bù mảnh để ghép món lớn ngay, (3) bù Ấn còn thiếu, (4) thưởng điểm cân bằng công/thủ (`BALANCE_BONUS`), tránh gợi ý trùng hiệu ứng `isUnique` đang có. | Huy hiệu hạng `S/A/B/C` kèm tối đa 3 icon tướng cầm phù hợp nhất dưới mỗi lựa chọn trong đe/rương. |
| 14 | **Chế độ Xoay bài tự động (Auto Flex Mode)** | Từ Stage `3-2` trở đi: toàn bộ trang bị đã ghép + mảnh đang có + các lõi đã chọn + kho đội hình meta. | Chấm điểm toàn bộ đội hình theo công thức: **75% tương thích Trang bị** (`55%` đồ hoàn chỉnh + `30%` đồ ghép được ngay + `15%` mảnh lẻ) + **25% tương thích Lõi** (`S=1.0, A=0.75, B=0.5, C=0.25`); chỉ đề xuất chuyển bài khi đội hình mới vượt tối thiểu `SWITCH_MARGIN = 8` điểm và ổn định qua nhiều chu kỳ. | Thông báo đề xuất xoay bài kèm nút chuyển nhanh trên Pinned Panel (hoặc tự cập nhật khi bật Auto Flex). |
| 15 | **Thanh Cân bằng Công / Thủ (Team Balance Bar)** | Tướng đang có (từ `ownedUnits` / đội hình đích đang đồng bộ + chỉ số `combat-stats.json` + vai trò `Tank/Fighter/Caster/...`) và trang bị đã lắp. | Tính `tankShare`: `Tank = 1.0`, `Fighter = 0.5`, còn lại `= 0` kết hợp chỉ số HP/Giáp/Kháng phép và món đồ thủ/công; so với ngưỡng lý tưởng **`50% ± 15%`** (yêu cầu $\ge 3$ tướng). | Thanh đo gọn phía trên cửa hàng hiển thị tỷ lệ Thủ vs Công và lời khuyên ngắn ("Thiếu tank", "Thiếu sát thương", "Cân bằng"). |
| 16 | **Cảnh báo Chuỗi thắng/thua (Streak Alert)** | `stage` và `winStreak` / `lossStreak` đọc từ HUD. | Kiểm tra quy tắc chuỗi quan trọng (VD: ở vòng `2-6` nếu đang chuỗi thua 4 trận liên tiếp trước vòng người đá/vòng kế). | Thanh thông báo nổi phía trên màn hình nhắc giữ chuỗi hoặc điều chỉnh bàn cờ. |
| 17 | **Bộ trợ lý Cơ chế mùa (`Alt+E` — Set Mechanics)** | `ownedUnits`, lõi hiện tại, `setMechanicCounters` (WinRT OCR/Glyph) và dữ liệu mùa (`unlock`, `rewards`, `hyperpop`, `collab`). | • **Unlock**: theo dõi tiến độ mở khóa tướng đặc biệt (VD: đủ mốc sao tộc/hệ) và hiển thị công thức dạng hình.<br>• **Reward**: đọc bộ đếm điểm (VD: Bling `"103 / 150"`) đối chiếu bảng mốc quà.<br>• **Hyperpop**: tính cấp độ theo ngưỡng `hyperpopThresholds`.<br>• **Collab**: tự sinh đội hình Collab hợp lệ theo cấp `7/8/9` tối ưu mốc tộc/hệ. | Nhóm nút icon nổi kéo thả được (`icon-positions.json`), bấm mở popup chi tiết tiến độ/mốc quà/đội hình gợi ý. |
| 18 | **Trợ lý AI Chat trong trận (`Alt+A` — AI Chat Overlay)** | Câu hỏi người dùng (tối đa 1000 ký tự) + ngữ cảnh `LiveMatchState` & đội hình ghim hiện tại. | Đóng gói ngữ cảnh trận gửi tới `IAiProvider` (SSE stream cấu hình URL/API Key trong Settings), nhận từng chunk phản hồi thời gian thực và lưu hội thoại vào `ai-chat.json`. | Cửa sổ chat nổi gọn trong game trả lời trực tiếp câu hỏi chiến thuật ngay giữa trận. |
| 19 | **Thanh nhắc phím tắt & Trạng thái (Hotkey Reminder)** | Danh sách 5 phím tắt đang bật (`hotkeys.json`) và thông báo nhanh (VD: đã kết nối Sidecar, đã kích hoạt Flex). | Hiện nhẹ ở mép trên khi vào trận hoặc khi có thông báo trạng thái, tự động ẩn sau **8–9 giây**. | Dải pill nhắc `Alt+Q`, `Alt+W`, `Alt+A`, `Alt+E`, `Alt+C` và thông báo ngắn. |

---

## Phần 4: Quản lý dữ liệu & 8 JSON Schema chuẩn (Draft 2020-12)

### 4.1. Cấu trúc thư mục lưu trữ cục bộ (`app.getPath("userData")`)

* **Cấu hình & sức khỏe hệ thống**: `config.json`, `hotkeys.json`, `overlay-style.json`, `roi-profile.json`, `alive.json`, `logs/`.
* **Trạng thái overlay & phiên trận**: `pinned-panel.json`, `panel-edits.json` (tự hết hạn TTL 4 giờ), `item-tray.json`, `augment-slots.json`, `carousel-card.json`, `icon-positions.json`, `ai-chat.json`, `bling-glyphs-v2.json`.
* **Dữ liệu Meta cache**: `meta-cache/static-catalog.json`, `meta-cache/meta-snapshot.json`, `meta-cache/item-templates.bin`.
* **Lịch sử & phân tích trận**: `match-history.json`, `timelines/<matchId>.json`, `ai-reviews/<matchId>.json`, `recordings.json`, `Videos/`.
* **Dữ liệu tĩnh mặc định đóng gói trong app (`resources/data/`)**: `meta-seed.json`, `combat-stats.json`, `set-mechanics-seed.json`, `bling-glyphs-seed.json`, `shop-locator-seed.json`.

### 4.2. 8 JSON Schema chuẩn hóa (Nguồn chân lý cho Zod & TypeScript)

#### 1. `ChampionSchema` (`champions.json`)
```json
{
  "$schema": "[https://json-schema.org/draft/2020-12/schema](https://json-schema.org/draft/2020-12/schema)",
  "title": "Champion",
  "type": "object",
  "required": ["id", "name", "cost", "traits", "role", "stats"],
  "properties": {
    "id": { "type": "string", "description": "Mã chuẩn hóa, VD: TFT14_Ahri" },
    "gameKeys": { "type": "array", "items": { "type": "string" }, "description": "Các mã/alias nhận từ OCR, CV hoặc Riot API" },
    "name": { "type": "object", "required": ["vi", "en"], "properties": { "vi": { "type": "string" }, "en": { "type": "string" } } },
    "cost": { "type": "integer", "minimum": 1, "maximum": 7 },
    "traits": { "type": "array", "items": { "type": "string" } },
    "role": { "type": "string", "enum": ["Tank", "Fighter", "Caster", "Marksman", "Assassin", "Specialist"] },
    "damageType": { "type": "string", "enum": ["physical", "magic", "hybrid"] },
    "range": { "type": "integer", "minimum": 1 },
    "iconUrl": { "type": ["string", "null"] },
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
  "$schema": "[https://json-schema.org/draft/2020-12/schema](https://json-schema.org/draft/2020-12/schema)",
  "title": "Trait",
  "type": "object",
  "required": ["id", "name", "type", "breakpoints"],
  "properties": {
    "id": { "type": "string" },
    "name": { "type": "object", "required": ["vi", "en"], "properties": { "vi": { "type": "string" }, "en": { "type": "string" } } },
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
  "$schema": "[https://json-schema.org/draft/2020-12/schema](https://json-schema.org/draft/2020-12/schema)",
  "title": "Item",
  "type": "object",
  "required": ["id", "name", "category"],
  "properties": {
    "id": { "type": "string", "description": "VD: TFT_Item_GuinsoosRageblade" },
    "aliases": { "type": "array", "items": { "type": "string" } },
    "name": { "type": "object", "required": ["vi", "en"], "properties": { "vi": { "type": "string" }, "en": { "type": "string" } } },
    "category": { "type": "string", "enum": ["component", "completed", "emblem", "radiant", "artifact", "consumable", "support"] },
    "composition": {
      "type": "array",
      "minItems": 2,
      "maxItems": 2,
      "items": { "type": "string" }
    },
    "isUnique": { "type": "boolean", "default": false },
    "traitGranted": { "type": ["string", "null"] },
    "iconUrl": { "type": ["string", "null"] },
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
  "$schema": "[https://json-schema.org/draft/2020-12/schema](https://json-schema.org/draft/2020-12/schema)",
  "title": "Augment",
  "type": "object",
  "required": ["id", "name", "rarity", "globalTier"],
  "properties": {
    "id": { "type": "string", "description": "VD: TFT_Augment_BigGrabBag" },
    "aliases": { "type": "array", "items": { "type": "string" } },
    "name": { "type": "object", "required": ["vi", "en"], "properties": { "vi": { "type": "string" }, "en": { "type": "string" } } },
    "rarity": { "type": "string", "enum": ["silver", "gold", "prismatic"] },
    "globalTier": { "type": "string", "enum": ["S", "A", "B", "C"] },
    "compTiers": {
      "type": "object",
      "additionalProperties": { "type": "string", "enum": ["S", "A", "B", "C"] }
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
  "$schema": "[https://json-schema.org/draft/2020-12/schema](https://json-schema.org/draft/2020-12/schema)",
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

#### 6. `LiveMatchStateSchema` (Trạng thái trận thời gian thực — hỗ trợ Vision & Simulator)
```json
{
  "$schema": "[https://json-schema.org/draft/2020-12/schema](https://json-schema.org/draft/2020-12/schema)",
  "title": "LiveMatchState",
  "type": "object",
  "required": ["inMatch", "phase", "stage", "player", "board", "bench", "ownedUnits", "shop", "itemBench", "augments"],
  "properties": {
    "inMatch": { "type": "boolean" },
    "gameMode": { "type": "string", "enum": ["standard", "hyperroll", "doubleup", "pbe", "unknown"] },
    "phase": { "type": "string", "enum": ["idle", "planning", "combat", "augment_pick", "carousel", "armory_pick", "ended"] },
    "stage": { "type": "string", "pattern": "^\\d+-\\d+$" },
    "player": {
      "type": "object",
      "properties": {
        "level": { "type": "integer", "minimum": 1, "maximum": 10 },
        "gold": { "type": "integer", "minimum": 0 },
        "hp": { "type": "integer", "minimum": 0, "maximum": 100 },
        "winStreak": { "type": "integer", "minimum": 0 },
        "lossStreak": { "type": "integer", "minimum": 0 }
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
    "ownedUnits": {
      "type": "object",
      "additionalProperties": {
        "type": "object",
        "required": ["count", "stars", "source"],
        "properties": {
          "count": { "type": "integer", "minimum": 0 },
          "stars": { "type": "integer", "minimum": 0, "maximum": 3 },
          "source": { "type": "string", "enum": ["shop_tracker", "manual", "simulator"] }
        }
      }
    },
    "shop": {
      "type": "array",
      "maxItems": 5,
      "items": {
        "type": "object",
        "properties": {
          "slotIndex": { "type": "integer", "minimum": 0, "maximum": 4 },
          "championId": { "type": ["string", "null"] },
          "sold": { "type": "boolean" },
          "confidence": { "type": "number", "minimum": 0, "maximum": 1 }
        }
      }
    },
    "itemBench": {
      "type": "array",
      "items": { "type": "object", "properties": { "itemId": { "type": "string" }, "count": { "type": "integer", "minimum": 1 } } }
    },
    "augments": {
      "type": "object",
      "properties": {
        "picked": { "type": "array", "items": { "type": "string" } },
        "offered": {
          "type": "array",
          "maxItems": 3,
          "items": {
            "type": "object",
            "required": ["augmentId", "confidence", "source"],
            "properties": {
              "augmentId": { "type": "string" },
              "confidence": { "type": "number", "minimum": 0, "maximum": 1 },
              "source": { "type": "string", "enum": ["onnx", "ocr", "simulator"] }
            }
          }
        }
      }
    },
    "armoryChoices": { "type": "array", "maxItems": 8, "items": { "type": "string" } },
    "setMechanicCounters": { "type": "object", "additionalProperties": { "type": "number" } },
    "visionMeta": {
      "type": "object",
      "properties": {
        "connected": { "type": "boolean" },
        "captureBackend": { "type": "string", "enum": ["dxcam", "wgc", "mss", "mock", "simulator"] },
        "lastScanMs": { "type": "number" },
        "lastTrigger": { "type": "string" }
      }
    }
  }
}
```

#### 7. `MatchTimelineAndReportSchema` (Lịch sử, Timeline & Phiếu điểm S–D)
```json
{
  "$schema": "[https://json-schema.org/draft/2020-12/schema](https://json-schema.org/draft/2020-12/schema)",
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
        "finalBoard": { "type": "array", "items": { "type": "object" } },
        "dataSource": { "type": "string", "enum": ["timeline", "riot_match_v1"] }
      }
    },
    "report": {
      "type": "object",
      "properties": {
        "overallScore": { "type": "number", "minimum": 0, "maximum": 100 },
        "overallGrade": { "type": "string", "enum": ["S", "A", "B", "C", "D"] },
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
        "grade": { "type": ["string", "null"], "enum": ["S", "A", "B", "C", "D", null] },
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
  "$schema": "[https://json-schema.org/draft/2020-12/schema](https://json-schema.org/draft/2020-12/schema)",
  "title": "AppConfig",
  "type": "object",
  "properties": {
    "language": { "type": "string", "enum": ["vi", "en"], "default": "vi" },
    "launchAtLogin": { "type": "boolean", "default": false },
    "hideMainInGame": { "type": "boolean", "default": true },
    "discordRpcEnabled": { "type": "boolean", "default": true },
    "autoMatchReport": { "type": "boolean", "default": true },
    "modelsDir": { "type": "string", "default": "./models" },
    "metaFeedUrl": { "type": "string", "default": "" },
    "aiProvider": {
      "type": "object",
      "properties": {
        "endpointUrl": { "type": "string", "default": "" },
        "model": { "type": "string", "default": "" },
        "apiKey": { "type": "string", "default": "" }
      }
    },
    "vision": {
      "type": "object",
      "properties": {
        "enabled": { "type": "boolean", "default": true },
        "captureBackend": { "type": "string", "enum": ["dxcam", "wgc", "mss"], "default": "dxcam" },
        "heartbeatMs": { "type": "integer", "minimum": 250, "maximum": 2000, "default": 500 },
        "postClickDelayMs": { "type": "integer", "minimum": 50, "maximum": 300, "default": 100 },
        "augmentConfThreshold": { "type": "number", "minimum": 0.5, "maximum": 0.99, "default": 0.78 },
        "onnxThreads": { "type": "integer", "minimum": 1, "maximum": 4, "default": 2 }
      }
    },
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
        "fps": { "type": "integer", "default": 24 },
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

## Phần 5: Các cơ chế vận hành & ổn định hệ thống (Bắt buộc)

1. **Auto-Borderless (`GameConfigManager`)**:
   - Quét tiến trình `TFTClient-Win64-Shipping.exe` và `League of Legends.exe` (qua `tasklist` / Win32 API).
   - Luôn sao lưu `.bak` trước khi sửa và **chặn ghi** khi game đang chạy:
     - Client LoL/TFT cũ: `Config\game.cfg` $\rightarrow$ `WindowMode=2`.
     - Client TFT mới: `%LOCALAPPDATA%\TFT\Saved\Config\WindowsClient\GameUserSettings.ini` $\rightarrow$ `FullscreenMode=1`, `LastConfirmedFullscreenMode=1`, `PreferredFullscreenMode=1`.
2. **`SecondScreenManager`**: khi phát hiện vào trận (`hideMainInGame = true`), nếu có $\ge 2$ màn hình thì chuyển cửa sổ chính sang màn hình phụ (căn tối đa **96% `workArea`**); nếu chỉ có 1 màn hình thì thu nhỏ xuống thanh tác vụ; tự khôi phục vị trí cũ khi thoát trận.
3. **`GameAreaScaler` & `HudLayout`**: chuẩn hóa tọa độ phần trăm theo khung `1920×1080`, hỗ trợ đa màn hình & DPI `scaleFactor`, định nghĩa sẵn 5 vùng HUD cố định (bảng điểm phải, nút hệ thống, thanh vòng đấu trên, tộc/hệ trái, cửa hàng dưới) để vị trí mặc định của các overlay không che mất giao diện TFT.
4. **`CaptureGuard`**: chỉ bảo vệ vùng giao nhau với khu vực 3 thẻ lõi (`halfWidth: 0.56, top: 0.18..0.8`) bằng `setContentProtection(true)` trên Windows 10 build $\ge 19041$ khi Sidecar báo `capture_prepare`, tránh làm nháy overlay.
5. **`IdleRelease`**: tự hủy các cửa sổ overlay ẩn để giải phóng RAM sau **120 giây** khi đã thoát trận hoặc sau **30 giây** khi bị ẩn trong trận, tự dựng lại tức thì khi người dùng gọi lại.
6. **`CompEchoGuard`**: sau khi người chơi bỏ ghim đội hình trực tiếp trên Pinned Panel, kích hoạt cửa sổ chặn **3 giây** để bỏ qua gói đồng bộ cũ gửi lại từ cửa sổ chính.
7. **`StageMemory` & `StageTabs`**: khi OCR ô `Stage` bị che tạm thời, suy luận Stage tối thiểu từ cấp độ hiện tại (`lv5 -> Stage 2`, `lv6 -> Stage 3`, `lv8 -> Stage 4`) để tự chuyển tab `Early / Mid / Late` chính xác.
8. **`HealthLog` & Diagnostics**: ghi heartbeat `alive.json` mỗi **20 giây** + lắng nghe `powerMonitor` (`suspend`/`resume`/`shutdown`) để phát hiện tắt ngang ở phiên trước; thống kê độ trễ mạng (`p50`/`p90`/`max`); kiểm tra sớm gói ngôn ngữ WinRT OCR (`vi-VN`/`en-US`) và VC++ x64 cho `onnxruntime`.

---

## Phần 6: Lộ trình triển khai 8 Module độc lập (`M1` $\rightarrow$ `M8`)

| Module | Tên | Phạm vi & Sản phẩm đầu ra | Tiêu chí nghiệm thu (Verification Gate) |
| :-: | :--- | :--- | :--- |
| **M1** | `core-domain` | Pure TypeScript: 8 Zod schemas + `SidecarWsMessage` schema, `StaticCatalog`, `IMetaProvider` (`CommunityDragonStaticProvider` + `RemoteJsonMetaProvider` + `meta-seed.json`), CLI `scripts/sync-riot-meta.ts`, script `scripts/build-item-templates.ts` (tạo vector RGB 24×24 từ icon CDragon), `ConfigStore`, i18n `vi`/`en`. | `npm run typecheck` (0 lỗi); `vitest` pass 100% validate 8 schema, resolve alias, ghép đồ 2 mảnh, tải/fallback `IMetaProvider`. |
| **M2** | `vision-sidecar` (Python) | Thư mục `sidecar/`: `priority.py` (`BELOW_NORMAL_PRIORITY_CLASS`), `capture.py` (DXGI `dxcam` ROI + WGC/MSS fallback), `raw_input.py` (Win32 `WM_INPUT` + `RIDEV_INPUTSINK`, cấm `WH_MOUSE_LL`), `onnx_augment.py` (CPU 2 threads, khớp `tft_augment_cls.meta.json` + `augment_visual_aliases.json`), `digit_glyph.py`, `item_template.py` (24×24 + dò thanh máu `minGreen=140, minLead=70`), `winrt_ocr.py` (persistent hidden PS + kiểm tra gói ngôn ngữ), `shop_tracker.py`, `ws_server.py` (token + parent-pid watchdog + `--mock`). | `pytest sidecar/tests` pass 100% trên ảnh fixtures/synthetic; verify chạy mượt không crash khi thiếu file `.onnx`; verify `--mock` phát chuẩn `LiveMatchState` qua WebSocket; xác nhận tĩnh không tồn tại `WH_MOUSE_LL`/`WH_KEYBOARD_LL`. |
| **M3** | `game-bridge` (Electron Main) | `SidecarProcessManager` (spawn, auto-restart có backoff, tắt sạch khi exit), `SidecarWsClient`, `ProcessMonitor` & `GameConfigManager` (Auto-Borderless có `.bak` & chặn ghi khi game chạy), `StageMemory`, `GamePhaseMachine` (timeout 60s lõi / 90s đi chợ), `ReplaySimulatorProvider` (kịch bản 1 trận hoàn chỉnh đủ mọi pha để test offline). | `vitest` verify `ReplaySimulatorProvider` phát đủ vòng đời trận, `StageMemory` suy luận đúng, `AutoBorderless` tạo `.bak` & chặn ghi khi mock game đang chạy. |
| **M4** | `strategy-engine` | 100% pure TypeScript: `craftEngine` (`withoutGlovesLoot`), `shopSuggestEngine` (`shopSkipTwoStar`, biến thể tướng, `earlyStageLock`), `armoryCarouselEngine` (`BALANCE_BONUS`, tránh trùng `isUnique`), `teamBalanceEngine` (`tankShare` mục tiêu `50%±15%`), `earlyGuideEngine`, `flexEngine` (75%/25%, `SWITCH_MARGIN=8`), `streakEngine`, `setMechanicsEngine` (Unlock/Reward/Hyperpop/Collab lv7-9). | `vitest` deterministic 100% bao phủ toàn bộ công thức & edge case. |
| **M5** | `overlay-runtime` | `OverlayWindowManager` (Electron frameless transparent click-through `WS_EX_TRANSPARENT`, cấm `backdrop-filter: blur`), `GameAreaScaler` (1920×1080 + DPI), `HudLayout` (5 vùng HUD), `SecondScreenManager` (96% workArea / thu nhỏ), `GlobalHotkeyManager` (5 phím + chống trùng + suspend), `OverlayStyleManager`, `CaptureGuard` (`setContentProtection` đồng bộ `capture_prepare`), `IdleRelease` (120s/30s), `CompEchoGuard` (3s). | `vitest` + khởi chạy kiểm thử mở đồng thời nhiều overlay không cướp focus, xuyên chuột chuẩn, `IdleRelease` thu hồi đúng hạn và `CompEchoGuard` chặn đúng echo 3s. |
| **M6** | `core-overlays` | 6 overlay cốt lõi: **Pinned Comp Panel (`Alt+Q`)** (4 kích thước, `StageTabs`, import/copy mã Riot Team Planner, `panel-edits.json` TTL 4h, chỉnh nhanh `ownedUnits`), **Shop Overlay**, **Augment Overlay**, **Item Tray (`Alt+W`)**, **Carousel Overlay**, **Armory Overlay**. | Chạy với `ReplaySimulatorProvider`: nhập mã Riot Team Planner, tự chuyển tab Early/Mid/Late, sáng đúng 5 ô shop, hiện đúng hạng S–C trên 3 thẻ lõi, khay đồ tính đúng ghép ngay/thiếu 1 mảnh, đi chợ & đe hiện đúng gợi ý. |
| **M7** | `tactical-overlays` & `match-analytics` | 6 overlay bổ trợ (**Team Balance Bar**, **Streak Alert**, **Set Mechanics `Alt+E`**, **AI Chat `Alt+A`** SSE, **Hotkey Reminder** 8–9s) + `TimelineRecorder`, `MatchHistoryStore` (20/50/100 trận), `MatchReportEngine` (S–D 5 trục + mã nhận xét), `RiotMatchSyncProvider` (tùy chọn), `Mp4VideoRecorder` (opt-in) + **`tft-rec://`** (HTTP `206 Partial Content`), `HealthLog` (`alive.json` 20s + `powerMonitor` + latency `p50/p90/max`). | Kết thúc trận giả lập tạo đủ `match-history.json` + timeline + phiếu điểm S–D 5 trục; test unit `tft-rec://` trả đúng `206 Partial Content`; `alive.json` phát hiện đúng trạng thái tắt ngang. |
| **M8** | `main-desktop-ui` | React 19 + Tailwind CSS v4 SPA: Comps Explorer & Hex Builder 4×7, Flex Builder, Early Formations, Meta & Tier Lists, Match History & Report / Video Review, Settings 4 tab (cấu hình `modelsDir`, kiểm tra Sidecar/OCR, hiệu chỉnh ROI, nút Auto-Borderless, bật/tắt Replay Simulator, xuất Diagnostics), Discord RPC. | `npm run typecheck && npm run test && npm run build` + `pytest sidecar/tests` đều xanh 100%; kiểm thử E2E đủ luồng từ chọn đội hình $\rightarrow$ ghim $\rightarrow$ 12 overlay chạy với Simulator $\rightarrow$ xem Match Report S–D. |
