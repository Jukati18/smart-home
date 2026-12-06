# NC-11 (Tùng): xuất ảnh PNG cho slide/báo cáo từ cùng cách chia dữ liệu như train.py
# Chạy: python report.py [--source csv|mongo|both]   → worker/reports/*.png
import argparse
import json

import matplotlib

matplotlib.use("Agg")                     # vẽ ra file, không mở cửa sổ
import matplotlib.pyplot as plt
import numpy as np

import config
from data import to_minute_grid
from train import load_source, make_dataset, new_pipeline, time_split


def main():
    ap = argparse.ArgumentParser(description="Xuất ảnh đánh giá model NC-11")
    ap.add_argument("--source", choices=["csv", "mongo", "both"], default="csv")
    args = ap.parse_args()
    if not config.META_PATH.exists():
        raise SystemExit("[NC-11] Chưa có model_meta.json. Hãy chạy train.py trước.")
    meta = json.loads(config.META_PATH.read_text(encoding="utf-8"))
    config.REPORT_DIR.mkdir(exist_ok=True)

    g = to_minute_grid(load_source(args.source))
    x, y = make_dataset(g, meta["useHourFeatures"])
    is_train, is_test, _ = time_split(x.index)
    pipe = new_pipeline(meta["alpha"]).fit(x[is_train], y[is_train])   # model chỉ thấy tập train
    pred = pipe.predict(x[is_test])

    # 1. Thực tế vs dự báo +30' trên tập test (vẽ theo thời điểm đích t+30, giờ VN)
    hz = max(config.HORIZONS)
    idx = x.index[is_test]
    base = g["temperature"].reindex(idx).to_numpy()
    target_time = (idx + np.timedelta64(hz, "m")).tz_convert(config.TZ)
    fig, ax = plt.subplots(figsize=(11, 4))
    ax.plot(target_time, base + y[is_test].iloc[:, -1].to_numpy(), label="Thực tế", lw=1.2)
    ax.plot(target_time, base + pred[:, -1], label=f"Dự báo trước {hz} phút", lw=1, ls="--")
    ax.plot(target_time, base, label="Giữ nguyên (baseline)", lw=0.8, alpha=0.6)
    ax.set_ylabel("°C"), ax.set_title(f"Tập test: thực tế và dự báo {hz} phút"), ax.legend()
    fig.autofmt_xdate(), fig.tight_layout(), fig.savefig(config.REPORT_DIR / "test_forecast.png", dpi=150)

    # 2. MAE theo tầm dự báo
    hs = [int(h) for h in meta["horizons"]]
    fig, ax = plt.subplots(figsize=(6, 4))
    for key, label in [("mae", "Model Ridge"), ("baselineMae", "Giữ nguyên"), ("trendMae", "Kéo dài xu hướng")]:
        ax.plot(hs, [meta["horizons"][str(h)][key] for h in hs], marker="o", label=label)
    ax.set_xlabel("Dự báo trước (phút)"), ax.set_ylabel("MAE (°C)"), ax.set_title("Sai số theo tầm dự báo")
    ax.legend(), ax.grid(alpha=0.3), fig.tight_layout(), fig.savefig(config.REPORT_DIR / "mae_by_horizon.png", dpi=150)

    # 3. Hệ số model h=30 (đơn vị gốc)
    coef = meta["coefficients30"]
    fig, ax = plt.subplots(figsize=(6, 4))
    ax.barh(list(coef), list(coef.values()))
    ax.axvline(0, color="k", lw=0.8)
    ax.set_title(f"Hệ số Ridge (dự báo ΔT {hz} phút)"), fig.tight_layout()
    fig.savefig(config.REPORT_DIR / "coefficients.png", dpi=150)

    print(f"[NC-11] Đã lưu 3 ảnh vào {config.REPORT_DIR}")


if __name__ == "__main__":
    main()
