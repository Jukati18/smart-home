# SmartHome – Hệ thống phòng ngủ thông minh

Đồ án cuối kỳ môn **Vật lý cho Công nghệ thông tin** (HK1/2026-2027) – Nhóm 9, Trường ĐH Khoa học Tự nhiên, ĐHQG-HCM.

SmartHome cho phép theo dõi nhiệt độ, độ ẩm, hiện diện trong phòng; điều khiển quạt, rèm từ website; xem lịch sử, biểu đồ, hỏi chatbot và nhận cảnh báo qua Telegram. Khi không có người trong phòng 10 phút, hệ thống tự tắt tất cả thiết bị (có thể bật/tắt chức năng này ở trang Cài đặt). Đèn LED được điều khiển bằng giọng nói **offline** ngay trên ESP32-S3 (Edge AI).

---

## 1. Phân công (để tìm code nhanh khi vấn đáp)

| Mã | Chức năng | Người phụ trách | Thư mục frontend / backend |
|---|---|---|---|
| CB-01 | Nhiệt độ, độ ẩm (DHT22) | Việt | `features/CB-01_nhiet-do-do-am` |
| NC-02 | Hiện diện (radar HLK-LD2410C) + tự tắt thiết bị khi vắng người | Việt | `features/NC-02_hien-dien` (cả frontend và backend) |
| NC-04 | Lưu và hiển thị lịch sử hoạt động | Việt | `features/NC-04_lich-su-hoat-dong`, `backend/src/db/` |
| NC-10 | Website tự xây (khung chung) | Việt | `App.jsx`, `components/`, `pages/`, `lib/`, `hooks/`, `styles.css`, `backend/src/server.js`, `ws/`, `mqtt/` |
| CB-02 | Bật/tắt quạt (relay) | Tùng | `features/CB-02_quat` |
| NC-01 | Giọng nói trên chip (INMP441 + WS2812) | Tùng | Chạy trên ESP32-S3, không có trang web |
| NC-08 | Chatbot (Gemini API) | Tùng | `features/NC-08_chatbot` |
| NC-11 | Dự báo nhiệt độ, phát hiện bất thường | Tùng | Worker Python + đường dự báo trên biểu đồ |
| CB-03 | Độ mở rèm (Stepper 28BYJ-48 + ULN2003) | K' Vớn | `features/CB-03_rem` |
| NC-05 | Biểu đồ lịch sử (Chart.js) | K' Vớn | `features/NC-05_bieu-do` |
| NC-06 | Cài đặt ngưỡng + thông báo Telegram | K' Vớn | `features/NC-06_thong-bao` |
| NC-09 | Đăng ký, đăng nhập, tài khoản (JWT) | K' Vớn | `features/NC-09_tai-khoan` |

Quy ước mã: **CB** = chức năng căn bản, **NC-xx** = chức năng nâng cao ứng với **yêu cầu số xx** trong quy định đồ án. Các thư mục `features/` chia theo mã này nên mỗi người chỉ cần mở đúng thư mục của mình. Bảng chi tiết phía frontend: [`frontend/src/features/README.md`](frontend/src/features/README.md).

---

## 2. Kiến trúc và luồng dữ liệu

```
Thiết bị Input ──► ESP32-S3 ──MQTT──► Backend (Node/Express) ──WebSocket──► Frontend (React)
Frontend (React) ──REST API──► Backend ──MQTT──► ESP32-S3 ──► Thiết bị Output
                                  │
                                  └──► MongoDB Atlas (readings, events) ──REST API──► Frontend
                                            ▲   │
              Worker Python (NC-11) ────────┘   └── đọc readings, ghi forecasts + anomalies mỗi phút
```

- **MQTT Broker:** HiveMQ Cloud (TLS, cổng 8883, có tài khoản).
- **Backend:** Express (REST) + WebSocket + MQTT client chạy chung một server, cổng `3000`.
- **Frontend:** React + Vite, cổng `5173`.
- **Cơ sở dữ liệu:** MongoDB Atlas (gói miễn phí M0), gồm `readings` (time-series), `events`, `settings` (NC-06), `users`, `invites`, `email_otps` (NC-09), `chats`, `user_profiles`, `room_habits` (NC-08), `forecasts`, `anomalies` (NC-11).
- **Dịch vụ ngoài:** Telegram Bot API (NC-06), Google Gemini API (NC-08).

### Topic MQTT ("hợp đồng" giữa ESP32 và backend)

Định nghĩa trong `backend/src/config.js`. Đổi tên topic phải báo cả nhóm.

| Topic | Hướng | Chức năng |
|---|---|---|
| `smarthome/sensor/env` | ESP32 → Backend | CB-01: nhiệt độ, độ ẩm |
| `smarthome/sensor/motion` | ESP32 → Backend | NC-02: hiện diện |
| `smarthome/cmd/fan` | Backend → ESP32 | CB-02 |
| `smarthome/cmd/curtain` | Backend → ESP32 | CB-03: lệnh chỉnh độ mở (`percent`), hiệu chuẩn (`jog`, `set_zero`) |
| `smarthome/status/curtain` | ESP32 → Backend | CB-03: trạng thái rèm (`retain = true`: `{percent, moving, needsCalibration, cmdId}`) |
| `smarthome/status/device` | ESP32 / Broker → Backend | CB-03, NC-06: LWT trạng thái kết nối ESP32 (`retain = true`: `"online"` / `"offline"`) |
| `smarthome/cmd/all-off` | Backend → ESP32 | NC-02: tắt **tất cả** thiết bị khi 10 phút không có người. Payload: `off`. Firmware phải xử lý: tắt relay quạt (Tùng), tắt vòng LED (Tùng), đóng rèm về `0%` (K' Vớn) |

Định dạng tin nhắn nhiệt độ/độ ẩm:

```json
{"temperature": 28.5, "humidity": 65.2}
```

Định dạng tin nhắn hiện diện (`distance` tính bằng cm, không bắt buộc):

```json
{"present": true, "distance": 120}
```

Backend kiểm tra dữ liệu hợp lệ, tự gắn `ts` (thời gian backend, không phụ thuộc đồng hồ ESP), rồi đẩy xuống web qua WebSocket dạng `{type:"env", temperature, humidity, ts}` hoặc `{type:"motion", present, distance, lastSeen, ts}`. `ws/hub.js` nhớ tin mới nhất theo từng `type` để người vừa mở web thấy giá trị ngay, không phải chờ 5 giây.

### Tự tắt thiết bị khi vắng người (NC-02)

1. Mỗi tin `motion` có `present: true` sẽ cập nhật `lastSeen` (trong `motionHandler.js`).
2. Một timer chạy mỗi 5 giây (`startAbsenceWatcher`) kiểm tra: nếu quá `ABSENT_TIMEOUT_MIN` phút (mặc định 10) kể từ `lastSeen` thì đẩy "Không có người" xuống web.
3. Nếu công tắc **Chế độ Vắng nhà** (trang Cài đặt) đang bật, backend publish `off` lên `smarthome/cmd/all-off`. Mỗi lần vắng chỉ tắt **một lần** (biến `absentHandled`); khi có người trở lại thì hệ thống được "nạp lại".
4. Công tắc được đổi qua `PUT /api/presence/auto-off`. Giá trị lưu trong RAM của backend, **khởi động lại backend thì về mặc định là Bật**.

### Dữ liệu trong MongoDB (NC-04)

| Collection | Loại | Nội dung mỗi dòng |
|---|---|---|
| `readings` | Time-series (`timeField: ts`, `metaField: meta`) | `{ ts: Date, meta: {sensor:"dht22"}, temperature, humidity }`, **trung bình mỗi 1 phút** |
| `events` | Collection thường (index `ts` giảm dần) | `{ ts: Date, type, device, event, source }` |
| `chats` | Collection thường (index `userId, updatedAt`) | NC-08: `{ userId, title, messages: [{ role, text, ts, actions?, feedback? }], summary, summarizedCount, createdAt, updatedAt }` |
| `user_profiles` | Collection thường (`_id` = userId) | NC-08: `{ preferences, memories: [{ id, text, createdAt }] }` – sở thích người dùng tự nói với chatbot |
| `room_habits` | Một dòng `_id: "room"` | NC-08: thói quen của phòng do `habitAnalyzer.js` tính mỗi 6 giờ |
| `forecasts` | Index `ts` (unique), TTL 7 ngày | NC-11: `{ ts, base:{temperature,humidity}, points:[{h, ts, predicted, low, high}], model, actual30?, error30?, persistError30? }`, worker ghi mỗi phút |
| `anomalies` | Index `ts`, `notified` | NC-11: `{ ts, code, severity, value, expected, message, lastSeen, endedAt, notified }` |

- Web vẫn nhận nhiệt độ/độ ẩm **mỗi 5 giây** qua WebSocket (hiển thị tức thì). Backend gom trung bình **mỗi 1 phút** mới ghi DB để tiết kiệm dung lượng (Atlas M0 chỉ có 512 MB).
- `type` của `events` là mã máy đọc để thống kê: `fan`, `curtain`, `motion`, `anomaly` (NC-11). `device`, `event`, `source` là chữ hiển thị trên web (`source`: `Website`, `Chatbot`, `Radar`, `AI dự báo`).
- Hai collection được **tự tạo** khi backend khởi động (`backend/src/db/mongo.js`), không cần tạo tay trên Atlas.

---

## 3. Trạng thái hiện tại

| Hạng mục | Trạng thái |
|---|---|
| CB-01 (fake-dht22 → MQTT → backend → WebSocket → thẻ nhiệt độ) | Chạy thật |
| Khung website (routing, layout, 6 trang, `ProtectedRoute`) | Xong |
| Trang đăng nhập/đăng ký (hiện một form một lúc, đổi bằng link) | Chạy thật với JWT + bcrypt (`NC-09`) |
| NC-02: nhận `motion`, đẩy WebSocket, thẻ "Chuyển động" trên Dashboard | Chạy thật với `fake-ld2410` (chưa thử ESP32 thật) |
| NC-02: tự tắt thiết bị sau 10 phút không có người + công tắc ở trang Cài đặt | Backend publish `all-off` và công tắc chạy thật; firmware rèm (`CB-03`) đã xử lý `all-off` (chờ ghép quạt/LED của Tùng) |
| NC-04: kết nối MongoDB Atlas, tự tạo `readings` + `events` | Chạy thật |
| NC-04: gom trung bình 1 phút ghi `readings` | Chạy thật |
| NC-04: API `/api/events`, `/api/summary/today` + 3 thẻ lịch sử trên web | Chạy thật (đã bảo vệ bằng JWT `NC-09`) |
| CB-03: điều khiển & hiệu chuẩn rèm (`0–100%`, `jog`, `set_zero`, ghi `logEvent`) | Chạy thật với `fake-curtain.js` + sẵn firmware ESP32-S3 (`28BYJ-48 + ULN2003`) |
| NC-05: biểu đồ lịch sử nhiệt độ/độ ẩm (`1h` / `24h` / `7d` bằng Chart.js) | Chạy thật (đã chừa sẵn hook ghép đường dự báo `NC-11` của Tùng) |
| NC-06: cài đặt ngưỡng dùng chung + cảnh báo Telegram (vượt ngưỡng, chuyển động, mất kết nối ESP32, chống spam 10 phút) | Chạy thật |
| NC-09: đăng ký, đăng nhập, đổi mật khẩu, bảo mật JWT cho REST & WebSocket | Chạy thật |
| Ghi sự kiện chuyển động vào `events` | Chưa làm (còn `TODO` trong `motionHandler.js`, Việt) |
| CB-02: `GET/POST /api/fan`, publish `smarthome/cmd/fan`, ghi `events`, FanCard đồng bộ qua WebSocket | Backend + web + firmware relay (`firmware/src/cb02_fan.cpp`) xong; **chưa thử trên phần cứng thật** (Tùng) |
| NC-08: chatbot Gemini (function calling), lưu hội thoại, cá nhân hoá (sở thích, ghi nhớ, thói quen), 👍/👎 | Xong code, đã thử với Gemini giả; **chưa thử với API key thật** (Tùng) |
| NC-11: worker Python dự báo 5…30 phút + phát hiện bất thường, API `/api/forecast`, `/api/anomalies`, thẻ Dự báo + Bất thường, tool `get_forecast` của chatbot | Xong code, đã thử với dữ liệu phát lại từ CSV. Model train trên 2 ngày dữ liệu (của nhóm khác) **chưa tốt hơn** cách đoán "giữ nguyên" (MAE 0,23 so với 0,21 °C), cần gom dữ liệu phòng của nhóm; đường dự báo trên biểu đồ chờ NC-05 (Tùng) |

---

## 4. Cấu trúc thư mục

```text
smart-home/
├── Quy đinh đồ án.md, SmartHome.md      # Quy định và thuyết minh dự án
├── backend/
│   ├── .env.example
│   ├── package.json, package-lock.json
│   ├── tools/
│   │   ├── fake-dht22.js                # Giả lập ESP32 + DHT22 (CB-01)
│   │   ├── fake-ld2410.js               # Giả lập ESP32 + radar HLK-LD2410C (NC-02)
│   │   ├── fake-curtain.js              # Giả lập ESP32 + Stepper 28BYJ-48 rèm cuộn (CB-03)
│   │   ├── seed-events.js               # Chèn sự kiện giả để thử giao diện (NC-04)
│   │   ├── seed-habits.js               # Chèn/xóa dữ liệu giả để thử học thói quen (NC-08)
│   │   ├── try-chat.js                  # Hỏi chatbot từ terminal (NC-08)
│   │   └── feedback-report.js           # Báo cáo 👍/👎 của chatbot (NC-08)
│   └── src/
│       ├── config.js                    # Đọc .env, khai báo topic MQTT và cấu hình MongoDB
│       ├── server.js                    # Điểm vào: Express + WebSocket + MQTT + MongoDB
│       ├── mqtt/client.js               # Kết nối broker, subscribe, chuyển tin cho server
│       ├── ws/hub.js                    # WebSocket: broadcast + nhớ tin mới nhất
│       ├── db/mongo.js                  # Kết nối MongoDB Atlas, tự tạo collection (dùng chung cả nhóm)
│       └── features/                    # Logic backend theo chức năng
│           ├── CB-01_nhiet-do-do-am/envHandler.js
│           ├── NC-02_hien-dien/
│           │   ├── motionHandler.js        # Nhận motion, hẹn giờ vắng người, công tắc auto-off
│           │   └── presenceRoutes.js       # GET/PUT /api/presence/auto-off
│           ├── NC-04_lich-su-hoat-dong/
│           │   ├── readingsAggregator.js   # Gom trung bình 1 phút -> readings
│           │   ├── eventsRepo.js           # logEvent(), getEvents(), getTodaySummary()
│           │   └── eventsRoutes.js         # GET /api/events, GET /api/summary/today
│           ├── CB-02_quat/
│           │   ├── fanService.js           # setFan(on, source): publish cmd/fan, broadcast, logEvent
│           │   └── fanRoutes.js            # GET/POST /api/fan
│           ├── NC-08_chatbot/
│           │   ├── chatService.js          # Vòng lặp Gemini <-> tool
│           │   ├── chatTools.js            # Khai báo + chạy tool (đọc DB, set_fan, ghi nhớ)
│           │   ├── chatContext.js          # Tình trạng phòng, hồ sơ người dùng, gợi ý cho prompt
│           │   ├── chatRoutes.js, chatsRepo.js, chatSummarizer.js   # /api/chat(s), lưu + tóm tắt hội thoại
│           │   ├── profileRoutes.js, profileRepo.js, habitAnalyzer.js # /api/profile, cá nhân hoá
│           │   └── geminiClient.js, userId.js, timeVN.js
│           ├── NC-11_du-bao/
│           │   ├── forecastRepo.js         # Đọc forecasts/anomalies do worker ghi
│           │   ├── forecastWatcher.js      # Mỗi phút: broadcast forecast, anomaly mới -> logEvent + WebSocket
│           │   └── forecastRoutes.js       # GET /api/forecast(/history), /api/anomalies
│           ├── CB-03_rem/                  # Điều khiển & hiệu chuẩn rèm (Stepper 28BYJ-48)
│           ├── NC-05_bieu-do/              # Truy vấn & gom nhóm readings cho biểu đồ (1h/24h/7d)
│           ├── NC-06_thong-bao/            # Cài đặt dùng chung, Telegram Bot API, theo dõi ESP32 online/offline
│           └── NC-09_tai-khoan/            # Đăng ký, đăng nhập, tài khoản (bcrypt + JWT REST/WS)
├── firmware/smarthome/                  # Sketch Arduino IDE DUY NHẤT cho ESP32-S3 – xem firmware/README.md
│   ├── smarthome.ino, net.*, router.*   # khung chung: Wi-Fi, MQTT (TLS + LWT), chia lệnh, all-off
│   ├── pins.h, topics.h, ca_cert.h, secrets.example.h
│   └── cb01_env.*, nc02_presence.* (Việt), cb02_fan.*, nc01_voice.* (Tùng), cb03_curtain.* (K' Vớn)
├── worker/                              # NC-11 (Tùng): Python, scikit-learn – xem worker/README.md
│   ├── requirements.txt, .env.example
│   ├── config.py, data.py, features.py  # Cấu hình, nạp/làm sạch dữ liệu, đặc trưng (dùng chung train/run)
│   ├── train.py, report.py              # Train + đánh giá, xuất ảnh cho báo cáo
│   ├── run.py, anomaly.py               # Chạy mỗi phút: dự báo + bất thường
│   └── check_features.py                # Kiểm tra không rò rỉ dữ liệu tương lai
├── data/                                # CSV dữ liệu cảm biến của một nhóm khác, chỉ dùng để train thử NC-11
└── frontend/
    ├── index.html, vite.config.js, package.json
    └── src/
        ├── main.jsx                     # Điểm vào React, bọc BrowserRouter
        ├── App.jsx                      # Bảng định tuyến URL → trang
        ├── styles.css
        ├── lib/api.js                   # apiGet(), apiSend() gọi REST API backend
        ├── components/                  # Card, Layout (thanh menu ngang), ProtectedRoute
        ├── hooks/
        │   ├── useSocket.js             # Nhận dữ liệu realtime qua WebSocket
        │   └── useApi.js                # Lấy dữ liệu từ REST API, tự làm mới theo chu kỳ
        ├── pages/                       # Dashboard, History, Chatbot, Settings, Account, AuthPage
        └── features/                    # Component theo chức năng, mỗi người một thư mục
            ├── NC-02_hien-dien/         # PresenceCard (Dashboard), AutoOffToggle (Cài đặt)
            ├── NC-08_chatbot/           # ChatView, ChatSidebar, MemoryPanel, SuggestionChip, chatApi.js, chat.css
            └── NC-11_du-bao/            # ForecastCard, AnomalyCard (Dashboard), useForecast() cho NC-05, forecastApi.js
```

Mỗi trang trong `pages/` chỉ ghép các thẻ từ `features/`, nên code của từng thành viên nằm riêng, không lẫn vào khung chung.

---

## 5. Cài đặt và chạy

Yêu cầu: **Node.js ≥ 22** (thư viện `@google/genai` 3.x của NC-08 yêu cầu; `mongodb` 7.x cần ≥ 20.19), một tài khoản MQTT broker (nhóm dùng HiveMQ Cloud) và một cluster MongoDB Atlas (gói M0 miễn phí).

> Thư viện Node được khai báo trong `package.json` (`package-lock.json` không commit, mỗi máy tự sinh). Chỉ cần `npm install`, **không có** `requirements.txt` cho backend/frontend (file đó chỉ dùng cho worker Python của NC-11).

### Sau khi clone: tạo các file không có trên Git

Một số file **cố ý không commit**, vì chứa mật khẩu hoặc vì mỗi máy tự sinh ra. Clone repo về thì làm lần lượt các bước sau (chỉ cần làm phần mình dùng).

| Không commit | Lý do | Tạo lại ở bước |
|---|---|---|
| `backend/.env` | Mật khẩu broker, chuỗi kết nối MongoDB, JWT secret, API key | 1 |
| `node_modules/`, `package-lock.json`, `dist/` | Mỗi máy tự sinh | 2 |
| `worker/.venv`, `worker/models/*`, `worker/reports/` | Mỗi máy tự sinh | 3 |
| `data/` | CSV mượn của nhóm khác, chưa xin phép chia sẻ | 3 |
| `firmware/smarthome/secrets.h` | Mật khẩu MQTT, mật khẩu mạng cấu hình Wi-Fi | 4 |
| `plan_*.md`, `checklist.md` | Ghi chú cá nhân | không cần |

**1. `backend/.env`**

```bash
cd backend
cp .env.example .env
```

Điền các biến **bắt buộc** (thiếu thì backend báo `[CONFIG] Missing ...` rồi dừng):
- `MQTT_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD`: tài khoản HiveMQ Cloud của nhóm,
- `MONGODB_URI`: chuỗi `mongodb+srv://...` (xem mục "Dựng MongoDB Atlas"),
- `JWT_SECRET`: một chuỗi ngẫu nhiên dài, tạo bằng lệnh
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

`PORT` để `3000`. **Không** điền 8883, vì đó là cổng MQTT.

Các biến **tuỳ chọn** (để trống thì chỉ chức năng đó tắt):
- `GEMINI_API_KEY`: chatbot NC-08,
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`: cảnh báo NC-06.

Ý nghĩa từng biến: xem mục 6.

**2. Thư viện Node** (tự sinh `node_modules` và `package-lock.json`)

```bash
cd backend && npm install
cd ../frontend && npm install
```

**3. Worker Python NC-11** (chỉ khi chạy dự báo)

```bash
cd worker
python3 -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

Worker tự đọc `MONGODB_URI` trong `backend/.env`, nên không cần tạo `worker/.env`. Để có model, chọn một trong hai cách:
- **Có CSV:** xin Tùng các file `sensor_logs_rows*.csv`, chép vào thư mục `data/` ở gốc repo, rồi chạy `python train.py`.
- **Không có CSV:** khi `readings` đã có vài ngày dữ liệu thật thì chạy `python train.py --source mongo`.

Train xong sẽ có `worker/models/forecast.joblib` và `model_meta.json`. Sau đó chạy `python run.py`.

**4. `firmware/smarthome/secrets.h`** (chỉ người nạp ESP32)

```bash
cd firmware/smarthome
cp secrets.example.h secrets.h
```

Điền MQTT và `AP_PASS` theo hướng dẫn trong [`firmware/README.md`](firmware/README.md#tạo-secretsh). Wi-Fi không điền vào file mà cấu hình bằng điện thoại sau khi nạp (ESP32 phát mạng `SmartHome-Setup-XXXX`).

### Dựng MongoDB Atlas (làm một lần, cả nhóm dùng chung)

1. Tạo cluster **M0 (Free)**, region gần Việt Nam (Singapore).
2. **Database Access** → thêm user với quyền *Read and write to any database*. Nên đặt mật khẩu chỉ gồm chữ và số (ký tự đặc biệt như `@`, `#`, `/` phải mã hóa URL, nếu không chuỗi kết nối sẽ lỗi).
3. **Network Access** → *Allow access from anywhere* (`0.0.0.0/0`) khi dev.
4. **Connect → Drivers → Node.js** → copy chuỗi `mongodb+srv://...` vào `MONGODB_URI` trong `.env` (xem mục 6).

### Backend

```bash
cd backend
npm install
```

Tạo file `.env` từ mẫu:

```bash
# macOS / Linux / Git Bash
cp .env.example .env
# Windows cmd
copy .env.example .env
```

Điền thông tin broker và MongoDB thật vào `.env` (xem mục 6), rồi chạy:

```bash
npm run dev     # chạy và tự khởi động lại khi sửa code (node --watch)
# hoặc
npm start       # chạy bình thường
```

Khi chạy đúng sẽ thấy `[DB] đã kết nối MongoDB Atlas` và `[MQTT] đã kết nối broker`. Kiểm tra server: mở `http://localhost:3000/api/health`, kết quả đúng là `{"ok":true}`.

### Giả lập cảm biến (khi chưa có phần cứng)

Mở terminal mới (backend vẫn chạy ở terminal cũ):

```bash
cd backend
npm run sim          # giả lập DHT22 (nhiệt độ, độ ẩm)
npm run sim:motion   # giả lập radar HLK-LD2410C (hiện diện)
npm run sim:curtain  # giả lập rèm cuộn Stepper 28BYJ-48 + LWT (CB-03)
```

Các script dùng chung `.env` với backend nên **bắt buộc đã điền thông tin broker**. Mỗi 5 giây chúng publish một tin lên `smarthome/sensor/env` hoặc `smarthome/sensor/motion`. Chạy `sim` hơn 2 phút thì collection `readings` sẽ có dòng trung bình đầu tiên.

**Thử chức năng tự tắt thiết bị nhanh:** đặt `ABSENT_TIMEOUT_MIN=0.5` trong `.env` (30 giây), chạy `npm run sim:motion`. Khi giả lập chuyển sang "không có người" đủ 30 giây, log backend in `[NC-02] no presence...` và tin `off` được publish lên `smarthome/cmd/all-off` (xem bằng MQTT client của HiveMQ). Tắt công tắc ở trang Cài đặt thì log in `auto-off is disabled, skipping`. Nhớ trả `ABSENT_TIMEOUT_MIN` về 10 sau khi thử.

### Chèn sự kiện giả (thử giao diện lịch sử)

```bash
cd backend
npm run seed
```

Thêm 3 sự kiện mẫu (quạt, chuyển động, rèm) vào collection `events`. Dùng khi Tùng/K' Vớn chưa làm xong phần ghi sự kiện.

### Chatbot (NC-08)

1. Lấy API key tại [Google AI Studio](https://aistudio.google.com/apikey), điền `GEMINI_API_KEY` vào `backend/.env`. Chưa có key thì backend vẫn chạy, chatbot báo "chưa được cấu hình".
2. Thử nhanh không cần web (backend đang chạy):

   ```bash
   # cần một tài khoản đã đăng ký (NC-09)
   CHAT_EMAIL=ban@vd.com CHAT_PASSWORD=matkhau npm run try:chat                      # gửi bộ câu hỏi mẫu
   CHAT_EMAIL=ban@vd.com CHAT_PASSWORD=matkhau npm run try:chat -- "Phòng mấy độ?"   # gửi một câu
   ```

3. Thử học thói quen: `npm run seed:habits` chèn 15 lần bật quạt giả (21–22h, khoảng 29 °C) rồi tính lại; `npm run seed:habits -- --clean` xóa dữ liệu giả.
4. Xem đánh giá 👍/👎: `npm run report:feedback`.

### Worker dự báo (NC-11)

Cần Python ≥ 3.10. Worker đọc `MONGODB_URI`/`MONGODB_DB` trong `backend/.env` (hoặc `worker/.env` nếu có).

```bash
cd worker
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python train.py            # train từ data/*.csv (thêm --source both để dùng cả readings trong MongoDB)
python run.py              # chạy song song với backend, mỗi phút dự báo + kiểm tra bất thường
```

Chi tiết (đánh giá model, các loại bất thường, cách thử): [`worker/README.md`](worker/README.md).

### Firmware ESP32-S3

Mở `firmware/smarthome/smarthome.ino` bằng **Arduino IDE 2**, board **ESP32S3 Dev Module**. Chép `secrets.example.h` thành `secrets.h` rồi điền MQTT; Wi-Fi cấu hình bằng điện thoại sau khi nạp. Cài board, thư viện và chỉnh Tools: xem [`firmware/README.md`](firmware/README.md).

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Mở `http://localhost:5173`. Đăng ký tài khoản mới và đăng nhập để nhận JWT vào Dashboard. Thẻ **Nhiệt độ, độ ẩm**, **Chuyển động** và **Rèm** cập nhật trực tiếp qua WebSocket. Thẻ **Hoạt động gần đây**, **Nhật ký hoạt động**, **Tổng quan hôm nay** và **Biểu đồ lịch sử** lấy dữ liệu từ MongoDB. Trang **Cài đặt** quản lý ngưỡng cảnh báo Telegram và **Chế độ Vắng nhà**.

> Font chữ **Noto Serif** được tải từ Google Fonts (khai báo trong `frontend/index.html`) vì Georgia không hiển thị đủ dấu tiếng Việt. Khi mất mạng, trình duyệt dùng Times New Roman.

---

## 6. Biến môi trường

`backend/.env` (mẫu: `backend/.env.example`):

```env
PORT=3000
MQTT_URL=mqtts://xxxxxxxx.s1.eu.hivemq.cloud:8883
MQTT_USERNAME=ten_user
MQTT_PASSWORD=mat_khau
MONGODB_URI=mongodb+srv://user:pass@cluster0.xxxxx.mongodb.net/
MONGODB_DB=smarthome
ABSENT_TIMEOUT_MIN=10
JWT_SECRET=thay_bang_chuoi_bi_mat_ngau_nhien_dai
JWT_EXPIRES_IN=7d
DEVICE_CLAIM_CODE=
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=
SMTP_PASS=
SMTP_FROM=
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
ALERT_COOLDOWN_MS=600000
DEVICE_OFFLINE_TIMEOUT_MS=60000
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.8-flash
```

`DEVICE_CLAIM_CODE` (NC-09): mã thiết bị tùy chọn để kích hoạt tài khoản `Chủ nhà` đầu tiên (ví dụ mã PIN hoặc hậu tố MAC của ESP32). Để trống thì tài khoản đầu tiên đăng ký không cần mã; từ tài khoản thứ 2 trở đi bắt buộc dùng mã mời do `Chủ nhà` tạo.

`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (NC-09): cấu hình Gmail SMTP (dùng App Password 16 ký tự) để gửi mã OTP 6 số xác thực email khi đăng ký. Nếu để trống `SMTP_USER`/`SMTP_PASS`, backend sẽ in trực tiếp mã OTP ra terminal để test.

`GEMINI_API_KEY`, `GEMINI_MODEL` (NC-08): key và tên model Gemini. Không bắt buộc: thiếu key thì chỉ chatbot ngừng hoạt động (API trả 503).

`ABSENT_TIMEOUT_MIN` (NC-02): số phút không có người trước khi tự tắt thiết bị, mặc định 10, cho phép số thập phân để thử (ví dụ `0.5` = 30 giây).

Frontend tùy chọn, tạo `frontend/.env` nếu backend không chạy ở `localhost:3000`:

```env
VITE_WS_URL=ws://localhost:3000/ws
VITE_API_URL=http://localhost:3000
```

Lưu ý: `.env` đã nằm trong `.gitignore`, **không commit** mật khẩu broker hay chuỗi kết nối MongoDB. Các biến sẽ bổ sung khi các thành viên làm xong (JWT, Telegram, Gemini) và phải cập nhật vào cả `.env.example`.

---

## 7. API REST

Backend chạy ở `http://localhost:3000`. Mọi route riêng tư bên dưới (trừ `/api/health`, `/api/auth/setup-status`, `/api/auth/request-otp`, `/api/auth/register`, `/api/auth/login`) đều yêu cầu header `Authorization: Bearer <token>`; WebSocket `/ws?token=<token>` kiểm tra JWT khi kết nối.

| Method | Đường dẫn | Mô tả | Chức năng |
|---|---|---|---|
| GET | `/api/health` | Kiểm tra server sống, trả `{"ok":true}` (công khai) | NC-10 |
| GET | `/api/auth/setup-status` | Kiểm tra trạng thái thiết lập (`{hasOwner, requireClaimCode, requireEmailOtp}`, công khai) | NC-09 |
| POST | `/api/auth/request-otp` | Gửi mã OTP 6 số về email đăng ký `{email, claimCode?, inviteCode?}` (hạn 5 phút, chờ 60s mới gửi lại) | NC-09 |
| POST | `/api/auth/register` | Tạo tài khoản `{name, email, password, otp, claimCode?, inviteCode?}` (tài khoản đầu tiên thành `Chủ nhà`, tài khoản sau cần `inviteCode` và thành `Thành viên`) | NC-09 |
| POST | `/api/auth/login` | Đăng nhập `{email, password}`, trả `{token, user}` | NC-09 |
| POST | `/api/invites` | Tạo mã mời 1 lần `{ttlMinutes?}` (chỉ `Chủ nhà`, trả `{code, expiresAt, ttlMinutes}`) | NC-09 |
| GET | `/api/me` | Xem hồ sơ người dùng hiện tại | NC-09 |
| PUT | `/api/me` | Cập nhật `name`, `email` | NC-09 |
| PUT | `/api/me/password` | Đổi mật khẩu `{currentPassword, newPassword}` | NC-09 |
| GET | `/api/curtain` | Đọc trạng thái rèm hiện tại (`known, percent, moving, needsCalibration, online`) | CB-03 |
| POST | `/api/curtain` | Đặt độ mở rèm `{percent: 0..100}` (số nguyên) | CB-03 |
| POST | `/api/curtain/calibrate` | Hiệu chuẩn rèm `{action: "jog", steps}` hoặc `{action: "set_zero"}` | CB-03 |
| GET | `/api/readings?range=1h\|24h\|7d` | Dữ liệu lịch sử nhiệt độ/độ ẩm đã gom nhóm + mảng `forecast` | NC-05 |
| GET | `/api/settings` | Đọc cấu hình cảnh báo dùng chung (`tempThreshold, humidityThreshold, motionAlert, telegramChatId`) | NC-06 |
| PUT | `/api/settings` | Cập nhật cấu hình cảnh báo dùng chung | NC-06 |
| GET | `/api/events?page=&limit=` | Nhật ký sự kiện, mới nhất trước, có phân trang (`limit` tối đa 50). Trả `{items, total, page, pages}` | NC-04 |
| GET | `/api/summary/today` | Trung bình nhiệt/ẩm, số lượt điều khiển (quạt + rèm), số lần chuyển động **từ 0h hôm nay**. Giá trị trung bình là `null` nếu hôm nay chưa có dữ liệu | NC-04 |
| GET | `/api/presence/auto-off` | Đọc công tắc Chế độ Vắng nhà. Trả `{"enabled":true}` | NC-02 |
| PUT | `/api/presence/auto-off` | Bật/tắt chức năng tự tắt thiết bị. Body `{"enabled":true\|false}` (bắt buộc kiểu boolean, sai trả 400) | NC-02 |
| GET | `/api/fan` | Trạng thái quạt `{"on":false}` | CB-02 |
| POST | `/api/fan` | Bật/tắt quạt. Body `{"on":true\|false}`; broker chưa kết nối trả 503 | CB-02 |
| POST | `/api/chat` | Hỏi chatbot. Body `{"message", "conversationId"?}` → `{conversationId, title, reply, actions, messageIndex}`. Lỗi: 400, 404, 429 (quá 10 tin/phút), 502 (Gemini lỗi), 503 (chưa có key) | NC-08 |
| GET | `/api/chats?page=` | Danh sách cuộc trò chuyện (chỉ `_id, title, updatedAt`) | NC-08 |
| GET / PATCH / DELETE | `/api/chats/:id` | Xem toàn bộ tin / đổi tên `{"title"}` / xóa | NC-08 |
| POST | `/api/chats/:id/feedback` | Chấm câu trả lời `{"messageIndex", "value": 1\|-1\|0}` | NC-08 |
| GET | `/api/chats/stats/feedback` | Thống kê 👍/👎 | NC-08 |
| GET | `/api/profile` | Hồ sơ cá nhân hoá `{preferences, memories, habits, labels}` | NC-08 |
| PUT | `/api/profile/preferences` | Sửa một sở thích `{"key", "value"}` (`value: null` = xóa) | NC-08 |
| DELETE | `/api/profile/memories/:id`, `/api/profile/memories` | Xóa một / tất cả ghi nhớ | NC-08 |
| GET | `/api/profile/suggestion` | Gợi ý theo thói quen `{suggestion: {text, command} \| null}` (không gọi Gemini) | NC-08 |
| GET | `/api/forecast` | Dự báo mới nhất `{ts, base, points:[{h, ts, predicted, low, high}], model, live24h, stale}`; chưa có thì `points: []`, `stale: true` | NC-11 |
| GET | `/api/forecast/history?range=1h\|24h\|7d` | Dự báo 30' đã đưa ra so với thực tế `[{ts, predicted30, actual30}]` (24h gom 5 phút, 7d gom 30 phút); sai `range` trả 400 | NC-11 |
| GET | `/api/anomalies?limit=` | Bất thường mới nhất (`limit` 1–50, mặc định 20) | NC-11 |


---

## 8. Công cụ giả lập

### `backend/tools/fake-dht22.js` (CB-01)

- Nhiệt độ bắt đầu 28°C, độ ẩm 65%, dao động ngẫu nhiên nhẹ và bị giới hạn: nhiệt độ **20–38°C**, độ ẩm **30–90%**.
- Gửi mỗi **5 giây**, đúng chu kỳ DHT22 trong thiết kế.
- Khi có ESP32 thật thì không cần chạy file này.

### `backend/tools/fake-ld2410.js` (NC-02)

- Chạy bằng `npm run sim:motion`. Giả lập ESP32 + radar HLK-LD2410C.
- Gửi mỗi **5 giây** tin `{"present": true|false, "distance": ...}` lên `smarthome/sensor/motion`. Có người thì `distance` ngẫu nhiên 50–300 cm, không có người thì `0`.
- Trạng thái tự đảo ngẫu nhiên sau **20–60 giây** (muốn thử tự tắt thiết bị với mốc 10 phút thì giả lập chưa đủ lâu, hãy đặt `ABSENT_TIMEOUT_MIN` nhỏ như hướng dẫn ở mục 5).
- Khi có ESP32 thật thì không cần chạy file này.

### `backend/tools/seed-events.js` (NC-04)

- Chèn 3 sự kiện mẫu vào `events` rồi thoát. Chạy bằng `npm run seed`.

### `backend/tools/fake-curtain.js` (CB-03)

- Chạy bằng `npm run sim:curtain`. Giả lập 2 chiều ESP32-S3 + Stepper `28BYJ-48 + ULN2003` kèm LWT (`smarthome/status/device`).
- Subscribe `smarthome/cmd/curtain` và `smarthome/cmd/all-off`; mô phỏng thời gian chạy motor, chống trùng `cmdId`, từ chối `jog`/`set_zero` khi đang quay và publish trạng thái retained lên `smarthome/status/curtain`.

---

## 9. Danh sách chức năng (theo thuyết minh)

**Căn bản**

| Mã | Mô tả |
|---|---|
| CB-01 | DHT22 → ESP32-S3 → MQTT → Backend → WebSocket → Dashboard hiển thị thời gian thực |
| CB-02 | Nút Bật/Tắt quạt trên web → Backend publish `cmd/fan` → ESP32-S3 điều khiển relay → quạt mini 5V |
| CB-03 | Thanh trượt độ mở rèm 0–100% + cụm hiệu chuẩn (`jog`, `set_zero`) → Backend publish `cmd/curtain` → ESP32-S3 điều khiển Stepper `28BYJ-48 + ULN2003` (AccelStepper non-blocking, lưu NVS chống trôi mốc) |

**Nâng cao**

| Mã | Yêu cầu đề | Mô tả |
|---|---|---|
| NC-01 | Luồng Input → Output | Nhận dạng "bật đèn", "tắt đèn", "đổi màu" bằng mô hình CNN int8 trên chip, điều khiển vòng LED WS2812, không cần mạng |
| NC-02 | Input → Web | Radar 24GHz báo hiện diện; 10 phút không có chuyển động thì tự tắt tất cả thiết bị (publish `cmd/all-off`), có công tắc **Chế độ Vắng nhà** ở trang Cài đặt để bật/tắt |
| NC-04 | Lưu dữ liệu lên Cloud | Backend gom trung bình mỗi 1 phút ghi `readings` (time-series), sự kiện ghi vào `events` (MongoDB Atlas) |
| NC-05 | Hiển thị dạng Chart | Biểu đồ nhiệt độ/độ ẩm theo 1 giờ / 24 giờ / 7 ngày (Chart.js) kèm đường dự báo NC-11 |
| NC-06 | Thông báo nhanh | Cảnh báo qua Telegram khi vượt ngưỡng, có chuyển động hoặc mất kết nối ESP32; mỗi loại chờ 10 phút mới gửi lại |
| NC-08 | Chatbot | Hỏi đáp tình trạng phòng bằng tiếng Việt tự nhiên (Gemini API, dữ liệu lấy từ MongoDB) |
| NC-09 | Bảo mật | Đăng ký/đăng nhập, mật khẩu băm bcrypt lưu MongoDB, cấp JWT |
| NC-10 | Tự xây website | Express + React, không dùng Node-RED |
| NC-11 | AI/DS tự xây | Mô hình hồi quy (scikit-learn) dự báo nhiệt độ 30 phút tới, đánh dấu bất thường, chạy trong worker Python |

---

## 10. Quy ước làm việc

- Mỗi người chỉ sửa trong thư mục `features/` của mình. Muốn sửa khung chung (`App.jsx`, `components/`, `lib/`, `hooks/`, `server.js`, `ws/`, `mqtt/`) thì báo Việt.
- Thêm xử lý MQTT mới: viết handler trong `backend/src/features/<mã>/` rồi thêm một dòng định tuyến trong `server.js` (có sẵn `TODO` đánh dấu chỗ).
- Thêm topic mới: khai báo trong `config.js` và cập nhật bảng topic ở mục 2.
- Khi ESP32 nhận lệnh `smarthome/cmd/all-off`, firmware của mỗi người phải tắt phần thiết bị của mình (quạt, vòng LED, rèm).
- **Muốn ghi sự kiện vào lịch sử, gọi `logEvent()` trong `features/NC-04_lich-su-hoat-dong/eventsRepo.js`, không tự `insert` vào `events`.** Ví dụ:
  ```js
  import { logEvent } from "../NC-04_lich-su-hoat-dong/eventsRepo.js";
  await logEvent({ type: "fan", device: "Quạt", event: "Bật quạt", source: "Website" });
  ```
  `type` đã dùng: `fan`, `curtain`, `motion`. `source`: `Website`, `Chatbot`, `Radar`.
- Lấy DB trong code backend bằng `getDb()` từ `backend/src/db/mongo.js`, không tự tạo `MongoClient` mới.
- Commit message viết tiếng Anh, ví dụ `feat(CB-01): ...`, `fix(NC-10): ...`, `docs: ...`.
- Không commit `.env`, `secrets.h`, `node_modules`, `package-lock.json`, `data/`, model của worker (đã có trong `.gitignore`). **Có** commit `package.json`, `requirements.txt`, `.env.example`, `secrets.example.h`. Cách tạo lại: mục 5, "Sau khi clone".