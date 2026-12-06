# NC-11 (Tùng): dựng đặc trưng X và nhãn Y. Dùng CHUNG cho train.py và run.py để tránh lệch train/chạy thật.
# Mọi đặc trưng tại thời điểm t chỉ dùng dữ liệu <= t (không nhìn vào tương lai).
# Không dùng mức tuyệt đối T(t), H(t): theo định luật Newton tốc độ nóng/nguội phụ thuộc T - T_môi trường,
# mà T_môi trường (ngoài trời) đổi theo ngày -> mức tuyệt đối không ổn định giữa train và test
# (đã thử: alpha nhỏ thì MAE30 tệ đi 0,23 -> 0,33°C; alpha lớn thì không giúp gì: 0,235 so với 0,233°C).
import numpy as np
import pandas as pd

import config

LAGS = [1, 5, 10, 15, 30, 60]       # d{L} = T(t) - T(t-L): phòng đang nóng lên / nguội đi nhanh cỡ nào
BASE_FEATURES = [f"d{L}" for L in LAGS] + ["std15", "dh15"]
HOUR_FEATURES = ["hour_sin", "hour_cos"]


def feature_names(use_hour):
    return BASE_FEATURES + (HOUR_FEATURES if use_hour else [])


def build_features(g, use_hour):
    """g: DataFrame lưới 1 phút (index UTC) có cột temperature, humidity."""
    t, h = g["temperature"], g["humidity"]
    x = pd.DataFrame(index=g.index)
    for lag in LAGS:
        x[f"d{lag}"] = t - t.shift(lag)
    x["std15"] = t.rolling(15).std()     # cửa sổ có NaN thì ra NaN, mẫu đó sẽ bị bỏ
    x["dh15"] = h - h.shift(15)
    if use_hour:
        local = g.index.tz_convert(config.TZ)
        frac = (local.hour + local.minute / 60) / 24
        x["hour_sin"] = np.sin(2 * np.pi * frac)
        x["hour_cos"] = np.cos(2 * np.pi * frac)
    return x[feature_names(use_hour)]


def build_targets(g):
    """Y: độ thay đổi nhiệt độ ΔT_h = T(t+h) - T(t), mỗi h một cột."""
    t = g["temperature"]
    return pd.DataFrame({f"dt{hz}": t.shift(-hz) - t for hz in config.HORIZONS}, index=g.index)
