// NC-09 (K' Vớn): quản lý mã mời đăng ký dùng 1 lần trên MongoDB (collection invites)
import crypto from "crypto";

export function normalizeInviteCode(code) {
    return typeof code === "string" ? code.trim().toUpperCase() : "";
}

function generateCode() {
    const raw = crypto.randomBytes(4).toString("hex").toUpperCase();
    return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export function createInvitesRepo({ getDb } = {}) {
    if (typeof getDb !== "function") throw new Error("invitesRepo requires getDb()");

    let indexPromise = null;
    const col = () => getDb().collection("invites");

    // Tạo index unique cho mã mời và TTL index tự dọn mã hết hạn
    async function ensureIndex() {
        if (!indexPromise) {
            indexPromise = Promise.all([
                col().createIndex({ code: 1 }, { unique: true }),
                col().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
            ]).catch((err) => {
                indexPromise = null;
                throw err;
            });
        }
        return indexPromise;
    }

    async function createInvite({ createdBy, ttlMinutes = 30 } = {}) {
        await ensureIndex();
        const now = new Date();
        const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1000);

        // Thử tối đa 3 lần phòng trường hợp cực hiếm trùng mã ngẫu nhiên
        for (let attempt = 0; attempt < 3; attempt++) {
            const code = generateCode();
            try {
                await col().insertOne({
                    code,
                    createdBy: String(createdBy || ""),
                    createdAt: now,
                    expiresAt,
                    usedAt: null,
                    usedBy: null,
                });
                return { code, expiresAt, ttlMinutes };
            } catch (err) {
                if (err?.code === 11000 && attempt < 2) continue;
                throw err;
            }
        }
        throw new Error("Không thể tạo mã mời mới");
    }

    // Kiểm tra mã mời còn hiệu lực mà chưa tiêu thụ (dùng trước khi gửi OTP)
    async function isInviteValid(code) {
        await ensureIndex();
        const normalized = normalizeInviteCode(code);
        if (!normalized) return false;
        const doc = await col().findOne(
            { code: normalized, usedAt: null, expiresAt: { $gt: new Date() } },
            { projection: { _id: 1 } }
        );
        return Boolean(doc);
    }

    // Tiêu thụ mã mời nguyên tử để tránh 2 người dùng cùng lúc 1 mã
    async function consumeInvite(code, usedByEmail) {
        await ensureIndex();
        const normalized = normalizeInviteCode(code);
        if (!normalized) return null;

        const now = new Date();
        const doc = await col().findOneAndUpdate(
            { code: normalized, usedAt: null, expiresAt: { $gt: now } },
            { $set: { usedAt: now, usedBy: String(usedByEmail || "") } },
            { returnDocument: "after" }
        );
        return doc || null;
    }

    // Hoàn lại mã mời nếu bước tạo user sau đó bị lỗi (ví dụ trùng email)
    async function releaseInvite(code) {
        const normalized = normalizeInviteCode(code);
        if (!normalized) return;
        await col().updateOne(
            { code: normalized },
            { $set: { usedAt: null, usedBy: null } }
        );
    }

    return {
        ensureIndex,
        createInvite,
        isInviteValid,
        consumeInvite,
        releaseInvite,
    };
}
