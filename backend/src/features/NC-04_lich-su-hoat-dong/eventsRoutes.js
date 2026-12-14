// NC-04 (Việt): các đường API cho frontend
//   GET /api/events?page=1&limit=10  -> bảng nhật ký
//   GET /api/summary/today           -> thẻ "Tổng quan hôm nay"
import { Router } from "express";
import { getEvents, getTodaySummary } from "./eventsRepo.js";
import { requireAuth } from "../NC-09_tai-khoan/index.js"; // NC-09 (K' Vớn)

const router = Router();
router.use(["/events", "/summary"], requireAuth); // chỉ chặn đường của NC-04 (router gắn ở /api)

router.get("/events", async (req, res) => {
    try {
        // Ép về số và chặn giá trị bậy (page >= 1, limit từ 1 đến 50)
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 10));
        res.json(await getEvents(page, limit));
    } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get("/summary/today", async (req, res) => {
    try { res.json(await getTodaySummary()); }
    catch (e) { res.status(500).json({ error: e.message }); }
});

export default router;
