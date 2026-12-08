// NC-11 (Tùng): mỗi 60 giây đọc kết quả worker Python rồi đẩy xuống web
//   - dự báo mới nhất -> broadcast({ type: "forecast" })
//   - bất thường mới  -> logEvent() (hiện trong Lịch sử hoạt động) + broadcast({ type: "anomaly" })
import { broadcast } from "../../ws/hub.js";
import { logEvent } from "../NC-04_lich-su-hoat-dong/eventsRepo.js";
import { checkForecastAlert, checkAnomalyAlert } from "../NC-06_thong-bao/index.js"; // NC-06 (K' Vớn)
import { getLatestForecast, claimUnnotifiedAnomaly } from "./forecastRepo.js";

const INTERVAL_MS = 60 * 1000;

async function check() {
    try {
        const latest = await getLatestForecast();
        broadcast({ type: "forecast", ...latest });

        // NC-06 (K' Vớn): cảnh báo sớm Telegram nếu nhiệt độ dự báo +30 phút vượt ngưỡng
        if (!latest.stale && Array.isArray(latest.points) && latest.points.length > 0) {
            const p30 = latest.points[latest.points.length - 1];
            if (typeof p30?.predicted === "number") {
                checkForecastAlert({ temperature: p30.predicted, ts: Date.now() })
                    .catch((e) => console.error("[NC-06]", e.message));
            }
        }

        let a;
        while ((a = await claimUnnotifiedAnomaly())) {
            await logEvent({ type: "anomaly", device: "Cảm biến nhiệt độ", event: a.message, source: "AI dự báo" });
            broadcast({ type: "anomaly", id: a._id, code: a.code, severity: a.severity, message: a.message, ts: a.ts });
            console.log(`[NC-11] bất thường: ${a.message}`);
            if (a.severity === "critical") {
                checkAnomalyAlert({ severity: a.severity, message: a.message, ts: a.ts })
                    .catch((e) => console.error("[NC-06]", e.message));
            }
        }
    } catch (e) {
        console.error("[NC-11] đọc dự báo lỗi:", e.message);
    }
}

export function startForecastWatcher() {
    check();
    setInterval(check, INTERVAL_MS);
}
