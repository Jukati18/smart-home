// NC-05 (K' Vớn): truy vấn và gom nhóm dữ liệu lịch sử nhiệt độ/độ ẩm từ collection readings
export const RANGE_CONFIG = {
    "1h": { windowMs: 60 * 60 * 1000, bucket: null },
    "24h": { windowMs: 24 * 60 * 60 * 1000, bucket: { unit: "minute", binSize: 10 } },
    "7d": { windowMs: 7 * 24 * 60 * 60 * 1000, bucket: { unit: "hour", binSize: 1 } },
};

export function buildReadingsPipeline(range, now = Date.now()) {
    const cfg = RANGE_CONFIG[range];
    if (!cfg) {
        const err = new Error("Khoảng thời gian không hợp lệ (chỉ hỗ trợ 1h, 24h, 7d)");
        err.status = 400;
        throw err;
    }

    const from = new Date(now - cfg.windowMs);
    const to = new Date(now);
    const pipeline = [{ $match: { ts: { $gte: from, $lte: to } } }];

    // Gom nhóm ở Backend theo khoảng thời gian để tránh trả quá nhiều điểm cho Chart.js
    if (cfg.bucket) {
        pipeline.push(
            {
                $group: {
                    _id: {
                        $dateTrunc: {
                            date: "$ts",
                            unit: cfg.bucket.unit,
                            binSize: cfg.bucket.binSize,
                        },
                    },
                    temperature: { $avg: "$temperature" },
                    humidity: { $avg: "$humidity" },
                },
            },
            { $project: { _id: 0, ts: "$_id", temperature: 1, humidity: 1 } }
        );
    } else {
        pipeline.push({ $project: { _id: 0, ts: 1, temperature: 1, humidity: 1 } });
    }

    pipeline.push({ $sort: { ts: 1 } });
    return pipeline;
}

export function createReadingsRepo({ getDb, nowFn = () => Date.now() } = {}) {
    if (typeof getDb !== "function") throw new Error("readingsRepo requires getDb()");

    async function getHistoryReadings(range = "24h") {
        const pipeline = buildReadingsPipeline(range, nowFn());
        const rows = await getDb().collection("readings").aggregate(pipeline).toArray();

        return rows
            .map((r) => ({
                ts: new Date(r.ts).getTime(),
                temperature: typeof r.temperature === "number" ? +r.temperature.toFixed(1) : null,
                humidity: typeof r.humidity === "number" ? +r.humidity.toFixed(1) : null,
            }))
            .sort((a, b) => a.ts - b.ts);
    }

    return { getHistoryReadings };
}
