// NC-02 (Viet): handle presence messages from topic smarthome/sensor/motion
// Expected ESP32 payload: {"present": true, "distance": 120}  (distance in cm, optional)
import { config } from "../../config.js";
import { logEvent } from "../NC-04_lich-su-hoat-dong/eventsRepo.js"; // NC-04
import { checkMotionAlert } from "../NC-06_thong-bao/index.js"; // NC-06 (K' Vớn)

// Module-level state: unlike CB-01, presence needs memory between messages
let lastSeen = null;           // timestamp (ms) of the last reading with present=true
let emptySince = null;         // first "empty" reading when nobody has been seen since the backend started
let lastPresent = null;        // previous state, to log only when someone arrives
let absentBroadcasted = false; // web already told "nobody here" for this absence
let absentHandled = false;     // devices already turned off for this absence

// Away mode switch (set from the Settings page). In memory only: resets to ON when the backend restarts.
let autoOffEnabled = true;
export const isAutoOff = () => autoOffEnabled;
export function setAutoOff(enabled) { autoOffEnabled = !!enabled; }

// Called by server.js for every message on the motion topic
export function handleMotion(raw, broadcast) {
    let data;
    try { data = JSON.parse(raw); } catch { console.warn("[NC-02] invalid JSON:", raw); return; }

    // "?." vì JSON.parse("null") trả về null, đọc null.present sẽ ném lỗi
    if (typeof data?.present !== "boolean") return;

    const now = Date.now(); // backend timestamp, independent of the ESP clock
    const justArrived = lastPresent !== true && data.present === true;
    lastPresent = data.present;
    if (data.present) {
        lastSeen = now;        // remember the last time someone was detected
        absentBroadcasted = false;
        absentHandled = false; // person is back, re-arm the timeout
    } else if (lastSeen === null && emptySince === null) {
        emptySince = now;      // backend vừa khởi động mà phòng đã trống: vẫn phải đếm giờ
    }

    broadcast({
        type: "motion",
        present: data.present,
        distance: typeof data.distance === "number" ? data.distance : null,
        lastSeen, // lets the web show "last seen at ..."
        ts: now,
    });

    // NC-06 (K' Vớn): gửi cảnh báo Telegram khi phát hiện chuyển động lúc Chế độ Vắng nhà đang bật
    if (data.present && autoOffEnabled) {
        checkMotionAlert({ present: data.present, ts: now }).catch((e) => console.error("[NC-06]", e.message));
    }
    // NC-04: chỉ ghi lịch sử khi chuyển trạng thái sang có người để tránh ghi trùng mỗi 5 giây
    if (justArrived) {
        logEvent({ type: "motion", device: "Cảm biến hiện diện", event: "Phát hiện chuyển động", source: "Radar" })
            .catch((e) => console.error("[NC-04]", e.message));
    }
}

// Background timer: fires onAbsent() once when nobody was seen for config.absentTimeoutMs.
// This also covers the case where the ESP32 stops sending messages entirely.
export function startAbsenceWatcher(broadcast, onAbsent) {
    setInterval(() => {
        const since = lastSeen ?? emptySince;
        if (since === null || absentHandled) return; // no radar data yet, or already handled
        if (Date.now() - since < config.absentTimeoutMs) return; // not long enough yet

        if (!absentBroadcasted) { // báo web đúng 1 lần, kể cả khi công tắc đang tắt
            absentBroadcasted = true;
            broadcast({ type: "motion", present: false, distance: null, lastSeen, ts: Date.now() });
        }
        // Công tắc tắt: CHƯA đánh dấu đã xử lý, để bật lại là tắt thiết bị ngay
        if (!autoOffEnabled) return;

        absentHandled = true;
        console.log("[NC-02] no presence for the timeout period, turning devices off");
        logEvent({ type: "absent", device: "Hệ thống", event: "Vắng người, tự tắt thiết bị", source: "Radar" })
            .catch((e) => console.error("[NC-04]", e.message));
        onAbsent();
    }, 5000); // check every 5 seconds
}
