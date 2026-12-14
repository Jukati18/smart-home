// Cấu hình chung: đọc .env và khai báo tên topic MQTT. NC-10 (Việt)
// Topic là "hợp đồng" giữa ESP32 và backend, đổi tên phải báo cả nhóm.
import "dotenv/config"; // nạp file .env vào process.env

export const config = {
    port: process.env.PORT || 3000,
    // NC-02: minutes without presence before "absent" actions fire (default 10, decimals allowed for testing)
    absentTimeoutMs: (Number(process.env.ABSENT_TIMEOUT_MIN) || 10) * 60 * 1000,
    mqtt: {
        url: process.env.MQTT_URL,           // mqtts:// = MQTT qua TLS (cổng 8883)
        username: process.env.MQTT_USERNAME,
        password: process.env.MQTT_PASSWORD,
    },
    mongo: {
        uri: process.env.MONGODB_URI,
        dbName: process.env.MONGODB_DB || "smarthome",
    },
    // NC-08 (Tùng): chatbot. Không bắt buộc: thiếu key thì backend vẫn chạy, chỉ chatbot trả 503
    gemini: {
        apiKey: process.env.GEMINI_API_KEY,
        model: process.env.GEMINI_MODEL || "gemini-3.8-flash",
    },
    topics: {
        env: "smarthome/sensor/env",         // CB-01: nhiệt độ, độ ẩm (Việt)
        motion: "smarthome/sensor/motion",   // NC-02: hiện diện (Việt, tuần 2)
        fan: "smarthome/cmd/fan",            // CB-02 (Tùng)
        curtain: "smarthome/cmd/curtain",    // CB-03 (K' Vớn)
        curtainStatus: "smarthome/status/curtain", // CB-03: trạng thái rèm retained (K' Vớn)
        deviceStatus: "smarthome/status/device",   // CB-03 & NC-06: LWT online/offline tập trung
        lightStatus: "smarthome/status/light",     // NC-01 (Tùng): trạng thái đèn LED WS2812 retained
        allOff: "smarthome/cmd/all-off",     // NC-02: turn off every device when the room is empty (Viet)
    },
    jwt: {
        secret: process.env.JWT_SECRET,
        expiresIn: process.env.JWT_EXPIRES_IN || "7d",
    },
    // NC-09 (K' Vớn): mã thiết bị tùy chọn để kích hoạt tài khoản Chủ nhà đầu tiên (để trống = không bắt buộc)
    deviceClaimCode: (process.env.DEVICE_CLAIM_CODE || "").trim(),
    // NC-09 (K' Vớn): Gmail SMTP gửi OTP đăng ký (để trống user/pass thì in OTP ra terminal backend)
    smtp: {
        host: (process.env.SMTP_HOST || "smtp.gmail.com").trim(),
        port: Number(process.env.SMTP_PORT) || 465,
        user: (process.env.SMTP_USER || "").trim(),
        pass: (process.env.SMTP_PASS || "").trim(),
        from: (process.env.SMTP_FROM || "").trim(),
    },
    telegram: {
        botToken: process.env.TELEGRAM_BOT_TOKEN || "",
        chatId: process.env.TELEGRAM_CHAT_ID || "",
    },
    alert: {
        cooldownMs: Number(process.env.ALERT_COOLDOWN_MS) || 10 * 60 * 1000,
    },
    deviceOfflineTimeoutMs: Number(process.env.DEVICE_OFFLINE_TIMEOUT_MS) || 60 * 1000,
};

// Fail fast with a clear message when a required env variable is missing
// (instead of a cryptic "Missing protocol" error from the mqtt library)
const required = {
    MQTT_URL: config.mqtt.url,
    MONGODB_URI: config.mongo.uri,
    JWT_SECRET: config.jwt.secret,
};
for (const [name, value] of Object.entries(required)) {
    if (!value) {
        console.error(`[CONFIG] Missing ${name} in backend/.env (see .env.example)`);
        process.exit(1);
    }
}