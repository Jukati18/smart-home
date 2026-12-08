// NC-09 (K' Vớn): quản lý mã OTP xác thực email đăng ký trên MongoDB (collection email_otps)
import crypto from "crypto";
import { normalizeEmail } from "./usersRepo.js";

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const OTP_RE = /^\d{6}$/;

function httpError(status, message) {
    const err = new Error(message);
    err.status = status;
    return err;
}

function hashOtp(email, code) {
    return crypto.createHash("sha256").update(`${email}:${code}`).digest("hex");
}

function safeHashEqual(a, b) {
    const bufA = Buffer.from(String(a || ""), "utf8");
    const bufB = Buffer.from(String(b || ""), "utf8");
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

export function createOtpRepo({
    getDb,
    ttlMs = OTP_TTL_MS,
    cooldownMs = RESEND_COOLDOWN_MS,
    maxAttempts = MAX_ATTEMPTS,
} = {}) {
    if (typeof getDb !== "function") throw new Error("otpRepo requires getDb()");

    let indexPromise = null;
    const col = () => getDb().collection("email_otps");

    async function ensureIndex() {
        if (!indexPromise) {
            indexPromise = Promise.all([
                col().createIndex({ email: 1 }, { unique: true }),
                col().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
            ]).catch((err) => {
                indexPromise = null;
                throw err;
            });
        }
        return indexPromise;
    }

    async function issueOtp(email) {
        await ensureIndex();
        const normalized = normalizeEmail(email);
        const now = new Date();
        const existing = await col().findOne({ email: normalized });

        if (existing?.lastSentAt) {
            const elapsed = now.getTime() - new Date(existing.lastSentAt).getTime();
            if (elapsed < cooldownMs) {
                const waitSec = Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000));
                throw httpError(429, `Vui lòng chờ ${waitSec} giây trước khi gửi lại mã OTP`);
            }
        }

        const code = String(crypto.randomInt(100000, 1000000));
        const expiresAt = new Date(now.getTime() + ttlMs);
        await col().updateOne(
            { email: normalized },
            {
                $set: {
                    email: normalized,
                    codeHash: hashOtp(normalized, code),
                    attempts: 0,
                    lastSentAt: now,
                    expiresAt,
                },
            },
            { upsert: true }
        );

        return { code, expiresAt, cooldownSeconds: Math.round(cooldownMs / 1000) };
    }

    async function verifyAndConsumeOtp(email, rawCode) {
        await ensureIndex();
        const normalized = normalizeEmail(email);
        const code = typeof rawCode === "string" ? rawCode.trim() : "";
        if (!OTP_RE.test(code)) {
            return { ok: false, status: 400, error: "Mã OTP phải gồm đúng 6 chữ số" };
        }

        const doc = await col().findOne({ email: normalized });
        const now = new Date();
        if (!doc || new Date(doc.expiresAt) <= now) {
            return { ok: false, status: 400, error: "Mã OTP không tồn tại hoặc đã hết hạn, vui lòng gửi lại mã mới" };
        }
        if ((doc.attempts || 0) >= maxAttempts) {
            return { ok: false, status: 429, error: "Bạn đã nhập sai OTP quá 5 lần, vui lòng gửi lại mã mới" };
        }

        const matched = safeHashEqual(hashOtp(normalized, code), doc.codeHash);
        if (!matched) {
            await col().updateOne({ _id: doc._id }, { $inc: { attempts: 1 } });
            return { ok: false, status: 400, error: "Mã OTP không đúng" };
        }

        await col().deleteOne({ _id: doc._id });
        return { ok: true };
    }

    async function clearOtp(email) {
        const normalized = normalizeEmail(email);
        if (!normalized) return;
        await col().deleteOne({ email: normalized });
    }

    return {
        ensureIndex,
        issueOtp,
        verifyAndConsumeOtp,
        clearOtp,
    };
}
