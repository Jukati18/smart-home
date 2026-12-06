# NC-11 (Tùng): kiểm tra T-2 – đặc trưng tại t dựng từ dữ liệu CẮT tại t phải giống hệt dựng từ toàn bộ dữ liệu
# (nếu khác nghĩa là có đặc trưng nhìn vào tương lai). Chạy: python check_features.py
import numpy as np

from data import clean, load_csv, to_minute_grid
from features import build_features

g = to_minute_grid(clean(load_csv())[0])
rng = np.random.default_rng(0)
for use_hour in (False, True):
    full = build_features(g, use_hour)
    for i in rng.integers(100, len(g), 50):
        cut = build_features(g.iloc[: i + 1], use_hour).iloc[-1]
        assert np.allclose(cut.to_numpy(), full.iloc[i].to_numpy(), equal_nan=True), f"rò rỉ tại {g.index[i]}"
print("[NC-11] OK: không có đặc trưng nào nhìn vào tương lai (100 mẫu)")
