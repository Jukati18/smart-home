# NC-11 (Tùng): cấu hình chung của worker – đường dẫn, biến môi trường, các ngưỡng
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
# load_dotenv không ghi đè biến đã có, nên thứ tự ưu tiên: biến môi trường > worker/.env > backend/.env
load_dotenv(ROOT / ".env")
load_dotenv(ROOT.parent / "backend" / ".env")

MONGODB_URI = os.getenv("MONGODB_URI")
MONGODB_DB = os.getenv("MONGODB_DB", "smarthome")

DATA_DIR = ROOT.parent / "data"            # CSV dữ liệu của một nhóm khác (sensor_logs_rows*.csv), dùng tạm để train
MODEL_DIR = ROOT / "models"
MODEL_PATH = MODEL_DIR / "forecast.joblib"
META_PATH = MODEL_DIR / "model_meta.json"
REPORT_DIR = ROOT / "reports"

TZ = "Asia/Ho_Chi_Minh"                    # chỉ dùng cho đặc trưng giờ và hiển thị; lưu trữ luôn là UTC

# --- Dự báo ---
HORIZONS = [5, 10, 15, 20, 25, 30]         # phút
WINDOW = 60                                # số phút quá khứ cần để dựng đặc trưng
MAX_GAP_FILL = 5                           # lỗ hổng <= 5 phút thì nội suy, dài hơn thì bỏ
TRAIN_RATIO = 0.7                          # 70% đầu train, 30% cuối test
MIN_SAMPLES = 500                          # ít hơn thì không train
ALPHAS = [0.1, 1, 10, 100, 1e3, 1e4, 1e5]  # các giá trị alpha của Ridge thử bằng TimeSeriesSplit

# --- Làm sạch dữ liệu train ---
VALID_T = (10.0, 45.0)                     # °C
VALID_H = (5.0, 100.0)                     # %
MAX_JUMP_CLEAN = 3.0                       # °C/phút

# --- Bất thường ---
SPIKE_C = 1.5                              # |T(t) - T(t-1)| > 1.5°C
STUCK_MIN = 60                             # T và H không đổi suốt 60 phút
RESIDUAL_K = 3.0                           # |thật - dự báo 30'| > 3σ
RESIDUAL_CRITICAL_K = 5.0                  # > 5σ thì mức critical
RATE_Z = 4.0                               # z-score của ΔT 1 phút
RATE_MIN_STD = 0.05                        # sàn độ lệch chuẩn (cảm biến làm tròn 0,1°C nên std có thể ~0)
CONSECUTIVE = 2                            # phải vượt ngưỡng 2 phút liền
COOLDOWN_MIN = 30                          # mỗi loại báo tối đa 1 lần / 30 phút
CLEAR_MIN = 5                              # hết bất thường 5 phút liền mới đóng (endedAt)
STALE_MIN = 3                              # không có dữ liệu mới quá 3 phút thì không dự báo/không báo

FORECAST_TTL_DAYS = 7
