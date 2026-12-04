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
```

- **MQTT Broker:** HiveMQ Cloud (TLS, cổng 8883, có tài khoản).
- **Backend:** Express (REST) + WebSocket + MQTT client chạy chung một server, cổng `3000`.
- **Frontend:** React + Vite, cổng `5173`.
- **Cơ sở dữ liệu:** MongoDB Atlas (gói miễn phí M0), gồm `readings` (time-series), `events`, `settings` (NC-06) và `users` (NC-09).
- **Dịch vụ ngoài:** Telegram Bot API (NC-06), Google Gemini API (NC-08 – kế hoạch).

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

- Web vẫn nhận nhiệt độ/độ ẩm **mỗi 5 giây** qua WebSocket (hiển thị tức thì). Backend gom trung bình **mỗi 1 phút** mới ghi DB để tiết kiệm dung lượng (Atlas M0 chỉ có 512 MB).
- `type` của `events` là mã máy đọc để thống kê: `fan`, `curtain`, `motion`. `device`, `event`, `source` là chữ hiển thị trên web (`source`: `Website`, `Chatbot`, `Radar`).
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
| Quạt (`CB-02`), giọng nói (`NC-01`), chatbot (`NC-08`), dự báo (`NC-11`) | Đang chờ Tùng triển khai & tích hợp |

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
│   │   └── seed-events.js               # Chèn sự kiện giả để thử giao diện (NC-04)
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
│           ├── CB-03_rem/                  # Điều khiển & hiệu chuẩn rèm (Stepper 28BYJ-48)
│           ├── NC-05_bieu-do/              # Truy vấn & gom nhóm readings cho biểu đồ (1h/24h/7d)
│           ├── NC-06_thong-bao/            # Cài đặt dùng chung, Telegram Bot API, theo dõi ESP32 online/offline
│           ├── NC-09_tai-khoan/            # Đăng ký, đăng nhập, tài khoản (bcrypt + JWT REST/WS)
│           └── CB-02, NC-08 (đang trống)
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
            └── NC-02_hien-dien/         # PresenceCard (Dashboard), AutoOffToggle (Cài đặt)
```

Mỗi trang trong `pages/` chỉ ghép các thẻ từ `features/`, nên code của từng thành viên nằm riêng, không lẫn vào khung chung.

---

## 5. Cài đặt và chạy

Yêu cầu: **Node.js ≥ 20.19** (do thư viện `mongodb` 7.x yêu cầu), một tài khoản MQTT broker (nhóm dùng HiveMQ Cloud) và một cluster MongoDB Atlas (gói M0 miễn phí).

> Thư viện Node được khai báo trong `package.json` và khóa phiên bản trong `package-lock.json`. Chỉ cần `npm install`, **không có** `requirements.txt` cho backend/frontend (file đó chỉ dùng cho worker Python của NC-11).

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
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
ALERT_COOLDOWN_MS=600000
DEVICE_OFFLINE_TIMEOUT_MS=60000
```

`ABSENT_TIMEOUT_MIN` (NC-02): số phút không có người trước khi tự tắt thiết bị, mặc định 10, cho phép số thập phân để thử (ví dụ `0.5` = 30 giây).

Frontend tùy chọn, tạo `frontend/.env` nếu backend không chạy ở `localhost:3000`:

```env
VITE_WS_URL=ws://localhost:3000/ws
VITE_API_URL=http://localhost:3000
```

Lưu ý: `.env` đã nằm trong `.gitignore`, **không commit** mật khẩu broker hay chuỗi kết nối MongoDB. Các biến sẽ bổ sung khi các thành viên làm xong (JWT, Telegram, Gemini) và phải cập nhật vào cả `.env.example`.

---

## 7. API REST

Backend chạy ở `http://localhost:3000`. Mọi route riêng tư bên dưới (trừ `/api/health`, `/api/auth/register`, `/api/auth/login`) đều yêu cầu header `Authorization: Bearer <token>`; WebSocket `/ws?token=<token>` kiểm tra JWT khi kết nối.

| Method | Đường dẫn | Mô tả | Chức năng |
|---|---|---|---|
| GET | `/api/health` | Kiểm tra server sống, trả `{"ok":true}` (công khai) | NC-10 |
| POST | `/api/auth/register` | Tạo tài khoản mới `{name, email, password}` (băm bcrypt, email unique) | NC-09 |
| POST | `/api/auth/login` | Đăng nhập `{email, password}`, trả `{token, user}` | NC-09 |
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

Các route còn chờ bổ sung: `/api/fan` (CB-02), `/api/chat` (NC-08).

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
- Không commit `.env` và `node_modules`. **Có** commit `package.json` và `package-lock.json`.