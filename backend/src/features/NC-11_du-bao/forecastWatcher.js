// NC-11 (Tùng): mỗi 60 giây đọc kết quả worker Python rồi đẩy xuống web
//   - dự báo mới nhất -> broadcast({ type: "forecast" })
//   - bất thường mới  -> logEvent() (hiện trong Lịch sử hoạt động) + broadcast({ type: "anomaly" })
import { broadcast } from "../../ws/hub.js";
import { logEvent } from "../NC-04_lich-su-hoat-dong/eventsRepo.js";
import { getLatestForecast, claimUnnotifiedAnomaly } from "./forecastRepo.js";

const INTERVAL_MS = 60 * 1000;

async function check() {
    try {
        broadcast({ type: "forecast", ...(await getLatestForecast()) });

        let a;
        while ((a = await claimUnnotifiedAnomaly())) {
            await logEvent({ type: "anomaly", device: "Cảm biến nhiệt độ", event: a.message, source: "AI dự báo" });
            broadcast({ type: "anomaly", id: a._id, code: a.code, severity: a.severity, message: a.message, ts: a.ts });
            console.log(`[NC-11] bất thường: ${a.message}`);
            // TODO NC-11 (Tùng): gửi Telegram khi severity = "critical", chờ hàm gửi tin của NC-06 (K' Vớn)
        }
    } catch (e) {
        console.error("[NC-11] đọc dự báo lỗi:", e.message);
    }
}

export function startForecastWatcher() {
    check();
    setInterval(check, INTERVAL_MS);
}
