// Kiểm thử tích hợp xuyên module cho K' Vớn (CB-03, NC-05, NC-06, NC-09) + điểm nối khung chung (WS, routes, config)
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import WebSocket from "ws";

import { createCurtainService } from "../CB-03_rem/curtainService.js";
import { createReadingsRepo } from "../NC-05_bieu-do/readingsRepo.js";
import { createReadingsRouter } from "../NC-05_bieu-do/readingsRoutes.js";
import { createSettingsRepo } from "../NC-06_thong-bao/settingsRepo.js";
import { createTelegramService } from "../NC-06_thong-bao/telegramService.js";
import { createAlertService } from "../NC-06_thong-bao/alertService.js";
import { createDeviceHealthTracker } from "../NC-06_thong-bao/deviceHealth.js";
import { createAuthHelpers } from "./authMiddleware.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, "../../..");

test("Config fail-fast: exits with code 1 when JWT_SECRET is missing and loads topics when present", () => {
    const failRun = spawnSync(
        process.execPath,
        ["--input-type=module", "-e", "await import('./src/config.js');"],
        {
            cwd: BACKEND_ROOT,
            env: {
                ...process.env,
                MQTT_URL: "mqtts://broker.example.com:8883",
                MONGODB_URI: "mongodb://localhost:27017",
                JWT_SECRET: "",
            },
            encoding: "utf8",
        }
    );
    assert.equal(failRun.status, 1);
    assert.match(failRun.stderr, /Missing JWT_SECRET/);

    const okRun = spawnSync(
        process.execPath,
        [
            "--input-type=module",
            "-e",
            "const { config } = await import('./src/config.js'); console.log(JSON.stringify(config.topics));",
        ],
        {
            cwd: BACKEND_ROOT,
            env: {
                ...process.env,
                MQTT_URL: "mqtts://broker.example.com:8883",
                MONGODB_URI: "mongodb://localhost:27017",
                JWT_SECRET: "integration-test-secret",
            },
            encoding: "utf8",
        }
    );
    assert.equal(okRun.status, 0);
    const topics = JSON.parse(okRun.stdout.trim());
    assert.equal(topics.curtain, "smarthome/cmd/curtain");
    assert.equal(topics.curtainStatus, "smarthome/status/curtain");
    assert.equal(topics.deviceStatus, "smarthome/status/device");
    assert.equal(topics.allOff, "smarthome/cmd/all-off");
});

test("Shared integration: WebSocket JWT guard (4001) + protected eventsRoutes & presenceRoutes", async (t) => {
    process.env.MQTT_URL = "mqtts://broker.example.com:8883";
    process.env.MONGODB_URI = "mongodb://localhost:27017";
    process.env.JWT_SECRET = "ws-and-routes-secret";

    const { initWs, broadcast } = await import("../../ws/hub.js");
    const { signToken } = await import("./index.js");
    const { default: presenceRouter } = await import("../NC-02_hien-dien/presenceRoutes.js");
    const { default: eventsRouter } = await import("../NC-04_lich-su-hoat-dong/eventsRoutes.js");

    const app = express();
    app.use(express.json());
    app.use("/api/presence", presenceRouter);
    app.use("/api", eventsRouter);

    const server = http.createServer(app);
    initWs(server);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());

    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}/api`;
    const wsUrl = `ws://127.0.0.1:${port}/ws`;

    // Seed a latest message in hub before clients connect
    broadcast({ type: "env", temperature: 27.8, humidity: 64, ts: 12345 });

    // 1. WebSocket without token -> closed with 4001, receives nothing
    const noTokenClose = await new Promise((resolve) => {
        const messages = [];
        const ws = new WebSocket(wsUrl);
        ws.on("message", (m) => messages.push(m.toString()));
        ws.on("close", (code) => resolve({ code, messages }));
    });
    assert.equal(noTokenClose.code, 4001);
    assert.equal(noTokenClose.messages.length, 0);

    // 2. WebSocket with invalid token -> closed with 4001
    const badTokenClose = await new Promise((resolve) => {
        const ws = new WebSocket(`${wsUrl}?token=forged.jwt.token`);
        ws.on("close", (code) => resolve(code));
    });
    assert.equal(badTokenClose, 4001);

    // 3. WebSocket with valid JWT -> receives cached latest + live broadcasts
    const validToken = signToken({ id: "u1", email: "von@example.com", name: "K' Vớn" });
    const received = [];
    const authedWs = new WebSocket(`${wsUrl}?token=${encodeURIComponent(validToken)}`);
    t.after(() => authedWs.close());

    await new Promise((resolve, reject) => {
        authedWs.on("error", reject);
        authedWs.on("message", (raw) => {
            received.push(JSON.parse(raw.toString()));
            if (received.length === 1) resolve();
        });
    });
    assert.equal(received[0].type, "env");
    assert.equal(received[0].temperature, 27.8);

    const nextMsgPromise = new Promise((resolve) => {
        authedWs.once("message", (raw) => resolve(JSON.parse(raw.toString())));
    });
    broadcast({ type: "curtain", percent: 75, moving: false });
    const liveMsg = await nextMsgPromise;
    assert.equal(liveMsg.type, "curtain");
    assert.equal(liveMsg.percent, 75);

    // 4. Protected routes block unauthenticated requests (401)
    assert.equal((await fetch(`${baseUrl}/presence/auto-off`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/events`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/summary/today`)).status, 401);

    // 5. Authenticated presence toggle works & validates boolean
    const authHeaders = { "Content-Type": "application/json", Authorization: `Bearer ${validToken}` };
    const getAutoOff = await fetch(`${baseUrl}/presence/auto-off`, { headers: authHeaders });
    assert.equal(getAutoOff.status, 200);
    assert.deepEqual(await getAutoOff.json(), { enabled: true });

    const badPut = await fetch(`${baseUrl}/presence/auto-off`, {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({ enabled: "yes" }),
    });
    assert.equal(badPut.status, 400);

    const putOff = await fetch(`${baseUrl}/presence/auto-off`, {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({ enabled: false }),
    });
    assert.equal(putOff.status, 200);
    assert.deepEqual(await putOff.json(), { enabled: false });
});

test("CB-03 + DeviceHealth + NC-06: stale retained moving:true never gets stuck when LWT is offline (both orders) + command timeout", async (t) => {
    const broadcasts = [];
    const alerts = [];
    const settingsRepo = createSettingsRepo({
        getDb: () => ({ collection: () => ({ findOne: async () => null, updateOne: async () => ({}) }) }),
    });
    const telegramService = createTelegramService({
        botToken: "tok",
        defaultChatId: "chat-1",
        fetchFn: async (_url, init) => {
            alerts.push(JSON.parse(init.body));
            return { ok: true, status: 200 };
        },
    });
    const alertService = createAlertService({ settingsRepo, telegramService });

    function createWiredPair(cmdTimeoutMs = 40) {
        let curtainService;
        const deviceHealth = createDeviceHealthTracker({
            offlineTimeoutMs: 60_000,
            onStatusChange: ({ online, reason, ts }) => {
                curtainService?.setDeviceOnline(online);
                if (!online) alertService.checkOfflineAlert({ reason, ts });
            },
        });
        curtainService = createCurtainService({
            mqttClient: { publish: () => {} },
            broadcast: (m) => broadcasts.push(m),
            cmdTimeoutMs,
        });

        function onMqtt(topic, raw, { retained = false } = {}) {
            if (topic === "smarthome/status/device") deviceHealth.handleLwtMessage(raw);
            if (topic === "smarthome/status/curtain") {
                const snap = curtainService.handleCurtainStatus(raw);
                if (snap) {
                    if (!retained) deviceHealth.markAlive();
                    else if (deviceHealth.getStatus().known && !deviceHealth.getStatus().online) {
                        curtainService.setDeviceOnline(false);
                    }
                }
            }
        }
        return { curtainService, deviceHealth, onMqtt };
    }

    // Case A: LWT "offline" arrives BEFORE stale retained moving:true curtainStatus
    const pairA = createWiredPair();
    t.after(() => pairA.curtainService.dispose());
    pairA.onMqtt("smarthome/status/device", "offline", { retained: true });
    pairA.onMqtt(
        "smarthome/status/curtain",
        JSON.stringify({ percent: 45, moving: true, needsCalibration: true }),
        { retained: true }
    );
    assert.equal(pairA.curtainService.getStatus().percent, 45);
    assert.equal(pairA.curtainService.getStatus().needsCalibration, true);
    assert.equal(pairA.curtainService.getStatus().online, false);
    assert.equal(pairA.curtainService.getStatus().moving, false);
    await new Promise((r) => setImmediate(r));
    assert.equal(alerts.length, 1);

    // Case B: Stale retained moving:true curtainStatus arrives BEFORE LWT "offline"
    const pairB = createWiredPair();
    t.after(() => pairB.curtainService.dispose());
    pairB.onMqtt(
        "smarthome/status/curtain",
        JSON.stringify({ percent: 80, moving: true, needsCalibration: false }),
        { retained: true }
    );
    pairB.onMqtt("smarthome/status/device", "offline", { retained: true });
    assert.equal(pairB.curtainService.getStatus().percent, 80);
    assert.equal(pairB.curtainService.getStatus().online, false);
    assert.equal(pairB.curtainService.getStatus().moving, false);

    // Case C: Live packet recovers online state, and unacknowledged command triggers timeout cleanly
    pairB.onMqtt(
        "smarthome/status/curtain",
        JSON.stringify({ percent: 80, moving: false, needsCalibration: false }),
        { retained: false }
    );
    assert.equal(pairB.curtainService.getStatus().online, true);

    pairB.curtainService.setCurtain(20);
    assert.equal(pairB.curtainService.getStatus().pending, true);
    await new Promise((r) => setTimeout(r, 65));
    assert.equal(pairB.curtainService.getStatus().pending, false);
    assert.equal(pairB.curtainService.getStatus().timedOut, true);
});

test("NC-05 forecast hook & NC-06 humidity/forecast alerts", async (t) => {
    const authHelpers = createAuthHelpers({ secret: "forecast-secret", expiresIn: "1h" });
    const token = authHelpers.signToken({ id: "u1", email: "von@example.com", name: "K' Vớn" });
    const readingsRepo = createReadingsRepo({
        getDb: () => ({
            collection: () => ({
                aggregate: () => ({ toArray: async () => [{ ts: new Date(1000), temperature: 29.0, humidity: 70.0 }] }),
            }),
        }),
        nowFn: () => 60_000,
    });

    let shouldThrowForecast = false;
    const app = express();
    app.use(
        "/api",
        createReadingsRouter({
            readingsRepo,
            requireAuth: authHelpers.requireAuth,
            getForecast: async () => {
                if (shouldThrowForecast) throw new Error("Python worker busy");
                return [{ ts: 90_000, temperature: 36.2 }];
            },
        })
    );
    const server = await new Promise((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    t.after(() => server.close());
    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

    const okRes = await fetch(`${baseUrl}/readings?range=1h`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(okRes.status, 200);
    const okData = await okRes.json();
    assert.deepEqual(okData.forecast, [{ ts: 90_000, temperature: 36.2 }]);

    // Forecast failure gracefully falls back to [] instead of failing /api/readings
    shouldThrowForecast = true;
    const fallbackRes = await fetch(`${baseUrl}/readings?range=1h`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(fallbackRes.status, 200);
    assert.deepEqual((await fallbackRes.json()).forecast, []);

    // Verify independent humidity & forecast Telegram alert buckets
    const sentTypes = [];
    const settingsRepo = createSettingsRepo({
        getDb: () => ({ collection: () => ({ findOne: async () => ({ tempThreshold: 35, humidityThreshold: 80 }) }) }),
    });
    const telegramService = createTelegramService({
        botToken: "tok",
        defaultChatId: "chat",
        fetchFn: async (_url, init) => {
            sentTypes.push(JSON.parse(init.body).text);
            return { ok: true, status: 200 };
        },
    });
    const alertService = createAlertService({ settingsRepo, telegramService });

    const belowForecast = await alertService.checkForecastAlert({ temperature: 34.9, ts: 1000 });
    assert.equal(belowForecast.sent, false);

    const aboveForecast = await alertService.checkForecastAlert({ temperature: 36.2, ts: 1000 });
    assert.equal(aboveForecast.sent, true);

    await alertService.checkEnvAlert({ temperature: 30, humidity: 85, ts: 1000 });
    assert.equal(sentTypes.length, 2);
    assert.match(sentTypes[0], /dự báo 30 phút tới/);
    assert.match(sentTypes[1], /độ ẩm cao/);
});

test("envHandler & motionHandler hooks: invalid payloads ignored, DB/alert errors never break realtime WS broadcast", async () => {
    process.env.MQTT_URL = "mqtts://broker.example.com:8883";
    process.env.MONGODB_URI = "mongodb://localhost:27017";
    process.env.JWT_SECRET = "handler-hook-secret";

    const { handleEnv } = await import("../CB-01_nhiet-do-do-am/envHandler.js");
    const { handleMotion, setAutoOff } = await import("../NC-02_hien-dien/motionHandler.js");

    const pushed = [];
    const origError = console.error;
    const origWarn = console.warn;
    console.error = () => {};
    console.warn = () => {};
    try {
        // Invalid payloads are ignored safely
        handleEnv("not-json", (m) => pushed.push(m));
        handleEnv(JSON.stringify({ temperature: "bad", humidity: 50 }), (m) => pushed.push(m));
        handleMotion(JSON.stringify({ present: "yes" }), (m) => pushed.push(m));
        assert.equal(pushed.length, 0);

        // Valid env & motion payloads broadcast immediately even when DB is not connected (checkEnvAlert/checkMotionAlert catch errors)
        setAutoOff(false);
        handleMotion(JSON.stringify({ present: true, distance: 120 }), (m) => pushed.push(m));
        setAutoOff(true);
        handleMotion(JSON.stringify({ present: true, distance: 90 }), (m) => pushed.push(m));
        handleEnv(JSON.stringify({ temperature: 36.5, humidity: 82.1 }), (m) => pushed.push(m));

        await new Promise((r) => setImmediate(r));
        assert.equal(pushed.length, 3);
        assert.equal(pushed[0].type, "motion");
        assert.equal(pushed[1].distance, 90);
        assert.equal(pushed[2].type, "env");
        assert.equal(pushed[2].temperature, 36.5);
    } finally {
        console.error = origError;
        console.warn = origWarn;
    }
});
