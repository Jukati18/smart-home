// NC-09 (K' Vớn): REST API đăng ký, đăng nhập, mã mời và quản lý tài khoản
import { Router } from "express";
import { MEMBER_ROLE, OWNER_ROLE, normalizeEmail, sanitizeUser } from "./usersRepo.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_INVITE_TTL_MIN = 30;
const MIN_INVITE_TTL_MIN = 5;
const MAX_INVITE_TTL_MIN = 1440;

export function createAuthRouter({ usersRepo, invitesRepo, otpRepo, otpMailer, authHelpers, getDeviceClaimCode } = {}) {
    if (!usersRepo || !authHelpers) throw new Error("createAuthRouter requires usersRepo and authHelpers");

    const router = Router();
    const { requireAuth, signToken } = authHelpers;

    const resolveClaimCode = () => {
        const raw = typeof getDeviceClaimCode === "function" ? getDeviceClaimCode() : "";
        return typeof raw === "string" ? raw.trim() : "";
    };

    // Kiểm tra quyền đăng ký (Chủ nhà lần đầu cần claimCode nếu có; Thành viên cần inviteCode)
    async function checkRegistrationAccess({ hasOwner, claimCode, inviteCode }) {
        if (!hasOwner) {
            const expectedClaimCode = resolveClaimCode();
            if (expectedClaimCode) {
                if (!claimCode) {
                    return { ok: false, status: 400, error: "Vui lòng nhập mã thiết bị để kích hoạt Chủ nhà" };
                }
                if (claimCode.toUpperCase() !== expectedClaimCode.toUpperCase()) {
                    return { ok: false, status: 403, error: "Mã thiết bị không đúng" };
                }
            }
            return { ok: true };
        }

        if (!invitesRepo) {
            return { ok: false, status: 500, error: "Hệ thống chưa cấu hình mã mời" };
        }
        if (!inviteCode) {
            return { ok: false, status: 400, error: "Vui lòng nhập mã mời từ Chủ nhà" };
        }
        if (typeof invitesRepo.isInviteValid === "function") {
            const valid = await invitesRepo.isInviteValid(inviteCode);
            if (!valid) {
                return { ok: false, status: 403, error: "Mã mời không hợp lệ, đã được sử dụng hoặc đã hết hạn" };
            }
        }
        return { ok: true };
    }

    // Cho frontend biết hệ thống đã có Chủ nhà hay chưa để hiển thị ô mã phù hợp
    router.get("/auth/setup-status", async (req, res) => {
        try {
            const hasOwner = await usersRepo.hasUsers();
            const requireClaimCode = !hasOwner && Boolean(resolveClaimCode());
            return res.json({ hasOwner, requireClaimCode, requireEmailOtp: Boolean(otpRepo) });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    router.post("/auth/request-otp", async (req, res) => {
        if (!otpRepo || !otpMailer) {
            return res.status(503).json({ error: "Hệ thống chưa bật xác thực OTP email" });
        }

        const email = normalizeEmail(req.body?.email);
        const claimCode = typeof req.body?.claimCode === "string" ? req.body.claimCode.trim() : "";
        const inviteCode = typeof req.body?.inviteCode === "string" ? req.body.inviteCode.trim() : "";

        if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Email không hợp lệ" });

        try {
            const existing = await usersRepo.findByEmail(email);
            if (existing) return res.status(409).json({ error: "Email đã được sử dụng" });

            const hasOwner = await usersRepo.hasUsers();
            const access = await checkRegistrationAccess({ hasOwner, claimCode, inviteCode });
            if (!access.ok) return res.status(access.status).json({ error: access.error });

            const { code, expiresAt, cooldownSeconds } = await otpRepo.issueOtp(email);
            try {
                const { delivered } = await otpMailer.sendRegisterOtp({ email, code });
                return res.json({ ok: true, delivery: delivered, expiresAt, cooldownSeconds });
            } catch (mailErr) {
                await otpRepo.clearOtp(email).catch((e) => console.error("[NC-09]", e.message));
                console.error("[NC-09] Lỗi gửi email OTP:", mailErr.message);
                return res.status(502).json({ error: "Không gửi được email OTP, vui lòng kiểm tra cấu hình SMTP" });
            }
        } catch (err) {
            return res.status(err.status || 500).json({ error: err.message });
        }
    });

    router.post("/auth/register", async (req, res) => {
        const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
        const email = normalizeEmail(req.body?.email);
        const password = typeof req.body?.password === "string" ? req.body.password : "";
        const claimCode = typeof req.body?.claimCode === "string" ? req.body.claimCode.trim() : "";
        const inviteCode = typeof req.body?.inviteCode === "string" ? req.body.inviteCode.trim() : "";
        const otp = typeof req.body?.otp === "string" ? req.body.otp.trim() : "";

        if (!name) return res.status(400).json({ error: "Vui lòng nhập họ tên" });
        if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Email không hợp lệ" });
        if (password.length < 6) return res.status(400).json({ error: "Mật khẩu phải có ít nhất 6 ký tự" });

        try {
            const existing = await usersRepo.findByEmail(email);
            if (existing) return res.status(409).json({ error: "Email đã được sử dụng" });

            const hasOwner = await usersRepo.hasUsers();
            const access = await checkRegistrationAccess({ hasOwner, claimCode, inviteCode });
            if (!access.ok) return res.status(access.status).json({ error: access.error });

            if (otpRepo) {
                const otpCheck = await otpRepo.verifyAndConsumeOtp(email, otp);
                if (!otpCheck.ok) {
                    return res.status(otpCheck.status).json({ error: otpCheck.error });
                }
            }

            if (!hasOwner) {
                const user = await usersRepo.createUser({ name, email, password, role: OWNER_ROLE });
                return res.status(201).json({ user });
            }

            const consumed = await invitesRepo.consumeInvite(inviteCode, email);
            if (!consumed) {
                return res.status(403).json({ error: "Mã mời không hợp lệ, đã được sử dụng hoặc đã hết hạn" });
            }

            try {
                const user = await usersRepo.createUser({ name, email, password, role: MEMBER_ROLE });
                return res.status(201).json({ user });
            } catch (createErr) {
                // Hoàn lại mã mời nếu bước lưu tài khoản thất bại (ví dụ trùng email)
                await invitesRepo.releaseInvite(inviteCode).catch((e) => console.error("[NC-09]", e.message));
                throw createErr;
            }
        } catch (err) {
            return res.status(err.status || 500).json({ error: err.message });
        }
    });

    router.post("/invites", requireAuth, async (req, res) => {
        if (!invitesRepo) {
            return res.status(500).json({ error: "Hệ thống chưa cấu hình mã mời" });
        }

        let ttlMinutes = DEFAULT_INVITE_TTL_MIN;
        if (req.body?.ttlMinutes !== undefined) {
            const rawTtl = req.body.ttlMinutes;
            if (
                typeof rawTtl !== "number"
                || !Number.isInteger(rawTtl)
                || rawTtl < MIN_INVITE_TTL_MIN
                || rawTtl > MAX_INVITE_TTL_MIN
            ) {
                return res.status(400).json({ error: "Thời hạn mã mời phải là số nguyên từ 5 đến 1440 phút" });
            }
            ttlMinutes = rawTtl;
        }

        try {
            const me = await usersRepo.findById(req.user.id);
            if (!me) return res.status(404).json({ error: "Không tìm thấy tài khoản" });
            if (me.role !== OWNER_ROLE) {
                return res.status(403).json({ error: "Chỉ Chủ nhà mới được tạo mã mời" });
            }

            const invite = await invitesRepo.createInvite({ createdBy: me.id, ttlMinutes });
            return res.status(201).json(invite);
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
