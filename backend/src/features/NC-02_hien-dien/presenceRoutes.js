// NC-02 (Viet): REST API for the away-mode switch
//   GET /api/presence/auto-off  -> { enabled: true|false }
//   PUT /api/presence/auto-off  body { enabled: true|false }
import { Router } from "express";
import { isAutoOff, setAutoOff } from "./motionHandler.js";

const router = Router();
// TODO NC-09 (K' Von): add the JWT check middleware here

router.get("/auto-off", (req, res) => res.json({ enabled: isAutoOff() }));
router.put("/auto-off", (req, res) => {
    // Validate input: only a real boolean is accepted
    if (typeof req.body.enabled !== "boolean") return res.status(400).json({ error: "enabled must be boolean" });
    setAutoOff(req.body.enabled);
    res.json({ enabled: isAutoOff() });
});
export default router;