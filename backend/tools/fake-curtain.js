// CB-03 (K' Vớn): GIẢ LẬP GIAO THỨC MQTT cho ESP32-S3 + Stepper 28BYJ-48 + ULN2003
// Lưu ý: dùng để kiểm tra trao đổi payload (percent, jog, set_zero, all-off); chưa phải xác nhận phần cứng thật.
import mqtt from "mqtt";
import { config } from "../src/config.js";

const MAX_STEPS = 5 * 2048; // 5 vòng full-step (hiệu chuẩn lại khi lắp rèm thật)
const STATUS_TOPIC = config.topics.curtainStatus || "smarthome/status/curtain";
const DEVICE_STATUS_TOPIC = config.topics.deviceStatus || "smarthome/status/device";

let currentSteps = 0;
let moving = false;
let needsCalibration = false;
let lastCmdId = null;
let moveTimer = null;

const client = mqtt.connect(config.mqtt.url, {
    username: config.mqtt.username,
    password: config.mqtt.password,
    clean: true, // Không nhận lại lệnh cũ xếp hàng khi reconnect
    will: {
        topic: DEVICE_STATUS_TOPIC,
        payload: "offline",
        qos: 1,
        retain: true,
    },
});

function currentPercent() {
    return Math.min(100, Math.max(0, Math.round((currentSteps * 100) / MAX_STEPS)));
}

function publishStatus(cmdId = lastCmdId) {
    const payload = JSON.stringify({
        percent: currentPercent(),
        moving,
        needsCalibration,
        cmdId,
    });
    client.publish(STATUS_TOPIC, payload, { retain: true });
    console.log("[SIM-CURTAIN] status ->", payload);
}

function simulateMoveTo(targetSteps, cmdId) {
    if (moveTimer) clearTimeout(moveTimer);
    const clamped = Math.min(MAX_STEPS, Math.max(0, targetSteps));
    const delta = clamped - currentSteps;
    if (delta === 0) {
        moving = false;
        publishStatus(cmdId);
        return;
    }

    moving = true;
    publishStatus(cmdId);
    console.log(`[SIM-CURTAIN] đang chạy ${delta} bước -> targetSteps=${clamped}`);

    moveTimer = setTimeout(() => {
        currentSteps = clamped;
        moving = false;
        moveTimer = null;
        publishStatus(cmdId);
    }, 1500);
}

client.on("connect", () => {
    console.log("[SIM-CURTAIN] đã kết nối broker, subscribe cmd/curtain & cmd/all-off");
    client.subscribe([config.topics.curtain, config.topics.allOff]);
    client.publish(DEVICE_STATUS_TOPIC, "online", { qos: 1, retain: true });
    publishStatus(null);
});

client.on("message", (topic, buf) => {
    const raw = buf.toString();
    if (topic === config.topics.allOff && raw === "off") {
        if (needsCalibration) {
            console.log("[SIM-CURTAIN] bỏ qua all-off vì needsCalibration=true");
            return;
        }
        if (currentSteps === 0) {
            console.log("[SIM-CURTAIN] bỏ qua all-off vì rèm đã ở 0%");
            return;
        }
        simulateMoveTo(0, "all-off");
        return;
    }

    if (topic !== config.topics.curtain) return;
    let cmd;
    try { cmd = JSON.parse(raw); } catch { console.warn("[SIM-CURTAIN] JSON sai:", raw); return; }

    if (cmd.cmdId && cmd.cmdId === lastCmdId) {
        console.log("[SIM-CURTAIN] bỏ qua lệnh trùng cmdId:", cmd.cmdId);
        return;
    }
    if (cmd.cmdId) lastCmdId = cmd.cmdId;

    if (cmd.action === "jog") {
        if (moving) { console.log("[SIM-CURTAIN] từ chối jog khi đang chạy"); return; }
        simulateMoveTo(currentSteps + cmd.steps, cmd.cmdId);
        return;
    }

    if (cmd.action === "set_zero") {
        if (moving) { console.log("[SIM-CURTAIN] từ chối set_zero khi đang chạy"); return; }
        currentSteps = 0;
        needsCalibration = false;
        publishStatus(cmd.cmdId);
        return;
    }

    if (Number.isInteger(cmd.percent) && cmd.percent >= 0 && cmd.percent <= 100) {
        const target = Math.round((cmd.percent * MAX_STEPS) / 100);
        simulateMoveTo(target, cmd.cmdId);
    }
});

client.on("error", (e) => console.error("[SIM-CURTAIN] lỗi:", e.message));
