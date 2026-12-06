// NC-11 (Tùng): API dự báo và bất thường (dữ liệu do worker Python ghi)
//   GET /api/forecast                       -> dự báo mới nhất 5…30 phút tới
//   GET /api/forecast/history?range=24h     -> dự báo 30' đã đưa ra so với thực tế (1h | 24h | 7d)
//   GET /api/anomalies?limit=20             -> bất thường mới nhất
import { Router } from "express";
import { getLatestForecast, getForecastHistory, getAnomalies, HISTORY_RANGES } from "./forecastRepo.js";
import { requireAuth } from "../NC-09_tai-khoan/index.js"; // NC-09 (K' Vớn)

const router = Router();
router.use(["/forecast", "/anomalies"], requireAuth); // NC-09: chỉ chặn đường dẫn của NC-11 (router gắn ở /api)

router.get("/forecast", async (req, res) => {
    try { res.json(await getLatestForecast()); }
    catch (e) { res.status(500).json({ error: e.message }); }
});

router.get("/forecast/history", async (req, res) => {
    const range = req.query.range ?? "24h";
    if (!HISTORY_RANGES[range]) return res.status(400).json({ error: "range phải là 1h, 24h hoặc 7d" });
    try { res.json(await getForecastHistory(range)); }
    catch (e) { res.status(500).json({ error: e.message }); }
});

router.get("/anomalies", async (req, res) => {
    const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) return res.status(400).json({ error: "limit phải là số nguyên từ 1 đến 50" });
    try { res.json(await getAnomalies(limit)); }
    catch (e) { res.status(500).json({ error: e.message }); }
});

export default router;
