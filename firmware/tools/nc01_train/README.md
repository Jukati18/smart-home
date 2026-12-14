# NC-01: thu âm và train model nhận lệnh giọng nói

Người phụ trách: Tùng. Kế hoạch đầy đủ nằm ở `plan_NC-01.md`, kịch bản thu âm ở `kich_ban_thu_am_NC-01.md` (cả hai ở gốc repo).

Hiện thư mục này đã có đầy đủ **công cụ thu âm** (Bước 2), **trích đặc trưng & kiểm tra khớp** (Bước 4) và **train DS-CNN int8** (Bước 5).

## 1. Cài đặt (một lần)

```bash
cd firmware/tools/nc01_train
python3.11 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

Trên Windows thay `.venv/bin/` bằng `.venv\Scripts\`.

## 2. Nạp sketch thu âm lên ESP32-S3

1. Nối mic INMP441 theo `pins.h`: SCK 12, WS 11, SD 10, L/R nối GND. Vòng LED ở chân 15 (không bắt buộc, chỉ dùng để báo đang thu).
2. Mở `firmware/tools/recorder/recorder.ino` bằng Arduino IDE (board **ESP32S3 Dev Module**, core 4.0.0).
3. *Tools*:
   - Flash Size **16MB**;
   - PSRAM **OPI PSRAM**;
   - **USB CDC On Boot: Enabled**, và cắm vào cổng có chữ **USB** (cổng USB gốc của S3, truyền nhanh nhất).
4. Bấm Upload. Vòng LED chớp xanh lá 2 lần là sẵn sàng.

Nếu chỉ cắm được vào cổng UART/COM thì để *USB CDC On Boot: Disabled*. `record.py` tự dùng 921600 baud.

## 3. Thu theo kịch bản (phần I)

```bash
.venv/bin/python record.py --speaker tung                       # cả 160 mẫu, tự bỏ qua mẫu đã có
.venv/bin/python record.py --speaker tung --label tat_den       # chỉ một nhãn
.venv/bin/python record.py --speaker tung --start 106 --end 131 # một khoảng STT
```

- `--speaker`: mỗi người **luôn** dùng đúng một tên (`tung`, `viet`, `von`; giọng TTS phát qua loa thì dùng `tts`).
- **Quy trình mỗi mẫu:**
  1. Đọc hướng dẫn hiện trên màn hình, bấm Enter.
  2. Chờ `3.. 2.. 1.. NÓI!`. Vòng LED **đỏ** là đang thu (2 giây).
  3. Xem các dòng `[!]` cảnh báo: bị rè, quá nhỏ, bị cắt đầu/cuối câu.
  4. Enter = lưu; `l` = nghe lại; `r` = thu lại; `s` = bỏ; `q` = thoát.
- **Bị ngắt giữa chừng** (Ctrl+C, rút cáp…) thì chạy lại đúng lệnh cũ: các mẫu đã lưu được giữ nguyên, công cụ tiếp tục từ mẫu còn thiếu.
- **Kết quả:** `voice_data/<nhãn>/<nhãn>.<người nói>.<STT>.wav`, dạng WAV 16 kHz, mono, 16 bit, **dài 2 giây**. File không bị cắt; `dataset.py` sẽ cắt cửa sổ 1 s và dịch thời gian sau.

## 4. Ghi âm liên tục (phần II)

```bash
.venv/bin/python record.py --continuous --name talk_01 --minutes 5
```

- Kết quả lưu vào `voice_data/continuous/<name>.wav`. Ctrl+C dừng sớm mà file vẫn được lưu.
- Danh sách file cần ghi (`talk_01`, `tv_01`, `read_01`, `music_01`, `room_01`, `desk_01`) nằm trong kịch bản.

## 5. Chạy thử khi chưa có board

```bash
.venv/bin/python record.py --speaker thu --port fake --label bat_den --end 3
```

Chế độ này dùng âm thanh giả và lưu vào thư mục tạm của hệ điều hành, **không** ghi vào `voice_data/`.

## 6. Trích đặc trưng, train model DS-CNN int8 & kiểm tra khớp

```bash
# 1. Xuất bảng đặc trưng (nc01_features_tables.h) và mẫu kiểm tra khớp (parity_test)
.venv/bin/python parity_check.py --export

# 2. Train DS-CNN (chuẩn hoá A/B, bản 16-32-64 và 8-16-32), lượng tử hoá int8 và xuất nc01_model.h
.venv/bin/python train.py --epochs 40 --aug 16

# 3. Đánh giá lại bản int8 so với bản float
.venv/bin/python eval_tflite.py
```

Kết quả model được xuất thẳng vào `firmware/smarthome/nc01_model.h` và `firmware/smarthome/nc01_features_tables.h`, kèm biểu đồ ở `reports/`.

## Lưu ý

- `voice_data/` là giọng nói thật của các thành viên, đã có trong `.gitignore`. **Không commit.**
- **Phải giống nhau ở cả 3 nơi:** cách chuyển mẫu từ mic (`MIC_SHIFT = 14`, lọc DC hệ số 0,995) trong `recorder.ino`, `mic_test.ino` và firmware chính. `record.py` kiểm tra giá trị `shift` khi kết nối và dừng lại nếu khác.
- **Giao thức Serial:** xem comment đầu file `recorder.ino`. Mỗi khung có tổng kiểm tra; dữ liệu truyền bị hỏng thì `record.py` báo lỗi và cho thu lại.
