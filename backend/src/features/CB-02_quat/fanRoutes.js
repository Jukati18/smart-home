// CB-02 (Tùng): REST API quạt
//   GET  /api/fan  -> { on: true|false }
//   POST /api/fan  body { on: true|false }
import { Router } from "express";
import { isFanOn, setFan } from "./fanService.js";

const router = Router();
// TODO NC-09 (K' Vớn): thêm middleware kiểm tra JWT

router.get("/", (req, res) => res.json({ on: isFanOn() }));

router.post("/", async (req, res) => {
    if (typeof req.body?.on !== "boolean") return res.status(400).json({ error: "on must be boolean" });
    try { res.json({ on: await setFan(req.body.on, "Website") }); }
    catch (e) { res.status(503).json({ error: e.message }); } // 503: broker chưa sẵn sàng
});

export default router;
