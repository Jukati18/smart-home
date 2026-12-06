# NC-11 (Tùng): phát hiện bất thường – lớp luật vật lý (lỗi cảm biến) + lớp thống kê (phần dư so với dự báo)
# detect() chỉ trả kết quả; record() ghi vào collection anomalies, có chống báo trùng (cooldown) và đóng khi hết
from datetime import timedelta

import config


def _fmt(v):
    return f"{v:.1f}".replace(".", ",")


def _residual(db, g, t, sigma30):
    """|thật - dự báo 30' trước| > K·σ trong CONSECUTIVE phút liền."""
    if not sigma30:
        return None
    targets = [t - timedelta(minutes=i) for i in range(config.CONSECUTIVE)]
    bases = [x - timedelta(minutes=max(config.HORIZONS)) for x in targets]
    docs = {d["ts"]: d for d in db.forecasts.find({"ts": {"$in": bases}}, {"ts": 1, "points": 1})}
    res = []
    for target, base in zip(targets, bases):
        doc = docs.get(base)
        actual = g["temperature"].get(target)
        if doc is None or actual is None or actual != actual:      # actual != actual: NaN
            return None
        predicted = next(p["predicted"] for p in doc["points"] if p["h"] == max(config.HORIZONS))
        res.append((actual - predicted, actual, predicted))
    if not all(abs(r) > config.RESIDUAL_K * sigma30 for r, _, _ in res):
        return None
    r, actual, predicted = res[0]
    word = "tăng" if r > 0 else "giảm"
    return {
        "severity": "critical" if abs(r) > config.RESIDUAL_CRITICAL_K * sigma30 else "warning",
        "value": round(float(actual), 1), "expected": round(float(predicted), 1),
        "message": f"Nhiệt độ {word} nhanh bất thường: {_fmt(actual)}°C (dự báo {_fmt(predicted)}°C)",
    }


def _rate(t_series):
    """z-score của ΔT 1 phút so với 60 phút trước đó > RATE_Z trong CONSECUTIVE phút liền."""
    d = t_series.diff()
    k = config.CONSECUTIVE
    hist = d.iloc[-(60 + k):-k].dropna()
    last = d.iloc[-k:]
    if len(hist) < 30 or last.isna().any():
        return None
    std = max(float(hist.std()), config.RATE_MIN_STD)
    z = (last - hist.mean()) / std
    if not (z.abs() > config.RATE_Z).all():
        return None
    word = "tăng" if last.iloc[-1] > 0 else "giảm"
    return {"severity": "warning", "value": round(float(t_series.iloc[-1]), 1), "expected": None,
            "message": f"Nhiệt độ {word} đột ngột {_fmt(abs(float(last.sum())))}°C trong {k} phút"}


def detect(db, g, sigma30):
    """g: lưới 1 phút gần nhất (index UTC). Trả {mã: thông tin | None} cho mọi mã."""
    t = g.index[-1]
    temp, hum = g["temperature"], g["humidity"]
    v, h = float(temp.iloc[-1]), float(hum.iloc[-1])
    found = {}

    lo_t, hi_t = config.VALID_T
    lo_h, hi_h = config.VALID_H
    out = not (lo_t <= v <= hi_t) or not (lo_h <= h <= hi_h)
    found["out_of_range"] = {"severity": "critical", "value": v, "expected": None,
                             "message": f"Giá trị cảm biến vô lý: {_fmt(v)}°C, {_fmt(h)}% (kiểm tra DHT22)"} if out else None

    jump = float(temp.iloc[-1] - temp.iloc[-2]) if len(temp) >= 2 else 0.0
    found["spike"] = {"severity": "warning", "value": v, "expected": None,
                      "message": f"Nhiệt độ nhảy {_fmt(jump)}°C trong 1 phút (lỗi đọc cảm biến hoặc thay đổi đột ngột)"} \
        if abs(jump) > config.SPIKE_C and not out else None  # đã báo out_of_range thì thôi

    tail = g.iloc[-(config.STUCK_MIN + 1):]
    stuck = (len(tail) == config.STUCK_MIN + 1 and not tail.isna().any(axis=None)
             and tail["temperature"].nunique() == 1 and tail["humidity"].nunique() == 1)
    found["stuck"] = {"severity": "warning", "value": v, "expected": None,
                      "message": f"Cảm biến không đổi giá trị suốt {config.STUCK_MIN} phút (nghi treo)"} if stuck else None

    found["residual"] = _residual(db, g, t, sigma30)
    found["rate"] = _rate(temp)
    return found


def record(db, found, now, log):
    """Mở bất thường mới (nếu không trong cooldown), đóng bất thường đã hết. Trả số bất thường mới."""
    col = db.anomalies
    created = 0
    # Sau 1 bất thường khác (spike…), các dự báo trong WINDOW + 30 phút kế tiếp đều dựng từ dữ liệu nhiễu,
    # so phần dư với chúng chỉ sinh báo động giả (đã gặp khi thử: báo "giảm nhanh" sau một cú nhảy)
    suppress = timedelta(minutes=config.WINDOW + max(config.HORIZONS))
    for code, info in found.items():
        open_doc = col.find_one({"code": code, "endedAt": None})
        if info is None:
            # Chỉ đóng khi đã CLEAR_MIN phút liền không thấy lại (giá trị dao động quanh ngưỡng thì không đóng/mở liên tục)
            if open_doc and open_doc["lastSeen"] <= now - timedelta(minutes=config.CLEAR_MIN):
                col.update_one({"_id": open_doc["_id"]}, {"$set": {"endedAt": open_doc["lastSeen"]}})
            continue
        if open_doc:
            col.update_one({"_id": open_doc["_id"]}, {"$set": {"lastSeen": now}})
            continue                                   # đang bất thường, đã báo rồi
        if code == "residual" and col.find_one({"code": {"$ne": "residual"}, "ts": {"$gt": now - suppress}}):
            continue                                   # dự báo đang chấm được dựng từ đoạn dữ liệu có bất thường khác
        last = col.find_one({"code": code}, sort=[("ts", -1)])
        if last and last["ts"] > now - timedelta(minutes=config.COOLDOWN_MIN):
            continue                                   # vừa báo cùng loại chưa quá 30 phút
        col.insert_one({"ts": now, "code": code, **info, "lastSeen": now, "endedAt": None, "notified": False})
        log(f"BẤT THƯỜNG [{code}] {info['message']}")
        created += 1
    return created
