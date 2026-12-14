# Firmware ESP32-S3 (chung cả nhóm, Arduino IDE)

Cả nhóm chỉ có **một ESP32-S3**, nên mọi chức năng phần cứng được ghép vào **một sketch duy nhất**: `firmware/smarthome/smarthome.ino`.

- Mỗi người chỉ sửa file module của mình.
- Phần khung chung gồm `smarthome.ino`, `net.*`, `router.*`, `pins.h`, `topics.h`. Muốn sửa phần này thì phải báo cả nhóm.

Firmware nói chuyện với backend qua MQTT (HiveMQ Cloud, TLS cổng 8883). Topic và payload nằm trong [`smarthome/topics.h`](smarthome/topics.h), phải khớp đúng `backend/src/config.js`.

## Cấu trúc

Arduino IDE bắt buộc thư mục sketch phải **trùng tên** với file `.ino`. Mọi file nằm cùng thư mục và mỗi file hiện thành một tab trong IDE.

```text
firmware/smarthome/
├── smarthome.ino          # setup()/loop(): chỉ gọi xxxSetup() / xxxLoop() của từng module
├── net.h / net.cpp        # khung chung: Wi-Fi (WiFiManager, cấu hình bằng điện thoại) + MQTT, tự nối lại, LWT
├── router.h / router.cpp  # khung chung: chuyển tin MQTT tới module; xử lý all-off
├── pins.h                 # TẤT CẢ chân GPIO (một bảng duy nhất)
├── topics.h               # topic MQTT, chép đúng backend/src/config.js
├── ca_cert.h              # chứng chỉ gốc ISRG Root X1 cho TLS (công khai)
├── secrets.example.h      # mẫu MQTT + mật khẩu mạng cấu hình -> chép thành secrets.h
├── secrets.h              # bản thật, KHÔNG commit (.gitignore)
├── cb01_env.*             # Việt:   DHT22 -> smarthome/sensor/env         (khung, chờ điền)
├── nc02_presence.*        # Việt:   LD2410C -> smarthome/sensor/motion    (khung, chờ điền)
├── cb02_fan.*             # Tùng:   relay quạt <- smarthome/cmd/fan       (xong)
├── cb03_curtain.*         # K' Vớn: stepper rèm <- smarthome/cmd/curtain  (khung, chờ chép firmware rèm)
├── nc01_voice.*           # Tùng:   INMP441 + WS2812, 2 task FreeRTOS + DS-CNN int8 (đã tích hợp model)
├── nc01_features.*        # Tùng:   trích đặc trưng log-mel 49x40 bằng esp-dsp
└── nc01_model.h           # Tùng:   model DS-CNN int8 sinh tự động từ nc01_train/train.py
```

Mỗi module có các hàm cùng một mẫu:
- `xxxSetup()` và `xxxLoop()` (không được chặn),
- `xxxOnMessage(topic, payload)`, trả `true` nếu tin thuộc module đó,
- `xxxAllOff()` để tắt phần thiết bị của mình.

Module gửi dữ liệu bằng `netPublish(topic, payload)`.

## Cài đặt (làm một lần)

1. **Arduino IDE 2.x.**
2. **Board ESP32:**
   - Vào *File → Preferences → Additional boards manager URLs*, thêm `https://espressif.github.io/arduino-esp32/package_esp32_index.json`.
   - Vào *Boards Manager*, cài **esp32 by Espressif Systems**.
3. **Thư viện** (*Tools → Manage Libraries…*):

   | Thư viện (tên tìm kiếm) | Tác giả | Dùng cho |
   |---|---|---|
   | PubSubClient | Nick O'Leary | MQTT (khung chung) |
   | WiFiManager (bản 2.0.17 trở lên) | tzapu | Cấu hình Wi-Fi bằng điện thoại (khung chung) |
   | ArduinoJson (bản 7.x) | Benoit Blanchon | JSON payload |
   | DHT sensor library (+ Adafruit Unified Sensor, cài kèm khi được hỏi) | Adafruit | CB-01 |
   | ld2410 | ncmreynolds | NC-02 |
   | AccelStepper | Mike McCauley | CB-03 |
   | Adafruit NeoPixel | Adafruit | NC-01 |
   | Chirale_TensorFlowLite (bản 2.0.0) | Chirale | NC-01 (TFLite Micro int8; **bắt buộc**, không dùng TensorFlowLite_ESP32) |

   Cả nhóm nên dùng **cùng phiên bản**. Khi nạp thành công lần đầu, ghi lại phiên bản từng thư viện vào bảng này.

4. **Bí mật:** tạo `smarthome/secrets.h`, xem mục dưới.

### Tạo secrets.h

`secrets.h` **không có trên Git**, vì chứa mật khẩu. Mỗi người nạp chip tự tạo:

```bash
cd firmware/smarthome
cp secrets.example.h secrets.h        # Windows: copy secrets.example.h secrets.h
```

Mở `secrets.h` và điền. Thông tin MQTT lấy từ `backend/.env` (hỏi người giữ tài khoản HiveMQ nếu chưa có). **Wi-Fi không điền ở đây**, mà cấu hình bằng điện thoại sau khi nạp (mục "Cấu hình Wi-Fi bằng điện thoại"):

| Trong `secrets.h` | Lấy từ | Ví dụ |
|---|---|---|
| `AP_PASS` | Tự đặt: mật khẩu của mạng cấu hình `SmartHome-Setup-XXXX`, **ít nhất 8 ký tự** (thiếu hoặc ngắn hơn thì báo lỗi khi biên dịch) | `"nhom9smarthome"` |
| `MQTT_HOST` | `MQTT_URL`, bỏ `mqtts://` ở đầu và `:8883` ở cuối | `MQTT_URL=mqtts://abc123.s1.eu.hivemq.cloud:8883` → `"abc123.s1.eu.hivemq.cloud"` |
| `MQTT_PORT` | Số sau dấu `:` trong `MQTT_URL` | `8883` |
| `MQTT_USER`, `MQTT_PASS` | `MQTT_USERNAME`, `MQTT_PASSWORD` | – |

Không sửa tên các `#define`. Giữ `MQTT_TLS_INSECURE` ở dạng comment, trừ khi đang thử nhanh mà báo lỗi chứng chỉ.

Kiểm tra: `git status` **không** được thấy `secrets.h`. File này đã có trong `firmware/.gitignore`.

## Nạp lên chip

1. *File → Open…* rồi chọn `firmware/smarthome/smarthome.ino`.
2. Vào *Tools*, chỉnh các mục sau:

   | Mục | Giá trị |
   |---|---|
   | Board | **ESP32S3 Dev Module** |
   | Port | cổng của board (macOS: `/dev/cu.usbmodem…` hoặc `/dev/cu.usbserial…`) |
   | USB CDC On Boot | **Enabled** nếu cắm vào cổng có chữ "USB"; **Disabled** nếu cắm vào cổng "UART"/"COM" |
   | Flash Size | đúng với board (bản N16R8 là 16MB) |
   | PSRAM | **OPI PSRAM** nếu board có chữ R8 (ví dụ N16R8); **Disabled** nếu không có PSRAM |
   | Partition Scheme | **16M Flash (3MB APP/9.9MB FATFS)** (bắt buộc khi có TFLite Micro NC-01) |

3. Bấm **Upload**, rồi mở **Serial Monitor** ở tốc độ **115200**. Phải thấy:
   - `[MAIN] SmartHome nhóm 9 khởi động`,
   - lần đầu (chưa có Wi-Fi): `[NET] chưa có Wi-Fi đã lưu -> mở trang cấu hình…`. Làm tiếp mục dưới,
   - khi đã có Wi-Fi: `[NET] MQTT đã kết nối`.

Upload báo lỗi không vào được chế độ nạp thì giữ nút **BOOT**, bấm **RST**, thả BOOT rồi Upload lại.

## Cấu hình Wi-Fi bằng điện thoại

Wi-Fi không nằm trong code, nên mang board sang nơi khác (ví dụ lên trường demo) thì chỉ cần cấu hình lại bằng điện thoại, không phải nạp lại.

1. Khi ESP32 **chưa lưu Wi-Fi** hoặc **mất Wi-Fi quá 90 giây**, nó tự phát ra một mạng Wi-Fi tên **`SmartHome-Setup-XXXX`** (XXXX là mã riêng của chip, xem trong Serial Monitor).
2. Dùng điện thoại kết nối vào mạng đó, mật khẩu là `AP_PASS` trong `secrets.h`.
3. Trang cấu hình thường tự bật lên. Nếu không, mở trình duyệt và vào **`192.168.4.1`**.
4. Bấm **Configure WiFi**, chọn Wi-Fi, nhập mật khẩu rồi **Save**. ESP32 lưu Wi-Fi vào chip và tự kết nối; Serial in `[NET] đã nối Wi-Fi "..."` rồi `[NET] MQTT đã kết nối`.

Lưu ý:
- **Chỉ chọn Wi-Fi 2,4 GHz.** ESP32 không bắt được Wi-Fi 5 GHz. Điểm phát từ điện thoại thì bật chế độ 2,4 GHz hoặc "tăng khả năng tương thích".
- Trang cấu hình mở tối đa **3 phút**, hết thời gian thì ESP32 thử lại Wi-Fi đã lưu rồi mở lại trang nếu vẫn không được.
- Trong lúc chờ cấu hình, các thiết bị vẫn chạy (quạt, LED ở trạng thái tắt), chỉ là chưa nhận được lệnh từ web.
- **Đổi sang Wi-Fi khác:** khi board đang chạy, **giữ nút BOOT khoảng 3 giây**. ESP32 xoá Wi-Fi đã lưu, khởi động lại và mở trang cấu hình. (Đừng giữ BOOT lúc cắm điện hoặc bấm RST, vì như vậy chip vào chế độ nạp code.)

## Chân GPIO (`smarthome/pins.h`)

| Chân | Thiết bị | Người |
|---|---|---|
| 0 | Nút BOOT có sẵn trên board: giữ 3 giây để xoá Wi-Fi (không nối gì thêm) | Khung chung |
| 4 | DHT22 DATA | Việt |
| 18 (RX) ← TX radar, 17 (TX) → RX radar | LD2410C UART1, 256000 baud | Việt |
| 5 | Relay quạt | Tùng |
| 6, 7, 8, 9 | ULN2003 IN1–IN4 (stepper 28BYJ-48) | K' Vớn |
| 12 (SCK), 11 (WS), 10 (SD) | INMP441 I2S | Tùng |
| 15 | Vòng LED WS2812 | Tùng |

Những chân **không dùng**, vì đã dùng cho việc khác trên board:
- GPIO 0, 3, 45, 46: quyết định chế độ khởi động,
- GPIO 19, 20: cổng USB,
- GPIO 26–32: bộ nhớ flash,
- GPIO 33–37: PSRAM trên bản R8,
- GPIO 48 hoặc 38: LED RGB có sẵn trên board.

Nếu dây đã nối khác (ví dụ firmware rèm cũ của K' Vớn dùng chân khác) thì **sửa trong `pins.h`** và báo nhóm.

**Nguồn:** stepper, relay và LED dùng nguồn 5V ngoài, **nối chung GND** với ESP32, không lấy từ chân 3V3 của board.

## Giao tiếp MQTT

- **Khi kết nối:**
  - gửi `online` (retained) lên `smarthome/status/device`,
  - đặt LWT `offline` (retained), để khi ESP32 mất điện hoặc mất mạng thì broker tự báo cho backend (NC-06 sẽ gửi Telegram).
- **Lệnh nhận:**
  - `smarthome/cmd/fan`: `on` hoặc `off`,
  - `smarthome/cmd/curtain`: JSON, xem `topics.h`,
  - `smarthome/cmd/all-off`: `off`, tắt quạt và LED, đóng rèm.
- **Khởi động:** quạt và LED luôn **tắt**. Backend không gửi lại lệnh cũ (tin không retained).
- **TLS:** kiểm tra chứng chỉ broker bằng ISRG Root X1. Khi thử nhanh có thể bật `MQTT_TLS_INSECURE` trong `secrets.h`, nhưng **không dùng khi demo**.

## Những file không đưa lên Git

| File | Lý do | Cách tạo lại |
|---|---|---|
| `smarthome/secrets.h` | Chứa mật khẩu MQTT và mật khẩu mạng cấu hình | Chép từ `secrets.example.h` rồi điền |
| `smarthome/*.ino.cpp` | File tạm do công cụ biên dịch sinh ra; nếu commit, Arduino IDE sẽ báo trùng `setup()` | Tự sinh, không cần tạo |
| `build/` | Kết quả biên dịch | Arduino IDE tự tạo khi Upload |

Các mục trên đã có trong `firmware/.gitignore`. **Có** commit `secrets.example.h` và `ca_cert.h` (chứng chỉ gốc là dữ liệu công khai).

Ngoài thư mục firmware, repo cũng không commit:
- `worker/.venv`, `worker/models/*.joblib`, `worker/models/model_meta.json`, `worker/reports/`: mỗi máy tự tạo bằng `pip install -r requirements.txt` rồi `python train.py`,
- `data/`: CSV mượn của nhóm khác,
- `plan_*.md`, `checklist.md`, `package-lock.json`.

## Quy tắc

Xem AGENTS.md mục 6.7. Tóm tắt:
- không `delay()` dài trong `loop()`, hẹn giờ bằng `millis()`,
- chân GPIO chỉ khai báo trong `pins.h`, topic chỉ khai báo trong `topics.h`,
- log Serial có tiền tố mã chức năng, ví dụ `[CB-02]`,
- kiểm tra payload và bỏ qua giá trị lạ,
- không commit `secrets.h`.

## Thử không cần web

Dùng client MQTT bất kỳ (ví dụ HiveMQ Web Client) gửi tin vào broker:
- gửi `on` vào `smarthome/cmd/fan` thì relay phải đóng và Serial in `[CB-02] quạt BẬT`,
- gửi `off` vào `smarthome/cmd/all-off` thì quạt tắt, LED tắt, rèm đóng.
