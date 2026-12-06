// NC-08 (Tùng): REST API hồ sơ cá nhân hoá (gắn tại /api/profile)
//   GET    /api/profile               { preferences, memories, habits, labels }
//   PUT    /api/profile/preferences   body { key, value }   (value null = xóa)
//   DELETE /api/profile/memories/:id
//   DELETE /api/profile/memories      xóa hết ghi nhớ
//   GET    /api/profile/suggestion    { suggestion: { text, command } | null }  (luật đơn giản, không gọi Gemini)
import { Router } from "express";
import { getUserId } from "./userId.js";
import { PREFERENCES, getProfile, setPreference, removeMemory, clearMemories } from "./profileRepo.js";
import { getRoomSnapshot, getSuggestion } from "./chatContext.js";
import { requireAuth } from "../NC-09_tai-khoan/index.js"; // NC-09 (K' Vớn)

const router = Router();
router.use(requireAuth); // NC-09: hồ sơ theo người dùng trong token

const safe = (fn) => (req, res) => fn(req, res).catch((e) => {
    console.error("[NC-08]", e.message);
    res.status(500).json({ error: "Lỗi máy chủ, thử lại sau." });
});

// Nhãn tiếng Việt cho từng sở thích, để giao diện không phải tự khai báo lại
const labels = Object.fromEntries(Object.entries(PREFERENCES).map(([k, v]) => [k, { label: v.label, hint: v.hint }]));

router.get("/", safe(async (req, res) => {
    res.json({ ...(await getProfile(getUserId(req))), labels });
}));

router.put("/preferences", safe(async (req, res) => {
    const { key, value } = req.body ?? {};
    if (typeof key !== "string") return res.status(400).json({ error: "key phải là chuỗi" });
    if (value !== null && typeof value !== "string" && typeof value !== "number") {
        return res.status(400).json({ error: "value phải là chuỗi, số hoặc null" });
    }
    const r = await setPreference(getUserId(req), key, value);
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.json({ ok: true, key, value: r.value });
}));

router.delete("/memories/:id", safe(async (req, res) => {
    if (!(await removeMemory(getUserId(req), req.params.id))) {
        return res.status(404).json({ error: "Không tìm thấy ghi nhớ" });
    }
    res.json({ ok: true });
}));

router.delete("/memories", safe(async (req, res) => {
    await clearMemories(getUserId(req));
    res.json({ ok: true });
}));

router.get("/suggestion", safe(async (req, res) => {
    const profile = await getProfile(getUserId(req));
    res.json({ suggestion: getSuggestion(profile, getRoomSnapshot()) });
}));

export default router;
