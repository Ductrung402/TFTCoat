# Phân tích tính năng Mở Smeech & Flex Hệ — TFTCoat (TFT Set 19)

> Tài liệu tổng hợp phân tích nghiệp vụ TFT Set 19, hiện trạng mã nguồn trong `C:\Users\ADMIN\Desktop\Tool\TFTCoat`, 4 điểm nghẽn đã kiểm chứng và thiết kế kỹ thuật đề xuất cho hai tính năng **Mở Smeech (`DA_Smeech19`)** và **Flex Hệ (Trait-Flex / Collab Solver)**.

---

## 1. Bản chất bài toán trong TFT Set 19

### 1.1. Tính năng Mở Smeech (`DA_Smeech19`)

- **Dữ liệu đã xác minh trong `resources/meta-cache/static-catalog.json` (dòng 2734–2770)**:
  - `cost`: `7` vàng
  - `requiredLevel`: `9`
  - `unlockRule.description.vi`: `"Kích hoạt 9 tộc/hệ không phải duy nhất trở lên."` (`type !== 'unique'`)
- **Quy trình thực chiến**:
  1. Trước khi lên cấp 9, giữ sẵn một vài tướng phụ có 2–3 tộc/hệ trên hàng chờ (bench).
  2. Tốt nhất thực hiện hoán đổi sang đội hình 9 tộc/hệ trong vòng đấu quái (PvE) để tránh mất máu oan.
  3. Kiểm tra bảng tộc/hệ đủ **9 tộc/hệ không độc nhất** đang sáng (hệ độc nhất 1 tướng không được tính).
  4. Sau khi đủ điều kiện, Smeech được đảm bảo xuất hiện ở cửa hàng kế tiếp — giữ sẵn ít nhất 7 vàng để mua.
  5. Khi đã sở hữu Smeech trên sân hoặc hàng chờ, bán tướng tạm và quay lại khung bài chính; Smeech đã mở khóa vĩnh viễn cho trận đấu đó.
- **Bài toán mà TFTCoat cần giải cho người chơi**:
  1. Đếm chính xác số tộc/hệ non-unique đang kích hoạt từ bàn cờ/khung ghim hiện tại cộng thêm các Ấn (`Emblem`) đang cầm (`X / 9`).
  2. Tìm phương án kẹp ít tướng nhất / tốn ít vàng nhất / thay ít ô nhất từ khung hiện tại để chạm mốc `9` tộc/hệ không độc nhất tại Level 9 (hoặc Level 8 nếu có Vương Miện / Ấn).
  3. Tự động highlight trên **Shop Overlay** những tướng 2–3 tộc/hệ "mồi" cần mua giữ sẵn ở hàng chờ khi đang ở Stage 4–5 (Level 8 chuẩn bị lên 9) và bật mục tiêu *Mở Smeech*.

### 1.2. Tính năng Flex Hệ (Xoay bài theo Tộc/Hệ & Collab động)

Trong TFT Set 19, **Flex Hệ** gồm 2 lớp bài toán khác nhau:

1. **Flex Hệ tổng quát (Trait-Aware Flex / Trait Web Solver)**:
   - Khác với *Comp Flex* (chỉ chấm điểm các bài meta đóng cứng), **Flex Hệ** xuất phát từ **tập tướng lõi + Ấn (`Emblem`) + mảnh đồ đang có** để trả lời: *"Với 4–5 tướng khung này và các Ấn hiện tại, ở Level 7 / 8 / 9 nên kẹp thêm những tướng nào để kích hoạt được nhiều mốc hệ mạnh nhất, ít hệ lẻ (`1/2`, `2/3`) nhất và giữ cân bằng Công/Thủ?"*
2. **Collab Flex (Cơ chế mùa Set 19)**:
   - Mỗi trận Set 19 chọn ngẫu nhiên một nhóm **5–6 tướng** sở hữu tộc `Collab` (cộng `Sona` cố định).
   - Trong `resources/meta-cache/static-catalog.json`, `DA_Sona19` có `cost: 7`, `requiredTrait: "Collab"`, `requiredLevel: 10`, điều kiện `"Tướng Collab được truyền cảm hứng 20 lần trong giao tranh người chơi."`
   - Người chơi cần chọn/nhận diện nhóm tướng `Collab` của trận hiện tại, rồi app tự tính khung **Lv 7 / Lv 8 / Lv 9** xoay quanh nhóm Collab đó (kích mốc `3` hoặc `5 Collab`, đồng thời nối chéo các tộc/hệ phụ của nhóm tướng Collab vừa random để tích *Inspired* mở khóa `Sona` và tích tài nguyên lên Fast 9/10).

---

## 2. Hiện trạng & 4 Điểm nghẽn đã kiểm chứng trong TFTCoat

Đối chiếu mã nguồn thực tế cho thấy cả hai tính năng mới dừng ở khung hiển thị sơ khai và đang vướng **4 lỗi/khoảng trống lớn**:

### Điểm nghẽn #1 (Nghiêm trọng nhất) — Dữ liệu `traits` & `breakpoints` trong `static-catalog.json` bị thiếu và sai lệch

Trong `src/core-domain/meta/riot-ddragon-provider.ts` (dòng 540–650), do Riot Data Dragon không trả về quan hệ `champion -> traits[]` và mốc kích hoạt từng hệ:

- **Hardcode toàn bộ mốc hệ không phải `unique` thành `[2, 4, 6]`** (`riot-ddragon-provider.ts` dòng 551–555): khiến các hệ như `DA_Collab19`, `DA_EDM19`, `DA_Encore19`, `DA_DemonVision19` đều bị ghi mốc `[2, 4, 6]` trong `resources/meta-cache/static-catalog.json`.
- **Suy đoán `traits` của tướng bằng regex ID + `roleClassLookup`** (`riot-ddragon-provider.ts` dòng 606–650): dẫn đến hàng loạt tướng bị mất gần hết Tộc (Origin), ví dụ:
  - `DA_Smeech19` chỉ còn `["Tốc Kích"]` (`static-catalog.json` dòng 2734–2770).
  - `DA_Taric19`, `DA_Syndra19`, `DA_Shyvana19`, `DA_Swain19`, `DA_Vi19` chỉ còn đúng 1 hệ (`Vệ Sĩ` hoặc `Pháp Sư`).
- **Hệ quả**: Không thể đếm đúng số tộc/hệ kích hoạt để giải bài toán **Mở Smeech (`>= 9` hệ)** hay **Flex Hệ / Collab** nếu chưa đồng bộ lại `champion.traits[]` và `trait.breakpoints[]` từ nguồn đầy đủ (`src/core-domain/meta/community-dragon-provider.ts` hoặc bảng ánh xạ trait chuẩn Set 19).

### Điểm nghẽn #2 — `SetMechanicsEngine` chưa có bộ giải Mở Smeech & Collab mới chỉ nhặt tham lam

Trong `src/strategy-engine/set-mechanics-engine.ts` (dòng 28–108):

- **`evaluateSetMechanics` (Unlock)**: Chỉ đọc danh sách `state.unlockedChampionIds` có sẵn để hiển thị `"Đã mở"` / `"Chưa mở"`, **không tính tiến độ**, **không đếm số tộc/hệ non-unique đang bật**, và **không gợi ý bộ tướng cần kẹp để đạt 9 hệ mở Smeech**.
- **`buildCollabCompForLevel` (Collab)**: Chỉ sắp xếp toàn bộ `catalog.champions` theo `cost` giảm dần rồi nhặt tham lam tướng có `/collab/i` hoặc thêm 1 trait chưa xuất hiện (`newTraitCount > 0`) — **không kiểm tra mốc breakpoint có thực sự kích hoạt hay không** (dễ nhặt tướng hệ lẻ `1/2`), không cho chọn nhóm tướng Collab ngẫu nhiên của trận đấu, và không tính Ấn/tướng đang sở hữu.
- Giao diện `src/overlays/tactical/SetMechanicsOverlay.tsx` hiện chỉ hiển thị tĩnh rule text của Unlock và một dãy chip tướng của Collab.

### Điểm nghẽn #3 — `FlexEngine` hiện là "Comp Flex" chứ chưa phải "Flex Hệ" (và bỏ qua `championIds`)

Trong `src/strategy-engine/flex-engine.ts` (dòng 33–120):

- `FlexInputContext` có nhận `championIds: string[]`, nhưng bên trong `evaluateFlexComps(...)` **không hề sử dụng `ctx.championIds`**, và cũng **không xét Ấn (`emblem`) hay độ trùng khớp Tộc/Hệ**.
- Công thức hiện tại chỉ chấm `0.75 * itemScore + 0.25 * augmentScore` (với `SWITCH_MARGIN = 8`, xét pivot từ Stage `3-2`) so với danh sách `comps` meta cố định.
- **Hệ quả trực tiếp trên `src/renderer/pages/FlexBuilderPage.tsx`**: Khi người dùng bấm chọn tới 8 *"Tướng đang giữ"* ở Cột 1, điểm xếp hạng ở Cột 2 **không thay đổi gì** vì `championIds` bị bỏ qua.

### Điểm nghẽn #4 — Giới hạn tầm nhìn No-Overwolf (3D Board vs `ownedUnits` + Trait Sidebar)

- Kiến trúc No-Overwolf hiện tại không đọc trực tiếp 3D board, mà suy luận tướng đang sở hữu qua `ownedUnits` (`ShopPurchaseTracker` + chỉnh tay) và `itemBench` (nhận diện các Ấn trong `static-catalog.json`).
- Vì vậy, cả **Mở Smeech** lẫn **Flex Hệ** muốn chính xác trong trận thực cần:
  - Kết hợp `ownedUnits` + `itemBench` (Ấn) + nút **chọn nhanh tướng cốt lõi / nhóm Collab** trực tiếp trên Overlay hoặc Main UI.
  - (Tùy chọn nâng cao sau này): đọc cột **Trait Panel bên trái màn hình** (nơi TFT hiển thị sẵn số lượng và màu mốc các tộc/hệ đang bật trên sân).

---

## 3. Thiết kế kiến trúc & Thuật toán đề xuất (Pure TS, `< 5ms`, Zero Input Lag)

Cả hai bộ giải nên đặt hoàn toàn trong **Pure TypeScript (`src/strategy-engine/`)** để chạy unit test độc lập bằng Vitest và phản hồi tức thì (`< 5ms`), không ảnh hưởng chuột/FPS.

### 3.1. Nền dữ liệu bắt buộc (Prerequisite)

- Nâng cấp bước hợp nhất dữ liệu trong `CompositeMetaProvider` / `RiotDDragonProvider`:
  - Giữ `iconUrl` & `unlockRule` từ Riot Data Dragon Set 19.
  - **Merge `champion.traits[]`, `trait.type` (`origin` / `class` / `unique`) và `trait.breakpoints[].min`** từ CommunityDragon `vi_vn.json` (`src/core-domain/meta/community-dragon-provider.ts`) hoặc bảng tĩnh fallback offline `resources/data/set19-traits-map.json`.
  - Xác định rõ danh sách `unique` traits (loại khỏi bộ đếm 9 hệ của Smeech) và ánh xạ `emblemItemId -> traitId`.

### 3.2. Bộ giải Mở Smeech (`src/strategy-engine/smeech-unlock-solver.ts`)

- **Đầu vào**:
  - `lockedUnits: string[]` (tướng core muốn giữ lại, mặc định lấy từ `ownedUnits` hoặc khung bài đang ghim).
  - `emblems: string[]` (các Ấn phát hiện từ `itemBench` hoặc người chơi chọn tay).
  - `maxSlots: number` (mặc định `9`, hoặc `8`/`10` nếu có Vương Miện / lên cấp 10).
  - `mode: 'cheapest' | 'min_swaps' | 'combat_viable'`:
    - `cheapest` (ưu tiên vòng Quái PvE): ưu tiên tướng 1–3 vàng rẻ nhất mang nhiều tộc/hệ mốc `min <= 2`.
    - `min_swaps`: giữ tối đa tướng đang sở hữu (`ownedUnits`), chỉ đề xuất tướng mồi cần mua thêm.
    - `combat_viable`: kích đủ 9 hệ nhưng ưu tiên khung giữ được sức chiến đấu (tank + carry).
- **Thuật toán (Beam Search có cắt tỉa)**:
  - Tiền lọc ứng viên: loại tướng chưa mở khóa (`unlockRule !== null && !unlocked`), ưu tiên tướng đóng góp nhiều trait non-unique có `min <= 2` (tướng cầu nối 3 hệ hoặc cặp 2 tướng cùng kích 2 hệ `2/2`).
  - Tìm kiếm Beam Search (`beam = 60`, tối đa `maxSlots` bước):
    - Trạng thái = `(pickedChamps, traitCounts, activeNonUniqueCount, goldCost, swapsNeeded)`.
    - Hàm lượng giá mỗi bước: thưởng mạnh khi hoàn thành mốc `min` (`+10` mỗi hệ bật mới), thưởng nhẹ cho hệ đang `min - 1` (`+3` vì chỉ cần thêm 1 tướng), cho `0` điểm với hệ `unique`, trừ chi phí vàng / số tướng chưa sở hữu.
- **Đầu ra**:
  - `currentActiveNonUnique`: số hệ không độc nhất hiện tại (`VD: 6 / 9`) kèm danh sách hệ đang bật & hệ thiếu đúng 1 mảnh (`1/2`, `2/3`).
  - `topSolutions` (top 3 phương án đạt `>= 9` hệ): danh sách tướng, tổng vàng cần mua thêm, các tướng còn thiếu cần mua (nối trực tiếp vào `src/strategy-engine/shop-suggest-engine.ts` để **highlight trên Shop Overlay** khi bật mục tiêu *Mở Smeech*), và mã **Riot Team Planner** copy 1-click.

### 3.3. Bộ giải Flex Hệ & Collab (`src/strategy-engine/trait-flex-engine.ts` + nâng cấp `flex-engine.ts`)

1. **Nâng cấp `evaluateFlexComps` (`src/strategy-engine/flex-engine.ts`)**:
   - Sử dụng `ctx.championIds` và bổ sung `emblems` thay vì bỏ trống.
   - Khi có dữ liệu tướng hoặc Ấn, chuyển trọng số động: **`55%` Trang bị + `20%` Lõi + `25%` Khớp Tướng/Tộc/Ấn** (cộng thưởng mạnh khi Ấn đang cầm khớp `comp.neededEmblems`).
   - Khắc phục triệt để lỗi chọn tướng đang giữ không làm thay đổi thứ hạng trên `FlexBuilderPage.tsx`.
2. **Bộ sinh khung Flex Hệ động (`solveTraitFlexBoard` — bao gồm chế độ Collab)**:
   - **Đầu vào**:
     - `targetLevel` (`7 | 8 | 9`),
     - `coreUnits` (chủ lực / tướng đang cầm),
     - `activeEmblems` (Ấn đang có),
     - `collabRoster?: string[]` (tùy chọn: 5–6 tướng mang hệ `Collab` được random trong trận hiện tại, chọn nhanh trên `SetMechanicsOverlay` tab `Collab` hoặc `FlexBuilderPage`).
   - **Hàm mục tiêu tối ưu (Synergy Score)**:
     - `Score = sum(giá trị mốc hệ đã bật: Đồng / Bạc / Vàng / Kim Cương) + điểm chất lượng bậc tướng + điểm cân bằng Công/Thủ (50% ± 15%) - phạt hệ lẻ chưa kích mốc`.
     - Khi bật chế độ **Collab**: ép ràng buộc kích mốc `3 Collab` (Lv7–8) hoặc `5 Collab` (Lv8–9), tự động nối các hệ phụ của nhóm Collab trận đó để tối ưu số mốc phụ kích hoạt.
   - **Đầu ra**:
     - Top 3 khung đội hình ở cấp `7 / 8 / 9` kèm danh sách `TraitPill` đã kích mốc thực tế, tỷ lệ Tank/Dame, nút **Ghim lên Pinned Panel** và **Copy mã Team Planner**.

---

## 4. Lộ trình triển khai đề xuất (3 bước)

| Bước | Hạng mục | File chính | Tiêu chí kiểm chứng |
| :-: | :--- | :--- | :--- |
| **1** | **Chuẩn hóa dữ liệu Tộc/Hệ Set 19** | `community-dragon-provider.ts`, `riot-ddragon-provider.ts`, `resources/data/set19-traits-map.json`, `static-catalog.json` | 94 tướng có đủ `traits[]` (gồm cả Origin & Class), 50 tộc/hệ đúng `breakpoints[]` thực tế, `DA_Smeech19` không bị thiếu tộc, `type !== 'unique'` chính xác. |
| **2** | **Pure TS Solvers + Unit Tests** | `smeech-unlock-solver.ts`, `trait-flex-engine.ts`, `flex-engine.ts`, `set-mechanics-engine.ts`, `shop-suggest-engine.ts` | Test Vitest kiểm tra solver Mở Smeech trả về phương án hợp lệ `>= 9` hệ non-unique `< 5ms`; `evaluateFlexComps` đổi điểm khi thay `championIds`/`emblems`; `solveTraitFlexBoard` kích đúng `3/5 Collab`; `tsc --noEmit` 0 lỗi. |
| **3** | **Tích hợp UI & Overlay** | `SetMechanicsOverlay.tsx`, `FlexBuilderPage.tsx` | Tab `Unlock` hiển thị bộ đếm `X/9` hệ Smeech + top 3 phương án + highlight Shop; tab `Collab` cho tick nhóm Collab trận đấu; `FlexBuilderPage` bổ sung chế độ Flex Hệ & Mở Smeech và ghim/copy mã Team Planner 1-click. |
