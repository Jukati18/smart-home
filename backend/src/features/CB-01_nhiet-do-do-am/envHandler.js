import { addReading } from "../NC-04_lich-su-hoat-dong/readingsAggregator.js"; // NC-04
import { checkEnvAlert } from "../NC-06_thong-bao/index.js"; // NC-06 (K' Vớn)

// CB-01 (Việt): xử lý tin nhắn nhiệt độ/độ ẩm từ topic smarthome/sensor/env
// Định dạng ESP32 gửi: {"temperature": 28.5, "humidity": 65.2}
export function handleEnv(raw, broadcast) {
    let data;
    try { data = JSON.parse(raw); } catch { console.warn("[CB-01] JSON sai:", raw); return; }

    // Kiểm tra dữ liệu hợp lệ trước khi dùng. "?." để payload "null" không làm lỗi
    if (!Number.isFinite(data?.temperature) || !Number.isFinite(data?.humidity)) return;

    const reading = {
        type: "env",
        temperature: data.temperature,
        humidity: data.humidity,
        ts: Date.now(), // backend tự gắn thời gian, không phụ thuộc đồng hồ ESP
    };
    broadcast(reading); // đẩy xuống web qua WebSocket

    // NC-04: gom trung bình mỗi phút rồi lưu DB (không chặn luồng realtime)
    addReading(reading).catch((e) => console.error("[NC-04]", e.message));
    // NC-06 (K' Vớn): kiểm tra ngưỡng nhiệt độ/độ ẩm và cảnh báo Telegram (bất đồng bộ)
    checkEnvAlert(reading).catch((e) => console.error("[NC-06]", e.message));
}
