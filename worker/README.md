# Worker dự báo nhiệt độ và phát hiện bất thường (NC-11, Tùng)

Worker là một chương trình Python chạy song song với backend. Mỗi phút nó đọc collection `readings`, dự báo nhiệt độ **5, 10, …, 30 phút tới** bằng hồi quy Ridge, rồi ghi kết quả vào `forecasts`. Nó cũng kiểm tra bất thường và ghi vào `anomalies`.

Backend (`backend/src/features/NC-11_du-bao/`) đọc hai collection này để:
- đẩy dữ liệu lên web qua WebSocket,
- ghi sự kiện vào Lịch sử hoạt động,
- phục vụ API `/api/forecast` và `/api/anomalies`.

Worker **không** tự ghi `events` và không gửi MQTT. Kế hoạch chi tiết nằm ở [`plan_NC-11.md`](../plan_NC-11.md).

## Cài đặt

```bash
cd worker
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

Worker đọc `MONGODB_URI` và `MONGODB_DB` theo thứ tự ưu tiên:
1. biến môi trường,
2. `worker/.env` (mẫu: `.env.example`),
3. `backend/.env`.

Thường thì không cần tạo `worker/.env`.

## Các lệnh

| Lệnh | Việc làm |
|---|---|
| `python train.py` | Train từ `data/*.csv`, in bảng đánh giá, lưu `models/forecast.joblib` và `models/model_meta.json` |
| `python train.py --source both` | Train từ CSV và `readings` trong MongoDB (đã loại dữ liệu seed) |
| `python train.py --hour off` | Không dùng đặc trưng giờ trong ngày (mặc định `auto` sẽ tự chọn bằng kiểm định chéo) |
| `python run.py` | Chạy mỗi phút (vào giây thứ 5). Ctrl+C để dừng. Train lại xong thì worker tự nạp model mới |
| `python run.py --once` | Chạy 1 lần rồi thoát |
| `python report.py` | Xuất 3 ảnh PNG vào `reports/` cho slide |
| `python check_features.py` | Kiểm tra đặc trưng không dùng dữ liệu tương lai |

Ảnh trong `reports/` **không commit** (tự sinh bằng `report.py`). Model trong `models/` đã được commit sẵn để chạy ngay `run.py`; khi có dữ liệu mới, chạy lại `train.py` để cập nhật.

## Cách model hoạt động

- **Nhãn:** dự đoán *độ thay đổi* ΔT = T(t+h) − T(t), không dự đoán nhiệt độ tuyệt đối. Nhờ vậy, cách đoán "giữ nguyên" chính là ΔT = 0.
- **Đặc trưng** (`features.py`, dùng chung cho train và run):
  - `d1…d60` = T(t) − T(t−L): xu hướng nóng lên hay nguội đi,
  - `std15`: độ dao động trong 15 phút,
  - `dh15`: độ ẩm thay đổi trong 15 phút,
  - (tuỳ chọn) sin/cos của giờ Việt Nam.
- **Không dùng nhiệt độ tuyệt đối:** theo định luật làm lạnh Newton, dT/dt = −k(T − T_môi trường) + P/C. Nhiệt độ ngoài trời thay đổi theo ngày, nên mức tuyệt đối không ổn định giữa train và test (trung bình test cao hơn train 0,5 °C). Khi thử: alpha nhỏ thì model học theo mức trung bình của tập train và sai số tăng lên 0,33 °C; alpha đủ lớn thì model gần như bỏ qua đặc trưng này (0,235 so với 0,233 °C). Vì vậy bỏ hẳn cho gọn.
- **Chia dữ liệu theo thời gian:** 70 % đầu train, 30 % cuối test, có khoảng trống 90 phút ở giữa. `alpha` được chọn bằng `TimeSeriesSplit` chỉ trên tập train. Model chạy thật được train lại trên toàn bộ dữ liệu.
- **Dải tin cậy:** `low`/`high` = ±2σ, với σ là độ lệch chuẩn phần dư trên tập test.

### Kết quả hiện tại (data/*.csv, 51 giờ, 06/12/2026)

> `data/*.csv` là dữ liệu **của một nhóm khác** (phòng khác), dùng tạm vì nhóm chưa có cảm biến thật. Báo cáo phải ghi nguồn. Khi có vài ngày dữ liệu của phòng mình, train lại bằng `python train.py --source mongo`.

| Tầm dự báo | MAE model | MAE "giữ nguyên" | MAE "kéo dài xu hướng" |
|---|---|---|---|
| 5 phút | 0,072 °C | 0,066 °C | 0,080 °C |
| 30 phút | 0,233 °C | **0,214 °C** | 0,375 °C |

Model **chưa tốt hơn** cách đoán "giữ nguyên" (skill −9 %), nhưng tốt hơn nhiều so với kéo dài xu hướng. Phần lớn sai số đến từ một lần nhiệt độ vọt 31,5 → 34 °C lúc 17:15 ngày 05/12, không có dấu hiệu báo trước trong dữ liệu (xem `reports/test_forecast.png`).

Kiểm định chéo theo thời gian cho thấy model thắng ở các đoạn có biến động và thua ở các đoạn yên tĩnh. Hai cách để cải thiện:
- gom nhiều ngày dữ liệu của chính phòng nhóm mình,
- thêm đặc trưng "nguồn nhiệt" như hiện diện (NC-02) và trạng thái quạt (CB-02).

API trả `model.betterThanBaseline = false`, nên web và chatbot sẽ ghi rõ là độ tin cậy còn thấp.

## Bất thường (`anomaly.py`)

| Mã | Điều kiện | Mức |
|---|---|---|
| `out_of_range` | T ngoài 10–45 °C hoặc H ngoài 5–100 % | critical |
| `spike` | \|T(t) − T(t−1)\| > 1,5 °C (bỏ qua nếu đã báo `out_of_range`) | warning |
| `stuck` | T và H không đổi suốt 60 phút | warning |
| `residual` | \|thật − dự báo đưa ra 30 phút trước\| > 3σ trong 2 phút liền | warning; > 5σ thì critical |
| `rate` | z-score của ΔT 1 phút so với 60 phút trước > 4 trong 2 phút liền | warning |

Quy tắc chung:
- Mỗi mã **chỉ báo 1 lần trong 30 phút**.
- Bất thường chỉ được đóng (`endedAt`) khi đã **5 phút liền** không thấy lại.
- Không xét `residual` trong 90 phút sau một bất thường khác. Lý do: các dự báo được dựng từ đoạn dữ liệu nhiễu sẽ sinh báo động giả. Khi thử, đã gặp trường hợp báo "giảm nhanh" ngay sau một cú nhảy.
- Không có dữ liệu mới quá 3 phút thì worker chỉ chờ, không dự báo và không báo bất thường.

Mọi ngưỡng đều nằm trong `config.py`.

## Thử mà không đụng dữ liệu nhóm

Đặt một DB riêng rồi chạy, ví dụ:

```bash
MONGODB_DB=smarthome_test python run.py --once
```

Backend cũng chạy được với `MONGODB_DB=smarthome_test`. **Không chèn dữ liệu giả vào `readings` của DB chung**, vì model sẽ học theo dữ liệu đó.

Dữ liệu từ `backend/tools/fake-dht22.js` chỉ là dao động ngẫu nhiên. Chạy worker với dữ liệu này vẫn được để thử luồng, nhưng **đừng dùng `--source mongo/both` để train** trong thời gian đang chạy fake.
