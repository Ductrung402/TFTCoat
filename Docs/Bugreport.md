# Bugreport — TFTCoat In-Game Live Overlays & Vision Pipeline

**Ngày ghi nhận**: 2026-12-17  
**Môi trường**: Windows 11 / 1080p Borderless · Electron + React 19 + Python 3.11 Vision Sidecar (`BELOW_NORMAL_PRIORITY_CLASS`, CPU ONNX 2 luồng)

---

## Tóm tắt trạng thái khắc phục

| # | Bug được báo cáo | Trạng thái | Tệp sửa chính |
|---|---|---|---|
| 1 | Khay đồ (`ItemTray`) nhận diện sai món đồ trong game | [x] Đã sửa | `roi-profile.ts`, `ws_server.py`, `item_template.py`, `ItemTrayOverlay.tsx` |
| 2 | Khay đồ (`ItemTray`) liên tục ẩn / hiện nhấp nháy | [x] Đã sửa | `overlay-window-manager.ts`, `src/main/index.ts`, `ws_server.py` |
| 3 | Chức năng quét lõi nâng cấp không hoạt động | [x] Đã sửa | `capture.py`, `ws_server.py`, `winrt_ocr.py` |
| 4 | Không hiển thị thông số lõi (Avg / Top4 / Win / Bậc) | [x] Đã sửa | `strategy-facade.ts`, `AugmentOverlay.tsx` |
| 5 | Các khay overlay bị cố định, không kéo chuột di chuyển được | [x] Đã sửa | `overlay-tokens.css`, `overlay-window-manager.ts`, `src/main/index.ts`, `src/overlays/**` |
| 6 | Chức năng Đi chợ (`CarouselOverlay`) không hoạt động | [x] Đã sửa | `ws_server.py`, `src/main/index.ts`, `PinnedPanelOverlay.tsx`, `CarouselOverlay.tsx` |
| 7 | Thanh Tính Chống chịu / Dame (`BalanceOverlay`) không hoạt động | [x] Đã sửa | `ws_server.py`, `team-balance-engine.ts`, `strategy-facade.ts` |
| 8 | Overlay bật ngay ở Trang chủ/Lobby & không tự ẩn khi Alt+Tab | [x] Đã sửa | `ws_server.py`, `live-match-state.ts`, `sidecar-ws-client.ts`, `src/main/index.ts` |
| 9 | Menu Đi chợ (`CarouselOverlay`) luôn hiển thị kể cả chưa tới vòng đi chợ | [x] Đã sửa | `ws_server.py`, `test_shop_tracker_and_ws.py` |
| 10 | Sai Stage/Level (`1-1 · Lv.6`), lệch ROI Vàng/Chuỗi/Khay đồ & tiêu đề thừa trên `TFTClient-Win64-Shipping` | [x] Đã sửa | `ws_server.py`, `roi-profile.ts`, `winrt_ocr.py`, `capture.py`, `overlay-window-manager.ts` |
| 11 | Không hiển thị thông số khi chọn lõi nâng cấp (179/320 lớp đa danh & Stage kẹt `1-1`) | [x] Đã sửa | `ws_server.py`, `static-catalog.ts`, `roi-profile.ts` |
| 12 | Menu vòng đi chợ vẫn không tự bật khi tới vòng đi chợ thật | [x] Đã sửa | `ws_server.py`, `test_shop_tracker_and_ws.py` |
| 13 | Nhận diện lõi vẫn không hoạt động (`95×95` crop lệch tâm, `PinnedPanel` che thẻ #3 & thanh tiêu đề trắng `thickFrame: false`) | [x] Đã sửa | `roi-profile.ts`, `ws_server.py`, `overlay-window-manager.ts`, `src/main/index.ts`, `src/overlays/index.html` |
| 14 | Căn chỉnh pixel `itemBench`, kẹt `inMatch` khi về Lobby, rò rỉ `SoftwareBitmap` OCR & mở trùng app/sidecar | [x] Đã sửa | `roi-profile.ts`, `ws_server.py`, `winrt_ocr.py`, `src/main/index.ts` |

---

## Chi tiết nguyên nhân & Cách khắc phục

### [x] Bug 1: Chức năng khay đồ hiển thị trong game bị sai
- **Nguyên nhân gốc**:
  1. Tọa độ ROI mặc định `itemBench` trong [roi-profile.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/core-domain/schemas/roi-profile.ts#L64-L69) và [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py#L46-L49) đặt ở `x: 0.145, y: 0.585` (đâm vào nền cỏ/sàn đấu 3D của TFT hiện đại, vốn đặt khay mảnh đồ dọc sát mép trái màn hình `x ≈ 0.012`).
  2. `ItemTemplateMatcher.match_patch_32x32()` trước đây chỉ kiểm tra ngưỡng `min_similarity >= 0.72` mà không kiểm tra độ chênh lệch top-1 so với top-2 (`min_margin`), nên các ô nền 3D có độ sáng tương đồng dễ match nhầm thành trang bị giả.
- **Cách khắc phục**:
  - Chỉnh lại chuẩn tọa độ `itemBench` sang rìa trái dọc (`x: 0.012`, `y: 0.28 + i * 0.042`, `w: 0.024`, `h: 0.04`) đồng bộ ở cả TypeScript và Python.
  - Bổ sung lọc chênh lệch `min_margin=0.04` kết hợp `min_similarity=0.78` trong [item_template.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/item_template.py#L73-L99) và tăng ngưỡng `std >= 14.0` cho ô trống.
  - Bổ sung hàng nút **`+Mảnh` thủ công** (click trái `+1`, chuột phải `-1`, nút `Reset`) ngay trong [ItemTrayOverlay.tsx](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/core/ItemTrayOverlay.tsx#L214-L243) để tự tính công thức ghép ngay/thiếu 1 mảnh tức thì nếu muốn chỉnh tay.

### [x] Bug 2: Chức năng khay đồ (`ItemTray`) liên tục ẩn / hiện
- **Nguyên nhân gốc**:
  1. Ở heartbeat 500ms mỗi nhịp trong [overlay-window-manager.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlay-runtime/overlay-window-manager.ts#L85-L98), `showWindow()` luôn gọi lại `win.showInactive()` kể cả khi cửa sổ đã `isVisible() === true`, gây Windows DWM nhấp nháy cửa sổ layered trong suốt; và `hideWindow()` cũng gọi `win.hide()` lặp lại khi đã ẩn.
  2. Trong [src/main/index.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/main/index.ts#L280-L335), `syncOverlayVisibility()` ép `showWindow('item-tray')` mỗi khi có `state_patch`, đè lại thao tác bấm `×` hoặc `Alt+W` của người dùng; đồng thời khi chụp lõi (`capture_prepare`/`capture_done`), `CaptureGuard` gọi `setContentProtection` làm Windows vẽ lại lớp phủ.
- **Cách khắc phục**:
  - Làm idempotent cho `showWindow()` (bỏ qua nếu `win.isVisible() && !focusable`) và `hideWindow()` (bỏ qua nếu `!win.isVisible()`).
  - Thêm tập `userHiddenOverlays` trong [src/main/index.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/main/index.ts#L280-L355) để tôn trọng trạng thái ẩn/hiện chủ động của người dùng (`×`, `Alt+W`, `Alt+Q`, ...).
  - Chỉ gửi `capture_prepare` / `capture_done` khi thực sự quét lõi chủ động (`trigger == "augment_cards"` / `"all"` hoặc đúng round `2-1`, `3-2`, `4-2`).

### [x] Bug 3: Chức năng quét lõi nâng cấp không hoạt động
- **Nguyên nhân gốc**:
  1. Trong [capture.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/capture.py#L96-L137), `dxcam.grab(region=...)` bị gọi liên tiếp 25+ lần mỗi chu kỳ cho các vùng nhỏ. Trên Windows DXGI Desktop Duplication, nếu khung hình không đổi pixel giữa 2 lần `grab()` liên tiếp (đặc biệt khi đứng đọc thẻ lõi hoặc UI tĩnh), `dxcam` trả về `None` khiến ROI bị bỏ trống hoàn toàn.
  2. Logic quét lõi trước đây chỉ chạy đúng 1 lần khi round vừa nhảy sang `2-1`/`3-2`/`4-2` hoặc khi bấm quét tay — nếu vào app muộn hoặc bấm roll lại lõi thì sidecar không quét lại, và không đọc được tên lõi khi OCR thiếu ngưỡng xác nhận.
- **Cách khắc phục**:
  - Triển khai **`refresh_frame()`** trong [capture.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/capture.py#L96-L137): chỉ chụp **1 ảnh toàn màn hình duy nhất** mỗi chu kỳ quét, giữ `mss` sẵn sàng làm fallback tức thì khi `dxcam.grab()` trả `None`, sau đó mọi `grab_roi_rgb()` đều cắt trực tiếp từ `_cached_frame` trong RAM (nhanh hơn, 0 khung `None`).
  - Trong [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py#L367-L398), bổ sung quét lõi tự động định kỳ (`>= 2.0s`) trong trận (yêu cầu khớp `>= 2` thẻ khi chạy nền để tránh nhận nhầm màn hình thường, hoặc `>= 1` thẻ khi bấm `Alt+S` / quét tay).

### [x] Bug 4: Không hiển thị thông số lõi nâng cấp
- **Nguyên nhân gốc**:
  1. `AugmentOfferSuggestion` trong [strategy-facade.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/strategy-engine/strategy-facade.ts#L18-L45) không truyền `rarity` và object `stats` (`avgPlacement`, `top4Rate`, `winRate`, `pickRate`) xuống UI.
  2. [AugmentOverlay.tsx](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/core/AugmentOverlay.tsx) chỉ render mỗi rank `S/A/B/C`, tên lõi và phần trăm tin cậy `ONNX/OCR`, hoàn toàn thiếu bảng thông số hiệu suất lõi và bậc Bạc/Vàng/Kim Cương; đồng thời 355 lõi Set 19 từ snapshot cào công khai chưa có thống kê từ Riot match nên cần bảng tham chiếu theo Tier chuẩn.
- **Cách khắc phục**:
  - Mở rộng `AugmentOfferSuggestion` với `rarity` và `stats` (dùng `aug.stats` thật nếu có hoặc bảng chuẩn theo Tier `S / A / B / C`).
  - Nâng cấp giao diện [AugmentOverlay.tsx](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/core/AugmentOverlay.tsx#L30-L95) hiển thị đầy đủ: Badge bậc `S/A/B/C`, nhãn `Bạc / Vàng / Kim Cương`, trạng thái `Hợp bài ghim`, **`Avg`**, **`Top4 %`**, **`Win %`** và độ tin cậy ONNX/OCR.

### [x] Bug 5: Các khay chức năng không thể dùng chuột để di chuyển, chỉ hiển thị cố định
- **Nguyên nhân gốc**:
  1. Các cửa sổ overlay được tạo với `frame: false` trong Electron, nhưng toàn bộ component UI (`PinnedPanelOverlay`, `ItemTrayOverlay`, `AiChatOverlay`, `SetMechanicsOverlay`, `FlexBannerOverlay`, `CarouselOverlay`, `BalanceOverlay`) đều **chưa gắn CSS `-webkit-app-region: drag`** nên Windows không cho kéo di chuyển bằng chuột.
  2. `carousel` và `balance` trước đây bị đặt `interactive: false` (xuyên chuột hoàn toàn) và `OverlayWindowManager` chưa lắng nghe sự kiện `moved` để lưu tọa độ mới vào `configStore.windowPositions`, cũng như `defineAllOverlays()` chưa đọc `windowPositions` đã lưu khi khởi tạo.
- **Cách khắc phục**:
  - Thêm class `.overlay-drag-handle` (`-webkit-app-region: drag; cursor: move`) và `.overlay-no-drag` (`-webkit-app-region: no-drag`) vào [overlay-tokens.css](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/styles/overlay-tokens.css#L58-L67).
  - Gắn `overlay-drag-handle` lên thanh tiêu đề / vùng nắm kéo và `overlay-no-drag` lên các nút bấm của [PinnedPanelOverlay.tsx](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/core/PinnedPanelOverlay.tsx), [ItemTrayOverlay.tsx](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/core/ItemTrayOverlay.tsx), [AiChatOverlay.tsx](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/tactical/AiChatOverlay.tsx), [SetMechanicsOverlay.tsx](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/tactical/SetMechanicsOverlay.tsx), [FlexBannerOverlay.tsx](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/tactical/FlexBannerOverlay.tsx), [CarouselOverlay.tsx](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/core/CarouselOverlay.tsx), và [BalanceOverlay.tsx](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/tactical/BalanceOverlay.tsx).
  - Kích hoạt `movable: true`, lưu tự động tọa độ khi kéo qua callback `onMoved` (`win.on('moved')`) trong [overlay-window-manager.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlay-runtime/overlay-window-manager.ts#L125-L168), và khôi phục `windowPositions` khi mở app trong [src/main/index.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/main/index.ts#L220-L265).

### [x] Bug 6: Chức năng Đi chợ (`CarouselOverlay`) không hoạt động
- **Nguyên nhân gốc**:
  1. `ws_server.py` ở chế độ live không hề có logic chuyển `phase = "carousel"` ở các vòng đi chợ (`1-1`, `2-4`, `3-4`, `4-4`, `5-4`, `6-4`, `7-4`), nên `CarouselOverlay` không bao giờ tự bật trong trận.
  2. Người dùng cũng không có nút bật/xem nhanh bảng ưu tiên mảnh đồ Đi chợ từ `PinnedPanelOverlay`.
- **Cách khắc phục**:
  - Thêm bảng vòng Đi chợ chuẩn `CAROUSEL_STAGES = {"1-1", "2-4", "3-4", "4-4", "5-4", "6-4", "7-4"}` trong [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py#L28) để tự chuyển `phase = "carousel"` khi vào vòng đi chợ và tự thoát về `"planning"` khi sang vòng mới.
  - Thêm nút **`Đi chợ`** trong menu `...` của [PinnedPanelOverlay.tsx](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/core/PinnedPanelOverlay.tsx#L352-L361) và nút đóng `✕` trên [CarouselOverlay.tsx](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/core/CarouselOverlay.tsx#L38-L52) (giữ mở qua `userPinnedVisibleOverlays` trong `main/index.ts`) để xem ưu tiên đi chợ bất kỳ lúc nào.

### [x] Bug 7: Chức năng tính Chống chịu / Dame (`BalanceOverlay`) ở dưới màn hình không hoạt động
- **Nguyên nhân gốc**:
  1. Chế độ quét live của `ws_server.py` mới đếm số thanh máu xanh mà chưa điền mảng `state.board` (luôn là `[]`).
  2. Hàm `evaluateTeamBalance()` trong [team-balance-engine.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/strategy-engine/team-balance-engine.ts#L50-L72) trả cứng `50% / 50%` (`insufficient-units`) mỗi khi `state.board.length < 3`, khiến thanh Tank / Dame đứng im ở 50% suốt cả trận thật dù người chơi đã mua tướng hoặc đã ghim đội hình.
- **Cách khắc phục**:
  - Bổ sung `_synthesize_board_from_owned()` trong [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py#L261-L281) để đồng bộ mảng `board` live từ danh sách tướng đã mua (`ownedUnits`, tối đa bằng cấp độ hiện tại của người chơi).
  - Nâng cấp `evaluateTeamBalance(state, catalog, pinnedComp)` trong [team-balance-engine.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/strategy-engine/team-balance-engine.ts#L50-L115) theo chuỗi fallback 3 tầng: **`state.board`** → **`state.ownedUnits`** (nếu có >= 3 tướng đã mua) → **khung giai đoạn hiện tại của `pinnedComp`** (`early` / `mid` / `final`), giúp thanh Tank/Dame luôn tính toán và cảnh báo chính xác.

### [x] Bug 8: Overlay bật ngay ở Trang chủ/Lobby & không tự ẩn khi Alt+Tab
- **Nguyên nhân gốc**:
  1. Hàm `_is_tft_window_present()` trước đây gọi `FindWindowW(None, "Teamfight Tactics")` — khớp nhầm cả cửa sổ Riot Client / Lobby (`LeagueClientUx.exe`) hoặc tab trình duyệt; đồng thời `broadcast_scan()` dùng `if not self.in_match and (active_game or manual_trigger): self.in_match = True`, khiến vừa mở trang chủ game hoặc bấm `Alt+S` ngoài trận là app tự vào trạng thái `inMatch = True` và bật toàn bộ overlay.
  2. Chưa kiểm tra cửa sổ nền hiện tại (`GetForegroundWindow()`), nên khi người chơi Alt+Tab ra Chrome/Discord, toàn bộ overlay vẫn nổi đè trên màn hình desktop.
- **Cách khắc phục (Hệ thống Mốc Neo 3 Tầng + Alt+Tab Auto-Hide)**:
  - **Tầng 1 (Game Engine & Live API)**: Chỉ nhận diện cửa sổ engine trận đấu thật (`RiotWindowClass` / `League of Legends (TM) Client` / `UnrealWindow` TFTClient) và kiểm tra Riot Live Client Data API (`https://127.0.0.1:2999/liveclientdata/gamestats` với `gameTime > 0`) trong [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py).
  - **Tầng 2 (Mốc neo HUD bàn cờ 2 nhịp)**: Khi tiến trình game vừa mở (màn hình Loading), giữ `anchor_state = "loading"` (`inMatch = False`). Chỉ chuyển `inMatch = True` khi `live_api_ok` HOẶC quét được HUD thật (`stage` hợp lệ `[1-8]-[1-7]` kèm `gold`/`level` hoặc `>= 2` thẻ shop) **2 nhịp liên tiếp**. Loại bỏ việc `Alt+S` ép `inMatch = True` ở Lobby; reset `StageMemory` khi kết thúc trận trong [sidecar-ws-client.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/game-bridge/sidecar-ws-client.ts).
  - **Alt+Tab Auto-Hide**: Bổ sung `_is_game_or_overlay_foreground()` (cho phép cả cửa sổ game TFT và cửa sổ overlay thuộc `parent_pid` để khi bấm/kéo overlay không bị mất), gắn `visionMeta.gameForeground` + `visionMeta.anchorState` trong [live-match-state.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/core-domain/schemas/live-match-state.ts), và tự động tạm ẩn/hiện toàn bộ overlay trong `syncOverlayVisibility()` của [src/main/index.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/main/index.ts) mà không ngắt trận đấu.

### [x] Bug 9: Menu Đi chợ (`CarouselOverlay`) luôn hiển thị kể cả chưa tới vòng đi chợ
- **Nguyên nhân gốc**:
  1. `ws_server.py` khởi tạo `self.stage = "1-1"` ngay khi vào trận và đặt `"1-1"` vào trong `CAROUSEL_STAGES`. Khi OCR chưa kịp đọc được stage mới (hoặc ở màn hình Loading/đầu trận), `self.stage` giữ nguyên `"1-1"`, làm điều kiện `self.stage in CAROUSEL_STAGES` luôn đúng và khóa `phase = "carousel"` liên tục.
  2. Thiếu cơ chế debounce 2 nhịp cho stage đi chợ và thiếu cơ chế tự thoát khi cửa hàng (Shop) đã mở lại sau đi chợ.
- **Cách khắc phục (Carousel Anchor 3 lớp khóa an toàn)**:
  - Loại `"1-1"` và `"7-4"` khỏi `CAROUSEL_STAGES` (chỉ giữ `{"2-4", "3-4", "4-4", "5-4", "6-4"}`), khởi tạo `self.stage = ""` và chỉ bật `phase = "carousel"` khi `self.stage_verified == True` (xác nhận từ HUD thật, debounce 2 nhịp khi chạy nền) **và** hàng Shop đang đóng/tối (`bright_shop_slots < 3`) trong [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py).
  - Bổ sung **3 khóa tự thoát** về `planning`: (1) Stage bước ra khỏi `CAROUSEL_STAGES`, (2) Shop mở lại `>= 3` ô tướng, hoặc (3) quá thời gian tối đa `CAROUSEL_TIMEOUT_SEC = 45.0` giây.

### [x] Bug 10: Sai Stage/Level trên Pinned Panel, lệch ROI trận thật & lộ thanh tiêu đề DWM
- **Nguyên nhân gốc (đo trực tiếp trên trận thật `TFTClient-Win64-Shipping.exe`, `1920×1080`)**:
  1. `_scan_hud_sync()` gọi `DigitGlyphMatcher` trước `WinrtOcrWorker`: chữ `2-2` có chân bị nhận nhầm thành `'1-1'` (vẫn khớp regex nên bỏ qua OCR dù OCR đọc đúng `'2-2'`), còn chữ `'Cấp 4'` bị đọc nhiễu thành `'7-27'`, làm Pinned Panel kẹt ở `Stage 1-1 · Lv.6` suốt trận.
  2. Tọa độ cũ của `playerGold` (`x: 0.448`), `playerStreak` (`x: 0.486`) và `itemBench[0]` (`x: 0.012, y: 0.28`) bị lệch so với bố cục thật của bản TFT mới (ví dụ ô đồ số 1 thật nằm tại `x: 0.005, y: 0.241`, bước dọc `0.0495`).
  3. Cửa sổ game mới dùng `TFTClient-Win64-Shipping.exe` (class `'UnrealWindow'`, tiêu đề `'TFT  '`) không mở cổng Live API `127.0.0.1:2999`, làm `_is_tft_window_present()` trượt và `_probe_live_client_api()` chờ timeout 300ms.
  4. Cửa sổ overlay trong suốt đặt `movable: true` thiếu cờ `thickFrame: false, minimizable: false, maximizable: false, fullscreenable: false`, khiến Windows 11 DWM vẽ thanh tiêu đề mờ `TFTCoat Overlay — □ ×` phía trên Pinned Panel.
- **Cách khắc phục**:
  - Ưu tiên `WinrtOcrWorker` (`2x + 8px` viền đen trong [winrt_ocr.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/winrt_ocr.py#L150-L157)) trước `DigitGlyphMatcher` cho `stageText` và `playerLevel` trong [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py#L533-L570); nâng thời gian tái sử dụng `_cached_frame` lên `1.8s` và thay `mss.mss()` bằng `mss.MSS()` trong [capture.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/capture.py#L63-L160).
  - Hiệu chỉnh tọa độ thực đo `playerGold`, `playerLevel`, `playerStreak`, `itemBench` (0.005 / 0.241 + 0.0495i) và `augmentCards.title` đồng bộ trong [roi-profile.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/core-domain/schemas/roi-profile.ts#L39-L70) và [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py#L35-L59).
  - Cập nhật `_is_tft_window_present()` nhận `'UnrealWindow'` có tiêu đề bắt đầu bằng `'TFT'`, bỏ qua dò cổng `2999` khi không có `RiotWindowClass`, và bổ sung cờ DWM không viền trong [overlay-window-manager.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlay-runtime/overlay-window-manager.ts#L144-L156).

### [x] Bug 11: Không hiển thị thông số khi chọn lõi nâng cấp
- **Nguyên nhân gốc**:
  1. `models/tft_augment_cls.onnx` có **179/320 lớp đa danh** (`augment_visual_aliases.json`), nên luôn đặt `needs_ocr = True` và yêu cầu WinRT OCR đọc đúng tên tiếng Việt mới chấp nhận; khi OCR (hệ thống chỉ có `en-US`, `ja`) đọc sai dấu tiếng Việt hoặc lệch khung nhẹ, `scan_augment_cards_smart()` loại bỏ hoàn toàn thẻ lõi đó thay vì giữ ứng viên có xác suất cao nhất từ ONNX.
  2. Do Bug #10 khiến `stage` kẹt ở `'1-1'`, `is_augment_stage` (`2-1`, `3-2`, `4-2`) không kích hoạt hạ ngưỡng nhận diện tối thiểu (`min_cards`), và `StaticCatalog.resolveAugment()` chưa strip tiền tố `DA_18_` / `TFT9_Augment_`.
- **Cách khắc phục**:
  - Nâng cấp `scan_augment_cards_smart()` trong [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py#L380-L438): nếu ONNX đạt `conf >= 0.78` trên lớp đa danh nhưng OCR không phân biệt được, tự động chọn ứng viên khớp `meta_augment_ids` (`_pick_best_augment_candidate`) thay vì vứt bỏ thẻ lõi; hạ ngưỡng `min_cards = 1` tại vòng lõi (`2-1`, `3-2`, `4-2`), mở rộng ROI `augmentCards.title` (`y: 0.435, h: 0.085`), và chỉ retry 3 khung khi bấm quét tay (không block heartbeat).
  - Bổ sung fallback strip tiền tố ID lõi trong [static-catalog.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/core-domain/catalog/static-catalog.ts#L96-L170) để mọi ID lõi đều ánh xạ ra đủ Tier + `Avg / Top4 % / Win %` trên [AugmentOverlay.tsx](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/core/AugmentOverlay.tsx).

### [x] Bug 12: Menu vòng đi chợ (`CarouselOverlay`) vẫn không tự hiển thị khi vào vòng đi chợ
- **Nguyên nhân gốc**:
  1. Hệ quả trực tiếp từ Bug #10: `stage` bị kẹt ở `'1-1'` nên không bao giờ nhảy sang `'2-4'`, `'3-4'`, `'4-4'`...
  2. Điều kiện vào đi chợ trước đó dùng `bright_shop_slots < 3` (kiểm tra độ sáng pixel vùng Shop phía dưới). Khi vào vòng đi chợ và thanh Shop ẩn đi, vùng này lộ **sàn đấu 3D đi chợ rất sáng** (`mean > 60`), khiến `bright_shop_slots == 5` và chặn `CarouselOverlay` vĩnh viễn.
- **Cách khắc phục**:
  - Thay `bright_shop_slots < 3` bằng **`open_shop_slots < 3`** (số ô Shop thực sự có tên tướng nhận diện được) cho cả điều kiện vào và tự thoát khỏi `phase = "carousel"` trong [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py#L770-L815), giữ nguyên 2-tick debounce stage đi chợ và giới hạn tự thoát 45s.

### [x] Bug 13: Nhận diện lõi vẫn không hoạt động & thanh tiêu đề trắng DWM trên Windows 11
- **Nguyên nhân gốc**:
  1. **Sai kích thước & vị trí crop icon lõi**: `augmentCards.icon` trước đây cắt hộp `95×95` px (`w: 0.0495, h: 0.088`) tại tâm `y = 0.335`, trong khi `models/tft_augment_cls.onnx` được huấn luyện theo khung thẻ vuông chuẩn `0.151 × H` (`163×163` px tại `1080p`, tâm `cy = 0.376`, 3 thẻ tại `cx = [0.2908, 0.5, 0.7092]`). Cắt sai vùng làm độ tin cậy ONNX tụt còn ~0.04.
  2. **Thiếu làm mới khung hình sau `capture_prepare`**: Trong `broadcast_scan()`, `refresh_frame()` chạy *trước* `capture_prepare`, khiến `dxcam` chụp lại đúng khung hình cũ khi `PinnedPanel` đang đè lên thẻ lõi #3; đồng thời ngưỡng `0.78` bỏ sót các thẻ lõi vàng/kim cương có hiệu ứng lấp lánh, và vị trí mặc định của `AugmentOverlay` (`y: 0.22`) trùng lên vùng icon lõi.
  3. **Hồi quy thanh tiêu đề trắng Windows 11**: Cờ `thickFrame: false` mới thêm trên cửa sổ Electron `transparent: true` làm Windows 11 DWM vẽ thanh caption trắng `"TFTCoat Overlay"` phía trên `BalanceOverlay`, `ItemTray` và `PinnedPanel`.
- **Cách khắc phục**:
  - Chỉnh chuẩn tọa độ `augmentCards` sang **`w: 0.0849, h: 0.151, y: 0.3005`** (`cx = 0.2908 / 0.5 / 0.7092`) và `title` (`y: 0.458, h: 0.095`) ở cả [roi-profile.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/core-domain/schemas/roi-profile.ts#L50-L63) lẫn [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py#L45-L51).
  - Nâng cấp `scan_augment_cards_smart()` trong [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py#L382-L460) hỗ trợ quét **2 tỷ lệ** (`full ROI` + `center 0.72x` nếu `< 0.72`), hạ ngưỡng fallback thực tế (`0.55` ở round lõi / bấm quét tay, `0.68` khi chạy nền; nhiễu bàn cờ `0.04` vẫn bị loại sạch), và gọi **`refresh_frame()` ngay sau `capture_prepare`** (+40ms).
  - Bật bảo vệ chống chụp (`win.setContentProtection(true)` trên Win10 2004+) cố định cho mọi cửa sổ overlay trong [overlay-window-manager.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlay-runtime/overlay-window-manager.ts#L168-L172) để `dxcam` luôn nhìn xuyên qua `PinnedPanel`/`ItemTray`, gỡ `thickFrame: false`, đặt `backgroundColor: '#00000000', roundedCorners: false, title: ''`, xóa title ở [index.html](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/overlays/index.html#L6), và dời `AugmentOverlay` lên `y: 0.13` trong [src/main/index.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/main/index.ts#L244).

### [x] Bug 14: Căn chỉnh từng pixel `itemBench`, kẹt `inMatch` khi kết thúc trận về Lobby, rò rỉ `SoftwareBitmap` & mở trùng Electron/Sidecar
- **Nguyên nhân gốc (phát hiện từ trận vừa kết thúc — `aug_diag/screen.png` & `alive.json`)**:
  1. **`itemBench` lệch viền vàng**: Vùng cắt `w: 0.024, h: 0.041` (`46×44px`) bao gồm cả khung viền vàng bên ngoài ô đồ và lệch 4px xuống dưới, kéo độ tương đồng cosine tụt từ `0.92` xuống `0.57` (không nhận diện được Kiếm B.F. & Găng Đấu Tập dù chúng đang nằm ngay trên khay trái).
  2. **Kẹt `inMatch = True` sau khi kết thúc trận**: Trên client standalone `TFTClient-Win64-Shipping.exe`, khi người chơi xong trận và bấm về Sảnh/Lobby, tiến trình game vẫn giữ nguyên mở, khiến sidecar vẫn tưởng đang trong trận (`alive.json` giữ `inMatch: true`, không đóng/lưu timeline cuối trận).
  3. **Rò rỉ COM `SoftwareBitmap` trong WinRT OCR**: Script PowerShell nền gọi `GetSoftwareBitmapAsync()` mà thiếu `$bmp.Dispose()`, và thiếu tự khởi động lại nếu tiến trình OCR dừng giữa trận.
  4. **Chạy trùng nhiều tiến trình `electron.exe` / `python.exe`**: Mở app nhiều lần tạo ra các bản Electron + Sidecar cũ tranh chấp `dxcam` và giữ code/tọa độ cũ.
- **Cách khắc phục**:
  - Căn chỉnh chuẩn vùng lõi bên trong của `itemBench` (`x: 0.0068, y: 0.2463 + 0.0491i, w: 0.0198, h: 0.0352` — `38×38px` tại `1080p`) ở [roi-profile.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/core-domain/schemas/roi-profile.ts#L64-L69) và [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py#L52-L55), đạt cosine **`0.9239`** cho `TFT_Item_BFSword` và **`0.8709`** cho `TFT_Item_SparringGloves` trên ảnh trận thật (loại sạch 3 vật phẩm tiêu hao & ô trống).
  - Thêm cơ chế đối xứng **HUD-Loss Return-to-Lobby** (`HUD_LOSS_MIN_TICKS = 10`, `HUD_LOSS_END_MATCH_SEC = 12.0s`) trong [ws_server.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/ws_server.py#L868-L914): khi đang focus cửa sổ game mà mất toàn bộ HUD bàn cờ (`stage`, `gold`, `level`, `shop`, `bars`) liên tục `>= 12s`, tự động kết thúc trận (`phase: "ended"`), ẩn toàn bộ overlay, lưu Match Timeline & sẵn sàng trận mới.
  - Bổ sung `try/finally` giải phóng `$bmp.Dispose()` + `$mem.Dispose()` và tự động khởi động lại `PersistentWinrtOcrWorker` (debounce 3s) trong [winrt_ocr.py](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/sidecar/src/winrt_ocr.py#L56-L78).
  - Thêm `app.requestSingleInstanceLock()` + sự kiện `second-instance` trong [src/main/index.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/main/index.ts#L89-L103) để ngăn mở trùng 2 bản Electron/Sidecar cùng lúc.

---

## Kiểm chứng sau khi sửa lỗi (100% Xanh)
- **Kiểm chứng trên ảnh trận thật (`aug_diag/screen.png` `1920×1080`)**:
  - `HUD`: `stage_raw: '2-5'`, `gold: 14`, `level: 4`, `bars_count: 4` (khớp 100% màn hình thật).
  - `SHOP`: `DA_Taric19` (`1.0`), `DA_Ezreal19` (`0.85`), `DA_Ziggs19` (`1.0`), ô `0` trống (`sold: True`).
  - `ITEMS`: **`TFT_Item_BFSword` (`×1`)**, **`TFT_Item_SparringGloves` (`×1`)** (loại bỏ chính xác các ô tiêu hao & ô trống).
- **Sidecar Python (`.\sidecar\.venv\Scripts\pytest.exe sidecar/tests -v`)**: **12/12 PASS** (gồm test HUD-Loss kết thúc trận khi quay về Lobby trên `TFTClient-Win64-Shipping.exe`, tọa độ `augmentCards`, fallback 2 tỷ lệ `0.70`, lọc nhiễu `0.04`, đi chợ trên nền sáng & Alt+Tab focus).
- **Meta Crawler (`pytest meta-crawler/tests -v`)**: **4/4 PASS**.
- **TypeScript (`npm.cmd run typecheck`)**: **0 lỗi**.
- **Vitest (`npm.cmd run test`)**: **9/9 file (30/30 test case) PASS**.
- **Build (`npm.cmd run build`)**: `electron-vite build` thành công cho `main`, `preload`, `renderer` và `overlays`.
