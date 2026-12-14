# SmartHome – Hệ thống phòng ngủ thông minh

Đồ án cuối kỳ môn **Vật lý cho Công nghệ thông tin** (HK1/2026-2027) – Nhóm 9, Trường ĐH Khoa học Tự nhiên, ĐHQG-HCM.

SmartHome cho phép theo dõi nhiệt độ, độ ẩm, hiện diện trong phòng; điều khiển quạt, rèm từ website; xem lịch sử, biểu đồ, dự báo nhiệt độ, hỏi chatbot và nhận cảnh báo qua Telegram. Khi không có người trong phòng 10 phút, hệ thống tự tắt tất cả thiết bị (có thể bật/tắt chức năng này ở trang Cài đặt). Điều khiển đèn LED bằng giọng nói **offline** ngay trên ESP32-S3 (Edge AI) đang được phát triển, xem [mục 3](#3-trạng-thái-hiện-tại).

---

## 1. Phân công (để tìm code nhanh khi vấn đáp)

| Mã | Chức năng | Người phụ trách | Thư mục / file |
|---|---|---|---|
| CB-01 | Nhiệt độ, độ ẩm (DHT22) | Việt | `features/CB-01_nhiet-do-do-am`, `firmware/smarthome/cb01_env.*` |
| NC-02 | Hiện diện (radar HLK-LD2410C) + tự tắt thiết bị khi vắng người | Việt | `features/NC-02_hien-dien`, `firmware/smarthome/nc02_presence.*` |
| NC-04 | Lưu và hiển thị lịch sử hoạt động | Việt | `features/NC-04_lich-su-hoat-dong`, `backend/src/db/` |
| NC-10 | Website tự xây (khung chung) | Việt | `App.jsx`, `main.jsx`, `components/`, `pages/`, `lib/`, `hooks/`, `styles.css`, `backend/src/server.js`, `config.js`, `ws/`, `mqtt/` |
| CB-02 | Bật/tắt quạt (relay) | Tùng | `features/CB-02_quat`, `firmware/smarthome/cb02_fan.*` |
| NC-01 | Giọng nói trên chip (INMP441 + WS2812) | Tùng | `firmware/smarthome/nc01_voice.*`, `firmware/tools/` (không có trang web) |
| NC-08 | Chatbot (Gemini API) | Tùng | `features/NC-08_chatbot` |
| NC-11 | Dự báo nhiệt độ, phát hiện bất thường | Tùng | `features/NC-11_du-bao`, `worker/` |
| CB-03 | Độ mở rèm (Stepper 28BYJ-48 + ULN2003) | K' Vớn | `features/CB-03_rem`, `firmware/smarthome/cb03_curtain.*` |
| NC-05 | Biểu đồ lịch sử (Chart.js) | K' Vớn | `features/NC-05_bieu-do` |
| NC-06 | Cài đặt ngưỡng + thông báo Telegram | K' Vớn | `features/NC-06_thong-bao` |
| NC-09 | Đăng ký, đăng nhập, tài khoản (JWT) | K' Vớn | `features/NC-09_tai-khoan` |

Quy ước mã: **CB** = chức năng căn bản, **NC-xx** = chức năng nâng cao ứng với **yêu cầu số xx** trong quy định đồ án. Thư mục `features/` có ở cả `backend/src/` và `frontend/src/`, chia theo mã này nên mỗi người chỉ cần mở đúng thư mục của mình. Bảng phía frontend: [`frontend/src/features/README.md`](frontend/src/features/README.md).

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
- **Dịch vụ ngoài:** Telegram Bot API (NC-06), Google Gemini API (NC-08), SMTP Gmail gửi mã OTP (NC-09).

### Topic MQTT ("hợp đồng" giữa ESP32 và backend)

Định nghĩa trong `backend/src/config.js`, chép sang `firmware/smarthome/topics.h`. Đổi tên topic phải sửa cả hai nơi và báo cả nhóm.

| Topic | Hướng | Chức năng |
|---|---|---|
| `smarthome/sensor/env` | ESP32 → Backend | CB-01: nhiệt độ, độ ẩm |
| `smarthome/sensor/motion` | ESP32 → Backend | NC-02: hiện diện |
| `smarthome/cmd/fan` | Backend → ESP32 | CB-02: `on` / `off` |
| `smarthome/cmd/curtain` | Backend → ESP32 | CB-03: chỉnh độ mở (`percent`), hiệu chuẩn (`jog`, `set_zero`) |
| `smarthome/status/curtain` | ESP32 → Backend | CB-03: trạng thái rèm (`retain = true`: `{percent, steps, maxSteps, moving, needsCalibration, cmdId}`) |
| `smarthome/status/device` | ESP32 / Broker → Backend | CB-03, NC-06: LWT trạng thái kết nối ESP32 (`retain = true`: `"online"` / `"offline"`) |
| `smarthome/cmd/all-off` | Backend → ESP32 | NC-02: tắt **tất cả** thiết bị khi vắng người. Payload `off`. Firmware tắt relay quạt, tắt vòng LED, đóng rèm về `0%` |

Định dạng tin nhắn nhiệt độ/độ ẩm:

```json
{"temperature": 28.5, "humidity": 65.2}
```

Định dạng tin nhắn hiện diện (`distance` tính bằng cm, không bắt buộc):

```json
{"present": true, "distance": 120}
```

Backend kiểm tra dữ liệu hợp lệ rồi tự gắn `ts` (thời gian backend, không phụ thuộc đồng hồ ESP). Nếu một handler gặp lỗi, `mqtt/client.js` chỉ in log, không làm sập backend.

### Tin WebSocket (Backend → Frontend)

Đường dẫn `/ws?token=<JWT>`. Token sai hoặc hết hạn thì bị đóng với mã `4001`.

| `type` | Nội dung | Chức năng |
|---|---|---|
| `env` | `{temperature, humidity, ts}` | CB-01 |
| `motion` | `{present, distance, lastSeen, ts}` | NC-02 |
| `device` | `{online, ts}` | NC-06, dùng để cảnh báo số liệu cũ |
| `fan` | `{on, ts}` | CB-02 |
| `curtain` | `{known, percent, steps, maxSteps, moving, needsCalibration, online, pending, timedOut, lastCmdId, ts}` | CB-03 |
| `forecast` | giống kết quả `GET /api/forecast` | NC-11 |
| `anomaly` | `{id, code, severity, message, ts}` | NC-11 |

- `ws/hub.js` nhớ tin mới nhất theo từng `type`, nên người vừa mở web thấy giá trị ngay.
- Phía web, mọi thẻ dùng **chung một kết nối** (`hooks/useSocket.js`), mỗi thẻ chỉ nhận loại tin mình đăng ký.
- Thẻ Nhiệt độ và Chuyển động hiện cảnh báo khi ESP32 mất kết nối hoặc số liệu cũ hơn 60 giây (`hooks/useStale.js`).

### Tự tắt thiết bị khi vắng người (NC-02)

1. Mỗi tin `motion` có `present: true` sẽ cập nhật `lastSeen` (trong `motionHandler.js`). Nếu từ lúc khởi động backend chưa thấy ai, thời gian vắng được tính từ tin "không có người" đầu tiên.
2. Một timer chạy mỗi 5 giây (`startAbsenceWatcher`): quá `ABSENT_TIMEOUT_MIN` phút (mặc định 10) thì đẩy "Không có người" xuống web.
3. Nếu công tắc **Chế độ Vắng nhà** (trang Cài đặt) đang bật, backend ghi sự kiện `absent` vào lịch sử và publish `off` lên `smarthome/cmd/all-off`. Mỗi lần vắng chỉ tắt **một lần**; có người trở lại thì hệ thống được "nạp lại".
4. Nếu công tắc đang tắt, rồi được bật lại khi phòng vẫn trống quá thời gian trên, thiết bị được tắt trong vòng 5 giây.
5. Công tắc đổi qua `PUT /api/presence/auto-off`. Giá trị lưu trong RAM, **khởi động lại backend thì về mặc định là Bật**.

### Dữ liệu trong MongoDB

| Collection | Loại | Nội dung mỗi dòng |
|---|---|---|
| `readings` | Time-series (`timeField: ts`, `metaField: meta`) | NC-04: `{ ts, meta: {sensor:"dht22"}, temperature, humidity }`, **trung bình mỗi 1 phút** |
| `events` | Collection thường (index `ts` giảm dần) | NC-04: `{ ts, type, device, event, source }` |
| `settings` | Một dòng `_id: "global"` | NC-06: `{ tempThreshold, humidityThreshold, motionAlert, telegramChatId }` |
| `users` | Index `email` (unique) | NC-09: `{ name, email, passwordHash, role, createdAt }` |
| `invites`, `email_otps` | Tự xoá khi hết hạn (TTL) | NC-09: mã mời dùng một lần, mã OTP (lưu dạng băm) |
| `chats` | Index `userId, updatedAt` | NC-08: `{ userId, title, messages, summary, summarizedCount, createdAt, updatedAt }` |
| `user_profiles` | `_id` = userId | NC-08: `{ preferences, memories: [{ id, text, source, createdAt }] }` |
| `room_habits` | Một dòng `_id: "room"` | NC-08: thói quen của phòng, `habitAnalyzer.js` tính mỗi 6 giờ |
| `forecasts` | Index `ts` (unique), TTL 7 ngày | NC-11: `{ ts, base, points, model, actual30?, error30?, persistError30? }` |
| `anomalies` | Index `ts`, `notified` | NC-11: `{ ts, code, severity, value, expected, message, lastSeen, endedAt, notified }` |

- Web nhận nhiệt độ/độ ẩm **mỗi 5 giây** qua WebSocket. Backend gom trung bình **mỗi 1 phút** mới ghi DB để tiết kiệm dung lượng (Atlas M0 chỉ có 512 MB).
- `type` của `events` là mã máy đọc để thống kê: `fan`, `curtain`, `motion`, `absent`, `anomaly`. `device`, `event`, `source` là chữ hiển thị trên web (`source`: `Website`, `Chatbot`, `Radar`, `AI dự báo`, `Hệ thống`).
- "Tổng quan hôm nay" tính từ **0h theo giờ Việt Nam**, không phụ thuộc múi giờ của máy chạy backend.
- `readings` và `events` được **tự tạo** khi backend khởi động (`backend/src/db/mongo.js`), không cần tạo tay trên Atlas.

---

## 3. Trạng thái hiện tại

| Hạng mục | Trạng thái |
|---|---|
| Khung website (routing, layout, 6 trang, `ProtectedRoute`) | Xong |
| CB-01: nhiệt độ, độ ẩm | Chạy thật với `fake-dht22`; đã có firmware DHT22 |
| CB-02: quạt (`GET/POST /api/fan`, ghi `events`, đồng bộ qua WebSocket) | Backend + web + firmware relay xong; **chưa thử trên phần cứng thật** |
| CB-03: điều khiển và hiệu chuẩn rèm (`0–100%`, `jog`, `set_zero`) | Chạy thật với `fake-curtain.js`; đã có firmware `28BYJ-48 + ULN2003` |
| NC-01: giọng nói điều khiển LED | **Chưa xong.** Đã có vòng LED, tắt theo `all-off`, công cụ thử mic/TFLite và thu âm. Chưa có model, chưa nhận được lệnh |
| NC-02: hiện diện + tự tắt thiết bị | Chạy thật với `fake-ld2410`; đã có firmware radar, **chưa thử ESP32 thật** |
| NC-04: lưu `readings`, `events`, API và 3 thẻ lịch sử | Chạy thật |
| NC-05: biểu đồ `1h` / `24h` / `7d`, đường dự báo nét đứt ở tab `1h`, `24h` | Chạy thật |
| NC-06: ngưỡng dùng chung + cảnh báo Telegram (vượt ngưỡng, dự báo, chuyển động, bất thường nghiêm trọng, mất kết nối) | Chạy thật |
| NC-08: chatbot Gemini, lưu hội thoại, cá nhân hoá, 👍/👎 | Xong code, đã thử với Gemini giả; **chưa thử với API key thật** |
| NC-09: đăng ký (OTP email, mã mời), đăng nhập, đổi mật khẩu, JWT | Chạy thật |
| NC-10: website tự xây | Xong |
| NC-11: dự báo 5…30 phút + phát hiện bất thường | Xong code, thử với dữ liệu phát lại từ CSV. Model train trên 2 ngày dữ liệu của nhóm khác **chưa tốt hơn** cách đoán "giữ nguyên" (MAE 0,23 so với 0,21 °C), cần gom dữ liệu phòng của nhóm |

---

## 4. Cấu trúc thư mục

```text
smart-home/
├── README.md, AGENTS.md, CLAUDE.md, .gitignore
├── kich_ban_thu_am_NC-01.md             # Kịch bản thu âm giọng nói (NC-01)
├── backend/
│   ├── .env.example, package.json
│   ├── tools/                           # Giả lập, seed, thử chatbot (mục 8)
│   └── src/
│       ├── config.js                    # Đọc .env, khai báo topic MQTT
│       ├── server.js                    # Điểm vào: Express + WebSocket + MQTT + MongoDB
│       ├── mqtt/client.js               # Kết nối broker, subscribe, chuyển tin cho server
│       ├── ws/hub.js                    # WebSocket: broadcast + nhớ tin mới nhất
│       ├── db/mongo.js                  # Kết nối MongoDB Atlas (dùng chung cả nhóm)
│       └── features/
│           ├── CB-01_nhiet-do-do-am/    # envHandler.js
│           ├── CB-02_quat/              # fanService.js, fanRoutes.js
│           ├── CB-03_rem/               # curtainService.js, curtainRoutes.js, index.js, cb03.test.js
│           ├── NC-02_hien-dien/         # motionHandler.js, presenceRoutes.js
│           ├── NC-04_lich-su-hoat-dong/ # readingsAggregator.js, eventsRepo.js, eventsRoutes.js
│           ├── NC-05_bieu-do/           # readingsRepo.js, readingsRoutes.js, index.js, nc05.test.js
│           ├── NC-06_thong-bao/         # settings*, alertService.js, telegramService.js, deviceHealth.js
│           ├── NC-08_chatbot/           # chat*, profile*, habitAnalyzer.js, geminiClient.js
│           ├── NC-09_tai-khoan/         # auth*, usersRepo.js, invitesRepo.js, otpRepo.js, mailer.js
│           └── NC-11_du-bao/            # forecastRepo.js, forecastWatcher.js, forecastRoutes.js
├── frontend/
│   ├── index.html, vite.config.js, package.json
│   └── src/
│       ├── main.jsx, App.jsx, styles.css
│       ├── lib/api.js                   # apiGet(), apiSend() gọi REST API
│       ├── components/                  # Card, Layout (thanh menu), ProtectedRoute
│       ├── hooks/                       # useSocket.js, useStale.js, useApi.js
│       ├── pages/                       # Dashboard, History, Chatbot, Settings, Account, AuthPage
│       └── features/                    # Component theo chức năng
│           ├── CB-01_nhiet-do-do-am/    # TempHumidityCard
│           ├── CB-02_quat/              # FanCard
│           ├── CB-03_rem/               # CurtainCard
│           ├── NC-02_hien-dien/         # PresenceCard, AutoOffToggle
│           ├── NC-04_lich-su-hoat-dong/ # RecentActivityCard, TodaySummary, ActivityLogTable
│           ├── NC-05_bieu-do/           # HistoryChartCard
│           ├── NC-06_thong-bao/         # NotifyCard, NotifySettingsForm
│           ├── NC-08_chatbot/           # ChatView, ChatSidebar, MemoryPanel, SuggestionChip
│           ├── NC-09_tai-khoan/         # AuthForms, AccountForm
│           └── NC-11_du-bao/            # ForecastCard, AnomalyCard, useForecast
├── firmware/
│   ├── README.md
│   ├── smarthome/                       # Sketch Arduino DUY NHẤT nạp lên ESP32-S3
│   │   ├── smarthome.ino, net.*, router.*          # khung chung: Wi-Fi, MQTT, chia lệnh, all-off
│   │   ├── pins.h, topics.h, ca_cert.h, secrets.example.h
│   │   └── cb01_env.*, nc02_presence.* (Việt), cb02_fan.*, nc01_voice.* (Tùng), cb03_curtain.* (K' Vớn)
│   └── tools/                           # NC-01: mic_test, recorder, tflm_test, nc01_train
├── worker/                              # NC-11: Python, scikit-learn – xem worker/README.md
└── data/                                # CSV của nhóm khác, không commit
```

Mỗi trang trong `pages/` chỉ ghép các thẻ từ `features/`, nên code của từng thành viên nằm riêng, không lẫn vào khung chung.

---

## 5. Cài đặt và chạy

Yêu cầu: **Node.js ≥ 22** (thư viện `@google/genai` 3.x yêu cầu), một MQTT broker (nhóm dùng HiveMQ Cloud) và một cluster MongoDB Atlas (gói M0 miễn phí).

> Thư viện Node khai báo trong `package.json` (`package-lock.json` không commit). Chỉ cần `npm install`. File `requirements.txt` chỉ dùng cho phần Python.

### Sau khi clone: tạo các file không có trên Git

| Không commit | Lý do | Tạo lại ở bước |
|---|---|---|
| `backend/.env` | Mật khẩu broker, chuỗi kết nối MongoDB, JWT secret, API key | 1 |
| `node_modules/`, `package-lock.json`, `dist/` | Mỗi máy tự sinh | 2 |
| `worker/.venv`, `worker/models/*.joblib`, `model_meta.json`, `worker/reports/` | Mỗi máy tự sinh | 3 |
| `data/` | CSV mượn của nhóm khác, chưa xin phép chia sẻ | 3 |
| `firmware/smarthome/secrets.h` | Mật khẩu MQTT, mật khẩu mạng cấu hình Wi-Fi | 4 |
| `voice_data/` | Giọng nói thật của các thành viên | thu lại theo kịch bản |
| `.vscode/`, `plan_*.md`, `checklist.md` | Cấu hình và ghi chú cá nhân | không cần |

**1. `backend/.env`**

```bash
cd backend
cp .env.example .env        # Windows cmd: copy .env.example .env
```

Điền các biến **bắt buộc** (thiếu thì backend báo `[CONFIG] Missing ...` rồi dừng):

- `MQTT_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD`: tài khoản HiveMQ Cloud của nhóm (`MQTT_USERNAME`, `MQTT_PASSWORD` cần để broker cho đăng nhập),
- `MONGODB_URI`: chuỗi `mongodb+srv://...` (xem "Dựng MongoDB Atlas"),
- `JWT_SECRET`: chuỗi ngẫu nhiên dài, tạo bằng lệnh
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

`PORT` để `3000`. **Không** điền 8883, vì đó là cổng MQTT. Các biến tuỳ chọn xem [mục 6](#6-biến-môi-trường).

**2. Thư viện Node**

```bash
cd backend && npm install
cd ../frontend && npm install
```

**3. Worker Python NC-11** (chỉ khi chạy dự báo, cần Python ≥ 3.10)

```bash
cd worker
python3 -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

Worker tự đọc `MONGODB_URI` trong `backend/.env`. Để có model, chọn một trong hai cách:

- **Có CSV:** xin Tùng các file `sensor_logs_rows*.csv`, chép vào `data/`, chạy `python train.py`.
- **Không có CSV:** khi `readings` đã có vài ngày dữ liệu thật thì chạy `python train.py --source mongo`.

Sau đó chạy `python run.py` song song với backend. Chi tiết: [`worker/README.md`](worker/README.md).

**4. `firmware/smarthome/secrets.h`** (chỉ người nạp ESP32)

```bash
cd firmware/smarthome
cp secrets.example.h secrets.h
```

Điền MQTT và `AP_PASS` theo [`firmware/README.md`](firmware/README.md). Wi-Fi không điền vào file mà cấu hình bằng điện thoại sau khi nạp (ESP32 phát mạng `SmartHome-Setup-XXXX`).

### Dựng MongoDB Atlas (làm một lần, cả nhóm dùng chung)

1. Tạo cluster **M0 (Free)**, region gần Việt Nam (Singapore).
2. **Database Access** → thêm user quyền *Read and write to any database*. Nên đặt mật khẩu chỉ gồm chữ và số (ký tự như `@`, `#`, `/` phải mã hóa URL).
3. **Network Access** → *Allow access from anywhere* (`0.0.0.0/0`) khi dev.
4. **Connect → Drivers → Node.js** → copy chuỗi `mongodb+srv://...` vào `MONGODB_URI`.

### Backend

```bash
cd backend
npm run dev     # tự khởi động lại khi sửa code
# hoặc
npm start
```

Chạy đúng sẽ thấy `[DB] đã kết nối MongoDB Atlas` và `[MQTT] đã kết nối broker`. Kiểm tra: mở `http://localhost:3000/api/health`, kết quả đúng là `{"ok":true}`.

### Frontend

```bash
cd frontend
npm run dev
```

Mở `http://localhost:5173`, đăng ký rồi đăng nhập.

- **Tài khoản đầu tiên** trở thành Chủ nhà. Tài khoản sau cần mã mời do Chủ nhà tạo ở trang Tài khoản.
- Chưa cấu hình SMTP thì mã OTP được in ra terminal backend.
- Thẻ Nhiệt độ, Chuyển động, Quạt, Rèm, Dự báo, Bất thường cập nhật qua WebSocket. Các thẻ lịch sử và biểu đồ lấy dữ liệu qua REST API.

> Font **Noto Serif** tải từ Google Fonts vì Georgia không hiển thị đủ dấu tiếng Việt. Mất mạng thì trình duyệt dùng Times New Roman.

### Giả lập thiết bị (khi chưa có phần cứng)

Mỗi lệnh chạy ở một terminal riêng, backend vẫn chạy:

```bash
cd backend
npm run sim          # DHT22 (nhiệt độ, độ ẩm)
npm run sim:motion   # radar HLK-LD2410C (hiện diện)
npm run sim:curtain  # rèm cuộn + LWT
```

Các script dùng chung `.env` với backend. Sau hơn 2 phút chạy `sim`, collection `readings` đã có dòng trung bình đầu tiên.

**Thử nhanh tự tắt thiết bị:** đặt `ABSENT_TIMEOUT_MIN=0.5` (30 giây), chạy `npm run sim:motion`. Khi phòng "trống" đủ 30 giây, backend in `[NC-02] no presence...`, lịch sử có dòng "Vắng người, tự tắt thiết bị" và tin `off` được publish lên `smarthome/cmd/all-off`. Thử xong trả về `10`.

**Chèn sự kiện mẫu:** `npm run seed`.

### Chatbot (NC-08)

1. Lấy API key tại [Google AI Studio](https://aistudio.google.com/apikey), điền `GEMINI_API_KEY`.
2. Thử không cần web (cần một tài khoản đã đăng ký):

   ```bash
   # macOS / Linux / Git Bash
   CHAT_EMAIL=ban@vd.com CHAT_PASSWORD=matkhau npm run try:chat
   # Windows PowerShell
   $env:CHAT_EMAIL="ban@vd.com"; $env:CHAT_PASSWORD="matkhau"; npm run try:chat
   ```

3. Thử học thói quen: `npm run seed:habits`; xoá dữ liệu giả: `npm run seed:habits -- --clean`.
4. Xem đánh giá 👍/👎: `npm run report:feedback -- <userId>`.

### Firmware ESP32-S3

Mở `firmware/smarthome/smarthome.ino` bằng **Arduino IDE 2**, board **ESP32S3 Dev Module**. Cách cài board, thư viện và chỉnh Tools: [`firmware/README.md`](firmware/README.md).

### Kiểm thử

```bash
cd backend && npm test        # test CB-03, NC-05, NC-06, NC-09 và phần tích hợp, không cần MQTT/MongoDB thật
cd frontend && npm run build  # kiểm tra frontend biên dịch được
cd worker && python check_features.py   # đặc trưng không nhìn vào tương lai (cần CSV)
```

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

| Biến | Chức năng | Ý nghĩa |
|---|---|---|
| `ABSENT_TIMEOUT_MIN` | NC-02 | Số phút vắng người trước khi tự tắt, cho phép số thập phân |
| `DEVICE_CLAIM_CODE` | NC-09 | Mã tuỳ chọn để kích hoạt tài khoản Chủ nhà đầu tiên; để trống là không bắt buộc |
| `SMTP_*` | NC-09 | Gmail SMTP (App Password) gửi OTP; thiếu `SMTP_USER`/`SMTP_PASS` thì in OTP ra terminal |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | NC-06 | Để trống thì không gửi cảnh báo |
| `ALERT_COOLDOWN_MS` | NC-06 | Khoảng cách tối thiểu giữa 2 cảnh báo cùng loại |
| `DEVICE_OFFLINE_TIMEOUT_MS` | NC-06 | Không nhận tin từ ESP32 quá thời gian này thì coi là mất kết nối |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | NC-08 | Thiếu key thì chỉ chatbot ngừng hoạt động (API trả 503) |

Frontend (tuỳ chọn), tạo `frontend/.env` nếu backend không chạy ở `localhost:3000`:

```env
VITE_WS_URL=ws://localhost:3000/ws
VITE_API_URL=http://localhost:3000
```

**Không commit** file `.env`.

---

## 7. API REST

Backend chạy ở `http://localhost:3000`. Trừ `/api/health`, `/api/auth/setup-status`, `/api/auth/request-otp`, `/api/auth/register`, `/api/auth/login`, mọi route đều cần header `Authorization: Bearer <token>`.

| Method | Đường dẫn | Mô tả | Chức năng |
|---|---|---|---|
| GET | `/api/health` | Kiểm tra server sống, trả `{"ok":true}` | NC-10 |
| GET | `/api/auth/setup-status` | `{hasOwner, requireClaimCode, requireEmailOtp}` | NC-09 |
| POST | `/api/auth/request-otp` | Gửi OTP `{email, claimCode?, inviteCode?}` (hạn 5 phút, chờ 60 giây mới gửi lại) | NC-09 |
| POST | `/api/auth/register` | `{name, email, password, otp, claimCode?, inviteCode?}` | NC-09 |
| POST | `/api/auth/login` | `{email, password}` → `{token, user}` | NC-09 |
| POST | `/api/invites` | Tạo mã mời 1 lần `{ttlMinutes?}` (chỉ Chủ nhà) | NC-09 |
| GET / PUT | `/api/me` | Xem / cập nhật `name`, `email` | NC-09 |
| PUT | `/api/me/password` | `{currentPassword, newPassword}` | NC-09 |
| GET | `/api/curtain` | Trạng thái rèm | CB-03 |
| POST | `/api/curtain` | `{percent: 0..100}` (số nguyên) | CB-03 |
| POST | `/api/curtain/calibrate` | `{action: "jog", steps}` hoặc `{action: "set_zero"}`, chỉ khi rèm ở 0% | CB-03 |
| GET | `/api/readings?range=1h\|24h\|7d` | Lịch sử nhiệt độ/độ ẩm đã gom nhóm + mảng `forecast` | NC-05 |
| GET / PUT | `/api/settings` | Đọc / sửa cấu hình cảnh báo dùng chung | NC-06 |
| GET | `/api/events?page=&limit=` | Nhật ký, mới nhất trước (`limit` tối đa 50) → `{items, total, page, pages}` | NC-04 |
| GET | `/api/summary/today` | Trung bình nhiệt/ẩm, số lượt điều khiển, số lần chuyển động từ 0h giờ Việt Nam; `null` nếu chưa có dữ liệu | NC-04 |
| GET / PUT | `/api/presence/auto-off` | Đọc / đổi công tắc Vắng nhà `{"enabled": true}` | NC-02 |
| GET / POST | `/api/fan` | Đọc / bật tắt quạt `{"on": true}`; broker chưa kết nối trả 503 | CB-02 |
| POST | `/api/chat` | `{message, conversationId?}` → `{conversationId, title, reply, actions, messageIndex}`; quá 10 tin/phút trả 429 | NC-08 |
| GET | `/api/chats?page=` | Danh sách cuộc trò chuyện | NC-08 |
| GET / PATCH / DELETE | `/api/chats/:id` | Xem / đổi tên `{title}` / xoá | NC-08 |
| POST | `/api/chats/:id/feedback` | `{messageIndex, value: 1\|-1\|0}` | NC-08 |
| GET | `/api/chats/stats/feedback` | Thống kê 👍/👎 | NC-08 |
| GET | `/api/profile` | `{preferences, memories, habits, labels}` | NC-08 |
| PUT | `/api/profile/preferences` | `{key, value}` (`value: null` = xoá) | NC-08 |
| DELETE | `/api/profile/memories/:id`, `/api/profile/memories` | Xoá một / tất cả ghi nhớ | NC-08 |
| GET | `/api/profile/suggestion` | Gợi ý theo thói quen, không gọi Gemini | NC-08 |
| GET | `/api/forecast` | Dự báo mới nhất `{ts, base, points, model, live24h, stale}` | NC-11 |
| GET | `/api/forecast/history?range=1h\|24h\|7d` | Dự báo 30' đã đưa ra so với thực tế (web chưa dùng) | NC-11 |
| GET | `/api/anomalies?limit=` | Bất thường mới nhất (1–50, mặc định 20) | NC-11 |

---

## 8. Công cụ trong `backend/tools/`

| File | Lệnh | Việc làm |
|---|---|---|
| `fake-dht22.js` | `npm run sim` | Gửi mỗi 5 giây; nhiệt độ 20–38 °C, độ ẩm 30–90% |
| `fake-ld2410.js` | `npm run sim:motion` | Gửi mỗi 5 giây; đổi trạng thái ngẫu nhiên sau 20–60 giây |
| `fake-curtain.js` | `npm run sim:curtain` | Giả lập rèm: chạy motor, chống trùng `cmdId`, từ chối `jog`/`set_zero` sai điều kiện |
| `seed-events.js` | `npm run seed` | Chèn 3 sự kiện mẫu |
| `seed-habits.js` | `npm run seed:habits` | Chèn/xoá dữ liệu giả để thử học thói quen |
| `try-chat.js` | `npm run try:chat` | Hỏi chatbot từ terminal |
| `feedback-report.js` | `npm run report:feedback` | Báo cáo 👍/👎 |

Khi có ESP32 thật thì không chạy các file `fake-*`.

---

## 9. Danh sách chức năng (theo thuyết minh)

**Căn bản**

| Mã | Mô tả |
|---|---|
| CB-01 | DHT22 → ESP32-S3 → MQTT → Backend → WebSocket → Dashboard hiển thị thời gian thực |
| CB-02 | Công tắc trên web → Backend publish `cmd/fan` → ESP32-S3 điều khiển relay → quạt mini 5V |
| CB-03 | Thanh trượt độ mở rèm 0–100% + hiệu chuẩn → Backend publish `cmd/curtain` → ESP32-S3 điều khiển Stepper `28BYJ-48 + ULN2003` (không chặn `loop()`, lưu vị trí vào NVS) |

**Nâng cao**

| Mã | Yêu cầu đề | Mô tả |
|---|---|---|
| NC-01 | Luồng Input → Output | (Đang phát triển) Nhận dạng "bật đèn", "tắt đèn", "đổi màu" bằng mô hình CNN int8 trên chip, điều khiển vòng LED WS2812, không cần mạng |
| NC-02 | Input → Web | Radar 24GHz báo hiện diện; vắng 10 phút thì tự tắt tất cả thiết bị, có công tắc **Chế độ Vắng nhà** |
| NC-04 | Lưu dữ liệu lên Cloud | Nhiệt độ/độ ẩm trung bình mỗi phút và sự kiện hoạt động, lưu trên MongoDB Atlas |
| NC-05 | Hiển thị dạng Chart | Biểu đồ 1 giờ / 24 giờ / 7 ngày (Chart.js) kèm đường dự báo |
| NC-06 | Thông báo nhanh | Cảnh báo qua Telegram, mỗi loại chờ 10 phút mới gửi lại. Cảnh báo chuyển động cần bật cả công tắc cảnh báo và Chế độ Vắng nhà |
| NC-08 | Chatbot | Hỏi đáp và điều khiển bằng tiếng Việt tự nhiên (Gemini API, function calling) |
| NC-09 | Bảo mật | Đăng ký/đăng nhập, mật khẩu băm bcrypt lưu trong database, cấp JWT |
| NC-10 | Tự xây website | Express + React, không dùng Node-RED |
| NC-11 | AI/DS tự xây | Hồi quy Ridge (scikit-learn) dự báo nhiệt độ, phát hiện bất thường, chạy trong worker Python |

---

## 10. Quy ước làm việc

- Mỗi người chỉ sửa trong thư mục `features/` của mình. Muốn sửa khung chung (`App.jsx`, `components/`, `lib/`, `hooks/`, `server.js`, `ws/`, `mqtt/`) thì báo Việt.
- Thêm xử lý MQTT mới: viết handler trong `backend/src/features/<mã>/`, thêm một dòng định tuyến trong `server.js`.
- Thêm topic mới: khai báo trong `config.js`, `topics.h` và cập nhật bảng ở mục 2.
- Khi nhận `smarthome/cmd/all-off`, firmware của mỗi người phải tắt phần thiết bị của mình.
- Ghi sự kiện vào lịch sử bằng `logEvent()`, không tự `insert` vào `events`:
  ```js
  import { logEvent } from "../NC-04_lich-su-hoat-dong/eventsRepo.js";
  await logEvent({ type: "fan", device: "Quạt", event: "Bật quạt", source: "Website" });
  ```
- Lấy DB bằng `getDb()` từ `backend/src/db/mongo.js`, không tự tạo `MongoClient` mới.
- Commit message viết tiếng Anh, ví dụ `feat(CB-01): ...`, `fix(NC-10): ...`, `docs: ...`. Lịch sử thay đổi ghi trong commit, không ghi thành comment trong code.
- Không commit `.env`, `secrets.h`, `node_modules`, `package-lock.json`, `data/`, `voice_data/`, `.vscode/`, model của worker. **Có** commit `package.json`, `requirements.txt`, `.env.example`, `secrets.example.h`.