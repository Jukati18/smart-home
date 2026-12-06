# NC-11 (Tùng): worker chạy thật – mỗi phút dự báo 5…30 phút tới, chấm điểm dự báo cũ, phát hiện bất thường
# Chạy: python run.py          (vòng lặp, Ctrl+C để dừng)
#       python run.py --once   (chạy 1 lần rồi thoát, để thử)
import argparse
import json
import time
from datetime import datetime, timedelta, timezone

import joblib
import pandas as pd
from pymongo import ASCENDING, DESCENDING
from pymongo.errors import PyMongoError

import anomaly
import config
from data import connect_db, load_recent, to_minute_grid
from features import build_features

HORIZON_MAX = max(config.HORIZONS)


def log(msg):
    print(f"[NC-11] {datetime.now():%H:%M:%S} {msg}", flush=True)


class Model:
    """Giữ model trong RAM, tự nạp lại khi train.py ghi file mới (so thời gian sửa file)."""

    def __init__(self):
        self.mtime = None
        self.reload()

    def reload(self):
        if not config.MODEL_PATH.exists() or not config.META_PATH.exists():
            raise SystemExit("[NC-11] Chưa có model. Hãy chạy trước: python train.py")
        mtime = config.MODEL_PATH.stat().st_mtime
        if mtime == self.mtime:
            return
        self.bundle = joblib.load(config.MODEL_PATH)
        self.meta = json.loads(config.META_PATH.read_text(encoding="utf-8"))
        self.mtime = mtime
        s = self.meta["summary"]
        log(f"nạp model {self.bundle['version']}: MAE30 {s['mae30']} (giữ nguyên {s['baselineMae30']})")

    def sigma(self, h):
        return self.meta["horizons"][str(h)]["sigma"]

    def info(self):
        return {"version": self.bundle["version"], "trainedAt": self.bundle["version"], **self.meta["summary"]}


def ensure_indexes(db):
    db.forecasts.create_index([("ts", DESCENDING)], unique=True)
    db.forecasts.create_index([("createdAt", ASCENDING)], expireAfterSeconds=config.FORECAST_TTL_DAYS * 86400)
    db.anomalies.create_index([("ts", DESCENDING)])
    db.anomalies.create_index([("notified", ASCENDING)])


def forecast(db, model, g, now):
    """Dự báo từ phút dữ liệu mới nhất t, ghi (upsert) vào forecasts. Trả document hoặc None."""
    x = build_features(g, model.bundle["use_hour"]).iloc[[-1]]
    if x.isna().any(axis=None):
        log("chưa đủ 60 phút dữ liệu liên tục, bỏ qua dự báo")
        return None
    t = g.index[-1].to_pydatetime()
    t0, h0 = float(g["temperature"].iloc[-1]), float(g["humidity"].iloc[-1])
    deltas = model.bundle["pipeline"].predict(x)[0]
    points = []
    for h, d in zip(model.bundle["horizons"], deltas):
        p, band = t0 + float(d), 2 * model.sigma(h)               # dải ±2σ của phần dư trên tập test
        points.append({"h": h, "ts": t + timedelta(minutes=h), "predicted": round(p, 2),
                       "low": round(p - band, 2), "high": round(p + band, 2)})
    doc = {"ts": t, "base": {"temperature": t0, "humidity": h0}, "points": points, "model": model.info()}
    db.forecasts.update_one({"ts": t}, {"$set": doc, "$setOnInsert": {"createdAt": now}}, upsert=True)
    return doc


def score_past(db, latest_t):
    """Điền actual30 / error30 cho các dự báo đã đến hạn (giá trị thật của phút t+30 đã có)."""
    pending = list(db.forecasts.find(
        {"actual30": {"$exists": False},
         "ts": {"$lte": latest_t - timedelta(minutes=HORIZON_MAX), "$gte": latest_t - timedelta(hours=24)}},
        {"ts": 1, "points": 1, "base": 1}))
    if not pending:
        return 0
    targets = [d["ts"] + timedelta(minutes=HORIZON_MAX) for d in pending]
    actual = {r["ts"]: r["temperature"] for r in db.readings.find(
        {"ts": {"$in": targets}, "meta.sensor": {"$ne": "seed"}}, {"ts": 1, "temperature": 1})}
    n = 0
    for d, target in zip(pending, targets):
        if target not in actual:
            continue
        a = actual[target]
        p30 = next(p["predicted"] for p in d["points"] if p["h"] == HORIZON_MAX)
        db.forecasts.update_one({"_id": d["_id"]}, {"$set": {
            "actual30": a,
            "error30": round(a - p30, 2),                          # sai số của model
            "persistError30": round(a - d["base"]["temperature"], 2),  # sai số nếu đoán "giữ nguyên"
        }})
        n += 1
    return n


def tick(db, model, now=None):
    """now: chỉ truyền khi kiểm thử (phát lại dữ liệu cũ); chạy thật thì lấy giờ hiện tại."""
    model.reload()
    now = now or datetime.now(timezone.utc)
    df = load_recent(db, config.WINDOW + HORIZON_MAX + 10, now)
    if df.empty or now - df["ts"].max() > pd.Timedelta(minutes=config.STALE_MIN):
        log(f"không có dữ liệu mới trong {config.STALE_MIN} phút, chờ…")
        return
    g = to_minute_grid(df)
    doc = forecast(db, model, g, now)
    scored = score_past(db, g.index[-1].to_pydatetime())
    found = anomaly.detect(db, g, model.sigma(HORIZON_MAX))
    created = anomaly.record(db, found, now, log)

    t0 = g["temperature"].iloc[-1]
    msg = f"{g.index[-1].tz_convert(config.TZ):%H:%M} {t0:.1f}°C"
    if doc:
        msg += f" → +{HORIZON_MAX}' {doc['points'][-1]['predicted']:.2f}°C"
    if scored:
        msg += f" | chấm {scored} dự báo cũ"
    if created:
        msg += f" | {created} bất thường mới"
    log(msg)


def sleep_to_next_minute(offset=5):
    """Ngủ tới giây thứ 5 của phút kế tiếp (backend ghi phút cũ khi nhận tin đầu tiên của phút mới)."""
    now = time.time()
    time.sleep(60 - now % 60 + offset)


def main():
    ap = argparse.ArgumentParser(description="Worker dự báo NC-11")
    ap.add_argument("--once", action="store_true", help="chạy 1 lần rồi thoát")
    args = ap.parse_args()

    model = Model()
    db = connect_db()
    ensure_indexes(db)
    log(f"bắt đầu (DB {config.MONGODB_DB})")
    while True:
        try:
            tick(db, model)
        except PyMongoError as e:
            log(f"lỗi MongoDB, thử lại ở phút sau: {e}")
        except Exception as e:                        # không để worker chết vì 1 phút lỗi
            log(f"lỗi: {e!r}")
            if args.once:
                raise
        if args.once:
            break
        sleep_to_next_minute()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        log("dừng")
