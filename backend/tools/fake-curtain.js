// CB-03 (K' Vớn): GIẢ LẬP GIAO THỨC MQTT cho ESP32-S3 + Stepper 28BYJ-48 + ULN2003
// Lưu ý: dùng để kiểm tra trao đổi payload (percent, jog, set_zero, all-off); chưa phải xác nhận phần cứng thật.
import mqtt from "mqtt";
import { config } from "../src/config.js";

const MAX_STEPS = 2 * 1000; // 2 vòng (~7cm rèm trên trụ d=1cm, 1000 bước/vòng)
const MAX_TRIM_STEPS = 200; // Chỉ nhích khít mép tại 0% tối đa ±200 bước/lệnh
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
        steps: currentSteps,
        maxSteps: MAX_STEPS,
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
        if (moving || currentSteps !== 0) {
            console.log("[SIM-CURTAIN] từ chối chỉnh mép (chỉ cho phép khi dừng yên tại 0%)");
            publishStatus(cmd.cmdId);
            return;
        }
        if (!Number.isInteger(cmd.steps) || cmd.steps === 0 || Math.abs(cmd.steps) > MAX_TRIM_STEPS) {
            publishStatus(cmd.cmdId);
            return;
        }
        if (moveTimer) clearTimeout(moveTimer);
        moving = true;
        publishStatus(cmd.cmdId);
        console.log(`[SIM-CURTAIN] nhích khít mép 0%: ${cmd.steps} bước -> tự đặt lại gốc 0%`);
        moveTimer = setTimeout(() => {
            currentSteps = 0;
            moving = false;
            needsCalibration = false;
            moveTimer = null;
            publishStatus(cmd.cmdId);
        }, 500);
        return;
    }

    if (cmd.action === "set_zero") {
        if (moving || currentSteps !== 0) {
            console.log("[SIM-CURTAIN] từ chối set_zero khi không ở 0% hoặc đang chạy");
            publishStatus(cmd.cmdId);
            return;
        }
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
