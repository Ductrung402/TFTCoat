# TFTCoat — UI Design System & Clean-Room Layout Specification (`UI_DESIGN_SPEC.md`)

> Tài liệu đặc tả thiết kế giao diện (Design System & Layout Blueprint) được trích xuất qua **REA (Reverse Engineer Anything)** từ bundle giao diện và 14 trang overlay của bản gốc (`D:\CoachingTFT\resources\app.asar`), tái thiết kế **Clean-Room** cho **TFTCoat (No-Overwolf Independent Edition)** tại `C:\Users\ADMIN\Desktop\Tool\TFTCoat` bằng **React 19 + TypeScript + Tailwind CSS v4**.

---

## 0. Khóa phạm vi & Ràng buộc kiến trúc (UI-Only Guardrail)

| Quy tắc | Chi tiết bắt buộc |
| :--- | :--- |
| **Phạm vi mã nguồn được phép sửa (Giai đoạn 3)** | **CHỈ** `src/renderer/**` và `src/overlays/**`. |
| **Thư mục cấm chạm** | `sidecar/**`, `src/core-domain/**`, `src/game-bridge/**`, `src/strategy-engine/**`, `src/overlay-runtime/**`, `src/match-analytics/**`, `src/shared/ipc/**`, `src/shared/ws/**`. |
| **Tài sản độc quyền loại bỏ hoàn toàn** | Không dùng logo/tên thương hiệu gốc (`coachingtft-logo.png`, `coachingtft-icon.png`), không giữ các trang/banner Hội viên & Thanh toán (`/goi-hoi-vien`, `/vi-tien`, `/diem-danh`, `checkout`), không giữ slot quảng cáo (`sidebar-ad-slot`), không giữ cổng khóa đăng nhập (`.login-cta`, `.suggest-lock-overlay`, `.tool-locked`), không giữ thiết lập Overwolf GEP. |
| **Tài sản thay thế sạch** | Biểu trưng vector hình học `TFTCoat` (SVG thuần), icon Lucide React, URL icon game công khai từ CommunityDragon (có fallback chữ viết tắt / SVG hình học khi offline). |
| **Bảo vệ cảm giác chuột & Zero-Input-Lag** | **CẤM TUYỆT ĐỐI** `backdrop-filter: blur()` hoặc hiệu ứng `filter: blur()` trên mọi cửa sổ overlay trong suốt. Chỉ dùng nền bán trong suốt tĩnh `rgba(9, 13, 19, var(--overlay-bg-alpha))`, hỗ trợ `--overlay-opacity` và `--overlay-scale` từ `OverlayStyleManager`, kèm lớp `.thin` tăng tương phản chữ (`text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95)`) khi `bgAlpha < 0.85`. |
| **Nguồn dữ liệu & IPC** | Đọc 100% từ Zustand store (`useAppStore`, `useOverlayState`) và Typed IPC (`window.tftcoatApi`). Không nút giả, không hardcode mock chết trong JSX. |
| **Song ngữ `vi` / `en`** | Toàn bộ nhãn hiển thị đi qua helper song ngữ (`@core/i18n/i18n` + từ điển UI mở rộng tại `src/renderer/i18n/` và `src/overlays/i18n/`). |

---

## 1. Design Tokens

> Tách tập trung tại `src/renderer/styles/tokens.css` (Main Desktop SPA) và `src/overlays/styles/overlay-tokens.css` (12 In-Game Overlays).

### 1.1 Typography & Scale

| Token | Giá trị | Ngữ cảnh áp dụng |
| :--- | :--- | :--- |
| `--font-sans-main` | `"Segoe UI Variable Text", "Segoe UI", Arial, sans-serif` | Cửa sổ chính Main Desktop |
| `--font-sans-overlay` | `"Segoe UI", system-ui, sans-serif` | 12 cửa sổ Overlay trong trận |
| `--fs-hero` | `clamp(1.7rem, 2.8vw, 2.35rem)` (`line-height: 1.05`, `letter-spacing: -0.035em`) | Tiêu đề chính trang (`topbar h1`) |
| `--fs-section` | `0.95rem – 1.05rem` (`font-weight: 800`) | Tiêu đề khu vực / card |
| `--fs-body` | `0.83rem – 0.88rem` | Nội dung bảng, mô tả, nav item |
| `--fs-caption` | `0.72rem – 0.78rem` | Phụ đề, nhãn filter, replay card |
| `--fs-overlay-base` | `14px` (Carousel) / `10px` (Balance) / `0.72rem – 0.76rem` | Chữ chuẩn trong Pinned Panel, Tray, Chat |
| `--fs-micro` | `0.55rem – 0.68rem` (`font-weight: 700–900`) | Badge hạng, tên tướng trong ô Hex, tag nhỏ |

### 1.2 Dark Theme Surfaces, Text & Borders

| Token | Giá trị Hex / RGBA | Vai trò |
| :--- | :--- | :--- |
| `--bg-root` | `#070a10` | Nền `html/body` Main Desktop |
| `--bg-canvas` | `radial-gradient(circle at 90% 0%, rgba(245, 188, 37, 0.08), transparent 28rem), #090c12` | Nền `.app-shell` |
| `--bg-sidebar` | `linear-gradient(180deg, #0d1118, #090c12)` | Thanh điều hướng trái `248px` |
| `--bg-panel` | `#0e121a` / `#0e141c` / `#12171f` | Filterbar, panel chi tiết, card cài đặt |
| `--bg-card` | `linear-gradient(145deg, #20242c, #1b1f27)` | Card đội hình mặc định |
| `--bg-card-active` | `linear-gradient(145deg, #252931, #1d2129)` | Card đội hình đang chọn / ghim |
| `--bg-input` | `#171c25` / `#0d131a` | Select, search box, input cài đặt |
| `--bg-board` | `linear-gradient(#060b0fa3, #060b0fd1), radial-gradient(circle at 50% 50%, #173934, #0b1718 72%)` | Nền bàn cờ 4×7 Hex |
| `--bg-overlay` | `rgba(9, 13, 19, var(--overlay-bg-alpha, 0.7))` | Nền động 12 cửa sổ Overlay (0 blur) |
| `--bg-overlay-carousel` | `rgba(11, 16, 22, calc(0.92 * var(--overlay-bg-alpha, 0.7) + 0.08))` | Nền thẻ Đi chợ (Carousel) |
| `--text-primary` | `#eef2f8` / `#f7f9fc` / `#e6edf5` | Tiêu đề, tên tướng, chữ chính |
| `--text-secondary` | `#9da8b9` / `#a9b4c3` / `#cbd5e1` | Mô tả phụ, stat ngắn |
| `--text-muted` | `#738096` / `#8a9bb0` | Nhãn kicker, gợi ý phím tắt, metadata |
| `--border-subtle` | `#202632` / `#252d39` | Đường chia khối, viền card mặc định |
| `--border-default` | `#2a3442` / `#2c3644` | Viền overlay, nút điều khiển |
| `--border-hover` | `#394353` | Trạng thái hover card |
| `--accent-gold` | `#f1be2f` (`hover: #ffd451`, `bright: #ffcf1a`, `nav: #ffd54f`) | Điểm nhấn chủ đạo TFTCoat (pin, active, shop) |
| `--accent-emerald` | `#3fb950` / `#22c55e` / `#39d98a` | Hoàn thành đồ, mở khóa, sẵn sàng |
| `--accent-cyan` | `#5ec8ff` / `#7fd3ff` | Mẹo Flex, chỉ báo bản sửa cục bộ, Tank accent |
| `--accent-danger` | `#ef4056` / `#ff5a6e` | Hạng S overlay, nút bỏ ghim/dừng quay, thiếu mảnh |

### 1.3 Màu Bậc Tướng (1–5 Vàng)

| Giá tướng | Class | Màu chuẩn Main | Màu biến thể Flex / Hex |
| :--- | :--- | :--- | :--- |
| **1 vàng** | `.cost-1` | `#6b7280` | `#6d717e` |
| **2 vàng** | `.cost-2` | `#16a34a` | `#16a34a` |
| **3 vàng** | `.cost-3` | `#2563eb` | `#2563eb` |
| **4 vàng** | `.cost-4` | `#a855f7` | `#a855f7` |
| **5+ vàng** | `.cost-5` | `#ffca05` | `#f5c542` |

### 1.4 Màu Hạng Tier (`S / A / B / C`)

| Hạng | Main Pill (`42×42`, `border-radius: 11px`) | Left Rail (`5px`) | Overlay Badge (nền đặc tương phản cao) | Chữ Badge |
| :--- | :--- | :--- | :--- | :--- |
| **S** | `linear-gradient(145deg, #ff8995, #f25468)` | `#ff6684` | `#ef4056` | `#ffffff` (Main: `#11151c`) |
| **A** | `linear-gradient(145deg, #ffe175, #f7b91e)` | `#ffc83f` | `#f5c518` | `#0d1117` (Main: `#11151c`) |
| **B** | `linear-gradient(145deg, #78edc4, #2cc89b)` | `#45d8af` | `#4b9fea` | `#ffffff` (Main: `#11151c`) |
| **C** | `linear-gradient(145deg, #a3b5c8, #738598)` | `#8ba0b5` | `#6b7280` (Item Tray: `#22a06b`) | `#ffffff` (Main: `#11151c`) |
| **Chưa rõ (`?`)** | `—` | `—` | `#2a323d` | `#8b98a8` |

### 1.5 Màu Bậc Lõi Nâng Cấp (Augment Rarity)

| Bậc lõi | Left Bar (`3px`) | Viền Icon (`42×42`) | Hiệu ứng |
| :--- | :--- | :--- | :--- |
| **Bạc (`silver`)** | `#9eacbd` | `#a9b5c5` | Tĩnh |
| **Vàng (`gold`)** | `#d9ad2f` | `#e1b638` | Tĩnh |
| **Kim Cương (`prismatic`)** | `linear-gradient(#87e7ff, #d28cff, #ffdc72)` | `#8de8ff` | `box-shadow: 0 0 14px rgba(132, 226, 255, 0.16)` |

### 1.6 Màu Mốc Tộc / Hệ (Trait Pills & Hex Badges)

> Badge hình lục giác `clip-path: polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)`.

| Mốc | Nền Huy hiệu (`18×20` Panel / `28×28` Picker) | Màu chữ / Icon |
| :--- | :--- | :--- |
| **Chưa kích (`off`)** | `#2a3340` / `#3a4451` (`opacity: 0.55–0.60`) | `#e7edf3` |
| **Đồng (`bronze`)** | `linear-gradient(135deg, #b3743f, #7a4a24)` (compact: `#a0673b`) | `#ffffff` / icon tối |
| **Bạc (`silver`)** | `linear-gradient(135deg, #c9d2dc, #7d8896)` (compact: `#9aa7b3`) | `#11161c` |
| **Vàng (`gold`)** | `linear-gradient(135deg, #ffd66b, #c58a12)` (compact: `#e0b43a`) | `#1d1404` |
| **Kim Cương (`prismatic`)** | `linear-gradient(135deg, #6ee7f9, #c084fc, #f9a8d4)` | `#160c1f` |

### 1.7 Màu Chấm Điểm Match Report (`S–D`) & Thứ hạng trận

| Grade / Hạng | Màu chủ đạo (`--g`) | Nền Card Match Report |
| :--- | :--- | :--- |
| **Grade `S`** | `#ff5a6e` | `linear-gradient(180deg, color-mix(in srgb, #ff5a6e 24%, #0e141c), #0e141c 78%)` |
| **Grade `A`** | `#f7a21e` | `linear-gradient(180deg, color-mix(in srgb, #f7a21e 24%, #0e141c), #0e141c 78%)` |
| **Grade `B`** | `#2cc89b` | `linear-gradient(180deg, color-mix(in srgb, #2cc89b 24%, #0e141c), #0e141c 78%)` |
| **Grade `C`** | `#a3e635` | `linear-gradient(180deg, color-mix(in srgb, #a3e635 24%, #0e141c), #0e141c 78%)` |
| **Grade `D`** | `#7d8a9c` | `linear-gradient(180deg, color-mix(in srgb, #7d8a9c 24%, #0e141c), #0e141c 78%)` |
| **Top 1 (`.p1`)** | `#ffd23f` | `#ffd23f29` |
| **Top 2–4 (`.p2–p4`)** | `#4ade80` | `#4ade8026` |
| **Top 5–8 (`.p5–p8`)** | `#f87171` | `#f8717126` |

### 1.8 Border-Radius, Shadow & Spacing

- **Border radius**: Shell card `16px` (`filterbar`, `desktop-tier-row`), Replay round `14px`, Avatar large `13px`, Overlay panel / Grade card `12px`, Tier pill `11px`, Comp card / Input `10px`, Augment card / Hex container `8px–15px`, Champ avatar `7px` (`pinned`), Tiny item `3px`, Circular pill `999px`.
- **Shadows**:
  - Card active: `0 12px 32px rgba(0, 0, 0, 0.22), inset 0 -1px rgba(241, 190, 47, 0.12)`
  - Overlay container: `0 8px 28px rgba(0, 0, 0, calc(0.55 * var(--overlay-bg-alpha)))`
  - Match Report modal/panel: `0 30px 90px rgba(0, 0, 0, 0.58)`

---

## 2. Hình học Component Lõi (Đợt 1)

### 2.1 Bàn cờ Hex `4 × 7` (`HexBoard`) — Dùng chung cho Main SPA & Pinned Panel
- **Lưới**: CSS Grid `grid-template-columns: repeat(7, minmax(0, 1fr))` với 28 ô (`4 hàng × 7 cột`).
- **Tỷ lệ cạnh & Padding lệch phải**:
  - Mỗi ô: `aspect-ratio: 0.866` (lục giác đều nhọn đỉnh).
  - Hàng lẻ (`row = 1`, `row = 3`): dịch phải `transform: translateX(calc(50% + var(--hex-col-gap) / 2))`.
  - Hàng 2 trở đi (`nth-of-type(n + 8)`): chồng khít theo chiều dọc `margin-top: -18%`.
  - Khung ngoài chừa mép phải `padding-right: calc(pad + 7.2%)` để hàng so le không tràn viền.
  - Phiên bản Main SPA (`--hex-col-gap: 9px`, `max-width: 760px` hoặc `.compact` `560px`); Phiên bản Pinned Panel (`--gap: 3px`).
- **Cấu trúc 4 lớp trong mỗi ô Hex**:
  1. `::before`: khung viền lục giác ngoài (`clip-path: polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)`), `inset: -2px` (Main) / `-1px` (Overlay) tô màu theo `.cost-1..5`.
  2. `::after`: nền trong lục giác `inset: 1px` màu `#101a1e`.
  3. `.tile`: ảnh chân dung tướng `object-fit: cover; object-position: center 18%`, lớp gradient chân ảnh tối (`height: 42%`, `rgba(0,0,0,0.82)`).
  4. Phụ kiện trên ô:
     - Dấu sao (`.stars`): `top: 10%`, màu `#ffda55`, hiển thị `★★` hoặc `★★★`.
     - Ô trang bị (`.items`): `bottom: 26%` (Main) / `20%` (Panel), tối đa 3 icon `14×14px` (Main) / `12×12px` (Panel), nền pill `#0000009e`, đánh dấu viền xanh `#22c55e` + badge `✓` nếu đã cầm.
     - Tên tướng (`.board-slot-name`): chỉ bật ở chế độ Main (`bottom: 9%`, `0.52rem`, `text-shadow: 0 1px 4px rgba(0,0,0,.85)`).

### 2.2 Bộ Component Tái Sử Dụng
- `ChampionCard`: hỗ trợ biến thể kích thước (`tiny` 26px, `small` 31px, `panel` 44px / 39px, `card` 48px, `tier` 58px), viền `2px` theo `cost`, dot vàng carry (`.carry`), icon khóa nhỏ (`.lock`), sao vàng đáy thẻ, trạng thái `.owned` (`opacity: 0.32`), trạng thái `.new` (`+` xanh góc trên trái).
- `ItemBadge`: icon trang bị (`tiny` 17px, `small` 26px, `tray` 30px, `medium` 38px, `tier` 52px), badge hạng `S/A/B/C` góc trên phải (`13×13px`), dấu `✓` hoàn thành góc dưới phải, 2 mảnh nhỏ `12×12px` dưới chân khi hiển thị công thức, nút fallback chữ viết tắt nếu offline chưa tải icon.
- `TierBadge`: `42×42` pill bo `11px` (Main) hoặc badge vuông/tròn đặc (Overlay) cho `S/A/B/C` và badge `Custom` (`#12324a` / `#7fd3ff`).
- `TraitPill`: huy hiệu lục giác 5 cấp (`off`, `bronze`, `silver`, `gold`, `prism`), bản compact 1 cột (`112px` cạnh trái bàn cờ Pinned Panel) và bản card 2 cột (`up-traits` trong trình sửa/Main).
- `AugmentBadge`: thẻ lõi nâng cấp viền trái `3px` (`silver` / `gold` / `prismatic`) kèm `S/A/B/C` tier, thống kê Avg Placement / Top4% / Pick%.

---

## 3. Bố cục Cửa sổ chính — Main Desktop SPA (`src/renderer/**`)

### 3.1 Khung ứng dụng (`.app-shell`)
- **Grid 2 cột**: `grid-template-columns: 248px minmax(0, 1fr)`.
- **Sidebar cố định trái (`248px`, `padding: 22px 16px 18px`)**:
  - **Brand Header**: Logo hình học `TFTCoat` + phụ đề phiên bản `No-Overwolf`.
  - **Navigation (`.sidebar-nav`)**:
    1. `Đội hình` (`comps`) — Icon Grid
    2. `Gợi ý xoay bài (Flex)` (`flex`) — Icon Rotate/Sparkles
    3. `Giàn trận đầu game` (`early`) — Icon Hex
    4. `Thư viện & Tier List` (`library`) — Menu xổ nhóm con: *Tướng*, *Trang bị & Ma trận ghép*, *Lõi nâng cấp*, *Tộc / Hệ & Ấn*, *Cơ chế mùa & Balance*
    5. `Lịch sử & Replay` (`history`) — Icon Replay/Film
    6. `Cài đặt` (`settings`) — Icon Sliders
  - **Footer trạng thái live**: chấm xanh `.live-dot` + Patch hiện tại + trạng thái nguồn (`Sidecar DXGI` / `Simulator` / `Offline Cache`) + Region Riot.
- **Vùng chính (`.app-main`, `padding: 26px 30px 36px`)**:
  - **Topbar**: `page-kicker` (eyebrow vàng nhỏ) + `h1` lớn + nút action nhanh (*Đồng bộ Meta*, *Mở Pinned Panel Alt+Q*).
  - **Simulator Control Strip (`SimulatorBar`)**: thanh điều khiển gọn ngay dưới Topbar cho phép Chạy / Tạm dừng / Bước / Reset / Nhảy nhanh 6 pha (`Planning`, `Augment`, `Carousel`, `Armory`, `Combat`, `Ended`) và nút *Quét ROI* gửi Sidecar.

### 3.2 Chi tiết 6 Khu vực Chức năng Chính
1. **Comps Explorer & 4×7 Builder (`CompsPage`)**:
   - **Filterbar** (`.filterbar`): Lọc Tier (`ALL/S/A/B/C`), Playstyle, Ô tìm kiếm tên bài/tướng, ô dán & Import mã Riot Team Planner (`02...TFTSet...`), nút *Tạo bài 4×7*, nút *Đồng bộ Meta*.
   - **Danh sách thẻ bài (`.comp-card`)**: `min-height: 122px`, grid `minmax(180px, 245px) minmax(0, 1fr) auto`:
     - Trái: `tier-rail` 5px + `tier-pill` 42×42 + tên bài, patch/avg/top4%/playstyle.
     - Giữa: dãy tướng `48×48` kèm `17×17` item icon dưới chân và số sao.
     - Phải: nút Copy mã Team Planner, nút Pin lên Overlay, nút Xóa (nếu custom), nút Sổ chi tiết.
   - **Accordion Chi tiết / Side Detail**: Cột trái `HexBoard` 4×7 + dãy `TraitPill`; cột phải Carry Item Builds + Augment gợi ý + mini-grid `Early / Mid / Final` + hướng dẫn xếp bài & lên cấp.
   - **Trình dựng bài 4×7 Custom Builder**: Chọn tướng & click/thả vào lưới Hex 4×7, đặt tên & Tier, lưu vào `CustomCompsStore`.
2. **Flex Builder (`FlexBuilderPage`)**:
   - Bố cục 3 cột chuẩn `.suggest-grid` (`minmax(330px, 0.95fr) minmax(460px, 1.55fr) minmax(300px, 0.9fr)`):
     - Cột 1 (*Tài nguyên đang có*): Chọn tối đa 8 Trang bị/Mảnh, 8 Tướng (lọc theo tab giá 1–5v), 3 Lõi nâng cấp (kèm modal/search lọc theo bậc Bạc/Vàng/KC).
     - Cột 2 (*Xếp hạng xoay bài*): Kết quả từ `evaluateFlex` (75% Đồ / 25% Lõi, `SWITCH_MARGIN = 8`), hiển thị điểm tổng, `% đồ khớp`, `% lõi khớp`, huy hiệu sẵn sàng đổi bài.
     - Cột 3 (*Xem nhanh & Ghim*): Hiển thị `HexBoard` của bài được chọn + nút *Ghim lên Overlay*.
3. **Giàn trận đầu game (`EarlyGuidePage`)**:
   - Lưới card `.early-formation-row` (`minmax(180px, 240px) 1fr`): tên bài giữ máu + tướng holder → carry đích + Stage áp dụng (`2-1..3-2`) + hàng avatar `48×48` viền xanh `#22c55e` + mini lưới Hex + ghi chú chuyển đồ.
4. **Meta & Tier List (`MetaLibraryPage`)**:
   - Thanh tab `.tier-group-tabs` màu vàng `#f1c333` khi active: *Tướng*, *Trang bị & Ma trận ghép*, *Lõi*, *Tộc / Hệ & Ấn*, *Cơ chế Mùa & Balance*.
   - Hiển thị theo hàng `.desktop-tier-row` (`S / A / B / C` với cột nhãn trái `96px` dải gradient), thẻ tướng hiển thị `unlockRule` nếu có, tab Trang bị tích hợp **Ma trận công thức 2 mảnh**, tab Cơ chế mùa hiển thị Bảng mốc thưởng (Reward Track), mốc Hyperpop và Balance Notes.
5. **Lịch sử đấu, Phiếu điểm S–D & Video Review (`HistoryReviewPage`)**:
   - Thanh Insights `20 / 50 / 100` trận (Tổng số trận, Hạng TB, Tỷ lệ Top 4, Tỷ lệ Top 1).
   - Card trạng thái quay phim `.rec-status` với chấm đỏ `.rec-dot.on` nhấp nháy khi ghi (chế độ Opt-in: Bắt đầu / Dừng quay MP4, Xóa file).
   - Bố cục `.replay-layout` (`236px` danh sách trận dính + vùng chi tiết):
     - Thẻ tóm tắt `.replay-summary` (Hạng `.p1..p8`, Level, Stage cuối, W/L, Comp đích).
     - **Phiếu điểm 5 Trục (`MatchReportEngine`)**: 5 `.mr-card` (`economy`, `comp`, `items`, `augments`, `balance`) với điểm số lớn `3.7rem` tô theo màu grade `S–D`, tag nhận xét ngắn, mô tả chi tiết.
     - **Trình phát Replay `tft-rec://video/<id>`** + danh sách vòng đấu `.replay-round` (`58px` badge Stage vàng/xanh lá): bấm mốc thời gian để tua nhanh `<video>` tới đúng `videoSec`.
     - **AI Match Review (SSE)**: Nút *Chấm bài tự động* + ô nhập câu hỏi hậu trận stream từng token.
6. **Cài đặt 4 Tab (`SettingsPage`)**:
   - **Tab 1 — `Công cụ trong trận`**: lưới 2 cột `.tool-grid` với 13 thẻ bật/tắt (`tool-card.on` nền `#2a2313`, viền vàng `#d9a91f`) tương ứng 13 cờ `config.features`.
   - **Tab 2 — `Phím tắt`**: lưới 2 cột `.hotkey-list` cho 5 phím (`main`, `panel`, `tray`, `chat`, `icons`) kèm ô gán phím viền vàng & nút Reset mặc định.
   - **Tab 3 — `Hiển thị & Vision`**: 3 thanh trượt `overlayStyle` (`bgAlpha`, `opacity`, `size`) kèm **khung xem trước (Live Style Preview)** không `backdrop-filter`, cài đặt `modelsDir`, `vision.captureBackend` (`dxcam`/`wgc`/`mss`), `heartbeatMs`, `postClickDelayMs`, `augmentConfThreshold`, `onnxThreads`, hiển thị ngôn ngữ WinRT OCR + `avgCaptureMs`, nút *Reset ROI 1920×1080*.
   - **Tab 4 — `Chung & Chẩn đoán`**: Chọn ngôn ngữ `vi`/`en`, Riot Region, `metaFeedUrl`, `riotApiKey`, `aiProvider` (`endpointUrl`/`model`/`apiKey`), công tắc Khởi động cùng Windows, Discord Rich Presence, Tự động quay MP4 (Opt-in), kiểm tra trạng thái Admin/VC++ x64/Crash phiên trước, nút *Ép Borderless*, *Xuất gói chẩn đoán*, *Kiểm tra cập nhật*.

---

## 4. Đặc tả 12 Cửa sổ Overlay trong trận (`src/overlays/**`)

> Mọi overlay đều sử dụng `overlay-tokens.css` với `--overlay-bg-alpha`, `--overlay-opacity`, `--overlay-scale`, hoàn toàn **KHÔNG dùng `backdrop-filter`**. Đã giữ nguyên tương thích 100% với `OverlayWindowManager` và `ReplaySimulatorProvider`.

| # | Window ID | Phân loại | Kích thước / Tỷ lệ gốc (`hud-layout.js` & controllers) | Đặc tả giao diện & tương tác |
| :-: | :--- | :--- | :--- | :--- |
| **1** | `pinned-panel` | Core | `collapsed`: `440×106` (`mini`: `440×36`), `expanded`: `440×500`, `picker`: `440×480`, `unitPicker`: `1180×640`. Mặc định neo trái HUD Bảng điểm (`hud-layout.js`). | Thanh tiêu đề: grip `⠿`, Tier badge `18×18`, Tên bài, nút `Đổi` / `Bỏ chốt` / `✎` / `▼` / `–` / `⋯` (`Mã`, `Mở app`, `Độ đậm`, `Bỏ note 2★`) / `✕`. Thanh `StageTabs` pill (`GĐ 2-1`, `Mid`, `Cuối game`). Dải tướng `44×44` (`39×39` khi >9): mờ `.owned`, dấu `+` `.new`, chấm vàng `.carry`, icon khóa `.lock`, thẻ `.unit-swap` `⇄`. Khi sổ rộng: cột trái `112px` `TraitPill` + phải `HexBoard` 4×7 + hàng Carry/Đồ + Tạo tác + Mảnh đang thiếu. Chế độ `picker` có search + nút tạo nhanh + danh sách đội. |
| **2** | `shop` | Core | Full-screen click-through phủ 5 ô cửa hàng (`DEFAULT_ROI_PROFILE.shopSlots`). | Viền sáng vàng `#ffcf1a` bo `5px` (`box-shadow` glow vàng ấm) ôm khung thẻ Shop + huy hiệu tròn `#ffcf1a` viền `#1a1200` phía trên góc thẻ hiển thị lý do (`Mục tiêu` / `Roll 3★` / `Giữ máu`), ẩn khi `reason === 'skipped-two-star'` hoặc `'none'`. |
| **3** | `augment` | Core | 3 thẻ badge nổi phía trên 3 thẻ Lõi (`DEFAULT_ROI_PROFILE.augmentCards`). | Pill `rgba(8, 12, 18, 0.88)` bo `8px`, viền vàng `#f1be2f` nếu thuộc bài đang ghim (`.from-comp`). Gồm ô hạng `30×30` (`S/A/B/C/?`), tên lõi chuẩn `vi/en`, dòng meta (`ONNX 92%` / `WinRT OCR`, Win%, hợp bài). |
| **4** | `item-tray` | Core | Rộng `272px`, cao `70..680px` tự co, hỗ trợ zoom `0.8..1.6`. | Header `KHAY ĐỒ` + tên bài + `−/+` zoom, `⌂`, `◐`, `✕`. Phần 1: `MẢNH ĐANG CÓ GHÉP RA` (tối đa 4 hàng recipe viền vàng `rgba(241,190,47,0.55)`) + gợi ý *thiếu 1 mảnh*. Phần 2: `ƯU TIÊN TRANG BỊ` theo từng carry (`30×30` đồ chính `>` `22×22` đồ thay thế, 2 mảnh `12×12` dưới chân sáng/mờ, badge hạng `S/A/B/C`, click đánh dấu `✓` đã ghép). Phần đáy: dải `KHAY`, `TRÊN TƯỚNG`, `Ở HÀNG CHỜ`. |
| **5** | `carousel` | Core | Rộng `32%`, cao `56%`, vị trí `(26%, 20%)` — có kéo thả. | Card nền `--bg-overlay-carousel` viền vàng `rgba(255, 218, 101, 0.7)`. Header `TFTCoat · Đi chợ` + tên bài. Mỗi hàng grid 4 cột: badge hạng tròn + icon item `2.4em` viền vàng đồng + tên item + icon tướng tròn viền màu cost kèm pill tag (`Chủ lực`, `Lên 2★`, `Đang có`, `Trong bài`, `Đã lấy`). |
| **6** | `armory` | Core | Phủ vùng Armory (`armoryScanArea`), mỗi lựa chọn 1 cụm badge. | Badge hạng tròn `S/A/B/C` nổi phía trên + thanh pill ngang `rgba(8, 12, 18, calc(0.75 * var(--overlay-bg-alpha)))` chứa tối đa 3 avatar tướng tròn viền màu giá tiền (nên lắp cho ai). |
| **7** | `balance` | Tactical | Rộng `23.6%`, cao `4.6%`, vị trí đáy cạnh HUD (`leftDx: 0.205, bottom: 0.8593`). | Thanh chia 2 cực: Tank gradient xanh `#5db0ff → #2d79c7` vs Dame gradient đỏ `#ff5a70 → #c4283d`, vạch trắng mục tiêu `50%`, dải vùng an toàn xanh lá (`35%–65%`) và nhãn `▲ Mốc 50%` bên dưới; viền phát sáng vàng khi `low-tank` / `low-dame`. |
| **8** | `streak-alert` | Tactical | Rộng `60%`, cao `9%`, neo giữa trên `top: 12%`. | Thanh pill bo tròn lớn `rgba(12, 9, 4, 0.90)` với viền phát sáng cam `#ff9f1a`, icon tam giác cảnh báo SVG, tiêu đề cam `#ffb547` (`Stage 2-6 · Cảnh báo chuỗi thua`) + lời khuyên giữ/phá chuỗi. |
| **9** | `set-mechanics` | Tactical | Cụm icon nổi `34×34` (`reward` / `unlock` / `hyperpop`), popup mở rộng: Unlock `430×max 500`, Reward `250..600×max 640`, Hyperpop `300/590×max 340`. | Hàng nút tròn `34×34` viền vàng kèm badge đếm tím/xanh. Khi mở popup: (a) **Mở khóa tướng**: danh sách hàng `96px` gồm avatar tướng, chip công thức mảnh/tướng/cấp, thanh tiến độ vàng hoặc dấu `✓` xanh lá; (b) **Mốc thưởng**: hàng `86px` từng cấp (cấp hiện tại viền vàng, cấp kế tiếp xanh dương) với lưới 4 thẻ quà `92px`; (c) **Hyperpop / Collab**: danh sách gọn `34px` viền hồng `#ff8ad0`. |
| **10** | `ai-chat` | Tactical | Thu gọn: bong bóng tròn `46×46` gradient vàng (`#ffe08a → #f1be2f → #b8860b`). Mở rộng: min `240×200`, scale `1.2`, resize 8 cạnh/góc. | Header kéo được với avatar `AI`, tên bài đang ghim, nút `Xoá` / `◐` / `–`. Danh sách tin nhắn (user bong bóng nâu-vàng `--me`, assistant khung tối `--line`, con trỏ nhấp nháy `▍` khi SSE stream). Gợi ý 3 chip câu hỏi nhanh theo ngữ cảnh lõi/bài, form gửi `Enter` + nhãn phím `Alt+A / Esc`. |
| **11** | `hotkey-reminder` | Tactical | Rộng `62%`, cao `6%`, neo đỉnh giữa `top: 3.5%`. | Thanh pill ngang `rgba(9, 13, 19, 0.88)` viền vàng `rgba(241, 190, 47, 0.75)`, logo `TFTCoat` SVG + 5 cặp `<kbd>` phím nổi 3D (`border-bottom-width: 1.8vh`, nền `#131a23`, viền `#3b4757`) + nhãn hành động (`Alt+C`, `Alt+Q`, `Alt+W`, `Alt+A`, `Alt+E`). |
| **12** | `flex-banner` | Tactical | Banner nổi nhỏ gọn góc trên/dưới HUD. | Khung viền nét đứt vàng `#f1be2f` (`rgba(241, 190, 47, 0.08)`), hiện tên bài Flex cao điểm nhất, huy hiệu chuẩn bị Lv9 (`.rich` xanh / `.poor` đỏ), % khớp đồ+lõi, và nút `Chốt` 1-click gọi `acceptFlexPivot`. |

---

## 5. Lộ trình Triển khai Cuốn chiếu (Giai đoạn 3 — Chờ duyệt)

1. **Đợt 1 — Design System & Component lõi**:
   - Tạo `src/renderer/styles/tokens.css` & `src/overlays/styles/overlay-tokens.css` + dictionary UI song ngữ `vi`/`en`.
   - Tạo bộ component tái sử dụng sạch: `HexBoard`, `ChampionCard`, `ItemBadge`, `TierBadge`, `TraitPill`, `AugmentBadge`, `TftCoatMark`.
   - Kiểm chứng: `npm run typecheck && npm run build`.
2. **Đợt 2 — 12 Cửa sổ Overlay trong trận (`src/overlays/**`)**:
   - Nâng cấp trọn bộ 6 Core Overlays + 6 Tactical Overlays bám sát bảng Mục 4, kiểm tra không có `backdrop-filter: blur()`, chạy mượt với `ReplaySimulatorProvider`.
   - Kiểm chứng: `npm run typecheck && npm run build`.
3. **Đợt 3 — Main Desktop SPA (`src/renderer/**`)**:
   - Dựng Sidebar 248px + Topbar + `SimulatorBar` + 6 trang chức năng (`CompsPage`, `FlexBuilderPage`, `EarlyGuidePage`, `MetaLibraryPage`, `HistoryReviewPage`, `SettingsPage`) đúng bố cục Mục 3.
   - Kiểm chứng cuối cùng: `git status` xác nhận **CHỈ** `src/renderer/` và `src/overlays/` thay đổi (cùng `UI_DESIGN_SPEC.md`), sau đó chạy `npm run typecheck && npm run test && npm run build` đạt **100% PASS**.
