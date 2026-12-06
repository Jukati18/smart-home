// NC-06 (K' Vớn): lưu/đọc 1 bản ghi settings dùng chung toàn hệ thống (_id: "global") trên MongoDB Atlas
export const GLOBAL_SETTINGS_ID = "global";

export const DEFAULT_SETTINGS = {
    tempThreshold: 35,
    humidityThreshold: 80,
    motionAlert: false,
    telegramChatId: "",
};

function badRequest(message) {
    const err = new Error(message);
    err.status = 400;
    return err;
}

export function validateSettingsPatch(body) {
    if (!body || typeof body !== "object") throw badRequest("Dữ liệu cài đặt không hợp lệ");

    const patch = {};
    if (body.tempThreshold !== undefined) {
        const val = Number(body.tempThreshold);
        if (!Number.isFinite(val) || val < 0 || val > 60) {
            throw badRequest("Ngưỡng nhiệt độ phải nằm trong khoảng 0 đến 60 °C");
        }
        patch.tempThreshold = +val.toFixed(1);
    }
    if (body.humidityThreshold !== undefined) {
        const val = Number(body.humidityThreshold);
        if (!Number.isFinite(val) || val < 0 || val > 100) {
            throw badRequest("Ngưỡng độ ẩm phải nằm trong khoảng 0 đến 100 %");
        }
        patch.humidityThreshold = +val.toFixed(1);
    }
    if (body.motionAlert !== undefined) {
        if (typeof body.motionAlert !== "boolean") {
            throw badRequest("Cảnh báo chuyển động phải là kiểu đúng/sai (boolean)");
        }
        patch.motionAlert = body.motionAlert;
    }
    if (body.telegramChatId !== undefined) {
        if (typeof body.telegramChatId !== "string") {
            throw badRequest("Telegram Chat ID phải là chuỗi ký tự");
        }
        patch.telegramChatId = body.telegramChatId.trim();
    }

    if (Object.keys(patch).length === 0) {
        throw badRequest("Không có trường cài đặt hợp lệ để cập nhật");
    }
    return patch;
}

export function createSettingsRepo({ getDb } = {}) {
    if (typeof getDb !== "function") throw new Error("settingsRepo requires getDb()");
    const col = () => getDb().collection("settings");

    async function getSettings() {
        const doc = await col().findOne({ _id: GLOBAL_SETTINGS_ID });
        if (!doc) return { ...DEFAULT_SETTINGS };
        return {
            tempThreshold: doc.tempThreshold ?? DEFAULT_SETTINGS.tempThreshold,
            humidityThreshold: doc.humidityThreshold ?? DEFAULT_SETTINGS.humidityThreshold,
            motionAlert: doc.motionAlert ?? DEFAULT_SETTINGS.motionAlert,
            telegramChatId: doc.telegramChatId ?? DEFAULT_SETTINGS.telegramChatId,
        };
    }

    async function updateSettings(body) {
        const patch = validateSettingsPatch(body);
        await col().updateOne(
            { _id: GLOBAL_SETTINGS_ID },
            { $set: { ...patch, updatedAt: new Date() } },
            { upsert: true }
        );
        return getSettings();
    }

    return { getSettings, updateSettings };
}
