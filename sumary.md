# Tổng hợp hệ thống SmartHome (`smart-home`)

Tài liệu tóm tắt toàn bộ kiến trúc, chức năng, cấu trúc mã nguồn, cơ sở dữ liệu và cách vận hành của dự án **SmartHome – Hệ thống phòng ngủ thông minh** (Đồ án cuối kỳ môn **Vật lý cho Công nghệ thông tin**, HK1/2026–2027, Nhóm 9 – ĐH Khoa học Tự nhiên, ĐHQG-HCM).

---

## 1. Tổng quan hệ thống

SmartHome là hệ thống giám sát và điều khiển phòng ngủ thông minh kết hợp giữa **IoT (ESP32-S3)**, **Website quản lý tự xây dựng (Express + React)** và **AI tại biên & trên server**:
- **Theo dõi thời gian thực:** nhiệt độ, độ ẩm (`DHT22`), trạng thái hiện diện (`Radar HLK-LD2410C`).
- **Điều khiển thiết bị:** quạt (`Relay`), rèm cuộn (`Stepper 28BYJ-48 + ULN2003`) từ website; đèn LED RGB (`WS2812`) bằng **giọng nói offline** trực tiếp trên ESP32-S3 (`INMP441` + Edge AI).
- **Tự động hóa & Cảnh báo:** tự tắt toàn bộ thiết bị (`all-off`) khi vắng người quá `10 phút`; cảnh báo qua **Telegram Bot** khi quá nhiệt, có chuyển động lúc vắng nhà hoặc ESP32 mất kết nối.
- **Lưu trữ, Trực quan & Thông minh:** lưu dữ liệu theo chuỗi thời gian trên **MongoDB Atlas**, vẽ biểu đồ (`Chart.js`), **Chatbot tiếng Việt (`Gemini API`)** có function calling & cá nhân hóa, và **Worker Python (`scikit-learn`)** dự báo nhiệt độ `5–30 phút` tới + phát hiện bất thường.

---

## 2. Kiến trúc & Luồng dữ liệu

```text
Thiết bị Input ──▶ ESP32-S3 ──(MQTT/TLS 8883)──▶ Backend (Express :3000) ──(WebSocket)──▶ Frontend (React :5173)
Frontend (React) ──(REST API + JWT)──▶ Backend ──(MQTT)──▶ ESP32-S3 ──▶ Thiết bị Output
                                         │
                                         ├──▶ MongoDB Atlas (readings, events, users, chats, ...)
                                         │         ▲
                   Worker Python (NC-11) ──────────┘  (đọc readings, ghi forecasts + anomalies mỗi phút)
                                         │
                                         └──▶ Telegram Bot API (NC-06) & Google Gemini API (NC-08)
```

### Công nghệ & Dịch vụ chính
- **Vi điều khiển & Firmware:** ESP32-S3 (`Arduino IDE` sketch duy nhất tại `firmware/smarthome/smarthome.ino`).
- **MQTT Broker:** HiveMQ Cloud (TLS cổng `8883`, xác thực username/password, hỗ trợ LWT `online`/`offline`).
- **Backend:** Node.js + Express (`backend/src/server.js`, cổng `3000`), tích hợp REST API, WebSocket hub (`ws`), MQTT client (`mqtt`), `@google/genai`, `bcryptjs`, `jsonwebtoken`, `nodemailer`.
- **Frontend:** React + Vite (`frontend/`, cổng `5173`), 6 trang (`Dashboard`, `History`, `Chatbot`, `Settings`, `Account`, `AuthPage`) bảo vệ bởi `ProtectedRoute`.
- **Worker AI/DS:** Python 3 + `scikit-learn` (`worker/`), chạy song song mỗi phút.
- **Database:** MongoDB Atlas (M0 Free Tier).

---

## 3. Danh sách chức năng & Phân công

| Mã | Chức năng | Phụ trách | Vị trí mã nguồn chính |
|---|---|---|---|
| **CB-01** | Đo nhiệt độ, độ ẩm (`DHT22`) | Đoàn Thế Việt | `firmware/.../cb01_env.*`, `backend/src/features/CB-01_nhiet-do-do-am/` |
| **CB-02** | Bật/tắt quạt qua Relay | Nguyễn Thanh Tùng | `firmware/.../cb02_fan.*`, `backend/src/features/CB-02_quat/` |
| **CB-03** | Điều chỉnh & hiệu chuẩn rèm (`28BYJ-48`) | K' Vớn | `firmware/.../cb03_curtain.*`, `backend/src/features/CB-03_rem/` |
| **NC-01** | Điều khiển vòng LED `WS2812` bằng giọng nói offline (`INMP441`) | Nguyễn Thanh Tùng | `firmware/.../nc01_voice.*` (chạy hoàn toàn trên ESP32-S3) |
| **NC-02** | Phát hiện hiện diện (`HLK-LD2410C`) & tự tắt khi vắng người | Việt | `firmware/.../nc02_presence.*`, `backend/src/features/NC-02_hien-dien/` |
| **NC-04** | Lưu lịch sử hoạt động & cảm biến lên Cloud | Việt | `backend/src/features/NC-04_lich-su-hoat-dong/`, `backend/src/db/mongo.js` |
| **NC-05** | Biểu đồ lịch sử `1h / 24h / 7d` (`Chart.js`) | K' Vớn | `backend/src/features/NC-05_bieu-do/`, `frontend/src/features/NC-05_bieu-do/` |
| **NC-06** | Cài đặt ngưỡng & cảnh báo Telegram | K' Vớn | `backend/src/features/NC-06_thong-bao/` |
| **NC-08** | Chatbot Gemini (function calling, bộ nhớ, thói quen, feedback) | Tùng | `backend/src/features/NC-08_chatbot/`, `frontend/src/features/NC-08_chatbot/` |
| **NC-09** | Đăng ký, đăng nhập, OTP/Invite, đổi mật khẩu (`bcrypt` + `JWT`) | K' Vớn | `backend/src/features/NC-09_tai-khoan/` |
| **NC-10** | Website quản lý tự xây dựng (không dùng Node-RED) | Việt | `backend/src/server.js`, `ws/`, `mqtt/`, `frontend/src/pages/` |
| **NC-11** | Dự báo nhiệt độ `5–30 phút` & phát hiện bất thường | Tùng | `worker/`, `backend/src/features/NC-11_du-bao/` |

---

## 4. Giao thức MQTT & Cơ sở dữ liệu MongoDB

### Các Topic MQTT (`backend/src/config.js`)
- `smarthome/sensor/env` *(ESP32 → Backend)*: dữ liệu nhiệt độ, độ ẩm từ DHT22.
- `smarthome/sensor/motion` *(ESP32 → Backend)*: trạng thái hiện diện và khoảng cách từ HLK-LD2410C.
- `smarthome/cmd/fan` *(Backend → ESP32)*: lệnh bật/tắt quạt.
- `smarthome/cmd/curtain` *(Backend → ESP32)*: lệnh chỉnh độ mở (`percent`) và hiệu chuẩn (`jog`, `set_zero`).
- `smarthome/status/curtain` *(ESP32 → Backend, retain)*: phản hồi `{percent, moving, needsCalibration, cmdId}`.
- `smarthome/status/light` *(ESP32 → Backend, retain)*: `NC-01` phản hồi `{on, color, by}` (`by`: `"voice"`, `"all-off"`, `"boot"`).
- `smarthome/status/device` *(ESP32/Broker → Backend, retain)*: LWT trạng thái `"online"` / `"offline"`.
- `smarthome/cmd/all-off` *(Backend → ESP32)*: lệnh `off` tắt quạt, LED và đóng rèm về `0%` khi vắng người quá 10 phút.

### Các Collection trong MongoDB Atlas
- `readings`: **Time-series collection** lưu nhiệt độ/độ ẩm trung bình **mỗi 1 phút** (`readingsAggregator.js`), trong khi WebSocket vẫn đẩy dữ liệu mỗi 5 giây.
- `events`: lưu các sự kiện rời rạc (`fan`, `curtain`, `motion`, `anomaly`).
- `settings`: cấu hình ngưỡng cảnh báo chung (`NC-06`).
- `users`, `invites`, `email_otps`: quản lý tài khoản, lời mời và xác thực OTP (`NC-09`).
- `chats`, `user_profiles`, `room_habits`: lịch sử hội thoại, tóm tắt, ghi nhớ sở thích và phân tích thói quen phòng (`NC-08`).
- `forecasts`, `anomalies`: kết quả dự báo nhiệt độ 5–30 phút và các cảnh báo bất thường do Worker Python ghi (`NC-11`).

---

## 5. Chi tiết Worker Python (`worker/` – `NC-11`)

- **Mô hình:** Hồi quy **Ridge** dự đoán độ thay đổi nhiệt độ $\Delta T = T(t+h) - T(t)$ cho các mốc `5, 10, …, 30 phút` dựa trên đặc trưng trễ (`d1…d60`), độ dao động `std15`, biến thiên độ ẩm `dh15` và (tùy chọn) `sin/cos` giờ Việt Nam.
- **Phát hiện bất thường (`anomaly.py`):** 5 luật gồm `out_of_range` (T ngoài 10–45°C hoặc H ngoài 5–100%), `spike` ($|\Delta T| > 1.5^\circ\text{C}$), `stuck` (đứng số 60 phút), `residual` (lệch quá $3\sigma / 5\sigma$ so với dự báo 30 phút trước), và `rate` (z-score tốc độ biến thiên > 4).
- **Lệnh chính:**
  - `python train.py` / `python train.py --source both`: huấn luyện và lưu `models/forecast.joblib`.
  - `python run.py`: chạy vòng lặp mỗi phút (hoặc `--once` để chạy 1 lần).
  - `python report.py`: xuất biểu đồ đánh giá vào `worker/reports/`.
  - `python check_features.py`: kiểm tra không rò rỉ dữ liệu tương lai.

---

## 6. Cấu trúc thư mục

```text
smart-home/
├── README.md                 # Tài liệu chính, phân công, trạng thái chi tiết
├── sumary.md                 # Bản tóm tắt tổng thể hệ thống
├── checklist.md              # Checklist tiến độ
├── plan_*.md                 # Kế hoạch chi tiết từng phần (firmware, feature, NC-01, NC-08, NC-11)
├── firmware/smarthome/       # Mã nguồn Arduino cho ESP32-S3
├── backend/                  # Node.js/Express + WebSocket + MQTT + tools giả lập + unit test
├── frontend/                 # React + Vite (Dashboard, History, Chatbot, Settings, Account, Auth)
├── worker/                   # Python worker dự báo & phát hiện bất thường (NC-11)
└── data/                     # Dữ liệu CSV dùng huấn luyện thử NC-11
```

---

## 7. Chạy thử & Kiểm thử nhanh

```bash
# 1. Backend (cổng 3000) & Test
cd backend
npm install
npm run dev
npm test

# Giả lập thiết bị khi chưa cắm ESP32 thật (chạy ở terminal khác)
npm run sim          # Giả lập DHT22
npm run sim:motion   # Giả lập HLK-LD2410C
npm run sim:curtain  # Giả lập rèm 28BYJ-48

# 2. Frontend (cổng 5173)
cd frontend
npm install
npm run dev

# 3. Worker Python (NC-11)
cd worker
source .venv/bin/activate
python train.py
python run.py
```
