# Tóm tắt Model AI chức năng NC-01 (Nhận dạng giọng nói offline)

Tài liệu này giải thích dễ hiểu cách hoạt động của toàn bộ luồng AI trên chip **ESP32-S3** cho chức năng **NC-01** (điều khiển vòng LED WS2812 bằng giọng nói `"bật đèn"`, `"tắt đèn"`, `"đổi màu"` mà không cần Internet).

---

## 1. Luồng hoạt động tổng thể

```text
Mic INMP441 (I2S 16 kHz, 32-bit)
  │
  ▼  [micTask - Core 0, ưu tiên 5]
Dịch 14 bit → Lọc thông cao khử DC → int16 → đẩy vào StreamBuffer
  │
  ▼  [inferTask - Core 0, ưu tiên 1] (mỗi 250 ms = 4.000 mẫu)
Cửa sổ trượt 1 giây (16.000 mẫu)
  │
  ├─► VAD (kiểm tra RMS lát 250 ms mới nhất)
  │     • Im lặng → cập nhật mức ồn nền noiseRms, bỏ qua (tiết kiệm CPU)
  │     • Có tiếng nói → tiếp tục chạy AI
  │
  ▼
Trích đặc trưng Log-Mel (49 × 40) + CMVN + Lượng tử hoá Int8
  │
  ▼
Model DS-CNN Int8 trên TensorFlow Lite Micro (14,5 KB flash, 36 KB RAM arena)
  │
  ▼
Xác suất 5 lớp: [bat_den, tat_den, doi_mau, unknown, noise]
  │
  ▼
Hậu xử lý (ngưỡng đơn >= 0.88 hoặc trung bình 2 lát liên tiếp >= 0.72, khoá 1,5 s)
  │
  ▼
Điều khiển vòng LED WS2812 + báo trạng thái lên MQTT (qua voiceLoop ở Core 1)
```

---

## 2. Giải thích các khái niệm xử lý tín hiệu (DSP)

### 2.1. Thành phần DC (DC offset) là gì và tại sao phải khử?
- **Sóng âm lý tưởng** dao động đối xứng quanh mức **`0`** (nửa trên dương, nửa dưới âm), nên giá trị trung bình theo thời gian bằng `0`.
- **Thành phần DC (tần số `0 Hz`)** là một **độ lệch hằng số (offset)** cộng vào toàn bộ tín hiệu từ mạch phần cứng/ADC của micro (ví dụ: lúc phòng im lặng tuyệt đối, mic INMP441 không trả về `0` mà lại dao động quanh `+1200` hoặc `-800`).
- **Hậu quả nếu không khử DC:**
  1. **Hỏng VAD:** Lúc im lặng, công thức RMS ($\sqrt{\frac{1}{N}\sum x_i^2}$) đo ra giá trị lớn thay vì gần `0`, làm VAD tưởng lúc nào cũng có tiếng ồn hoặc tiếng nói.
  2. **Hỏng phổ FFT:** Năng lượng tần số `0 Hz` phình rất to và rò sang các dải tần thấp (mel bin đầu tiên), làm nhiễu ảnh phổ đầu vào của model.
  3. **Dễ cắt đỉnh (clipping) sớm:** Sóng bị đẩy lệch lên trên hoặc xuống dưới nên chạm giới hạn `int16` (`±32767`) sớm hơn bình thường.
- **Cách khử trong NC-01** (`firmware/smarthome/nc01_voice.cpp` và `firmware/tools/recorder/recorder.ino`):
  Dùng **bộ lọc thông cao bậc 1 (1st-order high-pass filter)**:
  $$y[n] = x[n] - x[n-1] + 0.995\,y[n-1]$$
  - Nó chặn tần số `0 Hz` và các dao động cực chậm dưới **~13 Hz** (tai người nghe từ ~20 Hz trở lên, giọng nói từ ~80 Hz trở lên nên không ảnh hưởng giọng nói).
  - Sau khi khởi động mic, firmware bỏ qua 2 lát đầu (`warmupHops = 2`, 500 ms) để bộ lọc này ổn định hẳn rồi mới đo mức ồn nền `noiseRms`.

### 2.2. Cửa sổ trượt (Sliding Window) & VAD
- **Cửa sổ trượt:** `pcmWindow` luôn lưu **1 giây âm thanh gần nhất** (`16.000` mẫu). Mỗi **250 ms** (`4.000` mẫu), dữ liệu cũ được dời sang trái 250 ms và nạp 250 ms mới vào cuối.
- **VAD (Voice Activity Detection):** Tính biên độ RMS của lát 250 ms mới nhất. VAD mở khi:
  - `rms > 2.0 * noiseRms` **và** `rms > 180` (`VAD_K = 2.0`, `VAD_RMS_MIN = 180`).
  - Khi tiếng nói dứt, giữ VAD mở thêm `4` lát (`1 giây` hangover) để câu nói kịp đi hết qua giữa cửa sổ.

### 2.3. Ảnh phổ Log-Mel (`49 × 40`)
Model không đọc trực tiếp 16.000 số sóng âm mà biến 1 giây âm thanh thành một **bức ảnh 2 chiều `49 × 40`** (khớp hệt nhau giữa `features.py` và `nc01_features.cpp`, sai số `< 0.00005`):
1. **Chia khung:** Cắt 16.000 mẫu thành **49 khung**, mỗi khung dài `30 ms` (480 mẫu), trượt mỗi bước `20 ms` (320 mẫu).
2. **Cửa sổ Hann & FFT 512 điểm:** Chuẩn hoá mẫu `int16 / 32768.0`, nhân cửa sổ Hann (giảm nhiễu biên khung), thêm số 0 cho đủ 512 điểm rồi chạy **FFT radix-2** → thu được phổ năng lượng 257 bin tần số (`0 – 8000 Hz`).
3. **40 bộ lọc Mel + Logarit:** Gom 257 bin tần số thành **40 dải thang Mel** (`20 – 8000 Hz`, dày ở tần số thấp và thưa ở tần số cao giống tai người), rồi lấy $\ln(\text{mel} + 10^{-6})$ vì tai người cảm nhận độ lớn theo thang logarit.

### 2.4. CMVN (Chuẩn hoá trung bình cửa sổ)
- **CMVN** (*Cepstral Mean and Variance Normalization*) trong NC-01 (`NC01_USE_CMVN = 1`) lấy ảnh phổ `49 × 40` trừ đi giá trị trung bình của chính nó:
  $$\text{log\_mel}_{\text{mới}} = \text{log\_mel} - \text{mean}(\text{log\_mel})$$
- **Ý nghĩa:** Khi nói gần hay xa mic, âm lượng nhân với hệ số $a$ thì sau khi lấy $\log$, toàn bộ ảnh chỉ cộng/trừ thêm hằng số $2\ln a$. Trừ trung bình sẽ **triệt tiêu hằng số đó**, giúp model nhận diện ổn định dù nói to hay nhỏ.
- **Giới hạn:** Không sửa được méo hài nếu nói quá sát mic gây vỡ tiếng (clipping).

### 2.5. Lượng tử hoá Int8 (Quantization)
- ESP32-S3 có RAM/Flash nhỏ và chạy phép toán số nguyên 8-bit nhanh hơn nhiều so với số thực `float32`.
- Toàn bộ trọng số model và dữ liệu đầu vào/đầu ra được nén từ `float32` (4 byte) sang `int8` (1 byte, `[-128, 127]`):
  $$q = \text{clamp}\Big(\text{round}\big(\tfrac{x}{\text{scale}}\big) + \text{zero\_point},\; -128,\; 127\Big)$$
- Đầu ra int8 được giải lượng tử hoá ngược lại thành xác suất `0.0 – 1.0`:
  $$p = (q_{\text{out}} - \text{zero\_point}_{\text{out}}) \times \text{scale}_{\text{out}}$$

---

## 3. Kiến trúc mạng nơ-ron DS-CNN

Model trong `firmware/tools/nc01_train/train.py` dùng kiến trúc **DS-CNN** (*Depthwise Separable Convolutional Neural Network*), rất phổ biến cho nhận dạng giọng nói trên vi điều khiển vì ít tham số mà vẫn bắt tốt cấu trúc thời gian–tần số:

| Thứ tự | Lớp | Đầu ra | Vai trò |
|---:|---|---|---|
| 0 | `Input` | `49 × 40 × 1` | Ảnh phổ Log-Mel đã CMVN và lượng tử hoá int8 |
| 1 | `Conv2D(16, 3×3, stride 2)` + BN + ReLU | `25 × 20 × 16` | Trích đặc trưng âm thanh cơ bản, giảm kích thước ảnh 4 lần |
| 2 | `DepthwiseConv2D(3×3, stride 2)` + BN + ReLU | `13 × 10 × 16` | Lọc không gian riêng trên từng kênh (rất nhẹ) |
| 3 | `Conv2D(32, 1×1)` + BN + ReLU | `13 × 10 × 32` | Trộn thông tin giữa các kênh (Pointwise Conv) |
| 4 | `DepthwiseConv2D(3×3, stride 1)` + BN + ReLU | `13 × 10 × 32` | Học tổ hợp âm tiết, thanh điệu dài hơn |
| 5 | `Conv2D(64, 1×1)` + BN + ReLU | `13 × 10 × 64` | Tổng hợp thành 64 đặc trưng mức cao |
| 6 | `GlobalAveragePooling2D` | `64` | Lấy trung bình toàn ảnh thành 1 vector 64 chiều |
| 7 | `Dropout(0.2)` *(chỉ khi train)* | `64` | Chống học thuộc (overfitting) |
| 8 | `Dense(5)` + `Softmax` | `5` | Xuất xác suất cho 5 nhãn |

- **Tổng số tham số:** `4.101` (bản đầy đủ `16-32-64`).
- **Dung lượng model int8:** `14.528 bytes` (~14,5 KB trong flash, nằm trong `nc01_model.h`).
- **5 nhãn đầu ra:** `0: bat_den`, `1: tat_den`, `2: doi_mau`, `3: unknown` (lời nói không phải lệnh), `4: noise` (tiếng ồn nền/im lặng).

---

## 4. Quy trình Train & Tăng cường dữ liệu (Augmentation)

Bộ dữ liệu hiện có **320 mẫu thu thật** từ **2 người nói** (`viet`: 160 mẫu, `von`: 160 mẫu, cân bằng 50/50 trên cả 5 nhãn), được chia `train / val / test` (`70% / 15% / 15%`) **stratify theo cặp `(label, speaker)`** và chuẩn hoá RMS giọng nói (`normalize_speech_rms`) trước khi augment. `firmware/tools/nc01_train/dataset.py` tạo thêm **24 bản biến thể** cho mỗi file trong tập train:

- **Với các lớp giọng nói (`bat_den`, `tat_den`, `doi_mau`, `unknown`):**
  - **Pitch shift (`±2.5` nửa cung):** Giả lập biến thiên cao độ giọng nói mà không làm méo thanh điệu tiếng Việt.
  - **Time stretch (`0.90–1.10×`):** Giả lập nói nhanh hoặc nói chậm.
  - **Time shift (`±320 ms`):** Giả lập câu nói rơi lệch tâm trong cửa sổ trượt 1 giây.
  - **Volume gain (`-18` đến `+4 dB`, giới hạn tránh clip):** Giả lập khoảng cách đứng gần/xa mic.
  - **Trộn nhiễu nền (`SNR 2–22 dB`):** Trộn ngẫu nhiên từ pool `noise` của cả 2 môi trường phòng (yên tĩnh & có tiếng nền).
  - **SpecAugment:** Che ngẫu nhiên tối đa 5 dải tần và 5 khung thời gian trên ảnh phổ để chống học thuộc.
- **Với lớp `noise`:**
  - Vì CMVN triệt tiêu việc chỉ tăng/giảm âm lượng, lớp `noise` được **trộn ngẫu nhiên 2 file noise**, đảo ngược thời gian, đổi cao độ nhẹ (`±3` nửa cung) và cộng thêm nhiễu trắng để đa dạng phổ nền.

---

## 5. Quyết định kích hoạt, Độ trễ & Cách đọc log debug

### Quy tắc kích hoạt (`firmware/smarthome/nc01_voice.cpp`)
Để tránh kích hoạt giả mà vẫn nhạy khi nói thật:
- Chỉ xét khi nhãn có xác suất cao nhất là `bat_den`, `tat_den`, hoặc `doi_mau`.
- **Kích hoạt ngay** nếu xác suất 1 lát đạt **`>= 0.88`** (`PROB_SINGLE_MIN`), **hoặc** 2 lát 250 ms liên tiếp ra cùng 1 lệnh với trung bình xác suất **`>= 0.72`** (`PROB_PAIR_AVG_MIN`).
- Sau khi thực hiện lệnh, khoá nhận lệnh trong **`1.500 ms`** (`REFRACTORY_MS`) để một câu nói không bật/tắt lặp lại.

### Độ trễ thực tế
Từ lúc nói dứt câu đến lúc LED đổi màu thường mất **`0,2 – 0,6 giây`**, gồm:
- Chờ gom lát hop 250 ms (trung bình ~125 ms) + thời gian tính đặc trưng & chạy model (`featMs + invokeMs`, mục tiêu `< 100 ms`) + thêm 250 ms nếu cần xác nhận cặp 2 lát liên tiếp.

### Đọc log trên Serial Monitor (`115200 baud`, bật `#define NC01_DEBUG`)
- Log im lặng (in mỗi 5 giây): `[NC-01] idle rms=320 noise=310 thr=620 (tran 0)` — mic đang hoạt động bình thường; `rms=0` liên tục nghĩa là lỗi dây mic hoặc sai chân `L/R` (phải nối GND).
- Log có tiếng nói (in mỗi 250 ms khi VAD mở): `[NC-01] vad rms=2400 noise=310 -> bat_den 0.91 [b=0.91 t=0.04 d=0.02 u=0.02 n=0.01] (18ms+25ms, tran 0)`

| Độ đo | Ý nghĩa | Cách tính / Ngưỡng trong `nc01_voice.cpp` |
|---|---|---|
| **`vad`** / **`idle`** | Trạng thái của **VAD** (Voice Activity Detection). `vad` là đang nghi có tiếng nói nên chạy AI; `idle` là đang im lặng, bỏ qua AI để tiết kiệm CPU. | Mở khi `rms > 2.0 * noise` và `rms > 180` (`VAD_K = 2.0`, `VAD_RMS_MIN = 180`). |
| **`rms`** | **Root Mean Square** — độ lớn (năng lượng) âm thanh của lát 250 ms mới nhất. Giá trị càng cao thì âm thanh càng to. | $\text{RMS} = \sqrt{\frac{1}{4000}\sum_{i=0}^{3999} x_i^2}$ trên biên độ PCM 16-bit `[-32768, 32767]`. |
| **`noise`** | **Độ ồn nền ước lượng** của môi trường xung quanh, làm mốc so sánh động để VAD tự thích nghi khi phòng ồn hoặc yên tĩnh. | Đo trung bình 1 giây đầu sau warmup, cập nhật mượt lúc im lặng: `0.95 * noise + 0.05 * rms`. |
| **`thr`** *(log `idle`)* | **Ngưỡng kích hoạt VAD** (Threshold): `rms` phải vượt mốc này mới gọi AI. | `max(2.0 * noise, 180)`. |
| **`<nhãn> <xác suất>`** | **Nhãn dự đoán cao nhất** (`NC01_LABELS[bestIdx]`) và **độ tự tin** (`0.00`–`1.00`) của mô hình DS-CNN cho cửa sổ 1 giây hiện tại. | Giải lượng tử hoá đầu ra Softmax `int8`. Kích hoạt lệnh khi 1 lát `>= 0.88` hoặc 2 lát liên tiếp cùng lệnh trung bình `>= 0.72`. |
| **`[b= t= d= u= n=]`** | Xác suất chi tiết của cả 5 lớp (tổng ≈ `1.00`): `b` = `bat_den`, `t` = `tat_den`, `d` = `doi_mau`, `u` = `unknown`, `n` = `noise`. | In trực tiếp từ mảng `probs[0..4]` sau mỗi lần `Invoke()`. |
| **`feat` (`18ms`)** | Thời gian **trích xuất đặc trưng** (biến 16.000 mẫu âm thanh thành ảnh phổ Log-Mel `49×40` bằng FFT rồi CMVN + lượng tử hoá `int8`). | `nc01FeaturesComputeWindow()` + `nc01FeaturesQuantize()`. |
| **`invoke` (`25ms`)** | Thời gian **suy luận mạng AI** (chạy mô hình DS-CNN int8 qua TensorFlow Lite Micro). | `interpreter.Invoke()`. Tổng `feat + invoke` phải `< 250 ms` để kịp thời gian thực. |
| **`tran`** | **Số gói âm thanh bị tràn** (`streamOverflowCount`) cộng dồn từ lúc bật nguồn — xảy ra khi `audioStream` đầy mà `inferTask` chưa kịp đọc. | Tăng trong `micTask()`. Lý tưởng luôn bằng `0`; nếu tăng liên tục nghĩa là CPU xử lý không kịp. |

---

## 6. Giải thích 10 hằng số cấu hình trong `nc01_voice.cpp`

| Hằng số | Giá trị | Ý nghĩa & tác dụng | Chỉnh tăng / giảm sẽ ra sao? |
|---|---:|---|---|
| `MIC_SHIFT` | `14` | Số bit dịch phải khi đổi mẫu I2S 32-bit của INMP441 (24-bit dữ liệu nằm ở các bit cao) về `int16`. **Phải giống hệt `recorder.ino` và `mic_test.ino`.** | Giảm (`13`, `12`) → tiếng to hơn nhưng dễ rè/clip; tăng (`15`, `16`) → tiếng nhỏ hơn, dễ mất giọng khi đứng xa. |
| `I2S_CHUNK_SAMPLES` | `256` | Số mẫu `micTask` đọc mỗi lần từ I2S DMA (`256 / 16000 = 16 ms`). | Nhỏ hơn → ít trễ hơn nhưng gọi ngắt/task nhiều hơn; lớn hơn → nhẹ CPU hơn một chút. |
| `HOP_SAMPLES` | `4000` | Bước trượt của cửa sổ 1 giây (`4000 / 16000 = 250 ms`). Cứ 250 ms lại chạy VAD/model 1 lần. | Giảm → phản hồi nhanh hơn nhưng tốn CPU (dễ tràn đệm nếu `featMs + invokeMs >= hop`); tăng (`8000` = 500 ms) → nhẹ CPU nhưng trễ hơn và khó ghép 2 lát liên tiếp. |
| `VAD_K` | `2.0f` | Hệ số nhân trên mức ồn nền `noiseRms`. VAD chỉ mở khi `rms > VAD_K * noiseRms`. | Giảm (`1.6–1.8`) → nhạy hơn với giọng nói nhỏ; tăng (`2.5–3.0`) → ít chạy model lúc phòng ồn nhưng dễ bỏ sót giọng nhỏ/đứng xa. |
| `VAD_RMS_MIN` | `180.0f` | Ngưỡng sàn tuyệt đối cho RMS (đơn vị `int16`). Phòng cực yên tĩnh (`noiseRms` rất nhỏ) vẫn phải có `rms > 180` mới mở VAD. | Giảm → dễ mở VAD khi tiếng động rất nhỏ; tăng → tránh chạy model vô ích khi phòng im ắng. |
| `VAD_HANGOVER_HOPS` | `4` | Số lát giữ VAD tiếp tục mở sau khi tiếng nói vừa dứt (`4 × 250 ms = 1 giây`), để câu nói kịp trượt trọn qua cửa sổ 1 giây. | Giảm → dễ bị cắt đuôi câu nói trước khi đủ 2 lát; tăng → model chạy thêm vài lát sau khi ngừng nói. |
| `PROB_PAIR_AVG_MIN` | `0.72f` | Ngưỡng xác suất **trung bình của 2 lát 250 ms liên tiếp** ra cùng 1 lệnh để kích hoạt (nhánh 2 lát). | Giảm → dễ nhận giọng nhỏ/khác giọng nhưng tăng nguy cơ bật giả; tăng → ít bật giả hơn nhưng khó nhận hơn. |
| `PROB_SINGLE_MIN` | `0.88f` | Ngưỡng xác suất của **riêng 1 lát** để kích hoạt ngay lập tức không cần đợi lát sau (nhánh 1 lát). | Giảm → phản hồi nhanh hơn nhưng dễ bị nhiễu 1 lát làm bật giả; tăng (`0.92–0.95`) → an toàn hơn nhưng hay phải chờ 2 lát (+250 ms). |
| `REFRACTORY_MS` | `1500` | Thời gian khoá (`1,5 giây`) sau khi vừa thực hiện một lệnh, không chạy model trong khoảng này để 1 câu nói không kích hoạt lặp 2 lần. | Giảm → ra 2 lệnh liên tiếp nhanh hơn nhưng dễ bị lặp (ví dụ `"đổi màu"` nhảy 2 màu); tăng → an toàn hơn nhưng phải đợi lâu hơn giữa 2 lệnh. |
| `TENSOR_ARENA_SIZE` | `36 * 1024` | Vùng RAM tĩnh (`36 KB`) cấp cho TensorFlow Lite Micro chứa các tensor trung gian khi chạy `Invoke()`. | Quá nhỏ → `AllocateTensors()` thất bại; quá lớn → tốn RAM nội không cần thiết (xem `arena da dung` trên Serial để tối ưu). |

---

## 7. Danh sách file liên quan

| File | Vai trò |
|---|---|
| `firmware/tools/nc01_train/features.py` | Trích Log-Mel 49×40 phía Python và xuất bảng `nc01_features_tables.h` |
| `firmware/tools/nc01_train/dataset.py` | Đọc file WAV, chia train/val/test và augment dữ liệu |
| `firmware/tools/nc01_train/train.py` | Xây dựng DS-CNN, train, lượng tử hoá int8 và xuất `nc01_model.h` |
| `firmware/tools/nc01_train/eval_tflite.py` | So sánh độ chính xác bản float và bản int8 trên tập test |
| `firmware/smarthome/nc01_features.h/.cpp` | Trích Log-Mel + CMVN + lượng tử hoá int8 trên ESP32-S3 |
| `firmware/smarthome/nc01_features_tables.h` | Bảng cửa sổ Hann và bộ lọc Mel (tự sinh từ Python) |
| `firmware/smarthome/nc01_model.h` | Mảng byte model TFLite int8 và hệ số quantize (tự sinh từ Python) |
| `firmware/smarthome/nc01_voice.h/.cpp` | Thu âm I2S, lọc DC, VAD, chạy TFLite Micro, điều khiển LED WS2812 |

---

## 8. Lưu ý & Câu hỏi hay bị hỏi khi bảo vệ (NC-01, NC-11, NC-08)

### A. NC-01 – Điều khiển đèn LED bằng giọng nói offline (Edge AI)

1. **Tại sao chạy trên ESP32-S3 mà không gửi âm thanh lên cloud/Gemini?**
   - Yêu cầu NC-01 là **chạy hoàn toàn offline trên chip**, không phụ thuộc Wi-Fi/Internet, độ trễ thấp (`0,2–0,6 s`), không gửi giọng nói riêng tư lên mạng.
2. **Tại sao dùng Log-Mel + DS-CNN int8 thay vì MFCC hay mạng lớn hơn?**
   - Log-Mel giữ nguyên cấu trúc không gian tần số–thời gian (`49 × 40`) rất hợp cho CNN; bỏ bước DCT của MFCC giúp code C++ trên chip gọn hơn và khớp Python đến `< 5×10⁻⁵`.
   - **DS-CNN** tách tích chập thường thành Depthwise + Pointwise (1×1) nên chỉ tốn **4.101 tham số (~14,5 KB int8)** và **36 KB RAM arena**, vừa khít ESP32-S3 mà độ chính xác bản int8 không giảm so với float.
3. **Tại sao phải khử thành phần DC và bật CMVN?**
   - Mic INMP441 có độ lệch DC (offset quanh `0 Hz`) → nếu không lọc bằng `y[n] = x[n] - x[n-1] + 0.995*y[n-1]` sẽ làm sai RMS của VAD, méo bin tần số thấp và dễ clip sớm.
   - **CMVN** (trừ trung bình toàn cửa sổ `49 × 40`) triệt tiêu hằng số biên độ $2\ln a$ khi đứng gần/xa mic, giúp model bất biến theo âm lượng.
4. **Tại sao tách 2 task FreeRTOS trên Core 0 (`micTask` ưu tiên 5, `inferTask` ưu tiên 1) còn `voiceLoop()` chạy Core 1?**
   - `micTask` ưu tiên cao để đọc I2S DMA liên tục, không mất mẫu khi `inferTask` đang chạy FFT/TFLite.
   - `PubSubClient` (MQTT) không thread-safe nên `inferTask` chỉ bật cờ `lightDirty`, để `voiceLoop()` ở Core 1 publish khi có mạng → **mất mạng đèn vẫn điều khiển bình thường**.
5. **Làm sao tránh kích hoạt giả và tránh bật lặp 2 lần trên 1 câu nói?**
   - 3 lớp bảo vệ: **VAD** (im lặng không chạy model) → **ngưỡng 2 nhánh** (1 lát `>= 0.88` hoặc 2 lát 250 ms liên tiếp trung bình `>= 0.72`) → **khoá `REFRACTORY_MS = 1500 ms`** sau mỗi lệnh.
6. **Kết quả hiện tại, hạn chế & cách trả lời trung thực nếu giảng viên hỏi:**
   - **Dữ liệu hiện tại:** **320 mẫu** từ **2 người nói** (`viet` 160 mẫu sạch 0% clip + `von` 160 mẫu, cân bằng 35/35/35/36/19 mỗi người); kiểm tra chất lượng bằng `check_dataset.py` và biểu đồ EDA trong `firmware/tools/nc01_train/reports/eda/`.
   - **Kết quả bản Int8 mới nhất (tập test 48 mẫu, 24 `viet` + 24 `von`):**
     - Phân loại 5 lớp thuần: **Int8 Test Accuracy = `91,67%`** (44/48, không giảm so với Float `89,58%`), **5-class Macro F1 = `0,9251`**, **3-cmd Macro F1 = `0,9151`** (`viet`: `87,5%`, `von`: `95,8%`).
     - **0 ca `tat_den` bị đoán nhầm thành `bat_den`**, **100% đúng trên `unknown` (11/11) và `noise` (6/6)**.
     - Mô phỏng **Sliding Window giống firmware** (sóng thô 250 ms hop, `single >= 0.88` / `pair >= 0.72`): **Trigger F1 = `0,8966`** (`Precision = 96,3%`, `Recall = 83,9%`, `TP = 26/31`, **0/17 báo giả** trên `unknown`/`noise`).
   - **Hạn chế còn tồn đọng & hướng cải thiện:** Riêng `bat_den.von` vẫn còn 22/35 file bị clip/vỡ tiếng, dữ liệu mới có 2 người nói (chưa có thành viên thứ 3 `tung`) và chưa có ghi âm liên tục `continuous` (10–15 phút TV/hội thoại) để đo tỷ lệ báo giả theo giờ (`FA/h`). Hướng cải thiện tiếp theo là thu thêm giọng `tung`, thu lại `bat_den.von` không clip và bổ sung ghi âm liên tục.

---

### B. NC-11 – Dự báo nhiệt độ 5–30 phút & Phát hiện bất thường (`worker/`)

1. **Tại sao dự báo độ thay đổi $\Delta T = T(t+h) - T(t)$ mà không dự báo trực tiếp $T(t+h)$ và không đưa nhiệt độ tuyệt đối $T(t)$ vào đặc trưng?**
   - Nhờ dự báo $\Delta T$, baseline "giữ nguyên" chính là $\Delta T = 0$.
   - Theo định luật làm lạnh Newton ($\frac{dT}{dt} = -k(T - T_{\text{môi trường}}) + \frac{P}{C}$), nhiệt độ ngoài trời thay đổi theo ngày nên mức $T$ tuyệt đối không ổn định giữa tập train và tập test (test cao hơn train `0,5 °C`). Thực nghiệm cho thấy đưa $T(t)$ vào làm model học vẹt theo trung bình tập train, sai số tăng từ `0,233 °C` lên `0,33 °C`.
2. **Tại sao chọn Ridge Regression (hồi quy tuyến tính có điều chuẩn L2, `alpha = 1000`) thay vì LSTM / XGBoost?**
   - Dữ liệu hiện chỉ dài ~51 giờ (`~2.954` mẫu 1 phút). Với cỡ dữ liệu nhỏ và nhiễu cảm biến DHT22, mạng sâu/cây phức tạp rất dễ overfit; Ridge nhẹ, giải thích được từng hệ số (`coefficients30`), và chọn `alpha` bằng `TimeSeriesSplit` chỉ trên tập train.
3. **Chia train/test thế nào để không bị rò rỉ dữ liệu tương lai (data leakage)?**
   - Chia **theo trình tự thời gian** (70% đầu train, 30% cuối test — **không shuffle**), chèn **khoảng trống 90 phút** ở giữa (lớn hơn lag lớn nhất `60 phút` + tầm dự báo `30 phút`). Có script `check_features.py` kiểm chứng tự động không dùng dữ liệu tương lai.
4. **Tại sao MAE của model ở +30 phút (`0,233 °C`) lại KÉM HƠN baseline "giữ nguyên" (`0,214 °C`, skill `-9,2%`)?**
   - **Trả lời thẳng thắn (điểm cộng lớn về tư duy khoa học):**
     1. Dữ liệu `data/*.csv` hiện tại chỉ dài 51 giờ (và là dữ liệu phòng nhóm khác dùng tạm khi chưa có dữ liệu dài ngày từ cảm biến nhóm mình).
     2. Trong tập test có một cú nhảy nhiệt độ đột ngột `31,5 → 34 °C` lúc 17:15 ngày 05/12 không có tín hiệu báo trước trong lịch sử `T`/`H` → model bị phạt nặng, dù vẫn tốt hơn rất nhiều so với kéo dài xu hướng (`0,375 °C`).
     3. Model thắng ở các đoạn biến động và thua nhẹ ở đoạn yên tĩnh. Vì vậy API trả thẳng `betterThanBaseline: false` để web và chatbot **nói rõ độ tin cậy còn thấp** (không che giấu).
     4. **Hướng cải thiện:** gom nhiều ngày dữ liệu phòng thật (`--source mongo`) và thêm biến "nguồn nhiệt" như trạng thái quạt (`CB-02`) và hiện diện (`NC-02`).
5. **Hệ thống phát hiện bất thường (`anomaly.py`) tránh báo động giả bằng cách nào?**
   - 5 luật: `out_of_range` (T ngoài 10–45°C, H ngoài 5–100%), `spike` ($|\Delta T| > 1.5^\circ\text{C}$), `stuck` (đứng số 60 phút), `residual` (lệch quá $3\sigma / 5\sigma$ so với dự báo 30 phút trước trong 2 phút liền), `rate` (z-score tốc độ biến thiên > 4 trong 2 phút liền).
   - **Chống spam & báo giả:** mỗi mã chỉ báo 1 lần trong `30 phút`; chỉ đóng bất thường khi `5 phút liền` bình thường; **tạm bỏ qua `residual` trong `90 phút`** sau một bất thường khác (vì dự báo sinh từ đoạn dữ liệu nhiễu sẽ gây báo giả dây chuyền); và nếu mất dữ liệu quá `3 phút` thì worker chỉ chờ, không báo ảo.
6. **Tại sao Worker Python không gửi MQTT và không tự ghi `events`?**
   - Tách trách nhiệm rõ ràng: Worker chỉ đọc `readings` và ghi `forecasts` + `anomalies` vào MongoDB; Backend (`forecastWatcher.js`) theo dõi 2 collection này để đẩy WebSocket và ghi `events` thống nhất.

---

### C. NC-08 – Chatbot tiếng Việt (Gemini API + Function Calling + Cá nhân hoá)

1. **Tại sao kết hợp cả "ghép ngữ cảnh vào System Prompt" lẫn "Function Calling (Tools)"?**
   - **Tình trạng phòng hiện tại** (nhiệt độ, độ ẩm, hiện diện, quạt, rèm) rất ngắn và câu hỏi nào cũng cần → ghép thẳng vào System Prompt để trả lời trong **1 lần gọi Gemini** (nhanh, rẻ).
   - **Lịch sử (`1h/24h/7d`), nhật ký, dự báo, điều khiển thiết bị** chỉ dùng khi người dùng hỏi → để Gemini tự gọi **tool** (`get_history`, `get_today_summary`, `get_recent_events`, `get_forecast`, `set_fan`, `set_curtain`, `update_preference`, ...), giới hạn tối đa **3 vòng gọi tool**.
2. **Làm sao chống ảo giác (hallucination — bịa số liệu) và chống Prompt Injection (ra lệnh phá hệ thống)?**
   - **Chống bịa số:** System Prompt bắt buộc chỉ dùng số liệu từ ảnh chụp phòng hoặc kết quả tool; nếu tin `env` cũ hơn 1 phút thì báo `"cảm biến mất kết nối"` thay vì đọc số cũ; `get_history` tổng hợp `min/max/avg` ở MongoDB thay vì nhét hàng nghìn dòng thô cho LLM tự cộng.
   - **Chống Prompt Injection / an toàn điều khiển:** Gemini **không bao giờ** chạy code hay gửi MQTT trực tiếp. Nó chỉ trả về yêu cầu gọi hàm (ví dụ `set_fan(on=true)`), **backend kiểm tra lại toàn bộ kiểu dữ liệu & miền giá trị** (ví dụ `percent` phải là số nguyên `0–100`) trước khi gọi hàm thật. Không có tool gửi MQTT tuỳ ý; API key nằm hoàn toàn ở `backend/.env`.
3. **Tại sao Chatbot KHÔNG điều khiển được đèn LED (NC-01)?**
   - Vì theo thiết kế, **NC-01 chạy hoàn toàn offline trên ESP32-S3** (chỉ publish trạng thái một chiều lên `smarthome/status/light`, không nhận topic điều khiển từ backend).
4. **Chatbot "nhớ" và "cá nhân hoá" bằng cơ chế nào?**
   - **Hội thoại ngắn hạn:** lưu trong MongoDB collection `chats`, lấy tối đa 20 tin gần nhất; khi hội thoại dài thì `chatSummarizer.js` tóm tắt phần cũ để tiết kiệm token.
   - **Sở thích & bộ nhớ người dùng (`user_profiles`):** lưu cách xưng hô (`addressAs`), phong cách trả lời (`ngắn`/`chi tiết`), ngưỡng nhiệt độ dễ chịu, độ mở rèm ưa thích và các ghi nhớ người dùng tự nói ra qua tool `update_preference`.
   - **Thói quen phòng (`room_habits`):** `habitAnalyzer.js` chạy định kỳ mỗi **6 giờ** phân tích lịch sử `events`/`readings` của cả phòng (ví dụ khung giờ hay bật quạt/mở rèm), tách riêng với `user_profiles` vì là thói quen chung của phòng.
5. **Xử lý lỗi khi Gemini API chậm, hết quota hoặc mất mạng thế nào?**
   - Đặt timeout **15 giây** (`AbortSignal.timeout(15000)` trong `geminiClient.js`), bắt mã lỗi `429` (hết quota miễn phí), `502` (timeout/lỗi Gemini), `503` (chưa cấu hình `GEMINI_API_KEY`) và trả thông báo tiếng Việt thân thiện; đồng thời giới hạn độ dài tin nhắn (`<= 500 ký tự`) và rate-limit ở backend.

