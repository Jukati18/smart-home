// NC-08 (Tùng): hồ sơ cá nhân hoá của chatbot (collection user_profiles + room_habits)
//   preferences: sở thích người dùng TỰ NÓI RA (chỉ các khóa trong PREFERENCES)
//   memories:    ghi chú tự do, tối đa MAX_MEMORIES dòng
//   habits:      thói quen của PHÒNG do habitAnalyzer.js tính (events chưa có userId nên không tách theo người)
import crypto from "node:crypto";
import { getDb } from "../../db/mongo.js";

const MAX_MEMORIES = 30;
const MAX_MEMORY_LENGTH = 100;

const profiles = () => getDb().collection("user_profiles");
const habitsCol = () => getDb().collection("room_habits");

const isNumberIn = (min, max) => (v) => Number.isFinite(v) && v >= min && v <= max;

// Danh sách khóa được phép lưu. toValue: đổi giá trị nhận được (chữ từ Gemini hoặc số từ web) về đúng kiểu
export const PREFERENCES = {
    addressAs: {
        label: "Cách xưng hô",
        toValue: (v) => String(v).trim(),
        isValid: (v) => v.length >= 1 && v.length <= 20,
        hint: "1–20 ký tự",
    },
    replyStyle: {
        label: "Kiểu trả lời",
        toValue: (v) => String(v).trim().toLowerCase(),
        isValid: (v) => v === "ngắn" || v === "chi tiết",
        hint: "\"ngắn\" hoặc \"chi tiết\"",
    },
    comfortTempMin: {
        label: "Nhiệt độ thoải mái thấp nhất (°C)",
        toValue: Number,
        isValid: isNumberIn(16, 35),
        hint: "số từ 16 đến 35",
    },
    comfortTempMax: {
        label: "Nhiệt độ thoải mái cao nhất (°C)",
        toValue: Number,
        isValid: isNumberIn(16, 35),
        hint: "số từ 16 đến 35",
    },
    preferredCurtain: {
        label: "Độ mở rèm ưa thích (%)",
        toValue: Number,
        isValid: (v) => Number.isInteger(v) && v >= 0 && v <= 100,
        hint: "số nguyên từ 0 đến 100",
    },
};

export async function getProfile(userId) {
    const [doc, habits] = await Promise.all([profiles().findOne({ _id: userId }), habitsCol().findOne({ _id: "room" })]);
    return {
        preferences: doc?.preferences ?? {},
        memories: doc?.memories ?? [],
        habits: habits ?? null,
    };
}

// value null hoặc "" = xóa sở thích đó. Trả { ok, value } hoặc { ok: false, error }
export async function setPreference(userId, key, rawValue) {
    const rule = PREFERENCES[key];
    if (!rule) return { ok: false, error: `Không có sở thích "${key}"` };

    if (rawValue === null || rawValue === undefined || rawValue === "") {
        await profiles().updateOne({ _id: userId }, { $unset: { [`preferences.${key}`]: "" }, $set: { updatedAt: new Date() } });
        return { ok: true, value: null };
    }

    const value = rule.toValue(rawValue);
    if (!rule.isValid(value)) return { ok: false, error: `${rule.label} phải là ${rule.hint}` };

    // Khoảng nhiệt độ phải hợp lý: thấp nhất < cao nhất
    if (key === "comfortTempMin" || key === "comfortTempMax") {
        const { preferences } = await getProfile(userId);
        const min = key === "comfortTempMin" ? value : preferences.comfortTempMin;
        const max = key === "comfortTempMax" ? value : preferences.comfortTempMax;
        if (min !== undefined && max !== undefined && min >= max) {
            return { ok: false, error: `Nhiệt độ thấp nhất (${min}) phải nhỏ hơn cao nhất (${max})` };
        }
    }

    await profiles().updateOne(
        { _id: userId },
        { $set: { [`preferences.${key}`]: value, updatedAt: new Date() } },
        { upsert: true },
    );
    return { ok: true, value };
}

export async function addMemory(userId, rawText, source = "chat") {
    const text = String(rawText ?? "").trim();
    if (!text) return { ok: false, error: "Nội dung ghi nhớ trống" };
    if (text.length > MAX_MEMORY_LENGTH) return { ok: false, error: `Ghi nhớ tối đa ${MAX_MEMORY_LENGTH} ký tự` };

    const { memories } = await getProfile(userId);
    const existing = memories.find((m) => m.text.toLowerCase() === text.toLowerCase());
    if (existing) return { ok: true, memory: existing, duplicate: true }; // đã nhớ rồi, không lưu trùng
    if (memories.length >= MAX_MEMORIES) {
        return { ok: false, error: `Đã đủ ${MAX_MEMORIES} ghi nhớ, hãy xóa bớt ở tab "Trợ lý nhớ gì về bạn"` };
    }

    const memory = { id: "m" + crypto.randomUUID().slice(0, 8), text, source, createdAt: new Date() };
    await profiles().updateOne(
        { _id: userId },
        { $push: { memories: memory }, $set: { updatedAt: new Date() } },
        { upsert: true },
    );
    return { ok: true, memory };
}

export async function removeMemory(userId, id) {
    const r = await profiles().updateOne({ _id: userId }, { $pull: { memories: { id } }, $set: { updatedAt: new Date() } });
    return r.modifiedCount > 0;
}

export async function clearMemories(userId) {
    await profiles().updateOne({ _id: userId }, { $set: { memories: [], updatedAt: new Date() } });
}

// Chỉ habitAnalyzer.js gọi
export async function saveRoomHabits(habits) {
    await habitsCol().replaceOne({ _id: "room" }, { ...habits, updatedAt: new Date() }, { upsert: true });
}
