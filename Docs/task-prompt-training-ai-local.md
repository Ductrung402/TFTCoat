# TASK PROMPT: Thiết lập Pipeline Thu thập Dữ liệu & Xuất Notebook Training AI Local (Google Colab A100)

## 1. Vai trò & Mục tiêu

Bạn là **Principal ML & Data Engineer** làm việc tại thư mục gốc của repository **TFTCoat**. Nhiệm vụ của bạn là xây dựng một thư mục làm việc tách biệt hoàn toàn là **`trainer/`** (không làm phình bộ cài Electron/Sidecar) để:

1. **Trên máy tính cá nhân (Local PC)**:
   * Quản lý danh sách link YouTube VOD/Live qua tệp **`trainer/url.md`** để pipeline tự động đọc và xử lý tuần tự từng video, tự đánh dấu đã xong để hỗ trợ chạy tiếp (resume).
   * Thiết lập pipeline đọc trực tiếp VOD/Live YouTube `1920×1080` vào RAM (`yt-dlp` + `FFmpeg` pipe, **0 GB ổ cứng**) đi qua bộ nhận diện 2D kiểu TFTSense của Sidecar để xuất `raw_snapshots.jsonl`.
   * Tính toán **26 đặc trưng bất biến theo mùa**, kết hợp hành động thực chiến của Cao Thủ với **Gemini API chạy offline (Teacher Distillation)** để tạo bộ dữ liệu sạch `labeled_dataset.jsonl` và `golden_test.jsonl`.
   * Tạo script kiểm định file `.onnx` sau khi train xong trên Colab tải về máy (`CPUExecutionProvider`, `intra_op_num_threads=2`, độ trễ `p99 < 3 ms`).
2. **Xuất file Notebook cho Google Colab (GPU A100)**:
   * Tự động sinh file **`trainer/notebooks/train_tft_macro_policy_a100.ipynb`** (định dạng JSON `.ipynb` hợp lệ, mở lên Colab chạy ngay từ trên xuống dưới không lỗi) để huấn luyện **PyTorch Multi-Head MLP**, tối ưu cho **A100 (`bf16` / AMP)**, đánh giá bằng `GroupKFold` theo `match_id`, export **`tft_macro_policy.onnx`** (`opset=17`) + **`tft_macro_policy.meta.json`** và đóng gói tải về máy.

---

## 2. Cấu trúc thư mục `trainer/` cần khởi tạo

```text
trainer/
├── requirements-local.txt                   # yt-dlp, numpy, opencv-python, pydantic, onnxruntime, google-genai, pytest
├── url.md                                   # Danh sách link YouTube VOD/Live TFT Set 19 (1080p) dạng checklist Markdown
├── data/                                    # Thư mục lưu jsonl cục bộ (thêm vào .gitignore)
│   ├── raw_snapshots.jsonl
│   ├── labeled_dataset.jsonl
│   └── golden_test.jsonl
├── scripts/
│   ├── check_vod_roi.py                     # Đọc link đầu tiên chưa xong trong url.md, cắt 1 frame 1080p vẽ khung ROI kiểm tra
│   ├── extract_vod_snapshots.py             # Tự động đọc tuần tự url.md -> Stream YouTube vào RAM -> raw_snapshots.jsonl
│   ├── feature_builder.py                   # Tính 26 đặc trưng bất biến theo mùa (khớp 1-1 với ai-features.ts của TFTCoat)
│   ├── label_with_gemini.py                 # Gán nhãn lai (thực chiến + Gemini Structured Output) -> labeled_dataset.jsonl
│   └── verify_onnx_local.py                 # Kiểm định file .onnx tải từ Colab trên CPU máy tính (Parity, Latency, Golden Test)
├── notebooks/
│   └── train_tft_macro_policy_a100.ipynb    # Notebook hoàn chỉnh đẩy lên Google Colab A100
└── tests/
    └── test_trainer_pipeline.py             # Unit test cho parser url.md, tách trận VOD, voting chống scouting, 26 features, lọc nhãn
```

---

## 3. Yêu cầu Kỹ thuật Chi tiết

### Phần A — Quản lý hàng đợi VOD tuần tự qua `trainer/url.md`

Tạo tệp mẫu `trainer/url.md` theo định dạng checklist Markdown dễ đọc/chỉnh tay:

```markdown
# Danh sách VOD YouTube TFT Set 19 (1920x1080)

- [ ] https://www.youtube.com/watch?v=EXAMPLE_1
- [ ] https://www.youtube.com/watch?v=EXAMPLE_2
```

* Viết hàm parser đọc `trainer/url.md`:
  * Tự động trích xuất các dòng chưa hoàn thành (`- [ ] <url>`) hoặc URL thuần hợp lệ (bỏ qua dòng comment `#`, dòng trống, và các dòng đã đánh dấu `- [x]`).
  * Xử lý **tuần tự từng link một** (không chạy song song nhiều luồng để tránh bị YouTube chặn bot-check).
  * Sau khi quét xong 1 link và ghi thành công vào `raw_snapshots.jsonl`, **tự động cập nhật dòng tương ứng trong `trainer/url.md` từ `- [ ]` thành `- [x]`** (kèm ghi chú số vòng PvP thu được, ví dụ `- [x] https://... <!-- 18 rounds -->`). Nếu link lỗi/không có `1080p`, ghi log lỗi và chuyển sang link kế tiếp mà không làm dừng cả batch.

### Phần B — Schema Đầu vào (26 đặc trưng `float32`) & Đầu ra (3 mục tiêu)

Đảm bảo `trainer/scripts/feature_builder.py` và Notebook Colab dùng **chính xác cùng một thứ tự 26 đặc trưng bất biến theo mùa** (không dùng ID cứng của tướng Set 19):

* **Kinh tế & Nhịp trận (9)**: `stage_major`, `stage_minor`, `hp_norm`, `gold`, `interest_tier`, `idle_gold`, `level`, `xp_to_next`, `streak_signed`.
* **Sức mạnh & Sinh tồn (9)**: `losses_remaining`, `board_2star_ratio`, `board_cost_sum`, `pairs_count`, `frontline_ratio`, `carry_item_slots`, `tank_item_slots`, `has_antiheal`, `has_shred_sunder`.
* **Tài nguyên & Định hướng (8)**: `component_count`, `completed_items_count`, `aug_econ_cnt`, `aug_combat_cnt`, `aug_item_cnt`, `top_comp_fit`, `second_comp_fit`, `comp_fit_gap`.

**3 Đầu ra chuẩn hóa:**

1. `gameplan_probs` (`[batch, 6]`): `['TEMPO_PUSH', 'FAST_8_ECON', 'REROLL_CARRY', 'STABILIZE_ROLL_DOWN', 'LOSS_STREAK_OPEN', 'FLEX_PIVOT']`.
2. `target_gold_floor` (`[batch, 1]`): Mức sàn vàng khuyến nghị (`0.0 .. 50.0`).
3. `risk_score` (`[batch, 1]`): Xác suất tụt máu sâu / out top (`0.0 .. 1.0`).

### Phần C — Pipeline Thu thập từ YouTube vào RAM (`extract_vod_snapshots.py`)

1. **Đọc hàng đợi từ `--urls trainer/url.md`**: Tự động lặp tuần tự qua các link chưa đánh dấu `[x]`.
2. **Lấy luồng `1080p` không tiếng**: Dùng `yt-dlp` với `format="bestvideo[height=1080][vcodec^=avc1]/bestvideo[height=1080]"`, hỗ trợ tùy chọn `--cookies-from-browser brave` (hoặc `chrome`) để tránh bot-check của YouTube.
3. **2 chế độ FFmpeg pipe (`bgr24`, `1920×1080`)**:
   * `--mode vod` *(mặc định)*: đặt `-skip_frame nokey` trước `-i <url>` để chỉ giải mã I-frame (quét 1 trận 35 phút trong \~30–90 giây).
   * `--mode live`: dùng `-reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 5` và `-vf fps=0.5,scale=1920:1080`.
4. **3 Quy tắc bắt buộc xử lý VOD Livestream dài (nhiều trận, Alt+Tab, Scouting)**:
   * **Tách `match_id` riêng cho VOD dài (chống cắt nhầm khi Alt+Tab)**: Không dùng ngưỡng mất HUD `12s` của chế độ live. Chỉ khởi tạo `match_id` mới (`<youtube_video_id>_m<index>`) khi thỏa 1 trong 2 điều kiện:
     1. `stage` quay ngược về đầu trận (đang ở Stage `>= 3` bỗng xuất hiện `1-x` hoặc `2-1`), **HOẶC**
     2. Mất toàn bộ HUD hợp lệ liên tục trên **`90–120 giây`** (đủ lâu để là khoảng thời gian ra sảnh tìm trận mới). *(Nhờ đó, streamer Alt+Tab ra trình duyệt web 5–40 giây rồi quay lại vẫn nối liền mạch vào đúng trận và giữ nguyên tính đúng của `hp_delta_next_3`.)*
   * **Cổng lọc kép (Dual Frame Gate)**: Chỉ chấp nhận khung hình đưa vào tính `State_pre` / `State_post` khi đồng thời đọc hợp lệ `stage_round`, `gold`, `level` và vượt qua **Shop-Strip Gutter Gate `11 px`** (chỉ tạm miễn Gutter Gate khi nhận diện đúng pha `augment_pick` ở `2-1`, `3-2`, `4-2`). Mọi frame màn hình web, lobby, loading hay menu `Esc` đều bị loại bỏ ngay trong RAM.
   * **Đồng thuận đa khung hình (Multi-frame Voting / Mode — Chống Scouting & mở bảng thoáng qua)**: Thay vì chốt `State_pre` / `State_post` bằng 1 khung hình duy nhất, gom **2–3 frame hợp lệ liên tiếp** trong cùng pha rồi lấy giá trị chiếm đa số (mode) cho `item_bench`, `gold`, `hp`. Các pha mở bảng thông số tướng hoặc lia chuột check nhà đối thủ (scouting) kéo dài 1–3 giây làm tạm đổi khay đồ mép trái sẽ tự bị triệt tiêu.
5. **Vệ sinh dữ liệu bắt buộc**:
   * Tái sử dụng hoặc đồng bộ tọa độ ROI Mùa 19 (`1920×1080`), áp dụng **inset `12%`** cho khay đồ và **2-tick hold**.
   * Loại vòng quái (`1-x`, `2-7`, `3-7`, `4-7`, `5-7`) và vòng đi chợ (`2-4`, `3-4`, `4-4`, `5-4`, `6-4`).
   * Bắt cặp `(State_pre, State_post)` cho mỗi vòng PvP, kiểm tra tính đơn điệu (`stage` tăng tiến, `level` không giảm), tính `delta_level`, `gold_spent`, `gold_after`, `hp_delta_next_3` và gắn đúng `match_id` đã tách.

### Phần D — Gán nhãn Lai (`label_with_gemini.py`)

1. Gán trực tiếp từ dữ liệu thực chiến: `target_gold_floor` (làm tròn từ `gold_after`) và `risk_score` (chuẩn hóa từ `hp_delta_next_3` & `losses_remaining`).
2. Gọi **Gemini API** (Structured Output ép bằng Pydantic v2, đọc `GEMINI_API_KEY` từ biến môi trường, có rate-limit/retry và lưu checkpoint từng batch) để phân loại 6 lớp `gameplan` dựa trên cả `State_pre` lẫn hành động Cao Thủ đã làm ở `State_post`.
3. **Bộ lọc chống ảo giác**: Tự động loại mẫu mâu thuẫn (ví dụ `HP < 25` ở Stage 5 không thể là `LOSS_STREAK_OPEN` hoặc `FAST_8_ECON`).
4. Tách sẵn tập **`golden_test.jsonl`** (\~150–200 mẫu theo `match_id` riêng biệt) để kiểm định cuối cùng.

### Phần E — File Notebook cho Google Colab GPU A100 (`train_tft_macro_policy_a100.ipynb`)

Tạo file `.ipynb` chuẩn, chia thành các cell rõ ràng, có hướng dẫn tiếng Việt ngắn gọn ở đầu mỗi cell:

1. **Cell 1 — Kiểm tra GPU A100 & Mount Google Drive**: Kiểm tra `torch.cuda.get_device_name(0)`, bật `torch.backends.cuda.matmul.allow_tf32 = True` và `torch.set_float32_matmul_precision('high')`, cài `onnx onnxruntime onnxscript scikit-learn`.
2. **Cell 2 — Nạp dữ liệu (`labeled_dataset.jsonl` & `golden_test.jsonl`)**: Hỗ trợ nạp từ Google Drive hoặc upload trực tiếp; kiểm tra phân bố 6 lớp `gameplan` và xác nhận không trùng `match_id` giữa train và golden test.
3. **Cell 3 — Kiến trúc `TftMacroPolicyNet` (PyTorch Multi-Head MLP)**:
   * Backbone: `26 -> 128 -> 128 -> 64` (`LayerNorm` + `SiLU` + `Dropout(0.15)` + Residual connection).
   * 3 đầu ra: `gameplan_logits (6)` (xuất `softmax` khi export ONNX), `target_gold_floor (1)` (giới hạn `0..50`), `risk_score (1)` (`sigmoid` `0..1`).
4. **Cell 4 — Huấn luyện `GroupKFold` (5 folds theo `match_id`) trên A100**:
   * Fit `StandardScaler` **chỉ trên tập train của từng fold** (tránh leakage).
   * Dùng `torch.amp.autocast('cuda', dtype=torch.bfloat16)` tối ưu cho A100, `AdamW` + `CosineAnnealingLR`, Early Stopping.
   * Multi-task Loss: `CrossEntropyLoss` (có `class_weight='balanced'`) + `HuberLoss` cho `target_gold_floor` + `BCE/MSE` cho `risk_score`.
   * In báo cáo từng fold (`Macro-F1`, `MAE gold_floor`, `RMSE risk_score`) và train bản cuối trên toàn bộ tập train (giữ `golden_test.jsonl` hoàn toàn tách biệt).
5. **Cell 5 — Đánh giá trên `golden_test.jsonl`**:
   * In Confusion Matrix, `Macro-F1` (mục tiêu `>= 0.85`), `MAE gold_floor` (`<= 5g`), và kiểm tra **0% lỗi tử vong** (`HP < 25` hoặc `losses_remaining <= 1.5` không được dự đoán `FAST_8_ECON` / `LOSS_STREAK_OPEN`).
6. **Cell 6 — Export ONNX (`opset=17`) & Kiểm định Parity**:
   * Đưa model về `float32` trên CPU để export `tft_macro_policy.onnx` (`input: features [batch, 26]`, `outputs: gameplan_probs, target_gold_floor, risk_score`).
   * Sinh `tft_macro_policy.meta.json` chứa `schema_version`, đúng 26 `feature_names`, `scaler_mean`, `scaler_std`, `class_names`.
   * Kiểm tra sai số giữa PyTorch và `onnxruntime` `< 1e-5`.
7. **Cell 7 — Đóng gói & Tải về máy**: Nén `tft_macro_policy.onnx` + `tft_macro_policy.meta.json` thành `tft_macro_policy_bundle.zip` và lưu vào Google Drive / gọi `files.download()`.

### Phần F — Script Kiểm định cục bộ (`verify_onnx_local.py`)

Khi người dùng tải `tft_macro_policy.onnx` và `tft_macro_policy.meta.json` đặt vào `models/` của TFTCoat, chạy script này để xác minh:

* Nạp thành công bằng `onnxruntime` (`CPUExecutionProvider`, `intra_op_num_threads=2`).
* Đo độ trễ suy luận 1.000 lần (`p50`, `p95`, `p99 < 3 ms`).
* Chạy kiểm tra ổn định (Stability Test: cộng/trừ `gold ± 2`, `hp ± 3` không làm lật nhãn liên tục).

---

## 4. Quy trình Thực hiện & Cổng Kiểm chứng

Thực hiện tuần tự, **dừng lại sau Pha 1** để tôi xác nhận cấu trúc:

* **Pha 1**: Kiểm tra môi trường máy tính (`python`, `ffmpeg`, `sidecar/`), lập danh sách file sẽ tạo trong `trainer/` và chờ duyệt.
* **Pha 2**: Tạo `trainer/url.md`, toàn bộ script trong `trainer/scripts/` (`check_vod_roi.py`, `extract_vod_snapshots.py`, `feature_builder.py`, `label_with_gemini.py`, `verify_onnx_local.py`) và `trainer/requirements-local.txt`.
* **Pha 3**: Sinh file `trainer/notebooks/train_tft_macro_policy_a100.ipynb` (kiểm tra bằng `json.load` đảm bảo cấu trúc `.ipynb` chuẩn) và viết unit test trong `trainer/tests/test_trainer_pipeline.py` (bao gồm test đọc & tự động đánh dấu `[x]` trong `url.md`, test không tách nhầm trận khi Alt+Tab `30s`, tách trận khi mất HUD `>120s` hoặc quay về `1-x`/`2-1`, và test multi-frame voting chống scouting).

### Cổng kiểm chứng bắt buộc

1. Chạy `pytest trainer/tests -v` (100% pass).
2. Xác nhận `trainer/notebooks/train_tft_macro_policy_a100.ipynb` là JSON hợp lệ, có đầy đủ 7 cell và không có lỗi cú pháp Python trong các code cell.
3. In ra hướng dẫn chạy ngắn gọn 4 lệnh cho tôi: thêm link vào `trainer/url.md` → kiểm tra ROI 1 VOD → chạy quét tuần tự `url.md` → gán nhãn Gemini → upload lên Colab A100 và kiểm định file `.onnx` tải về.

Bắt đầu ngay **Pha 1**.