# TASK PROMPT: Tái cấu trúc & Nâng cấp TFTCoat (Vision TFTSense + Khung Kiến trúc 2 Model AI)

## 1. Vai trò & Mục tiêu

Bạn là **Principal Systems & AI Engineer** làm việc tại thư mục gốc của repository **TFTCoat**. Nhiệm vụ của bạn là **tái cấu trúc và nâng cấp TFTCoat** theo hướng gọn nhẹ, ổn định, triệt tiêu bug OCR và sẵn sàng cho kiến trúc **2 Model AI phối hợp**:

1. **Model Local (ONNX CPU — LightGBM / MLP / DeepSets)**: Phản xạ tức thì trên máy (`< 5 ms`, offline, `CPUExecutionProvider`, `2 threads`) để phân tích thế trận và chốt lối chơi (*Macro Gameplan* + *Comp/Pivot Score*).
2. **Gemini API**: Phân tích chuyên sâu, giải thích chiến thuật và hỏi đáp/tổng kết trận có kiểm soát.

> **YÊU CẦU ĐẶC BIỆT (QUAN TRỌNG):**
>
> * **ĐỂ TRỐNG phần lõi suy luận thật của Model Local (`.onnx` mới) và phần gọi mạng thật của Gemini API.**
> * Thay vào đó, hãy xây dựng **đầy đủ Interface, Schema (Zod), Feature Builder bất biến theo mùa, Orchestrator, cơ chế Fallback/Rate-Guard và Adapter chờ sẵn (No-Op / Placeholder Provider)** để ứng dụng vẫn chạy hoàn chỉnh, vượt qua toàn bộ test, và tôi chỉ cần thả file `.onnx` (sau khi train xong) + cấu hình Gemini API là chạy ngay mà không phải sửa lại kiến trúc.

---

## 2. Những điểm mạnh của TFTCoat HIỆN TẠI bắt buộc giữ lại

Không được phá bỏ hoặc làm suy yếu các bất biến kiến trúc đang hoạt động tốt:

* **An toàn & Zero Input Lag**: Không dùng Overwolf, không đọc RAM, không inject DLL, không dùng hook `WH_MOUSE_LL` / `WH_KEYBOARD_LL`. Giữ `BELOW_NORMAL_PRIORITY_CLASS` cho Python Sidecar, `WM_INPUT` (`RIDEV_INPUTSINK`), `DxgiRoiCapture` (`dxcam` + `mss` fallback) và `setContentProtection(true)` trên mọi cửa sổ overlay.
* **Nhận diện Lõi nâng cấp**: Giữ nguyên pipeline `models/tft_augment_cls.onnx` (`OnnxAugmentClassifier`, 320 lớp, 2-scale crop, shimmer fallback, alias nhóm lõi).
* **Pure TS Core & Typed Contract**: Giữ `src/core-domain/`, `src/strategy-engine/` thuần TypeScript (không import Electron/React/DOM) và kiểm định toàn bộ IPC/WS bằng Zod.
* **Meta & Dữ liệu mùa**: Giữ `meta-crawler/`, `data/meta-snapshot.json`, `StaticCatalog` và `CompositeMetaProvider` (offline-first).
* **Neo trận & Tự ẩn**: Giữ cơ chế neo trận 3 tầng (`anchorState`), tự ẩn khi Alt+Tab (`gameForeground`) và tự rời trận khi mất HUD (`12s / 10 ticks`).

---

## 3. Các hạng mục nâng cấp & tái cấu trúc bắt buộc

### Hạng mục A — Thay thế WinRT OCR bằng luồng quét 2D kiểu TFTSense (`sidecar/src/`)

Mục tiêu: **Loại bỏ hoàn toàn sự phụ thuộc vào `PersistentWinrtOcrWorker` trong vòng lặp trận đấu** để chấm dứt bug treo/rò rỉ PowerShell và hạ độ trễ xuống mức mili-giây.

1. **Cập nhật chuẩn ROI Mùa 19 (`1920×1080`, chuẩn hóa `[0..1]`)**:

   * `stage_round`: `x: 0.394792, y: 0.003704, w: 0.021875, h: 0.025926`
   * `gold`: `x: 0.530208, y: 0.818519, w: 0.022917, h: 0.025926`
   * `level`: `x: 0.202083, y: 0.816667, w: 0.014583, h: 0.024074`
   * `xp`: `x: 0.240625, y: 0.818519, w: 0.027083, h: 0.022222` *(nếu mờ/thiếu dấu `/` thì trả `None`, tuyệt đối không đẩy số rác)*
   * `streak`: `x: 0.590104, y: 0.812963, w: 0.017188, h: 0.024074`
   * `hp_list`: `x: 0.9, y: 0.160185, w: 0.090104, h: 0.62963`
   * `shop_slot_1..5`: `x = 0.286458 + i*0.105208, y: 0.859259, w: 0.098958, h: 0.134259`
   * `shop_art_1..5` *(ô vuông căn phải `113×110 px`, loại bỏ nền cảnh bên trái)*: `x = 0.325 + i*0.105208, y: 0.861111, w: 0.058854, h: 0.101852`
   * `shop_cost_1..5`: `x = 0.376042 + i*0.105208, y: 0.968519, w: 0.009375, h: 0.022222`
   * `item_bench_1..10`: `x: 0.00625, y: 0.243519 + 0.05*i, w: 0.020833, h: 0.037037` *(áp dụng **inset 12%** tránh viền vàng)*
   * *Lưu ý*: Không chép đè ROI Lõi nâng cấp cũ của TFTSense; giữ chuẩn ROI Lõi của TFTCoat.

2. **Đọc số HUD & Giá Shop bằng Bitmap Template (`digit_glyph.py`)**:

   * Đọc `stage_round`, `gold`, `level`, `xp`, `streak`, `shop_cost_1..5` bằng so khớp bitmap (`0..9`, `-`) hoàn toàn trên CPU/NumPy.
   * Hỗ trợ chế độ cấu hình ngôn ngữ client (`en` / `vi`): mặc định tắt `PersistentWinrtOcrWorker` trong vòng lặp trận; chỉ giữ móc nối dự phòng có thể tắt hẳn nếu người dùng chạy Client Tiếng Anh.

3. **Nhận diện Shop bằng `shop_art_1..5` + Gutter Gate (`11 px`)**:

   * Thêm bước **Shop-Strip Gutter Gate**: kiểm tra biên sáng cạnh trái thẻ và khe tối `11 px` giữa 5 ô Shop trước khi nhận diện. Nếu người chơi mở `Esc` hoặc bảng bị che thì bỏ qua frame đó.
   * So khớp ô vuông căn phải `shop_art_1..5` với thư viện *themed tile* mùa 19 (không phụ thuộc ngôn ngữ game), kết hợp đối chiếu `shop_cost_1..5`.

4. **Temporal Persistence (`2-tick hold`)**:

   * Trong `sidecar/src/ws_server.py` (hoặc bộ fusion riêng), nếu 1 ô Shop/Gold/Stage đột ngột trả về `None` trong 1–2 tick ngắn khi bối cảnh chưa đổi, giữ nguyên giá trị hợp lệ gần nhất để chống nhấp nháy.
   * Gắn trường độ tin cậy (`confidence` / `needsSync`) vào dữ liệu bàn cờ để sẵn sàng cho việc ghi log huấn luyện (`TimelineRecorder`).

---

### Hạng mục B — Tinh gọn Overlay & Loại bỏ phần thừa (`src/overlay-runtime/`, `src/overlays/`)

1. **Gom các Overlay xuyên chuột thuần túy (`interactive: false`)**:
   * Hợp nhất `shop`, `augment`, `armory`, `streak-alert`, `hotkey-reminder` vào **1 cửa sổ `BrowserWindow` full-screen trong suốt duy nhất** (`static-overlay`, `setIgnoreMouseEvents(true)`, không dùng `backdrop-filter: blur()`).
   * Chỉ giữ tách riêng các bảng có tương tác kéo thả thực sự cần thiết (`pinned-panel`, `item-tray`, `ai-chat`, và tùy chọn bật/tắt gọn cho `carousel` / `balance`).
2. **Tối giản các thành phần ít dùng**:
   * Đưa các tính năng phụ không phục vụ trực tiếp luồng 2 Model AI (như quay/phát video MP4) về dạng module tùy chọn tắt mặc định trong cấu hình để giảm tải khởi động và bộ nhớ.

---

### Hạng mục C — Dựng Kiến trúc 3 Tầng chờ 2 Model AI (`src/strategy-engine/`, `src/main/ai/`)

Xây dựng trọn vẹn đường ống dữ liệu và hợp đồng đầu vào/đầu ra, **để trống phần thực thi lõi model**:

1. **Tầng 1 — Meta-Invariant Feature Builder & Tempo Signals (`src/strategy-engine/ai-features.ts`)**:

   * Tạo hàm thuần TypeScript biến `LiveMatchState` + `StaticCatalog` + `MetaSnapshot` thành `MatchFeatureVector` **bất biến theo mùa** (không phụ thuộc cứng ID tướng của một mùa):
     * Chỉ số kinh tế & sinh tồn: `stageMajor`, `stageMinor`, `hp`, `gold`, `level`, `streak`, `idleGold = gold % 10`, `damagePerLoss = BASE_STAGE_DMG[stageMajor] + approxSurvivors` (`[2, 5, 8, 10, 12, 17]`), `lossesRemaining = hp / damagePerLoss`, cờ `isHpCritical (HP < 30 || lossesRemaining <= 2)`, cờ `isStage5Cliff`.
     * Chỉ số sức mạnh & đồ: số cặp đôi (`pairs`), tỷ lệ tank/carry, số mảnh ghép được, cờ thiếu Giảm hồi máu / Xuyên giáp-Kháng phép trước Stage 5, danh sách ứng viên đội hình từ `meta-snapshot.json`.
   * Đảm bảo `TimelineRecorder` có thể xuất trực tiếp `MatchFeatureVector` này ra JSONL để sau này dùng làm tập dữ liệu huấn luyện (Teacher–Student hoặc Outcome-Driven).

2. **Tầng 2 — Local AI Policy & Pivot Interface (ĐỂ TRỐNG MODEL `.onnx`) (`src/strategy-engine/local-ai/`)**:

   * Định nghĩa Zod Schema & TypeScript Interface chuẩn:
     * `ILocalGameplanModel`: nhận `MatchFeatureVector`, trả về `LocalGameplanOutput`:
       * `gameplan`: `'TEMPO_PUSH' | 'FAST_8_ECON' | 'REROLL_CARRY' | 'STABILIZE_ROLL_DOWN' | 'LOSS_STREAK_OPEN' | 'FLEX_PIVOT'`
       * `probabilities`: `Record<GameplanType, number>`
       * `targetGoldFloor`: `number` (ví dụ `50`, `32`, `10`, `0`)
       * `riskScore`: `number` (`0..1`)
       * `topPivotComps`: `Array<{ compId: string; score: number }>`
       * `source`: `'onnx-local' | 'heuristic-fallback'`
     * Tạo class `PlaceholderLocalOnnxProvider implements ILocalGameplanModel`:
       * Ghi rõ vị trí nạp file `.onnx` trong tương lai (`models/tft_gameplan.onnx`, `models/tft_pivot.onnx`).
       * Khi chưa có file model, trả về `null` / tín hiệu `not_ready` để **Orchestrator tự động fallback mượt sang Heuristic Engine** (`evaluateTempoAdvisor` + `flex-engine`).
   * Thêm cờ cấu hình chế độ suy luận trong `AppConfig`: `'heuristic-only' | 'shadow-compare' | 'hybrid-dual-ai' | 'onnx-primary'`.

3. **Tầng 3 — Gemini API Advisor Interface (ĐỂ TRỐNG GỌI API THẬT) (`src/main/ai/gemini-advisor.ts`)**:

   * Định nghĩa `IGeminiAdvisorProvider` nhận `VerifiedAiContext` (gồm `LiveMatchState` rút gọn + `MatchFeatureVector` + `LocalGameplanOutput` — **không gửi ảnh màn hình liên tục**).
   * Xây dựng sẵn lớp bao bọc (`GeminiAdvisorCoordinator`) có đủ:
     * **Debounce & chống gọi trùng trạng thái** (hash trạng thái trận + câu hỏi).
     * **Rate-guard** (giới hạn số request/phút để tránh `429 RESOURCE_EXHAUSTED`).
     * **Fallback tự động** về bản tóm tắt từ Tầng 1 & 2 khi chưa cấu hình API key, mất mạng, timeout hoặc gặp `429`.
   * Tạo `PlaceholderGeminiProvider implements IGeminiAdvisorProvider` để trống phần gọi HTTP/SDK Gemini thật (đánh dấu rõ `// TODO: Plug Gemini API client here`), trả về phản hồi mô phỏng từ `VerifiedAiContext` để `AiChatOverlay` kiểm thử được ngay.

---

## 4. Quy trình Thực hiện theo Pha & Cổng Kiểm chứng

Thực hiện tuần tự từng pha, **dừng lại báo cáo sau Pha 1** để tôi duyệt trước khi sửa code hàng loạt:

* **Pha 1 — Khảo sát & Chốt bản đồ tái cấu trúc (Dừng chờ duyệt)**:
  * Đọc các file liên quan trong `sidecar/src/`, `src/strategy-engine/`, `src/overlay-runtime/`, `src/main/ai/`.
  * Liệt kê chính xác danh sách file sẽ **giữ nguyên**, **sửa đổi**, **gộp/xóa**, và **tạo mới**.
* **Pha 2 — Triển khai Hạng mục A (Vision Sidecar kiểu TFTSense)**:
  * Cập nhật ROI Mùa 19, `digit_glyph.py`, `shop_art` + `11px` Gutter Gate, `inset 12%` cho khay đồ, `2-tick hold`, và tắt WinRT OCR khỏi vòng lặp chính.
  * Viết unit test trong `sidecar/tests/` kiểm chứng toàn bộ các ca biên (menu `Esc` che Shop, `xp` mờ, nhấp nháy 1 tick).
* **Pha 3 — Triển khai Hạng mục B (Gom Overlay tĩnh & Tinh gọn)**:
  * Gom các overlay click-through về 1 `BrowserWindow` duy nhất, đảm bảo `setContentProtection(true)` và `syncOverlayVisibility()` hoạt động chuẩn.
* **Pha 4 — Triển khai Hạng mục C (Khung 3 Tầng chờ 2 Model AI)**:
  * Hoàn thiện `ai-features.ts`, `ILocalGameplanModel` + `PlaceholderLocalOnnxProvider`, `IGeminiAdvisorProvider` + `PlaceholderGeminiProvider`, `GeminiAdvisorCoordinator` (debounce/rate-guard/fallback) và export JSONL trong `TimelineRecorder`.
  * Viết Vitest kiểm chứng: đặc trưng bất biến, công thức `Losses Remaining` / `Idle Gold`, fallback khi chưa có `.onnx` hoặc lỗi `429`/mất mạng.

### Cổng kiểm chứng bắt buộc trước khi kết thúc

Chạy và báo cáo kết quả thực tế của tất cả các lệnh sau:

1. `npm run typecheck` (0 lỗi)
2. `npm run test` (100% pass)
3. `pytest sidecar/tests -v` (100% pass)
4. `npm run build` (build Electron thành công)

Bắt đầu ngay **Pha 1** và dừng lại chờ tôi xác nhận.