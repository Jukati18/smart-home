// CB-02 (Tùng): bật/tắt quạt. Dùng chung cho REST API (Website) và chatbot NC-08 (Chatbot)
// Lệnh gửi ESP32 qua topic smarthome/cmd/fan, payload: "on" | "off"
import { config } from "../../config.js";
import { broadcast } from "../../ws/hub.js";
import { logEvent } from "../NC-04_lich-su-hoat-dong/eventsRepo.js"; // NC-04

let mqttClient = null;
// Trạng thái quạt giữ trong RAM: mất khi khởi động lại backend (lúc đó coi như đang tắt)
let fanOn = false;

// server.js gọi một lần sau khi kết nối MQTT
export function initFan(client) {
    mqttClient = client;
    broadcast({ type: "fan", on: fanOn, ts: Date.now() }); // để web mới mở thấy trạng thái ngay
}

export const isFanOn = () => fanOn;

// source: "Website" | "Chatbot" (chữ hiển thị trong nhật ký NC-04)
export async function setFan(on, source) {
    if (!mqttClient?.connected) throw new Error("Chưa kết nối MQTT broker, không gửi được lệnh quạt");
    mqttClient.publish(config.topics.fan, on ? "on" : "off");
    fanOn = on;
    broadcast({ type: "fan", on, ts: Date.now() });
    // Ghi nhật ký không chặn việc điều khiển: lỗi DB chỉ in log
    logEvent({ type: "fan", device: "Quạt", event: on ? "Bật quạt" : "Tắt quạt", source })
        .catch((e) => console.error("[CB-02] ghi nhật ký lỗi:", e.message));
    console.log(`[CB-02] ${on ? "bật" : "tắt"} quạt (${source})`);
    return fanOn;
}

// NC-02 đã gửi smarthome/cmd/all-off: firmware tự tắt relay, backend chỉ cập nhật trạng thái cho web
export function markFanOffByAllOff() {
    if (!fanOn) return;
    fanOn = false;
    broadcast({ type: "fan", on: false, ts: Date.now() });
    logEvent({ type: "fan", device: "Quạt", event: "Tắt quạt (vắng người)", source: "Radar" })
        .catch((e) => console.error("[CB-02] ghi nhật ký lỗi:", e.message));
}

// ESP32 mất kết nối/khởi động lại: khi boot lại relay luôn tắt, đồng bộ nút quạt trên web về Tắt
export function markFanOffByOffline() {
    if (!fanOn) return;
    fanOn = false;
    broadcast({ type: "fan", on: false, ts: Date.now() });
    logEvent({ type: "fan", device: "Quạt", event: "Tắt quạt (thiết bị mất kết nối)", source: "Hệ thống" })
        .catch((e) => console.error("[CB-02] ghi nhật ký lỗi:", e.message));
}
