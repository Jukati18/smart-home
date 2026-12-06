// NC-09 (K' Vớn): REST API đăng ký, đăng nhập và quản lý tài khoản
import { Router } from "express";
import { normalizeEmail, sanitizeUser } from "./usersRepo.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createAuthRouter({ usersRepo, authHelpers }) {
    if (!usersRepo || !authHelpers) throw new Error("createAuthRouter requires usersRepo and authHelpers");

    const router = Router();
    const { requireAuth, signToken } = authHelpers;

    router.post("/auth/register", async (req, res) => {
        const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
        const email = normalizeEmail(req.body?.email);
        const password = typeof req.body?.password === "string" ? req.body.password : "";

        if (!name) return res.status(400).json({ error: "Vui lòng nhập họ tên" });
        if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Email không hợp lệ" });
        if (password.length < 6) return res.status(400).json({ error: "Mật khẩu phải có ít nhất 6 ký tự" });

        try {
            const user = await usersRepo.createUser({ name, email, password });
            return res.status(201).json({ user });
        } catch (err) {
            return res.status(err.status || 500).json({ error: err.message });
        }
    });

    router.post("/auth/login", async (req, res) => {
        const email = normalizeEmail(req.body?.email);
        const password = typeof req.body?.password === "string" ? req.body.password : "";

        if (!EMAIL_RE.test(email) || !password) {
            return res.status(400).json({ error: "Vui lòng nhập đầy đủ email và mật khẩu" });
        }

        try {
            const doc = await usersRepo.findByEmail(email);
            const ok = doc && (await usersRepo.verifyPassword(password, doc.passwordHash));
            if (!ok) return res.status(401).json({ error: "Email hoặc mật khẩu không đúng" });

            const user = sanitizeUser(doc);
            const token = signToken(user);
            return res.json({ token, user });
        } catch (err) {
            return res.status(err.status || 500).json({ error: err.message });
        }
    });

    router.get("/me", requireAuth, async (req, res) => {
        try {
            const user = await usersRepo.findById(req.user.id);
            if (!user) return res.status(404).json({ error: "Không tìm thấy tài khoản" });
            return res.json({ user });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    router.put("/me", requireAuth, async (req, res) => {
        const patch = {};
        if (req.body?.name !== undefined) {
            const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
            if (!name) return res.status(400).json({ error: "Họ tên không được để trống" });
            patch.name = name;
        }
        if (req.body?.email !== undefined) {
            const email = normalizeEmail(req.body.email);
            if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Email không hợp lệ" });
            patch.email = email;
        }
        if (Object.keys(patch).length === 0) {
            return res.status(400).json({ error: "Không có thông tin cần cập nhật" });
        }

        try {
            const user = await usersRepo.updateProfile(req.user.id, patch);
            if (!user) return res.status(404).json({ error: "Không tìm thấy tài khoản" });
            return res.json({ user });
        } catch (err) {
            return res.status(err.status || 500).json({ error: err.message });
        }
    });

    router.put("/me/password", requireAuth, async (req, res) => {
        const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
        const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";

        if (!currentPassword) return res.status(400).json({ error: "Vui lòng nhập mật khẩu hiện tại" });
        if (newPassword.length < 6) return res.status(400).json({ error: "Mật khẩu mới phải có ít nhất 6 ký tự" });

        try {
            await usersRepo.updatePassword(req.user.id, currentPassword, newPassword);
            return res.json({ ok: true });
        } catch (err) {
            return res.status(err.status || 500).json({ error: err.message });
        }
    });

    return router;
}
