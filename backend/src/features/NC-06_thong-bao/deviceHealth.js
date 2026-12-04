// NC-06 & CB-03 (K' Vớn): theo dõi trạng thái ESP32 online/offline tập trung (MQTT LWT + lastSeenAt)
// Lưu ý: tách biệt hoàn toàn với lastSeen của radar hiện diện (motionHandler.js)
export const DEFAULT_OFFLINE_TIMEOUT_MS = 60 * 1000;

export function createDeviceHealthTracker({
    offlineTimeoutMs = DEFAULT_OFFLINE_TIMEOUT_MS,
    nowFn = () => Date.now(),
    onStatusChange,
} = {}) {
    let online = null; // null = chưa từng nhận tin từ thiết bị; true = online; false = offline
    let lastSeenAt = null;
    let timer = null;

    function getStatus() {
        return {
            known: online !== null,
            online: online === true,
            lastSeenAt,
        };
    }

    function transition(nextOnline, reason, ts = nowFn()) {
        const normalized = Boolean(nextOnline);
        if (online === normalized) return false;
        online = normalized;
        onStatusChange?.({ online, reason, lastSeenAt, ts });
        return true;
    }

    // Gọi trên mọi gói MQTT trực tiếp (non-retained) hợp lệ từ ESP32
    function markAlive(ts = nowFn()) {
        lastSeenAt = ts;
        transition(true, "activity", ts);
        return getStatus();
    }

    function observeEnv(raw, { retained = false, ts = nowFn() } = {}) {
        if (retained) return null;
        try {
            const data = typeof raw === "string" ? JSON.parse(raw) : raw;
            if (
                typeof data?.temperature === "number" &&
                Number.isFinite(data.temperature) &&
                typeof data?.humidity === "number" &&
                Number.isFinite(data.humidity)
            ) {
                return markAlive(ts);
            }
        } catch {
            // Bỏ qua JSON lỗi
        }
        return null;
    }

    function observeMotion(raw, { retained = false, ts = nowFn() } = {}) {
        if (retained) return null;
        try {
            const data = typeof raw === "string" ? JSON.parse(raw) : raw;
            if (typeof data?.present === "boolean") {
                return markAlive(ts);
            }
        } catch {
            // Bỏ qua JSON lỗi
        }
        return null;
    }

    // Xử lý bản tin LWT trên smarthome/status/device ("online" | "offline" hoặc JSON {"online": bool})
    function handleLwtMessage(raw, ts = nowFn()) {
        if (typeof raw !== "string") return null;
        const trimmed = raw.trim();
        const lower = trimmed.toLowerCase();

        if (lower === "online") {
            return markAlive(ts);
        }
        if (lower === "offline") {
            transition(false, "lwt", ts);
            return getStatus();
        }

        try {
            const parsed = JSON.parse(trimmed);
            if (typeof parsed?.online === "boolean") {
                if (parsed.online) return markAlive(ts);
                transition(false, "lwt", ts);
                return getStatus();
            }
        } catch {
            // Bỏ qua payload lạ
        }
        return null;
    }

    function checkTimeout(ts = nowFn()) {
        if (online === true && lastSeenAt !== null && ts - lastSeenAt >= offlineTimeoutMs) {
            transition(false, "timeout", ts);
            return true;
        }
        return false;
    }

    function startWatcher(intervalMs = 5000) {
        stopWatcher();
        timer = setInterval(() => checkTimeout(), intervalMs);
        timer.unref?.();
    }

    function stopWatcher() {
        if (timer) {
            clearInterval(timer);
            timer = null;
        }
    }

    return {
        getStatus,
        markAlive,
        observeEnv,
        observeMotion,
        handleLwtMessage,
        checkTimeout,
        startWatcher,
        stopWatcher,
    };
}
