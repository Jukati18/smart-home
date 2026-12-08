// NC-05 (K' Vớn): REST API GET /api/readings?range=1h|24h|7d
import { Router } from "express";
import { RANGE_CONFIG } from "./readingsRepo.js";

// Chỉ ghép đường dự báo 30 phút tới cho tab 1h và 24h (7d mỗi nấc rộng 1 giờ sẽ nén 30 phút vào 1 điểm)
export function createForecastProvider(getLatest) {
    return async function getForecastForChart(range) {
        if (range === "7d" || typeof getLatest !== "function") return [];
        const latest = await getLatest();
        if (!latest || latest.stale || !Array.isArray(latest.points)) return [];
        return latest.points
            .map((p) => ({
                ts: new Date(p.ts).getTime(),
                temperature: p.predicted,
            }))
            .filter((p) => Number.isFinite(p.ts) && typeof p.temperature === "number");
    };
}

export function createReadingsRouter({ readingsRepo, requireAuth, getForecast = async () => [] }) {
    if (!readingsRepo || !requireAuth) {
        throw new Error("createReadingsRouter requires readingsRepo and requireAuth");
    }

    const router = Router();

    router.get("/readings", requireAuth, async (req, res) => {
        const range = typeof req.query.range === "string" && req.query.range ? req.query.range : "24h";
        if (!RANGE_CONFIG[range]) {
            return res.status(400).json({ error: "Tham số range không hợp lệ (chỉ hỗ trợ 1h, 24h, 7d)" });
        }

        try {
            const [items, rawForecast] = await Promise.all([
                readingsRepo.getHistoryReadings(range),
                Promise.resolve(getForecast(range)).catch(() => []),
            ]);
            return res.json({
                range,
                unit: { temperature: "°C", humidity: "%" },
                items,
                forecast: Array.isArray(rawForecast) ? rawForecast : [], // Ghép dự báo 30 phút tới từ NC-11 (Tùng) khi có
            });
        } catch (err) {
            return res.status(err.status || 500).json({ error: err.message });
        }
    });

    return router;
}
