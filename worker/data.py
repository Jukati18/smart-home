# NC-11 (Tùng): nạp dữ liệu (CSV / MongoDB), làm sạch, đưa về lưới 1 phút
import sys
from datetime import datetime, timedelta, timezone

import pandas as pd
from pymongo import MongoClient

import config


def connect_db():
    if not config.MONGODB_URI:
        sys.exit("[NC-11] Thiếu MONGODB_URI (đặt trong worker/.env hoặc backend/.env).")
    # tz_aware=True: datetime đọc ra có múi giờ UTC, tránh nhầm giờ
    client = MongoClient(config.MONGODB_URI, tz_aware=True, serverSelectionTimeoutMS=10000)
    return client[config.MONGODB_DB]


def load_csv(data_dir=config.DATA_DIR):
    """Gộp các file sensor_logs_rows*.csv, bỏ dòng trùng id (các file chồng lên nhau)."""
    files = sorted(data_dir.glob("sensor_logs_rows*.csv"))
    if not files:
        sys.exit(f"[NC-11] Không tìm thấy file CSV nào trong {data_dir}.")
    df = pd.concat([pd.read_csv(f) for f in files]).drop_duplicates("id")
    df["ts"] = pd.to_datetime(df["recorded_at"], utc=True, format="ISO8601")
    return df[["ts", "temperature", "humidity"]].sort_values("ts").reset_index(drop=True)


def load_mongo(db, since=None, until=None):
    """Đọc readings (trung bình 1 phút). Bỏ dữ liệu seed của NC-08."""
    query = {"meta.sensor": {"$ne": "seed"}}
    if since or until:
        query["ts"] = {}
        if since:
            query["ts"]["$gte"] = since
        if until:
            query["ts"]["$lte"] = until
    rows = list(db.readings.find(query, {"_id": 0, "ts": 1, "temperature": 1, "humidity": 1}).sort("ts", 1))
    df = pd.DataFrame(rows, columns=["ts", "temperature", "humidity"])
    df["ts"] = pd.to_datetime(df["ts"], utc=True)
    return df


def load_recent(db, minutes, now=None):
    now = now or datetime.now(timezone.utc)
    return load_mongo(db, since=now - timedelta(minutes=minutes), until=now)


def clean(df):
    """Bỏ giá trị vô lý (chỉ dùng khi train). Trả (df_sạch, số dòng bị loại)."""
    t, h = df["temperature"], df["humidity"]
    ok = t.between(*config.VALID_T) & h.between(*config.VALID_H)
    ok &= ~(t.diff().abs() > config.MAX_JUMP_CLEAN)
    return df[ok].reset_index(drop=True), int((~ok).sum())


def to_minute_grid(df):
    """Đưa về lưới đều 1 phút (index UTC). Lỗ <= MAX_GAP_FILL phút được nội suy, lỗ dài hơn giữ NaN."""
    if df.empty:
        return pd.DataFrame(columns=["temperature", "humidity"])
    g = df.assign(ts=df["ts"].dt.floor("min")).groupby("ts")[["temperature", "humidity"]].mean()
    g = g.reindex(pd.date_range(g.index[0], g.index[-1], freq="1min"))
    missing = g["temperature"].isna()
    run_id = (missing != missing.shift()).cumsum()           # đánh số các đoạn liên tiếp
    run_len = missing.groupby(run_id).transform("size")
    fillable = missing & (run_len <= config.MAX_GAP_FILL)
    filled = g.interpolate(method="time", limit_area="inside")
    g[fillable] = filled[fillable]
    return g


def describe(g):
    gaps = g["temperature"].isna()
    return (f"{len(g)} phút, từ {g.index[0]:%d/%m %H:%M} đến {g.index[-1]:%d/%m %H:%M} UTC, "
            f"thiếu {int(gaps.sum())} phút")
