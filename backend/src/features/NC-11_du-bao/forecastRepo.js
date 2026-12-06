// NC-11 (Tùng): đọc collection forecasts / anomalies do worker Python (worker/run.py) ghi
// Backend chỉ ĐỌC dự báo; riêng anomaly thì đánh dấu notified sau khi đã ghi sự kiện và gửi WebSocket
import { getDb } from "../../db/mongo.js";

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const STALE_MS = 4 * MIN; // worker chạy mỗi phút; quá 4 phút không có dự báo mới = worker dừng hoặc mất dữ liệu cảm biến
// Khoảng lịch sử và độ rộng mỗi điểm (phút) để 7 ngày không trả về 10.000 điểm
export const HISTORY_RANGES = { "1h": { ms: 60 * MIN, bin: 1 }, "24h": { ms: DAY, bin: 5 }, "7d": { ms: 7 * DAY, bin: 30 } };

const round2 = (x) => (x == null ? null : Math.round(x * 100) / 100);

export async function getLatestForecast() {
    const col = getDb().collection("forecasts");
    const doc = await col.find().sort({ ts: -1 }).limit(1).next();
    if (!doc) return { ts: null, base: null, points: [], model: null, live24h: null, stale: true };

    // Độ chính xác khi chạy thật: so dự báo 30' đã đưa ra trong 24 giờ qua với giá trị thật
    const [live] = await col.aggregate([
        { $match: { ts: { $gte: new Date(Date.now() - DAY) }, error30: { $exists: true } } },
        {
            $group: {
                _id: null, n: { $sum: 1 },
                mae: { $avg: { $abs: "$error30" } }, baselineMae: { $avg: { $abs: "$persistError30" } },
            },
        },
    ]).toArray();

    return {
        ts: doc.ts,
        base: doc.base,
        points: doc.points.map(({ h, ts, predicted, low, high }) => ({ h, ts, predicted, low, high })),
        model: doc.model,
        live24h: live ? { n: live.n, mae: round2(live.mae), baselineMae: round2(live.baselineMae) } : null,
        stale: Date.now() - doc.ts.getTime() > STALE_MS,
    };
}

// Dự báo 30' đã đưa ra so với thực tế, theo thời điểm đích (ts + 30 phút), gom theo bin phút
export async function getForecastHistory(range) {
    const { ms, bin } = HISTORY_RANGES[range];
    const since = new Date(Date.now() - ms);
    const rows = await getDb().collection("forecasts").aggregate([
        { $match: { ts: { $gte: new Date(since.getTime() - 30 * MIN) } } },
        {
            $project: {
                target: { $dateAdd: { startDate: "$ts", unit: "minute", amount: 30 } },
                predicted: { $arrayElemAt: ["$points.predicted", -1] },
                actual: "$actual30",
            },
        },
        { $match: { target: { $gte: since } } },
        {
            $group: {
                _id: { $dateTrunc: { date: "$target", unit: "minute", binSize: bin } },
                predicted30: { $avg: "$predicted" }, actual30: { $avg: "$actual" }, // $avg bỏ qua giá trị thiếu
            },
        },
        { $sort: { _id: 1 } },
    ]).toArray();
    return rows.map((r) => ({ ts: r._id, predicted30: round2(r.predicted30), actual30: round2(r.actual30) }));
}

export async function getAnomalies(limit) {
    const rows = await getDb().collection("anomalies").find().sort({ ts: -1 }).limit(limit).toArray();
    return rows.map(({ _id, ts, code, severity, value, expected, message, endedAt }) =>
        ({ id: _id, ts, code, severity, value, expected, message, endedAt }));
}

// Lấy 1 anomaly chưa xử lý và đánh dấu luôn (atomic), tránh ghi sự kiện 2 lần
export async function claimUnnotifiedAnomaly() {
    return getDb().collection("anomalies").findOneAndUpdate(
        { notified: false }, { $set: { notified: true } }, { sort: { ts: 1 }, returnDocument: "after" },
    );
}
