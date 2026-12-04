// NC-09 (K' Vớn): truy xuất collection users trên MongoDB Atlas và băm mật khẩu bằng bcryptjs
import bcrypt from "bcryptjs";
import { ObjectId } from "mongodb";

export function normalizeEmail(email) {
    return typeof email === "string" ? email.trim().toLowerCase() : "";
}

// Loại bỏ passwordHash trước khi trả thông tin người dùng ra ngoài
export function sanitizeUser(doc) {
    if (!doc) return null;
    return {
        id: String(doc._id),
        name: doc.name,
        email: doc.email,
        role: doc.role || "Chủ nhà",
        createdAt: doc.createdAt ?? null,
    };
}

function httpError(status, message) {
    const err = new Error(message);
    err.status = status;
    return err;
}

// Chuyển chuỗi hex 24 ký tự sang ObjectId cho MongoDB thật, giữ nguyên ID chuỗi trong mock test
function toDbId(id) {
    return typeof id === "string" && /^[a-f\d]{24}$/i.test(id) ? new ObjectId(id) : id;
}

export function createUsersRepo({ getDb, saltRounds = 10 } = {}) {
    if (typeof getDb !== "function") throw new Error("usersRepo requires getDb()");

    let indexPromise = null;
    const col = () => getDb().collection("users");

    // Tạo unique index trên email một lần trước khi ghi dữ liệu
    async function ensureIndex() {
        if (!indexPromise) {
            indexPromise = col().createIndex({ email: 1 }, { unique: true }).catch((err) => {
                indexPromise = null;
                throw err;
            });
        }
        return indexPromise;
    }

    async function createUser({ name, email, password }) {
        await ensureIndex();
        const normalized = normalizeEmail(email);
        const passwordHash = await bcrypt.hash(password, saltRounds);
        const doc = {
            name: name.trim(),
            email: normalized,
            passwordHash,
            role: "Chủ nhà",
            createdAt: new Date(),
        };
        try {
            const res = await col().insertOne(doc);
            return sanitizeUser({ ...doc, _id: res.insertedId ?? doc._id });
        } catch (err) {
            if (err?.code === 11000) throw httpError(409, "Email đã được sử dụng");
            throw err;
        }
    }

    async function findByEmail(email) {
        const normalized = normalizeEmail(email);
        if (!normalized) return null;
        return col().findOne({ email: normalized });
    }

    async function findById(id) {
        const doc = await col().findOne({ _id: toDbId(id) });
        return sanitizeUser(doc);
    }

    async function verifyPassword(plain, hash) {
        if (!plain || !hash) return false;
        return bcrypt.compare(plain, hash);
    }

    // Chỉ cho phép cập nhật name và email (bỏ qua role, passwordHash)
    async function updateProfile(id, { name, email }) {
        await ensureIndex();
        const updates = {};
        if (typeof name === "string") updates.name = name.trim();
        if (typeof email === "string") updates.email = normalizeEmail(email);

        const dbId = toDbId(id);
        try {
            const res = await col().updateOne({ _id: dbId }, { $set: updates });
            if (res.matchedCount === 0) return null;
            return sanitizeUser(await col().findOne({ _id: dbId }));
        } catch (err) {
            if (err?.code === 11000) throw httpError(409, "Email đã được sử dụng");
            throw err;
        }
    }

    async function updatePassword(id, currentPassword, newPassword) {
        const dbId = toDbId(id);
        const doc = await col().findOne({ _id: dbId });
        if (!doc) throw httpError(404, "Không tìm thấy tài khoản");

        const matched = await verifyPassword(currentPassword, doc.passwordHash);
        if (!matched) throw httpError(400, "Mật khẩu hiện tại không đúng");

        const passwordHash = await bcrypt.hash(newPassword, saltRounds);
        await col().updateOne({ _id: dbId }, { $set: { passwordHash } });
    }

    return {
        ensureIndex,
        createUser,
        findByEmail,
        findById,
        verifyPassword,
        updateProfile,
        updatePassword,
    };
}
