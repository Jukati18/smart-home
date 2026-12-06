// CB-03 (K' Vớn): REST API điều khiển & hiệu chuẩn rèm cuộn
import { Router } from "express";

export function createCurtainRouter({ curtainService, requireAuth }) {
    if (!curtainService || !requireAuth) {
        throw new Error("createCurtainRouter requires curtainService and requireAuth");
    }

    const router = Router();

    router.get("/curtain", requireAuth, (req, res) => {
        return res.json(curtainService.getStatus());
    });

    router.post("/curtain", requireAuth, (req, res) => {
        try {
            const result = curtainService.setCurtain(req.body?.percent, { source: "Website" });
            return res.json(result);
        } catch (err) {
            return res.status(err.status || 500).json({ error: err.message });
        }
    });

    router.post("/curtain/calibrate", requireAuth, (req, res) => {
        try {
            const result = curtainService.calibrateCurtain(req.body, { source: "Website" });
            return res.json(result);
        } catch (err) {
            return res.status(err.status || 500).json({ error: err.message });
        }
    });

    return router;
}
