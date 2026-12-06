# AGENTS.md – Hướng dẫn cho AI coding agent

File này dành cho AI agent (Claude Code, Codex, Cursor…) làm việc trong repo SmartHome. Đọc file này trước khi sửa code. Thông tin cho người đọc (cài đặt, API, topic MQTT đầy đủ) nằm trong `README.md`.

## 1. Dự án là gì

Hệ thống phòng ngủ thông minh, đồ án môn Vật lý cho CNTT (Nhóm 9, ĐH KHTN – ĐHQG-HCM). Ba thành viên, mỗi người phụ trách một nhóm chức năng có mã riêng:

| Người | Mã chức năng |
|---|---|
| Việt | CB-01, NC-02, NC-04, NC-10 (khung chung) |
| Tùng | CB-02, NC-01, NC-08, NC-11 |
| K' Vớn | CB-03, NC-05, NC-06, NC-09 |

Quy ước mã: `CB-xx` = chức năng căn bản, `NC-xx` = chức năng nâng cao ứng với yêu cầu số xx của đề.

## 2. Kiến trúc

```
ESP32-S3 ──MQTT (HiveMQ, TLS 8883)──► backend ──WebSocket /ws──► frontend
frontend ──REST /api/*──► backend ──MQTT──► ESP32-S3
backend ──► MongoDB Atlas (readings, events)
```

- `backend/`: Node.js ≥ 22 (do `@google/genai` 3.x), ES modules (`"type": "module"`), Express + `ws` + `mqtt` + `mongodb` chạy chung một server, cổng 3000. `server.js` dùng top-level `await`.
- `frontend/`: React 18 + Vite 5 + react-router-dom 6, cổng 5173. JavaScript thuần (JSX), **không** dùng TypeScript.
- `worker/` (NC-11): Python ≥ 3.10 (venv `worker/.venv`), pandas + scikit-learn, đọc `readings` và ghi `forecasts`/`anomalies` trên MongoDB. Không tự ghi `events` hay publish MQTT: backend (`features/NC-11_du-bao/forecastWatcher.js`) làm thay.
- `firmware/smarthome/`: sketch **Arduino IDE** (board ESP32S3 Dev Module) cho **một** ESP32-S3 dùng chung, mọi file nằm phẳng trong thư mục sketch. Khung chung: `smarthome.ino`, `net.*`, `router.*`, `pins.h`, `topics.h`; mỗi người một cặp file module (`cb02_fan.*`...). Xem `firmware/README.md`.

## 3. Lệnh

```bash
# backend
cd backend && npm install
npm run dev          # chạy với node --watch
npm run sim          # giả lập DHT22
npm run sim:motion   # giả lập radar LD2410C
npm run seed         # chèn 3 sự kiện mẫu vào events

# frontend
cd frontend && npm install
npm run dev
npm run build        # dùng để kiểm tra frontend biên dịch được

# worker (NC-11)
cd worker && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python train.py            # train + in bảng đánh giá
.venv/bin/python run.py [--once]     # dự báo mỗi phút
.venv/bin/python check_features.py   # kiểm tra đặc trưng không nhìn vào tương lai
```

- Repo **chưa có** test, linter hay formatter. Sau khi sửa frontend, chạy `npm run build` để kiểm tra. Sau khi sửa backend, kiểm tra cú pháp bằng `node --check <file>`. Sau khi sửa worker, chạy `check_features.py` và `train.py`; thử `run.py` trên DB riêng (`MONGODB_DB=smarthome_test`), không ghi dữ liệu giả vào DB chung. Nếu có `.env` thì chạy `npm run dev` và gọi `GET /api/health`.
- Backend cần `backend/.env` (mẫu: `.env.example`), thiếu `MQTT_URL` hoặc `MONGODB_URI` thì thoát ngay. **Không đọc, in ra hay commit nội dung `.env`.**

## 4. Code nằm ở đâu

```
backend/src/
  server.js            # KHUNG CHUNG: gắn route, định tuyến topic MQTT -> handler
  config.js            # KHUNG CHUNG: đọc .env, khai báo topic MQTT
  mqtt/client.js       # KHUNG CHUNG: kết nối broker, subscribe
  ws/hub.js            # KHUNG CHUNG: broadcast(msg) + nhớ tin mới nhất theo msg.type
  db/mongo.js          # KHUNG CHUNG: connectDb(), getDb(), tự tạo collection
  features/<MÃ>_<tên>/ # code backend của từng chức năng
backend/tools/         # script giả lập, seed
frontend/src/
  App.jsx, components/, hooks/, lib/, pages/, styles.css   # KHUNG CHUNG
  features/<MÃ>_<tên>/ # component của từng chức năng
```

Trang trong `pages/` chỉ ghép các thẻ từ `features/`. Logic của chức năng phải nằm trong `features/<MÃ>_...`.

## 5. Quy tắc bắt buộc

### Thảo luận trước, hành động sau khi được xác nhận

- Người dùng hỏi, thảo luận hoặc hỏi "có thể… không?" thì **chỉ trả lời và đề xuất**: phân tích, nêu phương án, ước lượng việc phải sửa. **Không** sửa file, chạy lệnh làm thay đổi, commit hay push.
- Chỉ bắt tay làm khi người dùng **xác nhận rõ ràng**, ví dụ "làm đi", "ok sửa", "thực hiện", "có". Một câu trả lời cho câu hỏi làm rõ (ví dụ "tôi dùng quạt 2 dây") **không phải** là lời xác nhận.
- Không chắc người dùng đã đồng ý hay chưa thì hỏi lại một câu ngắn trước khi làm.
- Đọc file, tìm kiếm, phân tích (không thay đổi gì) thì vẫn được làm trong lúc thảo luận.

### Phạm vi sửa

- Chỉ sửa trong thư mục `features/` của chức năng đang làm.
- Nếu buộc phải sửa **khung chung** (`server.js`, `config.js`, `mqtt/`, `ws/`, `db/`, `App.jsx`, `components/`, `hooks/`, `lib/`, `styles.css`), giữ thay đổi ở mức tối thiểu (thường chỉ thêm một dòng `import` + một dòng `app.use(...)` hoặc một dòng định tuyến topic) và **ghi rõ trong phần trả lời** để người dùng báo Việt.
- Không đổi tên topic MQTT, định dạng payload, hoặc dạng tin WebSocket đã có: đó là "hợp đồng" giữa các thành viên và với firmware.

### Backend

- Lấy DB bằng `getDb()` từ `backend/src/db/mongo.js`. **Không** tạo `MongoClient` mới.
- Ghi lịch sử bằng `logEvent({ type, device, event, source })` từ `features/NC-04_lich-su-hoat-dong/eventsRepo.js`. **Không** tự `insertOne` vào `events`.
  - `type` hiện có: `fan`, `curtain`, `motion`. `source`: `Website`, `Chatbot`, `Radar`.
- Đẩy dữ liệu realtime bằng `broadcast({ type, ..., ts })` từ `ws/hub.js`. Mỗi `type` chỉ được nhớ một tin mới nhất.
- Gửi lệnh xuống ESP32 bằng client MQTT mà `connectMqtt()` trả về (`client.publish(topic, payload)`). Topic mới phải khai báo trong `config.topics` và thêm vào bảng topic trong `README.md`.
- Route REST mới: tạo `Router` trong file `features/<MÃ>/...Routes.js`, gắn tại `/api/<tên>` trong `server.js`. Kiểm tra kiểu dữ liệu body và trả `400` khi sai (xem mẫu `NC-02_hien-dien/presenceRoutes.js`).
- Dữ liệu từ MQTT phải được kiểm tra hợp lệ trước khi dùng; backend tự gắn `ts` (không tin đồng hồ ESP32).
- Biến môi trường mới: thêm vào `config.js` **và** `backend/.env.example`, cập nhật mục "Biến môi trường" trong `README.md`.

### Frontend

- Gọi REST bằng `apiGet(path)` / `apiSend(path, method, body)` trong `src/lib/api.js`.
- Nhận realtime bằng `useSocket(type)` trong `src/hooks/useSocket.js`. Lấy dữ liệu REST theo chu kỳ bằng `src/hooks/useApi.js`.
- Bọc giao diện trong `components/Card.jsx`, dùng class sẵn có trong `styles.css` trước khi thêm CSS mới.
- Giao diện hiển thị **tiếng Việt có dấu**.
- Chưa có JWT thật (đang dùng token giả `dev-token`, chờ NC-09). Không tự viết cơ chế đăng nhập ngoài NC-09.

### Firmware (khi có)

- Khi nhận `smarthome/cmd/all-off` (payload `off`), mỗi phần firmware tắt thiết bị của mình: relay quạt + vòng LED (Tùng), đóng rèm (K' Vớn).

## 6. Quy chuẩn style code

Repo chưa có Prettier/ESLint, nên agent phải **tự giữ đúng style của file đang sửa**. Các quy tắc dưới đây lấy từ code hiện có.

### 6.1. Nguyên tắc chung

- Code đơn giản, ngắn, dễ giải thích khi vấn đáp. Ưu tiên đọc dễ hơn là "thông minh".
- Không thêm thư viện khi làm được bằng vài dòng code. Thêm thư viện thì chạy `npm install <gói>` để cập nhật `package.json`.
- Không đổi format, đổi tên hay sắp xếp lại code không liên quan đến việc đang làm.
- Không để lại `console.log` dùng để debug. Log thật thì dùng tiền tố mã chức năng (xem 6.4).

### 6.2. Định dạng

| Hạng mục | Backend (`.js`) | Frontend (`.jsx`, `.js`) |
|---|---|---|
| Thụt lề | 4 dấu cách | 2 dấu cách trong component `.jsx`; 4 dấu cách trong `hooks/`, `lib/` (giữ như file đang có) |
| Chuỗi | Nháy kép `"..."` | Nháy kép `"..."` |
| Dấu chấm phẩy | Có | Có |
| Đuôi file khi `import` | **Bắt buộc** `.js` (ES modules của Node) | **Không** ghi đuôi (Vite tự tìm) |
| Dấu phẩy cuối | Có trong object/mảng nhiều dòng | Có trong object/mảng nhiều dòng |

- Một dòng nên dưới khoảng 120 ký tự. Hàm ngắn được phép viết trên một dòng, ví dụ `try { ... } catch { ... }`.
- Dùng `const` mặc định, `let` khi cần gán lại. Không dùng `var`.
- Dùng `async/await` thay cho chuỗi `.then()` dài. `.then().catch()` chỉ dùng cho lời gọi ngắn một dòng.
- So sánh bằng `===` / `!==`.

### 6.3. Đặt tên

| Loại | Quy ước | Ví dụ |
|---|---|---|
| Thư mục chức năng | `<MÃ>_<tên-không-dấu>` | `CB-02_quat`, `NC-08_chatbot` |
| File backend | camelCase, hậu tố theo vai trò | `fanService.js`, `fanRoutes.js`, `motionHandler.js`, `eventsRepo.js` |
| Component React | PascalCase, một component mỗi file | `FanCard.jsx`, `ChatView.jsx` |
| Hook | `useXxx.js` | `useSocket.js`, `useApi.js` |
| Biến, hàm | camelCase, tên tiếng Anh | `lastSeen`, `handleMotion`, `setFan` |
| Hằng số cấu hình | Đặt trong `config.js` | `config.topics.fan`, `config.absentTimeoutMs` |
| Topic MQTT | `smarthome/<sensor\|cmd>/<tên>` | `smarthome/cmd/fan` |
| `type` của tin WebSocket / `events` | Chữ thường, một từ tiếng Anh | `env`, `motion`, `fan`, `curtain` |
| Route REST | `/api/<danh-từ>`, chữ thường, gạch ngang | `/api/fan`, `/api/presence/auto-off` |

Hậu tố file backend:

- `...Handler.js`: xử lý tin MQTT đến (`handleXxx(raw, broadcast)`).
- `...Routes.js`: Express `Router`, `export default router`.
- `...Service.js`: logic nghiệp vụ dùng chung (route và chatbot cùng gọi).
- `...Repo.js`: đọc/ghi MongoDB.

### 6.4. Backend

- Hàm export dùng **named export** (`export function handleEnv`). Router dùng `export default router`.
- Xử lý tin MQTT theo đúng thứ tự: `JSON.parse` trong `try/catch` → kiểm tra kiểu từng trường → gắn `ts: Date.now()` → `broadcast(...)` → ghi DB.
- Kiểm tra kiểu bằng `typeof` (`typeof x !== "boolean"`), không tự ép kiểu dữ liệu từ bên ngoài.
- Lỗi API trả JSON dạng `{ error: "thông báo" }` với mã HTTP phù hợp (`400` dữ liệu sai, `500` lỗi server). Không để route ném lỗi mà không bắt.
- Thao tác DB không được chặn luồng realtime: gọi rồi `.catch((e) => console.error("[MÃ]", e.message))`.
- Log luôn có tiền tố mã chức năng: `console.log("[CB-02] ...")`, `console.warn("[NC-08] ...")`.
- Trạng thái giữ trong RAM (như công tắc auto-off) khai báo bằng `let` ở đầu module, kèm comment nói rõ "mất khi khởi động lại backend".

### 6.5. Frontend (React)

- Component là **function component**, `export default function TenComponent()`. Không dùng class component.
- Mỗi thẻ trên trang bọc trong `<Card title="...">`. Dùng `className` có sẵn trong `styles.css` (`card`, `muted`, `btn`, `switch`, `field`, `row`, `grid2`…) trước khi thêm class mới. CSS mới thêm vào `styles.css` kèm comment mã chức năng (báo Việt vì là khung chung).
- Không dùng thư viện UI (MUI, Tailwind…) hay CSS-in-JS.
- Thứ tự trong component: `useState` → `useEffect` → hàm xử lý sự kiện → `return` JSX.
- Gọi API theo kiểu **cập nhật giao diện trước, hoàn tác khi lỗi** (xem `NC-02_hien-dien/AutoOffToggle.jsx`), và hiện thông báo lỗi tiếng Việt cho người dùng.
- Trong `useEffect` có hẹn giờ hoặc kết nối thì luôn trả hàm dọn dẹp (`clearInterval`, `ws.close()`, cờ `alive`).
- Chữ hiển thị là tiếng Việt có dấu; tên biến, hàm vẫn bằng tiếng Anh.

### 6.6. Python (`worker/`, NC-11)

- Theo PEP 8: thụt lề 4 dấu cách, `snake_case` cho biến/hàm, `PascalCase` cho class.
- Đọc cấu hình từ `.env` bằng `python-dotenv`; không ghi cứng chuỗi kết nối.
- Khai báo thư viện trong `worker/requirements.txt`, có ghi phiên bản.
- Tách hàm rõ ràng: đọc dữ liệu, tạo đặc trưng, train, dự báo. Script chạy được trực tiếp qua `if __name__ == "__main__":`.

### 6.7. Firmware ESP32 (`firmware/`)

- Mỗi người một cặp file `.h/.cpp` theo mã chức năng, ví dụ `cb02_fan.cpp`; sketch chính chỉ gọi `setup()`/`loop()` của từng phần.
- Chân GPIO, tên topic khai báo bằng `#define` hoặc `const` ở đầu file, không ghi số trực tiếp trong code.
- Không dùng `delay()` dài trong `loop()` (làm treo MQTT); dùng `millis()` để hẹn giờ.
- Không ghi cứng mật khẩu Wi-Fi/MQTT trong file được commit; để trong `secrets.h` và thêm file đó vào `.gitignore`.

### 6.8. Comment

- **Dòng đầu mỗi file**: nêu file làm gì, mã chức năng và người phụ trách, ví dụ `// CB-02 (Tùng): REST API bật/tắt quạt`. Nếu file nhận dữ liệu từ ngoài thì ghi thêm định dạng mẫu, ví dụ `// Payload: {"on": true}`.
- Comment giải thích **tại sao**, không lặp lại code làm gì.
- Tiếng Việt hoặc tiếng Anh đều được, nhưng **giữ thống nhất trong một file**.
- Khi gọi sang chức năng của người khác, ghi mã chức năng ở cuối dòng: `import { addReading } from "...readingsAggregator.js"; // NC-04`.
- Việc dang dở đánh dấu `// TODO <MÃ> (<người>): ...` để người phụ trách tìm được.

## 7. Git

- Commit message tiếng Anh, dạng `feat(CB-02): ...`, `fix(NC-10): ...`, `docs: ...`.
- Mỗi chức năng làm trên nhánh riêng, ví dụ `feat/CB-02`, rồi mở pull request.
- Không commit `.env`, `node_modules/`, `dist/`, `package-lock.json` (mỗi máy tự sinh khi `npm install`). **Có** commit `package.json`.
- Không commit `plan_*.md`, `checklist.md` (ghi chú cá nhân) và `/data` (CSV mượn của nhóm khác); đã có trong `.gitignore`.
- Chỉ commit/push khi người dùng yêu cầu.

## 8. Khi xong một thay đổi

- Cập nhật `README.md` nếu thêm route API, topic MQTT, biến môi trường, script, hoặc thay đổi trạng thái chức năng (mục 3 "Trạng thái hiện tại").
- Báo lại cho người dùng: file đã sửa, có chạm khung chung không, và cách tự kiểm tra (lệnh chạy, URL mở thử).
