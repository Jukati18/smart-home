// NC-02 (Viet): REST API for the away-mode switch
//   GET /api/presence/auto-off  -> { enabled: true|false }
//   PUT /api/presence/auto-off  body { enabled: true|false }
import { Router } from "express";
import { isAutoOff, setAutoOff } from "./motionHandler.js";
import { requireAuth } from "../NC-09_tai-khoan/index.js"; // NC-09 (K' Vớn)

const router = Router();
router.use(requireAuth); // NC-09 (K' Vớn): bảo vệ API công tắc Vắng nhà bằng JWT

router.get("/auto-off", (req, res) => res.json({ enabled: isAutoOff() }));
router.put("/auto-off", (req, res) => {
    // Validate input: only a real boolean is accepted
    if (typeof req.body.enabled !== "boolean") return res.status(400).json({ error: "enabled must be boolean" });
    setAutoOff(req.body.enabled);
    res.json({ enabled: isAutoOff() });
});
export default router;