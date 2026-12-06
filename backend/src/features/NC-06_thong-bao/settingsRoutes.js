// NC-06 (K' Vớn): REST API GET/PUT /api/settings (bảo vệ bằng requireAuth)
import { Router } from "express";

export function createSettingsRouter({ settingsRepo, requireAuth }) {
    if (!settingsRepo || !requireAuth) {
        throw new Error("createSettingsRouter requires settingsRepo and requireAuth");
    }

    const router = Router();

    router.get("/settings", requireAuth, async (req, res) => {
        try {
            return res.json(await settingsRepo.getSettings());
        } catch (err) {
            return res.status(err.status || 500).json({ error: err.message });
        }
    });

    router.put("/settings", requireAuth, async (req, res) => {
        try {
            const updated = await settingsRepo.updateSettings(req.body);
            return res.json(updated);
        } catch (err) {
            return res.status(err.status || 500).json({ error: err.message });
        }
    });

    return router;
}
