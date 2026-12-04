// CB-03 (K' Vớn): dịch vụ điều khiển & hiệu chuẩn rèm cuộn (Stepper 28BYJ-48 + ULN2003) qua MQTT
import crypto from "node:crypto";

export const MAX_JOG_STEPS = 1000;

function httpError(status, message) {
    const err = new Error(message);
    err.status = status;
    return err;
}

export function createCurtainService({
    mqttClient,
    broadcast,
    logEventFn,
    topicCmd = "smarthome/cmd/curtain",
    cmdTimeoutMs = 8000,
    nowFn = () => Date.now(),
    idFn = () => crypto.randomUUID(),
    logger = console,
} = {}) {
    const state = {
        known: false,
        percent: null,
        moving: false,
        needsCalibration: null,
        online: false,
        pending: false,
        timedOut: false,
        lastCmdId: null,
        ts: null,
    };

    let pendingCmdId = null;
    let cmdTimer = null;

    function clearCmdTimer() {
        if (cmdTimer) {
            clearTimeout(cmdTimer);
            cmdTimer = null;
        }
    }

    function getStatus() {
        return { ...state };
    }

    function startPending(cmdId) {
        clearCmdTimer();
        pendingCmdId = cmdId;
        state.pending = true;
        state.timedOut = false;
        state.lastCmdId = cmdId;

        cmdTimer = setTimeout(() => {
            if (pendingCmdId !== cmdId) return;
            pendingCmdId = null;
            state.pending = false;
            state.timedOut = true;
            broadcast?.({ type: "curtain", ...getStatus() });
        }, cmdTimeoutMs);
        cmdTimer.unref?.();
    }

    function publishCommand(payload) {
        if (!mqttClient || typeof mqttClient.publish !== "function") {
            throw httpError(503, "MQTT chưa sẵn sàng để gửi lệnh rèm");
        }
        mqttClient.publish(topicCmd, JSON.stringify(payload), { retain: false });
    }

    // Ghi lịch sử bất đồng bộ (non-fatal): lỗi MongoDB không được làm hỏng lệnh điều khiển rèm
    function safeLogEvent(eventText, source) {
        if (typeof logEventFn !== "function") return;
        Promise.resolve(
            logEventFn({ type: "curtain", device: "Rèm", event: eventText, source })
        ).catch((err) => {
            logger.error("[CB-03] Ghi logEvent thất bại:", err?.message || err);
        });
    }

    function setCurtain(percent, { source = "Website" } = {}) {
        if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
            throw httpError(400, "Độ mở rèm phải là số nguyên từ 0 đến 100");
        }

        const cmdId = idFn();
        publishCommand({ cmdId, percent });
        startPending(cmdId);
        safeLogEvent(`Gửi lệnh mở rèm ${percent}%`, source);
        return { cmdId, percent, status: getStatus() };
    }

    function calibrateCurtain(body, { source = "Website" } = {}) {
        if (!state.known || !state.online) {
            throw httpError(503, "Thiết bị rèm chưa sẵn sàng hoặc chưa rõ trạng thái");
        }
        if (state.moving) {
            throw httpError(409, "Rèm đang di chuyển, vui lòng chờ dừng hẳn");
        }

        const action = body?.action;
        if (action === "jog") {
            const steps = body?.steps;
            if (!Number.isInteger(steps) || steps === 0 || Math.abs(steps) > MAX_JOG_STEPS) {
                throw httpError(400, `Số bước jog phải là số nguyên khác 0 và trong khoảng ±${MAX_JOG_STEPS}`);
            }
            const cmdId = idFn();
            publishCommand({ cmdId, action: "jog", steps });
            startPending(cmdId);
            safeLogEvent(`Gửi lệnh hiệu chuẩn rèm (jog ${steps} bước)`, source);
            return { cmdId, action, steps, status: getStatus() };
        }

        if (action === "set_zero") {
            const cmdId = idFn();
            publishCommand({ cmdId, action: "set_zero" });
            startPending(cmdId);
            safeLogEvent("Gửi lệnh đặt lại mốc 0% rèm", source);
            return { cmdId, action, status: getStatus() };
        }

        throw httpError(400, "Hành động hiệu chuẩn không hợp lệ (chỉ hỗ trợ jog, set_zero)");
    }

    // Nhận bản tin từ smarthome/status/curtain (nối từ mqtt/client.js & server.js)
    function handleCurtainStatus(raw) {
        let data;
        try {
            data = typeof raw === "string" ? JSON.parse(raw) : raw;
        } catch {
            logger.warn("[CB-03] JSON status rèm không hợp lệ");
            return null;
        }
        if (!data || typeof data.percent !== "number" || !Number.isFinite(data.percent)) return null;

        state.known = true;
        state.percent = Math.min(100, Math.max(0, Math.round(data.percent)));
        state.moving = Boolean(data.moving);
        if (typeof data.needsCalibration === "boolean") {
            state.needsCalibration = data.needsCalibration;
        }
        state.online = true;
        state.ts = nowFn(); // Backend tự gắn timestamp, không phụ thuộc đồng hồ ESP32

        // Chỉ kết thúc pending và hủy timeout khi cmdId khớp lệnh đang chờ
        if (pendingCmdId && data.cmdId === pendingCmdId) {
            clearCmdTimer();
            pendingCmdId = null;
            state.pending = false;
            state.timedOut = false;
        }

        const snapshot = getStatus();
        broadcast?.({ type: "curtain", ...snapshot });
        return snapshot;
    }

    function setDeviceOnline(online) {
        state.online = Boolean(online);
        if (!state.online) {
            state.moving = false;
        }
        broadcast?.({ type: "curtain", ...getStatus() });
    }

    function dispose() {
        clearCmdTimer();
    }

    return {
        getStatus,
        setCurtain,
        calibrateCurtain,
        handleCurtainStatus,
        setDeviceOnline,
        dispose,
    };
}
