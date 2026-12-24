# TASK: Triển khai tính năng Mở Smeech (1 Round) & Flex Hệ / Collab (Nhiều Round) với Auto-Clipboard từ Bảng Đội Hình

## 1. Tài liệu & Mã nguồn tham chiếu bắt buộc
Đọc kỹ `Docs/SmeechFlex.md` và các tệp sau trước khi viết code:
- `resources/meta-cache/static-catalog.json`
- `src/core-domain/meta/riot-ddragon-provider.ts`
- `src/core-domain/meta/community-dragon-provider.ts`
- `src/core-domain/meta/composite-meta-provider.ts`
- `src/core-domain/codec/team-planner.ts`
- `src/core-domain/schemas/app-config.ts`
- `src/strategy-engine/set-mechanics-engine.ts`
- `src/strategy-engine/flex-engine.ts`
- `src/strategy-engine/team-balance-engine.ts`
- `src/strategy-engine/shop-suggest-engine.ts`
- `src/strategy-engine/strategy-facade.ts`
- `src/renderer/pages/FlexBuilderPage.tsx`
- `src/renderer/pages/SettingsPage.tsx`
- `src/overlays/tactical/SetMechanicsOverlay.tsx`
- `src/overlays/core/PinnedPanelOverlay.tsx`
- `src/overlays/core/ShopOverlay.tsx`
- `src/shared/ipc/contract.ts`, `src/preload/index.ts`, `src/main/index.ts`, `src/renderer/store/app-store.ts`

## 2. Nghiệp vụ cốt lõi & Nguyên tắc kiến trúc
**Luồng người dùng thực chiến (Auto-Clipboard, không cần Alt+Tab):**
Trong game TFT, người chơi mở **Bảng Đội Hình (Team Planner)** → bấm **Chụp nhanh (Snapshot)** → bấm **Sao chép (Copy)** → đóng bảng. Electron Main Process tự phát hiện chuỗi mã Team Planner hợp lệ mới trên clipboard → tự giải mã qua `team-planner.ts` thành `currentBoard` → tự ghép thêm **Ấn (`Emblem`)** từ `itemBench` → chạy bộ giải Pure TS (`< 5ms`) và cập nhật thẳng kết quả lên **Overlay** lẫn **FlexBuilderPage**. (Vẫn giữ nút dán tay làm dự phòng và công tắc bật/tắt Auto-Clipboard trong Cài đặt.)

Hai bài toán được tách bạch hoàn toàn theo vòng đời:
1. **Mở Smeech (`DA_Smeech19`) — Vòng đời 1 Round tạm thời:**
   - Chạm `>= 9` tộc/hệ không độc nhất (`type !== 'unique'`) trong **1 vòng** (ưu tiên vòng Quái PvE), nhắc giữ tối thiểu `7` vàng để mua Smeech ở shop kế tiếp, sau đó 1-click hoàn tác về khung bài chính (`savedMainBoard`).
   - Không ép bán tướng core — ưu tiên tách tướng rời sân thành **tạm cất lên hàng chờ (`tempBenchUnits`)** và cảnh báo nếu vượt số ô trống trên hàng chờ.
   - Ở `Lv 9–10`, vì tỉ lệ ra tướng 1–2 vàng rất thấp: nếu tướng 1–2 vàng **đã có sẵn** (`currentBoard` / `benchUnits`) thì tận dụng ngay (`expectedCost = 0`), còn nếu **phải roll mới** thì ưu tiên tuyệt đối tướng **3–4–5 vàng** theo chi phí sở hữu kỳ vọng.
2. **Flex Hệ / Collab — Vòng đời Nhiều Round dài hạn:**
   - Xây khung bài **đánh bền vững nhiều vòng** (Stage 4–6), loại bỏ tướng dư mốc (`3/2`, `5/4`), giảm hệ lẻ (`1/2`, `2/3`), tối ưu tổng sức mạnh mốc hệ và **bắt buộc cân bằng Công/Thủ (`team-balance-engine.ts`)**.
   - Ở `Lv 8–10`, ưu tiên khung tướng **3–4–5 vàng** và phạt mạnh việc kẹp tướng 1–2 vàng không khóa (`lockedUnits`) làm "bot kích hệ", trừ khi bắt buộc cho mốc `3` hoặc `5 Collab`.

**Ràng buộc kỹ thuật bất biến:**
- Toàn bộ bộ giải đặt tại **Pure TypeScript (`src/strategy-engine/`)**, thời gian thực thi `< 5ms`, không chặn Main Thread, không gây input lag, không dùng OCR trong vòng lặp.
- Không lưu hay log nội dung clipboard thông thường (chỉ đọc qua bộ lọc định dạng mã Team Planner, bỏ qua ngay mọi văn bản khác).
- Không làm vỡ test hay kiểu hiện có (`npx tsc --noEmit` và `npx vitest run` phải pass 100%).

---

## 3. Lộ trình triển khai 4 Phase (Thực hiện tuần tự)

### Phase 1 — Chuẩn hóa dữ liệu Tộc/Hệ & Breakpoints Set 19 (Xử lý Điểm nghẽn #1)
1. Kiểm tra và sửa `riot-ddragon-provider.ts`, `community-dragon-provider.ts` và `composite-meta-provider.ts`:
   - Bỏ hardcode mốc `[2, 4, 6]` và logic suy đoán regex/`roleClassLookup` làm thiếu tộc của tướng (`DA_Smeech19`, `DA_Taric19`, `DA_Syndra19`, `DA_Shyvana19`, `DA_Swain19`, `DA_Vi19`...).
   - Hợp nhất đầy đủ `champion.traits[]` (cả Origin và Class), `trait.type` (`origin` | `class` | `unique`) và `trait.breakpoints[].min` chuẩn Set 19 từ CommunityDragon.
   - Tạo file fallback offline `resources/data/set19-traits-map.json` (gồm `championId -> traits[]`, `traitId -> { type, breakpoints }`, `emblemItemId -> traitId`) và cập nhật lại `resources/meta-cache/static-catalog.json` để hoạt động ổn định cả khi offline.
2. Bổ sung helper vào `StaticCatalog`:
   - `getNonUniqueTraits(championId)` / `isUniqueTrait(traitId)`
   - `getEmblemTraitId(itemId)` (nhận diện đầy đủ Ấn tộc/hệ Set 19 từ `itemBench`).

### Phase 2 — Pure TS Solvers + Auto-Clipboard Watcher

#### 2.1. Bảng tỉ lệ Shop & Chi phí sở hữu kỳ vọng (`src/strategy-engine/shop-odds.ts`)
- Khai báo `SHOP_ODDS_BY_LEVEL` cho cấp `5..10` (Lv7: `[0.19, 0.30, 0.40, 0.10, 0.01]`, Lv8: `[0.18, 0.27, 0.32, 0.20, 0.03]`, Lv9: `[0.10, 0.20, 0.25, 0.33, 0.12]`, Lv10: `[0.05, 0.10, 0.20, 0.40, 0.25]` — ưu tiên đọc từ catalog nếu có sẵn).
- Viết hàm `calcExpectedAcquisitionCost(champ, currentLevel, ownedSet, catalog)`:
  - Nếu `champ.id` đã có trong `ownedSet` (`currentBoard ∪ benchUnits`): trả về `0`.
  - Nếu chưa sở hữu: tính `expectedCost = champ.cost + (2 * tierPoolDistinctCount) / (5 * odds[currentLevel][champ.cost])` (`tierPoolDistinctCount` đếm số tướng khác nhau cùng bậc `cost` đã mở khóa trong `catalog`).
  - Khi `currentLevel >= 9`: áp thêm hệ số phạt cho tướng `cost <= 2` chưa sở hữu để bộ giải **tự động ưu tiên tướng 3–4–5 vàng** thay vì bắt roll tìm tướng 1–2 vàng xác suất thấp.

#### 2.2. Team Planner Codec & Auto-Clipboard Watcher + Self-Copy Guard
1. **`src/core-domain/codec/team-planner.ts`:**
   - Xác minh và bổ sung (nếu thiếu):
     - `isValidTeamPlannerCode(text: string): boolean` (kiểm tra cực nhanh prefix/định dạng mã Team Planner Set 19, trả về `false` ngay `< 0.1ms` với văn bản thường).
     - `decodeTeamPlannerBoard(code, catalog) -> { championIds: string[]; invalidTokens: string[] }`
     - `encodeTeamPlannerBoard(championIds, catalog) -> string`
2. **`src/main/system/team-planner-clipboard-watcher.ts` (Pure logic tách khỏi `electron.clipboard` qua dependency injection để test được bằng Vitest):**
   - Kiểm tra clipboard theo chu kỳ nhẹ (`350–400ms`), chỉ chạy khi `config.autoClipboardTeamPlanner === true` (mặc định `true` trong `app-config.ts`), tự dừng sạch khi tắt app hoặc tắt toggle.
   - **Deduplicate:** Ghi nhớ `lastSeenText`; chỉ xử lý khi nội dung clipboard thực sự thay đổi.
   - **Self-Copy Guard (Chống vòng lặp khi dán ngược vào game):** Cung cấp hàm `exportTeamPlannerCode(code)` (gọi từ IPC khi người chơi bấm *"Copy mã đội hình tối ưu"*). Hàm này ghi `lastExportedCode = code` trước khi gọi `clipboard.writeText(code)`; watcher bắt buộc bỏ qua nếu chuỗi đọc được trùng `lastExportedCode` để không bao giờ ghi đè `currentBoard` bằng đội hình gợi ý.
   - Khi phát hiện mã Team Planner hợp lệ từ bên ngoài (game): giải mã ra `championIds[]` (chỉ emit khi `championIds.length > 0`) và broadcast sự kiện IPC (VD: `team-planner:board-imported` gồm `{ code, championIds, importedAt }`) tới cả Main Window và Overlay Windows.

#### 2.3. Bộ giải Mở Smeech — 1 Round (`src/strategy-engine/smeech-unlock-solver.ts`)
- Viết `solveSmeechUnlock(input, catalog)`:
  - **Input:**
    - `currentBoard: string[]` (từ Auto-Clipboard Team Planner hoặc chỉnh tay/`ownedUnits`),
    - `benchUnits?: string[]` (tướng giữ sẵn trên hàng chờ, `expectedCost = 0`),
    - `lockedUnits?: string[]` (tướng khóa cứng không rời sân),
    - `emblems?: string[]` (`traitId` lấy tự động từ `itemBench` + chọn tay),
    - `currentLevel: number` (mặc định đọc từ live state hoặc `9`),
    - `maxSlots: number` (mặc định `= currentLevel`, cho chỉnh `8..10` nếu có Vương Miện),
    - `availableBenchSlots?: number` (mặc định `9 - benchUnits.length`),
    - `maxSwaps?: number` (mặc định `4`, cho chỉnh `1..6`),
    - `mode: 'fastest_hit' | 'min_swaps' | 'combat_viable'` (mặc định `'fastest_hit'` cho 1 round không ép cân bằng Công/Thủ; `'combat_viable'` chỉ dùng khi buộc mở trong vòng PvP),
    - `unlockedChampionIds?: string[]` (loại các tướng có `unlockRule` chưa mở khỏi ứng viên).
  - **Thuật toán Prune + Beam Search (`beam = 60`):**
    1. Đếm `currentActiveNonUnique` (`X / 9`), liệt kê hệ đang bật và hệ thiếu đúng 1 mảnh (`min - 1`).
    2. **Pha Loại bỏ (Prune):** Chấm đóng góp biên từng tướng trong `currentBoard \ lockedUnits`; ưu tiên bỏ tướng mang hệ `unique`, tướng dư mốc không lên tier (`3/2`, `5/4`), hoặc tướng chỉ đóng góp 1 hệ lẻ; sinh các khung giữ lại hợp lệ trong giới hạn `maxSwaps`.
    3. **Pha Lấp đầy (Fill):** Beam Search bổ sung tướng đến `maxSlots` sao cho `activeNonUniqueCount >= 9`, thưởng mạnh mốc hoàn thành `min <= 2`, trừ mạnh `expectedAcquisitionCost` ở `currentLevel` (tự động ưu tiên tướng sẵn có và tướng **3–4–5 vàng** ở Lv 9+), trừ `swapsNeeded`.
  - **Output (`SmeechSolveResult`):**
    - `currentActiveNonUnique`, `targetTraits: 9`, `isUnlockedReady`, `nearTraits`
    - `solutions` (top 3 phương án), mỗi phương án gồm:
      - `finalUnits`, `keepUnits`
      - `tempBenchUnits: Array<{ championId: string; reason: string }>` (tướng tạm cất lên hàng chờ 1 round)
      - `sellUnits: Array<{ championId: string; reason: string }>` (tướng phụ có thể bán hẳn nếu thiếu ô hàng chờ)
      - `benchOverflowWarning: boolean` (bật nếu `tempBenchUnits.length > availableBenchSlots`)
      - `addUnits: Array<{ championId: string; cost: number; isOwned: boolean; expectedCost: number; enablesTraits: string[] }>`
      - `activeNonUniqueCount`, `activeTraits`, `swapsNeeded`, `addedGoldCost`, `expectedRollGold`
      - `minReserveGoldAfterSwap: 7`
      - `teamPlannerCode: string`

#### 2.4. Bộ giải Flex Hệ & Collab — Nhiều Round (`src/strategy-engine/trait-flex-engine.ts` + nâng cấp `flex-engine.ts` & `set-mechanics-engine.ts`)
1. **Nâng cấp `evaluateFlexComps` (`src/strategy-engine/flex-engine.ts`):**
   - Thực sự sử dụng `ctx.championIds` và bổ sung `emblems?: string[]`.
   - Khi có tướng hoặc Ấn: áp trọng số động `55% itemScore + 20% augmentScore + 25% unitTraitEmblemScore` (cộng thưởng mạnh khi Ấn khớp `comp.neededEmblems`), sửa dứt điểm lỗi chọn tướng trên `FlexBuilderPage.tsx` không đổi điểm.
2. **Viết `solveTraitFlexBoard(input, catalog)` (`src/strategy-engine/trait-flex-engine.ts`):**
   - **Input:** `currentBoard`, `benchUnits`, `lockedUnits`, `emblems`, `currentLevel`, `targetLevel` (`7 | 8 | 9 | 10`), `maxSwaps`, `collabRoster?: string[]`, `collabTargetTier?: 0 | 3 | 5`, `unlockedChampionIds`.
   - **Thuật toán Prune + Beam Search (`beam = 60`):**
     - **Pha Loại bỏ (Prune):** Phát hiện tướng gây hệ lẻ (`count < min`), dư mốc vô ích, làm lệch Công/Thủ, hoặc tướng 1–2 vàng không khóa (`!lockedUnits`) gây yếu bài ở `targetLevel >= 8`.
     - **Pha Cân đối & Lấp đầy:** Tối ưu `SynergyScore` cho vận hành nhiều round:
       - Cộng điểm các mốc hệ thực sự bật (Bronze / Silver / Gold / Prismatic).
       - Cộng `tierPower` theo `targetLevel` (ở Lv 8–10 thưởng mạnh tướng **3–4–5 vàng**, phạt mạnh kẹp tướng 1–2 vàng mới trừ khi bắt buộc cho mốc `3/5 Collab`).
       - Bắt buộc chấm điểm cân bằng **Công/Thủ (`50% ± 15%`)** qua `team-balance-engine.ts`.
       - Trừ `expectedAcquisitionCost` ở `currentLevel`, trừ hệ lẻ, trừ dư mốc và trừ số lượt thay tướng quá đột ngột.
     - Khi `collabRoster` có tướng và `collabTargetTier > 0`: ép ràng buộc kích đủ `3` hoặc `5 Collab`, đồng thời nối chéo các hệ phụ của nhóm Collab trận đó (thay thế hoàn toàn logic nhặt tham lam cũ trong `buildCollabCompForLevel` của `set-mechanics-engine.ts`).
   - **Output:** Top 3 đội hình tối ưu gồm `finalUnits`, `keepUnits`, `dropUnits` (kèm lý do cụ thể), `addUnits` (kèm `expectedCost`), `activeTraits`, `wastedTraits`, `tankRatio`, `carryRatio`, `transitionSteps` (thứ tự thay ô qua từng round), và `teamPlannerCode`.

#### 2.5. Tích hợp `shop-suggest-engine.ts` & `strategy-facade.ts`
- Khi người chơi kích hoạt mục tiêu **Mở Smeech** hoặc ghim phương án **Flex Hệ**, đẩy danh sách `addUnits` chưa sở hữu vào `shop-suggest-engine.ts` để **highlight trực tiếp trên `ShopOverlay.tsx`** với nhãn phân biệt rõ (`"Mồi Smeech"` cho 1 round vs. `"Flex"` cho nhiều round).

### Phase 3 — Giao diện Main App, Overlay & Đồng bộ IPC
1. **Trang `src/renderer/pages/FlexBuilderPage.tsx`:**
   - Thanh chuyển 3 chế độ: **Mở Smeech (1 Round)** | **Flex Hệ / Collab (Dài hạn)** | **Xoay bài Meta (Comp Flex)**.
   - Khối nhận dạng sàn đấu:
     - Hiển thị trạng thái **Auto-Clipboard đang bật** (chỉ cần Copy mã Bảng Đội Hình trong game là tự nạp tức thì + badge `"Đã nhận N tướng từ Bảng Đội Hình"`), kèm nút **Dán thủ công** dự phòng.
     - Click từng tướng để **Khóa cứng (🔒 giữ lại)** hoặc xóa; bổ sung khu vực **Tướng hàng chờ (`benchUnits`)**, **Cấp độ hiện tại / mục tiêu (`7/8/9/10`)**, thanh chỉnh **`maxSwaps`**, **Ấn đang có** (tự điền từ `itemBench`), và chọn **nhóm Collab trận đấu**.
   - Khối kết quả Top 3 phương án:
     - **Chế độ Mở Smeech (1 Round):** Bộ đếm `X / 9` hệ non-unique, 3 nhóm rõ ràng **Giữ trên sàn / Tạm cất hàng chờ (cảnh báo đầy bench nếu có) / Mua thêm (giá + `expectedRollGold`)**, nhắc giữ **tối thiểu `7` vàng**, nút **Copy mã Team Planner** (gọi qua `exportTeamPlannerCode` có Self-Copy Guard), nút **Bật Highlight Shop Smeech (lưu `savedMainBoard`)**, và nút 1-click **"Đã mở Smeech → Về bài chính"**.
     - **Chế độ Flex Hệ / Collab (Nhiều Round):** Hiển thị **Giữ lại / Bán bỏ (kèm lý do) / Thêm vào**, thanh `TraitPill`, thanh cân bằng Công/Thủ, lộ trình `transitionSteps`, nút **Copy mã Team Planner** (có Self-Copy Guard) và nút **Ghim dài hạn lên Overlay (`PinnedPanelOverlay` + `ShopOverlay`)**.
2. **Overlay `src/overlays/tactical/SetMechanicsOverlay.tsx`:**
   - Tab **Unlock:** Tự cập nhật ngay khi người chơi Copy mã Bảng Đội Hình trong game (kèm thông báo gọn `"Đã nhập N tướng"`), hiển thị tiến độ `X / 9` hệ mở Smeech, diff ngắn gọn (`Cất X -> Thêm Y`, giữ `>= 7g`), nút **Copy mã** (có Self-Copy Guard) và nút **"Đã mở → Về bài chính"**.
   - Tab **Collab:** Tự nhận `currentBoard` từ Auto-Clipboard, cho tick nhanh 5–6 tướng Collab của trận, tính khung Lv 7 / 8 / 9 qua `solveTraitFlexBoard` và ghim 1-click.
3. **Cài đặt & Đồng bộ IPC (`SettingsPage.tsx`, `app-config.ts`, `contract.ts`, `preload/index.ts`, `main/index.ts`, `app-store.ts`):**
   - Thêm công tắc **Tự động nhận mã Bảng Đội Hình từ Clipboard (`autoClipboardTeamPlanner`)** trong `SettingsPage.tsx`.
   - Nối IPC cho `team-planner:board-imported`, `team-planner:export-code` (Self-Copy Guard), `team-planner:paste-manual`, lưu `savedMainBoard` và đồng bộ trạng thái phương án Smeech / Flex giữa Main Window và tất cả Overlay.

### Phase 4 — Kiểm chứng bắt buộc (Unit Tests + Typecheck)
1. Tạo `tests/smeech-flex-solver.test.ts` và cập nhật `tests/strategy-engine.test.ts` phủ đủ các kịch bản:
   - **Dữ liệu Set 19:** `DA_Smeech19` và các tướng mẫu có đủ Origin + Class, hệ `unique` bị loại khỏi bộ đếm 9 hệ.
   - **Team Planner Codec & Auto-Clipboard Watcher:**
     - `isValidTeamPlannerCode`, `decodeTeamPlannerBoard` & `encodeTeamPlannerBoard` round-trip chính xác.
     - Watcher bỏ qua văn bản clipboard thông thường, không phát trùng với cùng 1 mã, **bỏ qua đúng `lastExportedCode` (Self-Copy Guard)**, và tự phát sự kiện khi clipboard có mã Team Planner hợp lệ mới từ game.
   - **Shop Odds ở Lv 9:** Với cùng đóng góp hệ, ở `currentLevel = 9` solver ưu tiên đề xuất tướng **3–4–5 vàng** thay vì tướng **1–2 vàng chưa sở hữu**; nhưng nếu tướng 1–2 vàng đã có sẵn trong `currentBoard` / `benchUnits` thì giữ dùng (`expectedCost = 0`).
   - **Mở Smeech (1 Round):** Từ sàn 8–9 tướng nhập từ Team Planner (có lẫn hệ `unique` và dư mốc `3/2`), solver loại đúng tướng thừa vào `tempBenchUnits`, cảnh báo khi vượt `availableBenchSlots`, đạt `>= 9` hệ non-unique, tôn trọng `lockedUnits`, loại tướng chưa unlock, trả về `minReserveGoldAfterSwap === 7`, chạy `< 5ms`, và hoàn tác đúng `savedMainBoard` khi bấm "Đã mở Smeech".
   - **Flex Hệ / Collab (Nhiều Round):** Cải thiện điểm kích mốc hệ, giảm hệ lẻ, cải thiện cân bằng Công/Thủ, ở Lv 9 ưu tiên khung tướng `cost >= 3` thay vì nhồi tướng 1–2 vàng chưa khóa; chế độ Collab kích đúng `3` hoặc `5 Collab`.
   - **Comp Flex & Shop Highlight:** `evaluateFlexComps` đổi thứ hạng khi thay đổi `championIds` / `emblems`; `shop-suggest-engine` highlight đúng `addUnits` theo từng chế độ.
2. Chạy `npx tsc --noEmit` và `npx vitest run` — yêu cầu **0 lỗi TypeScript và pass 100% test**.
