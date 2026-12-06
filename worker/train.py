# NC-11 (Tùng): train model dự báo nhiệt độ 5…30 phút tới (Ridge, dự đoán ΔT), đánh giá trung thực, lưu model
# Chạy: python train.py [--source csv|mongo|both] [--hour auto|on|off]
import argparse
import json
from datetime import datetime, timedelta, timezone

import joblib
import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.model_selection import GridSearchCV, TimeSeriesSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

import config
from data import clean, connect_db, describe, load_csv, load_mongo, to_minute_grid
from features import build_features, build_targets, feature_names


def load_source(source):
    parts = []
    if source in ("csv", "both"):
        df = load_csv()
        print(f"[NC-11] CSV: {len(df)} dòng")
        parts.append(df)
    if source in ("mongo", "both"):
        df = load_mongo(connect_db())
        print(f"[NC-11] MongoDB readings: {len(df)} dòng")
        parts.append(df)
    df = pd.concat(parts).sort_values("ts").reset_index(drop=True)
    df, removed = clean(df)
    print(f"[NC-11] Đã loại {removed} dòng có giá trị vô lý")
    return df


def make_dataset(g, use_hour):
    """Ghép X và Y, bỏ mẫu có NaN (cửa sổ chạm lỗ hổng dài hoặc đầu/cuối chuỗi)."""
    x = build_features(g, use_hour)
    y = build_targets(g)
    both = pd.concat([x, y], axis=1).dropna()
    return both[x.columns], both[y.columns]


def time_split(index):
    """70% đầu train, 30% cuối test, chừa khoảng trống để cửa sổ hai bên không dùng chung phút nào.
    Mẫu train: nhãn (t+30) phải <= mốc cắt. Mẫu test: cửa sổ (t-60) phải >= mốc cắt."""
    cutoff = index[0] + (index[-1] - index[0]) * config.TRAIN_RATIO
    is_train = index <= cutoff - pd.Timedelta(minutes=max(config.HORIZONS))
    is_test = index >= cutoff + pd.Timedelta(minutes=config.WINDOW)
    return is_train, is_test, cutoff


def new_pipeline(alpha=1.0):
    return Pipeline([("scale", StandardScaler()), ("ridge", Ridge(alpha=alpha))])


def select_model(g, hour_mode):
    """Chọn alpha (và có dùng đặc trưng giờ hay không) bằng TimeSeriesSplit CHỈ trên tập train."""
    options = {"auto": [False, True], "on": [True], "off": [False]}[hour_mode]
    best = None
    for use_hour in options:
        x, y = make_dataset(g, use_hour)
        is_train, _, _ = time_split(x.index)
        cv = TimeSeriesSplit(n_splits=5, gap=config.WINDOW + max(config.HORIZONS))
        search = GridSearchCV(new_pipeline(), {"ridge__alpha": config.ALPHAS}, cv=cv,
                              scoring="neg_mean_absolute_error")
        search.fit(x[is_train], y[is_train])
        cv_mae = -search.best_score_
        print(f"[NC-11] Đặc trưng giờ {'BẬT' if use_hour else 'TẮT'}: alpha={search.best_params_['ridge__alpha']}, "
              f"MAE kiểm định chéo (trung bình các h) = {cv_mae:.4f}")
        if best is None or cv_mae < best["cv_mae"]:
            best = {"use_hour": use_hour, "alpha": search.best_params_["ridge__alpha"], "cv_mae": cv_mae}
    return best


def evaluate(y_true, y_pred, x):
    """Chỉ số theo từng h trên tập test, so với 2 baseline."""
    rows = {}
    for i, hz in enumerate(config.HORIZONS):
        yt, yp = y_true.iloc[:, i].to_numpy(), y_pred[:, i]
        res = yt - yp
        trend = hz * x["d15"].to_numpy() / 15          # kéo dài độ dốc 15 phút gần nhất
        mae, base = float(np.mean(np.abs(res))), float(np.mean(np.abs(yt)))   # giữ nguyên = dự đoán ΔT 0
        rows[hz] = {
            "mae": round(mae, 4),
            "rmse": round(float(np.sqrt(np.mean(res ** 2))), 4),
            "baselineMae": round(base, 4),
            "trendMae": round(float(np.mean(np.abs(yt - trend))), 4),
            "skill": round(1 - mae / base, 4) if base > 0 else 0.0,
            "sigma": round(float(np.std(res)), 4),
        }
    return rows


def print_table(metrics):
    print("\n  h  |  MAE   RMSE  | giữ nguyên  xu hướng | skill  | σ")
    print(" ----+--------------+----------------------+--------+------")
    for hz, m in metrics.items():
        print(f" {hz:>3}' | {m['mae']:.3f}  {m['rmse']:.3f} |   {m['baselineMae']:.3f}      {m['trendMae']:.3f}  "
              f"| {m['skill'] * 100:+5.1f}% | {m['sigma']:.3f}")
    print()


def coefficients(pipe, names, horizon_index):
    """Hệ số theo đơn vị gốc (°C thay đổi trên 1 đơn vị đặc trưng) để đọc/giải thích."""
    ridge, scale = pipe.named_steps["ridge"], pipe.named_steps["scale"]
    coef = ridge.coef_[horizon_index] / scale.scale_
    return {n: round(float(c), 5) for n, c in zip(names, coef)}


def main():
    ap = argparse.ArgumentParser(description="Train model dự báo nhiệt độ NC-11")
    ap.add_argument("--source", choices=["csv", "mongo", "both"], default="csv")
    ap.add_argument("--hour", choices=["auto", "on", "off"], default="auto",
                    help="có dùng đặc trưng giờ trong ngày không (auto = chọn bằng kiểm định chéo)")
    args = ap.parse_args()

    g = to_minute_grid(load_source(args.source))
    if g.empty:
        raise SystemExit("[NC-11] Không có dữ liệu để train.")
    print(f"[NC-11] Lưới 1 phút: {describe(g)}")

    best = select_model(g, args.hour)
    x, y = make_dataset(g, best["use_hour"])
    if len(x) < config.MIN_SAMPLES:
        raise SystemExit(f"[NC-11] Chỉ có {len(x)} mẫu (< {config.MIN_SAMPLES}), cần gom thêm dữ liệu.")
    is_train, is_test, cutoff = time_split(x.index)
    print(f"[NC-11] Mẫu: train {int(is_train.sum())}, test {int(is_test.sum())}, mốc cắt {cutoff:%d/%m %H:%M} UTC")

    pipe = new_pipeline(best["alpha"]).fit(x[is_train], y[is_train])
    metrics = evaluate(y[is_test], pipe.predict(x[is_test]), x[is_test])
    print_table(metrics)

    # Model chạy thật: train lại trên TOÀN BỘ dữ liệu (chỉ số ở trên vẫn là của tập test giữ riêng)
    names = feature_names(best["use_hour"])
    final = new_pipeline(best["alpha"]).fit(x, y)
    trained_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    config.MODEL_DIR.mkdir(exist_ok=True)
    joblib.dump({"pipeline": final, "features": names, "use_hour": best["use_hour"],
                 "horizons": config.HORIZONS, "version": trained_at}, config.MODEL_PATH)

    m30 = metrics[max(config.HORIZONS)]
    meta = {
        "version": trained_at,
        "source": args.source,
        "dataRange": [g.index[0].isoformat(), g.index[-1].isoformat()],
        "nSamples": {"train": int(is_train.sum()), "test": int(is_test.sum()), "final": len(x)},
        "features": names,
        "useHourFeatures": best["use_hour"],
        "alpha": best["alpha"],
        "cvMae": round(best["cv_mae"], 4),
        "horizons": {str(hz): m for hz, m in metrics.items()},
        "summary": {"mae30": m30["mae"], "baselineMae30": m30["baselineMae"], "skill30": m30["skill"],
                    "betterThanBaseline": m30["skill"] > 0},
        "coefficients30": coefficients(final, names, len(config.HORIZONS) - 1),
    }
    config.META_PATH.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    verdict = "TỐT HƠN" if m30["skill"] > 0 else "KHÔNG tốt hơn"
    print(f"[NC-11] h=30': MAE {m30['mae']:.3f}°C so với giữ nguyên {m30['baselineMae']:.3f}°C → model {verdict} baseline")
    print(f"[NC-11] Đã lưu {config.MODEL_PATH.name} và {config.META_PATH.name} (phiên bản {trained_at})")


if __name__ == "__main__":
    main()
